/* Normalize recording rows for both the shared facts and the standalone list. */
(function (global) {
  'use strict';

  function text(value) {
    return String(value == null ? '' : value);
  }
  function decodeSeriesLabel(value) {
    return text(value)
      .replace(/&nbsp;/gi, ' ')
      .replace(/&#160;/g, ' ')
      .replace(/&amp;/g, '&')
      .replace(/\s+/g, ' ')
      .trim();
  }
  function normalizeDigits(value) {
    return text(value).replace(/\D/g, '');
  }
  function getPersonnelCode(value) {
    var matched = text(value).match(/\|(?:patroler|governor):code:([^|]+)/);
    return matched ? matched[1] : '';
  }
  function maskName(value) {
    var chars = Array.from(text(value));
    if (!chars.length) return '—';
    if (chars.length === 1) return chars[0];
    if (chars.length === 2) return chars[0] + '*';
    return chars[0] + '*'.repeat(Math.max(1, chars.length - 2)) + chars[chars.length - 1];
  }
  function inferSourceType(audioId, source) {
    if (source === '工牌') return '实体卡';
    var digits = text(audioId).replace(/\D/g, '');
    var digitSum = Array.from(digits).reduce(function (sum, digit) {
      return sum + Number(digit);
    }, 0);
    return digitSum % 2 === 0 ? '虚拟号' : '工作号';
  }
  function maskPhone(value) {
    var digits = normalizeDigits(value);
    if (!digits) return '—';
    return digits.slice(0, 3) + '****' + digits.slice(-4);
  }
  function customerPhone(customerKey) {
    var key = text(customerKey);
    if (!key) return '—';
    return '139****' + key.slice(-4).padStart(4, '0');
  }
  function parseDate(value) {
    var parsed = Date.parse(text(value).replace(/-/g, '/'));
    return Number.isFinite(parsed) ? parsed : 0;
  }
  function compareAudioId(left, right) {
    var a = text(left);
    var b = text(right);
    if (a.length !== b.length) return b.length - a.length;
    return b.localeCompare(a);
  }
  function formatDuration(milliseconds) {
    var seconds = Math.max(0, Math.round(Number(milliseconds || 0) / 1000));
    var hours = Math.floor(seconds / 3600);
    var minutes = Math.floor((seconds % 3600) / 60);
    var rest = seconds % 60;
    var pad = function (value) { return String(value).padStart(2, '0'); };
    if (hours > 0) return hours + ':' + pad(minutes) + ':' + pad(rest);
    return minutes + ':' + pad(rest);
  }
  function getDealer(dealerMap, key) {
    return dealerMap.get(text(key)) || {
      brand: '',
      dealerCode: '',
      dealerName: '—',
      area: '—',
      zone: '—',
      province: '—',
      city: '—',
      patroler: '',
      patrolerId: '',
      governor: '',
      governorId: ''
    };
  }
  // row[14] 是字典索引，0 本身是有效索引。只对解码后的业务值做归类。
  function normalizeScene(brand, source, value) {
    const name = text(value).trim();
    return brand === '埃安' && source === '云外呼' && (name === '' || name === '0') ? '未分类' : name;
  }

  function createSceneCatalog(records) {
    const cloud = ['首触跟进', '邀约到店', '排程确认'];
    const badge = ['销售接待', '试乘试驾'];
    const available = new Map([['传祺', new Set()], ['埃安', new Set()]]);
    // 只按品牌判断新场景是否已接入，日期、门店、顾问等查询条件不改变候选项。
    for (const row of records) {
      if (row.source === '云外呼') available.get(row.brand)?.add(row.scenario);
    }
    function options(brands = [], source = 'all') {
      const names = brands.length ? brands : [...available.keys()];
      const result = [];
      if (source !== '工牌') {
        const scenes = [...cloud];
        if (names.some(brand => available.get(brand)?.has('线索跟进'))) scenes.push('线索跟进');
        if (names.includes('埃安') && available.get('埃安').has('未分类')) scenes.push('未分类');
        for (const value of scenes) result.push({value, label: value, source: '云外呼'});
      }
      if (source !== '云外呼') {
        for (const value of badge) result.push({value, label: value, source: '工牌'});
      }
      return result;
    }
    function reconcile(values, previous, next) {
      const priorCloud = previous.filter(item => item.source === '云外呼');
      const allCloud = priorCloud.length > 0 && priorCloud.every(item => values.includes(item.value));
      return next.filter(item => values.includes(item.value) || (allCloud && item.source === '云外呼'))
        .map(item => item.value);
    }
    function groupLabel(values, available) {
      if (!values.length) return '';
      const selected = available.filter(item => values.includes(item.value));
      if (selected.length !== values.length) return '';
      const sources = new Set(selected.map(item => item.source));
      if (sources.size === 1) {
        const source = selected[0].source;
        if (available.filter(item => item.source === source).length === selected.length) return source;
      }
      return selected.length === available.length ? '全部' : '';
    }
    return { options, reconcile, groupLabel };
  }

  function hydrateRecords(data, dealerMap, linkedRecordings) {
    var result = data.rows.map(function (row) {
      var dealerKey = Array.isArray(data.dealerKeys) ? data.dealerKeys[row[5]] : '';
      var dealer = getDealer(dealerMap, dealerKey && dealerKey[0] + '::' + dealerKey[1]);
      var advisorTuple = Array.isArray(data.advisors) ? data.advisors[row[6]] || [] : [];
      var customerTuple = Array.isArray(data.customers) ? data.customers[row[7]] || [] : [];
      var leadSeries = Array.isArray(data.series) ? decodeSeriesLabel(data.series[row[13]] || '未知') : '未知';
      var aiSeries = Array.isArray(data.series) && row[17] != null ? decodeSeriesLabel(data.series[row[17]] || '') : '';
      var scenario = data.scenarios?.[row[14]];
      var source = Array.isArray(data.sources) ? (data.sources[row[15]] || '未知') : '未知';
      var clueSources = Array.isArray(data.clueSources) ? data.clueSources : [];
      function clueSourceAt(index) {
        var sourceIndex = row[index];
        return sourceIndex == null ? '' : (clueSources[sourceIndex] || '');
      }
      var leadSource = clueSourceAt(18);
      var secondSource = clueSourceAt(19);
      var thirdSource = clueSourceAt(20);
      var fourthSource = clueSourceAt(21);
      var leadBrand = Array.isArray(data.leadBrands) && row[22] != null ? (data.leadBrands[row[22]] || '') : '';
      var advisorId = text(advisorTuple[3]);
      var advisorName = text(advisorTuple[2]);
      var advisorPhone = maskPhone(advisorTuple[4]);
      var customerKey = text(customerTuple[0]);
      var customerName = text(customerTuple[1]);
      var status = Number(row[3]) === 1 ? '已完成' : '失败';
      if (status === '失败') {
        leadSeries = '—';
        aiSeries = '—';
      }
      var dealerKeyValue = dealerKey ? dealerKey[0] + '::' + dealerKey[1] : '';
      return {
        audioId: text(row[0]),
        startTime: text(row[1]),
        uploadTime: text(row[2]),
        status: status,
        durationMs: Number(row[4]) || 0,
        duration: formatDuration(row[4]),
        dealerKey: dealerKeyValue,
        dealer: dealer,
        brand: text(dealer.brand || (dealerKey && dealerKey[0])),
        province: text(dealer.province || '—'),
        city: text(dealer.city || '—'),
        dealerCode: text(dealer.dealerCode || (dealerKey && dealerKey[1])),
        store: text(dealer.dealerName || '—'),
        region: text(dealer.area || '—'),
        zone: text(dealer.zone || '—'),
        patrolerCode: getPersonnelCode(dealer.patrolerId) || '-',
        patroler: text(dealer.patroler || '—'),
        governor: text(dealer.governor || '—'),
        advisorKey: dealerKeyValue + '::' + advisorId,
        advisorId: advisorId || '—',
        advisorName: advisorName || '—',
        advisorPhone: advisorPhone,
        leadId: text(row[8]) || '—',
        leadBrand: leadBrand || '—',
        customerName: customerName || '—',
        customerNameMasked: maskName(customerName),
        customerPhone: text(customerTuple[2]) || customerPhone(customerKey),
        qualifiedRate: status === '失败' ? '—' : (text(row[11]) || '—'),
        intentLevel: status === '失败' ? '—' : (text(row[12]) || '无法判断'),
        carSeries: aiSeries || '—',
        leadCarSeries: leadSeries || '未知',
        scenario: normalizeScene(dealer.brand || dealerKey?.[0], source, scenario),
        source: source,
        leadSource: leadSource || '—',
        secondSource: secondSource || '—',
        thirdSource: thirdSource || '—',
        fourthSource: fourthSource || '—',
        sourceType: inferSourceType(row[0], source),
        endTime: text(row[16])
      };
    });
    for (const row of linkedRecordings || []) {
      const scenario = normalizeScene(row.brand, row.source, row.scenario);
      result.push(scenario === row.scenario ? row : { ...row, scenario });
    }
    return result.sort(function (left, right) {
      var uploadDiff = parseDate(right.uploadTime) - parseDate(left.uploadTime);
      return uploadDiff || compareAudioId(left.audioId, right.audioId);
    });
  }

  global.AIQCRecordingData = { hydrateRecords, createSceneCatalog };
})(window);
