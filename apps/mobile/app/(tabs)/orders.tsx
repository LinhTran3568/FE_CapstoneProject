import React, { useCallback, useEffect, useState, useMemo, useRef } from 'react';
import {
  View,
  FlatList,
  TouchableOpacity,
  ActivityIndicator,
  TextInput,
  ScrollView,
  Modal,
  Platform,
} from 'react-native';
import { Text } from '../../src/components/AppText';
import { useRouter, useFocusEffect } from 'expo-router';
import {
  ShieldCheck,
  Clock,
  ArrowRight,
  CheckCircle2,
  Calendar,
  XCircle,
  ReceiptText,
  AlertTriangle,
  Search,
  X,
  ShieldAlert,
  Tag,
  Lock,
  Ticket,
  ChevronLeft,
  ChevronRight,
  Copy,
  Check,
} from 'lucide-react-native';
import * as Clipboard from 'expo-clipboard';
import { theme } from '../../src/theme';
import { getDisputableTickets, resaleListingsApi } from '@ticketshield/api-client';
import {
  fetchActiveGateStatuses,
  fetchMyListingsDeduped,
  fetchPurchasedTicketsDeduped,
  getCachedGateStatuses,
  getCachedMyListings,
  getCachedPurchasedTickets,
  markTicketUsedInCache,
} from '../../src/lib/mobileDataCache';
import { joinListingGroups, subscribeRealtime } from '../../src/lib/realtime';
import { FintechButton } from '../../src/components/FintechButton';
import { formatPrice, formatEventDateTime } from '../../src/utils/format';
import { styles } from '../../src/styles/orders.styles';
import type { PurchasedTicketDto } from '@ticketshield/types';
import { DisputeTicketModal, type DisputeTicketTarget } from '../../src/components/DisputeTicketModal';
import { PayoutStatusLine } from '../../src/components/PayoutStatusLine';
import type { PayoutInfo } from '../../src/utils/payoutRelease';
import { isPayoutInProgress, nextPayoutCheckDelay } from '../../src/utils/payoutRelease';
import { useAuthStore } from '../../src/stores/authStore';

interface MobileEscrowOrder {
  orderId: string;
  listingId: string;
  eventName: string;
  tierName: string;
  seatZone: string;
  totalPaid: number;
  paymentReference: string;
  status: 'ESCROW_HOLDING' | 'PROCESSING' | 'COMPLETED' | 'CANCELLED' | 'DISPUTED' | 'REFUND_PENDING' | 'REFUNDED' | 'LISTING_ACTIVE';
  createdAt: string;
  ticketPassCode: string;
  disputeId?: string | null;
  escrowId?: string | null;
  purchasedTicket?: PurchasedTicketDto;
  /** Every pass in the purchase has been accepted at the gate. */
  isCheckedIn?: boolean;
  /** Every ticket of a combo order, so one faulty ticket can be reported on its own. */
  bundleItems?: PurchasedTicketDto['bundleItems'];
  /** Where the money of this order is */
  payout?: PayoutInfo;
  type?: 'BUY' | 'SELL';
  isPrivate?: boolean;
  privateAccessToken?: string | null;
}

type OrderStatusFilter =
  | 'ALL'
  | 'MY_LISTINGS'
  | 'BUY_ORDERS'
  | 'ESCROW_HOLDING'
  | 'COMPLETED'
  | 'DISPUTED'
  | 'REFUNDED'
  | 'CANCELLED';
const ORDERS_PER_PAGE = 6;

interface OrderFilterItem {
  key: OrderStatusFilter;
  label: string;
  icon: any;
}

const ORDER_FILTERS: OrderFilterItem[] = [
  { key: 'ALL', label: 'All Orders', icon: ReceiptText },
  { key: 'MY_LISTINGS', label: 'My Listings', icon: Tag },
  { key: 'BUY_ORDERS', label: 'Purchases', icon: Ticket },
  { key: 'ESCROW_HOLDING', label: 'In Escrow', icon: Clock },
  { key: 'COMPLETED', label: 'Completed', icon: CheckCircle2 },
  { key: 'DISPUTED', label: 'Disputed', icon: ShieldAlert },
  { key: 'REFUNDED', label: 'Refunded', icon: AlertTriangle },
  { key: 'CANCELLED', label: 'Cancelled', icon: XCircle },
];

