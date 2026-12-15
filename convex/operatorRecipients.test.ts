import { describe, expect, it } from 'vitest';

import {
  addOperatorRecipient,
  listOperatorRecipients,
  MAX_OPERATOR_RECIPIENTS,
  removeOperatorRecipient,
} from './operatorRecipients';

type Row = { _id: string; email: string };

process.env.CONVEX_SERVER_SECRET = 'test-server-secret';

// Calls a server function's handler the way the app server does, with the server secret.
function handler<Args, Result>(fn: unknown) {
  const { _handler } = fn as { _handler: (ctx: never, args: object) => Promise<Result> };
  return (ctx: never, args: Args) =>
    _handler(ctx, { ...args, serverSecret: 'test-server-secret' });
}

const add = handler<
  { email: string; fallbackEmail?: string },
  { added: boolean; keptFallback?: string | null; reason?: string }
>(addOperatorRecipient);
const remove = handler<{ email: string }, boolean>(removeOperatorRecipient);
const list = handler<object, string[]>(listOperatorRecipients);

function fakeCtx() {
  let rows: Row[] = [];
  const db = {
    query: () => ({
      collect: async () => rows,
      withIndex: (_index: string, range: (q: { eq: (f: string, v: string) => string }) => string) => ({
        unique: async () => rows.find((row) => row.email === range({ eq: (_f, v) => v })) ?? null,
      }),
    }),
    insert: async (_table: string, doc: Omit<Row, '_id'>) => {
      rows = [...rows, { ...doc, _id: `recipient_${rows.length + 1}` }];
    },
    delete: async (id: string) => {
      rows = rows.filter((row) => row._id !== id);
    },
  };

  return { db } as never;
}

describe('operatorRecipients', () => {
  it('keeps the fallback on the first add, lowercases, rejects duplicates, and removes', async () => {
    const ctx = fakeCtx();
    const fallbackEmail = 'Owner@Example.com';

    await expect(add(ctx, { email: ' Guide@Example.com ', fallbackEmail })).resolves.toEqual({
      added: true,
      keptFallback: 'owner@example.com',
    });
    await expect(add(ctx, { email: 'GUIDE@example.com', fallbackEmail })).resolves.toEqual({
      added: false,
      reason: 'duplicate',
    });
    await expect(add(ctx, { email: 'desk@example.com', fallbackEmail })).resolves.toEqual({
      added: true,
      keptFallback: null,
    });
    await expect(list(ctx, {})).resolves.toEqual([
      'owner@example.com',
      'guide@example.com',
      'desk@example.com',
    ]);

    await expect(remove(ctx, { email: 'Guide@example.com' })).resolves.toBe(true);
    await expect(remove(ctx, { email: 'guide@example.com' })).resolves.toBe(false);
    await expect(list(ctx, {})).resolves.toEqual(['owner@example.com', 'desk@example.com']);
  });

  it('adds the fallback address once when it is the first add, and stops at the cap', async () => {
    const ctx = fakeCtx();

    await add(ctx, { email: 'owner@example.com', fallbackEmail: 'owner@example.com' });
    await expect(list(ctx, {})).resolves.toEqual(['owner@example.com']);

    for (let n = 2; n <= MAX_OPERATOR_RECIPIENTS; n++) await add(ctx, { email: `r${n}@example.com` });
    await expect(add(ctx, { email: 'extra@example.com' })).resolves.toEqual({
      added: false,
      reason: 'full',
    });
  });
});
