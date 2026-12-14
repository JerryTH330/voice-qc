const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const { setup } = require('./helpers/unified-dom.cjs');
const { getSessionSourceFromStage } = require('../session-search-utils.js');

const window = {};
vm.runInNewContext(fs.readFileSync(require.resolve('../shared/recording-data-model.js'), 'utf8'), { window });
const { hydrateRecords, createSceneCatalog } = window.AIQCRecordingData;
const base = ['首触跟进', '邀约到店', '排程确认'];
const gac = [...base, '线索跟进'];
const aion = [...gac, '未分类'];
const badge = ['销售接待', '试乘试驾'];
const names = options => Array.from(options, item => item.value);
const items = (h, selector, key) => [...h.host.querySelectorAll(selector)].map(el => key ? el.dataset[key] : el.textContent.trim());

test('decode the dictionary before interpreting an empty or zero AION cloud scene', () => {
  const data = {
    dealerKeys: [['埃安','a'], ['传祺','g']], scenarios: ['首触跟进', 0, '0', '', ' ', '线索跟进', null],
    sources: ['云外呼', '工牌'],
    rows: [[0],[1],[2],[3],[4],[5],[6],[null],[1,1],[3,0,1]].map(([scene, dealer=0, source=0], i) => {
      const row = [];
      row[0]=String(i); row[5]=dealer; row[14]=scene; row[15]=source;
      return row;
    })
  };
  const records = hydrateRecords(data, new Map()).sort((l,r)=>Number(l.audioId)-Number(r.audioId));
  assert.deepEqual(Array.from(records, row=>row.scenario),
    ['首触跟进','未分类','未分类','未分类','未分类','线索跟进','未分类','未分类','0','']);
  assert.deepEqual([...aion, ...badge].map(getSessionSourceFromStage), [...aion.map(()=>'云外呼'), '工牌','工牌']);
});

test('new choices require data for that brand, never badge data or a different brand', () => {
  const catalog = createSceneCatalog([
    {brand:'埃安', source:'云外呼', scenario:'未分类'},
    {brand:'传祺', source:'云外呼', scenario:'线索跟进'},
    {brand:'埃安', source:'工牌', scenario:'线索跟进'},
    {brand:'传祺', source:'云外呼', scenario:'未分类'}
  ]);
  assert.deepEqual(names(createSceneCatalog([]).options()), [...base,...badge]);
  assert.deepEqual(names(catalog.options(['传祺'])), [...gac,...badge]);
  assert.deepEqual(names(catalog.options(['埃安'],'云外呼')), [...base,'未分类']);
  assert.deepEqual(names(catalog.options([])), [...aion,...badge]);
  assert.deepEqual(names(catalog.options(['埃安','传祺'])), [...aion,...badge]);
  assert.deepEqual(names(catalog.options(['传祺'],'工牌')), badge);
  const before = catalog.options(['传祺']), after = catalog.options([]);
  assert.deepEqual([...catalog.reconcile([...gac,'销售接待'],before,after)], [...aion,'销售接待']);
  assert.deepEqual([...catalog.reconcile(['邀约到店','未分类'],after,before)], ['邀约到店']);
  assert.deepEqual([...catalog.reconcile(['未分类'],after,before)], []);
});

test('90 distinct cloud samples contribute to volume, ranking, duration and only valid scores', t => {
  const h=setup('factory'), data=h.window.AIQCData;
  t.after(()=>h.controller.destroy());
  const demo=data.recordings.filter(row=>row.cloudDemo);
  assert.equal(demo.length,90);
  assert.equal(new Set(data.recordings.map(row=>row.audioId)).size,5405);
  assert.equal(new Set(demo.map(row=>row.startTime.slice(0,10))).size,7);
  assert(demo.every(row=>row.source==='云外呼' && data.getLead(row.leadId).qcScene===row.scenario));
  assert(demo.every(row=>data.getLead(row.leadId).advisorKey===row.advisorKey && row.storeId));
  assert.equal(h.window.AIQCLinkedDemo.recordings.length,3353);
  for (const [brand,scene] of [['传祺','线索跟进'],['埃安','线索跟进'],['埃安','未分类']]) {
    const q=data.query({scenes:[scene],predicate:r=>r.brand===brand});
    assert.equal(q.recordings.length,30);
    assert.equal(q.metrics.cloudCount,30);
    assert.equal(q.metrics.badgeCount,0);
    assert.equal(q.leads.length,30);
    assert.equal(q.trend.reduce((n,d)=>n+d.recordingCount,0),30);
    assert.equal(data.ranking(q.recordings)[0].invitation,30);
    assert(q.leads.every(lead=>data.getRecording(lead.recordingIds[0]).scenario===scene));
  }
  const unknown=demo.filter(row=>row.scenario==='未分类');
  const scored=unknown.filter(row=>row.qualifiedRate!=='—');
  assert.equal(scored.length,20);
  const m=data.metrics(unknown);
  assert.equal(m.qualifiedRate,85);
  assert.equal(m.hitRate,74.05);
  assert.equal(m.averageMinutes,unknown.reduce((sum,row)=>sum+row.durationMs/60000,0)/30);
  const unscored=data.metrics(unknown.filter(row=>row.qualifiedRate==='—'));
  assert.equal(unscored.recordingCount,10);
  assert.equal(unscored.qualifiedRate,null);
  assert.equal(unscored.hitRate,null);
  const invalid=['—',null,'',-2,110,'72abc'].map(qualifiedRate=>({...unknown[0],qualifiedRate}));
  const sample=data.metrics([...invalid,{...unknown[0],qualifiedRate:'0%'},{...unknown[1],qualifiedRate:'90%'},{...unknown[2],qualifiedRate:'98%',status:'失败'}]);
  assert.equal(sample.recordingCount,9);
  assert.equal(sample.hitRate,45);
  assert.equal(sample.qualifiedRate,50);
});

