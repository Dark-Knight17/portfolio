import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.4';
import {
  buildSecurityHeaders,
  extractClientIp,
  extractSubPath,
  FailureRateLimiter,
  parseAdminQueryParams,
  parseAllowedOrigins,
  resolveCorsOrigin,
  sanitizePath,
  sanitizeVisitorId,
  timingSafeEqualStrings,
} from './helpers.ts';

const authLimiter = new FailureRateLimiter(8, 15 * 60 * 1000);

function jsonResponse(
  body: unknown,
  status: number,
  corsOrigin: string | null,
  extraHeaders?: Record<string, string>,
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...buildSecurityHeaders(corsOrigin),
      ...(extraHeaders ?? {}),
    },
  });
}

function errorResponse(
  status: number,
  code: string,
  message: string,
  corsOrigin: string | null,
  extraHeaders?: Record<string, string>,
): Response {
  return jsonResponse({ error: { code, message } }, status, corsOrigin, extraHeaders);
}

function createServiceClient() {
  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!supabaseUrl || !serviceRoleKey) {
    throw new Error('Missing Supabase runtime configuration');
  }
  return createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

function getDedupeWindowMinutes(): number {
  const raw = Number.parseInt(Deno.env.get('DEDUPE_WINDOW_MINUTES') ?? '15', 10);
  if (!Number.isFinite(raw) || raw < 0) return 15;
  return Math.min(raw, 1440);
}

function extractAdminPasscode(req: Request): string {
  const headerPasscode = req.headers.get('x-admin-passcode');
  if (headerPasscode) return headerPasscode;
  const authHeader = req.headers.get('authorization');
  if (authHeader && authHeader.startsWith('Bearer ')) {
    return authHeader.slice(7).trim();
  }
  return '';
}

