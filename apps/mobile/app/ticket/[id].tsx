import React, { useEffect, useState } from 'react';
import {
  View,
  ScrollView,
  Image,
  TouchableOpacity,
  Share,
  ActivityIndicator,
} from 'react-native';
import { Text } from '../../src/components/AppText';
import { useLocalSearchParams, useRouter, Stack } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  Calendar,
  MapPin,
  Share2,
  AlertCircle,
  QrCode,
  ShieldAlert,
  Clock,
  Check,
} from 'lucide-react-native';
import { theme } from '../../src/theme';
import type { PurchasedTicketDto } from '@ticketshield/types';
import { getDisputableTickets, mockTicketsApi, resaleListingsApi } from '@ticketshield/api-client';
import { expandPurchasedTickets, getCachedTicketDetail, getIssuedQrImageUrl, withGateStatus } from '../../src/utils/purchasedTickets';
import { PayoutStatusLine } from '../../src/components/PayoutStatusLine';
import { FintechButton } from '../../src/components/FintechButton';
import { formatEventDateTime } from '../../src/utils/format';
import { styles } from '../../src/styles/ticket-detail.styles';
import { DisputeTicketModal } from '../../src/components/DisputeTicketModal';

const STATUS_LABELS: Record<string, string> = {
  VALID: 'Valid — Ready for Admission',
  LOCKED_FOR_RESALE: 'Listed for Resale · QR Locked',
  USED: 'Checked In · Completed',
  EXPIRED: 'Expired',
  CANCELLED: 'Cancelled',
  TRANSFERRED: 'Transferred',
  PENDING_VERIFICATION: 'Pending Verification',
};