test('factory refreshes visible scenes and summary together, including group selection and empty results', t => {
  const h=setup('factory'), a=h.controller;
  t.after(()=>a.destroy());
  const summary=()=>items(h,'.store-recording-summary-scene-label');
  const brand='[data-sd-trigger="brand"]', scene='[data-sdb-trigger="scene"]';
  const choose=label=>h.click('[data-sdb-option="'+label+'"]');
  const switchBrand=b=>h.click('[data-sd-option="brand:'+b+'"]');
  assert.deepEqual(summary(),[...aion,...badge]);
  h.click(brand);switchBrand('传祺');h.click('[data-sd-collapse]');h.click(scene);
  assert.deepEqual(items(h,'[data-sdb-option]','sdbOption'),[...gac,...badge]);
  h.click('[data-sdb-all]');h.click(brand);switchBrand('埃安');switchBrand('传祺');
  assert.deepEqual([...a.state.scenes],[...aion,...badge]);
  h.click(scene);h.click('[data-sdb-all]');choose('未分类');
  assert.equal(a.result.metrics.cloudCount,30);
  assert.deepEqual(summary(),['未分类']);
  a.state.startDate='2026-01-01';a.state.endDate='2026-01-02';a.render();
  assert.equal(a.result.metrics.cloudCount,0);
  assert.deepEqual(summary(),['未分类']);
  assert(h.host.querySelector('[data-sdb-option="未分类"]'));
  h.click(brand);switchBrand('传祺');switchBrand('埃安');
  assert.deepEqual([...a.state.scenes],[]);
  assert.deepEqual(summary(),[...gac,...badge]);
  h.click('[data-sd-reset]');
  assert.deepEqual(summary(),[...aion,...badge]);
  assert.equal(a.result.metrics.recordingCount,5405);
});

test('recording list keeps a full source selected, removes only invalid values and exports normalized labels', async () => {
  const h=setup('store','',{file:'session/index.html',search:'?route=session'});
  h.run('session-search-utils.js');h.run('shared/field-settings-interactions.js');h.run('session/session-real-runtime.js');h.flush();
  const trigger=key=>h.click('[data-sr-trigger="'+key+'"]');
  const choose=label=>h.click('[data-sr-option-value="'+label+'"]');
  const group='[data-sr-scenario-group="云外呼"]';
  h.click('[data-sr-collapse]');trigger('brand');choose('传祺');trigger('scenario');
  assert.deepEqual(items(h,'[data-sr-option-key="scenario"]','srOptionValue'),[...gac,...badge]);
  h.click(group);trigger('brand');choose('埃安');choose('传祺');trigger('scenario');
  assert.equal(h.host.querySelector(group).getAttribute('aria-pressed'),'true');
  assert.deepEqual(items(h,'[data-sr-option-key="scenario"][aria-selected="true"]','srOptionValue'),aion);
  h.click(group);choose('未分类');choose('邀约到店');trigger('brand');choose('传祺');choose('埃安');
  assert.equal(h.host.querySelector('[data-sr-trigger="scenario"]').textContent,'邀约到店');
  choose('传祺');trigger('scenario');choose('邀约到店');choose('未分类');
  assert.equal(h.host.querySelector('[data-sr-trigger="brand"]').textContent,'请选择品牌');
  assert.equal(h.host.querySelector('#sessionRealCount').textContent,'30');
  let request;
  h.window.ExportTaskUI={submit:async value=>{request=value;}};
  h.click('[data-sr-export]');await Promise.resolve();await Promise.resolve();
  assert.equal(request.rows.length,30);
  for(const [field,value] of [['业务场景','未分类'],['品牌','埃安'],['数据来源','云外呼']]){
    const index=request.columns.findIndex(item=>item.label===field);
    assert(request.rows.every(row=>row[index]===value));
  }
  assert(request.filters.some(item=>item.label==='业务场景' && item.value==='未分类'));
  trigger('brand');choose('传祺');
  assert.equal(h.host.querySelector('[data-sr-trigger="scenario"]').textContent,'请选择业务场景');
});

