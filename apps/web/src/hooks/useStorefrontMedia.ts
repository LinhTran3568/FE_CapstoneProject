import { useEffect, useState } from 'react';
import { organizerStoreApi, type EventMediaConfig } from '@ticketshield/api-client';
import {
  getStorefrontEventById,
  getStorefrontEvents,
  type StorefrontEvent,
} from '../data/storefrontCatalog';

const cacheMediaConfig = (eventId: string, media: Partial<EventMediaConfig>) => {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(
      `event_media_${eventId}`,
      JSON.stringify({
        posterUrl: media.posterUrl,
        bannerUrl: media.bannerUrl,
        stageLayoutUrl: media.stageLayoutUrl,
        updatedAt: media.updatedAt || new Date().toISOString(),
      })
    );
  } catch {
    // Ignore localStorage quota errors
  }
};

/**
 * Returns all storefront events merged with saved media overrides
 * (from localStorage immediately, then hydrated from MockOrganizer API,
 * and kept in sync via `event_media_updated` and `storage` events).
 */
export function useStorefrontEvents(): StorefrontEvent[] {
  const [events, setEvents] = useState<StorefrontEvent[]>(() => getStorefrontEvents());

  useEffect(() => {
    let active = true;

    const refreshFromLocal = () => {
      if (active) setEvents(getStorefrontEvents());
    };

    const hydrateFromServer = async () => {
      try {
        const remoteMap = await organizerStoreApi.getAllEventMedia();
        if (!active || !remoteMap || typeof remoteMap !== 'object') return;
        Object.entries(remoteMap).forEach(([eventId, media]) => {
          if (media) cacheMediaConfig(eventId, media);
        });
        setEvents(getStorefrontEvents());
      } catch {
        // Fallback silently to localStorage/catalog defaults
      }
    };

    hydrateFromServer();

    const handleStorage = (e: StorageEvent) => {
      if (!e.key || e.key.startsWith('event_media_')) {
        refreshFromLocal();
      }
    };

    window.addEventListener('event_media_updated', refreshFromLocal);
    window.addEventListener('storage', handleStorage);
    return () => {
      active = false;
      window.removeEventListener('event_media_updated', refreshFromLocal);
      window.removeEventListener('storage', handleStorage);
    };
  }, []);

  return events;
}

/**
 * Returns a single storefront event merged with saved media overrides
 * (localStorage + backend API + cross-tab sync).
 */
export function useStorefrontEvent(eventId?: string): StorefrontEvent {
  const [event, setEvent] = useState<StorefrontEvent>(() => getStorefrontEventById(eventId));

  useEffect(() => {
    let active = true;
    const targetId = getStorefrontEventById(eventId).id;
    setEvent(getStorefrontEventById(eventId));

    const refreshFromLocal = () => {
      if (active) setEvent(getStorefrontEventById(eventId));
    };

    const hydrateFromServer = async () => {
      try {
        const remote = await organizerStoreApi.getEventMedia(targetId);
        if (!active || !remote) return;
        cacheMediaConfig(targetId, remote);
        setEvent(getStorefrontEventById(eventId));
      } catch {
        // Fallback silently to localStorage/catalog defaults
      }
    };

    hydrateFromServer();

    const handleStorage = (e: StorageEvent) => {
      if (!e.key || e.key === `event_media_${targetId}`) {
        refreshFromLocal();
      }
    };

    window.addEventListener('event_media_updated', refreshFromLocal);
    window.addEventListener('storage', handleStorage);
    return () => {
      active = false;
      window.removeEventListener('event_media_updated', refreshFromLocal);
      window.removeEventListener('storage', handleStorage);
    };
  }, [eventId]);

  return event;
}
