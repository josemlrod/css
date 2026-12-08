// The business's policies, as shown to Bookers. Each block has an optional heading, then
// paragraphs and/or labeled items.
export type PolicyBlock = {
  heading?: string;
  paragraphs?: string[];
  items?: [label: string, text: string][];
};

export type Policy = { title: string; blocks: PolicyBlock[] };

export const CANCELLATION_POLICY: Policy = {
  title: 'Cancellation Policy',
  blocks: [
    {
      paragraphs: [
        'We understand that plans can change. To ensure the best experience for all guests, Cinematic Sites of Savannah has the following cancellation and refund policy:',
      ],
    },
    {
      heading: 'Customer Cancellations',
      items: [
        ['More than 24 hours before the scheduled tour:', 'Full refund.'],
        ['Within 24 hours of the scheduled tour:', 'No refunds will be issued.'],
        [
          'No-shows:',
          'Guests who do not arrive for their scheduled tour will not receive a refund.',
        ],
      ],
    },
    {
      heading: 'Cancellations by Cinematic Sites of Savannah',
      paragraphs: [
        'If we need to cancel a scheduled tour for any reason, guests will have the option to reschedule for another available date or receive a full refund.',
      ],
    },
    {
      heading: 'Inclement Weather',
      paragraphs: [
        'If a tour must be canceled due to inclement weather or unsafe conditions, guests will receive a full refund.',
      ],
    },
    {
      paragraphs: [
        'By booking a tour with Cinematic Sites of Savannah, you acknowledge and agree to this cancellation and refund policy.',
        "Thank you for your understanding and for supporting Savannah's local film community!",
      ],
    },
  ],
};

export const RESCHEDULING_POLICY: Policy = {
  title: 'Rescheduling Policy',
  blocks: [
    {
      paragraphs: [
        'We understand that plans can change! If you are unable to attend your scheduled tour, we are happy to accommodate rescheduling requests whenever possible.',
      ],
      items: [
        [
          'More than 24 hours before the scheduled tour:',
          'Guests may request to reschedule their reservation at no additional charge, subject to availability.',
        ],
        [
          'Within 24 hours of the scheduled tour:',
          'Rescheduling requests cannot be guaranteed and are subject to availability. No refunds will be issued for cancellations or missed tours within this timeframe.',
        ],
        ['No-shows:', 'Reservations are non-refundable and cannot be rescheduled.'],
      ],
    },
    {
      heading: 'Rescheduling by Cinematic Sites of Savannah',
      paragraphs: [
        'If we need to reschedule a tour, guests will be contacted and offered an alternative date or a full refund.',
      ],
    },
    {
      heading: 'Weather-Related Changes',
      paragraphs: [
        'If inclement weather or unsafe conditions require us to cancel a tour, guests may choose to reschedule for another available date or receive a full refund.',
      ],
    },
    {
      paragraphs: [
        'Thank you for your flexibility and for choosing Cinematic Sites of Savannah!',
      ],
    },
  ],
};
