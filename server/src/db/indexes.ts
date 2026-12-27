import type { IndexDescription } from "mongodb";
import { db } from "../config/db.ts";
import { logger } from "../lib/logger.ts";

interface IndexSpec {
  collection: string;
  name: string;
  key: Record<string, 1 | -1>;
  unique?: boolean;
  partialFilterExpression?: Record<string, unknown>;
  expireAfterSeconds?: number;
}

/**
 * Every unique, partial-unique, non-unique, and TTL index from
 * docs/database-design.md §10. Better Auth owns `accounts`, `verifications`,
 * `jwks`, and its base `users`/`sessions` indexes; we only add the project
 * indexes those collections need (users.role, session/verification TTLs).
 */
const INDEX_SPECS: readonly IndexSpec[] = [
  // Auth-adjacent
  { collection: "users", name: "users_role_idx", key: { role: 1 } },
  {
    collection: "sessions",
    name: "sessions_expiresAt_ttl",
    key: { expiresAt: 1 },
    expireAfterSeconds: 0,
  },
  {
    collection: "verifications",
    name: "verifications_expiresAt_ttl",
    key: { expiresAt: 1 },
    expireAfterSeconds: 0,
  },

  // Catalog
  {
    collection: "stations",
    name: "stations_code_uidx",
    key: { code: 1 },
    unique: true,
  },
  {
    collection: "stations",
    name: "stations_city_active_idx",
    key: { city: 1, active: 1 },
  },
  {
    collection: "trains",
    name: "trains_number_uidx",
    key: { number: 1 },
    unique: true,
  },
  { collection: "trains", name: "trains_active_idx", key: { active: 1 } },
  {
    collection: "coaches",
    name: "coaches_train_code_uidx",
    key: { trainId: 1, code: 1 },
    unique: true,
  },
  {
    collection: "coaches",
    name: "coaches_train_class_idx",
    key: { trainId: 1, class: 1 },
  },
  {
    collection: "seats",
    name: "seats_coach_number_uidx",
    key: { coachId: 1, seatNumber: 1 },
    unique: true,
  },
  {
    collection: "seats",
    name: "seats_train_class_active_idx",
    key: { trainId: 1, class: 1, active: 1 },
  },
  {
    collection: "routes",
    name: "routes_pairs_idx",
    key: { "pairs.fromStationId": 1, "pairs.toStationId": 1 },
  },
  {
    collection: "routes",
    name: "routes_stops_station_idx",
    key: { "stops.stationId": 1 },
  },
  { collection: "routes", name: "routes_active_idx", key: { active: 1 } },

  // Schedules
  {
    collection: "schedules",
    name: "schedules_train_departure_uidx",
    key: { trainId: 1, departureTime: 1 },
    unique: true,
  },
  {
    collection: "schedules",
    name: "schedules_route_date_idx",
    key: { routeId: 1, date: 1 },
  },
  {
    collection: "schedules",
    name: "schedules_status_date_idx",
    key: { status: 1, date: 1 },
  },
  {
    collection: "schedules",
    name: "schedules_departureTime_idx",
    key: { departureTime: 1 },
  },

  // Bookings and quotas
  {
    collection: "bookings",
    name: "bookings_pnr_uidx",
    key: { pnr: 1 },
    unique: true,
  },
  {
    collection: "bookings",
    name: "bookings_user_idempotency_uidx",
    key: { userId: 1, idempotencyKey: 1 },
    unique: true,
    partialFilterExpression: { idempotencyKey: { $type: "string" } },
  },
  {
    collection: "bookings",
    name: "bookings_one_held_per_user_uidx",
    key: { userId: 1 },
    unique: true,
    partialFilterExpression: { status: "held" },
  },
  {
    collection: "bookings",
    name: "bookings_user_created_idx",
    key: { userId: 1, createdAt: -1 },
  },
  {
    collection: "bookings",
    name: "bookings_schedule_status_idx",
    key: { scheduleId: 1, status: 1 },
  },
  {
    collection: "bookings",
    name: "bookings_status_holdExpires_idx",
    key: { status: 1, holdExpiresAt: 1 },
  },
  {
    collection: "bookings",
    name: "bookings_passenger_idNumber_idx",
    key: { "passengers.idNumber": 1 },
  },
  {
    collection: "booking_quotas",
    name: "booking_quotas_user_schedule_uidx",
    key: { userId: 1, scheduleId: 1 },
    unique: true,
  },
  {
    collection: "booking_events",
    name: "booking_events_dedupeKey_uidx",
    key: { dedupeKey: 1 },
    unique: true,
  },

  // Seat inventory
  {
    collection: "seat_inventory",
    name: "seat_inventory_schedule_seat_uidx",
    key: { scheduleId: 1, seatId: 1 },
    unique: true,
  },
  {
    collection: "seat_inventory",
    name: "seat_inventory_schedule_class_idx",
    key: { scheduleId: 1, class: 1 },
  },
  {
    collection: "seat_inventory",
    name: "seat_inventory_intervals_booking_idx",
    key: { "intervals.bookingId": 1 },
  },

  // Payments, refunds, events, outbox
  {
    collection: "payments",
    name: "payments_transactionId_uidx",
    key: { transactionId: 1 },
    unique: true,
  },
  {
    collection: "payments",
    name: "payments_booking_attempt_uidx",
    key: { bookingId: 1, attemptNumber: 1 },
    unique: true,
  },
  {
    collection: "payments",
    name: "payments_one_active_per_booking_uidx",
    key: { bookingId: 1 },
    unique: true,
    partialFilterExpression: { active: true },
  },
  {
    collection: "payments",
    name: "payments_one_success_per_booking_uidx",
    key: { bookingId: 1 },
    unique: true,
    partialFilterExpression: { status: "success" },
  },
  {
    collection: "payments",
    name: "payments_user_idempotency_uidx",
    key: { userId: 1, idempotencyKey: 1 },
    unique: true,
    partialFilterExpression: { idempotencyKey: { $type: "string" } },
  },
  {
    collection: "payments",
    name: "payments_valId_uidx",
    key: { valId: 1 },
    unique: true,
    partialFilterExpression: { valId: { $type: "string" } },
  },
  {
    collection: "payments",
    name: "payments_bankTranId_uidx",
    key: { bankTranId: 1 },
    unique: true,
    partialFilterExpression: { bankTranId: { $type: "string" } },
  },
  {
    collection: "payments",
    name: "payments_booking_created_idx",
    key: { bookingId: 1, createdAt: -1 },
  },
  {
    collection: "payments",
    name: "payments_status_created_idx",
    key: { status: 1, createdAt: -1 },
  },
  {
    collection: "payments",
    name: "payments_ipnState_updated_idx",
    key: { ipnState: 1, updatedAt: 1 },
  },
  {
    collection: "refunds",
    name: "refunds_refundTranId_uidx",
    key: { refundTranId: 1 },
    unique: true,
  },
  {
    collection: "refunds",
    name: "refunds_paymentId_uidx",
    key: { paymentId: 1 },
    unique: true,
  },
  {
    collection: "refunds",
    name: "refunds_status_nextAttempt_idx",
    key: { status: 1, nextAttemptAt: 1 },
  },
  {
    collection: "payment_events",
    name: "payment_events_dedupeKey_uidx",
    key: { dedupeKey: 1 },
    unique: true,
  },
  {
    collection: "payment_events",
    name: "payment_events_transaction_created_idx",
    key: { transactionId: 1, createdAt: 1 },
  },
  {
    collection: "outbox",
    name: "outbox_dedupeKey_uidx",
    key: { dedupeKey: 1 },
    unique: true,
  },
  {
    collection: "outbox",
    name: "outbox_status_nextAttempt_idx",
    key: { status: 1, nextAttemptAt: 1 },
  },
  {
    collection: "outbox",
    name: "outbox_lockedUntil_idx",
    key: { lockedUntil: 1 },
  },
  {
    collection: "audit_logs",
    name: "audit_logs_actor_created_idx",
    key: { actorId: 1, createdAt: -1 },
  },
  {
    collection: "audit_logs",
    name: "audit_logs_entity_created_idx",
    key: { entityType: 1, entityId: 1, createdAt: -1 },
  },
];