function buildCombinedOrders(
  safeTickets: PurchasedTicketDto[],
  safeListings: any[],
  gateStatuses: Map<string, string>
): MobileEscrowOrder[] {
  const isTicketUsed = (code?: string | null, status?: string | null) => {
    const upperStatus = (status || '').trim().toUpperCase();
    if (upperStatus === 'USED') return true;
    const upperCode = code?.trim().toUpperCase();
    return Boolean(upperCode && gateStatuses.get(upperCode) === 'USED');
  };

  const buyOrders: MobileEscrowOrder[] = safeTickets.map((t) => {
    const isDisputed =
      t.status === 'DISPUTED' ||
      (Boolean(t.disputeId) && String(t.escrowStatus || '').toLowerCase() === 'disputed');
    const isCheckedIn = t.bundleItems?.length
      ? t.bundleItems.every((item) => isTicketUsed(item.ticketCode, item.status))
      : isTicketUsed(t.ticketPassCode, t.status);
    const canReport = getDisputableTickets(t).length > 0;
    const lowerEscrow = String(t.escrowStatus || '').toLowerCase();
    const isProcessing =
      t.status === 'PROCESSING' || lowerEscrow === 'transferneedsreview';
    const isRefundPending =
      t.status === 'REFUND_PENDING' || lowerEscrow === 'refundpending';
    return {
      orderId: t.escrowId ? `ORD-${t.escrowId.slice(-8).toUpperCase()}` : `ORD-${t.ticketPassCode}`,
      listingId: t.listingId,
      eventName: t.eventName,
      tierName: t.tierName,
      seatZone: t.seatZone || 'General Admission',
      totalPaid: t.totalAmountPaid,
      paymentReference: t.paymentReference || 'TS-ESCROW',
      status: isDisputed
        ? 'DISPUTED'
        : isRefundPending
          ? 'REFUND_PENDING'
        : t.status === 'REFUNDED'
          ? 'REFUNDED'
        : isProcessing
          ? 'PROCESSING'
        : !canReport && (t.status === 'VALID' || isCheckedIn)
          ? 'COMPLETED'
          : t.status === 'CANCELLED'
            ? 'CANCELLED'
            : 'ESCROW_HOLDING',
      createdAt: t.purchasedAt || new Date().toISOString(),
      ticketPassCode: t.ticketPassCode,
      disputeId: t.disputeId || null,
      escrowId: t.escrowId || null,
      purchasedTicket: t,
      isCheckedIn,
      bundleItems: t.bundleItems,
      payout: { type: 'BUY', escrowStatus: t.escrowStatus, unlockAt: t.escrowUnlockAt },
      type: 'BUY',
    };
  });

  const sellOrders: MobileEscrowOrder[] = safeListings.map((l: any) => {
    const rawStatus = (l.listingStatus || '').toLowerCase();
    const rawEscrow = (l.escrowStatus || '').toLowerCase();
    const hasSettledEscrow =
      rawStatus === 'sold' ||
      rawEscrow === 'released' ||
      rawEscrow === 'locked' ||
      rawEscrow === 'disputed' ||
      rawEscrow === 'refunded' ||
      rawEscrow === 'refundpending' ||
      Boolean(l.payoutCode);
    const mappedStatus: MobileEscrowOrder['status'] =
      rawEscrow === 'disputed'
        ? 'DISPUTED'
        : rawEscrow === 'refundpending'
          ? 'REFUND_PENDING'
        : rawEscrow === 'refunded'
          ? 'REFUNDED'
        : rawStatus === 'sold' || rawEscrow === 'released' || Boolean(l.payoutCode)
          ? 'COMPLETED'
          : rawStatus === 'transacting'
            ? 'ESCROW_HOLDING'
            : rawStatus === 'cancelled'
              ? 'CANCELLED'
              : 'LISTING_ACTIVE';

    const privateAccessToken = l.privateAccessToken || l.shareToken || null;
    const isPrivate =
      Boolean(l.isPrivate) ||
      String(l.visibility || '').toUpperCase() === 'PRIVATE' ||
      Boolean(privateAccessToken);

    return {
      orderId: `LST-${l.listingId.slice(-8).toUpperCase()}`,
      listingId: l.listingId,
      eventName: l.eventName,
      tierName: l.tierName,
      seatZone: l.seatZone || 'General Admission',
      totalPaid: l.resalePrice,
      paymentReference: l.originalTicketCode || 'TS-LISTING',
      status: mappedStatus,
      createdAt: l.createdAt || new Date().toISOString(),
      ticketPassCode: l.originalTicketCode || '',
      disputeId: l.disputeId || null,
      escrowId: null,
      payout: hasSettledEscrow
        ? {
            type: 'SELL',
            escrowStatus: l.escrowStatus,
            unlockAt: l.unlockAt,
            netPayout: l.netSellerPayout,
            payoutCode: l.payoutCode,
            payoutAmount: l.payoutAmount,
            payoutRetrying: l.payoutRetrying,
            payoutErrorMessage: l.payoutErrorMessage,
          }
        : undefined,
      type: 'SELL',
      isPrivate,
      privateAccessToken,
    };
  });

  return [...buyOrders, ...sellOrders].sort((a, b) => {
    return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
  });
}