test('sales ignores stale scene selections and includes all cloud scenes across source changes', t => {
  const saved = {startDate:'',endDate:'',page:1,pageSize:10,intent:'all',completed:[],scenes:['未分类'],models:[]};
  const h = setup('sales','dcc',{saved:{'sales-dcc':saved}});
  t.after(()=>h.window.__unifiedDashboardController.destroy());
  for (const [index,role] of ['dcc','advisor','dcc'].entries()) {
    if (index) h.click('[data-route="sales-'+role+'"]');
    const a = h.window.__unifiedDashboardController;
    assert(!h.host.querySelector('#salesReviewSceneControl,[data-sales-business-control],[data-ssb-trigger]'));
    assert.equal(h.host.querySelectorAll('[data-unified-date-trigger]').length,1);
    assert.equal(h.host.querySelectorAll('[data-unified-reset]').length,1);
    assert.deepEqual([...a.state.scenes],[]);
    if (role === 'advisor') {
      assert(a.result.recordings.length > 0 && a.result.recordings.every(r=>r.source==='工牌'));
    } else {
      assert.equal(a.result.metrics.cloudCount,12);
      assert.equal(h.host.querySelector('#trendChart').dataset.recordingTotal,'12');
      assert.deepEqual(new Set(a.result.leads.map(row=>row.qcScene)),new Set(['未分类','线索跟进']));
    }
  }
});

test('Trumpchi sales includes lead follow-up and only the store offers scene selection', t => {
  const h = setup('sales','dcc');
  t.after(()=>h.controller.destroy());
  const {storeId,advisorId} = h.window.AIQCData.recordings.find(r=>r.cloudDemo && r.brand==='传祺');
  for (const kind of ['sales','store']) {
    const subject = setup(kind,'dcc',{subject:{storeId,advisorId}});
    t.after(()=>subject.controller.destroy());
    if (kind==='store') {
      subject.click('[data-sdb-trigger="scene"]');
      assert.deepEqual(items(subject,'[data-sdb-option]','sdbOption'),[...gac,...badge]);
      subject.click('[data-sdb-option="线索跟进"]');
      assert(subject.controller.result.recordings.every(row=>row.storeId===storeId && row.scenario==='线索跟进'));
    } else {
      assert(!subject.host.querySelector('[data-ssb-trigger]'));
      assert(subject.controller.result.recordings.every(row=>row.advisorId===advisorId && row.source==='云外呼'));
    }
    assert(subject.controller.result.recordings.some(row=>row.scenario==='线索跟进'));
  }
});

test('removing the optional data script restores original volumes and hides only the two new options', t => {
  const h=setup('sales','dcc',{cloudDemo:false});
  t.after(()=>h.controller.destroy());
  assert.equal(h.window.AIQCData.recordings.length,5315);
  assert.equal(h.controller.result.metrics.recordingCount,0);
  assert(!h.host.querySelector('[data-ssb-trigger]'));
  assert.deepEqual([...h.window.AIQCData.sceneNames],[...base,...badge]);
});

test('dashboard scene groups toggle independently and reflect partial selections', t => {
  for (const kind of ['factory','store']) {
    const h = setup(kind, 'dcc');
    t.after(() => h.controller.destroy());
    if (kind === 'factory') h.click('[data-sd-collapse]');
    h.click('[data-sdb-trigger="scene"]');
    const cloud = '[data-scene-group="云外呼"]';
    const summary = () => h.host.querySelector('[data-sdb-trigger="scene"]').textContent.trim();
    const groupState = () => h.host.querySelector(cloud).getAttribute('aria-pressed');
    assert.deepEqual(items(h, '[data-scene-group]', 'sceneGroup'), ['云外呼','工牌']);
    assert.equal(groupState(),'false');
    h.click('[data-sdb-option="未分类"]');
    assert.equal(groupState(),'mixed');
    assert.equal(summary(),'未分类');
    h.click(cloud);
    assert.equal(groupState(),'true');
    assert.equal(summary(),'云外呼');
    assert.deepEqual(new Set(h.controller.state.scenes),new Set(aion));
    h.click('[data-scene-group="工牌"]');
    assert.equal(summary(),'全部');
    h.click(cloud);
    assert.equal(summary(),'工牌');
    assert.deepEqual([...h.controller.state.scenes],badge);
  }
});
