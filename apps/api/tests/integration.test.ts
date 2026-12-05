import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { Pool } from 'pg';
import type { FastifyInstance } from 'fastify';
import { createApp } from '../src/app.js';
import { migrate } from '../src/migrate.js';
import { seed } from '../src/seed.js';
import { totp } from '../src/auth.js';
import { expireReservations } from '../src/inventory.js';
import { stockAge } from '../src/stock-age.js';
import { processOutbox } from '../src/worker.js';
import { processImportChunk } from '../src/imports.js';
import { ORG_ID, transaction, hash } from '../src/db.js';
import {parse as parseCsv} from 'csv-parse/sync';
import sharp from 'sharp';
import {zipSync,strToU8} from 'fflate';
import {ImageArchive} from '../../business/src/image-manifest.js';
import moment from 'moment-timezone';
import { processCatalogFeed } from '../src/catalog-feeds.js';
import { processOriginalVisual } from '../src/original-visuals.js';
import { stockQualityCases } from './stock-quality-cases.js';

type Session = { cookie: string; csrf: string; id: string };
let app: FastifyInstance, pool: Pool, maintenance: Pool;
let owner: Session, sales: Session, warehouse: Session, curator: Session, auditor: Session;
let counter: string, depot: string, sourceId: string;
const databaseName = `autoparts_test_${Date.now()}_${process.pid}`;
const observations: { id: string; status: string; durationMs: number }[] = [];
const started = new Date().toISOString();
const localUrl = new URL(process.env.DATABASE_URL!);
const evidencePath = 'docs/evidence/api-integration.json';

test('Stock quality protects reserved units, return bins and legacy physical reconciliation',
  ()=>measured('STOCK-QUALITY',()=>stockQualityCases({owner,sales,warehouse,pool,counter,request,product})));

test('Offline password confirmation checks the current session without rotating or exposing its credentials',async()=>{
  const before=(await request(owner,'GET','/api/me')).json();
  assert.equal((await app.inject({method:'POST',url:'/api/auth/verify-password',payload:{password:process.env.DEMO_PASSWORD}})).statusCode,401);
  assert.equal((await app.inject({method:'POST',url:'/api/auth/verify-password',headers:{cookie:owner.cookie},payload:{password:process.env.DEMO_PASSWORD}})).statusCode,403);
  const confirmed=await request(owner,'POST','/api/auth/verify-password',{password:process.env.DEMO_PASSWORD});
  assert.equal(confirmed.statusCode,200,confirmed.body);
  assert.deepEqual(confirmed.json(),{valid:true});
  assert.equal(confirmed.headers['set-cookie'],undefined);
  assert.equal((await request(owner,'POST','/api/auth/verify-password',{password:'wrong offline password'})).statusCode,401);
  const after=(await request(owner,'GET','/api/me')).json();
  assert.equal(after.user.id,before.user.id);
  assert.equal(after.csrfToken,before.csrfToken);
});

test('Offline receipt browsing retains exact saved amounts and warehouse authorization',async()=>{
  const part=await product(4);
  const counterSale=await request(owner,'POST','/api/sales',{warehouseId:counter,lines:[{productId:part.id,quantity:1}],locale:'ar'});
  assert.equal(counterSale.statusCode,200,counterSale.body);
  const receive=await request(owner,'POST','/api/inventory/receipts',{productId:part.id,warehouseId:depot,quantity:2,unit:'PCS',reference:'OFFLINE-'+randomUUID()});
  assert.equal(receive.statusCode,200,receive.body);
  const depotSale=await request(owner,'POST','/api/sales',{warehouseId:depot,lines:[{productId:part.id,quantity:1}],locale:'fr'});
  assert.equal(depotSale.statusCode,200,depotSale.body);
  const url='/api/offline/sales?afterId=00000000-0000-0000-0000-000000000000';
  assert.equal((await app.inject({url})).statusCode,401);
  assert.equal((await request(curator,'GET',url)).statusCode,403);
  const records=await request(sales,'GET',url);
  assert.equal(records.statusCode,200,records.body);
  const rows=records.json().items;
  assert.ok(rows.some((sale:any)=>sale.id===counterSale.json().id));
  assert.ok(!rows.some((sale:any)=>sale.id===depotSale.json().id));
  const receipt=rows.find((sale:any)=>sale.id===counterSale.json().id);
  const original=(await request(owner,'GET','/api/sales/'+receipt.id)).json();
  for(const field of ['id','totalMinor','taxMinor','subtotalMinor','createdAt','taxConfigured'])
    assert.equal(receipt[field],original[field]);
  assert.deepEqual(receipt.lines,original.lines);
  const next=(await request(sales,'GET','/api/offline/sales?afterId='+rows[rows.length-1].id)).json();
  assert.deepEqual(next.items,[]);
});

test('Offline photographs require an explicit current permission and retain attribution and expiry',async()=>{
  const p=await product(0,{manufacturerPartNo:'OFFLINE-PHOTO'});
  for(const allowed of [false,true]){
    const until=new Date(Date.now()+3600000).toISOString();
    const licenseBody={name:'Offline synthetic photo '+allowed,sourceType:'COMPANY',termsVersion:'Offline QA',
      proof:'Original synthetic pixel test fixture. Internal encrypted offline use explicitly reviewed.',
      internalDisplayPermitted:true,offlineDisplayPermitted:allowed,publicDisplayPermitted:false,
      attributionText:'QA fixture author',expiresAt:until};
    const license=await request(owner,'POST','/api/media/licenses',licenseBody);
    assert.equal(license.statusCode,200,license.body);
    const bytes=await sharp({create:{width:480,height:360,channels:3,background:allowed?'#72468f':'#72478f'}}).png().toBuffer();
    const staged=await request(owner,'POST','/api/media/stage',{productId:p.id,kind:'COMPANY_ORIGINAL_PHOTO',sku:p.data.sku,
      manufacturerBrand:p.data.brand,manufacturerPartNumber:'OFFLINE-PHOTO',licenseId:license.json().id,mime:'image/png',
      data:bytes.toString('base64'),applicability:{},viewAngle:'Synthetic offline test'});
    assert.equal(staged.statusCode,200,staged.body);
    const id=staged.json().id;
    assert.equal((await request(owner,'GET','/api/media/'+id+'?size=thumbnail&offline=true')).statusCode,409);
    const review=await request(owner,'POST','/api/media/'+id+'/review',{version:1,state:'APPROVED_INTERNAL',
      note:'Original fixture reviewed for exact test reference and recorded rights.',physicalMatchConfirmed:true,applicabilityConfirmed:true});
    assert.equal(review.statusCode,200,review.body);
    const offline=await request(sales,'GET','/api/media/'+id+'?size=thumbnail&offline=true');
    assert.equal(offline.statusCode,allowed?200:409);
    if(allowed){
      assert.equal(offline.headers['x-autoparts-offline-allowed'],'1');
      assert.equal(offline.headers['x-autoparts-offline-until'],until);
      assert.equal(decodeURIComponent(String(offline.headers['x-autoparts-attribution'])),'QA fixture author');
      assert.equal((await request(owner,'GET','/api/media/'+id+'?size=source&offline=true')).statusCode,409);
      assert.equal((await request(owner,'POST','/api/media/licenses/'+license.json().id+'/update',{...licenseBody,version:1,revoked:true})).statusCode,200);
      assert.equal((await request(sales,'GET','/api/media/'+id+'?size=thumbnail&offline=true')).statusCode,409);
    }
  }
  const invalid=await request(owner,'POST','/api/media/licenses',{name:'Invalid offline grant',sourceType:'COMPANY',
    termsVersion:'QA',proof:'Synthetic policy check only.',internalDisplayPermitted:false,offlineDisplayPermitted:true,publicDisplayPermitted:false});
  assert.equal(invalid.json().code,'MEDIA_RIGHTS_BLOCKED');
  assert.equal((await balance(p.id)).on_hand,0);
});

test('Stock aging uses scoped opening stock, recent sales and current availability', async () => {
  const location = await pool.query(
    'INSERT INTO warehouses(org_id,code,name) VALUES($1,$2,$3) RETURNING id',
    [ORG_ID, 'AGE-' + randomUUID().slice(0,8), 'Aging test'],
  );
  const warehouseId = location.rows[0].id;
  const scope = { org_id: ORG_ID, warehouse_ids: [warehouseId] };
  const held = await product(), sold = await product(), reserved = await product(), recent = await product();
  async function receive(productId: string, wh: string) {
    const response = await request(owner,'POST','/api/inventory/receipts',{
      productId, warehouseId: wh, quantity: 8, unit: 'PCS', reference: 'AGE-' + randomUUID(),
    });
    assert.equal(response.statusCode,200,response.body);
  }
  for (const part of [held,sold,reserved]) await receive(part.id,warehouseId);
  const insufficient = await stockAge(pool,scope,new Date(Date.now() - 90 * 86400000));
  assert.equal(insufficient.historyAvailable,false);
  assert.equal(insufficient.slowMoving,null);
  const cutoff = (await pool.query('SELECT clock_timestamp()::text AS instant')).rows[0].instant;
  await receive(recent.id,warehouseId);
  await receive(held.id,depot);
  for (const [id,wh] of [[sold.id,warehouseId],[held.id,depot]]) {
    const sale = await request(owner,'POST','/api/sales',{ warehouseId: wh, lines: [{productId:id,quantity:1}], locale:'en' });
    assert.equal(sale.statusCode,200,sale.body);
  }
  const hold = await request(owner,'POST','/api/inventory/reservations',{
    warehouseId,lines:[{productId:reserved.id,quantity:8}],
  });
  assert.equal(hold.statusCode,200,hold.body);
  const result = await stockAge(pool,scope,cutoff);
  assert.equal(result.historyAvailable,true);
  assert.equal(result.slowMoving,1);
  assert.deepEqual(result.slowMovingExamples,[{sku:held.data.sku,pieces:8}]);
});

test('Dashboard totals equal scoped physical balances and protect cost information',()=>measured('DASHBOARD-SCOPE',async()=>{
 const p=await product(5,{manufacturerPartNo:'DASH-01'});await request(owner,'POST','/api/inventory/receipts',{productId:p.id,warehouseId:depot,quantity:7,unit:'PCS',reference:'DASH-'+randomUUID()});
 await request(sales,'POST','/api/inventory/reservations',{warehouseId:counter,lines:[{productId:p.id,quantity:2}]});
 const posted=await request(owner,'POST','/api/sales',{warehouseId:depot,lines:[{productId:p.id,quantity:1}],locale:'en'});assert.equal(posted.statusCode,200,posted.body);
 const saved=(await request(owner,'GET','/api/sales/'+posted.json().id)).json();assert.equal(posted.json().createdAt,saved.createdAt);
 const saleRows=(await pool.query('SELECT warehouse_id,total_minor,created_at FROM sales WHERE org_id=$1',[ORG_ID])).rows;
 const day=moment().tz('Africa/Casablanca').format('YYYY-MM-DD');
 const rows=(await pool.query('SELECT b.*,p.cost_minor FROM inventory_balances b JOIN products p ON p.id=b.product_id WHERE b.org_id=$1',[ORG_ID])).rows;
 for(const [actor,scope] of [[owner,null],[sales,counter]] as const){const response=await request(actor,'GET','/api/dashboard');assert.equal(response.statusCode,200,response.body);const result=response.json(),filtered=rows.filter(r=>scope===null||r.warehouse_id===scope);
  for(const [field,column] of [['onHand','on_hand'],['reserved','reserved'],['quarantine','quarantine'],['damaged','damaged']])assert.equal(result[field],filtered.reduce((sum,r)=>sum+Number(r[column]),0));
  assert.equal(result.available,result.onHand-result.reserved);if(actor===sales)assert.equal(result.inventoryValueMinor,undefined);else assert.equal(result.inventoryValueMinor,filtered.reduce((sum,r)=>sum+Number(r.on_hand)*Number(r.cost_minor),0));
  const todaysSales=saleRows.filter(r=>(scope===null||r.warehouse_id===scope)&&moment(r.created_at).tz('Africa/Casablanca').format('YYYY-MM-DD')===day);
  assert.equal(result.salesToday,todaysSales.length);assert.equal(result.salesTodayMinor,todaysSales.reduce((sum,r)=>sum+Number(r.total_minor),0));
 }
}));

