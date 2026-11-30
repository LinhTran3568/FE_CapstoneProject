type RouterLocationLike = {
  pathname?: unknown;
  search?: unknown;
  hash?: unknown;
};

const isSafeInternalPath = (value: unknown): value is string =>
  typeof value === 'string' && value.startsWith('/') && !value.startsWith('//');

const locationToPath = (value: unknown): string | null => {
  if (isSafeInternalPath(value)) return value;
  if (!value || typeof value !== 'object') return null;

  const location = value as RouterLocationLike;
  if (!isSafeInternalPath(location.pathname)) return null;

  const search = typeof location.search === 'string' ? location.search : '';
  const hash = typeof location.hash === 'string' ? location.hash : '';
  return `${location.pathname}${search}${hash}`;
};

/**
 * Resolves a post-login destination while rejecting external/protocol-relative URLs.
 * React Router state is preferred, with `returnUrl` kept for older links.
 */
export const resolveAuthReturnPath = (state: unknown, queryString: string): string | null => {
  const stateFrom =
    state && typeof state === 'object' && 'from' in state
      ? (state as { from?: unknown }).from
      : null;

  const statePath = locationToPath(stateFrom);
  if (statePath) return statePath;

  const queryPath = new URLSearchParams(queryString).get('returnUrl');
  return isSafeInternalPath(queryPath) ? queryPath : null;
};
