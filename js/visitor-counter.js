(async function trackPortfolioVisit() {
  'use strict';

  const rawEndpoint = window.PORTFOLIO_ANALYTICS_CONFIG?.endpoint;
  const endpoint = typeof rawEndpoint === 'string' ? rawEndpoint.trim().replace(/\/+$/, '') : '';
  if (!endpoint) return;

  const badge = document.getElementById('visitor-badge');
  const uniqueEl = document.getElementById('unique-visitor-count');
  const uniqueLabel = document.getElementById('unique-visitor-label');
  const totalEl = document.getElementById('total-visit-count');
  const totalLabel = document.getElementById('total-visit-label');
  if (!badge || !uniqueEl || !uniqueLabel || !totalEl || !totalLabel) return;

  // Anonymous random ID kept in this browser so repeat visits count as one visitor,
  // even when a mobile network assigns a new IP each time. It holds no personal data.
  function getVisitorId() {
    const storageKey = 'portfolio_visitor_id';
    const pattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
    try {
      const existing = window.localStorage.getItem(storageKey);
      if (existing && pattern.test(existing)) return existing;

      let id;
      if (window.crypto && typeof window.crypto.randomUUID === 'function') {
        id = window.crypto.randomUUID();
      } else if (window.crypto && typeof window.crypto.getRandomValues === 'function') {
        const bytes = window.crypto.getRandomValues(new Uint8Array(16));
        bytes[6] = (bytes[6] & 0x0f) | 0x40;
        bytes[8] = (bytes[8] & 0x3f) | 0x80;
        const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
        id = `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
      } else {
        return null;
      }
      window.localStorage.setItem(storageKey, id);
      return id;
    } catch {
      // Storage blocked (private mode, disabled cookies): the server falls back to IP
      return null;
    }
  }

  const visitorId = getVisitorId();
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 8000);

  try {
    const response = await fetch(`${endpoint}/visit`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(
        visitorId
          ? { path: window.location.pathname || '/', visitorId }
          : { path: window.location.pathname || '/' },
      ),
      signal: controller.signal,
      keepalive: true,
    });
    if (!response.ok) return;

    const data = await response.json();
    if (
      !data ||
      typeof data.uniqueVisitors !== 'number' ||
      typeof data.totalVisits !== 'number' ||
      !Number.isFinite(data.uniqueVisitors) ||
      !Number.isFinite(data.totalVisits)
    ) {
      return;
    }

    const formatter = new Intl.NumberFormat();
    uniqueEl.textContent = formatter.format(data.uniqueVisitors);
    uniqueLabel.textContent = data.uniqueVisitors === 1 ? 'unique visitor' : 'unique visitors';
    totalEl.textContent = formatter.format(data.totalVisits);
    totalLabel.textContent = data.totalVisits === 1 ? 'visit' : 'visits';
    badge.hidden = false;
  } catch {
    // Fail silently so a network or backend issue never affects the portfolio
  } finally {
    clearTimeout(timeoutId);
  }
})();
