import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  View,
  FlatList,
  TextInput,
  TouchableOpacity,
  Modal,
  ActivityIndicator,
  Alert,
  Platform,
} from 'react-native';
import { Text } from '../../src/components/AppText';
import { useRouter, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useSafeAreaInsets, SafeAreaView } from 'react-native-safe-area-context';
import {
  Search,
  X,
  Calendar,
  MapPin,
  ArrowRight,
  AlertTriangle,
  RefreshCw,
  Ticket,
  Check,
  SlidersHorizontal,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Clock,
  Lock,
} from 'lucide-react-native';
import { useAuthStore } from '../../src/stores/authStore';
import type { ResaleListingDetailDto } from '@ticketshield/types';
import { resaleListingsApi } from '@ticketshield/api-client';
import { getCachedMarketplaceListings, setCachedMarketplaceListings } from '../../src/lib/mobileDataCache';
import { subscribeMarketplaceGroup, subscribeRealtime } from '../../src/lib/realtime';
import { theme } from '../../src/theme';
import { FintechButton } from '../../src/components/FintechButton';
import { BuyTicketBottomSheet } from '../../src/components/BuyTicketBottomSheet';
import { formatPriceAmount, formatEventDateTime } from '../../src/utils/format';
import { styles } from '../../src/styles/marketplace.styles';

type PriceBand = 'ALL' | 'UNDER_1M' | 'FROM_1M_TO_2M' | 'OVER_2M';
const LISTINGS_PER_PAGE = 6;

const PRICE_BANDS: { key: PriceBand; label: string; fullLabel: string }[] = [
  { key: 'ALL', label: 'All Prices', fullLabel: 'All Prices' },
  { key: 'UNDER_1M', label: '< 1M ₫', fullLabel: 'Under 1.000.000 ₫' },
  { key: 'FROM_1M_TO_2M', label: '1M – 2M ₫', fullLabel: '1.000.000 ₫ – 2.000.000 ₫' },
  { key: 'OVER_2M', label: '> 2M ₫', fullLabel: 'Over 2.000.000 ₫' },
];

function matchesBand(price: number, band: PriceBand): boolean {
  if (band === 'UNDER_1M') return price < 1_000_000;
  if (band === 'FROM_1M_TO_2M') return price >= 1_000_000 && price <= 2_000_000;
  if (band === 'OVER_2M') return price > 2_000_000;
  return true;
}

function listingAvailability(item: ResaleListingDetailDto, bundleItems: ResaleListingDetailDto[], user: ReturnType<typeof useAuthStore.getState>['user']) {
  const isOwnListing = Boolean(
    user && (
      (item.sellerId && user.id && item.sellerId.toLowerCase() === user.id.toLowerCase()) ||
      (item.sellerFullName && user.fullName && item.sellerFullName.trim().toLowerCase() === user.fullName.trim().toLowerCase()) ||
      ((item as any).userId && user.id && (item as any).userId.toLowerCase() === user.id.toLowerCase()) ||
      bundleItems.some(
        (b) =>
          (b.sellerId && user.id && b.sellerId.toLowerCase() === user.id.toLowerCase()) ||
          (b.sellerFullName && user.fullName && b.sellerFullName.trim().toLowerCase() === user.fullName.trim().toLowerCase()) ||
          ((b as any).userId && user.id && (b as any).userId.toLowerCase() === user.id.toLowerCase())
      )
    )
  );

  const group = bundleItems.length > 0 ? bundleItems : [item];
  const isHeldByMe = group.some((listing) => Boolean(listing.isHeldByMe));
  const isRetailBundle = group.length > 1 && item.isBundleAllOrNothing === false;

  // TC-PAY-15: a ticket held by the signed-in buyer stays open so they can return to payment.
  // For flexible ("Separately") bundles, only lock the card if every ticket is held by another buyer.
  const isReserved = isHeldByMe
    ? false
    : isRetailBundle
      ? group.every((listing) => (listing.listingStatus || '').toLowerCase() === 'transacting' && !listing.isHeldByMe)
      : group.some((listing) => (listing.listingStatus || '').toLowerCase() === 'transacting' && !listing.isHeldByMe);
  return { isOwnListing, isHeldByMe, isReserved };
}