test('IMG-07/10: exact engine/equipment filters, separate diagrams, rights expiry and coverage remain authoritative',()=>measured('IMG-VARIANTS-COVERAGE',async()=>{
 const p=await product(4,{manufacturerPartNo:'V13-EXACT-007'}),other=await product(3,{manufacturerPartNo:'V13-OTHER-008'});
 const base={make:'QA v13',model:'Same model',generation:'G1',yearFrom:2020,yearTo:2024,market:'MA',engine:'ENGINE-A',equipment:'BRAKE-280',fuel:'DIESEL',transmission:'MANUAL',body:'VAN',sourceId};
 const a=(await request(owner,'POST','/api/vehicles',{...base,externalId:randomUUID()})).json(),b=(await request(owner,'POST','/api/vehicles',{...base,engine:'ENGINE-B',equipment:'BRAKE-300',externalId:randomUUID()})).json();
 for(const [part,variant] of [[p,a],[other,b]])assert.equal((await request(owner,'POST','/api/fitments',{productId:part.id,vehicleId:variant.id,status:'VERIFIED',sourceId,evidence:'Synthetic exact engine and brake equipment evidence; no actual vehicle claims.',qualifiers:'Synthetic only; exact engine and brake diameter.'})).statusCode,200);
 const options=await request(sales,'GET','/api/catalog/vehicle-options?make=QA%20v13&model=Same%20model&generation=G1&year=2022&market=MA&engine=ENGINE-A&equipment=BRAKE-280');assert.equal(options.statusCode,200,options.body);assert.deepEqual(options.json().items.map((v:any)=>v.id),[a.id]);
 assert.deepEqual((await request(sales,'GET',`/api/products?vehicleId=${a.id}&category=filters`)).json().items.map((v:any)=>v.id),[p.id]);
 assert.deepEqual((await request(sales,'GET',`/api/products?vehicleId=${b.id}`)).json().items.map((v:any)=>v.id),[other.id]);
 assert.equal((await request(sales,'GET',`/api/products?vehicleId=${a.id}&category=NO_MATCH`)).json().total,0);
 assert.equal((await request(sales,'GET',`/api/vehicles/${a.id}/media`)).json().items.length,0);
 const licenseBody={name:'Synthetic diagram rights',sourceType:'COMPANY',termsVersion:'QA-v13',proof:'Original synthetic diagram pixels for rights testing only.',internalDisplayPermitted:true,publicDisplayPermitted:true};
 const license=(await request(owner,'POST','/api/media/licenses',licenseBody)).json(),data=(await sharp({create:{width:640,height:480,channels:3,background:'#9818b0'}}).png().toBuffer()).toString('base64');
 const diagram={kind:'EXPLODED_DIAGRAM',vehicleVariantId:a.id,licenseId:license.id,mime:'image/png',data,provider:'SYNTHETIC QA',illustrationId:'QA-FIG-01',applicability:{engine:'ENGINE-A',equipment:'BRAKE-280'},callouts:[{reference:'01',label:'Synthetic callout, no commercial SKU mapping'}]};
 const staged=await request(owner,'POST','/api/media/stage',diagram);assert.equal(staged.statusCode,200,staged.body);
 const approval={version:1,state:'APPROVED_PUBLIC',note:'Synthetic rights and exact variant reviewed; no real diagram coverage.',physicalMatchConfirmed:true,applicabilityConfirmed:true};
 assert.equal((await request(owner,'POST',`/api/media/${staged.json().id}/review`,approval)).statusCode,200);
 assert.equal((await request(sales,'GET',`/api/vehicles/${a.id}/media`)).json().items.length,1);assert.equal((await request(sales,'GET',`/api/vehicles/${b.id}/media`)).json().items.length,0);
 assert.equal((await pool.query('SELECT id FROM usable_public_media WHERE id=$1',[staged.json().id])).rowCount,1);
 const wrong=await request(owner,'POST','/api/media/stage',{...diagram,vehicleVariantId:b.id});assert.equal(wrong.json().state,'DISPUTED');assert.equal((await request(owner,'POST',`/api/media/${wrong.json().id}/review`,{...approval,duplicateUseConfirmed:true})).json().code,'MEDIA_APPLICABILITY_MISMATCH');
 assert.equal((await request(owner,'POST',`/api/media/licenses/${license.id}/update`,{...licenseBody,version:1,expiresAt:new Date(Date.now()-1000).toISOString()})).statusCode,200);
 assert.equal((await pool.query('SELECT id FROM usable_public_media WHERE id=$1',[staged.json().id])).rowCount,0);assert.equal((await request(sales,'GET',`/api/vehicles/${a.id}/media`)).json().items.length,0);
 const coverage=await request(owner,'GET','/api/media/coverage?queue=missing');assert.equal(coverage.statusCode,200,coverage.body);assert.ok(coverage.json().items.some((r:any)=>r.id===p.id&&r.fitment&&!r.exact));assert.ok(coverage.json().summary.totalStockedSkus>=2);assert.equal((await request(sales,'GET','/api/media/coverage')).statusCode,403);
 await writeFile('docs/evidence/image-coverage-synthetic.json',JSON.stringify({recordedAt:new Date().toISOString(),scope:'Isolated synthetic fixtures only; no company image or real fitment coverage',...coverage.json()},null,2));
}));

