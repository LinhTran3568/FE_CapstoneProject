import React, { useState, useEffect, useRef } from 'react';
import { QRCodeCanvas } from 'qrcode.react';
import { Link } from 'react-router-dom';
import { StorefrontEvent } from '../../data/storefrontCatalog';
import type { MockTicketDto } from '@ticketshield/types';

export interface SelectedTierItem {
  tier: {
    id: string;
    tierName: string;
    price: number;
    seatZone?: string;
  };
  quantity: number;
  subtotal: number;
}

export interface CheckoutModalProps {
  isOpen: boolean;
  onClose: () => void;
  event: StorefrontEvent;
  selectedItems: SelectedTierItem[];
  grandTotal: number;
  /** Session token per tierId, obtained upon opening ticket selection (US-8.1). */
  sessionTokens: Record<string, SessionTokenResponse>;
  /** Callback to notify parent of newly created or refreshed session tokens (US-13.2.3). */
  onUpdateSessionToken?: (tierId: string, session: SessionTokenResponse) => void;
}

interface OrderResultData {
  orderId: string;
  eventName: string;
  buyerName: string;
  buyerEmail: string;
  buyerPhone: string;
  totalAmount: number;
  tickets: MockTicketDto[];
  createdAt: string;
}

import { organizerStoreApi, SessionTokenResponse } from '@ticketshield/api-client';
import { antiBotSdk } from '../../lib/anti-bot-sdk';
import { ChallengeModal } from './ChallengeModal';

const isSessionValid = (session?: SessionTokenResponse): boolean => {
  if (!session?.sessionToken || !session?.nonce || !session?.issuedAtUtc) return false;
  const issuedMs = new Date(session.issuedAtUtc).getTime();
  if (isNaN(issuedMs)) return false;
  const ttlMs = (session.expiresInSeconds || 300) * 1000;
  // Buffer of 15s before official TTL expires
  return Date.now() - issuedMs < ttlMs - 15000;
};

