import { afterEach, describe, expect, it, vi } from 'vitest';

import { convexQuery } from '~/lib/convex.server';

import {
  createBookingCommunicationEmail,
  sendBookingCommunication,
  sendOperatorNotification,
} from './email';
import type { Booking, BookingId, CheckoutAttempt, CheckoutAttemptId, Tour, TourId } from './types';

const { sendMock, batchMock } = vi.hoisted(() => {
  const sendMock = vi.fn();
  const batchMock = vi.fn(async (emails: object[], _options?: object) => {
    const results = await Promise.all(emails.map((email) => sendMock(email)));
    return {
      data: {
        data: results.filter((result) => !result.error).map((result) => result.data),
        errors: results.flatMap((result, index) =>
          result.error ? [{ index, message: result.error.message }] : [],
        ),
      },
      error: null,
    };
  });
  return { sendMock, batchMock };
});

vi.mock('~/lib/convex.server', () => ({ convexQuery: vi.fn(async () => []) }));

vi.mock('resend', () => ({
  Resend: class {
    emails = { send: sendMock };
    batch = { send: batchMock };
  },
}));

const tour: Tour = {
  _id: 'tour_1' as TourId,
  _creationTime: 0,
  slug: 'savannah-food-tour',
  name: 'Savannah Food Tour',
  tagline: 'Taste Savannah',
  description: 'A food tour',
  longDescription: 'A longer food tour',
  duration: '2 hours',
  durationMinutes: 120,
  price: 99,
  maxGuests: 12,
  imageUrl: 'https://example.com/tour.jpg',
  category: 'Food',
  highlights: [],
  startTimes: ['10:00 AM'],
  meetingPoint: 'City Market',
  updatedAt: 0,
};

const checkoutAttempt: CheckoutAttempt = {
  _id: 'attempt_123' as CheckoutAttemptId,
  _creationTime: 0,
  tourId: tour._id,
  date: '2026-07-04',
  time: '10:00 AM',
  guests: 2,
  bookerName: 'Test Booker',
  bookerEmail: 'booker@example.com',
  unitPrice: 79,
  total: 158,
  currency: 'USD',
  paypalOrderId: 'ORDER123',
  paymentStatus: 'refund_pending',
  expiresAt: 0,
  accessTokenHash: 'attempt_hash',
  updatedAt: 0,
};

const booking: Booking = {
  _id: 'booking_123' as BookingId,
  _creationTime: 0,
  cancelled: null,
  date: checkoutAttempt.date,
  time: checkoutAttempt.time,
  guests: checkoutAttempt.guests,
  bookerName: checkoutAttempt.bookerName,
  bookerEmail: checkoutAttempt.bookerEmail,
  tourId: tour._id,
  checkoutAttemptId: checkoutAttempt._id,
  accessTokenHash: 'booking_hash',
  paypalCaptureId: 'CAPTURE123',
  paymentStatus: 'paid',
  updatedAt: 0,
};

const manageUrl = 'https://example.com/manage/booking_123?token=raw_token';
const newBooking = { checkoutAttempt, tour, bookingId: booking._id, manageUrl };
const paidBooking = { booking, tour, total: checkoutAttempt.total };

