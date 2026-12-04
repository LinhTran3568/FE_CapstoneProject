import React, { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ChevronRight, Lock, X } from 'lucide-react';
import { adminApi, type AdminListingDto } from '@ticketshield/api-client';
import {
  ClearFiltersButton,
  DateRangeInputs,
  ErrorBanner,
  FilterBar,
  FilterSelect,
  FilterToggle,
  PageHeader,
  Pagination,
  Pill,
  RetryButton,
  SearchBox,
  StatCard,
  TableMessage,
  TableShell,
  errorText,
  listingTone,
} from '../components/admin/AdminOpsUi';
import { ListingDetailDrawer } from '../components/admin/ListingDetailDrawer';
import {
  MoneyBreakdownModal,
  MoneyCellButton,
  type MoneyBreakdownData,
} from '../components/admin/MoneyBreakdownModal';
import { useAdminListings } from '../hooks/useAdminListings';
import { useUrlFilters } from '../hooks/useUrlFilters';
import {
  capChanged,
  ceilingVerdict,
  formatMoney,
  formatPercent,
  listingGroupSaleLabel,
  readListingFilters,
  toListingParams,
  writeListingFilters,
  type ListingType,
} from '../utils/adminOps';
import { formatEventDateTime } from '../utils/formatters';
import { LISTING_STATUS_LABEL, VERIFICATION_STATUS_LABEL, listingStatusLabel } from '../utils/moneyStatus';

const TYPE_OPTIONS: Array<{ value: ListingType; label: string }> = [
  { value: 'all', label: 'All ticket types' },
  { value: 'single', label: 'Single tickets' },
  { value: 'combo', label: 'Ticket groups' },
];

const STATUS_OPTIONS = [
  { value: '', label: 'All listing statuses' },
  { value: 'Draft', label: 'DRAFT' },
  ...Object.entries(LISTING_STATUS_LABEL).map(([value, label]) => ({ value, label })),
];

const VERIFICATION_OPTIONS = [
  { value: '', label: 'All verification statuses' },
  ...Object.entries(VERIFICATION_STATUS_LABEL).map(([value, label]) => ({ value, label })),
];

const COLUMNS = 7;

const PriceLimit: React.FC<{ listing: AdminListingDto }> = ({ listing }) => {
  const verdict = ceilingVerdict(listing);
  const difference = listing.resalePrice - listing.originalPrice;
  const changeFromOriginal = difference === 0
    ? 'Same as original'
    : `${formatMoney(Math.abs(difference))} ${difference > 0 ? 'above' : 'below'} original`;

  return (
    <div className="space-y-1">
      <p className="font-medium text-[#101722]">{changeFromOriginal}</p>
      {listing.appliedMarkupPercentage !== 0 && (
        <p className="text-[11px] text-[#667085]">
          Max when listed <span className="tabular-nums">{formatMoney(listing.maxAllowedPrice)}</span>
        </p>
      )}
      {verdict === 'AT_CAP' && <Pill tone="amber">At price limit</Pill>}
      {verdict === 'OVER' && <Pill tone="rose">Above price limit</Pill>}
      {capChanged(listing) && (
        <p className="text-[11px] font-medium text-violet-700">
          Event now allows +{formatPercent(listing.eventMaxMarkupPercentage)}
        </p>
      )}
    </div>
  );
};

