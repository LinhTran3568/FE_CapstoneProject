import React, { useState } from 'react';
import { Alert, Image, Modal, Platform, Pressable, StyleSheet, View } from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import { MAX_SUPPORT_IMAGES, supportApi } from '@ticketshield/api-client';
import { SupportRequestStatus as Status } from '@ticketshield/types';
import { Text } from './AppText';
import { theme } from '../theme';

const c = theme.colors;
export const statusLabel = {
  [Status.Open]: 'Received', [Status.InProgress]: 'In progress',
  [Status.EscalatedToAdmin]: 'In progress', [Status.Resolved]: 'Resolved', [Status.Closed]: 'Closed',
};
export const dateLabel = (value: string) => new Date(value).toLocaleString();
export function reportError(error: unknown) {
  Alert.alert('Support', error instanceof Error ? error.message : 'Please try again.');
}

export function Action({ title, onPress, disabled, primary }: {
  title: string; onPress: () => void; disabled?: boolean; primary?: boolean;
}) {
  return <Pressable accessibilityRole="button" disabled={disabled} onPress={onPress}
    style={({ pressed }) => [ui.button, primary && { backgroundColor: c.primary }, (disabled || pressed) && { opacity: 0.5 }]}>
    <Text style={{ color: primary ? c.onPrimary : c.text, fontWeight: '600' }}>{title}</Text>
  </Pressable>;
}

export function Photos({ urls, remove }: { urls: string[]; remove?: (i: number) => void }) {
  const [preview, setPreview] = useState('');
  if (!urls.length) return null;
  return <View style={ui.row}>
    {urls.map((uri, i) => <View key={i}>
      <Pressable accessibilityLabel="View attachment" onPress={() => setPreview(uri)}>
        <Image source={{ uri }} style={{ width: 76, height: 76, borderRadius: 8 }} />
      </Pressable>
      {remove && <Pressable onPress={() => remove(i)} hitSlop={5}><Text style={ui.meta}>Remove</Text></Pressable>}
    </View>)}
    <Modal visible={!!preview} onRequestClose={() => setPreview('')}>
      <Pressable accessibilityLabel="Close preview" onPress={() => setPreview('')} style={{ flex: 1, backgroundColor: c.background }}>
        {!!preview && <Image source={{ uri: preview }} resizeMode="contain" style={{ flex: 1 }} />}
      </Pressable>
    </Modal>
  </View>;
}

export function usePhotos() {
  const [urls, setUrls] = useState<string[]>([]);
  const [uploading, setUploading] = useState(false);
  async function pick() {
    setUploading(true);
    try {
      const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ImagePicker.MediaTypeOptions.Images, quality: 0.85 });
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
      setUrls(current => [...current, url]);
    } catch (error) { reportError(error); }
    finally { setUploading(false); }
  }
  return {
    urls, uploading, clear: () => setUrls([]),
    thumbnails: <Photos urls={urls} remove={i => setUrls(old => old.filter((_, index) => index !== i))} />,
    button: (busy: boolean) => <Action disabled={busy || uploading || urls.length >= MAX_SUPPORT_IMAGES}
      title={uploading ? 'Uploading...' : 'Add photo'} onPress={pick} />,
  };
}

export const ui = StyleSheet.create({
  page: { padding: 16, gap: 14, paddingBottom: 36 },
  card: { backgroundColor: c.surface, borderRadius: 14, padding: 14, gap: 7 },
  row: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 8 },
  button: { backgroundColor: c.surfaceHighlight, borderRadius: 10, paddingHorizontal: 14, minHeight: 44, justifyContent: 'center', alignItems: 'center' },
  text: { fontSize: 15, color: c.text, lineHeight: 21 },
  title: { color: c.text, fontSize: 16, fontWeight: '600' },
  meta: { fontSize: 12, lineHeight: 18, color: c.textSecondary },
  input: { backgroundColor: c.inputBackground, borderWidth: 1, borderColor: c.border, color: c.text, fontSize: 15, padding: 12, borderRadius: 10, minHeight: 46 },
});
