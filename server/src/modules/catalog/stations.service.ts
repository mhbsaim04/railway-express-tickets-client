import { ObjectId, type Filter } from "mongodb";
import type { ClientSession } from "mongodb";
import { withTransaction } from "../../db/transaction.ts";
import { AppError } from "../../lib/errors.ts";
import { escapeRegex, type AdminListQuery } from "../../lib/query.ts";
import { notFound } from "../../lib/validation.ts";
import { writeAuditLog, type AuditEntryInput } from "../admin/audit.service.ts";
import {
  applyActiveFilter,
  assertVersion,
  translateDuplicateKey,
  versionFilter,
} from "./helpers.ts";
import {
  routesCollection,
  serializeStationAdmin,
  serializeStationPublic,
  stationsCollection,
  type PublicStationDto,
  type StationDoc,
} from "./types.ts";
import type {
  CreateStationInput,
  PublicStationsQuery,
  UpdateStationInput,
} from "./schemas.ts";

export type AuditActor = Pick<
  AuditEntryInput,
  "actorId" | "actorRole" | "requestId"
>;

function publicFilter(query: PublicStationsQuery): Filter<StationDoc> {
  const filter: Filter<StationDoc> = {};
  applyActiveFilter(filter, query.active ?? true);
  if (query.q) {
    const pattern = new RegExp(escapeRegex(query.q), "i");
    filter.$or = [{ code: pattern }, { name: pattern }, { city: pattern }];
  }
  return filter;
}

export async function listPublicStations(query: PublicStationsQuery): Promise<{
  items: PublicStationDto[];
  total: number;
}> {
  const filter = publicFilter(query);
  const [total, docs] = await Promise.all([
    stationsCollection.countDocuments(filter),
    stationsCollection
      .find(filter)
      .sort({ name: 1, code: 1, _id: 1 })
      .limit(query.limit)
      .toArray(),
  ]);
  return { items: docs.map(serializeStationPublic), total };
}

export async function listAdminStations(query: AdminListQuery) {
  const filter: Filter<StationDoc> = {};
  applyActiveFilter(filter, query.active);
  if (query.q) {
    const pattern = new RegExp(escapeRegex(query.q), "i");
    filter.$or = [{ code: pattern }, { name: pattern }, { city: pattern }];
  }

  const skip = (query.page - 1) * query.limit;
  const [total, docs] = await Promise.all([
    stationsCollection.countDocuments(filter),
    stationsCollection
      .find(filter)
      .sort({ code: 1, _id: 1 })
      .skip(skip)
      .limit(query.limit)
      .toArray(),
  ]);

  return {
    items: docs.map(serializeStationAdmin),
    total,
    page: query.page,
    limit: query.limit,
  };
}

export async function getAdminStation(id: ObjectId) {
  const doc = await stationsCollection.findOne({ _id: id });
  if (!doc) throw notFound("Station not found.");
  return serializeStationAdmin(doc);
}

async function ensureUniqueCode(
  code: string,
  session: ClientSession,
): Promise<void> {
  const existing = await stationsCollection.findOne(
    { code },
    { session, projection: { _id: 1 } },
  );
  if (existing) {
    throw new AppError("CONFLICT", "Station code already exists.", [
      {
        path: "code",
        code: "duplicate",
        message: `Station code ${code} is already in use.`,
      },
    ]);
  }
}

export async function createStation(
  input: CreateStationInput,
  actor: AuditActor,
) {
  const now = new Date();
  const doc: StationDoc = {
    _id: new ObjectId(),
    code: input.code,
    name: input.name,
    city: input.city,
    active: input.active ?? true,
    version: 0,
    createdAt: now,
    updatedAt: now,
  };

  try {
    await withTransaction(async (session) => {
      await ensureUniqueCode(input.code, session);
      await stationsCollection.insertOne(doc, { session });
      await writeAuditLog(
        {
          ...actor,
          action: "station.create",
          entityType: "station",
          entityId: doc._id,
          before: null,
          after: serializeStationAdmin(doc),
        },
        session,
      );
    });
  } catch (error) {
    const conflict = translateDuplicateKey(
      error,
      "Station code already exists.",
      "code",
    );
    if (conflict) throw conflict;
    throw error;
  }

  return serializeStationAdmin(doc);
}

export async function updateStation(
  id: ObjectId,
  input: UpdateStationInput,
  ifMatch: number | null,
  actor: AuditActor,
) {
  const updated = await withTransaction(async (session) => {
    const existing = await stationsCollection.findOne(
      { _id: id },
      { session },
    );
    if (!existing) throw notFound("Station not found.");

    assertVersion(existing.version, ifMatch, "Station");

    const now = new Date();
    const set: Partial<StationDoc> = { updatedAt: now };
    if (input.name !== undefined) set.name = input.name;
    if (input.city !== undefined) set.city = input.city;
    if (input.active !== undefined) set.active = input.active;

    const result = await stationsCollection.findOneAndUpdate(
      { _id: id, ...versionFilter(ifMatch) },
      { $set: set, $inc: { version: 1 } },
      { returnDocument: "after", session },
    );

    if (!result) {
      if (ifMatch !== null) {
        throw new AppError(
          "VERSION_CONFLICT",
          "Station was modified by someone else. Reload and try again.",
        );
      }
      throw notFound("Station not found.");
    }

    await writeAuditLog(
      {
        ...actor,
        action: "station.update",
        entityType: "station",
        entityId: id,
        before: serializeStationAdmin(existing),
        after: serializeStationAdmin(result),
      },
      session,
    );

    return result;
  });

  return serializeStationAdmin(updated);
}

export async function deleteStation(id: ObjectId, actor: AuditActor) {
  await withTransaction(async (session) => {
    const existing = await stationsCollection.findOne(
      { _id: id },
      { session },
    );
    if (!existing) throw notFound("Station not found.");

    const referencingRoute = await routesCollection.findOne(
      { "stops.stationId": id },
      { session, projection: { _id: 1 } },
    );
    if (referencingRoute) {
      throw new AppError(
        "STATION_IN_USE",
        "Station is referenced by a route. Retire it with active: false instead.",
      );
    }

    await stationsCollection.deleteOne({ _id: id }, { session });
    await writeAuditLog(
      {
        ...actor,
        action: "station.delete",
        entityType: "station",
        entityId: id,
        before: serializeStationAdmin(existing),
        after: null,
      },
      session,
    );
  });
}
