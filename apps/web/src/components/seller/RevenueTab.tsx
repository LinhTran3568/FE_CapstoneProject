import React, { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, ArrowDownLeft, Calendar, Check, ChevronLeft, ChevronRight, Clock, MapPin, RefreshCw, Search, ShieldCheck, Wallet } from 'lucide-react';
import type { MyPayoutDto, SellerListingDto } from '@ticketshield/types';
import { listingsFailedBeforeAnyData, useMyListings } from '../../hooks/useMyListings';
import { useMyPayouts } from '../../hooks/useMyPayouts';
import { formatEventDateTime, formatVND } from '../../utils/formatters';
import { ESCROW_STATUS_LABEL, PAYOUT_STATUS_LABEL, labelOf } from '../../utils/moneyStatus';
import { expectedPayout, holdState, selectHoldingListings, sellerRevenueSummary, sellerRevenueEntries, filterSellerRevenueEntries } from '../../utils/sellerPayout';
import { DisputeProgressDrawer, type DisputeProgressTarget } from '../dispute/DisputeProgressDrawer';
import { settleWaitText } from '../../utils/settlePolling';
import { useBackoffRefresh } from '../../hooks/useBackoffRefresh';

export { selectHoldingListings };

export function formatHoldCountdown(unlockAt: string, now: number): {
  waiting: boolean;
  hours: string;
  minutes: string;
  seconds: string;
} {
  const pad = (value: number) => String(value).padStart(2, '0');
  const target = new Date(unlockAt).getTime();
  if (Number.isNaN(target) || target <= now) {
    return { waiting: true, hours: '00', minutes: '00', seconds: '00' };
  }
  const totalSeconds = Math.floor((target - now) / 1000);
  return {
    waiting: false,
    hours: pad(Math.floor(totalSeconds / 3600)),
    minutes: pad(Math.floor((totalSeconds % 3600) / 60)),
    seconds: pad(totalSeconds % 60),
  };
}

const EVENT_THUMBNAILS = [
  '/images/landing/featured-1.jpg',
  '/images/landing/featured-2.jpg',
  '/images/landing/concert.jpg',
  '/images/landing/festival.jpg',
  '/images/landing/hero-concert.jpg',
];

function eventThumbnail(listingId: string) {
  const sum = listingId.split('').reduce((total, char) => total + char.charCodeAt(0), 0);
  return EVENT_THUMBNAILS[sum % EVENT_THUMBNAILS.length];
}

const payoutMark = (status: string) => {
  if (status === 'Success') return { icon: Check, className: 'text-[#20C997]' };
  if (status === 'Failed') return { icon: AlertTriangle, className: 'text-rose-300' };
  if (status === 'Processing' || status === 'Pending') return { icon: Clock, className: 'text-amber-200' };
  return { icon: Clock, className: 'text-[#8B929C]' };
};

