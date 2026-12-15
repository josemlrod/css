import { Resend } from 'resend';

import {
  CANCELLATION_POLICY,
  RESCHEDULING_POLICY,
  type Policy,
} from '~/lib/booking-policies';
import { SUPPORT_EMAIL, SUPPORT_PHONE, SUPPORT_PHONE_HREF } from '~/lib/contact';
import { convexQuery } from '~/lib/convex.server';
import { logError, logEvent } from '~/lib/log';
import type { Booking, CheckoutAttempt, Tour } from '~/lib/types';

import { api } from '../../convex/_generated/api';

type BookerDetails = Pick<
  Booking,
  'bookerName' | 'bookerEmail' | 'date' | 'time' | 'guests' | 'guestNames'
>;

type BookingRecords = {
  booking: BookerDetails & Pick<Booking, '_id'>;
  tour: Pick<Tour, 'name'>;
  total: number;
};
type CheckoutAttemptRecords = {
  checkoutAttempt: BookerDetails & Pick<CheckoutAttempt, '_id' | 'total'>;
  tour: Pick<Tour, 'name'>;
};
type NewBookingRecords = {
  checkoutAttempt: BookerDetails & Pick<CheckoutAttempt, 'total'>;
  tour: Pick<Tour, 'name' | 'meetingPoint'>;
  bookingId: string;
  manageUrl: string;
};

type CommunicationRecords = BookingRecords | CheckoutAttemptRecords;

type RecordsByKind = {
  booking_communication: NewBookingRecords;
  capacity_refund: CheckoutAttemptRecords;
  cancellation_refund_requested: BookingRecords;
  cancellation_refund_failed: BookingRecords;
  refund_failed: CommunicationRecords;
};

type CommunicationKind = keyof RecordsByKind;

type Communication = {
  to: string;
  bookerName: string;
  tourName: string;
  date: string;
  time: string;
  guests: number;
  guestNames: string[];
  total: number;
};

type NewBookingCommunication = Communication & { meetingPoint: string; cancelUrl: string };

const supportContact = `email ${SUPPORT_EMAIL} or call ${SUPPORT_PHONE}`;

type EmailRecord = { bookingId: string } | { checkoutAttemptId: string };

function fromRecords(records: CommunicationRecords | NewBookingRecords): {
  communication: Communication;
  record: EmailRecord;
} {
  const [details, total, record] =
    'booking' in records
      ? [records.booking, records.total, { bookingId: records.booking._id }]
      : [
          records.checkoutAttempt,
          records.checkoutAttempt.total,
          'bookingId' in records
            ? { bookingId: records.bookingId }
            : { checkoutAttemptId: records.checkoutAttempt._id },
        ];

  return {
    communication: {
      to: details.bookerEmail,
      bookerName: details.bookerName,
      tourName: records.tour.name,
      date: details.date,
      time: details.time,
      guests: details.guests,
      guestNames: details.guestNames ?? [],
      total,
    },
    record,
  };
}

type Email = { subject: string; text: string; html?: string };

const currency = new Intl.NumberFormat('en-US', {
  style: 'currency',
  currency: 'USD',
});

function formatDate(date: string) {
  return new Date(`${date}T00:00:00`).toLocaleDateString('en-US', {
    month: 'long',
    day: 'numeric',
    year: 'numeric',
  });
}

function requireEnv(name: string) {
  const value = process.env[name];

  if (!value) {
    throw new Error(`${name} is required`);
  }

  return value;
}

