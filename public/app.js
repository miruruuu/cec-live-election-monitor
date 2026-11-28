const STORAGE_KEY = 'cec_monitor_prefs_v1';
const REFRESH_SECONDS = 60;
const MANUAL_REFRESH_COOLDOWN_SEC = 15;
const SIX_MUNICIPALITIES = ['63000', '65000', '68000', '66000', '67000', '64000'];
const DEFAULT_WORKER_URL = 'https://cec-election-proxy.miruru8487.workers.dev';
const FETCH_TIMEOUT_MS = 6000;

const FALLBACK_REGIONS = ['六都', '北部', '中部', '南部', '東部', '離島'];
const FALLBACK_COUNTIES = [
  { code: '63000', name: '臺北市', region: '六都', typeLabel: '直轄市長' },
  { code: '65000', name: '新北市', region: '六都', typeLabel: '直轄市長' },
  { code: '68000', name: '桃園市', region: '六都', typeLabel: '直轄市長' },
  { code: '66000', name: '臺中市', region: '六都', typeLabel: '直轄市長' },
  { code: '67000', name: '臺南市', region: '六都', typeLabel: '直轄市長' },
  { code: '64000', name: '高雄市', region: '六都', typeLabel: '直轄市長' },
  { code: '10017', name: '基隆市', region: '北部', typeLabel: '市長' },
  { code: '10018', name: '新竹市', region: '北部', typeLabel: '市長' },
  { code: '10004', name: '新竹縣', region: '北部', typeLabel: '縣長' },
  { code: '10002', name: '宜蘭縣', region: '北部', typeLabel: '縣長' },
  { code: '10005', name: '苗栗縣', region: '中部', typeLabel: '縣長' },
  { code: '10007', name: '彰化縣', region: '中部', typeLabel: '縣長' },
  { code: '10008', name: '南投縣', region: '中部', typeLabel: '縣長' },
  { code: '10009', name: '雲林縣', region: '中部', typeLabel: '縣長' },
  { code: '10020', name: '嘉義市', region: '南部', typeLabel: '市長' },
  { code: '10010', name: '嘉義縣', region: '南部', typeLabel: '縣長' },
  { code: '10013', name: '屏東縣', region: '南部', typeLabel: '縣長' },
  { code: '10015', name: '花蓮縣', region: '東部', typeLabel: '縣長' },
  { code: '10014', name: '臺東縣', region: '東部', typeLabel: '縣長' },
  { code: '10016', name: '澎湖縣', region: '離島', typeLabel: '縣長' },
  { code: '09020', name: '金門縣', region: '離島', typeLabel: '縣長' },
  { code: '09007', name: '連江縣', region: '離島', typeLabel: '縣長' }
];

const DEFAULT_VISIBLE_COLUMNS = {
  number: true,
  name: true,
  gender: true,
  votes: true,
  voteRate: true,
  party: true
};

const state = {
  counties: [],
  regions: [],
  selected: new Set(SIX_MUNICIPALITIES),
  results: new Map(),
  previousVotes: new Map(),
  searchQuery: '',
  autoRefresh: true,
  countdown: REFRESH_SECONDS,
  manualCooldown: 0,
  isFetching: false,
  columns: 'auto',
  sortBy: 'default',
  visibleColumns: { ...DEFAULT_VISIBLE_COLUMNS },
  columnMenuOpen: false,
  showOutline: true,
  sidebarCollapsed: false,
  sourceMode: 'local' // 'local' | 'worker' | 'static'
};

const els = {
  sidebar: document.getElementById('sidebar'),
  toggleSidebarBtn: document.getElementById('toggle-sidebar-btn'),
  countyGroups: document.getElementById('county-groups'),
  countySearch: document.getElementById('county-search'),
  selectedCountBadge: document.getElementById('selected-count-badge'),
  summarySelected: document.getElementById('summary-selected'),
  lastSyncText: document.getElementById('last-sync-text'),
  autoRefreshToggle: document.getElementById('auto-refresh-toggle'),
  countdownText: document.getElementById('countdown-text'),
  liveDot: document.getElementById('live-dot'),
  refreshNowBtn: document.getElementById('refresh-now-btn'),
  columnsSelect: document.getElementById('columns-select'),
  sortSelect: document.getElementById('sort-select'),
  columnPicker: document.getElementById('column-picker'),
  columnPickerBtn: document.getElementById('column-picker-btn'),
  columnPickerMenu: document.getElementById('column-picker-menu'),
  columnPickerList: document.getElementById('column-picker-list'),
  columnResetBtn: document.getElementById('column-reset-btn'),
  columnCountBadge: document.getElementById('column-count-badge'),
  outlineToggle: document.getElementById('outline-toggle'),
  cardsGrid: document.getElementById('cards-grid'),
  emptyState: document.getElementById('empty-state')
};

