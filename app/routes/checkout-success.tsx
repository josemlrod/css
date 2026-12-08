import { useEffect, useRef } from 'react';
import { data, useRevalidator } from 'react-router';

import { verifyAccessToken } from '~/lib/access-tokens';
import { convexQuery } from '~/lib/convex.server';
import { SUPPORT_EMAIL, SUPPORT_PHONE } from '~/lib/contact';
import { logEvent } from '~/lib/log';
import type { CheckoutAttempt, CheckoutAttemptId, Tour } from '~/lib/types';
import { formatUsd } from '~/lib/utils';

import { api } from '../../convex/_generated/api';
import type { Route } from './+types/checkout-success';

export async function loader({ params, request }: Route.LoaderArgs) {
  const checkoutAttemptId = params.checkoutAttemptId as CheckoutAttemptId;
  const token = new URL(request.url).searchParams.get('token') ?? '';
  const res = await convexQuery(api.checkoutAttempts.getCheckoutAttemptWithTour, {
    checkoutAttemptId,
  });

  if (
    !res?.checkoutAttempt ||
    !res.tour ||
    !verifyAccessToken(token, res.checkoutAttempt.accessTokenHash)
  ) {
    logEvent('checkout.page_not_found', { page: 'success', checkoutAttemptId });
    throw data('Checkout not found', { status: 404 });
  }

  logEvent('checkout.success_viewed', {
    checkoutAttemptId,
    paymentStatus: res.checkoutAttempt.paymentStatus,
  });

  const { checkoutAttempt, tour } = res as { checkoutAttempt: CheckoutAttempt; tour: Tour };
  const { date, time, guests, total, paymentStatus, expiresAt } = checkoutAttempt;

  // Loader data is sent to the browser in full, and this URL's token sits in browser
  // history. Send what the page shows and keep the Booker's name and email on the server.
  return {
    checkoutAttempt: { date, time, guests, total, paymentStatus, expiresAt },
    tour: { name: tour.name },
  };
}

// How often and how long the page re-checks a payment PayPal hasn't confirmed yet.
const PENDING_POLL_MS = 5000;
const PENDING_POLL_LIMIT = 24;

export default function CheckoutSuccess({ loaderData }: Route.ComponentProps) {
  const { checkoutAttempt, tour } = loaderData;
  const expired = checkoutAttempt.expiresAt <= Date.now();
  const status =
    checkoutAttempt.paymentStatus === 'pending' && expired
      ? 'expired'
      : checkoutAttempt.paymentStatus;
  const total = checkoutAttempt.total;
  const { revalidate } = useRevalidator();
  const polls = useRef(0);

  useEffect(() => {
    if (status !== 'pending') return;

    const timer = setInterval(() => {
      polls.current += 1;
      if (polls.current >= PENDING_POLL_LIMIT) clearInterval(timer);
      void revalidate();
    }, PENDING_POLL_MS);

    return () => clearInterval(timer);
  }, [status, revalidate]);

  let title = 'Payment processing';
  let message =
    "Your payment is still processing with PayPal. Your tour is booked once PayPal confirms the payment, and your spot is not reserved until then. This page updates on its own, and we'll email your confirmation. Please don't pay again.";

  if (status === 'paid') {
    title = 'Payment received';
    message =
      'PayPal confirmed your payment and your tour is booked. We emailed your confirmation with a link to manage or cancel your booking.';
  } else if (status === 'expired') {
    title = 'Checkout expired';
    message =
      'This checkout timed out before payment went through, so your tour is not booked.';
  } else if (status === 'failed') {
    title = 'Payment not completed';
    message = 'PayPal did not complete this payment, so your tour is not booked.';
  } else if (status === 'refund_pending') {
    title = 'Refund processing';
    message =
      'PayPal confirmed your payment, but the tour filled up first. Your tour is not booked, and your full refund is processing.';
  } else if (status === 'refunded') {
    title = 'Payment refunded';
    message =
      'The tour filled up before your payment went through, so your tour is not booked. PayPal refunded your payment.';
  } else if (status === 'refund_failed') {
    title = 'Refund needs attention';
    message = `The tour filled up before your payment went through, and the automatic refund did not complete. Email ${SUPPORT_EMAIL} or call ${SUPPORT_PHONE} and we'll sort it out.`;
  }

  return (
    <main className='mx-auto flex min-h-[70vh] max-w-2xl items-center px-4 py-12'>
      <section className='w-full rounded-xl border border-border bg-white p-6 shadow-sm'>
        <p className='font-mono text-sm uppercase tracking-[0.18em] text-muted-foreground'>
          Checkout status
        </p>
        <h1 className='mt-3 text-2xl font-medium tracking-tight'>
          {title}
        </h1>
        <p className='mt-2 text-base text-muted-foreground'>{message}</p>

        <dl className='mt-6 space-y-3 rounded-lg bg-muted p-4 text-sm'>
          <div className='grid gap-1 sm:grid-cols-[auto_1fr] sm:gap-4'>
            <dt className='text-muted-foreground'>Tour</dt>
            <dd className='min-w-0 break-words font-medium sm:text-right'>{tour.name}</dd>
          </div>
          <div className='grid gap-1 sm:grid-cols-[auto_1fr] sm:gap-4'>
            <dt className='text-muted-foreground'>Date</dt>
            <dd className='min-w-0 break-words font-medium sm:text-right'>{checkoutAttempt.date}</dd>
          </div>
          <div className='grid gap-1 sm:grid-cols-[auto_1fr] sm:gap-4'>
            <dt className='text-muted-foreground'>Time</dt>
            <dd className='min-w-0 break-words font-medium sm:text-right'>{checkoutAttempt.time}</dd>
          </div>
          <div className='grid gap-1 sm:grid-cols-[auto_1fr] sm:gap-4'>
            <dt className='text-muted-foreground'>Guests</dt>
            <dd className='min-w-0 break-words font-medium sm:text-right'>{checkoutAttempt.guests}</dd>
          </div>
          <div className='grid gap-1 sm:grid-cols-[auto_1fr] sm:gap-4'>
            <dt className='text-muted-foreground'>Booking total</dt>
            <dd className='min-w-0 break-words font-medium sm:text-right'>{formatUsd(total)}</dd>
          </div>
        </dl>
      </section>
    </main>
  );
}
