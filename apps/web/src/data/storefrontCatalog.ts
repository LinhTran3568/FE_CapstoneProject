export interface StorefrontTier {
  id: string;
  tierKey: 'diamond' | 'vipa' | 'vip' | 'ga' | 'tribune' | 'standard';
  tierName: string;
  price: number;
  totalQuantity: number;
  availableQuantity: number;
  maxPerOrder: number;
  seatZone: string;
  gateEntrance: string;
  isSoldOut?: boolean;
  perks: string[];
}

export interface ArtistLineupItem {
  name: string;
  role: string;
  tag: string;
  tagColor?: string;
  avatar: string;
}

export interface StorefrontEvent {
  id: string;
  title: string;
  tourName: string;
  subtitle: string;
  organizerId: string;
  organizerName: string;
  organizerBadge: string;
  dateDisplay: string;
  timeDisplay: string;
  eventStartAt?: string;
  eventEndAt?: string;
  venueName: string;
  venueAddress: string;
  gateOpenTime: string;
  minPrice: number;
  maxPrice: number;
  bannerImage: string;
  posterImage: string;
  stageLayoutImage: string;
  description: string;
  countdownDays?: number;
  countdownHours?: number;
  countdownMinutes?: number;
  countdownSeconds?: number;
  isFeatured?: boolean;
  tagBadge?: string;
  admissionPolicy: string[];
  tiers: StorefrontTier[];
  artists?: ArtistLineupItem[];
  genre?: 'pop' | 'rap' | 'edm' | 'rock' | 'acoustic';
  cityKey?: 'hcm' | 'hanoi' | 'danang';
}

export interface UpcomingConcertItem {
  id: string;
  title: string;
  dateText: string;
  relativeTime: string;
  venueText: string;
  priceText: string;
  badgeText: string;
  badgeType: 'error' | 'warning' | 'info';
  image: string;
  eventId: string;
}

