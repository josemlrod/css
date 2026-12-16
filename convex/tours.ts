import { v } from 'convex/values';

import { internalMutation } from './_generated/server';
import { serverMutation, serverQuery } from './lib/serverFunctions';

const tourFields = {
  slug: v.string(),
  name: v.string(),
  tagline: v.string(),
  description: v.string(),
  longDescription: v.string(),
  duration: v.string(),
  durationMinutes: v.number(),
  price: v.number(),
  maxGuests: v.number(),
  imageUrl: v.string(),
  category: v.string(),
  highlights: v.array(v.string()),
  startTimes: v.array(v.string()),
  meetingPoint: v.string(),
};

export const getTours = serverQuery({
  args: {},
  handler: async (ctx) => {
    const tours = await ctx.db.query('tours').collect();
    return tours;
  },
});

export const getTourBySlug = serverQuery({
  args: { slug: v.string() },
  handler: async (ctx, { slug }) => {
    return await ctx.db
      .query('tours')
      .withIndex('by_slug', (q) => q.eq('slug', slug))
      .unique();
  },
});

export const seedTours = internalMutation({
  args: {
    tours: v.array(v.object(tourFields)),
  },
  handler: async (ctx, { tours }) => {
    for (const tour of tours) {
      const existingTour = await ctx.db
        .query('tours')
        .withIndex('by_slug', (q) => q.eq('slug', tour.slug))
        .unique();

      if (existingTour) {
        const {
          price: _price,
          maxGuests: _maxGuests,
          startTimes: _startTimes,
          meetingPoint: _meetingPoint,
          ...content
        } = tour;
        await ctx.db.patch(existingTour._id, { ...content, updatedAt: Date.now() });
      } else {
        await ctx.db.insert('tours', { ...tour, updatedAt: Date.now() });
      }
    }

    const catalogSlugs = new Set(tours.map((tour) => tour.slug));
    const removed: string[] = [];
    const keptWithHistory: string[] = [];

    for (const tour of await ctx.db.query('tours').collect()) {
      if (tour.test || catalogSlugs.has(tour.slug)) continue;

      const booking = await ctx.db
        .query('bookings')
        .withIndex('by_tour_date_time_cancelled', (q) => q.eq('tourId', tour._id))
        .first();
      const history =
        booking ??
        (await ctx.db
          .query('checkoutAttempts')
          .filter((q) => q.eq(q.field('tourId'), tour._id))
          .first());

      if (history) {
        keptWithHistory.push(tour.slug);
      } else {
        await ctx.db.delete(tour._id);
        removed.push(tour.slug);
      }
    }

    return { seeded: tours.length, removed, keptWithHistory };
  },
});

const IN_FLIGHT_PAYMENT = new Set(['pending', 'refund_pending']);

export const deleteToursWithCheckoutHistory = internalMutation({
  args: {
    slugs: v.array(v.string()),
    includeUnrefundedPayments: v.optional(v.boolean()),
  },
  handler: async (ctx, { slugs, includeUnrefundedPayments }) => {
    const deleted = [];

    for (const slug of slugs) {
      const tour = await ctx.db
        .query('tours')
        .withIndex('by_slug', (q) => q.eq('slug', slug))
        .unique();

      if (!tour) continue;
      if (tour.test) throw new Error(`Refusing to delete the test tour: ${slug}`);

      const bookings = await ctx.db
        .query('bookings')
        .withIndex('by_tour_date_time_cancelled', (q) => q.eq('tourId', tour._id))
        .collect();
      const checkoutAttempts = await ctx.db
        .query('checkoutAttempts')
        .filter((q) => q.eq(q.field('tourId'), tour._id))
        .collect();

      const inFlight = [...bookings, ...checkoutAttempts].find((row) =>
        IN_FLIGHT_PAYMENT.has(row.paymentStatus ?? 'paid'),
      );
      const unrefunded = includeUnrefundedPayments
        ? undefined
        : (bookings.find((row) => row.paymentStatus !== 'refunded') ??
          checkoutAttempts.find(
            (row) =>
              row.paymentStatus === 'refund_failed' ||
              (row.paymentStatus === 'expired' && row.paypalOrderId !== null),
          ));
      const blocker = inFlight ?? unrefunded;

      if (blocker) {
        throw new Error(
          `Refusing to delete ${slug}: ${blocker._id} is ${blocker.paymentStatus ?? 'paid'}${
            inFlight ? '' : '. Pass includeUnrefundedPayments to delete it anyway'
          }`,
        );
      }

      for (const row of [...bookings, ...checkoutAttempts]) await ctx.db.delete(row._id);
      await ctx.db.delete(tour._id);
      deleted.push({ slug, bookings: bookings.length, checkoutAttempts: checkoutAttempts.length });
    }

    return deleted;
  },
});

export const seedTestTour = internalMutation({
  args: {},
  handler: async (ctx) => {
    const existingTour = await ctx.db
      .query('tours')
      .withIndex('by_slug', (q) => q.eq('slug', 'test-tour'))
      .unique();

    if (existingTour) return existingTour._id;

    return await ctx.db.insert('tours', {
      slug: 'test-tour',
      name: 'Test tour',
      tagline: 'For Operators testing production',
      description: 'A $1 tour for testing Bookings, cancellations, refunds, and emails.',
      longDescription: 'A $1 tour for testing Bookings, cancellations, refunds, and emails.',
      duration: '1 hour',
      durationMinutes: 60,
      price: 1,
      maxGuests: 10,
      imageUrl: '/tours/trolley.jpg',
      category: 'Test',
      highlights: ['Real PayPal payment', 'Full refund on cancel'],
      startTimes: ['9:00 AM', '12:00 PM', '3:00 PM', '6:00 PM'],
      meetingPoint: 'Nowhere. This tour does not run.',
      test: true,
      updatedAt: Date.now(),
    });
  },
});

export const updateTourSettings = serverMutation({
  args: {
    id: v.id('tours'),
    price: v.number(),
    maxGuests: v.number(),
    startTimes: v.array(v.string()),
    meetingPoint: v.string(),
  },
  handler: async (ctx, { id, ...settings }) => {
    await ctx.db.patch(id, { ...settings, updatedAt: Date.now() });
    return id;
  },
});

export const setTourDateBlocked = serverMutation({
  args: {
    tourIds: v.array(v.id('tours')),
    date: v.string(),
    blocked: v.boolean(),
  },
  handler: async (ctx, { tourIds, date, blocked }) => {
    for (const id of tourIds) {
      const tour = await ctx.db.get('tours', id);
      if (!tour) continue;

      const rest = (tour.blockedDates ?? []).filter((d) => d !== date);

      await ctx.db.patch(id, {
        blockedDates: blocked ? [...rest, date].sort() : rest,
        updatedAt: Date.now(),
      });
    }

    return tourIds.length;
  },
});
