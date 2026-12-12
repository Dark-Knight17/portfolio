(function attachAnalyticsApi(global) {
  'use strict';

  function getEndpoint() {
    const raw = global.PORTFOLIO_ANALYTICS_CONFIG?.endpoint;
    return typeof raw === 'string' ? raw.trim().replace(/\/+$/, '') : '';
  }

  async function fetchAdminVisits({ endpoint, passcode, view, page, pageSize, search, signal }) {
    const params = new URLSearchParams({
      view,
      page: String(page),
      pageSize: String(pageSize),
    });
    if (search) {
      params.set('search', search);
    }

    const response = await fetch(`${endpoint}/admin/visits?${params.toString()}`, {
      method: 'GET',
      headers: { 'X-Admin-Passcode': passcode },
      signal,
    });

    const payload = await response.json().catch(() => null);
    return { status: response.status, ok: response.ok, payload };
  }

  function escapeCsvCell(value) {
    let str = String(value ?? '');
    if (/^[=+\-@\t\r]/.test(str)) {
      str = `'${str}`;
    }
    if (/[",\n\r]/.test(str)) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  }

  function downloadCsv(payload) {
    if (!payload || !Array.isArray(payload.items) || payload.items.length === 0) {
      return;
    }

    const lines = [];
    if (payload.view === 'log') {
      lines.push(['id', 'visitor_id', 'ip_address', 'page_path', 'visited_at'].join(','));
      payload.items.forEach((item) => {
        lines.push(
          [item.id, item.visitorId, item.ipAddress, item.pagePath, item.visitedAt]
            .map(escapeCsvCell)
            .join(','),
        );
      });
    } else {
      lines.push(
        ['visitor_id', 'latest_ip', 'ip_count', 'visit_count', 'first_seen', 'last_seen'].join(','),
      );
      payload.items.forEach((item) => {
        lines.push(
          [item.visitorId, item.latestIp, item.ipCount, item.visitCount, item.firstSeen, item.lastSeen]
            .map(escapeCsvCell)
            .join(','),
        );
      });
    }

    const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    const stamp = new Date().toISOString().slice(0, 10);
    link.href = url;
    link.download = `portfolio-${payload.view === 'log' ? 'visit-log' : 'visitors'}-${stamp}.csv`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  }

  global.PortfolioAnalytics = global.PortfolioAnalytics || {};
  global.PortfolioAnalytics.api = {
    getEndpoint,
    fetchAdminVisits,
    escapeCsvCell,
    downloadCsv,
  };
})(window);
