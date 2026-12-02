(function (window) {
  'use strict';

  const param = 'insightEvidenceReturn';
  const storagePrefix = 'voice-qc-insight-evidence-v1:';

  function remember(recording, viewState) {
    const token = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
    const source = new URL(window.location.href);
    source.pathname = new URL('./index.html', source).pathname;
    source.searchParams.set(param, token);
    const target = new URL('../../session/index.html', source);
    target.search = new URLSearchParams({ route: 'session-detail', sessionId: recording.id, [param]: token });
    window.sessionStorage.setItem(storagePrefix + token, JSON.stringify({
      recording, viewState, search: source.search, hash: source.hash
    }));
    return { token, source, target };
  }

  function read(token) {
    if (!token) return null;
    try {
      const saved = JSON.parse(window.sessionStorage.getItem(storagePrefix + token));
      if (saved?.recording?.id && saved.recording.text && saved.viewState?.scope && saved.viewState.view?.route && saved.viewState.evidence?.origin &&
          new URLSearchParams(saved.search).get(param) === token) return saved;
    } catch { /* A detail opened without its original tab falls back to the standard return. */ }
    return null;
  }

  window.InsightEvidenceNavigation = { param, remember, read };

  const params = new URLSearchParams(window.location.search);
  if (params.get('route') !== 'session-detail') return;
  const saved = read(params.get(param));
  if (!saved || saved.recording.id !== params.get('sessionId')) return;
  const pageHost = document.getElementById('pageHost');
  if (!pageHost) return;

  function connectDetail() {
    const current = new URLSearchParams(window.location.search);
    if (current.get(param) !== params.get(param) || current.get('sessionId') !== saved.recording.id) return;
    const back = pageHost.querySelector('[data-session-detail-back]');
    if (!back || back.dataset.insightEvidenceBound) return;
    back.dataset.insightEvidenceBound = 'true';
    const source = new URL('../客户洞察/v2/index.html', window.location.href);
    source.search = saved.search;
    source.hash = saved.hash;
    back.textContent = '返回证据弹窗';
    back.href = source.href;
    if (document.referrer === source.origin + source.pathname + source.search && window.history.length > 1) {
      back.addEventListener('click', event => {
        if (event.defaultPrevented || event.button > 0 || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
        event.preventDefault();
        window.history.back();
      });
    }

    const { id, text, speaker, store, advisor, scene, leadDate } = saved.recording;
    const set = (selector, value) => { pageHost.querySelector(selector).textContent = value; };
    set('#sessionDetailRecordId', `样本ID: ${id}`);
    set('#sessionDetailDate', `线索下发: ${leadDate}`);
    set('#sessionDetailStore', `${store} · ${advisor}`);
    set('#sessionDetailContextPill', `${scene} / 演示证据`);
    set('.session-ai-header .panel-title h3', '录音证据');
    set('.session-ai-header .panel-title p', '客户洞察 V2 · 模拟转写');
    set('.session-ai-sketch-text', '本样本提供模拟转写片段。');
    set('.session-ai-intention-list', '暂无意向分析。');
    set('.session-ai-suggestion-card', '暂无跟进建议。');

    const excerpt = document.createElement('div');
    excerpt.className = `bubble ${speaker === '销售' ? 'sales' : 'customer'}`;
    const heading = document.createElement('div');
    heading.className = 'bubble-head';
    heading.textContent = speaker;
    const body = document.createElement('div');
    body.className = 'bubble-copy';
    body.textContent = text;
    excerpt.append(heading, body);
    pageHost.querySelector('#sessionAiTranscriptPanel .transcript-list').replaceChildren(excerpt);
    pageHost.querySelector('[data-session-ai-view="transcript"]').click();
  }

  new MutationObserver(connectDetail).observe(pageHost, { childList: true });
  connectDetail();
})(window);