test('IMG-05: 1,000 Excel/ZIP photo rows remain bounded, reject bad mappings and resume without duplicates',()=>measured('IMG-BATCH-1000',async()=>{
 const startedAt=new Date().toISOString(),time=performance.now(),p=await product(2,{manufacturerPartNo:'000-EXACT-BATCH'});
 const license=(await request(owner,'POST','/api/media/licenses',{name:'Synthetic batch fixture rights',sourceType:'COMPANY',termsVersion:'QA-1000',proof:'All fixture pixels generated solely for software testing. Not automotive photography.',internalDisplayPermitted:true,publicDisplayPermitted:false})).json();
 const archiveFiles:Record<string,Uint8Array>={},grid:string[][]=[['filename','sku','manufacturer_brand','manufacturer_part_no']];
 for(let i=0;i<1000;i++){
  const filename=`photos/${String(i).padStart(4,'0')}.png`;let bytes:Buffer;
  if(i<900)bytes=await sharp({create:{width:32,height:32,channels:3,background:{r:i%256,g:Math.floor(i/256),b:65}}}).png().toBuffer();
  else if(i<950)bytes=Buffer.from(archiveFiles['photos/0000.png']);else if(i<970)bytes=Buffer.from('Broken synthetic image, must fail decoding');else bytes=await sharp({create:{width:32,height:32,channels:3,background:{r:i%256,g:Math.floor(i/256),b:99}}})[i>=990?'jpeg':'png']().toBuffer();
  archiveFiles[filename]=bytes;grid.push([filename,p.data.sku,'SYNTHETIC',i>=970&&i<990?'WRONG-PART': '000-EXACT-BATCH']);
 }
 const xml=(s:string)=>s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('"','&quot;');
 const workbook=zipSync({'[Content_Types].xml':strToU8('<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>'),'xl/workbook.xml':strToU8('<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Photos" sheetId="1" r:id="rId1"/></sheets></workbook>'),'xl/_rels/workbook.xml.rels':strToU8('<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Target="worksheets/sheet1.xml" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet"/></Relationships>'),'xl/worksheets/sheet1.xml':strToU8('<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>'+grid.map((row,i)=>`<row r="${i+1}">${row.map((v,c)=>`<c r="${String.fromCharCode(65+c)}${i+1}" t="inlineStr"><is><t>${xml(v)}</t></is></c>`).join('')}</row>`).join('')+'</sheetData></worksheet>')});
 archiveFiles['manifest.xlsx']=workbook;const zipped=zipSync(archiveFiles),archive=new ImageArchive(zipped.buffer as ArrayBuffer),manifest=await archive.manifest(license.id);assert.equal(manifest.rows.length,1000);
 const job=await request(owner,'POST','/api/media/imports',{fileHash:manifest.fileHash,total:1000});assert.equal(job.statusCode,200,job.body);let peakRss=process.memoryUsage().rss;const outcomes:Record<string,number>={};
 for(let i=0;i<1000;i++){
  const body={...manifest.rows[i],...archive.file(manifest.rows[i])};const path=`/api/media/imports/${job.json().id}/rows/${i+1}`,result=await request(owner,'POST',path,body);assert.equal(result.statusCode,200,`Row ${i+1}: ${result.body}`);outcomes[result.json().status]=(outcomes[result.json().status]??0)+1;peakRss=Math.max(peakRss,process.memoryUsage().rss);
  if(i===499){await app.close();app=await createApp(pool);const replay=await request(owner,'POST',path,body);assert.deepEqual(replay.json(),result.json());}
  await new Promise(resolve=>setTimeout(resolve,110));
 }
 assert.deepEqual(outcomes,{STAGED:900,DUPLICATE:50,ERROR:50});
 assert.equal((await request(owner,'POST','/api/media/imports',{fileHash:manifest.fileHash,total:1000})).json().id,job.json().id);
 assert.equal(Number((await pool.query('SELECT count(*) FROM product_media WHERE product_id=$1',[p.id])).rows[0].count),900);assert.equal((await balance(p.id)).on_hand,2);
 assert.equal(Number((await pool.query('SELECT count(*) FROM image_ingest_rows WHERE job_id=$1 AND input ? \'data\'',[job.json().id])).rows[0].count),0);
 assert.ok(peakRss<512*1024*1024,`Peak RSS ${peakRss}`);assert.equal((await request(sales,'GET',`/api/products/${p.id}/gallery`)).json().items.length,0);
 const report={startedAt,finishedAt:new Date().toISOString(),durationMs:performance.now()-time,rows:1000,outcomes,archiveBytes:zipped.byteLength,peakRssMiB:peakRss/1024/1024,memoryCeilingMiB:512,apiRestartAfter:500,replaySameRow:true,unchangedStock:true,automaticallyApproved:0,scope:'Synthetic pixel fixtures, not real vehicle photos. Real PostgreSQL/API, same Excel/ZIP parser as browser; sequential bounded processing.',status:'PASS'};
 await writeFile('docs/evidence/image-batch-1000.json',JSON.stringify(report,null,2));
}));
test('IMG-01/02/03/04/06: exact images require review and valid rights, retain references, and never create fitment',()=>measured('IMG-EXACT-RIGHTS',async()=>{
 const p=await product(0,{manufacturerPartNo:'00-LEFT-01',companyMetadata:{technicalAttributes:[{code:'side',labels:{en:'Side',fr:'Côté',ar:'الجهة'},value:'LEFT',unit:''}]}}),other=await product(0,{manufacturerPartNo:'00-RIGHT-02'});
 const licenseBody={name:'Synthetic original fixture license',sourceType:'COMPANY',termsVersion:'QA-1',proof:'Original synthetic pixel fixture; no real automotive image or compatibility claim.',internalDisplayPermitted:true,publicDisplayPermitted:false};
 const license=(await request(owner,'POST','/api/media/licenses',licenseBody)).json();assert.ok(license.id);
 const bytes=await sharp({create:{width:640,height:480,channels:3,background:'#215e85'}}).png().toBuffer();
 const body={productId:p.id,kind:'COMPANY_ORIGINAL_PHOTO',sku:p.data.sku,manufacturerBrand:p.data.brand,manufacturerPartNumber:'00-LEFT-01',licenseId:license.id,mime:'image/png',data:bytes.toString('base64'),applicability:{side:'LEFT'},viewAngle:'Synthetic front view'};
 assert.equal((await request(sales,'POST','/api/media/stage',body)).statusCode,403);
 assert.equal((await request(owner,'POST','/api/media/stage',{...body,manufacturerPartNumber:'00-RIGHT-02'})).json().code,'MEDIA_REFERENCE_MISMATCH');
 assert.equal((await request(owner,'POST','/api/media/stage',{...body,mime:'image/jpeg'})).json().code,'INVALID_IMAGE');
 const staged=await request(owner,'POST','/api/media/stage',body);assert.equal(staged.statusCode,200,staged.body);const id=staged.json().id;
 assert.equal(staged.json().state,'REVIEW_REQUIRED');assert.equal((await request(sales,'GET',`/api/products/${p.id}/gallery`)).json().items.length,0);
 assert.equal((await request(owner,'POST','/api/media/stage',body)).json().state,'DUPLICATE');
 assert.equal((await request(owner,'POST',`/api/media/${id}/review`,{version:1,state:'APPROVED_INTERNAL',note:'Synthetic physical/reference review',physicalMatchConfirmed:false,applicabilityConfirmed:true})).json().code,'MEDIA_REVIEW_REQUIRED');
 const approval={version:1,state:'APPROVED_INTERNAL',note:'Synthetic fixture source and exact identifiers independently inspected.',physicalMatchConfirmed:true,applicabilityConfirmed:true};
 assert.equal((await request(owner,'POST',`/api/media/${id}/review`,approval)).statusCode,200);
 assert.equal((await pool.query('SELECT id FROM usable_public_media WHERE id=$1',[id])).rowCount,0);
 assert.equal((await request(owner,'POST',`/api/media/${id}/review`,{...approval,version:2,state:'APPROVED_PUBLIC'})).json().code,'MEDIA_RIGHTS_BLOCKED');
 const photo=await request(sales,'GET',`/api/media/${id}?size=thumbnail`);assert.equal(photo.statusCode,200);assert.equal(photo.headers['content-type'],'image/webp');const meta=await sharp(photo.rawPayload).metadata();assert.ok(meta.width!<=320);assert.equal(meta.exif,undefined);
 assert.equal((await app.inject({method:'GET',url:`/api/media/${id}`})).statusCode,401);
 assert.equal((await request(sales,'GET',`/api/media/${id}?size=source`)).statusCode,403);
 const crossed=await request(owner,'POST','/api/media/stage',{...body,productId:other.id,sku:other.data.sku,manufacturerPartNumber:'00-RIGHT-02'});assert.equal(crossed.json().state,'DISPUTED');assert.equal((await request(owner,'POST',`/api/media/${crossed.json().id}/review`,approval)).json().code,'MEDIA_REVIEW_REQUIRED');
 const rightBytes=await sharp({create:{width:32,height:32,channels:3,background:'#992288'}}).png().toBuffer();const wrongSide=await request(owner,'POST','/api/media/stage',{...body,data:rightBytes.toString('base64'),applicability:{side:'RIGHT'}});assert.equal((await request(owner,'POST',`/api/media/${wrongSide.json().id}/review`,approval)).json().code,'MEDIA_APPLICABILITY_MISMATCH');
 assert.equal(Number((await pool.query('SELECT count(*) FROM fitments WHERE product_id=$1',[p.id])).rows[0].count),0);
 const row=(await pool.query('SELECT bytes,object_key,thumbnail_key FROM product_media WHERE id=$1',[id])).rows[0];assert.equal(row.bytes,null);assert.ok(row.object_key&&row.thumbnail_key);
 assert.equal((await request(owner,'POST',`/api/media/licenses/${license.id}/update`,{...licenseBody,version:1,revoked:true})).statusCode,200);
 assert.equal((await request(sales,'GET',`/api/products/${p.id}`)).json().mediaId,undefined);
 assert.equal((await request(sales,'GET',`/api/media/${id}`)).statusCode,403);
 assert.equal((await request(owner,'GET',`/api/media/${id}`)).json().code,'MEDIA_RIGHTS_BLOCKED');
 await assert.rejects(pool.query("UPDATE media_reviews SET note='tampered' WHERE media_id=$1",[id]),/IMMUTABLE_RECORD/);
}));
test('Technical specifications retain exact values and require new translation review when changed',()=>measured('TECHNICAL-ATTRIBUTES',async()=>{
 const attribute={code:'diameter',labels:{ar:'القطر',fr:'Diamètre',en:'Diameter'},value:'012.50',unit:'mm'},p=await product(0,{descriptions:{ar:'وصف تقني تجريبي',fr:'Description de test',en:'Synthetic technical description'},companyMetadata:{technicalAttributes:[attribute]}});
 const before=(await request(owner,'GET',`/api/products/${p.id}`)).json();assert.equal(before.companyMetadata.technicalAttributes[0].value,'012.50');
 assert.equal((await request(owner,'POST',`/api/products/${p.id}/translations/review`,{version:1,locale:'ar',note:'Synthetic review of exact technical labels and units.'})).statusCode,200);
 assert.equal((await request(owner,'POST',`/api/products/${p.id}/update`,{...p.data,version:2,companyMetadata:{technicalAttributes:[{...attribute,value:'013.50'}]}})).statusCode,200);
 const after=(await request(owner,'GET',`/api/products/${p.id}`)).json();assert.equal(after.translationStatus.ar,'REVIEW_REQUIRED');assert.equal(after.companyMetadata.technicalAttributes[0].unit,'mm');
}));
test('Localized product export retains identifiers, escapes formulas and hides costs from curators',()=>measured('CATALOG-EXPORT',async()=>{
 const p=await product(1,{costMinor:5000,barcode:'0012345678905',names:{en:'  =MALICIOUS()',fr:'Pièce export',ar:'قطعة تصدير'},manufacturerPartNo:'00-OEM/ع'});
 const exported=await request(owner,'GET','/api/reports/products.csv');assert.equal(exported.statusCode,200);
 const rows=(parseCsv(exported.body,{columns:true,bom:true}) as Record<string,string>[]);const row=rows.find((r:any)=>r.sku===p.data.sku)!;assert.equal(row.ean_gtin,'0012345678905');assert.equal(row.manufacturer_part_no,'00-OEM/ع');assert.ok(row.name_en.startsWith("'"));assert.equal(row.name_ar,'قطعة تصدير');assert.equal(row.cost_mad,'50.00');
 const curatorRows=(parseCsv((await request(curator,'GET','/api/reports/products.csv')).body,{columns:true,bom:true}) as Record<string,string>[]);assert.equal(curatorRows.find((r:any)=>r.sku===p.data.sku)?.cost_mad,'');
 assert.equal((await request(sales,'GET','/api/reports/products.csv')).statusCode,403);
}));
test('Private OpenAPI describes domain bodies, path identifiers and authentication accurately',()=>measured('API-CONTRACT',async()=>{
 const result=await request(owner,'GET','/api/openapi.json');assert.equal(result.statusCode,200);
 const spec=result.json();assert.equal(spec.openapi,'3.1.0');
 const shapes = spec.paths['/api/inventory/receipts'].post.requestBody.content['application/json'].schema.anyOf;
 assert.equal(shapes.length,2);
 const single = shapes.find((shape:any)=>shape.required.includes('productId'));
 const batch = shapes.find((shape:any)=>shape.required.includes('lines'));
 assert.equal(single.properties.quantity.type,'integer');
 assert.equal(batch.properties.lines.items.properties.quantity.type,'integer');
 assert.equal(batch.properties.lines.minItems,1);
 assert.equal(batch.properties.lines.maxItems,100);
 assert.ok(shapes.every((shape:any)=>shape.additionalProperties===false && shape.required.includes('reference')));
 assert.deepEqual(spec.paths['/api/auth/login'].post.security,[]);
 assert.ok(spec.paths['/api/products/{id}/update'].parameters.some((p:any)=>p.name==='id'&&p.required));
 assert.ok(spec.paths['/api/products/{id}/update'].post.parameters.some((p:any)=>p.name==='Idempotency-Key'&&p.required));
 assert.equal((await app.inject({method:'GET',url:'/api/openapi.json'})).statusCode,401);
 await writeFile('docs/evidence/openapi.json',JSON.stringify(spec,null,2));
}));

test('Opening balance requires another approver, posts one immutable ledger and refuses prior movements',()=>measured('OPENING-BALANCE',async()=>{
 const p=await product(),warehouseCode=(await pool.query('SELECT code FROM warehouses WHERE id=$1',[counter])).rows[0].code;
 const row={sku:p.data.sku,branch:'Synthetic Casablanca',warehouse:warehouseCode,bin:'',condition:'SELLABLE',quantity_counted:10,counted_by:warehouse.id,count_date:'2026-10-29',source_document:'Synthetic signed count sheet'};
 const body={fileHash:'b'.repeat(64),rows:[row,{...row,condition:'QUARANTINE',quantity_counted:2}]};
 assert.equal((await request(sales,'POST','/api/opening-balances/preview',body)).statusCode,403);
 assert.equal((await request(owner,'POST','/api/opening-balances/preview',body)).json().code,'COUNT_AUTHOR_REQUIRED');
 const preview=await request(warehouse,'POST','/api/opening-balances/preview',body);assert.equal(preview.statusCode,200,preview.body);assert.equal((await balance(p.id)).on_hand,0);
 const ownerPreview=await request(owner,'POST','/api/opening-balances/preview',{...body,rows:[{...row,counted_by:owner.id}]});assert.equal(ownerPreview.statusCode,200,ownerPreview.body);
 assert.equal((await request(owner,'POST',`/api/opening-balances/${ownerPreview.json().id}/approve`,{note:'Synthetic independent review'})).json().code,'SELF_APPROVAL_FORBIDDEN');
 const path=`/api/opening-balances/${preview.json().id}/approve`,key=randomUUID(),approval={note:'Synthetic counter sheet reviewed by another authorized staff member.'};
 const responses=await Promise.all(Array.from({length:10},()=>request(owner,'POST',path,approval,key)));assert.ok(responses.every(r=>r.statusCode===200),responses.map(r=>r.body).join('\n'));assert.equal(new Set(responses.map(r=>r.json().id)).size,1);
 assert.equal((await balance(p.id)).on_hand,10);assert.equal((await balance(p.id)).quarantine,2);assert.equal((await balance(p.id)).reserved,0);
 assert.equal((await request(owner,'POST',path,approval)).json().code,'DUPLICATE_RECORD');
 assert.equal((await request(warehouse,'POST','/api/opening-balances/preview',body)).json().code,'OPENING_ALREADY_MOVED');
 const fresh=await product(),stale=await request(warehouse,'POST','/api/opening-balances/preview',{...body,rows:[{...row,sku:fresh.data.sku}]});assert.equal(stale.statusCode,200,stale.body);
 await request(owner,'POST','/api/inventory/receipts',{productId:fresh.id,warehouseId:counter,quantity:1,unit:'PCS',condition:'SELLABLE',reference:'AFTER-COUNT-'+randomUUID()});
 assert.equal((await request(owner,'POST',`/api/opening-balances/${stale.json().id}/approve`,approval)).json().code,'OPENING_ALREADY_MOVED');assert.equal((await balance(fresh.id)).on_hand,1);
 assert.equal((await request(owner,'GET','/api/inventory/reconciliation')).json().balanced,true);assert.equal((await request(owner,'GET','/api/bins/reconciliation')).json().balanced,true);
}));