function loadPrefs() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return;
    const prefs = JSON.parse(raw);
    if (Array.isArray(prefs.selected)) {
      state.selected = new Set(prefs.selected);
    }
    if (prefs.columns) state.columns = prefs.columns;
    if (prefs.sortBy) state.sortBy = prefs.sortBy;
    if (prefs.visibleColumns && typeof prefs.visibleColumns === 'object') {
      for (const key of Object.keys(DEFAULT_VISIBLE_COLUMNS)) {
        if (typeof prefs.visibleColumns[key] === 'boolean') {
          state.visibleColumns[key] = prefs.visibleColumns[key];
        }
      }
    }
    if (typeof prefs.showOutline === 'boolean') state.showOutline = prefs.showOutline;
    if (typeof prefs.autoRefresh === 'boolean') state.autoRefresh = prefs.autoRefresh;
    if (typeof prefs.sidebarCollapsed === 'boolean') state.sidebarCollapsed = prefs.sidebarCollapsed;
  } catch {
    // Ignore invalid stored preferences
  }
}

function savePrefs() {
  try {
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        selected: [...state.selected],
        columns: state.columns,
        sortBy: state.sortBy,
        visibleColumns: state.visibleColumns,
        showOutline: state.showOutline,
        autoRefresh: state.autoRefresh,
        sidebarCollapsed: state.sidebarCollapsed
      })
    );
  } catch {
    // Ignore storage quota errors
  }
}

function formatNumber(n) {
  return Number(n || 0).toLocaleString('zh-TW');
}

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function getOrderedSelectedCodes() {
  return state.counties
    .map((c) => c.code)
    .filter((code) => state.selected.has(code));
}

function updateControlsUI() {
  els.columnsSelect.value = state.columns;
  els.sortSelect.value = state.sortBy;
  els.outlineToggle.checked = state.showOutline;
  els.autoRefreshToggle.checked = state.autoRefresh;
  els.sidebar.classList.toggle('collapsed', state.sidebarCollapsed);

  const colInputs = els.columnPickerList.querySelectorAll('input[data-col-key]');
  let activeCols = 0;
  for (const input of colInputs) {
    const checked = Boolean(state.visibleColumns[input.dataset.colKey]);
    input.checked = checked;
    if (checked) activeCols += 1;
  }
  els.columnCountBadge.textContent = `${activeCols}/${colInputs.length}`;
  els.columnPickerMenu.classList.toggle('hidden', !state.columnMenuOpen);
  els.columnPickerBtn.setAttribute('aria-expanded', state.columnMenuOpen ? 'true' : 'false');

  els.cardsGrid.className = 'cards-grid';
  if (state.columns !== 'auto') {
    els.cardsGrid.classList.add(`cols-${state.columns}`);
  }

  const total = state.counties.length || 22;
  const count = state.selected.size;
  els.selectedCountBadge.textContent = `${count} / ${total}`;
  els.summarySelected.textContent = `已選 ${count} 個縣市`;
  els.countdownText.textContent = state.autoRefresh ? `${state.countdown}s` : '暫停';
  els.liveDot.classList.toggle('paused', !state.autoRefresh);
  updateRefreshButtonUI();
}

function updateRefreshButtonUI() {
  if (state.isFetching) {
    els.refreshNowBtn.disabled = true;
    els.refreshNowBtn.textContent = '更新中...';
  } else if (state.manualCooldown > 0) {
    els.refreshNowBtn.disabled = true;
    els.refreshNowBtn.textContent = `請稍候 (${state.manualCooldown}s)`;
  } else {
    els.refreshNowBtn.disabled = false;
    els.refreshNowBtn.textContent = '立即更新';
  }
}

function normalizeTaiwanChars(str) {
  return String(str || '').trim().toLowerCase().replace(/台/g, '臺');
}

