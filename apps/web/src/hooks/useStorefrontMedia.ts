import { useEffect, useState } from 'react';
import { organizerStoreApi, type EventMediaConfig } from '@ticketshield/api-client';
import {
  getStorefrontEventById,
  getStorefrontEvents,
  mergeOrganizerCatalogEvent,
  type LiveOrganizerCatalogEvent,
  type StorefrontEvent,
} from '../data/storefrontCatalog';

let cachedCatalogById: Record<string, LiveOrganizerCatalogEvent> = {};
let inflightCatalogPromise: Promise<Record<string, LiveOrganizerCatalogEvent>> | null = null;

const loadLiveCatalog = async (): Promise<Record<string, LiveOrganizerCatalogEvent>> => {
  if (!inflightCatalogPromise) {
    inflightCatalogPromise = organizerStoreApi
      .getEventsCatalog()
      .then((list) => {
        const next: Record<string, LiveOrganizerCatalogEvent> = {};
        if (Array.isArray(list)) {
          for (const item of list) {
            const id = item?.externalEventId || item?.id;
            if (typeof id === 'string' && id.trim()) {
              next[id.trim().toLowerCase()] = item as LiveOrganizerCatalogEvent;
            }
          }
        }
        if (Object.keys(next).length > 0) {
          cachedCatalogById = next;
        }
        return cachedCatalogById;
      })
      .catch(() => cachedCatalogById)
      .finally(() => {
        inflightCatalogPromise = null;
      });
  }
  return inflightCatalogPromise;
};

const applyLiveCatalog = (event: StorefrontEvent): StorefrontEvent => {
  const remote = cachedCatalogById[event.id.toLowerCase()];
  return mergeOrganizerCatalogEvent(event, remote);
};

const getHydratedEvents = (): StorefrontEvent[] =>
  getStorefrontEvents().map(applyLiveCatalog);

const getHydratedEventById = (eventId?: string): StorefrontEvent =>
  applyLiveCatalog(getStorefrontEventById(eventId));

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
 * Returns all storefront events merged with live organizer catalog facts
 * (event name, date/time, venue, tier prices) and saved media overrides.
 */
export function useStorefrontEvents(): StorefrontEvent[] {
  const [events, setEvents] = useState<StorefrontEvent[]>(() => getHydratedEvents());

  useEffect(() => {
    let active = true;

    const refresh = () => {
      if (active) setEvents(getHydratedEvents());
    };

    const hydrateFromServer = async () => {
      await Promise.allSettled([
        loadLiveCatalog(),
        organizerStoreApi
          .getAllEventMedia()
          .then((remoteMap) => {
            if (!remoteMap || typeof remoteMap !== 'object') return;
            Object.entries(remoteMap).forEach(([eventId, media]) => {
              if (media) cacheMediaConfig(eventId, media);
            });
          })
          .catch(() => {}),
      ]);
      refresh();
    };

    void hydrateFromServer();

    const handleStorage = (e: StorageEvent) => {
      if (!e.key || e.key.startsWith('event_media_')) {
        refresh();
      }
    };

    window.addEventListener('event_media_updated', refresh);
    window.addEventListener('storage', handleStorage);
    return () => {
      active = false;
      window.removeEventListener('event_media_updated', refresh);
      window.removeEventListener('storage', handleStorage);
    };
  }, []);

  return events;
}

/**
 * Returns a single storefront event merged with live organizer catalog facts
 * and saved media overrides.
 */
export function useStorefrontEvent(eventId?: string): StorefrontEvent {
  const [event, setEvent] = useState<StorefrontEvent>(() => getHydratedEventById(eventId));

  useEffect(() => {
    let active = true;
    const targetId = getStorefrontEventById(eventId).id;
    setEvent(getHydratedEventById(eventId));

    const refresh = () => {
      if (active) setEvent(getHydratedEventById(eventId));
    };

    const hydrateFromServer = async () => {
      await Promise.allSettled([
        loadLiveCatalog(),
        organizerStoreApi
          .getEventMedia(targetId)
          .then((remote) => {
            if (remote) cacheMediaConfig(targetId, remote);
          })
          .catch(() => {}),
      ]);
      refresh();
    };

    void hydrateFromServer();

    const handleStorage = (e: StorageEvent) => {
      if (!e.key || e.key === `event_media_${targetId}`) {
        refresh();
      }
    };

    window.addEventListener('event_media_updated', refresh);
    window.addEventListener('storage', handleStorage);
    return () => {
      active = false;
      window.removeEventListener('event_media_updated', refresh);
      window.removeEventListener('storage', handleStorage);
    };
  }, [eventId]);

  return event;
}