test('Supplier references retain exact identifiers and reject stale edits; replacements require evidence and reject cycles',()=>measured('CATALOG-LINKS',async()=>{
 const a=await product(),b=await product(),c=await product();
 const supplier=(await request(owner,'POST','/api/suppliers',{name:'Synthetic reference supplier',contact:'',leadDays:4,notes:''})).json();
 const path=`/api/suppliers/${supplier.id}/items`,body={productId:a.id,reference:'000-SUP/ع',costMinor:12345,version:0},key=randomUUID();
 assert.equal((await request(sales,'POST',path,body)).statusCode,403);
 assert.equal((await request(owner,'POST',path,body,key)).statusCode,200);
 assert.equal((await request(owner,'POST',path,body,key)).statusCode,200);
 assert.equal((await request(owner,'POST',path,body)).json().code,'EDIT_CONFLICT');
 const edits=await Promise.all([request(owner,'POST',path,{...body,reference:'NEXT-01',version:1}),request(owner,'POST',path,{...body,reference:'NEXT-02',version:1})]);
 assert.deepEqual(edits.map(r=>r.statusCode).sort(),[200,409]);
 const items=(await request(owner,'GET',path)).json().items;assert.equal(items.length,1);assert.equal(items[0].version,2);assert.equal(items[0].costMinor,12345);
 assert.equal((await request(owner,'GET','/api/products?q='+encodeURIComponent(body.reference))).json().items[0].id,a.id);
 const replacement={replacementId:b.id,sourceId,evidence:'Synthetic supplier notice; exact variant still requires independent fitment evidence.'};
 assert.equal((await request(sales,'POST',`/api/products/${a.id}/replacements`,replacement)).statusCode,403);
 assert.equal((await request(owner,'POST',`/api/products/${a.id}/replacements`,replacement)).statusCode,200);
 assert.equal((await request(owner,'POST',`/api/products/${b.id}/replacements`,{...replacement,replacementId:c.id})).statusCode,200);
 assert.equal((await request(owner,'POST',`/api/products/${c.id}/replacements`,{...replacement,replacementId:a.id})).json().code,'INVALID_REPLACEMENT');
 assert.equal((await request(owner,'POST',`/api/products/${a.id}/replacements`,{...replacement,replacementId:a.id})).statusCode,409);
 const records=(await request(sales,'GET',`/api/products/${a.id}/replacements`)).json().items;assert.equal(records[0].sourceAllowed,true);
 assert.equal((await request(owner,'POST',`/api/products/${a.id}/replacements/withdraw`,{replacementId:b.id,version:1,reason:'Synthetic notice withdrawn after supplier review.'})).statusCode,200);
 assert.equal((await request(sales,'GET',`/api/products/${a.id}/replacements`)).json().items[0].active,false);
 assert.equal(Number((await pool.query('SELECT count(*) FROM fitments WHERE product_id=ANY($1::uuid[])',[[a.id,b.id,c.id]])).rows[0].count),0);
 assert.equal((await request(owner,'POST',`/api/suppliers/${randomUUID()}/items`,body)).statusCode,404);
}));

test('Delivery notes receive multiple products, shelves and conditions atomically against one order', () =>
  measured('MULTILINE-RECEIPT', async () => {
    const path = '/api/inventory/receipts';
    const a = await product(), b = await product();
    const supplier = await request(owner, 'POST', '/api/suppliers', { name: 'Receipt QA ' + randomUUID() });
    assert.equal(supplier.statusCode, 200, supplier.body);
    const po = await request(owner, 'POST', '/api/purchases', {
      supplierId: supplier.json().id, warehouseId: counter, reference: randomUUID(),
      lines: [{ productId: a.id, quantity: 13, costMinor: 100 }, { productId: b.id, quantity: 5, costMinor: 10 }],
    });
    assert.equal(po.statusCode, 200, po.body);
    const purchaseId = po.json().id;
    const shelf = await request(owner, 'POST', '/api/bins', { warehouseId: counter, code: randomUUID() });
    assert.equal(shelf.statusCode, 200, shelf.body);
    const binId = shelf.json().id;
    const lines = [
      { productId: a.id.toUpperCase(), quantity: 1, unit: 'CARTON', expectedPackSize: 10 },
      { productId: a.id, quantity: 3, unit: 'PCS', condition: 'QUARANTINE', binId },
      { productId: b.id, quantity: 3, unit: 'PCS', condition: 'DAMAGED', binId },
    ];
    const delivery = { warehouseId: counter.toUpperCase(), purchaseId, reference: 'QA-' + randomUUID(), lines };
    const orderState = async () => (await pool.query(
      'SELECT status, received FROM purchase_orders o JOIN purchase_lines l ON o.id=l.purchase_id WHERE o.id=$1 ORDER BY l.quantity DESC',
      [purchaseId])).rows;
    assert.equal((await request(sales, 'POST', path, delivery)).statusCode, 403);
    assert.equal((await request(owner, 'POST', path, { ...delivery, productId: a.id })).statusCode, 400);
    const badBin = await request(owner, 'POST', path, { ...delivery,
      lines: [...lines.slice(0, 2), { ...lines[2], binId: randomUUID() }] });
    assert.equal(badBin.statusCode, 404, badBin.body);
    const over = await request(owner, 'POST', path, { ...delivery,
      lines: [...lines, { productId: a.id, quantity: 1, unit: 'PCS' }] });
    assert.equal(over.json().code, 'RECEIVING_DISCREPANCY');
    const stalePack = await request(owner, 'POST', path, { ...delivery,
      lines: [{ ...lines[0], expectedPackSize: 9 }, ...lines.slice(1)] });
    assert.equal(stalePack.json().code, 'EDIT_CONFLICT');
    assert.deepEqual(await orderState(), [{ status: 'ORDERED', received: 0 }, { status: 'ORDERED', received: 0 }]);
    assert.deepEqual(await balance(a.id), { on_hand: 0, reserved: 0, quarantine: 0, damaged: 0 });
    assert.equal((await pool.query('SELECT id FROM business_documents WHERE reference=$1', [delivery.reference])).rowCount, 0);

    const key = randomUUID();
    const results = await Promise.all(Array.from({ length: 3 }, () => request(owner, 'POST', path, delivery, key)));
    assert.ok(results.every(response => response.statusCode === 200), results[0]!.body);
    const result = results[0]!.json();
    assert.ok(results.every(response => response.json().id === result.id));
    assert.equal(result.pieces, 16);
    assert.equal(result.lines[0].productId, a.id);
    assert.deepEqual(result.lines.map((line: { pieces: number }) => line.pieces), [10, 3, 3]);
    const documents = (await pool.query('SELECT data FROM business_documents WHERE id=$1 AND reference=$2', [result.id, delivery.reference])).rows;
    assert.equal(documents.length, 1);
    assert.deepEqual(documents[0]!.data.lines, result.lines);
    const events = (await pool.query("SELECT payload FROM outbox_events WHERE aggregate_id=$1 AND kind='StockReceived'", [result.id])).rows;
    assert.equal(events.length, 1);
    assert.deepEqual(events[0]!.payload.lines, result.lines);
    assert.equal((await pool.query('SELECT id FROM stock_movements WHERE document_id=$1', [result.id])).rowCount, 3);
    assert.deepEqual(await balance(a.id), { on_hand: 10, reserved: 0, quarantine: 3, damaged: 0 });
    assert.deepEqual(await balance(b.id), { on_hand: 0, reserved: 0, quarantine: 0, damaged: 3 });
    const hold = (await request(owner, 'GET', '/api/bins?warehouseId=' + counter + '&productId=' + a.id)).json().items;
    assert.equal(hold.find((bin: { id: string }) => bin.id === binId).quarantine, 3);
    assert.equal(hold.find((bin: { isDefault: boolean }) => bin.isDefault).onHand, 10);
    assert.deepEqual(await orderState(), [{ status: 'PART_RECEIVED', received: 13 }, { status: 'PART_RECEIVED', received: 3 }]);
    assert.equal((await request(owner, 'POST', path, { ...delivery, lines: lines.slice(1) }, key)).json().code, 'IDEMPOTENCY_CONFLICT');

    const single = { productId: b.id, quantity: 2, unit: 'PCS', warehouseId: depot, reference: delivery.reference };
    assert.equal((await request(owner, 'POST', path, single)).json().code, 'DUPLICATE_RECORD');
    const nextReference = randomUUID();
    const remaining = await request(owner, 'POST', path, { ...single, warehouseId: counter, purchaseId, reference: nextReference });
    assert.equal(remaining.statusCode, 200, remaining.body);
    assert.deepEqual(Object.keys(remaining.json()).sort(), ['id', 'pieces', 'status']);
    assert.deepEqual(await orderState(), [{ status: 'RECEIVED', received: 13 }, { status: 'RECEIVED', received: 5 }]);
    assert.equal((await request(owner, 'POST', path, { warehouseId: depot, reference: nextReference, lines: [lines[0]] })).json().code, 'DUPLICATE_RECORD');
    assert.equal((await request(owner, 'GET', '/api/inventory/reconciliation')).json().balanced, true);
    assert.equal((await request(owner, 'GET', '/api/bins/reconciliation')).json().balanced, true);
  }));

async function login(role: string, extra: Record<string, unknown> = {}): Promise<Session> {
  const res = await app.inject({
    method: 'POST',
    url: '/api/auth/login',
    payload: { email: `${role}@demo.local`, password: process.env.DEMO_PASSWORD, ...extra },
  });
  assert.equal(res.statusCode, 200, res.body);
  return {
    cookie: String(res.headers['set-cookie']).split(';')[0]!,
    csrf: res.json().csrfToken,
    id: res.json().user.id,
  };
}
function request(
  session: Session,
  method: 'GET' | 'POST' | 'PATCH',
  url: string,
  payload?: Record<string, any>,
  key = randomUUID(),
) {
  return app.inject({
    method,
    url,
    headers: { cookie: session.cookie, 'x-csrf-token': session.csrf, 'idempotency-key': key },
    ...(payload !== undefined ? { payload } : {}),
  });
}

test('Catalog feed checkpoints, duplicates, conflicts and rights do not write stock, fitment or offers', () =>
  measured('CATALOG-FEED-SAFETY', async () => {
    const source = {
      name: 'Synthetic reference feed', origin: 'https://example.invalid/feed',
      license: 'Test authorization for reference data', canStore: true, canDisplay: true, canSyndicate: false,
    };
    const registration = await request(owner,'POST','/api/sources',source);
    assert.equal(registration.statusCode,200);
    const sourceId = registration.json().id;
    const model = { kind: 'MODEL_YEAR',externalId: 'a',make: 'Synthetic',model: 'M',market: 'MA',year: 2022 };
    const part = { kind: 'PART_REFERENCE',externalId: 'b',manufacturer: 'Synthetic',partNumber: '000B',category: 'filters' };
    const input = { sourceId,datasetVersion: 'test revision one',rows: [model,part,{ ...model },{ ...model,model: 'Other' },{ ...part,status: 'VERIFIED' }] };
    const tables = ['vehicles','products','fitments','inventory_balances','stock_movements','sales'];
    const counts = async () => Promise.all(tables.map(async table => (await pool.query(`SELECT count(*)::int AS value FROM ${table}`)).rows[0].value));
    const before = await counts();
    assert.equal((await request(sales,'POST','/api/catalog/feeds',input)).statusCode,403);
    const initial = await request(owner,'POST','/api/catalog/feeds',input);
    assert.equal(initial.statusCode,200,initial.body);
    const id = initial.json().id;
    assert.equal((await request(owner,'POST','/api/catalog/feeds',input)).json().id,id);
    const detail = () => request(owner,'GET',`/api/catalog/feeds/${id}`);
    assert.equal((await detail()).json().rejected,1);
    assert.equal((await request(owner,'POST',`/api/catalog/feeds/${id}/run`,{})).statusCode,200);
    assert.deepEqual(await processCatalogFeed(pool,1),{id,checkpoint:1,done:false});
    await pool.query('UPDATE sources SET can_store=false WHERE id=$1',[sourceId]);
    assert.deepEqual(await processCatalogFeed(pool,1),{id,paused:true});
    assert.equal((await detail()).json().checkpoint,1);
    assert.equal((await request(owner,'POST',`/api/catalog/feeds/${id}/run`,{})).statusCode,409);
    await pool.query('UPDATE sources SET can_store=true WHERE id=$1',[sourceId]);
    assert.equal((await request(owner,'POST',`/api/catalog/feeds/${id}/run`,{})).statusCode,200);
    await Promise.all([processCatalogFeed(pool,1),processCatalogFeed(pool,1)]);
    await processCatalogFeed(pool);
    const finished = (await detail()).json();
    assert.equal(finished.state,'COMPLETE');
    assert.deepEqual([finished.checkpoint,finished.accepted,finished.duplicate,finished.conflict,finished.rejected],[5,2,1,1,1]);
    assert.equal((await pool.query('SELECT contents FROM catalog_feed_references WHERE source_id=$1 AND external_id=$2',[sourceId,'a'])).rows[0].contents.model,'M');
    const references = '/api/catalog/references?kind=MODEL_YEAR&query=Synthetic';
    assert.equal((await app.inject({url:references})).statusCode,401);
    assert.equal((await request(sales,'GET',references)).json().items.length,1);
    await pool.query('UPDATE sources SET can_display=false WHERE id=$1',[sourceId]);
    assert.equal((await request(sales,'GET',references)).json().items.length,0);
    assert.deepEqual(await counts(),before);
  }));