/** Tin bán lại và vé trong combo của toàn sàn (SCRUM-337). Chỉ xem. Bộ lọc nằm trên URL. */
export const AdminListingsPage: React.FC = () => {
  const { filters, update, reset } = useUrlFilters(readListingFilters, writeListingFilters);
  const params = useMemo(() => toListingParams(filters), [filters]);
  const { data, isPending, isError, error, refetch, isFetching } = useAdminListings(params);
  const events = useQuery({
    queryKey: ['admin', 'events'],
    queryFn: () => adminApi.getAllEventMarkups(),
    refetchOnWindowFocus: false,
  });
  const [selected, setSelected] = useState<AdminListingDto | null>(null);
  const [priceBreakdown, setPriceBreakdown] = useState<MoneyBreakdownData | null>(null);

  const openListingPriceBreakdown = (listing: AdminListingDto) => {
    const verdict = ceilingVerdict(listing);
    const diff = listing.resalePrice - listing.originalPrice;
    const diffPct = listing.originalPrice > 0 ? (diff / listing.originalPrice) * 100 : 0;
    const noticeTone = verdict === 'OVER' ? 'rose' : verdict === 'AT_CAP' ? 'amber' : 'emerald';
    const noticeText =
      verdict === 'OVER'
        ? 'Listed resale price exceeds the maximum allowed price ceiling.'
        : verdict === 'AT_CAP'
          ? 'Listed right at the maximum resale price ceiling.'
          : 'Listed within the allowed resale price ceiling.';

    setPriceBreakdown({
      eyebrow: 'Listing price breakdown',
      title: 'Ticket resale price',
      subtitle: `${listing.eventName || 'Unknown event'} · ${listing.maskedTicketCode}`,
      amountLabel: 'Resale price',
      amountValue: formatMoney(listing.resalePrice),
      notice: { tone: noticeTone, text: noticeText },
      lines: [
        { label: 'Original face value', value: formatMoney(listing.originalPrice) },
        {
          label: diff === 0 ? 'Difference vs face value' : diff > 0 ? 'Markup above face value' : 'Discount below face value',
          operator: diff === 0 ? undefined : diff > 0 ? '+' : '−',
          value: formatMoney(Math.abs(diff)),
          hint: diff === 0 ? '0% (same as original)' : `${diff > 0 ? '+' : ''}${formatPercent(diffPct)} vs original`,
        },
        {
          label: 'Listed resale price',
          operator: '=',
          value: formatMoney(listing.resalePrice),
          emphasis: 'total',
          dividerBefore: true,
        },
        {
          label: 'Max allowed when listed',
          value: formatMoney(listing.maxAllowedPrice),
          hint:
            listing.appliedMarkupPercentage > 0
              ? `Applied cap: +${formatPercent(listing.appliedMarkupPercentage)} above face value`
              : 'Applied cap: Face value (0%)',
          dividerBefore: true,
        },
        ...(capChanged(listing)
          ? [
              {
                label: 'Current event cap',
                value: `+${formatPercent(listing.eventMaxMarkupPercentage)}`,
                hint: 'Event cap was updated after this listing was created',
              },
            ]
          : []),
      ],
      meta: [
        { label: 'Seller', value: listing.sellerName || '—' },
        { label: 'Tier / Seat', value: [listing.tierName, listing.seatZone].filter(Boolean).join(' · ') || '—' },
        { label: 'Status', value: listingStatusLabel(listing.listingStatus) },
        { label: 'Listed on', value: formatEventDateTime(listing.createdAt) },
      ],
      actions: [
        {
          label: 'Open full listing details',
          variant: 'primary',
          onClick: () => {
            setPriceBreakdown(null);
            setSelected(listing);
          },
        },
      ],
    });
  };

  const summary = data?.summary;
  const page = data?.listings;
  const pageSizes = Array.from(new Set([5, 10, 20, filters.size])).sort((a, b) => a - b);
  const rows = page?.items ?? [];
  const ticketsByGroup = useMemo(() => {
    const groups = new Map<string, AdminListingDto[]>();
    for (const ticket of page?.items ?? []) {
      if (!ticket.bundleId) continue;
      const group = groups.get(ticket.bundleId);
      if (group) group.push(ticket);
      else groups.set(ticket.bundleId, [ticket]);
    }
    return groups;
  }, [page?.items]);
  const failedFirstLoad = isError && !data;
  const hasFilters = !!(
    filters.keyword ||
    filters.type !== 'all' ||
    filters.status ||
    filters.verification ||
    filters.eventId ||
    filters.sellerId ||
    filters.atCapOnly ||
    filters.from ||
    filters.to
  );

  const eventOptions = useMemo(() => {
    const list = (events.data ?? []).map((e) => ({ value: e.eventId, label: e.eventName }));
    // Link từ Dashboard có thể trỏ tới sự kiện chưa có trong danh sách trần giá: vẫn giữ lựa chọn đó.
    if (filters.eventId && !list.some((o) => o.value === filters.eventId)) {
      const name = rows.find((r) => r.eventId === filters.eventId)?.eventName ?? 'Selected event';
      list.unshift({ value: filters.eventId, label: name });
    }
    return [{ value: '', label: 'All events' }, ...list];
  }, [events.data, filters.eventId, rows]);

  const sellerName = filters.sellerId ? rows.find((r) => r.sellerId === filters.sellerId)?.sellerName : undefined;
  const pagination = page && page.totalCount > 0 && (
    <nav aria-label="Listings pagination" className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-3 py-2.5 shadow-sm">
      <FilterSelect
        ariaLabel="Listings per page"
        value={String(filters.size)}
        onChange={(size) => update({ size: Number(size) })}
        options={pageSizes.map((size) => ({ value: String(size), label: `${size} listings per page` }))}
      />
      <Pagination
        page={page.pageNumber}
        totalPages={page.totalPages}
        totalCount={page.totalCount}
        onPage={(next) => update({ page: next })}
        showLabels
      />
    </nav>
  );

  return (
    <div className="space-y-5">
      <PageHeader
        title="Listings"
        badge={page ? `${page.totalCount} matching ${page.totalCount === 1 ? 'listing' : 'listings'}` : undefined}
        onRefresh={() => void refetch()}
        refreshing={isFetching}
      />

      {/* Tính trên đúng các tin khớp bộ lọc, đủ mọi trang. */}
      <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-5 gap-3.5">
        <StatCard label="Single tickets" value={summary ? summary.totalSingleTickets : '—'} hint="Listed on their own" />
        <StatCard label="Ticket groups" value={summary ? summary.totalBundles : '—'} hint="Counts each group once" />
        <StatCard label="On sale" value={summary ? summary.totalActiveListings : '—'} />
        <StatCard label="Sold" value={summary ? summary.totalSoldListings : '—'} />
        <StatCard label="At or above limit" value={summary ? summary.totalAtCeilingListings : '—'} />
      </div>

      <FilterBar>
        <SearchBox value={filters.keyword} onChange={(keyword) => update({ keyword })} placeholder="Ticket code, event, seller" />
        <FilterSelect ariaLabel="Ticket type" value={filters.type} onChange={(type) => update({ type: type as ListingType })} options={TYPE_OPTIONS} />
        <FilterSelect ariaLabel="Listing status" value={filters.status} onChange={(status) => update({ status })} options={STATUS_OPTIONS} />
        <FilterSelect
          ariaLabel="Verification status"
          value={filters.verification}
          onChange={(verification) => update({ verification })}
          options={VERIFICATION_OPTIONS}
        />
        <FilterSelect ariaLabel="Event" value={filters.eventId} onChange={(eventId) => update({ eventId })} options={eventOptions} />
        <FilterToggle checked={filters.atCapOnly} onChange={(atCapOnly) => update({ atCapOnly })} label="At or above price limit" />
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-medium text-[#667085]">Listing dates</span>
          <DateRangeInputs from={filters.from} to={filters.to} onChange={(range) => update(range)} />
        </div>
        {filters.sellerId && (
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-[#F45135]/30 bg-[#FFF4F1] text-xs text-[#B4321C]">
            Seller: {sellerName ?? `${filters.sellerId.slice(0, 8)}…`}
            <button type="button" aria-label="Remove seller filter" onClick={() => update({ sellerId: '' })} className="cursor-pointer">
              <X className="h-3 w-3" />
            </button>
          </span>
        )}
        {hasFilters && <ClearFiltersButton onClick={reset} />}
      </FilterBar>

      {isError && data && (
        <ErrorBanner message={errorText(error, 'Could not refresh listings.')} onRetry={() => void refetch()} busy={isFetching} />
      )}

      {pagination}

      <TableShell
        head={
          <tr>
            <th className="py-3 px-3 min-w-[96px]">Listed on</th>
            <th className="py-3 px-3 min-w-[170px]">Event &amp; seat</th>
            <th className="py-3 px-3 min-w-[120px]">Ticket</th>
            <th className="py-3 px-3 min-w-[110px]">Seller</th>
            <th className="py-3 px-3 text-right min-w-[130px]">Ticket price</th>
            <th className="py-3 px-3 min-w-[170px]">Price check</th>
            <th className="py-3 px-3 min-w-[96px]">Status</th>
          </tr>
        }
      >
        {isPending ? (
          <TableMessage colSpan={COLUMNS} kind="loading" title="Loading listings..." />
        ) : failedFirstLoad ? (
          <TableMessage
            colSpan={COLUMNS}
            kind="error"
            title="Unable to load listings"
            detail={errorText(error)}
            action={<RetryButton onClick={() => void refetch()} busy={isFetching} />}
          />
        ) : rows.length === 0 ? (
          <TableMessage
            colSpan={COLUMNS}
            kind="empty"
            title={hasFilters ? 'No listings match these filters' : 'No listings yet'}
            action={hasFilters ? <ClearFiltersButton onClick={reset} /> : undefined}
          />
        ) : (
          rows.map((l) => {
            const saleLabel = listingGroupSaleLabel(l);
            const groupId = l.bundleId;
            const relatedTickets = groupId
              ? (ticketsByGroup.get(groupId) ?? []).filter((ticket) => ticket.listingId !== l.listingId)
              : [];
            return (
              <tr
                key={l.listingId}
                tabIndex={0}
                onClick={() => setSelected(l)}
                onKeyDown={(e) => {
                  if (e.currentTarget === e.target && (e.key === 'Enter' || e.key === ' ')) {
                    e.preventDefault();
                    setSelected(l);
                  }
                }}
                className="hover:bg-slate-50/70 focus:bg-slate-50 focus:outline-none cursor-pointer align-top"
              >
                <td className="py-3 px-3 font-mono text-[#667085]">{formatEventDateTime(l.createdAt)}</td>
                <td className="py-3 px-3">
                  <p className="font-semibold text-[#101722] truncate max-w-[220px]">{l.eventName || '—'}</p>
                  <p className="text-[11px] text-[#667085]">
                    {l.tierName || '—'}
                    {l.seatZone ? ` · ${l.seatZone}` : ''}
                  </p>
                </td>
                <td className="py-3 px-3">
                  <p className="font-mono text-[11px] text-[#101722] truncate max-w-[140px]" title={l.maskedTicketCode}>
                    {l.maskedTicketCode}
                  </p>
                  {saleLabel && (
                    <div className="mt-1 space-y-0.5 text-[11px]">
                      {groupId ? (
                        <button
                          type="button"
                          aria-label={`${saleLabel}. View tickets linked to ${l.maskedTicketCode}`}
                          className={`inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 font-semibold whitespace-nowrap cursor-pointer hover:underline focus-visible:outline focus-visible:outline-2 ${
                            saleLabel === 'Separately' ? 'bg-sky-50 text-sky-800' : 'bg-orange-50 text-orange-800'
                          }`}
                          onClick={(e) => {
                            e.stopPropagation();
                            setSelected(l);
                          }}
                        >
                          {saleLabel}{relatedTickets.length === 0 && ' · View tickets'}
                          <ChevronRight className="h-3 w-3" aria-hidden="true" />
                        </button>
                      ) : (
                        <span className="text-[#667085]">{saleLabel} · Linked tickets unavailable</span>
                      )}
                      {relatedTickets.length > 0 && (
                        <p className="max-w-[190px] text-[#667085]">
                          {saleLabel === 'Bundle' ? 'Buy with' : 'Listed with'}{' '}
                          <span className="font-mono text-[#101722]">{relatedTickets.map((ticket) => ticket.maskedTicketCode).join(', ')}</span>
                        </p>
                      )}
                    </div>
                  )}
                </td>
                <td className="py-3 px-3 text-[#101722] truncate max-w-[160px]">{l.sellerName || '—'}</td>
                <td className="py-3 px-3 text-right whitespace-nowrap">
                  <MoneyCellButton
                    amount={formatMoney(l.resalePrice)}
                    sublabel={`Orig ${formatMoney(l.originalPrice)}`}
                    strong
                    title="Click to inspect resale vs original price & cap breakdown"
                    onClick={() => openListingPriceBreakdown(l)}
                  />
                </td>
                <td className="py-3 px-3">
                  <PriceLimit listing={l} />
                </td>
                <td className="py-3 px-3">
                  <div className="flex items-center gap-1.5">
                    <Pill tone={listingTone(l.listingStatus)}>{listingStatusLabel(l.listingStatus)}</Pill>
                    {l.isPrivate && <Lock className="h-3.5 w-3.5 text-[#667085]" aria-label="Private listing" />}
                  </div>
                </td>
              </tr>
            );
          })
        )}
      </TableShell>

      {selected && (
        <ListingDetailDrawer
          key={selected.listingId}
          listing={selected}
          onClose={() => setSelected(null)}
          onFilterSeller={(sellerId) => {
            setSelected(null);
            update({ sellerId });
          }}
        />
      )}
      <MoneyBreakdownModal data={priceBreakdown} onClose={() => setPriceBreakdown(null)} />
    </div>
  );
};
