// Version 1 stores National Dex numbers 1–1025 in ascending bit order.
const MAX_ID = 1025;
const BYTE_COUNT = Math.ceil(MAX_ID / 8);
const PREFIX = 'dex1-';
export const PROFILE_HASH = '#profile=';

// Fletcher checksum catches copying mistakes without needing a server.
function checksum(bytes) {
  let sum = 0;
  let total = 0;
  for (const byte of bytes) {
    sum = (sum + byte) % 255;
    total = (total + sum) % 255;
  }
  return [sum, total];
}

export function encodeProfile(owned) {
  const bytes = new Uint8Array(BYTE_COUNT);
  for (let i = 0; i < MAX_ID; i++) {
    if (owned.has(i + 1)) bytes[i >> 3] |= 1 << (i % 8);
  }
  const data = btoa(String.fromCharCode(...bytes, ...checksum(bytes)));
  return PREFIX + data.replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
}

export function decodeProfile(code) {
  if (!code.startsWith(PREFIX) || !/^[A-Za-z0-9_-]{175}$/.test(code.slice(PREFIX.length))) {
    return null;
  }
  const data = atob(code.slice(PREFIX.length).replaceAll('-', '+').replaceAll('_', '/'));
  const owned = new Set();
  for (let i = 0; i < MAX_ID; i++) {
    if (data.charCodeAt(i >> 3) & (1 << (i % 8))) owned.add(i + 1);
  }
  // Re-encoding verifies the checksum, unused bits and canonical spelling.
  return encodeProfile(owned) === code ? owned : null;
}
