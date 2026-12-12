import React, { useEffect, useState } from 'react';
import { X, Loader2, ArrowRight, ChevronDown, ChevronUp } from 'lucide-react';
import { httpClient } from '@ticketshield/api-client';

interface TicketInspectSummary {
  id: string;
  ticketCode: string;
  eventName: string;
  eventStartAt?: string | null;
  seatZone: string;
  originalPrice: number;
  ownerName: string;
  ownerEmail: string;
  ownerPhone?: string | null;
  status: string;
  previousTicketCode?: string | null;
  transferredAt?: string | null;
  createdAt: string;
  updatedAt: string;
}

interface TicketOwnershipNode {
  generation: string;
  ticketCode: string;
  ownerName: string;
  ownerEmail: string;
  ownerPhone?: string | null;
  status: string;
  createdAt: string;
  transferredAt?: string | null;
  isCurrent: boolean;
}

interface PrimaryOrderSummary {
  orderId: string;
  eventId: string;
  tierName: string;
  quantity: number;
  totalAmount: number;
  status: string;
  paidAt: string;
}

interface TicketLockHistoryItem {
  ticketCode: string;
  lockId: string;
  state: string;
  acquiredAt: string;
  releasedAt?: string | null;
}

interface TicketGateScanItem {
  id: string;
  ticketCode: string;
  gateName: string;
  result: string;
  scannedAt: string;
}

interface TicketInspectResponse {
  ticket: TicketInspectSummary;
  ownershipChain: TicketOwnershipNode[];
  primaryOrder?: PrimaryOrderSummary | null;
  lockHistory: TicketLockHistoryItem[];
  gateAccessLogs: TicketGateScanItem[];
}

interface ResaleTimelineEntry {
  escrowId: string;
  listingId: string;
  eventName: string;
  eventStartAt: string;
  originalTicketCode: string;
  newTicketCode?: string | null;
  sellerName: string;
  sellerEmail: string;
  buyerName: string;
  buyerEmail: string;
  recipientPhone?: string | null;
  resalePrice: number;
  totalBuyerPaid: number;
  netSellerPayout: number;
  escrowStatus: string;
  payoutStatus?: string | null;
  paymentReference?: string | null;
  buyerPaidAt?: string | null;
  transferredAt?: string | null;
  payoutCompletedAt?: string | null;
  createdAt: string;
}

interface ResaleTimelineResponse {
  ticketCode: string;
  transactions: ResaleTimelineEntry[];
}

interface OrganizerTicketInspectModalProps {
  ticketCode: string | null;
  apiBase: string;
  onClose: () => void;
}

const fmtDate = (iso?: string | null): string => {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime()) || d.getFullYear() < 2000) return '—';
  return d.toLocaleString('vi-VN', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
};

const fmtVnd = (amount?: number | null): string =>
  typeof amount === 'number' ? `${amount.toLocaleString('en-US')} ₫` : '—';

const ticketStatusClass = (status?: string | null): string => {
  const s = (status || '').toUpperCase();
  if (s === 'VALID') return 'text-emerald-300';
  if (s === 'CANCELLED' || s === 'REVOKED' || s === 'EXPIRED' || s === 'INVALID') return 'text-rose-300';
  if (s.includes('LOCK') || s === 'TRANSFERRED' || s === 'USED') return 'text-amber-300';
  return 'text-slate-200';
};

