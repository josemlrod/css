import { beforeEach, describe, expect, it } from 'vitest';

import {
  deleteToursWithCheckoutHistory,
  getTourBySlug,
  seedTours,
  setTourDateBlocked,
} from './tours';

type TourRow = {
  _id: string;
  slug: string;
  name: string;
  price?: number;
  blockedDates?: string[];
  test?: boolean;
};

const seedHandler = (
  seedTours as unknown as {
    _handler: (ctx: never, args: { tours: Omit<TourRow, '_id'>[] }) => Promise<unknown>;
  }
)._handler;

const getTourBySlugHandler = (
  getTourBySlug as unknown as {
    _handler: (
      ctx: never,
      args: { slug: string; serverSecret: string },
    ) => Promise<TourRow | null>;
  }
)._handler;

type Eq = { eq: (field: unknown, value: string) => string; field: () => unknown };

type HistoryRow = {
  _id: string;
  table: 'bookings' | 'checkoutAttempts';
  tourId: string;
  paymentStatus?: string;
  paypalOrderId?: string | null;
};

function fakeCtx(history: Omit<HistoryRow, '_id'>[] = []) {
  const rows: TourRow[] = [];
  const historyRows: HistoryRow[] = history.map((row, i) => ({ ...row, _id: `history_${i}` }));
  const q: Eq = { eq: (_field, value) => value, field: () => null };
  const byValue = (table: string, value: string) => {
    const matches = () => historyRows.filter((row) => row.table === table && row.tourId === value);
    return {
      unique: async () => rows.find((row) => row.slug === value) ?? null,
      first: async () => matches()[0] ?? null,
      collect: async () => matches(),
    };
  };
  const db = {
    query: (table: string) => ({
      collect: async () => [...rows],
      withIndex: (_index: string, range: (q: Eq) => string) => byValue(table, range(q)),
      filter: (predicate: (q: Eq) => string) => byValue(table, predicate(q)),
    }),
    insert: async (_table: string, doc: Omit<TourRow, '_id'>) => {
      const _id = `tour_${rows.length + 1}`;
      rows.push({ ...doc, _id });
      return _id;
    },
    get: async (_table: string, id: string) => rows.find((row) => row._id === id) ?? null,
    patch: async (id: string, fields: Partial<TourRow>) => {
      Object.assign(rows.find((row) => row._id === id)!, fields);
    },
    delete: async (id: string) => {
      for (const table of [rows, historyRows] as { _id: string }[][]) {
        const index = table.findIndex((row) => row._id === id);
        if (index >= 0) table.splice(index, 1);
      }
    },
  };

  return { rows, historyRows, ctx: { db } as never };
}

