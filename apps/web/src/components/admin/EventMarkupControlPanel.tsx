import React, { useState, useEffect, useMemo } from 'react';
import { adminApi, EventResaleMarkupDto } from '@ticketshield/api-client';
import { cancelEventSummary, isEventCancelled } from '../../utils/eventCancel';
import { Pagination } from './AdminOpsUi';
import {
  Search,
  Edit2,
  Save,
  X,
  RefreshCw,
  Loader2,
  CheckCircle2,
  AlertTriangle,
  Building,
  Calendar,
  Info,
  Copy,
  Check,
  TrendingUp,
  Filter
} from 'lucide-react';

export interface EventMarkupControlPanelProps {
  onConfigUpdated?: () => void;
}

export const EventMarkupControlPanel: React.FC<EventMarkupControlPanelProps> = ({ onConfigUpdated }) => {
  const [events, setEvents] = useState<EventResaleMarkupDto[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [categoryFilter, setCategoryFilter] = useState<string>('ALL');
  const [markupStatusFilter, setMarkupStatusFilter] = useState<'ALL' | 'POSITIVE' | 'ZERO'>('ALL');
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [page, setPage] = useState<number>(1);
  const [pageSize, setPageSize] = useState<number>(5);

  // Edit Modal State
  const [editingEvent, setEditingEvent] = useState<EventResaleMarkupDto | null>(null);
  const [newMarkup, setNewMarkup] = useState<number>(0);
  const [updating, setUpdating] = useState<boolean>(false);

  const fetchEvents = async () => {
    try {
      setLoading(true);
      setErrorMessage(null);
      const data = await adminApi.getAllEventMarkups();
      setEvents(data || []);
    } catch (err: any) {
      console.error('Error fetching event markups:', err);
      setErrorMessage(err.response?.data?.message || err.message || 'Failed to load event markups from server.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchEvents();
  }, []);

  // Distinct categories from events
  const categories = useMemo(() => {
    const set = new Set<string>();
    events.forEach((e) => {
      if (e.category) set.add(e.category.toUpperCase());
    });
    return Array.from(set);
  }, [events]);

  const filteredEvents = useMemo(() => {
    return events.filter((e) => {
      // Search
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const matchesName = e.eventName.toLowerCase().includes(q);
        const matchesVenue = e.venue && e.venue.toLowerCase().includes(q);
        const matchesCategory = e.category && e.category.toLowerCase().includes(q);
        if (!matchesName && !matchesVenue && !matchesCategory) return false;
      }

      // Category filter
      if (categoryFilter !== 'ALL') {
        if (!e.category || e.category.toUpperCase() !== categoryFilter) return false;
      }

      // Markup status filter
      if (markupStatusFilter === 'POSITIVE' && e.maxResaleMarkupPercentage <= 0) return false;
      if (markupStatusFilter === 'ZERO' && e.maxResaleMarkupPercentage > 0) return false;

      return true;
    });
  }, [events, searchQuery, categoryFilter, markupStatusFilter]);

  useEffect(() => {
    setPage(1);
  }, [searchQuery, categoryFilter, markupStatusFilter]);

  const totalPages = Math.max(1, Math.ceil(filteredEvents.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const pagedEvents = filteredEvents.slice((safePage - 1) * pageSize, safePage * pageSize);

  // BR-L06: record that the organizer cancelled an event. Unlists its resale, refunds held money.
  const [cancellingEvent, setCancellingEvent] = useState<EventResaleMarkupDto | null>(null);
  const [cancelReason, setCancelReason] = useState<string>('');
  const [cancelReasonError, setCancelReasonError] = useState<string | null>(null);
  const [cancellingId, setCancellingId] = useState<string | null>(null);

  const openCancelModal = (ev: EventResaleMarkupDto) => {
    setCancellingEvent(ev);
    setCancelReason('');
    setCancelReasonError(null);
  };

  const handleConfirmCancelEvent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!cancellingEvent) return;
    const trimmed = cancelReason.trim();
    if (!trimmed) {
      setCancelReasonError('Please enter a reason to notify buyers and sellers.');
      return;
    }
    try {
      setCancellingId(cancellingEvent.eventId);
      setCancelReasonError(null);
      setErrorMessage(null);
      const result = await adminApi.cancelEvent(cancellingEvent.eventId, trimmed);
      setSuccessMessage(cancelEventSummary(result));
      setEvents((prev) =>
        prev.map((item) => (item.eventId === cancellingEvent.eventId ? { ...item, status: 'CANCELLED' } : item))
      );
      setCancellingEvent(null);
      setCancelReason('');
    } catch (err: any) {
      setCancelReasonError(err.response?.data?.message || err.message || 'Failed to cancel the event.');
    } finally {
      setCancellingId(null);
    }
  };

  const handleOpenEdit = (ev: EventResaleMarkupDto) => {
    setEditingEvent(ev);
    setNewMarkup(ev.maxResaleMarkupPercentage);
  };

  const handleCopyId = (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    navigator.clipboard.writeText(id);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 2000);
  };

  const handleSaveMarkup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingEvent) return;

    if (newMarkup < 0 || newMarkup > 100) {
      setErrorMessage('Markup percentage must be between 0% and 100%.');
      return;
    }

    try {
      setUpdating(true);
      setErrorMessage(null);
      const updated = await adminApi.updateEventMarkup(editingEvent.eventId, {
        maxResaleMarkupPercentage: newMarkup,
      });

      setSuccessMessage(`Updated price ceiling for "${editingEvent.eventName}" to +${newMarkup}%!`);
      setTimeout(() => setSuccessMessage(null), 4000);
      onConfigUpdated?.();

      setEvents((prev) =>
        prev.map((item) =>
          item.eventId === editingEvent.eventId
            ? (updated ? { ...item, ...updated } : { ...item, maxResaleMarkupPercentage: newMarkup })
            : item
        )
      );
      setEditingEvent(null);
    } catch (err: any) {
      setErrorMessage(err.response?.data?.message || err.message || 'Failed to update event price ceiling.');
    } finally {
      setUpdating(false);
    }
  };

  const computeCeiling = (base: number, markup: number) => {
    return Math.round(base * (1 + markup / 100));
  };

  const formatVND = (amount: number) => {
    return new Intl.NumberFormat('en-US').format(amount) + ' ₫';
  };

  return (
    <div className="space-y-4">
      {/* Alert Notices */}
      {successMessage && (
        <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs flex items-center justify-between gap-3 shadow-sm animate-in fade-in">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            <span className="font-medium">{successMessage}</span>
          </div>
          <button
            type="button"
            onClick={() => setSuccessMessage(null)}
            className="text-emerald-700 hover:text-emerald-950 font-bold"
          >
            ✕
          </button>
        </div>
      )}

      {errorMessage && (
        <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-800 text-xs flex items-center justify-between gap-3 shadow-sm animate-in fade-in">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
            <span className="font-medium">{errorMessage}</span>
          </div>
          <button
            type="button"
            onClick={() => setErrorMessage(null)}
            className="text-rose-700 hover:text-rose-950 font-bold"
          >
            ✕
          </button>
        </div>
      )}

      {/* Concise Policy Notice */}
      <div className="px-3.5 py-2.5 rounded-lg bg-white border border-[#E5EAF0] text-xs text-[#667085] flex items-center justify-between gap-4">
        <div className="flex items-center gap-2">
          <Info className="w-4 h-4 text-[#F45135] shrink-0" />
          <span>
            <strong className="text-[#101722]">Price Cap Rule:</strong> Maximum resale price ={' '}
            <code className="text-[#101722] font-mono bg-slate-100 px-1 py-0.5 rounded text-[11px]">
              Face Value × (1 + Cap %)
            </code>
            . The platform automatically blocks listings exceeding this ceiling.
          </span>
        </div>
        <button
          type="button"
          onClick={fetchEvents}
          className="text-[11px] font-medium text-[#667085] hover:text-[#101722] flex items-center gap-1 shrink-0"
        >
          <RefreshCw className={`w-3 h-3 ${loading ? 'animate-spin text-[#F45135]' : ''}`} />
          <span>Refresh</span>
        </button>
      </div>

      {/* Unified Data Toolbar */}
      <div className="bg-white border border-[#E5EAF0] rounded-xl p-3 shadow-sm flex flex-wrap items-center justify-between gap-3 text-xs">
        <div className="flex flex-wrap items-center gap-2.5 flex-1 min-w-[280px]">
          {/* Search Box */}
          <div className="relative flex-1 min-w-[200px] max-w-sm">
            <Search className="w-3.5 h-3.5 text-[#667085] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              placeholder="Search by event name, venue..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full bg-[#F4F6F9] border border-[#E5EAF0] rounded-lg pl-8 pr-3 py-1.5 text-xs text-[#101722] placeholder-[#667085] focus:outline-none focus:border-[#F45135] focus:bg-white transition-all"
            />
          </div>

          {/* Category Filter */}
          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            className="bg-[#F4F6F9] border border-[#E5EAF0] rounded-lg px-2.5 py-1.5 text-xs text-[#101722] focus:outline-none focus:border-[#F45135] cursor-pointer"
          >
            <option value="ALL">All Categories</option>
            {categories.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>

          {/* Markup Filter */}
          <select
            value={markupStatusFilter}
            onChange={(e) => setMarkupStatusFilter(e.target.value as any)}
            className="bg-[#F4F6F9] border border-[#E5EAF0] rounded-lg px-2.5 py-1.5 text-xs text-[#101722] focus:outline-none focus:border-[#F45135] cursor-pointer"
          >
            <option value="ALL">All Caps</option>
            <option value="POSITIVE">Positive Cap (&gt;0%)</option>
            <option value="ZERO">Face Value (0%)</option>
          </select>
        </div>

        {/* Counter & page size */}
        <div className="flex items-center gap-2.5 shrink-0">
          <div className="text-[11px] font-mono text-[#667085]">
            Showing <strong>{filteredEvents.length}</strong> of {events.length} events
          </div>
          {filteredEvents.length > 5 && (
            <select
              aria-label="Events per page"
              value={pageSize}
              onChange={(e) => {
                setPageSize(Number(e.target.value));
                setPage(1);
              }}
              className="bg-[#F4F6F9] border border-[#E5EAF0] rounded-lg px-2 py-1 text-[11px] text-[#101722] focus:outline-none focus:border-[#F45135] cursor-pointer"
            >
              {[5, 10, 20].map((size) => (
                <option key={size} value={size}>
                  {size} / page
                </option>
              ))}
            </select>
          )}
        </div>
      </div>

      {/* Compact Event Management Table with sticky scroll & pagination */}
      <div className="bg-white border border-[#E5EAF0] rounded-xl overflow-hidden shadow-sm">
        <div className="overflow-x-auto max-h-[420px] overflow-y-auto">
          <table className="w-full text-left text-xs">
            <thead className="sticky top-0 z-10 bg-[#F4F6F9] text-[#667085] border-b border-[#E5EAF0] uppercase font-mono font-bold text-[10px] tracking-wider">
              <tr>
                <th className="py-2.5 px-4">Event</th>
                <th className="py-2.5 px-4">Venue & Schedule</th>
                <th className="py-2.5 px-4">Category</th>
                <th className="py-2.5 px-4 text-center">Resale Price Ceiling</th>
                <th className="py-2.5 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E5EAF0]">
              {loading ? (
                <tr>
                  <td colSpan={5} className="py-12 text-center text-[#667085]">
                    <div className="flex flex-col items-center justify-center gap-2">
                      <Loader2 className="w-5 h-5 animate-spin text-[#F45135]" />
                      <span>Loading events...</span>
                    </div>
                  </td>
                </tr>
              ) : filteredEvents.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-10 text-center text-[#667085]">
                    <p className="font-medium text-[#101722]">No events found</p>
                    <p className="text-[11px] text-[#667085] mt-0.5">
                      Try clearing your search query or resetting filters.
                    </p>
                  </td>
                </tr>
              ) : (
                pagedEvents.map((ev) => {
                  const hasMarkup = ev.maxResaleMarkupPercentage > 0;
                  return (
                    <tr key={ev.eventId} className="hover:bg-slate-50/70 transition-colors">
                      {/* Event Column */}
                      <td className="py-3 px-4">
                        <div className="font-semibold text-xs text-[#101722]">
                          {ev.eventName}
                          {isEventCancelled(ev.status) && (
                            <span className="ml-1.5 px-1.5 py-0.5 rounded text-[9.5px] font-mono font-bold bg-rose-50 text-rose-700 border border-rose-200">
                              CANCELLED
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-1.5 mt-0.5">
                          <span className="text-[10px] font-mono text-[#667085]">
                            ID: {ev.eventId.slice(0, 8)}...{ev.eventId.slice(-4)}
                          </span>
                          <button
                            type="button"
                            onClick={(e) => handleCopyId(ev.eventId, e)}
                            title="Copy full Event ID"
                            className="text-[#667085] hover:text-[#101722] p-0.5 rounded transition-colors"
                          >
                            {copiedId === ev.eventId ? (
                              <Check className="w-3 h-3 text-emerald-600" />
                            ) : (
                              <Copy className="w-3 h-3" />
                            )}
                          </button>
                        </div>
                      </td>

                      {/* Venue & Date Column */}
                      <td className="py-3 px-4 text-[#667085]">
                        <div className="flex items-center gap-1.5 text-xs text-[#101722]">
                          <Building className="w-3.5 h-3.5 text-[#667085] shrink-0" />
                          <span className="truncate max-w-[200px]">{ev.venue || 'Not specified'}</span>
                        </div>
                        {ev.eventStartAt && (
                          <div className="flex items-center gap-1.5 text-[11px] font-mono text-[#667085] mt-0.5">
                            <Calendar className="w-3 h-3 text-[#667085] shrink-0" />
                            <span>{new Date(ev.eventStartAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}</span>
                          </div>
                        )}
                      </td>

                      {/* Category */}
                      <td className="py-3 px-4">
                        <span className="inline-block px-2 py-0.5 rounded text-[10px] font-mono font-medium bg-slate-100 text-slate-700 border border-slate-200">
                          {ev.category || 'CONCERT'}
                        </span>
                      </td>

                      {/* Resale Price Ceiling */}
                      <td className="py-3 px-4 text-center">
                        {hasMarkup ? (
                          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-mono font-bold bg-amber-50 text-amber-800 border border-amber-200">
                            +{ev.maxResaleMarkupPercentage}%
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-mono font-medium bg-slate-100 text-slate-600 border border-slate-200">
                            0% (Face Value)
                          </span>
                        )}
                      </td>

                      {/* Action */}
                      <td className="py-3 px-4 text-right">
                        <button
                          type="button"
                          onClick={() => handleOpenEdit(ev)}
                          className="px-2.5 py-1 rounded-lg bg-white border border-[#E5EAF0] text-[#101722] hover:border-[#F45135] hover:text-[#F45135] text-xs font-medium transition-colors shadow-2xs inline-flex items-center gap-1"
                        >
                          <Edit2 className="w-3 h-3" />
                          <span>Edit Cap</span>
                        </button>
                        {!isEventCancelled(ev.status) && (
                          <button
                            type="button"
                            onClick={() => openCancelModal(ev)}
                            disabled={cancellingId === ev.eventId}
                            className="ml-1.5 px-2.5 py-1 rounded-lg bg-white border border-rose-200 text-rose-700 hover:bg-rose-50 text-xs font-medium transition-colors shadow-2xs disabled:opacity-50 cursor-pointer"
                          >
                            {cancellingId === ev.eventId ? 'Cancelling...' : 'Cancel event'}
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
        {filteredEvents.length > pageSize && (
          <div className="px-4 py-2.5 border-t border-[#E5EAF0] bg-[#FAFBFD]">
            <Pagination
              page={safePage}
              totalPages={totalPages}
              totalCount={filteredEvents.length}
              onPage={setPage}
            />
          </div>
        )}
      </div>

      {/* ── Cancel Event Modal ── */}
      {cancellingEvent && (
        <div
          className="fixed inset-0 bg-[#101722]/50 backdrop-blur-[2px] z-50 flex items-center justify-center p-4"
          onClick={() => {
            if (!cancellingId) setCancellingEvent(null);
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="cancel-event-modal-title"
            onClick={(e) => e.stopPropagation()}
            className="bg-white border border-[#E5EAF0] rounded-2xl max-w-md w-full overflow-hidden shadow-2xl animate-in fade-in zoom-in-95"
          >
            {/* Header */}
            <div className="px-5 py-4 bg-[#FAFBFD] border-b border-[#E5EAF0] flex items-start justify-between gap-3">
              <div className="flex items-start gap-3 min-w-0">
                <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-rose-50 border border-rose-200 text-rose-600">
                  <AlertTriangle className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <h4 id="cancel-event-modal-title" className="text-sm font-bold text-[#101722]">
                    Cancel Event
                  </h4>
                  <p className="text-xs font-semibold text-[#344054] mt-0.5 truncate">
                    {cancellingEvent.eventName}
                  </p>
                  <p className="text-[11px] text-[#667085] truncate">
                    {cancellingEvent.venue || 'Venue TBA'}
                    {cancellingEvent.eventStartAt
                      ? ` · ${new Date(cancellingEvent.eventStartAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}`
                      : ''}
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={!!cancellingId}
                onClick={() => setCancellingEvent(null)}
                aria-label="Close"
                className="p-1.5 rounded-lg text-[#667085] hover:text-[#101722] hover:bg-slate-100 cursor-pointer disabled:opacity-40"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleConfirmCancelEvent} className="p-5 space-y-4">
              {/* Impact summary */}
              <div className="rounded-xl bg-rose-50/70 border border-rose-200/80 p-3.5 space-y-1.5 text-[11.5px] text-rose-900">
                <p className="font-semibold text-rose-800">What happens when you cancel this event:</p>
                <ul className="list-disc pl-4 space-y-1 text-rose-800/90">
                  <li>All active resale listings and checkout holds are removed immediately.</li>
                  <li>Every paid order still held in escrow is refunded 100% to the buyer.</li>
                  <li>Orders already paid out to sellers are listed for manual handling.</li>
                </ul>
              </div>

              {/* Reason input */}
              <div className="space-y-2">
                <label htmlFor="cancel-event-reason" className="block text-xs font-semibold text-[#101722]">
                  Cancellation reason <span className="text-rose-600">*</span>
                  <span className="ml-1 font-normal text-[#667085]">(shown to buyers &amp; sellers)</span>
                </label>
                <textarea
                  id="cancel-event-reason"
                  rows={3}
                  autoFocus
                  value={cancelReason}
                  onChange={(e) => {
                    setCancelReason(e.target.value);
                    if (cancelReasonError) setCancelReasonError(null);
                  }}
                  placeholder="e.g. Organizer officially cancelled the event due to weather conditions"
                  className="w-full rounded-xl bg-[#FAFBFD] border border-[#E5EAF0] px-3 py-2 text-xs text-[#101722] placeholder:text-[#98A2B3] focus:outline-none focus:border-[#F45135] focus:bg-white resize-none"
                />
                <div className="flex flex-wrap gap-1.5">
                  {['Organizer cancelled the event', 'Event postponed indefinitely', 'Venue unavailable'].map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => {
                        setCancelReason(preset);
                        setCancelReasonError(null);
                      }}
                      className="px-2 py-0.5 rounded-md bg-slate-100 hover:bg-slate-200/80 text-[10.5px] font-medium text-[#475467] transition-colors cursor-pointer"
                    >
                      {preset}
                    </button>
                  ))}
                </div>
                {cancelReasonError && (
                  <p className="text-[11px] font-medium text-rose-600">{cancelReasonError}</p>
                )}
              </div>

              {/* Footer */}
              <div className="pt-2 border-t border-[#E5EAF0] flex items-center justify-end gap-2">
                <button
                  type="button"
                  disabled={!!cancellingId}
                  onClick={() => setCancellingEvent(null)}
                  className="px-3.5 py-2 rounded-lg border border-[#E5EAF0] bg-white hover:bg-slate-50 text-xs font-semibold text-[#101722] transition-colors cursor-pointer disabled:opacity-50"
                >
                  Keep event
                </button>
                <button
                  type="submit"
                  disabled={!!cancellingId}
                  className="px-4 py-2 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold flex items-center gap-1.5 transition-colors shadow-sm cursor-pointer disabled:opacity-50"
                >
                  {cancellingId ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      <span>Cancelling...</span>
                    </>
                  ) : (
                    <span>Confirm cancel event</span>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ── Edit Modal ── */}
      {editingEvent && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-xs z-50 flex items-center justify-center p-4">
          <div className="bg-white border border-[#E5EAF0] rounded-xl max-w-md w-full p-5 space-y-4 shadow-xl animate-in fade-in zoom-in-95">
            <div className="flex items-center justify-between border-b border-[#E5EAF0] pb-3">
              <div>
                <h4 className="text-sm font-bold text-[#101722]">
                  Configure Resale Price Ceiling
                </h4>
                <p className="text-xs text-[#667085] mt-0.5 truncate max-w-xs">
                  {editingEvent.eventName}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditingEvent(null)}
                className="p-1 rounded-lg text-[#667085] hover:text-[#101722] hover:bg-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveMarkup} className="space-y-4">
              <div className="space-y-1.5">
                <label className="block text-xs font-semibold text-[#101722]">
                  Maximum Resale Markup (% above face value)
                </label>
                <div className="relative">
                  <input
                    type="number"
                    min="0"
                    max="100"
                    step="1"
                    value={newMarkup}
                    onChange={(e) => setNewMarkup(parseInt(e.target.value, 10) || 0)}
                    className="w-full bg-[#F4F6F9] border border-[#E5EAF0] rounded-lg px-3 py-2 text-sm font-mono font-bold text-[#101722] focus:outline-none focus:border-[#F45135] focus:bg-white"
                  />
                  <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs font-mono font-bold text-[#667085]">%</span>
                </div>
                <p className="text-[11px] text-[#667085]">
                  0% = Resale cannot exceed face value. Maximum allowed: 100%.
                </p>
              </div>

              {/* Price Ceiling Calculator Demo in Modal */}
              <div className="p-3 rounded-lg bg-[#F4F6F9] border border-[#E5EAF0] space-y-1.5 text-xs font-mono">
                <div className="font-semibold text-[#101722] flex items-center justify-between font-sans">
                  <span>Price Ceiling Preview:</span>
                  <span className="text-[#F45135] font-mono font-bold">+{newMarkup}%</span>
                </div>
                <div className="flex items-center justify-between text-[#667085] text-[11px]">
                  <span>Face Value 500,000 ₫:</span>
                  <span className="font-semibold text-[#101722]">{formatVND(computeCeiling(500000, newMarkup))}</span>
                </div>
                <div className="flex items-center justify-between text-[#667085] text-[11px]">
                  <span>Face Value 1,000,000 ₫:</span>
                  <span className="font-semibold text-[#101722]">{formatVND(computeCeiling(1000000, newMarkup))}</span>
                </div>
                <div className="flex items-center justify-between text-[#667085] text-[11px]">
                  <span>Face Value 2,000,000 ₫:</span>
                  <span className="font-semibold text-[#101722]">{formatVND(computeCeiling(2000000, newMarkup))}</span>
                </div>
              </div>

              <div className="pt-2 border-t border-[#E5EAF0] flex items-center justify-end gap-2.5">
                <button
                  type="button"
                  onClick={() => setEditingEvent(null)}
                  className="px-3 py-1.5 rounded-lg border border-[#E5EAF0] text-[#667085] hover:text-[#101722] hover:bg-slate-50 text-xs font-medium"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={updating}
                  className="px-4 py-1.5 rounded-lg bg-[#F45135] hover:bg-[#e0452a] text-white text-xs font-semibold flex items-center gap-1.5 shadow-2xs disabled:opacity-50"
                >
                  {updating ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      <span>Saving...</span>
                    </>
                  ) : (
                    <>
                      <Save className="w-3.5 h-3.5" />
                      <span>Save Changes</span>
                    </>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
