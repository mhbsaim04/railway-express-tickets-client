import type { ClientSession, Filter, ObjectId } from "mongodb";
import { AppError } from "../../lib/errors.ts";
import { stationsCollection, stationSummaryFromDoc, type StationSummaryDto } from "./types.ts";

/**
 * Compares an optional If-Match version against the current document version.
 * A missing If-Match means last-write-wins with a version increment.
 */
export function assertVersion(
  currentVersion: number | undefined,
  ifMatch: number | null,
  resourceLabel: string,
): void {
  if (ifMatch === null) return;
  if ((currentVersion ?? 0) !== ifMatch) {
    throw new AppError(
      "VERSION_CONFLICT",
      `${resourceLabel} was modified by someone else. Reload and try again.`,
    );
  }
}

/**
 * Applies the `active` list filter with the same rule the serializers use
 * (`doc.active !== false`), so legacy documents without an `active` field
 * count as active in lists and totals alike. `active: true` therefore means
 * "not explicitly retired".
 */
export function applyActiveFilter<T>(
  filter: Filter<T>,
  active: boolean | undefined,
): void {
  if (active === undefined) return;
  Object.assign(filter, { active: active ? { $ne: false } : false });
}

/**
 * Filter fragment for optimistic concurrency. Version-less legacy documents
 * are treated as version 0.
 */
export function versionFilter(ifMatch: number | null): Filter<Record<string, unknown>> {
  if (ifMatch === null) return {};
  if (ifMatch === 0) {
    return { $or: [{ version: 0 }, { version: { $exists: false } }] } as Filter<Record<string, unknown>>;
  }
  return { version: ifMatch };
}

export async function loadStationMap(
  stationIds: ObjectId[],
  session?: ClientSession,
): Promise<Map<string, StationSummaryDto>> {
  const unique = new Map<string, ObjectId>();
  for (const id of stationIds) unique.set(id.toString(), id);
  if (unique.size === 0) return new Map();

  const docs = await stationsCollection
    .find(
      { _id: { $in: [...unique.values()] } },
      {
        session,
        projection: { _id: 1, code: 1, name: 1, city: 1, active: 1 },
      },
    )
    .toArray();

  const map = new Map<string, StationSummaryDto>();
  for (const doc of docs) {
    map.set(doc._id.toString(), stationSummaryFromDoc(doc));
  }
  return map;
}

export function translateDuplicateKey(
  error: unknown,
  message: string,
  path: string,
): AppError | null {
  if (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    (error as { code?: unknown }).code === 11000
  ) {
    return new AppError("CONFLICT", message, [
      { path, code: "duplicate", message },
    ]);
  }
  return null;
}
