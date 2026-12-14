import React, { useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  TextInput,
  View,
} from 'react-native';
import { CheckCircle2, Image as ImageIcon, RefreshCw, RotateCcw, Send, XCircle } from 'lucide-react-native';
import { Stack, useLocalSearchParams } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  IMAGE_ONLY_PLACEHOLDER,
  MAX_SUPPORT_IMAGES,
  parseAttachmentUrls,
  serializeAttachmentUrls,
  supportApi,
} from '@ticketshield/api-client';
import { SupportRequestStatus as Status } from '@ticketshield/types';
import { Text } from '../../src/components/AppText';
import {
  Action,
  categoryLabel,
  dateLabel,
  Photos,
  reportError,
  StatusBadge,
  ui,
  usePhotos,
} from '../../src/components/SupportControls';
import { useAuthStore } from '../../src/stores/authStore';
import { useSupportUpdates } from '../../src/useSupportUpdates';
import { theme } from '../../src/theme';

const c = theme.colors;

function Bubble({
  mine,
  name,
  time,
  content,
  images,
}: {
  mine: boolean;
  name: string;
  time: string;
  content: string;
  images?: string | null;
}) {
  const urls = parseAttachmentUrls(images);
  const showText = content !== IMAGE_ONLY_PLACEHOLDER || !urls.length;
  return (
    <View style={[styles.bubbleGroup, mine ? styles.bubbleRight : styles.bubbleLeft]}>
      <Text style={styles.bubbleMeta}>
        {name} · {dateLabel(time)}
      </Text>
      <View style={[styles.bubble, mine ? styles.bubbleMine : styles.bubbleSupport]}>
        {showText && (
          <Text selectable style={[styles.bubbleText, mine && { color: '#FFFFFF' }]}>
            {content}
          </Text>
        )}
        <Photos urls={urls} />
      </View>
    </View>
  );
}