Deno.serve(async (req: Request): Promise<Response> => {
  const allowedOrigins = parseAllowedOrigins(Deno.env.get('ALLOWED_ORIGINS'));
  const requestOrigin = req.headers.get('origin');
  const corsOrigin = resolveCorsOrigin(requestOrigin, allowedOrigins);

  if (req.method === 'OPTIONS') {
    if (requestOrigin && !corsOrigin) {
      return errorResponse(403, 'ORIGIN_NOT_ALLOWED', 'Origin is not permitted', null);
    }
    return new Response(null, {
      status: 204,
      headers: buildSecurityHeaders(corsOrigin),
    });
  }

  if (requestOrigin && !corsOrigin) {
    return errorResponse(403, 'ORIGIN_NOT_ALLOWED', 'Origin is not permitted', null);
  }

  const url = new URL(req.url);
  const subPath = extractSubPath(url.pathname);

  try {
    const supabase = createServiceClient();

    // POST /visit — record an anonymous visit (random browser ID, falling back to IP) and return public counts only
    if (req.method === 'POST' && subPath === '/visit') {
      const clientIp = extractClientIp(req.headers);
      if (!clientIp) {
        return errorResponse(400, 'IP_UNAVAILABLE', 'Unable to determine visitor IP', corsOrigin);
      }

      let path = '/';
      let visitorId: string | null = null;
      try {
        const contentLength = Number(req.headers.get('content-length') ?? '0');
        if (contentLength > 0 && contentLength <= 2048) {
          const payload = await req.json();
          if (payload && typeof payload === 'object') {
            const body = payload as Record<string, unknown>;
            path = sanitizePath(body.path);
            visitorId = sanitizeVisitorId(body.visitorId);
          }
        }
      } catch {
        // Ignore malformed optional body and fall back to '/'
      }

      const { data, error } = await supabase.rpc('record_portfolio_visit', {
        p_ip: clientIp,
        p_path: path,
        p_dedupe_minutes: getDedupeWindowMinutes(),
        p_visitor_id: visitorId,
      });

      if (error || !Array.isArray(data) || data.length === 0) {
        console.error('record_portfolio_visit failed:', error?.message ?? 'empty result');
        return errorResponse(500, 'INTERNAL_ERROR', 'Unable to record visit', corsOrigin);
      }

      const row = data[0];
      return jsonResponse(
        {
          uniqueVisitors: Number(row.unique_visitors ?? 0),
          totalVisits: Number(row.total_visits ?? 0),
          counted: Boolean(row.counted),
        },
        200,
        corsOrigin,
      );
    }

    // GET /stats — public aggregate counts only (never returns IPs)
    if (req.method === 'GET' && subPath === '/stats') {
      const { data, error } = await supabase.rpc('get_portfolio_stats');
      if (error || !Array.isArray(data) || data.length === 0) {
        console.error('get_portfolio_stats failed:', error?.message ?? 'empty result');
        return errorResponse(500, 'INTERNAL_ERROR', 'Unable to load stats', corsOrigin);
      }

      const row = data[0];
      return jsonResponse(
        {
          uniqueVisitors: Number(row.unique_visitors ?? 0),
          totalVisits: Number(row.total_visits ?? 0),
        },
        200,
        corsOrigin,
      );
    }

    // GET /admin/visits — private admin-only visitor analytics with pagination & IP / visitor ID search
    if (req.method === 'GET' && subPath === '/admin/visits') {
      const configuredPasscode = Deno.env.get('ADMIN_PASSCODE');
      if (!configuredPasscode || configuredPasscode.length < 8) {
        return errorResponse(
          503,
          'ADMIN_NOT_CONFIGURED',
          'Admin passcode is not configured on the server',
          corsOrigin,
        );
      }

      const clientKey = extractClientIp(req.headers) ?? 'unknown';
      const limitStatus = authLimiter.check(clientKey);
      if (limitStatus.blocked) {
        return errorResponse(
          429,
          'RATE_LIMITED',
          'Too many failed passcode attempts. Please try again later.',
          corsOrigin,
          { 'Retry-After': String(limitStatus.retryAfterSeconds) },
        );
      }

      const providedPasscode = extractAdminPasscode(req);
      const isValid =
        providedPasscode.length > 0 &&
        (await timingSafeEqualStrings(providedPasscode, configuredPasscode));

      if (!isValid) {
        authLimiter.recordFailure(clientKey);
        return errorResponse(401, 'UNAUTHORIZED', 'Invalid admin passcode', corsOrigin);
      }

      authLimiter.reset(clientKey);

      const { view, page, pageSize, search } = parseAdminQueryParams(url);
      const offset = (page - 1) * pageSize;

      const statsResult = await supabase.rpc('get_portfolio_stats');
      if (statsResult.error || !Array.isArray(statsResult.data) || statsResult.data.length === 0) {
        console.error('admin stats query failed:', statsResult.error?.message ?? 'empty result');
        return errorResponse(500, 'INTERNAL_ERROR', 'Unable to load analytics summary', corsOrigin);
      }

      const statsRow = statsResult.data[0];
      const summary = {
        uniqueVisitors: Number(statsRow.unique_visitors ?? 0),
        totalVisits: Number(statsRow.total_visits ?? 0),
        visitsToday: Number(statsRow.visits_today ?? 0),
        visitsLast7Days: Number(statsRow.visits_last_7d ?? 0),
      };

      if (view === 'log') {
        const logResult = await supabase.rpc('get_recent_visits', {
          p_limit: pageSize,
          p_offset: offset,
          p_search: search || null,
        });

        if (logResult.error) {
          console.error('get_recent_visits failed:', logResult.error.message);
          return errorResponse(500, 'INTERNAL_ERROR', 'Unable to load visit log', corsOrigin);
        }

        const rows = Array.isArray(logResult.data) ? logResult.data : [];
        const totalItems = rows.length > 0 ? Number(rows[0].total_matching ?? 0) : 0;
        const totalPages = Math.max(1, Math.ceil(totalItems / pageSize));

        return jsonResponse(
          {
            view: 'log',
            summary,
            items: rows.map((row) => ({
              id: Number(row.id),
              ipAddress: String(row.ip_address),
              pagePath: String(row.page_path),
              visitedAt: String(row.visited_at),
              visitorId: row.visitor_id ? String(row.visitor_id) : null,
            })),
            pagination: { page, pageSize, totalItems, totalPages },
          },
          200,
          corsOrigin,
        );
      }

      const uniqueResult = await supabase.rpc('get_unique_visitors', {
        p_limit: pageSize,
        p_offset: offset,
        p_search: search || null,
      });

      if (uniqueResult.error) {
        console.error('get_unique_visitors failed:', uniqueResult.error.message);
        return errorResponse(500, 'INTERNAL_ERROR', 'Unable to load visitors', corsOrigin);
      }

      const rows = Array.isArray(uniqueResult.data) ? uniqueResult.data : [];
      const totalItems = rows.length > 0 ? Number(rows[0].total_matching ?? 0) : 0;
      const totalPages = Math.max(1, Math.ceil(totalItems / pageSize));

      return jsonResponse(
        {
          view: 'unique',
          summary,
          items: rows.map((row) => ({
            visitorId: row.visitor_id ? String(row.visitor_id) : null,
            latestIp: String(row.latest_ip),
            ipCount: Number(row.ip_count),
            visitCount: Number(row.visit_count),
            firstSeen: String(row.first_seen),
            lastSeen: String(row.last_seen),
          })),
          pagination: { page, pageSize, totalItems, totalPages },
        },
        200,
        corsOrigin,
      );
    }

    return errorResponse(404, 'NOT_FOUND', 'Endpoint not found', corsOrigin);
  } catch (err) {
    console.error('analytics edge function error:', err instanceof Error ? err.message : 'unknown');
    return errorResponse(500, 'INTERNAL_ERROR', 'Unexpected server error', corsOrigin);
  }
});
