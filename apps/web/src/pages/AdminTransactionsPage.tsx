import React, { useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ArrowRight, Clock, Download, Loader2 } from 'lucide-react';
import { adminApi, type AdminTransactionDto } from '@ticketshield/api-client';
import {
  ClearFiltersButton,
  DateRangeInputs,
  ErrorBanner,
  FilterBar,
  FilterSelect,
  PageHeader,
  Pagination,
  Pill,
  RetryButton,
  SearchBox,
  TableMessage,
  TableShell,
  errorText,
} from '../components/admin/AdminOpsUi';
import { TransactionDetailDrawer } from '../components/admin/TransactionDetailDrawer';
import { useAdminTransactions } from '../hooks/useAdminTransactions';
import { useNow } from '../hooks/useNow';
import { useUrlFilters } from '../hooks/useUrlFilters';
import {
  formatMoney,
  moneyNeverArrived,
  orderDateNote,
  readTransactionFilters,
  toTransactionParams,
  writeTransactionFilters,
} from '../utils/adminOps';
import { formatEventDateTime } from '../utils/formatters';
import {
  MONEY_STAGE_KEYS,
  MONEY_STAGE_TAB,
  moneyLocation,
  nextStep,
  transactionsCsv,
  type LocationTone,
} from '../utils/moneyStage';
import { AdminIncomingMoneyPage } from './AdminIncomingMoneyPage';

const COLUMNS = 7;

/** Màu số tiền của đơn chưa từng nhận tiền. */
const UNPAID_AMOUNT = 'text-[#98A2B3]';

const LOCATION_DOT: Record<LocationTone, string> = {
  // Cùng màu với các phần tổng: đang giữ xanh, người bán cam, người mua xanh ngọc. Đang chuyển thì vòng rỗng màu nơi đến.
  held: 'bg-[#257de0]',
  toSeller: 'bg-white ring-2 ring-inset ring-[#f47230]',
  seller: 'bg-[#f47230]',
  toBuyer: 'bg-white ring-2 ring-inset ring-[#00b894]',
  buyer: 'bg-[#00b894]',
  none: 'bg-slate-300',
};

/**
 * Giao dịch (thiết kế lại 4/12): trả lời "tiền của từng đơn đang ở đâu, bao giờ đi tiếp".
 * Hai phần: Orders (mỗi đơn một dòng, tab theo chỗ tiền đang nằm) và Incoming money (sổ tiền vào, BR-E07).
 * Bộ lọc nằm trên URL.
 */