export const OrganizerTicketInspectModal: React.FC<OrganizerTicketInspectModalProps> = ({
  ticketCode,
  apiBase,
  onClose,
}) => {
  const [data, setData] = useState<TicketInspectResponse | null>(null);
  const [resaleEntries, setResaleEntries] = useState<ResaleTimelineEntry[]>([]);
  const [loading, setLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [showFullDetails, setShowFullDetails] = useState<boolean>(false);

  useEffect(() => {
    if (!ticketCode) return;
    let cancelled = false;

    const load = async () => {
      setLoading(true);
      setError(null);
      setData(null);
      setResaleEntries([]);
      setShowFullDetails(false);

      try {
        const res = await fetch(`${apiBase}/tickets/${encodeURIComponent(ticketCode)}/inspect`);
        if (!res.ok) {
          const errBody = await res.json().catch(() => ({}));
          throw new Error(errBody?.message || 'Could not load ticket details.');
        }
        const inspectPayload: TicketInspectResponse = await res.json();
        if (!cancelled) {
          setData(inspectPayload);
        }

        // Load P2P payment & transfer milestones from Core (best-effort across all codes in chain)
        const chainCodes = inspectPayload.ownershipChain?.map((n) => n.ticketCode) || [ticketCode];
        const settled = await Promise.allSettled(
          chainCodes.map((code) =>
            httpClient<ResaleTimelineResponse>(`/organizers/tickets/${encodeURIComponent(code)}/resale-timeline`, {
              method: 'GET',
            })
          )
        );
        if (!cancelled) {
          const merged = new Map<string, ResaleTimelineEntry>();
          settled.forEach((r) => {
            if (r.status === 'fulfilled' && r.value?.transactions) {
              r.value.transactions.forEach((tx) => merged.set(tx.escrowId, tx));
            }
          });
          setResaleEntries(Array.from(merged.values()));
        }
      } catch (err: any) {
        if (!cancelled) {
          setError(err?.message || 'Could not inspect ticket.');
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    };

    load();
    return () => {
      cancelled = true;
    };
  }, [ticketCode, apiBase]);

  if (!ticketCode) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-4xl max-h-[88vh] bg-[#0d131d] border border-white/10 rounded-2xl shadow-2xl overflow-hidden text-slate-100 flex flex-col">
        <div className="flex items-center justify-between px-4 py-2.5 border-b border-white/10 shrink-0">
          <div className="flex items-center gap-2 min-w-0 flex-wrap">
            <h3 className="text-sm font-bold text-white font-display">Ticket Inspection</h3>
            <span className="px-2 py-0.5 bg-white/10 rounded text-xs font-mono text-white break-all">
              {ticketCode}
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="p-1 text-slate-400 hover:text-white rounded-md hover:bg-white/10 cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-3.5 overflow-y-auto space-y-2.5 text-xs">
          {loading && (
            <div className="py-10 flex items-center justify-center gap-2 text-slate-400">
              <Loader2 className="w-4 h-4 animate-spin" />
              <span>Loading ticket record...</span>
            </div>
          )}

          {error && (
            <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-300">
              {error}
            </div>
          )}

          {data && (() => {
            const currentNode =
              data.ownershipChain.find((n) => n.isCurrent) ??
              data.ownershipChain[data.ownershipChain.length - 1];
            const lockCount = data.lockHistory?.length ?? 0;
            const gateCount = data.gateAccessLogs.length;

            return (
              <>
                {/* Compact Summary (Always visible) */}
                <section className="px-3.5 py-2.5 rounded-xl bg-[#111927] border border-white/10 space-y-2.5">
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-x-4 gap-y-2">
                    <div>
                      <div className="text-slate-500 text-[10px] uppercase">Event</div>
                      <div className="text-white font-semibold mt-0.5 break-words">{data.ticket.eventName}</div>
                    </div>
                    <div>
                      <div className="text-slate-500 text-[10px] uppercase">Event Date</div>
                      <div className="text-white font-mono mt-0.5">{fmtDate(data.ticket.eventStartAt)}</div>
                    </div>
                    <div>
                      <div className="text-slate-500 text-[10px] uppercase">Seat Zone</div>
                      <div className="text-white font-mono mt-0.5 break-words">{data.ticket.seatZone}</div>
                    </div>
                    <div>
                      <div className="text-slate-500 text-[10px] uppercase">Original Price</div>
                      <div className="text-[#FF5A36] font-mono font-bold mt-0.5">{fmtVnd(data.ticket.originalPrice)}</div>
                    </div>
                    <div>
                      <div className="text-slate-500 text-[10px] uppercase">Status</div>
                      <div className={`${ticketStatusClass(data.ticket.status)} font-mono font-semibold mt-0.5`}>{data.ticket.status}</div>
                    </div>
                    <div>
                      <div className="text-slate-500 text-[10px] uppercase">Issued At</div>
                      <div className="text-slate-300 font-mono mt-0.5">{fmtDate(data.ticket.createdAt)}</div>
                    </div>
                  </div>

                  {currentNode && (
                    <div className="pt-2 border-t border-white/10 flex flex-wrap items-center gap-x-5 gap-y-1 text-[11px] text-slate-300">
                      <span className="px-1.5 py-0.5 rounded bg-white/10 font-mono text-[10px] font-bold text-white">
                        {currentNode.generation} · Current Owner
                      </span>
                      <div>
                        <span className="text-slate-500">Name: </span>
                        <span className="text-white">{currentNode.ownerName || '—'}</span>
                      </div>
                      <div className="break-all">
                        <span className="text-slate-500">Email: </span>
                        <span className="text-white">{currentNode.ownerEmail}</span>
                      </div>
                      <div className="font-mono">
                        <span className="text-slate-500 font-sans">Phone: </span>
                        <span className="text-white">{currentNode.ownerPhone || '—'}</span>
                      </div>
                    </div>
                  )}

                  {/* Quick summary counters + Toggle button */}
                  <div className="pt-2 border-t border-white/10 flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2 text-[10px] font-mono text-slate-400">
                      <span className="px-2 py-0.5 rounded bg-white/5 border border-white/10">
                        Owners: <strong className="text-white">{data.ownershipChain.length}</strong>
                      </span>
                      <span className="px-2 py-0.5 rounded bg-white/5 border border-white/10">
                        Primary: <strong className="text-emerald-300">{data.primaryOrder ? data.primaryOrder.status : 'None'}</strong>
                      </span>
                      <span className="px-2 py-0.5 rounded bg-white/5 border border-white/10">
                        Resales: <strong className="text-white">{resaleEntries.length}</strong>
                      </span>
                      <span className="px-2 py-0.5 rounded bg-white/5 border border-white/10">
                        Locks: <strong className="text-white">{lockCount}</strong>
                      </span>
                      <span className="px-2 py-0.5 rounded bg-white/5 border border-white/10">
                        Gate Scans: <strong className="text-white">{gateCount}</strong>
                      </span>
                    </div>

                    <button
                      type="button"
                      onClick={() => setShowFullDetails((v) => !v)}
                      className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-[#FF5A36]/15 hover:bg-[#FF5A36]/25 border border-[#FF5A36]/40 text-[#FF5A36] text-[11px] font-semibold transition-colors cursor-pointer"
                    >
                      {showFullDetails ? (
                        <>
                          <span>Hide Details</span>
                          <ChevronUp className="w-3.5 h-3.5" />
                        </>
                      ) : (
                        <>
                          <span>View Full Details</span>
                          <ChevronDown className="w-3.5 h-3.5" />
                        </>
                      )}
                    </button>
                  </div>
                </section>

                {/* Expandable Full Details */}
                {showFullDetails && (
                  <>
                    {/* 2. Ownership Chain (Old Owner -> New Owner) */}
                    <section className="px-3.5 py-2.5 rounded-xl bg-[#111927] border border-white/10 space-y-2">
                      <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                        Ownership History ({data.ownershipChain.length})
                      </div>
                      <div className="space-y-1.5">
                        {data.ownershipChain.map((node, idx) => (
                          <div
                            key={node.ticketCode}
                            className={`px-3 py-2 rounded-lg border ${
                              node.isCurrent
                                ? 'bg-white/[0.04] border-[#FF5A36]/40'
                                : 'bg-[#0a0f18] border-white/5'
                            }`}
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="px-1.5 py-0.5 rounded bg-white/10 font-mono text-[10px] font-bold text-white">
                                  {node.generation}
                                </span>
                                <span className="font-mono font-bold text-white break-all">{node.ticketCode}</span>
                                {idx > 0 && (
                                  <span className="inline-flex items-center gap-1 text-[10px] text-slate-400">
                                    <ArrowRight className="w-3 h-3" />
                                    Transferred {fmtDate(node.transferredAt)}
                                  </span>
                                )}
                              </div>
                              <span className={`font-mono text-[10px] font-semibold ${ticketStatusClass(node.status)}`}>{node.status}</span>
                            </div>
                            <div className="mt-1.5 flex flex-wrap items-center gap-x-5 gap-y-1 text-[11px] text-slate-300">
                              <div>
                                <span className="text-slate-500">Name: </span>
                                <span className="text-white">{node.ownerName || '—'}</span>
                              </div>
                              <div className="break-all">
                                <span className="text-slate-500">Email: </span>
                                <span className="text-white">{node.ownerEmail}</span>
                              </div>
                              <div className="font-mono">
                                <span className="text-slate-500 font-sans">Phone: </span>
                                <span className="text-white">{node.ownerPhone || '—'}</span>
                              </div>
                            </div>
                          </div>
                        ))}
                      </div>
                    </section>

                    {/* 3. Payment & Settlement Dates */}
                    <section className="px-3.5 py-2.5 rounded-xl bg-[#111927] border border-white/10 space-y-2">
                      <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                        Payment & Settlement Dates
                      </div>
                      {data.primaryOrder ? (
                        <div className="px-3 py-2 rounded-lg bg-[#0a0f18] border border-white/5 grid grid-cols-2 sm:grid-cols-4 gap-x-3 gap-y-1.5 text-[11px]">
                          <div className="col-span-2 sm:col-span-1">
                            <div className="text-slate-500 text-[10px] uppercase">Primary Order</div>
                            <div className="text-white font-mono break-all text-[10px] leading-tight mt-0.5">{data.primaryOrder.orderId}</div>
                          </div>
                          <div>
                            <div className="text-slate-500 text-[10px] uppercase">Primary Paid At</div>
                            <div className="text-white font-mono mt-0.5">{fmtDate(data.primaryOrder.paidAt)}</div>
                          </div>
                          <div>
                            <div className="text-slate-500 text-[10px] uppercase">Amount</div>
                            <div className="text-white font-mono mt-0.5">{fmtVnd(data.primaryOrder.totalAmount)}</div>
                          </div>
                          <div>
                            <div className="text-slate-500 text-[10px] uppercase">Status</div>
                            <div className="text-emerald-300 font-mono font-semibold mt-0.5">{data.primaryOrder.status}</div>
                          </div>
                        </div>
                      ) : (
                        <div className="text-slate-500 text-[11px]">No primary storefront order linked.</div>
                      )}

                      {resaleEntries.length > 0 && (
                        <div className="space-y-1.5 pt-0.5">
                          {resaleEntries.map((tx) => (
                            <div key={tx.escrowId} className="px-3 py-2 rounded-lg bg-[#0a0f18] border border-white/5 space-y-1.5 text-[11px]">
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <span className="font-mono text-white font-semibold break-all">
                                  Resale {tx.paymentReference || tx.escrowId}
                                </span>
                                <span className="font-mono text-slate-300">
                                  {tx.escrowStatus}{tx.payoutStatus ? ` · Payout: ${tx.payoutStatus}` : ''}
                                </span>
                              </div>
                              <div className="grid grid-cols-2 sm:grid-cols-3 gap-x-3 gap-y-1.5">
                                <div>
                                  <div className="text-slate-500 text-[10px] uppercase">Buyer Paid At</div>
                                  <div className="text-white font-mono">{fmtDate(tx.buyerPaidAt)}</div>
                                </div>
                                <div>
                                  <div className="text-slate-500 text-[10px] uppercase">Transferred At</div>
                                  <div className="text-white font-mono">{fmtDate(tx.transferredAt)}</div>
                                </div>
                                <div>
                                  <div className="text-slate-500 text-[10px] uppercase">Seller Payout At</div>
                                  <div className="text-white font-mono">{fmtDate(tx.payoutCompletedAt)}</div>
                                </div>
                                <div>
                                  <div className="text-slate-500 text-[10px] uppercase">Buyer Paid</div>
                                  <div className="text-white font-mono">{fmtVnd(tx.totalBuyerPaid)}</div>
                                </div>
                                <div>
                                  <div className="text-slate-500 text-[10px] uppercase">Net Seller Payout</div>
                                  <div className="text-white font-mono">{fmtVnd(tx.netSellerPayout)}</div>
                                </div>
                                <div>
                                  <div className="text-slate-500 text-[10px] uppercase">Recipient Phone</div>
                                  <div className="text-white font-mono">{tx.recipientPhone || '—'}</div>
                                </div>
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </section>

                    {/* 4. Lock History & Gate Access Logs (Compact 2-column row) */}
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                      <section className="px-3.5 py-2.5 rounded-xl bg-[#111927] border border-white/10 space-y-1.5">
                        <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                          Resale Lock History ({lockCount})
                        </div>
                        {lockCount === 0 ? (
                          <div className="text-slate-500 text-[11px]">No resale lock recorded.</div>
                        ) : (
                          <div className="divide-y divide-white/5">
                            {data.lockHistory.map((lk) => (
                              <div key={lk.lockId} className="py-1.5 space-y-0.5 text-[11px]">
                                <div className="flex items-center justify-between gap-2 font-mono">
                                  <span className="text-white break-all">{lk.ticketCode}</span>
                                  <span className={lk.state === 'Held' ? 'text-amber-300 font-semibold' : 'text-slate-400'}>
                                    {lk.state}
                                  </span>
                                </div>
                                <div className="text-[10px] font-mono text-slate-400 flex flex-wrap gap-x-3">
                                  <span>Acquired: {fmtDate(lk.acquiredAt)}</span>
                                  {lk.releasedAt && <span>Released: {fmtDate(lk.releasedAt)}</span>}
                                </div>
                              </div>
                            ))}
                          </div>
                        )}
                      </section>

                      <section className="px-3.5 py-2.5 rounded-xl bg-[#111927] border border-white/10 space-y-1.5">
                        <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                          Gate Check-In Logs ({gateCount})
                        </div>
                        {gateCount === 0 ? (
                          <div className="text-slate-500 text-[11px]">No gate scan recorded.</div>
                        ) : (
                          <div className="divide-y divide-white/5">
                            {data.gateAccessLogs.map((log) => (
                              <div key={log.id} className="py-1.5 flex flex-wrap items-center justify-between gap-2 font-mono text-[11px]">
                                <div className="flex flex-wrap items-center gap-2">
                                  <span className="text-white">{log.ticketCode}</span>
                                  <span className="text-slate-400">{log.gateName}</span>
                                </div>
                                <div className="flex items-center gap-2.5">
                                  <span className="text-slate-300">{fmtDate(log.scannedAt)}</span>
                                  <span className={log.result === 'SUCCESS' || log.result === 'GRANTED' ? 'text-emerald-300 font-semibold' : 'text-rose-300 font-semibold'}>
                                    {log.result}
                                  </span>
                                </div>
                              </div>
                            ))}
                          </div>
                        )}
                      </section>
                    </div>
                  </>
                )}
              </>
            );
          })()}
        </div>
      </div>
    </div>
  );
};
