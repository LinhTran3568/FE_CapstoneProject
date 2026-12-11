import React, { useState, useEffect, useRef, useCallback } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  X,
  Check,
  AlertTriangle,
  RotateCw,
  Info,
  Lock,
  ArrowRight,
  Shield,
  Tag,
  CreditCard,
  User,
  Plus,
  Layers,
  AlertCircle,
} from 'lucide-react';
import { MarketplaceListingDto, HoldListingForPurchaseResponse } from '@ticketshield/types';
import { resaleListingsApi } from '@ticketshield/api-client';
import { holdExtensionMessage } from '@ticketshield/validation';
import { formatVND } from '../../utils/formatters';
import { useQueryClient } from '@tanstack/react-query';
import { useAuthStore } from '../../stores/authStore';
import { useUIStore } from '../../stores/uiStore';
import { usePaymentCountdown } from '../../hooks/usePaymentCountdown';
import { useResaleFeeConfig } from '../../hooks/useResaleFeeConfig';
import { SeatAdjacencyBadge } from '../ui/SeatAdjacencyBadge';
import { usePaymentSignalR, SignalRPaymentPayload } from '../../hooks/usePaymentSignalR';

import { PaymentCountdownBar } from './checkout/PaymentCountdownBar';
import { VietQrPanel } from './checkout/VietQrPanel';
import { BankTransferDetails } from './checkout/BankTransferDetails';
import { CheckoutSkeleton } from './checkout/CheckoutSkeleton';
import { PaymentStatusView } from './checkout/PaymentStatusView';

const compactMaskedTicketCode = (code?: string, fallback = 'Ticket'): string => {
  const value = (code || fallback).trim();
  return value.length > 14 ? `${value.slice(0, 3)}••••${value.slice(-3)}` : value;
};

interface BuyTicketModalProps {
  listing: MarketplaceListingDto | null;
  isOpen: boolean;
  onClose: () => void;
  onSuccess: (orderData: any) => void;
  allListings?: MarketplaceListingDto[];
  isIndividualPurchase?: boolean;
  /** Exact items selected from an individual-sale bundle. */
  selectedListingIds?: string[];
}