export const CheckoutModal: React.FC<CheckoutModalProps> = ({
  isOpen,
  onClose,
  event,
  selectedItems,
  grandTotal,
  sessionTokens,
  onUpdateSessionToken,
}) => {
  // Form states - completely empty by default, no hardcoded accounts
  const [buyerName, setBuyerName] = useState('');
  const [buyerEmail, setBuyerEmail] = useState('');
  const [buyerPhone, setBuyerPhone] = useState('');
  const [agreedTerms, setAgreedTerms] = useState(false);

  // Validation errors state
  const [errors, setErrors] = useState<{
    name?: string;
    email?: string;
    phone?: string;
    terms?: string;
  }>({});

  // Backend error state
  const [apiError, setApiError] = useState<string | null>(null);

  // Loading and result states
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [orderResult, setOrderResult] = useState<OrderResultData | null>(null);
  const [copiedCode, setCopiedCode] = useState<string | null>(null);

  // Track nonces submitted to Backend to eliminate ReplayGuard (409) race conditions (SCRUM-247)
  const consumedNoncesRef = useRef<Set<string>>(new Set());
  const forceRefreshRef = useRef<boolean>(false);
  const lastSubmitTimeRef = useRef<number>(0);
  const isSubmittingRef = useRef<boolean>(false);

  // Challenge State (Google reCAPTCHA v2 / Cloudflare Turnstile / Sequential)
  const [challengeOpen, setChallengeOpen] = useState(false);
  const [preferredChallengeProvider, setPreferredChallengeProvider] = useState<'turnstile' | 'recaptcha' | 'sequential'>('recaptcha');
  const [challengeFailCount, setChallengeFailCount] = useState<number>(0);
  const [blockCooldownSeconds, setBlockCooldownSeconds] = useState<number>(0);

  // Cooldown timer tick down (SCRUM-403 Anti-bot BLOCK rate limit)
  useEffect(() => {
    if (blockCooldownSeconds <= 0) return;
    const interval = setInterval(() => {
      setBlockCooldownSeconds((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => clearInterval(interval);
  }, [blockCooldownSeconds]);

  useEffect(() => {
    if (!isOpen) {
      setChallengeOpen(false);
      setBlockCooldownSeconds(0);
    }
  }, [isOpen]);

  if (!isOpen) return null;

  // Validation logic
  const validateForm = (): boolean => {
    const errs: typeof errors = {};

    if (!buyerName.trim()) {
      errs.name = 'Please enter the ticket recipient full name';
    } else if (buyerName.trim().length < 2) {
      errs.name = 'Full name must be at least 2 characters';
    }

    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!buyerEmail.trim()) {
      errs.email = 'Please enter your email to receive e-tickets';
    } else if (!emailRegex.test(buyerEmail.trim())) {
      errs.email = 'Please enter a valid email address (e.g., user@example.com)';
    }

    const phoneDigits = buyerPhone.replace(/[\s.-]/g, '');
    const phoneRegex = /(84|0[3|5|7|8|9])+([0-9]{8})\b/;
    if (!buyerPhone.trim()) {
      errs.phone = 'Please enter your contact phone number';
    } else if (!phoneRegex.test(phoneDigits)) {
      errs.phone = 'Please enter a valid 10-digit phone number (e.g., 0912345678)';
    }

    if (!agreedTerms) {
      errs.terms = 'You must agree to the ticket issuance terms and policies';
    }

    setErrors(errs);
    return Object.keys(errs).length === 0;
  };

  // Handle Checkout & Claim Existing Tickets from Event Organizer
  const performCheckout = async (challengeToken?: string, challengeProvider?: 'turnstile' | 'recaptcha' | 'sequential') => {
    if (isSubmittingRef.current) return;
    isSubmittingRef.current = true;
    setApiError(null);
    setIsSubmitting(true);

    const timestamp = new Date().toISOString();
    const finalBuyerEmail = buyerEmail.trim();
    const finalBuyerName = buyerName.trim();
    const finalBuyerPhone = buyerPhone.trim();

    try {
      if (selectedItems.length === 0) throw new Error('Please select a ticket tier.');

      // Resolve valid, unconsumed session token for each selected tier (SCRUM-247, US-13.2.3)
      const shouldForce = forceRefreshRef.current;
      const lines = await Promise.all(
        selectedItems.map(async (item) => {
          let session = sessionTokens[item.tier.id];
          const isConsumed = session?.nonce ? consumedNoncesRef.current.has(session.nonce) : false;
          const isStale = !isSessionValid(session);
          const needsFresh = !session || isConsumed || isStale || Boolean(challengeToken) || shouldForce;

          // Procure or refresh session preserving original SessionStart across Challenge/retry
          if (needsFresh) {
            if (session?.sessionToken && !isStale && (isConsumed || Boolean(challengeToken) || shouldForce)) {
              session = await organizerStoreApi.refreshCheckoutSession(item.tier.id, session.sessionToken);
            } else {
              session = await organizerStoreApi.createSession(item.tier.id);
            }
            antiBotSdk.setServerClock(session.issuedAtUtc);
            onUpdateSessionToken?.(item.tier.id, session);
          }
          return { tierId: item.tier.id, quantity: item.quantity, session };
        })
      );
      forceRefreshRef.current = false;

      const [first, ...rest] = lines;

      // Mark all participating nonces as consumed BEFORE sending to eliminate race conditions
      if (first.session.nonce) consumedNoncesRef.current.add(first.session.nonce);
      rest.forEach((r) => {
        if (r.session.nonce) consumedNoncesRef.current.add(r.session.nonce);
      });

      const telemetry = await antiBotSdk.collect({ nonce: first.session.nonce });

      const checkoutRes = await organizerStoreApi.checkout({
        tierId: first.tierId,
        quantity: first.quantity,
        additionalItems: rest.length
          ? rest.map((line) => ({
              tierId: line.tierId,
              quantity: line.quantity,
              sessionToken: line.session.sessionToken,
            }))
          : undefined,
        buyerEmail: finalBuyerEmail,
        buyerName: finalBuyerName,
        buyerPhone: finalBuyerPhone,
        sessionToken: first.session.sessionToken,
        telemetry,
        challengeToken,
        challengeProvider,
      });

      const issuedTickets: MockTicketDto[] = [];

      // Receive tickets issued directly by Backend inside transaction
      if (checkoutRes.tickets && checkoutRes.tickets.length > 0) {
        for (const t of checkoutRes.tickets) {
          issuedTickets.push({
            id: t.ticketCode,
            ticketCode: t.ticketCode,
            eventName: event.title,
            seatZone: t.seatZone || selectedItems[0].tier.tierName,
            originalPrice: t.originalPrice ?? selectedItems[0].tier.price,
            ownerEmail: t.ownerEmail || finalBuyerEmail,
            ownerName: t.ownerName || finalBuyerName,
            ownerPhone: t.ownerPhone || finalBuyerPhone,
            status: t.status || 'VALID',
            createdAt: timestamp,
            updatedAt: timestamp,
          });
        }
      }
      if (!checkoutRes.orderId || !issuedTickets.length) {
        throw new Error('Could not retrieve official tickets from the organizer system.');
      }
      setOrderResult({
        orderId: checkoutRes.orderId,
        eventName: event.title,
        buyerName: finalBuyerName,
        buyerEmail: finalBuyerEmail,
        buyerPhone: finalBuyerPhone,
        totalAmount: checkoutRes.totalAmount ?? grandTotal,
        tickets: issuedTickets,
        createdAt: timestamp,
      });
    } catch (err: unknown) {
      // HTTP 503 Infrastructure unavailable: Preserve session & nonce, do not force refresh
      if (err && typeof err === 'object' && ('status' in err && (err as { status: number }).status === 503)) {
        forceRefreshRef.current = false;
        const retrySec = (err as { retryAfterSeconds?: number }).retryAfterSeconds || 3;
        setApiError(`Hệ thống đang tạm thời bận. Vui lòng bấm thử lại sau ${retrySec} giây.`);
        return;
      }

      // Mark sessions for fresh procurement on next attempt to avoid burned nonce 409
      forceRefreshRef.current = true;
      // Tier 2: Challenge Required -> Open Google reCAPTCHA / Cloudflare Turnstile modal
      if (
        err &&
        typeof err === 'object' &&
        ('challengeRequired' in err || (err as Error).message === 'CHALLENGE_REQUIRED')
      ) {
        if (challengeToken) {
          setApiError('The organizer requested verification again. Please retry checkout.');
          return;
        }
        const prov = (err as { preferredProvider?: 'turnstile' | 'recaptcha' | 'sequential' }).preferredProvider || 'recaptcha';
        setPreferredChallengeProvider(prov);
        setChallengeOpen(true);
        return;
      }

      if (err && typeof err === 'object' && ('status' in err && (err as { status: number }).status === 429)) {
        const cd = (err as { retryAfterSeconds?: number }).retryAfterSeconds || 15;
        setBlockCooldownSeconds(cd);
      }

      const errMsg = err instanceof Error ? err.message : 'System error during checkout.';
      setApiError(errMsg);
      return;
    } finally {
      isSubmittingRef.current = false;
      setIsSubmitting(false);
    }
  };

  const handleSubmitCheckout = async (e: React.FormEvent) => {
    e.preventDefault();
    const now = Date.now();
    if (isSubmittingRef.current || now - lastSubmitTimeRef.current < 600 || isSubmitting || blockCooldownSeconds > 0) {
      return; // Synchronous mutex + 600ms debounce prevents duplicate Nonce requests
    }
    lastSubmitTimeRef.current = now;
    if (!validateForm()) return;
    await performCheckout();
  };

  const handleChallengeSuccess = async (token: string, provider: 'turnstile' | 'recaptcha' | 'sequential') => {
    if (isSubmittingRef.current) return;
    setChallengeOpen(false);
    setChallengeFailCount(0); // Reset failure count upon challenge pass
    await performCheckout(token, provider);
  };

  const handleCopyCode = (code: string) => {
    navigator.clipboard.writeText(code);
    setCopiedCode(code);
    setTimeout(() => setCopiedCode(null), 2500);
  };

  const handleReset = () => {
    setOrderResult(null);
    setBuyerName('');
    setBuyerEmail('');
    setBuyerPhone('');
    setAgreedTerms(false);
    setErrors({});
    setChallengeFailCount(0);
    consumedNoncesRef.current.clear();
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 overflow-y-auto bg-black/80 backdrop-blur-md flex items-center justify-center p-4 animate-in fade-in duration-200">
      <div className="relative w-full max-w-2xl bg-[#131620] border border-[#33343d] rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[90vh]">
        {/* Header */}
        <div className="px-6 py-4 bg-[#1a1d28] border-b border-white/10 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2">
            <span className="w-2.5 h-2.5 rounded-full bg-[#ff5945] animate-pulse" />
            <h3 className="font-display font-bold text-base text-white">
              {orderResult ? 'Ticket Issuance Confirmed' : isSubmitting ? 'Processing checkout' : 'Recipient Information (Required)'}
            </h3>
          </div>
          <button
            type="button"
            disabled={isSubmitting}
            onClick={orderResult ? handleReset : onClose}
            className="w-8 h-8 rounded-lg bg-[#282a32] hover:bg-[#33343d] text-[#aa8984] hover:text-white flex items-center justify-center transition-colors disabled:opacity-30"
          >
            <span className="material-symbols-outlined text-[18px]">close</span>
          </button>
        </div>

        {/* Modal Body */}
        <div className="p-6 overflow-y-auto space-y-5">
          {isSubmitting ? (
            <p role="status" className="py-8 text-center text-sm text-slate-300">Waiting for the organizer to confirm your tickets…</p>
          ) : !orderResult ? (
            /* =================== STEP 1: BUYER INFORMATION FORM =================== */
            <form onSubmit={handleSubmitCheckout} className="space-y-5">
              {/* Selected tickets summary card */}
              <div className="p-4 rounded-xl bg-[#0e1017] border border-white/5 space-y-2">
                <div className="text-xs font-semibold text-[#aa8984] uppercase tracking-wider">
                  Order Summary
                </div>
                <div className="text-sm font-bold text-white flex items-center justify-between">
                  <span>{event.title}</span>
                  <span className="text-[#4cd7f6]">{selectedItems.reduce((acc, curr) => acc + curr.quantity, 0)} tickets</span>
                </div>
                <div className="divide-y divide-white/5 pt-1">
                  {selectedItems.map((item) => (
                    <div key={item.tier.id} className="py-2 flex items-center justify-between text-xs">
                      <div>
                        <span className="font-medium text-white">{item.tier.tierName}</span>
                        <span className="text-[#aa8984] ml-2">x {item.quantity}</span>
                      </div>
                      <div className="font-mono font-semibold text-[#CBD5E1]">
                        {item.subtotal.toLocaleString('en-US')} ₫
                      </div>
                    </div>
                  ))}
                </div>
                <div className="pt-2 border-t border-white/10 flex items-center justify-between text-sm font-bold">
                  <span className="text-white">Total Amount</span>
                  <span className="text-emerald-400 font-mono text-base">
                    {grandTotal.toLocaleString('en-US')} ₫
                  </span>
                </div>
              </div>

              {/* Form Input: Buyer Full Name */}
              <div className="space-y-1.5">
                <label className="block text-xs font-semibold text-[#CBD5E1]" htmlFor="buyer-name-input">
                  Recipient Full Name <span className="text-[#ff5945]">*</span>
                </label>
                <input
                  type="text"
                  id="buyer-name-input"
                  value={buyerName}
                  onChange={(e) => {
                    setBuyerName(e.target.value);
                    if (errors.name) setErrors((prev) => ({ ...prev, name: undefined }));
                  }}
                  placeholder="Full name as printed on ID"
                  className={`w-full px-4 py-2.5 rounded-xl bg-[#0e1017] border text-white text-sm placeholder:text-[#64748b] transition-all focus:outline-none ${
                    errors.name
                      ? 'border-[#ff5945] ring-1 ring-[#ff5945]'
                      : 'border-white/10 focus:border-[#4cd7f6] focus:ring-1 focus:ring-[#4cd7f6]'
                  }`}
                />
                {errors.name && <p className="text-[11px] text-[#ff5945] mt-1 font-medium">{errors.name}</p>}
              </div>

              {/* Form Input: Buyer Email */}
              <div className="space-y-1.5">
                <label className="block text-xs font-semibold text-[#CBD5E1]" htmlFor="buyer-email-input">
                  Delivery Email Address <span className="text-[#ff5945]">*</span>
                </label>
                <input
                  type="email"
                  id="buyer-email-input"
                  value={buyerEmail}
                  onChange={(e) => {
                    setBuyerEmail(e.target.value);
                    if (errors.email) setErrors((prev) => ({ ...prev, email: undefined }));
                  }}
                  placeholder="Official e-tickets will be delivered to this email"
                  className={`w-full px-4 py-2.5 rounded-xl bg-[#0e1017] border text-white text-sm placeholder:text-[#64748b] transition-all focus:outline-none ${
                    errors.email
                      ? 'border-[#ff5945] ring-1 ring-[#ff5945]'
                      : 'border-white/10 focus:border-[#4cd7f6] focus:ring-1 focus:ring-[#4cd7f6]'
                  }`}
                />
                {errors.email && <p className="text-[11px] text-[#ff5945] mt-1 font-medium">{errors.email}</p>}
              </div>

              {/* Form Input: Buyer Phone Number */}
              <div className="space-y-1.5">
                <label className="block text-xs font-semibold text-[#CBD5E1]" htmlFor="buyer-phone-input">
                  Recipient Phone Number <span className="text-[#ff5945]">*</span>
                </label>
                <input
                  type="tel"
                  id="buyer-phone-input"
                  value={buyerPhone}
                  onChange={(e) => {
                    setBuyerPhone(e.target.value);
                    if (errors.phone) setErrors((prev) => ({ ...prev, phone: undefined }));
                  }}
                  placeholder="Mobile phone number (e.g., 0912345678)"
                  className={`w-full px-4 py-2.5 rounded-xl bg-[#0e1017] border text-white text-sm placeholder:text-[#64748b] transition-all focus:outline-none ${
                    errors.phone
                      ? 'border-[#ff5945] ring-1 ring-[#ff5945]'
                      : 'border-white/10 focus:border-[#4cd7f6] focus:ring-1 focus:ring-[#4cd7f6]'
                  }`}
                />
                {errors.phone && <p className="text-[11px] text-[#ff5945] mt-1 font-medium">{errors.phone}</p>}
              </div>

              {/* Checkbox: Agreed terms */}
              <div className="pt-1">
                <label className="flex items-start gap-2.5 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    id="buyer-terms-checkbox"
                    checked={agreedTerms}
                    onChange={(e) => {
                      setAgreedTerms(e.target.checked);
                      if (errors.terms) setErrors((prev) => ({ ...prev, terms: undefined }));
                    }}
                    className="mt-0.5 w-4 h-4 rounded bg-[#0e1017] border border-white/20 text-[#ff5945] focus:ring-0 cursor-pointer"
                  />
                  <span className="text-xs text-[#aa8984] leading-relaxed">
                    I confirm the above details are accurate and agree to the official ticket issuance terms and conditions.
                  </span>
                </label>
                {errors.terms && <p className="text-[11px] text-[#ff5945] mt-1 font-bold pl-6">{errors.terms}</p>}
              </div>

              {/* Error Alert from API if any */}
              {apiError && (
                <div className="p-3.5 rounded-xl bg-red-500/15 border border-red-500/40 text-red-200 text-xs flex items-start gap-2.5 animate-in fade-in duration-200">
                  <span className="material-symbols-outlined text-red-400 text-lg shrink-0">error</span>
                  <div className="flex-1">
                    <p className="font-semibold text-white">Unable to complete checkout</p>
                    <p className="mt-0.5 text-red-200 leading-relaxed">{apiError}</p>
                  </div>
                </div>
              )}

              {/* Action Buttons */}
              <div className="pt-3 flex flex-col sm:flex-row gap-3">
                <button
                  type="button"
                  onClick={onClose}
                  className="w-full sm:w-1/3 py-3 rounded-xl bg-[#282a32] hover:bg-[#33343d] text-white text-xs font-semibold transition-all text-center cursor-pointer"
                >
                  Back
                </button>
                <button
                  type="submit"
                  id="btn-confirm-checkout"
                  disabled={isSubmitting || blockCooldownSeconds > 0}
                  className="w-full sm:w-2/3 py-3 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-600 hover:from-emerald-600 hover:to-teal-700 text-white font-bold text-xs flex items-center justify-center gap-2 shadow-lg shadow-emerald-500/25 active:scale-[0.98] transition-all cursor-pointer disabled:opacity-50"
                >
                  {isSubmitting ? (
                    <>
                      <span className="material-symbols-outlined text-[18px] animate-spin">refresh</span>
                      <span>Processing order & issuing tickets...</span>
                    </>
                  ) : blockCooldownSeconds > 0 ? (
                    <>
                      <span className="material-symbols-outlined text-[18px] animate-pulse">timer</span>
                      <span>Tạm khóa thử lại ({blockCooldownSeconds}s)</span>
                    </>
                  ) : (
                    <>
                      <span className="material-symbols-outlined text-[18px]">bolt</span>
                      <span>Confirm & Complete Order</span>
                    </>
                  )}
                </button>
              </div>
            </form>
          ) : (
            /* =================== STEP 2: TICKET ISSUANCE CONGRATULATION SCREEN =================== */
            <div className="space-y-6 animate-in fade-in slide-in-from-bottom-2 duration-300">
              {/* Success Badge */}
              <div className="text-center space-y-2 py-3 bg-emerald-500/10 border border-emerald-500/30 rounded-2xl p-4">
                <div className="w-12 h-12 rounded-full bg-emerald-500/20 text-emerald-400 flex items-center justify-center mx-auto">
                  <span className="material-symbols-outlined text-[28px]">check_circle</span>
                </div>
                <h4 className="font-display font-bold text-xl text-white">
                  Order Completed Successfully!
                </h4>
                <p className="text-xs text-[#CBD5E1] max-w-md mx-auto">
                  Order <span className="font-mono font-bold text-white">{orderResult.orderId}</span> has been confirmed. Official e-tickets have been dispatched to <span className="font-bold text-emerald-300">{orderResult.buyerEmail}</span>.
                </p>
                <div className="flex flex-wrap justify-center gap-2 text-[11px] pt-1">
                  <span className="px-2.5 py-1 rounded-lg bg-[#0c0e16] text-[#CBD5E1] border border-white/5">
                    Recipient: <strong className="text-white">{orderResult.buyerName}</strong>
                  </span>
                  <span className="px-2.5 py-1 rounded-lg bg-[#0c0e16] text-[#CBD5E1] border border-white/5">
                    Phone: <strong className="text-white">{orderResult.buyerPhone}</strong>
                  </span>
                  <span className="px-2.5 py-1 rounded-lg bg-[#0c0e16] text-[#CBD5E1] border border-white/5">
                    Total: <strong className="text-white">{orderResult.totalAmount.toLocaleString('en-US')} ₫</strong>
                  </span>
                </div>
              </div>

              {/* Official Issued Tickets List with QR */}
              <div className="space-y-3">
                <h5 className="font-display font-bold text-sm text-white flex items-center justify-between">
                  <span>Official Ticket Codes & Entry QR ({orderResult.tickets.length} {orderResult.tickets.length === 1 ? 'ticket' : 'tickets'})</span>
                  <span className="text-[10px] font-mono text-emerald-400 bg-emerald-950/60 px-2 py-0.5 rounded border border-emerald-500/30">
                    OFFICIAL PASS
                  </span>
                </h5>

                <div className="space-y-3 max-h-72 overflow-y-auto pr-1">
                  {orderResult.tickets.map((ticket, index) => {
                    const isCopied = copiedCode === ticket.ticketCode;
                    const qrData = JSON.stringify({
                      code: ticket.ticketCode,
                      event: ticket.eventName,
                      seat: ticket.seatZone,
                      owner: ticket.ownerEmail,
                      status: ticket.status,
                    });

                    return (
                      <div
                        key={ticket.id || index}
                        className="p-4 rounded-xl bg-[#0e1017] border border-white/10 flex flex-col sm:flex-row items-center justify-between gap-4"
                      >
                        {/* Info */}
                        <div className="space-y-1.5 flex-1 min-w-0 text-left w-full sm:w-auto">
                          <div className="flex items-center gap-2">
                            <span className="text-[10px] font-mono font-bold text-[#ff5945] bg-[#ff5945]/10 px-2 py-0.5 rounded uppercase">
                              Ticket #{index + 1}
                            </span>
                            <span className="text-xs font-bold text-white truncate">{ticket.seatZone}</span>
                          </div>

                          <div className="flex items-center justify-between sm:justify-start gap-2 bg-[#161822] p-2.5 rounded-lg border border-white/5">
                            <div className="font-mono font-extrabold text-sm sm:text-base text-white tracking-wider">
                              {ticket.ticketCode}
                            </div>
                            <button
                              type="button"
                              onClick={() => handleCopyCode(ticket.ticketCode)}
                              className="px-2.5 py-1 rounded bg-[#282a32] hover:bg-[#33343d] text-[11px] font-mono text-[#CBD5E1] hover:text-white transition-colors flex items-center gap-1 cursor-pointer shrink-0"
                            >
                              <span className="material-symbols-outlined text-[14px]">content_copy</span>
                              <span>{isCopied ? 'Copied!' : 'Copy'}</span>
                            </button>
                          </div>
                        </div>

                        {/* QR Canvas */}
                        <div className="p-2 bg-white rounded-lg shadow-md shrink-0 flex flex-col items-center">
                          <QRCodeCanvas value={qrData} size={84} level="H" marginSize={1} />
                          <span className="text-[8px] font-bold text-gray-800 tracking-wider mt-0.5">
                            SCAN AT GATE
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Explore Marketplace Link */}
              <div className="p-3.5 rounded-xl bg-[#161822] border border-white/5">
                <Link
                  to="/"
                  id="btn-goto-marketplace-modal"
                  className="w-full p-3.5 rounded-xl bg-gradient-to-r from-[#191b26] to-[#202336] hover:from-[#202336] hover:to-[#2c3148] border border-[#4cd7f6]/30 hover:border-[#4cd7f6]/60 flex items-center justify-between transition-all group shadow-lg"
                >
                  <div className="flex items-center gap-3">
                    <div className="w-9 h-9 rounded-lg bg-[#4cd7f6]/15 flex items-center justify-center text-[#4cd7f6] group-hover:bg-[#4cd7f6] group-hover:text-black transition-colors shrink-0">
                      <span className="material-symbols-outlined text-[20px]">storefront</span>
                    </div>
                    <div className="text-left">
                      <div className="text-xs font-bold text-white group-hover:text-[#4cd7f6] transition-colors flex items-center gap-1.5">
                        <span>Explore TicketShield Secondary Market</span>
                        <span className="text-[9px] font-mono px-1.5 py-0.5 rounded bg-[#4cd7f6]/15 text-[#4cd7f6] border border-[#4cd7f6]/30 uppercase font-bold">
                          Marketplace
                        </span>
                      </div>
                      <div className="text-[11px] text-[#aa8984] mt-0.5">
                        Explore upcoming concerts and discover peer-to-peer resale options
                      </div>
                    </div>
                  </div>
                  <span className="material-symbols-outlined text-[#4cd7f6] group-hover:translate-x-1 transition-transform text-[20px] shrink-0">
                    arrow_forward
                  </span>
                </Link>
              </div>

              {/* Close Button */}
              <button
                type="button"
                onClick={handleReset}
                className="w-full py-3 rounded-xl bg-[#282a32] hover:bg-[#33343d] text-white text-xs font-bold transition-all text-center cursor-pointer"
              >
                Close and Complete
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Tier 2 Anti-Bot Verification Challenge Modal (Cloudflare Turnstile & Google reCAPTCHA) */}
      {challengeOpen && (
        <ChallengeModal
          isOpen
          onClose={() => setChallengeOpen(false)}
          onSuccess={handleChallengeSuccess}
          initialProvider={preferredChallengeProvider}
          failCount={challengeFailCount}
          onFail={(cnt) => setChallengeFailCount(cnt)}
        />
      )}
    </div>
  );
};