export default function SupportChat() {
  const { id = '' } = useLocalSearchParams<{ id: string }>();
  const userId = useAuthStore((s) => s.user?.id);
  const insets = useSafeAreaInsets();
  const scroll = useRef<ScrollView>(null);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const photos = usePhotos();

  const query = useQuery({
    queryKey: ['support', userId, id],
    queryFn: () => supportApi.getDetail(id),
    enabled: !!userId && !!id,
    gcTime: 0,
  });

  const refresh = React.useCallback(
    () => (id && userId ? query.refetch() : Promise.resolve()),
    [id, userId, query.refetch]
  );
  useSupportUpdates(refresh);

  async function send() {
    if (!text.trim() && !photos.urls.length) return;
    setBusy(true);
    try {
      await supportApi.reply(id, {
        content: text.trim() || IMAGE_ONLY_PLACEHOLDER,
        attachmentUrl: serializeAttachmentUrls(photos.urls),
      });
      setText('');
      photos.clear();
      await query.refetch();
    } catch (error) {
      reportError(error);
      void query.refetch();
    } finally {
      setBusy(false);
    }
  }

  async function act(action: 'Cancel' | 'ConfirmClosed' | 'Reopen') {
    setBusy(true);
    try {
      await supportApi.performCustomerAction(id, { action });
    } catch (error) {
      reportError(error);
    } finally {
      await query.refetch();
      setBusy(false);
    }
  }

  const request = query.data;
  const header = <Stack.Screen options={{ title: request?.code ?? 'Support' }} />;

  if (!id) {
    return (
      <View style={ui.page}>
        {header}
        <Text style={ui.text}>Request not found.</Text>
      </View>
    );
  }

  if (!request) {
    return (
      <View style={[ui.page, { flex: 1, justifyContent: 'center', alignItems: 'center' }]}>
        {header}
        {query.isError ? (
          <Action compact icon={<RefreshCw size={14} color={c.text} />} title="Unable to load chat. Retry" onPress={() => void query.refetch()} />
        ) : (
          <ActivityIndicator size="large" color={c.primary} />
        )}
      </View>
    );
  }

  const resolved = request.status === Status.Resolved;
  const closed = request.status === Status.Closed;
  const messages = request.messages.filter((m) => !m.isInternal && m.senderRole !== 'System');
  const summary = request.resolutionSummary?.trim();
  const blocked = busy || photos.uploading;
  const canSend = !blocked && (!!text.trim() || photos.urls.length > 0);

  return (
    <KeyboardAvoidingView
      style={{ flex: 1, paddingBottom: insets.bottom }}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      keyboardVerticalOffset={insets.top + 44}
    >
      {header}

      {/* Top Thread Summary Header */}
      <View style={styles.threadHeader}>
        <View style={styles.threadTopRow}>
          <View style={styles.threadBadges}>
            <StatusBadge status={request.status} />
            {!!request.paymentReference && (
              <View style={styles.refChip}>
                <Text style={[styles.refChipText, ui.mono]}>Ref: {request.paymentReference}</Text>
              </View>
            )}
          </View>
          {!closed && !resolved && (
            <Pressable
              disabled={blocked}
              onPress={() =>
                Alert.alert('Cancel this request?', 'This will close the conversation.', [
                  { text: 'Keep open', style: 'cancel' },
                  { text: 'Close request', style: 'destructive', onPress: () => void act('Cancel') },
                ])
              }
              style={styles.cancelPill}
            >
              <XCircle size={14} color={c.danger} />
              <Text style={styles.cancelPillText}>Cancel</Text>
            </Pressable>
          )}
        </View>

        <Text numberOfLines={2} style={styles.threadSubject}>
          {request.subject}
        </Text>
        <Text style={ui.meta}>
          {categoryLabel(request.category)}
          {request.autoCloseAt && !closed ? ` · Auto-closes ${dateLabel(request.autoCloseAt)}` : ''}
        </Text>
      </View>

      {/* Chat Messages */}
      <ScrollView
        ref={scroll}
        contentContainerStyle={styles.chatList}
        style={{ flex: 1 }}
        refreshControl={
          <RefreshControl
            tintColor={c.primary}
            refreshing={query.isRefetching}
            onRefresh={() => void query.refetch()}
          />
        }
        onContentSizeChange={() => scroll.current?.scrollToEnd({ animated: false })}
      >
        <Bubble
          mine
          name="You"
          time={request.createdAt}
          content={request.description}
          images={request.attachmentUrl}
        />

        <Text style={styles.receivedDivider}>Request received · {dateLabel(request.createdAt)}</Text>

        {messages.map((msg) => (
          <Bubble
            key={msg.id}
            mine={msg.senderRole === 'Customer'}
            name={msg.senderRole === 'Customer' ? 'You' : 'Support'}
            time={msg.createdAt}
            content={msg.content}
            images={msg.attachmentUrl}
          />
        ))}

        {!!summary &&
          !messages.some(
            (msg) =>
              msg.senderRole !== 'Customer' &&
              msg.senderRole !== 'System' &&
              msg.content.trim() === summary
          ) && (
            <View style={styles.resolutionCard}>
              <View style={styles.resolutionHeader}>
                <CheckCircle2 size={16} color={c.success} />
                <Text style={styles.resolutionTitle}>Resolution Summary</Text>
              </View>
              <Text selectable style={ui.text}>
                {summary}
              </Text>
            </View>
          )}

        {query.isError && (
          <Action compact icon={<RefreshCw size={14} color={c.text} />} title="Could not refresh. Retry" onPress={() => void query.refetch()} />
        )}
      </ScrollView>

      {/* Bottom Composer or Resolved Actions */}
      <View style={styles.composerWrap}>
        {resolved || closed ? (
          <View style={styles.resolvedActions}>
            {resolved && (
              <View style={{ flex: 1 }}>
                <Action
                  primary
                  compact
                  icon={<CheckCircle2 size={15} color="#FFFFFF" />}
                  disabled={busy}
                  title="Confirm Resolved"
                  onPress={() => act('ConfirmClosed')}
                />
              </View>
            )}
            {request.canReopen && (
              <View style={{ flex: 1 }}>
                <Action
                  compact
                  icon={<RotateCcw size={14} color={c.text} />}
                  disabled={busy}
                  title={resolved ? 'Still Need Help' : 'Reopen'}
                  onPress={() => act('Reopen')}
                />
              </View>
            )}
          </View>
        ) : (
          <>
            {photos.thumbnails}
            <View style={styles.composerRow}>
              <Pressable
                accessibilityLabel="Attach photo"
                disabled={blocked || photos.urls.length >= MAX_SUPPORT_IMAGES}
                onPress={photos.pick}
                style={({ pressed }) => [
                  styles.iconCircle,
                  (blocked || photos.urls.length >= MAX_SUPPORT_IMAGES || pressed) && { opacity: 0.45 },
                ]}
              >
                {photos.uploading ? (
                  <ActivityIndicator size="small" color={c.primary} />
                ) : (
                  <ImageIcon size={20} color={c.textSecondary} />
                )}
              </Pressable>

              <TextInput
                multiline
                maxLength={4000}
                editable={!busy}
                style={styles.composerInput}
                value={text}
                onChangeText={setText}
                placeholder="Write a reply..."
                placeholderTextColor={c.textPlaceholder}
              />

              <Pressable
                accessibilityLabel="Send message"
                disabled={!canSend}
                onPress={send}
                style={({ pressed }) => [
                  styles.sendCircle,
                  (!canSend || pressed) && { opacity: 0.45 },
                ]}
              >
                {busy ? (
                  <ActivityIndicator size="small" color="#FFFFFF" />
                ) : (
                  <Send size={17} color="#FFFFFF" />
                )}
              </Pressable>
            </View>
          </>
        )}
      </View>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  threadHeader: {
    backgroundColor: c.surface,
    borderBottomWidth: 1,
    borderBottomColor: c.border,
    paddingHorizontal: 16,
    paddingVertical: 12,
    gap: 6,
  },
  threadTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  threadBadges: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 6,
    flex: 1,
  },
  refChip: {
    backgroundColor: c.surfaceElevated,
    borderWidth: 1,
    borderColor: c.border,
    borderRadius: 6,
    paddingHorizontal: 7,
    paddingVertical: 2,
  },
  refChipText: {
    color: c.textSecondary,
    fontSize: 11,
  },
  cancelPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 8,
    backgroundColor: c.dangerLight,
    borderWidth: 1,
    borderColor: c.dangerBorder,
  },
  cancelPillText: {
    color: c.danger,
    fontSize: 12,
    fontWeight: '600',
  },
  threadSubject: {
    color: c.text,
    fontSize: 16,
    fontWeight: '700',
  },
  chatList: {
    padding: 16,
    gap: 12,
    paddingBottom: 24,
  },
  receivedDivider: {
    textAlign: 'center',
    color: c.textMuted,
    fontSize: 11,
    marginVertical: 4,
  },
  bubbleGroup: {
    maxWidth: '86%',
    gap: 4,
  },
  bubbleRight: {
    alignSelf: 'flex-end',
    alignItems: 'flex-end',
  },
  bubbleLeft: {
    alignSelf: 'flex-start',
    alignItems: 'flex-start',
  },
  bubbleMeta: {
    color: c.textMuted,
    fontSize: 11,
    paddingHorizontal: 4,
  },
  bubble: {
    borderRadius: 16,
    paddingHorizontal: 14,
    paddingVertical: 10,
    gap: 6,
  },
  bubbleMine: {
    backgroundColor: '#FF5A36',
    borderBottomRightRadius: 4,
  },
  bubbleSupport: {
    backgroundColor: c.surface,
    borderWidth: 1,
    borderColor: c.border,
    borderBottomLeftRadius: 4,
  },
  bubbleText: {
    color: c.text,
    fontSize: 14,
    lineHeight: 20,
  },
  resolutionCard: {
    backgroundColor: c.successLight,
    borderWidth: 1,
    borderColor: c.successBorder,
    borderRadius: 14,
    padding: 14,
    gap: 6,
    marginTop: 4,
  },
  resolutionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  resolutionTitle: {
    color: c.success,
    fontSize: 13,
    fontWeight: '700',
  },
  composerWrap: {
    backgroundColor: c.backgroundSecondary,
    borderTopWidth: 1,
    borderTopColor: c.border,
    paddingHorizontal: 12,
    paddingVertical: 10,
    gap: 8,
  },
  resolvedActions: {
    flexDirection: 'row',
    gap: 10,
  },
  composerRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 8,
  },
  iconCircle: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: c.surfaceElevated,
    borderWidth: 1,
    borderColor: c.border,
    justifyContent: 'center',
    alignItems: 'center',
  },
  composerInput: {
    flex: 1,
    backgroundColor: c.inputBackground,
    borderWidth: 1,
    borderColor: c.border,
    borderRadius: 20,
    paddingHorizontal: 14,
    paddingVertical: 10,
    color: c.text,
    fontSize: 14,
    maxHeight: 100,
    minHeight: 42,
  },
  sendCircle: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: '#FF5A36',
    justifyContent: 'center',
    alignItems: 'center',
  },
});
