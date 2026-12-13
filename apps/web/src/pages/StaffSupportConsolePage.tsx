import React, { useState, useEffect, useCallback, useRef } from 'react';
import { Link } from 'react-router-dom';
import {
  Search,
  RefreshCw,
  Loader2,
  Send,
  Lock,
  Mail,
  Unlock,
  AlertTriangle,
  ArrowUpRight,
  CheckCircle2,
  UserCheck,
  UserMinus,
  Eye,
  EyeOff,
  Clock,
  ExternalLink,
  ArrowLeft,
  Paperclip,
  X,
} from 'lucide-react';
import { supportApi, getMockOrganizerApiBase } from '@ticketshield/api-client';
import {
  SupportRequestCategory,
  SupportRequestStatus,
  SupportResolutionCode,
  type SupportRequestSummaryDto,
  type StaffSupportDetailDto,
} from '@ticketshield/types';
import { useAuthStore } from '../stores/authStore';
import { useUIStore } from '../stores/uiStore';
import { isAdminRole } from '../utils/staffRole';
import { OrganizerTicketInspectModal } from '../components/organizer/OrganizerTicketInspectModal';
import {
  MAX_SUPPORT_IMAGES,
  IMAGE_ONLY_PLACEHOLDER,
  parseAttachmentUrls,
  serializeAttachmentUrls,
  extractClipboardImages,
} from '../utils/supportAttachments';
import { useSupportSignalR } from '../hooks/useSupportSignalR';

const CATEGORY_LABELS: Record<SupportRequestCategory, string> = {
  [SupportRequestCategory.PaymentNotReflected]: 'Payment not reflected',
  [SupportRequestCategory.TicketLockedWhileListing]: 'Ticket locked while listing',
  [SupportRequestCategory.EmailNotReceived]: 'Email not received',
  [SupportRequestCategory.SellerPayoutInquiry]: 'Seller payout inquiry',
  [SupportRequestCategory.BuyerRefundInquiry]: 'Buyer refund inquiry',
  [SupportRequestCategory.Other]: 'Other',
};

