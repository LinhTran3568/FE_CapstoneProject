import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Image as ImageIcon,
  Loader2,
  Maximize2,
  RefreshCw,
  ScanLine,
  Send,
  ShieldAlert,
  Ticket,
  X,
  XCircle,
} from 'lucide-react';
import {
  disputesApi,
  type OrganizerDisputeDecision,
  type OrganizerDisputeItemDto,
} from '@ticketshield/api-client';
import { useUIStore } from '../../stores/uiStore';
import { formatEventDateTime, formatVND } from '../../utils/formatters';

const DECISION_OPTIONS: Array<{
  value: OrganizerDisputeDecision;
  title: string;
  desc: string;
  presetNote: string;
  tone: 'emerald' | 'amber' | 'rose';
}> = [
  {
    value: 'RESOLVED',
    title: 'Resolved for Buyer',
    desc: 'Issue fixed by organizer (e.g. entry assisted / ticket synced). Seller still gets paid.',
    presetNote: 'Organizer verified the ticket and assisted the buyer with venue entry. Issue resolved.',
    tone: 'emerald',
  },
  {
    value: 'REFUND_RECOMMENDED',
    title: 'Unrecoverable Error — Recommend Refund',
    desc: 'Ticket cannot be used or recovered (e.g. show ended / seat closed). Recommend full refund.',
    presetNote: 'Confirmed unrecoverable ticket/gate issue on organizer side. Recommend full refund to buyer.',
    tone: 'amber',
  },
  {
    value: 'REJECTED',
    title: 'Reject Claim — Ticket Valid / Already Used',
    desc: 'Gate logs confirm the ticket was valid or already scanned normally. Release payout to seller.',
    presetNote: 'Venue gate logs confirm this ticket was valid and checked in normally. Claim rejected.',
    tone: 'rose',
  },
];