function renderSidebar() {
  const query = normalizeTaiwanChars(state.searchQuery);
  const groupsHtml = state.regions
    .map((region) => {
      const items = state.counties.filter(
        (c) => c.region === region && (!query || normalizeTaiwanChars(c.name).includes(query))
      );
      if (items.length === 0) return '';

      const allChecked = items.every((c) => state.selected.has(c.code));
      const checkboxesHtml = items
        .map((c) => {
          const isChecked = state.selected.has(c.code);
          return `
            <label class="county-checkbox ${isChecked ? 'checked' : ''}">
              <input type="checkbox" data-county-code="${c.code}" ${isChecked ? 'checked' : ''} />
              <span>${escapeHtml(c.name)}</span>
            </label>
          `;
        })
        .join('');

      return `
        <div class="region-group">
          <div class="region-header">
            <span>${escapeHtml(region)}</span>
            <button
              type="button"
              class="region-toggle-btn"
              data-region="${escapeHtml(region)}"
            >
              ${allChecked ? '取消本區' : '全選本區'}
            </button>
          </div>
          <div class="region-items">${checkboxesHtml}</div>
        </div>
      `;
    })
    .join('');

  els.countyGroups.innerHTML = groupsHtml || '<p class="subtitle">找不到符合的縣市</p>';
  updateControlsUI();
}

function getSortedResults() {
  const selectedCodes = getOrderedSelectedCodes();
  const items = selectedCodes.map((code) => {
    const existing = state.results.get(code);
    if (existing) return existing;
    const meta = state.counties.find((c) => c.code === code);
    return {
      code,
      name: meta?.name || code,
      typeLabel: meta?.typeLabel || '',
      reportedStations: 0,
      totalStations: 0,
      progressPct: 0,
      updatedAt: '載入中...',
      candidates: [],
      outline: null,
      loading: true
    };
  });

  if (state.sortBy === 'progress-desc') {
    items.sort((a, b) => (b.progressPct || 0) - (a.progressPct || 0));
  } else if (state.sortBy === 'progress-asc') {
    items.sort((a, b) => (a.progressPct || 0) - (b.progressPct || 0));
  } else if (state.sortBy === 'margin-asc') {
    const getMargin = (item) => {
      const c = item.candidates || [];
      if (c.length < 2) return Number.MAX_SAFE_INTEGER;
      return Math.abs((c[0].votes || 0) - (c[1].votes || 0));
    };
    items.sort((a, b) => getMargin(a) - getMargin(b));
  }

  return items;
}

