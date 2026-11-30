// Refund dialog shared by website owners, resellers and the platform owner.
import { useState } from 'react';
import { post } from '../lib/api';
import { money } from '../lib/format';
import { Button, Callout, Modal, Switch, TextInput, toast, toastError } from './kit';

export interface RefundableOrder { id: string; kind?: string; description: string; amount: number; refunded: number; currency: string; gateway: string }

export function RefundDialog({ order, url, onClose, onDone }: { order: RefundableOrder | null; url: string; onClose: () => void; onDone: () => void }) {
  const left = order ? Math.round((order.amount - order.refunded) * 100) / 100 : 0;
  const [amount, setAmount] = useState('');
  const [reason, setReason] = useState('');
  const [endPlan, setEndPlan] = useState(true);
  const [busy, setBusy] = useState(false);
  if (!order) return null;
  const value = amount === '' ? left : Number(amount);
  const manual = order.gateway === 'upi' || order.gateway === 'test';
  const full = value >= left;
  const submit = async () => {
    setBusy(true);
    try {
      const r = await post(url, { amount: value, reason, ...(order.kind === 'plan' ? { endPlan: full && endPlan } : {}) });
      toast(r.manual ? `Refund of ${money(value, order.currency)} recorded. Send the money back to the buyer yourself.` : `Refund of ${money(value, order.currency)} sent through ${order.gateway === 'razorpay' ? 'Razorpay' : 'Stripe'}.`);
      onDone();
      onClose();
    } catch (e) {
      toastError(e);
    }
    setBusy(false);
  };
  return (
    <Modal
      open
      onClose={onClose}
      title={`Refund: ${order.description}`}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="danger" busy={busy} disabled={!(value > 0) || value > left} onClick={submit}>
            Refund {money(value > 0 ? value : 0, order.currency)}
          </Button>
        </>
      }
    >
      <div className="stack" style={{ '--gap': '.9rem' } as any}>
        <p className="muted" style={{ margin: 0 }}>
          Paid {money(order.amount, order.currency)}
          {order.refunded > 0 ? `, ${money(order.refunded, order.currency)} already refunded` : ''}. You can refund up to {money(left, order.currency)}.
        </p>
        <TextInput label="Amount to refund" type="number" min={1} max={left} step="0.01" inputMode="decimal" placeholder={String(left)} value={amount} onChange={(e) => setAmount(e.target.value)} help="Leave empty to refund everything that is left." />
        <TextInput label="Reason (only you see this)" value={reason} maxLength={300} onChange={(e) => setReason(e.target.value)} />
        {order.kind === 'plan' && full && <Switch checked={endPlan} onChange={setEndPlan} label="End the customer’s plan now" help="Their paid features stop today. Turn off to let the plan run until its end date." />}
        {manual ? (
          <Callout tone="warn">This order was paid by {order.gateway === 'upi' ? 'UPI transfer' : 'test payment'}, which cannot be reversed automatically. We record the refund; send the money back to the buyer yourself.</Callout>
        ) : (
          <Callout>The money goes back to the buyer’s card, UPI or bank account through {order.gateway === 'razorpay' ? 'Razorpay' : 'Stripe'}, usually within 5 to 7 working days. This cannot be undone.</Callout>
        )}
      </div>
    </Modal>
  );
}