const STATUS_META: Record<SupportRequestStatus, { label: string; className: string }> = {
  [SupportRequestStatus.Open]: { label: 'Open', className: 'bg-sky-50 text-sky-700 border-sky-200' },
  [SupportRequestStatus.InProgress]: { label: 'In Progress', className: 'bg-amber-50 text-amber-700 border-amber-200' },
  [SupportRequestStatus.EscalatedToAdmin]: { label: 'Pending Admin', className: 'bg-orange-50 text-orange-700 border-orange-200' },
  [SupportRequestStatus.Resolved]: { label: 'Resolved', className: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
  [SupportRequestStatus.Closed]: { label: 'Closed', className: 'bg-slate-100 text-slate-600 border-slate-200' },
};

const RESOLUTION_OPTIONS: { value: SupportResolutionCode; label: string; adminMoneyOnly?: boolean }[] = [
  { value: SupportResolutionCode.InformationProvided, label: 'Information provided' },
  { value: SupportResolutionCode.EmailResent, label: 'Email resent' },
  { value: SupportResolutionCode.TicketUnlocked, label: 'Ticket unlocked' },
  { value: SupportResolutionCode.ConvertedToDispute, label: 'Converted to dispute' },
  { value: SupportResolutionCode.Duplicate, label: 'Duplicate' },
  { value: SupportResolutionCode.Invalid, label: 'Invalid' },
  { value: SupportResolutionCode.TransferMatched, label: 'Transfer matched (Admin)', adminMoneyOnly: true },
  { value: SupportResolutionCode.RefundQueued, label: 'Refund queued (Admin)', adminMoneyOnly: true },
];

const formatDateTime = (iso?: string | null) => {
  if (!iso) return '—';
  return new Date(iso).toLocaleString('vi-VN', {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
};

const formatVnd = (n: number) => `${Math.round(n).toLocaleString('vi-VN')} ₫`;

const maskEmail = (email: string) => {
  const [name, domain] = email.split('@');
  if (!domain) return email;
  return `${name.slice(0, 2)}***@${domain}`;
};

const maskPhone = (phone?: string | null) => {
  if (!phone) return '—';
  if (phone.length <= 4) return '****';
  return `${phone.slice(0, 3)}****${phone.slice(-3)}`;
};

export const StaffSupportConsolePage: React.FC = () => {
  const { user } = useAuthStore();
  const { showToast } = useUIStore();
  const isAdmin = isAdminRole(user?.role);

  const [queue, setQueue] = useState<SupportRequestSummaryDto[]>([]);
  const [statusFilter, setStatusFilter] = useState<SupportRequestStatus | ''>(() =>
    isAdmin ? SupportRequestStatus.EscalatedToAdmin : ''
  );
  const hasInitializedAdminFilterRef = useRef(isAdmin);
  const [categoryFilter, setCategoryFilter] = useState<SupportRequestCategory | ''>('');
  const [search, setSearch] = useState('');
  const [loadingQueue, setLoadingQueue] = useState(true);

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detail, setDetail] = useState<StaffSupportDetailDto | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [contextTab, setContextTab] = useState<'overview' | 'logs'>('overview');

  // Composer
  const [replyText, setReplyText] = useState('');
  const [replyAttachments, setReplyAttachments] = useState<string[]>([]);
  const [uploading, setUploading] = useState(false);
  const [isInternalNote, setIsInternalNote] = useState(false);
  const [sending, setSending] = useState(false);
  const [revealContact, setRevealContact] = useState(false);
  const [previewImageUrl, setPreviewImageUrl] = useState<string | null>(null);
  const [inspectInput, setInspectInput] = useState('');
  const [inspectTicketCode, setInspectTicketCode] = useState<string | null>(null);
  const organizerApiBase = getMockOrganizerApiBase();

  // Modals (EmailList, SendTicketEmail, Unlock, Convert, Release, Escalate, Return, Resolve)
  const [activeModal, setActiveModal] = useState<
    null | 'emailList' | 'sendTicketEmail' | 'unlock' | 'convert' | 'release' | 'escalate' | 'return' | 'resolve'
  >(null);
  const [selectedEmailRecordId, setSelectedEmailRecordId] = useState('');
  const [selectedUnlockVerificationId, setSelectedUnlockVerificationId] = useState('');
  const [modalReason, setModalReason] = useState('');
  const [resolutionCode, setResolutionCode] = useState<SupportResolutionCode>(
    SupportResolutionCode.InformationProvided
  );
  const [actionBusy, setActionBusy] = useState(false);

  const lastMsgCursorRef = useRef<{ createdAt: string; id: string } | undefined>(undefined);

  const loadQueue = useCallback(async () => {
    try {
      const data = await supportApi.getStaffQueue({
        status: statusFilter,
        category: categoryFilter,
        search,
      });
      setQueue(Array.isArray(data) ? data : []);
    } catch {
      showToast('Failed to load support queue.', 'error');
    } finally {
      setLoadingQueue(false);
    }
  }, [statusFilter, categoryFilter, search, showToast]);

  const loadDetail = useCallback(
    async (id: string, incremental = false) => {
      if (!incremental) setLoadingDetail(true);
      try {
        const cursor = incremental ? lastMsgCursorRef.current : undefined;
        const incoming = await supportApi.getStaffDetail(id, cursor?.createdAt, cursor?.id);
        if (incoming) {
          setDetail((prev) => {
            if (!incremental || !prev || prev.request.id !== incoming.request.id) {
              return incoming;
            }
            const existingIds = new Set(prev.request.messages.map((m) => m.id));
            const merged = [
              ...prev.request.messages,
              ...incoming.request.messages.filter((m) => !existingIds.has(m.id)),
            ].sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id));
            return {
              ...incoming,
              request: { ...incoming.request, messages: merged },
            };
          });
          const msgs = incoming.request.messages;
          if (msgs.length > 0) {
            const last = msgs[msgs.length - 1];
            lastMsgCursorRef.current = { createdAt: last.createdAt, id: last.id };
          }
        }
      } catch {
        if (!incremental) showToast('Failed to load ticket context.', 'error');
      } finally {
        if (!incremental) setLoadingDetail(false);
      }
    },
    [showToast]
  );

  useEffect(() => {
    if (isAdmin && !hasInitializedAdminFilterRef.current) {
      hasInitializedAdminFilterRef.current = true;
      setStatusFilter(SupportRequestStatus.EscalatedToAdmin);
    }
  }, [isAdmin]);

  useEffect(() => {
    void loadQueue();
  }, [loadQueue]);

  useEffect(() => {
    if (!selectedId) {
      setDetail(null);
      lastMsgCursorRef.current = undefined;
      return;
    }
    setRevealContact(false);
    setContextTab('overview');
    setReplyAttachments([]);
    lastMsgCursorRef.current = undefined;
    void loadDetail(selectedId, false);
  }, [selectedId, loadDetail]);

  // Realtime SignalR subscription (/hubs/support) with per-request coalescing & catch-up
  useSupportSignalR({
    enabled: true,
    onBatch: (batch) => {
      void loadQueue();
      if (!selectedId) return;
      const target = batch.items.find((x) => x.requestId === selectedId.toLowerCase());
      if (target) {
        void loadDetail(selectedId, !target.requiresFullRefresh);
      } else if (batch.hasWildcard) {
        void loadDetail(selectedId, false);
      }
    },
    onCatchUp: () => {
      void loadQueue();
      if (selectedId) {
        void loadDetail(selectedId, false);
      }
    },
  });

  const uploadStaffImages = async (files: File[]) => {
    const remaining = MAX_SUPPORT_IMAGES - replyAttachments.length;
    if (remaining <= 0) {
      showToast(`Maximum ${MAX_SUPPORT_IMAGES} images per message.`, 'warning');
      return;
    }
    setUploading(true);
    try {
      const uploaded: string[] = [];
      for (const file of files.slice(0, remaining)) {
        const res = await supportApi.uploadAttachment(file);
        uploaded.push(res.url);
      }
      setReplyAttachments((prev) => [...prev, ...uploaded].slice(0, MAX_SUPPORT_IMAGES));
    } catch (err: any) {
      showToast(err?.message || 'Upload failed.', 'error');
    } finally {
      setUploading(false);
    }
  };

  const handleStaffPaste = (e: React.ClipboardEvent) => {
    const files = extractClipboardImages(e);
    if (files.length === 0) return;
    e.preventDefault();
    void uploadStaffImages(files);
  };

  const handleStaffReply = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedId || (!replyText.trim() && replyAttachments.length === 0)) return;
    setSending(true);
    try {
      await supportApi.staffReply(selectedId, {
        content: replyText.trim() || IMAGE_ONLY_PLACEHOLDER,
        attachmentUrl: serializeAttachmentUrls(replyAttachments),
        isInternal: isInternalNote,
      });
      setReplyText('');
      setReplyAttachments([]);
      await loadDetail(selectedId, false);
      await loadQueue();
    } catch (err: any) {
      showToast(err?.message || 'Reply failed.', 'error');
    } finally {
      setSending(false);
    }
  };

  const runStatusAction = async (
    action: 'Claim' | 'Release' | 'Escalate' | 'ReturnFromEscalation' | 'Resolve',
    reason?: string,
    resCode?: SupportResolutionCode
  ) => {
    if (!selectedId) return;
    setActionBusy(true);
    try {
      await supportApi.updateStaffStatus(selectedId, {
        action,
        reason,
        resolutionCode: resCode,
      });
      showToast(`Status updated (${action}).`, 'success');
      setActiveModal(null);
      setModalReason('');
      await loadDetail(selectedId, false);
      await loadQueue();
    } catch (err: any) {
      showToast(err?.message || 'Status update failed.', 'error');
    } finally {
      setActionBusy(false);
    }
  };

  const openEmailListModal = () => {
    const resendable = (detail?.context.recentEmails ?? []).filter((e) => e.canResend);
    setSelectedEmailRecordId(resendable.length === 1 ? resendable[0].id : '');
    setActiveModal('emailList');
  };

  const handleResendEmailRecord = async (emailRecordId: string) => {
    if (!selectedId || !emailRecordId) return;
    setActionBusy(true);
    try {
      const res = await supportApi.resendEmail(selectedId, {
        mode: 'ResendRecord',
        emailRecordId,
      });
      if (res?.delivered) {
        showToast(`Email delivered to ${res.targetEmail}.`, 'success');
      } else {
        showToast(
          `SMTP delivery failed — queued for automatic retry${res?.errorMessage ? `: ${res.errorMessage}` : '.'}`,
          'error'
        );
      }
      setActiveModal(null);
      setSelectedEmailRecordId('');
      await loadDetail(selectedId, false);
    } catch (err: any) {
      showToast(err?.message || 'Resend failed.', 'error');
    } finally {
      setActionBusy(false);
    }
  };

  const handleSendIssuedTicketEmail = async () => {
    const target = detail?.context.eligibility.issuedTicketEmailTarget;
    if (!selectedId || !target) return;
    setActionBusy(true);
    try {
      const res = await supportApi.resendEmail(selectedId, {
        mode: 'SendIssuedTicket',
        escrowId: target.escrowId,
      });
      if (res?.delivered) {
        showToast(`Ticket email delivered to ${res.targetEmail}.`, 'success');
      } else {
        showToast(
          `SMTP delivery failed — queued for automatic retry${res?.errorMessage ? `: ${res.errorMessage}` : '.'}`,
          'error'
        );
      }
      setActiveModal(null);
      await loadDetail(selectedId, false);
    } catch (err: any) {
      showToast(err?.message || 'Send ticket email failed.', 'error');
    } finally {
      setActionBusy(false);
    }
  };

  const openUnlockModal = (explicitVerificationId?: string) => {
    const active = detail?.context.activeVerifications ?? [];
    const unlockable = active.filter((v) => v.canUnlock);
    const defaultId =
      explicitVerificationId ??
      (unlockable.length === 1 ? unlockable[0].verificationId : '');
    setSelectedUnlockVerificationId(defaultId);
    setModalReason('');
    setActiveModal('unlock');
  };

  const handleUnlockTicket = async () => {
    if (!selectedId || !modalReason.trim()) return;
    const targetVerif = selectedUnlockVerificationId;
    if (!targetVerif) {
      showToast('Please select the exact ticket lock to unlock.', 'error');
      return;
    }
    setActionBusy(true);
    try {
      const msg = await supportApi.forceReleaseVerification(selectedId, {
        verificationId: targetVerif,
        reason: modalReason.trim(),
      });
      showToast(msg || 'Ticket unlocked.', 'success');
      setActiveModal(null);
      setSelectedUnlockVerificationId('');
      setModalReason('');
      await loadDetail(selectedId, false);
    } catch (err: any) {
      showToast(err?.message || 'Unlock failed.', 'error');
    } finally {
      setActionBusy(false);
    }
  };

  const handleConvertToDispute = async () => {
    if (!selectedId || !modalReason.trim()) return;
    setActionBusy(true);
    try {
      const created = await supportApi.convertToDispute(selectedId, { reason: modalReason.trim() });
      showToast(`Dispute ${created.disputeCode} opened.`, 'success');
      setActiveModal(null);
      setModalReason('');
      await loadDetail(selectedId, false);
      await loadQueue();
    } catch (err: any) {
      showToast(err?.message || 'Conversion failed.', 'error');
    } finally {
      setActionBusy(false);
    }
  };

  const req = detail?.request;
  const ctx = detail?.context;
  const isOwner = Boolean(
    req?.assignedStaffId && user?.id && req.assignedStaffId.toLowerCase() === user.id.toLowerCase()
  );
  const canSelfApproveMoney = Boolean(
    !req?.escalatedByStaffId || !user?.id || req.escalatedByStaffId.toLowerCase() !== user.id.toLowerCase()
  );

  // ── View 1: Clean Full-Width Queue List ──
  if (!selectedId) {
    return (
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h1 className="text-xl font-bold text-slate-900">Support Queue</h1>
          <button
            type="button"
            onClick={() => void loadQueue()}
            className="px-3 py-1.5 rounded-lg bg-white hover:bg-slate-50 border border-slate-200 text-xs font-medium text-slate-700 flex items-center gap-1.5 cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" /> Refresh
          </button>
        </div>

        {/* Filter Bar */}
        <div className="bg-white rounded-xl border border-slate-200 p-3 flex flex-wrap items-center gap-3">
          <div className="relative flex-1 min-w-[220px]">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search code, reference, customer email..."
              className="w-full pl-9 pr-3 py-2 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-900 focus:outline-none focus:border-slate-400"
            />
          </div>
          <select
            value={statusFilter}
            onChange={(e) =>
              setStatusFilter(e.target.value === '' ? '' : (Number(e.target.value) as SupportRequestStatus))
            }
            className="rounded-lg bg-slate-50 border border-slate-200 px-3 py-2 text-xs text-slate-700"
          >
            <option value="">All statuses</option>
            {Object.entries(STATUS_META).map(([k, v]) => (
              <option key={k} value={k}>
                {v.label}
              </option>
            ))}
          </select>
          <select
            value={categoryFilter}
            onChange={(e) =>
              setCategoryFilter(e.target.value === '' ? '' : (Number(e.target.value) as SupportRequestCategory))
            }
            className="rounded-lg bg-slate-50 border border-slate-200 px-3 py-2 text-xs text-slate-700"
          >
            <option value="">All categories</option>
            {Object.entries(CATEGORY_LABELS).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
        </div>

        {/* Full-width Queue Table */}
        <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
          {loadingQueue ? (
            <div className="p-12 flex justify-center">
              <Loader2 className="w-6 h-6 text-slate-500 animate-spin" />
            </div>
          ) : queue.length === 0 ? (
            <div className="p-12 text-center text-sm text-slate-500">No support requests match filters.</div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/70 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                    <th className="px-4 py-3">Code</th>
                    <th className="px-4 py-3">Subject</th>
                    <th className="px-4 py-3">Customer</th>
                    <th className="px-4 py-3">Category</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3">Owner</th>
                    <th className="px-4 py-3 text-right">Updated</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-sm">
                  {queue.map((item) => {
                    const st = STATUS_META[item.status] ?? STATUS_META[SupportRequestStatus.Open];
                    return (
                      <tr
                        key={item.id}
                        onClick={() => setSelectedId(item.id)}
                        className="hover:bg-slate-50 cursor-pointer transition-colors"
                      >
                        <td className="px-4 py-3 font-mono text-xs font-semibold text-slate-700 whitespace-nowrap">
                          {item.code}
                        </td>
                        <td className="px-4 py-3 font-semibold text-slate-900 max-w-xs truncate">
                          {item.subject}
                        </td>
                        <td className="px-4 py-3 text-xs text-slate-600 whitespace-nowrap">
                          {item.customerName}
                        </td>
                        <td className="px-4 py-3 text-xs text-slate-600 whitespace-nowrap">
                          {CATEGORY_LABELS[item.category]}
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap">
                          <span className={`text-[11px] font-semibold px-2.5 py-0.5 rounded-full border ${st.className}`}>
                            {st.label}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-xs text-slate-500 whitespace-nowrap">
                          {item.assignedStaffName || 'Unassigned'}
                        </td>
                        <td className="px-4 py-3 text-xs text-slate-400 text-right whitespace-nowrap">
                          {formatDateTime(item.updatedAt)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    );
  }

  // ── View 2: Spacious 2-Column Ticket Workspace ──
  return (
    <div className="space-y-4">
      {/* Top Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => {
              setSelectedId(null);
              void loadQueue();
            }}
            className="px-3 py-1.5 rounded-lg bg-white hover:bg-slate-50 border border-slate-200 text-xs font-semibold text-slate-700 flex items-center gap-1.5 cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" /> Back to Queue
          </button>
          {req && (
            <div className="flex items-center gap-2">
              <span className="text-sm font-mono font-bold text-slate-800">{req.code}</span>
              <span
                className={`text-[11px] font-semibold px-2.5 py-0.5 rounded-full border ${
                  (STATUS_META[req.status] ?? STATUS_META[SupportRequestStatus.Open]).className
                }`}
              >
                {(STATUS_META[req.status] ?? STATUS_META[SupportRequestStatus.Open]).label}
              </span>
            </div>
          )}
        </div>

        <button
          type="button"
          onClick={() => selectedId && void loadDetail(selectedId, false)}
          className="px-3 py-1.5 rounded-lg bg-white hover:bg-slate-50 border border-slate-200 text-xs font-medium text-slate-700 flex items-center gap-1.5 cursor-pointer"
        >
          <RefreshCw className="w-3.5 h-3.5" /> Refresh
        </button>
      </div>

      {loadingDetail || !req || !ctx ? (
        <div className="bg-white rounded-xl border border-slate-200 p-16 flex justify-center">
          <Loader2 className="w-6 h-6 text-slate-500 animate-spin" />
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* Left (~66%): Spacious Conversation Workspace */}
          <div className="lg:col-span-8 bg-white rounded-xl border border-slate-200 flex flex-col h-[78vh] overflow-hidden">
            {/* Ticket Subject & Workflow Bar */}
            <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-0">
                <h2 className="text-base font-bold text-slate-900 truncate">{req.subject}</h2>
                <div className="text-xs text-slate-500 mt-0.5">
                  {CATEGORY_LABELS[req.category]}
                  {req.paymentReference ? ` · Ref: ${req.paymentReference}` : ''}
                  {req.assignedStaffName ? ` · Owner: ${req.assignedStaffName}` : ''}
                  {req.status === SupportRequestStatus.Resolved && req.autoCloseAt
                    ? ` · Auto-closes ${formatDateTime(req.autoCloseAt)}`
                    : ''}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                {req.status === SupportRequestStatus.Open && (
                  <button
                    type="button"
                    disabled={actionBusy}
                    onClick={() => void runStatusAction('Claim')}
                    className="px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                  >
                    <UserCheck className="w-3.5 h-3.5" /> Claim
                  </button>
                )}

                {req.status === SupportRequestStatus.InProgress && isOwner && (
                  <>
                    <button
                      type="button"
                      disabled={actionBusy}
                      onClick={() => {
                        setModalReason('');
                        setActiveModal('release');
                      }}
                      className="px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-medium flex items-center gap-1 cursor-pointer"
                    >
                      <UserMinus className="w-3.5 h-3.5" /> Return to Queue
                    </button>
                    <button
                      type="button"
                      disabled={actionBusy}
                      onClick={() => {
                        setModalReason('');
                        setActiveModal('escalate');
                      }}
                      className="px-2.5 py-1.5 rounded-lg bg-orange-50 hover:bg-orange-100 border border-orange-200 text-orange-700 text-xs font-medium flex items-center gap-1 cursor-pointer"
                    >
                      <ArrowUpRight className="w-3.5 h-3.5" /> Escalate
                    </button>
                  </>
                )}

                {req.status === SupportRequestStatus.EscalatedToAdmin && isAdmin && (
                  <button
                    type="button"
                    disabled={actionBusy}
                    onClick={() => {
                      setModalReason('');
                      setActiveModal('return');
                    }}
                    className="px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-medium cursor-pointer"
                  >
                    Return to Staff
                  </button>
                )}

                {((req.status === SupportRequestStatus.InProgress && isOwner) ||
                  (req.status === SupportRequestStatus.EscalatedToAdmin && isAdmin)) && (
                  <button
                    type="button"
                    disabled={actionBusy}
                    onClick={() => {
                      setModalReason('');
                      setResolutionCode(SupportResolutionCode.InformationProvided);
                      setActiveModal('resolve');
                    }}
                    className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold flex items-center gap-1 cursor-pointer"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" /> Resolve
                  </button>
                )}
              </div>
            </div>

            {/* Messages */}
            <div className="flex-1 overflow-y-auto p-5 space-y-3.5 bg-slate-50/50">
              {req.description && (
                <div className="flex flex-col items-start">
                  <div className="text-[11px] text-slate-500 mb-1">
                    <span className="font-medium">{req.customerName}</span> (Customer) · {formatDateTime(req.createdAt)}
                  </div>
                  <div className="max-w-[82%] rounded-xl px-4 py-2.5 text-sm bg-white border border-slate-200 text-slate-900 whitespace-pre-wrap break-words">
                    {req.description}
                    {parseAttachmentUrls(req.attachmentUrl).length > 0 && (
                      <div className="mt-2 flex flex-wrap gap-2">
                        {parseAttachmentUrls(req.attachmentUrl).map((url, idx) => (
                          <img
                            key={idx}
                            src={url}
                            alt="Attachment"
                            onClick={() => setPreviewImageUrl(url)}
                            className="w-24 h-24 rounded-lg object-cover border border-slate-200 cursor-zoom-in hover:opacity-90"
                          />
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              )}

              {req.messages.map((msg) => {
                if (msg.senderRole === 'System') {
                  return (
                    <div key={msg.id} className="text-center text-[11px] text-slate-400 py-1">
                      {msg.content} · {formatDateTime(msg.createdAt)}
                    </div>
                  );
                }
                const isCustomer = msg.senderRole === 'Customer';
                const images = parseAttachmentUrls(msg.attachmentUrl);
                const showText = !(images.length > 0 && msg.content.trim() === IMAGE_ONLY_PLACEHOLDER);

                return (
                  <div key={msg.id} className={`flex flex-col ${isCustomer ? 'items-start' : 'items-end'}`}>
                    <div className="text-[11px] text-slate-500 mb-1 flex items-center gap-1.5">
                      <span className="font-medium">{msg.senderName}</span>
                      <span>({msg.senderRole})</span>
                      {msg.isInternal && (
                        <span className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 font-semibold text-[10px] inline-flex items-center gap-0.5">
                          <Lock className="w-2.5 h-2.5" /> Internal
                        </span>
                      )}
                      <span>· {formatDateTime(msg.createdAt)}</span>
                    </div>
                    <div
                      className={`max-w-[82%] rounded-xl px-4 py-2.5 text-sm whitespace-pre-wrap break-words ${
                        msg.isInternal
                          ? 'bg-amber-50 border border-amber-200 text-amber-950'
                          : isCustomer
                          ? 'bg-white border border-slate-200 text-slate-900'
                          : 'bg-slate-900 text-white'
                      }`}
                    >
                      {showText && <div>{msg.content}</div>}
                      {images.length > 0 && (
                        <div className={`${showText ? 'mt-2' : ''} flex flex-wrap gap-2`}>
                          {images.map((url, idx) => (
                            <img
                              key={idx}
                              src={url}
                              alt="Attachment"
                              onClick={() => setPreviewImageUrl(url)}
                              className="w-24 h-24 rounded-lg object-cover border border-slate-200/60 cursor-zoom-in hover:opacity-90"
                            />
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Staff Composer with Multi-Image Paste */}
            {req.status !== SupportRequestStatus.Closed && (
              <form onSubmit={handleStaffReply} className="p-3.5 border-t border-slate-200 bg-white space-y-2">
                {(replyAttachments.length > 0 || uploading) && (
                  <div className="flex items-center gap-2 flex-wrap">
                    {replyAttachments.map((url, idx) => (
                      <div
                        key={`${url}-${idx}`}
                        className="relative w-14 h-14 rounded-xl overflow-hidden border border-slate-200 bg-slate-100 shrink-0"
                      >
                        <img src={url} alt="" className="w-full h-full object-cover" />
                        <button
                          type="button"
                          onClick={() => setReplyAttachments((prev) => prev.filter((_, i) => i !== idx))}
                          className="absolute top-0.5 right-0.5 w-5 h-5 rounded-full bg-slate-900/80 hover:bg-slate-900 text-white flex items-center justify-center cursor-pointer"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      </div>
                    ))}
                    {uploading && (
                      <div className="w-14 h-14 rounded-xl border border-slate-200 bg-slate-50 flex items-center justify-center shrink-0">
                        <Loader2 className="w-4 h-4 text-slate-500 animate-spin" />
                      </div>
                    )}
                  </div>
                )}

                <label className="inline-flex items-center gap-2 text-xs text-slate-600 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={isInternalNote}
                    onChange={(e) => setIsInternalNote(e.target.checked)}
                    className="rounded border-slate-300"
                  />
                  <span>Internal note (hidden from customer)</span>
                </label>

                <div className="flex items-center gap-2">
                  <label
                    className="p-2 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-600 cursor-pointer shrink-0"
                    title={`Attach images (${replyAttachments.length}/${MAX_SUPPORT_IMAGES})`}
                  >
                    <Paperclip className="w-4 h-4" />
                    <input
                      type="file"
                      multiple
                      accept="image/png,image/jpeg,image/webp"
                      className="hidden"
                      disabled={uploading || replyAttachments.length >= MAX_SUPPORT_IMAGES}
                      onChange={(e) => {
                        const list = Array.from(e.target.files ?? []);
                        if (list.length > 0) void uploadStaffImages(list);
                        e.target.value = '';
                      }}
                    />
                  </label>
                  <input
                    type="text"
                    value={replyText}
                    onChange={(e) => setReplyText(e.target.value)}
                    onPaste={handleStaffPaste}
                    placeholder={
                      isInternalNote
                        ? 'Add internal note (Ctrl+V to paste images)...'
                        : 'Reply to customer (Ctrl+V to paste images)...'
                    }
                    disabled={sending}
                    className={`flex-1 rounded-lg border px-3.5 py-2 text-sm focus:outline-none ${
                      isInternalNote
                        ? 'bg-amber-50 border-amber-300 text-amber-950'
                        : 'bg-slate-50 border-slate-200 text-slate-900'
                    }`}
                  />
                  <button
                    type="submit"
                    disabled={(!replyText.trim() && replyAttachments.length === 0) || sending || uploading}
                    className="px-4 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 disabled:opacity-40 text-white text-sm font-medium cursor-pointer"
                  >
                    {sending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
                  </button>
                </div>
              </form>
            )}
          </div>

          {/* Right (~34%): Clean 2-Tab Context Panel */}
          <div className="lg:col-span-4 bg-white rounded-xl border border-slate-200 overflow-hidden flex flex-col max-h-[78vh]">
            <div className="grid grid-cols-2 border-b border-slate-200 text-xs font-semibold">
              <button
                type="button"
                onClick={() => setContextTab('overview')}
                className={`py-3 text-center transition-colors cursor-pointer ${
                  contextTab === 'overview'
                    ? 'text-slate-900 border-b-2 border-slate-900 bg-white'
                    : 'text-slate-500 hover:text-slate-800 bg-slate-50/50'
                }`}
              >
                Overview & Actions
              </button>
              <button
                type="button"
                onClick={() => setContextTab('logs')}
                className={`py-3 text-center transition-colors cursor-pointer ${
                  contextTab === 'logs'
                    ? 'text-slate-900 border-b-2 border-slate-900 bg-white'
                    : 'text-slate-500 hover:text-slate-800 bg-slate-50/50'
                }`}
              >
                Timeline & Logs
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-4 space-y-4">
              {contextTab === 'overview' ? (
                <>
                  {ctx.escrow?.isUnlockSoonWarning && (
                    <div className="rounded-lg bg-amber-50 border border-amber-300 p-3 text-xs text-amber-900 flex items-start gap-2">
                      <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                      <div>
                        <div className="font-semibold">Payout unlocks soon</div>
                        <div>Scheduled: {formatDateTime(ctx.escrow.unlockAt)}</div>
                      </div>
                    </div>
                  )}

                  {/* Customer */}
                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <h3 className="text-[11px] font-bold uppercase tracking-wider text-slate-400">Customer</h3>
                      <button
                        type="button"
                        onClick={() => setRevealContact((v) => !v)}
                        className="text-[11px] text-slate-500 hover:text-slate-900 flex items-center gap-1 cursor-pointer"
                      >
                        {revealContact ? <EyeOff className="w-3 h-3" /> : <Eye className="w-3 h-3" />}
                        {revealContact ? 'Hide' : 'Reveal'}
                      </button>
                    </div>
                    <div className="text-sm font-semibold text-slate-900">{req.customerName}</div>
                    <div className="text-xs text-slate-600">
                      {revealContact ? req.customerEmail : maskEmail(req.customerEmail)}
                    </div>
                    {req.customerPhone && (
                      <div className="text-xs text-slate-600">
                        {revealContact ? req.customerPhone : maskPhone(req.customerPhone)}
                      </div>
                    )}
                    <div className="grid grid-cols-3 gap-2 pt-1 text-center">
                      <div className="rounded-lg bg-slate-50 py-1.5">
                        <div className="text-xs font-bold text-slate-900">{ctx.customerTotalOrders}</div>
                        <div className="text-[10px] text-slate-500">Orders</div>
                      </div>
                      <div className="rounded-lg bg-slate-50 py-1.5">
                        <div className="text-xs font-bold text-slate-900">{ctx.customerTotalSupportRequests}</div>
                        <div className="text-[10px] text-slate-500">Support</div>
                      </div>
                      <div className="rounded-lg bg-slate-50 py-1.5">
                        <div className="text-xs font-bold text-slate-900">{ctx.customerTotalDisputes}</div>
                        <div className="text-[10px] text-slate-500">Disputes</div>
                      </div>
                    </div>
                  </div>

                  {/* Ticket Code Inspect Lookup */}
                  <div className="pt-3 border-t border-slate-100 space-y-2">
                    <h3 className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                      Ticket Inspect
                    </h3>
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        const code = inspectInput.trim();
                        if (code) setInspectTicketCode(code);
                      }}
                      className="flex items-center gap-1.5"
                    >
                      <input
                        type="text"
                        value={inspectInput}
                        onChange={(e) => setInspectInput(e.target.value)}
                        placeholder="Paste ticket code (TKT-...)"
                        className="flex-1 rounded-lg bg-slate-50 border border-slate-200 px-2.5 py-1.5 text-xs text-slate-900 font-mono focus:outline-none focus:border-slate-400"
                      />
                      <button
                        type="submit"
                        disabled={!inspectInput.trim()}
                        className="px-2.5 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 disabled:opacity-40 text-white text-xs font-semibold cursor-pointer shrink-0"
                      >
                        Inspect
                      </button>
                    </form>
                  </div>

                  {/* Compact Quick Actions with explicit inline disabled reasons */}
                  <div className="pt-3 border-t border-slate-100 space-y-2.5">
                    <h3 className="text-[11px] font-bold uppercase tracking-wider text-slate-400">Actions</h3>

                    <div className="space-y-1">
                      <button
                        type="button"
                        disabled={!ctx.eligibility.canResendEmail || actionBusy}
                        title={ctx.eligibility.resendEmailDisabledReason || 'Choose a linked email to resend'}
                        onClick={openEmailListModal}
                        className="w-full px-3 py-2 rounded-lg border border-slate-200 hover:bg-slate-50 disabled:opacity-45 text-left text-xs font-medium text-slate-800 flex items-center gap-2 cursor-pointer disabled:cursor-not-allowed"
                      >
                        <Mail className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                        <span>Resend email ({req.emailResendCount}/3)</span>
                      </button>
                      {!ctx.eligibility.canResendEmail && ctx.eligibility.resendEmailDisabledReason && (
                        <div className="text-[11px] text-slate-500 px-1">{ctx.eligibility.resendEmailDisabledReason}</div>
                      )}
                    </div>

                    {ctx.eligibility.issuedTicketEmailTarget && (
                      <div className="space-y-1">
                        <button
                          type="button"
                          disabled={!ctx.eligibility.canSendIssuedTicketEmail || actionBusy}
                          title={ctx.eligibility.sendIssuedTicketEmailDisabledReason || 'Send issued ticket by email'}
                          onClick={() => setActiveModal('sendTicketEmail')}
                          className="w-full px-3 py-2 rounded-lg border border-sky-200 bg-sky-50/60 hover:bg-sky-50 disabled:opacity-45 text-left text-xs font-medium text-sky-900 flex items-center gap-2 cursor-pointer disabled:cursor-not-allowed"
                        >
                          <Mail className="w-3.5 h-3.5 text-sky-600 shrink-0" />
                          <span>Send ticket by email ({req.emailResendCount}/3)</span>
                        </button>
                        {!ctx.eligibility.canSendIssuedTicketEmail &&
                          ctx.eligibility.sendIssuedTicketEmailDisabledReason && (
                            <div className="text-[11px] text-slate-500 px-1">
                              {ctx.eligibility.sendIssuedTicketEmailDisabledReason}
                            </div>
                          )}
                      </div>
                    )}

                    <div className="space-y-1">
                      <button
                        type="button"
                        disabled={!ctx.eligibility.canUnlockTicket || actionBusy}
                        title={ctx.eligibility.unlockTicketDisabledReason || 'Release stuck verification lock'}
                        onClick={() => openUnlockModal()}
                        className="w-full px-3 py-2 rounded-lg border border-amber-200 bg-amber-50/60 hover:bg-amber-50 disabled:opacity-45 text-left text-xs font-medium text-amber-900 flex items-center gap-2 cursor-pointer disabled:cursor-not-allowed"
                      >
                        <Unlock className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                        <span>Unlock stuck ticket</span>
                      </button>
                      {!ctx.eligibility.canUnlockTicket && ctx.eligibility.unlockTicketDisabledReason && (
                        <div className="text-[11px] text-slate-500 px-1">{ctx.eligibility.unlockTicketDisabledReason}</div>
                      )}
                    </div>

                    <div className="space-y-1">
                      <button
                        type="button"
                        disabled={!ctx.eligibility.canConvertToDispute || actionBusy}
                        title={ctx.eligibility.convertToDisputeDisabledReason || 'Convert to Dispute'}
                        onClick={() => {
                          setModalReason('');
                          setActiveModal('convert');
                        }}
                        className="w-full px-3 py-2 rounded-lg border border-rose-200 bg-rose-50/60 hover:bg-rose-50 disabled:opacity-45 text-left text-xs font-medium text-rose-800 flex items-center gap-2 cursor-pointer disabled:cursor-not-allowed"
                      >
                        <AlertTriangle className="w-3.5 h-3.5 text-rose-600 shrink-0" />
                        <span>Convert to Dispute</span>
                      </button>
                      {!ctx.eligibility.canConvertToDispute && ctx.eligibility.convertToDisputeDisabledReason && (
                        <div className="text-[11px] text-slate-500 px-1">{ctx.eligibility.convertToDisputeDisabledReason}</div>
                      )}
                    </div>
                  </div>

                  {/* Order & Payout */}
                  {ctx.escrow && (
                    <div className="pt-3 border-t border-slate-100 space-y-1.5 text-xs">
                      <h3 className="text-[11px] font-bold uppercase tracking-wider text-slate-400">Order & Payout</h3>
                      <div className="font-semibold text-slate-900">{ctx.escrow.eventName}</div>
                      <div className="flex justify-between text-slate-600">
                        <span>Status</span>
                        <span className="font-semibold text-slate-900">{ctx.escrow.status}</span>
                      </div>
                      <div className="flex justify-between text-slate-600">
                        <span>Buyer paid</span>
                        <span className="font-mono font-semibold">{formatVnd(ctx.escrow.totalBuyerPaid)}</span>
                      </div>
                      <div className="flex justify-between text-slate-600">
                        <span>Seller payout</span>
                        <span className="font-mono font-semibold">{formatVnd(ctx.escrow.netSellerPayout)}</span>
                      </div>
                      {ctx.escrow.newTicketCode && (
                        <div className="flex justify-between items-center text-slate-600">
                          <span>Issued ticket</span>
                          <button
                            type="button"
                            onClick={() => setInspectTicketCode(ctx.escrow!.newTicketCode!)}
                            className="font-mono font-semibold text-slate-900 underline hover:text-slate-600 cursor-pointer"
                          >
                            {ctx.escrow.newTicketCode}
                          </button>
                        </div>
                      )}
                      {ctx.escrow.maskedPayoutAccount && (
                        <div className="flex justify-between text-slate-600">
                          <span>Account</span>
                          <span className="font-mono">{ctx.escrow.maskedPayoutAccount}</span>
                        </div>
                      )}
                      {ctx.escrow.payoutLastError && (
                        <div className="text-rose-600 bg-rose-50 p-2 rounded-lg mt-1">{ctx.escrow.payoutLastError}</div>
                      )}
                    </div>
                  )}

                  {/* Related Dispute */}
                  {ctx.relatedDispute && (
                    <div className="rounded-lg border border-rose-200 bg-rose-50/40 p-3 text-xs flex items-center justify-between">
                      <div>
                        <div className="font-bold text-rose-700">Dispute: {ctx.relatedDispute.disputeCode}</div>
                        <div className="text-slate-600">{ctx.relatedDispute.status}</div>
                      </div>
                      <Link
                        to="/admin/disputes"
                        className="text-rose-700 hover:underline font-semibold flex items-center gap-1"
                      >
                        Open <ExternalLink className="w-3 h-3" />
                      </Link>
                    </div>
                  )}
                </>
              ) : (
                <>
                  {/* Timeline */}
                  {ctx.timeline.length > 0 && (
                    <div className="space-y-2">
                      <h3 className="text-[11px] font-bold uppercase tracking-wider text-slate-400">Order Timeline</h3>
                      <div className="space-y-2">
                        {ctx.timeline.map((step, i) => (
                          <div key={i} className="flex items-start gap-2.5 text-xs">
                            <span
                              className={`w-2 h-2 rounded-full mt-1.5 shrink-0 ${
                                step.status === 'done'
                                  ? 'bg-emerald-500'
                                  : step.status === 'warning'
                                  ? 'bg-amber-500'
                                  : 'bg-slate-300'
                              }`}
                            />
                            <div className="min-w-0 flex-1">
                              <div className="font-semibold text-slate-800">{step.label}</div>
                              {step.detail && <div className="text-slate-500 break-words">{step.detail}</div>}
                              {step.timestamp && (
                                <div className="text-[10px] text-slate-400">{formatDateTime(step.timestamp)}</div>
                              )}
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Transfers */}
                  {ctx.incomingTransfers.length > 0 && (
                    <div className="pt-3 border-t border-slate-100 space-y-2 text-xs">
                      <h3 className="text-[11px] font-bold uppercase tracking-wider text-slate-400">Bank Transfers</h3>
                      {ctx.incomingTransfers.map((tr) => (
                        <div key={tr.id} className="rounded-lg bg-slate-50 p-2.5 space-y-0.5">
                          <div className="flex justify-between font-semibold text-slate-900">
                            <span>#{tr.sePayTransactionId}</span>
                            <span className="font-mono">{formatVnd(tr.amount)}</span>
                          </div>
                          <div className="text-slate-600 break-all">{tr.content}</div>
                          <div className="text-[11px] text-slate-500">
                            Match: {tr.matchStatus} · Refund: {tr.refundStatus}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}

                  {/* Active Verifications */}
                  {ctx.activeVerifications.length > 0 && (
                    <div className="pt-3 border-t border-slate-100 space-y-2 text-xs">
                      <h3 className="text-[11px] font-bold uppercase tracking-wider text-slate-400">Active Locks</h3>
                      {ctx.activeVerifications.map((v) => (
                        <div key={v.verificationId} className="rounded-lg bg-slate-50 p-2.5 space-y-1">
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-mono font-semibold text-slate-900">{v.ticketCode}</span>
                            <div className="flex items-center gap-2 shrink-0">
                              <button
                                type="button"
                                onClick={() => setInspectTicketCode(v.ticketCode)}
                                className="text-[11px] font-semibold text-slate-700 hover:text-slate-950 underline cursor-pointer"
                              >
                                Inspect
                              </button>
                              <button
                                type="button"
                                disabled={!v.canUnlock || actionBusy}
                                title={v.unlockDisabledReason || `Unlock ${v.ticketCode}`}
                                onClick={() => openUnlockModal(v.verificationId)}
                                className="px-2 py-0.5 rounded bg-amber-100 hover:bg-amber-200 text-[11px] font-semibold text-amber-900 disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
                              >
                                Unlock
                              </button>
                            </div>
                          </div>
                          <div className="text-slate-600 flex items-center gap-1.5">
                            <Clock className="w-3 h-3" /> {v.state} · {v.ageMinutes}m ago · Auto-release in{' '}
                            {v.minutesUntilAutoRelease}m
                          </div>
                          {!v.canUnlock && v.unlockDisabledReason && (
                            <div className="text-[11px] text-rose-600">{v.unlockDisabledReason}</div>
                          )}
                        </div>
                      ))}
                    </div>
                  )}

                  {/* Emails (with per-item status & Resend) */}
                  {ctx.recentEmails.length > 0 && (
                    <div className="pt-3 border-t border-slate-100 space-y-2 text-xs">
                      <div className="flex items-center justify-between">
                        <h3 className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                          Email Delivery ({req.emailResendCount}/3 resent)
                        </h3>
                      </div>
                      {ctx.recentEmails.map((em) => {
                        const statusStyle =
                          em.status === 'Sent'
                            ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                            : em.status === 'Failed'
                            ? 'bg-rose-50 text-rose-700 border-rose-200'
                            : 'bg-amber-50 text-amber-700 border-amber-200';
                        return (
                          <div key={em.id} className="rounded-lg bg-slate-50 border border-slate-100 p-2.5 space-y-1">
                            <div className="flex items-start justify-between gap-2">
                              <div className="font-semibold text-slate-900 leading-snug break-words flex-1">
                                {em.subject}
                              </div>
                              <span
                                className={`text-[10px] font-semibold px-1.5 py-0.5 rounded border shrink-0 ${statusStyle}`}
                              >
                                {em.status}
                              </span>
                            </div>
                            <div className="text-[11px] text-slate-500">
                              {em.maskedRecipientEmail}
                              {em.orderReference ? ` · Order ${em.orderReference}` : ''}
                              {' · '}
                              {formatDateTime(em.sentAt ?? em.createdAt)}
                            </div>
                            <div className="text-[11px] text-slate-500 flex items-center justify-between gap-2">
                              <span>
                                Attempts {em.attemptCount}/{em.maxAttempts}
                                {!em.isLinked ? ' · View only' : ''}
                              </span>
                              <button
                                type="button"
                                disabled={actionBusy || !em.canResend}
                                title={em.resendDisabledReason || 'Resend this exact email'}
                                onClick={() => void handleResendEmailRecord(em.id)}
                                className="px-2 py-0.5 rounded bg-white hover:bg-slate-100 border border-slate-200 text-[11px] font-semibold text-slate-700 disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed shrink-0"
                              >
                                Resend
                              </button>
                            </div>
                            {!em.canResend && em.resendDisabledReason && (
                              <div className="text-[11px] text-slate-500">{em.resendDisabledReason}</div>
                            )}
                            {em.lastError && <div className="text-rose-600 text-[11px] break-words">{em.lastError}</div>}
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {ctx.timeline.length === 0 &&
                    ctx.incomingTransfers.length === 0 &&
                    ctx.activeVerifications.length === 0 &&
                    ctx.recentEmails.length === 0 && (
                      <div className="text-xs text-slate-400 text-center py-8">
                        No linked order, transfer, or email records found.
                      </div>
                    )}
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Confirmation Modals */}
      {activeModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-xl w-full max-w-md p-5 space-y-4">
            <h3 className="text-base font-bold text-slate-900">
              {activeModal === 'emailList' && `Select Email to Resend (${req?.emailResendCount ?? 0}/3)`}
              {activeModal === 'sendTicketEmail' && `Send Ticket by Email (${req?.emailResendCount ?? 0}/3)`}
              {activeModal === 'unlock' && 'Confirm Ticket Unlock'}
              {activeModal === 'convert' && 'Convert Support Request to Dispute'}
              {activeModal === 'release' && 'Return Request to Queue'}
              {activeModal === 'escalate' && 'Escalate to Admin'}
              {activeModal === 'return' && 'Return Request to Staff'}
              {activeModal === 'resolve' && 'Resolve Support Request'}
            </h3>

            {activeModal === 'emailList' && ctx && (
              <div className="space-y-2 max-h-72 overflow-y-auto">
                {ctx.recentEmails.length === 0 ? (
                  <div className="text-xs text-slate-500 py-4 text-center">No email records found.</div>
                ) : (
                  ctx.recentEmails.map((em) => {
                    const selected = selectedEmailRecordId === em.id;
                    return (
                      <label
                        key={em.id}
                        className={`block rounded-lg border p-2.5 text-xs transition-colors ${
                          !em.canResend
                            ? 'bg-slate-50 border-slate-200 opacity-60 cursor-not-allowed'
                            : selected
                            ? 'bg-slate-900/5 border-slate-900 cursor-pointer'
                            : 'bg-white border-slate-200 hover:bg-slate-50 cursor-pointer'
                        }`}
                      >
                        <div className="flex items-start gap-2">
                          <input
                            type="radio"
                            name="resendEmailRecord"
                            disabled={!em.canResend}
                            checked={selected}
                            onChange={() => setSelectedEmailRecordId(em.id)}
                            className="mt-0.5"
                          />
                          <div className="min-w-0 flex-1 space-y-0.5">
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-semibold text-slate-900 break-words">{em.subject}</span>
                              <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 shrink-0">
                                {em.status}
                              </span>
                            </div>
                            <div className="text-[11px] text-slate-500">
                              {em.maskedRecipientEmail}
                              {em.orderReference ? ` · Order ${em.orderReference}` : ''}
                              {' · '}
                              {formatDateTime(em.sentAt ?? em.createdAt)}
                            </div>
                            {!em.canResend && em.resendDisabledReason && (
                              <div className="text-[11px] text-slate-500">{em.resendDisabledReason}</div>
                            )}
                          </div>
                        </div>
                      </label>
                    );
                  })
                )}
              </div>
            )}

            {activeModal === 'sendTicketEmail' && ctx?.eligibility.issuedTicketEmailTarget && (
              <div className="rounded-lg bg-slate-50 border border-slate-200 p-3 space-y-1.5 text-xs">
                <div className="flex justify-between">
                  <span className="text-slate-500">Ticket Code</span>
                  <span className="font-mono font-semibold text-slate-900">
                    {ctx.eligibility.issuedTicketEmailTarget.ticketCode}
                  </span>
                </div>
                {ctx.eligibility.issuedTicketEmailTarget.paymentReference && (
                  <div className="flex justify-between">
                    <span className="text-slate-500">Order Reference</span>
                    <span className="font-mono font-semibold text-slate-900">
                      {ctx.eligibility.issuedTicketEmailTarget.paymentReference}
                    </span>
                  </div>
                )}
                <div className="flex justify-between">
                  <span className="text-slate-500">Recipient</span>
                  <span className="font-mono text-slate-900">
                    {ctx.eligibility.issuedTicketEmailTarget.maskedRecipientEmail}
                  </span>
                </div>
              </div>
            )}

            {activeModal === 'convert' && ctx?.escrow && (
              <div className="rounded-lg bg-rose-50/60 border border-rose-200 p-3 space-y-1 text-xs">
                <div className="flex justify-between">
                  <span className="text-slate-600">Order Reference</span>
                  <span className="font-mono font-semibold text-slate-900">
                    {ctx.escrow.paymentReference || ctx.escrow.escrowId}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-600">Event</span>
                  <span className="font-semibold text-slate-900 truncate max-w-[220px]">{ctx.escrow.eventName}</span>
                </div>
              </div>
            )}

            {activeModal === 'unlock' && ctx && ctx.activeVerifications.length > 0 && (
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Target Ticket Lock (required)
                </label>
                {ctx.activeVerifications.length > 1 ? (
                  <select
                    value={selectedUnlockVerificationId}
                    onChange={(e) => setSelectedUnlockVerificationId(e.target.value)}
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs font-mono text-slate-900 bg-white focus:outline-none focus:border-slate-400"
                  >
                    <option value="">-- Select exact ticket code to unlock --</option>
                    {ctx.activeVerifications.map((v) => (
                      <option key={v.verificationId} value={v.verificationId} disabled={!v.canUnlock}>
                        {v.ticketCode} · {v.state} ({v.ageMinutes}m ago)
                        {!v.canUnlock && v.unlockDisabledReason ? ` — ${v.unlockDisabledReason}` : ''}
                      </option>
                    ))}
                  </select>
                ) : (
                  <div className="rounded-lg bg-amber-50 border border-amber-200 px-3 py-2 text-xs text-amber-950 flex items-center justify-between">
                    <span className="font-mono font-semibold">{ctx.activeVerifications[0].ticketCode}</span>
                    <span className="text-[11px] text-amber-800">
                      {ctx.activeVerifications[0].state} · {ctx.activeVerifications[0].ageMinutes}m ago
                    </span>
                  </div>
                )}
              </div>
            )}

            {activeModal === 'resolve' && (
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Resolution Code</label>
                <select
                  value={resolutionCode}
                  onChange={(e) => setResolutionCode(Number(e.target.value) as SupportResolutionCode)}
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-900"
                >
                  {RESOLUTION_OPTIONS.filter(
                    (opt) =>
                      !opt.adminMoneyOnly ||
                      (isAdmin && req?.status === SupportRequestStatus.EscalatedToAdmin && canSelfApproveMoney)
                  ).map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {activeModal !== 'emailList' && activeModal !== 'sendTicketEmail' && (
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  {activeModal === 'resolve'
                    ? 'Resolution Message (sent to customer)'
                    : activeModal === 'return'
                    ? 'Guidance for Staff (required)'
                    : activeModal === 'release'
                    ? 'Handoff Note (optional)'
                    : 'Reason (required)'}
                </label>
                <textarea
                  rows={3}
                  value={modalReason}
                  onChange={(e) => setModalReason(e.target.value)}
                  placeholder={
                    activeModal === 'resolve'
                      ? 'Explain the resolution clearly for the customer...'
                      : activeModal === 'return'
                      ? 'Provide internal instructions for the assigned staff...'
                      : activeModal === 'release'
                      ? 'Short handoff note for the next staff member (optional)...'
                      : 'Enter audit reason...'
                  }
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-900 focus:outline-none focus:border-slate-400"
                />
              </div>
            )}

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setActiveModal(null)}
                className="px-4 py-2 rounded-lg bg-slate-100 hover:bg-slate-200 text-xs font-semibold text-slate-700 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={
                  actionBusy ||
                  (activeModal === 'emailList' && !selectedEmailRecordId) ||
                  (activeModal === 'sendTicketEmail' && !ctx?.eligibility.issuedTicketEmailTarget) ||
                  (activeModal !== 'release' &&
                    activeModal !== 'emailList' &&
                    activeModal !== 'sendTicketEmail' &&
                    !modalReason.trim()) ||
                  (activeModal === 'unlock' && !selectedUnlockVerificationId)
                }
                onClick={() => {
                  if (activeModal === 'emailList') void handleResendEmailRecord(selectedEmailRecordId);
                  else if (activeModal === 'sendTicketEmail') void handleSendIssuedTicketEmail();
                  else if (activeModal === 'unlock') void handleUnlockTicket();
                  else if (activeModal === 'convert') void handleConvertToDispute();
                  else if (activeModal === 'release')
                    void runStatusAction('Release', modalReason.trim() || 'Returned to queue');
                  else if (activeModal === 'escalate') void runStatusAction('Escalate', modalReason.trim());
                  else if (activeModal === 'return')
                    void runStatusAction('ReturnFromEscalation', modalReason.trim());
                  else if (activeModal === 'resolve')
                    void runStatusAction('Resolve', modalReason.trim(), resolutionCode);
                }}
                className={`px-4 py-2 rounded-lg text-xs font-semibold text-white disabled:opacity-45 cursor-pointer ${
                  activeModal === 'convert'
                    ? 'bg-rose-600 hover:bg-rose-700'
                    : activeModal === 'unlock'
                    ? 'bg-amber-600 hover:bg-amber-700'
                    : 'bg-slate-900 hover:bg-slate-800'
                }`}
              >
                {actionBusy ? 'Processing...' : 'Confirm'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Ticket Full Inspect Modal (reused from US-17.5) */}
      <OrganizerTicketInspectModal
        ticketCode={inspectTicketCode}
        apiBase={organizerApiBase}
        onClose={() => setInspectTicketCode(null)}
      />

      {/* Image Lightbox */}
      {previewImageUrl && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/85 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setPreviewImageUrl(null)}
        >
          <button
            type="button"
            onClick={() => setPreviewImageUrl(null)}
            className="absolute top-5 right-5 p-2 rounded-full bg-white/10 hover:bg-white/20 text-white cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
          <img
            src={previewImageUrl}
            alt="Full preview"
            onClick={(e) => e.stopPropagation()}
            className="max-w-[92vw] max-h-[88vh] rounded-2xl object-contain shadow-2xl"
          />
        </div>
      )}
    </div>
  );
};

export default StaffSupportConsolePage;
