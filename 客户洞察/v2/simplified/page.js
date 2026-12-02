(function () {
  'use strict';
  const M = window.InsightSimpleModel;
  const palette = window.AIQCChartPalette;
  const F = window.InsightScopeFilters;
  const D = window.InsightDateRange;
  const evidenceNavigation = window.InsightEvidenceNavigation;
  const returnToken = new URLSearchParams(window.location.search).get(evidenceNavigation.param);
  const savedEvidenceView = evidenceNavigation.read(returnToken)?.viewState;
  const entryState = window.history.state;
  const savedHistory = savedEvidenceView && entryState?.insightEvidence?.token === returnToken ? entryState.insightEvidence : null;
  let dateRange = null;
  let factoryFilters, reportCenter;
  const $ = id => document.getElementById(id);
  const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const pct = value => value === null ? '—' : value.toFixed(1) + '%';
  const num = value => Number(value).toLocaleString('zh-CN');
  const storageKey = 'voice-qc-insight-simple-draft-v1';
  const primaryEntry = document.body?.dataset.insightEntry === 'primary';
  // Add an entry only in this page's shell; the shared navigation and original route stay intact.
  const originalNav = document.querySelector('.nav-button[data-page="customer-insight"]');
  if (originalNav && !primaryEntry) {
    const simpleNav = originalNav.cloneNode(true);
    simpleNav.dataset.page = 'customer-insight-simple';
    simpleNav.dataset.href = new URL('./index.html', window.location.href).href;
    simpleNav.querySelector('.nav-text').textContent = '客户洞察 V2';
    originalNav.classList.remove('active'); originalNav.removeAttribute('aria-current');
    originalNav.insertAdjacentElement('afterend', simpleNav);
  }
  let scope = M.defaults(), workspace = 'customers', compare = false, dimension = 'resistance', byRegion = false;
  let profileView = 'chart', orgView = 'cards', orgMetric = 'local';
  let expandedOrgs = new Set(), expandedOrgTree = new Set();
  let orgTreePaths = [];
  let expandedProfiles = new Set();
  let result, rows = [], selected = null, evidencePage = 1, evidenceGroup = 'all', completion = 'all', reviewed = new Set(), groupDraft;
  let evidenceOrigin, activeEvidenceReturn;
  let drillState = null, drillView = null, activeResult;
  let customerView = 'overview', summaryExpanded = false, actionSort = 'asc';
  const twoColumnProfileGrid = window.matchMedia('(max-width: 1000px)');
  const oneColumnProfileGrid = window.matchMedia('(max-width: 540px)');
  const summaryRows = 2;
  const fourColumnSummaryWidth = 1130;
  const differenceCardMinWidth = 252, summaryCardGap = 12;
  let summaryBatch = 0, summaryColumns = 3;
  let unmountProfileRotation, stopProfileSummaryMotion, stopProfileTagMotion, unmountProfileDonuts;
  const profileDisclosureTiming = { duration: 280, easing: 'cubic-bezier(0.22, 1, 0.36, 1)', fill: 'both' };
  const pageSizes = [10, 20, 50];
  const actionPager = { page: 1, size: 10 }, leadPager = { page: 1, size: 10 }, orgPager = { page: 1, size: 10 };
  let activePager = null;
  const sortedActions = () => rows.map((row, index) => ({ row, index })).sort((a, b) => {
    const left = a.row.completion, right = b.row.completion;
    if (left == null || right == null) return (left == null) - (right == null) || a.index - b.index;
    return (actionSort === 'desc' ? right - left : left - right) || a.index - b.index;
  });
  const profileOrder = [
    'driver', 'decision', 'occupation', 'intent_model', 'trade_in', 'test_drive',
    'scenario', 'timing', 'need', 'budget', 'resistance', 'payment', 'competitor',
    'product_positive', 'product_negative', 'product_neutral'
  ];
  // Append new models here so regrouping a brand's filter options never changes an existing color.
  const modelColorOrder = [
    'AION V', 'AION Y Plus', 'AION S Plus', 'AION RT', 'AION UT',
    '传祺 E9', '传祺 M8', '传祺 GS8', '传祺 ES9'
  ];
  const profileColors = new Map(profileOrder.map(key => {
    const names = key === 'intent_model'
      ? modelColorOrder
      : [M.topics.online, M.topics.offline].flatMap(stage => (stage[key]?.topics ?? []).map(topic => topic.name));
    return [key, palette.categoryMap(names)];
  }));
  const availableProfileKeys = () => profileOrder.filter(key => M.topics[scope.stage][key]);
  const isProfileOverview = () => workspace === 'customers' && customerView === 'overview' && !drillState;
  const historySession = savedHistory ? entryState.insight.session : String(Date.now());
  const visits = [], workspaceViews = new Map();
  let visitIndex = 0, currentView, pendingReturn, returnPath = [];
  const canGroupByRegion = () => scope.organizationDimension !== 'geography'
    && !['region', 'zone', 'store'].some(key => scope.filters?.[key]?.length);
  const entryKey = (...parts) => `data-analysis-entry="${esc(JSON.stringify(parts))}"`;
  const rowEntry = row => row.organization ? entryKey('organization', row.organization.id) : entryKey('analysis', row.id);
  const organizationStep = ({ level, id, name, storeId }) => ({ level, id, name, storeId });
  const drillRootLabel = () => factoryFilters?.summary() ?? F.summary(F.create(M, scope));
  let draft = { items: [], sales: '', operations: '', owner: '', reviewDate: '' };
  let draftSaveTimer;
  try {
    const stored = JSON.parse(localStorage.getItem(storageKey) || 'null');
    if (stored && Array.isArray(stored.items)) draft = { ...draft, ...stored, items: stored.items.filter(i => i && typeof i.name === 'string' && Array.isArray(i.evidence)).slice(0, 30) };
  } catch { /* A disabled or malformed local store must not prevent analysis. */ }
  const notify = (message, kind = 'info') => window.PlatformToast.show(message, { kind });
  function select(id, label, value, options) {
    const current = options.find(o => o[0] === String(value));
    return `<div class="badge-field-filter badge-field-filter-select ci-select" data-select="${id}"><span>${esc(label)}</span><button class="session-select-trigger" type="button" aria-label="${esc(label)}：${esc(current?.[1] || value)}" aria-haspopup="listbox" aria-expanded="false" aria-controls="${id}Menu"><strong>${esc(current?.[1] || value)}</strong><i class="session-select-caret" aria-hidden="true"></i></button><div class="session-menu-panel badge-field-select-menu" id="${id}Menu" role="listbox" aria-label="${esc(label)}" hidden>${options.map(([key, name, group]) => `<button class="session-menu-option${key === String(value) ? ' active' : ''}" type="button" role="option" aria-selected="${key === String(value)}" data-value="${esc(key)}"><span>${esc(name)}</span>${group ? `<em>${esc(group)}</em>` : ''}</button>`).join('')}</div></div>`;
  }
  function closeAnalysisMenus() {
    dateRange = null;
    if ($('dateMenu')) { $('dateMenu').hidden = true; $('dateMenu').replaceChildren(); }
    document.querySelectorAll('.ci-select').forEach(control => {
      control.classList.remove('is-open');
      const trigger = control.querySelector('.session-select-trigger, .session-date-trigger');
      trigger?.setAttribute('aria-expanded', 'false');
      const menu = control.querySelector('.session-menu-panel');
      if (menu) menu.hidden = true;
    });
  }
  function closeMenus() {
    factoryFilters?.closeMenu();
    closeAnalysisMenus();
  }
  function scopeText(s = scope, includeGroups = compare, includeDrill = true) {
    const filterScope = s === scope ? drillRootLabel() : F.summary(F.create(M, s));
    return `${includeGroups ? `${M.templates[s.template].label} vs ${M.templates[s.comparisonTemplate].label}` : M.templates[s.template].label} · ${filterScope}\n线索下发日期 ${D.label(s)} · ${M.ageLabel(s.minAgeDays)}\n数据截至 ${M.snapshotAt.replace('T', ' ')}\n语音证据场景：${s.scenes.map(k => M.sceneLabels[k]).join('、') || '未选择'}${includeDrill && drillState ? `\n分析项：${drillState.targetName}\n组织路径：${drillState.path.map(p => p.name).join(' / ') || drillRootLabel()}` : ''}`;
  }
  function renderTemplates() {
    $('analysisTemplates').innerHTML = select('leadStatus', '分析人群', scope.template, Object.entries(M.templates).map(([key, state]) => [key, state.label]));
    $('templateDescription').textContent = M.dispatchExplanation(scope);
  }
  function selectTemplate(value) {
    if (!Object.hasOwn(M.templates, value)) return;
    compare = false; closeMenus();
    updateScope({ template: value, comparisonTemplate: M.templates[value].defaultReference });
    document.querySelector('[data-select="leadStatus"] .session-select-trigger')?.focus({ preventScroll: true });
  }
  function renderFilters() {
    const dateLabel = D.label(scope);
    const dateControl = D.isAllTime(scope)
      ? `<div class="fo-date-root"><button type="button" class="session-date-trigger" id="dateTrigger" aria-controls="dateMenu" aria-label="线索下发时间：${esc(dateLabel)}" aria-haspopup="dialog" aria-expanded="false"><strong>${esc(dateLabel)}</strong><span class="session-date-icon" aria-hidden="true"></span></button></div>`
      : window.__dateFilterComponentUtils.renderDateRangeControlMarkup({
        currentValue: 'custom', startLabel: scope.start, endLabel: scope.end, dataNamespace: 'range',
        rootClassName: 'fo-date-root', triggerLabel: `线索下发时间：${dateLabel}`, triggerId: 'dateTrigger', menuId: 'dateMenu'
      });
    $('mainFilters').innerHTML = `<div class="badge-field-filter ci-select fo-date-control" data-select="dates"><span>线索下发时间</span>${dateControl}<div id="dateMenu" role="dialog" aria-label="选择线索下发时间" hidden></div></div>`
      + `<div id="analysisTemplates">${select('leadStatus', '分析人群', scope.template, Object.entries(M.templates).map(([key, state]) => [key, state.label]))}</div>`;
    const root = $('insightScopeFilters');
    if (root?.ownerDocument) {
      if (!factoryFilters) factoryFilters = window.InsightFactoryFilters.mount({
        root, businessRoot: $('insightBusinessFilters'), M, getScope: () => scope,
        initiallyCollapsed: !savedEvidenceView?.filtersExpanded,
        onChange: patch => updateScope(patch), onReset: reset, onBeforeOpen: closeAnalysisMenus
      });
      else factoryFilters.sync(scope);
    }
  }

  function renderDateRange(focusDay) {
    if (!dateRange) return;
    const host = $('dateMenu');
    host.innerHTML = dateRange.render(focusDay);
    host.hidden = false;
    const panel = host.firstElementChild;
    const control = host.closest('.ci-select');
    const bounds = control.getBoundingClientRect();
    const below = window.innerHeight - bounds.bottom - 16, above = bounds.top - 16;
    const opensAbove = below < 280 && above > below;
    panel.style.maxHeight = Math.max(120, opensAbove ? above : below) + 'px';
    if (opensAbove) { panel.style.top = 'auto'; panel.style.bottom = 'calc(100% + 6px)'; }
    const rect = panel.getBoundingClientRect();
    const left = Math.max(12, Math.min(bounds.left, window.innerWidth - rect.width - 12));
    panel.style.left = Math.round(left - bounds.left) + 'px';
    if (focusDay) panel.querySelector(`[data-range-value="${focusDay}"]`)?.focus({ preventScroll: true });
  }
  function openDateRange() {
    closeMenus();
    dateRange = D.create({ start: scope.start, end: scope.end, min: M.minimumDispatchDate, max: M.cutoff });
    $('dateTrigger').setAttribute('aria-expanded','true');
    document.querySelector('[data-select="dates"]')?.classList.add('is-open');
    renderDateRange();
    $('dateMenu').querySelector('[data-range-field="startDate"]').focus({ preventScroll: true });
  }
  function commitDateRange() {
    const range = dateRange?.selectedRange();
    if (!range) return;
    closeMenus(); updateScope(range); $('dateTrigger').focus({ preventScroll: true });
  }

  function render({ playProfileIntro = false } = {}) {
    result = M.query(scope, compare);
    scope = result.scope;
    $('filterError').hidden = !result.errors.length;
    $('filterError').textContent = result.errors.join(' ');
    renderTemplates();
    const emptyNote = $('emptyState').querySelector('p');
    if (emptyNote) emptyNote.textContent = result.records.length && !result.coverage.ready ? '当前人群有线索，但暂无所选场景的可分析结果。请调整业务场景。' : '请调整线索下发日期、到店情况或范围。';
    document.querySelectorAll('[data-workspace]').forEach(button => {
      const active = button.dataset.workspace === workspace;
      button.classList.toggle('active', active); button.setAttribute('aria-selected', String(active)); button.tabIndex = active ? 0 : -1;
    });
    const analysisPanel = $('analysisPanel');
    const drilldown = !isProfileOverview() && !!(drillState || currentView.parent);
    const organizationAnalysis = workspace === 'customers' && !compare && !!drillState?.organizationMode;
    analysisPanel.setAttribute('aria-labelledby', workspace === 'customers' ? 'customerTab' : 'actionTab');
    analysisPanel.classList.toggle('ci-drill-card', drilldown);
    $('analysisHeader').classList.toggle('table-headbar', drilldown);
    $('analysisHeader').classList.toggle('session-list-table-headbar', drilldown);
    $('comparePanel').hidden = !compare;
    const compareButton = $('toggleCompare');
    $('toggleCompareLabel').textContent = compare ? '调整对比客群' : '客群对比分析';
    compareButton.disabled = false;
    compareButton.title = '';
    compareButton.setAttribute('aria-expanded', String(compare));
    $('groupSummary').textContent = `A · ${M.templates[scope.template].label} ${num(result.a.length)} 条 ｜ B · ${M.templates[scope.comparisonTemplate].label} ${num(result.b.length)} 条`;
    $('groupSummary').title = `对比统一排除两组重叠线索 ${result.overlapCount} 条；其余条件相同。`;
    const controls = $('analysisControls');
    controls.classList.toggle('badge-detail-table-actions', drilldown);
    controls.innerHTML = workspace === 'customers'
      ? (isProfileOverview() ? '' : `<button class="btn ghost${drilldown ? ' badge-detail-table-action' : ''}" type="button" data-profile-home>返回画像总览</button>` + (drillState || !canGroupByRegion() ? '' : `<button class="btn ghost" id="byRegion" type="button" aria-pressed="${byRegion}">${byRegion ? '查看总体' : '按区域查看'}</button>`))
      : '';
    $('analysisTitle').textContent = workspace === 'customers' ? `${M.templates[scope.template].label} · ${M.topics[scope.stage][dimension].label}${compare ? '对比' : '分布'}` : `${M.templates[scope.template].label} · SOP分析`;
    $('analysisDescription').textContent = workspace === 'customers' ? '先看分布，再点开条目核实样本；不预设问题结论。' : '查看适用范围和动作执行情况。';
    $('analysisContext').textContent = `当前筛选：${drillRootLabel()} · ` + (compare ? `A：${M.templates[scope.template].label}（${num(result.a.length)}条） ｜ B：${M.templates[scope.comparisonTemplate].label}（${num(result.b.length)}条） · 重叠${result.overlapCount}条已从两组排除` : `当前人群${num(result.records.length)}条 · 客户标签分析分母${num(result.coverage.ready)}条可分析线索 · 按线索ID去重`);
    $('analysisContext').hidden = !drilldown;
    drillView = drillState ? M.drill(result, drillState, drillState.path) : null;
    activeResult = drillView ? drillView.result : result;
    rows = !result.records.length ? [] : drillView ? drillView.children.map(group => ({ ...group.summary, organization: group, displayName: group.name })) : workspace === 'customers' ? M.distribution(result, dimension, byRegion) : M.actions(result);
    renderDrillNavigation(drilldown);
    if (drillState) {
      $('analysisTitle').textContent = `${drillState.targetName} · ${drillView.levelLabel}${drillView.level === 'leads' ? '明细' : '分布'}`;
      $('analysisDescription').textContent = drillView.level === 'leads' ? (workspace === 'actions' ? '仅展示当前分析项和组织路径内的线索。' : '仅展示当前分析项和组织路径内的线索，点击查看对应证据。') : '点击下一级组织继续定位，路径与顶部筛选保持一致。';
      $('analysisContext').textContent = `顶部筛选：${drillRootLabel()}${drillState.path.length ? ' · 下钻：' + drillState.path.map(p => p.name).join(' / ') : ''} · 线索下发时间 ${D.label(scope)} · 当前组织范围 ${num(activeResult.records.length)} 条线索${compare ? ` · A ${num(activeResult.a.length)} / B ${num(activeResult.b.length)}` : ''} · ${workspace === 'customers' ? '提及' : '适用'} ${num(drillView.summary?.count || 0)} 条`;
    }
    if (isProfileOverview()) {
      $('analysisTitle').textContent = `${M.templates[scope.template].label} · 客户画像总览`;
      $('analysisDescription').textContent = '查看客户画像分布，点击标签继续下钻。';
    }
    renderProfileOverview(playProfileIntro);
    const pagedActions = workspace === 'actions' && !drillState;
    const sopOverview = pagedActions && !compare;
    const useTableCard = sopOverview || drilldown;
    analysisPanel.classList.toggle('card', useTableCard);
    analysisPanel.classList.toggle('table-card', useTableCard);
    analysisPanel.classList.toggle('badge-detail-table-card', useTableCard);
    const leaf = drillView?.level === 'leads';
    const showLeadEvidence = leaf && workspace === 'customers' && drillState.organizationMode !== 'all';
    const tableWrap = $('analysisTableWrap');
    tableWrap.classList.toggle('ci-lead-table-wrap', leaf);
    tableWrap.classList.toggle('has-fixed-action-column', useTableCard && (!leaf || showLeadEvidence));
    const leads = leaf && drillState.organizationMode === 'all' ? activeResult.records : drillView?.leads;
    if (leaf) renderLeads(leads, showLeadEvidence);
    else if (sopOverview) renderSopTable(pageItems(sortedActions(), actionPager));
    else renderAnalysisTable();
    renderComparisonChart();
    if (pagedActions && rows.length) renderPagination(actionPager, rows.length);
    renderOrganizationDrill(organizationAnalysis);
    renderActionOrganizationDrill();
    $('emptyState').hidden = leaf ? leads.length > 0 : drillState?.organizationMode && !compare ? true : rows.length > 0 && result.records.length > 0;
    $('analysisRows').hidden = result.records.length === 0;
    if (isProfileOverview()) {
      $('analysisTableWrap').hidden = true;
      $('compareVisual').hidden = true;
    }
  }
  function renderAnalysisTable() {
    const heads = workspace === 'customers'
      ? [drillView ? drillView.levelLabel : '客户标签', ...(!drillView && byRegion ? ['区域'] : []), '提及线索', ...(compare ? ['A 组占比', 'B 组占比', '差异（A−B）'] : ['提及占比']), '操作']
      : [drillView ? drillView.levelLabel : 'SOP', '适用线索', ...(compare ? ['A / B 完成率'] : ['动作完成率']), 'SOP 合格率', ...(compare ? ['A 组结果率¹'] : []), '操作'];
    $('analysisHead').innerHTML = `<tr>${heads.map(h => `<th scope="col">${h}</th>`).join('')}</tr>`;
    $('analysisRows').innerHTML = rows.map((row, index) => {
      const details = `<button class="ci-text" type="button" data-start-drill="${index}" ${rowEntry(row)} aria-label="下钻分析${esc(row.displayName || row.name)}">${workspace === 'actions' ? '下钻' : '下钻分析'}</button>`;
      if (workspace === 'customers') return `<tr><td><strong>${esc(row.displayName || row.name)}</strong><small>${esc(drillView ? drillState.targetName : row.sub)}</small></td>${!drillView && byRegion ? `<td>${esc(row.region)}</td>` : ''}<td>${num(row.count)}<small>分母 ${num(row.denominator)} 条</small></td>${compare ? `<td>${pct(row.aRate)}<small>${row.aCount}/${row.aTotal}</small></td><td>${pct(row.bRate)}<small>${row.bCount}/${row.bTotal}</small></td><td class="ci-blue">${row.delta === null ? '—' : `${row.delta > 0 ? '+' : ''}${row.delta.toFixed(1)} pp`}</td>` : `<td><span class="ci-bar-value"><strong>${pct(row.share)}</strong><span class="ci-bar" aria-hidden="true"><i style="width:${row.share || 0}%"></i></span></span></td>`}<td>${details}</td></tr>`;
      return `<tr><td><strong>${esc(row.displayName || row.name)}</strong></td><td>${num(row.count)}<small>完成 ${num(row.done)} / 未完成 ${num(row.missed)}</small></td><td>${compare ? `${pct(row.aRate)} / ${pct(row.bRate)}` : pct(row.completion)}</td><td>${pct(row.qualified)}</td>${compare ? `<td>${pct(row.resultDone)} / ${pct(row.resultMissed)}<small>完成 / 未完成动作</small></td>` : ''}<td>${details}</td></tr>`;
    }).join('');
  }
  function renderProfileDirectory(playIntro = false) {
    const directory = $('profileDirectory');
    stopProfileSummaryMotion?.();
    unmountProfileRotation?.();
    $('reportButtonParking').appendChild($('generateReport'));
    directory.innerHTML = renderProfileSummary();
    directory.querySelector('.ci-summary-heading')?.appendChild($('generateReport'));
    const rotation = directory.querySelector('[data-profile-rotation]');
    unmountProfileRotation = rotation ? window.InsightProfileRotation.mount(rotation, {
      index: summaryBatch,
      onIndexChange: index => { summaryBatch = index; }
    }) : null;
    if (!playIntro || compare || !window.ListSummaryCounters) return;
    const batch = directory.querySelector('[data-profile-batch][aria-hidden="false"], #profileSummaryCards > .ci-highlight-grid');
    if (!batch) return;
    const metrics = [...batch.querySelectorAll('[data-profile-summary-percent]')].map(value => ({
      node: value.firstElementChild,
      value: Number.parseFloat(value.dataset.profileSummaryPercent),
      decimals: 1
    }));
    window.ListSummaryCounters.update('insight-profile-summary', metrics, { root: batch, once: true });
  }
  function toggleProfileSummary() {
    const previous = $('profileSummaryCards');
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
    const animateHeight = previous?.animate && !reducedMotion.matches;
    const fromHeight = animateHeight ? previous.getBoundingClientRect().height : 0;
    const closingGrid = animateHeight && summaryExpanded ? previous.firstElementChild : null;

    summaryExpanded = !summaryExpanded;
    renderProfileDirectory();
    const button = $('profileDirectory').querySelector('[data-summary-expand]');
    button?.focus({ preventScroll: true });
    const cards = $('profileSummaryCards');
    if (!cards || !button) return;

    function keepToggleVisible() {
      if (!summaryExpanded && document.activeElement === button) {
        button.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'instant' });
      }
    }

    const toHeight = animateHeight ? cards.getBoundingClientRect().height : fromHeight;
    if (fromHeight === toHeight) {
      keepToggleVisible();
      return;
    }

    cards.classList.add('is-resizing');
    if (closingGrid) {
      // Keep the departing rows visible through the resize and outside keyboard navigation.
      closingGrid.inert = true;
      closingGrid.setAttribute('aria-hidden', 'true');
      closingGrid.classList.add('ci-profile-closing-grid');
      cards.appendChild(closingGrid);
    }
    const animation = cards.animate([{ height: `${fromHeight}px` }, { height: `${toHeight}px` }], profileDisclosureTiming);

    function stop() {
      reducedMotion.removeEventListener('change', finish);
      animation.onfinish = null;
      animation.cancel();
      closingGrid?.remove();
      cards.classList.remove('is-resizing');
      stopProfileSummaryMotion = null;
    }
    function finish() {
      stop();
      keepToggleVisible();
    }
    stopProfileSummaryMotion = stop;
    animation.onfinish = finish;
    reducedMotion.addEventListener('change', finish);
  }
  function profileSummaryWidth(directory) {
    const style = getComputedStyle(directory);
    const insets = [style.paddingLeft, style.paddingRight, style.borderLeftWidth, style.borderRightWidth];
    return directory.getBoundingClientRect().width - insets.reduce((sum, inset) => sum + Number.parseFloat(inset), 0);
  }
  function profileColumnsForWidth(width) {
    const columns = width >= fourColumnSummaryWidth ? 4 : oneColumnProfileGrid.matches ? 1 : twoColumnProfileGrid.matches ? 2 : 3;
    if (!compare) return columns;
    const fittingColumns = Math.floor((width + summaryCardGap) / (differenceCardMinWidth + summaryCardGap));
    return Math.max(1, Math.min(columns, fittingColumns));
  }
  function setProfileSummaryColumns(directory, columns, anchorOffset = 0) {
    directory.style.setProperty('--profile-summary-columns', String(columns));
    if (columns === summaryColumns) return;
    const anchor = summaryBatch * summaryColumns * summaryRows + anchorOffset;
    summaryBatch = Math.floor(anchor / (columns * summaryRows));
    summaryColumns = columns;
  }
  function resizeProfileBatches(width) {
    if (!isProfileOverview() || width <= 0) return;
    const columns = profileColumnsForWidth(width);
    const directory = $('profileDirectory');
    if (columns === summaryColumns) return;
    const active = document.activeElement;
    const currentCards = Array.from(directory.querySelectorAll('[data-profile-batch][aria-hidden="false"] .ci-highlight-card'));
    const activeOffset = currentCards.indexOf(active);
    setProfileSummaryColumns(directory, columns, Math.max(activeOffset, 0));
    if (summaryExpanded) return;
    const controlAttribute = directory.contains(active) && ['data-profile-batch-step', 'data-summary-expand', 'id']
      .find(name => active.hasAttribute(name));
    const focusSelector = activeOffset >= 0
      ? `[data-profile-batch][aria-hidden="false"] [data-profile-dimension="${active.dataset.profileDimension}"]`
      : controlAttribute && `[${controlAttribute}="${active.getAttribute(controlAttribute)}"]`;
    renderProfileDirectory();
    if (focusSelector) directory.querySelector(focusSelector)?.focus({ preventScroll: true });
  }
  function renderProfileCohortLegend(withCounts = false) {
    return [['a', scope.template, result.a], ['b', scope.comparisonTemplate, result.b]].map(([key, template, records]) =>
      `<span class="ci-cohort-legend-item"><i class="ci-series-${key}" aria-hidden="true"></i><span class="ci-cohort-legend-copy"><strong>${key.toUpperCase()} 组</strong>${esc(M.templates[template].label)}${withCounts ? `<small> · ${num(records.filter(r => r.analysisReady).length)} 条可分析</small>` : ''}</span></span>`
    ).join('');
  }

  function renderProfileOverview(playIntro) {
    const directory = $('profileDirectory'), board = $('profileOverview');
    stopProfileTagMotion?.();
    unmountProfileDonuts?.();
    unmountProfileDonuts = null;
    directory.hidden = !isProfileOverview();
    board.hidden = !isProfileOverview();
    $('analysisHeader').hidden = isProfileOverview();
    if (!isProfileOverview()) {
      stopProfileSummaryMotion?.();
      unmountProfileRotation?.();
      unmountProfileRotation = null;
      return;
    }
    setProfileSummaryColumns(directory, profileColumnsForWidth(profileSummaryWidth(directory)));
    renderProfileDirectory(playIntro);
    const legend = compare ? renderProfileCohortLegend(true) : '';
    const views = [['chart', '图表'], ['list', '列表']];
    board.innerHTML = `<div class="ci-profile-view-toolbar dimension-switcher">
      <div class="ci-profile-toolbar-heading"><h3>画像明细</h3><div class="ci-profile-legend ci-cohort-legend" role="group" aria-label="客群图例">${legend}</div></div>
      <div class="dimension-switcher__tabs" role="tablist" aria-label="画像展示方式">
        <span class="dimension-switcher__indicator" aria-hidden="true"><span class="dimension-switcher__indicator-labels">${views.map(([, label]) => `<span>${label}</span>`).join('')}</span></span>
        ${views.map(([value, label]) => `<button id="profile-view-${value}" type="button" class="dimension-switcher__tab" role="tab" data-profile-view="${value}" aria-controls="profileViewPanel">${label}</button>`).join('')}
      </div>
    </div><div class="ci-profile-grid" id="profileViewPanel" role="tabpanel"></div>`;
    renderProfileView({ playIntro });
  }
  function renderProfileView({ playIntro = false, animateSwitch = false } = {}) {
    const board = $('profileOverview'), panel = $('profileViewPanel');
    stopProfileTagMotion?.();
    unmountProfileDonuts?.();
    board.classList.toggle('ci-profile-list-view', profileView === 'list');
    panel.classList.toggle('animate-view-entry', animateSwitch);
    board.querySelectorAll('[data-profile-view]').forEach(tab => {
      const selected = tab.dataset.profileView === profileView;
      tab.setAttribute('aria-selected', String(selected));
      tab.tabIndex = selected ? 0 : -1;
      if (selected) panel.setAttribute('aria-labelledby', tab.id);
    });
    panel.innerHTML = availableProfileKeys().map(profileCard).join('');
    unmountProfileDonuts = window.InsightProfileDonut.mount(panel, { playIntro: playIntro || animateSwitch });
  }
  function toggleProfileTags(control, allowMotion) {
    const key = control.dataset.profileExpand;
    const previous = control.closest('.ci-profile-card');
    const opening = !expandedProfiles.has(key);
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
    const animate = allowMotion && !reducedMotion.matches && typeof control.animate === 'function';
    const previousGroup = animate ? previous.querySelector('.ci-profile-extra-rows') : null;
    const currentHeight = previousGroup?.getBoundingClientRect().height;
    const fromArrow = animate ? getComputedStyle(control.querySelector('svg')).transform : '';
    const departing = animate && !opening ? Array.from(previous.querySelectorAll('[data-profile-drill]')).slice(5) : [];
    const shareList = previous.classList.contains('ci-profile-share-list');
    const shareItems = '.ci-pie-item > :is(span:not(.ci-pie-share-track), strong), .ci-pie-share-track > span';
    const currentShareStyles = shareList && previousGroup ? Array.from(previousGroup.querySelectorAll(shareItems), item => {
      const { opacity, transform } = getComputedStyle(item);
      const scale = transform === 'none' ? 1 : new DOMMatrixReadOnly(transform).a;
      return { opacity, transform: `scaleX(${scale})` };
    }) : [];

    stopProfileTagMotion?.();
    if (opening) expandedProfiles.add(key);
    else expandedProfiles.delete(key);
    renderProfileView();

    const card = $('profile-card-' + key), button = card.querySelector('[data-profile-expand]');
    button?.focus({ preventScroll: true });

    function keepToggleVisible() {
      if (!opening && document.activeElement === button) {
        button.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'instant' });
      }
    }
    if (!animate) {
      keepToggleVisible();
      return;
    }

    const list = card.querySelector('.ci-pie-list, .ci-profile-bars');
    const extraRows = opening ? Array.from(list.querySelectorAll('[data-profile-drill]')).slice(5) : departing;
    const group = document.createElement('div');
    group.className = 'ci-profile-extra-rows';
    if (!opening) {
      group.inert = true;
      group.setAttribute('aria-hidden', 'true');
    }
    // Keep departing rows in the layout until the card has finished shrinking.
    list.insertBefore(group, list.querySelector('.ci-pie-other'));
    group.append(...extraRows);
    const naturalHeight = group.getBoundingClientRect().height;
    const fromHeight = currentHeight ?? (opening ? 0 : naturalHeight);
    const toHeight = opening ? naturalHeight : 0;
    // Ease into the shrink so the retracting bars stay visible as it starts.
    const heightTiming = !opening && shareList
      ? { ...profileDisclosureTiming, easing: 'cubic-bezier(0.55, 0.08, 0.8, 1)' }
      : profileDisclosureTiming;
    const heightMotion = group.animate([{ height: `${fromHeight}px` }, { height: `${toHeight}px` }], heightTiming);
    const arrow = button.querySelector('svg');
    const arrowMotion = arrow.animate([{ transform: fromArrow }, { transform: getComputedStyle(arrow).transform }], profileDisclosureTiming);
    const shareMotions = shareList ? Array.from(group.querySelectorAll(shareItems), (item, index) => {
      const bar = item.matches('.ci-pie-share-track > span');
      const property = bar ? 'transform' : 'opacity';
      const visible = bar ? 'scaleX(1)' : 1;
      const hidden = bar ? 'scaleX(0)' : opening ? 0.25 : 0;
      const start = currentShareStyles[index]?.[property] ?? (opening ? hidden : visible);
      return item.animate([{ [property]: start }, { [property]: opening ? visible : hidden }], profileDisclosureTiming);
    }) : [];

    function stop() {
      reducedMotion.removeEventListener('change', finish);
      heightMotion.onfinish = null;
      heightMotion.cancel();
      arrowMotion.cancel();
      shareMotions.forEach(motion => motion.cancel());
      if (opening) group.replaceWith(...group.childNodes);
      else group.remove();
      stopProfileTagMotion = null;
    }
    function finish() {
      stop();
      keepToggleVisible();
    }
    stopProfileTagMotion = stop;
    heightMotion.onfinish = finish;
    reducedMotion.addEventListener('change', finish);
  }
  function selectProfileView(tab, withMotion) {
    if (tab.dataset.profileView !== profileView) {
      tab.closest('.ci-profile-view-toolbar').classList.toggle('animate-selection', withMotion);
      profileView = tab.dataset.profileView;
      renderProfileView({ animateSwitch: withMotion });
    }
    tab.focus({ preventScroll: true });
  }
  function renderProfileSummaryCard({ key, name, description, metric, title }) {
    const label = esc(M.topics[scope.stage][key].label);
    const tag = esc(name);
    return `<button type="button" class="ci-highlight-card" data-profile-dimension="${key}"
      aria-label="${label}，${tag}，${esc(description)}，查看画像明细"${title ? ` title="${esc(title)}"` : ''}>
      <img class="ci-highlight-icon" src="./simplified/profile-icons/${key}.png?v=20261123-insight-profile-icons-v2" width="48" height="48" alt="">
      <span class="ci-highlight-body">
        <span class="ci-highlight-title" title="${label}">${label}</span>
        <span class="ci-highlight-name" title="${tag}">${tag}</span>
      </span>
      <span class="ci-highlight-divider" aria-hidden="true"></span>
      <span class="ci-highlight-metric">${metric}</span>
    </button>`;
  }

  function renderProfileSummary() {
    const keys = availableProfileKeys();
    if (compare) {
      const ranked = keys.map(key => ({ key, row: M.distribution(result, key).filter(row => Number.isFinite(row.delta)).sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta) || b.count - a.count)[0] }))
        .filter(item => item.row)
        .sort((a, b) => Math.abs(b.row.delta) - Math.abs(a.row.delta));
      const groupA = M.templates[scope.template].label, groupB = M.templates[scope.comparisonTemplate].label;
      const cards = ranked.map(({ key, row }) => {
        const direction = row.delta === 0 ? '两组持平' : row.delta > 0 ? 'A 组更高' : 'B 组更高';
        const difference = `${row.delta > 0 ? '+' : ''}${row.delta.toFixed(1)}`;
        return renderProfileSummaryCard({
          key,
          name: row.name,
          description: `${groupA} ${pct(row.aRate)}，${num(row.aCount)}/${num(row.aTotal)}，${groupB} ${pct(row.bRate)}，${num(row.bCount)}/${num(row.bTotal)}，差值 ${difference} 个百分点，${direction}`,
          metric: `<strong class="ci-highlight-delta"><span>${difference}</span><small>%</small></strong><small class="ci-highlight-direction" data-cohort="${row.delta > 0 ? 'a' : row.delta < 0 ? 'b' : 'equal'}">${direction}</small>`,
          title: `A：${num(row.aCount)}/${num(row.aTotal)}；B：${num(row.bCount)}/${num(row.bTotal)}`
        });
      });
      return `<div class="ci-summary-heading"><div><h3>客户画像差异总览</h3></div><span class="badge-detail-table-divider ci-summary-divider" aria-hidden="true"></span><div class="ci-difference-legend ci-cohort-legend" role="group" aria-label="客群图例">${renderProfileCohortLegend()}</div></div>
        ${cards.length ? renderProfileSummaryCards(cards) : '<div class="ci-profile-summary-cards" id="profileSummaryCards"><p class="ci-difference-note">暂无可比较数据</p></div>'}`;
    }
    const meaningful = name => name && !/^(未知|未提及|未识别|无法识别|无法判断|不详|暂无|无数据)$/.test(name.trim());
    const cards = keys.map(key => {
      const [row] = M.distribution(result, key).filter(row => meaningful(row.name)).sort((a, b) => (b.count ?? -1) - (a.count ?? -1));
      const identified = result.records.filter(record => record.analysisReady && (record.annotations[key] || []).some(a => meaningful(a.name))).length;
      const total = result.records.length;
      const share = row ? pct(row.share) : '—';
      const shareNumber = Number.isFinite(row?.share) ? share.slice(0, -1) : null;
      const shareMetric = shareNumber === null
        ? `<strong><span>${share}</span></strong>`
        : `<strong data-profile-summary-percent="${shareNumber}"><span>${shareNumber}</span><small>%</small></strong>`;
      const detail = row ? `${share}，${num(row.count)} / ${num(identified)}，` : '';
      return renderProfileSummaryCard({
        key,
        name: row ? row.name : '暂无数据',
        description: `${detail}识别覆盖 ${num(identified)} / ${num(total)}`,
        metric: `${shareMetric}${row ? `<small>${num(row.count)} / ${num(identified)}</small>` : ''}`
      });
    });
    const heading = '<div class="ci-summary-heading"><div><h3>客户画像概览</h3></div></div>';
    return heading + renderProfileSummaryCards(cards);
  }
  function renderProfileSummaryCards(cards) {
    const summaryBatchSize = summaryColumns * summaryRows;
    const hasMore = cards.length > summaryBatchSize;
    const expandButton = hasMore ? `<button class="session-toggle-text-btn" type="button" data-summary-expand aria-expanded="${summaryExpanded}" aria-controls="profileSummaryCards">${profileToggleContent(summaryExpanded)}</button>` : '';
    if (summaryExpanded || !hasMore) {
      return `<div class="ci-profile-summary-cards" id="profileSummaryCards"><div class="ci-highlight-grid">${cards.join('')}</div></div>${hasMore ? `<div class="ci-profile-rotation-footer">${expandButton}</div>` : ''}`;
    }
    const batchCount = Math.ceil(cards.length / summaryBatchSize);
    summaryBatch = Math.min(summaryBatch, batchCount - 1);
    const batches = [];
    for (let start = 0; start < cards.length; start += summaryBatchSize) {
      const inactive = batches.length !== summaryBatch;
      batches.push(`<div class="ci-highlight-grid" data-profile-batch aria-hidden="${inactive}"${inactive ? ' inert' : ''}>${cards.slice(start, start + summaryBatchSize).join('')}</div>`);
    }
    return `<div role="group" aria-label="画像卡片轮播" data-profile-rotation>
      <div class="ci-profile-summary-cards" id="profileSummaryCards"><div class="ci-profile-batches" data-profile-batch-window>${batches.join('')}</div></div>
      <div class="ci-profile-rotation-footer">
        <div class="ci-profile-rotation-controls">
          <button class="ci-profile-rotation-button" type="button" data-profile-batch-step="-1" aria-label="上一批画像">‹</button>
          <span class="ci-profile-batch-status" data-profile-batch-status>${summaryBatch + 1} / ${batchCount}</span>
          <button class="ci-profile-rotation-button" type="button" data-profile-batch-step="1" aria-label="下一批画像">›</button>
        </div>
        <span class="ci-profile-batch-announcement" data-profile-batch-announcement role="status"></span>
        ${expandButton}
      </div>
    </div>`;
  }
  function butterfly(label, aRate, bRate, aCount, aTotal, bCount, bTotal, upper = 100) {
    const bar = (value, series) => `<span class="ci-butterfly-track ci-butterfly-${series}" aria-hidden="true"><i class="ci-series-${series}" style="width:${Number.isFinite(value) ? Math.max(0, Math.min(100, value / upper * 100)) : 0}%"></i></span>`;
    return `<span class="ci-butterfly"><span class="ci-butterfly-value ci-value-a"><strong>${pct(aRate)}</strong><small>${num(aCount)}/${num(aTotal)}</small></span>${bar(aRate, 'a')}<span class="ci-butterfly-label">${esc(label)}</span>${bar(bRate, 'b')}<span class="ci-butterfly-value ci-value-b"><strong>${pct(bRate)}</strong><small>${num(bCount)}/${num(bTotal)}</small></span></span>`;
  }
  function profileToggleContent(expanded, expandLabel = '展开') {
    return `<span>${expanded ? '收起' : esc(expandLabel)}</span>
      <svg class="session-toggle-text-btn-icon${expanded ? '' : ' is-collapsed'}" viewBox="0 0 16 16" aria-hidden="true"><path d="M4 6.5 8 10l4-3.5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"></path></svg>`;
  }
  function profileCardHeader(key, label, hasMore, expanded) {
    const organization = compare ? '' : `<span class="badge-detail-export-action">
      <button type="button" class="ci-profile-icon-button" data-org-entry="${key}" ${entryKey('profile-organization', key)} aria-label="按组织分析${esc(label)}">
        <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <rect x="6" y="2" width="4" height="3.5" rx=".65"/><rect x="2" y="10.5" width="4" height="3.5" rx=".65"/><rect x="10" y="10.5" width="4" height="3.5" rx=".65"/>
          <path d="M8 5.5v2.25m-4 2.75V7.75h8v2.75"/>
        </svg>
      </button>
      <span class="badge-detail-export-tooltip" aria-hidden="true">按组织分析</span>
    </span>`;
    const expand = compare && hasMore ? `<button type="button" class="session-toggle-text-btn" data-profile-expand="${key}" aria-expanded="${expanded}">${profileToggleContent(expanded)}</button>` : '';
    return `<header>
      <h4>${esc(label)}</h4>
      <div class="ci-profile-actions">
        <span class="badge-detail-export-action">
          <button type="button" class="ci-profile-icon-button" data-profile-download="${key}" aria-label="下载${esc(label)}图片">
            <span class="badge-detail-export-icon" aria-hidden="true"></span>
          </button>
          <span class="badge-detail-export-tooltip" aria-hidden="true">下载图片</span>
        </span>
        ${organization}${expand}
      </div>
    </header>`;
  }
  function profilePieCard(key, items) {
    const expanded = expandedProfiles.has(key);
    const hasMore = items.length > 5;
    const colors = profileColors.get(key);
    const needsList = items.some(row => !colors.has(row.name));
    const { label, sentiment } = M.topics[scope.stage][key];
    const ranked = items.map((row, index) => ({ row, index }));
    if (compare) ranked.sort((a, b) => (Number.isFinite(b.row.aRate) ? b.row.aRate : -1) - (Number.isFinite(a.row.aRate) ? a.row.aRate : -1) || a.index - b.index);
    const visible = expanded ? ranked : ranked.slice(0, 5);
    const slices = visible.map(({ row }) => ({
      name: row.name, value: row.count, color: colors.get(row.name), share: pct(row.share)
    }));
    const showChart = !compare && profileView === 'chart' && !needsList;
    const showShareBars = !compare && profileView === 'list';
    let donut = '';
    if (showChart) {
      const sampleCount = items[0]?.denominator ?? 0;
      const rest = ranked.slice(visible.length);
      if (rest.length) {
        const value = rest.reduce((sum, { row }) => sum + row.count, 0);
        slices.push({ name: '其他', value, color: palette.other, share: pct(M.rate(value, sampleCount)) });
      }
      const samples = num(sampleCount);
      donut = `<div class="ci-pie-visual">
        <div class="ci-profile-donut" role="img" aria-label="按标签提及次数构成，有效线索 ${samples} 条">
          <div class="ci-profile-donut-plot" data-profile-donut="${esc(JSON.stringify(slices))}" aria-hidden="true"></div>
          <div class="ci-profile-donut-center" aria-hidden="true"><strong>${samples}</strong><span>有效线索</span></div>
        </div>
      </div>`;
    }
    const rows = visible.map(({ row, index }, slot) => {
      const { color, share } = slices[slot];
      const count = `（${num(row.count)}/${num(row.denominator)}）`;
      const metrics = compare
        ? `A ${pct(row.aRate)}（${num(row.aCount)}/${num(row.aTotal)}）<br>B ${pct(row.bRate)}（${num(row.bCount)}/${num(row.bTotal)}）`
        : `${share}${showChart ? '<wbr>' : ''}<span class="ci-pie-count">${count}</span>`;
      const shareBar = showShareBars && Number.isFinite(row.share)
        ? `<span class="ci-pie-share-track" aria-hidden="true"><span style="width:${Math.min(100, Math.max(0, row.share))}%"></span></span>`
        : '';
      const delta = Number.isFinite(row.delta) ? `${row.delta > 0 ? '+' : ''}${row.delta.toFixed(1)} pp` : '—';
      return `<button type="button" class="ci-pie-item" data-profile-drill="${key}" data-profile-index="${index}" ${entryKey('profile', key, row.name)}>
        ${color ? `<i style="background:${color}"></i>` : ''}<span>${esc(row.name)}</span><strong>${metrics}</strong>
        ${shareBar}
        ${compare ? `<small>差异 ${delta}</small>` : ''}
      </button>`;
    }).join('');
    return `<article class="ci-profile-card ci-pie-card${needsList ? ' ci-profile-list-view' : ''}${showShareBars ? ' ci-profile-share-list' : ''}${sentiment ? ' ci-product-card ci-product-' + sentiment : ''}" id="profile-card-${key}" tabindex="-1" aria-label="${esc(label)}分布">
      ${profileCardHeader(key, label, hasMore, expanded)}
      <div class="ci-pie-layout">${donut}<div class="ci-pie-list">
        ${rows || '<p class="ci-note">暂无可分析数据</p>'}
        ${hasMore && !compare ? `<button type="button" class="session-toggle-text-btn ci-pie-other" data-profile-expand="${key}" aria-expanded="${expanded}">
          ${expanded ? '' : '<i aria-hidden="true"></i><span class="ci-pie-other-label">其他</span>'}
          <span class="ci-pie-other-action">${profileToggleContent(expanded)}</span>
        </button>` : ''}
      </div></div>
    </article>`;
  }
  function profileCard(key) {
    const items = M.distribution(result, key);
    if (!compare || profileView === 'list') return profilePieCard(key, items);
    const { label } = M.topics[scope.stage][key];
    const expanded = expandedProfiles.has(key);
    const ranked = items.map((row, index) => ({ row, index })).sort((a, b) => (Number.isFinite(b.row.aRate) ? b.row.aRate : -1) - (Number.isFinite(a.row.aRate) ? a.row.aRate : -1) || a.index - b.index);
    const bars = (expanded ? ranked : ranked.slice(0, 5)).map(({row, index}) => `<button type="button" class="ci-profile-bar-row" data-profile-drill="${key}" data-profile-index="${index}" ${entryKey('profile', key, row.name)} title="A：${num(row.aCount)}/${num(row.aTotal)}；B：${num(row.bCount)}/${num(row.bTotal)}" aria-label="下钻分析${esc(row.name)}，A ${pct(row.aRate)}，${num(row.aCount)}/${num(row.aTotal)}，B ${pct(row.bRate)}，${num(row.bCount)}/${num(row.bTotal)}"><span class="ci-profile-difference-heading"><strong>${esc(row.name)}</strong><span>差值 <b>${Number.isFinite(row.delta) ? `${row.delta > 0 ? '+' : ''}${row.delta.toFixed(1)}%` : '—'}</b></span></span>${butterfly(row.name, row.aRate, row.bRate, row.aCount, row.aTotal, row.bCount, row.bTotal)}</button>`).join('');
    return `<article class="ci-profile-card ci-profile-comparison" id="profile-card-${key}" tabindex="-1" aria-label="${esc(label)}对比">
      ${profileCardHeader(key, label, items.length > 5, expanded)}
      <div class="ci-profile-bars">${bars || '<p class="ci-note">暂无可分析数据</p>'}</div>
    </article>`;
  }
  function expandedProfileMarkup(key) {
    const wasExpanded = expandedProfiles.has(key);
    try {
      expandedProfiles.add(key);
      return profileCard(key);
    } finally {
      if (!wasExpanded) expandedProfiles.delete(key);
    }
  }
  function prepareProfileImageContent(card) {
    card.removeAttribute('id');
    card.querySelectorAll('header, footer, [data-profile-expand]').forEach(element => element.remove());
    Object.assign(card.style, { width: '100%', boxSizing: 'border-box', height: 'auto', minHeight: '0', maxHeight: 'none', margin: '0', padding: '0', border: '0', borderRadius: '0', boxShadow: 'none', background: '#fff', overflow: 'visible', outline: 'none' });
    const plot = card.querySelector('.ci-pie-layout, .ci-profile-bars');
    if (plot) Object.assign(plot.style, { flex: 'none', minHeight: '0', maxHeight: 'none', height: 'auto', margin: '0', padding: '0', overflow: 'visible' });
    return card;
  }
  const downloadingProfiles = new Set();
  async function downloadProfileImage(key) {
    const label = M.topics[scope.stage][key]?.label;
    const source = $('profile-card-' + key);
    if (!label || !source || downloadingProfiles.has(key)) return;
    const dateSuffix = D.isAllTime(scope) ? D.label(scope) : `${scope.start}-${scope.end}`;
    const fileName = `${label}-${dateSuffix}.png`;
    const board = source.closest('.ci-profile-overview');
    const mount = document.createElement('div');
    // Inherit the same view classes, viewport and card width, without touching the live card.
    mount.className = board.className;
    mount.setAttribute('aria-hidden', 'true');
    mount.setAttribute('inert', '');
    Object.assign(mount.style, { position: 'fixed', left: '-100000px', top: '0', width: (source.getBoundingClientRect().width - ['paddingLeft', 'paddingRight', 'borderLeftWidth', 'borderRightWidth'].reduce((sum, property) => sum + (parseFloat(window.getComputedStyle(source)[property]) || 0), 0)) + 'px', margin: '0', padding: '0', pointerEvents: 'none' });
    mount.innerHTML = expandedProfileMarkup(key);
    const card = prepareProfileImageContent(mount.firstElementChild);
    const button = source.querySelector('[data-profile-download]');
    downloadingProfiles.add(key);
    if (button) { button.disabled = true; button.setAttribute('aria-busy', 'true'); }
    try {
      if (document.fonts?.ready) await document.fonts.ready;
      document.body.appendChild(mount);
      window.InsightProfileDonut.renderSnapshot(card);
      const blob = await window.InsightCardImage.toBlob(card, { pixelRatio: 2 });
      const url = URL.createObjectURL(blob), link = document.createElement('a');
      try {
        link.href = url; link.download = fileName;
        document.body.appendChild(link); link.click();
      } finally {
        link.remove(); setTimeout(() => URL.revokeObjectURL(url), 1000);
      }
    } catch (error) {
      notify('图片导出失败，请重试。' + (error.message || ''), 'error');
    } finally {
      mount.remove(); downloadingProfiles.delete(key);
      if (button) { button.disabled = false; button.removeAttribute('aria-busy'); }
    }
  }
  function tableScroller() {
    const organization = $('organizationDrill');
    return (organization && !organization.hidden && organization.querySelector('.ci-org-table-wrap')) || $('analysisTableWrap');
  }
  const readRoute = () => ({ workspace, customerView, dimension, byRegion, drillState });
  function saveView(trigger = document.activeElement) {
    const main = document.querySelector('main.main');
    const card = trigger?.closest('[id^="profile-card-"]');
    const key = trigger?.dataset?.analysisEntry;
    const anchor = card || (key ? trigger : null);
    const table = tableScroller();
    const bounds = anchor?.getBoundingClientRect();
    currentView.route = readRoute();
    currentView.presentation = {
      scrollTop: main.scrollTop, tableLeft: table.scrollLeft,
      anchor: bounds ? { cardId: card?.id, key, top: bounds.top, left: table.contains(anchor) ? bounds.left : null } : null,
      profileView, orgView, orgMetric, summaryExpanded, summaryBatch, actionSort,
      actionPager: { ...actionPager }, leadPager: { ...leadPager }, orgPager: { ...orgPager },
      expandedProfiles: [...expandedProfiles], expandedOrgs: [...expandedOrgs], expandedOrgTree: [...expandedOrgTree]
    };
  }
  function applyRoute(route) {
    let notice = '';
    if (route.drillState) {
      const state = route.drillState;
      if (compare && state.organizationMode === 'all') {
        route = { ...route, drillState: null, byRegion: false };
        notice = `已切换到「${M.topics[scope.stage][route.dimension].label}」的客群对比。`;
      } else {
        const path = M.availableDrillPath(scope, state.path);
        if (path.length !== state.path.length) {
          route = { ...route, drillState: { ...state, path } };
          if (path.at(-1) !== state.path.at(-1)) {
            notice = path.length ? `已按当前筛选返回「${path.at(-1).name}」。` : '已按当前筛选返回此分析项的首层。';
          }
        }
      }
    }
    return { route: { ...route, byRegion: route.byRegion && canGroupByRegion() }, notice };
  }
  function presentationEntry(key) {
    if (key) return document.querySelector(`[data-analysis-entry="${CSS.escape(key)}"]`);
  }
  function showView(view, { overview = false, focus = true } = {}) {
    const { route, notice } = applyRoute(view.route);
    view.route = route;
    currentView = view;
    ({ workspace, customerView, dimension, byRegion, drillState } = route);
    workspaceViews.set(workspace, view);
    const saved = view.presentation;
    ({ profileView, orgView, orgMetric, summaryExpanded, summaryBatch, actionSort } = saved);
    Object.assign(actionPager, saved.actionPager);
    Object.assign(leadPager, saved.leadPager);
    Object.assign(orgPager, saved.orgPager);
    expandedProfiles = new Set(saved.expandedProfiles);
    expandedOrgs = new Set(saved.expandedOrgs);
    expandedOrgTree = new Set(saved.expandedOrgTree);
    render();

    const main = document.querySelector('main.main');
    const entry = presentationEntry(saved.anchor?.key);
    const anchor = (saved.anchor?.cardId && $(saved.anchor.cardId)) || entry;
    const heading = isProfileOverview() ? $('profileDirectory').querySelector('h3') : $('analysisTitle');
    if (overview || saved.scrollTop == null || (notice && focus)) {
      const landing = $('analysisPanel').classList.contains('ci-drill-card') ? $('analysisHeader') : heading;
      landing?.scrollIntoView?.({ block: 'start' });
    } else {
      main.scrollTop = saved.scrollTop;
      const table = tableScroller();
      table.scrollLeft = saved.tableLeft;
      if (anchor && anchor.getClientRects().length) {
        const bounds = anchor.getBoundingClientRect();
        main.scrollTop += bounds.top - saved.anchor.top;
        if (saved.anchor.left != null && table.contains(anchor)) table.scrollLeft += bounds.left - saved.anchor.left;
      }
    }
    if (focus) {
      const origin = !overview && !notice && [entry, anchor].find(element => element?.getClientRects().length);
      const destination = origin || heading;
      if (destination === heading && heading) heading.tabIndex = -1;
      destination?.focus({ preventScroll: true });
    }
    if (notice) notify(notice);
  }
  function writeVisit(method) {
    window.history[method]({ ...window.history.state, insight: { session: historySession, index: visitIndex } }, '');
  }
  function pushView(view, options) {
    visitIndex++;
    visits.splice(visitIndex, visits.length - visitIndex, view);
    writeVisit('pushState');
    showView(view, options);
  }
  function newPresentation(previous, changes) {
    return {
      ...previous, scrollTop: null, tableLeft: 0, anchor: null, expandedOrgs: [], expandedOrgTree: [],
      leadPager: { ...previous.leadPager, page: 1 }, orgPager: { ...previous.orgPager, page: 1 }, ...changes
    };
  }
  function openAnalysis(changes, trigger, display) {
    if (pendingReturn) return;
    saveView(trigger);
    pushView({ route: { ...currentView.route, ...changes }, parent: currentView,
      presentation: newPresentation(currentView.presentation, display) });
  }
  function returnToView(view, options) {
    if (!view || pendingReturn) return;
    closeMenus();
    saveView();
    const index = visitIndex > 0 ? visits.lastIndexOf(view, visitIndex - 1) : -1;
    if (index >= 0) {
      pendingReturn = { index, options };
      window.history.go(index - visitIndex);
    } else {
      visits[visitIndex] = view;
      showView(view, options);
    }
  }
  window.addEventListener('popstate', event => {
    const visit = event.state?.insight;
    if (visit?.session !== historySession || !visits[visit.index] || visit.index === visitIndex) return;
    closeMenus();
    for (const dialog of [...document.querySelectorAll('dialog[open]')].reverse()) closeDialog(dialog.id);
    saveView();
    const previousIndex = visitIndex;
    const returning = pendingReturn?.index === visit.index;
    const options = returning ? pendingReturn.options : undefined;
    pendingReturn = null;
    visitIndex = visit.index;
    if (!returning && visitIndex < previousIndex) {
      const currentKey = routeKey(readRoute());
      let target = visitIndex;
      // A changed scope can collapse several old levels onto the same visible view.
      while (target > 0 && routeKey(applyRoute(visits[target].route).route) === currentKey) target--;
      if (target !== visitIndex) {
        pendingReturn = { index: target };
        window.history.go(target - visitIndex);
        return;
      }
    }
    showView(visits[visitIndex], options);
  });
  function routeKey(route) {
    const { workspace: tab, customerView: profile, dimension: key, byRegion: grouped, drillState: state } = route;
    return JSON.stringify([tab, tab === 'customers' && profile, tab === 'customers' && profile === 'detail' && key,
      grouped, state?.organizationMode, tab === 'actions' ? state?.targetId : state?.targetName, state?.path.map(item => item.id)]);
  }
  function viewLabel(route, parent) {
    const state = route.drillState;
    if (state) {
      const organization = state.path.at(-1)?.name;
      if (organization && state.organizationMode && state.organizationMode !== parent?.drillState?.organizationMode) {
        return `${organization} · ${state.organizationMode === 'all' ? '完整画像' : state.targetName}`;
      }
      return organization || state.targetName;
    }
    if (route.workspace === 'actions') return 'SOP分析';
    return route.customerView === 'overview' ? '画像明细' : M.topics[scope.stage][route.dimension].label;
  }
  function renderDrillNavigation(drilldown) {
    activePager = null;
    $('drillPagination').hidden = true;
    const navigation = $('drillNavigation');
    navigation.hidden = !drilldown;
    returnPath = [];
    if (navigation.hidden) { navigation.innerHTML = ''; return; }
    const current = readRoute();
    const seen = new Set([routeKey(current)]);
    for (let view = currentView.parent; view; view = view.parent) {
      const { route } = applyRoute(view.route);
      const key = routeKey(route);
      if (seen.has(key)) continue;
      returnPath.unshift({ view, route });
      seen.add(key);
    }
    const parentIndex = returnPath.length - 1;
    const crumbs = returnPath.map(({ route }, index) => `<button class="ci-text" data-drill-back="${index}" type="button">${esc(viewLabel(route, returnPath[index - 1]?.route))}</button>`);
    crumbs.push(`<span aria-current="location">${esc(viewLabel(current, returnPath.at(-1)?.route))}</span>`);
    const back = parentIndex < 0 ? '' : `<button class="btn ghost badge-detail-table-action" data-drill-back="${parentIndex}" type="button">← 返回上级</button>`;
    const evidence = !drillState || workspace === 'actions' || drillState.organizationMode === 'all' ? ''
      : `<button class="btn primary badge-detail-table-action" id="scopeEvidence" ${entryKey('scope-evidence')} type="button" ${drillView?.summary?.records.length ? '' : 'disabled'}>查看当前证据</button>`;
    navigation.innerHTML = `<div class="ci-breadcrumbs">${crumbs.join('<span aria-hidden="true">/</span>')}</div>`;
    $('analysisControls').insertAdjacentHTML('afterbegin', back);
    $('analysisControls').insertAdjacentHTML('beforeend', evidence);
  }
  function openProfileDetail(key, trigger) {
    if (M.topics[scope.stage][key]) openAnalysis({ dimension: key, customerView: 'detail', byRegion: false, drillState: null }, trigger);
  }
  function showProfileOverview() {
    let overview = currentView;
    while (overview && overview.route.customerView !== 'overview') overview = overview.parent;
    if (overview && overview !== currentView) returnToView(overview, { overview: true });
  }
  function startDrill(index, trigger, profileKey) {
    const row = (profileKey ? M.distribution(result, profileKey) : rows)[index];
    if (!row) return;
    if (drillState && !profileKey) {
      const path = [...drillState.path, organizationStep(row.organization)];
      openAnalysis({ drillState: { ...drillState, path } }, trigger);
      return;
    }
    const key = profileKey || dimension;
    const path = [];
    const record = row.region && canGroupByRegion() && result.records.find(record => record.region === row.region);
    if (record) path.push({ level: 'region', id: record.regionId, name: record.region });
    openAnalysis({
      dimension: key, customerView: workspace === 'customers' ? 'detail' : customerView, byRegion: false,
      drillState: { kind: workspace, dimension: key, targetId: row.id, targetName: row.name, path,
        organizationMode: workspace === 'customers' ? 'tag' : null }
    }, trigger, { orgMetric: 'local' });
  }
  function openOrganizationPath(path, trigger) {
    if (!path) return;
    const tag = trigger.dataset.tagName;
    const selection = tag ? { organizationMode: 'tag', targetName: tag, targetId: tag } : {};
    openAnalysis({ drillState: { ...drillState, ...selection, path } }, trigger, tag ? { orgMetric: 'local' } : undefined);
  }
  function pageItems(items, pager) {
    const pages = Math.max(1, Math.ceil(items.length / pager.size));
    pager.page = Math.min(pages, Math.max(1, pager.page));
    return items.slice((pager.page - 1) * pager.size, pager.page * pager.size);
  }
  function renderPagination(pager, total) {
    activePager = pager;
    const root = $('drillPagination');
    root.hidden = !total;
    if (!total) return;
    const pages = Math.ceil(total / pager.size);
    const current = pager.page;
    const numbers = pages <= 7 ? Array.from({ length: pages }, (_, i) => i + 1)
      : [...new Set([1, current - 1, current, current + 1, pages])].filter(n => n >= 1 && n <= pages).sort((a, b) => a - b);
    $('analysisPageTotal').textContent = `共 ${num(total)} 条`;
    $('analysisPageSize').textContent = `${pager.size} 条/页`;
    $('analysisSizeMenu').innerHTML = pageSizes.map(size =>
      `<button type="button" class="page-size-option${size === pager.size ? ' active' : ''}" role="option" aria-selected="${size === pager.size}" data-value="${size}"><span>${size} 条/页</span></button>`
    ).join('');
    const markup = numbers.map((n, index) => {
      const gap = index > 0 && n - numbers[index - 1] > 1 ? '<span class="page-ellipsis" aria-hidden="true">…</span>' : '';
      return gap + `<button type="button" class="page-num${n === current ? ' active' : ''}" data-analysis-page="${n}" aria-label="第 ${n} 页"${n === current ? ' aria-current="page"' : ''}>${n}</button>`;
    }).join('');
    $('analysisPageNumbers').innerHTML = markup;
    root.querySelector('[data-page-step="-1"]').disabled = current === 1;
    root.querySelector('[data-page-step="1"]').disabled = current === pages;
    $('analysisPageJump').max = pages;
    $('analysisPageJump').value = current;
  }
  function goToPage(value, focusSelector) {
    if (!activePager) return;
    const jump = $('analysisPageJump');
    const page = Number(value);
    if (String(value).trim() === '' || !Number.isFinite(page)) { jump.value = activePager.page; return; }
    const next = Math.max(1, Math.min(Number(jump.max), Math.trunc(page)));
    if (next !== activePager.page) { activePager.page = next; render(); }
    jump.value = next;
    if (focusSelector) {
      const root = $('drillPagination');
      (root.querySelector(focusSelector) || root.querySelector('[aria-current="page"]'))?.focus({ preventScroll: true });
    }
  }
  function renderLeads(records, showEvidence) {
    $('analysisHead').innerHTML = `<tr>
      <th scope="col">线索 ID</th>
      <th scope="col">车型 / 场景</th>
      <th scope="col">当前状态</th>
      <th scope="col" class="ci-lead-date">下发日期 / 时长</th>
      ${showEvidence ? '<th scope="col">操作</th>' : ''}
    </tr>`;
    $('analysisRows').innerHTML = pageItems(records, leadPager).map(record => `<tr>
      <td><strong>${esc(record.leadId)}</strong><small>${esc(record.advisor)}</small></td>
      <td>${esc(record.model)}<small>${esc(M.sceneLabels[record.scene])}</small></td>
      <td>${esc(record.status)}${compare ? `<small>${M.inGroup(scope, record, 'a') ? 'A' : 'B'} 组</small>` : ''}</td>
      <td class="ci-lead-date">${record.issuedAt.slice(0, 10)}<small>已满${record.ageDays}天</small></td>
      ${showEvidence ? `<td><button class="table-link" data-lead-evidence="${esc(record.id)}" ${entryKey('lead-evidence', record.id)} type="button">查看证据</button></td>` : ''}
    </tr>`).join('');
    renderPagination(leadPager, records.length);
  }
  function renderSopTable(items) {
    const ascending = actionSort === 'asc';
    const nextOrder = ascending ? '从高到低' : '从低到高';
    $('analysisHead').innerHTML = `<tr>
      <th scope="col">SOP项目</th>
      <th scope="col" aria-sort="${ascending ? 'ascending' : 'descending'}">
        <button class="store-sort-button active ${ascending ? 'is-ascending' : 'is-descending'}" type="button" data-action-sort aria-label="执行率，切换为${nextOrder}">
          执行率<span class="store-sort-icon" aria-hidden="true"><i class="store-sort-icon-up"></i><i class="store-sort-icon-down"></i></span>
        </button>
      </th>
      <th scope="col">已执行 / 适用</th>
      <th scope="col">操作</th>
    </tr>`;
    $('analysisRows').innerHTML = items.map(({ row, index }) => {
      const name = esc(row.displayName || row.name);
      const available = row.count > 0;
      return `<tr data-start-drill="${index}">
        <td><strong class="cell-main">${name}</strong></td>
        <td><span class="ci-bar-value"><strong>${pct(row.completion)}</strong><span class="ci-bar${available ? '' : ' is-empty'}" aria-hidden="true"><i style="width:${row.completion ?? 0}%"></i></span></span></td>
        <td>${available ? `${num(row.done)} / ${num(row.count)}` : '暂无数据'}</td>
        <td><button class="ci-text" type="button" ${rowEntry(row)} aria-label="按组织下钻${name}">下钻</button></td>
      </tr>`;
    }).join('');
  }
  function renderComparisonChart() {
    const visible = rows.length > 0 && drillView?.level !== 'leads' && (compare || workspace === 'customers');
    $('compareVisual').hidden = !visible;
    $('comparisonChart').hidden = false;
    $('analysisTableWrap').hidden = visible;
    if (!visible) { $('comparisonChart').innerHTML = ''; return; }
    if (!compare) {
      $('chartLegend').innerHTML = `<span><i class="ci-series-a" aria-hidden="true"></i>${esc(M.templates[scope.template].label)} · 提及占比</span><small>分母为各组织范围内可分析线索 · 点击条形图下钻</small>`;
      $('comparisonChart').innerHTML = `<div class="ci-chart-axis-row"><span>${drillView ? drillView.levelLabel : '客户标签'}</span><span class="ci-profile-detail-axis"><span>0</span><span>25%</span><span>50%</span><span>75%</span><span>100%</span></span><span>提及 / 可分析</span></div><div role="group" aria-label="提及占比条形图">${rows.map((row,index) => `<button type="button" class="ci-compare-row ci-profile-detail-row" data-start-drill="${index}" ${rowEntry(row)} aria-label="下钻分析${esc(row.displayName || row.name)}：${pct(row.share)}，${row.count}/${row.denominator}条"><span class="ci-chart-name"><strong>${esc(row.displayName || row.name)}</strong><small>${esc(row.region || row.sub || drillState?.targetName || '')}</small></span><span class="ci-profile-detail-plot"><span class="ci-profile-track" aria-hidden="true"><i class="ci-series-a" style="width:${row.share || 0}%"></i></span><strong>${pct(row.share)}</strong></span><span class="ci-chart-difference"><strong>${num(row.count)}/${num(row.denominator)}</strong><em>下钻分析 →</em></span></button>`).join('')}</div><p class="ci-chart-caption">统一使用0–100%刻度；提及线索按线索ID去重。同一线索可提及多个标签。</p>`;
      return;
    }
    $('chartLegend').innerHTML = `<span><i class="ci-series-a" aria-hidden="true"></i>A · ${esc(M.templates[scope.template].label)} · ${num(activeResult.a.filter(r=>r.analysisReady).length)}条可分析</span><span><i class="ci-series-b" aria-hidden="true"></i>B · ${esc(M.templates[scope.comparisonTemplate].label)} · ${num(activeResult.b.filter(r=>r.analysisReady).length)}条可分析</span><small>${workspace==='customers'?'提及占比':'动作完成率'} · 每项保留自身分母</small>`;
    const chart = M.comparisonChart(rows);
    const chartRows = workspace === 'actions' && !drillState ? pageItems(chart.rows, actionPager) : chart.rows;
    $('comparisonChart').innerHTML = `<div role="group" aria-label="A、B 组蝴蝶对比图">${chartRows.map(item => {
      const row = item.row, label = row.displayName || row.name;
      const delta = item.delta === null ? '—' : `${item.delta > 0 ? '+' : ''}${item.delta.toFixed(1)} pp`;
      return `<button class="ci-butterfly-row" type="button" data-start-drill="${item.index}" ${rowEntry(row)} aria-label="下钻分析${esc(label)}：A ${pct(row.aRate)}，B ${pct(row.bRate)}，差异 ${delta}">${butterfly(label, row.aRate, row.bRate, row.aCount, row.aTotal, row.bCount, row.bTotal, chart.upper)}<span class="ci-butterfly-delta">差异 ${delta} · 下钻分析 →</span></button>`;
    }).join('')}</div><p class="ci-chart-caption">两侧均从中间的 0 向外延伸，共用 0–${chart.upper}% 刻度；按绝对差异排序，差异仅表示关联。</p>`;
  }
  function organizationExpandButton(name, index, expanded, expandable) {
    if (!expandable) return '<span class="ci-tree-spacer"></span>';
    return `<button type="button" class="ci-tree-toggle" data-tree-toggle="${index}" aria-expanded="${expanded}" aria-label="${expanded ? '收起' : '展开'}${esc(name)}">
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" aria-hidden="true"><polyline points="9 18 15 12 9 6"/></svg>
    </button>`;
  }
  function renderOrganizationDrill(enabled) {
    let host = $('organizationDrill');
    if (!host) { host = document.createElement('section'); host.id = 'organizationDrill'; $('compareVisual').before(host); }
    host.hidden = !enabled;
    if (!enabled) return;
    const leaf = drillView.level === 'leads';
    $('compareVisual').hidden = true;
    $('analysisTableWrap').hidden = !leaf;
    const all = drillState.organizationMode === 'all', label = M.topics[scope.stage][dimension].label;
    const subject = all ? label : `${label}：${drillState.targetName}`;
    const titleSuffix = leaf ? '线索明细' : (all ? '按组织分析' : '组织分布');
    $('analysisTitle').textContent = `${subject} · ${titleSuffix}`;
    $('analysisDescription').textContent = leaf ? '已到组织末级，可查看当前范围内的线索。' : `查看下一级${drillView.levelLabel}，点击组织继续下钻。`;
    $('analysisContext').textContent = `当前范围：${drillRootLabel()}${drillState.path.length ? ' / ' + drillState.path.map(p => p.name).join(' / ') : ''} · 线索下发时间 ${D.label(scope)} · ${num(activeResult.records.length)} 条线索`;
    const fields = scope.organizationDimension === 'geography' ? M.geographyFields : M.organizationFields;
    const field = fields.find(f => f.level === drillView.level);
    const groups = drillView.children.map((child, index) => {
      const sub = M.subset(activeResult, activeResult.records.filter(r => r[field.id] === child.id));
      const values = M.distribution(sub, dimension).filter(r => !/^(未知|未提及|未识别|无法识别|无法判断|不详|暂无|无数据)$/.test(r.name));
      const denominator = values[0]?.denominator || 0;
      return { child, index, sub, values, denominator };
    });
    const scopedValues = M.distribution(activeResult, dimension);
    const totalTag = scopedValues.find(r => r.name === drillState.targetName)?.count || 0;
    const options = all ? [['cards', '卡片'], ['list', '列表']]
      : [['local', '组织内画像占比'], ['source', '上级线索来源占比']];
    const selection = all ? orgView : orgMetric;
    const optionAttribute = all ? 'data-org-view' : 'data-org-metric';
    const switcher = leaf ? '' : `
      <div class="dimension-switcher ci-org-switcher${all ? '' : ' ci-org-metric-switcher'}${selection === options[1][0] ? ' is-second' : ''}">
        <div class="dimension-switcher__tabs" role="group" aria-label="${all ? '画像展示方式' : '占比口径'}">
          <span class="dimension-switcher__indicator" aria-hidden="true"><span class="dimension-switcher__indicator-labels">${options.map(([, text]) => `<span>${text}</span>`).join('')}</span></span>
          ${options.map(([value, text]) => `<button type="button" class="dimension-switcher__tab" ${optionAttribute}="${value}" aria-pressed="${selection === value}">${text}</button>`).join('')}
        </div>
      </div>`;
    let body = '';
    if (!leaf && all && orgView === 'cards') {
      body = `<div class="ci-org-grid">${groups.map(g => {
        const expanded = expandedOrgs.has(g.child.id);
        const values = expanded ? g.values : g.values.slice(0, 5);
        return `<article class="ci-org-card"><header><div><strong>${esc(g.child.name)}</strong><small>提及${esc(label)} ${num(g.denominator)} / ${num(g.sub.records.length)} 条</small></div><button type="button" class="ci-text" data-org-next="${g.index}" ${entryKey('organization', g.child.id)}>查看下一级 →</button></header><div>${values.map(v => `<button type="button" class="ci-org-value" data-org-next="${g.index}" data-tag-name="${esc(v.name)}" ${entryKey('organization-tag', g.child.id, v.name)}><span>${esc(v.name)}</span><strong>${pct(v.share)}</strong><small>${num(v.count)}/${num(v.denominator)}</small><span>›</span></button>`).join('') || '<p class="ci-note">暂无画像数据</p>'}</div>${g.values.length > 5 ? `<button type="button" class="ci-text ci-org-expand" data-org-expand="${esc(g.child.id)}">${expanded ? '收起' : '展开全部'} ${g.values.length} 项</button>` : ''}</article>`;
      }).join('')}</div>`;
    } else if (!leaf) {
      // Each expanded row keeps its own path; siblings remain visible.
      orgTreePaths = [];
      const names = scopedValues.filter(v => !/^(未知|未提及|未识别|无法识别|无法判断|不详|暂无|无数据)$/.test(v.name)).map(v => v.name);
      const renderLevel = (path, depth) => {
        const parent = M.drill(result, drillState, path);
        const parentValues = M.distribution(parent.result, dimension);
        const parentTagCount = parentValues.find(v => v.name === drillState.targetName)?.count || 0;
        const levelField = fields.find(f => f.level === parent.level);
        if (!levelField) return '';
        const siblings = parent.children.map(child => {
          const nextPath = [...path, organizationStep(child)];
          const subset = M.subset(parent.result, parent.result.records.filter(r => r[levelField.id] === child.id));
          const values = M.distribution(subset, dimension).filter(v => !/^(未知|未提及|未识别|无法识别|无法判断|不详|暂无|无数据)$/.test(v.name));
          const tag = values.find(v => v.name === drillState.targetName);
          const denominator = values[0]?.denominator || 0;
          const count = tag?.count || 0, den = orgMetric === 'local' ? denominator : parentTagCount;
          return {child,nextPath,values,denominator,count,den,value:den ? count / den * 100 : null};
        });
        if (!all) siblings.sort((a,b) => (b.value ?? -1) - (a.value ?? -1));
        const visible = depth ? siblings : organizationPage(siblings);
        return visible.map(item => {
          const pathKey = JSON.stringify(item.nextPath), index = orgTreePaths.push(item.nextPath) - 1;
          const next = M.drill(result, drillState, item.nextPath);
          const expandable = next.level !== 'leads' && next.children.length > 0;
          const expanded = expandedOrgTree.has(pathKey);
          const toggle = organizationExpandButton(item.child.name, index, expanded, expandable);
          const name = `<span class="ci-tree-name" style="padding-inline-start:${depth * 12}px">${toggle}<button type="button" class="table-link ci-org-name" data-tree-open="${index}" ${entryKey('organization', item.child.id)} aria-label="查看${esc(item.child.name)}${next.level === 'leads' ? '的线索' : '下的' + esc(next.levelLabel)}">${esc(item.child.name)}</button></span>`;
          const cells = all ? names.map(n => { const v=item.values.find(x=>x.name===n); return `<td><button type="button" class="ci-org-cell" data-tree-tag="${index}" data-tag-name="${esc(n)}" ${entryKey('organization-tag', item.child.id, n)}>${v?pct(v.share):item.denominator?'0.0%':'—'}<small>${v?`${num(v.count)}/${num(v.denominator)}`:item.denominator?`0/${num(item.denominator)}`:''}</small></button></td>`; }).join('') : `<td><strong class="ci-tree-rate">${item.value===null?'—':pct(item.value)}</strong></td><td>${num(item.count)} / ${num(item.den)}</td>`;
          return `<tr class="ci-tree-depth-${Math.min(depth,3)}"><th scope="row">${name}</th>${cells}</tr>${expanded && expandable ? renderLevel(item.nextPath, depth+1) : ''}`;
        }).join('');
      };
      const heading = all ? names.map(n=>`<th scope="col">${esc(n)}</th>`).join('') : `<th scope="col">${orgMetric==='local'?'组织内画像占比':'上级线索来源占比'}</th><th scope="col">画像值线索数 / 分母线索数</th>`;
      body = `<div class="ci-org-table-wrap"><table class="data-table badge-data-table ci-org-table" aria-labelledby="analysisTitle"><thead><tr><th scope="col">组织</th>${heading}</tr></thead><tbody>${renderLevel(drillState.path,0)}</tbody></table></div>`;
    }
    if (!leaf && !groups.length) body = '<div class="ci-org-end">当前范围暂无数据</div>';
    const organizationSummary = all ? (leaf ? '' : `各${esc(drillView.levelLabel)}画像分布`)
      : `提及「${esc(drillState.targetName)}」${num(totalTag)} 条`;
    const summaryNote = leaf ? '' : all ? '点击画像值，追踪该值在下一级组织的分布'
      : orgMetric === 'local' ? `分母为本组织提及${esc(label)}的线索数` : '分母为直接上级组织提及该画像值的线索数';
    host.innerHTML = `
      <div class="ci-org-toolbar">
        ${organizationSummary ? `<div class="ci-org-summary"><strong>${organizationSummary}</strong>${summaryNote ? `<small>${summaryNote}</small>` : ''}</div>` : ''}
        <div class="ci-org-controls">
          ${all ? '' : `<button class="btn ghost badge-detail-table-action" type="button" data-org-mode="all" ${entryKey('full-organization')}>查看完整画像</button>`}
          ${switcher}
          <details class="badge-field-settings-action ci-org-help">
            <summary class="btn badge-field-settings-trigger" aria-controls="orgMetricHelp">
              <svg class="badge-field-settings-icon" viewBox="0 0 20 20" aria-hidden="true"><circle cx="10" cy="10" r="7.25" fill="none" stroke="currentColor" stroke-width="1.5"/><path d="M10 9v5M10 6v.5" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>
              <span>统计口径</span>
            </summary>
            <div class="ci-org-help-panel" id="orgMetricHelp">
              <strong>统计口径</strong>
              <p><b>组织内画像占比</b>：本组织提及该画像值的去重线索数 ÷ 本组织提及该画像维度的去重线索数。用于比较画像值在各组织的普遍程度。</p>
              <p><b>上级线索来源占比</b>：本组织提及该画像值的去重线索数 ÷ 直接上级组织提及该画像值的去重线索数。用于查看上级命中的线索来自哪些下级组织；展开后每层以上一级为分母。</p>
              <p><b>画像值线索数 / 分母线索数</b>：依次对应当前占比的分子与分母。分母为 0 时显示“—”。同一线索按线索 ID 去重。</p>
            </div>
          </details>
        </div>
      </div>${body}`;
  }
  function organizationPage(items) {
    const visible = pageItems(items, orgPager);
    if (items.length > pageSizes[0]) renderPagination(orgPager, items.length);
    return visible;
  }
  function renderActionOrganizationDrill() {
    const host = $('organizationDrill');
    if (!host || workspace !== 'actions' || compare || !drillState || drillView.level === 'leads') return;
    host.hidden = false;
    $('compareVisual').hidden = true;
    $('analysisTableWrap').hidden = true;
    $('analysisTitle').textContent = `${drillState.targetName} · 组织执行分析`;
    $('analysisDescription').textContent = '展开组织，逐级查看该 SOP 的执行情况。';
    orgTreePaths = [];
    const renderLevel = (path, depth) => {
      const parent = M.drill(result, drillState, path);
      const ordered = [...parent.children].sort((a,b) => (a.summary?.completion ?? Infinity) - (b.summary?.completion ?? Infinity) || a.name.localeCompare(b.name,'zh-CN'));
      const visible = depth ? ordered : organizationPage(ordered);
      return visible.map(child => {
        const nextPath = [...path, organizationStep(child)];
        const index = orgTreePaths.push(nextPath) - 1;
        const next = M.drill(result, drillState, nextPath);
        const expandable = next.level !== 'leads' && next.children.length > 0;
        const expanded = expandedOrgTree.has(JSON.stringify(nextPath));
        const toggle = organizationExpandButton(child.name, index, expanded, expandable);
        const row = child.summary;
        const done = row?.done || 0, count = row?.count || 0, missed = row?.missed || 0;
        return `<tr class="ci-tree-depth-${Math.min(depth, 3)}">
          <th scope="row"><span class="ci-tree-name" style="padding-inline-start:${depth * 12}px">${toggle}<span>${esc(child.name)}</span></span></th>
          <td>${num(count)}</td><td>${num(done)}</td><td>${num(missed)}</td>
          <td><strong class="ci-tree-rate">${pct(row?.completion ?? null)}</strong><small>${num(done)} / ${num(count)}</small></td>
          <td>${pct(row?.qualified ?? null)}<small>${num(row?.qualifiedCount || 0)} / ${num(count)}</small></td>
          <td>${expandable ? `<button type="button" class="table-link" data-tree-toggle="${index}" aria-expanded="${expanded}">${expanded ? '收起' : '下钻'}</button>` : '—'}</td>
        </tr>${expanded && expandable ? renderLevel(nextPath, depth + 1) : ''}`;
      }).join('');
    };
    const body = renderLevel(drillState.path,0);
    host.innerHTML = `
      <div class="ci-org-toolbar"><small>按同级完成率从低到高排序 · 完成率及合格率均以适用线索数为分母</small></div>
      ${body ? `<div class="ci-org-table-wrap has-fixed-action-column">
        <table class="data-table badge-data-table ci-org-table ci-sop-tree" aria-labelledby="analysisTitle">
          <thead><tr>
            <th scope="col">组织</th><th scope="col">适用线索</th><th scope="col">已完成</th>
            <th scope="col">未完成</th><th scope="col">完成率</th><th scope="col">合格率</th><th scope="col">操作</th>
          </tr></thead>
          <tbody>${body}</tbody>
        </table>
      </div>` : '<div class="ci-org-end">当前范围暂无下级组织数据</div>'}`;
  }
  function openScopeEvidence(leadId, trigger, previous) {
    if (!drillView?.summary) return;
    const row = leadId ? { ...drillView.summary, records: drillView.summary.records.filter(r => r.id === leadId), singleLeadId: leadId } : drillView.summary;
    if (!row.records.length) return;
    showEvidence(row, { leadId }, row.singleLeadId || row.name,
      `${row.name} · ${drillState.path.map(p => p.name).join(' / ') || scope.org}`, trigger, previous);
  }
  function updateScope(patch) {
    saveView();
    scope = { ...scope, ...patch };
    renderFilters();
    showView(currentView, { focus: false });
  }
  function openDialog(id) {
    closeMenus();
    const dialog = $(id); dialog.showModal();
    const body = dialog.querySelector('.badge-field-settings-body'); if (body) body.scrollTop = 0;
  }
  function closeDialog(id) {
    if (id === 'draftDialog' && $('draftStatus').textContent === '有未保存修改') { clearTimeout(draftSaveTimer); saveDraft(); }
    document.querySelector('.main').inert = false;
    document.querySelector('.sidebar').inert = false;
    $(id).close();
  }
  function metrics(items) {
    return `<div class="ci-metrics">${items.map(([label, value, note]) => `<div><span>${esc(label)}</span><strong>${esc(value)}</strong><small>${esc(note)}</small></div>`).join('')}</div>`;
  }
  function findingStats(row) {
    return workspace === 'customers'
      ? `提及 ${row.count}/${row.denominator} 条（${pct(row.share)}）${compare ? `；A ${row.aCount}/${row.aTotal}（${pct(row.aRate)}），B ${row.bCount}/${row.bTotal}（${pct(row.bRate)}）` : ''}`
      : `适用 ${row.count} 条；完成 ${row.done} 条（${pct(row.completion)}）；SOP 合格 ${row.qualifiedCount} 条（${pct(row.qualified)}）${compare ? `；完成/未完成动作的 A 组结果率 ${pct(row.resultDone)} / ${pct(row.resultMissed)}` : ''}`;
  }
  function openDetail(index, trigger, previous) {
    const row = rows[index];
    if (!row) return;
    showEvidence(row, { rowId: row.id }, row.name,
      `${workspace === 'customers' ? M.topics[scope.stage][dimension].label : row.source} · ${scope.brand} · ${scope.model === 'all' ? '全部车型' : scope.model} · ${row.region || scope.org}`,
      trigger, previous);
  }
  function showEvidence(row, origin, title, subtitle, trigger, previous) {
    if (trigger) saveView(trigger);
    selected = row;
    evidenceOrigin = origin;
    evidencePage = previous?.page ?? 1;
    evidenceGroup = previous?.group ?? 'all';
    completion = previous?.completion ?? 'all';
    reviewed = new Set(previous?.reviewed);
    $('detailTitle').textContent = title;
    $('detailSubtitle').textContent = subtitle;
    renderDetail();
    openDialog('detailDialog');
    if (previous) {
      const body = $('detailBody');
      body.scrollTop = previous.scrollTop;
      body.querySelector(`[data-evidence-recording="${CSS.escape(previous.recordId)}"]`)?.focus({ preventScroll: true });
    }
  }
  function evidenceRows() {
    return selected.records.filter(record => (evidenceGroup === 'all' || M.inGroup(scope, record, evidenceGroup)) && (workspace !== 'actions' || completion === 'all' || record.actions[selected.id].complete === (completion === 'done')));
  }
  function evidenceText(record) {
    return workspace === 'customers' ? (record.annotations[dimension].find(a => a.name === selected.name)?.text || '') : record.actions[selected.id].text;
  }
  function openEvidenceRecording(recordId) {
    const record = evidenceRows().find(item => item.id === recordId);
    const text = record && evidenceText(record);
    if (!text) return;
    const recording = {
      id: `CI-${record.id}-${workspace === 'customers' ? dimension : selected.id}`,
      text, speaker: workspace === 'customers' ? '客户' : '销售', store: record.store, advisor: record.advisor,
      scene: M.sceneLabels[record.scene], leadDate: record.issuedAt.slice(0, 10)
    };
    const evidence = { origin: evidenceOrigin, page: evidencePage, group: evidenceGroup, completion,
      reviewed: [...reviewed], scrollTop: $('detailBody').scrollTop, recordId };
    const filtersExpanded = $('insightScopeFilters').querySelector('[data-sd-collapse]')?.getAttribute('aria-expanded') === 'true';
    try {
      const { token, source, target } = evidenceNavigation.remember(recording, { scope, compare, filtersExpanded, view: currentView, evidence });
      const insightEvidence = { token, visits, workspaceViews: [...workspaceViews] };
      window.history.replaceState({ ...window.history.state, insightEvidence }, '', source.href);
      activeEvidenceReturn = token;
      window.location.href = target.href;
    } catch {
      notify('当前浏览器无法保存返回位置。', 'error');
    }
  }
  function renderDetail() {
    if (!selected) return;
    const row = selected;
    const metricItems = workspace === 'customers'
      ? [['提及线索', `${num(row.count)} 条`, `分母 ${num(row.denominator)} 条`], ['提及占比', pct(row.share), '按线索 ID 去重'], ['原文可用样本', `${num(row.records.filter(r => evidenceText(r)).length)} 条`, '均为模拟转写']]
      : [['适用线索', `${num(row.count)} 条`, `完成 ${row.done} / 未完成 ${row.missed}`], ['动作完成率', pct(row.completion), `${row.done}/${row.count}`], ['SOP 合格率', pct(row.qualified), `${row.qualifiedCount}/${row.count}`]];
    const samples = evidenceRows(), pages = Math.max(1, Math.ceil(samples.length / 6));
    evidencePage = Math.min(evidencePage, pages);
    const preview = samples.slice((evidencePage - 1) * 6, evidencePage * 6);
    $('detailBody').innerHTML = `<section class="ci-section">${row.singleLeadId ? '<h3>所在组织的分析指标</h3>' : ''}${metrics(metricItems)}<p class="ci-note">${esc(scopeText()).replaceAll('\n', '<br>')}${row.singleLeadId ? `<br>证据范围：仅线索 ${esc(row.singleLeadId)}` : ''}</p></section>`
      + (workspace === 'actions' ? `<section class="ci-section"><h3>动作定义</h3><p>适用条件：${esc(row.trigger)}</p><p>执行要求：${esc(row.training)}</p></section>` : '')
      + (compare ? `<section class="ci-section"><h3>当前客群对比</h3><p>A：${esc(M.templates[scope.template].label)}<br>B：${esc(M.templates[scope.comparisonTemplate].label)}</p>${metrics([['A 组'+(workspace === 'actions'?'完成率':'占比'), pct(row.aRate), `${row.aCount}/${row.aTotal}`], ['B 组'+(workspace === 'actions'?'完成率':'占比'), pct(row.bRate), `${row.bCount}/${row.bTotal}`], workspace === 'actions' ? ['完成 / 未完成的 A 组结果率', `${pct(row.resultDone)} / ${pct(row.resultMissed)}`, `${row.doneTarget}/${row.done} · ${row.missedTarget}/${row.missed}`] : ['差异（A−B）', row.delta === null ? '—' : row.delta.toFixed(1)+' pp', '仅表达分布差异']])}</section>` : '')
      + `<section class="ci-section"><h3>线索证据 <span class="ci-note">${num(samples.length)} 条 · <span id="detailReviewCount">已复核 ${reviewed.size} 条</span></span></h3><div class="ci-evidence-toolbar"><div class="ci-tools">${compare ? select('evidenceGroup', '客群', evidenceGroup, [['all','全部'],['a','A · '+M.templates[scope.template].label],['b','B · '+M.templates[scope.comparisonTemplate].label]]) : ''}${workspace === 'actions' ? select('completion', '执行', completion, [['all','全部'],['done','已完成'],['missed','未完成']]) : ''}</div><div class="ci-pager"><button class="ci-text" data-evidence-page="-1" type="button" ${evidencePage === 1 ? 'disabled' : ''}>上一页</button><span>${evidencePage}/${pages}</span><button class="ci-text" data-evidence-page="1" type="button" ${evidencePage === pages ? 'disabled' : ''}>下一页</button></div></div>${preview.map(record => {
        const text = evidenceText(record);
        return `<article class="ci-evidence"><header><span>${esc(record.store)} · ${esc(record.advisor)}</span><span>${esc(record.status)}${compare ? ` · ${M.inGroup(scope, record, 'a') ? 'A' : 'B'}组` : ''}</span></header><blockquote>${text ? `${workspace === 'customers' ? '客户' : '销售'}：${esc(text)}` : '该样本只有模拟标签标注，未提供对应原文，不能作为原文证据。'}</blockquote><footer><span>线索 ${esc(record.leadId)}<br>${esc(record.model)} · ${M.sceneLabels[record.scene]}</span><span>下发 ${record.issuedAt.slice(0,10)} · 已满${record.ageDays}天<br>状态截至 ${M.cutoff}</span>${text ? `<button class="ci-text" data-evidence-recording="${esc(record.id)}" type="button" aria-label="查看录音详情：${esc(record.leadId)}">查看录音详情</button>` : ''}</footer><label><input type="checkbox" data-review="${esc(record.id)}" ${reviewed.has(record.id) ? 'checked' : ''} ${text ? '' : 'disabled'}>已复核此条演示证据${workspace === 'actions' ? ` · 动作${record.actions[selected.id].complete ? '已完成' : '未完成'}` : ''}</label></article>`;
      }).join('') || '<p class="ci-note">当前证据筛选无匹配样本，请调整筛选。</p>'}</section><p class="ci-note">模拟标签和话术仅用于验证操作流程。差异不代表原因，未命中也不能直接解释为未执行；真实接入需保留无法判断状态。</p>`;
    updateReviewState();
  }
  function updateReviewState() {
    $('addFinding').disabled = !selected || !reviewed.size;
    if ($('detailReviewCount')) $('detailReviewCount').textContent = `已复核 ${reviewed.size} 条`;
    $('detailFooterNote').textContent = reviewed.size ? `已复核 ${reviewed.size} 条演示证据` : '至少复核 1 条证据后加入草稿';
  }
  function openGroups() {
    groupDraft = scope.comparisonTemplate;
    const options = Object.entries(M.templates)
      .filter(([key, template]) => key !== scope.template && (!template.days || template.days === scope.minAgeDays));
    $('groupOptions').innerHTML = `
      <p class="ci-reference-context">当前分析人群：<strong>${esc(M.templates[scope.template].label)}</strong>。请选择另一种人群作为参照。</p>
      <div class="ci-reference-layout">
        <div class="ci-reference-options" role="radiogroup" aria-label="备选对比客群">
          ${options.map(([key, template]) => `<label>
            <input type="radio" name="comparison-template" data-reference value="${esc(key)}" ${key === groupDraft ? 'checked' : ''}>
            <span class="ci-reference-name">${esc(template.label)}</span>
            <span class="ci-reference-count"><strong>${num(result.counts[key])}</strong><small>条</small></span>
          </label>`).join('')}
        </div>
        <div class="ci-reference-detail" id="groupReferenceDetail" aria-live="polite" aria-atomic="true"></div>
      </div>`;
    renderGroupReferenceDetail();
    $('groupError').hidden = true; openDialog('groupDialog');
  }
  function renderGroupReferenceDetail() {
    const template = M.templates[groupDraft];
    $('groupReferenceDetail').innerHTML = `
      <p class="ci-reference-caption">参照客群</p>
      <h3>${esc(template.label)}</h3>
      <span class="ci-reference-count"><strong>${num(result.counts[groupDraft])}</strong><small>条线索</small></span>
      <p class="ci-reference-description">${esc(template.description)}</p>`;
  }
  function evidenceDateText(e) { return e.issuedAt ? `下发${e.issuedAt.slice(0,10)} · 已满${e.ageDays}天 · 状态截至${e.statusAsOf.slice(0,10)}` : `历史草稿原口径：进入${e.t0 || '—'} · 结果确认${e.resultDate || '—'}`; }
  function saveDraft() {
    draft.sales = $('salesText').value; draft.operations = $('operationsText').value; draft.owner = $('draftOwner').value; draft.reviewDate = $('draftReviewDate').value;
    try { localStorage.setItem(storageKey, JSON.stringify(draft)); $('draftStatus').textContent = '已保存到当前浏览器'; return true; }
    catch { $('draftStatus').textContent = '浏览器保存失败，请下载留存'; notify('无法保存草稿，请下载留存。', 'error'); return false; }
  }
  function renderDraftItems() {
    $('draftItems').innerHTML = draft.items.length ? draft.items.map((item, index) => `<article class="ci-draft-item"><header><strong>${esc(item.name)}</strong><button class="ci-text" type="button" data-remove-item="${index}">移除</button></header><p>${esc(item.kind)} · ${esc(item.stats)}</p>${item.reference ? `<p>动作定义中的参考执行要求：${esc(item.reference)}</p>` : ''}<details><summary>查看加入时的范围与 ${item.evidence.length} 条复核证据</summary><p>${esc(item.scopeText)}</p>${item.evidence.map(e => `<blockquote>${esc(e.text)}<br>线索 ${esc(e.id)} · ${esc(e.store)} · ${esc(e.advisor)}</blockquote>`).join('')}</details></article>`).join('') : '<div class="ci-empty-draft">尚未添加分析依据<br>从客户标签或SOP详情中复核证据后添加。</div>';
    $('downloadDraft').disabled = !draft.items.length;
  }
  function openDraft() {
    renderDraftItems(); $('salesText').value = draft.sales; $('operationsText').value = draft.operations; $('draftOwner').value = draft.owner; $('draftReviewDate').value = draft.reviewDate;
    openDialog('draftDialog');
  }
  function changeSelect(id, value) {
    if (id === 'analysisPageSize' && activePager && pageSizes.includes(Number(value))) {
      activePager.size = Number(value); activePager.page = 1; render(); return;
    }
    if (id === 'leadStatus') { selectTemplate(value); return; }
    if (id === 'dimension') { openProfileDetail(value); return; }
    if (id === 'evidenceGroup' || id === 'completion') { if (id === 'evidenceGroup') evidenceGroup = value; else completion = value; evidencePage = 1; renderDetail(); return; }
    if (id === 'minAgeDays') updateScope({ minAgeDays: Number(value) });
  }
  function showSummarySegment(summarySegment) {
  const { summaryKey: key, summaryIndex, summaryField: field } = summarySegment.dataset;
  const items = M.distribution(result, key), row = items[Number(summaryIndex)];
  if (!row) return;
  const count = row[field], denominator = field === 'aCount' ? row.aTotal : field === 'bCount' ? row.bTotal : row.denominator;
  const rate = field === 'aCount' ? row.aRate : field === 'bCount' ? row.bRate : row.share;
  const total = items.reduce((sum, item) => sum + (Number(item[field]) || 0), 0);
  const selection = $('summarySelection');
  selection.innerHTML = `<span>${esc(M.topics[scope.stage][key].label)}${field === 'aCount' ? ' · A组' : field === 'bCount' ? ' · B组' : ''}</span><strong>${esc(row.name)} ${pct(rate)}</strong><span>提及 ${num(count)} / ${num(denominator)} 条可分析线索</span><small>堆积构成占比 ${total ? (count / total * 100).toFixed(1) : '0.0'}%</small>`;
  selection.hidden = false;
  const container = $('profileDirectory'), containerBox = container.getBoundingClientRect(), segmentBox = summarySegment.getBoundingClientRect();
  const left = Math.min(segmentBox.right - containerBox.left + 10, container.clientWidth - selection.offsetWidth - 10);
  const top = Math.max(8, Math.min(segmentBox.top - containerBox.top, container.clientHeight - selection.offsetHeight - 8));
  selection.style.left = `${Math.max(8, left)}px`;
  selection.style.top = `${top}px`;
  document.querySelectorAll('.ci-summary-segment.is-selected').forEach(el => el.classList.remove('is-selected'));
  summarySegment.classList.add('is-selected');

  }
  function hideSummarySegment() {
    const tip = $('summarySelection');
    if (tip) tip.hidden = true;
    document.querySelectorAll('.ci-summary-segment.is-selected').forEach(el => el.classList.remove('is-selected'));
  }
  document.addEventListener('mouseover', event => {
    const segment = event.target.closest('[data-summary-key]');
    if (segment && !segment.contains(event.relatedTarget)) showSummarySegment(segment);
  });
  document.addEventListener('mouseout', event => {
    const segment = event.target.closest('[data-summary-key]');
    if (segment && !segment.contains(event.relatedTarget)) hideSummarySegment();
  });
  document.addEventListener('focusin', event => {
    const segment = event.target.closest('[data-summary-key]');
    if (segment) showSummarySegment(segment);
  });
  document.addEventListener('focusout', event => {
    if (event.target.closest('[data-summary-key]')) hideSummarySegment();
  });
  document.addEventListener('click', event => {
    const target = event.target;
    const dateButton = target.closest('#dateMenu button');
    if (dateRange && dateButton) {
      const { rangeShortcut, rangeNav, rangeField, rangeValue, rangeApply, rangeCancel } = dateButton.dataset;
      if (rangeApply) { commitDateRange(); return; }
      if (rangeCancel) { closeMenus(); $('dateTrigger').focus(); return; }
      if (rangeValue) { dateRange.pick(rangeValue); renderDateRange(rangeValue); return; }
      if (rangeShortcut) dateRange.preset(rangeShortcut);
      if (rangeField) dateRange.selectField(rangeField);
      if (rangeNav) dateRange.navigate(Number(rangeNav));
      renderDateRange();
      const selector = rangeNav ? `[data-range-nav="${rangeNav}"]:not(:disabled)`
        : rangeField ? `[data-range-field="${rangeField}"]` : `[data-range-shortcut="${rangeShortcut}"]`;
      ($('dateMenu').querySelector(selector) || $('dateMenu').querySelector('.session-date-tab.active')).focus({ preventScroll: true });
      return;
    }
    if (scopeHelp.open && !scopeHelp.contains(target)) scopeHelp.open = false;
    const templateButton = target.closest('[data-template]'); if (templateButton) { selectTemplate(templateButton.dataset.template); return; }
    // Shared filters may replace the clicked control before the event reaches the document.
    const eventPath = event.composedPath();
    if (eventPath.includes($('insightScopeFilters')) && !eventPath.includes($('mainFilters'))) return;
    const option = target.closest('[role="option"][data-value]');
    if (option) { const control = option.closest('[data-select]'), id = control.dataset.select, value = option.dataset.value; closeMenus(); changeSelect(id, value); document.querySelector(`[data-select="${id}"] .session-select-trigger`)?.focus(); return; }
    if (target.closest('#dateTrigger')) {
      if (dateRange) { closeMenus(); $('dateTrigger').focus(); } else openDateRange();
      return;
    }
    const trigger = target.closest('.ci-select .session-select-trigger');
    if (trigger) {
      const control = trigger.closest('.ci-select'), menu = control.querySelector('.session-menu-panel'), open = menu.hidden;
      closeMenus(); menu.hidden = !open; control.classList.toggle('is-open', open); trigger.setAttribute('aria-expanded', String(open)); return;
    }
    if (!target.closest('.ci-select')) closeMenus();
    if (target.closest('[data-profile-home]')) { showProfileOverview(); return; }
    if (target.closest('[data-summary-expand]')) { toggleProfileSummary(); return; }
    const profileViewButton = target.closest('[data-profile-view]');
    if (profileViewButton) { selectProfileView(profileViewButton, event.detail > 0); return; }
    const profileLink = target.closest('[data-profile-dimension]');
    if (profileLink) {
      const key = profileLink.dataset.profileDimension;
      if (isProfileOverview()) { const card = $('profile-card-' + key); card?.scrollIntoView({ block: 'center', behavior: 'smooth' }); card?.focus({ preventScroll: true }); }
      else openProfileDetail(key, profileLink);
      return;
    }
    const profileDownload = target.closest('[data-profile-download]');
    if (profileDownload) { downloadProfileImage(profileDownload.dataset.profileDownload); return; }
    const profileExpand = target.closest('[data-profile-expand]');
    if (profileExpand) {
      // The donut forwards clicks to this button without a mouse click count.
      toggleProfileTags(profileExpand, event.detail > 0 || !profileExpand.matches(':focus-visible'));
      return;
    }
    const profileDetail = target.closest('[data-profile-detail]'); if (profileDetail) { openProfileDetail(profileDetail.dataset.profileDetail, profileDetail); return; }
    const orgEntry = target.closest('[data-org-entry]');
    if (orgEntry) {
      const key = orgEntry.dataset.orgEntry;
      openAnalysis({ dimension: key, customerView: 'detail', byRegion: false,
        drillState: { kind: 'customers', dimension: key, targetName: M.topics[scope.stage][key].label, path: [], organizationMode: 'all' }
      }, orgEntry, { orgView: 'cards' });
      return;
    }
    const orgToggle = target.closest('[data-org-view], [data-org-metric]');
    if (orgToggle) {
      if (orgToggle.dataset.orgView) orgView = orgToggle.dataset.orgView;
      else orgMetric = orgToggle.dataset.orgMetric;
      render();
      $('organizationDrill').querySelector('.ci-org-switcher [aria-pressed="true"]')?.focus({ preventScroll: true });
      return;
    }
    const orgExpand = target.closest('[data-org-expand]'); if (orgExpand) { const id=orgExpand.dataset.orgExpand; expandedOrgs.has(id) ? expandedOrgs.delete(id) : expandedOrgs.add(id); render(); return; }
    const treeToggle = target.closest('[data-tree-toggle]');
    if (treeToggle) {
      const index = Number(treeToggle.dataset.treeToggle);
      const path = orgTreePaths[index];
      if (!path) return;
      const scrollLeft = tableScroller().scrollLeft;
      const control = treeToggle.matches('.ci-tree-toggle') ? '.ci-tree-toggle' : '.table-link';
      const key = JSON.stringify(path);
      expandedOrgTree.has(key) ? expandedOrgTree.delete(key) : expandedOrgTree.add(key);
      render();
      const table = tableScroller();
      table.scrollLeft = scrollLeft;
      table.querySelector(`${control}[data-tree-toggle="${index}"]`)?.focus({ preventScroll: true });
      return;
    }
    const treeEntry = target.closest('[data-tree-tag], [data-tree-open]');
    if (treeEntry) { openOrganizationPath(orgTreePaths[Number(treeEntry.dataset.treeTag ?? treeEntry.dataset.treeOpen)], treeEntry); return; }
    const orgNext = target.closest('[data-org-next]');
    if (orgNext) {
      const child = drillView.children[Number(orgNext.dataset.orgNext)];
      if (child) openOrganizationPath([...drillState.path, organizationStep(child)], orgNext);
      return;
    }
    const orgMode = target.closest('[data-org-mode]');
    if (orgMode) {
      openAnalysis({ drillState: { ...drillState, organizationMode: 'all', targetId: null,
        targetName: M.topics[scope.stage][dimension].label } }, orgMode);
      return;
    }
    const profileDrill = target.closest('[data-profile-drill]');
    if (profileDrill) { startDrill(Number(profileDrill.dataset.profileIndex), profileDrill, profileDrill.dataset.profileDrill); return; }
    if (target.closest('[data-action-sort]')) {
      actionSort = actionSort === 'asc' ? 'desc' : 'asc';
      actionPager.page = 1;
      render();
      $('analysisHead').querySelector('[data-action-sort]')?.focus({ preventScroll: true });
      return;
    }
    const pageNumber = target.closest('[data-analysis-page]');
    if (pageNumber) { goToPage(pageNumber.dataset.analysisPage, '[aria-current="page"]'); return; }
    const step = target.closest('[data-page-step]');
    if (step && activePager) { goToPage(activePager.page + Number(step.dataset.pageStep), `[data-page-step="${step.dataset.pageStep}"]:not(:disabled)`); return; }
    const downward = target.closest('[data-start-drill]');
    if (downward) {
      startDrill(Number(downward.dataset.startDrill), downward.matches('[data-analysis-entry]') ? downward : downward.querySelector('[data-analysis-entry]'));
      return;
    }
    const upward = target.closest('[data-drill-back]');
    if (upward) { returnToView(returnPath[Number(upward.dataset.drillBack)]?.view); return; }
    const leadEvidence = target.closest('[data-lead-evidence]'); if (leadEvidence) { openScopeEvidence(leadEvidence.dataset.leadEvidence, leadEvidence); return; }
    const scopeEvidence = target.closest('#scopeEvidence'); if (scopeEvidence) { openScopeEvidence(null, scopeEvidence); return; }
    const detail = target.closest('[data-detail]'); if (detail) { openDetail(Number(detail.dataset.detail), detail); return; }
    const recording = target.closest('[data-evidence-recording]'); if (recording) { openEvidenceRecording(recording.dataset.evidenceRecording); return; }
    const close = target.closest('[data-close]'); if (close) { closeDialog(close.dataset.close); return; }
    const page = target.closest('[data-evidence-page]'); if (page) { evidencePage += Number(page.dataset.evidencePage); renderDetail(); return; }
    const remove = target.closest('[data-remove-item]'); if (remove) { draft.items.splice(Number(remove.dataset.removeItem), 1); renderDraftItems(); saveDraft(); return; }
    if (target.id === 'byRegion') { byRegion = !byRegion; render(); return; }
  });
  document.addEventListener('mouseover', event => {
    const date = event.target.closest('[data-range-value]');
    if (date && dateRange?.hover(date.dataset.rangeValue)) {
      $('dateMenu').querySelectorAll('[data-range-value]').forEach(button =>
        button.classList.toggle('in-range', dateRange.inRange(button.dataset.rangeValue)));
    }
  });
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && dateRange) { closeMenus(); $('dateTrigger').focus(); event.preventDefault(); event.stopPropagation(); return; }
    if (event.key === 'Escape' && scopeHelp.open && scopeHelp.contains(event.target)) { scopeHelp.open = false; event.preventDefault(); return; }
    const dayButton = event.target.closest('[data-range-value]');
    if (dayButton && dateRange && ['ArrowLeft','ArrowRight','ArrowUp','ArrowDown','Home','End','PageUp','PageDown'].includes(event.key)) {
      event.preventDefault();
      const current = dayButton.dataset.rangeValue;
      let next;
      if (event.key === 'PageUp' || event.key === 'PageDown') next = D.addMonths(current,event.key === 'PageUp' ? -1 : 1);
      else {
        const weekday = (new Date(current+'T00:00:00Z').getUTCDay() + 6) % 7;
        const offset = {ArrowLeft:-1,ArrowRight:1,ArrowUp:-7,ArrowDown:7,Home:-weekday,End:6-weekday}[event.key];
        next = D.day(current,offset);
      }
      if (dateRange.reveal(next)) { dateRange.hover(next); renderDateRange(next); }
      return;
    }
    if (event.target.closest('[data-template]') && ['ArrowLeft','ArrowRight','Home','End'].includes(event.key)) {
      event.preventDefault(); const keys = Object.keys(M.templates), index = keys.indexOf(scope.template);
      selectTemplate(keys[event.key === 'Home' ? 0 : event.key === 'End' ? keys.length-1 : (index+(event.key === 'ArrowLeft' ? -1 : 1)+keys.length)%keys.length]); return;
    }
    const viewTab = event.target.closest('[data-profile-view]');
    if (viewTab && ['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) {
      event.preventDefault();
      const next = { Home: 'chart', End: 'list' }[event.key] ?? (viewTab.dataset.profileView === 'chart' ? 'list' : 'chart');
      selectProfileView($(`profile-view-${next}`), false);
      return;
    }
    const control = event.target.closest('.ci-select');
    if (event.key === 'Escape' && control?.classList.contains('is-open')) { closeMenus(); control.querySelector('.session-select-trigger').focus(); event.preventDefault(); event.stopPropagation(); return; }
    if (control && ['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) {
      const menu = control.querySelector('[role="listbox"]'); if (!menu) return;
      event.preventDefault(); menu.hidden = false; control.classList.add('is-open'); control.querySelector('.session-select-trigger').setAttribute('aria-expanded', 'true');
      const options = [...menu.querySelectorAll('[role="option"]')], index = options.indexOf(document.activeElement);
      options[event.key === 'Home' ? 0 : event.key === 'End' ? options.length - 1 : (index + (event.key === 'ArrowUp' ? -1 : 1) + options.length) % options.length]?.focus();
    }
  });
  document.addEventListener('change', event => {
    const input = event.target;
    if (input.matches('[data-review]')) { if (input.checked) reviewed.add(input.dataset.review); else reviewed.delete(input.dataset.review); updateReviewState(); }
    if (input.matches('[data-reference]')) {
      groupDraft = input.value;
      renderGroupReferenceDetail();
    }
  });
  document.querySelector('main.main').append($('tpl-customer-insight').content);
  const scopeHelp = $('insightScopeHelp');
  const workspaceTabs = $('customerTab').parentElement;
  workspaceTabs.querySelectorAll('[data-workspace]').forEach(button => {
    button.addEventListener('click', event => {
      const next = button.dataset.workspace;
      if (next === workspace || pendingReturn) return;
      workspaceTabs.classList.toggle('animate-selection', event.detail > 0);
      saveView();
      const previous = workspaceViews.get(next);
      const view = previous ? { ...previous } : {
        route: { workspace: next, customerView: 'overview', dimension: 'resistance', byRegion: false, drillState: null },
        parent: null,
        presentation: newPresentation(currentView.presentation, { summaryBatch: 0, summaryExpanded: false })
      };
      pushView(view, { focus: false });
    });
    button.addEventListener('keydown', event => {
      if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
      event.preventDefault();
      const tabId = { Home: 'customerTab', End: 'actionTab' }[event.key]
        ?? (workspace === 'customers' ? 'actionTab' : 'customerTab');
      const next = $(tabId);
      if (next.getAttribute('aria-selected') !== 'true') next.click();
      next.focus({ preventScroll: true });
    });
  });
  function reset() {
    closeMenus(); saveView();
    scope = { ...M.defaults(), filters: {}, organizationDimension: 'organization' };
    compare = false;
    const view = {
      route: { workspace, customerView: 'overview', dimension: 'resistance', byRegion: false, drillState: null },
      parent: null,
      presentation: newPresentation(currentView.presentation, {
        scrollTop: 0, summaryBatch: 0, summaryExpanded: false, actionPager: { ...actionPager, page: 1 }
      })
    };
    workspaceViews.clear();
    visits[visitIndex] = view;
    renderFilters();
    showView(view, { focus: false });
  }
  $('analysisPageJump').addEventListener('change', event => goToPage(event.target.value));
  $('analysisPageJump').addEventListener('keydown', event => {
    if (event.key === 'Enter') { event.preventDefault(); goToPage(event.target.value, '#analysisPageJump'); }
  });
  $('emptyReset').onclick = reset;
  scopeHelp.addEventListener('toggle', () => { if (scopeHelp.open) closeMenus(); });
  $('toggleCompare').onclick = openGroups;
  $('stopCompare').onclick = () => { compare = false; updateScope({}); };
  $('editGroups').onclick = openGroups;
  $('applyGroups').onclick = () => {
    if (!Object.hasOwn(M.templates, groupDraft) || groupDraft === scope.template) { $('groupError').hidden = false; $('groupError').textContent = '请选择不同的对比客群。'; return; }
    closeDialog('groupDialog'); compare = true; updateScope({ comparisonTemplate: groupDraft });
  };
  $('detailDialog').addEventListener('close', () => {
    selected = null;
    evidenceOrigin = null;
    if (!activeEvidenceReturn) return;
    const source = new URL(window.location.href);
    if (source.searchParams.get(evidenceNavigation.param) === activeEvidenceReturn) {
      source.searchParams.delete(evidenceNavigation.param);
      const { insightEvidence, ...state } = window.history.state || {};
      window.history.replaceState(state, '', source.href);
    }
    activeEvidenceReturn = null;
  });
  $('addFinding').onclick = () => {
    if (!selected || !reviewed.size) return;
    const key = JSON.stringify([workspace, dimension, selected.id, scopeText()]);
    if (draft.items.some(item => item.key === key)) {
      notify('该分析项已在草稿中。');
    } else if (draft.items.length >= 30) {
      notify('草稿最多保留 30 项，请先整理已有依据。');
    } else {
      const evidence = selected.records.filter(r => reviewed.has(r.id)).map(r => ({ id: r.id, text: evidenceText(r), store: r.store, advisor: r.advisor, issuedAt: r.issuedAt, ageDays: r.ageDays, statusAsOf: M.snapshotAt }));
      draft.items.push({ key, name: selected.name, kind: workspace === 'customers' ? '客户画像依据' : 'SOP依据', reference: workspace === 'actions' ? selected.training : '', stats: findingStats(selected), scopeText: scopeText(), scope: { ...structuredClone(scope), drill: drillState ? structuredClone(drillState) : null }, compare, evidence, addedAt: new Date().toISOString() });
      try { localStorage.setItem(storageKey, JSON.stringify(draft)); notify('已加入策略草稿。', 'success'); }
      catch { notify('已加入本次草稿，浏览器保存失败，请下载留存。', 'error'); }
    }
    // Keep the evidence modal open beneath the draft so its page, scroll and reviewed items survive.
    openDraft();
  };
  $('saveDraft').onclick = () => { if (saveDraft()) notify('草稿已保存到当前浏览器。', 'success'); };
  $('draftForm').addEventListener('submit', event => event.preventDefault());
  $('draftForm').addEventListener('input', () => { draft.sales = $('salesText').value; draft.operations = $('operationsText').value; draft.owner = $('draftOwner').value; draft.reviewDate = $('draftReviewDate').value; $('draftStatus').textContent = '有未保存修改'; clearTimeout(draftSaveTimer); draftSaveTimer = setTimeout(saveDraft, 350); });
  $('downloadDraft').onclick = () => {
    if (!draft.items.length) return; saveDraft();
    const text = `# 客户洞察策略草稿（演示）\n\n所有数据及话术均为演示，不代表真实经营表现；建议由业务人员填写。\n\n## 分析依据\n\n${draft.items.map((item, i) => `### ${i + 1}. ${item.name}\n\n${item.scopeText}\n\n${item.stats}\n\n已复核证据：\n${item.evidence.map(e => `- ${e.id}｜${e.store}｜${e.advisor}｜${evidenceDateText(e)}\n  ${e.text}`).join('\n')}`).join('\n\n')}\n\n## 销售策略\n\n${draft.sales || '待业务补充'}\n\n## 运营策略\n\n${draft.operations || '待业务补充'}\n\n负责人：${draft.owner || '待明确'}\n计划复盘日期：${draft.reviewDate || '待明确'}\n\n关联差异不代表因果；本草稿未修改正式SOP或下发任务。\n`;
    const url = URL.createObjectURL(new Blob([text], { type: 'text/markdown;charset=utf-8' })), link = document.createElement('a');
    link.href = url; link.download = '客户洞察V2-策略草稿.md'; document.body.appendChild(link); link.click(); link.remove(); setTimeout(() => URL.revokeObjectURL(url), 1000);
    notify('策略草稿下载已开始。', 'success');
  };
  document.querySelectorAll('dialog').forEach(dialog => {
    dialog.addEventListener('cancel', event => { event.preventDefault(); closeDialog(dialog.id); });
    dialog.addEventListener('close', () => { document.querySelector('.main').inert = false; document.querySelector('.sidebar').inert = false; });
    dialog.addEventListener('click', event => { const rect = dialog.getBoundingClientRect(); if (event.target === dialog && (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom)) closeDialog(dialog.id); });
  });
  const summaryDirectory = $('profileDirectory');
  const resizeSummaryForViewport = () => resizeProfileBatches(profileSummaryWidth(summaryDirectory));
  twoColumnProfileGrid.addEventListener('change', resizeSummaryForViewport);
  oneColumnProfileGrid.addEventListener('change', resizeSummaryForViewport);
  new ResizeObserver(([entry]) => resizeProfileBatches(entry.contentRect.width)).observe(summaryDirectory);
  window.history.scrollRestoration = 'manual';
  if (savedEvidenceView) {
    scope = savedEvidenceView.scope;
    compare = savedEvidenceView.compare;
    if (savedHistory) {
      visits.push(...savedHistory.visits);
      for (const [tab, view] of savedHistory.workspaceViews) workspaceViews.set(tab, view);
      visitIndex = entryState.insight.index;
    } else {
      visits.push(savedEvidenceView.view);
    }
    writeVisit('replaceState');
    renderFilters();
    showView(visits[visitIndex]);
    const previous = savedEvidenceView.evidence;
    activeEvidenceReturn = returnToken;
    if (previous.origin.rowId) openDetail(rows.findIndex(row => row.id === previous.origin.rowId), null, previous);
    else openScopeEvidence(previous.origin.leadId, null, previous);
  } else {
    currentView = { route: readRoute(), parent: null };
    visits.push(currentView);
    workspaceViews.set(workspace, currentView);
    writeVisit('replaceState');
    renderFilters();
    render({ playProfileIntro: true });
    saveView();
  }
  if ($('reportDialog')?.ownerDocument) {
    reportCenter = window.InsightReports.mount({ root: $('reportDialog'), notify,
      getSnapshot: () => !result.errors.length && result.records.length ? window.InsightReportModel.snapshot(result, scopeText(scope, compare, false)) : null });
    $('generateReport').onclick = () => reportCenter.submit();
  }
})();
