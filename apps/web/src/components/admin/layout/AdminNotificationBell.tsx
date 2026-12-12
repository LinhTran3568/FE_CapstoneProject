import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowLeftRight,
  Bell,
  CheckCheck,
  Clock,
  Headset,
  RefreshCw,
  ShieldAlert,
} from 'lucide-react';
import {
  adminApi,
  disputesApi,
  supportApi,
  type AdminAttentionItemDto,
  type AdminTransactionDto,
  type DisputeListItemDto,
} from '@ticketshield/api-client';
import {
  SupportRequestStatus,
  type SupportRequestSummaryDto,
} from '@ticketshield/types';
import { Pill, escrowTone } from '../AdminOpsUi';
import { formatMoney, moneyNeverArrived } from '../../../utils/adminOps';
import { formatEventDateTime } from '../../../utils/formatters';
import { attentionLine } from '../../../utils/moneyStage';
import { ESCROW_STATUS_LABEL, labelOf } from '../../../utils/moneyStatus';

const SEEN_STORAGE_KEY = 'ticketshield_admin_notif_seen_at';
const POLL_INTERVAL_MS = 30_000;

interface FeedItem {
  id: string;
  kind: 'dispute' | 'support' | 'transaction';
  title: string;
  detail: string;
  amount?: string;
  statusLabel: string;
  statusTone: ReturnType<typeof escrowTone>;
  timestamp: string;
  to: string;
}

