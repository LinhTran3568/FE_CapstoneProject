import { useSupportDetail } from '../hooks/useSupportDetail';
import React, { useState, useEffect, useLayoutEffect, useMemo, useCallback, useRef } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  Plus,
  Send,
  Paperclip,
  Loader2,
  RefreshCw,
  CheckCircle2,
  XCircle,
  RotateCcw,
  AlertTriangle,
  ExternalLink,
  X,
  ChevronDown,
  ArrowDown,
  Check,
} from 'lucide-react';
import { supportApi, ordersApi, type BuyerOrderDto } from '@ticketshield/api-client';
import {
  SupportRequestCategory,
  SupportRequestStatus,
  type SupportRequestSummaryDto,
  type SupportRequestDetailDto,
} from '@ticketshield/types';
import { useUIStore } from '../stores/uiStore';
import {
  MAX_SUPPORT_IMAGES,
  IMAGE_ONLY_PLACEHOLDER,
  parseAttachmentUrls,
  serializeAttachmentUrls,
  extractClipboardImages,
  markSupportRequestSeen,
} from '../utils/supportAttachments';
import { useSupportSignalR } from '../hooks/useSupportSignalR';
import { buildSupportChat } from '../utils/supportChat';

const CATEGORY_OPTIONS: { value: SupportRequestCategory; label: string; key: string }[] = [
  { value: SupportRequestCategory.PaymentNotReflected, label: 'Payment not reflected', key: 'PaymentNotReflected' },
  { value: SupportRequestCategory.TicketLockedWhileListing, label: 'Ticket locked while listing', key: 'TicketLockedWhileListing' },
  { value: SupportRequestCategory.EmailNotReceived, label: 'Email / ticket not received', key: 'EmailNotReceived' },
  { value: SupportRequestCategory.SellerPayoutInquiry, label: 'Seller payout inquiry', key: 'SellerPayoutInquiry' },
  { value: SupportRequestCategory.BuyerRefundInquiry, label: 'Buyer refund inquiry', key: 'BuyerRefundInquiry' },
  { value: SupportRequestCategory.Other, label: 'Other inquiry', key: 'Other' },
];