export const STOREFRONT_EVENTS: StorefrontEvent[] = [
  {
    id: 'atsh-2026',
    title: 'ANH TRAI SAY HI LIVE CONCERT 2026',
    tourName: 'THE GRAND ARENA WORLD TOUR',
    genre: 'pop',
    cityKey: 'hcm',
    subtitle: 'The biggest music festival of the year featuring 30 artists with international standard d&b audiotechnik surround sound and multi-dimensional laser visual effects.',
    organizerId: 'e0000000-0000-0000-0000-000000000001',
    organizerName: 'VieON & Vie Channel',
    organizerBadge: 'Official Distributor',
    dateDisplay: 'Upcoming',
    timeDisplay: '22:00 - 02:00',
    venueName: 'Van Hanh Mall Stadium, TP.HCM',
    venueAddress: 'TP. Hồ Chí Minh',
    gateOpenTime: '18:00',
    minPrice: 120000,
    maxPrice: 120000,
    isFeatured: true,
    tagBadge: 'Fast Selling',
    bannerImage: '/images/storefront/hero-discovery.jpg',
    posterImage: '/images/storefront/atsh-poster.jpg',
    stageLayoutImage: '/images/storefront/atsh-stage.jpg',
    description: 'The official live tour featuring the full artist lineup of Anh Trai Say Hi. The stage is equipped with international-grade d&b audiotechnik sound systems alongside laser choreography and pyrotechnics.',
    countdownDays: 2,
    countdownHours: 14,
    countdownMinutes: 23,
    countdownSeconds: 48,
    admissionPolicy: [
      'Attendees must present a valid digital ticket with QR code at the entrance.',
      'GA Standing area is not permitted for children under 12.',
      'Each QR code is valid for one (1) single entry.',
      'Professional cameras, drones, weapons, and outside food are strictly prohibited.'
    ],
    artists: [
      {
        name: 'HIEUTHUHAI',
        role: 'Rap / Performer',
        tag: 'CAPTAIN',
        avatar: '/images/storefront/artist-hieuthuhai.jpg'
      },
      {
        name: 'Anh Tú Atus',
        role: 'Vocal / Performance',
        tag: 'HEADLINER',
        avatar: '/images/storefront/artist-atus.jpg'
      },
      {
        name: 'Quang Hùng MasterD',
        role: 'Vocal / Producer',
        tag: 'HITMAKER',
        avatar: '/images/storefront/artist-quanghung.jpg'
      },
      {
        name: 'Rhyder',
        role: 'Vocals / Rock / Rap',
        tag: 'ROCKSTAR',
        avatar: '/images/storefront/artist-rhyder.jpg'
      },
      {
        name: 'Negav',
        role: 'Rap / Performer',
        tag: 'TRENDSETTER',
        avatar: '/images/storefront/artist-negav.jpg'
      },
      {
        name: 'Pháp Kiều',
        role: 'Rap / Flow Master',
        tag: 'ICON',
        avatar: '/images/storefront/artist-phapkieu.jpg'
      }
    ],
    tiers: [
      {
        id: 'c0000000-0000-0000-0000-000000000001',
        tierKey: 'vip',
        tierName: 'VIP Zone A',
        price: 120000,
        totalQuantity: 100,
        availableQuantity: 47,
        maxPerOrder: 4,
        seatZone: 'VIP Zone A - Direct Stage Center',
        gateEntrance: 'Gate 1 (VIP Priority)',
        perks: [
          'Direct front stage seating with optimal sightlines',
          'Dedicated VIP entrance, priority check-in from 16:30',
          'Official commemorative cheer banner & glowstick package'
        ]
      },
      {
        id: 'c0000000-0000-0000-0000-000000000002',
        tierKey: 'ga',
        tierName: 'GA Standing',
        price: 120000,
        totalQuantity: 500,
        availableQuantity: 312,
        maxPerOrder: 6,
        seatZone: 'GA Center Pitch Fanzone',
        gateEntrance: 'Gates 2 & 3',
        perks: [
          'High-energy center pitch fanzone with immersive sound',
          'Commemorative light-up wristband'
        ]
      }
    ]
  },
  {
    id: 'mixtape-hanoi-2026',
    title: 'SpaceSpeakers - Mixtape Hanoi 2026',
    tourName: 'SPACESPEAKERS LIVE TOUR 2026',
    genre: 'rap',
    cityKey: 'hanoi',
    subtitle: 'The premier rap & hip-hop festival from SpaceSpeakers featuring top producers, rappers, and an international concert audio system.',
    organizerId: 'e0000000-0000-0000-0000-000000000001',
    organizerName: 'SpaceSpeakers Group',
    organizerBadge: 'Official Tour',
    dateDisplay: 'Upcoming',
    timeDisplay: '19:30 - 23:00',
    venueName: 'Trung tâm Hội nghị Quốc gia',
    venueAddress: 'Hà Nội',
    gateOpenTime: '16:00',
    minPrice: 800000,
    maxPrice: 3500000,
    isFeatured: true,
    tagBadge: 'Trending',
    bannerImage: '/images/storefront/hero-discovery.jpg',
    posterImage: '/images/storefront/hero-discovery.jpg',
    stageLayoutImage: '/images/storefront/atsh-stage.jpg',
    description: 'Mixtape Hanoi 2026 is the year-defining concert from SpaceSpeakers, featuring a full live band and 3D visual spectacle.',
    admissionPolicy: ['No outside alcoholic beverages permitted', 'Children under 12 must be accompanied by an adult'],
    tiers: [
      {
        id: 'c0000000-0000-0000-0000-000000000003',
        tierKey: 'vip',
        tierName: 'VIP Lounge A',
        price: 3500000,
        totalQuantity: 80,
        availableQuantity: 30,
        maxPerOrder: 4,
        seatZone: 'Stage-Front VIP Lounge',
        gateEntrance: 'Gate VIP',
        perks: ['Dedicated VIP entrance', 'Official SpaceSpeakers commemorative gift pack']
      },
      {
        id: 'c0000000-0000-0000-0000-000000000004',
        tierKey: 'ga',
        tierName: 'GA Floor Zone',
        price: 800000,
        totalQuantity: 400,
        availableQuantity: 250,
        maxPerOrder: 6,
        seatZone: 'Free Movement Pitch Fanzone',
        gateEntrance: 'Gates 2 & 3',
        perks: ['LED wristband', 'Free access throughout the fanzone']
      }
    ]
  },
  {
    id: 'westlife-vn-2026',
    title: 'Live Nation VN - Westlife Vietnam Tour 2026',
    tourName: 'THE WILD DREAMS TOUR 2026',
    genre: 'pop',
    cityKey: 'hcm',
    subtitle: 'Legendary world tour from the global pop boyband Westlife performing live in Vietnam.',
    organizerId: 'e0000000-0000-0000-0000-000000000001',
    organizerName: 'Live Nation Vietnam',
    organizerBadge: 'Exclusive World Tour',
    dateDisplay: 'Upcoming',
    timeDisplay: '20:00 - 22:30',
    venueName: 'Sân vận động Thống Nhất',
    venueAddress: 'TP. Hồ Chí Minh',
    gateOpenTime: '17:00',
    minPrice: 1500000,
    maxPrice: 5000000,
    isFeatured: true,
    tagBadge: 'International',
    bannerImage: '/images/storefront/concert-lights.jpg',
    posterImage: '/images/storefront/concert-lights.jpg',
    stageLayoutImage: '/images/storefront/gallery-finale.jpg',
    description: 'Experience timeless hits My Love, I Lay My Love on You, and Fool Again performed live by Westlife.',
    admissionPolicy: ['No professional cameras allowed', 'Digital tickets scanned via QR code at entrance'],
    tiers: [
      {
        id: 'c0000000-0000-0000-0000-000000000005',
        tierKey: 'vip',
        tierName: 'VIP Platinum',
        price: 5000000,
        totalQuantity: 60,
        availableQuantity: 18,
        maxPerOrder: 2,
        seatZone: 'VIP Platinum Direct Front Seating',
        gateEntrance: 'Gate VIP',
        perks: ['Premium cushioned seating', 'World Tour souvenir package']
      },
      {
        id: 'c0000000-0000-0000-0000-000000000006',
        tierKey: 'ga',
        tierName: 'GA Standing',
        price: 1500000,
        totalQuantity: 300,
        availableQuantity: 189,
        maxPerOrder: 6,
        seatZone: 'Center Pitch Fanzone',
        gateEntrance: 'Gates 1 & 2',
        perks: ['LED wristband', 'Immersive concert audio experience']
      }
    ]
  }
];

