import type { SeatClass } from "../catalog/types.ts";
import type { InventoryIntervalDoc, SeatInventoryDoc } from "./types.ts";

export type SeatSegmentStatus = "available" | "held" | "booked";

/**
 * Lazy-expiry segment status (database design §7.2): a seat is unavailable for
 * `[fromIdx, toIdx)` only when an overlapping interval is `confirmed`, or
 * `held` with `heldUntil > now`. Expired holds read as available immediately,
 * without waiting for the sweeper.
 */
export function seatStatusForSegment(
  intervals: InventoryIntervalDoc[],
  fromIdx: number,
  toIdx: number,
  now: Date,
): SeatSegmentStatus {
  let held = false;
  for (const interval of intervals) {
    const overlaps = interval.fromIdx < toIdx && interval.toIdx > fromIdx;
    if (!overlaps) continue;
    if (interval.status === "confirmed") return "booked";
    if (
      interval.status === "held" &&
      interval.heldUntil !== null &&
      new Date(interval.heldUntil).getTime() > now.getTime()
    ) {
      held = true;
    }
  }
  return held ? "held" : "available";
}

/** Available-seat counts per class for one segment, across inventory docs. */
export function computeAvailability(
  docs: SeatInventoryDoc[],
  fromIdx: number,
  toIdx: number,
  now: Date,
): Record<SeatClass, number> {
  const counts: Record<SeatClass, number> = {
    general: 0,
    sleeper: 0,
    ac: 0,
    business: 0,
  };
  for (const doc of docs) {
    if (seatStatusForSegment(doc.intervals, fromIdx, toIdx, now) === "available") {
      counts[doc.class] += 1;
    }
  }
  return counts;
}

/** Total seeded inventory documents per class. */
export function computeSeatTotals(
  docs: SeatInventoryDoc[],
): Record<SeatClass, number> {
  const totals: Record<SeatClass, number> = {
    general: 0,
    sleeper: 0,
    ac: 0,
    business: 0,
  };
  for (const doc of docs) totals[doc.class] += 1;
  return totals;
}
