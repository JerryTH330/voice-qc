/* 仅在录音列表、三个看板和按演示 ID 打开的关联详情加载。真实数据接入后可移除对应 page.js 的引用。 */
(function (global) {
  'use strict';

  // 使用全量目录中的演示顾问，避免依赖到访样本按浏览器语言排序后抽出的门店。
  const directory = new Map(global.__DEVICE_ORGANIZATION_DEALERS.map(d => [d.brand + '::' + d.dealerCode, d]));
  const preview = global.AIQCLinkedDemo.badges.find(item => item.advisorId === 'DEMO-AION-ZJA0400-01');
  const pad = n => String(n).padStart(2, '0');
  const calls = [];
  const leads = [];
  const requestedLead = global.__AI_QC_DEFAULT_ROUTE === 'leads' ? new URLSearchParams(global.location.search).get('leadId') : '';
  function addGroup(brand, unclassified) {
    const stores = global.AIQCOrganization.dealers.filter(d => d.brand === brand && directory.has(brand + '::' + d.dealerCode));
    const series = brand === '传祺' ? ['传祺M8', '传祺GS8', '传祺E8'] : ['埃安Y Plus', '埃安S MAX', '昊铂GT'];
    const offset = calls.length;
    for (let i = 0; i < 30; i++) {
      const sequence = offset + i + 1;
      const audioId = 'DEMO-CLOUD-' + String(sequence).padStart(3, '0');
      const leadId = 'LEAD-' + audioId;
      const usePreview = brand === '埃安' && i % 5 === 0;
      const store = stores[i * 7 % stores.length];
      const advisor = usePreview ? preview : store.advisors[unclassified ? 1 : 0];
      const dealer = usePreview ? preview.dealer : directory.get(brand + '::' + store.dealerCode);
      const date = new Date(global.AIQCLinkedDemo.dateRange.endDate + 'T12:00:00');
      date.setDate(date.getDate() - (sequence - 1) % 7);
      const day = [date.getFullYear(), pad(date.getMonth() + 1), pad(date.getDate())].join('-');
      const duration = 80 + sequence * 37 % 265;
      const start = 9 * 3600 + (sequence * 23 % 510) * 60 + sequence % 60;
      const stamp = seconds => day + ' ' + [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60].map(pad).join(':');
      const topic = ['置换补贴', '试驾时间', '车辆配置', '交付周期', '分期方案'][Math.floor(sequence / 3) % 5];
      const carSeries = series[i % 3];
      const customerName = ['张','陈','赵','李','刘','黄','许'][sequence % 7] + (i % 2 ? '女士' : '先生');
      const summary = customerName + '电话咨询' + carSeries + '的' + topic + '，希望到店前了解详情。';
      const action = '发送' + carSeries + '的' + topic + '说明，并确认到店时间。';
      const scenario = unclassified ? ['', 0, '0'][i % 3] : '线索跟进';
      const common = {
        linkedDemo: true, cloudDemo: true, brand, dealerCode: dealer.dealerCode, store: dealer.dealerName,
        advisorId: advisor.advisorId, advisorName: advisor.advisorName, advisorPhone: advisor.advisorPhone || '—',
        customerName, customerPhone: '139****' + (8100 + sequence), carSeries, intentLevel: ['高','中','低'][i % 3],
        leadSource: '线上', secondSource: '官网留资', thirdSource: '—', fourthSource: '—',
        followUpTime: stamp(start + 1800).slice(0, 16), summary, action, tags: [carSeries, topic]
      };
      calls.push({
        ...common, audioId, leadId, leadBrand: brand, dealer, dealerKey: brand + '::' + dealer.dealerCode,
        customerNameMasked: customerName, patrolerCode: dealer.patrolerId?.match(/:code:([^|]+)/)?.[1] || '—',
        source: '云外呼', sourceType: i % 2 ? '虚拟号' : '工作号', scenario, leadCarSeries: carSeries,
        startTime: stamp(start), endTime: stamp(start + duration), uploadTime: stamp(start + duration + 30),
        durationMs: duration * 1000, duration: Math.floor(duration / 60) + ':' + pad(duration % 60),
        status: '已完成', qualifiedRate: unclassified && i % 3 === 0 ? '—' : (52 + sequence * 7 % 47) + '%',
        transcript: [
          {time: 0, speaker: advisor.advisorName, text: customerName + '您好，我是' + dealer.dealerName + '的' + advisor.advisorName + '，您之前关注的' + carSeries + '还在考虑吗？'},
          {time: Math.floor(duration * .28), speaker: customerName, text: '还在看。来店里之前想先了解一下' + topic + '。'},
          {time: Math.floor(duration * .6), speaker: advisor.advisorName, text: '好的，我把详细资料发给您，稍后再跟您确认时间。'}
        ]
      });
      leads.push({
        ...common, id: leadId, leadDate: day, leadIssuedAt: stamp(start - 1800).slice(0, 16),
        lastContact: stamp(start + duration), recordStartTime: stamp(start), intentGrade: ['A','B','C'][i % 3],
        leadStatus: '跟进中', recordingCount: 1, aiLeadValidity: '有效', isFinalStatus: '是'
      });
    }
  }
  addGroup('传祺', false);
  addGroup('埃安', false);
  addGroup('埃安', true);
  global.AIQCCloudRecordingDemo = {
    recordings: requestedLead ? calls.filter(row => row.leadId === requestedLead) : calls,
    leads: requestedLead ? leads.filter(row => row.id === requestedLead) : leads
  };
})(window);
