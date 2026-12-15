import type { ProviderFrame } from './types.js';

export function providerError(
  error: unknown,
  signal?: AbortSignal,
): Extract<ProviderFrame, { type: 'error' }> {
  if (signal?.aborted) return { type: 'error', reason: 'aborted' };
  const status =
    typeof error === 'object' && error !== null && 'status' in error ? error.status : undefined;
  const reason =
    status === 401 || status === 403
      ? 'auth'
      : status === 429
        ? 'rate-limit'
        : status === 408
          ? 'timeout'
          : typeof status === 'number' && status >= 500
            ? 'unavailable'
            : 'generic';
  return {
    type: 'error',
    reason,
    message:
      typeof status === 'number' ? `Provider returned HTTP ${status}` : 'Provider request failed',
  };
}
