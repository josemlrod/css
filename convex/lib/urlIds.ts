import type { TableNames } from '../_generated/dataModel';
import type { QueryCtx } from '../_generated/server';

export async function getByUrlId<Table extends TableNames>(
  ctx: QueryCtx,
  table: Table,
  urlId: string,
) {
  const id = ctx.db.normalizeId(table, urlId);
  return id ? await ctx.db.get(table, id) : null;
}
