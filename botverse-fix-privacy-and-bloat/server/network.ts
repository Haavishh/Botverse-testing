export const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '::1', '[::1]']);

const VALID_BIND_HOST_RE = /^(localhost|::1|\[::1\]|0\.0\.0\.0|(?:\d{1,3}\.){3}\d{1,3})$/i;

function isValidIpv4(host: string): boolean {
  const parts = host.split('.');
  if (parts.length !== 4) return false;
  return parts.every((part) => {
    if (!/^\d{1,3}$/.test(part)) return false;
    const n = Number(part);
    return n >= 0 && n <= 255;
  });
}

export function resolveBindHost(rawHost: string | undefined): string {
  const trimmed = (rawHost || '').trim();
  if (!trimmed || !VALID_BIND_HOST_RE.test(trimmed)) {
    return '127.0.0.1';
  }
  if (/^\d/.test(trimmed) && !isValidIpv4(trimmed)) {
    return '127.0.0.1';
  }
  return trimmed;
}

export function isLoopbackBindHost(host: string): boolean {
  return LOOPBACK_HOSTS.has(host.trim().toLowerCase());
}

export function isAllowedLoopbackHostHeader(hostHeader: string | undefined): boolean {
  if (!hostHeader) return false;
  const raw = hostHeader.trim().toLowerCase();
  if (!raw) return false;
  if (raw.startsWith('[')) {
    const endIdx = raw.indexOf(']');
    if (endIdx === -1) return false;
    return LOOPBACK_HOSTS.has(raw.slice(0, endIdx + 1));
  }
  const hostname = raw.split(':')[0];
  return LOOPBACK_HOSTS.has(hostname);
}
