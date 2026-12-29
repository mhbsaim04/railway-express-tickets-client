import { Decimal128, ObjectId, type ClientSession } from "mongodb";
import { minorToDecimal } from "../../lib/money.ts";
import { isDuplicateKeyError } from "../../lib/errors.ts";
import { enqueueOutbox } from "./outbox.service.ts";
import {
  refundsCollection,
  type PaymentDoc,
  type RefundDoc,
  type RefundReason,
} from "./types.ts";

/**
 * Refund obligations (PAY-023): exactly one `refunds` row per payment
 * (unique `paymentId`), deterministic `refundTranId = RF-<pnr>-<n>`, plus a
 * durable outbox job. Execution by the gateway refund API lands with the
 * outbox worker stage; the obligation itself is recorded here.
 */
export async function createRefundObligation(params: {
  payment: PaymentDoc;
  reason: RefundReason;
  amountPaisa: bigint;
  requestedBy: RefundDoc["requestedBy"];
  session?: ClientSession;
  refundId?: ObjectId | null;
}): Promise<RefundDoc> {
  const { payment, reason, amountPaisa, requestedBy, session } = params;

  const existing = await refundsCollection.findOne(
    { paymentId: payment._id },
    { session },
  );
  if (existing) return existing;

  // Deterministic refundTranId: RF-<pnr>-<n> with n counting this PNR's
  // refunds so far (plus retries on the unique index under races).
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const priorCount = await refundsCollection.countDocuments(
      { refundTranId: { $regex: `^RF-${payment.pnr}-` } },
      { session },
    );
    const now = new Date();
    const doc: RefundDoc = {
      _id: params.refundId ?? new ObjectId(),
      paymentId: payment._id,
      bookingId: payment.bookingId,
      amount: Decimal128.fromString(minorToDecimal(amountPaisa)),
      currency: payment.currency,
      refundTranId: `RF-${payment.pnr}-${priorCount + 1}`,
      reason,
      status: "pending",
      bankTranId: payment.bankTranId ?? null,
      gatewayRef: null,
      attempts: 0,
      nextAttemptAt: now,
      lastError: null,
      requestedBy,
      createdAt: now,
      updatedAt: now,
      processedAt: null,
    };
    try {
      await refundsCollection.insertOne(doc, { session });
      await enqueueOutbox(session, {
        type: "refund",
        dedupeKey: `refund:${payment._id.toString()}`,
        payload: {
          refundId: doc._id.toString(),
          paymentId: payment._id.toString(),
          bookingId: payment.bookingId.toString(),
          refundTranId: doc.refundTranId,
        },
      });
      return doc;
    } catch (error) {
      if (isDuplicateKeyError(error)) {
        const raced = await refundsCollection.findOne(
          { paymentId: payment._id },
          { session },
        );
        if (raced) return raced;
        continue;
      }
      throw error;
    }
  }
  throw new Error("Could not allocate a refundTranId after retries.");
}
