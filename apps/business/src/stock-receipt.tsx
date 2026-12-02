import React, { type Dispatch, type SetStateAction } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { ApiError } from './api';
import { Field, ErrorBanner, useLoad } from './components';
import { useApp } from './context';
import { ProductSelect, WarehouseSelect, whole } from './operations';
import type { Product } from './types';
import { quantity } from '../../../packages/i18n/src/index';
import './stock-receipt.css';

const conditions = ['SELLABLE', 'QUARANTINE', 'DAMAGED'] as const;
type Condition = typeof conditions[number];
type Bin = { id: string; code: string; warehouseId: string; isDefault: boolean };
type Order = { id: string; reference: string; warehouseId: string; status: string; supplierName: string };
type DraftLine = {
  key: string; product?: Product; count: string; unit: 'PCS' | 'CARTON'; condition: Condition; bin?: Bin;
};
export type ReceiptDraft = { reference: string; purchaseId: string; manualOrder: boolean; lines: DraftLine[] };
const newLine = (): DraftLine => ({ key: crypto.randomUUID(), count: '1', unit: 'PCS', condition: 'SELLABLE' });
export const newReceipt = (): ReceiptDraft => ({ reference: '', purchaseId: '', manualOrder: false, lines: [newLine()] });

export function buildReceipt(draft: ReceiptDraft, warehouseId: string) {
  const reference = draft.reference.trim();
  if (reference.length < 2 || reference.length > 120) throw new ApiError('receiptNeedsReference');
  const review = draft.lines.map(line => {
    if (!line.product) throw new ApiError('receiptNeedsProduct');
    const count = whole(line.count);
    const pack = line.unit === 'CARTON' ? line.product.packSize : 1;
    if (count > 1000000 || count * pack > 10000000) throw new ApiError('INVALID_QUANTITY');
    if (line.bin && line.bin.warehouseId !== warehouseId) throw new ApiError('VALIDATION_ERROR');
    return {
      sku: line.product.sku, count, pack, pieces: count * pack, binCode: line.bin?.code,
      line: {
        productId: line.product.id, quantity: count, unit: line.unit, condition: line.condition,
        ...(line.bin ? { binId: line.bin.id } : {}),
        ...(line.unit === 'CARTON' ? { expectedPackSize: pack } : {}),
      },
    };
  });
  const header = { warehouseId, reference, ...(draft.purchaseId.trim() ? { purchaseId: draft.purchaseId.trim() } : {}) };
  const body = review.length === 1 ? { ...header, ...review[0]!.line } : { ...header, lines: review.map(row => row.line) };
  return { body, review };
}