describe('Booking Communication email content', () => {
  it.each([undefined, [], ['<b>Ana</b>', 'Sam Lee']])('renders optional confirmation guest names %j', (guestNames) => {
    const email = createBookingCommunicationEmail('booking_communication', {
      ...newBooking,
      checkoutAttempt: { ...checkoutAttempt, guestNames },
    });

    if (guestNames?.length) {
      expect(email.text).toContain('Joining you: <b>Ana</b>, Sam Lee');
      expect(email.html).toContain('Joining you');
      expect(email.html).toContain('&lt;b&gt;Ana&lt;/b&gt;, Sam Lee');
      expect(email.html).not.toContain('<b>Ana</b>');
    } else {
      expect(email.text).not.toContain('Joining you');
      expect(email.html).not.toContain('Joining you');
    }
  });

  it('includes paid Booking details and private manage/cancel link', () => {
    const email = createBookingCommunicationEmail('booking_communication', newBooking);

    expect(email.subject).toBe('Your Savannah Food Tour is all set');
    expect(email.text).toContain(
      'Thank you so much for booking with Cinematic Sites of Savannah.',
    );
    expect(email.text).toContain('Date: July 4, 2026');
    expect(email.text).toContain('Time: 10:00 AM');
    expect(email.text).toContain('Party size: 2');
    expect(email.text).toContain('Total: $158.00');
    expect(email.text).toContain('Meeting point: City Market');
    expect(email.text).toContain(`Manage or cancel booking: ${manageUrl}`);
    expect(email.html).toContain('most iconic film locations and behind-the-scenes stories');
    expect(email.html).toContain('Cinematic Sites of Savannah Team');
    expect(email.html).toContain('Manage cancellation');
    expect(email.html).toContain(
      'src="https://cinematicsitesofsavannah.com/wp-content/uploads/2023/06/CSS-logo1.png"',
    );
    expect(email.html).toContain('alt="Cinematic Sites of Savannah"');
    expect(email.html).not.toContain('Booking Communication');
    expect(email.text).toContain(
      'Weather-Related Changes\nIf inclement weather or unsafe conditions require us to cancel a tour',
    );
    expect(email.text).toContain(
      '- No-shows: Reservations are non-refundable and cannot be rescheduled.',
    );
    expect(email.html).toContain('Rescheduling Policy</h2>');
    expect(email.text).not.toContain('Cancellation Policy');
  });

  it.each([
    [
      'capacity_refund',
      { checkoutAttempt, tour },
      'Savannah Food Tour refund requested',
      'tour filled before payment completed',
    ],
    [
      'cancellation_refund_requested',
      paidBooking,
      'Savannah Food Tour cancellation received',
      'Your booking is canceled',
      'Cancellation Policy\n\nWe understand that plans can change.',
    ],
    [
      'cancellation_refund_failed',
      paidBooking,
      'Savannah Food Tour cancellation needs support',
      'booking is still active. Please try again later, or email cinematicsitesofsavannah@gmail.com or call 912-644-0361',
    ],
    [
      'refund_failed',
      paidBooking,
      'Savannah Food Tour refund needs support',
      "PayPal let us know your refund didn't go through. Please email cinematicsitesofsavannah@gmail.com or call 912-644-0361",
    ],
    [
      'refund_failed',
      { checkoutAttempt, tour },
      'Savannah Food Tour refund needs support',
      "PayPal let us know your refund didn't go through",
    ],
  ] as const)('explains %s to the Booker with the amount they paid', (kind, records, subject, message, policy?: string) => {
    const email = createBookingCommunicationEmail(kind, records as never);

    expect(email.subject).toBe(subject);
    expect(email.text).toContain('Hi Test Booker,');
    expect(email.text).toContain(message);
    expect(email.text).toContain('Refund amount: $158.00');
    expect(email.text).not.toContain('Payment Status');
    expect(email.text).toContain(
      'Email: cinematicsitesofsavannah@gmail.com\nPhone: 912-644-0361',
    );
    expect(email.html).toContain('href="tel:+19126440361"');
    expect(email.html).toContain('alt="Cinematic Sites of Savannah"');
    expect(email.html).toContain('Hi Test Booker,');
    expect(email.html).toContain('$158.00</td>');
    expect(email.text.includes('Cancellation Policy')).toBe(Boolean(policy));
    if (policy) {
      expect(email.text).toContain(policy);
      expect(email.text).toContain(
        '- Within 24 hours of the scheduled tour: No refunds will be issued.',
      );
      expect(email.html).toContain(
        '<strong style="color:#171717;">No-shows:</strong> Guests who do not arrive',
      );
    }
  });
});

