import React, { useState } from 'react';
import type { IncomingTransferDto } from '@ticketshield/api-client';
import {
  ErrorBanner,
  FilterBar,
  FilterSelect,
  PageHeader,
  Pill,
  RetryButton,
  StatCard,
  TableMessage,
  TableShell,
  errorText,
} from '../components/admin/AdminOpsUi';
import {
  MoneyBreakdownModal,
  MoneyCellButton,
  type MoneyBreakdownData,
} from '../components/admin/MoneyBreakdownModal';
import { useIncomingTransfers, useMatchIncomingTransfer } from '../hooks/useIncomingTransfers';
import { useNow } from '../hooks/useNow';
import { useUIStore } from '../stores/uiStore';
import { formatMoney } from '../utils/adminOps';
import { formatEventDateTime } from '../utils/formatters';
import {
  INCOMING_FILTER_OPTIONS,
  INCOMING_STATUS_LABEL,
  REFUND_STATUS_LABEL,
  incomingTone,
  matchDeadlineLabel,
  normalizeMatchReference,
} from '../utils/incomingMoney';
import { labelOf } from '../utils/moneyStatus';

const COLUMNS = 7;

/**
 * BR-E07: every SePay transfer that is not a plain exact payment of one order (no order found, paid twice,
 * too much, too little, after the hold, being checked with SePay). Unmatched money is what the platform
 * holds that belongs to no order yet; an admin can match a transfer to an order from the buyer's receipt
 * before it goes back to the sender after 72 hours.
 */
export const AdminIncomingMoneyPage: React.FC<{
  /** Inside the Transactions page (tab "Incoming money"): that page has the title, so only the refresh row shows. */
  embedded?: boolean;
}> = ({ embedded = false }) => {
  const [status, setStatus] = useState('');
  const { data, isPending, isError, error, refetch, isFetching } = useIncomingTransfers(status);
  const now = useNow(60_000);
  const [breakdown, setBreakdown] = useState<MoneyBreakdownData | null>(null);
  const rows = data?.items ?? [];
  const failedFirstLoad = isError && !data;

  const openTransferBreakdown = (row: IncomingTransferDto) => {
    const deadline = matchDeadlineLabel(row, now);
    const remainingHeld = Math.max(0, row.amount - (row.refundAmount || 0));
    setBreakdown({
      eyebrow: 'Incoming bank transfer',
      title: row.bankReference || 'Bank transfer',
      subtitle: formatEventDateTime(row.transactionDate || row.receivedAt),
      amountLabel: 'Transfer received',
      amountValue: formatMoney(row.amount),
      notice: row.lastVerificationError
        ? { tone: 'rose', text: row.lastVerificationError }
        : row.resolution
          ? { tone: 'neutral', text: row.resolution }
          : deadline
            ? { tone: 'amber', text: deadline }
            : undefined,
      lines: [
        { label: 'Amount received via bank', value: formatMoney(row.amount), emphasis: 'total' },
        {
          label: 'Queued / returned to sender',
          operator: '−',
          value: formatMoney(row.refundAmount || 0),
          hint: row.refundAmount > 0 ? labelOf(REFUND_STATUS_LABEL, row.refundStatus) : 'No refund queued',
        },
        {
          label: 'Remaining applied / held',
          operator: '=',
          value: formatMoney(remainingHeld),
          emphasis: 'total',
          dividerBefore: true,
        },
      ],
      meta: [
        { label: 'Match status', value: labelOf(INCOMING_STATUS_LABEL, row.matchStatus) },
        { label: 'Order reference', value: row.paymentReference || 'Unmatched' },
        { label: 'Transfer content', value: row.content || '—' },
        { label: 'Source', value: row.isSimulated ? 'Simulated' : 'SePay bank' },
      ],
    });
  };

  return (
    <div className="space-y-5">
      {embedded ? (
        <div className="flex items-center justify-between gap-3">
          <p className="text-xs text-[#667085]">
            Every bank transfer that was not a plain, exact payment of one order.
            {data ? ` ${rows.length} transfers.` : ''}
          </p>
          <RetryButton onClick={() => void refetch()} busy={isFetching} label="Refresh" />
        </div>
      ) : (
        <PageHeader
          title="Incoming Money"
          badge={data ? `${rows.length} transfers` : undefined}
          onRefresh={() => void refetch()}
          refreshing={isFetching}
        />
      )}

      <div className="space-y-1.5">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
          <StatCard
            label="Unmatched money"
            value={data ? formatMoney(data.totalUnmatchedMoney) : '—'}
            hint="Held by the platform, belongs to no order yet"
            allTime
          />
          <StatCard label="Waiting for a match" value={data ? formatMoney(data.waitingForMatch) : '—'} allTime />
          <StatCard label="Return queued" value={data ? formatMoney(data.returnPending) : '—'} allTime />
        </div>
        <p className="text-[11px] text-[#667085]">
          Returns are simulated: no real bank transfer is made. A transfer nobody matches within 72 hours goes back to the sender.
        </p>
      </div>

      <FilterBar>
        <FilterSelect ariaLabel="Ledger status" value={status} onChange={setStatus} options={INCOMING_FILTER_OPTIONS} />
      </FilterBar>

      {isError && data && (
        <ErrorBanner message={errorText(error, 'Could not refresh the ledger.')} onRetry={() => void refetch()} busy={isFetching} />
      )}

      <TableShell
        head={
          <tr>
            <th className="py-3 px-3 min-w-[110px]">Received</th>
            <th className="py-3 px-3 min-w-[170px]">Bank transfer</th>
            <th className="py-3 px-3 text-right min-w-[110px]">Amount</th>
            <th className="py-3 px-3 min-w-[130px]">What it is</th>
            <th className="py-3 px-3 min-w-[110px]">Order</th>
            <th className="py-3 px-3 text-right min-w-[140px]">Money back</th>
            <th className="py-3 px-3 min-w-[220px]">Action</th>
          </tr>
        }
      >
        {isPending ? (
          <TableMessage colSpan={COLUMNS} kind="loading" title="Loading the ledger..." />
        ) : failedFirstLoad ? (
          <TableMessage
            colSpan={COLUMNS}
            kind="error"
            title="Unable to load the ledger"
            detail={errorText(error)}
            action={<RetryButton onClick={() => void refetch()} busy={isFetching} />}
          />
        ) : rows.length === 0 ? (
          <TableMessage colSpan={COLUMNS} kind="empty" title="Nothing to review" />
        ) : (
          rows.map((row) => <LedgerRow key={row.id} row={row} now={now} onInspect={() => openTransferBreakdown(row)} />)
        )}
      </TableShell>

      <MoneyBreakdownModal data={breakdown} onClose={() => setBreakdown(null)} />
    </div>
  );
};