function escapeHtml(value: string) {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function policyText({ title, blocks }: Policy) {
  const sections = blocks.map(({ heading, paragraphs = [], items = [] }) => {
    const body = [...paragraphs, items.map(([label, text]) => `- ${label} ${text}`).join('\n')]
      .filter(Boolean)
      .join('\n\n');

    return heading ? `${heading}\n${body}` : body;
  });

  return [title, ...sections].join('\n\n');
}

function policyHtml({ title, blocks }: Policy) {
  const text = 'font-size:14px;line-height:1.6;color:#404040;';
  const sections = blocks.map(
    ({ heading, paragraphs = [], items = [] }) =>
      `${heading ? `<h3 style="margin:16px 0 0;font-size:15px;line-height:1.4;color:#171717;">${escapeHtml(heading)}</h3>` : ''}${paragraphs
        .map((paragraph) => `<p style="margin:8px 0 0;${text}">${escapeHtml(paragraph)}</p>`)
        .join('')}${
        items.length
          ? `<ul style="margin:8px 0 0;padding-left:20px;">${items
              .map(
                ([label, value]) =>
                  `<li style="margin:4px 0 0;${text}"><strong style="color:#171717;">${escapeHtml(label)}</strong> ${escapeHtml(value)}</li>`,
              )
              .join('')}</ul>`
          : ''
      }`,
  );

  return `<div style="margin-top:28px;padding-top:20px;border-top:1px solid #e5e5e5;">
      <h2 style="margin:0;font-size:18px;line-height:1.3;color:#123449;">${escapeHtml(title)}</h2>
      ${sections.join('\n      ')}
    </div>`;
}

const contactHeading = 'Questions? Contact Cinematic Sites of Savannah';

// Every Booker email ends with the policy it carries, if any, then how to reach the business.
function bookerFooterText(policy?: Policy) {
  return `${policy ? `\n\n${policyText(policy)}` : ''}

${contactHeading}
Email: ${SUPPORT_EMAIL}
Phone: ${SUPPORT_PHONE}`;
}

function bookerFooterHtml(policy?: Policy) {
  return `${policy ? policyHtml(policy) : ''}
    <div style="margin-top:28px;padding-top:20px;border-top:1px solid #e5e5e5;font-size:14px;line-height:1.6;color:#404040;">
      <p style="margin:0;font-weight:600;color:#171717;">${contactHeading}</p>
      <p style="margin:4px 0 0;">Email: <a href="mailto:${SUPPORT_EMAIL}" style="color:#123449;">${SUPPORT_EMAIL}</a><br />
      Phone: <a href="${SUPPORT_PHONE_HREF}" style="color:#123449;">${SUPPORT_PHONE}</a></p>
    </div>`;
}

function newBookingText(booking: NewBookingCommunication) {
  return `Hi there! Thank you so much for booking with Cinematic Sites of Savannah. We're excited to have you join us!

Your tour is all set, and we can't wait to share Savannah's most iconic film locations and behind-the-scenes stories with you. If you have any questions before the tour, need directions, or have special requests, feel free to reach out anytime.

Tour: ${booking.tourName}
Date: ${formatDate(booking.date)}
Time: ${booking.time}
Party size: ${booking.guests}${booking.guestNames.length ? `\nJoining you: ${booking.guestNames.join(', ')}` : ''}
Total: ${currency.format(booking.total)}
Meeting point: ${booking.meetingPoint}

We look forward to exploring the city with you and giving you a fun, memorable experience!

See you soon,
Cinematic Sites of Savannah Team

Manage or cancel booking: ${booking.cancelUrl}${bookerFooterText(RESCHEDULING_POLICY)}`;
}

// The branded frame every Booker email shares: logo header, white card, orange closing bar.
function bookerEmailHtml(title: string, content: string) {
  const escapedTitle = escapeHtml(title);

  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>${escapedTitle}</title>
  </head>
  <body style="margin:0;background:#f7f7f7;color:#171717;font-family:Arial,sans-serif;">
    <div style="display:none;max-height:0;overflow:hidden;">
      ${escapedTitle}.
    </div>

    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f7f7f7;padding:32px 16px;">
      <tr>
        <td align="center">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;background:#ffffff;border:1px solid #e5e5e5;border-radius:14px;overflow:hidden;">
            <tr>
              <td align="center" style="padding:26px 28px 20px;background:#123449;">
                <img src="https://cinematicsitesofsavannah.com/wp-content/uploads/2023/06/CSS-logo1.png" width="270" alt="Cinematic Sites of Savannah" style="display:block;width:270px;max-width:100%;height:auto;border:0;border-radius:4px;" />
              </td>
            </tr>

            <tr>
              <td style="padding:28px 32px;">
                ${content}
              </td>
            </tr>

            <tr>
              <td style="height:7px;background:#dc7b32;font-size:0;line-height:0;">&nbsp;</td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`;
}

// The heading, greeting, and message that open every Booker email.
function bookerIntroHtml(heading: string, greeting: string, message: string) {
  return `<h1 style="margin:0;color:#123449;font-size:30px;line-height:1.15;font-weight:700;">
                  ${escapeHtml(heading)}
                </h1>
                <p style="margin:13px 0 0;font-size:16px;line-height:1.65;color:#171717;">
                  ${escapeHtml(greeting)}
                </p>
                <p style="margin:18px 0 22px;font-size:15px;line-height:1.65;color:#404040;">
                  ${escapeHtml(message)}
                </p>`;
}

// The tour name over its details. The last row is the amount, shown larger.
function tourDetailsHtml(tourName: string, rows: [label: string, value: string][]) {
  const cells = rows
    .map(([label, value], index) => {
      const last = index === rows.length - 1;
      const border = last ? '' : 'border-bottom:1px solid #e5e5e5;';
      const valueStyle = last ? 'font-size:20px;font-weight:700;' : 'font-weight:600;font-size:14px;';

      return `<tr>
                    <td style="padding:16px;${border}color:#737373;font-size:14px;">${escapeHtml(label)}</td>
                    <td align="right" style="padding:16px;${border}${valueStyle}color:#171717;">${escapeHtml(value)}</td>
                  </tr>`;
    })
    .join('\n                  ');

  return `<h2 style="margin:0 0 16px;font-size:18px;line-height:1.3;color:#171717;">
                  ${escapeHtml(tourName)}
                </h2>

                <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border:1px solid #e5e5e5;border-radius:8px;background:#ffffff;">
                  ${cells}
                </table>`;
}

function whenRows(booking: Communication): [string, string][] {
  return [
    ['Date', formatDate(booking.date)],
    ['Time', booking.time],
    ['Party size', `${booking.guests} ${booking.guests === 1 ? 'guest' : 'guests'}`],
  ];
}

function newBookingHtml(booking: NewBookingCommunication) {
  return bookerEmailHtml(
    `Your ${booking.tourName} is all set`,
    `${bookerIntroHtml(
      'Your tour is all set',
      "Hi there! Thank you so much for booking with Cinematic Sites of Savannah. We're excited to have you join us!",
      "Your tour is all set, and we can't wait to share Savannah's most iconic film locations and behind-the-scenes stories with you. If you have any questions before the tour, need directions, or have special requests, feel free to reach out anytime.",
    )}

                ${tourDetailsHtml(booking.tourName, [
                  ...whenRows(booking),
                  ...(booking.guestNames.length
                    ? [['Joining you', booking.guestNames.join(', ')] as [string, string]]
                    : []),
                  ['Total', currency.format(booking.total)],
                ])}

                <div style="margin-top:18px;padding:18px;border-radius:8px;background:#b7d1dc;border:1px solid #a8c5d1;">
                  <p style="margin:0 0 6px;font-size:12px;letter-spacing:0.12em;text-transform:uppercase;color:#123449;">
                    Meeting point
                  </p>
                  <p style="margin:0;font-size:16px;line-height:1.5;font-weight:600;color:#171717;">
                    ${escapeHtml(booking.meetingPoint)}
                  </p>
                </div>

                <p style="margin:24px 0 0;font-size:16px;line-height:1.6;color:#171717;">
                  We look forward to exploring the city with you and giving you a fun, memorable experience!
                </p>
                <p style="margin:16px 0 0;font-size:16px;line-height:1.6;color:#171717;">
                  See you soon,<br />
                  Cinematic Sites of Savannah Team
                </p>

                <div style="margin-top:26px;">
                  <p style="margin:16px 0 0;font-size:14px;color:#737373;line-height:1.5;">
                    Need to cancel? <a href="${escapeHtml(booking.cancelUrl)}" style="color:#123449;font-weight:600;">Manage cancellation</a>
                  </p>
                </div>
                ${bookerFooterHtml(RESCHEDULING_POLICY)}`,
  );
}

function newBookingEmail(booking: NewBookingCommunication) {
  return {
    subject: `Your ${booking.tourName} is all set`,
    text: newBookingText(booking),
    html: newBookingHtml(booking),
  };
}

// Refund and cancellation notices: what happened, then the tour and the amount refunded.
function refundNoticeEmail(
  booking: Communication,
  { subject, heading, message, policy }: {
    subject: string;
    heading: string;
    message: string;
    policy?: Policy;
  },
): Email {
  const fullSubject = `${booking.tourName} ${subject}`;
  const greeting = `Hi ${booking.bookerName},`;

  return {
    subject: fullSubject,
    text: `${greeting}

${message}

Tour: ${booking.tourName}
Date: ${formatDate(booking.date)}
Time: ${booking.time}
Party size: ${booking.guests}
Refund amount: ${currency.format(booking.total)}${bookerFooterText(policy)}`,
    html: bookerEmailHtml(
      fullSubject,
      `${bookerIntroHtml(heading, greeting, message)}

                ${tourDetailsHtml(booking.tourName, [
                  ...whenRows(booking),
                  ['Refund amount', currency.format(booking.total)],
                ])}
                ${bookerFooterHtml(policy)}`,
    ),
  };
}

function capacityRefundEmail(booking: Communication) {
  return refundNoticeEmail(booking, {
    subject: 'refund requested',
    heading: 'Refund requested',
    message:
      'Your selected tour filled before payment completed. We requested a full refund to your original payment method.',
  });
}

function cancellationRefundRequestedEmail(booking: Communication) {
  return refundNoticeEmail(booking, {
    subject: 'cancellation received',
    heading: 'Booking canceled',
    message: 'Your booking is canceled. We requested a full refund to your original payment method.',
    policy: CANCELLATION_POLICY,
  });
}

function cancellationRefundFailedEmail(booking: Communication) {
  return refundNoticeEmail(booking, {
    subject: 'cancellation needs support',
    heading: 'Cancellation needs support',
    message: `We couldn't process your refund, so your booking is still active. Please try again later, or ${supportContact} and we'll help.`,
  });
}

function refundFailedEmail(booking: Communication) {
  return refundNoticeEmail(booking, {
    subject: 'refund needs support',
    heading: 'Refund needs support',
    message: `PayPal let us know your refund didn't go through. Please ${supportContact} and we'll sort it out.`,
  });
}

type OperatorEvent =
  | 'new_booking'
  | 'booking_email_failed'
  | 'booker_canceled'
  | 'cancellation_refund_failed'
  | 'capacity_refund'
  | 'refund_failed'
  | 'refund_record_failed';

const operatorEvents: Record<
  OperatorEvent,
  { subject: string; message: (record: EmailRecord) => string }
> = {
  new_booking: {
    subject: 'New Booking',
    message: () => 'A new Booking just came in. The Booker has their confirmation email.',
  },
  booking_email_failed: {
    subject: 'Booking email failed',
    message: () =>
      'The Booking email for this new Booking could not be sent. The Booker has no link to manage or cancel online, so please contact them directly.',
  },
  booker_canceled: {
    subject: 'Booking canceled',
    message: () =>
      'The Booker canceled online. PayPal is refunding the full amount, and their spots are open again.',
  },
  cancellation_refund_failed: {
    subject: 'Cancellation needs you',
    message: () =>
      "The Booker tried to cancel, but PayPal didn't accept the refund, so the Booking is still active. Cancel and refund it from the operator console, or contact the Booker.",
  },
  capacity_refund: {
    subject: 'Tour full, payment refunded',
    message: () =>
      'This time slot filled before the payment finished, so no Booking was made. We requested a full refund and emailed the Booker.',
  },
  refund_failed: {
    subject: 'Refund failed',
    message: (record) =>
      'bookingId' in record
        ? 'PayPal says the refund for this canceled Booking failed. Retry it from the operator console, or refund in PayPal.'
        : "This time slot filled before the payment finished, so no Booking was made, but PayPal didn't accept the refund. Refund the Booker in PayPal and let them know.",
  },
  refund_record_failed: {
    subject: 'Refund not saved',
    message: (record) =>
      'bookingId' in record
        ? "PayPal accepted the refund and we emailed the Booker, but the Booking couldn't be updated, so the console still shows its old status. Open it and run the same cancel or retry again. PayPal returns the same refund instead of a second one."
        : "This time slot filled before the payment finished, so no Booking was made. PayPal accepted the refund and we emailed the Booker, but the Checkout Attempt couldn't be updated with it. Check the refund in PayPal.",
  },
};

function operatorBookingUrl(bookingId: string) {
  const path = `/admin/bookings/${bookingId}`;
  const origin = process.env.APP_ORIGIN;

  return origin ? new URL(path, origin).toString() : path;
}

function createOperatorNotificationEmail(
  event: OperatorEvent,
  booking: Communication,
  record: EmailRecord,
) {
  const { subject, message } = operatorEvents[event];
  const consoleUrl =
    'bookingId' in record ? operatorBookingUrl(record.bookingId) : null;
  const details: [string, string][] = [
    'bookingId' in record
      ? ['Booking ID', record.bookingId]
      : ['Checkout Attempt ID', record.checkoutAttemptId],
    ['Booker', `${booking.bookerName} <${booking.to}>`],
    ['Tour', booking.tourName],
    ['Date', formatDate(booking.date)],
    ['Time', booking.time],
    ['Party size', String(booking.guests)],
    ...((event === 'new_booking' || event === 'booking_email_failed') && booking.guestNames.length
      ? [['Other guests', booking.guestNames.join(', ')] as [string, string]]
      : []),
    ['Total', currency.format(booking.total)],
  ];
  const fullSubject = `${subject}: ${booking.tourName} on ${formatDate(booking.date)} at ${booking.time}`;
  const rows = details
    .map(
      ([label, value], index) => `<tr>
                  <td style="padding:10px 14px;${index ? 'border-top:1px solid #e5e5e5;' : ''}color:#737373;font-size:14px;">${label}</td>
                  <td align="right" style="padding:10px 14px;${index ? 'border-top:1px solid #e5e5e5;' : ''}font-size:14px;font-weight:600;color:#171717;">${escapeHtml(value)}</td>
                </tr>`,
    )
    .join('\n                ');

  return {
    subject: fullSubject,
    text: `${message(record)}

${details.map(([label, value]) => `${label}: ${value}`).join('\n')}${
      consoleUrl ? `\n\nOpen in the operator console: ${consoleUrl}` : ''
    }`,
    html: `<!doctype html>
<html lang="en">
  <head><meta charset="utf-8" /><title>${escapeHtml(fullSubject)}</title></head>
  <body style="margin:0;background:#f7f7f7;color:#171717;font-family:Arial,sans-serif;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="padding:24px 16px;">
      <tr>
        <td align="center">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#ffffff;border:1px solid #e5e5e5;border-radius:12px;">
            <tr>
              <td style="padding:24px;">
                <p style="margin:0;font-size:12px;letter-spacing:0.12em;text-transform:uppercase;color:#737373;">Operator</p>
                <h1 style="margin:6px 0 0;font-size:22px;line-height:1.25;color:#123449;">${escapeHtml(subject)}</h1>
                <p style="margin:10px 0 18px;font-size:15px;line-height:1.55;color:#404040;">${escapeHtml(message(record))}</p>
                <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border:1px solid #e5e5e5;border-radius:8px;">
                ${rows}
                </table>${
                  consoleUrl
                    ? `
                <a href="${escapeHtml(consoleUrl)}" style="display:inline-block;margin-top:18px;padding:10px 16px;border-radius:6px;background:#123449;color:#ffffff;font-size:14px;font-weight:600;text-decoration:none;">Open in the operator console</a>`
                    : ''
                }
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`,
  };
}

async function sendEmail(
  type: string,
  record: EmailRecord,
  to: string,
  email: Email,
  bcc?: string,
) {
  try {
    const resend = new Resend(requireEnv('RESEND_API_KEY'));
    const { error } = await resend.emails.send({
      from: requireEnv('RESEND_FROM_EMAIL'),
      to,
      ...(bcc ? { bcc } : {}),
      ...email,
    });

    if (!error) {
      logEvent('email.sent', { type, ...record });
      return true;
    }

    logError('email.failed', new Error(`${error.name}: ${error.message}`), {
      type,
      ...record,
    });
  } catch (error) {
    logError('email.failed', error, { type, ...record });
  }

  return false;
}

async function notifyOperator(
  event: OperatorEvent,
  communication: Communication,
  record: EmailRecord,
) {
  const type = `operator_${event}`;
  const recipients = await operatorRecipients(type, record);

  if (!recipients.length) {
    logError('email.failed', new Error('No Operator email recipients or OPERATOR_EMAIL'), {
      type,
      ...record,
    });
    return false;
  }

  const email = createOperatorNotificationEmail(event, communication, record);

  try {
    const from = requireEnv('RESEND_FROM_EMAIL');
    // One email per recipient, so recipients don't see each other's addresses, sent as one
    // batch request to stay under Resend's rate limit. Permissive validation fails only the
    // bad addresses instead of the whole batch.
    const { data, error } = await new Resend(requireEnv('RESEND_API_KEY')).batch.send(
      recipients.map((to) => ({ from, to, ...email })),
      { batchValidation: 'permissive' },
    );

    if (error) throw new Error(`${error.name}: ${error.message}`);

    for (const { index, message } of data.errors) {
      logError('email.failed', new Error(message), {
        type,
        ...record,
        recipient: recipients[index],
      });
    }
    if (data.data.length) logEvent('email.sent', { type, ...record, count: data.data.length });

    return data.errors.length === 0;
  } catch (error) {
    logError('email.failed', error, { type, ...record });
    return false;
  }
}

// The recipients Operators manage at /admin/notifications. While that list is empty, or
// Convex can't be reached, OPERATOR_EMAIL gets the email. With OPERATOR_EMAIL unset too,
// notifyOperator only logs.
async function operatorRecipients(type: string, record: EmailRecord) {
  try {
    const recipients = await convexQuery(api.operatorRecipients.listOperatorRecipients, {});
    if (recipients.length) return recipients;
  } catch (error) {
    logError('operator_recipients.failed', error, { type, ...record });
  }

  const fallback = process.env.OPERATOR_EMAIL;
  return fallback ? [fallback] : [];
}

export async function sendOperatorNotification(
  event: OperatorEvent,
  records: CommunicationRecords,
) {
  const { communication, record } = fromRecords(records);

  return notifyOperator(event, communication, record);
}

const bookerEmails: {
  [K in CommunicationKind]: (communication: Communication, records: RecordsByKind[K]) => Email;
} = {
  booking_communication: (communication, { tour, manageUrl }) =>
    newBookingEmail({ ...communication, meetingPoint: tour.meetingPoint, cancelUrl: manageUrl }),
  capacity_refund: capacityRefundEmail,
  cancellation_refund_requested: cancellationRefundRequestedEmail,
  cancellation_refund_failed: cancellationRefundFailedEmail,
  refund_failed: refundFailedEmail,
};

const operatorAlerts: Partial<Record<CommunicationKind, OperatorEvent>> = {
  capacity_refund: 'capacity_refund',
  cancellation_refund_failed: 'cancellation_refund_failed',
  refund_failed: 'refund_failed',
};

const businessBccKinds: readonly CommunicationKind[] = [
  'booking_communication',
  'cancellation_refund_requested',
];

export function createBookingCommunicationEmail<K extends CommunicationKind>(
  kind: K,
  records: RecordsByKind[K],
) {
  return bookerEmails[kind](fromRecords(records).communication, records);
}

export async function sendBookingCommunication<K extends CommunicationKind>(
  kind: K,
  records: RecordsByKind[K],
) {
  const { communication, record } = fromRecords(records);
  const sent = sendEmail(
    kind,
    record,
    communication.to,
    bookerEmails[kind](communication, records),
    businessBccKinds.includes(kind) ? process.env.BUSINESS_EMAIL : undefined,
  );
  const alert = operatorAlerts[kind];

  if (kind === 'booking_communication') {
    await notifyOperator(
      (await sent) ? 'new_booking' : 'booking_email_failed',
      communication,
      record,
    );
    return;
  }

  await Promise.all([sent, alert && notifyOperator(alert, communication, record)]);
}
