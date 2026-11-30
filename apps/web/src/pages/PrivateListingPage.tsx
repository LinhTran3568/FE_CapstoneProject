import React, { useState, useEffect } from 'react';
import { useParams, useNavigate, useLocation, Link } from 'react-router-dom';
import { motion } from 'framer-motion';
import {
  ShieldCheck,
  Lock,
  Calendar,
  MapPin,
  Ticket,
  AlertCircle,
  ArrowLeft,
  Loader2,
  Layers,
  Sparkles,
  User,
  CheckCircle2,
} from 'lucide-react';
import { useQuery } from '@tanstack/react-query';
import { resaleListingsApi } from '@ticketshield/api-client';
import { ResaleListingDetailDto } from '@ticketshield/types';
import { useAuthStore } from '../stores/authStore';
import { useUIStore } from '../stores/uiStore';
import { BuyTicketModal } from '../components/marketplace/BuyTicketModal';
import { SeatAdjacencyBadge } from '../components/ui/SeatAdjacencyBadge';
import { formatVND, formatEventDateTime } from '../utils/formatters';
import { useResaleFeeConfig } from '../hooks/useResaleFeeConfig';

export const PrivateListingPage: React.FC = () => {
  const { shareToken } = useParams<{ shareToken: string }>();
  const navigate = useNavigate();
  const location = useLocation();
  const { isAuthenticated, user } = useAuthStore();
  const { showToast } = useUIStore();
  const {
    config: feeConfig,
    buyerFeePercent,
    calcBuyerFee,
    isLoading: isFeeLoading,
  } = useResaleFeeConfig();

  const [isBuyModalOpen, setIsBuyModalOpen] = useState(false);

  const {
    data: listing,
    isLoading,
    isError,
    error,
    refetch,
  } = useQuery<ResaleListingDetailDto>({
    queryKey: ['private-listing', shareToken],
    queryFn: () => resaleListingsApi.getPrivateListing(shareToken || ''),
    enabled: Boolean(shareToken && shareToken.trim().length > 0),
    gcTime: 0,
    staleTime: 0,
    retry: 1,
  });

  const isOwner = Boolean(
    user?.id && listing?.sellerId && user.id.toLowerCase() === listing.sellerId.toLowerCase()
  );

  const isBundle = Boolean(
    listing &&
      (listing.bundleId ||
        (listing.bundleTotalTickets && listing.bundleTotalTickets >= 2) ||
        (listing.bundleItems && listing.bundleItems.length >= 2))
  );

  // A cancelled link still opens, but the backend no longer sends price, seller or ticket (TC-MKT-07).
  const isCancelled = listing?.listingStatus === 'Cancelled';

  const bundleCount =
    listing?.bundleTotalTickets || listing?.bundleItems?.length || (isBundle ? 2 : 1);

  const bundleListings = listing?.bundleItems && listing.bundleItems.length > 0
    ? listing.bundleItems
    : listing ? [listing] : [];

  const totalBundlePrice = bundleListings.length > 1
    ? bundleListings.reduce((sum, item) => sum + item.resalePrice, 0)
    : (listing?.resalePrice || 0) * (isBundle ? bundleCount : 1);

  const buyerPriceBreakdown = calcBuyerFee(totalBundlePrice);
  const estimatedBuyerFee = buyerPriceBreakdown.buyerFee;
  const estimatedTotalPayment = buyerPriceBreakdown.totalBuyerPaid;
  const hasFeeConfig = Boolean(feeConfig);

  const handleBuyClick = () => {
    if (!isAuthenticated) {
      showToast('Please sign in to proceed with purchasing this ticket.', 'info');
      navigate('/login', { state: { from: location } });
      return;
    }

    if (isOwner) {
      showToast('You cannot purchase your own listing!', 'warning');
      return;
    }

    if (listing?.listingStatus === 'Transacting') {
      showToast('This ticket is currently in a checkout session. Please check back later!', 'warning');
      return;
    }

    if (listing?.listingStatus === 'Sold') {
      showToast('This ticket has already been sold.', 'error');
      return;
    }

    setIsBuyModalOpen(true);
  };

  return (
    <div className="min-h-screen bg-[#07090E] text-white pt-24 pb-20 px-4 sm:px-6 lg:px-8 selection:bg-[#FF5A36] selection:text-white">
      {/* Background ambient lighting */}
      <div className="fixed inset-0 pointer-events-none overflow-hidden -z-10">
        <div className="absolute top-1/4 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[600px] h-[600px] bg-gradient-to-tr from-[#FF5A36]/15 via-purple-600/10 to-cyan-500/10 rounded-full blur-[140px] opacity-70" />
      </div>

      <div className="max-w-4xl mx-auto space-y-6">
        {/* Navigation Breadcrumb */}
        <div className="flex items-center justify-between">
          <Link
            to="/marketplace"
            className="inline-flex items-center gap-2 text-xs font-mono font-medium text-gray-400 hover:text-white transition-colors"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Back to Marketplace</span>
          </Link>

          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-mono font-bold bg-[#FF5A36]/10 border border-[#FF5A36]/30 text-[#FF5A36]">
            <Lock className="w-3.5 h-3.5" />
            <span>Private Listing</span>
          </span>
        </div>

        {/* Loading Skeleton */}
        {isLoading && (
          <div className="bg-[#0B0E14] border border-white/10 rounded-3xl p-8 sm:p-12 text-center space-y-4">
            <Loader2 className="w-8 h-8 text-[#FF5A36] animate-spin mx-auto" />
            <p className="text-sm font-mono text-gray-400">
              Verifying secure link and loading ticket details...
            </p>
          </div>
        )}

        {/* Error / 404 State */}
        {isError && (
          <div className="bg-[#0B0E14] border border-red-500/20 rounded-3xl p-8 sm:p-12 text-center space-y-5 max-w-lg mx-auto">
            <div className="w-14 h-14 rounded-2xl bg-red-500/10 border border-red-500/30 flex items-center justify-center mx-auto text-red-400">
              <AlertCircle className="w-7 h-7" />
            </div>
            <div className="space-y-2">
              <h2 className="text-xl font-bold text-white">Invalid Private Link</h2>
              <p className="text-xs text-gray-400 leading-relaxed">
                {(error as any)?.response?.data?.message ||
                  'This private link does not exist, has expired, or the listing has been cancelled.'}
              </p>
            </div>
            <div className="pt-2 flex justify-center gap-3">
              <button
                type="button"
                onClick={() => refetch()}
                className="px-4 py-2 bg-white/5 hover:bg-white/10 border border-white/10 rounded-xl text-xs font-semibold text-gray-300 transition-colors"
              >
                Retry
              </button>
              <Link
                to="/marketplace"
                className="px-5 py-2 bg-gradient-to-r from-[#FF5A36] to-[#FF7A59] rounded-xl text-xs font-bold text-white shadow-lg shadow-[#FF5A36]/20 transition-all hover:brightness-110"
              >
                Explore Marketplace
              </Link>
            </div>
          </div>
        )}

        {/* Cancelled Listing State */}
        {!isError && listing && isCancelled && (
          <div className="bg-[#0B0E14] border border-amber-500/20 rounded-3xl p-8 sm:p-12 text-center space-y-5 max-w-lg mx-auto">
            <div className="w-14 h-14 rounded-2xl bg-amber-500/10 border border-amber-500/30 flex items-center justify-center mx-auto text-amber-400">
              <AlertCircle className="w-7 h-7" />
            </div>
            <div className="space-y-2">
              <span className="inline-block px-2.5 py-0.5 rounded-full text-[10px] font-mono font-bold uppercase tracking-wider bg-amber-500/10 border border-amber-500/30 text-amber-400">
                Cancelled
              </span>
              <h2 className="text-xl font-bold text-white">This private listing was cancelled</h2>
              <p className="text-xs text-gray-400 leading-relaxed">
                The seller withdrew this ticket, so it can no longer be bought through this link.
              </p>
            </div>
            {listing.eventName && (
              <div className="bg-[#12161F] border border-white/[0.08] rounded-2xl p-4 text-left space-y-2 text-xs font-mono text-gray-300">
                <p className="text-sm font-bold text-white uppercase">{listing.eventName}</p>
                <div className="flex items-center gap-2">
                  <Calendar className="w-4 h-4 text-[#FF5A36] shrink-0" />
                  <span>{formatEventDateTime(listing.eventStartAt)}</span>
                </div>
                {listing.eventVenue && (
                  <div className="flex items-center gap-2">
                    <MapPin className="w-4 h-4 text-[#FF5A36] shrink-0" />
                    <span className="truncate">{listing.eventVenue}</span>
                  </div>
                )}
              </div>
            )}
            <div className="pt-2 flex justify-center">
              <Link
                to="/marketplace"
                className="px-5 py-2 bg-gradient-to-r from-[#FF5A36] to-[#FF7A59] rounded-xl text-xs font-bold text-white shadow-lg shadow-[#FF5A36]/20 transition-all hover:brightness-110"
              >
                Explore Marketplace
              </Link>
            </div>
          </div>
        )}

        {/* Loaded Active Listing Card */}
        {!isError && listing && !isCancelled && (
          <motion.div
            initial={{ opacity: 0, y: 15 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.3 }}
            className="bg-[#0B0E14] border border-white/10 rounded-3xl overflow-hidden shadow-2xl divide-y divide-white/[0.08]"
          >
            {/* Top Banner Notice */}
            <div className="bg-gradient-to-r from-amber-500/10 via-purple-500/10 to-cyan-500/10 border-b border-amber-500/20 px-6 py-3 flex items-center justify-between gap-4 flex-wrap">
              <div className="flex items-center gap-2 text-xs font-mono text-amber-300">
                <Sparkles className="w-4 h-4 text-amber-400 shrink-0" />
                <span>
                  You are viewing a private ticket listing shared directly via a secure link.
                </span>
              </div>
              <span className="text-[11px] font-mono text-gray-400">
                ID · {listing.maskedTicketCode}
              </span>
            </div>

            {/* Main Content Body */}
            <div className="p-6 sm:p-8 space-y-6">
              {/* Event Info Header */}
              <div className="space-y-3">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="px-2.5 py-0.5 rounded-full text-[10px] font-mono font-bold uppercase tracking-wider bg-emerald-500/10 border border-emerald-500/30 text-emerald-400">
                    ✓ Verified by Organizer
                  </span>
                  {isBundle && (
                    <span className="px-2.5 py-0.5 rounded-full text-[10px] font-mono font-bold uppercase tracking-wider bg-purple-500/15 border border-purple-500/40 text-purple-300 flex items-center gap-1">
                      <Layers className="w-3 h-3" />
                      <span>COMBO ({bundleCount} TICKETS)</span>
                    </span>
                  )}
                  {listing.listingStatus !== 'Verified' && (
                    <span className="px-2.5 py-0.5 rounded-full text-[10px] font-mono font-bold uppercase tracking-wider bg-amber-500/10 border border-amber-500/30 text-amber-400">
                      {listing.listingStatus}
                    </span>
                  )}
                </div>

                <h1 className="text-2xl sm:text-3xl font-extrabold text-white tracking-tight uppercase">
                  {listing.eventName}
                </h1>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs text-gray-300 font-mono">
                  <div className="flex items-center gap-2">
                    <Calendar className="w-4 h-4 text-[#FF5A36] shrink-0" />
                    <span>{formatEventDateTime(listing.eventStartAt)}</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <MapPin className="w-4 h-4 text-[#FF5A36] shrink-0" />
                    <span className="truncate">{listing.eventVenue}</span>
                  </div>
                </div>
              </div>

              {/* Ticket Details Panel */}
              <div className="bg-[#12161F] border border-white/[0.08] rounded-2xl p-5 space-y-4">
                <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_320px] gap-5 items-stretch">
                  <div className="space-y-4 py-1">
                    <div className="space-y-1">
                    <span className="text-[11px] font-mono text-gray-400 uppercase tracking-wider block">
                      Tier / Seating Zone
                    </span>
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-base font-bold text-white font-mono">
                        {listing.tierName}
                      </span>
                      {listing.seatZone && (
                        <SeatAdjacencyBadge
                          seats={listing.seatZone}
                          variant="glass"
                          size="xs"
                          showSubtext={true}
                        />
                      )}
                    </div>
                    </div>

                    {listing.originalPrice > 0 && (
                      <div className="inline-flex items-center gap-2 rounded-lg border border-white/[0.06] bg-black/20 px-3 py-2 text-xs text-gray-400 font-mono">
                        <span>Original face value</span>
                        <span className="line-through tabular-nums text-gray-300">
                          {formatVND(listing.originalPrice * (isBundle ? bundleCount : 1))}
                        </span>
                      </div>
                    )}
                  </div>

                  <div className="rounded-2xl border border-[#FF5A36]/25 bg-gradient-to-br from-[#FF5A36]/10 via-[#0C1018] to-[#0C1018] p-4 sm:p-5 shadow-[0_16px_50px_rgba(255,90,54,0.08)]">
                    <div className="flex items-center justify-between gap-3 pb-3 border-b border-white/[0.08]">
                      <span className="text-[11px] font-mono font-bold text-gray-300 uppercase tracking-[0.14em]">
                        Payment summary
                      </span>
                      <ShieldCheck className="w-4 h-4 text-emerald-400" />
                    </div>

                    <div className="space-y-2.5 py-3 text-sm">
                      <div className="flex items-center justify-between gap-4 text-gray-400">
                        <span>{isBundle ? `Ticket price (${bundleCount})` : 'Ticket price'}</span>
                        <span className="font-mono font-semibold text-white tabular-nums">
                          {formatVND(totalBundlePrice)}
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-4 text-gray-400">
                        <span>
                          Platform fee{' '}
                          {hasFeeConfig && (
                            <span className="text-amber-400">
                              {buyerPriceBreakdown.isMinimumApplied ? '(minimum)' : `(${buyerFeePercent}%)`}
                            </span>
                          )}
                        </span>
                        {isFeeLoading ? (
                          <span className="h-4 w-16 rounded bg-white/10 animate-pulse" />
                        ) : hasFeeConfig ? (
                          <span className="font-mono font-semibold text-amber-400 tabular-nums">
                            + {formatVND(estimatedBuyerFee)}
                          </span>
                        ) : (
                          <span className="text-xs text-gray-500">At checkout</span>
                        )}
                      </div>
                    </div>

                    <div className="pt-3 border-t border-white/[0.08]">
                      <div className="flex items-end justify-between gap-4">
                        <span className="text-xs font-bold text-gray-300 uppercase tracking-wider">Total to pay</span>
                        {isFeeLoading ? (
                          <span className="h-8 w-32 rounded-lg bg-white/10 animate-pulse" />
                        ) : (
                          <span className="text-2xl sm:text-[28px] leading-none font-extrabold text-[#FF5A36] font-display tabular-nums">
                            {formatVND(hasFeeConfig ? estimatedTotalPayment : totalBundlePrice)}
                          </span>
                        )}
                      </div>
                      <p className="mt-3 text-[10px] leading-relaxed text-gray-500">
                        The platform fee supports secure ticket transfer, payment verification and buyer protection.
                      </p>
                    </div>
                  </div>
                </div>

                {/* Bundle items list if combo */}
                {isBundle && bundleListings.length > 0 && (
                  <div className="pt-3 border-t border-white/[0.06] space-y-2">
                    <span className="text-xs font-mono font-semibold text-gray-300 flex items-center gap-1.5">
                      <Layers className="w-3.5 h-3.5 text-purple-400" />
                      <span>Tickets in bundle ({bundleListings.length}):</span>
                    </span>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {bundleListings.map((b, idx) => (
                        <div
                          key={b.listingId || idx}
                          className="bg-black/30 border border-white/5 rounded-xl p-3 flex items-center justify-between text-xs"
                        >
                          <div className="space-y-0.5">
                            <span className="text-[10px] font-mono text-purple-300 font-bold uppercase">
                              Ticket #{idx + 1}
                            </span>
                            <p className="font-bold text-gray-200">
                              {b.seatZone || b.tierName || 'Seat'}
                            </p>
                          </div>
                          <span className="font-mono text-gray-300 font-semibold">
                            {formatVND(b.resalePrice)}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Seller Info */}
                <div className="pt-3 border-t border-white/[0.06] flex items-center justify-between text-xs text-gray-400 font-mono flex-wrap gap-2">
                  <div className="flex items-center gap-2">
                    <User className="w-3.5 h-3.5 text-gray-400" />
                    <span>Seller: <strong className="text-gray-200">{listing.sellerFullName || 'Verified Seller'}</strong></span>
                  </div>
                </div>
              </div>

              {/* Purchase Action Button */}
              <div className="space-y-3 pt-2">
                <button
                  type="button"
                  onClick={handleBuyClick}
                  disabled={listing.listingStatus !== 'Verified' || isOwner}
                  className="w-full py-4 px-6 rounded-2xl bg-gradient-to-r from-[#FF5A36] to-[#FF7A59] hover:from-[#FF4820] hover:to-[#FF6B47] text-white font-extrabold text-base font-display tracking-wide shadow-xl shadow-[#FF5A36]/25 transition-all hover:scale-[1.01] active:scale-[0.99] disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer flex items-center justify-center gap-2"
                >
                  <Ticket className="w-5 h-5" />
                  <span>
                    {isOwner
                      ? 'This is your own listing'
                      : listing.listingStatus === 'Sold'
                      ? 'Sold Out'
                      : listing.listingStatus === 'Transacting'
                      ? 'Currently Reserved'
                      : `Reserve & Pay · ${formatVND(hasFeeConfig ? estimatedTotalPayment : totalBundlePrice)}`}
                  </span>
                </button>
              </div>
            </div>
          </motion.div>
        )}
      </div>

      {/* Buy Modal Integration */}
      {!isError && listing && !isCancelled && (
        <BuyTicketModal
          listing={{
            ...listing,
            privateAccessToken: listing.privateAccessToken || shareToken,
          }}
          allListings={bundleListings.map((b) => ({
            ...b,
            privateAccessToken: b.privateAccessToken || listing.privateAccessToken || shareToken,
          }))}
          isOpen={isBuyModalOpen}
          onClose={() => setIsBuyModalOpen(false)}
          onSuccess={(orderData) => {
            setIsBuyModalOpen(false);
            showToast(
              `Ticket purchased successfully! Order ID: ${orderData.orderId}. Please check your email and My Tickets.`,
              'success'
            );
            navigate('/my-tickets');
          }}
        />
      )}
    </div>
  );
};

export default PrivateListingPage;