export function ReceiptEditor({ draft, setDraft, warehouseId, onWarehouse, lastReceiptId }: {
  draft: ReceiptDraft; setDraft: Dispatch<SetStateAction<ReceiptDraft>>; warehouseId: string;
  onWarehouse: (warehouse: string) => void;
  lastReceiptId?: string;
}) {
  const { t, locale } = useApp();
  const bins = useLoad<{ items: Bin[] }>(warehouseId ? '/bins?warehouseId=' + warehouseId : null);
  const orders = useLoad<{ items: Order[] }>('/purchases', [lastReceiptId]);
  const openOrders = orders.data?.items.filter(order =>
    order.warehouseId === warehouseId && ['ORDERED', 'PART_RECEIVED'].includes(order.status)) ?? [];
  function updateLine(key: string, patch: Partial<DraftLine>) {
    setDraft(previous => ({ ...previous, lines: previous.lines.map(line => line.key === key ? { ...line, ...patch } : line) }));
  }
  return <>
    <WarehouseSelect value={warehouseId} onChange={id => {
      onWarehouse(id);
      setDraft(previous => ({ ...previous, purchaseId: '', manualOrder: false,
        lines: previous.lines.map(line => ({ ...line, bin: undefined })) }));
    }} />
    <Field label={t('deliveryReference')}>
      <input dir="auto" data-testid="receipt-reference" maxLength={120} value={draft.reference}
        onChange={e => setDraft({ ...draft, reference: e.target.value })} />
    </Field>
    <Field label={[t('receiptPurchase'), t('optional')].join(' · ')}>
      <select value={draft.manualOrder ? 'manual' : draft.purchaseId} onChange={e =>
        setDraft({ ...draft, manualOrder: e.target.value === 'manual', purchaseId: e.target.value === 'manual' ? '' : e.target.value })}>
        <option value="">—</option>
        {openOrders.map(order => <option key={order.id} value={order.id}>{order.reference} · {order.supplierName}</option>)}
        <option value="manual">{t('receiptOrderId')}</option>
      </select>
    </Field>
    {draft.manualOrder && <Field label={t('purchaseId')}>
      <input dir="ltr" value={draft.purchaseId} onChange={e => setDraft({ ...draft, purchaseId: e.target.value })} />
    </Field>}
    <ErrorBanner error={bins.error || orders.error} />
    {draft.lines.map((line, index) => {
      const number = quantity(index + 1, locale);
      const testId = (field: string) => 'receipt-' + field + (index ? '-' + (index + 1) : '');
      return <fieldset className="span-2 receiving-line" key={line.key} data-testid={testId('line')}>
        <legend>{t('receivingLine', { number })}</legend>
        <div className="receipt-line-fields">
          <div className="span-2"><ProductSelect value={line.product?.id ?? ''} selectedProduct={line.product}
            testId={testId('product')} onChange={(_id, product) => updateLine(line.key, { product })} /></div>
          <Field label={t('quantity')}>
            <input dir="ltr" inputMode="numeric" data-testid={testId('quantity')} value={line.count}
              onChange={e => updateLine(line.key, { count: e.target.value })} />
          </Field>
          <Field label={t('unit')}>
            <select value={line.unit} data-testid={testId('unit')} onChange={e => updateLine(line.key, { unit: e.target.value as DraftLine['unit'] })}>
              <option value="PCS">{t('PCS')}</option>
              <option value="CARTON">{t('CARTON')}{line.product && ' · ' + quantity(line.product.packSize, locale) + ' ' + t('PCS')}</option>
            </select>
          </Field>
          <Field label={t('condition')}>
            <select value={line.condition} data-testid={testId('condition')} onChange={e => updateLine(line.key, { condition: e.target.value as Condition })}>
              {conditions.map(value => <option key={value} value={value}>{t(value)}</option>)}
            </select>
          </Field>
          <Field label={t('binCode')}>
            <select value={line.bin?.id ?? ''} data-testid={testId('bin')} onChange={e =>
              updateLine(line.key, { bin: bins.data?.items.find(bin => bin.id === e.target.value) })}>
              <option value="">{t('defaultReceivingBin')}</option>
              {bins.data?.items.filter(bin => !bin.isDefault && bin.warehouseId === warehouseId)
                .map(bin => <option key={bin.id} value={bin.id}>{bin.code}</option>)}
            </select>
          </Field>
        </div>
        {draft.lines.length > 1 && <button className="text-button" type="button"
          onClick={() => setDraft(previous => ({ ...previous, lines: previous.lines.filter(row => row.key !== line.key) }))}>
          <Trash2 size={16} aria-hidden="true" /> {t('removeReceivingLine', { number })}
        </button>}
      </fieldset>;
    })}
    <div className="span-2"><button type="button" className="button secondary" data-testid="receipt-add-line"
      disabled={draft.lines.length >= 100} onClick={() => setDraft(previous => ({ ...previous, lines: [...previous.lines, newLine()] }))}>
      <Plus size={16} aria-hidden="true" /> {t('addReceivingLine')}
    </button></div>
  </>;
}

export function ReceiptReview({ rows }: { rows: ReturnType<typeof buildReceipt>['review'] }) {
  const { t, locale } = useApp();
  return <div className="receipt-review" data-testid="receipt-review">
    <ul>{rows.map((row, index) => <li key={index}>
      <bdi dir="ltr">{row.sku}</bdi>
      <span>{row.binCode ? <bdi>{row.binCode}</bdi> : t('defaultReceivingBin')} · {t(row.line.condition)}</span>
      <span>{t('receiptLineCalculation', {
        count: quantity(row.count, locale), pack: quantity(row.pack, locale), pieces: quantity(row.pieces, locale),
      })}</span>
    </li>)}</ul>
    <strong>{t('receiptTotalPieces', { pieces: quantity(rows.reduce((sum, row) => sum + row.pieces, 0), locale) })}</strong>
  </div>;
}
