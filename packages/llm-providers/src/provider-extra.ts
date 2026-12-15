import type { Keystore } from './keystore.js';

const cipherField = 'headersEncrypted';

export function publicProviderExtra(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const {
    headers: _headers,
    [cipherField]: _encrypted,
    ...publicFields
  } = value as Record<string, unknown>;
  return publicFields;
}

export function sealProviderExtra(
  store: Keystore,
  extra: Record<string, unknown>,
): Record<string, unknown> {
  const publicFields = publicProviderExtra(extra) ?? {};
  if (extra['headers'] !== undefined) {
    publicFields[cipherField] = store.encrypt(JSON.stringify(extra['headers'])).toString('base64');
  }
  return publicFields;
}

export function openProviderExtra(
  store: Keystore,
  extra: Record<string, unknown>,
): Record<string, unknown> {
  const encrypted = extra[cipherField];
  if (typeof encrypted !== 'string') return extra;
  return {
    ...publicProviderExtra(extra),
    headers: JSON.parse(store.decrypt(Buffer.from(encrypted, 'base64'))) as unknown,
  };
}
