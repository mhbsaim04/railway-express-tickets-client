import { ObjectId, type ClientSession, type Filter } from "mongodb";
import { withTransaction } from "../../db/transaction.ts";
import { AppError } from "../../lib/errors.ts";
import { notFound, validationError } from "../../lib/validation.ts";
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
  seatsCollection,
  serializeCoach,
  serializeSeat,
  trainsCollection,
  type CoachDoc,
  type CoachLayout,
  type SeatClass,
  type SeatDoc,
} from "./types.ts";
import type {
  CoachesListQuery,
  CreateCoachInput,
  SeatsListQuery,
  UpdateCoachInput,
} from "./schemas.ts";

/**
 * Generates physical seat stock for a coach in row-major order. Seat numbers
 * are `row + column letter` (e.g. `3B`), unique per coach because positions
 * are unique within the layout grid.
 */
export function buildSeatDocs(params: {
  trainId: ObjectId;
  coachId: ObjectId;
  seatClass: SeatClass;
  seatCount: number;
  layout: CoachLayout;
  now: Date;
}): SeatDoc[] {
  const seats: SeatDoc[] = [];
  for (
    let row = 1;
    row <= params.layout.rows && seats.length < params.seatCount;
    row += 1
  ) {
    for (
      let column = 1;
      column <= params.layout.columns && seats.length < params.seatCount;
      column += 1
    ) {
      const seatNumber = `${row}${String.fromCharCode(64 + column)}`;
      seats.push({
        _id: new ObjectId(),
        trainId: params.trainId,
        coachId: params.coachId,
        seatNumber,
        class: params.seatClass,
        position: { row, column },
        active: true,
        createdAt: params.now,
        updatedAt: params.now,
      });
    }
  }
  return seats;
}

function capacityError() {
  return validationError("Layout capacity is smaller than the coach seat count.", [
    {
      path: "layout",
      code: "invalid_value",
      message: "layout.rows × layout.columns must be at least seatCount.",
    },
  ]);
}

async function loadTrain(
  trainId: ObjectId,
  session?: ClientSession,
) {
  const train = await trainsCollection.findOne(
    { _id: trainId },
    { session },
  );
  if (!train) throw notFound("Train not found.");
  return train;
}

export async function listTrainCoaches(
  trainId: ObjectId,
  query: CoachesListQuery,
) {
  await loadTrain(trainId);

  const filter: Filter<CoachDoc> = { trainId };
  applyActiveFilter(filter, query.active);

  const skip = (query.page - 1) * query.limit;
  const [total, docs] = await Promise.all([
    coachesCollection.countDocuments(filter),
    coachesCollection
      .find(filter)
      .sort({ code: 1, _id: 1 })
      .skip(skip)
      .limit(query.limit)
      .toArray(),
  ]);

  return {
    items: docs.map(serializeCoach),
    total,
    page: query.page,
    limit: query.limit,
  };
}

export async function getAdminCoach(id: ObjectId) {
  const doc = await coachesCollection.findOne({ _id: id });
  if (!doc) throw notFound("Coach not found.");
  return serializeCoach(doc);
}

export async function createCoach(
  trainId: ObjectId,
  input: CreateCoachInput,
  actor: AuditActor,
) {
  const now = new Date();
  const coachId = new ObjectId();
  const doc: CoachDoc = {
    _id: coachId,
    trainId,
    code: input.code,
    class: input.class,
    seatCount: input.seatCount,
    layout: input.layout,
    active: true,
    version: 0,
    createdAt: now,
    updatedAt: now,
  };
  const seats = buildSeatDocs({
    trainId,
    coachId,
    seatClass: input.class,
    seatCount: input.seatCount,
    layout: input.layout,
    now,
  });

  try {
    await withTransaction(async (session) => {
      const train = await loadTrain(trainId, session);
      if (train.active === false) {
        throw validationError("Cannot add a coach to a retired train.", [
          {
            path: "trainId",
            code: "invalid_value",
            message: "Train is retired and cannot receive new coaches.",
          },
        ]);
      }

      const duplicate = await coachesCollection.findOne(
        { trainId, code: input.code },
        { session, projection: { _id: 1 } },
      );
      if (duplicate) {
        throw new AppError("CONFLICT", "Coach code already exists on this train.", [
          {
            path: "code",
            code: "duplicate",
            message: `Coach code ${input.code} is already used on this train.`,
          },
        ]);
      }

      await coachesCollection.insertOne(doc, { session });
      if (seats.length > 0) {
        await seatsCollection.insertMany(seats, { session });
      }

      await writeAuditLog(
        {
          ...actor,
          action: "coach.create",
          entityType: "coach",
          entityId: coachId,
          before: null,
          after: {
            coach: serializeCoach(doc),
            seatsGenerated: seats.length,
          },
        },
        session,
      );
    });
  } catch (error) {
    const conflict = translateDuplicateKey(
      error,
      "Coach code already exists on this train.",
      "code",
    );
    if (conflict) throw conflict;
    throw error;
  }

  return {
    coach: serializeCoach(doc),
    seats: seats.map(serializeSeat),
  };
}