export const UPCOMING_CONCERTS: UpcomingConcertItem[] = [
  {
    id: 'atsh-hcm-2026',
    title: 'ANH TRAI SAY HI - LIVE CONCERT 2026',
    dateText: 'NEXT SATURDAY • 19:00',
    relativeTime: 'Starts in 7 days',
    venueText: 'My Dinh National Stadium, Hanoi',
    priceText: '60,000 ₫',
    badgeText: 'Low Stock',
    badgeType: 'warning',
    image: '/images/storefront/atsh-poster.jpg',
    eventId: 'atsh-2026'
  },
  {
    id: 'mixtape-hanoi-live',
    title: 'SPACESPEAKERS - MIXTAPE HANOI 2026',
    dateText: '12/09/2026 • 19:30',
    relativeTime: 'Gates open at 16:00',
    venueText: 'My Dinh National Stadium, Hanoi',
    priceText: '800,000 ₫',
    badgeText: 'Trending',
    badgeType: 'info',
    image: '/images/storefront/hero-discovery.jpg',
    eventId: 'mixtape-hanoi-2026'
  },
  {
    id: 'westlife-tour-hcm',
    title: 'WESTLIFE - THE WILD DREAMS TOUR 2026',
    dateText: '25/10/2026 • 20:00',
    relativeTime: 'Official On-Sale',
    venueText: 'Thong Nhat Stadium, Ho Chi Minh City',
    priceText: '1,500,000 ₫',
    badgeText: 'World Tour',
    badgeType: 'error',
    image: '/images/storefront/concert-lights.jpg',
    eventId: 'westlife-vn-2026'
  }
];

export interface LiveOrganizerCatalogEvent {
  externalEventId: string;
  name?: string;
  artist?: string;
  category?: string;
  city?: string;
  venue?: string;
  description?: string;
  eventStartAt?: string;
  eventEndAt?: string;
  resaleDeadline?: string;
  tiers?: Array<{
    tierName: string;
    price: number;
    description?: string;
  }>;
}

const VN_TIME_ZONE = 'Asia/Ho_Chi_Minh';

export const formatStorefrontDateDisplay = (iso?: string): string | null => {
  if (!iso) return null;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  return new Intl.DateTimeFormat('en-US', {
    timeZone: VN_TIME_ZONE,
    weekday: 'long',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  }).format(date);
};

