import React, { useRef, useState } from 'react';
import { ActivityIndicator, Alert, KeyboardAvoidingView, Platform, RefreshControl, ScrollView, TextInput, View } from 'react-native';
import { Stack, useLocalSearchParams } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { IMAGE_ONLY_PLACEHOLDER, parseAttachmentUrls, serializeAttachmentUrls, supportApi } from '@ticketshield/api-client';
import { SupportRequestStatus as Status } from '@ticketshield/types';
import { Text } from '../../src/components/AppText';
import { Action, dateLabel, Photos, reportError, statusLabel, ui, usePhotos } from '../../src/components/SupportControls';
import { useAuthStore } from '../../src/stores/authStore';
import { useSupportUpdates } from '../../src/useSupportUpdates';
import { theme } from '../../src/theme';

function Bubble({ mine, name, time, content, images }: {
  mine: boolean; name: string; time: string; content: string; images?: string | null;
}) {
  const urls = parseAttachmentUrls(images);
  return <View style={[ui.card, { alignSelf: mine ? 'flex-end' : 'flex-start', maxWidth: '88%' },
    mine && { backgroundColor: theme.colors.primaryLight }]}>
    <Text style={ui.meta}>{name} · {dateLabel(time)}</Text>
    {(content !== IMAGE_ONLY_PLACEHOLDER || !urls.length) && <Text selectable style={ui.text}>{content}</Text>}
    <Photos urls={urls} />
  </View>;
}

export default function SupportChat() {
  const { id = '' } = useLocalSearchParams<{ id: string }>();
  const userId = useAuthStore(s => s.user?.id);
  const insets = useSafeAreaInsets();
  const scroll = useRef<ScrollView>(null);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const photos = usePhotos();
  const query = useQuery({
    queryKey: ['support', userId, id], queryFn: () => supportApi.getDetail(id),
    enabled: !!userId && !!id, gcTime: 0,
  });
  const refresh = React.useCallback(() => id && userId ? query.refetch() : Promise.resolve(), [id, userId, query.refetch]);
  useSupportUpdates(refresh);
  async function send() {
    setBusy(true);
    try {
      await supportApi.reply(id, {
        content: text.trim() || IMAGE_ONLY_PLACEHOLDER,
        attachmentUrl: serializeAttachmentUrls(photos.urls),
      });
      setText('');
      photos.clear();
      await query.refetch();
    } catch (error) { reportError(error); void query.refetch(); }
    finally { setBusy(false); }
  }
  async function act(action: 'Cancel' | 'ConfirmClosed' | 'Reopen') {
    setBusy(true);
    try {
      await supportApi.performCustomerAction(id, { action });
    } catch (error) { reportError(error); }
    finally { await query.refetch(); setBusy(false); }
  }
  const request = query.data;
  const header = <Stack.Screen options={{ title: request?.code ?? 'Support' }} />;
  if (!id) return <View style={ui.page}>{header}<Text style={ui.text}>Request not found.</Text></View>;
  if (!request) return <View style={ui.page}>{header}
    {query.isError ? <Action title="Unable to load chat. Retry" onPress={() => void query.refetch()} /> : <ActivityIndicator />}
  </View>;
  const resolved = request.status === Status.Resolved;
  const closed = request.status === Status.Closed;
  const messages = request.messages.filter(m => !m.isInternal && m.senderRole !== 'System');
  const summary = request.resolutionSummary?.trim();
  const blocked = busy || photos.uploading;
  return <KeyboardAvoidingView style={{ flex: 1, paddingBottom: insets.bottom }}
    behavior={Platform.OS === 'ios' ? 'padding' : undefined} keyboardVerticalOffset={insets.top + 44}>
    {header}
    <View style={[ui.card, { borderRadius: 0 }]}>
      <Text numberOfLines={2} style={ui.title}>{request.subject}</Text>
      <Text style={ui.meta}>{statusLabel[request.status]}{request.paymentReference ? ' · ' + request.paymentReference : ''}</Text>
      {!!request.autoCloseAt && !closed && <Text style={ui.meta}>Closes {dateLabel(request.autoCloseAt)} if inactive</Text>}
      {!closed && !resolved && <Text accessibilityRole="button" style={{ color: theme.colors.primary }}
        onPress={() => !blocked && Alert.alert('Cancel this request?', 'This will close the conversation.', [
          { text: 'Keep open', style: 'cancel' },
          { text: 'Close request', style: 'destructive', onPress: () => void act('Cancel') },
        ])}>Cancel request</Text>}
    </View>
    <ScrollView ref={scroll} contentContainerStyle={ui.page} style={{ flex: 1 }}
      refreshControl={<RefreshControl refreshing={query.isRefetching} onRefresh={() => void query.refetch()} />}
      onContentSizeChange={() => scroll.current?.scrollToEnd({ animated: false })}>
      <Bubble mine name="You" time={request.createdAt} content={request.description} images={request.attachmentUrl} />
      {messages.map(msg => <Bubble key={msg.id} mine={msg.senderRole === 'Customer'}
        name={msg.senderRole === 'Customer' ? 'You' : msg.senderName || 'Support'}
        time={msg.createdAt} content={msg.content} images={msg.attachmentUrl} />)}
      {!!summary && !messages.some(msg => (msg.senderRole === 'Admin' || msg.senderRole === 'Moderator') &&
        msg.content.trim() === summary) &&
        <View style={ui.card}><Text style={ui.title}>Resolution</Text><Text selectable style={ui.text}>{summary}</Text></View>}
      {query.isError && <Action title="Could not refresh. Retry" onPress={() => void query.refetch()} />}
    </ScrollView>
    <View style={{ padding: 12, gap: 8 }}>
      {resolved || closed ? <>
        {resolved && <Action primary disabled={busy} title="Confirm Resolved" onPress={() => act('ConfirmClosed')} />}
        {request.canReopen && <Action disabled={busy} title={resolved ? 'Still Need Help' : 'Reopen'} onPress={() => act('Reopen')} />}
      </> : <>
        {photos.thumbnails}
        <TextInput multiline maxLength={4000} editable={!busy} style={[ui.input, { maxHeight: 100 }]} value={text}
          onChangeText={setText} placeholder="Message" placeholderTextColor={theme.colors.textPlaceholder} />
        <View style={ui.row}>
          {photos.button(busy)}
          <Action primary title="Send" disabled={blocked || (!text.trim() && !photos.urls.length)} onPress={send} />
        </View>
      </>}
    </View>
  </KeyboardAvoidingView>;
}