test('Original visual jobs are cached, review-gated and isolated from concurrent sales', () =>
  measured('ORIGINAL-VISUAL-SAFETY', async () => {
    const p = await product(3);
    const licenseBody = {
      name: 'Original local template rights',sourceType: 'COMPANY',termsVersion: 'test',
      proof: 'Independent original educational test render.',internalDisplayPermitted: true,
      publicDisplayPermitted: false,
    };
    const license = await request(owner,'POST','/api/media/licenses',licenseBody);
    assert.equal(license.statusCode,200,license.body);
    const input = { category: 'filters',kind: 'CATEGORY_3D',template: 'OIL_FILTER',licenseId: license.json().id };
    assert.equal((await request(sales,'POST','/api/visuals',input)).statusCode,403);
    assert.equal((await request(sales,'GET','/api/visuals')).statusCode,403);
    const queued = await request(owner,'POST','/api/visuals',input);
    assert.equal(queued.statusCode,200,queued.body);
    const id = queued.json().id;
    assert.equal((await request(owner,'POST','/api/visuals',input)).json().id,id);
    const image = `/api/visuals/${id}/image`;
    const review = (decision: string) => request(owner,'POST',`/api/visuals/${id}/review`,{ decision,note: 'Independent generic category view only.' });
    assert.equal((await app.inject({url:image})).statusCode,401);
    assert.equal((await review('APPROVED_INTERNAL')).statusCode,409);
    const failure = await processOriginalVisual(pool,{ 'local-procedural': { async render() { throw Error('synthetic provider interruption'); } } });
    assert.equal(failure?.state,'FAILED');
    assert.equal((await review('QUEUED')).statusCode,200);
    const [rendered,sale] = await Promise.all([
      processOriginalVisual(pool),
      request(sales,'POST','/api/sales',{ warehouseId: counter,lines: [{ productId: p.id,quantity: 1 }],locale:'fr' }),
    ]);
    assert.equal(rendered?.state,'REVIEW_REQUIRED');
    assert.equal(sale.statusCode,200,sale.body);
    assert.equal((await balance(p.id)).on_hand,2);
    assert.equal((await request(sales,'GET',image)).statusCode,404);
    assert.equal((await request(owner,'GET',image)).headers['content-type'],'image/webp');
    assert.equal((await review('APPROVED_INTERNAL')).statusCode,200);
    const visible = (await request(sales,'GET','/api/visuals?category=filters')).json().items;
    assert.deepEqual(visible.find((v: {id:string}) => v.id === id),{ id,kind:'CATEGORY_3D',template:'OIL_FILTER',attribution:'' });
    assert.equal((await request(sales,'GET',image)).statusCode,200);
    assert.equal((await pool.query('SELECT count(*)::int AS value FROM fitments WHERE product_id=$1',[p.id])).rows[0].value,0);
    assert.equal((await request(owner,'POST',`/api/media/licenses/${input.licenseId}/update`,{...licenseBody,version:1,revoked:true})).statusCode,200);
    assert.equal((await request(owner,'GET',image)).statusCode,404);
    assert.equal((await request(sales,'GET','/api/visuals?category=filters')).json().items.some((v: {id:string}) => v.id === id),false);
  }));
async function product(stock = 0, extras: Record<string, unknown> = {}) {
  const data = {
    sku: `TEST-${randomUUID()}`,
    names: { en: 'Synthetic test part', fr: 'Pièce de test', ar: 'قطعة اختبار' },
    descriptions: { en: 'Synthetic only', fr: 'Exemple uniquement', ar: 'للاختبار فقط' },
    brand: 'SYNTHETIC',
    oem: 'TEST 82-00 A',
    barcode: '0012345678905',
    category: 'filters',
    packSize: 10,
    priceMinor: 12550,
    costMinor: 8000,
    status: 'ACTIVE_INTERNAL',
    sourceId,
    ...extras,
  };
  const res = await request(owner, 'POST', '/api/products', data);
  assert.equal(res.statusCode, 200, res.body);
  const id = res.json().id as string;
  if (stock) {
    const received = await request(owner, 'POST', '/api/inventory/receipts', {
      productId: id,
      warehouseId: counter,
      quantity: stock,
      unit: 'PCS',
      reference: `RCPT-${randomUUID()}`,
    });
    assert.equal(received.statusCode, 200, received.body);
  }
  return { id, data };
}
async function balance(id: string, warehouseId = counter) {
  return (
    (
      await pool.query(
        'SELECT on_hand,reserved,quarantine,damaged FROM inventory_balances WHERE product_id=$1 AND warehouse_id=$2',
        [id, warehouseId],
      )
    ).rows[0] ?? { on_hand: 0, reserved: 0, quarantine: 0, damaged: 0 }
  );
}
async function measured(id: string, run: () => Promise<void>) {
  const start = performance.now();
  try {
    await run();
    observations.push({ id, status: 'PASS', durationMs: performance.now() - start });
  } catch (error) {
    observations.push({ id, status: 'FAIL', durationMs: performance.now() - start });
    throw error;
  }
}

before(async () => {
  if (process.env.DEMO_MODE !== 'true' || !['localhost', '127.0.0.1'].includes(localUrl.hostname))
    throw new Error('Tests require explicitly enabled isolated local demo database');
  const adminUrl = new URL(localUrl);
  adminUrl.pathname = '/postgres';
  maintenance = new Pool({ connectionString: adminUrl.toString() });
  assert.match(databaseName, /^autoparts_test_\d+_\d+$/);
  await maintenance.query(`CREATE DATABASE "${databaseName}"`);
  const testUrl = new URL(localUrl);
  testUrl.pathname = `/${databaseName}`;
  pool = new Pool({ connectionString: testUrl.toString(), max: 30 });
  await migrate(pool);
  await seed(pool);
  app = await createApp(pool);
  owner = await login('owner', { totp: totp(process.env.DEMO_TOTP_SECRET!) });
  sales = await login('sales');
  warehouse = await login('warehouse');
  curator = await login('curator');
  auditor = await login('auditor');
  const locations = (await request(owner, 'GET', '/api/warehouses')).json().items;
  counter = locations.find((x: any) => x.code === 'CAS').id;
  depot = locations.find((x: any) => x.code === 'DEP').id;
  sourceId = (await request(owner, 'GET', '/api/sources')).json().items[0].id;
});
after(async () => {
  if (app) await app.close();
  if (pool) await pool.end();
  if (maintenance) {
    await maintenance.query(`DROP DATABASE IF EXISTS "${databaseName}" WITH (FORCE)`);
    await maintenance.end();
  }
  await mkdir('docs/evidence', { recursive: true });
  await writeFile(
    evidencePath,
    JSON.stringify(
      {
        started,
        finished: new Date().toISOString(),
        environment: {
          node: process.version,
          platform: process.platform,
          database: 'isolated PostgreSQL database; synthetic fixtures; API injection with real transactions',
        },
        tests: observations,
        passed: observations.filter((x) => x.status === 'PASS').length,
        failed: observations.filter((x) => x.status === 'FAIL').length,
      },
      null,
      2,
    ),
  );
});

test('INV-01: one of 100 simultaneous last-unit reservations wins', () =>
  measured('INV-01', async () => {
    const p = await product(1);
    const responses = await Promise.all(
      Array.from({ length: 100 }, () =>
        request(sales, 'POST', '/api/inventory/reservations', {
          warehouseId: counter,
          lines: [{ productId: p.id, quantity: 1 }],
        }),
      ),
    );
    assert.equal(responses.filter((r) => r.statusCode === 200).length, 1);
    assert.equal(
      responses.filter((r) => r.statusCode === 409 && r.json().code === 'INSUFFICIENT_STOCK').length,
      99,
    );
    assert.deepEqual(await balance(p.id), { on_hand: 1, reserved: 1, quarantine: 0, damaged: 0 });
  }));
test('INV-02: ten receipt retries and ten sale retries commit once', () =>
  measured('INV-02', async () => {
    const p = await product();
    const key = randomUUID();
    const body = {
      productId: p.id,
      warehouseId: counter,
      quantity: 10,
      unit: 'PCS',
      reference: `REPLAY-${randomUUID()}`,
    };
    const receipts = await Promise.all(
      Array.from({ length: 10 }, () => request(owner, 'POST', '/api/inventory/receipts', body, key)),
    );
    assert.ok(receipts.every((x) => x.statusCode === 200));
    assert.equal(new Set(receipts.map((x) => x.json().id)).size, 1);
    assert.equal((await balance(p.id)).on_hand, 10);
    const saleKey = randomUUID(),
      saleBody = { warehouseId: counter, lines: [{ productId: p.id, quantity: 3 }], locale: 'fr' };
    const sold = await Promise.all(
      Array.from({ length: 10 }, () => request(sales, 'POST', '/api/sales', saleBody, saleKey)),
    );
    assert.ok(sold.every((x) => x.statusCode === 200));
    assert.equal(new Set(sold.map((x) => x.json().id)).size, 1);
    assert.equal((await balance(p.id)).on_hand, 7);
    const replay = await request(sales, 'GET', `/api/requests/${saleKey}`);
    assert.equal(replay.json().status, 'COMMITTED');
    assert.equal(replay.json().response.id, sold[0]!.json().id);
    const changed = await request(
      sales,
      'POST',
      '/api/sales',
      { ...saleBody, lines: [{ productId: p.id, quantity: 4 }] },
      saleKey,
    );
    assert.equal(changed.statusCode, 409);
    assert.equal(changed.json().code, 'IDEMPOTENCY_CONFLICT');
  }));
test('INV-03: sale versus transfer of the last unit is serialized', () =>
  measured('INV-03', async () => {
    const p = await product(1);
    const results = await Promise.all([
      request(sales, 'POST', '/api/sales', {
        warehouseId: counter,
        lines: [{ productId: p.id, quantity: 1 }],
        locale: 'ar',
      }),
      request(warehouse, 'POST', '/api/inventory/transfers', {
        productId: p.id,
        fromWarehouseId: counter,
        toWarehouseId: depot,
        quantity: 1,
        reason: 'Synthetic concurrency test',
      }),
    ]);
    assert.equal(results.filter((x) => x.statusCode === 200).length, 1);
    assert.equal(results.filter((x) => x.statusCode === 409).length, 1);
    assert.equal((await balance(p.id)).on_hand, 0);
    const expected = results[1]!.statusCode === 200 ? 1 : 0;
    assert.equal((await balance(p.id, depot)).on_hand, expected);
  }));
test('INV-04: opposite multi-SKU orders lock consistently; failed sale rolls back all lines', () =>
  measured('INV-04', async () => {
    const a = await product(1),
      b = await product(1);
    const lines = [
      { productId: a.id, quantity: 1 },
      { productId: b.id, quantity: 1 },
    ];
    const results = await Promise.all([
      request(sales, 'POST', '/api/sales', { warehouseId: counter, lines, locale: 'en' }),
      request(sales, 'POST', '/api/sales', {
        warehouseId: counter,
        lines: [...lines].reverse(),
        locale: 'en',
      }),
    ]);
    assert.equal(results.filter((x) => x.statusCode === 200).length, 1);
    assert.equal(results.filter((x) => x.statusCode === 409).length, 1);
    assert.equal((await balance(a.id)).on_hand, 0);
    assert.equal((await balance(b.id)).on_hand, 0);
    const c = await product(2),
      d = await product(0);
    const failed = await request(sales, 'POST', '/api/sales', {
      warehouseId: counter,
      lines: [
        { productId: c.id, quantity: 1 },
        { productId: d.id, quantity: 1 },
      ],
      locale: 'en',
    });
    assert.equal(failed.statusCode, 409);
    assert.equal((await balance(c.id)).on_hand, 2);
    assert.equal(
      (await pool.query("SELECT count(*) FROM stock_movements WHERE product_id=$1 AND kind='SALE'", [c.id]))
        .rows[0].count,
      '0',
    );
  }));
