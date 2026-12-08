import { useState } from 'react';
import { data, redirect, useFetcher } from 'react-router';
import { motion, AnimatePresence } from 'motion/react';
import {
  ArrowLeft,
  Calendar as CalendarIcon,
  Clock,
  Users,
  MapPin,
  X,
  ShieldCheck,
  Mail,
} from 'lucide-react';

import { buttonVariants } from '~/components/ui/button';
import { hashAccessToken } from '~/lib/access-tokens';
import {
  SUPPORT_EMAIL,
  SUPPORT_PHONE,
  SUPPORT_PHONE_HREF,
  TOURS_URL,
} from '~/lib/contact';
import { convexQuery } from '~/lib/convex.server';
import { getTourStartAt } from '~/lib/dates';
import { logEvent } from '~/lib/log';
import { refundBooking } from '~/lib/refunds';
import { cn, formatUsd } from '~/lib/utils';

import type { Tour } from '~/lib/types';
import { api } from '../../convex/_generated/api';
import type { Doc, Id } from '../../convex/_generated/dataModel';
import type { Route } from './+types/manage-tour';

type Booking = Doc<'bookings'>;

const View = {
  OVERVIEW: 'overview',
  CANCEL: 'cancel',
  CANCELLED: 'cancelled',
  CUTOFF_BLOCKED: 'cutoff_blocked',
  REFUND_FAILED: 'refund_failed',
} as const;
type ViewValues = (typeof View)[keyof typeof View];

export const formatLong = (iso: string) =>
  new Date(iso + 'T00:00:00').toLocaleDateString('en-US', {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
  });

function canSelfCancel(date: string, time: string) {
  return getTourStartAt(date, time) - Date.now() > 24 * 60 * 60 * 1000;
}

const cancelReasons = [
  'Change of plans',
  'Found a different tour',
  'Weather concerns',
  'Booked by mistake',
  'Other',
];

