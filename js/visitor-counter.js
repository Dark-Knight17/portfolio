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

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 8000);

  try {
    const response = await fetch(`${endpoint}/visit`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ path: window.location.pathname || '/' }),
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