function renderCards() {
  const items = getSortedResults();
  if (items.length === 0) {
    els.emptyState.classList.remove('hidden');
    els.cardsGrid.innerHTML = '';
    return;
  }

  els.emptyState.classList.add('hidden');

  els.cardsGrid.innerHTML = items
    .map((county) => {
      const maxVotes = county.candidates?.[0]?.votes || 0;
      const prevMap = state.previousVotes.get(county.code);

      const cols = state.visibleColumns;
      const candidatesHtml = (county.candidates || []).length > 0
        ? county.candidates
            .map((cand, idx) => {
              const widthPct = maxVotes > 0 ? Math.max(2, Math.round((cand.votes / maxVotes) * 1000) / 10) : 0;
              const prevVotes = prevMap?.get(cand.number);
              const delta = typeof prevVotes === 'number' && cand.votes > prevVotes
                ? cand.votes - prevVotes
                : 0;
              const isLeading = idx === 0 && cand.votes > 0;

              const leftParts = [];
              if (cols.number) {
                leftParts.push(`<span class="ballot-num">${escapeHtml(cand.number)}</span>`);
              }
              if (cols.name) {
                leftParts.push(`<span class="cand-name">${escapeHtml(cand.name)}</span>`);
              }
              if (cols.gender && cand.gender) {
                leftParts.push(`<span class="gender-badge">${escapeHtml(cand.gender)}</span>`);
              }
              if (cand.elected) {
                leftParts.push('<span class="elected-tag">當選</span>');
              }

              const rightParts = [];
              if (cols.votes) {
                if (delta > 0) {
                  rightParts.push(`<span class="vote-delta">+${formatNumber(delta)}</span>`);
                }
                rightParts.push(`<span class="vote-count">${formatNumber(cand.votes)}</span>`);
              }
              if (cols.voteRate) {
                rightParts.push(`<span class="vote-rate">${cand.voteRate.toFixed(2)}%</span>`);
              }

              const partyHtml = cols.party
                ? `
                  <div class="cand-sub">
                    <span class="party-pill">
                      <span class="party-dot party-${escapeHtml(cand.partyColor)}" aria-hidden="true"></span>
                      <span>${escapeHtml(cand.party)}</span>
                    </span>
                  </div>
                `
                : '';

              return `
                <div class="candidate-row ${isLeading ? 'leading' : ''}">
                  ${(leftParts.length > 0 || rightParts.length > 0) ? `
                    <div class="cand-top">
                      ${leftParts.length > 0 ? `<div class="cand-info">${leftParts.join('')}</div>` : ''}
                      ${rightParts.length > 0 ? `<div class="cand-votes">${rightParts.join('')}</div>` : ''}
                    </div>
                  ` : ''}
                  ${partyHtml}
                  <div class="cand-bar-track">
                    <div class="cand-bar-fill party-${escapeHtml(cand.partyColor)}" style="width: ${widthPct}%"></div>
                  </div>
                </div>
              `;
            })
            .join('')
        : `<p class="subtitle">${county.loading ? '正在從中選會抓取資料...' : '暫無候選人資料'}</p>`;

      const outlineHtml = state.showOutline && county.outline
        ? `
          <div class="card-footer">
            <span>投票率 <strong>${county.outline.turnoutRate.toFixed(2)}%</strong></span>
            <span>有效票 ${formatNumber(county.outline.validVotes)} · 無效票 ${formatNumber(county.outline.invalidVotes)}</span>
          </div>
        `
        : '';

      const errorHtml = county.error
        ? `<div class="card-error-banner">抓取失敗：${escapeHtml(county.error)}${county.stale ? '（顯示上次快取）' : ''}</div>`
        : '';

      return `
        <article class="county-card ${county.error ? 'has-error' : ''}">
          <header class="card-header">
            <div class="card-title-row">
              <div class="card-title-left">
                <h3 class="card-county-name">${escapeHtml(county.name)}</h3>
                <span class="type-badge">${escapeHtml(county.typeLabel)}</span>
              </div>
              <div class="card-header-right">
                <span class="cec-time" title="中選會資料更新時間">${escapeHtml(county.updatedAt || '—')}</span>
                <button
                  type="button"
                  class="card-close-btn"
                  data-remove-county="${escapeHtml(county.code)}"
                  title="從螢幕移除 ${escapeHtml(county.name)}"
                  aria-label="移除 ${escapeHtml(county.name)}"
                >✕</button>
              </div>
            </div>
            <div class="progress-row">
              <div class="progress-meta">
                <span>投開票所 ${formatNumber(county.reportedStations)} / ${formatNumber(county.totalStations)}</span>
                <span class="progress-pct">${Number(county.progressPct || 0).toFixed(1)}%</span>
              </div>
              <div class="progress-track">
                <div class="progress-fill" style="width: ${Math.min(100, county.progressPct || 0)}%"></div>
              </div>
            </div>
          </header>
          <div class="card-body">
            ${errorHtml}
            ${candidatesHtml}
          </div>
          ${outlineHtml}
        </article>
      `;
    })
    .join('');
}