export const BuyTicketModal: React.FC<BuyTicketModalProps> = ({
  listing,
  isOpen,
  onClose,
  onSuccess,
  allListings = [],
  isIndividualPurchase = false,
  selectedListingIds = [],
}) => {
  const queryClient = useQueryClient();
  const { user } = useAuthStore();
  const { showToast } = useUIStore();

  // Step 1: Buyer Info Form State
  const [fullName, setFullName] = useState(user?.fullName || '');
  const [email, setEmail] = useState(user?.email || '');
  const [phone, setPhone] = useState(user?.phoneNumber || '');
  const [idCard, setIdCard] = useState('');
  const [showIdCardInput, setShowIdCardInput] = useState(false);
  const { buyerFeePercent, minBuyerFee, calcBuyerFee } = useResaleFeeConfig();

  // Step 2: Hold Transaction State
  const [isHolding, setIsHolding] = useState(false);
  const [holdData, setHoldData] = useState<HoldListingForPurchaseResponse | null>(null);
  const [holdError, setHoldError] = useState<string | null>(null);
  const [refundRequiredMessage, setRefundRequiredMessage] = useState<string | null>(null);
  const [transferReviewMessage, setTransferReviewMessage] = useState<string | null>(null);

  // Verification & Status Handlers
  const [isVerifyingManual, setIsVerifyingManual] = useState(false);
  const [pollStopped, setPollStopped] = useState(false);
  const paidHandledRef = useRef(false);

  // Countdown timer hook
  const targetUnlockTime = holdData?.unlockAt || null;
  const initialDuration = holdData?.holdDurationSeconds || 600;

  const handleTimerExpire = useCallback(() => {
    showToast('Escrow hold period (10 minutes) has expired. Please try again!', 'warning');
  }, [showToast]);

  const countdown = usePaymentCountdown({
    unlockAt: targetUnlockTime,
    durationSeconds: initialDuration,
    enabled: Boolean(holdData) && !paidHandledRef.current,
    onExpire: handleTimerExpire,
    listingId: holdData?.listingId,
    serverNow: holdData?.serverNow,
  });

  // SignalR Realtime Payment Notification Handler
  const isRealtimeActive = isOpen && Boolean(holdData) && !countdown.isExpired && !pollStopped && !paidHandledRef.current;

  const handlePaymentSuccess = useCallback(
    (payload: SignalRPaymentPayload) => {
      if (paidHandledRef.current || !listing) return;
      paidHandledRef.current = true;
      setPollStopped(true);
      showToast('Payment successful! Your funds are protected under 24-hour Escrow guarantee.', 'success');
      onSuccess({
        orderId: payload.paymentReference || holdData?.paymentReference || `TS-${listing.listingId.substring(0, 8)}`,
        listing,
        escrowId: payload.escrowId || holdData?.escrowId,
        paymentReference: payload.paymentReference || holdData?.paymentReference,
        totalBuyerPaid: payload.totalBuyerPaid || holdData?.totalBuyerPaid || listing.resalePrice,
        buyerName: fullName,
        buyerEmail: email,
      });
    },
    [listing, holdData, fullName, email, onSuccess, showToast]
  );

  const handleHoldExpired = useCallback(
    (payload: SignalRPaymentPayload) => {
      if (paidHandledRef.current) return;
      paidHandledRef.current = true;
      setPollStopped(true);
      if (payload.refundRequired || payload.escrowStatus === 'RefundQueued') {
        const message = payload.statusMessage || 'Payment received — refund required. Ticket ownership could not be transferred; the full payment is queued for refund.';
        setRefundRequiredMessage(message);
        showToast(message, 'error');
      } else if (payload.escrowStatus === 'TransferNeedsReview') {
        const message = payload.statusMessage || 'Payment received. Ticket transfer requires review; your funds remain protected in escrow.';
        setTransferReviewMessage(message);
        showToast(message, 'warning');
      } else {
        showToast('The 10-minute reservation expired before payment was received. The ticket is available again.', 'warning');
      }
    },
    [showToast]
  );

  // Realtime SignalR Connection to /hubs/payment
  usePaymentSignalR({
    listingId: holdData?.listingId,
    paymentReference: holdData?.paymentReference,
    enabled: isRealtimeActive,
    onPaymentSuccess: handlePaymentSuccess,
    onHoldExpired: handleHoldExpired,
  });

  // Lock background body scroll while modal is open
  useEffect(() => {
    if (isOpen) {
      const originalOverflow = document.body.style.overflow;
      document.body.style.overflow = 'hidden';
      return () => {
        document.body.style.overflow = originalOverflow;
      };
    }
    return undefined;
  }, [isOpen]);

  // Sync user profile data when auth changes
  useEffect(() => {
    if (user) {
      if (user.fullName && !fullName) setFullName(user.fullName);
      if (user.email && !email) setEmail(user.email);
      if (user.phoneNumber && !phone) setPhone(user.phoneNumber);
    }
  }, [user, fullName, email, phone]);

  // Reset modal state on open/close
  useEffect(() => {
    if (isOpen) {
      setHoldData(null);
      setHoldError(null);
      setRefundRequiredMessage(null);
      setTransferReviewMessage(null);
      setPollStopped(false);
      setIsVerifyingManual(false);
      paidHandledRef.current = false;
    }
  }, [isOpen, listing?.listingId]);

  // Keyboard shortcut: Escape to close
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && isOpen) {
        handleCancelAndClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, holdData, countdown.isExpired]);

  if (!isOpen || !listing) return null;

  // An individual-sale bundle can contain a buyer-selected subset. That explicit
  // selection takes precedence over the full bundle in every checkout calculation.
  const explicitlySelectedListings = selectedListingIds.length > 0
    ? selectedListingIds
        .map((id) => allListings.find((item) => item.listingId === id))
        .filter((item): item is MarketplaceListingDto => Boolean(item))
    : [];
  const matchedBundleListings: MarketplaceListingDto[] = (!isIndividualPurchase && allListings && listing.bundleId)
    ? allListings.filter(
        (l) =>
          l.bundleId === listing.bundleId &&
          (listing.isBundleAllOrNothing === false ? (l.listingStatus || '').toLowerCase() === 'verified' : true)
      )
    : [];

  const effectiveBundleListings: MarketplaceListingDto[] =
    explicitlySelectedListings.length > 0
      ? explicitlySelectedListings
      : matchedBundleListings.length > 1 ? matchedBundleListings : [listing];

  const isBundle =
    effectiveBundleListings.length > 1 ||
    (!isIndividualPurchase &&
      (Boolean(listing.bundleTotalTickets && listing.bundleTotalTickets >= 2) || Boolean(listing.bundleId)));

  const bundleCount = isBundle
    ? (explicitlySelectedListings.length > 0
        ? explicitlySelectedListings.length
        : listing.bundleTotalTickets && listing.bundleTotalTickets >= 2
        ? listing.bundleTotalTickets
        : effectiveBundleListings.length)
    : 1;

  // TC-PAY-15: this buyer already holds these tickets and is coming back to pay. Holding again keeps
  // the amount and payment code and extends the hold once.
  const isResuming = Boolean(listing.isHeldByMe || effectiveBundleListings.some((l) => l.isHeldByMe));

  const isPartialIndividualSelection =
    isIndividualPurchase &&
    explicitlySelectedListings.length > 0 &&
    Boolean(listing.bundleTotalTickets && explicitlySelectedListings.length < listing.bundleTotalTickets);

  const isOwner = Boolean(
    user?.id && (
      listing.sellerId?.toLowerCase() === user.id.toLowerCase() ||
      effectiveBundleListings.some((b) => b.sellerId?.toLowerCase() === user.id.toLowerCase())
    )
  );

  // Calculate the total from the actual listings in the bundle (or one listing for an individual purchase).
  const baseTicketPrice = isBundle && effectiveBundleListings.length > 1
    ? effectiveBundleListings.reduce((sum, l) => sum + l.resalePrice, 0)
    : (isBundle && listing.bundleTotalTickets && listing.bundleTotalTickets >= 2)
      ? listing.resalePrice * listing.bundleTotalTickets
      : listing.resalePrice;

  // Dynamic Fee Calculation from System Resale Fee Config
  const estimatedBuyerFee = isBundle && effectiveBundleListings.length > 1
    ? effectiveBundleListings.reduce((sum, l) => sum + calcBuyerFee(l.resalePrice).buyerFee, 0)
    : (isBundle && listing.bundleTotalTickets && listing.bundleTotalTickets >= 2)
      ? calcBuyerFee(listing.resalePrice).buyerFee * listing.bundleTotalTickets
      : calcBuyerFee(baseTicketPrice).buyerFee;

  const isMinBuyerFeeApplied = isBundle && effectiveBundleListings.length > 1
    ? effectiveBundleListings.some((l) => calcBuyerFee(l.resalePrice).isMinimumApplied)
    : (isBundle && listing.bundleTotalTickets && listing.bundleTotalTickets >= 2)
      ? calcBuyerFee(listing.resalePrice).isMinimumApplied
      : calcBuyerFee(baseTicketPrice).isMinimumApplied;

  const totalBuyerPaidEstimated = baseTicketPrice + estimatedBuyerFee;

  // Dynamic QR Code URL directly from backend VietQR service or dynamic construct
  const displayQrUrl =
    holdData?.qrImageUrl ||
    (holdData && holdData.bankBin && holdData.accountNumber
      ? `https://img.vietqr.io/image/${holdData.bankBin}-${holdData.accountNumber}-compact2.png?amount=${holdData.totalBuyerPaid}&addInfo=${encodeURIComponent(holdData.paymentReference)}&accountName=${encodeURIComponent(holdData.accountName || '')}`
      : '');

  const handleCancelAndClose = async () => {
    if (holdData && !countdown.isExpired && !paidHandledRef.current && listing) {
      try {
        await resaleListingsApi.releaseHold(holdData.listingId);
        void queryClient.invalidateQueries({ queryKey: ['resale-listings'] });
        showToast('Hold released. Ticket is now unlocked on the marketplace.', 'info');
      } catch {
        // Silently ignore if already released or expired
      }
    }
    onClose();
  };

  // Step 1: Submit Form -> Create 10-Minute Hold & VietQR
  const handleHoldListing = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) {
      showToast('Please sign in to proceed with safe ticket purchase!', 'error');
      return;
    }
    if (isOwner) {
      showToast('You cannot purchase your own listing!', 'error');
      return;
    }
    if (!fullName || !email || !phone.trim()) {
      showToast('Please fill in all recipient details!', 'warning');
      return;
    }
    if (!/^(0|\+?84)[35789]\d{8}$|^\+?\d{9,15}$/.test(phone.trim())) {
      showToast('Please enter a valid recipient phone number.', 'warning');
      return;
    }

    try {
      setIsHolding(true);
      setHoldError(null);

      const response = await resaleListingsApi.holdListing(listing.listingId, {
        recipientName: fullName,
        recipientEmail: email,
        recipientPhone: phone.trim(),
        recipientIdCard: idCard || undefined,
        privateAccessToken: (listing as any).privateAccessToken || undefined,
        buyAsBundle: !isIndividualPurchase,
        selectedListingIds: effectiveBundleListings.map((l) => l.listingId),
      });

      const previousCount = holdData?.holdExtensionCount;
      setHoldData(response);
      void queryClient.invalidateQueries({ queryKey: ['resale-listings'] });
      // D2: an extension keeps the amount and payment code, and is limited.
      showToast(holdExtensionMessage(response, previousCount), 'success');
    } catch (err: any) {
      const msg = err?.message || 'Unable to hold ticket at this moment. Please try again later.';
      setHoldError(msg);
      showToast(msg, 'error');
    } finally {
      setIsHolding(false);
    }
  };

  // Step 2: "I Have Paid" Manual Verification Button
  const handleManualCheckPayment = async () => {
    if (countdown.isExpired) {
      showToast('Transaction session has expired. Please close this window and try again.', 'error');
      return;
    }

    if (!holdData) return;

    try {
      setIsVerifyingManual(true);
      const res = await resaleListingsApi.getPaymentStatus(holdData.listingId);
      if (res.escrowStatus === 'Locked' || res.listingStatus === 'Sold') {
        showToast('Payment confirmed! Escrow funds have been safely secured.', 'success');
        paidHandledRef.current = true;
        setPollStopped(true);
        onSuccess({
          orderId: holdData.paymentReference || `TS-${listing.listingId.substring(0, 8)}`,
          listing,
          escrowId: holdData.escrowId,
          paymentReference: holdData.paymentReference,
          totalBuyerPaid: holdData.totalBuyerPaid || listing.resalePrice,
          buyerName: fullName,
          buyerEmail: email,
        });
      } else if (res.refundRequired || res.escrowStatus === 'RefundQueued') {
        const message = res.statusMessage || 'Payment received — refund required. The full payment is queued for refund.';
        paidHandledRef.current = true;
        setPollStopped(true);
        setRefundRequiredMessage(message);
        showToast(message, 'error');
      } else if (res.escrowStatus === 'TransferNeedsReview') {
        const message = res.statusMessage || 'Payment received. Ticket transfer requires review; your funds remain protected in escrow.';
        paidHandledRef.current = true;
        setPollStopped(true);
        setTransferReviewMessage(message);
        showToast(message, 'warning');
      } else {
        showToast('Verifying VietQR transaction with banking network. Please wait a moment...', 'info');
      }
    } catch (err: any) {
      showToast(err?.message || 'Checking banking transaction records...', 'info');
    } finally {
      setIsVerifyingManual(false);
    }
  };

  return (
    <AnimatePresence>
      <div
        id="buy-ticket-modal-backdrop"
        role="dialog"
        aria-modal="true"
        aria-labelledby="checkout-modal-title"
        className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-5 md:p-6 overflow-y-auto"
        onClick={(e) => {
          if (e.target === e.currentTarget) {
            handleCancelAndClose();
          }
        }}
      >
        <motion.div
          id="buy-ticket-modal-content"
          initial={{ opacity: 0, y: 24, scale: 0.98 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: 24, scale: 0.98 }}
          transition={{ duration: 0.2, ease: 'easeOut' }}
          className="relative w-full sm:max-w-[840px] bg-[#121824] border-t sm:border border-[#28354D] rounded-t-3xl sm:rounded-2xl shadow-2xl shadow-black/80 overflow-hidden my-0 sm:my-auto text-zinc-100 flex flex-col max-h-[92vh] sm:max-h-[90vh]"
        >
          {/* Mobile pull-handle */}
          <div className="w-10 h-1 bg-white/20 rounded-full mx-auto mt-2.5 mb-1 sm:hidden shrink-0" />

          {/* 1. MINIMAL REFINED HEADER */}
          <div className="flex items-center justify-between px-4 sm:px-6 py-2 border-b border-[#28354D] bg-[#121824] shrink-0 h-11">
            <div />
            <button
              type="button"
              onClick={handleCancelAndClose}
              aria-label="Close modal"
              className="p-1 text-zinc-400 hover:text-white rounded-md hover:bg-white/10 transition-colors cursor-pointer focus:outline-none focus:ring-1 focus:ring-[#ff5722]/40"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* 2. SCROLLABLE MODAL BODY */}
          <div className="overflow-y-auto flex-1 min-h-0 custom-scrollbar">
            {/* Loading Skeleton during Hold Creation */}
            {isHolding ? (
              <div className="p-6">
                <CheckoutSkeleton />
              </div>
            ) : refundRequiredMessage ? (
              <div className="p-6">
                <PaymentStatusView
                  status="ERROR"
                  errorMessage={refundRequiredMessage}
                  onClose={handleCancelAndClose}
                />
              </div>
            ) : transferReviewMessage ? (
              <div className="p-6">
                <PaymentStatusView
                  status="ERROR"
                  errorMessage={transferReviewMessage}
                  onClose={handleCancelAndClose}
                />
              </div>
            ) : holdError && !holdData ? (
              /* Hold Error View */
              <div className="p-6">
                <PaymentStatusView
                  status="ERROR"
                  errorMessage={holdError}
                  onRetry={() => setHoldError(null)}
                  onClose={handleCancelAndClose}
                />
              </div>
            ) : !holdData ? (
              /* ================= STEP 1: ULTRA-COMPACT 2-COLUMN CHECKOUT ================= */
              <div className="grid grid-cols-1 lg:grid-cols-12 items-start">
                {/* LEFT COLUMN (~64%): Event Details & Recipient Form */}
                <div className="lg:col-span-7 p-6 space-y-4">
                  {/* Warning if listing is locked by another buyer */}
                  {isResuming && (
                    <div
                      id="checkout-resume-notice"
                      className="p-2.5 rounded-lg bg-sky-500/10 border border-sky-500/30 flex items-center gap-2 text-sky-200 text-xs font-medium"
                    >
                      <Info className="w-3.5 h-3.5 text-sky-300 shrink-0" />
                      <div>
                        You are already holding this ticket. Continue to see the same QR code: the amount and
                        payment code stay the same, and the hold is extended once if it has not been yet.
                      </div>
                    </div>
                  )}
                  {!isResuming && ((listing.listingStatus || '').toLowerCase() === 'transacting') && (
                    <div className="p-2.5 rounded-lg bg-amber-500/15 border border-amber-500/30 flex items-center gap-2 text-amber-200 text-xs font-medium">
                      <Lock className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                      <div>
                        This ticket is currently in an active checkout session by another buyer.
                      </div>
                    </div>
                  )}

                  {/* A. COMPACT EVENT DETAILS PANEL */}
                  <div className="p-4 rounded-xl bg-[#1A2335] border border-[#28354D] space-y-2">
                    <div className="flex items-center gap-2 flex-wrap justify-between">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-[11px] font-mono font-bold text-[#ff5722] px-2.5 py-0.5 rounded bg-[#ff5722]/15 border border-[#ff5722]/30 uppercase tracking-wide">
                          {listing.tierName || 'STANDARD'}
                        </span>
                        {isBundle && (
                          <span className="text-[11px] font-mono font-bold text-orange-300 px-2.5 py-0.5 rounded bg-[#ff5722]/15 border border-[#ff5722]/40 uppercase tracking-wide flex items-center gap-1.5 shadow-sm">
                            <Layers className="w-3.5 h-3.5 text-[#ff5722]" />
                            {isPartialIndividualSelection ? 'SELECTED' : 'COMBO'} · {bundleCount} {bundleCount > 1 ? 'TICKETS' : 'TICKET'}
                          </span>
                        )}
                        {!isBundle && (
                          <span className="text-xs font-mono text-zinc-400">
                            {listing.maskedTicketCode || 'AT*********88'}
                          </span>
                        )}
                      </div>
                      {(listing.seatZone || listing.tierName) && (
                        <SeatAdjacencyBadge
                          seats={listing.seatZone || listing.tierName}
                          variant="glow"
                          size="xs"
                          showSubtext={true}
                        />
                      )}
                    </div>

                    <h3 className="text-lg sm:text-[20px] font-bold text-white tracking-tight leading-snug pt-0.5">
                      {listing.eventName}
                    </h3>

                    <p className="text-xs sm:text-sm text-zinc-400">
                      {listing.eventVenue || 'Official Venue'}
                    </p>
                  </div>

                  {/* FE-5.2.6: Compact Bundle Combo Header with Info Tooltip & Itemized Tickets */}
                  {isBundle && (
                    <div className="p-3.5 rounded-xl bg-[#141A28] border border-[#ff5722]/30 space-y-2.5 shadow-sm">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <Layers className="w-4 h-4 text-[#ff5722] shrink-0" />
                          <span className="text-xs sm:text-sm font-extrabold text-white tracking-wide uppercase truncate">
                            {isPartialIndividualSelection ? 'Selected Tickets' : 'Combo Package'} · {bundleCount} Tickets
                          </span>

                          {/* Info (i) icon with interactive hover tooltip */}
                          <div className="relative group/info inline-flex items-center shrink-0">
                            <button
                              type="button"
                              className="text-zinc-400 hover:text-orange-300 transition-colors p-0.5 rounded cursor-pointer"
                              aria-label="Combo details"
                            >
                              <Info className="w-3.5 h-3.5" />
                            </button>
                            <div className="absolute left-1/2 -translate-x-1/2 bottom-full mb-1.5 hidden group-hover/info:block z-50 w-64 p-2.5 bg-[#0B0F17] border border-white/15 rounded-xl shadow-xl text-[11px] text-zinc-200 leading-relaxed pointer-events-none backdrop-blur-md">
                              <span className="font-semibold text-[#ff8a65] block mb-0.5">
                                {isPartialIndividualSelection ? 'Individual Ticket Selection' : 'All-or-Nothing Combo'}
                              </span>
                              {isPartialIndividualSelection
                                ? `Only the ${bundleCount} ticket${bundleCount > 1 ? 's' : ''} you selected will be reserved and paid in this transaction.`
                                : `All ${bundleCount} tickets in this package are reserved simultaneously and paid via 1 single VietQR transaction.`}
                              <div className="absolute left-1/2 -translate-x-1/2 -bottom-1 w-2 h-2 bg-[#0B0F17] border-r border-b border-white/15 rotate-45" />
                            </div>
                          </div>
                        </div>
                        {effectiveBundleListings.length > 2 && (
                          <span className="text-[10px] font-mono text-zinc-400 font-medium shrink-0">
                            Scroll to view all ({effectiveBundleListings.length})
                          </span>
                        )}
                      </div>

                      {effectiveBundleListings.length > 0 && (
                        <div className="max-h-[148px] overflow-y-auto pr-1 [&::-webkit-scrollbar]:w-1.5 [&::-webkit-scrollbar-track]:bg-black/40 [&::-webkit-scrollbar-thumb]:bg-[#ff5722]/60 [&::-webkit-scrollbar-thumb]:rounded-full hover:[&::-webkit-scrollbar-thumb]:bg-[#ff5722] [scrollbar-width:thin] [scrollbar-color:rgba(255,87,34,0.6)_rgba(0,0,0,0.4)]">
                          <div className="space-y-2 pt-0.5">
                            {effectiveBundleListings.map((bl, idx) => (
                              <div
                                key={bl.listingId || idx}
                                className="px-3.5 py-2.5 rounded-xl bg-[#090C12] border border-white/10 flex items-center justify-between gap-3 text-xs shadow-sm hover:border-[#ff5722]/40 transition-colors"
                              >
                                <div className="flex items-center gap-2.5 min-w-0 flex-1">
                                  <span
                                    className="max-w-[112px] truncate font-mono text-[11px] font-extrabold text-[#ff5722] bg-[#ff5722]/15 px-2 py-0.5 rounded-md border border-[#ff5722]/30 shrink-0"
                                    title={bl.maskedTicketCode || `Ticket #${idx + 1}`}
                                  >
                                    {compactMaskedTicketCode(bl.maskedTicketCode, `Ticket #${idx + 1}`)}
                                  </span>
                                  <span className="min-w-0 flex-1 text-[12px] font-bold text-white leading-tight line-clamp-2">
                                    {bl.seatZone || bl.tierName || `Seat #${idx + 1}`}
                                  </span>
                                </div>
                                <span className="text-[10px] font-mono font-extrabold text-amber-300 bg-amber-400/10 px-2 py-0.5 rounded-full border border-amber-400/20 shrink-0">
                                  Ticket #{idx + 1}
                                </span>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  )}

                  {/* Owner Self-Purchase Warning Banner */}
                  {isOwner && (
                    <div className="p-3.5 rounded-xl bg-amber-500/10 border border-amber-500/30 flex items-start gap-2.5 text-amber-300 text-xs shadow-inner">
                      <AlertCircle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                      <div>
                        <div className="font-bold text-amber-200">
                          You are the seller of this {isBundle ? 'ticket package' : 'ticket'}
                        </div>
                        <div className="text-[11px] text-amber-300/80 mt-0.5 leading-relaxed">
                          TicketShield policy does not allow purchasing your own tickets. Please sign in with a different buyer account to test checkout.
                        </div>
                      </div>
                    </div>
                  )}

                  {/* B. RECIPIENT INFORMATION FORM */}
                  <form id="buyer-info-form" onSubmit={handleHoldListing} className="space-y-3 pt-1">
                    <div className="text-xs font-semibold text-zinc-300 uppercase tracking-wider">
                      Recipient information
                    </div>

                    {/* Recipient name */}
                    <div>
                      <label className="text-xs font-medium text-zinc-300 block mb-1">
                        Full Name <span className="text-red-400">*</span>
                      </label>
                      <input
                        type="text"
                        required
                        value={fullName}
                        onChange={(e) => setFullName(e.target.value)}
                        placeholder="John Doe"
                        className="w-full h-10 px-3 rounded-lg bg-[#1A2335] border border-[#28354D] text-sm text-white placeholder-zinc-500 focus:outline-none focus:border-[#ff5722] focus:ring-1 focus:ring-[#ff5722]/30 transition-all"
                      />
                    </div>

                    {/* Delivery Email */}
                    <div>
                      <label className="text-xs font-medium text-zinc-300 block mb-1">
                        Email Address <span className="text-red-400">*</span>
                      </label>
                      <input
                        type="email"
                        required
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder="email@example.com"
                        className="w-full h-10 px-3 rounded-lg bg-[#1A2335] border border-[#28354D] text-sm text-white placeholder-zinc-500 focus:outline-none focus:border-[#ff5722] focus:ring-1 focus:ring-[#ff5722]/30 transition-all"
                      />
                    </div>

                    {/* Recipient Phone Number */}
                    <div>
                      <label className="text-xs font-medium text-zinc-300 block mb-1">
                        Phone Number <span className="text-red-400">*</span>
                      </label>
                      <input
                        type="tel"
                        required
                        value={phone}
                        onChange={(e) => setPhone(e.target.value)}
                        placeholder="0901234567"
                        className="w-full h-10 px-3 rounded-lg bg-[#1A2335] border border-[#28354D] text-sm text-white placeholder-zinc-500 focus:outline-none focus:border-[#ff5722] focus:ring-1 focus:ring-[#ff5722]/30 transition-all"
                      />
                    </div>

                    {/* Row 3: Optional National ID */}
                    {showIdCardInput || idCard ? (
                      <div className="space-y-1">
                        <div className="flex items-center justify-between">
                          <label className="text-xs font-medium text-zinc-300">
                            National ID / Passport (Optional)
                          </label>
                          {!idCard && (
                            <button
                              type="button"
                              onClick={() => setShowIdCardInput(false)}
                              className="text-[11px] text-zinc-400 hover:text-white transition-colors cursor-pointer"
                            >
                              Collapse
                            </button>
                          )}
                        </div>
                        <input
                          type="text"
                          value={idCard}
                          onChange={(e) => setIdCard(e.target.value)}
                          placeholder="ID / Passport for venue check-in"
                          className="w-full h-10 px-3 rounded-lg bg-[#1A2335] border border-[#28354D] text-sm text-white placeholder-zinc-500 focus:outline-none focus:border-[#ff5722] focus:ring-1 focus:ring-[#ff5722]/30 transition-all"
                        />
                      </div>
                    ) : (
                      <div className="pt-0.5">
                        <button
                          type="button"
                          onClick={() => setShowIdCardInput(true)}
                          className="text-xs text-[#ff5722] hover:text-[#f4511e] font-medium inline-flex items-center gap-1 transition-colors cursor-pointer py-0.5"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          <span>Add National ID / Passport (Optional)</span>
                        </button>
                      </div>
                    )}

                    </form>
                  </div>

                {/* RIGHT COLUMN (~36%): COMPACT ORDER SUMMARY */}
                <div className="lg:col-span-5 bg-[#0C101A] lg:border-l border-[#28354D] p-6 space-y-4 h-full">
                  <h4 className="text-xs font-semibold text-zinc-400 uppercase tracking-wider">
                    Order summary
                  </h4>

                  {/* Price Breakdown */}
                  <div className="space-y-2.5 text-sm">
                    <div className="flex justify-between items-center text-zinc-400">
                      <span>{isBundle ? `Ticket Price (${bundleCount} ${bundleCount > 1 ? 'tickets' : 'ticket'})` : 'Ticket Price'}</span>
                      <span className="font-semibold text-white font-mono tabular-nums">
                        {formatVND(baseTicketPrice)}
                      </span>
                    </div>

                    <div className="flex justify-between items-center text-zinc-400">
                      <span className="flex items-center gap-1">
                        <span>Service Fee</span>
                        <span className="text-xs text-amber-400 font-mono">
                          {isMinBuyerFeeApplied ? `(Min Fee)` : `(${buyerFeePercent}%)`}
                        </span>
                      </span>
                      <span className="font-medium text-amber-400 font-mono tabular-nums">
                        + {formatVND(estimatedBuyerFee)}
                      </span>
                    </div>
                  </div>

                  <div className="pt-3.5 border-t border-[#28354D] space-y-1">
                    <div className="text-xs text-zinc-400 font-medium uppercase tracking-wider">
                      Total to Pay
                    </div>
                    <div className="text-2xl sm:text-[26px] font-extrabold text-[#ff5722] font-mono tracking-tight tabular-nums">
                      {formatVND(totalBuyerPaidEstimated)}
                    </div>
                  </div>
                </div>
              </div>
            ) : (
              /* ================= STEP 2: ACTIVE 10-MIN COUNTDOWN & VIETQR CHECKOUT ================= */
              <div className="p-6 space-y-5 bg-[#121824]">
                {/* 1. Payment Countdown Bar */}
                <PaymentCountdownBar
                  formattedTime={countdown.formattedTime}
                  progressPercentage={countdown.progressPercentage}
                  isUrgent={countdown.isUrgent}
                  isExpired={countdown.isExpired}
                  statusColor={countdown.statusColor}
                />

                {/* 2. Expired Notice Banner if expired */}
                {countdown.isExpired && (
                  <div className="p-3 rounded-xl bg-red-500/15 border border-red-500/30 flex items-center gap-2 text-red-200 text-xs">
                    <AlertTriangle className="w-4 h-4 text-red-400 shrink-0" />
                    <div className="flex-1">
                      <div className="font-semibold text-red-300">Escrow hold session expired (10 minutes)</div>
                      <div className="text-zinc-400 text-xs mt-0.5">
                        This ticket has been released back to the marketplace. Please close this window or initiate a new checkout session.
                      </div>
                    </div>
                  </div>
                )}

                {/* 3. Main 2-Column Responsive Layout for Step 2 */}
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
                  {/* Left Column (6/12): VietQR Panel */}
                  <VietQrPanel
                    qrImageUrl={displayQrUrl}
                    quickLinkUrl={holdData.quickLinkUrl}
                    isExpired={countdown.isExpired}
                    amount={holdData.totalBuyerPaid}
                    className="lg:col-span-6 h-full"
                  />

                  {/* Right Column (6/12): Bank Account & Exact Transfer Reference */}
                  <div className="lg:col-span-6 h-full flex flex-col justify-between">
                    <BankTransferDetails
                      bankBin={holdData.bankBin}
                      bankName={holdData.bankBin ? `Bank BIN ${holdData.bankBin}` : 'Bank information unavailable'}
                      accountNumber={holdData.accountNumber}
                      accountName={holdData.accountName}
                      amount={holdData.totalBuyerPaid}
                      paymentReference={holdData.paymentReference}
                    />
                  </div>
                </div>

                {/* 4. Verified Fee & Transaction Snapshot from Escrow Backend */}
                <div className="p-4 rounded-xl bg-[#0C101A] border border-[#28354D] space-y-3">
                  <div className="flex items-center justify-between text-xs">
                    <div className="flex items-center gap-1.5 font-bold text-zinc-300 uppercase tracking-wider text-[11px]">
                      <span>Payment Breakdown</span>
                    </div>
                    <span className="text-[10px] text-emerald-400 bg-emerald-500/10 px-2.5 py-0.5 rounded-full border border-emerald-500/20 font-mono font-semibold">
                      LOCKED RATE
                    </span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs font-mono">
                    <div className="p-2.5 rounded-lg bg-white/[0.02] border border-white/5">
                      <div className="text-zinc-500 text-[10px] uppercase">Ticket Subtotal</div>
                      <div className="text-white font-bold text-sm mt-0.5 tabular-nums">
                        {formatVND(holdData.resalePrice || baseTicketPrice)}
                      </div>
                    </div>
                    <div className="p-2.5 rounded-lg bg-amber-500/[0.05] border border-amber-500/20">
                      <div className="text-amber-400/80 text-[10px] uppercase">Buyer Protection Fee</div>
                      <div className="text-amber-300 font-bold text-sm mt-0.5 tabular-nums">
                        +{formatVND(holdData.buyerFee)}
                      </div>
                    </div>
                    <div className="p-2.5 rounded-lg bg-[#ff5722]/10 border border-[#ff5722]/30">
                      <div className="text-[#ff8a65] text-[10px] uppercase font-bold">Total Amount (QR)</div>
                      <div className="text-[#ff5722] font-extrabold text-sm mt-0.5 tabular-nums">
                        {formatVND(holdData.totalBuyerPaid)}
                      </div>
                    </div>
                  </div>

                  {holdData.bundleItems && holdData.bundleItems.length > 1 && (
                    <div className="pt-2 border-t border-white/5 space-y-1 text-[11px] font-mono text-zinc-400">
                      <div className="text-[10px] text-zinc-500 uppercase font-semibold">
                        Itemized tickets in bundle ({holdData.bundleItems.length}):
                      </div>
                      {holdData.bundleItems.map((item, idx) => (
                        <div key={item.listingId} className="flex justify-between items-center text-zinc-300">
                          <span>Ticket #{idx + 1}: {formatVND(item.resalePrice)}</span>
                          <span className="text-amber-400/80">+ Fee: {formatVND(item.buyerFee)}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* 3. COMPACT MODAL FOOTER */}
          <div className="px-6 py-3.5 border-t border-[#28354D] bg-[#0C101A] flex items-center justify-end gap-3 shrink-0 h-16">
            <button
              type="button"
              onClick={handleCancelAndClose}
              className="h-11 px-5 rounded-lg bg-transparent hover:bg-white/10 border border-[#28354D] text-sm font-medium text-zinc-300 hover:text-white transition-colors cursor-pointer text-center"
            >
              Cancel
            </button>

            {holdData ? (
              <button
                type="button"
                onClick={handleManualCheckPayment}
                disabled={countdown.isExpired || isVerifyingManual}
                className="h-11 px-6 bg-[#ff5722] hover:bg-[#f4511e] active:scale-[0.98] disabled:opacity-40 text-white font-extrabold text-xs sm:text-sm uppercase tracking-wider rounded-lg shadow-[0_4px_14px_rgba(255,87,34,0.35)] transition-all flex items-center justify-center gap-2 cursor-pointer whitespace-nowrap"
              >
                {isVerifyingManual ? (
                  <>
                    <RotateCw className="w-4 h-4 animate-spin text-white shrink-0" />
                    <span>Checking...</span>
                  </>
                ) : (
                  <>
                    <Check className="w-4 h-4 stroke-[3] shrink-0" />
                    <span>I HAVE TRANSFERRED</span>
                  </>
                )}
              </button>
            ) : (
              <button
                type="submit"
                form="buyer-info-form"
                disabled={isHolding || isOwner || (!isResuming && (listing.listingStatus || '').toLowerCase() === 'transacting')}
                className="h-11 px-6 bg-[#ff5722] hover:bg-[#f4511e] active:scale-[0.98] disabled:opacity-50 disabled:cursor-not-allowed text-white font-extrabold text-xs sm:text-sm uppercase tracking-wider rounded-lg shadow-[0_4px_14px_rgba(255,87,34,0.35)] transition-all flex items-center justify-center gap-2 cursor-pointer whitespace-nowrap"
              >
                <span>{isOwner ? 'YOUR TICKET (LOCKED)' : isResuming ? 'Continue payment' : 'Reserve & Pay'}</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            )}
          </div>
        </motion.div>
      </div>
    </AnimatePresence>
  );
};