export default function MarketplaceScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const user = useAuthStore((state) => state.user);
  const isAuthenticated = useAuthStore((state) => state.isAuthenticated);

  const [keyword, setKeyword] = useState('');
  const [debouncedKeyword, setDebouncedKeyword] = useState('');
  const [priceBand, setPriceBand] = useState<PriceBand>('ALL');
  const [isPriceModalOpen, setIsPriceModalOpen] = useState(false);
  const initialMarketplace = useMemo(() => getCachedMarketplaceListings(), []);
  const [listings, setListings] = useState<ResaleListingDetailDto[]>(initialMarketplace ?? []);
  const [loading, setLoading] = useState(initialMarketplace === null);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [currentPage, setCurrentPage] = useState(1);

  const [selectedListing, setSelectedListing] = useState<ResaleListingDetailDto | null>(null);
  const [selectedBundleItems, setSelectedBundleItems] = useState<ResaleListingDetailDto[]>([]);
  const { eventQuery, suggestedId, selection, suggestedEvent } = useLocalSearchParams<{
    suggestedEvent?: string; eventQuery?: string; suggestedId?: string; selection?: string;
  }>();
  useEffect(() => {
    if (eventQuery && selection) {
      setKeyword(eventQuery);
      setPriceBand('ALL');
      setCurrentPage(1);
    }
  }, [eventQuery, selection]);

  const handledSelection = useRef<string>();
  useFocusEffect(useCallback(() => {
    if (!selection || !suggestedId || handledSelection.current === selection) return;
    let active = true;
    async function openSuggestion() {
      const items: ResaleListingDetailDto[] = [];
      for (let page = 1; ; page++) {
        const result = await resaleListingsApi.getMarketplaceListings({
          eventId: suggestedEvent, keyword: suggestedEvent ? undefined : eventQuery, page, size: 50,
        });
        if (!active) return;
        items.push(...result.items);
        if (!result.hasNextPage) break;
      }
      handledSelection.current = selection;
      const item = items.find(ticket => ticket.listingId === suggestedId);
      if (!item) {
        Alert.alert('Ticket unavailable', 'This ticket is no longer listed.');
        return;
      }
      const bundle = item.bundleId ? items.filter(ticket => ticket.bundleId === item.bundleId) : [item];
      const { isOwnListing, isReserved } = listingAvailability(item, bundle, user);
      if (isOwnListing || isReserved) {
        Alert.alert('Ticket unavailable', isOwnListing ? 'This is your listing.' : 'This ticket is reserved.');
        return;
      }
      setSelectedListing(item);
      setSelectedBundleItems(bundle);
    }
    void openSuggestion().catch(() => {
      if (active) {
        handledSelection.current = selection;
        Alert.alert('Unable to load ticket', 'Open the ticket in Ticky to try again.');
      }
    });
    return () => { active = false; };
  }, [selection, suggestedId, suggestedEvent, eventQuery, user]));

  const latestSearchTerm = useRef('');

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedKeyword(keyword.trim()), 350);
    return () => clearTimeout(timer);
  }, [keyword]);

  useEffect(() => {
    latestSearchTerm.current = debouncedKeyword;
  }, [debouncedKeyword]);

  const loadListings = useCallback(async (term: string, silent = false) => {
    if (!silent) setLoading(true);
    setError(null);
    try {
      const res = await resaleListingsApi.getMarketplaceListings({
        keyword: term.trim() || undefined,
        size: 50,
      });
      const items = res?.items || [];
      setListings(items);
      if (!term.trim()) {
        setCachedMarketplaceListings(items);
      }
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Unable to load marketplace listings.';
      setError(message);
    } finally {
      if (!silent) setLoading(false);
    }
  }, []);

  const hasFocusedOnce = useRef(false);

  useEffect(() => {
    loadListings(debouncedKeyword, !debouncedKeyword && initialMarketplace !== null);
  }, [debouncedKeyword, loadListings, initialMarketplace]);

  useFocusEffect(
    useCallback(() => {
      if (!hasFocusedOnce.current) {
        hasFocusedOnce.current = true;
        return;
      }
      loadListings(debouncedKeyword, true);
    }, [debouncedKeyword, loadListings])
  );

  useEffect(() => {
    if (!isAuthenticated) return;

    const leaveMarketplace = subscribeMarketplaceGroup();
    const unsubChanged = subscribeRealtime('MarketplaceListingChanged', () => {
      void loadListings(latestSearchTerm.current, true);
    });

    return () => {
      unsubChanged();
      leaveMarketplace();
    };
  }, [isAuthenticated, loadListings]);

  // Group listings by bundleId to combine bundle/combo packages
  const bundleMap = useMemo(() => {
    const map = new Map<string, ResaleListingDetailDto[]>();
    for (const item of listings) {
      if (item.bundleId) {
        const group = map.get(item.bundleId) || [];
        group.push(item);
        map.set(item.bundleId, group);
      }
    }
    return map;
  }, [listings]);

  // Dedup bundle combos so only 1 representative card is displayed in the list
  const dedupedListings = useMemo(() => {
    const bundleRepresentatives = new Map<string, ResaleListingDetailDto>();
    listings.forEach((item) => {
      if (!item.bundleId || (item.bundleTotalTickets ?? 0) <= 1) return;
      const current = bundleRepresentatives.get(item.bundleId);
      if (!current || (item.listingStatus || '').toLowerCase() === 'transacting') {
        bundleRepresentatives.set(item.bundleId, item);
      }
    });
    return listings
      .filter((item) => {
        if (item.bundleId && (item.bundleTotalTickets ?? 0) > 1) {
          return bundleRepresentatives.get(item.bundleId)?.listingId === item.listingId;
        }
        return true;
      })
      .filter((item) => {
        const bundleItems = item.bundleId ? bundleMap.get(item.bundleId) || [item] : [item];
        const totalPrice =
          bundleItems.length > 1
            ? bundleItems.reduce((sum, b) => sum + (b.resalePrice || 0), 0)
            : item.resalePrice;
        return matchesBand(totalPrice, priceBand);
      });
  }, [listings, priceBand, bundleMap]);

  const totalPages = Math.max(1, Math.ceil(dedupedListings.length / LISTINGS_PER_PAGE));
  const pagedListings = useMemo(() => {
    const start = (currentPage - 1) * LISTINGS_PER_PAGE;
    const suggested = dedupedListings.find(item => item.listingId === suggestedId ||
      (item.bundleId && bundleMap.get(item.bundleId)?.some(ticket => ticket.listingId === suggestedId)));
    const ordered = suggested ? [suggested, ...dedupedListings.filter(item => item !== suggested)] : dedupedListings;
    return ordered.slice(start, start + LISTINGS_PER_PAGE);
  }, [currentPage, dedupedListings, suggestedId, bundleMap]);

  useEffect(() => {
    setCurrentPage(1);
  }, [debouncedKeyword, priceBand]);

  useEffect(() => {
    setCurrentPage((page) => Math.min(page, totalPages));
  }, [totalPages]);

  const handleRefresh = async () => {
    setRefreshing(true);
    await loadListings(debouncedKeyword, true);
    setRefreshing(false);
  };

  const resetFilters = () => {
    setPriceBand('ALL');
    setKeyword('');
  };

  const renderListing = ({ item }: { item: ResaleListingDetailDto }) => {
    const bundleItems = item.bundleId ? bundleMap.get(item.bundleId) || [item] : [item];
    // `bundleTotalTickets` is historical package metadata. Once one ticket
    // is sold separately, display and price only the listings still returned
    // by the marketplace query.
    const isBundle = bundleItems.length > 1;
    const bundleCount = bundleItems.length;

    const totalBundleResalePrice =
      isBundle
        ? bundleItems.reduce((sum, b) => sum + (b.resalePrice || 0), 0)
        : item.resalePrice;

    const totalBundleOriginalPrice =
      isBundle
        ? bundleItems.reduce((sum, b) => sum + (b.originalPrice || 0), 0)
        : item.originalPrice;

    const hasDiscount = totalBundleOriginalPrice > totalBundleResalePrice;
    const calculatedDiscountPercent = hasDiscount
      ? Math.round(((totalBundleOriginalPrice - totalBundleResalePrice) / totalBundleOriginalPrice) * 100)
      : 0;
    const discountPercentage =
      item.discountPercentage > 0 ? item.discountPercentage : calculatedDiscountPercent;

    const { isOwnListing, isHeldByMe, isReserved } = listingAvailability(item, bundleItems, user);

    const cleanSeatName = (seat?: string | null) => {
      if (!seat) return 'GA';
      if (!item.tierName) return seat;
      const stripped = seat.replace(new RegExp(`^${item.tierName}\\s*[-–•:]\\s*`, 'i'), '').trim();
      return stripped || seat;
    };

    const isRetailAllowed = isBundle && item.isBundleAllOrNothing === false;
    const seatDisplay = isBundle
      ? bundleItems.length > 1
        ? bundleItems.map((b) => cleanSeatName(b.seatZone)).join(', ')
        : `${cleanSeatName(item.seatZone)} (x${bundleCount})`
      : item.seatZone || 'General Admission';

    return (
      <TouchableOpacity
        style={styles.card}
        activeOpacity={isOwnListing || isReserved ? 1 : 0.92}
        disabled={isOwnListing || isReserved}
        onPress={() => {
          if (!isOwnListing && !isReserved) {
            setSelectedListing(item);
            setSelectedBundleItems(bundleItems);
          }
        }}
      >
        <View style={styles.ticketInfoPanel}>
          <View style={styles.ticketChipRow}>
            <View style={styles.ticketTierChip}>
              <View style={styles.ticketTierDot} />
              <Text style={styles.ticketTierText} numberOfLines={1}>{item.tierName || 'General Admission'}</Text>
            </View>
            {isBundle && (
              <View
                style={[
                  styles.ticketSaleBadge,
                  isRetailAllowed ? styles.ticketSaleBadgeSeparately : styles.ticketSaleBadgeBundle,
                ]}
              >
                <Text
                  style={[
                    styles.ticketSaleBadgeText,
                    isRetailAllowed ? styles.ticketSaleBadgeTextSeparately : styles.ticketSaleBadgeTextBundle,
                  ]}
                  numberOfLines={1}
                >
                  {isRetailAllowed ? 'Separately' : 'Bundle'} · {bundleCount} {bundleCount === 1 ? 'ticket' : 'tickets'}
                </Text>
              </View>
            )}
          </View>
          <Text style={styles.ticketEventName} numberOfLines={2}>{item.eventName}</Text>

          <View style={styles.ticketDetailRow}>
            <Ticket size={13} color={theme.colors.warning} />
            <Text style={styles.ticketDetailEmphasis} numberOfLines={1}>
              {seatDisplay}
            </Text>
          </View>
          <View style={styles.ticketDetailRow}>
            <Calendar size={13} color={theme.colors.textMuted} />
            <Text style={styles.ticketDetailText} numberOfLines={1}>{formatEventDateTime(item.eventStartAt)}</Text>
          </View>
          <View style={styles.ticketDetailRow}>
            <MapPin size={13} color={theme.colors.textMuted} />
            <Text style={styles.ticketDetailText} numberOfLines={1}>{item.eventVenue}</Text>
          </View>
          <Text style={styles.ticketSellerText} numberOfLines={1}>Seller: {item.sellerFullName || 'Verified seller'}</Text>

          {isHeldByMe && (
            <View style={[styles.reservedBadge, { borderColor: 'rgba(56, 189, 248, 0.5)', backgroundColor: 'rgba(8, 47, 73, 0.9)' }]}>
              <Clock size={11} color="#38BDF8" />
              <Text style={[styles.reservedBadgeText, { color: '#E0F2FE' }]}>Reserved by you</Text>
            </View>
          )}
          {!isHeldByMe && isReserved && (
            <View style={styles.reservedBadge}>
              <Lock size={11} color={theme.colors.warning} />
              <Text style={styles.reservedBadgeText}>Reserved by another buyer</Text>
            </View>
          )}
        </View>

        <View style={styles.ticketDivider}>
          <View style={styles.ticketNotchTop} />
          <View style={styles.ticketNotchBottom} />
        </View>

        <View style={styles.ticketPricePanel}>
          <View style={styles.ticketPriceHeaderRow}>
            <Text style={styles.ticketPriceLabel}>{isBundle ? 'Total Price' : 'Price'}</Text>
            {isBundle && (
              <View style={styles.ticketCountBadge}>
                <Text style={styles.ticketCountBadgeText}>x{bundleCount}</Text>
              </View>
            )}
          </View>
          {hasDiscount && <Text style={styles.ticketOriginalPrice}>{formatPriceAmount(totalBundleOriginalPrice)}</Text>}
          <Text style={styles.ticketPriceValue} numberOfLines={1}>{formatPriceAmount(totalBundleResalePrice)}</Text>
          <Text style={styles.ticketPriceCurrency}>VND</Text>
          <View style={[styles.ticketCta, (isOwnListing || isReserved) && styles.ticketCtaDisabled]}>
            {isOwnListing || isReserved ? <Lock size={13} color={theme.colors.textMuted} /> : null}
            <Text style={[styles.ticketCtaText, (isOwnListing || isReserved) && styles.ticketCtaDisabledText]} numberOfLines={1}>
              {isHeldByMe ? 'Continue' : isReserved ? 'Reserved' : isOwnListing ? 'Your ticket' : isBundle ? 'Choose' : 'Buy'}
            </Text>
            {!isOwnListing && !isReserved && <ArrowRight size={14} color={theme.colors.onPrimary} />}
          </View>
        </View>
      </TouchableOpacity>
    );
  };

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <View style={styles.header}>
        <View>
          <Text style={styles.title}>Marketplace</Text>
        </View>
        <TouchableOpacity
          style={styles.refreshButton}
          onPress={handleRefresh}
          accessibilityRole="button"
          accessibilityLabel="Refresh listings"
        >
          <RefreshCw size={18} color={theme.colors.textSecondary} />
        </TouchableOpacity>
      </View>

      <View style={styles.searchBar}>
        <Search size={18} color={theme.colors.textMuted} />
        <TextInput
          style={styles.searchInput}
          placeholder="Search events, artists, venues..."
          placeholderTextColor={theme.colors.textPlaceholder}
          value={keyword}
          onChangeText={setKeyword}
          returnKeyType="search"
          autoCapitalize="none"
          autoCorrect={false}
        />
        {keyword.length > 0 && (
          <TouchableOpacity
            style={styles.clearButton}
            onPress={() => setKeyword('')}
            accessibilityRole="button"
            accessibilityLabel="Clear search"
          >
            <X size={16} color={theme.colors.textSecondary} />
          </TouchableOpacity>
        )}
      </View>

      <View style={styles.priceFilterRow}>
        <TouchableOpacity
          style={[
            styles.priceTriggerPill,
            priceBand !== 'ALL' && styles.priceTriggerPillActive,
          ]}
          onPress={() => setIsPriceModalOpen(true)}
          activeOpacity={0.8}
          accessibilityRole="button"
          accessibilityLabel="Filter by price"
        >
          <SlidersHorizontal
            size={13}
            color={priceBand !== 'ALL' ? theme.colors.onPrimary : theme.colors.primary}
          />
          <Text
            style={[
              styles.priceTriggerText,
              priceBand !== 'ALL' && styles.priceTriggerTextActive,
            ]}
          >
            {priceBand === 'ALL'
              ? 'Price'
              : PRICE_BANDS.find((b) => b.key === priceBand)?.label || 'Price'}
          </Text>
          <ChevronDown
            size={13}
            color={priceBand !== 'ALL' ? theme.colors.onPrimary : theme.colors.textMuted}
          />
        </TouchableOpacity>
      </View>

      {loading ? (
        <View style={styles.stateBox}>
          <ActivityIndicator size="large" color={theme.colors.primary} />
          <Text style={styles.stateText}>Loading marketplace...</Text>
        </View>
      ) : error ? (
        <View style={styles.stateBox}>
          <View style={styles.stateIcon}>
            <AlertTriangle size={26} color={theme.colors.danger} />
          </View>
          <Text style={styles.stateTitle}>Unable to load marketplace</Text>
          <Text style={styles.stateText}>{error}</Text>
          <View style={styles.stateAction}>
            <FintechButton
              title="Try Again"
              onPress={() => loadListings(debouncedKeyword)}
              variant="secondary"
            />
          </View>
        </View>
      ) : (
        <FlatList
          data={pagedListings}
          keyExtractor={(item) => item.listingId}
          renderItem={renderListing}
          initialNumToRender={6}
          maxToRenderPerBatch={6}
          windowSize={5}
          removeClippedSubviews={Platform.OS === 'android'}
          contentContainerStyle={styles.listContent}
          showsVerticalScrollIndicator={false}
          refreshing={refreshing}
          onRefresh={handleRefresh}
          ListHeaderComponent={
            <View style={styles.listHeader}>
              <Text style={styles.resultCount}>
                {dedupedListings.length} {dedupedListings.length === 1 ? 'listing' : 'listings'} available
              </Text>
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
                  accessibilityLabel="Previous marketplace page"
                >
                  <ChevronLeft size={16} color={currentPage === 1 ? theme.colors.textMuted : theme.colors.text} />
                </TouchableOpacity>
                <Text style={styles.pageText}>Page {currentPage} / {totalPages}</Text>
                <TouchableOpacity
                  style={[styles.pageButton, currentPage === totalPages && styles.pageButtonDisabled]}
                  onPress={() => setCurrentPage((page) => Math.min(totalPages, page + 1))}
                  disabled={currentPage === totalPages}
                  accessibilityRole="button"
                  accessibilityLabel="Next marketplace page"
                >
                  <ChevronRight size={16} color={currentPage === totalPages ? theme.colors.textMuted : theme.colors.text} />
                </TouchableOpacity>
              </View>
            ) : null
          }
          ListEmptyComponent={
            <View style={styles.stateBox}>
              <View style={styles.stateIcon}>
                <Ticket size={26} color={theme.colors.textMuted} />
              </View>
              <Text style={styles.stateTitle}>No tickets found</Text>
              <Text style={styles.stateText}>
                Try searching with different keywords or adjust your price filter.
              </Text>
              <View style={styles.stateAction}>
                <FintechButton title="Reset Filters" onPress={resetFilters} variant="secondary" />
              </View>
            </View>
          }
        />
      )}

      {/* Unified Price Filter Modal Sheet */}
      <Modal
        visible={isPriceModalOpen}
        animationType="slide"
        transparent
        onRequestClose={() => setIsPriceModalOpen(false)}
      >
        <View style={styles.modalBackdrop}>
          <View style={[styles.modalSheet, { paddingBottom: insets.bottom + theme.spacing.lg }]}>
            <View style={styles.sheetHandle} />
            <View style={styles.sheetHeader}>
              <View>
                <Text style={styles.sheetTitle}>Filter by Price</Text>
                <Text style={styles.sheetSubtitle}>Show tickets within your budget</Text>
              </View>
              <TouchableOpacity
                style={styles.closeButton}
                onPress={() => setIsPriceModalOpen(false)}
                accessibilityRole="button"
                accessibilityLabel="Close price filter"
              >
                <X size={20} color={theme.colors.textSecondary} />
              </TouchableOpacity>
            </View>

            <View style={styles.priceModalOptions}>
              {PRICE_BANDS.map((band) => {
                const isSelected = priceBand === band.key;
                return (
                  <TouchableOpacity
                    key={band.key}
                    style={[
                      styles.priceOptionItem,
                      isSelected && styles.priceOptionItemSelected,
                    ]}
                    onPress={() => {
                      setPriceBand(band.key);
                      setIsPriceModalOpen(false);
                    }}
                    activeOpacity={0.8}
                  >
                    <Text
                      style={[
                        styles.priceOptionText,
                        isSelected && styles.priceOptionTextSelected,
                      ]}
                    >
                      {band.fullLabel}
                    </Text>
                    {isSelected && (
                      <Check size={18} color={theme.colors.primary} />
                    )}
                  </TouchableOpacity>
                );
              })}
            </View>

            {priceBand !== 'ALL' && (
              <View style={{ marginTop: theme.spacing.md }}>
                <FintechButton
                  title="Clear Price Filter"
                  variant="outline"
                  onPress={() => {
                    setPriceBand('ALL');
                    setIsPriceModalOpen(false);
                  }}
                />
              </View>
            )}
          </View>
        </View>
      </Modal>

      <BuyTicketBottomSheet
        visible={!!selectedListing}
        listing={selectedListing}
        bundleItems={selectedBundleItems}
        onClose={() => {
          setSelectedListing(null);
          setSelectedBundleItems([]);
        }}
      />
    </SafeAreaView>
  );
}
