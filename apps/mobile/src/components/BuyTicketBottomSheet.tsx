import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Image,
  KeyboardAvoidingView,
  Linking,
  Modal,
  Platform,
  ScrollView,
  TouchableOpacity,
  View,
} from 'react-native';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Clipboard from 'expo-clipboard';
import {
  AlertTriangle,
  ArrowRight,
  ChevronLeft,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  CreditCard,
  ExternalLink,
  Mail,
  Plus,
  ShieldCheck,
  User,
  X,
  Layers,
} from 'lucide-react-native';
import type {
  ResaleListingDetailDto,
  HoldListingForPurchaseResponse,
  ResaleFeeConfigDto,
} from '@ticketshield/types';
import { resaleListingsApi } from '@ticketshield/api-client';
import { holdExtensionMessage } from '@ticketshield/validation';
import { Text } from './AppText';
import { EventPoster } from './EventPoster';
import { FintechButton } from './FintechButton';
import { FintechInput } from './FintechInput';
import { useAuthStore } from '../stores/authStore';
import {
  fetchFeePolicyDeduped,
  getCachedFeePolicy,
  prefetchUserPortfolio,
} from '../lib/mobileDataCache';
import { joinListingGroups, subscribeRealtime } from '../lib/realtime';
import { theme } from '../theme';
import {
  formatCountdown,
  formatEventDateTime,
  formatPrice,
  initialsOf,
} from '../utils/format';
import { styles } from './BuyTicketBottomSheet.styles';

export interface BuyTicketBottomSheetProps {
  visible: boolean;
  listing: ResaleListingDetailDto | null;
  bundleItems?: ResaleListingDetailDto[];
  onClose: () => void;
  onSuccess?: (orderData?: any) => void;
}

// Mirrors .NET Math.Round(decimal, 0): midpoint values round to the nearest
// even integer. The hold response remains the authoritative payment amount.
const roundToEven = (value: number): number => {
  const lower = Math.floor(value);
  const fraction = value - lower;
  if (Math.abs(fraction - 0.5) < 1e-9) return lower % 2 === 0 ? lower : lower + 1;
  return Math.round(value);
};

