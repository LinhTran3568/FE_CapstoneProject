import { SupportRequestStatus, type SupportRequestSummaryDto } from '@ticketshield/types';

export const MAX_SUPPORT_IMAGES = 4;
export const IMAGE_ONLY_PLACEHOLDER = '[Image attachment]';

export function parseAttachmentUrls(raw?: string | null): string[] {
  if (!raw) return [];
  const trimmed = raw.trim();
  if (!trimmed) return [];
  if (trimmed.startsWith('[')) {
    try {
      const parsed = JSON.parse(trimmed);
      if (Array.isArray(parsed)) {
        return parsed.filter((x): x is string => typeof x === 'string' && x.trim().length > 0);
      }
    } catch {
      return [trimmed];
    }
  }
  return [trimmed];
}

export function serializeAttachmentUrls(urls: string[]): string | null {
  const clean = urls.map((u) => u.trim()).filter(Boolean).slice(0, MAX_SUPPORT_IMAGES);
  if (clean.length === 0) return null;
  if (clean.length === 1) return clean[0];
  return JSON.stringify(clean);
}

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
    const hasStaffActivity =
      Boolean(item.assignedStaffId) ||
      item.status === SupportRequestStatus.InProgress ||
      item.status === SupportRequestStatus.WaitingForUser ||
      item.status === SupportRequestStatus.Resolved;
    if (!hasStaffActivity) return false;
    const seenAt = seen[item.id];
    if (!seenAt) return true;
    return new Date(item.updatedAt).getTime() > new Date(seenAt).getTime();
  });
}
