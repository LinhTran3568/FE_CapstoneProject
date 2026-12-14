import React, { useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  TextInput,
  View,
} from 'react-native';
import { Check, ChevronDown, ChevronUp, X } from 'lucide-react-native';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { ordersApi, serializeAttachmentUrls, supportApi } from '@ticketshield/api-client';
import { SupportRequestCategory as Category } from '@ticketshield/types';
import { Text } from '../../src/components/AppText';
import {
  Action,
  CATEGORY_OPTIONS,
  categoryLabel,
  reportError,
  ui,
  usePhotos,
} from '../../src/components/SupportControls';
import { useAuthStore } from '../../src/stores/authStore';
import { theme } from '../../src/theme';

const c = theme.colors;

const CATEGORY_KEY_MAP: Record<string, Category> = {
  paymentnotreflected: Category.PaymentNotReflected,
  ticketlockedwhilelisting: Category.TicketLockedWhileListing,
  emailnotreceived: Category.EmailNotReceived,
  sellerpayoutinquiry: Category.SellerPayoutInquiry,
  buyerrefundinquiry: Category.BuyerRefundInquiry,
  other: Category.Other,
};

function parseCategoryParam(raw?: string): Category {
  if (!raw) return Category.PaymentNotReflected;
  const key = raw.trim().toLowerCase();
  if (key in CATEGORY_KEY_MAP) return CATEGORY_KEY_MAP[key];
  const asNum = Number(raw);
  if (!Number.isNaN(asNum) && CATEGORY_OPTIONS.some((o) => o.value === asNum)) {
    return asNum as Category;
  }
  return Category.Other;
}

