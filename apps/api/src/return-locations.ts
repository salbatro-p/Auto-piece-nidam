import type { PoolClient } from 'pg';
import { type Actor, DomainError } from './db.js';

export type ReturnLocation = { binId: string; quantity: number };
type StockPair = { productId: string; warehouseId: string };
type PendingReturn = { id: string; product_id: string; warehouse_id: string; quantity: number; status: string };
type DocumentedLocation = ReturnLocation & { returnId: string; documentId: string };

/** Read under the warehouse balance lock whenever the result authorizes a mutation. */
export async function qualityState(c: Pick<PoolClient, 'query'>, actor: Actor, pair: StockPair) {
  const params = [actor.org_id, pair.productId, pair.warehouseId];
  const bins = (await c.query<{id:string; code:string; onHand:number; quarantine:number; protected:number}>(
    `WITH held AS (
       SELECT l.bin_id, sum(l.quantity)::integer AS units FROM returns r
       JOIN return_bin_locations l ON l.return_id=r.id
       WHERE r.org_id=$1 AND r.product_id=$2 AND r.warehouse_id=$3 AND r.status='QUARANTINE'
       GROUP BY l.bin_id
     )
     SELECT w.id,w.code,COALESCE(b.on_hand,0) AS "onHand",COALESCE(b.quarantine,0) AS quarantine,
            COALESCE(h.units,0) AS protected
     FROM warehouse_bins w LEFT JOIN bin_balances b ON b.bin_id=w.id AND b.product_id=$2
     LEFT JOIN held h ON h.bin_id=w.id WHERE w.org_id=$1 AND w.warehouse_id=$3
     ORDER BY w.is_default DESC,w.code`, params)).rows;
  const unlocated = (await c.query<{id:string;quantity:number}>(
    `SELECT r.id,r.quantity FROM returns r WHERE r.org_id=$1 AND r.product_id=$2 AND r.warehouse_id=$3
     AND r.status='QUARANTINE' AND NOT EXISTS (SELECT 1 FROM return_bin_locations l WHERE l.return_id=r.id)
     ORDER BY r.created_at,r.id`, params)).rows;
  return { bins, unlocated };
}

export async function requireFreeQuarantine(c: PoolClient, actor: Actor, pair: StockPair, binId: string, quantity: number) {
  const {bins,unlocated} = await qualityState(c,actor,pair);
  const bin = bins.find(b=>b.id===binId);
  if (!bin) throw new DomainError('NOT_FOUND',404);
  if (quantity>bin.quarantine) throw new DomainError('INSUFFICIENT_BIN_STOCK',409);
  if (unlocated.length) throw new DomainError('RETURN_LOCATION_REQUIRED',409);
  if (quantity>bin.quarantine-bin.protected) throw new DomainError('QUARANTINE_RESERVED_FOR_RETURN',409);
}

export async function saveReturnLocations(c: PoolClient, returnId: string, locations: ReturnLocation[], documentId: string) {
  for (const {binId,quantity} of locations)
    await c.query('INSERT INTO return_bin_locations(return_id,bin_id,quantity,document_id) VALUES($1,$2,$3,$4)',
      [returnId,binId,quantity,documentId]);
}

/** An unallocated legacy return has a known location only if the bin ledger still accounts for its intake. */
async function documentedPendingLocations(c: PoolClient, actor: Actor, r: PendingReturn) {
  const result = await c.query<DocumentedLocation>(
    `WITH intakes AS (
       SELECT r.id AS "returnId", r.quantity, m.bin_id AS "binId",
              m.quarantine_delta AS received, d.id AS "documentId", count(*) OVER (PARTITION BY r.id) AS legs
       FROM returns r
       JOIN business_documents d ON d.org_id=r.org_id AND d.kind='RETURN_INTAKE' AND d.data->>'returnId'=r.id::text
       JOIN bin_movements m ON m.document_id=d.id AND m.org_id=r.org_id AND m.product_id=r.product_id
       JOIN warehouse_bins b ON b.id=m.bin_id AND b.org_id=r.org_id AND b.warehouse_id=r.warehouse_id
       WHERE r.org_id=$1 AND r.product_id=$2 AND r.warehouse_id=$3 AND r.status='QUARANTINE'
         AND m.kind='RETURN_INTAKE' AND m.quarantine_delta>0
         AND NOT EXISTS (SELECT 1 FROM return_bin_locations l WHERE l.return_id=r.id)
     )
     SELECT "returnId", "binId", quantity, "documentId" FROM intakes i
     WHERE legs=1 AND received=quantity AND NOT EXISTS (
       SELECT 1 FROM bin_movements debit WHERE debit.bin_id=i."binId" AND debit.product_id=$2 AND debit.quarantine_delta<0
         AND NOT EXISTS (
           SELECT 1 FROM business_documents inspection JOIN return_bin_locations l
             ON l.return_id::text=inspection.data->>'returnId' AND l.bin_id=debit.bin_id AND l.quantity=-debit.quarantine_delta
           WHERE inspection.id=debit.document_id AND inspection.org_id=$1 AND inspection.kind='RETURN_INSPECTED'
             AND debit.kind='RETURN_INSPECTED' AND l.return_id<>i."returnId"
         )
     )`, [actor.org_id,r.product_id,r.warehouse_id]);
  return result.rows;
}

export async function validateReturnLocations(c: PoolClient, actor: Actor, r: PendingReturn, locations: ReturnLocation[], recorded?: DocumentedLocation[]) {
  if (locations.reduce((sum,l)=>sum+l.quantity,0)!==r.quantity)
    throw new DomainError('RETURN_LOCATION_QUANTITY',409);
  const proven = recorded ?? await documentedPendingLocations(c,actor,r);
  const own = proven.find(l=>l.returnId===r.id);
  if (own && (locations.length!==1 || locations[0]?.binId!==own.binId))
    throw new DomainError('RETURN_LOCATION_CONFLICT',409);
  const otherHolds = new Map<string,number>();
  for (const l of proven) {
    if (l.returnId!==r.id) otherHolds.set(l.binId,(otherHolds.get(l.binId)??0)+l.quantity);
  }
  const {bins} = await qualityState(c,actor,{productId:r.product_id,warehouseId:r.warehouse_id});
  for (const location of locations) {
    const b = bins.find(b=>b.id===location.binId);
    if (!b) throw new DomainError('NOT_FOUND',404);
    if (location.quantity>b.quarantine-b.protected-(otherHolds.get(b.id)??0))
      throw new DomainError('QUARANTINE_RESERVED_FOR_RETURN',409);
  }
}

export async function inspectionLocations(c: PoolClient, actor: Actor, r: PendingReturn) {
  const saved = (await c.query<ReturnLocation>(
    'SELECT bin_id AS "binId",quantity FROM return_bin_locations WHERE return_id=$1 ORDER BY bin_id',[r.id])).rows;
  if (saved.length) {
    if (saved.reduce((sum,l)=>sum+l.quantity,0)!==r.quantity) throw new DomainError('RETURN_LOCATION_QUANTITY',409);
    return saved;
  }
  const recorded = await documentedPendingLocations(c,actor,r);
  const own = recorded.find(l=>l.returnId===r.id);
  if (!own) throw new DomainError('RETURN_LOCATION_REQUIRED',409);
  const locations = [{binId:own.binId,quantity:own.quantity}];
  await validateReturnLocations(c,actor,r,locations,recorded);
  await saveReturnLocations(c,r.id,locations,own.documentId);
  return locations;
}