async function fetchWithTimeout(url, options = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function fetchLatestResults({ force = false, manual = false } = {}) {
  const codes = getOrderedSelectedCodes();
  if (codes.length === 0) {
    renderCards();
    return;
  }

  state.isFetching = true;
  if (manual) {
    state.manualCooldown = MANUAL_REFRESH_COOLDOWN_SEC;
  }
  updateRefreshButtonUI();

  try {
    let payload;
    if (state.sourceMode === 'static') {
      const res = await fetchWithTimeout(`./data/latest.json?t=${Date.now()}`, { cache: 'no-store' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const snapshot = await res.json();
      const wanted = new Set(codes);
      payload = {
        fetchedAt: snapshot.fetchedAt,
        counties: (snapshot.counties || []).filter((c) => wanted.has(c.code))
      };
    } else {
      const params = new URLSearchParams({
        counties: codes.join(','),
        outline: state.showOutline ? '1' : '0'
      });
      if (force && state.sourceMode === 'local') {
        params.set('force', '1');
      }
      const base = state.sourceMode === 'worker' ? DEFAULT_WORKER_URL : '.';
      try {
        const res = await fetchWithTimeout(`${base}/api/results?${params.toString()}`, { cache: 'no-store' });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        payload = await res.json();
      } catch (workerErr) {
        if (state.sourceMode === 'worker') {
          const fallbackRes = await fetchWithTimeout(`./data/latest.json?t=${Date.now()}`, { cache: 'no-store' });
          if (!fallbackRes.ok) throw workerErr;
          const snapshot = await fallbackRes.json();
          const wanted = new Set(codes);
          state.sourceMode = 'static';
          payload = {
            fetchedAt: snapshot.fetchedAt,
            counties: (snapshot.counties || []).filter((c) => wanted.has(c.code))
          };
        } else {
          throw workerErr;
        }
      }
    }

    let hasError = false;
    for (const item of payload.counties || []) {
      const prev = state.results.get(item.code);
      if (prev && Array.isArray(prev.candidates) && prev.candidates.length > 0 && !item.error) {
        const prevVoteMap = new Map(prev.candidates.map((c) => [c.number, c.votes]));
        state.previousVotes.set(item.code, prevVoteMap);
      }
      if (item.error) hasError = true;
      state.results.set(item.code, item);
    }

    els.liveDot.classList.toggle('error', hasError);
    const syncedTime = new Date(payload.fetchedAt).toLocaleTimeString('zh-TW', { hour12: false });
    els.lastSyncText.textContent = state.sourceMode === 'static'
      ? `快照時間 ${syncedTime}`
      : `上次同步 ${syncedTime}`;
  } catch (err) {
    els.liveDot.classList.add('error');
    els.lastSyncText.textContent = `同步失敗：${err.message}`;
  } finally {
    state.isFetching = false;
    state.countdown = REFRESH_SECONDS;
    updateControlsUI();
    renderCards();
  }
}

function applySelectionChange() {
  savePrefs();
  renderSidebar();
  renderCards();
  const missing = getOrderedSelectedCodes().some((code) => !state.results.has(code));
  if (missing) {
    fetchLatestResults();
  }
}

function bindEvents() {
  els.toggleSidebarBtn.addEventListener('click', () => {
    state.sidebarCollapsed = !state.sidebarCollapsed;
    savePrefs();
    updateControlsUI();
  });

  els.countySearch.addEventListener('input', (e) => {
    state.searchQuery = e.target.value;
    renderSidebar();
  });

  els.countyGroups.addEventListener('change', (e) => {
    const input = e.target.closest('input[data-county-code]');
    if (!input) return;
    const code = input.dataset.countyCode;
    if (input.checked) state.selected.add(code);
    else state.selected.delete(code);
    applySelectionChange();
  });

  els.countyGroups.addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-region]');
    if (!btn) return;
    const region = btn.dataset.region;
    const regionItems = state.counties.filter((c) => c.region === region);
    const allSelected = regionItems.every((c) => state.selected.has(c.code));
    for (const c of regionItems) {
      if (allSelected) state.selected.delete(c.code);
      else state.selected.add(c.code);
    }
    applySelectionChange();
  });

  els.cardsGrid.addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-remove-county]');
    if (!btn) return;
    state.selected.delete(btn.dataset.removeCounty);
    applySelectionChange();
  });

  document.getElementById('btn-select-six').addEventListener('click', () => {
    state.selected = new Set(SIX_MUNICIPALITIES);
    applySelectionChange();
  });
  document.getElementById('empty-select-six').addEventListener('click', () => {
    state.selected = new Set(SIX_MUNICIPALITIES);
    applySelectionChange();
  });

  document.getElementById('btn-select-all').addEventListener('click', () => {
    state.selected = new Set(state.counties.map((c) => c.code));
    applySelectionChange();
  });
  document.getElementById('empty-select-all').addEventListener('click', () => {
    state.selected = new Set(state.counties.map((c) => c.code));
    applySelectionChange();
  });

  document.getElementById('btn-clear-all').addEventListener('click', () => {
    state.selected.clear();
    applySelectionChange();
  });

  els.columnsSelect.addEventListener('change', (e) => {
    state.columns = e.target.value;
    savePrefs();
    updateControlsUI();
  });

  els.sortSelect.addEventListener('change', (e) => {
    state.sortBy = e.target.value;
    savePrefs();
    renderCards();
  });

  els.columnPickerBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    state.columnMenuOpen = !state.columnMenuOpen;
    updateControlsUI();
  });

  els.columnPickerList.addEventListener('change', (e) => {
    const input = e.target.closest('input[data-col-key]');
    if (!input) return;
    state.visibleColumns[input.dataset.colKey] = input.checked;
    savePrefs();
    updateControlsUI();
    renderCards();
  });

  els.columnResetBtn.addEventListener('click', () => {
    state.visibleColumns = { ...DEFAULT_VISIBLE_COLUMNS };
    savePrefs();
    updateControlsUI();
    renderCards();
  });

  document.addEventListener('click', (e) => {
    if (state.columnMenuOpen && !els.columnPicker.contains(e.target)) {
      state.columnMenuOpen = false;
      updateControlsUI();
    }
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && state.columnMenuOpen) {
      state.columnMenuOpen = false;
      updateControlsUI();
    }
  });

  els.outlineToggle.addEventListener('change', (e) => {
    state.showOutline = e.target.checked;
    savePrefs();
    fetchLatestResults({ force: false });
  });

  els.autoRefreshToggle.addEventListener('change', (e) => {
    state.autoRefresh = e.target.checked;
    if (state.autoRefresh) state.countdown = REFRESH_SECONDS;
    savePrefs();
    updateControlsUI();
  });

  els.refreshNowBtn.addEventListener('click', () => {
    if (state.manualCooldown > 0 || state.isFetching) return;
    fetchLatestResults({ force: true, manual: true });
  });
}