test('INV-05: fulfill/release race and expired reservation release have one terminal state', () =>
  measured('INV-05', async () => {
    const p = await product(1),
      lines = [{ productId: p.id, quantity: 1 }];
    const reserve = await request(sales, 'POST', '/api/inventory/reservations', {
      warehouseId: counter,
      lines,
    });
    const id = reserve.json().id;
    const results = await Promise.all([
      request(sales, 'POST', `/api/inventory/reservations/${id}/release`, {}),
      request(sales, 'POST', '/api/sales', { warehouseId: counter, lines, reservationId: id, locale: 'en' }),
    ]);
    assert.ok(results.every((x) => [200, 409].includes(x.statusCode)));
    const state = (await pool.query('SELECT status FROM reservations WHERE id=$1', [id])).rows[0].status;
    const b = await balance(p.id);
    assert.equal(b.reserved, 0);
    assert.equal(b.on_hand, state === 'FULFILLED' ? 0 : 1);
    const p2 = await product(1),
      lines2 = [{ productId: p2.id, quantity: 1 }];
    const r2 = await request(sales, 'POST', '/api/inventory/reservations', {
      warehouseId: counter,
      lines: lines2,
    });
    const id2 = r2.json().id;
    await pool.query("UPDATE reservations SET expires_at=now()-interval '1 second' WHERE id=$1", [id2]);
    await Promise.all([
      expireReservations(pool),
      request(sales, 'POST', `/api/inventory/reservations/${id2}/release`, {}),
      request(sales, 'POST', '/api/sales', {
        warehouseId: counter,
        lines: lines2,
        reservationId: id2,
        locale: 'ar',
      }),
    ]);
    assert.equal((await balance(p2.id)).reserved, 0);
    assert.equal((await balance(p2.id)).on_hand, 1);
  }));
test('INV-06: duplicate return stays quarantined and damaged inspection cannot restore availability', () =>
  measured('INV-06', async () => {
    const p = await product(1);
    const sale = (
      await request(sales, 'POST', '/api/sales', {
        warehouseId: counter,
        lines: [{ productId: p.id, quantity: 1 }],
        locale: 'fr',
      })
    ).json();
    const body = {
        saleId: sale.id,
        productId: p.id,
        warehouseId: counter,
        quantity: 1,
        reason: 'Synthetic damaged return',
      },
      key = randomUUID();
    const replies = await Promise.all(
      Array.from({ length: 10 }, () => request(sales, 'POST', '/api/inventory/returns', body, key)),
    );
    assert.ok(replies.every((x) => x.statusCode === 200));
    assert.deepEqual(await balance(p.id), { on_hand: 0, reserved: 0, quarantine: 1, damaged: 0 });
    const inspectKey = randomUUID(),
      id = replies[0]!.json().id;
    const inspected = await Promise.all(
      Array.from({ length: 10 }, () =>
        request(owner, 'POST', `/api/inventory/returns/${id}/inspect`, { condition: 'DAMAGED' }, inspectKey),
      ),
    );
    assert.ok(inspected.every((x) => x.statusCode === 200));
    assert.deepEqual(await balance(p.id), { on_hand: 0, reserved: 0, quarantine: 0, damaged: 1 });
    assert.equal((await request(sales, 'POST', '/api/inventory/returns', body)).statusCode, 409);
  }));
test('INV-07: carton conversion, duplicate bill and invalid quantity are enforced', () =>
  measured('INV-07', async () => {
    const p = await product();
    const body = {
      productId: p.id,
      warehouseId: counter,
      quantity: 1,
      unit: 'CARTON',
      reference: `BILL-${randomUUID()}`,
    };
    const r = await request(warehouse, 'POST', '/api/inventory/receipts', body);
    assert.equal(r.statusCode, 200, r.body);
    assert.equal(r.json().pieces, 10);
    assert.equal((await request(warehouse, 'POST', '/api/inventory/receipts', body)).statusCode, 409);
    assert.equal(
      (
        await request(warehouse, 'POST', '/api/inventory/receipts', {
          ...body,
          quantity: 0.5,
          reference: 'fractional',
        })
      ).statusCode,
      400,
    );
    assert.equal((await balance(p.id)).on_hand, 10);
  }));
test('INV-08: client balance tampering and append-only ledger edits are rejected', () =>
  measured('INV-08', async () => {
    const p = await product(2);
    const r = await request(owner, 'POST', '/api/inventory/receipts', {
      productId: p.id,
      warehouseId: counter,
      quantity: 1,
      unit: 'PCS',
      reference: 'tamper',
      new_stock: 999,
    });
    assert.equal(r.statusCode, 400);
    assert.equal((await balance(p.id)).on_hand, 2);
    await assert.rejects(
      pool.query('UPDATE stock_movements SET on_hand_delta=999 WHERE product_id=$1', [p.id]),
      /IMMUTABLE_RECORD/,
    );
    await assert.rejects(
      pool.query('DELETE FROM stock_movements WHERE product_id=$1', [p.id]),
      /IMMUTABLE_RECORD/,
    );
  }));
test('Counts require different approver and reject stale balances', () =>
  measured('COUNT-CONTROLS', async () => {
    const p = await product(3);
    const own = await request(owner, 'POST', '/api/inventory/counts', {
      productId: p.id,
      warehouseId: counter,
      counted: 4,
      reason: 'Physical count test',
    });
    const self = await request(owner, 'POST', `/api/inventory/counts/${own.json().id}/approve`, {});
    assert.equal(self.statusCode, 403);
    const count = await request(warehouse, 'POST', '/api/inventory/counts', {
      productId: p.id,
      warehouseId: counter,
      counted: 4,
      reason: 'Physical count test',
    });
    assert.equal(
      (await request(owner, 'POST', `/api/inventory/counts/${count.json().id}/approve`, {})).statusCode,
      200,
    );
    assert.equal((await balance(p.id)).on_hand, 4);
    const stale = await request(warehouse, 'POST', '/api/inventory/counts', {
      productId: p.id,
      warehouseId: counter,
      counted: 4,
      reason: 'Stale physical test',
    });
    await request(sales, 'POST', '/api/sales', {
      warehouseId: counter,
      lines: [{ productId: p.id, quantity: 1 }],
      locale: 'en',
    });
    const reject = await request(owner, 'POST', `/api/inventory/counts/${stale.json().id}/approve`, {});
    assert.equal(reject.statusCode, 409);
    assert.equal(reject.json().code, 'COUNT_STALE');
  }));
test('SEC-01: costs, privileged routes, branch and tenant boundaries are server enforced', () =>
  measured('SEC-01', async () => {
    const p = await product(1);
    const response = await request(sales, 'GET', `/api/products/${p.id}`);
    assert.equal(response.statusCode, 200);
    assert.equal(response.json().costMinor, undefined);
    assert.ok(response.json().stock.every((x: any) => x.warehouseId === counter));
    for (const path of [
      '/api/suppliers',
      '/api/staff',
      '/api/audit',
      '/api/reports/stock.csv',
      '/api/openapi.json',
    ])
      assert.equal((await request(sales, 'GET', path)).statusCode, 403, path);
    assert.equal((await request(sales, 'GET', `/api/products?warehouseId=${depot}`)).statusCode, 403);
    assert.equal(
      (
        await request(sales, 'POST', '/api/sales', {
          warehouseId: depot,
          lines: [{ productId: p.id, quantity: 1 }],
          locale: 'en',
        })
      ).statusCode,
      403,
    );
    assert.equal(
      (
        await request(warehouse, 'POST', `/api/products/${p.id}/update`, {
          ...p.data,
          version: 1,
          priceMinor: 1,
        })
      ).statusCode,
      403,
    );
    assert.equal((await app.inject({ method: 'GET', url: '/api/products' })).statusCode, 401);
    assert.equal((await app.inject({ method: 'GET', url: '/api/shop/products' })).statusCode, 401);
    const foreignOrg = randomUUID();
    await pool.query('INSERT INTO organizations(id,name) VALUES($1,$2)', [
      foreignOrg,
      'Other isolated tenant',
    ]);
    const foreignProduct = (
      await pool.query(
        "INSERT INTO products(org_id,sku,names,brand,category,price_minor,cost_minor,search_text) VALUES($1,'FOREIGN','{}','Synthetic','test',0,0,'foreign') RETURNING id",
        [foreignOrg],
      )
    ).rows[0].id;
    assert.equal((await request(owner, 'GET', `/api/products/${foreignProduct}`)).statusCode, 404);
    assert.equal(
      (
        await request(owner, 'POST', '/api/inventory/receipts', {
          productId: foreignProduct,
          warehouseId: counter,
          quantity: 1,
          unit: 'PCS',
          reference: 'cross-tenant',
        })
      ).statusCode,
      404,
    );
  }));
test('SEC-02: CSRF, SQL injection, brute force, malformed image and public endpoints are defended', () =>
  measured('SEC-02', async () => {
    const p = await product();
    const body = { productId: p.id, warehouseId: counter, quantity: 1, unit: 'PCS', reference: 'csrf-test' };
    assert.equal(
      (
        await app.inject({
          method: 'POST',
          url: '/api/inventory/receipts',
          headers: { cookie: owner.cookie, 'idempotency-key': randomUUID() },
          payload: body,
        })
      ).statusCode,
      403,
    );
    assert.equal(
      (
        await app.inject({
          method: 'PATCH',
          url: '/api/me/locale',
          headers: { cookie: owner.cookie, 'x-csrf-token': owner.csrf, origin: 'https://evil.invalid' },
          payload: { locale: 'ar' },
        })
      ).statusCode,
      403,
    );
    const search = await request(
      sales,
      'GET',
      `/api/products?q=${encodeURIComponent("'; DROP TABLE products; --")}`,
    );
    assert.equal(search.statusCode, 200);
    assert.equal(search.json().total, 0);
    for (let i = 0; i < 10; i++)
      assert.equal(
        (
          await app.inject({
            method: 'POST',
            url: '/api/auth/login',
            payload: { email: 'nobody@demo.local', password: 'incorrect' },
          })
        ).statusCode,
        401,
      );
    assert.equal(
      (
        await app.inject({
          method: 'POST',
          url: '/api/auth/login',
          payload: { email: 'nobody@demo.local', password: 'incorrect' },
        })
      ).statusCode,
      429,
    );
    const bad = await request(owner, 'POST', `/api/products/${p.id}/media`, {
      data: Buffer.from('<script>alert(1)</script>').toString('base64'),
      mime: 'image/png',
      rights: 'Synthetic owned test',
    });
    assert.equal(bad.statusCode, 400);
    const fake = await request(owner, 'POST', `/api/products/${p.id}/media`, {
      data: Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 0]).toString('base64'),
      mime: 'image/png',
      rights: 'Synthetic owned test',
    });
    assert.equal(fake.statusCode, 400);
    const config = await app.inject({ url: '/api/config' });
    assert.equal(config.statusCode, 200);
    assert.deepEqual(Object.keys(config.json()), ['defaultLocale', 'passwordOnlyLogin', 'demo']);
    assert.equal(config.json().passwordOnlyLogin, false);
    assert.equal(config.json().demo, true);
  }));