describe('Booking Communication sending', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    sendMock.mockReset();
    batchMock.mockClear();
    delete process.env.RESEND_API_KEY;
    delete process.env.RESEND_FROM_EMAIL;
    delete process.env.OPERATOR_EMAIL;
    delete process.env.BUSINESS_EMAIL;
    delete process.env.APP_ORIGIN;
  });

  function configure() {
    process.env.RESEND_API_KEY = 're_test';
    process.env.RESEND_FROM_EMAIL = 'tours@example.com';
    process.env.OPERATOR_EMAIL = 'operator@example.com';
    vi.spyOn(console, 'log').mockImplementation(() => {});
  }

  it.each([
    ['booking_communication', newBooking, true],
    ['cancellation_refund_requested', paidBooking, true],
    ['capacity_refund', { checkoutAttempt, tour }, false],
    ['cancellation_refund_failed', paidBooking, false],
    ['refund_failed', paidBooking, false],
  ] as const)('only BCCs the business on eligible Booker emails and replies go to support: %s', async (kind, records, bcc) => {
    configure();
    process.env.BUSINESS_EMAIL = 'cinematicsitesofsavannah@gmail.com';
    sendMock.mockResolvedValue({ data: { id: 'email_1' }, error: null });

    await sendBookingCommunication(kind, records as never);

    const [bookerEmail, ...operatorEmails] = sendMock.mock.calls.map(([email]) => email);
    expect(bookerEmail).toMatchObject({
      to: 'booker@example.com',
      replyTo: 'cinematicsitesofsavannah@gmail.com',
    });
    if (bcc) {
      expect(bookerEmail.bcc).toBe('cinematicsitesofsavannah@gmail.com');
    } else {
      expect(bookerEmail).not.toHaveProperty('bcc');
    }
    for (const operatorEmail of operatorEmails) {
      expect(operatorEmail).not.toHaveProperty('bcc');
    }
  });

  it('sends without a BCC or error when BUSINESS_EMAIL is unset', async () => {
    configure();
    delete process.env.BUSINESS_EMAIL;
    const consoleErrorMock = vi.spyOn(console, 'error').mockImplementation(() => {});
    sendMock.mockResolvedValue({ data: { id: 'email_1' }, error: null });

    await sendBookingCommunication('booking_communication', newBooking);

    expect(sendMock.mock.calls[0][0]).not.toHaveProperty('bcc');
    expect(consoleErrorMock).not.toHaveBeenCalled();
  });

  it.each([undefined, [], ['<b>Ana</b>', 'Sam Lee']])('renders optional operator guest names %j', async (guestNames) => {
    configure();
    sendMock.mockResolvedValue({ data: { id: 'email_1' }, error: null });
    await sendBookingCommunication('booking_communication', {
      ...newBooking,
      checkoutAttempt: { ...checkoutAttempt, guestNames },
    });
    const email = sendMock.mock.calls[1][0];

    if (guestNames?.length) {
      expect(email.text).toContain('Other guests: <b>Ana</b>, Sam Lee');
      expect(email.html).toContain('Other guests');
      expect(email.html).toContain('&lt;b&gt;Ana&lt;/b&gt;, Sam Lee');
      expect(email.html).not.toContain('<b>Ana</b>');
    } else {
      expect(email.text).not.toContain('Other guests');
      expect(email.html).not.toContain('Other guests');
    }
  });

  it('tells the operator about a new Booking with a console link and no manage link', async () => {
    configure();
    process.env.APP_ORIGIN = 'https://book.example.com';
    sendMock.mockResolvedValue({ data: { id: 'email_1' }, error: null });

    await sendBookingCommunication('booking_communication', newBooking);

    const [bookerEmail, operatorEmail] = sendMock.mock.calls.map(([email]) => email);

    expect(bookerEmail).toMatchObject({ to: 'booker@example.com' });
    expect(operatorEmail).toMatchObject({
      to: 'operator@example.com',
      subject: 'New Booking: Savannah Food Tour on July 4, 2026 at 10:00 AM',
    });
    expect(operatorEmail.text).toContain('Booker: Test Booker <booker@example.com>');
    expect(operatorEmail.text).toContain('Total: $158.00');
    expect(operatorEmail.text).toContain(
      'Open in the operator console: https://book.example.com/admin/bookings/booking_123',
    );
    expect(JSON.stringify(operatorEmail)).not.toContain('raw_token');
  });

  it('logs a Resend error result and alerts the operator without the manage link', async () => {
    configure();
    const consoleErrorMock = vi
      .spyOn(console, 'error')
      .mockImplementation(() => {});
    sendMock
      .mockResolvedValueOnce({
        data: null,
        error: { name: 'validation_error', message: 'Invalid `to` field' },
      })
      .mockRejectedValueOnce(new Error('Network down'));

    await expect(
      sendBookingCommunication('booking_communication', newBooking),
    ).resolves.toBeUndefined();

    expect(sendMock).toHaveBeenLastCalledWith(
      expect.objectContaining({
        to: 'operator@example.com',
        subject: expect.stringMatching(/^Booking email failed: /),
        text: expect.stringContaining('Booking ID: booking_123'),
      }),
    );
    expect(JSON.stringify(sendMock.mock.lastCall)).not.toContain('raw_token');
    expect(consoleErrorMock.mock.calls.map(([line]) => JSON.parse(line))).toMatchObject([
      {
        event: 'email.failed',
        type: 'booking_communication',
        bookingId: 'booking_123',
        error: { message: 'validation_error: Invalid `to` field' },
      },
      {
        event: 'email.failed',
        type: 'operator_booking_email_failed',
        bookingId: 'booking_123',
        error: { message: 'Network down' },
      },
    ]);
  });

  it('emails the Booker and the operator about a failed Checkout Attempt refund', async () => {
    configure();
    sendMock.mockResolvedValue({ data: { id: 'email_1' }, error: null });

    await sendBookingCommunication('refund_failed', { checkoutAttempt, tour });

    expect(sendMock.mock.calls.map(([{ to, subject }]) => [to, subject])).toEqual([
      ['booker@example.com', 'Savannah Food Tour refund needs support'],
      ['operator@example.com', 'Refund failed: Savannah Food Tour on July 4, 2026 at 10:00 AM'],
    ]);
    expect(sendMock.mock.lastCall?.[0].text).toContain('Checkout Attempt ID: attempt_123');
    expect(sendMock.mock.lastCall?.[0].text).not.toContain('operator console');
  });

  it('only emails the Booker about a requested cancellation refund', async () => {
    configure();
    sendMock.mockResolvedValue({ data: { id: 'email_1' }, error: null });

    await sendBookingCommunication('cancellation_refund_requested', paidBooking);

    expect(sendMock).toHaveBeenCalledOnce();
    expect(sendMock).toHaveBeenCalledWith(
      expect.objectContaining({ to: 'booker@example.com' }),
    );
  });

  it('emails each Operator recipient separately in one batch and logs a bad address', async () => {
    configure();
    vi.mocked(convexQuery).mockResolvedValueOnce(['owner@example.com', 'guide@example.com']);
    const consoleErrorMock = vi.spyOn(console, 'error').mockImplementation(() => {});
    sendMock
      .mockResolvedValueOnce({ data: null, error: { name: 'validation_error', message: 'bad' } })
      .mockResolvedValueOnce({ data: { id: 'email_2' }, error: null });

    await expect(sendOperatorNotification('booker_canceled', paidBooking)).resolves.toBe(false);

    expect(batchMock).toHaveBeenCalledOnce();
    expect(batchMock.mock.lastCall?.[1]).toEqual({ batchValidation: 'permissive' });
    expect(sendMock.mock.calls.map(([{ to, subject }]) => [to, subject])).toEqual([
      ['owner@example.com', 'Booking canceled: Savannah Food Tour on July 4, 2026 at 10:00 AM'],
      ['guide@example.com', 'Booking canceled: Savannah Food Tour on July 4, 2026 at 10:00 AM'],
    ]);
    expect(JSON.parse(consoleErrorMock.mock.calls[0][0])).toMatchObject({
      event: 'email.failed',
      recipient: 'owner@example.com',
      error: { message: 'bad' },
    });
  });

  it('logs a rejected Operator batch', async () => {
    configure();
    const consoleErrorMock = vi.spyOn(console, 'error').mockImplementation(() => {});
    batchMock.mockResolvedValueOnce({
      data: null,
      error: { name: 'rate_limit_exceeded', message: 'Too many requests' },
    } as never);

    await expect(sendOperatorNotification('booker_canceled', paidBooking)).resolves.toBe(false);

    expect(JSON.parse(consoleErrorMock.mock.calls[0][0])).toMatchObject({
      event: 'email.failed',
      type: 'operator_booker_canceled',
      error: { message: 'rate_limit_exceeded: Too many requests' },
    });
  });

  it('falls back to OPERATOR_EMAIL when the recipient list cannot load', async () => {
    configure();
    vi.mocked(convexQuery).mockRejectedValueOnce(new Error('Convex is down'));
    const consoleErrorMock = vi.spyOn(console, 'error').mockImplementation(() => {});
    sendMock.mockResolvedValue({ data: { id: 'email_1' }, error: null });

    await expect(sendOperatorNotification('booker_canceled', paidBooking)).resolves.toBe(true);

    expect(sendMock).toHaveBeenCalledWith(expect.objectContaining({ to: 'operator@example.com' }));
    expect(JSON.parse(consoleErrorMock.mock.calls[0][0])).toMatchObject({
      event: 'operator_recipients.failed',
      bookingId: 'booking_123',
    });
  });

  it('logs instead of sending an operator notification without OPERATOR_EMAIL', async () => {
    const consoleErrorMock = vi.spyOn(console, 'error').mockImplementation(() => {});

    await expect(sendOperatorNotification('booker_canceled', paidBooking)).resolves.toBe(false);

    expect(sendMock).not.toHaveBeenCalled();
    expect(JSON.parse(consoleErrorMock.mock.calls[0][0])).toMatchObject({
      event: 'email.failed',
      type: 'operator_booker_canceled',
      bookingId: 'booking_123',
    });
  });
});