function startPollingLoop() {
  setInterval(() => {
    if (state.manualCooldown > 0) {
      state.manualCooldown -= 1;
      updateRefreshButtonUI();
    }
    if (!state.autoRefresh || state.isFetching || state.selected.size === 0) return;
    state.countdown -= 1;
    if (state.countdown <= 0) {
      fetchLatestResults({ force: true });
    } else {
      els.countdownText.textContent = `${state.countdown}s`;
    }
  }, 1000);
}

async function loadMetadata() {
  const isLocalHost = location.hostname === '127.0.0.1' || location.hostname === 'localhost';
  if (isLocalHost) {
    try {
      const res = await fetchWithTimeout('./api/counties', { cache: 'no-store' });
      const ct = res.headers.get('content-type') || '';
      if (res.ok && ct.includes('application/json')) {
        state.sourceMode = 'local';
        return res.json();
      }
    } catch {
      // Fall through to default Worker
    }
  }

  if (DEFAULT_WORKER_URL) {
    try {
      const res = await fetchWithTimeout(`${DEFAULT_WORKER_URL}/api/counties`, { cache: 'no-store' });
      if (res.ok) {
        state.sourceMode = 'worker';
        return res.json();
      }
    } catch {
      // Fall through to static snapshot mode (GitHub Pages)
    }
  }

  state.sourceMode = 'static';
  try {
    const staticRes = await fetchWithTimeout('./data/counties.json', { cache: 'no-store' });
    if (staticRes.ok) return staticRes.json();
  } catch {
    // Fall through to built-in list
  }
  return { counties: FALLBACK_COUNTIES, regions: FALLBACK_REGIONS };
}

async function init() {
  loadPrefs();
  bindEvents();

  // Render sidebar & placeholder cards immediately using built-in county list
  state.counties = FALLBACK_COUNTIES;
  state.regions = FALLBACK_REGIONS;
  const validInitialCodes = new Set(state.counties.map((c) => c.code));
  state.selected = new Set([...state.selected].filter((code) => validInitialCodes.has(code)));
  renderSidebar();
  renderCards();

  try {
    const data = await loadMetadata();
    if (Array.isArray(data?.counties) && data.counties.length > 0) {
      state.counties = data.counties;
      state.regions = data.regions || FALLBACK_REGIONS;
      const validCodes = new Set(state.counties.map((c) => c.code));
      state.selected = new Set([...state.selected].filter((code) => validCodes.has(code)));
      renderSidebar();
    }
  } catch {
    state.sourceMode = 'static';
  }

  await fetchLatestResults();
  startPollingLoop();
}

init();
