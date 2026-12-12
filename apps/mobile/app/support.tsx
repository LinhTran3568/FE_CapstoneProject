import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Modal,
  Platform,
  RefreshControl,
  ScrollView,
  StyleSheet,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import {
  Headset,
  Plus,
  Send,
  X,
  MessageSquare,
  RefreshCw,
} from 'lucide-react-native';
import { supportApi } from '@ticketshield/api-client';
import {
  SupportRequestCategory,
  SupportRequestStatus,
  type SupportRequestDetailDto,
  type SupportRequestSummaryDto,
} from '@ticketshield/types';
import { Text } from '../src/components/AppText';
import { theme } from '../src/theme';

const CATEGORIES: { value: SupportRequestCategory; label: string }[] = [
  { value: SupportRequestCategory.PaymentNotReflected, label: 'Payment not reflected' },
  { value: SupportRequestCategory.EmailNotReceived, label: 'Email / ticket not received' },
  { value: SupportRequestCategory.TicketLockedWhileListing, label: 'Ticket locked' },
  { value: SupportRequestCategory.SellerPayoutInquiry, label: 'Seller payout' },
  { value: SupportRequestCategory.BuyerRefundInquiry, label: 'Buyer refund' },
  { value: SupportRequestCategory.Other, label: 'Other' },
];

const CATEGORY_LABEL_MAP: Record<number, string> = Object.fromEntries(
  CATEGORIES.map((c) => [c.value, c.label])
);

const getStatusStyle = (status: SupportRequestStatus) => {
  switch (status) {
    case SupportRequestStatus.Open:
      return { label: 'Open', bg: theme.colors.infoLight, color: theme.colors.info };
    case SupportRequestStatus.InProgress:
      return { label: 'In Progress', bg: theme.colors.warningLight, color: theme.colors.warning };
    case SupportRequestStatus.WaitingForUser:
      return { label: 'Waiting User', bg: theme.colors.primaryLight, color: theme.colors.primary };
    case SupportRequestStatus.EscalatedToAdmin:
      return { label: 'Escalated', bg: theme.colors.dangerLight, color: theme.colors.danger };
    case SupportRequestStatus.Resolved:
      return { label: 'Resolved', bg: theme.colors.successLight, color: theme.colors.success };
    case SupportRequestStatus.Closed:
    default:
      return { label: 'Closed', bg: theme.colors.surfaceHighlight, color: theme.colors.textMuted };
  }
};

