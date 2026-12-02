const test=require('node:test'),assert=require('node:assert/strict');
const {setup}=require('./helpers/unified-dom.cjs');
function detail(route, id, source = 'leads', { returnView, focusLeadId } = {}) {
  const recording = route === 'session-detail';
  const params = new URLSearchParams({ route, [recording ? 'sessionId' : 'leadId']: id, leadSource: source });
  if (returnView) params.set('leadReturnView', returnView);
  if (focusLeadId) params.set('focusLeadId', focusLeadId);
  return setup('store', '', { file: recording ? 'session/index.html' : 'leads/index.html', search: '?' + params });
}
test('unknown lead and recording IDs never display template facts',()=>{
  for(const route of ['leads-detail','session-detail']){
    const h=detail(route,'missing-record');
    assert.match(h.host.textContent,/未找到.*记录/);
    assert(!h.host.querySelector('[data-lead-session-link]'));
    assert.doesNotMatch(h.host.textContent,/N60|有两个孩子/);
  }
});
test('original lead details clear template journey, tags and model',()=>{
  const base=setup('store'),l=base.window.AIQCData.leads.find(l=>!l.linkedDemo&&l.associationMissing);base.controller.destroy();
  const h=detail('leads-detail',l.id,'advisor');
  assert.match(h.host.querySelector('#leadDetailLeadId').textContent,new RegExp(l.id));
  assert.match(h.host.querySelector('#leadDetailEvidenceText').textContent,/关联缺失/);
  assert.equal(h.host.querySelectorAll('[data-lead-session-link]').length,0);
  assert.equal(h.host.querySelectorAll('.lead-detail-hero-step').length,0);
  assert.doesNotMatch(h.host.textContent,/N60|有两个孩子|18-24岁/);
});
test('undetermined lead intent uses neutral styles and shows the linked-record icon', () => {
  const { host } = detail('leads-detail', 'LEAD-LINK-LINK-50-0058');
  const marker = host.querySelector('#leadDetailHeroEvolutionSteps .lead-detail-hero-step-marker');
  assert.equal(marker.textContent, '无法判断');
  assert(!marker.matches('.tone-red, .tone-amber, .tone-blue'));
  const summary = host.querySelector('#leadDetailIntentLevel');
  assert.equal(summary.textContent, 'AI意向级别：无法判断');
  assert(summary.classList.contains('level-undetermined'));
  const label = [...host.querySelectorAll('.journey-section-label')].find(node => node.textContent.trim() === '关联记录');
  assert.equal(label.querySelector('.journey-section-icon').getAttribute('src'), '../assets/navigation/leads.svg');
});
test('returning from a linked lead detail restores the originating list view without adding a lead ID filter', () => {
  const id = 'LEAD-LINK-LINK-50-0058';
  for (const [returnView, focusLeadId] of [['leads', null], ['customers', null], ['leads', id], ['customers', id]]) {
    const h = detail('leads-detail', id, 'leads', { returnView, focusLeadId });
    h.run('shared/field-settings-interactions.js');
    h.run('leads/leads-modern-runtime.js');
    h.click('.lead-detail-back-button');
    const params = new URLSearchParams(h.window.location.search);
    assert.equal(params.get('route'), 'leads');
    assert.equal(params.get('leadsView'), returnView);
    assert.equal(params.get('focusLeadId'), returnView === 'leads' ? focusLeadId : null);
  }
});
test('recording detail returns to the exact lead, journey card and expanded summary', () => {
  const id = 'LEAD-LINK-LINK-50-0058';
  const original = detail('leads-detail', id, 'leads', { returnView: 'customers' });
  const main = original.window.document.querySelector('main.main');
  const style = original.window.getComputedStyle;
  original.window.getComputedStyle = element => element === main ? { ...style(element), overflowY: 'auto' } : style(element);
  original.click('[data-journey-card-toggle]');
  main.scrollTop = 284;
  const link = original.click('[data-lead-session-link]');
  const recordingUrl = new URL(link.getAttribute('href'), original.window.location.href);
  const originalUrl = new URL(original.window.location.href);
  assert(!link.hasAttribute('target'));
  assert.equal(recordingUrl.searchParams.get('sessionId'), link.dataset.sessionId);
  const returnParams = new URLSearchParams(recordingUrl.searchParams.get('returnLeadDetail'));
  assert.equal(returnParams.toString(), originalUrl.searchParams.toString());
  const position = JSON.parse(originalUrl.searchParams.get('leadRecordingPosition'));
  assert.equal(position.scrollTop, 284);
  assert.equal(position.expandedEntry, position.entry);

  const openRecording = search => setup('store', '', { file: 'session/index.html', search });
  const recording = openRecording(recordingUrl.search);
  const back = recording.host.querySelector('[data-session-detail-back]');
  assert.equal(back.textContent, '返回线索详情');
  const backUrl = new URL(back.getAttribute('href'));
  assert.equal(backUrl.pathname, originalUrl.pathname);
  assert.equal(backUrl.searchParams.toString(), originalUrl.searchParams.toString());
  const returned = setup('store', '', { file: 'leads/index.html', search: backUrl.search });
  assert.match(returned.host.querySelector('#leadDetailLeadId').textContent, new RegExp(id));
  assert.equal(returned.host.querySelector('.lead-detail-back-button').textContent, '返回客户列表');
  assert.equal(returned.host.querySelector('.is-summary-expanded')?.dataset.leadJourneyEntry, position.entry);

  recordingUrl.searchParams.set('sessionId', 'another-recording');
  const unrelated = openRecording(recordingUrl.search);
  assert.equal(unrelated.host.querySelector('[data-session-detail-back]').textContent.trim(), '返回录音列表');
});
test('recording metadata and transcript survive tab changes for each real processing state',()=>{
  const base=setup('store'),rows=base.window.AIQCData.recordings;
  const examples=[rows.find(r=>!r.linkedDemo&&r.status==='已完成'),rows.find(r=>!r.linkedDemo&&r.status==='失败'),...['已完成','失败','录音上传中','录音转写中','模型分析中'].map(status=>rows.find(r=>r.linkedDemo&&r.status===status))];base.controller.destroy();
  for(const r of examples){
    assert(r);const h=detail('session-detail',r.audioId);
    assert.match(h.host.querySelector('#sessionDetailRecordId').textContent,new RegExp(r.audioId));
    const actions = h.host.querySelector('.session-detail-actions-main');
    assert.equal(actions.childElementCount, 1);
    const back = actions.querySelector('a.session-detail-back-button');
    assert.equal(back.textContent.trim(), '返回录音列表');
    assert(!back.hasAttribute('data-route'));
    const returnUrl = new URL(back.getAttribute('href'), h.window.location.href);
    assert.equal(returnUrl.searchParams.get('route'), 'session');
    assert(!returnUrl.searchParams.has('focusRecordingId'));
    assert.match(h.host.querySelector('.sop-result-list').textContent,/暂无/);
    const before=h.host.querySelector('#sessionAiTranscriptPanel .transcript-list').textContent;
    h.click('[data-session-ai-view="transcript"]');h.click('[data-session-ai-view="insight"]');
    assert.equal(h.host.querySelector('#sessionAiTranscriptPanel .transcript-list').textContent,before);
    for(const id of ['sessionPlayToggle','sessionBack15','sessionForward15','sessionSpeedToggle','sessionProgressRange'])assert(h.host.querySelector('#'+id)?.disabled,id);
    assert(!h.host.querySelector('#sessionWaveform .waveform-bar'),'no invented audio waveform');
  }
});
test('insight evidence opens its exact demo excerpt and returns to its original view', () => {
  const script = 'shared/insight-evidence-navigation.js';
  const insight = setup('store', '', { file: 'session/index.html', search: '?route=session' });
  insight.window.location.href = new URL('../客户洞察/v2/index.html?preview=one#card', insight.window.location.href).href;
  insight.run(script);
  const viewState = { scope: { start: '2026-06-01', end: '2026-06-20' }, filtersExpanded: true,
    view: { route: { workspace: 'customers' } }, evidence: { origin: {}, recordId: 'DEMO-example', page: 2, scrollTop: 170 } };
  const recording = { id: 'CI-DEMO-example-driver', text: '平常主要是我爱人开。', speaker: '客户',
    store: '示例店', advisor: '演示顾问', scene: '首触跟进', leadDate: '2026-06-12' };
  const navigation = insight.window.InsightEvidenceNavigation;
  const { source, target, token } = navigation.remember(recording, viewState);
  assert.equal(target.searchParams.get('sessionId'), recording.id);
  assert.deepEqual(JSON.parse(JSON.stringify(navigation.read(token).viewState)), viewState);

  const storage = Object.fromEntries(insight.storage);
  const open = search => setup('store', '', { file: 'session/index.html', search, storage });
  const matching = open(target.search);
  matching.run(script);
  const back = matching.host.querySelector('[data-session-detail-back]');
  assert.equal(back.textContent, '返回证据弹窗');
  assert.equal(new URL(back.getAttribute('href')).href, source.href);
  const transcript = matching.host.querySelector('#sessionAiTranscriptPanel');
  assert.equal(transcript.hidden, false);
  assert.equal(transcript.querySelector('.bubble-copy').textContent, recording.text);
  assert(matching.host.querySelector('#sessionPlayToggle').disabled);

  target.searchParams.set('sessionId', 'another-recording');
  const unrelated = open(target.search);
  unrelated.run(script);
  assert.equal(unrelated.host.querySelector('[data-session-detail-back]').textContent.trim(), '返回录音列表');
  assert.doesNotMatch(unrelated.host.textContent, new RegExp(recording.text));
});
test('customer detail uses selected exact lead IDs and loaded recordings only',()=>{
  const h=detail('leads',''),d=h.window.AIQCData,l=d.leads.find(l=>!l.linkedDemo&&l.associationMissing);
  h.window.__openLeadCustomerDetail({...l,aggregateLeadRecords:[l]});
  assert.match(h.host.querySelector('#customerDetailRecordingSummary').textContent,/已加载.*0/);
  assert.match(h.host.textContent,/关联缺失/);
  assert.equal(h.host.querySelectorAll('[data-lead-session-link]').length,0);
  assert.equal(h.host.querySelectorAll('[data-customer-ai-generate]').length,0);
  assert.doesNotMatch(h.host.textContent,/有两个孩子|苏州园区门店|N60/);
});
test('recording detail returns to the exact customer journey and restores its store and card', () => {
  const original = setup('store', '', { file: 'leads/index.html', search: '?route=leads&leadsView=customers' });
  const data = original.window.AIQCData;
  const lead = data.getLead('LEAD-LINK-LINK-50-0058');
  const [customer] = data.customers([lead]);
  original.window.__openLeadCustomerDetail(customer);
  const customerTitle = original.host.querySelector('#customerDetailHeroTitle').textContent;
  const store = original.click('[data-customer-journey-scope]:not([data-customer-journey-scope="all"])');
  original.click('[data-journey-card-toggle]');
  const main = original.window.document.querySelector('main.main');
  const style = original.window.getComputedStyle;
  original.window.getComputedStyle = element => element === main ? { ...style(element), overflowY: 'auto' } : style(element);
  main.scrollTop = 426;
  const link = original.click('[data-lead-session-link]');
  const recordingUrl = new URL(link.getAttribute('href'), original.window.location.href);
  const returnParams = new URLSearchParams(recordingUrl.searchParams.get('returnCustomerDetail'));
  const position = JSON.parse(returnParams.get('customerRecordingPosition'));
  assert(!link.hasAttribute('target'));
  assert.equal(returnParams.get('customerLeadId'), lead.id);
  assert.deepEqual(returnParams.getAll('customerJourneyLeadId'), [lead.id]);
  assert.equal(position.scrollTop, 426);
  assert.equal(position.storeScope, store.dataset.customerJourneyScope);
  assert.equal(position.sessionId, link.dataset.sessionId);
  assert.equal(position.expandedEntry, position.entry);

  const openRecording = search => setup('store', '', { file: 'session/index.html', search });
  const detail = openRecording(recordingUrl.search);
  const back = detail.host.querySelector('[data-session-detail-back]');
  assert.equal(back.textContent, '返回客户详情');
  const returnUrl = new URL(back.getAttribute('href'));
  assert.equal(returnUrl.searchParams.toString(), returnParams.toString());
  const restored = setup('store', '', { file: 'leads/index.html', search: returnUrl.search });
  assert.equal(restored.host.querySelector('#customerDetailHeroTitle').textContent, customerTitle);
  assert.equal(restored.host.querySelector('[data-customer-journey-scope][aria-pressed="true"]').dataset.customerJourneyScope, position.storeScope);
  assert.equal(restored.host.querySelector('.is-summary-expanded')?.dataset.customerJourneyEntry, position.entry);
  assert.equal(restored.host.querySelector('[data-lead-session-link]').dataset.sessionId, position.sessionId);

  const other = data.leads.find(item => item.id !== lead.id && item.loadedRecordingCount > 0);
  returnParams.delete('customerRecordingPosition');
  returnParams.set('customerLeadId', other.id);
  returnParams.set('customerJourneyLeadId', other.id);
  recordingUrl.searchParams.set('returnCustomerDetail', '?' + returnParams);
  const unrelated = openRecording(recordingUrl.search);
  assert.equal(unrelated.host.querySelector('[data-session-detail-back]').textContent.trim(), '返回录音列表');
});
test('historical examples open their own complete journeys from the top of the customer list', () => {
  const list = setup('store', '', { file: 'leads/index.html', search: '?route=leads&leadsView=customers' });
  list.run('shared/field-settings-interactions.js');
  list.run('leads/leads-modern-runtime.js');
  const customers = list.window.AIQCData.customers(list.window.AIQCData.leads);
  const rows = [...list.host.querySelectorAll('#leadsTableBody > tr')];
  assert.deepEqual(rows.slice(0, 2).map(row => row.dataset.customerExampleRow), ['multi-node', 'multi-store']);
  assert.deepEqual(rows.slice(0, 2).map(row => row.querySelector('[data-column-key="customerName"]').textContent.trim()), ['林嘉远演示样例', '郑昱辰演示样例']);
  const examples = list.window.__getLeadCustomerExampleRows();
  const detailTriggers = [];
  let unabridgedFieldCount = 0;
  for (const [index, example] of examples.entries()) {
    for (const key of ['zone', 'store', 'advisorName']) {
      const values = example.aggregateValues[key];
      assert(values.length > 1, key);
      const cell = rows[index].querySelector(`[data-column-key="${key}"]`);
      const detailTrigger = cell.querySelector('button[data-lr-aggregate-names]');
      if (values.length <= 2) {
        assert.equal(cell.textContent.trim(), values.join('、'));
        assert(!detailTrigger, key);
        unabridgedFieldCount += 1;
        continue;
      }
      assert(detailTrigger, key);
      assert.equal(detailTrigger.textContent.trim(), `${values.slice(0, 2).join('、')} 等 ${values.length} 个`);
      assert.equal(detailTrigger.getAttribute('aria-expanded'), 'false');
      assert.deepEqual(JSON.parse(detailTrigger.dataset.lrAggregateNames), Array.from(values));
      detailTriggers.push({ exampleKey: example.exampleKey, field: key, values });
    }
  }
  assert(unabridgedFieldCount > 0);
  assert(detailTriggers.length >= 2);
  const trigger = ({ exampleKey, field }) => `[data-customer-example-row="${exampleKey}"] [data-column-key="${field}"] [data-lr-aggregate-names]`;
  const wrap = list.host.querySelector('.leads-list-table-wrap');
  wrap.getBoundingClientRect = () => ({ left: 100, right: 1100, top: 100, bottom: 700 });
  for (const field of detailTriggers.slice(0, 2)) {
    const button = list.host.querySelector(trigger(field));
    button.getBoundingClientRect = () => ({ left: 160, right: 320, top: 150, bottom: 174, width: 160, height: 24 });
    button.closest('tr').querySelector('.fixed-action-column').getBoundingClientRect = () => ({ left: 1000 });
  }
  const firstTrigger = list.click(trigger(detailTriggers[0]));
  const tooltip = list.window.document.getElementById('leadsAggregateNamesTooltip');
  assert.equal(tooltip.getAttribute('role'), 'tooltip');
  assert.equal(firstTrigger.getAttribute('aria-expanded'), 'true');
  assert.deepEqual([...tooltip.querySelectorAll('li')].map(item => item.textContent), Array.from(detailTriggers[0].values));
  const secondTrigger = list.click(trigger(detailTriggers[1]));
  assert.equal(list.window.document.getElementById('leadsAggregateNamesTooltip'), tooltip);
  assert.equal(firstTrigger.getAttribute('aria-expanded'), 'false');
  assert.equal(secondTrigger.getAttribute('aria-expanded'), 'true');
  assert.deepEqual([...tooltip.querySelectorAll('li')].map(item => item.textContent), Array.from(detailTriggers[1].values));
  list.key('Escape');
  assert.equal(secondTrigger.getAttribute('aria-expanded'), 'false');
  assert(tooltip.hidden || !tooltip.isConnected);
  assert.equal(rows.length, 12);
  assert.equal(list.host.querySelector('#leadsPagination .session-pagination-total').textContent, `共 ${customers.length} 条`);
  const links = rows.slice(0, 2).map(row => row.querySelector('.lead-customer-example-link'));
  list.click('[data-lr-page="2"]');
  assert.equal(list.host.querySelectorAll('#leadsTableBody > tr').length, 10);
  assert(!list.host.querySelector('[data-customer-example-row]'));
  list.click('[data-lr-view="leads"]');
  assert(!list.host.querySelector('[data-customer-example-row]'));

  const fixtures = [
    { customer: '林*远', leads: 4, stores: 3, recordings: 21 },
    { customer: '郑*辰', leads: 7, stores: 7, recordings: 8 }
  ];
  for (const [index, fixture] of fixtures.entries()) {
    const { search } = new URL(links[index].getAttribute('href'), list.window.location.href);
    const h = setup('store', '', { file: 'leads/index.html', search });
    assert.equal(h.host.querySelector('#customerDetailHeroTitle').textContent, fixture.customer);
    assert.equal(h.host.querySelector('#customerDetailLeadCount').textContent, `关联线索：${fixture.leads}条线索`);
    assert.equal(h.host.querySelector('#customerDetailStoreCount').textContent, `关联门店：${fixture.stores}个门店`);
    assert.equal(h.host.querySelectorAll('[data-customer-journey-entry]').length, fixture.recordings);
    assert.match(h.host.querySelector('#customerDetailLeadRecordingCoverage').textContent, /^线索录音覆盖：/);
    assert.match(h.host.querySelector('#customerDetailStoreRecordingCoverage').textContent, /^门店录音覆盖：/);
    assert(!h.host.querySelector('.lead-customer-example-label'));
    assert(h.host.querySelector('[data-customer-ai-generate]'));
    assert.equal(h.host.querySelectorAll('[data-lead-session-link]').length, fixture.recordings);
    const detailedSummaries = h.host.querySelectorAll('[data-example-journey-summary]');
    assert.equal(detailedSummaries.length, 1);
    const summary = detailedSummaries[0];
    const summaryCard = summary.closest('[data-customer-journey-entry]');
    assert.equal(summary.querySelectorAll('p').length, 3);
    assert(summary.textContent.includes(summaryCard.querySelector('.customer-journey-store-name').textContent.split(' · ')[0]));
    assert.equal(summaryCard.querySelector('[data-journey-card-toggle]').getAttribute('aria-controls'), summary.id);
    const recordingLink = summaryCard.querySelector('[data-lead-session-link]');
    const recordingUrl = new URL(recordingLink.getAttribute('href'), h.window.location.href);
    const recording = setup('store', '', { file: 'session/index.html', search: recordingUrl.search });
    const back = recording.host.querySelector('[data-session-detail-back]');
    assert.equal(back.textContent, '返回客户详情');
    assert.equal(new URL(back.getAttribute('href')).search, search);
    assert.equal(recording.host.querySelector('#sessionDetailRecordId').textContent, '录音ID: ' + recordingLink.dataset.sessionId);
    assert.equal(recording.host.querySelector('.session-ai-sketch-text').textContent, summary.querySelector('p').textContent);
    assert.match(recording.host.querySelector('#sessionDetailContextPill').textContent, /演示会话/);
    assert(recording.host.querySelector('#sessionPlayToggle').disabled);

    h.run('shared/field-settings-interactions.js');
    h.run('leads/leads-modern-runtime.js');
    h.click('.customer-detail-page [data-route="leads"]');
    const returned = new URLSearchParams(h.window.location.search);
    assert.equal(returned.get('leadsView'), 'customers');
    assert(!returned.has('customerExample'));
  }
});