const formatWhen = (iso: string) => {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  const datePart = new Intl.DateTimeFormat('en-US', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(date);
  const timePart = new Intl.DateTimeFormat('en-US', {
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
  return `${datePart} ${timePart}`;
};

export const RevenueTab: React.FC<{
  preview?: { listings: SellerListingDto[]; payouts: MyPayoutDto[] };
}> = ({ preview }) => {
  const listingsQuery = useMyListings(undefined, !preview);
  const payoutsQuery = useMyPayouts(!preview);
  const now = useNow();

  const holding = useMemo(
    () => selectHoldingListings(preview?.listings ?? listingsQuery.data ?? []),
    [preview?.listings, listingsQuery.data]
  );
  const payouts = preview?.payouts ?? payoutsQuery.data ?? [];
  const listingsPending = !preview && listingsQuery.isPending;
  const listingsError = !preview && listingsFailedBeforeAnyData(listingsQuery.data, listingsQuery.isError);
  const payoutsPending = !preview && payoutsQuery.isPending;
  const payoutsError = !preview && payoutsQuery.isError;
  const summary = sellerRevenueSummary(preview?.listings ?? listingsQuery.data ?? [], payouts);
  const [keyword, setKeyword] = useState('');
  const [status, setStatus] = useState('all');
  const [page, setPage] = useState(1);
  const [progressTarget, setProgressTarget] = useState<DisputeProgressTarget | null>(null);
  const transactions = useMemo(() => sellerRevenueEntries(preview?.listings ?? listingsQuery.data ?? [], payouts),
    [preview?.listings, listingsQuery.data, payouts]);
  const filteredPayouts = useMemo(() => filterSellerRevenueEntries(transactions, status, keyword), [transactions, status, keyword]);
  const historyPending = listingsPending || payoutsPending;
  const historyError = listingsError || payoutsError;
  const viewDispute = (listing: SellerListingDto) => {
    if (listing.disputeId) setProgressTarget({ disputeId: listing.disputeId, eventName: listing.eventName, ticketCode: listing.originalTicketCode });
  };
  const totalPages = Math.max(1, Math.ceil(filteredPayouts.length / 5));
  const currentPage = Math.min(page, totalPages);
  const payoutRows = filteredPayouts.slice((currentPage - 1) * 5, currentPage * 5);
  const refreshing = !preview && (listingsQuery.isFetching || payoutsQuery.isFetching);
  const moneyValue = (amount: number | null, unavailable: boolean) => unavailable || amount == null ? '—' : formatVND(amount);

  // When any hold reaches 00:00, aggressively refresh both queries until settled
  const hasExpiredHold = useMemo(() => {
    return holding.some((item) => {
      const state = holdState(item);
      if (state.kind !== 'countdown') return false;
      return new Date(state.unlockAt).getTime() <= now;
    });
  }, [holding, now]);

  // D7: when a hold ends, ask for the payout a few times with growing gaps, then stop.
  const { gaveUp: payoutCheckStopped } = useBackoffRefresh(hasExpiredHold && !preview, () => {
    void listingsQuery.refetch();
    void payoutsQuery.refetch();
  });

  return (
    <div className="space-y-6">
      <section aria-label="Revenue overview" className="rounded-3xl border border-white/10 bg-[#0B0E12]/95 p-5 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="text-[10px] font-mono uppercase tracking-[0.18em] text-[#FF7252]">Your earnings</p>
            <h2 className="mt-1 text-xl font-bold text-white">Revenue overview</h2>
            <p className="mt-1 text-xs leading-relaxed text-[#8B929C]">All amounts reflect your proceeds after seller fees.</p>
          </div>
          <button type="button" disabled={refreshing || Boolean(preview)} onClick={() => {
            void listingsQuery.refetch(); void payoutsQuery.refetch();
          }} className="inline-flex items-center gap-2 rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-xs text-zinc-300 hover:bg-white/10 disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF5A36]">
            <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />Refresh
          </button>
        </div>
        <div className="mt-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <RevenueMetric label="Paid out" value={moneyValue(summary.paidOut, payoutsPending || payoutsError)} detail="Successfully sent to your bank" icon={<ArrowDownLeft className="h-4 w-4" />} tone="green" />
          <RevenueMetric label="In escrow" value={moneyValue(summary.inEscrow, listingsPending || listingsError)} detail={`${summary.escrowTickets} ticket${summary.escrowTickets === 1 ? '' : 's'} · estimated net proceeds`} icon={<Wallet className="h-4 w-4" />} tone="orange" />
          <RevenueMetric label="In dispute" value={moneyValue(summary.inDispute, listingsPending || listingsError)} detail="Included in escrow · awaiting a decision" icon={<ShieldCheck className="h-4 w-4" />} tone="amber" />
          <RevenueMetric label="Refunds" value={moneyValue(summary.refundedSellerProceeds, listingsPending || listingsError)} detail="Your net proceeds returned to buyers · excludes platform fees" icon={<ArrowDownLeft className="h-4 w-4 rotate-180" />} tone="neutral" />
        </div>
      </section>

      <section className="space-y-3" aria-labelledby="revenue-holding-heading">
        <SectionTitle id="revenue-holding-heading" kicker="Awaiting settlement" title="In escrow" count={holding.length} />
        <p className="text-xs text-[#8B929C]">Buyer payments held by TicketShield. Disputes and refunds can change the amount you receive.</p>

        <div className="space-y-4">
          {listingsPending && <HoldingSkeleton />}
          {listingsError && (
            <Notice
              title="Could not load your listings"
              detail={listingsQuery.error instanceof Error ? listingsQuery.error.message : 'Check your connection, then try again.'}
              onRetry={() => listingsQuery.refetch()}
              busy={listingsQuery.isFetching}
            />
          )}
          {!listingsPending && !listingsError && holding.length === 0 && (
            <EmptyLine text="You're all settled. No buyer payments are currently in escrow." />
          )}
          {!listingsPending && !listingsError && holding.length > 0 &&
            holding.map((listing) => (
              <HoldingTicket key={listing.listingId} listing={listing} now={now} payoutCheckStopped={payoutCheckStopped} />
            ))}
        </div>
      </section>

      <section className="overflow-hidden rounded-3xl border border-white/10 bg-[#0B0E12]/95" aria-labelledby="revenue-history-heading">
        <div className="space-y-4 border-b border-white/[0.08] p-5 sm:p-6">
          <SectionTitle id="revenue-history-heading" kicker="Payouts & disputes" title="Transaction history" count={transactions.length} />
          <div className="flex flex-col justify-between gap-3 lg:flex-row">
            <label className="relative block lg:w-80">
              <span className="sr-only">Search transaction history</span>
              <Search className="absolute left-3 top-3 h-4 w-4 text-zinc-500" />
              <input value={keyword} onChange={(event) => { setKeyword(event.target.value); setPage(1); }} placeholder="Event, ticket or bank reference" className="w-full rounded-xl border border-white/10 bg-[#05070A] py-2.5 pl-9 pr-3 text-xs text-white placeholder:text-zinc-500 focus:outline-none focus:ring-2 focus:ring-[#FF5A36]/60" />
            </label>
            <div className="flex flex-wrap gap-1.5" role="group" aria-label="Payout status">
              {[['all', 'All'], ['Success', 'Sent'], ['Pending', 'Pending'], ['Failed', 'Failed'], ['Dispute', 'Dispute']].map(([key, label]) => (
                <button type="button" key={key} aria-pressed={status === key} onClick={() => { setStatus(key); setPage(1); }} className={`rounded-full border px-4 py-2 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF5A36] ${status === key ? 'border-[#FF5A36]/50 bg-[#FF5A36]/10 text-[#FF997E]' : 'border-white/10 text-zinc-400 hover:bg-white/5 hover:text-white'}`}>{label}</button>
              ))}
            </div>
          </div>
        </div>

        <div>
          {historyPending && <HistorySkeleton />}
          {historyError && (
            <Notice
              title="Could not load transaction history"
              detail="Check your connection, then try again."
              onRetry={() => { void payoutsQuery.refetch(); void listingsQuery.refetch(); }}
              busy={refreshing}
            />
          )}
          {!historyPending && !historyError && filteredPayouts.length === 0 && (
            <EmptyLine text={status === 'Dispute' ? 'No payments are currently frozen by an active dispute matching these filters.' : transactions.length === 0 ? 'Your payouts and dispute transactions will appear here.' : 'No transactions match this search or status.'} />
          )}
          {!historyPending && !historyError && filteredPayouts.length > 0 && <>
            <div aria-hidden="true" className="hidden grid-cols-[minmax(0,2fr)_minmax(0,1.2fr)_minmax(0,1fr)_minmax(0,1fr)] gap-5 bg-white/[0.02] px-6 py-3 text-[10px] font-mono font-bold uppercase tracking-wider text-zinc-500 lg:grid">
              <span>Event / ticket</span><span>Receiving account</span><span>Status</span><span className="text-right">Net amount</span>
            </div>
            {payoutRows.map((entry) => entry.payout ? (
              <PayoutSlip key={entry.id} payout={entry.payout} disputes={entry.disputes} onViewDispute={viewDispute} />
            ) : (
              <DisputeTransaction key={entry.id} listings={entry.disputes} onViewDispute={viewDispute} />
            ))}
          </>}
        </div>
        {!historyPending && !historyError && filteredPayouts.length > 0 && <div className="flex flex-wrap items-center justify-between gap-3 border-t border-white/10 px-5 py-4 text-xs text-zinc-400 sm:px-6">
          <span>Showing {(currentPage - 1) * 5 + 1}–{Math.min(currentPage * 5, filteredPayouts.length)} of {filteredPayouts.length} transactions</span>
          <div className="flex items-center gap-3">
            <button type="button" aria-label="Previous payout page" disabled={currentPage <= 1} onClick={() => setPage(currentPage - 1)} className="rounded-lg border border-white/10 p-2 hover:bg-white/5 disabled:opacity-30"><ChevronLeft className="h-4 w-4" /></button>
            <span>{currentPage} / {totalPages}</span>
            <button type="button" aria-label="Next payout page" disabled={currentPage >= totalPages} onClick={() => setPage(currentPage + 1)} className="rounded-lg border border-white/10 p-2 hover:bg-white/5 disabled:opacity-30"><ChevronRight className="h-4 w-4" /></button>
          </div>
        </div>}
      </section>
      {progressTarget && <DisputeProgressDrawer target={progressTarget} onClose={() => setProgressTarget(null)} />}
    </div>
  );
};

const RevenueMetric: React.FC<{ label: string; value: string; detail: string; icon: React.ReactNode; tone: 'green' | 'orange' | 'amber' | 'neutral' }> = ({ label, value, detail, icon, tone }) => {
  const colors = { green: 'text-emerald-300 bg-emerald-400/10', orange: 'text-[#FF997E] bg-[#FF5A36]/10', amber: 'text-amber-300 bg-amber-400/10', neutral: 'text-zinc-300 bg-white/5' };
  return <div className="min-w-0 rounded-2xl border border-white/[0.08] bg-[#05070A] p-3 sm:p-5">
    <div className="flex items-center justify-between gap-2"><p className="text-[10px] font-mono font-bold uppercase tracking-wider text-zinc-400">{label}</p><span className={`rounded-lg p-2 ${colors[tone]}`}>{icon}</span></div>
    <p className={`mt-3 break-words text-lg font-bold tabular-nums tracking-tight sm:text-2xl ${tone === 'green' ? 'text-emerald-300' : 'text-white'}`}>{value}</p>
    <p className="mt-2 text-[11px] leading-relaxed text-zinc-500">{detail}</p>
  </div>;
};

const SectionTitle: React.FC<{ id: string; kicker: string; title: string; count?: number }> = ({ id, kicker, title, count }) => (
  <div>
    <p className="text-[11px] font-mono font-medium uppercase tracking-[0.18em] text-[#FF5A36]">{kicker}</p>
    <h2 id={id} className="mt-1 flex items-center gap-2.5 font-display text-lg font-semibold tracking-tight text-[#F5F5F5]">
      {title}
      {count !== undefined && <span className="rounded-md border border-white/10 bg-white/5 px-2 py-0.5 font-mono text-[10px] text-zinc-400">{count}</span>}
    </h2>
  </div>
);

const HoldingTicket: React.FC<{ listing: SellerListingDto; now: number; payoutCheckStopped?: boolean }> = ({
  listing,
  now,
  payoutCheckStopped = false,
}) => {
  const expected = expectedPayout(listing);
  const amount = expected == null ? '—' : formatVND(expected);
  const state = holdState(listing);

  return (
    <article className="group relative flex flex-col items-start justify-between gap-4 rounded-2xl border border-white/[0.08] bg-[#0B0E12] p-4 transition-colors hover:border-[#FF5A36]/30 lg:flex-row lg:items-center">
      <div className="flex w-full min-w-0 flex-col items-start gap-4 sm:flex-row sm:gap-5 lg:w-auto">
        <div className="relative hidden h-20 w-24 shrink-0 overflow-hidden rounded-xl border border-white/[0.08] bg-[#11151B] sm:block">
          <img
            src={eventThumbnail(listing.listingId)}
            alt=""
            className="h-full w-full object-cover transition-transform duration-500 ease-out group-hover:scale-105 motion-reduce:transition-none motion-reduce:group-hover:scale-100"
            loading="lazy"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-black/60 via-transparent to-transparent" />
          <span className="absolute bottom-2 left-2 rounded border border-white/10 bg-black/70 px-2 py-0.5 font-mono text-[10px] font-bold uppercase tracking-wider text-white/90 backdrop-blur-md">
            {listing.tierName || 'TICKET PASS'}
          </span>
        </div>

        <div className="min-w-0 flex-1 space-y-2.5">
          <div>
            <h3 className="truncate text-base font-extrabold uppercase leading-snug tracking-tight text-[#F5F5F5] transition-colors group-hover:text-[#FF7252] sm:text-lg">
              {listing.eventName}
            </h3>
            <p className="mt-0.5 font-mono text-xs font-semibold tracking-wider text-[#FF5A36]">{listing.tierName}</p>
          </div>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 font-mono text-xs text-[#8B929C]">
            <span className="flex items-center gap-1.5">
              <Calendar className="h-3.5 w-3.5 shrink-0 text-[#8B929C]/80" aria-hidden="true" />
              <span>{formatEventDateTime(listing.eventStartAt)}</span>
            </span>
            <span className="flex min-w-0 items-center gap-1.5">
              <MapPin className="h-3.5 w-3.5 shrink-0 text-[#8B929C]/80" aria-hidden="true" />
              <span className="max-w-[240px] truncate">{listing.eventVenue}</span>
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-2 pt-0.5">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-400/50 bg-black/75 px-2.5 py-0.5 font-mono text-[10px] font-bold uppercase tracking-wider text-white shadow-sm backdrop-blur-md">
              <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-amber-400 motion-reduce:animate-none" aria-hidden="true" />
              <span>IN ESCROW</span>
            </span>
            {Boolean(listing.bundleId || (listing.bundleTotalTickets && listing.bundleTotalTickets >= 2)) && (
              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-mono font-bold uppercase tracking-wider bg-purple-500/15 border border-purple-500/40 text-purple-300">
                <span>COMBO ({listing.bundleTotalTickets || 2} TICKETS)</span>
              </span>
            )}
            <span className="pl-1 font-mono text-[11px] text-[#8B929C]/70">ID · {listing.originalTicketCode}</span>
          </div>
        </div>
      </div>

      <div className="flex w-full shrink-0 flex-col items-start justify-center gap-4 border-t border-white/[0.06] pt-3 lg:w-auto lg:items-end lg:border-t-0 lg:pt-0">
        <div className="space-y-0.5 text-left lg:text-right">
          <p className="font-display text-2xl font-extrabold tabular-nums tracking-tight text-[#F5F5F5] sm:text-3xl">{amount}</p>
          <p className="font-mono text-xs text-[#8B929C]">You receive</p>
        </div>
        {state.kind === 'countdown' ? (
          <ClockWell unlockAt={state.unlockAt} now={now} payoutCheckStopped={payoutCheckStopped} />
        ) : (
          <p
            className={`max-w-[16rem] text-left font-mono text-xs leading-relaxed lg:text-right ${
              state.tone === 'rose' ? 'text-rose-300' : 'text-amber-200'
            }`}
          >
            {state.text}
          </p>
        )}
      </div>
    </article>
  );
};

const ClockWell: React.FC<{ unlockAt: string; now: number; payoutCheckStopped?: boolean }> = ({
  unlockAt,
  now,
  payoutCheckStopped = false,
}) => {
  const countdown = formatHoldCountdown(unlockAt, now);

  if (countdown.waiting) {
    return (
      <p className="max-w-[16rem] text-left font-mono text-xs leading-relaxed text-amber-200 lg:text-right">
        {settleWaitText(payoutCheckStopped)}
      </p>
    );
  }

  return (
    <div
      role="timer"
      aria-label={`${countdown.hours} hours, ${countdown.minutes} minutes, ${countdown.seconds} seconds remaining`}
    >
      <div aria-hidden="true" className="flex shrink-0 items-start gap-2">
        <ClockCell value={countdown.hours} unit="hr" />
        <ClockColon />
        <ClockCell value={countdown.minutes} unit="min" />
        <ClockColon />
        <ClockCell value={countdown.seconds} unit="sec" />
      </div>
    </div>
  );
};

const ClockCell: React.FC<{ value: string; unit: string }> = ({ value, unit }) => (
  <div className="w-14 rounded-xl border border-white/[0.08] bg-[#05070A] px-1 py-2 text-center sm:w-[4.25rem] sm:py-2.5">
    <div className="font-mono text-2xl font-medium tabular-nums leading-none tracking-tight text-[#F5F5F5] sm:text-[1.75rem]">{value}</div>
    <div className="mt-2 font-mono text-[10px] uppercase tracking-[0.14em] text-[#8B929C]">{unit}</div>
  </div>
);

const ClockColon: React.FC = () => (
  <span aria-hidden="true" className="pt-2 font-mono text-2xl leading-none text-white/25">
    :
  </span>
);

const DisputeActions: React.FC<{ listings: SellerListingDto[]; onViewDispute: (listing: SellerListingDto) => void }> = ({ listings, onViewDispute }) => {
  const cases = [...new Map(listings.filter((listing) => listing.disputeId).map((listing) => [listing.disputeId, listing])).values()];
  return <div className="mt-2 flex flex-wrap gap-2">
    {cases.map((listing, index) => <button key={listing.disputeId} type="button" onClick={() => onViewDispute(listing)} className="inline-flex items-center gap-1.5 rounded-lg border border-amber-400/25 bg-amber-400/10 px-2.5 py-1.5 text-[11px] font-semibold text-amber-200 hover:bg-amber-400/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400">
      <ShieldCheck className="h-3 w-3" />View Progress{cases.length > 1 ? ` · ${index + 1}` : ''}
    </button>)}
  </div>;
};

const DisputeTransaction: React.FC<{ listings: SellerListingDto[]; onViewDispute: (listing: SellerListingDto) => void }> = ({ listings, onViewDispute }) => {
  const listing = listings[0];
  const active = listings.some((ticket) => ticket.escrowStatus === 'Disputed');
  const refund = listings.every((ticket) => ticket.escrowStatus === 'RefundQueued' || ticket.escrowStatus === 'Refunded');
  const amount = refund ? 0 : listings.some((ticket) => ticket.netSellerPayout == null) ? null : listings.reduce((sum, ticket) => sum + (ticket.netSellerPayout ?? 0), 0);
  return <article className="border-t border-white/[0.06] px-5 py-4 sm:px-6">
    <div className="grid items-center gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,1.2fr)_minmax(0,1fr)_minmax(0,1fr)] lg:gap-5">
      <div className="min-w-0">
        <h3 className="text-sm font-semibold text-white">{listing.eventName}</h3>
        <p className="mt-1 break-words font-mono text-[11px] text-[#FF997E]">{listings.map((ticket) => ticket.originalTicketCode).join(' · ')}</p>
      </div>
      <div className="text-xs text-zinc-400">No payout sent<p className="mt-1 text-[10px] text-zinc-500">{refund ? 'Refund to buyer' : active ? 'Awaiting dispute outcome' : 'View case outcome for details'}</p></div>
      <div><span className="inline-flex rounded-full border border-amber-400/25 bg-amber-400/10 px-2.5 py-1 text-[11px] font-semibold text-amber-200">{active ? 'In dispute' : 'Dispute recorded'}</span></div>
      <div className="lg:text-right"><p className="text-lg font-bold tabular-nums text-white">{amount == null ? '—' : formatVND(amount)}</p><p className="mt-1 text-[10px] text-zinc-500">{refund ? 'Seller payout' : active ? 'Net proceeds frozen by dispute' : 'Estimated · not paid out'}</p></div>
    </div>
    <DisputeActions listings={listings} onViewDispute={onViewDispute} />
  </article>;
};

const PayoutSlip: React.FC<{ payout: MyPayoutDto; disputes: SellerListingDto[]; onViewDispute: (listing: SellerListingDto) => void }> = ({ payout, disputes, onViewDispute }) => {
  const mark = payoutMark(payout.status);
  const MarkIcon = mark.icon;
  return (
    <article className="border-t border-white/[0.06] px-5 py-4 transition-colors hover:bg-white/[0.02] sm:px-6">
      <div className="grid items-center gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,1.2fr)_minmax(0,1fr)_minmax(0,1fr)] lg:gap-5">
        <div className="min-w-0">
          <h3 className="text-sm font-semibold leading-snug text-[#F5F5F5]">{payout.eventName}</h3>
          <p className="mt-1 break-words font-mono text-[11px] text-[#FF997E]">
            {payout.ticketCodes?.length ? payout.ticketCodes.join(' · ') : payout.originalTicketCode}
          </p>
          <p className="mt-1 text-[11px] text-zinc-500">{formatWhen(payout.processedAt ?? payout.createdAt)}</p>
        </div>
        <div className="min-w-0">
          <p className="text-xs text-zinc-200">{payout.recipientBankCode || '—'} <span className="font-mono text-zinc-400">···· {payout.recipientAccountNumber.slice(-4)}</span></p>
          <p className="mt-1 truncate text-[10px] text-zinc-500">{payout.recipientAccountName || '—'}</p>
        </div>
        <div className="flex items-center justify-between gap-3 lg:contents">
          <div>
            <span className={`inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-white/[0.03] px-2.5 py-1 text-[11px] font-semibold ${mark.className}`}>
              <MarkIcon className="h-3 w-3" aria-hidden="true" />{labelOf(PAYOUT_STATUS_LABEL, payout.status)}
            </span>
            {payout.status === 'Failed' && <p className="mt-1 text-[10px] text-rose-300">Check receiving account</p>}
          </div>
          <p className={`text-lg font-bold tabular-nums lg:text-right ${payout.status === 'Success' ? 'text-emerald-300' : 'text-white'}`}>{formatVND(payout.amount)}</p>
        </div>
      </div>
      <DisputeActions listings={disputes} onViewDispute={onViewDispute} />
      <details className="mt-3 text-[11px] text-zinc-500">
        <summary className="w-fit cursor-pointer rounded py-1 text-zinc-400 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF5A36]">Transfer details</summary>
        <dl className="mt-2 grid gap-3 rounded-xl border border-white/[0.06] bg-[#05070A] p-3 sm:grid-cols-2 xl:grid-cols-4">
          <div><dt>Receipt</dt><dd className="mt-1 break-all font-mono text-zinc-200">{payout.bankReferenceCode || 'No receipt yet'}</dd></div>
          <div><dt>Payout reference</dt><dd className="mt-1 break-all font-mono text-zinc-200">{payout.payoutCode || payout.payoutId}</dd></div>
          <div><dt>Receiving account</dt><dd className="mt-1 break-all font-mono text-zinc-200">{payout.recipientBankCode} / {payout.recipientAccountNumber}</dd></div>
          <div><dt>Settlement</dt><dd className="mt-1 text-zinc-200">{labelOf(ESCROW_STATUS_LABEL, payout.escrowStatus)}</dd></div>
        </dl>
      </details>
    </article>
  );
};
const EmptyLine: React.FC<{ text: string }> = ({ text }) => (
  <div className="py-8 px-6 bg-[#0B0E12] border border-white/[0.08] rounded-2xl text-center">
    <p className="text-sm text-[#8B929C]">{text}</p>
  </div>
);

const Notice: React.FC<{ title: string; detail: string; onRetry: () => void; busy: boolean }> = ({
  title,
  detail,
  onRetry,
  busy,
}) => (
  <div className="py-10 px-6 bg-[#0B0E12] border border-white/[0.08] rounded-2xl flex flex-col items-center text-center gap-3">
    <AlertTriangle className="w-5 h-5 text-rose-300" />
    <h3 className="font-bold text-[#F5F5F5]">{title}</h3>
    <p className="text-xs text-[#8B929C] max-w-md">{detail}</p>
    <button
      type="button"
      onClick={onRetry}
      disabled={busy}
      className="mt-1 px-4 py-2 bg-white/[0.05] hover:bg-white/[0.1] border border-white/10 text-white text-xs font-bold uppercase tracking-wider rounded-xl inline-flex items-center gap-2 cursor-pointer disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF5A36]"
    >
      <RefreshCw className={`w-3.5 h-3.5 ${busy ? 'animate-spin' : ''}`} />
      Try again
    </button>
  </div>
);

const HoldingSkeleton: React.FC = () => (
  <div className="space-y-4" aria-busy="true" aria-label="Loading payments in escrow">
    {[0, 1].map((row) => (
      <div key={row} className="flex animate-pulse flex-col gap-5 rounded-2xl border border-white/[0.08] bg-[#0B0E12] p-6 lg:flex-row lg:items-center">
        <div className="flex gap-4">
          <div className="h-28 w-36 rounded-xl bg-white/[0.04]" />
          <div className="space-y-2.5">
            <div className="h-5 w-48 rounded bg-white/[0.08]" />
            <div className="h-3 w-24 rounded bg-white/[0.04]" />
            <div className="h-3 w-40 rounded bg-white/[0.04]" />
          </div>
        </div>
        <div className="ml-auto hidden h-16 w-52 rounded-xl bg-white/[0.04] lg:block" />
      </div>
    ))}
  </div>
);

const HistorySkeleton: React.FC = () => (
  <div className="h-36 animate-pulse rounded-2xl border border-white/[0.08] bg-[#0B0E12]" aria-busy="true" aria-label="Loading payout history" />
);

function useNow() {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);
  return now;
}
