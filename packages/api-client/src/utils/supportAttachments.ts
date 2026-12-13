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
