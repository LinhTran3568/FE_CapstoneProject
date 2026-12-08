import React, { useState, useEffect, useRef } from 'react';
import {
  Upload,
  Image as ImageIcon,
  ExternalLink,
  Check,
  RotateCcw,
  Eye,
  Layers,
  Sparkles,
  Link as LinkIcon,
  CheckCircle2,
  RefreshCw,
} from 'lucide-react';
import { STOREFRONT_EVENTS, type StorefrontEvent } from '../../data/storefrontCatalog';
import { useUIStore } from '../../stores/uiStore';
import { organizerStoreApi } from '@ticketshield/api-client';

const POSTER_PRESETS = [
  { label: 'ATSH Official', url: '/images/storefront/atsh-poster.jpg' },
  { label: 'Concert Hero', url: '/images/storefront/concert-hero.jpg' },
  { label: 'Festival Stage', url: '/images/storefront/festival.jpg' },
  { label: 'Light Show', url: '/images/storefront/concert-lights.jpg' },
];

const BANNER_PRESETS = [
  { label: 'Discovery Hero', url: '/images/storefront/hero-discovery.jpg' },
  { label: 'Concert Stage', url: '/images/storefront/concert-stage.jpg' },
  { label: 'Arena Lights', url: '/images/storefront/concert-hero.jpg' },
];

const STAGE_PRESETS = [
  { label: 'Stadium Layout', url: '/images/storefront/atsh-stage.jpg' },
  { label: 'Venue Zones', url: '/images/storefront/venue-map.jpg' },
];