function keySignature(key: Record<string, unknown>): string {
  return JSON.stringify(
    Object.entries(key).map(([field, direction]) => [field, Number(direction)]),
  );
}

/**
 * Idempotently deploys every documented index. Safe to re-run: an index is
 * skipped when the collection already has an index on the same key pattern
 * with compatible options. Failures name the collection and index.
 */
export async function ensureIndexes(): Promise<{ created: number; skipped: number }> {
  const byCollection = new Map<string, IndexSpec[]>();
  for (const spec of INDEX_SPECS) {
    const group = byCollection.get(spec.collection) ?? [];
    group.push(spec);
    byCollection.set(spec.collection, group);
  }

  let created = 0;
  let skipped = 0;

  for (const [collectionName, specs] of byCollection) {
    let existing: IndexDescription[] = [];
    try {
      existing = await db.collection(collectionName).indexes();
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (!/NamespaceNotFound|ns does not exist/i.test(message)) {
        throw new Error(
          `Failed to list indexes for ${collectionName}: ${message}`,
        );
      }
    }

    for (const spec of specs) {
      const signature = keySignature(spec.key);
      const match = existing.find((index) => {
        const indexKey = index.key as Record<string, unknown>;
        if (keySignature(indexKey) !== signature) return false;
        if (Boolean(spec.unique) !== Boolean(index.unique)) return false;
        if ((spec.expireAfterSeconds ?? null) !== (index.expireAfterSeconds ?? null)) {
          return false;
        }
        if (spec.partialFilterExpression) {
          if (
            JSON.stringify(spec.partialFilterExpression) !==
            JSON.stringify(index.partialFilterExpression ?? null)
          ) {
            return false;
          }
        } else if (index.partialFilterExpression) {
          return false;
        }
        return true;
      });

      if (match) {
        skipped += 1;
        continue;
      }

      try {
        const options: {
          name: string;
          unique?: boolean;
          partialFilterExpression?: Record<string, unknown>;
          expireAfterSeconds?: number;
        } = { name: spec.name };
        if (spec.unique) options.unique = true;
        if (spec.partialFilterExpression) {
          options.partialFilterExpression = spec.partialFilterExpression;
        }
        if (spec.expireAfterSeconds !== undefined) {
          options.expireAfterSeconds = spec.expireAfterSeconds;
        }
        await db.collection(collectionName).createIndex(spec.key, options);
        created += 1;
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        throw new Error(
          `Index creation failed for ${collectionName}.${spec.name}: ${message}`,
        );
      }
    }
  }

  logger.info("Indexes ensured", { created, skipped });
  return { created, skipped };
}