export default function ManageTour({ loaderData }: Route.ComponentProps) {
  const { booking, tour, total: originalTotal } = loaderData;
  const fetcher = useFetcher();

  const isSubmitting = fetcher.state !== 'idle';
  const cancelled = booking.cancelled;

  const [view, setView] = useState<ViewValues>(
    cancelled ? View.CANCELLED : View.OVERVIEW,
  );
  const [reason, setReason] = useState<string | null>(null);

  const selfCancellationAllowed = canSelfCancel(booking.date, booking.time);
  const tourStarted = getTourStartAt(booking.date, booking.time) <= Date.now();
  const refundAmount = formatUsd(originalTotal);
  let canceledMessage = `We requested a full refund of ${refundAmount} to your original payment method. Details are on their way to ${booking.bookerEmail}.`;

  if (booking.paymentStatus === 'refunded') {
    canceledMessage = `We refunded ${refundAmount} to your original payment method.`;
  } else if (booking.paymentStatus === 'refund_failed') {
    canceledMessage = `Your booking is canceled, but the ${refundAmount} refund hasn't gone through. Email ${SUPPORT_EMAIL} or call ${SUPPORT_PHONE} and we'll sort it out.`;
  }

  return (
    <main>
      <div className='mx-auto max-w-3xl px-4 py-8 md:px-6 md:py-12'>
        <AnimatePresence mode='wait' initial={false}>
          {!fetcher?.data?.view && view === View.OVERVIEW && (
            <motion.div
              key={View.OVERVIEW}
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -10 }}
              transition={{ duration: 0.3, ease: [0.22, 1, 0.36, 1] }}
            >
              <p className='break-all font-mono text-xs uppercase tracking-[0.14em] text-muted-foreground sm:text-sm sm:tracking-[0.18em]'>
                Booking {booking._id}
              </p>
              <h1 className='mt-2 text-balance text-3xl font-medium tracking-tight md:text-4xl'>
                Hi {booking.bookerName.split(' ')[0]}, here&apos;s your
                booking.
              </h1>
              <p className='mt-2 max-w-xl text-base text-muted-foreground'>
                You can cancel for a full refund until 24 hours before your tour.
              </p>

              <BookingCard
                tour={tour}
                date={booking.date}
                time={booking.time}
                guests={booking.guests}
                status='confirmed'
                total={originalTotal}
              />

              {selfCancellationAllowed ? (
                <div className='mt-6 flex flex-col gap-2.5 sm:flex-row'>
                  <button
                    onClick={() => setView(View.CANCEL)}
                    className='inline-flex min-h-11 flex-1 items-center justify-center gap-2 rounded-md border border-border px-4 py-2.5 text-sm font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground'
                  >
                    <X className='size-3.5' />
                    Cancel booking
                  </button>
                </div>
              ) : (
                <div className='mt-6 rounded-lg border border-border bg-muted p-4 text-sm text-muted-foreground'>
                  {tourStarted
                    ? "This tour has already started, so it can't be canceled online."
                    : "Your tour starts within 24 hours, so it can't be canceled online."}{' '}
                  <SupportContact />
                </div>
              )}

              <PolicyNote />
            </motion.div>
          )}

          {fetcher?.data?.view === View.CUTOFF_BLOCKED && (
            <ResultState
              key={View.CUTOFF_BLOCKED}
              icon={<ShieldCheck className='size-6 text-muted-foreground' />}
              title='Contact us to cancel'
              message="Your tour starts within 24 hours, so it can't be canceled online."
              muted
            >
              <div className='rounded-lg border border-border bg-muted p-4 text-left text-sm text-muted-foreground'>
                Your booking is still active. <SupportContact />
              </div>
            </ResultState>
          )}

          {fetcher?.data?.view === View.REFUND_FAILED && (
            <ResultState
              key={View.REFUND_FAILED}
              icon={<ShieldCheck className='size-6 text-muted-foreground' />}
              title="We couldn't process your refund"
              message='Your booking is still active.'
              muted
            >
              <div className='rounded-lg border border-border bg-muted p-4 text-left text-sm text-muted-foreground'>
                Please try again later. <SupportContact />
              </div>
            </ResultState>
          )}

          {!fetcher?.data?.view && view === View.CANCEL && (
            <motion.div
              key={View.CANCEL}
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -10 }}
              transition={{ duration: 0.3, ease: [0.22, 1, 0.36, 1] }}
            >
              <button
                onClick={() => setView('overview')}
                className='inline-flex min-h-11 items-center gap-1.5 text-sm font-medium text-muted-foreground transition-colors hover:text-foreground'
              >
                <ArrowLeft className='size-3.5' />
                Back to booking
              </button>
              <h1 className='mt-3 text-balance text-3xl font-medium tracking-tight'>
                Cancel this booking?
              </h1>
              <p className='mt-2 max-w-xl text-base text-muted-foreground'>
                Your tour is more than 24 hours away, so you&apos;re eligible
                for a full refund.
              </p>

              <div className='mt-6 flex items-start gap-3 rounded-lg border border-accent/30 bg-accent/5 p-4'>
                <ShieldCheck className='mt-0.5 size-4 shrink-0 text-accent' />
                <div className='text-sm'>
                  <p className='font-medium'>Full refund of {formatUsd(originalTotal)}</p>
                  <p className='mt-0.5 text-muted-foreground'>
                    PayPal returns it to your original payment method.
                  </p>
                </div>
              </div>

              <BookingCard
                tour={tour}
                date={booking.date}
                time={booking.time}
                guests={booking.guests}
                status='confirmed'
                total={originalTotal}
                compact
              />

              {/* Reason */}
              <section className='mt-6'>
                <p className='text-sm font-medium'>
                  Cancellation reason{' '}
                  <span className='font-normal text-muted-foreground/70'>
                    (optional)
                  </span>
                </p>
                <div className='mt-2.5 grid grid-cols-1 gap-2 sm:flex sm:flex-wrap'>
                  {cancelReasons.map((r) => (
                    <button
                      key={r}
                      onClick={() => setReason(reason === r ? null : r)}
                      className={`min-h-11 rounded-full border px-3 py-2 text-sm transition-all ${
                        reason === r
                          ? 'border-primary bg-primary text-primary-foreground'
                          : 'border-border hover:border-primary/50'
                      }`}
                    >
                      {r}
                    </button>
                  ))}
                </div>
              </section>

              <div className='mt-7 flex flex-col gap-2.5 sm:flex-row-reverse'>
                <button
                  disabled={isSubmitting}
                  onClick={() => {
                    fetcher.submit(
                      { reason },
                      { method: 'POST', encType: 'application/json' },
                    );
                  }}
                  className='inline-flex min-h-11 flex-1 items-center justify-center gap-2 rounded-md border border-destructive bg-destructive px-4 py-2.5 text-sm font-medium text-primary-foreground transition-colors hover:bg-destructive/80'
                >
                  {isSubmitting ? null : <X className='size-3.5' />}
                  {isSubmitting ? 'Submitting...' : 'Confirm cancellation'}
                </button>
                <button
                  disabled={isSubmitting}
                  onClick={() => setView('overview')}
                  className='inline-flex min-h-11 flex-1 items-center justify-center rounded-md border border-border px-4 py-2.5 text-sm font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground'
                >
                  Keep my booking
                </button>
              </div>
            </motion.div>
          )}

          {(fetcher?.data?.view === View.CANCELLED ||
            view === View.CANCELLED) && (
            <ResultState
              key={View.CANCELLED}
              icon={<X className='size-6 text-muted-foreground' />}
              title='Booking canceled'
              message={canceledMessage}
              muted
            >
              <div className='rounded-lg border border-border bg-muted p-4 text-left text-sm text-muted-foreground'>
                <p>
                  We&apos;re sorry to see this one go. When you&apos;re ready to
                  plan another visit, Savannah will be waiting under the oaks.
                </p>
              </div>
              <a
                href={TOURS_URL}
                className={cn(
                  buttonVariants({ variant: 'cta', size: 'cta' }),
                  'mt-6 w-full gap-1.5 text-center',
                )}
              >
                Browse tours
              </a>
            </ResultState>
          )}
        </AnimatePresence>
      </div>
    </main>
  );
}

