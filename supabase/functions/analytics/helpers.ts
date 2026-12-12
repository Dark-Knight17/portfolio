// Pure helper utilities for the portfolio analytics Edge Function.
// Kept runtime-agnostic (Web Crypto + standard APIs) so it runs in both Deno and Node tests.

export const DEFAULT_ALLOWED_ORIGINS = [
  'https://dark-knight17.github.io',
  'http://localhost:5500',
  'http://127.0.0.1:5500',
  'http://localhost:8000',
  'http://127.0.0.1:8000',
  'http://localhost:3000',
  'http://127.0.0.1:3000',
];

const IPV4_PATTERN =
  /^(?:(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\.){3}(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)$/;

const IPV6_PATTERN =
  /^(?:[0-9a-fA-F]{1,4}:){7}[0-9a-fA-F]{1,4}$|^::(?:[0-9a-fA-F]{1,4}:){0,6}[0-9a-fA-F]{1,4}$|^(?:[0-9a-fA-F]{1,4}:){1,7}:$|^(?:[0-9a-fA-F]{1,4}:){1,6}:[0-9a-fA-F]{1,4}$|^(?:[0-9a-fA-F]{1,4}:){1,5}(?::[0-9a-fA-F]{1,4}){1,2}$|^(?:[0-9a-fA-F]{1,4}:){1,4}(?::[0-9a-fA-F]{1,4}){1,3}$|^(?:[0-9a-fA-F]{1,4}:){1,3}(?::[0-9a-fA-F]{1,4}){1,4}$|^(?:[0-9a-fA-F]{1,4}:){1,2}(?::[0-9a-fA-F]{1,4}){1,5}$|^[0-9a-fA-F]{1,4}:(?::[0-9a-fA-F]{1,4}){1,6}$|^::$/;

export function isValidIp(value: string): boolean {
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > 45) return false;
  if (IPV4_PATTERN.test(trimmed)) return true;
  if (IPV6_PATTERN.test(trimmed)) return true;
  // Handle IPv4-mapped IPv6 like ::ffff:192.0.2.1
  if (trimmed.toLowerCase().startsWith('::ffff:')) {
    return IPV4_PATTERN.test(trimmed.slice(7));
  }
  return false;
}

export function normalizeIp(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.toLowerCase().startsWith('::ffff:')) {
    const v4 = trimmed.slice(7);
    if (IPV4_PATTERN.test(v4)) return v4;
  }
  return trimmed.toLowerCase();
}

export function extractClientIp(headers: Headers): string | null {
  const directCandidates = [
    headers.get('cf-connecting-ip'),
    headers.get('x-real-ip'),
    headers.get('fly-client-ip'),
  ];

  for (const candidate of directCandidates) {
    if (candidate && isValidIp(candidate)) {
      return normalizeIp(candidate);
    }
  }

  const forwarded = headers.get('x-forwarded-for');
  if (forwarded) {
    for (const part of forwarded.split(',')) {
      const cleaned = part.trim();
      if (isValidIp(cleaned)) {
        return normalizeIp(cleaned);
      }
    }
  }

  return null;
}

export function sanitizePath(raw: unknown): string {
  if (typeof raw !== 'string') return '/';
  const trimmed = raw.trim();
  if (!trimmed) return '/';
  // Keep only pathname-safe characters and clamp length
  const stripped = trimmed.split('?')[0].split('#')[0].replace(/[^\w\-./~]/g, '');
  if (!stripped.startsWith('/')) return '/';
  return stripped.slice(0, 120) || '/';
}

const VISITOR_ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

// Anonymous random visitor ID generated in the browser. Only a well-formed UUID is accepted.
export function sanitizeVisitorId(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const normalized = raw.trim().toLowerCase();
  return VISITOR_ID_PATTERN.test(normalized) ? normalized : null;
}

export function parseAllowedOrigins(envValue?: string | null): string[] {
  if (!envValue || !envValue.trim()) {
    return DEFAULT_ALLOWED_ORIGINS;
  }
  return envValue
    .split(',')
    .map((origin) => origin.trim().replace(/\/+$/, ''))
    .filter((origin) => origin.length > 0 && origin !== '*');
}

