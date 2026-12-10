(function initAnalyticsDashboard() {
  'use strict';

  const rawEndpoint = window.PORTFOLIO_ANALYTICS_CONFIG?.endpoint;
  const endpoint = typeof rawEndpoint === 'string' ? rawEndpoint.trim().replace(/\/+$/, '') : '';

  // Keep passcode strictly in closure memory (never localStorage/sessionStorage)
  let activePasscode = '';
  let currentView = 'unique';
  let currentPage = 1;
  let pageSize = 25;
  let searchQuery = '';
  let lastPayload = null;
  let searchTimer = null;
  let activeAbortController = null;

  const numFmt = new Intl.NumberFormat();
  const dateFmt = new Intl.DateTimeFormat(undefined, {
    year: 'numeric',
    month: 'short',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });

  // DOM references
  const gateSection = document.getElementById('gate-section');
  const dashboardSection = document.getElementById('dashboard-section');
  const navActions = document.getElementById('dashboard-nav-actions');
  const configWarning = document.getElementById('config-warning');
  const gateError = document.getElementById('gate-error');
  const unlockForm = document.getElementById('unlock-form');
  const passcodeInput = document.getElementById('passcode-input');
  const togglePasscodeBtn = document.getElementById('toggle-passcode-btn');
  const unlockBtn = document.getElementById('unlock-btn');

  const refreshBtn = document.getElementById('refresh-btn');
  const exportBtn = document.getElementById('export-btn');
  const lockBtn = document.getElementById('lock-btn');

  const lastUpdatedEl = document.getElementById('last-updated');
  const kpiUnique = document.getElementById('kpi-unique');
  const kpiTotal = document.getElementById('kpi-total');
  const kpiToday = document.getElementById('kpi-today');
  const kpiWeek = document.getElementById('kpi-week');

  const tabUnique = document.getElementById('tab-unique');
  const tabLog = document.getElementById('tab-log');
  const ipSearch = document.getElementById('ip-search');
  const pageSizeSelect = document.getElementById('page-size');

  const loadingState = document.getElementById('loading-state');
  const errorState = document.getElementById('error-state');
  const errorStateMessage = document.getElementById('error-state-message');
  const retryBtn = document.getElementById('retry-btn');
  const emptyState = document.getElementById('empty-state');
  const emptyStateTitle = document.getElementById('empty-state-title');
  const emptyStateMessage = document.getElementById('empty-state-message');

  const tableScroll = document.getElementById('table-scroll');
  const tableHead = document.getElementById('table-head');
  const tableBody = document.getElementById('table-body');
  const paginationBar = document.getElementById('pagination-bar');
  const paginationInfo = document.getElementById('pagination-info');
  const pageIndicator = document.getElementById('page-indicator');
  const prevPageBtn = document.getElementById('prev-page-btn');
  const nextPageBtn = document.getElementById('next-page-btn');

  if (!endpoint) {
    configWarning.hidden = false;
    unlockBtn.disabled = true;
    passcodeInput.disabled = true;
    togglePasscodeBtn.disabled = true;
  }

  function showGateError(message) {
    gateError.textContent = message;
    gateError.hidden = false;
  }

  function clearGateError() {
    gateError.textContent = '';
    gateError.hidden = true;
  }

  function setTableState(state) {
    loadingState.hidden = state !== 'loading';
    errorState.hidden = state !== 'error';
    emptyState.hidden = state !== 'empty';
    tableScroll.hidden = state !== 'ready';
    paginationBar.hidden = state !== 'ready';
  }

  function formatDate(isoString) {
    const parsed = new Date(isoString);
    if (Number.isNaN(parsed.getTime())) return '—';
    return dateFmt.format(parsed);
  }

  function formatRelative(isoString) {
    const parsed = new Date(isoString);
    if (Number.isNaN(parsed.getTime())) return '';
    const diffSec = Math.round((Date.now() - parsed.getTime()) / 1000);
    if (diffSec < 60) return 'just now';
    if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
    if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
    return `${Math.floor(diffSec / 86400)}d ago`;
  }

  function createCopyButton(ipAddress) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'btn subtle';
    btn.textContent = 'Copy';
    btn.setAttribute('aria-label', `Copy IP address ${ipAddress}`);
    btn.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(ipAddress);
        btn.textContent = 'Copied';
        setTimeout(() => {
          btn.textContent = 'Copy';
        }, 1500);
      } catch {
        btn.textContent = 'Failed';
        setTimeout(() => {
          btn.textContent = 'Copy';
        }, 1500);
      }
    });
    return btn;
  }

  function renderSummary(summary) {
    kpiUnique.textContent = numFmt.format(Number(summary.uniqueVisitors ?? 0));
    kpiTotal.textContent = numFmt.format(Number(summary.totalVisits ?? 0));
    kpiToday.textContent = numFmt.format(Number(summary.visitsToday ?? 0));
    kpiWeek.textContent = numFmt.format(Number(summary.visitsLast7Days ?? 0));
    lastUpdatedEl.textContent = `Last synced ${dateFmt.format(new Date())}`;
  }

  function renderTableHeaders(columns) {
    tableHead.textContent = '';
    const tr = document.createElement('tr');
    columns.forEach((label) => {
      const th = document.createElement('th');
      th.scope = 'col';
      th.textContent = label;
      tr.appendChild(th);
    });
    tableHead.appendChild(tr);
  }

  function renderRows(payload) {
    const items = Array.isArray(payload.items) ? payload.items : [];
    const pagination = payload.pagination ?? {
      page: 1,
      pageSize,
      totalItems: items.length,
      totalPages: 1,
    };

    if (items.length === 0) {
      if (searchQuery) {
        emptyStateTitle.textContent = 'No matching IP addresses';
        emptyStateMessage.textContent = `No visitor records matched "${searchQuery}". Try clearing the search filter.`;
      } else {
        emptyStateTitle.textContent = 'No visits recorded yet';
        emptyStateMessage.textContent =
          'Once people visit your portfolio, their IP addresses and timestamps will appear here.';
      }
      setTableState('empty');
      return;
    }

    tableBody.textContent = '';

    if (payload.view === 'log') {
      renderTableHeaders(['IP Address', 'Page Path', 'Visited At', 'Relative']);
      items.forEach((item) => {
        const tr = document.createElement('tr');

        const ipTd = document.createElement('td');
        const ipWrap = document.createElement('span');
        ipWrap.className = 'ip-cell';
        const ipText = document.createElement('span');
        ipText.textContent = String(item.ipAddress ?? '');
        ipWrap.appendChild(ipText);
        ipWrap.appendChild(createCopyButton(String(item.ipAddress ?? '')));
        ipTd.appendChild(ipWrap);

        const pathTd = document.createElement('td');
        pathTd.className = 'dim-cell';
        pathTd.textContent = String(item.pagePath ?? '/');

        const timeTd = document.createElement('td');
        timeTd.className = 'dim-cell';
        timeTd.textContent = formatDate(item.visitedAt);

        const relTd = document.createElement('td');
        relTd.className = 'dim-cell';
        relTd.textContent = formatRelative(item.visitedAt);

        tr.append(ipTd, pathTd, timeTd, relTd);
        tableBody.appendChild(tr);
      });
    } else {
      renderTableHeaders(['IP Address', 'Visits', 'First Seen', 'Last Seen']);
      items.forEach((item) => {
        const tr = document.createElement('tr');

        const ipTd = document.createElement('td');
        const ipWrap = document.createElement('span');
        ipWrap.className = 'ip-cell';
        const ipText = document.createElement('span');
        ipText.textContent = String(item.ipAddress ?? '');
        ipWrap.appendChild(ipText);
        ipWrap.appendChild(createCopyButton(String(item.ipAddress ?? '')));
        ipTd.appendChild(ipWrap);

        const countTd = document.createElement('td');
        const pill = document.createElement('span');
        pill.className = 'count-pill';
        pill.textContent = numFmt.format(Number(item.visitCount ?? 0));
        countTd.appendChild(pill);

        const firstTd = document.createElement('td');
        firstTd.className = 'dim-cell';
        firstTd.textContent = formatDate(item.firstSeen);

        const lastTd = document.createElement('td');
        lastTd.className = 'dim-cell';
        const rel = formatRelative(item.lastSeen);
        lastTd.textContent = rel ? `${formatDate(item.lastSeen)} (${rel})` : formatDate(item.lastSeen);

        tr.append(ipTd, countTd, firstTd, lastTd);
        tableBody.appendChild(tr);
      });
    }

    const startIdx = (pagination.page - 1) * pagination.pageSize + 1;
    const endIdx = Math.min(pagination.page * pagination.pageSize, pagination.totalItems);
    paginationInfo.textContent = `Showing ${numFmt.format(startIdx)}–${numFmt.format(endIdx)} of ${numFmt.format(pagination.totalItems)}`;
    pageIndicator.textContent = `Page ${pagination.page} of ${pagination.totalPages}`;
    prevPageBtn.disabled = pagination.page <= 1;
    nextPageBtn.disabled = pagination.page >= pagination.totalPages;

    setTableState('ready');
  }

  function lockDashboard(message) {
    activePasscode = '';
    lastPayload = null;
    if (activeAbortController) {
      activeAbortController.abort();
      activeAbortController = null;
    }
    passcodeInput.value = '';
    tableBody.textContent = '';
    dashboardSection.hidden = true;
    navActions.hidden = true;
    gateSection.hidden = false;
    if (message) {
      showGateError(message);
    } else {
      clearGateError();
    }
    passcodeInput.focus();
  }

  async function fetchAdminData({ isInitialUnlock = false } = {}) {
    if (!endpoint || !activePasscode) return false;

    if (activeAbortController) {
      activeAbortController.abort();
    }
    activeAbortController = new AbortController();

    const params = new URLSearchParams({
      view: currentView,
      page: String(currentPage),
      pageSize: String(pageSize),
    });
    if (searchQuery) {
      params.set('search', searchQuery);
    }

    if (!isInitialUnlock) {
      setTableState('loading');
    }

    try {
      const response = await fetch(`${endpoint}/admin/visits?${params.toString()}`, {
        method: 'GET',
        headers: {
          'X-Admin-Passcode': activePasscode,
        },
        signal: activeAbortController.signal,
      });

      const payload = await response.json().catch(() => null);

      if (response.status === 401) {
        lockDashboard('Invalid admin passcode. Please try again.');
        return false;
      }

      if (response.status === 429) {
        const msg =
          payload?.error?.message ||
          'Too many failed attempts. Please wait a few minutes and try again.';
        lockDashboard(msg);
        return false;
      }

      if (!response.ok || !payload || !payload.summary) {
        const msg = payload?.error?.message || `Server responded with status ${response.status}.`;
        if (isInitialUnlock) {
          activePasscode = '';
          showGateError(msg);
          return false;
        }
        errorStateMessage.textContent = msg;
        setTableState('error');
        return false;
      }

      lastPayload = payload;
      clearGateError();
      gateSection.hidden = true;
      dashboardSection.hidden = false;
      navActions.hidden = false;

      renderSummary(payload.summary);
      renderRows(payload);
      return true;
    } catch (err) {
      if (err && err.name === 'AbortError') return false;
      const msg = 'Could not reach the analytics backend. Check your connection and endpoint URL.';
      if (isInitialUnlock) {
        activePasscode = '';
        showGateError(msg);
        return false;
      }
      errorStateMessage.textContent = msg;
      setTableState('error');
      return false;
    }
  }

  function escapeCsvCell(value) {
    let str = String(value ?? '');
    // Neutralize CSV formula injection in spreadsheet apps
    if (/^[=+\-@\t\r]/.test(str)) {
      str = `'${str}`;
    }
    if (/[",\n\r]/.test(str)) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  }

  function exportCurrentCsv() {
    if (!lastPayload || !Array.isArray(lastPayload.items) || lastPayload.items.length === 0) {
      return;
    }

    const lines = [];
    if (lastPayload.view === 'log') {
      lines.push(['id', 'ip_address', 'page_path', 'visited_at'].join(','));
      lastPayload.items.forEach((item) => {
        lines.push(
          [item.id, item.ipAddress, item.pagePath, item.visitedAt].map(escapeCsvCell).join(','),
        );
      });
    } else {
      lines.push(['ip_address', 'visit_count', 'first_seen', 'last_seen'].join(','));
      lastPayload.items.forEach((item) => {
        lines.push(
          [item.ipAddress, item.visitCount, item.firstSeen, item.lastSeen]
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
    link.download = `portfolio-${lastPayload.view}-ips-${stamp}.csv`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  }

  // Event listeners
  togglePasscodeBtn.addEventListener('click', () => {
    const isPassword = passcodeInput.type === 'password';
    passcodeInput.type = isPassword ? 'text' : 'password';
    togglePasscodeBtn.textContent = isPassword ? 'Hide' : 'Show';
    togglePasscodeBtn.setAttribute('aria-pressed', String(isPassword));
    togglePasscodeBtn.setAttribute('aria-label', isPassword ? 'Hide passcode' : 'Show passcode');
  });

  unlockForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (!endpoint) return;

    const entered = passcodeInput.value.trim();
    if (!entered) {
      showGateError('Please enter your admin passcode.');
      passcodeInput.focus();
      return;
    }

    clearGateError();
    unlockBtn.disabled = true;
    unlockBtn.textContent = 'Verifying…';
    activePasscode = entered;
    currentPage = 1;

    await fetchAdminData({ isInitialUnlock: true });

    unlockBtn.disabled = false;
    unlockBtn.textContent = 'Unlock dashboard';
  });

  function switchView(nextView) {
    if (currentView === nextView) return;
    currentView = nextView;
    currentPage = 1;
    tabUnique.setAttribute('aria-selected', String(nextView === 'unique'));
    tabLog.setAttribute('aria-selected', String(nextView === 'log'));
    fetchAdminData();
  }

  tabUnique.addEventListener('click', () => switchView('unique'));
  tabLog.addEventListener('click', () => switchView('log'));

  ipSearch.addEventListener('input', () => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => {
      searchQuery = ipSearch.value.trim();
      currentPage = 1;
      fetchAdminData();
    }, 300);
  });

  pageSizeSelect.addEventListener('change', () => {
    const parsed = Number.parseInt(pageSizeSelect.value, 10);
    if (Number.isFinite(parsed)) {
      pageSize = parsed;
      currentPage = 1;
      fetchAdminData();
    }
  });

  prevPageBtn.addEventListener('click', () => {
    if (currentPage > 1) {
      currentPage -= 1;
      fetchAdminData();
    }
  });

  nextPageBtn.addEventListener('click', () => {
    const totalPages = lastPayload?.pagination?.totalPages ?? 1;
    if (currentPage < totalPages) {
      currentPage += 1;
      fetchAdminData();
    }
  });

  refreshBtn.addEventListener('click', () => fetchAdminData());
  retryBtn.addEventListener('click', () => fetchAdminData());
  exportBtn.addEventListener('click', exportCurrentCsv);
  lockBtn.addEventListener('click', () => lockDashboard());
})();
