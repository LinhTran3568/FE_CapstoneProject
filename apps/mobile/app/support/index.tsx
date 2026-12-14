import React from 'react';
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { ChevronRight, MessageSquare, Plus, RefreshCw, WifiOff } from 'lucide-react-native';
import { Stack, useRouter } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { supportApi } from '@ticketshield/api-client';
import { Text } from '../../src/components/AppText';
import { Action, categoryLabel, dateLabel, StatusBadge, ui } from '../../src/components/SupportControls';
import { useAuthStore } from '../../src/stores/authStore';
import { useSupportUpdates } from '../../src/useSupportUpdates';
import { theme } from '../../src/theme';

const c = theme.colors;

export default function SupportCenter() {
  const router = useRouter();
  const userId = useAuthStore((s) => s.user?.id);
  const list = useQuery({
    queryKey: ['support', userId],
    queryFn: supportApi.getMine,
    enabled: !!userId,
    gcTime: 0,
  });
  useSupportUpdates(list.refetch);

  const items = list.data ?? [];

  return (
    <ScrollView
      contentContainerStyle={ui.page}
      refreshControl={
        <RefreshControl
          tintColor={c.primary}
          refreshing={list.isRefetching}
          onRefresh={() => void list.refetch()}
        />
      }
    >
      <Stack.Screen options={{ title: 'Support Center' }} />

      <View style={styles.topRow}>
        <View style={{ flex: 1 }}>
          <Text style={styles.heading}>My Requests ({items.length})</Text>
          <Text style={ui.meta}>Track orders, tickets, refunds & payouts</Text>
        </View>
        <Action
          primary
          compact
          icon={<Plus size={15} color="#FFFFFF" />}
          title="New Request"
          onPress={() => router.push('/support/new')}
        />
      </View>

      {list.isLoading && (
        <View style={styles.centerBox}>
          <ActivityIndicator size="large" color={c.primary} />
        </View>
      )}

      {list.isError && (
        <View style={styles.emptyCard}>
          <WifiOff size={30} color={c.textMuted} />
          <Text style={ui.text}>Unable to load support requests.</Text>
          <Action compact icon={<RefreshCw size={14} color={c.text} />} title="Retry" onPress={() => void list.refetch()} />
        </View>
      )}

      {!list.isLoading && !list.isError && items.length === 0 && (
        <View style={styles.emptyCard}>
          <View style={styles.emptyIconCircle}>
            <MessageSquare size={26} color={c.primary} />
          </View>
          <Text style={ui.title}>No support requests yet</Text>
          <Text style={[ui.meta, { textAlign: 'center' }]}>
            Need help with a transfer, missing ticket email, or payout? Create a request and our team will assist you.
          </Text>
          <Action
            primary
            compact
            icon={<Plus size={15} color="#FFFFFF" />}
            title="Create Support Request"
            onPress={() => router.push('/support/new')}
          />
        </View>
      )}

      {items.map((r) => (
        <Pressable
          key={r.id}
          onPress={() => router.push({ pathname: '/support/[id]', params: { id: r.id } })}
          style={({ pressed }) => [styles.requestCard, pressed && { opacity: 0.78 }]}
        >
          <View style={styles.cardTop}>
            <Text style={[ui.meta, ui.mono]}>{r.code}</Text>
            <StatusBadge status={r.status} />
          </View>

          <Text numberOfLines={2} style={styles.subject}>
            {r.subject}
          </Text>

          <View style={styles.cardBottom}>
            <Text numberOfLines={1} style={[ui.meta, { flex: 1 }]}>
              {categoryLabel(r.category)}
            </Text>
            <Text style={ui.meta}>{dateLabel(r.updatedAt)}</Text>
            <ChevronRight size={14} color={c.textMuted} />
          </View>
        </Pressable>
      ))}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    marginBottom: 2,
  },
  heading: {
    color: c.text,
    fontSize: 17,
    fontWeight: '700',
  },
  centerBox: {
    paddingVertical: 48,
    alignItems: 'center',
  },
  emptyCard: {
    backgroundColor: c.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: c.border,
    padding: 24,
    alignItems: 'center',
    gap: 10,
    marginTop: 8,
  },
  emptyIconCircle: {
    width: 54,
    height: 54,
    borderRadius: 27,
    backgroundColor: c.primaryLight,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 4,
  },
  requestCard: {
    backgroundColor: c.surface,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: c.border,
    padding: 14,
    gap: 8,
  },
  cardTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  subject: {
    color: c.text,
    fontSize: 15,
    fontWeight: '600',
    lineHeight: 20,
  },
  cardBottom: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingTop: 4,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: c.border,
  },
});
