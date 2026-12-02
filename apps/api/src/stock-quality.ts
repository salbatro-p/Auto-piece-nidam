import type { FastifyInstance } from 'fastify';
import type { Pool } from 'pg';
import { z } from 'zod';
import { type AuthedRequest, requirePermission } from './auth.js';
import { document, DomainError, outbox, warehouseScope } from './db.js';
import { lockBalances, movement, mutation } from './inventory.js';
import { qualityState, requireFreeQuarantine, saveReturnLocations, validateReturnLocations } from './return-locations.js';

const uuid = z.string().uuid().toLowerCase();
const quantity = z.number().int().positive().max(1_000_000);
const reason = z.string().trim().min(3).max(300);
const pair = z.object({productId:uuid,warehouseId:uuid}).strict();
const operation = pair.extend({binId:uuid,quantity,reason});

export function registerStockQuality(app: FastifyInstance, pool: Pool) {
  app.get('/api/inventory/quality', async (request) => {
    const {actor} = request as AuthedRequest;
    requirePermission(actor,'receive');
    const selected = pair.parse(request.query);
    warehouseScope(actor, selected.warehouseId);
    const valid = await pool.query(`SELECT COALESCE(s.on_hand-s.reserved,0) AS available
      FROM products p JOIN warehouses w ON w.org_id=p.org_id
      LEFT JOIN inventory_balances s ON s.product_id=p.id AND s.warehouse_id=w.id
      WHERE p.org_id=$1 AND p.id=$2 AND w.id=$3`, [actor.org_id,selected.productId,selected.warehouseId]);
    if (!valid.rowCount) throw new DomainError('NOT_FOUND',404);
    return {...selected,available:valid.rows[0].available,...await qualityState(pool,actor,selected)};
  });

  mutation(app,pool,'/api/inventory/quality/hold','receive',operation,async(c,actor,d,req)=>{
    await lockBalances(c,actor,[d]);
    const id = await document(c,actor,'QUALITY_HOLD',d);
    await movement(c,actor,id,d.productId,d.warehouseId,'QUALITY_HOLD',req.id,{
      binId:d.binId,onHand:-d.quantity,quarantine:d.quantity,
    });
    await outbox(c,actor,'StockHeld',id,d);
    return {id,status:'QUARANTINE'};
  });

  mutation(app,pool,'/api/inventory/quality/dispose','approve',
    operation.extend({condition:z.enum(['SELLABLE','DAMAGED'])}),async(c,actor,d,req)=>{
      await lockBalances(c,actor,[d]);
      await requireFreeQuarantine(c,actor,d,d.binId,d.quantity);
      const id = await document(c,actor,'QUALITY_DISPOSITION',d);
      await movement(c,actor,id,d.productId,d.warehouseId,'QUALITY_DISPOSITION',req.id,{
        binId:d.binId,quarantine:-d.quantity,
        ...(d.condition==='SELLABLE'?{onHand:d.quantity}:{damaged:d.quantity}),
      });
      await outbox(c,actor,'StockInspected',id,d);
      return {id,status:d.condition};
  });

  mutation(app,pool,'/api/inventory/returns/:id/locate','approve',z.object({
    confirmed:z.literal(true), reason,
    locations:z.array(z.object({binId:uuid,quantity}).strict()).min(1).max(100)
      .refine(rows=>new Set(rows.map(b=>b.binId)).size===rows.length),
  }).strict(),async(c,actor,d,req)=>{
    const returnId=uuid.parse((req.params as {id:string}).id);
    const r=(await c.query('SELECT * FROM returns WHERE id=$1 AND org_id=$2 FOR UPDATE',[returnId,actor.org_id])).rows[0];
    if (!r) throw new DomainError('NOT_FOUND',404);
    warehouseScope(actor,r.warehouse_id);
    if (r.status!=='QUARANTINE') throw new DomainError('ALREADY_PROCESSED',409);
    await lockBalances(c,actor,[{productId:r.product_id,warehouseId:r.warehouse_id}]);
    if ((await c.query('SELECT 1 FROM return_bin_locations WHERE return_id=$1',[returnId])).rowCount)
      throw new DomainError('ALREADY_PROCESSED',409);
    await validateReturnLocations(c,actor,r,d.locations);
    const id=await document(c,actor,'RETURN_LOCATED',{returnId,...d});
    await saveReturnLocations(c,returnId,d.locations,id);
    await outbox(c,actor,'ReturnLocated',id,{returnId,locations:d.locations});
    return {id,status:'COMPLETED'};
  });
}