export const AdminNotificationBell: React.FC<{
  isAdmin: boolean;
  onOpenDisputesCount?: (count: number) => void;
  onOpenSupportCount?: (count: number) => void;
}> = ({ isAdmin, onOpenDisputesCount, onOpenSupportCount }) => {
  const location = useLocation();
  const containerRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [attentionItems, setAttentionItems] = useState<AdminAttentionItemDto[]>([]);
  const [openDisputes, setOpenDisputes] = useState<DisputeListItemDto[]>([]);
  const [openSupport, setOpenSupport] = useState<SupportRequestSummaryDto[]>([]);
  const [recentTx, setRecentTx] = useState<AdminTransactionDto[]>([]);
  const [seenAt, setSeenAt] = useState<number>(() => {
    const raw = localStorage.getItem(SEEN_STORAGE_KEY);
    const parsed = raw ? Number(raw) : 0;
    return Number.isFinite(parsed) ? parsed : 0;
  });

  const onOpenDisputesCountRef = useRef(onOpenDisputesCount);
  onOpenDisputesCountRef.current = onOpenDisputesCount;
  const onOpenSupportCountRef = useRef(onOpenSupportCount);
  onOpenSupportCountRef.current = onOpenSupportCount;

  const fetchNotifications = useCallback(async () => {
    setLoading(true);
    try {
      const [disputesRes, supportRes, attentionRes, txRes] = await Promise.allSettled([
        disputesApi.getDisputes('OPEN'),
        supportApi.getStaffQueue(),
        isAdmin ? adminApi.getAttention() : Promise.resolve(null),
        isAdmin ? adminApi.getTransactions({ page: 1, size: 10 }) : Promise.resolve(null),
      ]);

      if (disputesRes.status === 'fulfilled' && disputesRes.value) {
        setOpenDisputes((disputesRes.value.items ?? []).slice(0, 5));
        onOpenDisputesCountRef.current?.(disputesRes.value.openCount ?? 0);
      }

      if (supportRes.status === 'fulfilled' && Array.isArray(supportRes.value)) {
        const active = supportRes.value.filter(
          (r) =>
            r.status === SupportRequestStatus.Open ||
            r.status === SupportRequestStatus.InProgress ||
            r.status === SupportRequestStatus.EscalatedToAdmin
        );
        setOpenSupport(active.slice(0, 5));
        onOpenSupportCountRef.current?.(active.length);
      }

      if (attentionRes.status === 'fulfilled' && attentionRes.value) {
        setAttentionItems(attentionRes.value.items ?? []);
      }

      if (txRes.status === 'fulfilled' && txRes.value) {
        const paid = (txRes.value.transactions?.items ?? [])
          .filter((tx) => !moneyNeverArrived(tx.status))
          .slice(0, 6);
        setRecentTx(paid);
      }
    } finally {
      setLoading(false);
    }
  }, [isAdmin]);

  // Initial fetch + 30s polling
  useEffect(() => {
    void fetchNotifications();
    const id = setInterval(() => void fetchNotifications(), POLL_INTERVAL_MS);
    return () => clearInterval(id);
  }, [fetchNotifications]);

  // Close on route change
  useEffect(() => {
    setOpen(false);
  }, [location.pathname, location.search]);

  // Close on outside click or Escape
  useEffect(() => {
    if (!open) return;
    const handleClick = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', handleClick);
    window.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleClick);
      window.removeEventListener('keydown', handleKey);
    };
  }, [open]);

  const now = useMemo(() => new Date(), [attentionItems, open]);
  const alerts = useMemo(
    () => attentionItems.map((item) => attentionLine(item, now)),
    [attentionItems, now]
  );

  const feed = useMemo<FeedItem[]>(() => {
    const disputeFeed: FeedItem[] = openDisputes.map((d) => ({
      id: `dispute-${d.disputeId}`,
      kind: 'dispute',
      title: d.eventTitle || 'Open dispute',
      detail: `${d.buyerName || 'Buyer'} · ${d.ticketCode || d.disputeCode || ''}`.trim(),
      statusLabel: 'Disputed',
      statusTone: 'rose',
      timestamp: d.createdAt,
      to: '/admin/disputes',
    }));

    const supportFeed: FeedItem[] = openSupport.map((s) => ({
      id: `support-${s.id}`,
      kind: 'support',
      title: s.subject || 'Support request',
      detail: `${s.code} · ${s.customerName || s.customerEmail || 'Customer'}`.trim(),
      statusLabel:
        s.status === SupportRequestStatus.EscalatedToAdmin
          ? 'Escalated'
          : s.status === SupportRequestStatus.InProgress
            ? 'In Progress'
            : 'Open Support',
      statusTone:
        s.status === SupportRequestStatus.EscalatedToAdmin
          ? 'rose'
          : s.status === SupportRequestStatus.InProgress
            ? 'amber'
            : 'sky',
      timestamp: s.updatedAt || s.createdAt,
      to: '/admin/support',
    }));

    const txFeed: FeedItem[] = recentTx.map((tx) => ({
      id: `tx-${tx.escrowId}`,
      kind: 'transaction',
      title: tx.eventName || 'Order transaction',
      detail: `${tx.buyerName || 'Buyer'} → ${tx.sellerName || 'Seller'}`,
      amount: formatMoney(tx.totalBuyerPaid),
      statusLabel: labelOf(ESCROW_STATUS_LABEL, tx.status),
      statusTone: escrowTone(tx.status),
      timestamp: tx.createdAt,
      to: `/admin/transactions?keyword=${encodeURIComponent(tx.newTicketCode || tx.originalTicketCode)}`,
    }));

    return [...disputeFeed, ...supportFeed, ...txFeed]
      .sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime())
      .slice(0, 10);
  }, [openDisputes, openSupport, recentTx]);

  const unreadFeedCount = useMemo(
    () =>
      feed.filter((item) => {
        const ts = new Date(item.timestamp).getTime();
        return !Number.isNaN(ts) && ts > seenAt;
      }).length,
    [feed, seenAt]
  );

  const badgeCount = alerts.length + unreadFeedCount;

  const markAllRead = () => {
    const ts = Date.now();
    setSeenAt(ts);
    localStorage.setItem(SEEN_STORAGE_KEY, String(ts));
  };

  const toggleOpen = () => {
    const next = !open;
    setOpen(next);
    if (next) {
      void fetchNotifications();
    }
  };

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={toggleOpen}
        aria-label="Notifications"
        aria-expanded={open}
        className={`relative p-2 rounded-xl transition-colors cursor-pointer ${
          open
            ? 'bg-slate-100 text-[#101722]'
            : 'text-[#667085] hover:text-[#101722] hover:bg-slate-100'
        }`}
      >
        <Bell className="w-4 h-4" />
        {badgeCount > 0 && (
          <span className="absolute -top-0.5 -right-0.5 min-w-[17px] h-[17px] px-1 rounded-full bg-[#DC2626] text-white text-[9.5px] font-mono font-bold flex items-center justify-center ring-2 ring-white tabular-nums">
            {badgeCount > 9 ? '9+' : badgeCount}
          </span>
        )}
      </button>

      {open && (
        <div className="absolute right-0 mt-2 w-[360px] max-w-[calc(100vw-2rem)] bg-white border border-[#E5EAF0] rounded-2xl shadow-xl z-50 overflow-hidden">
          {/* Header */}
          <div className="px-4 py-3 border-b border-[#E5EAF0] bg-[#FAFBFD] flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <h3 className="text-xs font-bold text-[#101722] uppercase tracking-wider font-mono">
                Notifications
              </h3>
              {unreadFeedCount > 0 && (
                <span className="px-1.5 py-0.5 rounded-full bg-[#FFF4F1] text-[#F45135] border border-[#F45135]/20 text-[10px] font-mono font-bold">
                  {unreadFeedCount} new
                </span>
              )}
            </div>
            <div className="flex items-center gap-1.5">
              {unreadFeedCount > 0 && (
                <button
                  type="button"
                  onClick={markAllRead}
                  className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-medium text-[#667085] hover:text-[#101722] hover:bg-slate-100 transition-colors cursor-pointer"
                  title="Mark all as read"
                >
                  <CheckCheck className="w-3.5 h-3.5" />
                  <span>Read all</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => void fetchNotifications()}
                disabled={loading}
                aria-label="Refresh notifications"
                className="p-1.5 rounded-md text-[#667085] hover:text-[#101722] hover:bg-slate-100 transition-colors cursor-pointer disabled:opacity-50"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin text-[#F45135]' : ''}`} />
              </button>
            </div>
          </div>

          <div className="max-h-[420px] overflow-y-auto divide-y divide-[#E5EAF0]">
            {/* Pending Alerts Section */}
            {alerts.length > 0 && (
              <div className="bg-amber-50/40">
                <div className="px-4 py-2 text-[10px] font-mono font-bold uppercase tracking-wider text-amber-800 flex items-center gap-1.5">
                  <AlertTriangle className="w-3 h-3 text-amber-600" />
                  <span>Needs attention ({alerts.length})</span>
                </div>
                <ul className="divide-y divide-amber-200/50">
                  {alerts.map((alert) => (
                    <li key={alert.key}>
                      <Link
                        to={alert.to}
                        onClick={() => setOpen(false)}
                        className="block px-4 py-2.5 hover:bg-amber-50/80 transition-colors"
                      >
                        <p className="text-xs font-semibold text-[#101722] truncate">{alert.title}</p>
                        <p className="mt-0.5 text-[11px] text-[#667085] flex items-center gap-1 truncate">
                          <Clock className="w-3 h-3 shrink-0 text-amber-600" />
                          <span className="truncate">{alert.detail}</span>
                        </p>
                      </Link>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {/* Latest Activity Feed */}
            {feed.length > 0 ? (
              <div>
                <div className="px-4 py-2 text-[10px] font-mono font-bold uppercase tracking-wider text-[#667085] bg-white">
                  Latest updates
                </div>
                <ul className="divide-y divide-[#F0F2F5]">
                  {feed.map((item) => {
                    const isUnread = new Date(item.timestamp).getTime() > seenAt;
                    return (
                      <li key={item.id}>
                        <Link
                          to={item.to}
                          onClick={() => {
                            markAllRead();
                            setOpen(false);
                          }}
                          className={`flex items-start gap-2.5 px-4 py-3 hover:bg-slate-50 transition-colors ${
                            isUnread ? 'bg-[#FAFBFD]' : 'bg-white'
                          }`}
                        >
                          <div
                            className={`mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border ${
                              item.kind === 'dispute'
                                ? 'bg-rose-50 border-rose-200 text-rose-600'
                                : item.kind === 'support'
                                  ? 'bg-sky-50 border-sky-200 text-sky-600'
                                  : 'bg-slate-50 border-[#E5EAF0] text-[#475467]'
                            }`}
                          >
                            {item.kind === 'dispute' ? (
                              <ShieldAlert className="w-3.5 h-3.5" />
                            ) : item.kind === 'support' ? (
                              <Headset className="w-3.5 h-3.5" />
                            ) : (
                              <ArrowLeftRight className="w-3.5 h-3.5" />
                            )}
                          </div>
                          <div className="min-w-0 flex-1">
                            <div className="flex items-start justify-between gap-2">
                              <p className="text-xs font-semibold text-[#101722] truncate">{item.title}</p>
                              {isUnread && (
                                <span className="mt-1 h-2 w-2 shrink-0 rounded-full bg-[#F45135]" aria-label="Unread" />
                              )}
                            </div>
                            <p className="mt-0.5 text-[11px] text-[#667085] truncate">{item.detail}</p>
                            <div className="mt-1.5 flex items-center justify-between gap-2">
                              <div className="flex items-center gap-1.5">
                                <Pill tone={item.statusTone}>{item.statusLabel}</Pill>
                                {item.amount && (
                                  <span className="font-mono text-[11px] font-semibold text-[#101722] tabular-nums">
                                    {item.amount}
                                  </span>
                                )}
                              </div>
                              <span className="font-mono text-[10px] text-[#98A2B3] whitespace-nowrap">
                                {formatEventDateTime(item.timestamp)}
                              </span>
                            </div>
                          </div>
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              </div>
            ) : alerts.length === 0 ? (
              <div className="py-10 px-4 text-center text-[#667085]">
                <Bell className="w-6 h-6 text-slate-300 mx-auto mb-2" />
                <p className="text-xs font-semibold text-[#101722]">No new notifications</p>
                <p className="text-[11px] mt-0.5">Latest orders and alerts will appear here.</p>
              </div>
            ) : null}
          </div>

          {/* Footer */}
          <div className="px-4 py-2.5 border-t border-[#E5EAF0] bg-[#FAFBFD] flex items-center justify-between text-[11px]">
            <Link
              to="/admin/support"
              onClick={() => setOpen(false)}
              className="font-semibold text-[#101722] hover:text-[#F45135]"
            >
              Support queue
            </Link>
            <Link
              to="/admin/disputes"
              onClick={() => setOpen(false)}
              className="font-semibold text-[#667085] hover:text-[#101722]"
            >
              Dispute console
            </Link>
            {isAdmin && (
              <Link
                to="/admin/transactions"
                onClick={() => setOpen(false)}
                className="font-semibold text-[#667085] hover:text-[#101722]"
              >
                Transactions
              </Link>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
