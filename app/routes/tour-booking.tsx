import { data } from 'react-router';
import { Users, Clock, Check } from 'lucide-react';

import { Stepper } from '~/components/stepper';
import { StepperProvider } from '~/components/stepper/stepper-context';
import { BookingValidation } from '~/lib/booking-validation';
import {
  DATE_UNAVAILABLE_MESSAGE,
  isDateBlocked,
  isTourStartBookable,
} from '~/lib/dates';

import { api } from '../../convex/_generated/api';
import type { Route } from './+types/tour-booking';
import { saveCheckoutAttempt } from '~/lib/checkout-attempts';
import { convexMutation, convexQuery } from '~/lib/convex.server';
import {
  loadOperator,
  optionalOperatorContext,
} from '~/lib/operator-session.server';
import { logError, logEvent } from '~/lib/log';
import { isTourReady } from '~/lib/operator';
import { createPayPalOrder } from '~/lib/paypal';
import type { CheckoutAttemptId, Tour as TourType } from '~/lib/types';

export const middleware: Route.MiddlewareFunction[] = [loadOperator];

// The test tour is for Operators testing production, and a tour without start times, capacity,
// or a meeting point isn't set up yet. Operators can preview both. Everyone else gets a 404.
async function getVisibleTour(slug: string, context: Route.LoaderArgs['context']) {
  const tour = await convexQuery(api.tours.getTourBySlug, { slug });
  const hidden = tour && (tour.test || !isTourReady(tour));

  return hidden && !context.get(optionalOperatorContext) ? null : tour;
}

export default function Tour({ loaderData }: Route.ComponentProps) {
  const { tour } = loaderData;

  return (
    <main className='mx-auto max-w-6xl px-4 py-5 md:mt-6 md:px-6 md:py-8'>
      {/* Header */}
      <div className='mb-8 flex flex-col items-start gap-4 md:mb-10 md:flex-row md:items-end md:justify-between'>
        <div>
          <p className='font-mono text-sm uppercase tracking-[0.18em] text-muted-foreground'>
            Tour · {tour.category}
          </p>
          <h1 className='mt-2 text-balance text-3xl font-medium tracking-tight md:text-4xl'>
            {tour.name}
          </h1>
          <p className='mt-2 max-w-xl text-base text-muted-foreground'>
            {tour.description}
          </p>
        </div>
        <div className='flex items-center gap-4 text-sm text-muted-foreground'>
          <span className='inline-flex items-center gap-1'>
            <Clock className='size-3.5' /> {tour.duration}
          </span>
          <span className='inline-flex items-center gap-1'>
            <Users className='size-3.5' /> Max {tour.maxGuests}
          </span>
        </div>
      </div>

      <div className='grid gap-10 lg:grid-cols-[1fr_1fr]'>
        {/* Image side */}
        <div className='space-y-4'>
          <div className='relative  overflow-hidden rounded-lg bg-muted'>
            <img
              src={tour.imageUrl || '/placeholder.svg'}
              alt={tour.name}
              className='object-cover aspect-[4/5] animate-in fade-in duration-300'
            />
          </div>
          <div className='rounded-md border border-border p-3 text-sm'>
            <p className='text-muted-foreground'>Meeting point</p>
            <p className='mt-1 font-medium'>{tour.meetingPoint}</p>
          </div>
          <ul className='grid gap-1.5 sm:grid-cols-2'>
            {tour.highlights.map((h) => (
              <li
                key={h}
                className='flex items-center gap-2 rounded-md border border-border bg-muted px-3 py-2 text-sm text-foreground'
              >
                <Check className='size-3 text-accent' />
                {h}
              </li>
            ))}
          </ul>
        </div>

        <StepperProvider>
          <Stepper />
        </StepperProvider>
      </div>
    </main>
  );
}

export async function action({ request, params, context }: Route.ActionArgs) {
  const formData = await request.formData();
  const selection = {
    tourSlug: params.slug,
    date: formData.get('date'),
    time: formData.get('time'),
    guests: formData.get('guests'),
  };

  if (formData.get('intent') !== 'confirm-booking') {
    logEvent('checkout.rejected', { ...selection, reason: 'invalid_intent' });
    return data({ ok: false, error: 'Invalid intent' }, { status: 400 });
  }

  const tour = await getVisibleTour(params.slug, context);

  if (!tour) {
    logEvent('checkout.rejected', { ...selection, reason: 'tour_not_found' });
    return data({ ok: false, error: 'Tour not found' }, { status: 404 });
  }

  const booking = BookingValidation.safeParse({
    date: String(formData.get('date') ?? ''),
    time: String(formData.get('time') ?? ''),
    guests: Number(formData.get('guests')),
    bookerName: String(formData.get('name') ?? ''),
    bookerEmail: String(formData.get('email') ?? ''),
    guestNames: formData.getAll('guestName'),
  });

  if (
    !booking.success ||
    !tour.startTimes.includes(booking.data.time) ||
    !isTourStartBookable(booking.data.date, booking.data.time) ||
    booking.data.guests > tour.maxGuests
  ) {
    logEvent('checkout.rejected', {
      ...selection,
      reason: 'invalid_details',
      invalidFields: booking.error?.issues.map(({ path }) => path.join('.')),
    });
    return data(
      { ok: false, error: 'Invalid booking details' },
      { status: 400 },
    );
  }

  const { date, time, guests, bookerName, bookerEmail, guestNames } = booking.data;

  if (isDateBlocked(tour, date)) {
    logEvent('checkout.rejected', { ...selection, reason: 'date_unavailable' });
    return data(
      { ok: false, error: DATE_UNAVAILABLE_MESSAGE },
      { status: 400 },
    );
  }

  const origin = process.env.APP_ORIGIN;

  if (!origin) {
    logError('checkout.start_failed', new Error('APP_ORIGIN is required'), selection);
    return data(
      { ok: false, error: 'Unable to start checkout' },
      { status: 500 },
    );
  }

  // Whole cents, so the stored total equals the amount PayPal charges.
  const total = Math.round(guests * tour.price * 100) / 100;
  let checkoutAttemptId: CheckoutAttemptId | undefined;

  try {
    const checkoutAttempt = await saveCheckoutAttempt({
      date,
      time,
      guests,
      bookerName,
      bookerEmail,
      guestNames,
      tourId: tour._id,
      unitPrice: tour.price,
      total,
      currency: 'usd',
    });
    const { accessToken } = checkoutAttempt;
    checkoutAttemptId = checkoutAttempt.checkoutAttemptId;

    const order = await createPayPalOrder({
      checkoutAttemptId,
      accessToken,
      origin,
      tour,
      date,
      time,
      guests,
      total,
      bookerEmail,
    });

    if (!order.id) throw new Error('PayPal Order ID is required');

    await convexMutation(api.checkoutAttempts.updateCheckoutAttempt, {
      id: checkoutAttemptId,
      paypalOrderId: order.id,
    });

    logEvent('checkout.started', {
      ...selection,
      checkoutAttemptId,
      paypalOrderId: order.id,
      total,
    });

    return data({
      ok: true,
      orderId: order.id,
      checkoutAttemptId,
      accessToken,
    });
  } catch (error) {
    logError('checkout.start_failed', error, { ...selection, checkoutAttemptId });
    return data(
      { ok: false, error: 'Unable to start checkout' },
      { status: 500 },
    );
  }
}

export async function loader({ params: { slug }, context }: Route.LoaderArgs) {
  const tour = await getVisibleTour(slug, context);

  if (!tour) throw data('Tour not found', { status: 404 });

  return { tour } as { tour: TourType };
}
