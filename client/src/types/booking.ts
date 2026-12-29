import type { SeatClass } from "@/types/catalog";

export type { SeatClass } from "@/types/catalog";

export type BookingStatus = "held" | "confirmed" | "cancelled" | "expired";
export type PaymentSummaryStatus =
  | "pending"
  | "paid"
  | "refund_pending"
  | "refunded"
  | "partially_refunded";

export type Gender = "male" | "female" | "other";
export type IdType = "nid" | "passport" | "birth_registration";

export interface BookingJourney {
  trainId: string;
  trainNumber: string;
  trainName: string;
  operator: string;
  routeId: string;
  routeName: string;
  originStationId: string;
  originCode: string;
  originName: string;
  destinationStationId: string;
  destinationCode: string;
  destinationName: string;
  fromIdx: number;
  toIdx: number;
  departureTime: string;
  arrivalTime: string;
  date: string;
  class: SeatClass;
}

export interface BookingSeat {
  seatId: string;
  coachCode: string;
  seatNumber: string;
  class: SeatClass;
  fare: string;
}

export interface BookingPassenger {
  passengerId: string;
  name: string;
  age: number;
  gender: Gender;
  idType: IdType;
  idNumberMasked: string;
  seatId: string;
  fare: string;
}

export interface FareBreakdown {
  subtotal: string;
  taxRate: string;
  taxAmount: string;
  discount: string;
  total: string;
}

export interface BookingCancellationInfo {
  reason: string;
  requestedBy: string;
  refundPolicy: string;
  refundAmount: string;
}

export interface Booking {
  id: string;
  userId: string;
  pnr: string;
  status: BookingStatus;
  paymentStatus: PaymentSummaryStatus;
  scheduleId: string;
  journey: BookingJourney;
  fromIdx: number;
  toIdx: number;
  seats: BookingSeat[];
  passengers: BookingPassenger[];
  contact: { name: string; email: string; phone: string };
  fareBreakdown: FareBreakdown;
  totalFare: string;
  currency: string;
  holdExpiresAt: string | null;
  holdSecondsRemaining: number | null;
  activePaymentId: string | null;
  successfulPaymentId: string | null;
  confirmedAt: string | null;
  paidAt: string | null;
  cancelledAt: string | null;
  cancellation: BookingCancellationInfo | null;
  ticketAvailable: boolean;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export interface BookingDetail extends Booking {
  payment: {
    activePaymentId: string | null;
    successfulPaymentId: string | null;
    lastAttemptStatus: string | null;
    attempts: number;
  };
  actions: {
    canPay: boolean;
    canCancel: boolean;
    canDownloadTicket: boolean;
    canRetryPayment: boolean;
  };
}

export interface BookingSummary {
  id: string;
  pnr: string;
  status: BookingStatus;
  paymentStatus: PaymentSummaryStatus;
  journey: BookingJourney;
  totalFare: string;
  currency: string;
  holdExpiresAt: string | null;
  holdSecondsRemaining: number | null;
  departureTime: string;
  createdAt: string;
}

export interface PassengerInput {
  name: string;
  age: number;
  gender: Gender;
  idType: IdType;
  idNumber: string;
}

export interface CreateBookingInput {
  scheduleId: string;
  fromIdx: number;
  toIdx: number;
  seats: string[];
  passengers: PassengerInput[];
  contact: { name: string; email: string; phone: string };
  couponCode?: string;
}

export interface ListBookingsQuery {
  status?: BookingStatus;
  paymentStatus?: PaymentSummaryStatus;
  upcoming?: boolean;
  page?: number;
  limit?: number;
}

export interface CancelBookingInput {
  reason?: string;
  override?: boolean;
  refundAmount?: string;
}

export interface ReleaseHoldResult {
  bookingId: string;
  status: string;
  paymentStatus: string;
  releasedSeatIds: string[];
  releasedAt: string | null;
}

export interface CancelBookingResult {
  id: string;
  status: string;
  paymentStatus: string;
  cancelledAt: string | null;
  refund: {
    refundId: string | null;
    amount: string;
    currency: string;
    policy: string;
    status: string;
    expectedBy: string;
  } | null;
}
