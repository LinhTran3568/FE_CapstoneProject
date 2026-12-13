import React from 'react';
import { ActivityIndicator, Pressable, RefreshControl, ScrollView } from 'react-native';
import { Stack, useRouter } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { supportApi } from '@ticketshield/api-client';
import { Text } from '../../src/components/AppText';
import { Action, dateLabel, statusLabel, ui } from '../../src/components/SupportControls';
import { useAuthStore } from '../../src/stores/authStore';
import { useSupportUpdates } from '../../src/useSupportUpdates';

export default function SupportCenter() {
  const router = useRouter();
  const userId = useAuthStore(s => s.user?.id);
  const list = useQuery({
    queryKey: ['support', userId], queryFn: supportApi.getMine, enabled: !!userId, gcTime: 0,
  });
  useSupportUpdates(list.refetch);
  return <ScrollView contentContainerStyle={ui.page}
    refreshControl={<RefreshControl refreshing={list.isRefetching} onRefresh={() => void list.refetch()} />}>
    <Stack.Screen options={{ title: 'Support Center' }} />
    <Action primary title="New request" onPress={() => router.push('/support/new')} />
    {list.isLoading && <ActivityIndicator />}
    {list.isError && <Action title="Unable to load requests. Retry" onPress={() => void list.refetch()} />}
    {list.data?.length === 0 && <Text style={ui.meta}>No support requests yet.</Text>}
    {list.data?.map(r => <Pressable key={r.id} style={ui.card}
      onPress={() => router.push({ pathname: '/support/[id]', params: { id: r.id } })}>
      <Text style={ui.meta}>{r.code} · {statusLabel[r.status]}</Text>
      <Text style={ui.title}>{r.subject}</Text>
      <Text style={ui.meta}>{dateLabel(r.updatedAt)}</Text>
    </Pressable>)}
  </ScrollView>;
}