export function resolveCorsOrigin(
  requestOrigin: string | null,
  allowedOrigins: string[],
): string | null {
  if (!requestOrigin) return null;
  const normalized = requestOrigin.trim().replace(/\/+$/, '');
  return allowedOrigins.includes(normalized) ? normalized : null;
}

export function buildSecurityHeaders(corsOrigin: string | null): Record<string, string> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'no-referrer',
    Vary: 'Origin',
  };

  if (corsOrigin) {
    headers['Access-Control-Allow-Origin'] = corsOrigin;
    headers['Access-Control-Allow-Methods'] = 'GET, POST, OPTIONS';
    headers['Access-Control-Allow-Headers'] = 'Content-Type, X-Admin-Passcode, Authorization';
    headers['Access-Control-Max-Age'] = '86400';
  }

  return headers;
}

export function extractSubPath(pathname: string): string {
  // Supabase routes functions at /functions/v1/analytics/<subpath> or /analytics/<subpath>
  const normalized = pathname.replace(/\/+$/, '') || '/';
  const match = normalized.match(/(?:^|\/)analytics(\/.*)?$/);
  if (!match) return normalized;
  return match[1] || '/';
}

export async function timingSafeEqualStrings(a: string, b: string): Promise<boolean> {
  const encoder = new TextEncoder();
  const [hashA, hashB] = await Promise.all([
    crypto.subtle.digest('SHA-256', encoder.encode(a)),
    crypto.subtle.digest('SHA-256', encoder.encode(b)),
  ]);
  const bytesA = new Uint8Array(hashA);
  const bytesB = new Uint8Array(hashB);

  let diff = bytesA.length ^ bytesB.length;
  for (let i = 0; i < bytesA.length; i++) {
    diff |= bytesA[i] ^ bytesB[i];
  }
  return diff === 0;
}

export interface AdminQueryParams {
  view: 'unique' | 'log';
  page: number;
  pageSize: number;
  search: string;
}

export function parseAdminQueryParams(url: URL): AdminQueryParams {
  const rawView = url.searchParams.get('view');
  const view: 'unique' | 'log' = rawView === 'log' ? 'log' : 'unique';

  const rawPage = Number.parseInt(url.searchParams.get('page') ?? '1', 10);
  const page = Number.isFinite(rawPage) && rawPage >= 1 ? Math.min(rawPage, 10000) : 1;

  const rawPageSize = Number.parseInt(url.searchParams.get('pageSize') ?? '25', 10);
  const pageSize =
    Number.isFinite(rawPageSize) && rawPageSize >= 1 ? Math.min(rawPageSize, 100) : 25;

  const rawSearch = (url.searchParams.get('search') ?? '').trim();
  // IP characters plus '-' so visitor IDs (UUIDs) can be searched too
  const search = rawSearch.replace(/[^0-9a-fA-F:.\-]/g, '').slice(0, 45);

  return { view, page, pageSize, search };
}

export class FailureRateLimiter {
  private readonly records = new Map<string, { count: number; resetAt: number }>();
  private readonly maxFailures: number;
  private readonly windowMs: number;

  constructor(maxFailures = 8, windowMs = 15 * 60 * 1000) {
    this.maxFailures = maxFailures;
    this.windowMs = windowMs;
  }

  check(key: string, now = Date.now()): { blocked: boolean; retryAfterSeconds: number } {
    const record = this.records.get(key);
    if (!record) return { blocked: false, retryAfterSeconds: 0 };
    if (now >= record.resetAt) {
      this.records.delete(key);
      return { blocked: false, retryAfterSeconds: 0 };
    }
    if (record.count >= this.maxFailures) {
      return {
        blocked: true,
        retryAfterSeconds: Math.max(1, Math.ceil((record.resetAt - now) / 1000)),
      };
    }
    return { blocked: false, retryAfterSeconds: 0 };
  }

  recordFailure(key: string, now = Date.now()): void {
    const existing = this.records.get(key);
    if (!existing || now >= existing.resetAt) {
      this.records.set(key, { count: 1, resetAt: now + this.windowMs });
      return;
    }
    existing.count += 1;
  }

  reset(key: string): void {
    this.records.delete(key);
  }
}