export async function loader({ request, params: { bookingId } }: Route.LoaderArgs) {
  const token = new URL(request.url).searchParams.get('token');

  if (!token) {
    logEvent('manage.rejected', { bookingId, reason: 'missing_token' });
    throw redirect('/');
  }

  const res = await convexQuery(api.bookings.getBookingWithTourForAccess, {
    bookingId: bookingId as Id<'bookings'>,
    accessTokenHash: hashAccessToken(token),
  });

  if (!res?.booking || !res.tour) {
    logEvent('manage.rejected', { bookingId, reason: 'not_found' });
    throw redirect('/');
  }

  logEvent('manage.viewed', {
    bookingId,
    cancelled: res.booking.cancelled !== null,
    paymentStatus: res.booking.paymentStatus,
    canSelfCancel: canSelfCancel(res.booking.date, res.booking.time),
  });

  const { booking, tour, total } = res as { booking: Booking; tour: Tour; total: number };

  // Loader data is sent to the browser in full, so it carries only what the page shows.
  // The token hash and PayPal IDs stay on the server.
  return {
    booking: {
      _id: booking._id,
      bookerName: booking.bookerName,
      bookerEmail: booking.bookerEmail,
      date: booking.date,
      time: booking.time,
      guests: booking.guests,
      cancelled: booking.cancelled,
      paymentStatus: booking.paymentStatus,
    },
    tour: {
      name: tour.name,
      category: tour.category,
      imageUrl: tour.imageUrl,
      meetingPoint: tour.meetingPoint,
    },
    total,
  };
}

export async function action({ request, params: { bookingId } }: Route.ActionArgs) {
  const token = new URL(request.url).searchParams.get('token');
  const body: { reason?: unknown } | null = await request.json().catch(() => null);

  // The reason the Booker picked on the cancel screen, or null if they skipped it.
  logEvent('cancellation.requested', {
    bookingId,
    cancelReason:
      typeof body?.reason === 'string' && cancelReasons.includes(body.reason)
        ? body.reason
        : null,
  });

  if (!token) {
    logEvent('cancellation.rejected', { bookingId, reason: 'missing_token' });
    return data({ view: View.CUTOFF_BLOCKED }, { status: 403 });
  }

  const res = await convexQuery(api.bookings.getBookingWithTourForAccess, {
    bookingId: bookingId as Id<'bookings'>,
    accessTokenHash: hashAccessToken(token),
  });

  if (!res?.booking || !res.tour) {
    logEvent('cancellation.rejected', { bookingId, reason: 'not_found' });
    return data({ view: View.CUTOFF_BLOCKED }, { status: 403 });
  }

  const { booking, tour, total } = res;

  if (!canSelfCancel(booking.date, booking.time)) {
    logEvent('cancellation.rejected', {
      bookingId,
      reason: 'within_cutoff',
      date: booking.date,
      time: booking.time,
    });
    return { view: View.CUTOFF_BLOCKED };
  }

  const outcome = await refundBooking({
    booking,
    tour,
    total,
    by: 'booker',
    attempt: 'first',
  });

  switch (outcome) {
    case 'not_refundable':
      logEvent('cancellation.rejected', { bookingId, reason: 'not_refundable' });
      return { view: booking.cancelled ? View.CANCELLED : View.REFUND_FAILED };
    case 'refund_failed':
      return { view: View.REFUND_FAILED };
    default:
      // PayPal took the refund, even if the Booking still needs fixing by hand.
      return { view: View.CANCELLED };
  }
}

