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

  function createCopyButton(value, ariaLabel) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'btn subtle';
    btn.textContent = 'Copy';
    btn.setAttribute('aria-label', ariaLabel);
    btn.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(value);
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

    wrap.append(ipText, createCopyButton(ipAddress, `Copy IP address ${ipAddress}`));
    td.appendChild(wrap);
    return td;
  }

  // Shows the first 8 characters of the anonymous browser ID (full ID on hover and copy).
  // Visits recorded without an ID are grouped by IP and marked "IP only".
  function createVisitorCell(visitorId) {
    const td = document.createElement('td');
    if (!visitorId) {
      const tag = document.createElement('span');
      tag.className = 'visitor-tag ip-only';
      tag.textContent = 'IP only';
      tag.title = 'Recorded without a browser ID; grouped by IP address';
      td.appendChild(tag);
      return td;
    }

    const wrap = document.createElement('span');
    wrap.className = 'visitor-cell';
    const idText = document.createElement('span');
    idText.className = 'visitor-tag';
    idText.textContent = visitorId.slice(0, 8);
    idText.title = visitorId;
    wrap.append(idText, createCopyButton(visitorId, `Copy visitor ID ${visitorId}`));
    td.appendChild(wrap);
    return td;
  }

  function createPillCell(value) {
    const td = document.createElement('td');
    const pill = document.createElement('span');
    pill.className = 'count-pill';
    pill.textContent = numFmt.format(Number(value ?? 0));
    td.appendChild(pill);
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
          dom.emptyStateTitle.textContent = 'No matching visitors';
          dom.emptyStateMessage.textContent = `No visitor records matched "${searchQuery}". Try clearing the search filter.`;
        } else {
          dom.emptyStateTitle.textContent = 'No visits recorded yet';
          dom.emptyStateMessage.textContent =
            'Once people visit your portfolio, they will appear here.';
        }
        setTableState('empty');
        return;
      }

      dom.tableBody.textContent = '';

      if (payload.view === 'log') {
        renderTableHeaders(['Visitor', 'IP Address', 'Page Path', 'Visited At', 'Relative']);
        items.forEach((item) => {
          const tr = document.createElement('tr');
          tr.append(
            createVisitorCell(item.visitorId ? String(item.visitorId) : null),
            createIpCell(String(item.ipAddress ?? '')),
            createDimCell(String(item.pagePath ?? '/')),
            createDimCell(formatDate(item.visitedAt)),
            createDimCell(formatRelative(item.visitedAt)),
          );
          dom.tableBody.appendChild(tr);
        });
      } else {
        renderTableHeaders(['Visitor', 'Latest IP', 'IPs Used', 'Visits', 'First Seen', 'Last Seen']);
        items.forEach((item) => {
          const tr = document.createElement('tr');

          const rel = formatRelative(item.lastSeen);
          const lastSeenText = rel
            ? `${formatDate(item.lastSeen)} (${rel})`
            : formatDate(item.lastSeen);

          tr.append(
            createVisitorCell(item.visitorId ? String(item.visitorId) : null),
            createIpCell(String(item.latestIp ?? '')),
            createPillCell(item.ipCount),
            createPillCell(item.visitCount),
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
