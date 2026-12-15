import { v } from 'convex/values';

import { serverMutation, serverQuery } from './lib/serverFunctions';

function normalize(email: string) {
  return email.trim().toLowerCase();
}

export const listOperatorRecipients = serverQuery({
  args: {},
  handler: async (ctx) => {
    const rows = await ctx.db.query('operatorRecipients').collect();
    return rows.map((row) => row.email);
  },
});

// An add to an empty list also inserts `fallbackEmail` (the app's OPERATOR_EMAIL). While the list is
// empty that address gets every Operator email, so it keeps getting them after the add.
export const addOperatorRecipient = serverMutation({
  args: { email: v.string(), fallbackEmail: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const email = normalize(args.email);
    const existing = await ctx.db.query('operatorRecipients').collect();

    if (existing.some((row) => row.email === email)) {
      return { added: false as const };
    }

    const fallbackEmail = args.fallbackEmail && normalize(args.fallbackEmail);
    const keptFallback =
      existing.length === 0 && fallbackEmail && fallbackEmail !== email ? fallbackEmail : null;

    if (keptFallback) await ctx.db.insert('operatorRecipients', { email: keptFallback });
    await ctx.db.insert('operatorRecipients', { email });

    return { added: true as const, keptFallback };
  },
});

export const removeOperatorRecipient = serverMutation({
  args: { email: v.string() },
  handler: async (ctx, args) => {
    const row = await ctx.db
      .query('operatorRecipients')
      .withIndex('by_email', (q) => q.eq('email', normalize(args.email)))
      .unique();

    if (!row) return false;

    await ctx.db.delete(row._id);
    return true;
  },
});
