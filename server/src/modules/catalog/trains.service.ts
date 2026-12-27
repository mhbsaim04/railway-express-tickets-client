import { ObjectId, type ClientSession, type Filter } from "mongodb";
import { withTransaction } from "../../db/transaction.ts";
import { AppError } from "../../lib/errors.ts";
import { escapeRegex, type AdminListQuery } from "../../lib/query.ts";
import { notFound } from "../../lib/validation.ts";
import { writeAuditLog } from "../admin/audit.service.ts";
import type { AuditActor } from "./stations.service.ts";
import {
  applyActiveFilter,
  assertVersion,
  translateDuplicateKey,
  versionFilter,
} from "./helpers.ts";
import {
  coachesCollection,
  schedulesCollection,
  serializeTrain,
  trainsCollection,
  type TrainDoc,
} from "./types.ts";
import type { CreateTrainInput, UpdateTrainInput } from "./schemas.ts";

interface CoachCountRow {
  _id: ObjectId;
  coachCount: number;
  activeCoachCount: number;
}

async function coachCountsFor(
  trainIds: ObjectId[],
): Promise<Map<string, { coachCount: number; activeCoachCount: number }>> {
  const map = new Map<string, { coachCount: number; activeCoachCount: number }>();
  if (trainIds.length === 0) return map;

  const rows = await coachesCollection
    .aggregate<CoachCountRow>([
      { $match: { trainId: { $in: trainIds } } },
      {
        $group: {
          _id: "$trainId",
          coachCount: { $sum: 1 },
          activeCoachCount: {
            $sum: { $cond: [{ $ne: ["$active", false] }, 1, 0] },
          },
        },
      },
    ])
    .toArray();

  for (const row of rows) {
    map.set(row._id.toString(), {
      coachCount: row.coachCount,
      activeCoachCount: row.activeCoachCount,
    });
  }
  return map;
}

export async function listAdminTrains(query: AdminListQuery) {
  const filter: Filter<TrainDoc> = {};
  applyActiveFilter(filter, query.active);
  if (query.q) {
    const pattern = new RegExp(escapeRegex(query.q), "i");
    filter.$or = [{ number: pattern }, { name: pattern }, { operator: pattern }];
  }

  const skip = (query.page - 1) * query.limit;
  const [total, docs] = await Promise.all([
    trainsCollection.countDocuments(filter),
    trainsCollection
      .find(filter)
      .sort({ number: 1, _id: 1 })
      .skip(skip)
      .limit(query.limit)
      .toArray(),
  ]);

  const counts = await coachCountsFor(docs.map((doc) => doc._id));

  return {
    items: docs.map((doc) =>
      serializeTrain(
        doc,
        counts.get(doc._id.toString()) ?? { coachCount: 0, activeCoachCount: 0 },
      ),
    ),
    total,
    page: query.page,
    limit: query.limit,
  };
}

export async function getAdminTrain(id: ObjectId) {
  const doc = await trainsCollection.findOne({ _id: id });
  if (!doc) throw notFound("Train not found.");

  const [coachCount, activeCoachCount] = await Promise.all([
    coachesCollection.countDocuments({ trainId: id }),
    coachesCollection.countDocuments({
      trainId: id,
      active: { $ne: false },
    }),
  ]);

  return serializeTrain(doc, { coachCount, activeCoachCount });
}

async function ensureUniqueNumber(
  number: string,
  session: ClientSession,
): Promise<void> {
  const existing = await trainsCollection.findOne(
    { number },
    { session, projection: { _id: 1 } },
  );
  if (existing) {
    throw new AppError("CONFLICT", "Train number already exists.", [
      {
        path: "number",
        code: "duplicate",
        message: `Train number ${number} is already in use.`,
      },
    ]);
  }
}

export async function createTrain(input: CreateTrainInput, actor: AuditActor) {
  const now = new Date();
  const doc: TrainDoc = {
    _id: new ObjectId(),
    number: input.number,
    name: input.name,
    operator: input.operator,
    active: true,
    version: 0,
    createdAt: now,
    updatedAt: now,
  };

  try {
    await withTransaction(async (session) => {
      await ensureUniqueNumber(input.number, session);
      await trainsCollection.insertOne(doc, { session });
      await writeAuditLog(
        {
          ...actor,
          action: "train.create",
          entityType: "train",
          entityId: doc._id,
          before: null,
          after: serializeTrain(doc, { coachCount: 0, activeCoachCount: 0 }),
        },
        session,
      );
    });
  } catch (error) {
    const conflict = translateDuplicateKey(
      error,
      "Train number already exists.",
      "number",
    );
    if (conflict) throw conflict;
    throw error;
  }

  return serializeTrain(doc, { coachCount: 0, activeCoachCount: 0 });
}

export async function updateTrain(
  id: ObjectId,
  input: UpdateTrainInput,
  ifMatch: number | null,
  actor: AuditActor,
) {
  const updated = await withTransaction(async (session) => {
    const existing = await trainsCollection.findOne({ _id: id }, { session });
    if (!existing) throw notFound("Train not found.");

    assertVersion(existing.version, ifMatch, "Train");

    const set: Partial<TrainDoc> = { updatedAt: new Date() };
    if (input.name !== undefined) set.name = input.name;
    if (input.operator !== undefined) set.operator = input.operator;
    if (input.active !== undefined) set.active = input.active;

    const result = await trainsCollection.findOneAndUpdate(
      { _id: id, ...versionFilter(ifMatch) },
      { $set: set, $inc: { version: 1 } },
      { returnDocument: "after", session },
    );

    if (!result) {
      if (ifMatch !== null) {
        throw new AppError(
          "VERSION_CONFLICT",
          "Train was modified by someone else. Reload and try again.",
        );
      }
      throw notFound("Train not found.");
    }

    const [coachCount, activeCoachCount] = await Promise.all([
      coachesCollection.countDocuments({ trainId: id }, { session }),
      coachesCollection.countDocuments(
        { trainId: id, active: { $ne: false } },
        { session },
      ),
    ]);

    await writeAuditLog(
      {
        ...actor,
        action: "train.update",
        entityType: "train",
        entityId: id,
        before: serializeTrain(existing),
        after: serializeTrain(result, { coachCount, activeCoachCount }),
      },
      session,
    );

    return result;
  });

  const [coachCount, activeCoachCount] = await Promise.all([
    coachesCollection.countDocuments({ trainId: id }),
    coachesCollection.countDocuments({ trainId: id, active: { $ne: false } }),
  ]);
  return serializeTrain(updated, { coachCount, activeCoachCount });
}

export async function deleteTrain(id: ObjectId, actor: AuditActor) {
  await withTransaction(async (session) => {
    const existing = await trainsCollection.findOne({ _id: id }, { session });
    if (!existing) throw notFound("Train not found.");

    const [referencingCoach, referencingSchedule] = await Promise.all([
      coachesCollection.findOne(
        { trainId: id },
        { session, projection: { _id: 1 } },
      ),
      schedulesCollection.findOne(
        { trainId: id },
        { session, projection: { _id: 1 } },
      ),
    ]);

    if (referencingCoach || referencingSchedule) {
      throw new AppError(
        "TRAIN_IN_USE",
        "Train is referenced by a coach or schedule. Retire it with active: false instead.",
      );
    }

    await trainsCollection.deleteOne({ _id: id }, { session });
    await writeAuditLog(
      {
        ...actor,
        action: "train.delete",
        entityType: "train",
        entityId: id,
        before: serializeTrain(existing),
        after: null,
      },
      session,
    );
  });
}