describe('tours', () => {
  beforeEach(() => {
    process.env.CONVEX_SERVER_SECRET = 'test-server-secret';
  });

  it('reseeding updates tours in place, keeps IDs, blocked dates, and operator settings, and finds tours by slug', async () => {
    const { rows, ctx } = fakeCtx();

    await seedHandler(ctx, {
      tours: [
        { slug: 'food', name: 'Food Tour', price: 79 },
        { slug: 'ghost', name: 'Ghost Tour' },
      ],
    });
    const firstIds = rows.map((row) => row._id);
    rows[0].blockedDates = ['2026-12-25'];
    rows[0].price = 85;

    await seedHandler(ctx, {
      tours: [
        { slug: 'food', name: 'Food Tour v2', price: 79 },
        { slug: 'ghost', name: 'Ghost Tour' },
        { slug: 'river', name: 'River Tour', price: 45 },
      ],
    });

    expect(rows.map((row) => row._id)).toEqual([...firstIds, 'tour_3']);
    await expect(
      getTourBySlugHandler(ctx, { slug: 'food', serverSecret: 'test-server-secret' }),
    ).resolves.toMatchObject({
      _id: firstIds[0],
      name: 'Food Tour v2',
      price: 85,
      blockedDates: ['2026-12-25'],
    });
    expect(rows[2].price).toBe(45);
    await expect(
      getTourBySlugHandler(ctx, { slug: 'missing', serverSecret: 'test-server-secret' }),
    ).resolves.toBeNull();
  });

  it('reseeding removes tours missing from the catalog unless they have checkout history or are the test tour', async () => {
    const { rows, ctx } = fakeCtx([
      { table: 'checkoutAttempts', tourId: 'tour_2' },
      { table: 'bookings', tourId: 'tour_5' },
    ]);
    await seedHandler(ctx, {
      tours: [
        { slug: 'food', name: 'Food' },
        { slug: 'ghost', name: 'Ghost' },
        { slug: 'river', name: 'River' },
        { slug: 'test-tour', name: 'Test tour', test: true },
        { slug: 'forsyth', name: 'Forsyth' },
      ],
    });

    await expect(seedHandler(ctx, { tours: [{ slug: 'food', name: 'Food' }] })).resolves.toEqual({
      seeded: 1,
      removed: ['river'],
      keptWithHistory: ['ghost', 'forsyth'],
    });
    expect(rows.map((row) => row.slug)).toEqual(['food', 'ghost', 'test-tour', 'forsyth']);
  });

  it('deletes named tours with their Bookings and Checkout Attempts but refuses the test tour and payments in progress', async () => {
    const { rows, historyRows, ctx } = fakeCtx([
      { table: 'bookings', tourId: 'tour_1', paymentStatus: 'paid' },
      { table: 'checkoutAttempts', tourId: 'tour_1', paymentStatus: 'paid' },
      { table: 'checkoutAttempts', tourId: 'tour_1', paymentStatus: 'expired', paypalOrderId: null },
      { table: 'checkoutAttempts', tourId: 'tour_2', paymentStatus: 'pending' },
      { table: 'checkoutAttempts', tourId: 'tour_4', paymentStatus: 'expired', paypalOrderId: 'order' },
      { table: 'checkoutAttempts', tourId: 'tour_5', paymentStatus: 'expired', paypalOrderId: null },
    ]);
    await seedHandler(ctx, {
      tours: [
        { slug: 'ghost', name: 'Ghost' },
        { slug: 'food', name: 'Food' },
        { slug: 'test-tour', name: 'Test tour', test: true },
        { slug: 'river', name: 'River' },
        { slug: 'tails', name: 'Tails' },
      ],
    });
    const deleteHandler = (deleteToursWithCheckoutHistory as unknown as {
      _handler: (
        ctx: never,
        args: { slugs: string[]; includeUnrefundedPayments?: boolean },
      ) => Promise<unknown>;
    })._handler;

    await expect(deleteHandler(ctx, { slugs: ['ghost'] })).rejects.toThrow('history_0 is paid. Pass');
    await expect(
      deleteHandler(ctx, { slugs: ['food'], includeUnrefundedPayments: true }),
    ).rejects.toThrow('history_3 is pending');
    await expect(deleteHandler(ctx, { slugs: ['river'] })).rejects.toThrow('history_4 is expired. Pass');
    await expect(deleteHandler(ctx, { slugs: ['tails'] })).resolves.toEqual([
      { slug: 'tails', bookings: 0, checkoutAttempts: 1 },
    ]);
    await expect(
      deleteHandler(ctx, { slugs: ['ghost', 'missing'], includeUnrefundedPayments: true }),
    ).resolves.toEqual([
      { slug: 'ghost', bookings: 1, checkoutAttempts: 2 },
    ]);
    expect(rows.map((row) => row.slug)).toEqual(['food', 'test-tour', 'river']);
    expect(historyRows.map((row) => row.tourId)).toEqual(['tour_2', 'tour_4']);
    await expect(deleteHandler(ctx, { slugs: ['test-tour'] })).rejects.toThrow('test tour');
  });

  it('closes and reopens a date on the chosen tours', async () => {
    const { rows, ctx } = fakeCtx();
    await seedHandler(ctx, { tours: [{ slug: 'food', name: 'Food' }, { slug: 'ghost', name: 'Ghost' }] });
    rows[0].blockedDates = ['2026-12-31'];
    const setBlocked = (setTourDateBlocked as unknown as {
      _handler: (ctx: never, args: object) => Promise<number>;
    })._handler;
    const args = { tourIds: ['tour_1', 'tour_2', 'missing'], serverSecret: 'test-server-secret' };

    await setBlocked(ctx, { ...args, date: '2026-12-25', blocked: true });
    expect(rows.map((row) => row.blockedDates)).toEqual([['2026-12-25', '2026-12-31'], ['2026-12-25']]);

    await setBlocked(ctx, { ...args, date: '2026-12-25', blocked: false });
    expect(rows.map((row) => row.blockedDates)).toEqual([['2026-12-31'], []]);
  });
});