export default function TicketDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const insets = useSafeAreaInsets();

  const initialCached = getCachedTicketDetail(id);
  const [ticket, setTicket] = useState<PurchasedTicketDto | null>(initialCached);
  const [loading, setLoading] = useState(!initialCached);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [qrLoadFailed, setQrLoadFailed] = useState(false);
  const [isDisputeModalOpen, setIsDisputeModalOpen] = useState(false);

  const loadTicket = async () => {
    if (!id) {
      setLoading(false);
      return;
    }
    const cached = getCachedTicketDetail(id);
    if (cached) {
      setTicket(cached);
      setLoading(false);
    } else {
      setLoading(true);
    }
    setLoadError(null);
    try {
      const [purchasedRaw, myListingsRaw] = await Promise.all([
        resaleListingsApi.getMyPurchasedTickets(),
        resaleListingsApi.getMyListings().catch(() => []),
      ]);
      const allTickets = expandPurchasedTickets(purchasedRaw);
      const found =
        (allTickets || []).find(
          (t) => t.ticketPassCode === id || t.listingId === id || t.escrowId === id
        ) || null;

      let listingStatus: string | undefined;
      if (found?.ticketPassCode) {
        const targetCode = found.ticketPassCode.trim().toUpperCase();
        const myListings: any[] = Array.isArray(myListingsRaw)
          ? myListingsRaw
          : (myListingsRaw as any)?.data || (myListingsRaw as any)?.items || [];
        for (const listing of myListings) {
          const code = String(listing?.originalTicketCode || '').trim().toUpperCase();
          if (code !== targetCode) continue;
          const rawStatus = String(listing?.listingStatus || '').trim().toLowerCase();
          if (rawStatus === 'sold') {
            listingStatus = 'TRANSFERRED';
          } else if (
            (rawStatus === 'verified' || rawStatus === 'active' || rawStatus === 'transacting') &&
            listingStatus !== 'TRANSFERRED'
          ) {
            listingStatus = 'LOCKED_FOR_RESALE';
          }
        }
      }

      // Render immediately with Core listing lock applied; never block on organizer gate status check.
      const coreFound = found ? withGateStatus(found, listingStatus) : null;
      setTicket(coreFound);
      setLoading(false);

      if (found?.ticketPassCode && !listingStatus) {
        const liveStatuses = await mockTicketsApi
          .getTicketStatuses([found.ticketPassCode])
          .catch(() => new Map<string, string>());
        const targetCode = found.ticketPassCode.trim().toUpperCase();
        let gateStatus: string | undefined;
        liveStatuses.forEach((value, key) => {
          if (key && key.trim().toUpperCase() === targetCode) gateStatus = value;
        });
        if (gateStatus) {
          setTicket(withGateStatus(found, gateStatus));
        }
      }
    } catch (error) {
      if (!cached) {
        setLoadError(
          error instanceof Error ? error.message : 'Unable to load ticket. Check network connection.'
        );
      }
      setLoading(false);
    }
  };

  useEffect(() => {
    loadTicket();
  }, [id]);

  useEffect(() => {
    if (ticket) setQrLoadFailed(false);
  }, [ticket]);

  const handleShare = async () => {
    if (!ticket) return;
    try {
      await Share.share({
        title: 'TicketShield Pass',
        message: `I have a ticket for ${ticket.eventName} — Tier ${ticket.tierName} (${ticket.seatZone}). Open TicketShield to access the live entry pass.`,
      });
    } catch {
      // User cancelled share
    }
  };

  if (loading) {
    return (
      <View style={styles.center}>
        <ActivityIndicator size="large" color={theme.colors.primary} />
        <Text style={styles.loadingText}>Loading entry pass...</Text>
      </View>
    );
  }

  if (loadError) {
    return (
      <View style={styles.center}>
        <View style={styles.notFoundIcon}>
          <AlertCircle size={30} color={theme.colors.danger} />
        </View>
        <Text style={styles.notFoundTitle}>Unable to Load Ticket</Text>
        <Text style={styles.notFoundDesc}>{loadError}</Text>
        <FintechButton
          title="Try Again"
          onPress={loadTicket}
          variant="secondary"
          style={styles.backBtn}
        />
      </View>
    );
  }

  if (!ticket) {
    return (
      <View style={styles.center}>
        <View style={styles.notFoundIcon}>
          <AlertCircle size={30} color={theme.colors.danger} />
        </View>
        <Text style={styles.notFoundTitle}>Ticket Not Found</Text>
        <Text style={styles.notFoundDesc}>
          This ticket code does not exist or has expired.
        </Text>
        <FintechButton
          title="Back to Tickets"
          onPress={() => router.back()}
          variant="outline"
          style={styles.backBtn}
        />
      </View>
    );
  }

  // The buyer receives the digital pass as soon as payment succeeds. Escrow
  // protects the seller payout only, so it must not hide an issued QR pass.
  const isUsable = ticket.status === 'VALID' || ticket.status === 'IN_ESCROW';

  return (
    <>
      <Stack.Screen
        options={{
          title: 'Digital Pass',
          headerBackTitle: 'Back',
          headerStyle: { backgroundColor: theme.colors.background },
          headerTintColor: theme.colors.text,
          headerShadowVisible: false,
        }}
      />
      <ScrollView
        style={styles.container}
        contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 40 }]}
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.passCard}>
          <View style={styles.passHeader}>
            <Text style={styles.eventName}>{ticket.eventName}</Text>
            <Text style={styles.passCode} numberOfLines={1}>
              {ticket.ticketPassCode}
            </Text>
          </View>

          <View style={styles.metaRow}>
            <Calendar size={15} color={theme.colors.textSecondary} />
            <Text style={styles.metaText}>{formatEventDateTime(ticket.eventStartAt)}</Text>
          </View>
          <View style={styles.metaRow}>
            <MapPin size={15} color={theme.colors.textSecondary} />
            <Text style={styles.metaText}>{ticket.eventVenue}</Text>
          </View>

          <View style={styles.tearDivider}>
            <View style={styles.tearHoleLeft} />
            <View style={styles.tearLine} />
            <View style={styles.tearHoleRight} />
          </View>

          <View style={styles.qrContainer}>
            <View style={styles.qrWhiteBox}>
              {qrLoadFailed ? (
                <View style={styles.qrFallback}>
                  <QrCode size={44} color="#0C0A09" />
                  <Text style={styles.qrFallbackTitle}>Unable to display QR</Text>
                  <Text style={styles.qrFallbackHint}>
                    Present this pass code to gate staff:
                  </Text>
                  <Text style={styles.qrFallbackCode}>{ticket.ticketPassCode}</Text>
                </View>
              ) : (
                <Image
                  source={{
                    uri: getIssuedQrImageUrl(ticket),
                  }}
                  style={styles.qrImage}
                  resizeMode="contain"
                  onError={() => setQrLoadFailed(true)}
                />
              )}
            </View>

          </View>

          <View style={styles.specsGrid}>
            <View style={styles.specBox}>
              <Text style={styles.specLabel}>Tier</Text>
              <Text style={styles.specValuePrimary} numberOfLines={1}>
                {ticket.tierName}
              </Text>
            </View>
            <View style={styles.specBox}>
              <Text style={styles.specLabel}>Seat Zone</Text>
              <Text style={styles.specValue} numberOfLines={1}>
                {ticket.seatZone}
              </Text>
            </View>
            <View style={styles.specBox}>
              <Text style={styles.specLabel}>Holder</Text>
              <Text style={styles.specValue} numberOfLines={1}>
                {ticket.recipientName}
              </Text>
            </View>
            <View style={styles.specBox}>
              <Text style={styles.specLabel}>Status</Text>
              <Text style={isUsable ? styles.specValueSuccess : styles.specValueMuted}>
                {STATUS_LABELS[ticket.status] || ticket.status}
              </Text>
            </View>
          </View>

          <PayoutStatusLine type="BUY" escrowStatus={ticket.escrowStatus} unlockAt={ticket.escrowUnlockAt} />

          <TouchableOpacity style={styles.shareBtn} onPress={handleShare} activeOpacity={0.85}>
            <Share2 size={16} color={theme.colors.text} />
            <Text style={styles.shareBtnText}>Share Pass Details</Text>
          </TouchableOpacity>

          {Boolean(ticket.escrowId) && !ticket.disputeWaived && (
            ticket.status === 'USED' && !ticket.disputeId ? (
              <View
                style={[
                  styles.disputeBtn,
                  { backgroundColor: 'rgba(16, 185, 129, 0.15)', borderColor: 'rgba(16, 185, 129, 0.4)' },
                ]}
              >
                <Check size={16} color="#10B981" />
                <Text style={[styles.disputeBtnText, { color: '#10B981' }]}>
                  Checked In
                </Text>
              </View>
            ) : (ticket.status === 'VALID' || ticket.status === 'COMPLETED') && !ticket.disputeId ? null : (ticket.disputeId || getDisputableTickets(ticket).length > 0) ? (
              <TouchableOpacity
                style={[
                  styles.disputeBtn,
                  Boolean(ticket.disputeId || ticket.status === 'DISPUTED') &&
                    styles.disputeBtnActive,
                ]}
                onPress={() => {
                  setIsDisputeModalOpen(true);
                }}
                activeOpacity={0.85}
              >
                {ticket.disputeId || ticket.status === 'DISPUTED' ? (
                  <>
                    <Clock size={16} color={theme.colors.warning} />
                    <Text style={styles.disputeBtnTextActive}>
                      View Dispute Progress
                    </Text>
                  </>
                ) : (
                  <>
                    <ShieldAlert size={16} color={theme.colors.danger} />
                    <Text style={styles.disputeBtnText}>
                      Report Ticket Issue
                    </Text>
                  </>
                )}
              </TouchableOpacity>
            ) : null
          )}

          <DisputeTicketModal
            visible={isDisputeModalOpen}
            ticket={ticket}
            onClose={() => setIsDisputeModalOpen(false)}
            onDisputeSubmitted={(disputeId) => {
              setTicket((prev) =>
                prev ? { ...prev, status: 'DISPUTED', disputeId } : null
              );
            }}
          />
        </View>
      </ScrollView>
    </>
  );
}
