import React, { useState, useEffect } from 'react';
import {
  DisputeListItemDto,
  disputesApi,
  DisputeReasonCode,
  ResolveDisputeRequest
} from '@ticketshield/api-client';
import {
  ShieldCheck,
  ShieldAlert,
  Clock,
  CheckCircle2,
  AlertTriangle,
  FileText,
  ScanLine,
  User,
  Maximize2,
  X,
  Loader2,
  Lock,
  Coins,
  Send,
  Building2,
  RotateCcw,
  XCircle
} from 'lucide-react';
import { disputeSlaNote, payoutStatusText } from '../../utils/disputeSla';

interface SideBySideDossierViewProps {
  dossier: DisputeListItemDto;
  onResolved?: () => void;
}

export const SideBySideDossierView: React.FC<SideBySideDossierViewProps> = ({ dossier, onResolved }) => {
  const [evidenceBlobs, setEvidenceBlobs] = useState<Record<string, string>>({});
  const [loadingEvidences, setLoadingEvidences] = useState<boolean>(false);
  const [selectedImage, setSelectedImage] = useState<string | null>(null);

  // Verdict Modal state
  const [verdictModal, setVerdictModal] = useState<{
    open: boolean;
    decision: 'Approve' | 'ResolveReleaseSeller' | 'Reject';
  } | null>(null);
  const [adminReason, setAdminReason] = useState<string>('');
  const [isSubmittingVerdict, setIsSubmittingVerdict] = useState<boolean>(false);
  const [verdictError, setVerdictError] = useState<string | null>(null);

  // Forward to Organizer modal state
  const [forwardModalOpen, setForwardModalOpen] = useState<boolean>(false);
  const [forwardNote, setForwardNote] = useState<string>('');
  const [isForwarding, setIsForwarding] = useState<boolean>(false);
  const [forwardError, setForwardError] = useState<string | null>(null);

  // Load evidence blobs securely via Bearer token
  useEffect(() => {
    let isMounted = true;
    const blobUrls: string[] = [];

    const loadImages = async () => {
      if (!dossier.evidences || dossier.evidences.length === 0) {
        setEvidenceBlobs({});
        return;
      }
      setLoadingEvidences(true);
      const urlMap: Record<string, string> = {};

      for (const ev of dossier.evidences) {
        try {
          const blob = await disputesApi.getEvidenceBlob(dossier.disputeId, ev.evidenceId);
          const objUrl = URL.createObjectURL(blob);
          blobUrls.push(objUrl);
          urlMap[ev.evidenceId] = objUrl;
        } catch {
          urlMap[ev.evidenceId] = ev.fileUrl;
        }
      }

      if (isMounted) {
        setEvidenceBlobs(urlMap);
        setLoadingEvidences(false);
      }
    };

    loadImages();

    return () => {
      isMounted = false;
      blobUrls.forEach((url) => URL.revokeObjectURL(url));
    };
  }, [dossier.disputeId, dossier.evidences]);

  const handleOpenVerdictModal = (decision: 'Approve' | 'ResolveReleaseSeller' | 'Reject') => {
    setVerdictError(null);
    const orgNote = dossier.organizerResponseNote?.trim();
    let defaultReason = '';
    if (decision === 'ResolveReleaseSeller') {
      defaultReason = orgNote
        ? `Resolved with event organizer: ${orgNote}`
        : 'Event organizer resolved the ticket issue for the buyer. Escrow released to seller.';
    } else if (decision === 'Approve') {
      defaultReason = orgNote
        ? `Refund approved following organizer report: ${orgNote}`
        : dossier.recommendation === 'RECOMMEND_REFUND'
          ? 'Refund Approved: Automated venue checks confirmed ticket issue prior to transfer or gate scan failure.'
          : `${dossier.isPartialRefund ? 'Partial refund' : 'Refund'} approved for buyer after evidence review.`;
    } else {
      defaultReason = orgNote
        ? `Dispute rejected following organizer verification: ${orgNote}`
        : dossier.recommendation === 'RECOMMEND_REJECT_FRAUD'
          ? 'Dispute Rejected: Venue access logs confirm ticket was successfully scanned at gates after transfer timestamp.'
          : 'Dispute rejected and Escrow released to seller due to lack of issue evidence.';
    }
    setAdminReason(defaultReason);
    setVerdictModal({ open: true, decision });
  };

  const handleForwardToOrganizer = async () => {
    setIsForwarding(true);
    setForwardError(null);
    try {
      await disputesApi.forwardToOrganizer(dossier.disputeId, forwardNote.trim());
      setForwardModalOpen(false);
      setForwardNote('');
      if (onResolved) onResolved();
    } catch (err: any) {
      setForwardError(err?.message || 'Failed to forward dispute to the event organizer.');
    } finally {
      setIsForwarding(false);
    }
  };

  const handleSubmitVerdict = async () => {
    if (!verdictModal) return;
    if (verdictModal.decision === 'Approve' && !canApprove) {
      setVerdictError('The refund amounts could not be verified for this ticket.');
      return;
    }
    if (!adminReason.trim()) {
      setVerdictError('Please provide an adjudication reason.');
      return;
    }

    try {
      setIsSubmittingVerdict(true);
      setVerdictError(null);

      const payload: ResolveDisputeRequest = {
        decision: verdictModal.decision,
        reason: adminReason.trim()
      };

      await disputesApi.resolveDispute(dossier.disputeId, payload);
      setVerdictModal(null);
      if (onResolved) {
        onResolved();
      }
    } catch (err: any) {
      setVerdictError(err.response?.data?.message || err.message || 'Error submitting verdict.');
    } finally {
      setIsSubmittingVerdict(false);
    }
  };

  const getReasonLabel = (code: DisputeReasonCode | number) => {
    switch (Number(code)) {
      case DisputeReasonCode.TicketInvalid:
        return 'Invalid ticket code / ticket not received';
      case DisputeReasonCode.DuplicateEntry:
        return 'Duplicate ticket code / already redeemed';
      case DisputeReasonCode.FakeTicket:
        return 'Counterfeit ticket / incorrect listing details';
      default:
        return 'Issue claim';
    }
  };

  const formatTimestamp = (iso?: string | null) =>
    iso
      ? new Date(iso).toLocaleDateString('en-US', {
          month: 'short',
          day: 'numeric',
          hour: '2-digit',
          minute: '2-digit',
        })
      : null;

  const isResolved = dossier.status.toUpperCase() === 'RESOLVED' || dossier.status.toUpperCase() === 'REJECTED';
  const slaNote = disputeSlaNote(dossier, new Date());
  const sellerPayoutState = payoutStatusText(dossier.sellerPayoutStatus);
  const canApprove = typeof dossier.buyerRefundAmount === 'number' && typeof dossier.sellerPayoutAmount === 'number';
  const hasOrganizerResponse =
    dossier.organizerReviewStatus === 'RESOLVED' ||
    dossier.organizerReviewStatus === 'REFUND_RECOMMENDED' ||
    dossier.organizerReviewStatus === 'REJECTED';
  const formatAmount = (amount: number | null) =>
    amount == null ? 'Unavailable' : `${amount.toLocaleString('vi-VN')} VNĐ`;

  const organizerVerdictMeta = (() => {
    switch (dossier.organizerReviewStatus) {
      case 'RESOLVED':
        return {
          cardClass: 'bg-emerald-50/70 border-emerald-200',
          badgeClass: 'bg-emerald-600 text-white',
          icon: <CheckCircle2 className="w-3.5 h-3.5" />,
          choiceLabel: 'RESOLVED AT GATE',
          actionHint: 'Recommended action: Resolved · Pay Seller',
          hintClass: 'text-emerald-800',
        };
      case 'REFUND_RECOMMENDED':
        return {
          cardClass: 'bg-amber-50/80 border-amber-200',
          badgeClass: 'bg-amber-600 text-white',
          icon: <RotateCcw className="w-3.5 h-3.5" />,
          choiceLabel: 'REFUND RECOMMENDED',
          actionHint: 'Recommended action: Approve Refund to Buyer',
          hintClass: 'text-amber-900',
        };
      case 'REJECTED':
        return {
          cardClass: 'bg-rose-50/70 border-rose-200',
          badgeClass: 'bg-rose-600 text-white',
          icon: <XCircle className="w-3.5 h-3.5" />,
          choiceLabel: 'REJECT CLAIM (VALID / USED)',
          actionHint: 'Recommended action: Reject Dispute & Pay Seller',
          hintClass: 'text-rose-800',
        };
      case 'PENDING':
        return {
          cardClass: 'bg-sky-50/70 border-sky-200',
          badgeClass: 'bg-sky-600 text-white',
          icon: <Clock className="w-3.5 h-3.5" />,
          choiceLabel: 'AWAITING ORGANIZER RESPONSE',
          actionHint: 'Final verdict buttons unlock once Organizer submits conclusion',
          hintClass: 'text-sky-800',
        };
      default:
        return null;
    }
  })();

  return (
    <div className="flex flex-col h-full bg-white border border-slate-200 rounded-2xl overflow-hidden text-slate-900 shadow-sm">
      {/* Dossier Header Bar */}
      <div className="p-4 sm:p-5 bg-white border-b border-slate-200 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-10 h-10 rounded-xl bg-[#FFF1EE] border border-[#FFD5CC] flex items-center justify-center text-[#FF5A36] font-mono font-bold text-sm shrink-0">
            DP
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-lg font-mono font-bold tracking-tight text-slate-900">{dossier.disputeCode}</h2>
              <span
                className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold uppercase tracking-wider border ${
                  dossier.status.toUpperCase() === 'OPEN'
                    ? dossier.organizerReviewStatus === 'PENDING'
                      ? 'bg-sky-50 text-sky-700 border-sky-200'
                      : hasOrganizerResponse
                        ? 'bg-indigo-50 text-indigo-700 border-indigo-200'
                        : 'bg-amber-50 text-amber-700 border-amber-200'
                    : dossier.status.toUpperCase() === 'RESOLVED'
                      ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                      : 'bg-rose-50 text-rose-700 border-rose-200'
                }`}
              >
                {dossier.status.toUpperCase() === 'OPEN'
                  ? dossier.organizerReviewStatus === 'PENDING'
                    ? 'Awaiting Organizer'
                    : hasOrganizerResponse
                      ? 'Ready for Final Verdict'
                      : 'Pending Adjudication'
                  : dossier.status.toUpperCase() === 'RESOLVED'
                    ? dossier.resolution === 'ReleaseSeller'
                      ? 'Resolved (Pay Seller)'
                      : 'Refund Approved'
                    : 'Rejected'}
              </span>
            </div>
            <p className="text-xs text-slate-500 mt-1 flex flex-wrap items-center gap-x-2 gap-y-1">
              <span>
                Event: <strong className="text-slate-800">{dossier.eventTitle}</strong>
              </span>
              <span className="text-slate-300">•</span>
              <span>
                Ticket:{' '}
                <code className="text-[#D94626] bg-[#FFF1EE] border border-[#FFD5CC] px-1.5 py-0.5 rounded font-mono text-[11px] font-semibold">
                  {dossier.ticketCode}
                </code>
              </span>
            </p>
          </div>
        </div>

        {/* Action Buttons for OPEN Disputes */}
        {!isResolved ? (
          <div className="flex flex-wrap items-center gap-2">
            {!hasOrganizerResponse ? (
              <>
                <button
                  onClick={() => {
                    setForwardError(null);
                    setForwardNote(dossier.organizerForwardNote || '');
                    setForwardModalOpen(true);
                  }}
                  className="px-4 py-2 rounded-lg bg-sky-600 hover:bg-sky-700 text-white text-xs font-semibold flex items-center gap-1.5 transition-all shadow-sm active:scale-95 cursor-pointer"
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>{dossier.organizerReviewStatus === 'PENDING' ? 'Update / Resend to Organizer' : 'Forward to Organizer'}</span>
                </button>
                <span className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-slate-100 border border-slate-200 text-[11px] font-medium text-slate-600">
                  <Lock className="w-3.5 h-3.5 text-slate-400" />
                  <span>
                    {dossier.organizerReviewStatus === 'PENDING'
                      ? 'Waiting for Organizer report'
                      : 'Forward to Organizer first'}
                  </span>
                </span>
              </>
            ) : (
              <>
                <button
                  onClick={() => handleOpenVerdictModal('ResolveReleaseSeller')}
                  className={`px-3.5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold flex items-center gap-1.5 transition-all shadow-sm active:scale-95 cursor-pointer ${
                    dossier.organizerReviewStatus === 'RESOLVED' ? 'ring-2 ring-emerald-300 ring-offset-1' : ''
                  }`}
                  title="Close as Resolved (fixed by organizer) and release payout to seller"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>Resolved · Pay Seller</span>
                </button>
                <button
                  onClick={() => handleOpenVerdictModal('Approve')}
                  className={`px-3.5 py-2 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold flex items-center gap-1.5 transition-all shadow-sm active:scale-95 cursor-pointer ${
                    dossier.organizerReviewStatus === 'REFUND_RECOMMENDED' ? 'ring-2 ring-amber-300 ring-offset-1' : ''
                  }`}
                >
                  <ShieldCheck className="w-3.5 h-3.5" />
                  <span>Approve Refund</span>
                </button>
                <button
                  onClick={() => handleOpenVerdictModal('Reject')}
                  className={`px-3.5 py-2 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold flex items-center gap-1.5 transition-all shadow-sm active:scale-95 cursor-pointer ${
                    dossier.organizerReviewStatus === 'REJECTED' ? 'ring-2 ring-rose-300 ring-offset-1' : ''
                  }`}
                >
                  <ShieldAlert className="w-3.5 h-3.5" />
                  <span>Reject</span>
                </button>
              </>
            )}
          </div>
        ) : (
          <div className="flex items-center gap-2 px-3 py-1.5 rounded-lg bg-emerald-50 border border-emerald-200 text-xs font-medium text-emerald-800">
            <CheckCircle2 className="w-4 h-4 text-emerald-600" />
            <span>Finalized ({formatTimestamp(dossier.resolvedAt) ?? 'Recorded'})</span>
          </div>
        )}
      </div>

      {/* SLA Notice */}
      {slaNote && (
        <div
          className={`px-5 py-2 border-b text-xs font-medium flex items-center gap-2 ${
            slaNote.tone === 'danger'
              ? 'bg-rose-50 border-rose-200 text-rose-700'
              : slaNote.tone === 'warning'
                ? 'bg-amber-50 border-amber-200 text-amber-800'
                : 'bg-slate-50 border-slate-200 text-slate-600'
          }`}
        >
          <Clock className="w-4 h-4 shrink-0" />
          <span>{slaNote.text}</span>
        </div>
      )}

      {/* Summary Stack: Organizer Verdict Card + Final Admin Outcome Card */}
      {(organizerVerdictMeta || isResolved) && (
        <div className="px-5 py-4 bg-slate-50/80 border-b border-slate-200 space-y-3">
          {/* Organizer Investigation Conclusion Card */}
          {organizerVerdictMeta && (
            <div className={`rounded-xl border p-4 space-y-2.5 ${organizerVerdictMeta.cardClass}`}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-slate-600">
                    <Building2 className="w-3.5 h-3.5 text-slate-500" />
                    Event Organizer Selection
                  </span>
                  <span
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-bold tracking-wide shadow-xs ${organizerVerdictMeta.badgeClass}`}
                  >
                    {organizerVerdictMeta.icon}
                    <span>{organizerVerdictMeta.choiceLabel}</span>
                  </span>
                </div>
                {(dossier.organizerRespondedAt || dossier.organizerForwardedAt) && (
                  <span className="text-[11px] font-mono text-slate-500">
                    {dossier.organizerRespondedAt
                      ? `Responded: ${formatTimestamp(dossier.organizerRespondedAt)}`
                      : `Forwarded: ${formatTimestamp(dossier.organizerForwardedAt)}`}
                  </span>
                )}
              </div>

              {!isResolved && (
                <div className={`text-xs font-semibold ${organizerVerdictMeta.hintClass}`}>
                  {organizerVerdictMeta.actionHint}
                </div>
              )}

              {dossier.organizerResponseNote && (
                <div className="bg-white/90 border border-slate-200/80 rounded-lg px-3.5 py-2.5 text-xs text-slate-700 leading-relaxed">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block mb-0.5">
                    Organizer Note
                  </span>
                  "{dossier.organizerResponseNote}"
                </div>
              )}

              {dossier.organizerReviewStatus === 'PENDING' && dossier.organizerForwardNote && (
                <div className="bg-white/90 border border-sky-200/80 rounded-lg px-3.5 py-2.5 text-xs text-slate-700 leading-relaxed">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-sky-600 block mb-0.5">
                    Note Sent to Organizer
                  </span>
                  "{dossier.organizerForwardNote}"
                </div>
              )}
            </div>
          )}

          {/* Final Admin/Moderator Outcome Card */}
          {isResolved && (
            <div
              className={`rounded-xl bg-white border border-slate-200 border-l-4 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                dossier.status.toUpperCase() === 'RESOLVED'
                  ? 'border-l-emerald-500'
                  : 'border-l-rose-500'
              }`}
            >
              <div className="flex items-start gap-3 min-w-0">
                {dossier.status.toUpperCase() === 'RESOLVED' ? (
                  <ShieldCheck className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
                ) : (
                  <ShieldAlert className="w-5 h-5 text-rose-600 shrink-0 mt-0.5" />
                )}
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                      Final Decision
                    </span>
                    <span className="text-xs font-bold text-slate-900">
                      {dossier.status.toUpperCase() === 'RESOLVED'
                        ? dossier.resolution === 'ReleaseSeller'
                          ? 'Resolved with Organizer · Escrow Released to Seller'
                          : 'Refund Approved for Buyer'
                        : 'Dispute Rejected · Escrow Released to Seller'}
                    </span>
                  </div>
                  {dossier.adminNotes &&
                    (!dossier.organizerResponseNote ||
                      !dossier.adminNotes
                        .toLowerCase()
                        .includes(dossier.organizerResponseNote.trim().toLowerCase())) && (
                      <p className="text-xs text-slate-600 italic">"{dossier.adminNotes}"</p>
                    )}
                </div>
              </div>

              {typeof dossier.sellerPayoutAmount === 'number' && dossier.sellerPayoutAmount > 0 && (
                <div className="shrink-0 px-3 py-2 rounded-lg bg-slate-50 border border-slate-200 text-xs">
                  <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                    Seller Payout
                  </div>
                  <div className="font-mono font-bold text-slate-900 mt-0.5">
                    {formatAmount(dossier.sellerPayoutAmount)}{' '}
                    <span className="font-sans font-semibold text-emerald-700">
                      · {sellerPayoutState ?? 'pending'}
                    </span>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Side-by-Side Split Dossier Panel */}
      <div className="grid grid-cols-1 lg:grid-cols-2 flex-1 overflow-y-auto divide-y lg:divide-y-0 lg:divide-x divide-slate-200 bg-white">
        {/* LEFT PANE: Buyer Dossier & Evidence Images */}
        <div className="p-5 flex flex-col gap-5 bg-white">
          <div className="flex flex-col gap-1 border-b border-slate-100 pb-3">
            <div className="flex items-center gap-2">
              <FileText className="w-4 h-4 text-[#FF5A36] shrink-0" />
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-800">
                1. Buyer Evidence
              </h3>
            </div>
            <span className="text-[11px] text-slate-500 font-mono pl-6">
              Filed: {formatTimestamp(dossier.createdAt)}
            </span>
          </div>

          {/* Buyer & Transaction Metadata */}
          <div className="grid grid-cols-2 gap-4 bg-slate-50 p-4 rounded-xl border border-slate-200/80 text-xs">
            <div className="min-w-0">
              <span className="text-[11px] font-semibold text-slate-500 block mb-1">Buyer</span>
              <div className="font-semibold text-slate-900 flex items-center gap-1.5">
                <User className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                <span className="truncate">{dossier.buyerName}</span>
              </div>
              <span className="text-[11px] text-slate-500 font-mono block mt-0.5 truncate">
                {dossier.buyerEmail}
              </span>
            </div>
            <div className="min-w-0">
              <span className="text-[11px] font-semibold text-slate-500 block mb-1">Frozen Escrow Value</span>
              <div className="font-mono font-bold text-emerald-700 text-sm flex items-center gap-1">
                <Coins className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                <span>{dossier.totalBuyerPaid ? dossier.totalBuyerPaid.toLocaleString('vi-VN') : '0'} VNĐ</span>
              </div>
              <span className="text-[11px] text-slate-500 block mt-0.5 truncate">
                Seller: <strong className="text-slate-700">{dossier.sellerName}</strong>
              </span>
            </div>
          </div>

          {/* Reason & Buyer Statement */}
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">Dispute Reason</span>
              <span className="px-2.5 py-0.5 rounded-full bg-rose-50 text-rose-700 text-[11px] font-semibold border border-rose-200">
                {getReasonLabel(dossier.reasonCode)}
              </span>
            </div>
            <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-700 leading-relaxed">
              {dossier.description || 'No detailed statement provided by buyer.'}
            </div>
          </div>

          {/* Evidence Image Gallery */}
          <div className="space-y-2">
            <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider block">
              Evidence Photos ({dossier.evidences?.length || 0})
            </span>

            {loadingEvidences ? (
              <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-center gap-2 text-xs text-slate-500">
                <Loader2 className="w-4 h-4 animate-spin text-[#FF5A36]" />
                <span>Loading photos...</span>
              </div>
            ) : dossier.evidences && dossier.evidences.length > 0 ? (
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 max-h-[240px] overflow-y-auto pr-1 [scrollbar-width:thin]">
                {dossier.evidences.map((ev) => {
                  const imgSrc = evidenceBlobs[ev.evidenceId] || ev.fileUrl;
                  return (
                    <div
                      key={ev.evidenceId}
                      onClick={() => setSelectedImage(imgSrc)}
                      className="group relative h-28 rounded-xl overflow-hidden border border-slate-200 bg-slate-100 cursor-pointer hover:border-[#FF5A36] transition-all shadow-xs"
                    >
                      <img
                        src={imgSrc}
                        alt="Evidence"
                        className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                        onError={(e) => {
                          (e.target as HTMLElement).style.display = 'none';
                        }}
                      />
                      <div className="absolute inset-0 bg-slate-900/40 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center gap-1.5 text-white text-xs font-semibold">
                        <Maximize2 className="w-4 h-4 text-white" />
                        <span>View</span>
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              <p className="text-xs text-slate-400 italic">No photos attached by buyer.</p>
            )}
          </div>
        </div>

        {/* RIGHT PANE: Automated BTC Gate Access Log & System Signal */}
        <div className="p-5 flex flex-col gap-4 bg-slate-50/40">
          <div className="flex flex-col gap-1 border-b border-slate-100 pb-3">
            <div className="flex items-center gap-2">
              <ScanLine className="w-4 h-4 text-emerald-600 shrink-0" />
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-800">
                2. Gate Check-in Logs
              </h3>
            </div>
            <span className="text-[11px] text-slate-500 font-mono pl-6">
              Transferred: {formatTimestamp(dossier.transferredAt) ?? 'N/A'}
            </span>
          </div>

          {/* Only show Automated System Signal when there is an actual Refund/Fraud signal */}
          {!isResolved && dossier.recommendation === 'RECOMMEND_REFUND' && (
            <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900 flex items-center gap-2.5 text-xs">
              <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0" />
              <span>
                <strong className="text-emerald-800">Auto-check:</strong> Ticket revoked/invalid before entry.
              </span>
            </div>
          )}
          {!isResolved && dossier.recommendation === 'RECOMMEND_REJECT_FRAUD' && (
            <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-900 flex items-center gap-2.5 text-xs">
              <ShieldAlert className="w-4 h-4 text-rose-600 shrink-0" />
              <span>
                <strong className="text-rose-800">Auto-check:</strong> Ticket was scanned successfully after transfer.
              </span>
            </div>
          )}

          {/* Automated BTC Gate Scan Logs Feed */}
          <div className="flex-1 flex flex-col gap-2">
            <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">
              Scan History ({dossier.scans?.length || 0})
            </span>

            {dossier.scans && dossier.scans.length > 0 ? (
              <div className="rounded-xl bg-white border border-slate-200 p-3 max-h-[320px] overflow-y-auto space-y-2.5 text-xs">
                {dossier.scans.map((scan, idx) => {
                  const isSuccess = scan.scanResult.toUpperCase() === 'SUCCESS';
                  const scanTime = new Date(scan.scannedAt);
                  const transferTime = dossier.transferredAt ? new Date(dossier.transferredAt) : null;
                  const isAfterTransfer = transferTime ? scanTime >= transferTime : true;

                  return (
                    <div
                      key={`${scan.ticketCode || ''}-${scan.scannedAt}-${idx}`}
                      className={`p-3 rounded-lg border flex flex-col gap-1.5 ${
                        isSuccess && isAfterTransfer
                          ? 'bg-rose-50/70 border-rose-200'
                          : isSuccess
                            ? 'bg-emerald-50/70 border-emerald-200'
                            : 'bg-amber-50/70 border-amber-200'
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2">
                          <span className={`w-2 h-2 rounded-full ${isSuccess ? 'bg-emerald-500' : 'bg-rose-500'}`} />
                          <span className="font-bold text-slate-800">{scan.gateName || 'Venue Entry Gate'}</span>
                        </div>
                        <span
                          className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase border ${
                            isSuccess
                              ? 'bg-emerald-100 text-emerald-800 border-emerald-200'
                              : 'bg-rose-100 text-rose-800 border-rose-200'
                          }`}
                        >
                          {scan.scanResult}
                        </span>
                      </div>

                      <div className="flex items-center justify-between text-[11px] text-slate-600">
                        <span>
                          {scanTime.toLocaleDateString('en-US', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}
                        </span>
                        {transferTime && (
                          <span
                            className={`text-[10px] px-1.5 py-0.5 rounded font-semibold ${
                              isAfterTransfer ? 'bg-rose-100 text-rose-700' : 'bg-slate-200 text-slate-700'
                            }`}
                          >
                            {isAfterTransfer ? 'After transfer' : 'Before transfer'}
                          </span>
                        )}
                      </div>

                      <div className="flex items-center justify-between text-[10px] text-slate-600 bg-white/90 border border-slate-200/80 p-1.5 rounded font-mono">
                        <span>
                          <code className="text-slate-900 font-semibold">{scan.ticketCode || dossier.ticketCode}</code>
                        </span>
                        {scan.scannerDeviceId && (
                          <span>
                            Device: <code className="text-slate-900">{scan.scannerDeviceId}</code>
                          </span>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="rounded-xl bg-white border border-dashed border-slate-200 px-4 py-6 text-center text-xs text-slate-400">
                <Clock className="w-5 h-5 mx-auto mb-1.5 text-slate-300" />
                <p className="font-medium text-slate-500">No gate scans recorded yet.</p>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Image Preview Modal */}
      {selectedImage && (
        <div
          onClick={() => setSelectedImage(null)}
          className="fixed inset-0 z-50 bg-slate-900/80 backdrop-blur-sm flex items-center justify-center p-4 cursor-pointer"
        >
          <div className="relative max-w-4xl max-h-[90vh] bg-white rounded-2xl overflow-hidden border border-slate-200 shadow-2xl">
            <button
              onClick={() => setSelectedImage(null)}
              className="absolute top-3 right-3 p-2 rounded-full bg-slate-900/70 text-white hover:bg-slate-900 transition-colors z-10"
            >
              <X className="w-5 h-5" />
            </button>
            <img src={selectedImage} alt="Full Evidence" className="max-w-full max-h-[85vh] object-contain" />
          </div>
        </div>
      )}

      {/* Forward to Organizer Modal */}
      {forwardModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-2xl max-w-lg w-full p-6 space-y-4 shadow-2xl text-slate-900">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2">
                <Building2 className="w-5 h-5 text-sky-600" />
                <h3 className="font-bold text-base text-slate-900">Forward to Event Organizer</h3>
              </div>
              <button onClick={() => setForwardModalOpen(false)} className="text-slate-400 hover:text-slate-700 p-1">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="space-y-3 text-xs text-slate-600">
              <p>
                Dispute <strong className="text-slate-900 font-mono">{dossier.disputeCode}</strong> will appear in the{' '}
                <strong className="text-sky-700">Dispute Cases</strong> tab of the Organizer Portal. Funds remain safely frozen in Escrow until you finalize the verdict.
              </p>
              <div>
                <label className="block text-slate-700 mb-1.5 font-semibold">Note to Organizer (optional):</label>
                <textarea
                  value={forwardNote}
                  onChange={(e) => setForwardNote(e.target.value)}
                  rows={3}
                  className="w-full bg-slate-50 border border-slate-300 rounded-xl p-3 text-xs text-slate-900 focus:outline-none focus:border-sky-500 focus:bg-white"
                  placeholder="e.g. Please verify gate scan logs for this ticket and assist the buyer if needed..."
                />
              </div>
              {forwardError && (
                <div className="p-2.5 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-xs">{forwardError}</div>
              )}
            </div>
            <div className="flex items-center justify-end gap-3 pt-2">
              <button
                disabled={isForwarding}
                onClick={() => setForwardModalOpen(false)}
                className="px-4 py-2 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold cursor-pointer"
              >
                Cancel
              </button>
              <button
                disabled={isForwarding}
                onClick={handleForwardToOrganizer}
                className="px-5 py-2 rounded-lg bg-sky-600 hover:bg-sky-700 text-xs font-bold text-white flex items-center gap-2 cursor-pointer"
              >
                {isForwarding && <Loader2 className="w-4 h-4 animate-spin" />}
                <span>Forward to Organizer</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Verdict Confirmation Modal */}
      {verdictModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-2xl max-w-lg w-full p-6 space-y-4 shadow-2xl text-slate-900">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2">
                {verdictModal.decision === 'ResolveReleaseSeller' ? (
                  <CheckCircle2 className="w-5 h-5 text-emerald-600" />
                ) : verdictModal.decision === 'Approve' ? (
                  <ShieldCheck className="w-5 h-5 text-amber-600" />
                ) : (
                  <ShieldAlert className="w-5 h-5 text-rose-600" />
                )}
                <h3 className="font-bold text-base text-slate-900">
                  {verdictModal.decision === 'ResolveReleaseSeller'
                    ? 'Confirm Resolved & Release to Seller'
                    : verdictModal.decision === 'Approve'
                      ? 'Confirm Refund to Buyer'
                      : 'Confirm Rejection & Release to Seller'}
                </h3>
              </div>
              <button onClick={() => setVerdictModal(null)} className="text-slate-400 hover:text-slate-700 p-1">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-3 text-xs text-slate-600">
              <p>
                Dispute Code: <strong className="text-slate-900 font-mono">{dossier.disputeCode}</strong>
              </p>

              {verdictModal.decision === 'Approve' ? (
                <div className="overflow-hidden rounded-xl border border-slate-200 bg-slate-50">
                  {dossier.disputedTicketCode && (
                    <div className="flex items-center justify-between gap-4 border-b border-slate-200 px-3.5 py-2.5">
                      <span className="text-slate-500">Ticket</span>
                      <code className="text-right text-slate-900 font-semibold">{dossier.disputedTicketCode}</code>
                    </div>
                  )}
                  <div className="flex items-center justify-between gap-4 border-b border-slate-200 px-3.5 py-2.5">
                    <span className="text-slate-500">Refund to buyer</span>
                    <strong className="font-mono text-emerald-700">{formatAmount(dossier.buyerRefundAmount)}</strong>
                  </div>
                  <div className="flex items-center justify-between gap-4 px-3.5 py-2.5">
                    <span className="text-slate-500">Release to seller</span>
                    <strong className="font-mono text-slate-900">{formatAmount(dossier.sellerPayoutAmount)}</strong>
                  </div>
                  {!canApprove && (
                    <p className="px-3.5 pb-2.5 text-amber-700 font-medium">
                      Refund amounts could not be verified for this ticket.
                    </p>
                  )}
                </div>
              ) : verdictModal.decision === 'ResolveReleaseSeller' ? (
                <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900">
                  Closes the dispute as <strong>Resolved</strong> (handled by organizer), displays your resolution note to the buyer, and releases Escrow payout to the seller.
                </div>
              ) : (
                <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-900">
                  This command will reject the buyer claim and trigger Escrow payout release to the seller.
                </div>
              )}

              <div>
                <label className="block text-slate-700 mb-1.5 font-semibold">
                  Admin / Moderator Resolution Note (shown to buyer):
                </label>
                <textarea
                  value={adminReason}
                  onChange={(e) => setAdminReason(e.target.value)}
                  rows={3}
                  className="w-full bg-slate-50 border border-slate-300 rounded-xl p-3 text-xs text-slate-900 focus:outline-none focus:border-[#FF5A36] focus:bg-white"
                  placeholder="Enter resolution note..."
                />
              </div>

              {verdictError && (
                <div className="p-2.5 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-xs">
                  {verdictError}
                </div>
              )}
            </div>

            <div className="flex items-center justify-end gap-3 pt-2">
              <button
                disabled={isSubmittingVerdict}
                onClick={() => setVerdictModal(null)}
                className="px-4 py-2 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold cursor-pointer"
              >
                Cancel
              </button>
              <button
                disabled={isSubmittingVerdict || (verdictModal.decision === 'Approve' && !canApprove)}
                onClick={handleSubmitVerdict}
                className={`px-5 py-2 rounded-lg text-xs font-bold text-white flex items-center gap-2 transition-all cursor-pointer disabled:opacity-50 ${
                  verdictModal.decision === 'ResolveReleaseSeller'
                    ? 'bg-emerald-600 hover:bg-emerald-700'
                    : verdictModal.decision === 'Approve'
                      ? 'bg-amber-600 hover:bg-amber-700'
                      : 'bg-rose-600 hover:bg-rose-700'
                }`}
              >
                {isSubmittingVerdict && <Loader2 className="w-4 h-4 animate-spin" />}
                <span>Confirm Verdict</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