export const EventMediaTab: React.FC = () => {
  const { showToast } = useUIStore();
  const [selectedEventId, setSelectedEventId] = useState<string>(STOREFRONT_EVENTS[0].id);

  const selectedEvent = STOREFRONT_EVENTS.find((e) => e.id === selectedEventId) || STOREFRONT_EVENTS[0];

  const [posterUrl, setPosterUrl] = useState<string>(selectedEvent.posterImage);
  const [bannerUrl, setBannerUrl] = useState<string>(selectedEvent.bannerImage);
  const [stageLayoutUrl, setStageLayoutUrl] = useState<string>(selectedEvent.stageLayoutImage);
  const [isSaved, setIsSaved] = useState<boolean>(false);
  const [isSaving, setIsSaving] = useState<boolean>(false);

  const posterFileInputRef = useRef<HTMLInputElement>(null);
  const bannerFileInputRef = useRef<HTMLInputElement>(null);
  const stageFileInputRef = useRef<HTMLInputElement>(null);

  // Load custom media from backend API with localStorage fallback
  useEffect(() => {
    let active = true;

    const loadMedia = async () => {
      try {
        const remote = await organizerStoreApi.getEventMedia(selectedEventId);
        if (active && remote) {
          setPosterUrl(remote.posterUrl || selectedEvent.posterImage);
          setBannerUrl(remote.bannerUrl || selectedEvent.bannerImage);
          setStageLayoutUrl(remote.stageLayoutUrl || selectedEvent.stageLayoutImage);
          localStorage.setItem(`event_media_${selectedEventId}`, JSON.stringify(remote));
          return;
        }
      } catch {
        // Fallback to local storage or catalog default
      }

      if (!active) return;
      try {
        const saved = localStorage.getItem(`event_media_${selectedEventId}`);
        if (saved) {
          const parsed = JSON.parse(saved);
          setPosterUrl(parsed.posterUrl || selectedEvent.posterImage);
          setBannerUrl(parsed.bannerUrl || selectedEvent.bannerImage);
          setStageLayoutUrl(parsed.stageLayoutUrl || selectedEvent.stageLayoutImage);
        } else {
          setPosterUrl(selectedEvent.posterImage);
          setBannerUrl(selectedEvent.bannerImage);
          setStageLayoutUrl(selectedEvent.stageLayoutImage);
        }
      } catch {
        setPosterUrl(selectedEvent.posterImage);
        setBannerUrl(selectedEvent.bannerImage);
        setStageLayoutUrl(selectedEvent.stageLayoutImage);
      }
    };

    loadMedia();
    setIsSaved(false);

    return () => {
      active = false;
    };
  }, [selectedEventId, selectedEvent]);

  const compressImageToDataUrl = (file: File, maxDimension = 1280, quality = 0.82): Promise<string> =>
    new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(new Error('Failed to read image file.'));
      reader.onload = () => {
        const rawDataUrl = reader.result as string;
        const img = new Image();
        img.onerror = () => resolve(rawDataUrl);
        img.onload = () => {
          const scale = Math.min(1, maxDimension / Math.max(img.width || 1, img.height || 1));
          const width = Math.max(1, Math.round(img.width * scale));
          const height = Math.max(1, Math.round(img.height * scale));
          const canvas = document.createElement('canvas');
          canvas.width = width;
          canvas.height = height;
          const ctx = canvas.getContext('2d');
          if (!ctx) {
            resolve(rawDataUrl);
            return;
          }
          ctx.drawImage(img, 0, 0, width, height);
          try {
            resolve(canvas.toDataURL('image/jpeg', quality));
          } catch {
            resolve(rawDataUrl);
          }
        };
        img.src = rawDataUrl;
      };
      reader.readAsDataURL(file);
    });

  const handleFileUpload = async (
    e: React.ChangeEvent<HTMLInputElement>,
    setter: (val: string) => void
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    if (!file.type.startsWith('image/')) {
      showToast('Please select a valid image file (PNG, JPG, WEBP).', 'error');
      return;
    }

    try {
      const dataUrl = await compressImageToDataUrl(file);
      setter(dataUrl);
      setIsSaved(false);
    } catch {
      showToast('Unable to read the selected image file.', 'error');
    }
  };

  const handleSave = async () => {
    try {
      setIsSaving(true);
      const payload = {
        posterUrl,
        bannerUrl,
        stageLayoutUrl,
        updatedAt: new Date().toISOString(),
      };

      // 1. Persist to MockOrganizer API
      try {
        await organizerStoreApi.updateEventMedia(selectedEventId, {
          posterUrl,
          bannerUrl,
          stageLayoutUrl,
        });
      } catch (err) {
        console.warn('[EventMediaTab] Backend media update fallback to localStorage:', err);
      }

      // 2. Cache in localStorage & broadcast to open tabs
      try {
        localStorage.setItem(`event_media_${selectedEventId}`, JSON.stringify(payload));
      } catch (storageErr) {
        console.warn('[EventMediaTab] localStorage cache skipped (quota):', storageErr);
      }
      window.dispatchEvent(
        new CustomEvent('event_media_updated', {
          detail: { eventId: selectedEventId, ...payload },
        })
      );

      setIsSaved(true);
      showToast('Event media assets saved successfully.', 'success');
      setTimeout(() => setIsSaved(false), 3000);
    } catch {
      showToast('Failed to save media assets.', 'error');
    } finally {
      setIsSaving(false);
    }
  };

  const handleReset = async () => {
    try {
      // 1. Reset on MockOrganizer API
      try {
        await organizerStoreApi.resetEventMedia(selectedEventId);
      } catch (err) {
        console.warn('[EventMediaTab] Backend media reset fallback to localStorage:', err);
      }

      // 2. Clear local storage & notify storefront
      localStorage.removeItem(`event_media_${selectedEventId}`);
      setPosterUrl(selectedEvent.posterImage);
      setBannerUrl(selectedEvent.bannerImage);
      setStageLayoutUrl(selectedEvent.stageLayoutImage);
      window.dispatchEvent(
        new CustomEvent('event_media_updated', {
          detail: {
            eventId: selectedEventId,
            posterUrl: selectedEvent.posterImage,
            bannerUrl: selectedEvent.bannerImage,
            stageLayoutUrl: selectedEvent.stageLayoutImage,
          },
        })
      );
      setIsSaved(false);
      showToast('Reset to default event assets.', 'info');
    } catch {
      showToast('Could not reset media assets.', 'error');
    }
  };

  return (
    <div className="space-y-6">
      {/* Event Selection & Actions Bar */}
      <div className="p-4 bg-[#0d131d] border border-white/10 rounded-2xl flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-xl bg-[#FF5A36]/15 border border-[#FF5A36]/30 flex items-center justify-center text-[#FF5A36] shrink-0">
            <ImageIcon className="w-5 h-5" />
          </div>
          <div>
            <label className="text-[11px] font-medium text-slate-400 block mb-1">
              Select Active Event
            </label>
            <select
              value={selectedEventId}
              onChange={(e) => setSelectedEventId(e.target.value)}
              className="bg-[#161d2b] border border-white/10 rounded-xl px-3 py-1.5 text-xs text-white font-medium focus:outline-none focus:border-[#FF5A36] cursor-pointer"
            >
              {STOREFRONT_EVENTS.map((evt) => (
                <option key={evt.id} value={evt.id}>
                  {evt.title} ({evt.dateDisplay})
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="flex items-center gap-2 self-end sm:self-auto">
          <button
            type="button"
            onClick={handleReset}
            className="px-3 py-2 rounded-xl bg-white/5 hover:bg-white/10 text-slate-300 text-xs font-semibold flex items-center gap-1.5 transition-all cursor-pointer"
            title="Reset to default assets"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Reset</span>
          </button>

          <a
            href={`/storefront/event/${selectedEventId}`}
            target="_blank"
            rel="noopener noreferrer"
            className="px-3.5 py-2 rounded-xl bg-[#161d2b] hover:bg-[#1f293d] border border-white/10 text-white text-xs font-semibold flex items-center gap-1.5 transition-all"
          >
            <ExternalLink className="w-3.5 h-3.5 text-[#FF5A36]" />
            <span>Preview Storefront</span>
          </a>

          <button
            type="button"
            onClick={handleSave}
            disabled={isSaving}
            className="px-4 py-2 rounded-xl bg-[#FF5A36] hover:bg-[#E04826] disabled:opacity-50 text-white text-xs font-semibold flex items-center gap-1.5 transition-all shadow-lg shadow-[#FF5A36]/20 cursor-pointer"
          >
            {isSaving ? (
              <>
                <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                <span>Saving...</span>
              </>
            ) : isSaved ? (
              <>
                <Check className="w-3.5 h-3.5" />
                <span>Saved</span>
              </>
            ) : (
              <>
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>Save Changes</span>
              </>
            )}
          </button>
        </div>
      </div>

      {/* Main Grid: Editors + Live Visual Showcase */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        
        {/* LEFT COLUMN: ASSET INPUT CONTROLS (7 Cols) */}
        <div className="lg:col-span-7 space-y-6">

          {/* 1. Official Event Poster (Portrait 3:4) */}
          <div className="p-5 bg-[#0d131d] border border-white/10 rounded-2xl space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <span className="w-2 h-2 rounded-full bg-[#FF5A36]" />
                <h3 className="text-sm font-bold text-white tracking-wide">
                  Official Event Poster
                </h3>
              </div>
              <span className="px-2 py-0.5 rounded text-[10px] font-mono font-bold bg-white/5 text-slate-400 border border-white/10">
                3:4 PORTRAIT
              </span>
            </div>

            {/* URL Input */}
            <div className="space-y-1.5">
              <label className="text-[11px] font-medium text-slate-400 flex items-center gap-1.5">
                <LinkIcon className="w-3 h-3 text-[#FF5A36]" />
                <span>Poster Image URL</span>
              </label>
              <input
                type="text"
                value={posterUrl}
                onChange={(e) => {
                  setPosterUrl(e.target.value);
                  setIsSaved(false);
                }}
                placeholder="https://... or /images/..."
                className="w-full bg-[#161d2b] border border-white/10 rounded-xl px-3.5 py-2 text-xs text-white font-mono placeholder-slate-500 focus:outline-none focus:border-[#FF5A36]"
              />
            </div>

            {/* File Upload Trigger */}
            <div className="flex items-center gap-3">
              <input
                ref={posterFileInputRef}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(e) => handleFileUpload(e, setPosterUrl)}
              />
              <button
                type="button"
                onClick={() => posterFileInputRef.current?.click()}
                className="px-3.5 py-2 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-white text-xs font-semibold flex items-center gap-2 transition-all cursor-pointer"
              >
                <Upload className="w-3.5 h-3.5 text-emerald-400" />
                <span>Upload Local Poster</span>
              </button>
              <span className="text-[11px] text-slate-500">Supported: PNG, JPG, WebP</span>
            </div>

            {/* Presets */}
            <div className="space-y-1.5 pt-1">
              <span className="text-[11px] font-medium text-slate-400">Quick Presets</span>
              <div className="flex flex-wrap gap-2">
                {POSTER_PRESETS.map((preset) => (
                  <button
                    key={preset.url}
                    type="button"
                    onClick={() => {
                      setPosterUrl(preset.url);
                      setIsSaved(false);
                    }}
                    className={`px-2.5 py-1 rounded-lg text-xs font-medium border transition-all cursor-pointer ${
                      posterUrl === preset.url
                        ? 'bg-[#FF5A36]/15 border-[#FF5A36] text-[#FF5A36]'
                        : 'bg-white/5 border-white/10 text-slate-400 hover:text-white'
                    }`}
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* 2. Event Hero Banner (Widescreen 16:9) */}
          <div className="p-5 bg-[#0d131d] border border-white/10 rounded-2xl space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <span className="w-2 h-2 rounded-full bg-cyan-400" />
                <h3 className="text-sm font-bold text-white tracking-wide">
                  Hero Showcase Banner
                </h3>
              </div>
              <span className="px-2 py-0.5 rounded text-[10px] font-mono font-bold bg-white/5 text-slate-400 border border-white/10">
                16:9 WIDESCREEN
              </span>
            </div>

            {/* URL Input */}
            <div className="space-y-1.5">
              <label className="text-[11px] font-medium text-slate-400 flex items-center gap-1.5">
                <LinkIcon className="w-3 h-3 text-cyan-400" />
                <span>Banner Image URL</span>
              </label>
              <input
                type="text"
                value={bannerUrl}
                onChange={(e) => {
                  setBannerUrl(e.target.value);
                  setIsSaved(false);
                }}
                placeholder="https://... or /images/..."
                className="w-full bg-[#161d2b] border border-white/10 rounded-xl px-3.5 py-2 text-xs text-white font-mono placeholder-slate-500 focus:outline-none focus:border-cyan-400"
              />
            </div>

            {/* File Upload Trigger */}
            <div className="flex items-center gap-3">
              <input
                ref={bannerFileInputRef}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(e) => handleFileUpload(e, setBannerUrl)}
              />
              <button
                type="button"
                onClick={() => bannerFileInputRef.current?.click()}
                className="px-3.5 py-2 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-white text-xs font-semibold flex items-center gap-2 transition-all cursor-pointer"
              >
                <Upload className="w-3.5 h-3.5 text-cyan-400" />
                <span>Upload Local Banner</span>
              </button>
              <span className="text-[11px] text-slate-500">Recommended: 1920x1080</span>
            </div>

            {/* Presets */}
            <div className="space-y-1.5 pt-1">
              <span className="text-[11px] font-medium text-slate-400">Quick Presets</span>
              <div className="flex flex-wrap gap-2">
                {BANNER_PRESETS.map((preset) => (
                  <button
                    key={preset.url}
                    type="button"
                    onClick={() => {
                      setBannerUrl(preset.url);
                      setIsSaved(false);
                    }}
                    className={`px-2.5 py-1 rounded-lg text-xs font-medium border transition-all cursor-pointer ${
                      bannerUrl === preset.url
                        ? 'bg-cyan-500/15 border-cyan-400 text-cyan-400'
                        : 'bg-white/5 border-white/10 text-slate-400 hover:text-white'
                    }`}
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* 3. Stage & Seating Layout Map */}
          <div className="p-5 bg-[#0d131d] border border-white/10 rounded-2xl space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <span className="w-2 h-2 rounded-full bg-purple-400" />
                <h3 className="text-sm font-bold text-white tracking-wide">
                  Stage &amp; Seating Layout Map
                </h3>
              </div>
              <span className="px-2 py-0.5 rounded text-[10px] font-mono font-bold bg-white/5 text-slate-400 border border-white/10">
                FLOOR PLAN
              </span>
            </div>

            {/* URL Input */}
            <div className="space-y-1.5">
              <label className="text-[11px] font-medium text-slate-400 flex items-center gap-1.5">
                <LinkIcon className="w-3 h-3 text-purple-400" />
                <span>Layout Map Image URL</span>
              </label>
              <input
                type="text"
                value={stageLayoutUrl}
                onChange={(e) => {
                  setStageLayoutUrl(e.target.value);
                  setIsSaved(false);
                }}
                placeholder="https://... or /images/..."
                className="w-full bg-[#161d2b] border border-white/10 rounded-xl px-3.5 py-2 text-xs text-white font-mono placeholder-slate-500 focus:outline-none focus:border-purple-400"
              />
            </div>

            {/* File Upload Trigger */}
            <div className="flex items-center gap-3">
              <input
                ref={stageFileInputRef}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(e) => handleFileUpload(e, setStageLayoutUrl)}
              />
              <button
                type="button"
                onClick={() => stageFileInputRef.current?.click()}
                className="px-3.5 py-2 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-white text-xs font-semibold flex items-center gap-2 transition-all cursor-pointer"
              >
                <Upload className="w-3.5 h-3.5 text-purple-400" />
                <span>Upload Floor Map</span>
              </button>
            </div>

            {/* Presets */}
            <div className="space-y-1.5 pt-1">
              <span className="text-[11px] font-medium text-slate-400">Quick Presets</span>
              <div className="flex flex-wrap gap-2">
                {STAGE_PRESETS.map((preset) => (
                  <button
                    key={preset.url}
                    type="button"
                    onClick={() => {
                      setStageLayoutUrl(preset.url);
                      setIsSaved(false);
                    }}
                    className={`px-2.5 py-1 rounded-lg text-xs font-medium border transition-all cursor-pointer ${
                      stageLayoutUrl === preset.url
                        ? 'bg-purple-500/15 border-purple-400 text-purple-400'
                        : 'bg-white/5 border-white/10 text-slate-400 hover:text-white'
                    }`}
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>

        {/* RIGHT COLUMN: REAL-TIME STOREFRONT CARD PREVIEW (5 Cols) */}
        <div className="lg:col-span-5 space-y-6">
          <div className="p-5 bg-[#0d131d] border border-white/10 rounded-2xl space-y-4 sticky top-6">
            <div className="flex items-center justify-between border-b border-white/10 pb-3">
              <div className="flex items-center gap-2">
                <Eye className="w-4 h-4 text-[#FF5A36]" />
                <h3 className="text-sm font-bold text-white tracking-wide">
                  Live Showcase Preview
                </h3>
              </div>
              <span className="text-[10px] font-mono text-emerald-400 bg-emerald-500/10 px-2 py-0.5 rounded border border-emerald-500/20">
                REAL-TIME
              </span>
            </div>

            {/* Poster & Banner Preview */}
            <div className="grid grid-cols-1 sm:grid-cols-12 gap-4 items-start">
              {/* Poster Preview (3:4) */}
              <div className="sm:col-span-5 space-y-1.5">
                <span className="text-[11px] font-medium text-slate-400 block">
                  Official Poster (3:4)
                </span>
                <div className="relative w-full max-w-[180px] aspect-[3/4] rounded-xl overflow-hidden bg-[#161d2b] border border-white/15 shadow-2xl group">
                  <img
                    src={posterUrl}
                    alt="Poster preview"
                    className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-105"
                    onError={(e) => {
                      (e.target as HTMLImageElement).src = '/images/storefront/atsh-poster.jpg';
                    }}
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-transparent to-transparent" />
                  <div className="absolute bottom-2 left-2 right-2 flex items-center justify-between gap-1">
                    <span className="px-1.5 py-0.5 rounded bg-black/60 backdrop-blur-md text-[8px] font-bold text-[#FF5A36] border border-white/10">
                      POSTER
                    </span>
                    <span className="px-1.5 py-0.5 rounded bg-cyan-400/20 backdrop-blur-md text-[8px] font-bold text-cyan-300 border border-cyan-400/30">
                      VERIFIED
                    </span>
                  </div>
                </div>
              </div>

              {/* Banner Preview (16:9) */}
              <div className="sm:col-span-7 space-y-1.5">
                <span className="text-[11px] font-medium text-slate-400 block">
                  Storefront Hero Banner (16:9)
                </span>
                <div className="relative w-full aspect-[16/9] rounded-xl overflow-hidden bg-[#161d2b] border border-white/10 group">
                  <img
                    src={bannerUrl}
                    alt="Banner preview"
                    className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-105"
                    onError={(e) => {
                      (e.target as HTMLImageElement).src = '/images/storefront/hero-discovery.jpg';
                    }}
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-transparent to-transparent flex items-end p-3">
                    <div className="min-w-0">
                      <span className="text-[9px] font-mono text-[#FF5A36] uppercase tracking-wider block">
                        {selectedEvent.tourName || 'LIVE CONCERT'}
                      </span>
                      <h4 className="text-xs font-bold text-white truncate">
                        {selectedEvent.title}
                      </h4>
                    </div>
                  </div>
                </div>
              </div>
            </div>

            {/* Stage Layout Preview */}
            {stageLayoutUrl && (
              <div className="space-y-1.5 pt-2 border-t border-white/10">
                <span className="text-[11px] font-medium text-slate-400 block">
                  Stage Layout Map Preview
                </span>
                <div className="relative w-full aspect-[16/10] rounded-xl overflow-hidden bg-[#161d2b] border border-white/10">
                  <img
                    src={stageLayoutUrl}
                    alt="Stage layout preview"
                    className="w-full h-full object-contain p-2"
                    onError={(e) => {
                      (e.target as HTMLImageElement).src = '/images/storefront/atsh-stage.jpg';
                    }}
                  />
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

export default EventMediaTab;
