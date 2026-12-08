import type { Doc } from '../_generated/dataModel';
import type { QueryCtx } from '../_generated/server';

export async function getBookingTotal(
  ctx: QueryCtx,
  booking: Doc<'bookings'>,
  tourPrice: number,
) {
  const checkoutAttempt = booking.checkoutAttemptId
    ? await ctx.db.get('checkoutAttempts', booking.checkoutAttemptId)
    : null;

  return checkoutAttempt?.total ?? tourPrice * booking.guests;
}

export function bookingRefundAttempt(
  booking: Pick<Doc<'bookings'>, 'cancelled' | 'paymentStatus' | 'paypalCaptureId'>,
) {
  if (!booking.paypalCaptureId) return null;
  if (!booking.cancelled && booking.paymentStatus === 'paid') return 'first' as const;
  if (booking.cancelled && booking.paymentStatus === 'refund_failed') return 'retry' as const;

  return null;
}
