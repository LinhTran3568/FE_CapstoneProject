import { SupportRequestStatus, type SupportRequestSummaryDto } from '@ticketshield/types';

export { MAX_SUPPORT_IMAGES, IMAGE_ONLY_PLACEHOLDER, parseAttachmentUrls, serializeAttachmentUrls } from '@ticketshield/api-client';

export function extractClipboardImages(e: React.ClipboardEvent): File[] {
  const items = e.clipboardData?.items;
  if (!items) return [];
  const files: File[] = [];
  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    if (item.kind === 'file' && item.type.startsWith('image/')) {
      const file = item.getAsFile();
      if (file) files.push(file);
    }
  }
  return files;
}

// ── Unread support notification tracking (localStorage + custom event) ──

const SEEN_STORAGE_KEY = 'ticketshield_support_seen_map_v1';
export const SUPPORT_SEEN_EVENT = 'ticketshield:support-seen';

function readSeenMap(): Record<string, string> {
  try {
    const raw = localStorage.getItem(SEEN_STORAGE_KEY);
    return raw ? (JSON.parse(raw) as Record<string, string>) : {};
  } catch {
    return {};
  }
}

export function markSupportRequestSeen(requestId: string, updatedAt: string): void {
  try {
    const map = readSeenMap();
    map[requestId] = updatedAt;
    localStorage.setItem(SEEN_STORAGE_KEY, JSON.stringify(map));
    window.dispatchEvent(new CustomEvent(SUPPORT_SEEN_EVENT));
  } catch {
    // Ignore storage quota errors
  }
}

export function getUnreadSupportRequests(items: SupportRequestSummaryDto[]): SupportRequestSummaryDto[] {
  const seen = readSeenMap();
  return items.filter((item) => {
    if (item.status === SupportRequestStatus.Closed) return false;
    const publicStaffActivityAt = item.lastPublicStaffActivityAt;
    if (!publicStaffActivityAt) return false;
    const seenAt = seen[item.id];
    if (!seenAt) return true;
    return new Date(publicStaffActivityAt).getTime() > new Date(seenAt).getTime();
  });
}