test('Local password login preserves enrolled MFA and requires MFA again outside the local preview', () =>
  measured('LOCAL-PASSWORD-LOGIN', async () => {
    const saved = { flag: process.env.LOCAL_PREVIEW_PASSWORD_ONLY, mode: process.env.NODE_ENV, host: process.env.API_HOST };
    const fingerprints = async () => (await pool.query("SELECT id,md5(password_hash||coalesce(mfa_secret,'')||coalesce(mfa_last_step::text,'')) AS fingerprint FROM staff_users ORDER BY id")).rows;
    const before = await fingerprints();
    try {
      process.env.LOCAL_PREVIEW_PASSWORD_ONLY = 'true';
      process.env.NODE_ENV = 'development';
      process.env.API_HOST = '127.0.0.1';
      assert.equal((await app.inject({ url: '/api/config' })).json().passwordOnlyLogin, true);
      const attempt = (extra: Record<string, unknown> = {}, password = process.env.DEMO_PASSWORD) => app.inject({
        method: 'POST', url: '/api/auth/login', ...extra,
        payload: { email: 'owner@demo.local', password },
      });
      assert.equal((await attempt({}, 'deliberately-incorrect-password')).json().code, 'INVALID_CREDENTIALS');
      for (const role of ['owner', 'manager']) {
        const session = await login(role);
        assert.equal((await request(session, 'GET', '/api/dashboard')).statusCode, 200);
        assert.equal((await request(session, 'POST', '/api/auth/logout', {})).statusCode, 200);
        assert.equal((await request(session, 'GET', '/api/me')).statusCode, 401);
      }
      assert.deepEqual(await fingerprints(), before);
      for (const extra of [{ remoteAddress: '203.0.113.8' }, { headers: { host: 'business.example.com' } }]) {
        assert.equal((await attempt(extra)).json().code, 'MFA_REQUIRED');
        assert.equal((await app.inject({ url: '/api/config', ...extra })).json().passwordOnlyLogin, false);
      }
      process.env.NODE_ENV = 'production';
      assert.equal((await attempt()).json().code, 'MFA_REQUIRED');
      assert.equal((await app.inject({ url: '/api/config' })).json().passwordOnlyLogin, false);
      process.env.NODE_ENV = 'development';
      process.env.LOCAL_PREVIEW_PASSWORD_ONLY = 'false';
      assert.equal((await attempt()).json().code, 'MFA_REQUIRED');
    } finally {
      for (const [key, value] of Object.entries({ LOCAL_PREVIEW_PASSWORD_ONLY: saved.flag, NODE_ENV: saved.mode, API_HOST: saved.host })) {
        if (value === undefined) delete process.env[key]; else process.env[key] = value;
      }
    }
  }));

test('MFA: sensitive-role OTP required, replay rejected, session revoked', () =>
  measured('MFA-SESSION', async () => {
    const absent = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { email: 'manager@demo.local', password: process.env.DEMO_PASSWORD },
    });
    assert.equal(absent.json().code, 'MFA_REQUIRED');
    const manager = await login('manager', { totp: totp(process.env.DEMO_TOTP_SECRET!) });
    const replay = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: {
        email: 'manager@demo.local',
        password: process.env.DEMO_PASSWORD,
        totp: totp(process.env.DEMO_TOTP_SECRET!),
      },
    });
    assert.equal(replay.json().code, 'MFA_INVALID');
    assert.equal((await request(owner, 'POST', `/api/staff/${manager.id}/revoke`, {})).statusCode, 200);
    assert.equal((await request(manager, 'GET', '/api/me')).statusCode, 401);
    const temp = await login('buyer');
    await pool.query("UPDATE sessions SET last_seen=now()-interval '6 minutes' WHERE token_hash=$1", [
      hash(temp.cookie.split('=')[1]!),
    ]);
    assert.equal((await request(temp, 'GET', '/api/me')).statusCode, 401);
  }));
test('An idle owner session cannot issue staff invitations; current authenticated owner access remains valid', async () => {
  const token=randomUUID().replaceAll('-','')+randomUUID().replaceAll('-',''), csrf=randomUUID();
  const email=`idle-${randomUUID()}@example.invalid`;
  const lastSeen=new Date(Date.now()-630000);
  await pool.query("INSERT INTO sessions(token_hash,user_id,csrf_token,expires_at,last_seen) VALUES($1,$2,$3,now()+interval '8 hours',$4)",
    [hash(token),owner.id,csrf,lastSeen]);
  const idle={cookie:`ap_business=${token}`,csrf,id:owner.id};
  const payload={name:'Idle session verification',email,role:'sales',warehouseIds:[]};
  try{
    const rejected=await request(idle,'POST','/api/staff/invitations',payload);
    assert.equal(rejected.statusCode,401);
    assert.equal(rejected.json().code,'SESSION_EXPIRED');
    assert.equal((await pool.query('SELECT count(*) FROM invitations WHERE email=$1',[email])).rows[0].count,'0');
    assert.equal((await pool.query('SELECT last_seen FROM sessions WHERE token_hash=$1',[hash(token)])).rows[0].last_seen.getTime(),lastSeen.getTime());
    const allowed=await request(owner,'POST','/api/staff/invitations',payload);
    assert.equal(allowed.statusCode,200);
    assert.equal((await pool.query('SELECT count(*) FROM invitations WHERE email=$1',[email])).rows[0].count,'1');
  }finally{
    await pool.query('DELETE FROM sessions WHERE token_hash=$1',[hash(token)]);
    await pool.query('DELETE FROM invitations WHERE email=$1',[email]);
  }
});

test('DATA-01 subset: previews reject duplicate/existing/formula rows; idempotent import and safe revert', () =>
  measured('DATA-01-SMALL', async () => {
    const p = await product();
    const row = { ...p.data, sku: `IMPORT-${randomUUID()}` };
    const invalid = await request(owner, 'POST', '/api/imports/preview', {
      sourceId,
      rows: [row, row, { ...row, sku: p.data.sku }, { ...row, sku: '=HYPERLINK("evil")' }],
    });
    assert.equal(invalid.statusCode, 200);
    const report = invalid.json();
    assert.equal(report.valid, false);
    for (const code of ['DUPLICATE_SKU', 'SKU_EXISTS', 'FORMULA_REJECTED'])
      assert.ok(report.errors.some((x: any) => x.code === code));
    assert.equal((await request(owner, 'POST', `/api/imports/${report.id}/commit`, {})).statusCode, 409);
    const valid = await request(owner, 'POST', '/api/imports/preview', { sourceId, rows: [row] });
    assert.equal(valid.json().valid, true);
    const key = randomUUID();
    const commits = await Promise.all(
      Array.from({ length: 10 }, () =>
        request(owner, 'POST', `/api/imports/${valid.json().id}/commit`, {}, key),
      ),
    );
    assert.ok(commits.every((x) => x.statusCode === 200));
    assert.equal(
      (await pool.query('SELECT count(*) FROM products WHERE sku=$1', [row.sku])).rows[0].count,
      '1',
    );
    const imported = (await pool.query('SELECT id FROM products WHERE sku=$1', [row.sku])).rows[0].id;
    assert.equal(
      (
        await request(owner, 'POST', `/api/products/${imported}/update`, {
          ...row,
          version: 1,
          priceMinor: 13000,
        })
      ).statusCode,
      200,
    );
    const revert = await request(owner, 'POST', `/api/imports/${valid.json().id}/revert`, {});
    assert.equal(revert.statusCode, 409);
    assert.equal(revert.json().code, 'IMPORT_HAS_CHANGES');
  }));
test('DATA-02: variants remain separate and unreviewed fitment is never confirmed', () =>
  measured('DATA-02', async () => {
    const p = await product();
    const vehicle = {
      make: 'Synthetic',
      model: 'Same model',
      generation: 'G1',
      market: 'MA',
      yearFrom: 2020,
      yearTo: 2024,
      engine: 'ENGINE-A',
      fuel: 'DIESEL',
      transmission: 'MANUAL',
      body: 'VAN',
      sourceId,
      externalId: randomUUID(),
    };
    const a = await request(owner, 'POST', '/api/vehicles', vehicle),
      b = await request(owner, 'POST', '/api/vehicles', {
        ...vehicle,
        engine: 'ENGINE-B',
        externalId: randomUUID(),
      });
    assert.equal(a.statusCode, 200, a.body);
    assert.equal(b.statusCode, 200, b.body);
    assert.notEqual(a.json().id, b.json().id);
    assert.equal(
      (
        await request(owner, 'POST', '/api/fitments', {
          productId: p.id,
          vehicleId: a.json().id,
          status: 'VERIFIED',
          evidence: 'maybe',
          sourceId,
        })
      ).statusCode,
      409,
    );
    assert.equal(
      (
        await request(owner, 'POST', '/api/fitments', {
          productId: p.id,
          vehicleId: a.json().id,
          status: 'SOURCE_CLAIMED',
          evidence: 'Synthetic unreviewed claim only',
          sourceId,
        })
      ).statusCode,
      200,
    );
    const found = await request(sales, 'GET', `/api/products?vehicleId=${a.json().id}`);
    assert.equal(found.json().total, 0);
  }));
test('I18N: locale preference is per user; stock and receipt arithmetic do not change', () =>
  measured('I18N-API', async () => {
    const before = (await request(owner, 'GET', '/api/me')).json().user.locale;
    assert.equal((await request(sales, 'PATCH', '/api/me/locale', { locale: 'ar' })).statusCode, 200);
    assert.equal((await request(owner, 'GET', '/api/me')).json().user.locale, before);
    const second = await login('sales');
    assert.equal((await request(second, 'GET', '/api/me')).json().user.locale, 'ar');
    const p = await product(3);
    let expectedTotal = 0;
    for (const locale of ['ar', 'fr', 'en']) {
      const sale = await request(sales, 'POST', '/api/sales', {
        warehouseId: counter,
        lines: [{ productId: p.id, quantity: 1 }],
        locale,
      });
      assert.equal(sale.statusCode, 200);
      assert.equal(sale.json().totalMinor, 12550);
      expectedTotal += sale.json().totalMinor;
      const receipt = await request(sales, 'GET', `/api/sales/${sale.json().id}`);
      assert.equal(receipt.json().locale, locale);
      assert.equal(receipt.json().lines[0].sku, p.data.sku);
    }
    assert.equal(expectedTotal, 37650);
    assert.equal((await balance(p.id)).on_hand, 0);
    for (const locale of ['ar', 'fr', 'en']) {
      const report = await request(auditor, 'GET', `/api/reports/stock.csv?locale=${locale}`);
      assert.equal(report.statusCode, 200);
      assert.ok(report.body.includes(p.data.sku));
    }
  }));
test('REL-01 bounded failure: thrown transaction rolls back; REL-03 outbox replay is deduplicated', () =>
  measured('REL-01-ROLLBACK-REL-03', async () => {
    const count = Number((await pool.query('SELECT count(*) FROM suppliers')).rows[0].count);
    await assert.rejects(
      transaction(pool, async (c) => {
        await c.query("INSERT INTO suppliers(org_id,name) VALUES($1,'Injected failure')", [ORG_ID]);
        throw new Error('Injected connection-independent failure');
      }),
    );
    assert.equal(Number((await pool.query('SELECT count(*) FROM suppliers')).rows[0].count), count);
    for (let i = 0; i < 10; i++) await processOutbox(pool);
    const duplicates = (
      await pool.query(
        'SELECT event_id,consumer,count(*) FROM event_deliveries GROUP BY event_id,consumer HAVING count(*)>1',
      )
    ).rows;
    assert.equal(duplicates.length, 0);
  }));
test('Final reconciliation: every balance equals immutable ledger in every condition', () =>
  measured('LEDGER-RECONCILIATION', async () => {
    const result = await request(owner, 'GET', '/api/inventory/reconciliation');
    assert.equal(result.statusCode, 200, result.body);
    assert.deepEqual(result.json(), { balanced: true, items: [] });
    assert.equal(
      (
        await pool.query(
          'SELECT count(*) FROM inventory_balances WHERE on_hand<0 OR reserved<0 OR reserved>on_hand OR quarantine<0 OR damaged<0',
        )
      ).rows[0].count,
      '0',
    );
  }));