export async function updateCoach(
  id: ObjectId,
  input: UpdateCoachInput,
  ifMatch: number | null,
  actor: AuditActor,
) {
  const { updated } = await withTransaction(
    async (session) => {
      const existing = await coachesCollection.findOne(
        { _id: id },
        { session },
      );
      if (!existing) throw notFound("Coach not found.");

      assertVersion(existing.version, ifMatch, "Coach");

      const existingLayout = existing.layout;
      const effectiveLayout = input.layout ?? existingLayout;
      const effectiveSeatCount = input.seatCount ?? existing.seatCount;
      const effectiveClass = input.class ?? existing.class;

      const classChanged =
        input.class !== undefined && input.class !== existing.class;
      const seatCountChanged =
        input.seatCount !== undefined && input.seatCount !== existing.seatCount;
      const layoutChanged =
        input.layout !== undefined &&
        (input.layout.rows !== existingLayout.rows ||
          input.layout.columns !== existingLayout.columns ||
          input.layout.aisleAfter !== existingLayout.aisleAfter);
      const columnsChanged =
        input.layout !== undefined &&
        input.layout.columns !== existingLayout.columns;

      const hasSchedule = await schedulesCollection.findOne(
        { trainId: existing.trainId },
        { session, projection: { _id: 1 } },
      );

      if (hasSchedule) {
        // Seat numbers and seat_inventory depend on class, seatCount, and
        // column layout; once a schedule exists these are locked.
        if (classChanged || seatCountChanged || columnsChanged) {
          throw new AppError(
            "COACH_LAYOUT_LOCKED",
            "Coach class, seat count, and column layout are locked once a schedule exists for this train.",
          );
        }
        if (
          effectiveLayout.rows * effectiveLayout.columns <
          existing.seatCount
        ) {
          throw capacityError();
        }
      } else if (
        effectiveLayout.rows * effectiveLayout.columns < effectiveSeatCount
      ) {
        throw capacityError();
      }

      const now = new Date();
      const set: Partial<CoachDoc> = { updatedAt: now };
      if (input.active !== undefined) set.active = input.active;
      if (classChanged) set.class = effectiveClass;
      if (seatCountChanged) set.seatCount = effectiveSeatCount;
      if (layoutChanged) set.layout = effectiveLayout;

      const result = await coachesCollection.findOneAndUpdate(
        { _id: id, ...versionFilter(ifMatch) },
        { $set: set, $inc: { version: 1 } },
        { returnDocument: "after", session },
      );

      if (!result) {
        if (ifMatch !== null) {
          throw new AppError(
            "VERSION_CONFLICT",
            "Coach was modified by someone else. Reload and try again.",
          );
        }
        throw notFound("Coach not found.");
      }

      // Rebuild seat stock only when generated seat numbers change and no
      // schedule references this train.
      const shouldRegenerate =
        !hasSchedule && (classChanged || seatCountChanged || columnsChanged);
      let seatsRegenerated = 0;
      if (shouldRegenerate) {
        await seatsCollection.deleteMany({ coachId: id }, { session });
        const seats = buildSeatDocs({
          trainId: existing.trainId,
          coachId: id,
          seatClass: effectiveClass,
          seatCount: effectiveSeatCount,
          layout: effectiveLayout,
          now,
        });
        if (seats.length > 0) {
          await seatsCollection.insertMany(seats, { session });
        }
        seatsRegenerated = seats.length;
      }

      await writeAuditLog(
        {
          ...actor,
          action: "coach.update",
          entityType: "coach",
          entityId: id,
          before: serializeCoach(existing),
          after: {
            coach: serializeCoach(result),
            seatsRegenerated,
          },
        },
        session,
      );

      return { updated: result };
    },
  );

  return serializeCoach(updated);
}

export async function deleteCoach(id: ObjectId, actor: AuditActor) {
  await withTransaction(async (session) => {
    const existing = await coachesCollection.findOne({ _id: id }, { session });
    if (!existing) throw notFound("Coach not found.");

    const referenced = await schedulesCollection.findOne(
      { trainId: existing.trainId },
      { session, projection: { _id: 1 } },
    );

    if (referenced) {
      if (existing.active === false) return;
      const retired = await coachesCollection.findOneAndUpdate(
        { _id: id },
        { $set: { active: false, updatedAt: new Date() }, $inc: { version: 1 } },
        { returnDocument: "after", session },
      );
      await writeAuditLog(
        {
          ...actor,
          action: "coach.retire",
          entityType: "coach",
          entityId: id,
          before: serializeCoach(existing),
          after: retired ? serializeCoach(retired) : null,
        },
        session,
      );
      return;
    }

    await seatsCollection.deleteMany({ coachId: id }, { session });
    await coachesCollection.deleteOne({ _id: id }, { session });
    await writeAuditLog(
      {
        ...actor,
        action: "coach.delete",
        entityType: "coach",
        entityId: id,
        before: serializeCoach(existing),
        after: null,
      },
      session,
    );
  });
}

export async function listCoachSeats(
  coachId: ObjectId,
  query: SeatsListQuery,
) {
  const coach = await coachesCollection.findOne(
    { _id: coachId },
    { projection: { _id: 1 } },
  );
  if (!coach) throw notFound("Coach not found.");

  const filter: Filter<SeatDoc> = { coachId };
  applyActiveFilter(filter, query.active);

  const skip = (query.page - 1) * query.limit;
  const [total, docs] = await Promise.all([
    seatsCollection.countDocuments(filter),
    seatsCollection
      .find(filter)
      .sort({ "position.row": 1, "position.column": 1, _id: 1 })
      .skip(skip)
      .limit(query.limit)
      .toArray(),
  ]);

  return {
    items: docs.map(serializeSeat),
    total,
    page: query.page,
    limit: query.limit,
  };
}