const reviewBadge = (status?: string | null) => {
  switch (status) {
    case 'PENDING':
      return { label: 'Awaiting Organizer', cls: 'bg-amber-500/20 text-amber-300 border-amber-500/40' };
    case 'RESOLVED':
      return { label: 'Reported: Resolved', cls: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40' };
    case 'REFUND_RECOMMENDED':
      return { label: 'Reported: Refund', cls: 'bg-orange-500/20 text-orange-300 border-orange-500/40' };
    case 'REJECTED':
      return { label: 'Reported: Rejected', cls: 'bg-rose-500/20 text-rose-300 border-rose-500/40' };
    default:
      return { label: status || 'Unknown', cls: 'bg-white/10 text-slate-300 border-white/15' };
  }
};

export const OrganizerDisputesTab: React.FC<{
  onPendingCountChange?: (count: number) => void;
}> = ({ onPendingCountChange }) => {
  const { showToast } = useUIStore();
  const [items, setItems] = useState<OrganizerDisputeItemDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<'PENDING' | 'RESPONDED' | 'ALL'>('PENDING');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [currentPage, setCurrentPage] = useState(1);
  const PAGE_SIZE = 8;

  const [decision, setDecision] = useState<OrganizerDisputeDecision>('RESOLVED');
  const [note, setNote] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [previewImageUrl, setPreviewImageUrl] = useState<string | null>(null);

  const loadQueue = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await disputesApi.getOrganizerQueue();
      const list = Array.isArray(data) ? data : [];
      setItems(list);
      const pendingCount = list.filter((d) => d.organizerReviewStatus === 'PENDING' && d.status === 'Open').length;
      onPendingCountChange?.(pendingCount);
      setSelectedId((prev) => (prev && list.some((d) => d.disputeId === prev) ? prev : list[0]?.disputeId ?? null));
    } catch (err: any) {
      setError(err?.message || 'Unable to load forwarded dispute cases from TicketShield.');
    } finally {
      setLoading(false);
    }
  }, [onPendingCountChange]);

  useEffect(() => {
    void loadQueue();
  }, [loadQueue]);

  const filtered = useMemo(() => {
    return items.filter((d) => {
      if (filter === 'PENDING') return d.organizerReviewStatus === 'PENDING' && d.status === 'Open';
      if (filter === 'RESPONDED') return d.organizerReviewStatus !== 'PENDING' || d.status !== 'Open';
      return true;
    });
  }, [items, filter]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(currentPage, totalPages);
  const paginatedItems = useMemo(() => {
    const start = (safePage - 1) * PAGE_SIZE;
    return filtered.slice(start, start + PAGE_SIZE);
  }, [filtered, safePage]);

  useEffect(() => {
    setCurrentPage(1);
  }, [filter]);

  const selected = useMemo(
    () => filtered.find((d) => d.disputeId === selectedId) ?? paginatedItems[0] ?? filtered[0] ?? null,
    [filtered, paginatedItems, selectedId]
  );

  useEffect(() => {
    if (!selected) return;
    if (selected.organizerReviewStatus === 'PENDING') {
      setDecision('RESOLVED');
      setNote(DECISION_OPTIONS[0].presetNote);
    } else {
      setNote(selected.organizerResponseNote || '');
    }
  }, [selected?.disputeId, selected?.organizerReviewStatus]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selected) return;
    if (!note.trim()) {
      showToast('Please enter a resolution note before reporting back.', 'error');
      return;
    }
    setSubmitting(true);
    try {
      const updated = await disputesApi.submitOrganizerResponse(selected.disputeId, decision, note.trim());
      setItems((prev) => prev.map((d) => (d.disputeId === updated.disputeId ? updated : d)));
      const nextPending = items.filter(
        (d) => d.disputeId !== updated.disputeId && d.organizerReviewStatus === 'PENDING' && d.status === 'Open'
      ).length;
      onPendingCountChange?.(nextPending);
      showToast('Response sent back to TicketShield Admin / Moderator.', 'success');
    } catch (err: any) {
      showToast(err?.message || 'Failed to submit organizer response.', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const pendingTotal = items.filter((d) => d.organizerReviewStatus === 'PENDING' && d.status === 'Open').length;
  const respondedTotal = items.length - pendingTotal;

  return (
    <div className="space-y-4">
      {/* Header & Filter Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 p-4 bg-[#0d131d] border border-white/10 rounded-2xl">
        <div className="flex flex-wrap items-center gap-2">
          {(
            [
              ['PENDING', `Pending (${pendingTotal})`],
              ['RESPONDED', `Responded (${respondedTotal})`],
              ['ALL', `All (${items.length})`],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setFilter(key)}
              className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition-all cursor-pointer ${
                filter === key
                  ? 'bg-[#FF5A36] text-white'
                  : 'bg-white/5 text-slate-300 hover:bg-white/10'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <button
          type="button"
          onClick={() => void loadQueue()}
          disabled={loading}
          className="px-3 py-1.5 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-xs font-medium text-white flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin text-[#FF5A36]' : ''}`} />
          <span>Refresh cases</span>
        </button>
      </div>

      {error && (
        <div className="p-3.5 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-300 text-xs flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Main Split View */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Left List */}
        <div className="lg:col-span-4 bg-[#0d131d] border border-white/10 rounded-2xl overflow-hidden">
          <div className="px-4 py-3 border-b border-white/10 flex items-center justify-between text-[11px] font-mono font-bold uppercase tracking-wider text-slate-400">
            <span>Forwarded Disputes ({filtered.length})</span>
            {totalPages > 1 && (
              <span className="text-[10px] text-slate-500">
                Page {safePage}/{totalPages}
              </span>
            )}
          </div>
          {loading ? (
            <div className="py-12 flex flex-col items-center gap-2 text-xs text-slate-400">
              <Loader2 className="w-5 h-5 animate-spin text-[#FF5A36]" />
              <span>Loading dispute queue...</span>
            </div>
          ) : filtered.length === 0 ? (
            <div className="py-12 px-4 text-center text-xs text-slate-400">
              <ShieldAlert className="w-7 h-7 text-slate-600 mx-auto mb-2" />
              <p className="font-semibold text-slate-200">No dispute cases in this view</p>
              <p className="mt-1 text-[11px]">Disputes forwarded by TicketShield Admin / Moderator will appear here.</p>
            </div>
          ) : (
            <>
              <ul className="divide-y divide-white/10 max-h-[540px] overflow-y-auto [scrollbar-width:thin] [scrollbar-color:rgba(255,255,255,0.2)_transparent]">
                {paginatedItems.map((item) => {
                  const badge = reviewBadge(item.organizerReviewStatus);
                  const active = selected?.disputeId === item.disputeId;
                  return (
                    <li key={item.disputeId}>
                      <button
                        type="button"
                        onClick={() => setSelectedId(item.disputeId)}
                        className={`w-full text-left px-4 py-3.5 transition-colors cursor-pointer ${
                          active ? 'bg-white/10 border-l-2 border-[#FF5A36]' : 'hover:bg-white/5'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-mono text-[11px] font-bold text-white">#{item.disputeCode}</span>
                          <span className={`px-2 py-0.5 rounded-full text-[10px] font-mono font-semibold border ${badge.cls}`}>
                            {badge.label}
                          </span>
                        </div>
                        <p className="mt-1 text-xs font-semibold text-slate-100 truncate">{item.eventTitle}</p>
                        <p className="mt-0.5 text-[11px] font-mono text-slate-400 truncate">
                          Ticket: {item.ticketCode} · {item.buyerName}
                        </p>
                      </button>
                    </li>
                  );
                })}
              </ul>
              {totalPages > 1 && (
                <div className="px-3 py-2.5 border-t border-white/10 flex items-center justify-between text-xs text-slate-400">
                  <button
                    type="button"
                    disabled={safePage <= 1}
                    onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white/5 hover:bg-white/10 text-slate-200 disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
                  >
                    <ChevronLeft className="w-3.5 h-3.5" />
                    <span>Prev</span>
                  </button>
                  <span className="font-mono text-[11px]">
                    {safePage} / {totalPages}
                  </span>
                  <button
                    type="button"
                    disabled={safePage >= totalPages}
                    onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white/5 hover:bg-white/10 text-slate-200 disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
                  >
                    <span>Next</span>
                    <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}
            </>
          )}
        </div>

        {/* Right Detail & Response Panel */}
        <div className="lg:col-span-8 bg-[#0d131d] border border-white/10 rounded-2xl p-5 space-y-5">
          {!selected ? (
            <div className="py-16 text-center text-xs text-slate-400">
              Select a forwarded dispute case on the left to inspect and report back.
            </div>
          ) : (
            <>
              {/* Case Header */}
              <div className="flex flex-wrap items-start justify-between gap-3 pb-4 border-b border-white/10">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-xs font-bold text-[#FF5A36]">#{selected.disputeCode}</span>
                    <span className={`px-2 py-0.5 rounded-full text-[10px] font-mono font-semibold border ${reviewBadge(selected.organizerReviewStatus).cls}`}>
                      {reviewBadge(selected.organizerReviewStatus).label}
                    </span>
                    {selected.status !== 'Open' && (
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-mono font-semibold bg-white/10 text-slate-200 border border-white/15">
                        TicketShield: {selected.status}
                      </span>
                    )}
                  </div>
                  <h3 className="mt-1 text-base font-bold text-white">{selected.eventTitle}</h3>
                  <p className="text-xs text-slate-400 mt-0.5">
                    Buyer: <span className="text-slate-200">{selected.buyerName}</span> ({selected.buyerEmail}) · Seller:{' '}
                    <span className="text-slate-200">{selected.sellerName}</span>
                  </p>
                </div>
                <div className="text-right">
                  <p className="text-[10px] font-mono uppercase text-slate-400">Ticket Code</p>
                  <p className="font-mono text-xs font-bold text-white flex items-center justify-end gap-1 mt-0.5">
                    <Ticket className="w-3.5 h-3.5 text-[#FF5A36]" />
                    {selected.ticketCode}
                  </p>
                  <p className="text-[11px] font-mono text-slate-400 mt-0.5">{formatVND(selected.totalBuyerPaid)}</p>
                </div>
              </div>

              {/* Buyer Claim + Admin Forward Note */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5 text-xs">
                <div className="p-3.5 rounded-xl bg-white/[0.03] border border-white/10 space-y-1.5">
                  <p className="text-[10px] font-mono font-bold uppercase tracking-wider text-slate-400">Buyer Claim</p>
                  <p className="text-slate-200 leading-relaxed">{selected.description}</p>
                  <p className="text-[10.5px] font-mono text-slate-500">Submitted {formatEventDateTime(selected.createdAt)}</p>
                </div>

                <div className="p-3.5 rounded-xl bg-white/[0.03] border border-white/10 space-y-1.5">
                  <p className="text-[10px] font-mono font-bold uppercase tracking-wider text-amber-400">
                    Forwarded by Admin / Moderator
                  </p>
                  <p className="text-slate-200 leading-relaxed">
                    {selected.organizerForwardNote || 'Please verify this ticket and gate entry logs, then report back.'}
                  </p>
                  {selected.organizerForwardedAt && (
                    <p className="text-[10.5px] font-mono text-slate-500 flex items-center gap-1">
                      <Clock className="w-3 h-3" />
                      {formatEventDateTime(selected.organizerForwardedAt)}
                    </p>
                  )}
                </div>
              </div>

              {/* Buyer Evidence Photos */}
              <div className="p-3.5 rounded-xl bg-white/[0.03] border border-white/10 space-y-2.5">
                <p className="text-[10px] font-mono font-bold uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
                  <ImageIcon className="w-3.5 h-3.5 text-[#FF5A36]" />
                  <span>Buyer Evidence Photos ({selected.evidences?.length ?? 0})</span>
                </p>
                {selected.evidences && selected.evidences.length > 0 ? (
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 max-h-[220px] overflow-y-auto pr-1 [scrollbar-width:thin]">
                    {selected.evidences.map((ev) => {
                      const imgUrl = disputesApi.getOrganizerEvidenceUrl(selected.disputeId, ev.evidenceId);
                      return (
                        <button
                          key={ev.evidenceId}
                          type="button"
                          onClick={() => setPreviewImageUrl(imgUrl)}
                          className="group relative h-24 rounded-xl overflow-hidden border border-white/10 hover:border-[#FF5A36] bg-black/40 cursor-pointer transition-colors"
                        >
                          <img
                            src={imgUrl}
                            alt="Buyer dispute evidence"
                            className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-200"
                          />
                          <div className="absolute inset-0 bg-black/45 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center gap-1 text-[11px] font-semibold text-white">
                            <Maximize2 className="w-3.5 h-3.5 text-[#FF5A36]" />
                            <span>View</span>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                ) : (
                  <p className="text-xs text-slate-500 italic">No evidence photos attached by buyer.</p>
                )}
              </div>

              {/* Gate Scan Snapshot */}
              <div className="p-3.5 rounded-xl bg-white/[0.03] border border-white/10 space-y-2">
                <p className="text-[10px] font-mono font-bold uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
                  <ScanLine className="w-3.5 h-3.5 text-[#FF5A36]" />
                  <span>Gate Check-in Log Snapshot ({selected.scans.length})</span>
                </p>
                {selected.scans.length === 0 ? (
                  <p className="text-xs text-slate-500 italic">No gate check-in scans recorded for this ticket yet.</p>
                ) : (
                  <ul className="space-y-1.5 text-xs">
                    {selected.scans.map((scan, idx) => (
                      <li key={idx} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-lg bg-black/30 border border-white/5">
                        <span className="font-mono text-slate-200">{scan.ticketCode} · {scan.gateName}</span>
                        <span className="font-mono text-[11px] text-amber-300">{scan.scanResult}</span>
                        <span className="font-mono text-[11px] text-slate-400">{formatEventDateTime(scan.scannedAt)}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              {/* Response Form or Already-Responded Summary */}
              {selected.status !== 'Open' ? (
                <div className="p-4 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-xs space-y-1.5">
                  <p className="font-bold text-emerald-300 flex items-center gap-1.5">
                    <CheckCircle2 className="w-4 h-4" />
                    Case closed by TicketShield ({selected.status})
                  </p>
                  {selected.organizerResponseNote && (
                    <p className="text-slate-200">
                      <span className="text-slate-400">Organizer report:</span> {selected.organizerResponseNote}
                    </p>
                  )}
                  {selected.adminNotes && (
                    <p className="text-slate-200">
                      <span className="text-slate-400">Final Admin / Moderator note:</span> {selected.adminNotes}
                    </p>
                  )}
                </div>
              ) : (
                <form onSubmit={handleSubmit} className="space-y-4 pt-2 border-t border-white/10">
                  <div>
                    <p className="text-xs font-bold text-white mb-2">
                      {selected.organizerReviewStatus === 'PENDING'
                        ? 'Select Investigation Outcome & Report Back to TicketShield'
                        : 'Update Organizer Report (still open on TicketShield)'}
                    </p>
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
                      {DECISION_OPTIONS.map((opt) => {
                        const active = decision === opt.value;
                        const activeRing =
                          opt.tone === 'emerald'
                            ? 'border-emerald-400 bg-emerald-500/15'
                            : opt.tone === 'amber'
                              ? 'border-amber-400 bg-amber-500/15'
                              : 'border-rose-400 bg-rose-500/15';
                        return (
                          <button
                            key={opt.value}
                            type="button"
                            onClick={() => {
                              setDecision(opt.value);
                              setNote(opt.presetNote);
                            }}
                            className={`p-3 rounded-xl border text-left transition-all cursor-pointer ${
                              active ? activeRing : 'border-white/10 bg-white/[0.02] hover:bg-white/[0.05]'
                            }`}
                          >
                            <p className="text-xs font-bold text-white flex items-center gap-1.5">
                              {opt.tone === 'emerald' && <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />}
                              {opt.tone === 'amber' && <AlertTriangle className="w-3.5 h-3.5 text-amber-400 shrink-0" />}
                              {opt.tone === 'rose' && <XCircle className="w-3.5 h-3.5 text-rose-400 shrink-0" />}
                              <span>{opt.title}</span>
                            </p>
                            <p className="mt-1 text-[11px] text-slate-400 leading-snug">{opt.desc}</p>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <label htmlFor="org-dispute-note" className="block text-xs font-semibold text-slate-200">
                      Organizer Resolution Note <span className="text-[#FF5A36]">*</span>
                    </label>
                    <textarea
                      id="org-dispute-note"
                      rows={3}
                      value={note}
                      onChange={(e) => setNote(e.target.value)}
                      placeholder="Explain what was verified at the venue/system and how it was resolved..."
                      className="w-full rounded-xl bg-black/40 border border-white/15 px-3.5 py-2.5 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-[#FF5A36] resize-none"
                    />
                  </div>

                  <div className="flex justify-end">
                    <button
                      type="submit"
                      disabled={submitting}
                      className="px-4 py-2 rounded-xl bg-[#FF5A36] hover:bg-[#e84b29] text-white text-xs font-bold flex items-center gap-1.5 transition-colors shadow-lg shadow-[#FF5A36]/20 cursor-pointer disabled:opacity-50"
                    >
                      {submitting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
                      <span>{submitting ? 'Sending...' : 'Send Report Back to Admin / Moderator'}</span>
                    </button>
                  </div>
                </form>
              )}
            </>
          )}
        </div>
      </div>
      {/* Full-size Evidence Image Preview Lightbox */}
      {previewImageUrl && (
        <div
          onClick={() => setPreviewImageUrl(null)}
          className="fixed inset-0 z-50 bg-black/85 backdrop-blur-sm flex items-center justify-center p-4 cursor-pointer"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="relative max-w-4xl max-h-[90vh] rounded-2xl overflow-hidden border border-white/20 bg-[#0d131d] shadow-2xl"
          >
            <button
              type="button"
              onClick={() => setPreviewImageUrl(null)}
              aria-label="Close image preview"
              className="absolute top-3 right-3 p-1.5 rounded-full bg-black/70 text-white hover:bg-black transition-colors z-10 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
            <img
              src={previewImageUrl}
              alt="Full buyer evidence"
              className="max-w-full max-h-[85vh] object-contain"
            />
          </div>
        </div>
      )}
    </div>
  );
};
