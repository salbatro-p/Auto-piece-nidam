import React, {useState} from 'react';
import {quantity as formatQuantity} from '../../../packages/i18n/src/index';
import {ApiError} from './api';
import {ErrorBanner, Field, Modal, MutationState, useLoad, useMutation} from './components';
import {useApp} from './context';
import {ProductSelect, WarehouseSelect, whole} from './operations';
import type {Product} from './types';

type Mode = 'hold'|'SELLABLE'|'DAMAGED'|'locate';
type Bin = {id:string;code:string;onHand:number;quarantine:number;protected:number};
type Quality = {
  productId:string;warehouseId:string;available:number;bins:Bin[];unlocated:{id:string;quantity:number}[];
};
const labels = {hold:'qualityHold',SELLABLE:'qualityRelease',DAMAGED:'qualityDamage',locate:'qualityLocate'} as const;

export function StockQuality({onSaved}:{onSaved:()=>void}) {
  const {t,locale,can,warehouses,notify,online}=useApp();
  const [open,setOpen]=useState(false);
  const [warehouse,setWarehouse]=useState('');
  const [product,setProduct]=useState<Product>();
  const [mode,setMode]=useState<Mode>('hold');
  const [binId,setBin]=useState('');
  const [amount,setAmount]=useState('1');
  const [reason,setReason]=useState('');
  const [returnId,setReturn]=useState('');
  const [counts,setCounts]=useState<Record<string,string>>({});
  const [confirmed,setConfirmed]=useState(false);
  const [error,setError]=useState<unknown>();
  const save=useMutation();
  const warehouseId=warehouse||warehouses[0]?.id||'';
  const data=useLoad<Quality>(open&&product&&warehouseId
    ? '/inventory/quality?'+new URLSearchParams({productId:product.id,warehouseId}) : null);
  const state=data.data?.productId===product?.id && data.data?.warehouseId===warehouseId ? data.data : undefined;
  const bin=state?.bins.find(b=>b.id===binId);
  const selectedReturn=state?.unlocated.find(r=>r.id===returnId);
  const capacity=bin&&state ? mode==='hold' ? Math.min(bin.onHand,state.available) : bin.quarantine-bin.protected : 0;
  const busy=save.busy||Boolean(save.pending);
  function resetSelection(){
    setBin('');setReturn('');setCounts({});setConfirmed(false);setError(undefined);setReason('');setAmount('1');
  }
  async function submit(e:React.FormEvent) {
    e.preventDefault();setError(undefined);
    try {
      let result;
      if(save.pending){
        result=await save.run(save.pending.path,save.pending.body);
      } else {
        if(!product||!state||reason.trim().length<3)throw new ApiError('VALIDATION_ERROR');
        if(mode==='locate'){
          if(!selectedReturn||!confirmed)throw new ApiError('VALIDATION_ERROR');
          const locations=state.bins.flatMap(b=>{
            const value=(counts[b.id]??'').trim();
            const n=value?whole(value,true):0;
            return n?[{binId:b.id,quantity:n}]:[];
          });
          if(locations.reduce((sum,b)=>sum+b.quantity,0)!==selectedReturn.quantity)throw new ApiError('RETURN_LOCATION_QUANTITY');
          result=await save.run('/inventory/returns/'+selectedReturn.id+'/locate',{locations,confirmed:true,reason});
        }else{
          const n=whole(amount);
          if(!bin)throw new ApiError('VALIDATION_ERROR');
          if(mode!=='hold'&&state.unlocated.length)throw new ApiError('RETURN_LOCATION_REQUIRED');
          if(n>capacity)throw new ApiError(mode==='hold'?'INSUFFICIENT_STOCK':'QUARANTINE_RESERVED_FOR_RETURN');
          const body={productId:product.id,warehouseId,binId,quantity:n,reason};
          result=mode==='hold' ? await save.run('/inventory/quality/hold',body)
            :await save.run('/inventory/quality/dispose',{...body,condition:mode});
        }
      }
      if(result){notify(mode==='locate'?'qualityRecorded':'qualitySaved');resetSelection();setMode('hold');data.reload();onSaved();}
    }catch(err){setError(err);}
  }
  if(!can('receive'))return null;
  return <>
    <button type="button" className="button secondary" data-testid="quality-open" onClick={()=>setOpen(true)}>{t('stockQuality')}</button>
    {open&&<Modal title={t('stockQuality')} dismissible={!busy} onClose={()=>setOpen(false)}>
        <form onSubmit={submit} noValidate>
          <fieldset disabled={busy}>
            <WarehouseSelect value={warehouseId} onChange={id=>{setWarehouse(id);resetSelection();setMode('hold')}}/>
            <ProductSelect testId="quality-product" value={product?.id??''} selectedProduct={product}
              onChange={(_,p)=>{setProduct(p);resetSelection();setMode('hold')}}/>
            {product && <Field label={t('sku')}>
              <bdi className="quality-selected-sku" data-testid="quality-selected-sku" dir="ltr">{product.sku}</bdi>
            </Field>}
            <Field label={t('operation')}><select data-testid="quality-operation" value={mode}
              onChange={e=>{setMode(e.target.value as Mode);resetSelection()}}>
              <option value="hold">{t(labels.hold)}</option>
              {can('approve')&&<><option value="SELLABLE">{t(labels.SELLABLE)}</option><option value="DAMAGED">{t(labels.DAMAGED)}</option>
                {Boolean(state?.unlocated.length)&&<option value="locate">{t(labels.locate)}</option>}</>}
            </select></Field>
            {state && mode!=='locate' && <>
              <Field label={t('binCode')}><select data-testid="quality-bin" value={binId} onChange={e=>setBin(e.target.value)}>
                <option value="">—</option>{state.bins.map(b=><option key={b.id} value={b.id}>{b.code}</option>)}
              </select></Field>
              {bin&&<p aria-live="polite">{t(mode==='hold'?'qualityHoldCapacity':'qualityFree')} · <bdi>{formatQuantity(mode!=='hold'&&state.unlocated.length?0:capacity,locale)}</bdi>
                <br/>{t('qualityProtected')} · <bdi>{formatQuantity(bin.protected,locale)}</bdi></p>}
              {mode!=='hold'&&Boolean(state.unlocated.length)&&<p className="notice warning">{t('RETURN_LOCATION_REQUIRED')}</p>}
              <Field label={t('quantity')}><input data-testid="quality-quantity" dir="ltr" inputMode="numeric" value={amount} onChange={e=>setAmount(e.target.value)}/></Field>
            </>}
            {state && mode==='locate' && <>
              <p>{t('qualityLocateHelp')}</p>
              <Field label={t('returnId')}><select value={returnId} onChange={e=>{setReturn(e.target.value);setCounts({});setConfirmed(false)}}>
                <option value="">—</option>{state.unlocated.map(r=><option key={r.id} value={r.id}>{r.id} · {formatQuantity(r.quantity,locale)}</option>)}
              </select></Field>
              {selectedReturn&&state.bins.filter(b=>b.quarantine>b.protected).map(b=>
                <Field key={b.id} label={b.code}><input inputMode="numeric" dir="ltr" value={counts[b.id]??''}
                  onChange={e=>setCounts({...counts,[b.id]:e.target.value})}/></Field>)}
              <label><input type="checkbox" checked={confirmed} onChange={e=>setConfirmed(e.target.checked)}/>{t('qualityPhysical')}</label>
            </>}
            <Field label={t('reason')}><textarea data-testid="quality-reason" dir="auto" maxLength={300} value={reason} onChange={e=>setReason(e.target.value)}/></Field>
          </fieldset>
          <ErrorBanner error={data.error??error}/><MutationState state={save}/>
          <button data-testid="quality-submit" className="button primary" disabled={!online||save.busy||(!save.pending&&(!state||data.loading||!!data.error||!reason.trim()||(mode==='locate'?(!selectedReturn||!confirmed):!bin)))}>{t(save.pending?'retry':labels[mode])}</button>
        </form>
      </Modal>}
  </>;
}
