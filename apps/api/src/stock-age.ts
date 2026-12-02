import type { Pool } from 'pg';
import type { Actor } from './db.js';

/** References held at the start of the window, available now, with no counter sale since. */
export async function stockAge(pool: Pool, actor: Pick<Actor, 'org_id' | 'warehouse_ids'>, since: Date | string) {
  const result = await pool.query(
    `WITH ledger AS (
       SELECT product_id,
              coalesce(sum(on_hand_delta) FILTER (WHERE created_at <= $3), 0) AS opening,
              bool_or(on_hand_delta > 0 AND created_at <= $3) AS has_history,
              bool_or(kind = 'SALE' AND on_hand_delta < 0 AND created_at > $3) AS sold
       FROM stock_movements
       WHERE org_id = $1 AND (cardinality($2::uuid[]) = 0 OR warehouse_id = ANY($2))
       GROUP BY product_id
     ), available AS (
       SELECT product_id, sum(on_hand - reserved) AS pieces
       FROM inventory_balances
       WHERE org_id = $1 AND (cardinality($2::uuid[]) = 0 OR warehouse_id = ANY($2))
       GROUP BY product_id
     ), eligible AS (
       SELECT p.sku, a.pieces
       FROM ledger l JOIN available a USING (product_id) JOIN products p ON p.id = l.product_id
       WHERE p.org_id = $1 AND p.status = 'ACTIVE_INTERNAL' AND l.opening > 0 AND NOT l.sold AND a.pieces > 0
     )
     SELECT EXISTS (SELECT 1 FROM ledger WHERE has_history) AS "historyAvailable",
            (SELECT count(*)::integer FROM eligible) AS total,
            (SELECT coalesce(json_agg(r ORDER BY r.pieces DESC, r.sku), '[]'::json)
             FROM (SELECT sku, pieces FROM eligible ORDER BY pieces DESC, sku LIMIT 5) r) AS examples`,
    [actor.org_id, actor.warehouse_ids, since],
  );
  const { historyAvailable, total, examples } = result.rows[0];
  return {
    historyAvailable: Boolean(historyAvailable),
    slowMoving: historyAvailable ? Number(total) : null,
    slowMovingExamples: examples as { sku: string; pieces: number }[],
  };
}