const fmtDate = (iso?: string | null) => {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('en-GB', {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
};

export default function MobileSupportScreen() {
  const [items, setItems] = useState<SupportRequestSummaryDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  // Create modal
  const [createOpen, setCreateOpen] = useState(false);
  const [category, setCategory] = useState<SupportRequestCategory>(
    SupportRequestCategory.EmailNotReceived
  );
  const [paymentReference, setPaymentReference] = useState('');
  const [subject, setSubject] = useState('');
  const [description, setDescription] = useState('');
  const [submitting, setSubmitting] = useState(false);

  // Detail modal
  const [detail, setDetail] = useState<SupportRequestDetailDto | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [replyText, setReplyText] = useState('');
  const [sendingReply, setSendingReply] = useState(false);
  const [actionBusy, setActionBusy] = useState(false);

  const loadList = useCallback(async (isRefresh = false) => {
    if (isRefresh) setRefreshing(true);
    try {
      const data = await supportApi.getMine();
      setItems(Array.isArray(data) ? data : []);
    } catch (err: any) {
      Alert.alert('Error', err?.message || 'Failed to load support requests.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void loadList();
  }, [loadList]);

  const openDetail = async (id: string) => {
    setLoadingDetail(true);
    setReplyText('');
    try {
      const res = await supportApi.getDetail(id);
      setDetail(res);
    } catch (err: any) {
      Alert.alert('Error', err?.message || 'Could not load request details.');
    } finally {
      setLoadingDetail(false);
    }
  };

  const handleCreate = async () => {
    if (!subject.trim() || !description.trim()) {
      Alert.alert('Missing Information', 'Please enter both a subject and a description.');
      return;
    }
    setSubmitting(true);
    try {
      const created = await supportApi.create({
        category,
        subject: subject.trim(),
        description: description.trim(),
        paymentReference: paymentReference.trim() || undefined,
      });
      setCreateOpen(false);
      setSubject('');
      setDescription('');
      setPaymentReference('');
      await loadList();
      if (created?.id) {
        setDetail(created);
      }
    } catch (err: any) {
      Alert.alert('Submit Failed', err?.message || 'Could not create support request.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSendReply = async () => {
    if (!detail || !replyText.trim()) return;
    setSendingReply(true);
    try {
      const msg = await supportApi.reply(detail.id, { content: replyText.trim() });
      setDetail((prev) =>
        prev ? { ...prev, messages: [...prev.messages, msg] } : prev
      );
      setReplyText('');
      void loadList();
    } catch (err: any) {
      Alert.alert('Reply Failed', err?.message || 'Could not send message.');
    } finally {
      setSendingReply(false);
    }
  };

  const handleCustomerAction = async (action: 'Cancel' | 'ConfirmClosed' | 'Reopen') => {
    if (!detail) return;
    setActionBusy(true);
    try {
      const updated = await supportApi.performCustomerAction(detail.id, { action });
      setDetail(updated);
      void loadList();
    } catch (err: any) {
      Alert.alert('Action Failed', err?.message || 'Could not update request status.');
    } finally {
      setActionBusy(false);
    }
  };

  return (
    <View style={styles.container}>
      {/* Top Action Bar */}
      <View style={styles.topBar}>
        <View style={styles.topBarLeft}>
          <Headset size={18} color={theme.colors.primary} />
          <Text style={styles.topBarTitle}>My Support Requests ({items.length})</Text>
        </View>
        <TouchableOpacity
          style={styles.newBtn}
          onPress={() => setCreateOpen(true)}
          activeOpacity={0.85}
        >
          <Plus size={15} color={theme.colors.onPrimary} />
          <Text style={styles.newBtnText}>New Request</Text>
        </TouchableOpacity>
      </View>

      {loading ? (
        <View style={styles.centerBox}>
          <ActivityIndicator size="large" color={theme.colors.primary} />
          <Text style={styles.mutedText}>Loading support requests...</Text>
        </View>
      ) : (
        <ScrollView
          contentContainerStyle={styles.listContent}
          showsVerticalScrollIndicator={false}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => void loadList(true)}
              tintColor={theme.colors.primary}
            />
          }
        >
          {items.length === 0 ? (
            <View style={styles.emptyCard}>
              <MessageSquare size={32} color={theme.colors.textMuted} />
              <Text style={styles.emptyTitle}>No Support Requests Yet</Text>
              <Text style={styles.emptyDesc}>
                Need help with a transfer, missing ticket email, or payout? Tap New Request to contact support.
              </Text>
            </View>
          ) : (
            items.map((item) => {
              const st = getStatusStyle(item.status);
              return (
                <TouchableOpacity
                  key={item.id}
                  style={styles.card}
                  onPress={() => void openDetail(item.id)}
                  activeOpacity={0.8}
                >
                  <View style={styles.cardHeader}>
                    <Text style={styles.cardCode}>{item.code}</Text>
                    <View style={[styles.badge, { backgroundColor: st.bg }]}>
                      <Text style={[styles.badgeText, { color: st.color }]}>{st.label}</Text>
                    </View>
                  </View>
                  <Text style={styles.cardSubject} numberOfLines={2}>
                    {item.subject}
                  </Text>
                  <View style={styles.cardFooter}>
                    <Text style={styles.cardMeta}>
                      {CATEGORY_LABEL_MAP[item.category] || 'Support'}
                      {item.paymentReference ? ` · ${item.paymentReference}` : ''}
                    </Text>
                    <Text style={styles.cardDate}>{fmtDate(item.updatedAt || item.createdAt)}</Text>
                  </View>
                </TouchableOpacity>
              );
            })
          )}
        </ScrollView>
      )}

      {/* Create Request Modal */}
      <Modal visible={createOpen} animationType="slide" transparent onRequestClose={() => setCreateOpen(false)}>
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          style={styles.modalBackdrop}
        >
          <View style={styles.modalSheet}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>New Support Request</Text>
              <TouchableOpacity onPress={() => setCreateOpen(false)} style={styles.closeBtn}>
                <X size={20} color={theme.colors.textSecondary} />
              </TouchableOpacity>
            </View>

            <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.formBody}>
              <Text style={styles.fieldLabel}>Category</Text>
              <View style={styles.chipWrap}>
                {CATEGORIES.map((c) => {
                  const active = category === c.value;
                  return (
                    <TouchableOpacity
                      key={c.value}
                      style={[styles.chip, active && styles.chipActive]}
                      onPress={() => setCategory(c.value)}
                      activeOpacity={0.8}
                    >
                      <Text style={[styles.chipText, active && styles.chipTextActive]}>
                        {c.label}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>

              <Text style={styles.fieldLabel}>Transfer Reference (optional)</Text>
              <TextInput
                style={styles.input}
                value={paymentReference}
                onChangeText={setPaymentReference}
                placeholder="e.g. TS1234ABCD"
                placeholderTextColor={theme.colors.textPlaceholder}
                autoCapitalize="characters"
              />

              <Text style={styles.fieldLabel}>Subject *</Text>
              <TextInput
                style={styles.input}
                value={subject}
                onChangeText={setSubject}
                placeholder="Brief summary of your issue"
                placeholderTextColor={theme.colors.textPlaceholder}
              />

              <Text style={styles.fieldLabel}>Description *</Text>
              <TextInput
                style={[styles.input, styles.textArea]}
                value={description}
                onChangeText={setDescription}
                placeholder="Describe what happened so our team can help..."
                placeholderTextColor={theme.colors.textPlaceholder}
                multiline
                textAlignVertical="top"
              />

              <TouchableOpacity
                style={[styles.submitBtn, submitting && styles.disabledBtn]}
                onPress={() => void handleCreate()}
                disabled={submitting}
                activeOpacity={0.85}
              >
                {submitting ? (
                  <ActivityIndicator size="small" color={theme.colors.onPrimary} />
                ) : (
                  <Text style={styles.submitBtnText}>Submit Request</Text>
                )}
              </TouchableOpacity>
            </ScrollView>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      {/* Detail / Conversation Modal */}
      <Modal
        visible={Boolean(detail) || loadingDetail}
        animationType="slide"
        transparent
        onRequestClose={() => setDetail(null)}
      >
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          style={styles.modalBackdrop}
        >
          <View style={[styles.modalSheet, styles.detailSheet]}>
            <View style={styles.modalHeader}>
              <View style={{ flex: 1 }}>
                <Text style={styles.modalTitle}>{detail?.code || 'Support Thread'}</Text>
                {detail && (
                  <Text style={styles.detailSub} numberOfLines={1}>
                    {detail.subject}
                  </Text>
                )}
              </View>
              {detail && (
                <TouchableOpacity
                  onPress={() => void openDetail(detail.id)}
                  style={styles.closeBtn}
                >
                  <RefreshCw size={17} color={theme.colors.textSecondary} />
                </TouchableOpacity>
              )}
              <TouchableOpacity onPress={() => setDetail(null)} style={styles.closeBtn}>
                <X size={20} color={theme.colors.textSecondary} />
              </TouchableOpacity>
            </View>

            {loadingDetail && !detail ? (
              <View style={styles.centerBox}>
                <ActivityIndicator size="large" color={theme.colors.primary} />
              </View>
            ) : detail ? (
              <>
                <ScrollView
                  style={styles.threadScroll}
                  contentContainerStyle={styles.threadContent}
                  showsVerticalScrollIndicator={false}
                >
                  <View style={styles.descBox}>
                    <View style={styles.cardHeader}>
                      <Text style={styles.fieldLabel}>
                        {CATEGORY_LABEL_MAP[detail.category] || 'Support'}
                      </Text>
                      {(() => {
                        const st = getStatusStyle(detail.status);
                        return (
                          <View style={[styles.badge, { backgroundColor: st.bg }]}>
                            <Text style={[styles.badgeText, { color: st.color }]}>{st.label}</Text>
                          </View>
                        );
                      })()}
                    </View>
                    <Text style={styles.descText}>{detail.description}</Text>
                  </View>

                  {detail.messages.map((m) => {
                    const isCustomer = m.senderRole === 'Customer' || m.senderRole === 'User';
                    const isSystem = m.senderRole === 'System';
                    return (
                      <View
                        key={m.id}
                        style={[
                          styles.msgBubble,
                          isSystem
                            ? styles.msgSystem
                            : isCustomer
                              ? styles.msgMine
                              : styles.msgStaff,
                        ]}
                      >
                        <Text style={styles.msgSender}>
                          {isSystem ? 'System' : isCustomer ? 'You' : `${m.senderName || 'Support'} (${m.senderRole})`} · {fmtDate(m.createdAt)}
                        </Text>
                        <Text style={styles.msgBody}>{m.content}</Text>
                      </View>
                    );
                  })}

                  {/* Quick Customer Actions */}
                  <View style={styles.actionRow}>
                    {detail.status === SupportRequestStatus.Open && (
                      <TouchableOpacity
                        style={styles.secondaryActionBtn}
                        disabled={actionBusy}
                        onPress={() => void handleCustomerAction('Cancel')}
                      >
                        <Text style={styles.secondaryActionText}>Cancel Request</Text>
                      </TouchableOpacity>
                    )}
                    {detail.status === SupportRequestStatus.Resolved && (
                      <>
                        <TouchableOpacity
                          style={styles.primaryActionBtn}
                          disabled={actionBusy}
                          onPress={() => void handleCustomerAction('ConfirmClosed')}
                        >
                          <Text style={styles.primaryActionText}>Confirm Resolved</Text>
                        </TouchableOpacity>
                        <TouchableOpacity
                          style={styles.secondaryActionBtn}
                          disabled={actionBusy}
                          onPress={() => void handleCustomerAction('Reopen')}
                        >
                          <Text style={styles.secondaryActionText}>Reopen</Text>
                        </TouchableOpacity>
                      </>
                    )}
                  </View>
                </ScrollView>

                {detail.status !== SupportRequestStatus.Closed && (
                  <View style={styles.replyBar}>
                    <TextInput
                      style={styles.replyInput}
                      value={replyText}
                      onChangeText={setReplyText}
                      placeholder="Write a reply..."
                      placeholderTextColor={theme.colors.textPlaceholder}
                    />
                    <TouchableOpacity
                      style={[styles.sendBtn, (!replyText.trim() || sendingReply) && styles.disabledBtn]}
                      disabled={!replyText.trim() || sendingReply}
                      onPress={() => void handleSendReply()}
                    >
                      {sendingReply ? (
                        <ActivityIndicator size="small" color={theme.colors.onPrimary} />
                      ) : (
                        <Send size={16} color={theme.colors.onPrimary} />
                      )}
                    </TouchableOpacity>
                  </View>
                )}
              </>
            ) : null}
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: theme.colors.background },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: theme.colors.borderSubtle,
  },
  topBarLeft: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  topBarTitle: {
    color: theme.colors.text,
    fontSize: 15,
    fontFamily: theme.typography.families.bold,
  },
  newBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: theme.colors.primary,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 10,
  },
  newBtnText: {
    color: theme.colors.onPrimary,
    fontSize: 12,
    fontFamily: theme.typography.families.bold,
  },
  centerBox: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 10 },
  mutedText: { color: theme.colors.textMuted, fontSize: 13 },
  listContent: { padding: 16, gap: 12 },
  emptyCard: {
    backgroundColor: theme.colors.surface,
    borderWidth: 1,
    borderColor: theme.colors.border,
    borderRadius: 16,
    padding: 28,
    alignItems: 'center',
    gap: 8,
    marginTop: 20,
  },
  emptyTitle: {
    color: theme.colors.text,
    fontSize: 15,
    fontFamily: theme.typography.families.bold,
  },
  emptyDesc: {
    color: theme.colors.textMuted,
    fontSize: 13,
    textAlign: 'center',
    lineHeight: 19,
  },
  card: {
    backgroundColor: theme.colors.surface,
    borderWidth: 1,
    borderColor: theme.colors.border,
    borderRadius: 14,
    padding: 14,
    gap: 8,
  },
  cardHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  cardCode: {
    color: theme.colors.primary,
    fontSize: 12,
    fontFamily: theme.typography.families.bold,
  },
  badge: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 8 },
  badgeText: { fontSize: 11, fontFamily: theme.typography.families.semibold },
  cardSubject: {
    color: theme.colors.text,
    fontSize: 14,
    fontFamily: theme.typography.families.semibold,
  },
  cardFooter: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  cardMeta: { color: theme.colors.textSecondary, fontSize: 12, flex: 1 },
  cardDate: { color: theme.colors.textMuted, fontSize: 11 },
  modalBackdrop: {
    flex: 1,
    backgroundColor: theme.colors.backdrop,
    justifyContent: 'flex-end',
  },
  modalSheet: {
    backgroundColor: theme.colors.backgroundSecondary,
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    borderTopWidth: 1,
    borderColor: theme.colors.border,
    maxHeight: '90%',
  },
  detailSheet: { height: '86%' },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderBottomWidth: 1,
    borderBottomColor: theme.colors.borderSubtle,
    gap: 8,
  },
  modalTitle: {
    color: theme.colors.text,
    fontSize: 16,
    fontFamily: theme.typography.families.bold,
  },
  detailSub: { color: theme.colors.textSecondary, fontSize: 12, marginTop: 2 },
  closeBtn: { padding: 4 },
  formBody: { padding: 16, gap: 10 },
  fieldLabel: {
    color: theme.colors.textSecondary,
    fontSize: 12,
    fontFamily: theme.typography.families.semibold,
    marginTop: 4,
  },
  chipWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: {
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 10,
    backgroundColor: theme.colors.surface,
    borderWidth: 1,
    borderColor: theme.colors.border,
  },
  chipActive: {
    backgroundColor: theme.colors.primaryLight,
    borderColor: theme.colors.primary,
  },
  chipText: { color: theme.colors.textSecondary, fontSize: 12 },
  chipTextActive: { color: theme.colors.primary, fontFamily: theme.typography.families.bold },
  input: {
    backgroundColor: theme.colors.inputBackground,
    borderWidth: 1,
    borderColor: theme.colors.border,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    color: theme.colors.text,
    fontSize: 14,
  },
  textArea: { minHeight: 96 },
  submitBtn: {
    marginTop: 10,
    backgroundColor: theme.colors.primary,
    borderRadius: 12,
    paddingVertical: 13,
    alignItems: 'center',
  },
  submitBtnText: {
    color: theme.colors.onPrimary,
    fontSize: 14,
    fontFamily: theme.typography.families.bold,
  },
  disabledBtn: { opacity: 0.5 },
  threadScroll: { flex: 1 },
  threadContent: { padding: 14, gap: 10 },
  descBox: {
    backgroundColor: theme.colors.surface,
    borderWidth: 1,
    borderColor: theme.colors.border,
    borderRadius: 12,
    padding: 12,
    gap: 6,
  },
  descText: { color: theme.colors.text, fontSize: 13, lineHeight: 19 },
  msgBubble: { borderRadius: 12, padding: 10, gap: 4, maxWidth: '90%' },
  msgSystem: {
    alignSelf: 'center',
    backgroundColor: theme.colors.surfaceHighlight,
    maxWidth: '100%',
  },
  msgMine: {
    alignSelf: 'flex-end',
    backgroundColor: theme.colors.primaryLight,
    borderWidth: 1,
    borderColor: theme.colors.primaryBorder,
  },
  msgStaff: {
    alignSelf: 'flex-start',
    backgroundColor: theme.colors.surfaceElevated,
    borderWidth: 1,
    borderColor: theme.colors.border,
  },
  msgSender: { color: theme.colors.textMuted, fontSize: 10 },
  msgBody: { color: theme.colors.text, fontSize: 13, lineHeight: 18 },
  actionRow: { flexDirection: 'row', gap: 10, marginTop: 6 },
  primaryActionBtn: {
    flex: 1,
    backgroundColor: theme.colors.successLight,
    borderWidth: 1,
    borderColor: theme.colors.successBorder,
    borderRadius: 10,
    paddingVertical: 9,
    alignItems: 'center',
  },
  primaryActionText: {
    color: theme.colors.success,
    fontSize: 12,
    fontFamily: theme.typography.families.bold,
  },
  secondaryActionBtn: {
    flex: 1,
    backgroundColor: theme.colors.surface,
    borderWidth: 1,
    borderColor: theme.colors.border,
    borderRadius: 10,
    paddingVertical: 9,
    alignItems: 'center',
  },
  secondaryActionText: {
    color: theme.colors.textSecondary,
    fontSize: 12,
    fontFamily: theme.typography.families.semibold,
  },
  replyBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 12,
    borderTopWidth: 1,
    borderTopColor: theme.colors.borderSubtle,
    backgroundColor: theme.colors.surface,
  },
  replyInput: {
    flex: 1,
    backgroundColor: theme.colors.inputBackground,
    borderWidth: 1,
    borderColor: theme.colors.border,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 9,
    color: theme.colors.text,
    fontSize: 13,
  },
  sendBtn: {
    backgroundColor: theme.colors.primary,
    padding: 11,
    borderRadius: 10,
  },
});