export const formatStorefrontTimeRange = (startIso?: string, endIso?: string): string | null => {
  if (!startIso) return null;
  const start = new Date(startIso);
  if (Number.isNaN(start.getTime())) return null;
  const fmt = new Intl.DateTimeFormat('en-GB', {
    timeZone: VN_TIME_ZONE,
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
  const startStr = fmt.format(start);
  if (endIso) {
    const end = new Date(endIso);
    if (!Number.isNaN(end.getTime())) {
      return `${startStr} - ${fmt.format(end)}`;
    }
  }
  return startStr;
};

export const formatStorefrontShortDateTime = (iso?: string): string | null => {
  if (!iso) return null;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  const datePart = new Intl.DateTimeFormat('en-GB', {
    timeZone: VN_TIME_ZONE,
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).format(date);
  const timePart = new Intl.DateTimeFormat('en-GB', {
    timeZone: VN_TIME_ZONE,
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(date);
  return `${datePart} • ${timePart}`;
};

export const formatRelativeEventTime = (iso?: string, nowMs: number = Date.now()): string => {
  if (!iso) return 'Official On-Sale';
  const startMs = new Date(iso).getTime();
  if (Number.isNaN(startMs)) return 'Official On-Sale';
  const diffMs = startMs - nowMs;
  if (diffMs <= 0) return 'Live Now';
  const hours = Math.floor(diffMs / (1000 * 60 * 60));
  if (hours < 24) {
    return hours <= 1 ? 'Starts in < 1 hour' : `Starts in ${hours} hours`;
  }
  const days = Math.ceil(diffMs / (1000 * 60 * 60 * 24));
  return days === 1 ? 'Starts tomorrow' : `Starts in ${days} days`;
};

const inferCityKey = (city?: string, fallback?: 'hcm' | 'hanoi' | 'danang'): 'hcm' | 'hanoi' | 'danang' | undefined => {
  if (!city) return fallback;
  const normalized = city
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd');
  if (normalized.includes('ha noi') || normalized.includes('hanoi')) return 'hanoi';
  if (normalized.includes('da nang') || normalized.includes('danang')) return 'danang';
  if (normalized.includes('ho chi minh') || normalized.includes('hcm') || normalized.includes('sai gon')) return 'hcm';
  return fallback;
};

export const mergeOrganizerCatalogEvent = (
  base: StorefrontEvent,
  remote?: LiveOrganizerCatalogEvent
): StorefrontEvent => {
  if (!remote) return base;

  const livePrices = (remote.tiers ?? [])
    .map((t) => Number(t.price))
    .filter((p) => Number.isFinite(p) && p > 0);

  const minPrice = livePrices.length > 0 ? Math.min(...livePrices) : base.minPrice;
  const maxPrice = livePrices.length > 0 ? Math.max(...livePrices) : base.maxPrice;

  const updatedTiers = base.tiers.map((tier) => {
    const matched = remote.tiers?.find(
      (rt) => rt.tierName.trim().toLowerCase() === tier.tierName.trim().toLowerCase()
    );
    return matched && Number.isFinite(Number(matched.price))
      ? { ...tier, price: Number(matched.price) }
      : tier;
  });

  const dateDisplay = formatStorefrontDateDisplay(remote.eventStartAt) ?? base.dateDisplay;
  const timeDisplay = formatStorefrontTimeRange(remote.eventStartAt, remote.eventEndAt) ?? base.timeDisplay;

  return {
    ...base,
    title: remote.name?.trim() || base.title,
    venueName: remote.venue?.trim() || base.venueName,
    venueAddress: remote.city?.trim() || base.venueAddress,
    cityKey: inferCityKey(remote.city, base.cityKey),
    eventStartAt: remote.eventStartAt || base.eventStartAt,
    eventEndAt: remote.eventEndAt || base.eventEndAt,
    dateDisplay,
    timeDisplay,
    minPrice,
    maxPrice,
    tiers: updatedTiers,
  };
};

const applyMediaOverrides = (event: StorefrontEvent): StorefrontEvent => {
  if (typeof window === 'undefined') return event;
  try {
    const saved = localStorage.getItem(`event_media_${event.id}`);
    if (saved) {
      const parsed = JSON.parse(saved);
      return {
        ...event,
        posterImage: parsed.posterUrl || event.posterImage,
        bannerImage: parsed.bannerUrl || event.bannerImage,
        stageLayoutImage: parsed.stageLayoutUrl || event.stageLayoutImage,
      };
    }
  } catch {}
  return event;
};

export const getStorefrontEvents = (): StorefrontEvent[] => {
  if (typeof window !== 'undefined') {
    return STOREFRONT_EVENTS.map(applyMediaOverrides);
  }
  return STOREFRONT_EVENTS;
};

export const getStorefrontEventById = (eventId?: string): StorefrontEvent => {
  if (!eventId) return applyMediaOverrides(STOREFRONT_EVENTS[0]);
  const found = STOREFRONT_EVENTS.find((e) => e.id === eventId);
  return applyMediaOverrides(found || STOREFRONT_EVENTS[0]);
};

export const getStorefrontTier = (
  eventId: string,
  tierId: string
): StorefrontTier | undefined => {
  const event = getStorefrontEventById(eventId);
  return event.tiers.find((t) => t.id === tierId);
};