export const AdminTransactionsPage: React.FC = () => {
  const [search, setSearch] = useSearchParams();
  const view = search.get('view') === 'incoming' ? 'incoming' : 'orders';
  const switchView = (next: 'orders' | 'incoming') => setSearch(next === 'incoming' ? { view: 'incoming' } : {});

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-[#E5EAF0] pb-4">
        <h1 className="text-xl font-bold text-[#101722] tracking-tight">Transactions</h1>
        <div role="tablist" aria-label="Transactions view" className="inline-flex rounded-lg border border-[#E5EAF0] bg-white p-0.5 shadow-2xs">
          {(
            [
              ['orders', 'Orders'],
              ['incoming', 'Incoming money'],
            ] as const
          ).map(([value, label]) => (
            <button
              key={value}
              type="button"
              role="tab"
              aria-selected={view === value}
              onClick={() => switchView(value)}
              className={`px-3 py-1 rounded-md text-xs font-semibold cursor-pointer ${
                view === value ? 'bg-[#101722] text-white' : 'text-[#667085] hover:text-[#101722]'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>
      {view === 'incoming' ? <AdminIncomingMoneyPage embedded /> : <OrdersView />}
    </div>
  );
};

const OrdersView: React.FC = () => {
  const { filters, update, reset } = useUrlFilters(readTransactionFilters, writeTransactionFilters);
  const params = useMemo(() => toTransactionParams(filters), [filters]);
  const { data, isPending, isError, error, refetch, isFetching } = useAdminTransactions(params);
  const events = useQuery({
    queryKey: ['admin', 'event-markups'],
    queryFn: () => adminApi.getAllEventMarkups(),
    refetchOnWindowFocus: false,
  });
  const now = useNow(60_000);
  const [selected, setSelected] = useState<AdminTransactionDto | null>(null);
  const [exporting, setExporting] = useState(false);

  const summary = data?.summary;
  const page = data?.transactions;
  const rows = page?.items ?? [];
  const counts = data?.stageCounts;
  const failedFirstLoad = isError && !data;
  const hasFilters = !!(
    filters.keyword ||
    filters.eventId ||
    filters.status ||
    filters.payoutStatus ||
    filters.holdOnly ||
    filters.from ||
    filters.to
  );
  const totalAll = counts ? Object.values(counts).reduce((sum, n) => sum + n, 0) : undefined;

  const eventOptions = useMemo(
    () => [
      { value: '', label: 'All events' },
      ...[...(events.data ?? [])]
        .sort((a, b) => a.eventName.localeCompare(b.eventName))
        .map((e) => ({ value: e.eventId, label: e.eventName })),
    ],
    [events.data]
  );

  // Xuất mọi dòng khớp bộ lọc (không chỉ trang đang xem), 100 dòng một lần, tối đa 2.000 dòng.
  const exportCsv = async () => {
    setExporting(true);
    try {
      const all: AdminTransactionDto[] = [];
      for (let p = 1; p <= 20; p++) {
        const res = await adminApi.getTransactions({ ...params, page: p, size: 100 });
        all.push(...res.transactions.items);
        if (p >= res.transactions.totalPages) break;
      }
      const blob = new Blob(['﻿' + transactionsCsv(all, new Date())], { type: 'text/csv;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `transactions-${new Date().toISOString().slice(0, 10)}.csv`;
      a.click();
      URL.revokeObjectURL(url);
    } finally {
      setExporting(false);
    }
  };

  const tabs: Array<{ value: string; label: string; count?: number }> = [
    { value: '', label: 'All', count: totalAll },
    ...MONEY_STAGE_KEYS.map((key) => ({ value: key, label: MONEY_STAGE_TAB[key], count: counts?.[key] })),
  ];

  return (
    <>
      <div role="tablist" aria-label="Where the money is" className="flex flex-wrap gap-1.5">
        {tabs.map((tab) => {
          const active = filters.stage === tab.value;
          return (
            <button
              key={tab.value || 'all'}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => update({ stage: tab.value })}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-semibold cursor-pointer transition-colors ${
                active
                  ? 'bg-[#101722] border-[#101722] text-white'
                  : 'bg-white border-[#E5EAF0] text-[#101722] hover:bg-slate-50'
              }`}
            >
              <span>{tab.label}</span>
              {tab.count !== undefined && (
                <span className={`font-mono text-[10.5px] tabular-nums ${active ? 'text-white/80' : 'text-[#667085]'}`}>{tab.count}</span>
              )}
            </button>
          );
        })}
      </div>

      {/* Tổng theo đúng bộ lọc và tab, đủ mọi trang. BE chia tiền từng đơn giống Dashboard,
          nên tiền vào = đang giữ + đã trả người bán + đã hoàn + doanh thu sàn. */}
      <section aria-label="Totals for these filters" className="bg-white border border-[#E5EAF0] rounded-xl px-4 py-3 shadow-2xs">
        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-2 text-xs">
          <Total label="Money in" value={summary?.totalInflowAmount} strong />
          <Op>=</Op>
          <Total label="Held" value={summary?.totalEscrowLockedAmount} dot="bg-[#257de0]" />
          <Op>+</Op>
          <Total label="Paid to sellers" value={summary?.totalPayoutCompletedAmount} dot="bg-[#f47230]" />
          <Op>+</Op>
          <Total label="Refunded" value={summary?.totalRefundedAmount} dot="bg-[#00b894]" />
          <Op>+</Op>
          <Total label="Platform revenue" value={summary?.totalNetRevenue} dot="bg-[#f2a600]" />
        </div>
        <p className="mt-1.5 text-[11px] text-[#667085]">{orderDateNote()} · follows the tab and filters</p>
      </section>

      <FilterBar>
        <SearchBox
          value={filters.keyword}
          onChange={(keyword) => update({ keyword })}
          placeholder="Ticket, event, buyer, seller, payment or payout code"
        />
        <FilterSelect ariaLabel="Event" value={filters.eventId} onChange={(eventId) => update({ eventId })} options={eventOptions} />
        <DateRangeInputs from={filters.from} to={filters.to} onChange={(range) => update(range)} />
        {hasFilters && <ClearFiltersButton onClick={reset} />}
        <div className="ml-auto flex items-center gap-2">
          <Link
            to="/admin/config?tab=buffer"
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-white border border-[#E5EAF0] text-[#101722] hover:bg-slate-50 transition-colors shadow-2xs"
          >
            <Clock className="w-3.5 h-3.5 text-[#667085]" />
            <span>Settlement clocks</span>
            <ArrowRight className="w-3 h-3 text-[#667085]" />
          </Link>
          <button
            type="button"
            onClick={() => void exportCsv()}
            disabled={exporting || !page || page.totalCount === 0}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-white border border-[#E5EAF0] text-[#101722] hover:bg-slate-50 transition-colors shadow-2xs disabled:opacity-50 cursor-pointer"
          >
            {exporting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Download className="w-3.5 h-3.5 text-[#667085]" />}
            <span>Export CSV</span>
          </button>
          <RetryButton onClick={() => void refetch()} busy={isFetching} label="Refresh" />
        </div>
      </FilterBar>

      {isError && data && (
        <ErrorBanner message={errorText(error, 'Could not refresh transactions.')} onRetry={() => void refetch()} busy={isFetching} />
      )}

      <TableShell
        head={
          <tr>
            <th className="py-3 px-3 min-w-[104px]">Created</th>
            <th className="py-3 px-3 min-w-[180px]">Event / Ticket</th>
            <th className="py-3 px-3 min-w-[150px]">Buyer → Seller</th>
            <th className="py-3 px-3 text-right min-w-[100px]">Buyer paid</th>
            <th className="py-3 px-3 text-right min-w-[100px]">Seller gets</th>
            <th className="py-3 px-3 min-w-[150px]">Money is</th>
            <th className="py-3 px-3 min-w-[190px]">Next step</th>
          </tr>
        }
      >
        {isPending ? (
          <TableMessage colSpan={COLUMNS} kind="loading" title="Loading transactions..." />
        ) : failedFirstLoad ? (
          <TableMessage
            colSpan={COLUMNS}
            kind="error"
            title="Unable to load transactions"
            detail={errorText(error)}
            action={<RetryButton onClick={() => void refetch()} busy={isFetching} />}
          />
        ) : rows.length === 0 ? (
          <TableMessage
            colSpan={COLUMNS}
            kind="empty"
            title={hasFilters || filters.stage ? 'No transactions match these filters' : 'No transactions yet'}
            action={hasFilters ? <ClearFiltersButton onClick={reset} /> : undefined}
          />
        ) : (
          rows.map((tx) => {
            const location = moneyLocation(tx);
            const next = nextStep(tx, now);
            const unpaid = moneyNeverArrived(tx.status);
            return (
              <tr
                key={tx.escrowId}
                tabIndex={0}
                onClick={() => setSelected(tx)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    setSelected(tx);
                  }
                }}
                className="hover:bg-slate-50/70 focus:bg-slate-50 focus:outline-none cursor-pointer"
              >
                <td className="py-3 px-3 font-mono text-[#667085] whitespace-nowrap">{formatEventDateTime(tx.createdAt)}</td>
                <td className="py-3 px-3">
                  <p className="font-semibold text-[#101722] truncate max-w-[240px]">{tx.eventName || '—'}</p>
                  <div className="mt-0.5 flex items-center gap-1.5">
                    <span className="font-mono text-[11px] text-[#667085] truncate max-w-[170px]" title={tx.newTicketCode || tx.originalTicketCode}>
                      {tx.newTicketCode || tx.originalTicketCode}
                    </span>
                    {tx.bundleId && <Pill tone="slate">COMBO</Pill>}
                    {tx.isSimulated && <Pill tone="zinc" title="Paid with the simulate button: no real money">SIMULATED</Pill>}
                  </div>
                </td>
                <td className="py-3 px-3 text-[#101722]">
                  <span className="truncate">{tx.buyerName || '—'}</span>
                  <span className="text-[#667085]"> → </span>
                  <span className="truncate">{tx.sellerName || '—'}</span>
                </td>
                {/* Đơn chưa từng nhận tiền (Pending, Expired, Cancelled): số chỉ là giá, hiện mờ. */}
                <td
                  className={`py-3 px-3 text-right font-mono tabular-nums whitespace-nowrap ${unpaid ? UNPAID_AMOUNT : ''}`}
                  title={unpaid ? 'No money received' : undefined}
                >
                  {formatMoney(tx.totalBuyerPaid)}
                </td>
                <td className={`py-3 px-3 text-right font-mono tabular-nums whitespace-nowrap ${unpaid ? UNPAID_AMOUNT : ''}`}>
                  {formatMoney(tx.netSellerPayout)}
                </td>
                <td className="py-3 px-3">
                  <span className="inline-flex items-center gap-1.5 text-[#101722] whitespace-nowrap">
                    <span className={`h-2 w-2 rounded-full shrink-0 ${LOCATION_DOT[location.tone]}`} aria-hidden="true" />
                    {location.label}
                  </span>
                </td>
                <td className="py-3 px-3" title={next.at ? formatEventDateTime(next.at) : undefined}>
                  <span className={next.done ? 'text-[#667085]' : 'text-[#101722]'}>{next.text}</span>
                  {next.when && <span className="block font-mono text-[11px] text-[#667085]">{next.when}</span>}
                </td>
              </tr>
            );
          })
        )}
      </TableShell>

      {page && (
        <Pagination
          page={page.pageNumber}
          totalPages={page.totalPages}
          totalCount={page.totalCount}
          onPage={(next) => update({ page: next })}
        />
      )}

      {selected && <TransactionDetailDrawer key={selected.escrowId} tx={selected} now={now} onClose={() => setSelected(null)} />}
    </>
  );
};

const Op: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <span className="text-[#98A2B3] font-mono text-sm" aria-hidden="true">
    {children}
  </span>
);

const Total: React.FC<{ label: string; value?: number; strong?: boolean; dot?: string }> = ({ label, value, strong, dot }) => (
  <span className="inline-flex flex-col">
    <span className="flex items-center gap-1 text-[10px] font-mono uppercase text-[#667085]">
      {dot && <span className={`h-2 w-2 rounded-[2px] ${dot}`} aria-hidden="true" />}
      {label}
    </span>
    <span className={`font-mono tabular-nums text-[#101722] ${strong ? 'text-lg font-bold' : 'text-sm font-semibold'}`}>
      {value === undefined ? '—' : formatMoney(value)}
    </span>
  </span>
);
