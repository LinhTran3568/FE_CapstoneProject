import React, { useEffect, useState } from 'react';
import { X, Plus, Loader2 } from 'lucide-react';

interface CatalogTier {
  tierName: string;
  price: number;
  description?: string;
}

interface CatalogEvent {
  externalEventId: string;
  name: string;
  eventStartAt: string;
  tiers: CatalogTier[];
}

interface CreateOrganizerTicketModalProps {
  isOpen: boolean;
  apiBase: string;
  onClose: () => void;
  onCreated: (message: string) => void;
  onError: (message: string) => void;
}

const toLocalDatetimeInput = (iso?: string | null): string => {
  const date = iso ? new Date(iso) : new Date(Date.now() + 14 * 24 * 60 * 60 * 1000);
  if (Number.isNaN(date.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
};

export const CreateOrganizerTicketModal: React.FC<CreateOrganizerTicketModalProps> = ({
  isOpen,
  apiBase,
  onClose,
  onCreated,
  onError,
}) => {
  const [events, setEvents] = useState<CatalogEvent[]>([]);
  const [selectedEventId, setSelectedEventId] = useState<string>('custom');
  const [eventName, setEventName] = useState<string>('');
  const [eventStartLocal, setEventStartLocal] = useState<string>(() => toLocalDatetimeInput());
  const [seatZone, setSeatZone] = useState<string>('');
  const [originalPrice, setOriginalPrice] = useState<string>('1500000');
  const [ticketCode, setTicketCode] = useState<string>('');
  const [quantity, setQuantity] = useState<number>(1);
  const [ownerName, setOwnerName] = useState<string>('');
  const [ownerEmail, setOwnerEmail] = useState<string>('');
  const [ownerPhone, setOwnerPhone] = useState<string>('');
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);

  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;
    fetch(`${apiBase}/events`)
      .then((res) => (res.ok ? res.json() : []))
      .then((data) => {
        if (!cancelled && Array.isArray(data)) {
          setEvents(data);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [isOpen, apiBase]);

  if (!isOpen) return null;

  const selectedEvent = events.find((e) => e.externalEventId === selectedEventId);

  const handleSelectEvent = (eventId: string) => {
    setSelectedEventId(eventId);
    const found = events.find((e) => e.externalEventId === eventId);
    if (found) {
      setEventName(found.name);
      setEventStartLocal(toLocalDatetimeInput(found.eventStartAt));
      if (found.tiers?.length > 0) {
        setSeatZone(found.tiers[0].tierName);
        setOriginalPrice(String(found.tiers[0].price));
      }
    }
  };

  const handleFillSample = () => {
    const first = events[0];
    if (first) {
      handleSelectEvent(first.externalEventId);
    } else {
      setSelectedEventId('custom');
      setEventName('Anh Trai Say Hi Concert 2026');
      setEventStartLocal(toLocalDatetimeInput());
      setSeatZone('VIP');
      setOriginalPrice('2500000');
    }
    setTicketCode('');
    setQuantity(1);
    setOwnerName('Nguyen Van Seller');
    setOwnerEmail('linhtranlatao2004@gmail.com');
    setOwnerPhone('0901234567');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const numericPrice = Number(originalPrice);
    if (!eventName.trim() || !seatZone.trim() || !ownerEmail.trim() || !ownerName.trim() || !ownerPhone.trim()) {
      onError('Please complete all required ticket and owner fields.');
      return;
    }
    if (!Number.isFinite(numericPrice) || numericPrice <= 0) {
      onError('Original price must be greater than 0.');
      return;
    }

    const parsedStart = eventStartLocal ? new Date(eventStartLocal) : null;
    if (!parsedStart || Number.isNaN(parsedStart.getTime())) {
      onError('Please enter a valid event date and time.');
      return;
    }

    try {
      setIsSubmitting(true);
      const res = await fetch(`${apiBase}/tickets/generate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          eventId: selectedEventId !== 'custom' ? selectedEventId : undefined,
          eventName: eventName.trim(),
          eventStartAt: parsedStart.toISOString(),
          seatZone: seatZone.trim(),
          originalPrice: numericPrice,
          ticketCode: ticketCode.trim() || undefined,
          quantity,
          ownerName: ownerName.trim(),
          ownerEmail: ownerEmail.trim(),
          ownerPhone: ownerPhone.trim(),
        }),
      });

      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        onError(body?.message || 'Could not create ticket.');
        return;
      }

      if (body?.tickets && Array.isArray(body.tickets)) {
        const codes = body.tickets.map((t: any) => t.ticketCode).join(', ');
        onCreated(`Created ${body.tickets.length} tickets: ${codes}`);
      } else {
        onCreated(`Created ticket: ${body?.ticketCode || ''}`);
      }
      onClose();
    } catch {
      onError('Failed to connect to organizer service.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-xl bg-[#0d131d] border border-white/10 rounded-2xl shadow-2xl overflow-hidden text-slate-100">
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-white/10">
          <h3 className="text-sm font-bold text-white font-display">Create Ticket</h3>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleFillSample}
              className="px-2.5 py-1 text-[11px] font-medium text-slate-300 hover:text-white bg-white/5 hover:bg-white/10 border border-white/10 rounded-lg cursor-pointer"
            >
              Fill sample
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close"
              className="p-1 text-slate-400 hover:text-white rounded-md hover:bg-white/10 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4 text-xs">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="sm:col-span-2">
              <label className="block text-slate-300 font-medium mb-1">Event Preset</label>
              <select
                value={selectedEventId}
                onChange={(e) => handleSelectEvent(e.target.value)}
                className="w-full h-9 px-3 rounded-lg bg-[#141c2b] border border-white/10 text-white focus:outline-none focus:border-[#FF5A36]"
              >
                <option value="custom">Custom event</option>
                {events.map((ev) => (
                  <option key={ev.externalEventId} value={ev.externalEventId}>
                    {ev.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="sm:col-span-2">
              <label className="block text-slate-300 font-medium mb-1">
                Event Name <span className="text-rose-400">*</span>
              </label>
              <input
                type="text"
                required
                value={eventName}
                onChange={(e) => setEventName(e.target.value)}
                placeholder="Anh Trai Say Hi Concert 2026"
                className="w-full h-9 px-3 rounded-lg bg-[#141c2b] border border-white/10 text-white placeholder-slate-500 focus:outline-none focus:border-[#FF5A36]"
              />
            </div>

            <div>
              <label className="block text-slate-300 font-medium mb-1">
                Event Date & Time <span className="text-rose-400">*</span>
              </label>
              <input
                type="datetime-local"
                required
                value={eventStartLocal}
                onChange={(e) => setEventStartLocal(e.target.value)}
                className="w-full h-9 px-3 rounded-lg bg-[#141c2b] border border-white/10 text-white focus:outline-none focus:border-[#FF5A36]"
              />
            </div>

            <div>
              <label className="block text-slate-300 font-medium mb-1">
                Seat Zone / Tier <span className="text-rose-400">*</span>
              </label>
              <input
                type="text"
                required
                list="organizer-tier-options"
                value={seatZone}
                onChange={(e) => {
                  setSeatZone(e.target.value);
                  const matchedTier = selectedEvent?.tiers?.find((t) => t.tierName === e.target.value);
                  if (matchedTier) setOriginalPrice(String(matchedTier.price));
                }}
                placeholder="VIP"
                className="w-full h-9 px-3 rounded-lg bg-[#141c2b] border border-white/10 text-white placeholder-slate-500 focus:outline-none focus:border-[#FF5A36]"
              />
              {selectedEvent?.tiers?.length ? (
                <datalist id="organizer-tier-options">
                  {selectedEvent.tiers.map((t) => (
                    <option key={t.tierName} value={t.tierName} />
                  ))}
                </datalist>
              ) : null}
            </div>

            <div>
              <label className="block text-slate-300 font-medium mb-1">
                Original Price (VND) <span className="text-rose-400">*</span>
              </label>
              <input
                type="number"
                required
                min={1000}
                step={1000}
                value={originalPrice}
                onChange={(e) => setOriginalPrice(e.target.value)}
                className="w-full h-9 px-3 rounded-lg bg-[#141c2b] border border-white/10 text-white font-mono focus:outline-none focus:border-[#FF5A36]"
              />
            </div>

            <div>
              <label className="block text-slate-300 font-medium mb-1">Quantity (1–10)</label>
              <input
                type="number"
                min={1}
                max={10}
                value={quantity}
                onChange={(e) => setQuantity(Math.max(1, Math.min(10, Number(e.target.value) || 1)))}
                className="w-full h-9 px-3 rounded-lg bg-[#141c2b] border border-white/10 text-white font-mono focus:outline-none focus:border-[#FF5A36]"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="block text-slate-300 font-medium mb-1">Ticket Code (Optional)</label>
              <input
                type="text"
                value={ticketCode}
                onChange={(e) => setTicketCode(e.target.value)}
                placeholder="Leave blank to auto-generate"
                className="w-full h-9 px-3 rounded-lg bg-[#141c2b] border border-white/10 text-white font-mono placeholder-slate-500 focus:outline-none focus:border-[#FF5A36]"
              />
            </div>

            <div>
              <label className="block text-slate-300 font-medium mb-1">
                Owner Name <span className="text-rose-400">*</span>
              </label>
              <input
                type="text"
                required
                value={ownerName}
                onChange={(e) => setOwnerName(e.target.value)}
                placeholder="Nguyen Van A"
                className="w-full h-9 px-3 rounded-lg bg-[#141c2b] border border-white/10 text-white placeholder-slate-500 focus:outline-none focus:border-[#FF5A36]"
              />
            </div>

            <div>
              <label className="block text-slate-300 font-medium mb-1">
                Owner Phone <span className="text-rose-400">*</span>
              </label>
              <input
                type="tel"
                required
                value={ownerPhone}
                onChange={(e) => setOwnerPhone(e.target.value)}
                placeholder="0901234567"
                className="w-full h-9 px-3 rounded-lg bg-[#141c2b] border border-white/10 text-white font-mono placeholder-slate-500 focus:outline-none focus:border-[#FF5A36]"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="block text-slate-300 font-medium mb-1">
                Owner Email <span className="text-rose-400">*</span>
              </label>
              <input
                type="email"
                required
                value={ownerEmail}
                onChange={(e) => setOwnerEmail(e.target.value)}
                placeholder="owner@example.com"
                className="w-full h-9 px-3 rounded-lg bg-[#141c2b] border border-white/10 text-white placeholder-slate-500 focus:outline-none focus:border-[#FF5A36]"
              />
            </div>
          </div>

          <div className="flex items-center justify-end gap-2 pt-3 border-t border-white/10">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-lg border border-white/10 text-slate-300 hover:text-white hover:bg-white/5 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSubmitting}
              className="px-4 py-2 rounded-lg bg-[#FF5A36] hover:bg-[#FF7252] disabled:opacity-50 text-white font-semibold flex items-center gap-1.5 cursor-pointer"
            >
              {isSubmitting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Plus className="w-3.5 h-3.5" />}
              <span>{quantity > 1 ? `Create ${quantity} Tickets` : 'Create Ticket'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
