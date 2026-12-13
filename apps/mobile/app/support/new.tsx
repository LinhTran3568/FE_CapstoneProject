import React, { useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, TextInput, View } from 'react-native';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { ordersApi, serializeAttachmentUrls, supportApi } from '@ticketshield/api-client';
import { SupportRequestCategory as Category } from '@ticketshield/types';
import { Text } from '../../src/components/AppText';
import { Action, reportError, ui, usePhotos } from '../../src/components/SupportControls';
import { useAuthStore } from '../../src/stores/authStore';
import { theme } from '../../src/theme';

const categories: [Category, string][] = [
  [Category.PaymentNotReflected, 'Payment not received'],
  [Category.TicketLockedWhileListing, 'Ticket locked while listing'],
  [Category.EmailNotReceived, 'Missing email'],
  [Category.SellerPayoutInquiry, 'Seller payout'],
  [Category.BuyerRefundInquiry, 'Refund'],
  [Category.Other, 'Other'],
];

export default function NewRequest() {
  const params = useLocalSearchParams<{ order?: string; event?: string; ref?: string }>();
  const router = useRouter();
  const userId = useAuthStore(s => s.user?.id);
  const [category, setCategory] = useState(Category.Other);
  const [subject, setSubject] = useState('');
  const [description, setDescription] = useState('');
  const [order, setOrder] = useState(params.order ?? '');
  const [reference, setReference] = useState('');
  const [choosing, setChoosing] = useState(false);
  const [busy, setBusy] = useState(false);
  const photos = usePhotos();
  const orders = useQuery({
    queryKey: ['supportOrders', userId], enabled: !!userId, gcTime: 0,
    queryFn: async () => (await ordersApi.getMyOrders({ page: 1, size: 20 })).orders.items,
  });
  const selected = orders.data?.find(o => o.orderId === order);
  const manual = order === 'manual';
  const prompt = theme.colors.textPlaceholder;
  function choose(id: string) { setOrder(id); setChoosing(false); }
  async function submit() {
    setBusy(true);
    try {
      const created = await supportApi.create({
        category, subject: subject.trim(), description: description.trim(),
        relatedEscrowId: manual || !order ? null : order,
        paymentReference: (manual ? reference.trim() : selected?.paymentReference ?? (params.order === order ? params.ref : null)) || null,
        attachmentUrl: serializeAttachmentUrls(photos.urls),
      });
      router.replace({ pathname: '/support/[id]', params: { id: created.id } });
    } catch (error) { reportError(error); }
    finally { setBusy(false); }
  }
  return <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
    <Stack.Screen options={{ title: 'New request' }} />
    <ScrollView contentContainerStyle={ui.page} keyboardShouldPersistTaps="handled">
      <Text style={ui.title}>Category</Text>
      <View style={ui.row}>{categories.map(([id, label]) =>
        <Action key={id} title={label} primary={category === id} onPress={() => setCategory(id)} />)}</View>
      <Text style={ui.title}>Related order (optional)</Text>
      <Action title={manual ? 'Enter reference' : selected ? selected.eventName + ' · ' + selected.orderCode :
        order ? params.event || params.ref || 'Selected order' : 'Select order'} onPress={() => setChoosing(!choosing)} />
      {choosing && <View style={ui.card}>
        <Action title="No linked order" onPress={() => choose('')} />
        <Action title="Enter reference" onPress={() => choose('manual')} />
        {orders.isLoading && <Text style={ui.meta}>Loading orders...</Text>}
        {orders.isError && <Action title="Retry loading orders" onPress={() => void orders.refetch()} />}
        {orders.data?.map(o => <Action key={o.orderId} title={o.eventName + ' · ' + o.orderCode}
          primary={order === o.orderId} onPress={() => choose(o.orderId)} />)}
      </View>}
      {manual && <TextInput style={ui.input} value={reference} onChangeText={setReference}
        placeholder="Payment reference" placeholderTextColor={prompt} autoCapitalize="characters" />}
      <TextInput style={ui.input} value={subject} onChangeText={setSubject} placeholder="Subject"
        placeholderTextColor={prompt} maxLength={200} />
      <TextInput multiline textAlignVertical="top" style={[ui.input, { minHeight: 125 }]} value={description}
        onChangeText={setDescription} placeholder="Describe your issue" placeholderTextColor={prompt} maxLength={4000} />
      {photos.thumbnails}
      {photos.button(busy)}
      <Action primary title={busy ? 'Submitting...' : 'Submit request'} onPress={submit}
        disabled={busy || photos.uploading || !subject.trim() || !description.trim()} />
    </ScrollView>
  </KeyboardAvoidingView>;
}
