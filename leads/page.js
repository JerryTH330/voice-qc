/* 线索列表 independent page bootstrap. */
window.__AI_QC_DEFAULT_ROUTE = 'leads';
(function loadPageRuntime() {
  function isCloudDetail(search) {
    const params = new URLSearchParams(search);
    return params.get('route') === 'leads-detail' && /^LEAD-DEMO-CLOUD-\d{3}$/.test(params.get('leadId'));
  }
  const scripts = [
    "../leads/organization-data.js?v=20261028-full-sync-v1",
    "../shared/organization-directory.js?v=20261028-full-sync-v1",
    "../device-management/organization-data.js?v=20261028-full-sync-v1",
    "../session/real-recording-data.js?v=20261028-full-sync-v1",
    "../leads/real-lead-data.js?v=20261028-full-sync-v1",
    "../shared/linked-demo-data.js?v=20261214-scene-return-v1",
    "../shared/badge-history-data.js?v=20261028-full-sync-v1",
    "../shared/recording-data-model.js?v=20261214-scene-return-v1",
    // 仅从外呼样本跳入的单条详情需要关联数据，常规线索列表不加载。
    ...(window.location?.search && isCloudDetail(window.location.search) ? ["../shared/cloud-recording-demo.js?v=20261214-scene-return-v1"] : []),
    "../shared/unified-data.js?v=20261214-scene-return-v1",
    "../factory-multi-select-filter-utils.js?v=20261028-full-sync-v1",
    "../shared/issue-rule-list.js?v=20261102-business-scenes-v1",
    "../date-filter-component-utils.js?v=20261124-all-time-data-v1",
    "../device-management/xlsx-export-utils.js?v=20261028-full-sync-v1",
    "../shared/field-settings-interactions.js?v=20261028-full-sync-v1",
    "../shared/chart-palette.js?v=20261124-chart-palette-v1",
    "../shared/unified-dashboard.js?v=20261214-scene-return-v1",
    "../app-runtime.js?v=20261214-scene-return-v1",
    "./leads-modern-runtime.js?v=20261214-scene-return-v1"
];
  const loadNext = (index) => {
    if (index >= scripts.length) return;
    const script = document.createElement('script');
    script.src = scripts[index];
    script.onload = () => loadNext(index + 1);
    script.onerror = () => { throw new Error('Failed to load ' + scripts[index]); };
    document.body.appendChild(script);
  };
  loadNext(0);
})();