export default function MobileOrdersScreen() {
  const router = useRouter();
  const isAuthenticated = useAuthStore((state) => state.isAuthenticated);
  const initialOrders = useMemo(() => {
    const cachedTickets = getCachedPurchasedTickets();
    const cachedListings = getCachedMyListings();
    if (!cachedTickets && !cachedListings) return null;
    return buildCombinedOrders(cachedTickets || [], cachedListings || [], getCachedGateStatuses());
  }, []);
  const [orders, setOrders] = useState<MobileEscrowOrder[]>(initialOrders ?? []);
  const [loading, setLoading] = useState(initialOrders === null);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [selectedStatus, setSelectedStatus] = useState<OrderStatusFilter>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [currentPage, setCurrentPage] = useState(1);
  const [isDisputeModalOpen, setIsDisputeModalOpen] = useState(false);
  const [selectedOrderTicket, setSelectedOrderTicket] = useState<DisputeTicketTarget | null>(null);
  const [cancellingListingId, setCancellingListingId] = useState<string | null>(null);
  const [listingToCancel, setListingToCancel] = useState<MobileEscrowOrder | null>(null);
  const [cancelError, setCancelError] = useState<string | null>(null);
  const [copiedListingId, setCopiedListingId] = useState<string | null>(null);
  const hasLoadedOnceRef = useRef(initialOrders !== null);
  const fetchSeqRef = useRef(0);

  const counts = useMemo(() => {
    const myListings = orders.filter((o) => o.type === 'SELL').length;
    const buyOrders = orders.filter((o) => o.type === 'BUY').length;
    const holding = orders.filter((o) => o.status === 'ESCROW_HOLDING' || o.status === 'PROCESSING').length;
    const completed = orders.filter((o) => o.status === 'COMPLETED').length;
    const disputed = orders.filter((o) => o.status === 'DISPUTED').length;
    const refunded = orders.filter((o) => o.status === 'REFUNDED' || o.status === 'REFUND_PENDING').length;
    const cancelled = orders.filter((o) => o.status === 'CANCELLED').length;
    return {
      ALL: orders.length,
      MY_LISTINGS: myListings,
      BUY_ORDERS: buyOrders,
      ESCROW_HOLDING: holding,
      COMPLETED: completed,
      DISPUTED: disputed,
      REFUNDED: refunded,
      CANCELLED: cancelled,
    };
  }, [orders]);

  const filteredOrders = useMemo(() => {
    return orders.filter((order) => {
      if (selectedStatus === 'MY_LISTINGS' && order.type !== 'SELL') {
        return false;
      }
      if (selectedStatus === 'BUY_ORDERS' && order.type !== 'BUY') {
        return false;
      }
      if (selectedStatus === 'ESCROW_HOLDING') {
        if (order.status !== 'ESCROW_HOLDING' && order.status !== 'PROCESSING') return false;
      } else if (selectedStatus === 'REFUNDED') {
        if (order.status !== 'REFUNDED' && order.status !== 'REFUND_PENDING') return false;
      } else if (
        selectedStatus !== 'ALL' &&
        selectedStatus !== 'MY_LISTINGS' &&
        selectedStatus !== 'BUY_ORDERS' &&
        order.status !== selectedStatus
      ) {
        return false;
      }

      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase().trim();
        const matchId = (order.orderId || '').toLowerCase().includes(q);
        const matchName = (order.eventName || '').toLowerCase().includes(q);
        const matchTier = (order.tierName || '').toLowerCase().includes(q);
        const matchZone = (order.seatZone || '').toLowerCase().includes(q);
        const matchRef = (order.paymentReference || '').toLowerCase().includes(q);
        const matchCode = (order.ticketPassCode || '').toLowerCase().includes(q);
        return matchId || matchName || matchTier || matchZone || matchRef || matchCode;
      }
      return true;
    });
  }, [orders, selectedStatus, searchQuery]);

  const totalPages = Math.max(1, Math.ceil(filteredOrders.length / ORDERS_PER_PAGE));
  const pagedOrders = useMemo(() => {
    const start = (currentPage - 1) * ORDERS_PER_PAGE;
    return filteredOrders.slice(start, start + ORDERS_PER_PAGE);
  }, [currentPage, filteredOrders]);

  useEffect(() => {
    setCurrentPage(1);
  }, [selectedStatus, searchQuery]);

  useEffect(() => {
    setCurrentPage((page) => Math.min(page, totalPages));
  }, [totalPages]);

  const fetchOrders = useCallback(async (silent = false) => {
    const seq = ++fetchSeqRef.current;
    if (!silent) setLoading(true);
    setError(null);
    try {
      const [safeTickets, safeListings] = await Promise.all([
        fetchPurchasedTicketsDeduped().catch((err) => {
          console.warn('[Orders] getMyPurchasedTickets error:', err);
          return getCachedPurchasedTickets() ?? [];
        }),
        fetchMyListingsDeduped().catch((err) => {
          console.warn('[Orders] getMyListings error:', err);
          return getCachedMyListings() ?? [];
        }),
      ]);

      if (seq !== fetchSeqRef.current) return;

      // Render immediately using Core API + cached gate statuses (never stall on organizer timeouts).
      const immediateCombined = buildCombinedOrders(
        safeTickets,
        safeListings,
        getCachedGateStatuses()
      );
      setOrders(immediateCombined);
      hasLoadedOnceRef.current = true;
      if (!silent) setLoading(false);

      // Join shared SignalR listing groups for instant settlement/check-in notifications.
      joinListingGroups(immediateCombined.map((order) => order.listingId));

      // Reconcile live gate check-in statuses in the background ONLY for non-terminal tickets.
      const activeTicketChecks = safeTickets.flatMap((t) =>
        t.bundleItems?.length
          ? t.bundleItems.map((b) => ({ code: b.ticketCode, status: b.status }))
          : [{ code: t.ticketPassCode, status: t.status }]
      );
      void fetchActiveGateStatuses(activeTicketChecks).then((updatedGateStatuses) => {
        if (seq !== fetchSeqRef.current) return;
        setOrders(buildCombinedOrders(safeTickets, safeListings, updatedGateStatuses));
      });
    } catch (err) {
      if (seq !== fetchSeqRef.current) return;
      const message =
        err instanceof Error ? err.message : 'Unable to load orders. Please try again.';
      setError(message);
    } finally {
      if (!silent && seq === fetchSeqRef.current) setLoading(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      void fetchOrders(hasLoadedOnceRef.current);
    }, [fetchOrders])
  );

  useEffect(() => {
    if (!isAuthenticated) return;

    const refreshFromRealtime = (payload?: any) => {
      if (payload?.ticketUsed) {
        markTicketUsedInCache({
          listingId: payload.listingId,
          escrowId: payload.escrowId,
        });
        const targetListingId = String(payload.listingId || '').trim().toLowerCase();
        const targetEscrowId = String(payload.escrowId || '').trim().toLowerCase();
        if (targetListingId || targetEscrowId) {
          setOrders((prev) =>
            prev.map((order) => {
              const matches =
                (targetListingId && order.listingId.toLowerCase() === targetListingId) ||
                (targetEscrowId && order.escrowId?.toLowerCase() === targetEscrowId);
              if (!matches) return order;
              return {
                ...order,
                isCheckedIn: true,
                status: order.status === 'DISPUTED' || order.status === 'REFUNDED' ? order.status : 'COMPLETED',
              };
            })
          );
        }
      }
      void fetchOrders(true);
    };

    const unsubApproved = subscribeRealtime('PaymentApproved', refreshFromRealtime);
    const unsubSettled = subscribeRealtime('OrderSettled', refreshFromRealtime);
    const unsubPayout = subscribeRealtime('PayoutCompleted', refreshFromRealtime);

    return () => {
      unsubApproved();
      unsubSettled();
      unsubPayout();
    };
  }, [fetchOrders, isAuthenticated]);

  // A payout takes a few seconds after the gate scan or the end of the hold; follow it with growing gaps,
  // then stop and say it is being processed (D7: it used to ask every 5 seconds without end).
  const hasPayoutInProgress = orders.some((order) => isPayoutInProgress(order.payout, new Date()));
  const [payoutChecksStopped, setPayoutChecksStopped] = useState(false);
  const fetchOrdersRef = useRef(fetchOrders);
  fetchOrdersRef.current = fetchOrders;
  useEffect(() => {
    setPayoutChecksStopped(false);
    if (!hasPayoutInProgress) return;
    let attempt = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const schedule = () => {
      const delay = nextPayoutCheckDelay(attempt);
      attempt += 1;
      if (delay == null) {
        setPayoutChecksStopped(true);
        return;
      }
      timer = setTimeout(() => {
        void fetchOrdersRef.current(true);
        schedule();
      }, delay);
    };
    schedule();
    return () => {
      if (timer) clearTimeout(timer);
    };
  }, [hasPayoutInProgress]);

  const handleRefresh = async () => {
    setRefreshing(true);
    await fetchOrders(true);
    setRefreshing(false);
  };

  const getStatusBadge = (order: MobileEscrowOrder) => {
    const { status, type } = order;
    if (order.isCheckedIn) {
      return (
        <View style={[styles.statusBadge, styles.statusBadgeSuccess]}>
          <CheckCircle2 size={13} color={theme.colors.success} />
          <Text style={[styles.statusText, styles.statusTextSuccess]}>
            Checked In
          </Text>
        </View>
      );
    }
    if (status === 'DISPUTED') {
      return (
        <View style={[styles.statusBadge, styles.statusBadgeDisputed]}>
          <ShieldAlert size={13} color={theme.colors.danger} />
          <Text style={[styles.statusText, styles.statusTextDisputed]}>Disputed (Frozen)</Text>
        </View>
      );
    }
    if (status === 'LISTING_ACTIVE') {
      return (
        <View style={[styles.statusBadge, { backgroundColor: 'rgba(16, 185, 129, 0.15)', borderWidth: 1, borderColor: 'rgba(16, 185, 129, 0.4)' }]}>
          <Tag size={12} color={theme.colors.success} />
          <Text style={[styles.statusText, { color: theme.colors.success }]}>Listing Active</Text>
        </View>
      );
    }
    if (status === 'PROCESSING') {
      return (
        <View style={[styles.statusBadge, styles.statusBadgeWarning]}>
          <Clock size={13} color={theme.colors.warning} />
          <Text style={[styles.statusText, styles.statusTextWarning]}>
            Confirming Transfer
          </Text>
        </View>
      );
    }
    if (status === 'REFUND_PENDING') {
      return (
        <View style={[styles.statusBadge, styles.statusBadgeWarning]}>
          <AlertTriangle size={13} color={theme.colors.warning} />
          <Text style={[styles.statusText, styles.statusTextWarning]}>Refund Pending</Text>
        </View>
      );
    }
    if (status === 'ESCROW_HOLDING') {
      return (
        <View style={[styles.statusBadge, styles.statusBadgeWarning]}>
          <Clock size={13} color={theme.colors.warning} />
          <Text style={[styles.statusText, styles.statusTextWarning]}>
            {type === 'SELL' ? 'Escrow Pending' : 'In Escrow (Locked)'}
          </Text>
        </View>
      );
    }
    if (status === 'COMPLETED') {
      return (
        <View style={[styles.statusBadge, styles.statusBadgeSuccess]}>
          <CheckCircle2 size={13} color={theme.colors.success} />
          <Text style={[styles.statusText, styles.statusTextSuccess]}>
            {type === 'SELL' ? 'Sold' : 'Completed'}
          </Text>
        </View>
      );
    }
    if (status === 'REFUNDED') {
      return (
        <View style={[styles.statusBadge, styles.statusBadgeDanger]}>
          <AlertTriangle size={13} color={theme.colors.danger} />
          <Text style={[styles.statusText, styles.statusTextDanger]}>Refunded</Text>
        </View>
      );
    }
    return (
      <View style={[styles.statusBadge, styles.statusBadgeDanger]}>
        <XCircle size={13} color={theme.colors.danger} />
        <Text style={[styles.statusText, styles.statusTextDanger]}>Cancelled</Text>
      </View>
    );
  };

  const handleReportOrder = (item: MobileEscrowOrder) => {
    if (item.disputeId) {
      setSelectedOrderTicket({
        escrowId: item.escrowId ?? '',
        listingId: item.listingId,
        eventName: item.eventName,
        tierName: item.tierName,
        seatZone: item.seatZone,
        ticketPassCode: item.ticketPassCode,
        status: 'DISPUTED',
        disputeId: item.disputeId,
      });
    } else if (item.purchasedTicket && getDisputableTickets(item.purchasedTicket).length > 0) {
      setSelectedOrderTicket(item.purchasedTicket);
    } else {
      return;
    }

    setIsDisputeModalOpen(true);
  };

  const handleCancelListing = (item: MobileEscrowOrder) => {
    setCancelError(null);
    setListingToCancel(item);
  };

  const confirmCancelListing = async () => {
    if (!listingToCancel) return;

    setCancellingListingId(listingToCancel.listingId);
    setCancelError(null);
    try {
      await resaleListingsApi.cancelListing(listingToCancel.listingId);
      await fetchOrders(true);
      setListingToCancel(null);
    } catch (err) {
      setCancelError(err instanceof Error ? err.message : 'Unable to cancel listing.');
    } finally {
      setCancellingListingId(null);
    }
  };

  const renderOrder = ({ item }: { item: MobileEscrowOrder }) => (
    <View style={styles.orderCard}>
      <View style={styles.orderTopRow}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <View style={[
            { paddingHorizontal: 6, paddingVertical: 2, borderRadius: 4, borderWidth: 1 },
            item.type === 'SELL'
              ? { backgroundColor: 'rgba(255, 90, 54, 0.12)', borderColor: 'rgba(255, 90, 54, 0.3)' }
              : { backgroundColor: 'rgba(255, 255, 255, 0.08)', borderColor: 'rgba(255, 255, 255, 0.15)' }
          ]}>
            <Text style={{ fontSize: 9, fontWeight: '700', color: item.type === 'SELL' ? theme.colors.primary : theme.colors.textSecondary }}>
              {item.type === 'SELL' ? 'SELLER' : 'BUYER'}
            </Text>
          </View>
          <Text style={styles.orderIdText}>{item.orderId}</Text>
          {item.type === 'SELL' && item.isPrivate && (
            <View style={{ paddingHorizontal: 6, paddingVertical: 2, borderRadius: 4, borderWidth: 1, backgroundColor: 'rgba(168, 85, 247, 0.14)', borderColor: 'rgba(192, 132, 252, 0.35)' }}>
              <Text style={{ fontSize: 9, fontWeight: '700', color: '#C084FC' }}>PRIVATE</Text>
            </View>
          )}
        </View>
        {getStatusBadge(item)}
      </View>

      <Text style={styles.eventName} numberOfLines={2}>
        {item.eventName}
      </Text>

      <View style={styles.metaRow}>
        <Calendar size={14} color={theme.colors.textMuted} />
        <Text style={styles.metaText}>
          Placed on {formatEventDateTime(item.createdAt)}
        </Text>
      </View>

      <View style={styles.infoRow}>
        <View style={styles.infoCol}>
          <Text style={styles.infoLabel}>Tier & Seat</Text>
          <Text style={styles.infoValue} numberOfLines={1}>
            {item.tierName} • {item.seatZone}
          </Text>
        </View>
        <View style={styles.priceCol}>
          <Text style={styles.infoLabel}>{item.type === 'SELL' ? 'Listing Price' : 'Total Paid'}</Text>
          <Text style={styles.priceValue} numberOfLines={1} ellipsizeMode="tail">{formatPrice(item.totalPaid)}</Text>
        </View>
      </View>

      {item.payout && <PayoutStatusLine {...item.payout} checkStopped={payoutChecksStopped} />}

      <View style={styles.orderActionsRow}>
        {item.type === 'SELL' ? (
          item.status === 'LISTING_ACTIVE' ? (
            <>
              {item.isPrivate ? (
                <TouchableOpacity
                  style={styles.viewPassBtn}
                  onPress={async () => {
                    if (!item.privateAccessToken) return;
                    const url = `https://ticketshield.id.vn/p/${encodeURIComponent(item.privateAccessToken)}`;
                    await Clipboard.setStringAsync(url);
                    setCopiedListingId(item.listingId);
                    setTimeout(() => {
                      setCopiedListingId((current) => (current === item.listingId ? null : current));
                    }, 2000);
                  }}
                  disabled={!item.privateAccessToken}
                  activeOpacity={0.8}
                >
                  {copiedListingId === item.listingId ? (
                    <>
                      <Check size={14} color={theme.colors.success} />
                      <Text style={[styles.viewPassBtnText, { color: theme.colors.success }]}>Copied!</Text>
                    </>
                  ) : (
                    <>
                      <Copy size={14} color="#C084FC" />
                      <Text style={[styles.viewPassBtnText, { color: '#C084FC' }]}>Copy Link</Text>
                    </>
                  )}
                </TouchableOpacity>
              ) : (
                <TouchableOpacity
                  style={styles.viewPassBtn}
                  onPress={() => router.push('/(tabs)/marketplace')}
                  activeOpacity={0.8}
                >
                  <Text style={styles.viewPassBtnText}>View on Marketplace</Text>
                  <ArrowRight size={14} color={theme.colors.primary} />
                </TouchableOpacity>
              )}
              <TouchableOpacity
                style={styles.reportOrderBtn}
                onPress={() => handleCancelListing(item)}
                disabled={cancellingListingId === item.listingId}
                activeOpacity={0.8}
              >
                <XCircle size={14} color={theme.colors.danger} />
                <Text style={styles.reportOrderBtnText}>
                  {cancellingListingId === item.listingId ? 'Cancelling...' : 'Cancel Listing'}
                </Text>
              </TouchableOpacity>
            </>
          ) : null
        ) : item.status !== 'REFUNDED' ? (
          <TouchableOpacity
            style={styles.viewPassBtn}
            onPress={() => router.push('/(tabs)/tickets')}
            activeOpacity={0.8}
          >
            <Text style={styles.viewPassBtnText}>
              View in Wallet
            </Text>
            {item.status === 'ESCROW_HOLDING' ? (
              <Lock size={13} color={theme.colors.primary} />
            ) : (
              <ArrowRight size={14} color={theme.colors.primary} />
            )}
          </TouchableOpacity>
        ) : null}

        {item.disputeId ? (
          <TouchableOpacity
            style={styles.disputeProgressOrderBtn}
            onPress={() => handleReportOrder(item)}
            activeOpacity={0.8}
          >
            <Clock size={14} color={theme.colors.warning} />
            <Text style={styles.disputeProgressOrderBtnText}>View Dispute</Text>
          </TouchableOpacity>
        ) : item.purchasedTicket && getDisputableTickets(item.purchasedTicket).length > 0 ? (
          <TouchableOpacity
            style={styles.reportOrderBtn}
            onPress={() => handleReportOrder(item)}
            activeOpacity={0.8}
          >
            <ShieldAlert size={14} color={theme.colors.danger} />
            <Text style={styles.reportOrderBtnText}>Open Dispute</Text>
          </TouchableOpacity>
        ) : null}
      </View>
      <TouchableOpacity style={styles.viewPassBtn} onPress={() => router.push({
        pathname: '/support/new',
        params: item.type === 'BUY' && item.escrowId
          ? { order: item.escrowId, event: item.eventName, ref: item.purchasedTicket?.paymentReference ?? '' }
          : {},
      })}>
        <Text style={styles.viewPassBtnText}>Get support</Text>
        <ArrowRight size={14} color={theme.colors.primary} />
      </TouchableOpacity>
    </View>
  );

  return (
    <View style={styles.container}>
      {loading ? (
        <View style={styles.centerBox}>
          <ActivityIndicator size="large" color={theme.colors.primary} />
          <Text style={styles.loadingText}>Loading your orders...</Text>
        </View>
      ) : error ? (
        <View style={styles.centerBox}>
          <View style={styles.stateIcon}>
            <AlertTriangle size={26} color={theme.colors.danger} />
          </View>
          <Text style={styles.emptyTitle}>Unable to load orders</Text>
          <Text style={styles.emptyDesc}>{error}</Text>
          <FintechButton
            title="Try Again"
            onPress={() => fetchOrders()}
            variant="secondary"
            style={styles.emptyBtn}
          />
        </View>
      ) : orders.length === 0 ? (
        <View style={styles.centerBox}>
          <View style={styles.stateIcon}>
            <ReceiptText size={30} color={theme.colors.textMuted} />
          </View>
          <Text style={styles.emptyTitle}>No Orders Yet</Text>
          <FintechButton
            title="Browse Marketplace"
            onPress={() => router.push('/(tabs)/marketplace')}
            style={styles.emptyBtn}
          />
        </View>
      ) : (
        <>
          <View style={styles.filterSection}>
            <View style={styles.searchBar}>
              <Search size={18} color={theme.colors.textMuted} />
              <TextInput
                style={styles.searchInput}
                placeholder="Search orders, events, reference..."
                placeholderTextColor={theme.colors.textPlaceholder}
                value={searchQuery}
                onChangeText={setSearchQuery}
                returnKeyType="search"
                autoCapitalize="none"
                autoCorrect={false}
              />
              {searchQuery.length > 0 && (
                <TouchableOpacity
                  style={styles.clearBtn}
                  onPress={() => setSearchQuery('')}
                  accessibilityRole="button"
                  accessibilityLabel="Clear search"
                >
                  <X size={16} color={theme.colors.textSecondary} />
                </TouchableOpacity>
              )}
            </View>

            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.filterScroll}
              keyboardShouldPersistTaps="handled"
            >
              {ORDER_FILTERS.map((filter) => {
                const isActive = selectedStatus === filter.key;
                const Icon = filter.icon;
                const count = counts[filter.key];
                return (
                  <TouchableOpacity
                    key={filter.key}
                    style={[styles.filterPill, isActive && styles.filterPillActive]}
                    onPress={() => setSelectedStatus(filter.key)}
                    activeOpacity={0.8}
                    accessibilityRole="button"
                    accessibilityLabel={`Filter by ${filter.label}`}
                    accessibilityState={{ selected: isActive }}
                  >
                    <Icon
                      size={13}
                      color={isActive ? theme.colors.onPrimary : theme.colors.textMuted}
                    />
                    <Text
                      style={[styles.filterPillText, isActive && styles.filterPillTextActive]}
                    >
                      {filter.label}
                    </Text>
                    <View
                      style={[styles.filterBadge, isActive && styles.filterBadgeActive]}
                    >
                      <Text
                        style={[
                          styles.filterBadgeText,
                          isActive && styles.filterBadgeTextActive,
                        ]}
                      >
                        {count}
                      </Text>
                    </View>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
          </View>

          <FlatList
            data={pagedOrders}
            keyExtractor={(item) => item.orderId}
            renderItem={renderOrder}
            initialNumToRender={6}
            maxToRenderPerBatch={6}
            windowSize={5}
            removeClippedSubviews={Platform.OS === 'android'}
            contentContainerStyle={[
              styles.listContent,
              filteredOrders.length === 0 && { flexGrow: 1, justifyContent: 'center' },
            ]}
            showsVerticalScrollIndicator={false}
            refreshing={refreshing}
            onRefresh={handleRefresh}
            ListEmptyComponent={
              <View style={styles.filterEmptyBox}>
                <View style={styles.stateIcon}>
                  <Search size={26} color={theme.colors.textMuted} />
                </View>
                <Text style={styles.emptyTitle}>No Matching Orders</Text>
                <Text style={styles.emptyDesc}>
                  We could not find any orders matching your search or status filter.
                </Text>
                <FintechButton
                  title="Clear Filters"
                  onPress={() => {
                    setSelectedStatus('ALL');
                    setSearchQuery('');
                  }}
                  variant="secondary"
                  style={styles.emptyBtn}
                />
              </View>
            }
            ListFooterComponent={
              totalPages > 1 ? (
                <View style={styles.pagination}>
                  <TouchableOpacity
                    style={[styles.pageButton, currentPage === 1 && styles.pageButtonDisabled]}
                    onPress={() => setCurrentPage((page) => Math.max(1, page - 1))}
                    disabled={currentPage === 1}
                    accessibilityRole="button"
                    accessibilityLabel="Previous orders page"
                  >
                    <ChevronLeft size={16} color={currentPage === 1 ? theme.colors.textMuted : theme.colors.text} />
                  </TouchableOpacity>
                  <Text style={styles.pageText}>Page {currentPage} / {totalPages}</Text>
                  <TouchableOpacity
                    style={[styles.pageButton, currentPage === totalPages && styles.pageButtonDisabled]}
                    onPress={() => setCurrentPage((page) => Math.min(totalPages, page + 1))}
                    disabled={currentPage === totalPages}
                    accessibilityRole="button"
                    accessibilityLabel="Next orders page"
                  >
                    <ChevronRight size={16} color={currentPage === totalPages ? theme.colors.textMuted : theme.colors.text} />
                  </TouchableOpacity>
                </View>
              ) : null
            }
          />
        </>
      )}
      <DisputeTicketModal
        visible={isDisputeModalOpen}
        ticket={selectedOrderTicket}
        onClose={() => {
          setIsDisputeModalOpen(false);
          setSelectedOrderTicket(null);
        }}
        onDisputeSubmitted={(disputeId) => {
          setOrders((prev) =>
            prev.map((o) =>
              o.purchasedTicket && o.escrowId === selectedOrderTicket?.escrowId
                ? {
                    ...o,
                    status: 'DISPUTED',
                    disputeId,
                    purchasedTicket: { ...o.purchasedTicket, status: 'DISPUTED', disputeId },
                  }
                : o
            )
          );
          setSelectedOrderTicket((prev) =>
            prev ? { ...prev, status: 'DISPUTED', disputeId } : null
          );
          void fetchOrders(true);
        }}
      />
      <Modal
        visible={Boolean(listingToCancel)}
        transparent
        animationType="fade"
        onRequestClose={() => !cancellingListingId && setListingToCancel(null)}
      >
        <View style={styles.cancelModalOverlay}>
          <View style={styles.cancelModalCard}>
            <View style={styles.cancelModalIcon}>
              <XCircle size={23} color={theme.colors.danger} />
            </View>
            <Text style={styles.cancelModalTitle}>Cancel listing?</Text>
            <Text style={styles.cancelModalEvent} numberOfLines={1}>
              {listingToCancel?.eventName}
            </Text>
            {cancelError && <Text style={styles.cancelModalError}>{cancelError}</Text>}
            <View style={styles.cancelModalActions}>
              <TouchableOpacity
                style={styles.cancelModalKeepBtn}
                onPress={() => setListingToCancel(null)}
                disabled={Boolean(cancellingListingId)}
              >
                <Text style={styles.cancelModalKeepText}>Keep</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.cancelModalConfirmBtn}
                onPress={confirmCancelListing}
                disabled={Boolean(cancellingListingId)}
              >
                <Text style={styles.cancelModalConfirmText}>
                  {cancellingListingId ? 'Cancelling...' : 'Cancel Listing'}
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}