const STATUS_META: Record<SupportRequestStatus, { label: string; className: string }> = {
  [SupportRequestStatus.Open]: { label: 'Open', className: 'bg-sky-500/15 text-sky-300 border-sky-500/30' },
  [SupportRequestStatus.InProgress]: { label: 'In Progress', className: 'bg-amber-500/15 text-amber-300 border-amber-500/30' },
  [SupportRequestStatus.EscalatedToAdmin]: { label: 'In Progress', className: 'bg-amber-500/15 text-amber-300 border-amber-500/30' },
  [SupportRequestStatus.Resolved]: { label: 'Resolved', className: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30' },
  [SupportRequestStatus.Closed]: { label: 'Closed', className: 'bg-white/10 text-white/60 border-white/15' },
};

const parseCategoryParam = (raw: string | null): SupportRequestCategory => {
  if (!raw) return SupportRequestCategory.PaymentNotReflected;
  const byKey = CATEGORY_OPTIONS.find((c) => c.key.toLowerCase() === raw.toLowerCase());
  if (byKey) return byKey.value;
  const asNum = Number(raw);
  if (!Number.isNaN(asNum) && CATEGORY_OPTIONS.some((c) => c.value === asNum)) {
    return asNum as SupportRequestCategory;
  }
  return SupportRequestCategory.Other;
};

const formatDateTime = (iso?: string | null) => {
  if (!iso) return '—';
  return new Date(iso).toLocaleString('vi-VN', {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
};

export const SupportCenterPage: React.FC = () => {
  const [searchParams, setSearchParams] = useSearchParams();
  const { showToast } = useUIStore();

  const [requests, setRequests] = useState<SupportRequestSummaryDto[]>([]);
  const [loadingList, setLoadingList] = useState(true);

  // Create form state
  const [showCreate, setShowCreate] = useState(false);
  const [category, setCategory] = useState<SupportRequestCategory>(SupportRequestCategory.PaymentNotReflected);
  const [subject, setSubject] = useState('');
  const [description, setDescription] = useState('');
  const [selectedOrderId, setSelectedOrderId] = useState('');
  const [paymentReference, setPaymentReference] = useState('');
  const [myOrders, setMyOrders] = useState<BuyerOrderDto[]>([]);
  const [loadingOrders, setLoadingOrders] = useState(false);
  const [categoryDropdownOpen, setCategoryDropdownOpen] = useState(false);
  const [orderDropdownOpen, setOrderDropdownOpen] = useState(false);
  const categoryDropdownRef = useRef<HTMLDivElement>(null);
  const orderDropdownRef = useRef<HTMLDivElement>(null);
  const [createAttachments, setCreateAttachments] = useState<string[]>([]);
  const [uploading, setUploading] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  // Reply state
  const [replyText, setReplyText] = useState('');
  const [replyAttachments, setReplyAttachments] = useState<string[]>([]);
  const [sendingReply, setSendingReply] = useState(false);
  const [actionLoading, setActionLoading] = useState(false);
  const [previewImageUrl, setPreviewImageUrl] = useState<string | null>(null);

  const chatViewportRef = useRef<HTMLDivElement>(null);
  const openedThreadRef = useRef<string | null>(null);
  const [showLatestMessages, setShowLatestMessages] = useState(false);

  const updateScrollIndicator = useCallback(() => {
    const view = chatViewportRef.current;
    setShowLatestMessages(Boolean(view && view.scrollHeight - view.clientHeight - view.scrollTop > 48));
  }, []);

  const loadList = useCallback(async () => {
    try {
      const data = await supportApi.getMine();
      setRequests(Array.isArray(data) ? data : []);
    } catch {
      showToast('Failed to load support requests.', 'error');
    } finally {
      setLoadingList(false);
    }
  }, [showToast]);

  const reportDetailError = useCallback(() => showToast('Failed to load request details.', 'error'), [showToast]);
  const { selectedId, detail, loadingDetail, loadDetail, select, captureSelection, actionId } =
    useSupportDetail(detailAdapter, markDetailSeen, reportDetailError);

  const setSelectedId = useCallback((id: string | null) => {
    if (!select(id)) return;
    setReplyText('');
    setReplyAttachments([]);
    setUploading(false);
    setPreviewImageUrl(null);
    setSendingReply(false);
    setActionLoading(false);
  }, [select]);

  useEffect(() => {
    void loadList();
  }, [loadList]);

  // Handle query params (?id=... or ?category=...&ref=...)
  useEffect(() => {
    const idParam = searchParams.get('id');
    const catParam = searchParams.get('category');
    const refParam = searchParams.get('ref');
    if (idParam) {
      setShowCreate(false);
      setSelectedId(idParam);
      setSearchParams({}, { replace: true });
      return;
    }
    if (catParam || refParam) {
      setCategory(parseCategoryParam(catParam));
      if (refParam) {
        setSelectedOrderId('__manual__');
        setPaymentReference(refParam);
      }
      setShowCreate(true);
      setSelectedId(null);
      setSearchParams({}, { replace: true });
    }
  }, [searchParams, setSearchParams, setSelectedId]);

  // Load customer's recent orders for the optional Related Order dropdown
  useEffect(() => {
    if (!showCreate) return;
    let active = true;
    setLoadingOrders(true);
    ordersApi
      .getMyOrders({ page: 1, size: 20 })
      .then((res) => {
        if (active) setMyOrders(res?.orders?.items ?? []);
      })
      .catch(() => {
        // Non-blocking: customer can still submit without selecting an order
      })
      .finally(() => {
        if (active) setLoadingOrders(false);
      });
    return () => {
      active = false;
    };
  }, [showCreate]);

  useEffect(() => {
    if (!orderDropdownOpen && !categoryDropdownOpen) return;
    const handleClickOutside = (event: MouseEvent) => {
      if (orderDropdownRef.current && !orderDropdownRef.current.contains(event.target as Node)) {
        setOrderDropdownOpen(false);
      }
      if (categoryDropdownRef.current && !categoryDropdownRef.current.contains(event.target as Node)) {
        setCategoryDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [orderDropdownOpen, categoryDropdownOpen]);

  // Realtime SignalR subscription (/hubs/support) with per-request coalescing & catch-up
  useSupportSignalR({
    enabled: true,
    onBatch: (batch) => {
      void loadList();
      if (!selectedId) return;
      const target = batch.items.find((x) => x.requestId === selectedId.toLowerCase());
      if (target) {
        void loadDetail(selectedId, !target.requiresFullRefresh);
      } else if (batch.hasWildcard) {
        void loadDetail(selectedId, false);
      }
    },
    onCatchUp: () => {
      void loadList();
      if (selectedId) {
        void loadDetail(selectedId, false);
      }
    },
  });

  const { lines: chatLines, resolutionActionId } = useMemo(() => buildSupportChat(detail), [detail]);
  const visibleThreadId = !showCreate && !loadingDetail && actionId ? actionId : null;

  useLayoutEffect(() => {
    const view = chatViewportRef.current;
    if (!view || !visibleThreadId) {
      openedThreadRef.current = null;
      setShowLatestMessages(false);
      return;
    }

    if (openedThreadRef.current !== visibleThreadId) {
      openedThreadRef.current = visibleThreadId;
      view.scrollTop = view.scrollHeight;
    }
    updateScrollIndicator();
  }, [visibleThreadId, chatLines, resolutionActionId, updateScrollIndicator]);

  const jumpToLatestMessages = () => {
    const view = chatViewportRef.current;
    if (view) view.scrollTo({ top: view.scrollHeight, behavior: 'smooth' });
  };

  const uploadFiles = async (files: File[], target: 'create' | 'reply') => {
    if (target === 'reply' && !actionId) return;
    const isCurrent = captureSelection();
    const current = target === 'create' ? createAttachments : replyAttachments;
    const remaining = MAX_SUPPORT_IMAGES - current.length;
    if (remaining <= 0) {
      showToast(`Maximum ${MAX_SUPPORT_IMAGES} images per message.`, 'warning');
      return;
    }

    const batch = files.slice(0, remaining);
    setUploading(true);
    try {
      const uploadedUrls: string[] = [];
      for (const file of batch) {
        const form = new FormData();
        form.append('file', file);
        const res = await supportApi.uploadAttachment(form);
        uploadedUrls.push(res.url);
      }
      if (target === 'create') {
        setCreateAttachments((prev) => [...prev, ...uploadedUrls].slice(0, MAX_SUPPORT_IMAGES));
      } else if (isCurrent()) {
        setReplyAttachments((prev) => [...prev, ...uploadedUrls].slice(0, MAX_SUPPORT_IMAGES));
      }
    } catch (err: any) {
      showToast(err?.message || 'Upload failed.', 'error');
    } finally {
      if (target === 'create' || isCurrent()) setUploading(false);
    }
  };

  const handlePasteImages = (e: React.ClipboardEvent, target: 'create' | 'reply') => {
    const files = extractClipboardImages(e);
    if (files.length === 0) return;
    e.preventDefault();
    void uploadFiles(files, target);
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!subject.trim() || !description.trim()) {
      showToast('Subject and description are required.', 'warning');
      return;
    }

    setSubmitting(true);
    try {
      const selectedOrder =
        selectedOrderId && selectedOrderId !== '__manual__'
          ? myOrders.find((o) => o.orderId === selectedOrderId)
          : undefined;
      const effectiveRef =
        selectedOrder?.paymentReference?.trim() ||
        (selectedOrderId === '__manual__' ? paymentReference.trim() : '') ||
        null;

      const created = await supportApi.create({
        category,
        subject: subject.trim(),
        description: description.trim(),
        relatedEscrowId: selectedOrder?.orderId ?? null,
        paymentReference: effectiveRef,
        attachmentUrl: serializeAttachmentUrls(createAttachments),
      });

      markSupportRequestSeen(created.id, created.updatedAt);
      showToast(`Request ${created.code} created.`, 'success');
      setSubject('');
      setDescription('');
      setSelectedOrderId('');
      setPaymentReference('');
      setCreateAttachments([]);
      setShowCreate(false);
      await loadList();
      setSelectedId(created.id);
    } catch (err: any) {
      showToast(err?.message || 'Could not create request.', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const handleReply = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!actionId || (!replyText.trim() && replyAttachments.length === 0)) return;

    const isCurrent = captureSelection();
    setSendingReply(true);
    try {
      await supportApi.reply(actionId, {
        content: replyText.trim() || IMAGE_ONLY_PLACEHOLDER,
        attachmentUrl: serializeAttachmentUrls(replyAttachments),
      });
      if (!isCurrent()) return;
      setReplyText('');
      setReplyAttachments([]);
      await loadDetail(actionId, false);
      await loadList();
    } catch (err: any) {
      if (!isCurrent()) return;
      void loadDetail(actionId, false);
      showToast(err?.message || 'Failed to send reply.', 'error');
    } finally {
      if (isCurrent()) setSendingReply(false);
    }
  };

  const handleCustomerAction = async (
    action: 'Cancel' | 'ConfirmClosed' | 'Reopen'
  ) => {
    if (!actionId) return;
    const isCurrent = captureSelection();
    setActionLoading(true);
    try {
      await supportApi.performCustomerAction(actionId, { action });
      if (!isCurrent()) return;
      await loadDetail(actionId, false);
      await loadList();
      showToast('Request updated.', 'success');
    } catch (err: any) {
      if (!isCurrent()) return;
      void loadDetail(actionId, false);
      showToast(err?.message || 'Action failed.', 'error');
    } finally {
      if (isCurrent()) setActionLoading(false);
    }
  };

  const canReply =
    detail &&
    detail.status !== SupportRequestStatus.Closed &&
    detail.status !== SupportRequestStatus.Resolved;

  const renderThumbnailStrip = (urls: string[], onRemove: (idx: number) => void) => {
    if (urls.length === 0 && !uploading) return null;
    return (
      <div className="flex items-center gap-2 flex-wrap mb-2">
        {urls.map((url, idx) => (
          <div
            key={`${url}-${idx}`}
            className="relative w-14 h-14 rounded-xl overflow-hidden border border-white/15 bg-black/40 group shrink-0"
          >
            <img src={url} alt="" className="w-full h-full object-cover" />
            <button
              type="button"
              onClick={() => onRemove(idx)}
              className="absolute top-0.5 right-0.5 w-5 h-5 rounded-full bg-black/80 hover:bg-black text-white flex items-center justify-center cursor-pointer"
              title="Remove image"
            >
              <X className="w-3 h-3" />
            </button>
          </div>
        ))}
        {uploading && (
          <div className="w-14 h-14 rounded-xl border border-white/15 bg-white/5 flex items-center justify-center shrink-0">
            <Loader2 className="w-4 h-4 text-[#FF5A36] animate-spin" />
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="min-h-screen pt-24 pb-16 px-4 sm:px-6 max-w-6xl mx-auto">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 mb-6">
        <h1 className="text-2xl font-bold text-white tracking-tight">Support</h1>
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={() => void loadList()}
            className="p-2 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-white/70 hover:text-white transition-colors"
            title="Refresh"
          >
            <RefreshCw className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => {
              setShowCreate(true);
              setSelectedId(null);
            }}
            className="px-4 py-2 rounded-xl bg-[#FF5A36] hover:bg-[#E04826] text-white text-sm font-semibold flex items-center gap-1.5 transition-colors cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            New Request
          </button>
        </div>
      </div>

      {/* Main 2-column grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Left: Request List */}
        <div className="lg:col-span-4 rounded-2xl bg-[#0D1117] border border-white/10 overflow-hidden flex flex-col max-h-[74vh]">
          <div className="px-4 py-3 border-b border-white/10 flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-white/60">
              My Requests ({requests.length})
            </span>
          </div>

          <div className="flex-1 overflow-y-auto divide-y divide-white/5">
            {loadingList ? (
              <div className="p-8 flex justify-center">
                <Loader2 className="w-5 h-5 text-[#FF5A36] animate-spin" />
              </div>
            ) : requests.length === 0 ? (
              <div className="p-6 text-center text-sm text-white/50">
                No support requests yet.
              </div>
            ) : (
              requests.map((item) => {
                const statusInfo = STATUS_META[item.status] ?? STATUS_META[SupportRequestStatus.Open];
                const isSelected = selectedId === item.id && !showCreate;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setShowCreate(false);
                      setSelectedId(item.id);
                    }}
                    className={`w-full text-left px-4 py-3.5 transition-colors cursor-pointer ${
                      isSelected ? 'bg-white/[0.08]' : 'hover:bg-white/[0.03]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 mb-1">
                      <span className="text-xs font-mono text-white/60">{item.code}</span>
                      <span className={`text-[11px] font-medium px-2 py-0.5 rounded-full border ${statusInfo.className}`}>
                        {statusInfo.label}
                      </span>
                    </div>
                    <div className="text-sm font-semibold text-white truncate">{item.subject}</div>
                    <div className="text-xs text-white/45 mt-1 flex items-center justify-between">
                      <span>{CATEGORY_OPTIONS.find((c) => c.value === item.category)?.label}</span>
                      <span>{formatDateTime(item.updatedAt)}</span>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </div>

        {/* Right: Create Form or Request Thread */}
        <div className="lg:col-span-8 rounded-2xl bg-[#0D1117] border border-white/10 overflow-hidden flex flex-col min-h-[560px] max-h-[74vh]">
          {showCreate ? (
            <form onSubmit={handleCreate} className="p-6 space-y-4 overflow-y-auto">
              <div className="flex items-center justify-between">
                <h2 className="text-lg font-semibold text-white">Create Support Request</h2>
                <button
                  type="button"
                  onClick={() => setShowCreate(false)}
                  className="text-xs text-white/50 hover:text-white cursor-pointer"
                >
                  Cancel
                </button>
              </div>

              <div className="rounded-xl bg-amber-500/10 border border-amber-500/25 px-3.5 py-2.5 text-xs text-amber-200 flex items-start justify-between gap-3">
                <div className="flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                  <span>
                    Support requests do not hold payout. For an invalid ticket within the protection window, open a dispute from My Tickets.
                  </span>
                </div>
                <Link
                  to="/my-tickets"
                  className="shrink-0 text-amber-300 hover:text-white underline font-semibold flex items-center gap-1"
                >
                  My Tickets <ExternalLink className="w-3 h-3" />
                </Link>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div ref={categoryDropdownRef} className="relative">
                  <label className="block text-xs font-medium text-white/70 mb-1.5">Category</label>
                  <button
                    type="button"
                    onClick={() => {
                      setCategoryDropdownOpen((open) => !open);
                      setOrderDropdownOpen(false);
                    }}
                    className={`w-full rounded-xl bg-white/5 border px-3 py-2.5 text-sm text-left flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                      categoryDropdownOpen
                        ? 'border-[#FF5A36] bg-white/[0.08]'
                        : 'border-white/10 hover:border-white/20'
                    }`}
                  >
                    <span className="truncate text-white">
                      {CATEGORY_OPTIONS.find((opt) => opt.value === category)?.label ?? 'Select category'}
                    </span>
                    <ChevronDown
                      className={`w-4 h-4 text-white/50 shrink-0 transition-transform ${
                        categoryDropdownOpen ? 'rotate-180 text-[#FF5A36]' : ''
                      }`}
                    />
                  </button>

                  {categoryDropdownOpen && (
                    <div className="absolute right-0 left-0 mt-1.5 z-30 rounded-xl bg-[#121721] border border-white/15 shadow-2xl overflow-hidden">
                      <div className="max-h-64 overflow-y-auto divide-y divide-white/[0.06]">
                        {CATEGORY_OPTIONS.map((opt) => {
                          const isSelected = opt.value === category;
                          return (
                            <button
                              key={opt.value}
                              type="button"
                              onClick={() => {
                                setCategory(opt.value);
                                setCategoryDropdownOpen(false);
                              }}
                              className={`w-full px-3.5 py-2.5 text-left text-xs flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                                isSelected
                                  ? 'bg-[#FF5A36]/15 text-white font-medium'
                                  : 'text-white/80 hover:bg-white/[0.06]'
                              }`}
                            >
                              <span className="truncate">{opt.label}</span>
                              {isSelected && <Check className="w-3.5 h-3.5 text-[#FF5A36] shrink-0" />}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>

                <div ref={orderDropdownRef} className="relative">
                  <label className="block text-xs font-medium text-white/70 mb-1.5">
                    Related Order (optional)
                  </label>
                  {(() => {
                    const selectedOrder =
                      selectedOrderId && selectedOrderId !== '__manual__'
                        ? myOrders.find((o) => o.orderId === selectedOrderId)
                        : undefined;
                    const triggerLabel = loadingOrders
                      ? 'Loading orders...'
                      : selectedOrderId === '__manual__'
                      ? 'Manual transfer reference'
                      : selectedOrder
                      ? `${selectedOrder.tickets?.[0]?.ticketCode || selectedOrder.ticketCode || selectedOrder.paymentReference || selectedOrder.orderCode} · ${selectedOrder.eventName}`
                      : 'None (general inquiry)';

                    return (
                      <>
                        <button
                          type="button"
                          onClick={() => setOrderDropdownOpen((open) => !open)}
                          className={`w-full rounded-xl bg-white/5 border px-3 py-2.5 text-sm text-left flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                            orderDropdownOpen
                              ? 'border-[#FF5A36] bg-white/[0.08]'
                              : 'border-white/10 hover:border-white/20'
                          }`}
                        >
                          <span className={`truncate ${selectedOrder || selectedOrderId === '__manual__' ? 'text-white' : 'text-white/60'}`}>
                            {triggerLabel}
                          </span>
                          <ChevronDown
                            className={`w-4 h-4 text-white/50 shrink-0 transition-transform ${
                              orderDropdownOpen ? 'rotate-180 text-[#FF5A36]' : ''
                            }`}
                          />
                        </button>

                        {orderDropdownOpen && (
                          <div className="absolute right-0 left-0 mt-1.5 z-30 rounded-xl bg-[#121721] border border-white/15 shadow-2xl overflow-hidden">
                            <div className="max-h-64 overflow-y-auto divide-y divide-white/[0.06]">
                              <button
                                type="button"
                                onClick={() => {
                                  setSelectedOrderId('');
                                  setPaymentReference('');
                                  setOrderDropdownOpen(false);
                                }}
                                className={`w-full px-3.5 py-2.5 text-left text-xs flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                                  selectedOrderId === ''
                                    ? 'bg-[#FF5A36]/15 text-white font-medium'
                                    : 'text-white/75 hover:bg-white/[0.06]'
                                }`}
                              >
                                <span>None (general inquiry)</span>
                                {selectedOrderId === '' && <Check className="w-3.5 h-3.5 text-[#FF5A36] shrink-0" />}
                              </button>

                              {myOrders.map((ord) => {
                                const codeLabel =
                                  ord.tickets?.[0]?.ticketCode ||
                                  ord.ticketCode ||
                                  ord.paymentReference ||
                                  ord.orderCode;
                                const zoneLabel = ord.seatZone || ord.tierName;
                                const isSelected = selectedOrderId === ord.orderId;

                                return (
                                  <button
                                    key={ord.orderId}
                                    type="button"
                                    onClick={() => {
                                      setSelectedOrderId(ord.orderId);
                                      setPaymentReference(ord.paymentReference ?? '');
                                      setOrderDropdownOpen(false);
                                    }}
                                    className={`w-full px-3.5 py-2.5 text-left transition-colors cursor-pointer ${
                                      isSelected
                                        ? 'bg-[#FF5A36]/15'
                                        : 'hover:bg-white/[0.06]'
                                    }`}
                                  >
                                    <div className="flex items-center justify-between gap-2">
                                      <span className="font-mono text-xs font-semibold text-white truncate">
                                        {codeLabel}
                                      </span>
                                      <div className="flex items-center gap-1.5 shrink-0">
                                        <span className="text-[10px] font-medium px-1.5 py-0.5 rounded-md bg-white/10 text-white/75">
                                          {ord.status}
                                        </span>
                                        {isSelected && <Check className="w-3.5 h-3.5 text-[#FF5A36]" />}
                                      </div>
                                    </div>
                                    <div className="text-[11px] text-white/55 truncate mt-0.5">
                                      {ord.eventName}
                                      {zoneLabel ? ` · ${zoneLabel}` : ''}
                                    </div>
                                  </button>
                                );
                              })}

                              <button
                                type="button"
                                onClick={() => {
                                  setSelectedOrderId('__manual__');
                                  setOrderDropdownOpen(false);
                                }}
                                className={`w-full px-3.5 py-2.5 text-left text-xs flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                                  selectedOrderId === '__manual__'
                                    ? 'bg-[#FF5A36]/15 text-white font-medium'
                                    : 'text-white/75 hover:bg-white/[0.06]'
                                }`}
                              >
                                <span>Enter transfer reference manually...</span>
                                {selectedOrderId === '__manual__' && (
                                  <Check className="w-3.5 h-3.5 text-[#FF5A36] shrink-0" />
                                )}
                              </button>
                            </div>
                          </div>
                        )}
                      </>
                    );
                  })()}
                  {selectedOrderId === '__manual__' && (
                    <input
                      type="text"
                      value={paymentReference}
                      onChange={(e) => setPaymentReference(e.target.value)}
                      placeholder="e.g. TS1234ABCD"
                      className="mt-2 w-full rounded-xl bg-white/5 border border-white/10 px-3 py-2 text-sm text-white placeholder-white/30 focus:outline-none focus:border-[#FF5A36]"
                    />
                  )}
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-white/70 mb-1.5">Subject</label>
                <input
                  type="text"
                  required
                  maxLength={180}
                  value={subject}
                  onChange={(e) => setSubject(e.target.value)}
                  placeholder="Short summary of the issue"
                  className="w-full rounded-xl bg-white/5 border border-white/10 px-3.5 py-2.5 text-sm text-white placeholder-white/30 focus:outline-none focus:border-[#FF5A36]"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-white/70 mb-1.5">Description (Ctrl+V to paste screenshots)</label>
                {renderThumbnailStrip(createAttachments, (idx) =>
                  setCreateAttachments((prev) => prev.filter((_, i) => i !== idx))
                )}
                <textarea
                  required
                  rows={4}
                  maxLength={2000}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  onPaste={(e) => handlePasteImages(e, 'create')}
                  placeholder="Include ticket code, transfer time, or paste screenshots here (Ctrl+V)."
                  className="w-full rounded-xl bg-white/5 border border-white/10 px-3.5 py-2.5 text-sm text-white placeholder-white/30 focus:outline-none focus:border-[#FF5A36]"
                />
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                <label className="inline-flex items-center gap-2 px-3 py-2 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-xs text-white/80 cursor-pointer">
                  <Paperclip className="w-3.5 h-3.5" />
                  <span>Add images ({createAttachments.length}/{MAX_SUPPORT_IMAGES})</span>
                  <input
                    type="file"
                    multiple
                    accept="image/png,image/jpeg,image/webp"
                    className="hidden"
                    disabled={uploading || createAttachments.length >= MAX_SUPPORT_IMAGES}
                    onChange={(e) => {
                      const list = Array.from(e.target.files ?? []);
                      if (list.length > 0) void uploadFiles(list, 'create');
                      e.target.value = '';
                    }}
                  />
                </label>

                <button
                  type="submit"
                  disabled={submitting || uploading}
                  className="ml-auto px-5 py-2.5 rounded-xl bg-[#FF5A36] hover:bg-[#E04826] disabled:opacity-50 text-white text-sm font-semibold flex items-center gap-2 cursor-pointer"
                >
                  {submitting && <Loader2 className="w-4 h-4 animate-spin" />}
                  Submit Request
                </button>
              </div>
            </form>
          ) : !selectedId ? (
            <div className="flex-1 flex flex-col items-center justify-center p-8 text-center text-white/50 gap-3">
              <p className="text-sm">Select a request on the left or create a new one.</p>
              <button
                type="button"
                onClick={() => setShowCreate(true)}
                className="px-4 py-2 rounded-xl bg-white/10 hover:bg-white/15 text-white text-xs font-semibold cursor-pointer"
              >
                New Request
              </button>
            </div>
          ) : loadingDetail || !detail || !actionId ? (
            <div className="flex-1 flex items-center justify-center">
              <Loader2 className="w-6 h-6 text-[#FF5A36] animate-spin" />
            </div>
          ) : (
            <>
              {/* Thread Header */}
              <div className="px-5 py-4 border-b border-white/10 flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-xs font-mono text-white/50">{detail.code}</span>
                    <span
                      className={`text-[11px] font-medium px-2 py-0.5 rounded-full border ${
                        (STATUS_META[detail.status] ?? STATUS_META[SupportRequestStatus.Open]).className
                      }`}
                    >
                      {(STATUS_META[detail.status] ?? STATUS_META[SupportRequestStatus.Open]).label}
                    </span>
                    {detail.paymentReference && (
                      <span className="text-[11px] font-mono px-2 py-0.5 rounded-md bg-white/5 text-white/70">
                        Ref: {detail.paymentReference}
                      </span>
                    )}
                  </div>
                  <h2 className="text-base font-semibold text-white mt-1 truncate">{detail.subject}</h2>
                  <div className="text-xs text-white/45 mt-0.5">
                    {CATEGORY_OPTIONS.find((c) => c.value === detail.category)?.label}
                    {detail.autoCloseAt ? ` - Auto-closes ${formatDateTime(detail.autoCloseAt)} if inactive` : ''}
                  </div>
                </div>

                {/* Customer Actions */}
                <div className="flex items-center gap-2 flex-wrap">
                  {canReply && (
                    <button
                      type="button"
                      disabled={actionLoading}
                      onClick={() => void handleCustomerAction('Cancel')}
                      className="px-3 py-1.5 rounded-lg bg-white/5 hover:bg-rose-500/20 border border-white/10 text-white/70 hover:text-rose-200 text-xs font-medium flex items-center gap-1 cursor-pointer"
                    >
                      <XCircle className="w-3.5 h-3.5" /> Cancel
                    </button>
                  )}
                </div>
              </div>

              {/* Messages */}
              <div className="relative flex min-h-0 flex-1 flex-col">
                <div
                  ref={chatViewportRef}
                  onScroll={updateScrollIndicator}
                  className="min-h-0 flex-1 overflow-y-auto px-5 pt-5 pb-12 space-y-3"
                >
                  {/* Initial description & attachments */}
                  {detail.description && (
                    <div className="flex flex-col items-end">
                      <div className="text-[11px] text-white/45 mb-1 px-1">
                        {detail.customerName} · {formatDateTime(detail.createdAt)}
                      </div>
                      <div className="max-w-[82%] rounded-2xl rounded-br-sm px-4 py-2.5 text-sm bg-[#FF5A36]/90 text-white whitespace-pre-wrap break-words">
                        {detail.description}
                        {parseAttachmentUrls(detail.attachmentUrl).length > 0 && (
                          <div className="mt-2 flex flex-wrap gap-2">
                            {parseAttachmentUrls(detail.attachmentUrl).map((url, idx) => (
                              <img
                                key={idx}
                                src={url}
                                alt="Attachment"
                                onClick={() => setPreviewImageUrl(url)}
                                className="w-24 h-24 rounded-xl object-cover border border-white/25 cursor-zoom-in hover:opacity-90"
                              />
                            ))}
                          </div>
                        )}
                      </div>
                    </div>
                  )}

                  <div className="text-center text-[11px] text-white/40 py-1">
                    Request received · {formatDateTime(detail.createdAt)}
                  </div>

                  {chatLines.map((msg) => {
                    const isMine = msg.senderRole === 'Customer';
                    const images = parseAttachmentUrls(msg.attachmentUrl);
                    const showText = !(images.length > 0 && msg.content.trim() === IMAGE_ONLY_PLACEHOLDER);

                    return (
                      <div key={msg.id} className={`flex flex-col ${isMine ? 'items-end' : 'items-start'}`}>
                        <div className="text-[11px] text-white/45 mb-1 px-1">
                          {isMine ? msg.senderName : 'Support'} · {formatDateTime(msg.createdAt)}
                        </div>
                        <div
                          className={`max-w-[82%] rounded-2xl px-4 py-2.5 text-sm whitespace-pre-wrap break-words ${
                            isMine
                              ? 'bg-[#FF5A36] text-white rounded-br-sm'
                              : 'bg-white/[0.06] border border-white/10 text-white/90 rounded-bl-sm'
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
                                  className="w-24 h-24 rounded-xl object-cover border border-white/20 cursor-zoom-in hover:opacity-90"
                                />
                              ))}
                            </div>
                          )}
                        </div>
                        {msg.id === resolutionActionId && (
                          <div className="mt-2 flex flex-wrap gap-2">
                            <button
                              type="button"
                              disabled={actionLoading}
                              onClick={() => void handleCustomerAction('ConfirmClosed')}
                              className="px-3.5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-xs font-semibold cursor-pointer flex items-center gap-1.5"
                            >
                              <CheckCircle2 className="w-3.5 h-3.5" /> Confirm Resolved
                            </button>
                            {(detail.canReopen ?? detail.reopenCount < 2) && (
                              <button
                                type="button"
                                disabled={actionLoading}
                                onClick={() => void handleCustomerAction('Reopen')}
                                className="px-3.5 py-2 rounded-lg bg-white/10 hover:bg-white/15 disabled:opacity-50 text-white/90 text-xs font-medium cursor-pointer flex items-center gap-1.5"
                              >
                                <RotateCcw className="w-3.5 h-3.5" /> Still Need Help
                              </button>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
                {showLatestMessages && (
                  <button
                    type="button"
                    onClick={jumpToLatestMessages}
                    className="absolute bottom-3 left-1/2 -translate-x-1/2 rounded-full border border-white/15 bg-[#1C222B] hover:bg-[#252D38] px-3 py-1.5 text-white text-xs font-medium shadow-md cursor-pointer flex items-center gap-1.5"
                  >
                    <ArrowDown className="w-3.5 h-3.5" /> Latest messages
                  </button>
                )}
              </div>

              {detail.status === SupportRequestStatus.Closed && (
                <div className="px-5 py-3.5 border-t border-white/10 bg-white/[0.02] flex flex-wrap items-center justify-between gap-3">
                  <div className="text-xs text-white/50">
                    Request closed{detail.closedAt ? ` · ${formatDateTime(detail.closedAt)}` : ''}.
                  </div>
                  {detail.canReopen && (
                    <button
                      type="button"
                      disabled={actionLoading}
                      onClick={() => void handleCustomerAction('Reopen')}
                      className="px-3.5 py-1.5 rounded-lg bg-white/10 hover:bg-white/15 disabled:opacity-50 text-white text-xs font-medium flex items-center gap-1.5 cursor-pointer"
                    >
                      <RotateCcw className="w-3.5 h-3.5" /> Reopen
                    </button>
                  )}
                </div>
              )}

              {/* Reply Bar with Multi-Image Paste */}
              {canReply && (
                <form onSubmit={handleReply} className="p-3.5 border-t border-white/10 bg-white/[0.02]">
                  {renderThumbnailStrip(replyAttachments, (idx) =>
                    setReplyAttachments((prev) => prev.filter((_, i) => i !== idx))
                  )}
                  <div className="flex items-center gap-2">
                    <label
                      className="p-2 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-white/70 cursor-pointer shrink-0"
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
                          if (list.length > 0) void uploadFiles(list, 'reply');
                          e.target.value = '';
                        }}
                      />
                    </label>
                    <input
                      type="text"
                      value={replyText}
                      onChange={(e) => setReplyText(e.target.value)}
                      onPaste={(e) => handlePasteImages(e, 'reply')}
                      placeholder="Write a reply or paste screenshots (Ctrl+V)..."
                      disabled={sendingReply}
                      className="flex-1 bg-white/5 border border-white/10 rounded-xl px-3.5 py-2 text-sm text-white placeholder-white/40 focus:outline-none focus:border-[#FF5A36]"
                    />
                    <button
                      type="submit"
                      disabled={(!replyText.trim() && replyAttachments.length === 0) || sendingReply || uploading}
                      className="p-2.5 rounded-xl bg-[#FF5A36] hover:bg-[#E04826] disabled:opacity-40 text-white cursor-pointer"
                    >
                      {sendingReply ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
                    </button>
                  </div>
                </form>
              )}
            </>
          )}
        </div>
      </div>

      {/* Image Lightbox */}
      {previewImageUrl && (
        <div
          className="fixed inset-0 z-50 bg-black/85 backdrop-blur-xs flex items-center justify-center p-4"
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

const detailAdapter = {
  fetch: supportApi.getDetail,
  id: (detail: SupportRequestDetailDto) => detail.id,
  messages: (detail: SupportRequestDetailDto) => detail.messages,
  withMessages: (detail: SupportRequestDetailDto, messages: SupportRequestDetailDto["messages"]) => ({ ...detail, messages }),
};

function markDetailSeen(detail: SupportRequestDetailDto) {
  markSupportRequestSeen(detail.id, detail.updatedAt);
}

export default SupportCenterPage;
