(function attachAnalyticsRenderer(global) {
  'use strict';

  const numFmt = new Intl.NumberFormat();
  const dateFmt = new Intl.DateTimeFormat(undefined, {
    year: 'numeric',
    month: 'short',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });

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
      } catch {
        btn.textContent = 'Failed';
      }
      setTimeout(() => {
        btn.textContent = 'Copy';
      }, 1500);
    });
    return btn;
  }

  function createIpCell(ipAddress) {
    const td = document.createElement('td');
    const wrap = document.createElement('span');
    wrap.className = 'ip-cell';

    const ipText = document.createElement('span');
    ipText.textContent = ipAddress;

    wrap.append(ipText, createCopyButton(ipAddress));
    td.appendChild(wrap);
    return td;
  }

  function createDimCell(text) {
    const td = document.createElement('td');
    td.className = 'dim-cell';
    td.textContent = text;
    return td;
  }

  function createRenderer(dom) {
    function setTableState(state) {
      dom.loadingState.hidden = state !== 'loading';
      dom.errorState.hidden = state !== 'error';
      dom.emptyState.hidden = state !== 'empty';
      dom.tableScroll.hidden = state !== 'ready';
      dom.paginationBar.hidden = state !== 'ready';
    }

    function renderSummary(summary) {
      dom.kpiUnique.textContent = numFmt.format(Number(summary.uniqueVisitors ?? 0));
      dom.kpiTotal.textContent = numFmt.format(Number(summary.totalVisits ?? 0));
      dom.kpiToday.textContent = numFmt.format(Number(summary.visitsToday ?? 0));
      dom.kpiWeek.textContent = numFmt.format(Number(summary.visitsLast7Days ?? 0));
      dom.lastUpdatedEl.textContent = `Last synced ${dateFmt.format(new Date())}`;
    }

    function renderTableHeaders(columns) {
      dom.tableHead.textContent = '';
      const tr = document.createElement('tr');
      columns.forEach((label) => {
        const th = document.createElement('th');
        th.scope = 'col';
        th.textContent = label;
        tr.appendChild(th);
      });
      dom.tableHead.appendChild(tr);
    }

    function renderRows(payload, { searchQuery, fallbackPageSize }) {
      const items = Array.isArray(payload.items) ? payload.items : [];
      const pagination = payload.pagination ?? {
        page: 1,
        pageSize: fallbackPageSize,
        totalItems: items.length,
        totalPages: 1,
      };

      if (items.length === 0) {
        if (searchQuery) {
          dom.emptyStateTitle.textContent = 'No matching IP addresses';
          dom.emptyStateMessage.textContent = `No visitor records matched "${searchQuery}". Try clearing the search filter.`;
        } else {
          dom.emptyStateTitle.textContent = 'No visits recorded yet';
          dom.emptyStateMessage.textContent =
            'Once people visit your portfolio, their IP addresses and timestamps will appear here.';
        }
        setTableState('empty');
        return;
      }

      dom.tableBody.textContent = '';

      if (payload.view === 'log') {
        renderTableHeaders(['IP Address', 'Page Path', 'Visited At', 'Relative']);
        items.forEach((item) => {
          const tr = document.createElement('tr');
          tr.append(
            createIpCell(String(item.ipAddress ?? '')),
            createDimCell(String(item.pagePath ?? '/')),
            createDimCell(formatDate(item.visitedAt)),
            createDimCell(formatRelative(item.visitedAt)),
          );
          dom.tableBody.appendChild(tr);
        });
      } else {
        renderTableHeaders(['IP Address', 'Visits', 'First Seen', 'Last Seen']);
        items.forEach((item) => {
          const tr = document.createElement('tr');

          const countTd = document.createElement('td');
          const pill = document.createElement('span');
          pill.className = 'count-pill';
          pill.textContent = numFmt.format(Number(item.visitCount ?? 0));
          countTd.appendChild(pill);

          const rel = formatRelative(item.lastSeen);
          const lastSeenText = rel
            ? `${formatDate(item.lastSeen)} (${rel})`
            : formatDate(item.lastSeen);

          tr.append(
            createIpCell(String(item.ipAddress ?? '')),
            countTd,
            createDimCell(formatDate(item.firstSeen)),
            createDimCell(lastSeenText),
          );
          dom.tableBody.appendChild(tr);
        });
      }

      const startIdx = (pagination.page - 1) * pagination.pageSize + 1;
      const endIdx = Math.min(pagination.page * pagination.pageSize, pagination.totalItems);
      dom.paginationInfo.textContent = `Showing ${numFmt.format(startIdx)}–${numFmt.format(endIdx)} of ${numFmt.format(pagination.totalItems)}`;
      dom.pageIndicator.textContent = `Page ${pagination.page} of ${pagination.totalPages}`;
      dom.prevPageBtn.disabled = pagination.page <= 1;
      dom.nextPageBtn.disabled = pagination.page >= pagination.totalPages;

      setTableState('ready');
    }

    return {
      setTableState,
      renderSummary,
      renderRows,
    };
  }

  global.PortfolioAnalytics = global.PortfolioAnalytics || {};
  global.PortfolioAnalytics.render = { createRenderer };
})(window);