export const BuyTicketBottomSheet: React.FC<BuyTicketBottomSheetProps> = ({
  visible,
  listing,
  bundleItems,
  onClose,
  onSuccess,
}) => {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const user = useAuthStore((state) => state.user);

  // Recipient form state
  const [recipientName, setRecipientName] = useState(user?.fullName || '');
  const [recipientEmail, setRecipientEmail] = useState(user?.email || '');
  const [recipientIdCard, setRecipientIdCard] = useState('');
  const [showIdCard, setShowIdCard] = useState(false);
  const [checkoutStep, setCheckoutStep] = useState<'REVIEW' | 'RECIPIENT'>('REVIEW');
  const [formErrors, setFormErrors] = useState<{
    name?: string;
    email?: string;
  }>({});

  // Hold transaction state
  const [isHolding, setIsHolding] = useState(false);
  const [holdData, setHoldData] = useState<HoldListingForPurchaseResponse | null>(null);
  // D2: shown above the QR when the hold was extended (same amount and payment code).
  const [holdNotice, setHoldNotice] = useState<string | null>(null);
  const [holdError, setHoldError] = useState<string | null>(null);
  const [feeConfig, setFeeConfig] = useState<ResaleFeeConfigDto | null>(() => getCachedFeePolicy());
  const [isLoadingFeeConfig, setIsLoadingFeeConfig] = useState(false);
  const [feeConfigError, setFeeConfigError] = useState<string | null>(null);

  // 5-minute countdown timer state
  const [secondsLeft, setSecondsLeft] = useState<number>(0);
  const [initialDuration, setInitialDuration] = useState<number>(0);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  // Verification & status state (FE-MOB-9.3.4 ready)
  const [isCheckingTransfer, setIsCheckingTransfer] = useState(false);
  const [purchaseSuccess, setPurchaseSuccess] = useState(false);
  const [copiedField, setCopiedField] = useState<string | null>(null);

  // Synchronize user profile when logged in
  useEffect(() => {
    if (user) {
      if (!recipientName && user.fullName) setRecipientName(user.fullName);
      if (!recipientEmail && user.email) setRecipientEmail(user.email);
    }
  }, [user]);

  // Reset all state when modal opens or closes
  useEffect(() => {
    if (visible && listing) {
      setHoldData(null);
      setHoldError(null);
      setPurchaseSuccess(false);
      setCopiedField(null);
      setFormErrors({});
      setCheckoutStep('REVIEW');
      if (user) {
        setRecipientName(user.fullName || '');
        setRecipientEmail(user.email || '');
      }
    } else {
      if (timerRef.current) {
        clearInterval(timerRef.current);
        timerRef.current = null;
      }
      setHoldData(null);
      setSecondsLeft(0);
    }
  }, [visible, listing, user]);

  // Preview the same dynamic fee policy used by the hold endpoint. The QR
  // payment amount remains authoritative because it comes from the backend.
  useEffect(() => {
    if (!visible || !listing) return;

    let isActive = true;
    const cached = getCachedFeePolicy();
    if (cached) {
      setFeeConfig(cached);
      setIsLoadingFeeConfig(false);
    } else {
      setIsLoadingFeeConfig(true);
    }
    setFeeConfigError(null);

    fetchFeePolicyDeduped()
      .then((config) => {
        if (isActive) setFeeConfig(config);
      })
      .catch(() => {
        if (isActive && !cached) {
          setFeeConfig(null);
          setFeeConfigError('Unable to load the current payment fee. Please try again.');
        }
      })
      .finally(() => {
        if (isActive) setIsLoadingFeeConfig(false);
      });

    return () => {
      isActive = false;
    };
  }, [visible, listing]);

  // Setup 5-minute countdown timer when holdData is established
  useEffect(() => {
    if (!holdData) {
      if (timerRef.current) {
        clearInterval(timerRef.current);
        timerRef.current = null;
      }
      return;
    }

    const duration = Math.max(0, holdData.holdDurationSeconds);
    setInitialDuration(duration);

    const unlockTime = holdData.unlockAt
      ? new Date(holdData.unlockAt).getTime()
      : Date.now() + duration * 1000;
    const serverNow = holdData.serverNow ? new Date(holdData.serverNow).getTime() : NaN;
    const clockOffset = Number.isNaN(serverNow) ? 0 : serverNow - Date.now();

    const tick = () => {
      const now = Date.now() + clockOffset;
      const remaining = Math.max(0, Math.floor((unlockTime - now) / 1000));
      setSecondsLeft(remaining);
      if (remaining <= 0 && timerRef.current) {
        clearInterval(timerRef.current);
        timerRef.current = null;
      }
    };

    tick();
    timerRef.current = setInterval(tick, 1000);

    return () => {
      if (timerRef.current) {
        clearInterval(timerRef.current);
        timerRef.current = null;
      }
    };
  }, [holdData]);

  const isHoldActive = secondsLeft > 0;

  // Instant realtime payment confirmation via shared SignalR + 3-second polling fallback (FE-MOB-9.3.4)
  useEffect(() => {
    if (!visible || !holdData || purchaseSuccess || !isHoldActive) return;

    let isActive = true;
    const completePayment = () => {
      if (!isActive) return;
      isActive = false;
      clearInterval(pollInterval);
      setPurchaseSuccess(true);
      prefetchUserPortfolio();
      onSuccess?.({
        orderId: holdData.paymentReference || `TS-${listing?.listingId?.substring(0, 8)}`,
        listing,
        escrowId: holdData.escrowId,
        paymentReference: holdData.paymentReference,
        totalBuyerPaid: holdData.totalBuyerPaid,
        recipientName,
        recipientEmail,
      });
    };

    joinListingGroups([holdData.listingId]);
    const matchesHold = (payload?: any) => {
      if (!payload) return true;
      const pListing = String(payload.listingId || '').trim().toLowerCase();
      const pEscrow = String(payload.escrowId || '').trim().toLowerCase();
      const pRef = String(payload.paymentReference || '').trim().toUpperCase();
      return (
        (pListing && pListing === holdData.listingId.trim().toLowerCase()) ||
        (pEscrow && holdData.escrowId && pEscrow === holdData.escrowId.trim().toLowerCase()) ||
        (pRef && holdData.paymentReference && pRef === holdData.paymentReference.trim().toUpperCase())
      );
    };
    const onRealtimePaid = (payload?: any) => {
      if (matchesHold(payload)) completePayment();
    };
    const unsubApproved = subscribeRealtime('PaymentApproved', onRealtimePaid);
    const unsubSettled = subscribeRealtime('OrderSettled', onRealtimePaid);

    const pollInterval = setInterval(async () => {
      if (!isActive) return;
      try {
        const status = await resaleListingsApi.getPaymentStatus(holdData.listingId);
        const escrowStatus = status?.escrowStatus?.toLowerCase();
        const listingStatus = status?.listingStatus?.toLowerCase();
        // `Transacting` only means that BE has reserved the listing. It is not
        // a bank-confirmed payment and must never unlock a ticket in the app.
        const hasFunds =
          escrowStatus === 'funded' ||
          escrowStatus === 'releasing' ||
          escrowStatus === 'released' ||
          listingStatus === 'sold';

        if (hasFunds && isActive) {
          completePayment();
        }
      } catch (err: any) {
        // Development data can be reset while this sheet remains open. A
        // missing listing is a closed/stale checkout session, not a retryable
        // payment failure; stop polling so it does not keep producing 404s.
        if (err?.status === 404) {
          isActive = false;
          clearInterval(pollInterval);
          setSecondsLeft(0);
          setHoldError('This checkout session is no longer available. Please start a new purchase.');
        }
      }
    }, 3000);

    return () => {
      isActive = false;
      unsubApproved();
      unsubSettled();
      clearInterval(pollInterval);
    };
  }, [visible, holdData, purchaseSuccess, isHoldActive, listing, recipientName, recipientEmail, onSuccess]);

  const effectiveBundleItems = useMemo(
    () => (bundleItems && bundleItems.length > 0 ? bundleItems : listing ? [listing] : []),
    [bundleItems, listing]
  );

  // `bundleTotalTickets` is the original bundle size. After a sell-separately
  // purchase it can still be 3 while only one listing remains for sale, so the
  // checkout UI must derive its shape from the listings currently returned.
  const isBundle = effectiveBundleItems.length > 1;

  const isRetailAllowed = isBundle && listing?.isBundleAllOrNothing === false;

  const isResuming = Boolean(
    listing?.isHeldByMe || effectiveBundleItems.some((b) => Boolean(b.isHeldByMe))
  );

  const isHeldByOther = useCallback(
    (item: ResaleListingDetailDto) =>
      (item.listingStatus || '').toLowerCase() === 'transacting' && !item.isHeldByMe,
    []
  );

  const bundleCount = effectiveBundleItems.length;

  // Selection state for individual retail sale tickets when seller allows "Separately"
  const [selectedIds, setSelectedIds] = useState<string[]>([]);

  useEffect(() => {
    if (visible && listing) {
      if (isRetailAllowed) {
        // For flexible bundles: prefer items already held by this buyer, otherwise the first available ticket.
        const myHeld = effectiveBundleItems.filter((b) => Boolean(b.isHeldByMe));
        if (myHeld.length > 0) {
          setSelectedIds(myHeld.map((b) => b.listingId));
        } else if (!isHeldByOther(listing)) {
          setSelectedIds([listing.listingId]);
        } else {
          const firstAvailable = effectiveBundleItems.find((b) => !isHeldByOther(b));
          setSelectedIds(firstAvailable ? [firstAvailable.listingId] : []);
        }
      } else if (effectiveBundleItems.length > 0) {
        setSelectedIds(effectiveBundleItems.map((b) => b.listingId));
      } else {
        setSelectedIds([listing.listingId]);
      }
    }
  }, [visible, listing, effectiveBundleItems, isRetailAllowed, isHeldByOther]);

  const handleToggleTicket = (ticketId: string) => {
    if (!isRetailAllowed) return;
    const target = effectiveBundleItems.find((b) => b.listingId === ticketId);
    if (target && isHeldByOther(target)) return;
    setSelectedIds((prev) =>
      prev.includes(ticketId)
        ? prev.filter((id) => id !== ticketId)
        : [...prev, ticketId]
    );
  };

  const activeSelectedTickets = useMemo(() => {
    if (!isRetailAllowed) return effectiveBundleItems;
    return effectiveBundleItems.filter((b) => selectedIds.includes(b.listingId));
  }, [isRetailAllowed, effectiveBundleItems, selectedIds]);

  const currentSelectedCount = activeSelectedTickets.length;
  const isBuyingAsBundle = activeSelectedTickets.length > 1;

  const activeResalePrice = useMemo(() => {
    return activeSelectedTickets.reduce((sum, b) => sum + (b.resalePrice || 0), 0);
  }, [activeSelectedTickets]);

  const activeOriginalPrice = useMemo(() => {
    return activeSelectedTickets.reduce((sum, b) => sum + (b.originalPrice || 0), 0);
  }, [activeSelectedTickets]);

  const hasDiscount = activeOriginalPrice > activeResalePrice;
  const calculatedDiscountPercent = hasDiscount
    ? Math.round(((activeOriginalPrice - activeResalePrice) / activeOriginalPrice) * 100)
    : 0;
  const discountPercentage = calculatedDiscountPercent;

  // Mirrors DynamicResaleFeeCalculator on the backend for the review screen.
  const feePreview = useMemo(() => {
    if (!listing || !feeConfig || activeSelectedTickets.length === 0) return null;

    let buyerFee = 0;
    let isMinimumApplied = false;

    for (const item of activeSelectedTickets) {
      const itemFee = item.resalePrice * feeConfig.buyerFeePercentage;
      const finalItemFee = Math.max(itemFee, feeConfig.minimumBuyerFee);
      if (feeConfig.minimumBuyerFee > 0 && itemFee < feeConfig.minimumBuyerFee) {
        isMinimumApplied = true;
      }
      buyerFee += roundToEven(finalItemFee);
    }

    return {
      buyerFee,
      totalBuyerPaid: roundToEven(activeResalePrice + buyerFee),
      isMinimumApplied,
      percentageLabel: `${Number((feeConfig.buyerFeePercentage * 100).toFixed(2))}%`,
    };
  }, [listing, feeConfig, activeSelectedTickets, activeResalePrice]);

  const isOwner = Boolean(
    user?.id &&
      listing &&
      (listing.sellerId?.toLowerCase() === user.id.toLowerCase() ||
        (listing as any).userId?.toLowerCase() === user.id.toLowerCase() ||
        effectiveBundleItems.some(
          (b) =>
            b.sellerId?.toLowerCase() === user.id.toLowerCase() ||
            (b as any).userId?.toLowerCase() === user.id.toLowerCase()
        ))
  );

  // Validate form fields
  const validateForm = (): boolean => {
    const errors: typeof formErrors = {};

    if (!recipientName.trim()) {
      errors.name = 'Please enter recipient full name';
    } else if (recipientName.trim().length < 2) {
      errors.name = 'Full name must be at least 2 characters';
    }

    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!recipientEmail.trim()) {
      errors.email = 'Please enter recipient email';
    } else if (!emailRegex.test(recipientEmail.trim())) {
      errors.email = 'Invalid email address (e.g. name@domain.com)';
    }

    setFormErrors(errors);
    return Object.keys(errors).length === 0;
  };

  // Step 1: Submit recipient info and trigger 5-minute hold
  const handleHoldListing = async () => {
    if (!listing) return;

    if (activeSelectedTickets.length === 0) {
      setHoldError('Please select at least 1 ticket to proceed.');
      return;
    }

    if (isOwner) {
      setHoldError('You cannot purchase your own resale listing.');
      return;
    }

    if (!validateForm()) return;

    setIsHolding(true);
    setHoldError(null);

    try {
      const targetListingId = isBuyingAsBundle
        ? listing.listingId
        : (activeSelectedTickets[0]?.listingId || listing.listingId);

      const response = await resaleListingsApi.holdListing(targetListingId, {
        recipientName: recipientName.trim(),
        recipientEmail: recipientEmail.trim(),
        recipientIdCard: recipientIdCard.trim() || undefined,
        buyAsBundle: isBuyingAsBundle ? true : false,
        selectedListingIds: activeSelectedTickets.map((ticket) => ticket.listingId),
      });

      const shouldShowHoldNotice =
        response.isRenewal === true ||
        response.holdExtended === true ||
        (response.holdExtensionCount ?? 0) > 0;
      setHoldNotice(
        shouldShowHoldNotice ? holdExtensionMessage(response, holdData?.holdExtensionCount) : null
      );
      setHoldData(response);
    } catch (err) {
      const message =
        err instanceof Error
          ? err.message
          : 'This ticket is currently held or in transaction. Please try again shortly.';
      setHoldError(message);
    } finally {
      setIsHolding(false);
    }
  };

  // Copy helper with visual feedback
  const copyToClipboard = async (text: string, fieldKey: string) => {
    await Clipboard.setStringAsync(text);
    setCopiedField(fieldKey);
    setTimeout(() => {
      setCopiedField(null);
    }, 2000);
  };

  // Step 2: Payment verification (FE-MOB-9.3.4)
  const handleConfirmTransfer = async () => {
    if (!listing || !holdData) return;
    setIsCheckingTransfer(true);
    setHoldError(null);

    try {
      const status = await resaleListingsApi.getPaymentStatus(holdData.listingId);
      const escrowStatus = status?.escrowStatus?.toLowerCase();
      const listingStatus = status?.listingStatus?.toLowerCase();

      const hasFunds =
        escrowStatus === 'funded' ||
        escrowStatus === 'releasing' ||
        escrowStatus === 'released' ||
        listingStatus === 'sold';

      if (!hasFunds) {
        setHoldError(
          'Payment not detected yet. Please ensure the exact reference is included in your transfer and retry in a moment.'
        );
        return;
      }

      setPurchaseSuccess(true);
      onSuccess?.({
        orderId: holdData.paymentReference || `TS-${listing.listingId.substring(0, 8)}`,
        listing,
        escrowId: holdData.escrowId,
        paymentReference: holdData.paymentReference,
        totalBuyerPaid: holdData.totalBuyerPaid,
        recipientName,
        recipientEmail,
      });
    } catch (err) {
      const message =
        err instanceof Error
          ? err.message
          : 'Unable to check payment status. Please try again.';
      setHoldError(message);
    } finally {
      setIsCheckingTransfer(false);
    }
  };

  // Developer simulation helper for test suites and demos
  const handleSimulatePayment = async () => {
    if (!listing || !holdData) return;
    setIsCheckingTransfer(true);
    try {
      await resaleListingsApi.simulatePaymentSuccess(holdData.listingId);
      setPurchaseSuccess(true);
      onSuccess?.({
        orderId: holdData.paymentReference,
        listing,
        escrowId: holdData.escrowId,
        paymentReference: holdData.paymentReference,
        totalBuyerPaid: holdData.totalBuyerPaid,
        recipientName,
        recipientEmail,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Payment simulation failed.';
      setHoldError(message);
    } finally {
      setIsCheckingTransfer(false);
    }
  };

  // Safely release hold if user closes while ticket is locked
  const handleClose = async () => {
    if (isCheckingTransfer || isHolding) return;
    if (holdData && !purchaseSuccess && secondsLeft > 0) {
      try {
        await resaleListingsApi.releaseHold(holdData.listingId);
      } catch {}
    }
    onClose();
  };

  const handleNavigateToWallet = () => {
    onClose();
    router.push('/(tabs)/tickets');
  };

  if (!listing) return null;

  const isUrgentTimer = secondsLeft > 0 && secondsLeft <= 60;
  const progressRatio = Math.max(0, Math.min(1, secondsLeft / initialDuration));

  return (
    <Modal
      visible={visible}
      animationType="slide"
      transparent
      onRequestClose={handleClose}
    >
      <View style={styles.modalBackdrop}>
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          style={styles.keyboardAvoid}
        >
          <View style={[styles.modalSheet, { paddingBottom: insets.bottom + theme.spacing.lg }]}>
            <View style={styles.sheetHandle} />

            <View style={styles.sheetHeader}>
              <View style={styles.sheetHeaderLeft}>
                {checkoutStep === 'RECIPIENT' && !holdData && !purchaseSuccess ? (
                  <TouchableOpacity
                    style={styles.backButton}
                    onPress={() => setCheckoutStep('REVIEW')}
                    accessibilityRole="button"
                    accessibilityLabel="Back to ticket review"
                  >
                    <ChevronLeft size={22} color={theme.colors.text} />
                  </TouchableOpacity>
                ) : (
                  <ShieldCheck size={18} color={theme.colors.success} />
                )}
                <Text style={styles.sheetTitle}>
                  {purchaseSuccess
                    ? 'Purchase Complete'
                    : holdData
                      ? 'VietQR Escrow Payment'
                      : checkoutStep === 'RECIPIENT'
                        ? 'Attendee Information'
                        : 'Buy Ticket'}
                </Text>
              </View>
              <TouchableOpacity
                style={styles.closeButton}
                onPress={handleClose}
                accessibilityRole="button"
                accessibilityLabel="Close"
              >
                <X size={20} color={theme.colors.textSecondary} />
              </TouchableOpacity>
            </View>

            {purchaseSuccess ? (
              <View style={styles.successBox}>
                <View style={styles.successIcon}>
                  <CheckCircle2 size={38} color={theme.colors.success} />
                </View>
                <Text style={styles.successTitle}>Ticket Added to Your Wallet</Text>
                <FintechButton
                  title="View My Tickets"
                  onPress={handleNavigateToWallet}
                />
                <View style={styles.successSecondary}>
                  <FintechButton title="Close" onPress={onClose} variant="outline" />
                </View>
              </View>
            ) : (
              <ScrollView
                style={styles.sheetScroll}
                contentContainerStyle={styles.sheetScrollContent}
                showsVerticalScrollIndicator={false}
                keyboardShouldPersistTaps="handled"
              >
                {/* Event Summary Row */}
                <View style={styles.sheetEventRow}>
                  <EventPoster
                    seed={`${listing.eventId}-${listing.listingId}`}
                    height={72}
                    style={styles.sheetPoster}
                    rounded
                  />
                  <View style={styles.sheetEventInfo}>
                    <Text style={styles.sheetEventName} numberOfLines={2}>
                      {listing.eventName}
                    </Text>
                    <Text style={styles.sheetEventMeta} numberOfLines={1}>
                      {currentSelectedCount > 1
                        ? `${currentSelectedCount} Tickets • ${listing.tierName}`
                        : `${listing.tierName} • ${activeSelectedTickets[0]?.seatZone || listing.seatZone || 'General Admission'}`}
                    </Text>
                    <Text style={styles.sheetEventMeta} numberOfLines={1}>
                      {formatEventDateTime(listing.eventStartAt)}
                    </Text>
                  </View>
                </View>

                {!holdData ? (
                  checkoutStep === 'REVIEW' ? (
                    <>
                      {/* Seller Trust Snapshot */}
                      <View style={styles.sheetSellerCard}>
                        <View style={styles.sheetSellerTop}>
                          <View style={styles.sheetSellerAvatar}>
                            <Text style={styles.sheetSellerAvatarText}>
                              {initialsOf(listing.sellerFullName)}
                            </Text>
                          </View>
                          <View style={styles.sheetSellerInfo}>
                            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                              <Text style={styles.sheetSellerName}>
                                {listing.sellerFullName || 'Verified Seller'}
                              </Text>
                              <View style={styles.sheetVerifiedPill}>
                                <ShieldCheck size={10} color={theme.colors.success} />
                                <Text style={styles.sheetVerifiedPillText}>VERIFIED</Text>
                              </View>
                            </View>
                            <Text style={styles.sheetSellerSub}>
                              Zone: {listing.seatZone || listing.tierName} • Pass #{listing.maskedTicketCode}
                            </Text>
                          </View>
                        </View>
                      </View>

                      {/* Bundle Breakdown Card */}
                      {isBundle && (
                        <View style={styles.bundleCard}>
                          <View style={styles.bundleHeader}>
                            <Layers size={14} color="#FF5A36" />
                            <Text style={styles.bundleTitle}>
                              {isRetailAllowed
                                ? `Choose Tickets (${currentSelectedCount}/${effectiveBundleItems.length} Selected)`
                                : `Bundle (${bundleCount} Tickets)`}
                            </Text>
                          </View>

                          <View style={styles.bundleItemsList}>
                            {effectiveBundleItems.map((bItem, idx) => {
                              const isSelected = selectedIds.includes(bItem.listingId);
                              const lockedByOther = isRetailAllowed && isHeldByOther(bItem);
                              return (
                                <TouchableOpacity
                                  key={bItem.listingId || idx}
                                  style={[
                                    styles.bundleItemRow,
                                    isRetailAllowed && isSelected && styles.bundleItemRowSelected,
                                    lockedByOther && { opacity: 0.48 },
                                  ]}
                                  activeOpacity={isRetailAllowed && !lockedByOther ? 0.7 : 1}
                                  onPress={() => handleToggleTicket(bItem.listingId)}
                                  disabled={!isRetailAllowed || lockedByOther}
                                >
                                  {isRetailAllowed && (
                                    <View
                                      style={[
                                        styles.checkCircle,
                                        isSelected && styles.checkCircleSelected,
                                      ]}
                                    >
                                      {isSelected && <Check size={12} color="#FFF" />}
                                    </View>
                                  )}
                                  <View style={styles.bundleItemDetails}>
                                    <Text style={styles.bundleItemName}>
                                      {bItem.tierName} • {bItem.seatZone || 'General Admission'}
                                    </Text>
                                    <Text style={styles.bundleItemCode}>
                                      {lockedByOther
                                        ? 'Reserved by another buyer'
                                        : bItem.isHeldByMe
                                          ? 'Reserved by you'
                                          : `Pass #${bItem.maskedTicketCode || 'AT*********93'}`}
                                    </Text>
                                  </View>
                                  <Text style={styles.bundleItemPrice}>
                                    {formatPrice(bItem.resalePrice)}
                                  </Text>
                                </TouchableOpacity>
                              );
                            })}
                          </View>
                        </View>
                      )}

                      {/* Face-Value Price Cap Guarantee Card */}
                      <View style={styles.sheetCeilingCard}>
                        <View style={styles.sheetCeilingHeader}>
                          <View style={styles.sheetCeilingIcon}>
                            <ShieldCheck size={18} color={theme.colors.success} />
                          </View>
                          <View style={styles.sheetCeilingTextWrap}>
                            <Text style={styles.sheetCeilingTitle}>Face-Value Price Cap Guarantee</Text>
                          </View>
                          <View style={styles.sheetCeilingBadge}>
                            <Text style={styles.sheetCeilingBadgeText}>
                              {activeResalePrice <= activeOriginalPrice ? 'PROTECTED' : 'VERIFIED'}
                            </Text>
                          </View>
                        </View>

                        <View style={styles.sheetCeilingPriceRow}>
                          <View style={styles.sheetCeilingCol}>
                            <Text style={styles.sheetCeilingLabel}>Original Face Value</Text>
                            <Text
                              style={[
                                styles.sheetCeilingValue,
                                discountPercentage > 0 && styles.sheetCeilingStrikethrough,
                              ]}
                            >
                              {formatPrice(activeOriginalPrice)}
                            </Text>
                          </View>
                          <View style={styles.sheetCeilingDivider} />
                          <View style={styles.sheetCeilingCol}>
                            <Text style={styles.sheetCeilingLabel}>Resale Price</Text>
                            <Text style={[styles.sheetCeilingValue, { color: theme.colors.primary }]}>
                              {formatPrice(activeResalePrice)}
                            </Text>
                          </View>
                          {discountPercentage > 0 && (
                            <View style={styles.sheetDiscountBadge}>
                              <Text style={styles.sheetDiscountBadgeText}>
                                -{Math.round(discountPercentage)}% OFF
                              </Text>
                            </View>
                          )}
                        </View>
                      </View>

                      {/* Price Breakdown Panel */}
                      <View style={styles.pricePanel}>
                        <View style={styles.pricePanelRow}>
                          <Text style={styles.pricePanelLabel}>
                            {currentSelectedCount > 1
                              ? `Listing Price (${currentSelectedCount} tickets)`
                              : 'Listing Price'}
                          </Text>
                          <Text style={styles.pricePanelValue}>
                            {formatPrice(activeResalePrice)}
                          </Text>
                        </View>
                        <View style={styles.pricePanelRow}>
                          <Text style={styles.pricePanelLabel}>
                            {feePreview
                              ? `Escrow Protection Fee ${
                                  feePreview.isMinimumApplied
                                    ? `(min. applied)`
                                    : `(${feePreview.percentageLabel})`
                                }`
                              : 'Escrow Protection Fee'}
                          </Text>
                          <Text style={styles.pricePanelValue}>
                            {feePreview ? formatPrice(feePreview.buyerFee) : '—'}
                          </Text>
                        </View>
                        <View style={styles.pricePanelDivider} />
                        <View style={styles.pricePanelRow}>
                          <Text style={styles.pricePanelTotal}>Total Amount</Text>
                          <Text style={styles.pricePanelTotalValue}>
                            {feePreview ? formatPrice(feePreview.totalBuyerPaid) : '—'}
                          </Text>
                        </View>
                      </View>

                      {feeConfigError && (
                        <View style={styles.errorNote}>
                          <AlertTriangle size={16} color={theme.colors.danger} />
                          <Text style={styles.errorNoteText}>{feeConfigError}</Text>
                        </View>
                      )}

                      {holdError && (
                        <View style={styles.errorNote}>
                          <AlertTriangle size={16} color={theme.colors.danger} />
                          <Text style={styles.errorNoteText}>{holdError}</Text>
                        </View>
                      )}

                      {isResuming && (
                        <View
                          style={[
                            styles.errorNote,
                            {
                              backgroundColor: 'rgba(14, 165, 233, 0.12)',
                              borderColor: 'rgba(56, 189, 248, 0.35)',
                            },
                          ]}
                        >
                          <Clock size={16} color="#38BDF8" />
                          <Text style={[styles.errorNoteText, { color: '#E0F2FE' }]}>
                            You are already holding this ticket. Continue to see the same QR code: the amount and
                            payment code stay the same, and the hold is extended once if it has not been yet.
                          </Text>
                        </View>
                      )}

                      <FintechButton
                        title={
                          isLoadingFeeConfig
                            ? 'Loading payment fee...'
                            : isResuming
                              ? 'Continue Payment'
                              : isRetailAllowed
                              ? currentSelectedCount === 0
                                ? 'Please select a ticket'
                                : currentSelectedCount === 1
                                  ? `Buy Selected Ticket (${formatPrice(feePreview?.totalBuyerPaid ?? activeResalePrice)})`
                                  : `Buy All ${currentSelectedCount} Tickets (${formatPrice(feePreview?.totalBuyerPaid ?? activeResalePrice)})`
                              : isBundle
                                ? `Buy Bundle (${bundleCount} Tickets)`
                                : 'Buy Ticket'
                        }
                        onPress={() => setCheckoutStep('RECIPIENT')}
                        disabled={!feePreview || currentSelectedCount === 0}
                        icon={<ArrowRight size={16} color={theme.colors.onPrimary} />}
                      />
                    </>
                  ) : (
                    <>
                      {/* Compact Summary of Ticket & Price */}
                      <View style={styles.compactSummaryCard}>
                        <View style={styles.compactSummaryEvent}>
                          <Text style={styles.compactSummaryName} numberOfLines={1}>
                            {listing.eventName}
                          </Text>
                          <Text style={styles.compactSummaryMeta} numberOfLines={1}>
                            {currentSelectedCount > 1
                              ? `${currentSelectedCount} Tickets • ${listing.tierName}`
                              : `${listing.tierName} • ${activeSelectedTickets[0]?.seatZone || listing.seatZone || 'General Admission'}`}
                          </Text>
                        </View>
                        <View style={styles.compactSummaryTotalBlock}>
                          <Text style={styles.compactSummaryTotalLabel}>Total</Text>
                          <Text style={styles.compactSummaryTotal}>
                            {formatPrice(feePreview?.totalBuyerPaid ?? activeResalePrice)}
                          </Text>
                        </View>
                      </View>

                      {/* Recipient Information Form */}
                      <View style={styles.formSection}>
                        <View style={styles.formSectionHeader}>
                          <Text style={styles.formSectionTitle}>Ticket Recipient Details</Text>
                          <Text style={styles.formSectionSubtitle}>
                            Enter attendee information for digital ticket issuance.
                          </Text>
                        </View>

                        <FintechInput
                          label="Attendee Full Name *"
                          placeholder="Enter full name"
                          value={recipientName}
                          onChangeText={(text) => {
                            setRecipientName(text);
                            if (formErrors.name) setFormErrors((prev) => ({ ...prev, name: undefined }));
                          }}
                          error={formErrors.name}
                          icon={<User size={18} color={theme.colors.primary} />}
                        />

                        <FintechInput
                          label="Email Address *"
                          placeholder="Enter recipient email"
                          value={recipientEmail}
                          onChangeText={(text) => {
                            setRecipientEmail(text);
                            if (formErrors.email) setFormErrors((prev) => ({ ...prev, email: undefined }));
                          }}
                          error={formErrors.email}
                          keyboardType="email-address"
                          autoCapitalize="none"
                          icon={<Mail size={18} color={theme.colors.primary} />}
                        />


                        {showIdCard ? (
                          <FintechInput
                            label="ID Card / CCCD Number"
                            placeholder="Enter 12-digit citizen ID"
                            value={recipientIdCard}
                            onChangeText={setRecipientIdCard}
                            keyboardType="numeric"
                            icon={<CreditCard size={18} color={theme.colors.primary} />}
                          />
                        ) : (
                          <TouchableOpacity
                            style={styles.idCardToggleBtn}
                            onPress={() => setShowIdCard(true)}
                            activeOpacity={0.7}
                          >
                            <Plus size={14} color={theme.colors.primary} />
                            <Text style={styles.idCardToggleText}>+ Add Citizen ID (CCCD) for Check-in</Text>
                          </TouchableOpacity>
                        )}
                      </View>

                      {holdError && (
                        <View style={styles.errorNote}>
                          <AlertTriangle size={16} color={theme.colors.danger} />
                          <Text style={styles.errorNoteText}>{holdError}</Text>
                        </View>
                      )}

                      <FintechButton
                        title={
                          isHolding
                            ? 'Reserving Ticket...'
                            : isResuming
                              ? 'Continue Payment'
                              : 'Reserve Ticket'
                        }
                        onPress={handleHoldListing}
                        loading={isHolding}
                        icon={<Clock size={16} color={theme.colors.onPrimary} />}
                      />
                    </>
                  )
                ) : (
                  <>
                    {/* 5-Minute Hold Countdown Timer Bar */}
                    <View style={[styles.countdownBar, isUrgentTimer && styles.countdownBarUrgent]}>
                      <View style={styles.countdownTopRow}>
                        <View style={styles.countdownBadge}>
                          <Clock
                            size={16}
                            color={isUrgentTimer ? theme.colors.danger : theme.colors.warning}
                          />
                          <Text
                            style={[
                              styles.countdownText,
                              isUrgentTimer && styles.countdownTextUrgent,
                            ]}
                          >
                            {secondsLeft > 0
                              ? `Held for ${formatCountdown(secondsLeft)}`
                              : 'Hold Expired'}
                          </Text>
                        </View>
                        <Text style={styles.countdownHint}>Scan VietQR or Bank Transfer</Text>
                      </View>

                      {/* Animated Progress Bar */}
                      <View style={styles.progressBarTrack}>
                        <View
                          style={[
                            styles.progressBarFill,
                            isUrgentTimer && styles.progressBarFillUrgent,
                            { width: `${Math.round(progressRatio * 100)}%` },
                          ]}
                        />
                      </View>
                    </View>

                    {holdNotice && <Text style={styles.qrHint}>{holdNotice}</Text>}

                    {/* VietQR Image Card */}
                    <View style={styles.qrCard}>
                      <Image
                        source={{ uri: holdData.qrImageUrl }}
                        style={styles.qrImage}
                        resizeMode="contain"
                      />
                      <Text style={styles.qrHint}>Open your banking app and scan VietQR</Text>
                    </View>

                    {/* One-Touch Banking App Deep Link */}
                    {holdData.quickLinkUrl ? (
                      <TouchableOpacity
                        style={styles.oneTouchBtn}
                        onPress={() => Linking.openURL(holdData.quickLinkUrl)}
                        activeOpacity={0.85}
                      >
                        <ExternalLink size={16} color="#ffffff" />
                        <Text style={styles.oneTouchBtnText}>
                          Open Banking App (VietQR One-Touch)
                        </Text>
                      </TouchableOpacity>
                    ) : null}

                    {/* Bank Transfer Details Panel with Copy Buttons */}
                    <View style={styles.bankPanel}>
                      <View style={styles.bankRow}>
                        <Text style={styles.bankLabel}>Bank</Text>
                        <Text style={styles.bankValue}>BIN {holdData.bankBin}</Text>
                      </View>

                      <View style={styles.bankRow}>
                        <Text style={styles.bankLabel}>Account Number</Text>
                        <View style={styles.bankRowValueGroup}>
                          <Text style={styles.bankValue}>{holdData.accountNumber}</Text>
                          <TouchableOpacity
                            style={styles.copyBtn}
                            onPress={() => copyToClipboard(holdData.accountNumber, 'accountNumber')}
                            activeOpacity={0.7}
                          >
                            {copiedField === 'accountNumber' ? (
                              <>
                                <Check size={12} color={theme.colors.success} />
                                <Text style={[styles.copyBtnText, { color: theme.colors.success }]}>
                                  Copied
                                </Text>
                              </>
                            ) : (
                              <>
                                <Copy size={12} color={theme.colors.primary} />
                                <Text style={styles.copyBtnText}>Copy</Text>
                              </>
                            )}
                          </TouchableOpacity>
                        </View>
                      </View>

                      <View style={styles.bankRow}>
                        <Text style={styles.bankLabel}>Account Holder</Text>
                        <Text style={styles.bankValue} numberOfLines={1}>
                          {holdData.accountName}
                        </Text>
                      </View>

                      <View style={styles.bankRow}>
                        <Text style={styles.bankLabel}>Amount</Text>
                        <View style={styles.bankRowValueGroup}>
                          <Text style={styles.bankAmount}>{formatPrice(holdData.totalBuyerPaid)}</Text>
                          <TouchableOpacity
                            style={styles.copyBtn}
                            onPress={() => copyToClipboard(String(holdData.totalBuyerPaid), 'amount')}
                            activeOpacity={0.7}
                          >
                            {copiedField === 'amount' ? (
                              <>
                                <Check size={12} color={theme.colors.success} />
                                <Text style={[styles.copyBtnText, { color: theme.colors.success }]}>
                                  Copied
                                </Text>
                              </>
                            ) : (
                              <>
                                <Copy size={12} color={theme.colors.primary} />
                                <Text style={styles.copyBtnText}>Copy</Text>
                              </>
                            )}
                          </TouchableOpacity>
                        </View>
                      </View>

                      <View style={styles.bankRow}>
                        <Text style={styles.bankLabel}>Reference</Text>
                        <View style={styles.bankRowValueGroup}>
                          <Text style={styles.bankReference}>{holdData.paymentReference}</Text>
                          <TouchableOpacity
                            style={styles.copyBtn}
                            onPress={() => copyToClipboard(holdData.paymentReference, 'reference')}
                            activeOpacity={0.7}
                          >
                            {copiedField === 'reference' ? (
                              <>
                                <Check size={12} color={theme.colors.success} />
                                <Text style={[styles.copyBtnText, { color: theme.colors.success }]}>
                                  Copied
                                </Text>
                              </>
                            ) : (
                              <>
                                <Copy size={12} color={theme.colors.primary} />
                                <Text style={styles.copyBtnText}>Copy</Text>
                              </>
                            )}
                          </TouchableOpacity>
                        </View>
                      </View>
                    </View>

                    {secondsLeft === 0 && (
                      <View style={styles.errorNote}>
                        <Clock size={16} color={theme.colors.danger} />
                        <Text style={styles.errorNoteText}>
                          Hold session expired. Close and reserve again to generate a new payment code.
                        </Text>
                      </View>
                    )}

                    {holdError && (
                      <View style={styles.errorNote}>
                        <AlertTriangle size={16} color={theme.colors.danger} />
                        <Text style={styles.errorNoteText}>{holdError}</Text>
                      </View>
                    )}

                    <FintechButton
                      title={isCheckingTransfer ? 'Verifying Transfer...' : 'I Have Transferred'}
                      onPress={handleConfirmTransfer}
                      loading={isCheckingTransfer}
                      disabled={secondsLeft === 0}
                    />

                    {secondsLeft === 0 && (
                      <View style={styles.successSecondary}>
                        <FintechButton
                          title="Choose Another Ticket"
                          onPress={handleClose}
                          variant="outline"
                        />
                      </View>
                    )}

                    {__DEV__ && (
                      <View style={styles.devBox}>
                        <FintechButton
                          title="Simulate Payment Success"
                          onPress={handleSimulatePayment}
                          variant="success"
                          disabled={isCheckingTransfer}
                        />
                      </View>
                    )}
                  </>
                )}
              </ScrollView>
            )}
          </View>
        </KeyboardAvoidingView>
      </View>
    </Modal>
  );
};
