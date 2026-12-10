(function initAnalyticsDashboard() {
  'use strict';

  const { api, render } = window.PortfolioAnalytics || {};
  if (!api || !render) return;

  const endpoint = api.getEndpoint();

  // Passcode lives strictly in closure memory (cleared on lock or reload)
  let activePasscode = '';
  let currentView = 'unique';
  let currentPage = 1;
  let pageSize = 25;
  let searchQuery = '';
  let lastPayload = null;
  let searchTimer = null;
  let activeAbortController = null;

  const dom = {
    gateSection: document.getElementById('gate-section'),
    dashboardSection: document.getElementById('dashboard-section'),
    navActions: document.getElementById('dashboard-nav-actions'),
    configWarning: document.getElementById('config-warning'),
    gateError: document.getElementById('gate-error'),
    unlockForm: document.getElementById('unlock-form'),
    passcodeInput: document.getElementById('passcode-input'),
    togglePasscodeBtn: document.getElementById('toggle-passcode-btn'),
    unlockBtn: document.getElementById('unlock-btn'),
    refreshBtn: document.getElementById('refresh-btn'),
    exportBtn: document.getElementById('export-btn'),
    lockBtn: document.getElementById('lock-btn'),
    lastUpdatedEl: document.getElementById('last-updated'),
    kpiUnique: document.getElementById('kpi-unique'),
    kpiTotal: document.getElementById('kpi-total'),
    kpiToday: document.getElementById('kpi-today'),
    kpiWeek: document.getElementById('kpi-week'),
    tabUnique: document.getElementById('tab-unique'),
    tabLog: document.getElementById('tab-log'),
    ipSearch: document.getElementById('ip-search'),
    pageSizeSelect: document.getElementById('page-size'),
    loadingState: document.getElementById('loading-state'),
    errorState: document.getElementById('error-state'),
    errorStateMessage: document.getElementById('error-state-message'),
    retryBtn: document.getElementById('retry-btn'),
    emptyState: document.getElementById('empty-state'),
    emptyStateTitle: document.getElementById('empty-state-title'),
    emptyStateMessage: document.getElementById('empty-state-message'),
    tableScroll: document.getElementById('table-scroll'),
    tableHead: document.getElementById('table-head'),
    tableBody: document.getElementById('table-body'),
    paginationBar: document.getElementById('pagination-bar'),
    paginationInfo: document.getElementById('pagination-info'),
    pageIndicator: document.getElementById('page-indicator'),
    prevPageBtn: document.getElementById('prev-page-btn'),
    nextPageBtn: document.getElementById('next-page-btn'),
  };

  const viewRenderer = render.createRenderer(dom);

  if (!endpoint) {
    dom.configWarning.hidden = false;
    dom.unlockBtn.disabled = true;
    dom.passcodeInput.disabled = true;
    dom.togglePasscodeBtn.disabled = true;
  }

  function showGateError(message) {
    dom.gateError.textContent = message;
    dom.gateError.hidden = false;
  }

  function clearGateError() {
    dom.gateError.textContent = '';
    dom.gateError.hidden = true;
  }

  function lockDashboard(message) {
    activePasscode = '';
    lastPayload = null;
    if (activeAbortController) {
      activeAbortController.abort();
      activeAbortController = null;
    }
    dom.passcodeInput.value = '';
    dom.tableBody.textContent = '';
    dom.dashboardSection.hidden = true;
    dom.navActions.hidden = true;
    dom.gateSection.hidden = false;

    if (message) {
      showGateError(message);
    } else {
      clearGateError();
    }
    dom.passcodeInput.focus();
  }

  async function loadDashboard({ isInitialUnlock = false } = {}) {
    if (!endpoint || !activePasscode) return false;

    if (activeAbortController) {
      activeAbortController.abort();
    }
    activeAbortController = new AbortController();

    if (!isInitialUnlock) {
      viewRenderer.setTableState('loading');
    }

    try {
      const { status, ok, payload } = await api.fetchAdminVisits({
        endpoint,
        passcode: activePasscode,
        view: currentView,
        page: currentPage,
        pageSize,
        search: searchQuery,
        signal: activeAbortController.signal,
      });

      if (status === 401) {
        lockDashboard('Invalid admin passcode. Please try again.');
        return false;
      }

      if (status === 429) {
        const msg =
          payload?.error?.message ||
          'Too many failed attempts. Please wait a few minutes and try again.';
        lockDashboard(msg);
        return false;
      }

      if (!ok || !payload || !payload.summary) {
        const msg = payload?.error?.message || `Server responded with status ${status}.`;
        if (isInitialUnlock) {
          activePasscode = '';
          showGateError(msg);
          return false;
        }
        dom.errorStateMessage.textContent = msg;
        viewRenderer.setTableState('error');
        return false;
      }

      lastPayload = payload;
      clearGateError();
      dom.gateSection.hidden = true;
      dom.dashboardSection.hidden = false;
      dom.navActions.hidden = false;

      viewRenderer.renderSummary(payload.summary);
      viewRenderer.renderRows(payload, { searchQuery, fallbackPageSize: pageSize });
      return true;
    } catch (err) {
      if (err && err.name === 'AbortError') return false;
      const msg = 'Could not reach the analytics backend. Check your connection and endpoint URL.';
      if (isInitialUnlock) {
        activePasscode = '';
        showGateError(msg);
        return false;
      }
      dom.errorStateMessage.textContent = msg;
      viewRenderer.setTableState('error');
      return false;
    }
  }

  function switchView(nextView) {
    if (currentView === nextView) return;
    currentView = nextView;
    currentPage = 1;
    dom.tabUnique.setAttribute('aria-selected', String(nextView === 'unique'));
    dom.tabLog.setAttribute('aria-selected', String(nextView === 'log'));
    loadDashboard();
  }

  dom.togglePasscodeBtn.addEventListener('click', () => {
    const isPassword = dom.passcodeInput.type === 'password';
    dom.passcodeInput.type = isPassword ? 'text' : 'password';
    dom.togglePasscodeBtn.textContent = isPassword ? 'Hide' : 'Show';
    dom.togglePasscodeBtn.setAttribute('aria-pressed', String(isPassword));
    dom.togglePasscodeBtn.setAttribute(
      'aria-label',
      isPassword ? 'Hide passcode' : 'Show passcode',
    );
  });

  dom.unlockForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (!endpoint) return;

    const entered = dom.passcodeInput.value.trim();
    if (!entered) {
      showGateError('Please enter your admin passcode.');
      dom.passcodeInput.focus();
      return;
    }

    clearGateError();
    dom.unlockBtn.disabled = true;
    dom.unlockBtn.textContent = 'Verifying…';
    activePasscode = entered;
    currentPage = 1;

    await loadDashboard({ isInitialUnlock: true });

    dom.unlockBtn.disabled = false;
    dom.unlockBtn.textContent = 'Unlock dashboard';
  });

  dom.tabUnique.addEventListener('click', () => switchView('unique'));
  dom.tabLog.addEventListener('click', () => switchView('log'));

  dom.ipSearch.addEventListener('input', () => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => {
      searchQuery = dom.ipSearch.value.trim();
      currentPage = 1;
      loadDashboard();
    }, 300);
  });

  dom.pageSizeSelect.addEventListener('change', () => {
    const parsed = Number.parseInt(dom.pageSizeSelect.value, 10);
    if (Number.isFinite(parsed)) {
      pageSize = parsed;
      currentPage = 1;
      loadDashboard();
    }
  });

  dom.prevPageBtn.addEventListener('click', () => {
    if (currentPage > 1) {
      currentPage -= 1;
      loadDashboard();
    }
  });

  dom.nextPageBtn.addEventListener('click', () => {
    const totalPages = lastPayload?.pagination?.totalPages ?? 1;
    if (currentPage < totalPages) {
      currentPage += 1;
      loadDashboard();
    }
  });

  dom.refreshBtn.addEventListener('click', () => loadDashboard());
  dom.retryBtn.addEventListener('click', () => loadDashboard());
  dom.exportBtn.addEventListener('click', () => api.downloadCsv(lastPayload));
  dom.lockBtn.addEventListener('click', () => lockDashboard());
})();
