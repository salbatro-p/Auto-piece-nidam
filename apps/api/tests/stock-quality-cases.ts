import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import type {Pool} from 'pg';
import {document,ORG_ID,transaction,type Actor} from '../src/db.js';
import {postBinDeltas} from '../src/bins.js';
import {lockBalances,movement} from '../src/inventory.js';

type Result = {statusCode:number;body:string;json():any};
type Fixture<S> = {
  owner:S;warehouse:S;sales:S;pool:Pool;counter:string;
  request:(s:S,method:'GET'|'POST',url:string,body?:Record<string,any>,key?:ReturnType<typeof randomUUID>)=>PromiseLike<Result>;
  product:(stock?:number)=>Promise<{id:string}>;
};
function ok(r:Result){assert.equal(r.statusCode,200,r.body);return r.json();}

export async function stockQualityCases<S extends {id:string}>(f:Fixture<S>) {
  const {request,owner,sales,warehouse,counter:warehouseId,pool}=f;
  const {id:productId}=await f.product(7);
  const pair={productId,warehouseId},reason='Isolated quality inspection';
  const shelf=ok(await request(owner,'POST','/api/bins',{warehouseId,code:'QA-'+randomUUID()})).id;
  const bins=async(id=productId)=>ok(await request(owner,'GET','/api/bins?productId='+id+'&warehouseId='+warehouseId)).items as any[];
  const receiving=(await bins()).find(b=>b.isDefault).id;
  const body={...pair,binId:receiving,quantity:1,reason};
  const hold='/api/inventory/quality/hold', dispose='/api/inventory/quality/dispose';
  const quantity=2;
  const sale=ok(await request(sales,'POST','/api/sales',{warehouseId,lines:[{productId,quantity}],locale:'ar'}));
  const returned=ok(await request(sales,'POST','/api/inventory/returns',{...pair,saleId:sale.id,binId:shelf,quantity:1,reason}));
  ok(await request(sales,'POST','/api/inventory/reservations',{warehouseId,lines:[{productId,quantity:4}]}));
  assert.equal((await request(warehouse,'POST',hold,{...body,quantity:2})).json().code,'INSUFFICIENT_STOCK');
  assert.equal((await request(sales,'POST',hold,body)).statusCode,403);
  assert.equal((await request(warehouse,'POST',dispose,{...body,condition:'DAMAGED'})).statusCode,403);
  const key=randomUUID();
  const held=await Promise.all([request(warehouse,'POST',hold,body,key),request(warehouse,'POST',hold,body,key)]);
  assert.equal(ok(held[0]!).id,ok(held[1]!).id);
  ok(await request(warehouse,'POST','/api/inventory/receipts',{...pair,binId:shelf,quantity:3,unit:'PCS',condition:'QUARANTINE',reference:'QUALITY-'+randomUUID()}));
  const transfer={...pair,fromBinId:shelf,toBinId:receiving,condition:'QUARANTINE',quantity:2,reason};
  ok(await request(warehouse,'POST','/api/inventory/bin-transfers',transfer));
  const decisions=await Promise.all(['SELLABLE','DAMAGED'].map(condition=>request(owner,'POST',dispose,{...body,binId:shelf,condition})));
  assert.deepEqual(decisions.map(r=>r.statusCode).sort(),[200,409]);
  assert.equal(decisions.find(r=>r.statusCode===409)!.json().code,'QUARANTINE_RESERVED_FOR_RETURN');
  assert.equal((await request(warehouse,'POST','/api/inventory/bin-transfers',{...transfer,quantity:1})).json().code,'QUARANTINE_RESERVED_FOR_RETURN');
  const before=(await bins()).find(b=>b.id===shelf);
  ok(await request(owner,'POST','/api/inventory/returns/'+returned.id+'/inspect',{condition:'DAMAGED'}));
  const after=(await bins()).find(b=>b.id===shelf);
  assert.equal(after.quarantine,0);assert.equal(after.damaged,before.damaged+1);
  const dispositionKey=randomUUID(), disposition={...body,condition:'SELLABLE'};
  const releases=await Promise.all([request(owner,'POST',dispose,disposition,dispositionKey),request(owner,'POST',dispose,disposition,dispositionKey)]);
  assert.equal(ok(releases[0]!).id,ok(releases[1]!).id);
  assert.equal((await request(owner,'POST',dispose,{...disposition,condition:'DAMAGED'},dispositionKey)).json().code,'IDEMPOTENCY_CONFLICT');
  const recorded=(await pool.query('SELECT data FROM business_documents WHERE id=$1',[releases[0]!.json().id])).rows[0].data;
  assert.equal(recorded.reason,reason);assert.equal(recorded.binId,receiving);

  for (const ambiguous of [false,true]) {
    const totalReturned=3;
    const {id:oldProduct}=await f.product(totalReturned), oldPair={productId:oldProduct,warehouseId};
    const oldSale=ok(await request(sales,'POST','/api/sales',{warehouseId,lines:[{productId:oldProduct,quantity:totalReturned}],locale:'fr'}));
    const returnId=randomUUID();
    const siblingId=randomUUID();
    // Exercise legacy rows without allocation records, including an ambiguous split and a documented sibling.
    await transaction(pool,async c=>{
      const actor:Actor={id:owner.id,org_id:ORG_ID,name:'QA',role:'owner',locale:'en',warehouse_ids:[],permissions:[]};
      await lockBalances(c,actor,[oldPair]);
      await c.query('UPDATE sale_lines SET returned=$3 WHERE sale_id=$1 AND product_id=$2',[oldSale.id,oldProduct,totalReturned]);
      await c.query('INSERT INTO returns(id,org_id,sale_id,product_id,warehouse_id,quantity,reason,actor_id) VALUES($1,$2,$3,$4,$5,2,$6,$7)',
        [returnId,ORG_ID,oldSale.id,oldProduct,warehouseId,reason,owner.id]);
      const doc=await document(c,actor,'RETURN_INTAKE',{returnId,...oldPair});
      await movement(c,actor,doc,oldProduct,warehouseId,'RETURN_INTAKE','quality-fixture',{quarantine:2});
      if(ambiguous){
        const move=await document(c,actor,'BIN_TRANSFER',{...oldPair,reason});
        await postBinDeltas(c,actor,move,oldProduct,warehouseId,'BIN_TRANSFER_OUT',{binId:receiving,quarantine:-1});
        await postBinDeltas(c,actor,move,oldProduct,warehouseId,'BIN_TRANSFER_IN',{binId:shelf,quarantine:1});
      }
      await c.query('INSERT INTO returns(id,org_id,sale_id,product_id,warehouse_id,quantity,reason,actor_id) VALUES($1,$2,$3,$4,$5,1,$6,$7)',
        [siblingId,ORG_ID,oldSale.id,oldProduct,warehouseId,reason,owner.id]);
      const sibling=await document(c,actor,'RETURN_INTAKE',{returnId:siblingId,...oldPair});
      await movement(c,actor,sibling,oldProduct,warehouseId,'RETURN_INTAKE','quality-fixture',{
        quarantine:1,binId:ambiguous?shelf:receiving,
      });
    });
    const path='/api/inventory/returns/'+returnId;
    if(ambiguous){
      assert.equal((await request(owner,'POST',path+'/inspect',{condition:'SELLABLE'})).json().code,'RETURN_LOCATION_REQUIRED');
      assert.equal((await request(owner,'POST',dispose,{...body,...oldPair,condition:'DAMAGED'})).json().code,'RETURN_LOCATION_REQUIRED');
      const locations=[{binId:shelf.toUpperCase(),quantity:1},{binId:receiving.toUpperCase(),quantity:1}];
      const confirmation={confirmed:true,locations,reason:'Physically counted at both bins'};
      assert.equal((await request(warehouse,'POST',path+'/locate',confirmation)).statusCode,403);
      assert.equal((await request(owner,'POST',path+'/locate',{...confirmation,confirmed:false})).statusCode,400);
      assert.equal((await request(owner,'POST',path+'/locate',{...confirmation,locations:locations.slice(0,1)})).json().code,'RETURN_LOCATION_QUANTITY');
      // The shelf physically holds two units, but the sibling's immutable intake already accounts for one.
      assert.equal((await bins(oldProduct)).find(b=>b.id===shelf).quarantine,2);
      assert.equal((await request(owner,'POST',path+'/locate',{...confirmation,locations:[{binId:shelf,quantity:2}]})).json().code,'QUARANTINE_RESERVED_FOR_RETURN');
      const locationKey=randomUUID();
      assert.equal(ok(await request(owner,'POST',path+'/locate',confirmation,locationKey)).id,
        ok(await request(owner,'POST',path+'/locate',confirmation,locationKey)).id);
    }else{
      // Another supplier unit on a different shelf does not override either customer's recorded intake.
      ok(await request(warehouse,'POST','/api/inventory/receipts',{...oldPair,binId:shelf,quantity:1,unit:'PCS',condition:'QUARANTINE',reference:'QA-'+randomUUID()}));
      const alternate={confirmed:true,reason:'Double-check this shelf',locations:[{binId:shelf,quantity:1}]};
      assert.equal((await request(owner,'POST','/api/inventory/returns/'+siblingId+'/locate',alternate)).json().code,'RETURN_LOCATION_CONFLICT');
    }
    ok(await request(owner,'POST',path+'/inspect',{condition:'SELLABLE'}));
    // A fully attributed inspection must not erase the sibling's immutable evidence on a shared shelf.
    ok(await request(owner,'POST','/api/inventory/returns/'+siblingId+'/inspect',{condition:'SELLABLE'}));
    if(!ambiguous){
      ok(await request(owner,'POST',dispose,{...oldPair,binId:shelf,quantity:1,reason,condition:'DAMAGED'}));
    }
    const balances=await bins(oldProduct);
    assert.equal(balances.find(b=>b.id===receiving).onHand,ambiguous?1:3);
    assert.equal(balances.find(b=>b.id===shelf).onHand,ambiguous?2:0);
    assert.equal(balances.reduce((s,b)=>s+b.quarantine,0),0);
  }
  for(const route of ['/api/bins/reconciliation','/api/inventory/reconciliation'])
    assert.equal(ok(await request(owner,'GET',route)).balanced,true);
}