const LedgerRow: React.FC<{ row: IncomingTransferDto; now: Date; onInspect: () => void }> = ({ row, now, onInspect }) => {
  const deadline = matchDeadlineLabel(row, now);
  return (
    <tr className="align-top hover:bg-slate-50/70">
      <td className="py-3 px-3 font-mono text-[#667085] whitespace-nowrap">
        {formatEventDateTime(row.transactionDate || row.receivedAt)}
      </td>
      <td className="py-3 px-3">
        <p className="font-mono text-[11px] text-[#101722] truncate max-w-[200px]" title={row.bankReference}>
          {row.bankReference}
        </p>
        <p className="mt-0.5 text-[11px] text-[#667085] truncate max-w-[200px]" title={row.content}>
          {row.content || '—'}
        </p>
        {row.isSimulated && <Pill tone="zinc">SIMULATED</Pill>}
      </td>
      <td className="py-3 px-3 text-right whitespace-nowrap">
        <MoneyCellButton amount={formatMoney(row.amount)} strong title="Click to inspect transfer amount" onClick={onInspect} />
      </td>
      <td className="py-3 px-3">
        <Pill tone={incomingTone(row.matchStatus)}>{labelOf(INCOMING_STATUS_LABEL, row.matchStatus)}</Pill>
        {row.resolution && <p className="mt-1 text-[11px] text-[#667085] max-w-[220px]">{row.resolution}</p>}
        {row.lastVerificationError && (
          <p className="mt-1 text-[11px] text-rose-600 max-w-[220px]">{row.lastVerificationError}</p>
        )}
      </td>
      <td className="py-3 px-3 font-mono text-[11px] text-[#101722] whitespace-nowrap">{row.paymentReference || '—'}</td>
      <td className="py-3 px-3 text-right text-[11px]">
        {row.refundAmount > 0 ? (
          <MoneyCellButton
            amount={formatMoney(row.refundAmount)}
            sublabel={labelOf(REFUND_STATUS_LABEL, row.refundStatus)}
            title="Click to inspect refund breakdown"
            onClick={onInspect}
          />
        ) : (
          <span className="text-[#667085]">—</span>
        )}
        {deadline && <span className="block mt-1 text-amber-700">{deadline}</span>}
      </td>
      <td className="py-3 px-3">{row.canMatch ? <MatchForm row={row} /> : <span className="text-[#667085]">—</span>}</td>
    </tr>
  );
};

/** Match an unmatched transfer to the order on the buyer's receipt; applied like a normal payment. */
const MatchForm: React.FC<{ row: IncomingTransferDto }> = ({ row }) => {
  const [value, setValue] = useState('');
  const [fieldError, setFieldError] = useState<string | null>(null);
  const match = useMatchIncomingTransfer();
  const { showToast } = useUIStore();

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    const { reference, error } = normalizeMatchReference(value);
    setFieldError(error);
    if (!reference) return;
    if (!window.confirm(`Apply ${formatMoney(row.amount)} to order ${reference}? This is treated as the buyer's payment.`)) return;
    match.mutate(
      { id: row.id, paymentReference: reference },
      {
        onSuccess: (result) =>
          showToast(`Transfer applied to ${reference}${result?.matchStatus ? ` (${result.matchStatus})` : ''}.`, 'success'),
        onError: (err) => showToast(errorText(err, 'Could not match this transfer.'), 'error'),
      }
    );
  };

  return (
    <form onSubmit={submit} className="flex flex-col gap-1">
      <div className="flex items-center gap-1.5">
        <input
          value={value}
          onChange={(e) => setValue(e.target.value)}
          placeholder="Payment code, e.g. TS1A2B3C4D"
          aria-label="Payment code of the order"
          className="w-40 px-2 py-1 rounded-md border border-[#E5EAF0] text-[11px] font-mono focus:outline-none focus:border-[#F45135]"
        />
        <button
          type="submit"
          disabled={match.isPending}
          className="px-2.5 py-1 rounded-md text-[11px] font-semibold bg-[#101722] text-white hover:bg-black disabled:opacity-50"
        >
          {match.isPending ? 'Matching...' : 'Match'}
        </button>
      </div>
      {fieldError && <span className="text-[11px] text-rose-600">{fieldError}</span>}
    </form>
  );
};
