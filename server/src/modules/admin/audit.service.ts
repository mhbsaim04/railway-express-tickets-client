import { ObjectId, type ClientSession } from "mongodb";
import { db } from "../../config/db.ts";
import type { UserRole } from "../../auth/roles.ts";
import { redact } from "../../lib/logger.ts";
import { tryParseObjectId } from "../../lib/validation.ts";

export interface AuditLogDoc {
  _id: ObjectId;
  actorId: ObjectId;
  actorRole: UserRole;
  action: string;
  entityType: string;
  entityId: ObjectId | null;
  before: Record<string, unknown> | null;
  after: Record<string, unknown> | null;
  reason: string | null;
  requestId: string;
  createdAt: Date;
}

export const auditLogsCollection = db.collection<AuditLogDoc>("audit_logs");

export interface AuditEntryInput {
  actorId: string;
  actorRole: UserRole;
  action: string;
  entityType: string;
  entityId: ObjectId | string | null;
  before?: unknown;
  after?: unknown;
  reason?: string | null;
  requestId: string;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  if (value === null || value === undefined) return null;
  const redacted = redact(value);
  if (typeof redacted !== "object" || redacted === null || Array.isArray(redacted)) {
    return { value: redacted };
  }
  return redacted as Record<string, unknown>;
}

/**
 * Appends one audit row for an admin mutation. Pass the transaction session
 * so the audit record commits or rolls back together with the write.
 */
export async function writeAuditLog(
  entry: AuditEntryInput,
  session?: ClientSession,
): Promise<AuditLogDoc> {
  const actorId = tryParseObjectId(entry.actorId);
  if (!actorId) {
    throw new Error("Audit actor id is not a valid ObjectId.");
  }

  let entityId: ObjectId | null = null;
  if (entry.entityId instanceof ObjectId) {
    entityId = entry.entityId;
  } else if (typeof entry.entityId === "string") {
    entityId = tryParseObjectId(entry.entityId);
  }

  const document: AuditLogDoc = {
    _id: new ObjectId(),
    actorId,
    actorRole: entry.actorRole,
    action: entry.action,
    entityType: entry.entityType,
    entityId,
    before: asRecord(entry.before),
    after: asRecord(entry.after),
    reason: entry.reason ?? null,
    requestId: entry.requestId,
    createdAt: new Date(),
  };

  await auditLogsCollection.insertOne(document, { session });
  return document;
}