export default function NewRequest() {
  const params = useLocalSearchParams<{ order?: string; event?: string; ref?: string; category?: string }>();
  const router = useRouter();
  const userId = useAuthStore((s) => s.user?.id);

  const [category, setCategory] = useState<Category>(() => parseCategoryParam(params.category));
  const [subject, setSubject] = useState('');
  const [description, setDescription] = useState('');
  const [order, setOrder] = useState(params.order ?? '');
  const [reference, setReference] = useState('');
  const [picker, setPicker] = useState<null | 'category' | 'order'>(null);
  const [focusedField, setFocusedField] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const photos = usePhotos();
  const orders = useQuery({
    queryKey: ['supportOrders', userId],
    enabled: !!userId,
    gcTime: 0,
    queryFn: async () => (await ordersApi.getMyOrders({ page: 1, size: 20 })).orders.items,
  });

  const orderList = orders.data ?? [];
  const selected = orderList.find((o) => o.orderId === order);
  const manual = order === 'manual';
  const prompt = c.textPlaceholder;

  const selectedOrderCode = selected
    ? selected.tickets?.[0]?.ticketCode ||
      selected.ticketCode ||
      selected.paymentReference ||
      selected.orderCode
    : '';

  const orderTriggerText = orders.isLoading
    ? 'Loading orders...'
    : manual
    ? 'Manual transfer reference'
    : selected
    ? `${selectedOrderCode} · ${selected.eventName}`
    : order
    ? params.event || params.ref || 'Selected order'
    : 'None (general inquiry)';

  function chooseOrder(id: string) {
    setOrder(id);
    if (id !== 'manual') {
      const found = orderList.find((o) => o.orderId === id);
      setReference(found?.paymentReference ?? '');
    }
    setPicker(null);
  }

  async function submit() {
    if (!subject.trim() || !description.trim()) return;
    setBusy(true);
    try {
      const created = await supportApi.create({
        category,
        subject: subject.trim(),
        description: description.trim(),
        relatedEscrowId: manual || !order ? null : order,
        paymentReference:
          (manual
            ? reference.trim()
            : selected?.paymentReference ?? (params.order === order ? params.ref : null)) || null,
        attachmentUrl: serializeAttachmentUrls(photos.urls),
      });
      router.replace({ pathname: '/support/[id]', params: { id: created.id } });
    } catch (error) {
      reportError(error);
    } finally {
      setBusy(false);
    }
  }

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <Stack.Screen options={{ title: 'Create Support Request' }} />

      <ScrollView contentContainerStyle={ui.page} keyboardShouldPersistTaps="handled">
        {/* Category Dropdown */}
        <View>
          <Text style={ui.label}>Category</Text>
          <Pressable
            onPress={() => setPicker('category')}
            style={[styles.selectTrigger, picker === 'category' && styles.selectTriggerActive]}
          >
            <Text numberOfLines={1} style={styles.selectText}>
              {categoryLabel(category)}
            </Text>
            {picker === 'category' ? (
              <ChevronUp size={18} color="#FF5A36" />
            ) : (
              <ChevronDown size={18} color={c.textMuted} />
            )}
          </Pressable>
        </View>

        {/* Related Order Dropdown */}
        <View>
          <Text style={ui.label}>Related Order (optional)</Text>
          <Pressable
            onPress={() => setPicker('order')}
            style={[styles.selectTrigger, picker === 'order' && styles.selectTriggerActive]}
          >
            <Text
              numberOfLines={1}
              style={[
                styles.selectText,
                !selected && !manual && !order && { color: c.textMuted },
              ]}
            >
              {orderTriggerText}
            </Text>
            {picker === 'order' ? (
              <ChevronUp size={18} color="#FF5A36" />
            ) : (
              <ChevronDown size={18} color={c.textMuted} />
            )}
          </Pressable>

          {manual && (
            <TextInput
              style={[
                ui.input,
                { marginTop: 8 },
                focusedField === 'ref' && ui.inputFocused,
              ]}
              value={reference}
              onChangeText={setReference}
              onFocus={() => setFocusedField('ref')}
              onBlur={() => setFocusedField(null)}
              placeholder="e.g. TS1234ABCD"
              placeholderTextColor={prompt}
              autoCapitalize="characters"
            />
          )}
        </View>

        {/* Subject */}
        <View>
          <Text style={ui.label}>Subject</Text>
          <TextInput
            style={[ui.input, focusedField === 'subject' && ui.inputFocused]}
            value={subject}
            onChangeText={setSubject}
            onFocus={() => setFocusedField('subject')}
            onBlur={() => setFocusedField(null)}
            placeholder="Short summary of the issue"
            placeholderTextColor={prompt}
            maxLength={180}
          />
        </View>

        {/* Description */}
        <View>
          <Text style={ui.label}>Description</Text>
          <TextInput
            multiline
            textAlignVertical="top"
            style={[
              ui.input,
              { minHeight: 120 },
              focusedField === 'desc' && ui.inputFocused,
            ]}
            value={description}
            onChangeText={setDescription}
            onFocus={() => setFocusedField('desc')}
            onBlur={() => setFocusedField(null)}
            placeholder="Include ticket code, transfer time, or attach screenshots below."
            placeholderTextColor={prompt}
            maxLength={4000}
          />
        </View>

        {/* Photo Thumbnails */}
        {photos.thumbnails}

        {/* Bottom Action Bar (same layout as Web) */}
        <View style={styles.footerRow}>
          {photos.button(busy)}
          <View style={{ flex: 1 }}>
            <Action
              primary
              title={busy ? 'Submitting...' : 'Submit Request'}
              onPress={submit}
              disabled={busy || photos.uploading || !subject.trim() || !description.trim()}
            />
          </View>
        </View>
      </ScrollView>

      {/* Category Bottom-Sheet Modal */}
      <Modal
        visible={picker === 'category'}
        transparent
        animationType="fade"
        onRequestClose={() => setPicker(null)}
      >
        <Pressable style={styles.sheetBackdrop} onPress={() => setPicker(null)}>
          <Pressable style={styles.sheetCard} onPress={() => {}}>
            <View style={styles.sheetHeader}>
              <Text style={styles.sheetTitle}>Select Category</Text>
              <Pressable onPress={() => setPicker(null)} hitSlop={8}>
                <X size={20} color={c.textMuted} />
              </Pressable>
            </View>
            <ScrollView style={{ maxHeight: 340 }}>
              {CATEGORY_OPTIONS.map((opt) => {
                const active = opt.value === category;
                return (
                  <Pressable
                    key={opt.value}
                    onPress={() => {
                      setCategory(opt.value);
                      setPicker(null);
                    }}
                    style={[styles.optionRow, active && styles.optionRowActive]}
                  >
                    <Text style={[styles.optionLabel, active && styles.optionLabelActive]}>
                      {opt.label}
                    </Text>
                    {active && <Check size={17} color="#FF5A36" />}
                  </Pressable>
                );
              })}
            </ScrollView>
          </Pressable>
        </Pressable>
      </Modal>

      {/* Related Order Bottom-Sheet Modal (Web-parity 2-line cards!) */}
      <Modal
        visible={picker === 'order'}
        transparent
        animationType="fade"
        onRequestClose={() => setPicker(null)}
      >
        <Pressable style={styles.sheetBackdrop} onPress={() => setPicker(null)}>
          <Pressable style={styles.sheetCard} onPress={() => {}}>
            <View style={styles.sheetHeader}>
              <Text style={styles.sheetTitle}>Related Order (optional)</Text>
              <Pressable onPress={() => setPicker(null)} hitSlop={8}>
                <X size={20} color={c.textMuted} />
              </Pressable>
            </View>

            <ScrollView style={{ maxHeight: 380 }}>
              {/* None option */}
              <Pressable
                onPress={() => chooseOrder('')}
                style={[styles.optionRow, order === '' && styles.optionRowActive]}
              >
                <Text style={[styles.optionLabel, order === '' && styles.optionLabelActive]}>
                  None (general inquiry)
                </Text>
                {order === '' && <Check size={17} color="#FF5A36" />}
              </Pressable>

              {orders.isLoading && (
                <View style={styles.sheetLoading}>
                  <ActivityIndicator size="small" color={c.primary} />
                  <Text style={ui.meta}>Loading your orders...</Text>
                </View>
              )}

              {orders.isError && (
                <Pressable style={styles.optionRow} onPress={() => void orders.refetch()}>
                  <Text style={{ color: c.primary, fontSize: 13, fontWeight: '600' }}>
                    Could not load orders. Tap to retry
                  </Text>
                </Pressable>
              )}

              {/* 2-line order cards matching Web */}
              {orderList.map((ord) => {
                const codeLabel =
                  ord.tickets?.[0]?.ticketCode ||
                  ord.ticketCode ||
                  ord.paymentReference ||
                  ord.orderCode;
                const zoneLabel = ord.seatZone || ord.tierName;
                const isSelected = order === ord.orderId;

                return (
                  <Pressable
                    key={ord.orderId}
                    onPress={() => chooseOrder(ord.orderId)}
                    style={[styles.orderOption, isSelected && styles.optionRowActive]}
                  >
                    <View style={styles.orderOptionTop}>
                      <Text numberOfLines={1} style={[styles.orderCode, ui.mono]}>
                        {codeLabel}
                      </Text>
                      <View style={styles.orderRight}>
                        <View style={styles.statusChip}>
                          <Text style={styles.statusChipText}>{ord.status}</Text>
                        </View>
                        {isSelected && <Check size={17} color="#FF5A36" />}
                      </View>
                    </View>
                    <Text numberOfLines={1} style={ui.meta}>
                      {ord.eventName}
                      {zoneLabel ? ` · ${zoneLabel}` : ''}
                    </Text>
                  </Pressable>
                );
              })}

              {/* Manual transfer reference fallback */}
              <Pressable
                onPress={() => chooseOrder('manual')}
                style={[styles.optionRow, manual && styles.optionRowActive]}
              >
                <Text style={[styles.optionLabel, manual && styles.optionLabelActive]}>
                  Enter transfer reference manually...
                </Text>
                {manual && <Check size={17} color="#FF5A36" />}
              </Pressable>
            </ScrollView>
          </Pressable>
        </Pressable>
      </Modal>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  selectTrigger: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    backgroundColor: c.inputBackground,
    borderWidth: 1,
    borderColor: c.border,
    borderRadius: 12,
    paddingHorizontal: 14,
    minHeight: 46,
  },
  selectTriggerActive: {
    borderColor: '#FF5A36',
  },
  selectText: {
    flex: 1,
    color: c.text,
    fontSize: 14,
  },
  footerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginTop: 4,
  },
  sheetBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.72)',
    justifyContent: 'flex-end',
  },
  sheetCard: {
    backgroundColor: '#161210',
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    borderWidth: 1,
    borderColor: c.border,
    paddingBottom: 24,
    overflow: 'hidden',
  },
  sheetHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 18,
    paddingVertical: 14,
    borderBottomWidth: 1,
    borderBottomColor: c.border,
  },
  sheetTitle: {
    color: c.text,
    fontSize: 15,
    fontWeight: '700',
  },
  sheetLoading: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 18,
    paddingVertical: 14,
  },
  optionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    paddingHorizontal: 18,
    paddingVertical: 14,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: c.border,
  },
  optionRowActive: {
    backgroundColor: 'rgba(255, 90, 54, 0.14)',
  },
  optionLabel: {
    color: c.textSecondary,
    fontSize: 14,
    flex: 1,
  },
  optionLabelActive: {
    color: c.text,
    fontWeight: '600',
  },
  orderOption: {
    paddingHorizontal: 18,
    paddingVertical: 12,
    gap: 4,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: c.border,
  },
  orderOptionTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  orderCode: {
    color: c.text,
    fontSize: 13,
    fontWeight: '700',
    flex: 1,
  },
  orderRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  statusChip: {
    backgroundColor: c.surfaceHighlight,
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 6,
  },
  statusChipText: {
    color: c.textSecondary,
    fontSize: 11,
    fontWeight: '600',
  },
});