test('DATA-01 / REL-02 staged import validates errors, resumes checkpoints, protects partial products and respects source revocation', () =>
  measured('DATA-01-REL-02-IMPORT', async () => {
    const base = (await product()).data;
    const rows = Array.from({ length: 1000 }, (_, i) => ({
      ...base,
      sku: `BULK-${randomUUID()}-${i}`,
      status: 'ACTIVE_INTERNAL',
    }));
    const started = await request(owner, 'POST', '/api/bulk-imports', {
      sourceId,
      total: 1000,
      fileHash: hash(JSON.stringify(rows)),
    });
    assert.equal(started.statusCode, 200, started.body);
    const id = started.json().id;
    const key = randomUUID();
    const chunk = { offset: 0, rows };
    assert.equal(
      (await request(owner, 'POST', `/api/bulk-imports/${id}/chunks`, chunk, key)).statusCode,
      200,
    );
    assert.equal(
      (await request(owner, 'POST', `/api/bulk-imports/${id}/chunks`, chunk, key)).json().uploaded,
      1000,
    );
    assert.equal((await request(owner, 'POST', `/api/bulk-imports/${id}/validate`, {})).json().valid, true);
    assert.equal((await request(sales, 'POST', `/api/bulk-imports/${id}/commit`, {})).statusCode, 403);
    assert.equal((await request(owner, 'POST', `/api/bulk-imports/${id}/commit`, {})).statusCode, 200);
    assert.equal((await processImportChunk(pool)).processed, 500);
    assert.equal(
      (await pool.query('SELECT processed FROM bulk_import_jobs WHERE id=$1', [id])).rows[0].processed,
      500,
    );
    const half = (
      await pool.query(
        'SELECT p.* FROM products p JOIN bulk_import_rows r ON r.product_id=p.id WHERE r.job_id=$1 LIMIT 1',
        [id],
      )
    ).rows[0];
    assert.equal(half.status, 'DRAFT');
    await assert.rejects(
      pool.query("UPDATE products SET names='{}' WHERE id=$1", [half.id]),
      /IMPORT_IN_PROGRESS/,
    );
    await pool.query('UPDATE sources SET can_store=false WHERE id=$1', [sourceId]);
    assert.equal((await processImportChunk(pool)).paused, true);
    assert.equal((await request(owner, 'POST', `/api/bulk-imports/${id}/commit`, {})).statusCode, 409);
    assert.equal((await request(sales, 'GET', `/api/products/${half.id}`)).statusCode, 200);
    await pool.query('UPDATE sources SET can_store=true WHERE id=$1', [sourceId]);
    await request(owner, 'POST', `/api/bulk-imports/${id}/commit`, {});
    // A new worker invocation has no memory of the first half; the durable cursor is authoritative.
    assert.equal((await processImportChunk(pool)).done, true);
    assert.equal(
      (await pool.query('SELECT count(DISTINCT product_id) FROM bulk_import_rows WHERE job_id=$1', [id]))
        .rows[0].count,
      '1000',
    );
    assert.equal(
      (
        await pool.query(
          "SELECT count(*) FROM products p JOIN bulk_import_rows r ON r.product_id=p.id WHERE r.job_id=$1 AND p.status='ACTIVE_INTERNAL'",
          [id],
        )
      ).rows[0].count,
      '1000',
    );
    assert.equal((await request(owner, 'POST', `/api/bulk-imports/${id}/revert`, {})).statusCode, 200);
    const invalid = [
      { ...base, sku: 'BAD-FORMULA', names: { en: '=CMD()', fr: '', ar: '' } },
      { ...base, sku: 'BAD-DUPLICATE' },
      { ...base, sku: 'BAD-DUPLICATE' },
      { ...base, sku: 'BAD-FIELD', vin: 'INVALID' },
    ];
    const bad = (
      await request(owner, 'POST', '/api/bulk-imports', {
        sourceId,
        total: 4,
        fileHash: hash(JSON.stringify(invalid)),
      })
    ).json().id;
    await request(owner, 'POST', `/api/bulk-imports/${bad}/chunks`, { offset: 0, rows: invalid });
    const validation = (await request(owner, 'POST', `/api/bulk-imports/${bad}/validate`, {})).json();
    assert.equal(validation.valid, false);
    assert.equal(validation.errorCount, 3);
    assert.equal((await request(owner, 'POST', `/api/bulk-imports/${bad}/commit`, {})).statusCode, 409);
  }));

test('Bins conserve physical stock under concurrent sale, transfer, retries and damage',()=>measured('INV-BINS',async()=>{
 const p=await product(10);
 const first=(await request(owner,'GET',`/api/bins?warehouseId=${counter}&productId=${p.id}`)).json().items.find((b:any)=>b.isDefault);
 const second=await request(owner,'POST','/api/bins',{warehouseId:counter,code:'A-'+randomUUID().slice(0,8)});assert.equal(second.statusCode,200,second.body);const target=second.json().id;
 const body={productId:p.id,warehouseId:counter,fromBinId:first.id,toBinId:target,quantity:10,condition:'SELLABLE',reason:'Synthetic storage relocation'};
 const results=await Promise.all([request(owner,'POST','/api/inventory/bin-transfers',body),request(sales,'POST','/api/sales',{warehouseId:counter,lines:[{productId:p.id,quantity:1}],locale:'ar'})]);assert.equal(results[1]!.statusCode,200,results[1]!.body);assert.ok([200,409].includes(results[0]!.statusCode));assert.equal((await balance(p.id)).on_hand,9);
 const bad=await request(owner,'POST','/api/inventory/bin-transfers',{...body,quantity:999});assert.equal(bad.statusCode,409);
 assert.equal((await request(sales,'POST','/api/bins',{warehouseId:counter,code:'DENIED'})).statusCode,403);
 const key=randomUUID(),receipt={productId:p.id,warehouseId:counter,binId:target,quantity:2,unit:'PCS',condition:'DAMAGED',reference:'DAMAGED-'+randomUUID()};
 await request(owner,'POST','/api/inventory/receipts',receipt,key);await request(owner,'POST','/api/inventory/receipts',receipt,key);
 const targetBalance=(await request(owner,'GET',`/api/bins?warehouseId=${counter}&productId=${p.id}`)).json().items.find((b:any)=>b.id===target);assert.equal(targetBalance.damaged,2);assert.equal((await balance(p.id)).damaged,2);
 assert.equal((await request(owner,'GET','/api/bins/reconciliation')).json().balanced,true);
 assert.equal((await request(owner,'GET','/api/inventory/reconciliation')).json().balanced,true);
 await assert.rejects(pool.query('UPDATE bin_movements SET damaged_delta=999 WHERE product_id=$1',[p.id]),/IMMUTABLE_RECORD/);
}));

test('Translation approval records exact content and becomes invalid when content changes',()=>measured('I18N-CONTENT-REVIEW',async()=>{
 const p=await product();const body={locale:'ar',version:1,note:'Synthetic test reviewer inspected this exact Arabic description.'};
 assert.equal((await request(sales,'POST',`/api/products/${p.id}/translations/review`,body)).statusCode,403);
 const review=await request(owner,'POST',`/api/products/${p.id}/translations/review`,body);assert.equal(review.statusCode,200,review.body);
 const read=(await request(owner,'GET',`/api/products/${p.id}`)).json();assert.equal(read.translationStatus.ar,'APPROVED');
 assert.equal((await request(owner,'POST',`/api/products/${p.id}/translations/review`,body)).statusCode,409);
 assert.equal((await request(owner,'POST',`/api/products/${p.id}/update`,{...p.data,version:2,names:{...p.data.names,ar:'وصف تجريبي جديد'}})).statusCode,200);
 assert.equal((await request(owner,'GET',`/api/products/${p.id}`)).json().translationStatus.ar,'REVIEW_REQUIRED');
 const rows=(await pool.query('SELECT * FROM translation_reviews WHERE product_id=$1',[p.id])).rows;assert.equal(rows.length,1);assert.equal(rows[0].reviewer_id,owner.id);assert.equal(rows[0].content_hash.length,64);
 await assert.rejects(pool.query("UPDATE translation_reviews SET note='tampered' WHERE product_id=$1",[p.id]),/IMMUTABLE_RECORD/);
}));

test('Quotes do not reserve stock; exact tax snapshots survive locale changes and stale cart totals cannot sell',()=>measured('QUOTES-TAX',async()=>{
 const p=await product(5,{priceMinor:25});const pricing=(await request(owner,'GET','/api/pricing')).json();
 assert.equal((await request(sales,'POST','/api/settings/tax',{rateBps:2000,inclusive:false,configured:true,version:pricing.version})).statusCode,403);
 assert.equal((await request(owner,'POST','/api/settings/tax',{rateBps:2000,inclusive:false,configured:true,version:pricing.version})).statusCode,200);
 const key=randomUUID(),body={warehouseId:counter,locale:'fr',lines:[{productId:p.id,quantity:3}]};const quote=await request(sales,'POST','/api/quotes',body,key);assert.equal(quote.statusCode,200,quote.body);assert.equal(quote.json().totalMinor,90);assert.equal(quote.json().taxMinor,15);assert.equal((await request(sales,'POST','/api/quotes',body,key)).json().id,quote.json().id);assert.equal((await balance(p.id)).reserved,0);assert.equal((await balance(p.id)).on_hand,5);
 assert.equal((await request(sales,'POST',`/api/quotes/${quote.json().id}/cancel`,{})).statusCode,200);
 assert.equal((await request(sales,'POST','/api/sales',{...body,expectedTotalMinor:75})).json().code,'PRICE_CHANGED');assert.equal((await balance(p.id)).on_hand,5);
 const sale=await request(sales,'POST','/api/sales',{...body,locale:'ar',expectedTotalMinor:90});assert.equal(sale.statusCode,200,sale.body);assert.equal(sale.json().subtotalMinor,75);assert.equal(sale.json().totalMinor,90);assert.equal((await balance(p.id)).on_hand,2);
 const tax=(await request(owner,'GET','/api/pricing')).json();await request(owner,'POST','/api/settings/tax',{rateBps:0,inclusive:false,configured:false,version:tax.version});
 const receipt=(await request(sales,'GET',`/api/sales/${sale.json().id}`)).json();assert.equal(receipt.taxMinor,15);assert.equal(receipt.taxRateBps,2000);assert.equal(receipt.totalMinor,90);
}));

test('Invitations are one-use, require privileged MFA and disabling access revokes current and future sessions',()=>measured('SEC-ONBOARDING',async()=>{
 const email=`invited-${randomUUID()}@demo.local`,inv=await request(owner,'POST','/api/staff/invitations',{email,name:'Synthetic invited manager',role:'manager',warehouseIds:[counter]});assert.equal(inv.statusCode,200);
 const token=inv.json().token;const info=await app.inject({method:'POST',url:'/api/auth/invitation-info',payload:{token}});assert.equal(info.json().email,email);
 const body={token,password:process.env.DEMO_PASSWORD!,locale:'ar'};assert.equal((await app.inject({method:'POST',url:'/api/auth/accept-invitation',payload:body})).json().code,'MFA_REQUIRED');
 const accepted=await app.inject({method:'POST',url:'/api/auth/accept-invitation',payload:{...body,mfaSecret:process.env.DEMO_TOTP_SECRET!,totp:totp(process.env.DEMO_TOTP_SECRET!)}});assert.equal(accepted.statusCode,200,accepted.body);
 assert.equal((await app.inject({method:'POST',url:'/api/auth/accept-invitation',payload:body})).json().code,'INVITATION_INVALID');
 const signed=await app.inject({method:'POST',url:'/api/auth/login',payload:{email,password:process.env.DEMO_PASSWORD!,totp:totp(process.env.DEMO_TOTP_SECRET!)}});assert.equal(signed.statusCode,200);assert.equal(signed.json().user.locale,'ar');
 const member={cookie:String(signed.headers['set-cookie']).split(';')[0]!,csrf:signed.json().csrfToken,id:signed.json().user.id};assert.equal((await request(owner,'POST',`/api/staff/${member.id}/access`,{active:false})).statusCode,200);assert.equal((await request(member,'GET','/api/me')).statusCode,401);assert.equal((await app.inject({method:'POST',url:'/api/auth/login',payload:{email,password:process.env.DEMO_PASSWORD!}})).statusCode,401);
}));