function BookingCard({
  tour,
  date,
  time,
  guests,
  status,
  total,
  compact = false,
}: {
  tour: Pick<Tour, 'name' | 'category' | 'imageUrl' | 'meetingPoint'>;
  date: string;
  time: string;
  guests: number;
  status: 'confirmed' | 'cancelled';
  total: number;
  compact?: boolean;
}) {
  return (
    <div
      className={`${compact ? 'mt-5' : 'mt-7'} overflow-hidden rounded-xl border border-border bg-card text-card-foreground`}
    >
      <div className='flex flex-col sm:flex-row'>
        <div
          className={`relative ${compact ? 'h-28 sm:h-auto sm:w-36' : 'h-36 sm:h-auto sm:w-44'} sm:shrink-0`}
        >
          <img
            src={tour.imageUrl || '/placeholder.svg'}
            alt={tour.name}
            className='h-full w-full object-cover'
          />
        </div>
        <div className='flex-1 p-4 md:p-5'>
          <div className='flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between'>
            <div>
              <p className='font-mono text-sm uppercase tracking-[0.18em] text-muted-foreground'>
                {tour.category}
              </p>
              <h2 className='mt-1 text-balance text-lg font-medium leading-tight'>
                {tour.name}
              </h2>
            </div>
            <span className='inline-flex shrink-0 items-center gap-1 rounded-full bg-primary px-2.5 py-1 text-sm font-medium uppercase tracking-wider text-primary-foreground'>
              <span className='size-1.5 rounded-full bg-accent' />
              {status}
            </span>
          </div>
          <dl className='mt-3 grid gap-x-4 gap-y-2.5 text-sm sm:grid-cols-2'>
            <Detail
              icon={<CalendarIcon className='size-3.5' />}
              label='Date'
              value={formatLong(date)}
            />
            <Detail
              icon={<Clock className='size-3.5' />}
              label='Time'
              value={time}
            />
            <Detail
              icon={<Users className='size-3.5' />}
              label='Guests'
              value={`${guests}`}
            />
            <Detail
              icon={<span className='text-sm font-medium tabular-nums'>$</span>}
              label='Total paid'
              value={formatUsd(total)}
            />
          </dl>
          {!compact && (
            <div className='mt-3 flex items-center gap-1.5 break-words border-t border-border pt-3 text-sm text-muted-foreground'>
              <MapPin className='size-3.5' />
              {tour.meetingPoint}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function Detail({
  icon,
  label,
  value,
}: {
  icon: React.ReactNode;
  label: string;
  value: string;
}) {
  return (
    <div className='flex items-start gap-2'>
      <span className='mt-0.5 flex size-4 items-center justify-center text-muted-foreground/80'>
        {icon}
      </span>
      <div>
        <dt className='text-sm text-muted-foreground'>{label}</dt>
        <dd className='break-words font-medium leading-tight'>{value}</dd>
      </div>
    </div>
  );
}

function PolicyNote() {
  return (
    <div className='mt-6 flex items-start gap-2 text-sm text-muted-foreground'>
      <ShieldCheck className='mt-0.5 size-3.5 shrink-0 text-muted-foreground/80' />
      <p>
        Free cancellation up to 24 hours before your tour start time. This link
        is unique to your booking — no sign-in needed.
      </p>
    </div>
  );
}

function SupportContact() {
  return (
    <>
      Email{' '}
      <a
        href={`mailto:${SUPPORT_EMAIL}`}
        className='font-medium text-foreground underline underline-offset-2'
      >
        {SUPPORT_EMAIL}
      </a>{' '}
      or call{' '}
      <a
        href={SUPPORT_PHONE_HREF}
        className='whitespace-nowrap font-medium text-foreground underline underline-offset-2'
      >
        {SUPPORT_PHONE}
      </a>
      .
    </>
  );
}

function ResultState({
  icon,
  title,
  message,
  muted = false,
  children,
}: {
  icon: React.ReactNode;
  title: string;
  message: string;
  muted?: boolean;
  children: React.ReactNode;
}) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -10 }}
      transition={{ duration: 0.3, ease: [0.22, 1, 0.36, 1] }}
      className='mx-auto max-w-md text-center'
    >
      <motion.div
        initial={{ scale: 0 }}
        animate={{ scale: 1 }}
        transition={{
          type: 'spring',
          stiffness: 200,
          damping: 14,
          delay: 0.05,
        }}
        className={`mx-auto flex size-14 items-center justify-center rounded-full ${
          muted ? 'bg-muted' : 'bg-accent/15'
        }`}
      >
        {icon}
      </motion.div>
      <h1 className='mt-4 text-2xl font-medium tracking-tight'>{title}</h1>
      <p className='mx-auto mt-2 max-w-sm text-base text-muted-foreground'>
        {message}
      </p>
      <div className='mt-6 text-left'>{children}</div>
      <p className='mt-5 inline-flex items-center gap-1.5 text-sm text-muted-foreground/70'>
        <Mail className='size-3.5' />
        Check your inbox for details
      </p>
    </motion.div>
  );
}
