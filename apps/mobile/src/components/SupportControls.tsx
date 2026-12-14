import React, { useState } from 'react';
import { ActivityIndicator, Alert, Image, Modal, Platform, Pressable, StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';
import { MAX_SUPPORT_IMAGES, supportApi } from '@ticketshield/api-client';
import { SupportRequestCategory as Category, SupportRequestStatus as Status } from '@ticketshield/types';
import { Text } from './AppText';
import { theme } from '../theme';

const c = theme.colors;

export const CATEGORY_OPTIONS: { value: Category; label: string }[] = [
  { value: Category.PaymentNotReflected, label: 'Payment not reflected' },
  { value: Category.TicketLockedWhileListing, label: 'Ticket locked while listing' },
  { value: Category.EmailNotReceived, label: 'Email / ticket not received' },
  { value: Category.SellerPayoutInquiry, label: 'Seller payout inquiry' },
  { value: Category.BuyerRefundInquiry, label: 'Buyer refund inquiry' },
  { value: Category.Other, label: 'Other inquiry' },
];

export const categoryLabel = (category: Category): string =>
  CATEGORY_OPTIONS.find((opt) => opt.value === category)?.label ?? 'Other inquiry';

export const statusLabel: Record<Status, string> = {
  [Status.Open]: 'Open',
  [Status.InProgress]: 'In Progress',
  [Status.EscalatedToAdmin]: 'In Progress',
  [Status.Resolved]: 'Resolved',
  [Status.Closed]: 'Closed',
};

const statusColors: Record<Status, { bg: string; border: string; text: string }> = {
  [Status.Open]: { bg: c.infoLight, border: 'rgba(96, 165, 250, 0.35)', text: c.info },
  [Status.InProgress]: { bg: c.warningLight, border: c.warningBorder, text: c.warning },
  [Status.EscalatedToAdmin]: { bg: c.warningLight, border: c.warningBorder, text: c.warning },
  [Status.Resolved]: { bg: c.successLight, border: c.successBorder, text: c.success },
  [Status.Closed]: { bg: c.secondaryLight, border: c.border, text: c.textMuted },
};

export function StatusBadge({ status }: { status: Status }) {
  const palette = statusColors[status] ?? statusColors[Status.Open];
  return (
    <View style={[ui.badge, { backgroundColor: palette.bg, borderColor: palette.border }]}>
      <Text style={[ui.badgeText, { color: palette.text }]}>{statusLabel[status] ?? 'Open'}</Text>
    </View>
  );
}

export const dateLabel = (value?: string | null) => {
  if (!value) return '—';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '—';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(d.getHours())}:${pad(d.getMinutes())} ${pad(d.getDate())}/${pad(d.getMonth() + 1)}`;
};

export function reportError(error: unknown) {
  Alert.alert('Support', error instanceof Error ? error.message : 'Please try again.');
}

export function Action({
  title,
  onPress,
  disabled,
  primary,
  icon,
  compact,
}: {
  title: string;
  onPress: () => void;
  disabled?: boolean;
  primary?: boolean;
  icon?: keyof typeof Ionicons.glyphMap;
  compact?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        ui.button,
        compact && ui.buttonCompact,
        primary && ui.buttonPrimary,
        (disabled || pressed) && { opacity: disabled ? 0.45 : 0.8 },
      ]}
    >
      {icon && (
        <Ionicons
          name={icon}
          size={compact ? 15 : 17}
          color={primary ? '#FFFFFF' : c.text}
          style={{ marginRight: 6 }}
        />
      )}
      <Text style={[ui.buttonText, compact && { fontSize: 13 }, primary && { color: '#FFFFFF' }]}>
        {title}
      </Text>
    </Pressable>
  );
}

export function Photos({ urls, remove }: { urls: string[]; remove?: (i: number) => void }) {
  const [preview, setPreview] = useState('');
  if (!urls.length) return null;
  return (
    <View style={ui.photoRow}>
      {urls.map((uri, i) => (
        <View key={`${uri}-${i}`} style={ui.thumbWrap}>
          <Pressable accessibilityLabel="View attachment" onPress={() => setPreview(uri)}>
            <Image source={{ uri }} style={ui.thumbImage} />
          </Pressable>
          {remove && (
            <Pressable
              accessibilityLabel="Remove attachment"
              onPress={() => remove(i)}
              hitSlop={6}
              style={ui.thumbRemove}
            >
              <Ionicons name="close" size={12} color="#FFFFFF" />
            </Pressable>
          )}
        </View>
      ))}
      <Modal visible={!!preview} transparent animationType="fade" onRequestClose={() => setPreview('')}>
        <View style={ui.lightboxBackdrop}>
          <Pressable accessibilityLabel="Close preview" onPress={() => setPreview('')} style={ui.lightboxClose}>
            <Ionicons name="close" size={24} color="#FFFFFF" />
          </Pressable>
          {!!preview && <Image source={{ uri: preview }} resizeMode="contain" style={ui.lightboxImage} />}
        </View>
      </Modal>
    </View>
  );
}

export function usePhotos() {
  const [urls, setUrls] = useState<string[]>([]);
  const [uploading, setUploading] = useState(false);

  async function pick() {
    setUploading(true);
    try {
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ImagePicker.MediaTypeOptions.Images,
        quality: 0.85,
      });
      if (result.canceled) return;
      const asset = result.assets[0];
      const form = new FormData();
      const allowedTypes = ['image/jpeg', 'image/png', 'image/webp'];
      const maxBytes = 5 * 1024 * 1024;
      if (Platform.OS === 'web') {
        const image = await (await fetch(asset.uri)).blob();
        if (image.size > maxBytes) throw new Error('Choose an image under 5 MB.');
        if (!allowedTypes.includes(image.type)) throw new Error('Choose a JPG, PNG or WebP image.');
        form.append('file', new File([image], 'support.' + image.type.split('/')[1], { type: image.type }));
      } else {
        const extension = (asset.fileName || asset.uri).split(/[?#]/)[0].split('.').pop()?.toLowerCase();
        const type = asset.mimeType || (extension === 'jpg' ? 'image/jpeg' : 'image/' + extension);
        if ((asset.fileSize ?? 0) > maxBytes) throw new Error('Choose an image under 5 MB.');
        if (!allowedTypes.includes(type)) throw new Error('Choose a JPG, PNG or WebP image.');
        const nativeForm = form as FormData & {
          append(field: string, attachment: { uri: string; type: string; name: string }): void;
        };
        nativeForm.append('file', { uri: asset.uri, type, name: 'support.' + type.split('/')[1] });
      }
      const { url } = await supportApi.uploadAttachment(form);
      setUrls((current) => [...current, url]);
    } catch (error) {
      reportError(error);
    } finally {
      setUploading(false);
    }
  }

  return {
    urls,
    uploading,
    pick,
    clear: () => setUrls([]),
    thumbnails: <Photos urls={urls} remove={(i) => setUrls((old) => old.filter((_, index) => index !== i))} />,
    button: (busy: boolean) => (
      <Pressable
        accessibilityRole="button"
        disabled={busy || uploading || urls.length >= MAX_SUPPORT_IMAGES}
        onPress={pick}
        style={({ pressed }) => [
          ui.attachPill,
          (busy || uploading || urls.length >= MAX_SUPPORT_IMAGES || pressed) && { opacity: 0.55 },
        ]}
      >
        {uploading ? (
          <ActivityIndicator size="small" color={c.primary} />
        ) : (
          <Ionicons name="attach" size={16} color={c.textSecondary} />
        )}
        <Text style={ui.attachPillText}>
          {uploading ? 'Uploading...' : `Add images (${urls.length}/${MAX_SUPPORT_IMAGES})`}
        </Text>
      </Pressable>
    ),
  };
}

export const ui = StyleSheet.create({
  page: { padding: 16, gap: 14, paddingBottom: 40 },
  card: {
    backgroundColor: c.surface,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: c.border,
    padding: 14,
    gap: 8,
  },
  row: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 8 },
  button: {
    flexDirection: 'row',
    backgroundColor: c.surfaceElevated,
    borderWidth: 1,
    borderColor: c.border,
    borderRadius: 12,
    paddingHorizontal: 16,
    minHeight: 46,
    justifyContent: 'center',
    alignItems: 'center',
  },
  buttonCompact: {
    minHeight: 38,
    paddingHorizontal: 12,
    borderRadius: 10,
  },
  buttonPrimary: {
    backgroundColor: '#FF5A36',
    borderColor: '#FF5A36',
  },
  buttonText: {
    color: c.text,
    fontSize: 14,
    fontWeight: '600',
  },
  label: {
    color: c.textSecondary,
    fontSize: 12,
    fontWeight: '600',
    marginBottom: 6,
  },
  text: { fontSize: 14, color: c.text, lineHeight: 20 },
  title: { color: c.text, fontSize: 15, fontWeight: '700' },
  meta: { fontSize: 12, lineHeight: 17, color: c.textMuted },
  mono: { fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace' },
  input: {
    backgroundColor: c.inputBackground,
    borderWidth: 1,
    borderColor: c.border,
    color: c.text,
    fontSize: 14,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderRadius: 12,
    minHeight: 46,
  },
  inputFocused: {
    borderColor: '#FF5A36',
  },
  badge: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
    borderWidth: 1,
  },
  badgeText: {
    fontSize: 11,
    fontWeight: '600',
  },
  attachPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: c.surfaceElevated,
    borderWidth: 1,
    borderColor: c.border,
    borderRadius: 12,
    paddingHorizontal: 14,
    minHeight: 42,
  },
  attachPillText: {
    color: c.textSecondary,
    fontSize: 13,
    fontWeight: '500',
  },
  photoRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 4,
  },
  thumbWrap: {
    position: 'relative',
  },
  thumbImage: {
    width: 68,
    height: 68,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: c.border,
  },
  thumbRemove: {
    position: 'absolute',
    top: -6,
    right: -6,
    width: 20,
    height: 20,
    borderRadius: 10,
    backgroundColor: '#EF4444',
    justifyContent: 'center',
    alignItems: 'center',
  },
  lightboxBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.92)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  lightboxClose: {
    position: 'absolute',
    top: 48,
    right: 20,
    zIndex: 10,
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: 'rgba(255,255,255,0.16)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  lightboxImage: {
    width: '92%',
    height: '80%',
  },
});
