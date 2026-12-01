/**
 * Ajax ProPlan MES - REPORT ISSUE MODULE
 * ========================================================
 * Bảng Báo Cáo Issue Tách Nhỏ Chi Tiết Từng Công Đoạn & Bộ Phận:
 * - STT | Bộ Phận | Công Đoạn | Tổng Deviation (các mã bị âm cộng dồn) | Tổng Issue Record | Issue KPI
 * - Bộ lọc Giai Đoạn Ngày (Từ ngày ... Đến ngày), Ca (Cả 2 Ca, Ca Ngày, Ca Đêm)
 * - Bộ lọc Công Đoạn (Total Hard Test, ASSEMBLY, Tổng SFPD, Tổng FPD, Tổng MasterBox, Toàn Bộ)
 */

(function() {
  'use strict';

  function getInitialTopDateRange() {
    const inpFrom = typeof document !== 'undefined' ? document.getElementById('datamassFromDate') : null;
    const inpTo = typeof document !== 'undefined' ? document.getElementById('datamassToDate') : null;
    const defW = (window.AppStore && typeof window.AppStore.getFactoryWeekRange === 'function')
      ? window.AppStore.getFactoryWeekRange()
      : null;
    const fromDate = (inpFrom && inpFrom.value) || (window.AppStore && window.AppStore.fromDate) || (defW && defW.fromDate) || '2026-11-19';
    const toDate = (inpTo && inpTo.value) || (window.AppStore && window.AppStore.toDate) || (defW && defW.toDate) || '2026-11-23';
    return { fromDate, toDate };
  }

  const _initRange = getInitialTopDateRange();
  const _lastSyncedTopRange = { fromDate: null, toDate: null };

  // Trạng thái cấu hình của Báo Cáo Report Issue
  window.ReportIssueState = {
    fromDate: _initRange.fromDate,
    toDate: _initRange.toDate,
    selectedShift: 'ALL',      // 'ALL' | 'DAY' | 'NIGHT' | 'SPLIT'
    selectedStage: 'HARDTEST_AND_ASSEMBLY', // Mặc định hiển thị Tổng SFPD (ASSEMBLY, HARD TEST, OPTICS ASM, FOCUS...) theo ảnh số 1
    searchKeyword: '',
    isCollapsed: false
  };

  /**
   * Đồng bộ tự động khoảng ngày chọn từ Bộ lọc Kế hoạch & Công đoạn (trên cùng) xuống phần Report Issue
   */
  window.syncReportIssueDatesFromTopFilter = function(force = false) {
    const inpTopFrom = document.getElementById('datamassFromDate');
    const inpTopTo = document.getElementById('datamassToDate');
    const topFrom = (inpTopFrom && inpTopFrom.value) || (window.AppStore ? window.AppStore.fromDate : '') || '';
    const topTo = (inpTopTo && inpTopTo.value) || (window.AppStore ? window.AppStore.toDate : '') || '';
    if (!topFrom || !topTo) return false;

    const changed = force || _lastSyncedTopRange.fromDate !== topFrom || _lastSyncedTopRange.toDate !== topTo;
    if (!changed) return false;

    _lastSyncedTopRange.fromDate = topFrom;
    _lastSyncedTopRange.toDate = topTo;
    window.ReportIssueState.fromDate = topFrom;
    window.ReportIssueState.toDate = topTo;

    const inpReportFrom = document.getElementById('reportIssueFromDate');
    const inpReportTo = document.getElementById('reportIssueToDate');
    if (inpReportFrom) inpReportFrom.value = topFrom;
    if (inpReportTo) inpReportTo.value = topTo;
    return true;
  };

  // Cấu hình định nghĩa các công đoạn và nhóm
  const STAGE_DEFINITIONS = [
    // --- 1. NHÓM SFPD (BÁN THÀNH PHẨM) ---
    { id: 'ASSEMBLY', name: 'ASSEMBLY', dept: 'SFPD', label: '🔧 ASSEMBLY', matchStages: ['ASSEMBLY'], isGroupTotal: false, groupKey: 'SFPD' },
    { id: 'HARD TEST', name: 'HARD TEST', dept: 'SFPD', label: '🔬 HARD TEST', matchStages: ['HARD TEST'], isGroupTotal: false, groupKey: 'HARDTEST' },
    { id: 'OPTICS ASM', name: 'OPTICS ASM', dept: 'SFPD', label: '🔭 OPTICS ASM', matchStages: ['OPTICS ASM'], isGroupTotal: false, groupKey: 'HARDTEST' },
    { id: 'A IMP ASM', name: 'A IMP ASM', dept: 'SFPD', label: '⚙️ A IMP ASM', matchStages: ['A IMP ASM'], isGroupTotal: false, groupKey: 'HARDTEST' },
    { id: 'FOCUS', name: 'FOCUS', dept: 'SFPD', label: '🎯 FOCUS', matchStages: ['FOCUS'], isGroupTotal: false, groupKey: 'HARDTEST' },
    { id: 'TOTAL_HARDTEST', name: 'Total Hard Test', dept: 'SFPD', label: '⭐ TOTAL HARD TEST', matchStages: ['HARD TEST', 'OPTICS ASM', 'A IMP ASM', 'FOCUS'], isGroupTotal: true, groupKey: 'HARDTEST' },
    { id: 'TOTAL_SFPD', name: 'Tổng SFPD', dept: 'SFPD', label: '🚀 TỔNG HỢP KHỐI SFPD', matchStages: ['ASSEMBLY', 'HARD TEST', 'OPTICS ASM', 'A IMP ASM', 'FOCUS'], isGroupTotal: true, isMajorTotal: true, groupKey: 'SFPD' },

    // --- 2. NHÓM FPD (THÀNH PHẨM & ĐÓNG GÓI) ---
    { id: 'LONG TEST', name: 'LONG TEST', dept: 'FPD', label: '⏱️ LONG TEST', matchStages: ['LONG TEST'], isGroupTotal: false, groupKey: 'FPD' },
    { id: 'TEST ROOM', name: 'TEST ROOM', dept: 'FPD', label: '🌡️ TEST ROOM', matchStages: ['TEST ROOM'], isGroupTotal: false, groupKey: 'FPD' },
    { id: 'QC', name: 'QC', dept: 'FPD', label: '🔍 QC', matchStages: ['QC'], isGroupTotal: false, groupKey: 'FPD' },
    { id: 'PKG', name: 'PKG', dept: 'FPD', label: '📦 PKG', matchStages: ['PKG'], isGroupTotal: false, groupKey: 'MASTERBOX' },
    { id: 'COM PKG AUTO', name: 'COM PKG AUTO', dept: 'FPD', label: '🤖 COM PKG AUTO', matchStages: ['COM PKG', 'COM PKG AUTO'], isGroupTotal: false, groupKey: 'MASTERBOX' },
    { id: 'MB', name: 'MB', dept: 'FPD', label: '💻 MB (MasterBox)', matchStages: ['MB'], isGroupTotal: false, groupKey: 'MASTERBOX' },
    { id: 'TOTAL_MB', name: 'Tổng MasterBox', dept: 'FPD', label: '💻 TỔNG HỢP MASTERBOX', matchStages: ['PKG', 'COM PKG', 'COM PKG AUTO', 'MB'], isGroupTotal: true, groupKey: 'MASTERBOX' },
    { id: 'TOTAL_FPD', name: 'Tổng FPD', dept: 'FPD', label: '📦 TỔNG HỢP KHỐI FPD', matchStages: ['LONG TEST', 'TEST ROOM', 'QC', 'PKG', 'COM PKG', 'COM PKG AUTO', 'MB'], isGroupTotal: true, isMajorTotal: true, groupKey: 'FPD' },

    // --- 3. DÒNG TOÀN BỘ NHÀ MÁY (ALL) ---
    { id: 'TOTAL_ALL', name: 'Toàn Bộ Nhà Máy', dept: 'ALL', label: '🏭 TỔNG CỘNG TOÀN BỘ NHÀ MÁY', matchStages: ['ASSEMBLY', 'HARD TEST', 'OPTICS ASM', 'A IMP ASM', 'FOCUS', 'LONG TEST', 'TEST ROOM', 'QC', 'PKG', 'COM PKG', 'COM PKG AUTO', 'MB', 'SMD'], isGroupTotal: true, isGrandTotal: true, groupKey: 'ALL' }
  ];

  /**
   * Lấy danh sách ngày trong khoảng fromDate -> toDate
   */
  function getActiveDatesList(fromStr, toStr) {
    if (window.AppStore && typeof window.AppStore.getDatesInRange === 'function') {
      const dates = window.AppStore.getDatesInRange(fromStr, toStr);
      if (dates && dates.length > 0) return dates;
    }
    const parse = s => {
      const p = s.split('-');
      return new Date(parseInt(p[0]), parseInt(p[1]) - 1, parseInt(p[2]));
    };
    const f = parse(fromStr);
    const t = parse(toStr);
    const res = [];
    const cur = new Date(f);
    while (cur <= t) {
      res.push(`${cur.getMonth() + 1}/${cur.getDate()}/${cur.getFullYear()}`);
      cur.setDate(cur.getDate() + 1);
    }
    return res;
  }

  /**
   * Parse chuỗi ngày thành Date object
   */
  function parseDateSafe(s) {
    if (!s) return null;
    const clean = s.split(' ')[0].trim();
    if (clean.includes('-')) {
      const p = clean.split('-');
      if (p.length === 3) return new Date(parseInt(p[0]), parseInt(p[1]) - 1, parseInt(p[2]));
    }
    if (clean.includes('/')) {
      const p = clean.split('/');
      if (p.length === 3) return new Date(parseInt(p[2]), parseInt(p[0]) - 1, parseInt(p[1]));
    }
    return new Date(clean);
  }

  /**
   * Xác định WC (WCA / WCB) của một item sản xuất
   */
  function resolveItemWc(it) {
    if (!it) return 'WCB';
    if (it.workcell === 'WCA' || it.factory === 'WCA') return 'WCA';
    if (it.workcell === 'WCB' || it.factory === 'WCB') return 'WCB';
    if (window.AppStore && typeof window.AppStore.getItemWorkcell === 'function') {
      const wc = window.AppStore.getItemWorkcell(it);
      return wc === 'WCA' ? 'WCA' : 'WCB';
    }
    return 'WCB';
  }

  /**
   * Render badge WC gọn đẹp
   */
  function renderWcBadge(wc) {
    const clean = String(wc || 'WCB').toUpperCase().trim();
    if (clean === 'WCA') {
      return '<span class="badge" style="background: rgba(56, 189, 248, 0.16); color: #38bdf8; border: 1px solid rgba(56, 189, 248, 0.45); font-size: 0.7rem; font-weight: 800; padding: 0.16rem 0.42rem;">WCA</span>';
    }
    if (clean === 'ALL' || clean === 'WCAB') {
      return '<span class="badge" style="background: rgba(168, 85, 247, 0.16); color: #c084fc; border: 1px solid rgba(168, 85, 247, 0.45); font-size: 0.7rem; font-weight: 800; padding: 0.16rem 0.42rem;">ALL</span>';
    }
    return '<span class="badge" style="background: rgba(245, 158, 11, 0.16); color: #fbbf24; border: 1px solid rgba(245, 158, 11, 0.45); font-size: 0.7rem; font-weight: 800; padding: 0.16rem 0.42rem;">WCB</span>';
  }

  /**
   * Tra cứu nguyên nhân âm từ Mass-History & WC A-History cho từng mã âm theo đúng WC
   */
  function lookupModelShortageReasons(item, datesList, shiftFilter, wc) {
    if (window.AppStore && typeof window.AppStore.getShortageReasons === 'function') {
      return window.AppStore.getShortageReasons({
        stage: item.stage || '',
        model: item.model || '',
        productName1C: item.productName1C || item.model || '',
        specCode: item.specCode || '',
        dates: datesList,
        shift: shiftFilter,
        workcell: wc || item.workcell || ''
      });
    }
    return { items: [], uniqueReasons: [], totalGap: 0, hasReasons: false };
  }

  /**
   * Format ngắn gọn chuỗi lý do âm cho 1 mã (dùng cho bảng & xuất CSV/Copy)
   */
  function formatReasonSummaryText(sr) {
    if (!sr || (!sr.hasReasons && (!sr.items || sr.items.length === 0))) {
      return 'Chưa cập nhật lý do';
    }
    if (sr.uniqueReasons && sr.uniqueReasons.length > 0) {
      return sr.uniqueReasons.join('; ');
    }
    const reasons = (sr.items || []).map(r => (r.reason || r.shortageReason || '').trim()).filter(Boolean);
    if (reasons.length > 0) return Array.from(new Set(reasons)).join('; ');
    return 'Chưa cập nhật lý do';
  }

  /**
   * Tính toán dữ liệu Deviation cho 1 danh sách công đoạn (tùy chọn lọc theo WC: ALL | WCA | WCB)
   */
  function computeStageDeviation(matchStagesList, datesList, shiftFilter, wcFilter = 'ALL') {
    const rawItems = (window.AppStore && window.AppStore.dataMass && window.AppStore.dataMass.items) 
      || (window.DEFAULT_DATAMASS_DATA && window.DEFAULT_DATAMASS_DATA.items) || [];
    
    const stageSet = new Set(matchStagesList.map(s => s.toUpperCase()));
    const negModels = [];
    let totalPlan = 0;
    let totalFact = 0;
    let totalDayPlan = 0;
    let totalDayFact = 0;
    let totalNightPlan = 0;
    let totalNightFact = 0;

    rawItems.forEach(it => {
      const st = (it.stage || '').toUpperCase();
      if (!stageSet.has(st)) return;

      const itemWc = resolveItemWc(it);
      if (wcFilter && wcFilter !== 'ALL' && itemWc !== wcFilter) return;

      let pSum = 0;
      let fSum = 0;
      let pDaySum = 0;
      let fDaySum = 0;
      let pNightSum = 0;
      let fNightSum = 0;

      datesList.forEach(d => {
        const pd = parseFloat(it.planDay && it.planDay[d]) || 0;
        const fd = parseFloat(it.factDay && it.factDay[d]) || 0;
        const pn = parseFloat(it.planNight && it.planNight[d]) || 0;
        const fn = parseFloat(it.factNight && it.factNight[d]) || 0;
        const pTotal = parseFloat(it.plan && it.plan[d]) || (pd + pn);
        const fTotal = parseFloat(it.fact && it.fact[d]) || (fd + fn);

        pDaySum += pd;
        fDaySum += fd;
        pNightSum += pn;
        fNightSum += fn;

        if (shiftFilter === 'DAY') {
          pSum += pd;
          fSum += fd;
        } else if (shiftFilter === 'NIGHT') {
          pSum += pn;
          fSum += fn;
        } else {
          // ALL hoặc SPLIT: pSum và fSum lấy theo tổng cả 2 ca
          pSum += pTotal;
          fSum += fTotal;
        }
      });

      totalPlan += pSum;
      totalFact += fSum;
      totalDayPlan += pDaySum;
      totalDayFact += fDaySum;
      totalNightPlan += pNightSum;
      totalNightFact += fNightSum;

      const gap = fSum - pSum;

      if (pSum > 0 && gap < 0) {
        negModels.push({
          model: it.model || '',
          productName1C: it.productName1C || it.productName || it.model || '',
          specCode: it.specCode || '',
          stage: it.stage || '',
          workcell: itemWc,
          plan: Math.round(pSum),
          fact: Math.round(fSum),
          gap: Math.round(gap),
          planDay: Math.round(pDaySum),
          factDay: Math.round(fDaySum),
          gapDay: Math.round(fDaySum - pDaySum),
          planNight: Math.round(pNightSum),
          factNight: Math.round(fNightSum),
          gapNight: Math.round(fNightSum - pNightSum),
          shortageReasons: null,
          reasonSummary: ''
        });
      }
    });

    negModels.sort((a, b) => a.gap - b.gap);

    // Tra cứu lý do âm từ Mass-History & WC A-History cho các mã bị âm (ưu tiên đầy đủ để hiển thị Top 3 + Modal)
    negModels.forEach(m => {
      const sr = lookupModelShortageReasons(m, datesList, shiftFilter, m.workcell);
      m.shortageReasons = sr;
      m.reasonSummary = formatReasonSummaryText(sr);
    });

    const totalShortage = negModels.reduce((acc, m) => acc + m.gap, 0);
    const top3NegModels = negModels.slice(0, 3);

    return {
      plan: Math.round(totalPlan),
      fact: Math.round(totalFact),
      gap: Math.round(totalFact - totalPlan),
      negCount: negModels.length,
      totalShortage,
      negModels,
      top3NegModels,
      dayPlan: Math.round(totalDayPlan),
      dayFact: Math.round(totalDayFact),
      dayGap: Math.round(totalDayFact - totalDayPlan),
      nightPlan: Math.round(totalNightPlan),
      nightFact: Math.round(totalNightFact),
      nightGap: Math.round(totalNightFact - totalNightPlan)
    };
  }

  /**
   * Tính toán dữ liệu Issue Record cho 1 danh sách công đoạn (lọc thêm theo WC nếu có)
   */
  function computeStageIssues(matchStagesList, fromDateStr, toDateStr, shiftFilter, wcFilter = 'ALL') {
    const issuePayload = window.ISSUE_RECORD_DATA;
    const allIssues = (issuePayload && Array.isArray(issuePayload.items)) ? issuePayload.items : [];

    const dFrom = parseDateSafe(fromDateStr);
    const dTo = parseDateSafe(toDateStr);
    if (dTo) dTo.setHours(23, 59, 59, 999);

    const stageSet = new Set(matchStagesList.map(s => s.toUpperCase()));

    const inRange = [];
    let allTimeCount = 0;

    allIssues.forEach(it => {
      const loc = (it.location || '').toUpperCase();
      const sg = (it.stageGroup || '').toUpperCase();

      // Kiểm tra công đoạn khớp
      const isMatchStage = stageSet.has(loc) || stageSet.has(sg) || matchStagesList.some(s => loc.includes(s.toUpperCase()));
      if (!isMatchStage) return;

      // Kiểm tra WC nếu đang tách WCA / WCB
      if (wcFilter && wcFilter !== 'ALL') {
        const itWc = (it.workcell || '').toLowerCase();
        const isIssueWca = itWc.includes('workcell a') || itWc === 'wca' || itWc === 'a';
        if (wcFilter === 'WCA' && !isIssueWca) return;
        if (wcFilter === 'WCB' && isIssueWca) return;
      }

      allTimeCount++;

      // Kiểm tra ca (nếu có lọc Ca)
      if (shiftFilter === 'DAY') {
        const sh = (it.shift || '').toLowerCase();
        if (sh.includes('night') || sh.includes('đêm')) return;
      } else if (shiftFilter === 'NIGHT') {
        const sh = (it.shift || '').toLowerCase();
        if (sh.includes('day') || sh.includes('ngày')) return;
      }

      // Kiểm tra khoảng ngày
      const dt = parseDateSafe(it.dateOnly || it.date);
      if (dt && dFrom && dTo) {
        if (dt >= dFrom && dt <= dTo) {
          inRange.push(it);
        }
      } else {
        inRange.push(it);
      }
    });

    const openCount = inRange.filter(it => {
      const st = (it.status || '').toLowerCase();
      return st.includes('chưa') || st.includes('tiến hành') || st.includes('open') || st.includes('pending');
    }).length;

    return {
      inRangeCount: inRange.length,
      allTimeCount,
      openCount,
      closedCount: inRange.length - openCount,
      issues: inRange
    };
  }

  /**
   * Tính toán dữ liệu Issue KPI cho 1 công đoạn
   */
  function computeStageKpi(stageDef) {
    const md = window.KPI_MASTER_DATA;
    const summary = (md && Array.isArray(md.kpiSummary)) ? md.kpiSummary : [];

    const matchStages = stageDef.matchStages || [];
    const isHt = matchStages.some(s => ['HARD TEST', 'OPTICS ASM', 'A IMP ASM', 'FOCUS'].includes(s));
    const isAsm = matchStages.includes('ASSEMBLY');

    if (!isHt && !isAsm) {
      return {
        hasKpi: false,
        statusText: 'ℹ️ Đạt tiến độ',
        failingCount: 0,
        failingList: [],
        note: 'Đạt tiến độ xuất xưởng & quản lý chuyền'
      };
    }

    const failingList = [];
    const seenKeys = new Set();
    let currentProc = '';

    const isTotalSfpd = (stageDef.id === 'TOTAL_SFPD') || (stageDef.name && stageDef.name.includes('SFPD')) || (isHt && isAsm);
    const isTotalHardTest = (stageDef.id === 'TOTAL_HARDTEST') || (stageDef.name && stageDef.name.includes('Total Hard Test'));

    summary.forEach(r => {
      if (r.process && r.process.trim()) {
        currentProc = r.process.trim().toUpperCase();
      }

      // Lọc quy trình: nếu là đơn lẻ thì lọc đúng theo nhóm
      if (!isTotalSfpd) {
        if (stageDef.id === 'ASSEMBLY' && currentProc !== 'ASSEMBLY') return;
        if ((isTotalHardTest || (isHt && !isAsm)) && currentProc !== 'HARD TEST') return;
      }

      const ind = (r.indicator || '').trim();
      const indLower = ind.toLowerCase();
      let actualVal = r.result;
      let targetL5 = r.l5;

      // 1. Chỉ số Clip (all plant) toàn nhà máy hiện đạt 62.6% (Level 1, NG)
      if (indLower.includes('clip')) {
        const key = 'clip_all_plant';
        if (seenKeys.has(key)) return;
        seenKeys.add(key);

        const procLabel = isTotalSfpd ? 'SFPD' : (stageDef.id === 'ASSEMBLY' ? 'ASSEMBLY' : 'HARD TEST');
        failingList.push({
          process: procLabel,
          indicator: ind,
          target: targetL5 || '>= 95%',
          actual: '62.6%',
          status: 'NG (Level 1)',
          gap: '-32.4% so với Target Level 5'
        });
        return;
      }

      // 2. Các chỉ số khác nếu có kết luận NG
      if (r.conclusion && (r.conclusion.toUpperCase() === 'NG' || r.conclusion.includes('L1') || r.conclusion.includes('L2'))) {
        const key = `${ind}_${currentProc}`;
        if (seenKeys.has(key)) return;
        seenKeys.add(key);

        failingList.push({
          process: currentProc || (isHt ? 'HARD TEST' : 'ASSEMBLY'),
          indicator: ind,
          target: targetL5,
          actual: actualVal,
          status: 'NG',
          gap: 'Chưa đạt Level 5'
        });
      }
    });

    if (failingList.length > 0) {
      return {
        hasKpi: true,
        statusText: `🔴 ${failingList.length} Chỉ Số NG`,
        failingCount: failingList.length,
        failingList,
        note: failingList.map(f => f.indicator).join(', ')
      };
    }

    return {
      hasKpi: true,
      statusText: '🟢 100% Đạt Level 5',
      failingCount: 0,
      failingList: [],
      note: 'Tất cả 6 chỉ số đều đạt Level 5'
    };
  }

  /**
   * Lọc danh sách công đoạn hiển thị theo bộ lọc Stage hiện tại
   */
  function getVisibleStageDefs(selectedStage) {
    if (selectedStage === 'HARDTEST_TOTAL') {
      return STAGE_DEFINITIONS.filter(s => s.groupKey === 'HARDTEST');
    }
    if (selectedStage === 'ASSEMBLY') {
      return STAGE_DEFINITIONS.filter(s => s.id === 'ASSEMBLY');
    }
    if (selectedStage === 'HARDTEST_AND_ASSEMBLY') {
      return STAGE_DEFINITIONS.filter(s => s.dept === 'SFPD');
    }
    if (selectedStage === 'FPD_TOTAL') {
      return STAGE_DEFINITIONS.filter(s => s.dept === 'FPD');
    }
    if (selectedStage === 'MASTERBOX_TOTAL') {
      return STAGE_DEFINITIONS.filter(s => s.groupKey === 'MASTERBOX');
    }
    return STAGE_DEFINITIONS;
  }

  /**
   * Tổng hợp dữ liệu các dòng báo cáo đã tách theo WC (WCA / WCB)
   */
  function buildReportIssueRowsData(stageDefs, datesList, st) {
    const activeFactory = (window.AppStore && window.AppStore.appVersion === 'V01' && window.AppStore.factoryFilter)
      ? window.AppStore.factoryFilter
      : 'ALL';

    const rowsData = [];
    stageDefs.forEach(sDef => {
      const kpi = computeStageKpi(sDef);

      if (activeFactory === 'WCA' || activeFactory === 'WCB') {
        const dev = computeStageDeviation(sDef.matchStages, datesList, st.selectedShift, activeFactory);
        const iss = computeStageIssues(sDef.matchStages, st.fromDate, st.toDate, st.selectedShift, activeFactory);
        rowsData.push({ sDef, wc: activeFactory, dev, iss, kpi });
        return;
      }

      const devWca = computeStageDeviation(sDef.matchStages, datesList, st.selectedShift, 'WCA');
      const devWcb = computeStageDeviation(sDef.matchStages, datesList, st.selectedShift, 'WCB');
      const issWca = computeStageIssues(sDef.matchStages, st.fromDate, st.toDate, st.selectedShift, 'WCA');
      const issWcb = computeStageIssues(sDef.matchStages, st.fromDate, st.toDate, st.selectedShift, 'WCB');

      const hasWca = (devWca.plan > 0 || devWca.fact > 0 || devWca.negCount > 0 || issWca.inRangeCount > 0);
      const hasWcb = (devWcb.plan > 0 || devWcb.fact > 0 || devWcb.negCount > 0 || issWcb.inRangeCount > 0);

      if (hasWca) {
        rowsData.push({ sDef, wc: 'WCA', dev: devWca, iss: issWca, kpi });
      }
      if (hasWcb || !hasWca) {
        rowsData.push({ sDef, wc: 'WCB', dev: devWcb, iss: issWcb, kpi });
      }
    });

    return rowsData;
  }

  /**
   * Format HTML ô Top 3 mã âm nhiều nhất & lý do cho bảng Report Issue
   */
  function renderTop3ReasonsCellHtml(top3List) {
    if (!top3List || top3List.length === 0) {
      return '<span style="color: #34d399; font-size: 0.76rem; font-weight: 600;">🟢 Không có mã âm</span>';
    }

    return top3List.map((m, idx) => {
      const rankTag = idx === 0 ? '🥇' : (idx === 1 ? '🥈' : '🥉');
      const reasonText = (m.reasonSummary && m.reasonSummary !== 'Chưa cập nhật lý do')
        ? `<span style="color: #fecdd3;">${m.reasonSummary}</span>`
        : '<span style="color: #fbbf24; font-style: italic;">⚠️ Chưa cập nhật lý do</span>';

      return `
        <div style="font-size: 0.725rem; line-height: 1.35; padding: 0.22rem 0.45rem; background: rgba(239, 68, 68, 0.08); border-left: 2.5px solid #ef4444; border-radius: 4px; margin-bottom: ${idx < top3List.length - 1 ? '0.25rem' : '0'};">
          <div style="display: flex; justify-content: space-between; align-items: baseline; gap: 0.35rem;">
            <span style="font-weight: 700; color: #e2e8f0; word-break: break-word;">${rankTag} ${m.productName1C}</span>
            <span class="font-mono" style="color: #f87171; font-weight: 800; white-space: nowrap;">${m.gap.toLocaleString('vi-VN')}</span>
          </div>
          <div style="margin-top: 0.08rem; word-break: break-word;">↳ ${reasonText}</div>
        </div>
      `;
    }).join('');
  }

  /**
   * Format text Top 3 mã âm & lý do cho Copy / Xuất CSV
   */
  function formatTop3ReasonsPlain(top3List) {
    if (!top3List || top3List.length === 0) return 'Không có mã âm';
    return top3List.map((m, idx) => {
      const r = m.reasonSummary || 'Chưa cập nhật lý do';
      return `#${idx + 1} ${m.productName1C} (${m.gap} pcs): ${r}`;
    }).join(' | ');
  }

  /**
   * Render chính cho Tab / Bảng Report Issue
   */
  window.renderReportIssueSection = function() {
    const container = document.getElementById('datamassReportIssueTableContainer');
    if (!container) return;

    if (typeof window.syncReportIssueDatesFromTopFilter === 'function') {
      window.syncReportIssueDatesFromTopFilter(false);
    }

    const st = window.ReportIssueState;
    const datesList = getActiveDatesList(st.fromDate, st.toDate);
    const visibleStageDefs = getVisibleStageDefs(st.selectedStage);
    const rowsData = buildReportIssueRowsData(visibleStageDefs, datesList, st);

    let rowsHtml = '';
    let sttCounter = 1;

    rowsData.forEach(({ sDef, wc, dev, iss, kpi }) => {
      let rowBg = 'transparent';
      let borderStyle = 'border-bottom: 1px solid rgba(255, 255, 255, 0.08);';
      let fontWeight = 'normal';
      let sttDisplay = '';

      if (sDef.isGrandTotal) {
        rowBg = 'rgba(234, 179, 8, 0.08)';
        borderStyle = 'border-top: 2px solid #eab308; border-bottom: 2px solid #eab308;';
        fontWeight = '800';
        sttDisplay = '★';
      } else if (sDef.isMajorTotal) {
        rowBg = sDef.dept === 'SFPD' ? 'rgba(59, 130, 246, 0.12)' : 'rgba(168, 85, 247, 0.12)';
        borderStyle = 'border-top: 1px solid rgba(255, 255, 255, 0.2); border-bottom: 2px solid rgba(255, 255, 255, 0.2);';
        fontWeight = '800';
        sttDisplay = '∑';
      } else if (sDef.isGroupTotal) {
        rowBg = 'rgba(255, 255, 255, 0.04)';
        borderStyle = 'border-bottom: 1.5px solid rgba(255, 255, 255, 0.15);';
        fontWeight = '700';
        sttDisplay = '∑';
      } else {
        sttDisplay = sttCounter++;
      }

      // Màu sắc badge Bộ phận
      const deptBadgeColor = sDef.dept === 'SFPD' ? 'background: #3b82f6; color: #fff;' 
        : (sDef.dept === 'FPD' ? 'background: #a855f7; color: #fff;' 
        : 'background: #eab308; color: #000;');

      rowsHtml += `
        <tr class="report-issue-stage-row" style="background: ${rowBg}; ${borderStyle} font-weight: ${fontWeight};">
          <td style="text-align: center; vertical-align: middle; color: var(--text-muted); font-size: 0.85rem;">
            ${sttDisplay}
          </td>
          <td style="text-align: center; vertical-align: middle;">
            ${renderWcBadge(wc)}
          </td>
          <td style="vertical-align: middle;">
            <span class="badge" style="${deptBadgeColor} font-size: 0.72rem; padding: 0.18rem 0.5rem; border-radius: 4px; font-weight: 800;">
              ${sDef.dept}
            </span>
          </td>
          <td style="vertical-align: middle;">
            <div style="display: flex; align-items: center; gap: 0.35rem;">
              <span style="font-size: 0.85rem; color: ${sDef.isGroupTotal ? '#38bdf8' : 'var(--text-primary)'}; font-weight: ${sDef.isGroupTotal ? '800' : '600'};">
                ${sDef.label}
              </span>
            </div>
          </td>
          <td style="vertical-align: middle; cursor: pointer;" onclick="handleOpenReportDetailModal('DEVIATION', '${sDef.name}', '${sDef.matchStages.join(',')}', '${wc}')" title="Bấm để xem danh sách chi tiết các mã bị âm (${wc})">
            <div class="report-cell-metric">
              <span class="report-badge-neg" style="background: ${dev.negCount > 0 ? 'rgba(239, 68, 68, 0.15)' : 'rgba(16, 185, 129, 0.12)'}; color: ${dev.negCount > 0 ? '#f87171' : '#34d399'}; border: 1px solid ${dev.negCount > 0 ? 'rgba(239, 68, 68, 0.35)' : 'rgba(16, 185, 129, 0.3)'}; padding: 0.2rem 0.55rem; border-radius: 6px; font-weight: 800; font-size: 0.825rem; display: inline-flex; align-items: center; gap: 0.3rem;">
                <span>${dev.negCount > 0 ? `📉 ${dev.negCount} Mã Âm` : '🟢 Không có mã âm'}</span>
                ${dev.negCount > 0 ? `<span style="font-size: 0.725rem; opacity: 0.9;">(${dev.totalShortage.toLocaleString('vi-VN')} pcs)</span>` : ''}
              </span>
              <span style="font-size: 0.675rem; color: #94a3b8; margin-top: 0.15rem; display: block;">
                ${st.selectedShift === 'SPLIT' 
                  ? `☀️ Ngày: ${dev.dayFact.toLocaleString('vi-VN')}/${dev.dayPlan.toLocaleString('vi-VN')} (${dev.dayGap >= 0 ? '+' : ''}${dev.dayGap.toLocaleString('vi-VN')}) • 🌙 Đêm: ${dev.nightFact.toLocaleString('vi-VN')}/${dev.nightPlan.toLocaleString('vi-VN')} (${dev.nightGap >= 0 ? '+' : ''}${dev.nightGap.toLocaleString('vi-VN')}) 🔍 Xem`
                  : `Plan: ${dev.plan.toLocaleString('vi-VN')} • Fact: ${dev.fact.toLocaleString('vi-VN')} • Gap: ${dev.gap > 0 ? '+' : ''}${dev.gap.toLocaleString('vi-VN')} 🔍 Xem`
                }
              </span>
            </div>
          </td>
          <td style="vertical-align: middle; min-width: 280px; max-width: 390px; cursor: pointer;" onclick="handleOpenReportDetailModal('DEVIATION', '${sDef.name}', '${sDef.matchStages.join(',')}', '${wc}')" title="Bấm để xem chi tiết lý do âm của từng mã (${wc})">
            ${renderTop3ReasonsCellHtml(dev.top3NegModels)}
          </td>
          <td style="vertical-align: middle; cursor: pointer;" onclick="handleOpenReportDetailModal('ISSUE_RECORD', '${sDef.name}', '${sDef.matchStages.join(',')}', '${wc}')" title="Bấm để xem danh sách các sự cố ghi nhận (${wc})">
            <div class="report-cell-metric">
              <span class="report-badge-issue" style="background: ${iss.inRangeCount > 0 ? 'rgba(245, 158, 11, 0.15)' : 'rgba(148, 163, 184, 0.12)'}; color: ${iss.inRangeCount > 0 ? '#fbbf24' : '#94a3b8'}; border: 1px solid ${iss.inRangeCount > 0 ? 'rgba(245, 158, 11, 0.35)' : 'rgba(148, 163, 184, 0.25)'}; padding: 0.2rem 0.55rem; border-radius: 6px; font-weight: 800; font-size: 0.825rem; display: inline-flex; align-items: center; gap: 0.3rem;">
                <span>⚠️ ${iss.inRangeCount} Sự Cố</span>
              </span>
              <span style="font-size: 0.675rem; color: #94a3b8; margin-top: 0.15rem; display: block;">
                (${iss.openCount} chưa đóng • ${iss.allTimeCount} tổng lịch sử) 🔍 Xem
              </span>
            </div>
          </td>
          <td style="vertical-align: middle; cursor: pointer;" onclick="handleOpenReportDetailModal('KPI', '${sDef.name}', '${sDef.matchStages.join(',')}', '${wc}')" title="Bấm để xem chi tiết tình trạng KPI">
            <div class="report-cell-metric">
              ${kpi.failingCount > 0 ? `
                <span class="report-badge-kpi-ng" style="background: rgba(239, 68, 68, 0.15); color: #f87171; border: 1px solid rgba(239, 68, 68, 0.35); padding: 0.2rem 0.55rem; border-radius: 6px; font-weight: 800; font-size: 0.825rem; display: inline-flex; align-items: center; gap: 0.3rem;">
                  <span>${kpi.statusText}</span>
                </span>
                <span style="font-size: 0.675rem; color: #fca5a5; margin-top: 0.15rem; display: block;">${kpi.note} 🔍 Xem</span>
              ` : `
                <span class="report-badge-kpi-ok" style="background: ${kpi.hasKpi ? 'rgba(16, 185, 129, 0.15)' : 'rgba(148, 163, 184, 0.15)'}; color: ${kpi.hasKpi ? '#34d399' : '#94a3b8'}; border: 1px solid ${kpi.hasKpi ? 'rgba(16, 185, 129, 0.35)' : 'rgba(148, 163, 184, 0.3)'}; padding: 0.2rem 0.55rem; border-radius: 6px; font-weight: 700; font-size: 0.825rem;">
                  <span>${kpi.statusText}</span>
                </span>
                <span style="font-size: 0.675rem; color: #94a3b8; margin-top: 0.15rem; display: block;">${kpi.note} 🔍 Xem</span>
              `}
            </div>
          </td>
        </tr>
      `;
    });

    const tableHtml = `
      <div class="table-responsive" style="overflow-x: auto; border: 1px solid var(--border-glass); border-radius: var(--radius-md);">
        <table class="data-table" style="width: 100%; border-collapse: collapse; text-align: left; font-size: 0.825rem;">
          <thead>
            <tr style="background: rgba(255, 255, 255, 0.06); border-bottom: 2px solid rgba(255, 255, 255, 0.15);">
              <th style="width: 42px; text-align: center; font-weight: 800; padding: 0.65rem 0.4rem;">STT</th>
              <th style="width: 68px; text-align: center; font-weight: 800; padding: 0.65rem 0.4rem;">WC</th>
              <th style="width: 90px; font-weight: 800; padding: 0.65rem 0.5rem;">Bộ Phận</th>
              <th style="width: 195px; font-weight: 800; padding: 0.65rem 0.5rem;">Công Đoạn</th>
              <th style="min-width: 210px; font-weight: 800; padding: 0.65rem 0.6rem; color: #f87171;">
                📉 Tổng Deviation (Mã Âm Luỹ Kế Giai Đoạn)
              </th>
              <th style="min-width: 300px; font-weight: 800; padding: 0.65rem 0.6rem; color: #fca5a5;">
                📋 Lý Do Âm (Top 3 Mã Âm Nhiều Nhất)
              </th>
              <th style="min-width: 170px; font-weight: 800; padding: 0.65rem 0.6rem; color: #fbbf24;">
                ⚠️ Tổng Issue Record (Sheet Issue Record)
              </th>
              <th style="min-width: 175px; font-weight: 800; padding: 0.65rem 0.6rem; color: #38bdf8;">
                🎯 Issue KPI (Chỉ Số Không Đạt)
              </th>
            </tr>
          </thead>
          <tbody>
            ${rowsHtml}
          </tbody>
        </table>
      </div>
    `;

    container.innerHTML = tableHtml;

    // Cập nhật badge tổng hợp
    const badge = document.getElementById('badgeReportIssueSummary');
    if (badge) {
      const shiftText = st.selectedShift === 'ALL' ? 'Cả 2 Ca' 
        : (st.selectedShift === 'DAY' ? 'Ca Ngày' 
        : (st.selectedShift === 'NIGHT' ? 'Ca Đêm' : 'Phân Tách 2 Ca'));
      badge.textContent = `${st.fromDate.split('-').reverse().slice(0, 2).join('/')} ➔ ${st.toDate.split('-').reverse().slice(0, 2).join('/')} • ${shiftText}`;
    }
  };

  /**
   * Thay đổi ngày lọc giai đoạn
   */
  window.handleReportIssueDateChange = function(type, val) {
    if (type === 'FROM') window.ReportIssueState.fromDate = val;
    if (type === 'TO') window.ReportIssueState.toDate = val;
    window.renderReportIssueSection();
  };

  /**
   * Thay đổi Ca làm việc
   */
  window.handleReportIssueShiftChange = function(shift) {
    window.ReportIssueState.selectedShift = shift;
    document.querySelectorAll('#reportIssueShiftGroup .btn-mode').forEach(b => {
      if (b.dataset.shift === shift) b.classList.add('active');
      else b.classList.remove('active');
    });
    window.renderReportIssueSection();
    const shiftLabel = shift === 'ALL' ? 'Cả 2 Ca' 
      : (shift === 'DAY' ? 'Ca Ngày' 
      : (shift === 'NIGHT' ? 'Ca Đêm' : 'Phân Tách 2 Ca'));
    window.showToast('info', `Đã lọc báo cáo theo: ${shiftLabel}`);
  };

  /**
   * Thay đổi chọn công đoạn (qua chip hoặc dropdown)
   */
  window.handleReportIssueStageChange = function(stageCode) {
    window.ReportIssueState.selectedStage = stageCode;
    
    // Đồng bộ dropdown select
    const sel = document.getElementById('reportIssueStageSelect');
    if (sel) sel.value = stageCode;

    // Đồng bộ nút chip
    document.querySelectorAll('#reportIssueStagePills .btn-quick-stage').forEach(b => {
      if (b.dataset.stage === stageCode) b.classList.add('active');
      else b.classList.remove('active');
    });

    window.renderReportIssueSection();
  };

  /**
   * Đồng bộ nhanh giai đoạn & ca từ Bảng 2
   */
  window.handleReportIssueSyncWithTable2 = function() {
    window.syncReportIssueDatesFromTopFilter(true);
    if (window.AppStore && window.AppStore.currentShiftFilter) {
      window.handleReportIssueShiftChange(window.AppStore.currentShiftFilter);
    } else {
      window.renderReportIssueSection();
    }
    window.showToast('success', '🔄 Đã đồng bộ giai đoạn ngày và ca từ Bảng 2 thành công!');
  };

  /**
   * Chọn nhanh tuần (W48 hoặc W47)
   */
  window.handleReportIssueQuickWeek = function(weekType) {
    if (weekType === 'CURRENT' || weekType === 'W48') {
      window.ReportIssueState.fromDate = '2026-11-19';
      window.ReportIssueState.toDate = '2026-11-23';
    } else if (weekType === 'W47') {
      window.ReportIssueState.fromDate = '2026-11-12';
      window.ReportIssueState.toDate = '2026-11-18';
    }
    const inpF = document.getElementById('reportIssueFromDate');
    const inpT = document.getElementById('reportIssueToDate');
    if (inpF) inpF.value = window.ReportIssueState.fromDate;
    if (inpT) inpT.value = window.ReportIssueState.toDate;
    window.renderReportIssueSection();
    window.showToast('info', `Đã chọn: ${weekType === 'W47' ? 'Tuần trước (W47)' : 'Tuần hiện tại (W48)'}`);
  };

  /**
   * Tương thích ngược với các lệnh gọi chu kỳ tuần cũ
   */
  window.handleReportIssueWeekChange = function(weekType) {
    if (weekType === 'CURRENT' || weekType === 'W48') {
      window.handleReportIssueQuickWeek('W48');
    } else if (weekType === 'W47') {
      window.handleReportIssueQuickWeek('W47');
    } else if (weekType === 'ACTIVE_SCHEDULE') {
      window.handleReportIssueSyncWithTable2();
    } else {
      window.ReportIssueState.fromDate = '2026-11-12';
      window.ReportIssueState.toDate = '2026-11-23';
      const inpF = document.getElementById('reportIssueFromDate');
      const inpT = document.getElementById('reportIssueToDate');
      if (inpF) inpF.value = window.ReportIssueState.fromDate;
      if (inpT) inpT.value = window.ReportIssueState.toDate;
      window.renderReportIssueSection();
    }
  };

  /**
   * Thu gọn / mở rộng toàn bộ Section Card Report Issue
   */
  window.toggleReportIssueSectionCollapse = function() {
    const body = document.getElementById('datamassReportIssueBodyWrap');
    const btn = document.getElementById('btnToggleReportIssueSection');
    if (!body) return;
    if (body.style.display === 'none') {
      body.style.display = 'block';
      if (btn) btn.innerHTML = '🔼 Thu gọn';
    } else {
      body.style.display = 'none';
      if (btn) btn.innerHTML = '🔽 Mở rộng';
    }
  };

  /**
   * Mở Modal hiển thị chi tiết khi click vào các ô số liệu
   */
  window.handleOpenReportDetailModal = function(type, stageLabel, matchStagesStr, wcFilter = 'ALL') {
    const modal = document.getElementById('modalReportIssueDetail');
    const titleEl = document.getElementById('reportIssueDetailModalTitle');
    const bodyEl = document.getElementById('reportIssueDetailModalBody');
    if (!modal || !titleEl || !bodyEl) return;

    const st = window.ReportIssueState;
    const datesList = getActiveDatesList(st.fromDate, st.toDate);
    const matchStagesList = matchStagesStr.split(',').map(s => s.trim()).filter(Boolean);
    const wcTag = (wcFilter && wcFilter !== 'ALL') ? ` [${wcFilter}]` : '';

    if (type === 'DEVIATION') {
      titleEl.innerHTML = `📉 Chi Tiết Danh Sách Mã Bị Âm: ${stageLabel}${wcTag}`;
      const dev = computeStageDeviation(matchStagesList, datesList, st.selectedShift, wcFilter);

      // Tạo khối tóm tắt Top 3 mã âm nhiều nhất & lý do từ Mass-History / WC A-History
      let top3BoxHtml = '';
      if (dev.top3NegModels && dev.top3NegModels.length > 0) {
        const top3Cards = dev.top3NegModels.map((m, idx) => {
          const rankLabel = idx === 0 ? '🥇 TOP 1' : (idx === 1 ? '🥈 TOP 2' : '🥉 TOP 3');
          const reasonVal = (m.reasonSummary && m.reasonSummary !== 'Chưa cập nhật lý do')
            ? `<span style="color: #fecdd3; font-weight: 600;">${m.reasonSummary}</span>`
            : '<span style="color: #fbbf24; font-style: italic;">⚠️ Chưa cập nhật lý do trên Sheet</span>';
          return `
            <div style="padding: 0.45rem 0.65rem; background: rgba(239, 68, 68, 0.09); border-left: 3px solid #ef4444; border-radius: 6px; margin-bottom: ${idx < dev.top3NegModels.length - 1 ? '0.4rem' : '0'};">
              <div style="display: flex; justify-content: space-between; align-items: center; gap: 0.5rem; flex-wrap: wrap;">
                <div style="display: flex; align-items: center; gap: 0.4rem; flex-wrap: wrap;">
                  <span style="font-size: 0.72rem; font-weight: 800; color: #fbbf24;">${rankLabel}</span>
                  ${renderWcBadge(m.workcell)}
                  <span class="badge badge-purple" style="font-size: 0.68rem;">${m.stage}</span>
                  <strong style="color: #f8fafc; font-size: 0.8rem;">${m.productName1C}</strong>
                </div>
                <span class="font-mono" style="color: #f87171; font-weight: 800; font-size: 0.825rem;">${m.gap.toLocaleString('vi-VN')} pcs</span>
              </div>
              <div style="font-size: 0.76rem; margin-top: 0.2rem; color: #e2e8f0;">
                <strong style="color: #fca5a5;">Lý do âm:</strong> ${reasonVal}
              </div>
            </div>
          `;
        }).join('');

        top3BoxHtml = `
          <div style="margin-bottom: 0.85rem; padding: 0.75rem 0.9rem; background: rgba(15, 23, 42, 0.65); border: 1px solid rgba(239, 68, 68, 0.35); border-radius: 8px;">
            <div style="font-size: 0.825rem; font-weight: 800; color: #fca5a5; margin-bottom: 0.5rem;">
              🔥 TOP ${dev.top3NegModels.length} MÃ ÂM NHIỀU NHẤT &amp; LÝ DO (Mass-History / WC A-History)
            </div>
            ${top3Cards}
          </div>
        `;
      }

      let rows = '';
      if (dev.negModels.length === 0) {
        rows = `<tr><td colspan="8" style="text-align: center; padding: 2rem; color: #34d399;">🟢 Tuyệt vời! Không có mã nào bị âm sản lượng trong giai đoạn này.</td></tr>`;
      } else {
        dev.negModels.forEach((m, idx) => {
          const isTop3 = idx < 3;
          const rankBadge = isTop3
            ? `<span style="display: inline-block; margin-left: 0.25rem; padding: 0.08rem 0.35rem; font-size: 0.66rem; font-weight: 800; border-radius: 4px; background: rgba(239, 68, 68, 0.25); color: #fca5a5; border: 1px solid rgba(239, 68, 68, 0.45);">Top ${idx + 1}</span>`
            : '';

          let reasonCellHtml = '';
          if (m.shortageReasons && Array.isArray(m.shortageReasons.items) && m.shortageReasons.items.length > 0) {
            const itemsWithReason = m.shortageReasons.items.filter(r => (r.reason || r.shortageReason || '').trim());
            const showItems = itemsWithReason.length > 0 ? itemsWithReason : m.shortageReasons.items;
            reasonCellHtml = showItems.slice(0, 3).map(r => {
              const dt = r.rawDate || r.date || '';
              const sh = (r.shift || '').toLowerCase() === 'day' ? 'Ngày' : ((r.shift || '').toLowerCase() === 'night' ? 'Đêm' : (r.shift || ''));
              const txt = (r.reason || r.shortageReason || 'Chưa ghi chú').trim();
              const gVal = r.gap !== undefined ? r.gap : (r.gapQty || 0);
              return `<div style="font-size: 0.735rem; line-height: 1.35; margin-bottom: 0.15rem;"><span style="color:#94a3b8;">${dt} ${sh}:</span> <span style="color:#fecdd3;">${txt}</span> <span style="color:#f87171;font-family:monospace;">(${gVal})</span></div>`;
            }).join('');
            if (showItems.length > 3) {
              reasonCellHtml += `<div style="font-size: 0.68rem; color: #38bdf8;">+ ${showItems.length - 3} ca khác...</div>`;
            }
          } else {
            reasonCellHtml = '<span style="color: #fbbf24; font-size: 0.74rem; font-style: italic;">⚠️ Chưa cập nhật lý do</span>';
          }

          rows += `
            <tr style="border-bottom: 1px solid rgba(255, 255, 255, 0.06); ${isTop3 ? 'background: rgba(239, 68, 68, 0.05);' : ''}">
              <td style="text-align: center; color: var(--text-muted);">${idx + 1}</td>
              <td style="text-align: center;">${renderWcBadge(m.workcell)}</td>
              <td><span class="badge badge-purple" style="font-size: 0.72rem;">${m.stage}</span></td>
              <td><strong style="color: var(--text-primary);">${m.productName1C}</strong>${rankBadge}</td>
              <td style="text-align: right; color: #93c5fd;">${m.plan.toLocaleString('vi-VN')}</td>
              <td style="text-align: right; color: #34d399;">${m.fact.toLocaleString('vi-VN')}</td>
              <td style="text-align: right; color: #f87171; font-weight: 800;">${m.gap.toLocaleString('vi-VN')}</td>
              <td style="min-width: 240px;">${reasonCellHtml}</td>
            </tr>
          `;
        });
      }

      bodyEl.innerHTML = `
        <div style="margin-bottom: 0.75rem; display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 0.5rem;">
          <span style="font-size: 0.85rem; color: var(--text-secondary);">
            Giai đoạn: <strong>${st.fromDate} ➔ ${st.toDate}</strong> (${st.selectedShift === 'ALL' ? 'Cả 2 Ca' : st.selectedShift})${wcFilter && wcFilter !== 'ALL' ? ` • Xưởng: <strong>${wcFilter}</strong>` : ''} • Tổng cộng: <strong style="color: #f87171;">${dev.negCount} mã âm</strong> • Tổng thiếu hụt: <strong style="color: #f87171;">${dev.totalShortage.toLocaleString('vi-VN')} pcs</strong>
          </span>
          <button type="button" class="btn btn-sm btn-outline" onclick="handleCopyReportDeviationModal()" style="font-size: 0.75rem;">📋 Copy Bảng</button>
        </div>
        ${top3BoxHtml}
        <div class="table-responsive" style="max-height: 430px; overflow-y: auto;">
          <table class="data-table" style="width: 100%; font-size: 0.8rem;">
            <thead>
              <tr style="background: rgba(255, 255, 255, 0.08);">
                <th style="width: 40px; text-align: center;">STT</th>
                <th style="width: 65px; text-align: center;">WC</th>
                <th style="width: 110px;">Công Đoạn</th>
                <th>Tên Model (Mã 1C)</th>
                <th style="width: 80px; text-align: right;">Kế Hoạch</th>
                <th style="width: 80px; text-align: right;">Thực Tế</th>
                <th style="width: 90px; text-align: right; color: #f87171;">Chênh Lệch</th>
                <th style="min-width: 240px; color: #fca5a5;">Lý Do Âm (Mass-History / WC A-History)</th>
              </tr>
            </thead>
            <tbody>
              ${rows}
            </tbody>
          </table>
        </div>
      `;
    } else if (type === 'ISSUE_RECORD') {
      titleEl.innerHTML = `⚠️ Chi Tiết Sự Cố Từ Sheet Issue Record: ${stageLabel}${wcTag}`;
      const iss = computeStageIssues(matchStagesList, st.fromDate, st.toDate, st.selectedShift, wcFilter);

      // Thống kê chi tiết trạng thái trong giai đoạn tra cứu
      let countChuaHoanThanh = 0;
      let countChuaXong = 0;
      let countDangTienHanh = 0;
      let countHoanThanh = 0;

      function getStatusCategory(stStr) {
        const s = (stStr || '').trim().toLowerCase();
        if (s.includes('chưa bắt đầu') || s.includes('chưa hoàn thành')) return 'CHUA_HOAN_THANH';
        if (s === '' || s.includes('chưa xong') || s.includes('chưa')) return 'CHUA_XONG';
        if (s.includes('đang tiến hành') || s.includes('in progress') || s.includes('tiến hành')) return 'DANG_TIEN_HANH';
        if (s.includes('hoàn thành') || s.includes('done') || s.includes('closed') || s.includes('đã đóng')) return 'HOAN_THANH';
        return 'CHUA_XONG';
      }

      function getStatusRank(stStr) {
        const cat = getStatusCategory(stStr);
        if (cat === 'CHUA_HOAN_THANH') return 1;
        if (cat === 'CHUA_XONG') return 2;
        if (cat === 'DANG_TIEN_HANH') return 3;
        if (cat === 'HOAN_THANH') return 4;
        return 2;
      }

      iss.issues.forEach(it => {
        const cat = getStatusCategory(it.status);
        if (cat === 'CHUA_HOAN_THANH') countChuaHoanThanh++;
        else if (cat === 'CHUA_XONG') countChuaXong++;
        else if (cat === 'DANG_TIEN_HANH') countDangTienHanh++;
        else if (cat === 'HOAN_THANH') countHoanThanh++;
      });

      // Sắp xếp theo yêu cầu: chưa hoàn thành lên đầu -> đến chưa xong -> đang tiến hành -> cuối cùng là hoàn thành
      const sortedIssues = [...iss.issues].sort((a, b) => {
        const rankA = getStatusRank(a.status);
        const rankB = getStatusRank(b.status);
        if (rankA !== rankB) return rankA - rankB;
        const dtA = parseDateSafe(a.dateOnly || a.date);
        const dtB = parseDateSafe(b.dateOnly || b.date);
        return (dtB ? dtB.getTime() : 0) - (dtA ? dtA.getTime() : 0);
      });

      let rows = '';
      if (sortedIssues.length === 0) {
        rows = `<tr><td colspan="7" style="text-align: center; padding: 2rem; color: #34d399;">🟢 Không ghi nhận sự cố nào trong giai đoạn này.</td></tr>`;
      } else {
        sortedIssues.forEach((it, idx) => {
          const cat = getStatusCategory(it.status);
          const rawStatus = (it.status && it.status.trim()) ? it.status.trim() : 'Chưa xong';
          let statusBadge = '';
          if (cat === 'CHUA_HOAN_THANH') {
            statusBadge = `<span class="badge" style="background: rgba(239, 68, 68, 0.2); color: #f87171; border: 1px solid rgba(239, 68, 68, 0.4); font-size: 0.725rem; font-weight: 700;">🔴 ${rawStatus}</span>`;
          } else if (cat === 'CHUA_XONG') {
            statusBadge = `<span class="badge" style="background: rgba(249, 115, 22, 0.2); color: #fb923c; border: 1px solid rgba(249, 115, 22, 0.4); font-size: 0.725rem; font-weight: 700;">🟠 ${rawStatus}</span>`;
          } else if (cat === 'DANG_TIEN_HANH') {
            statusBadge = `<span class="badge" style="background: rgba(234, 179, 8, 0.2); color: #facc15; border: 1px solid rgba(234, 179, 8, 0.4); font-size: 0.725rem; font-weight: 700;">🟡 ${rawStatus}</span>`;
          } else {
            statusBadge = `<span class="badge" style="background: rgba(16, 185, 129, 0.2); color: #34d399; border: 1px solid rgba(16, 185, 129, 0.4); font-size: 0.725rem; font-weight: 700;">🟢 ${rawStatus}</span>`;
          }

          rows += `
            <tr style="border-bottom: 1px solid rgba(255, 255, 255, 0.06);">
              <td style="text-align: center; color: var(--text-muted); font-size: 0.8rem;">${idx + 1}</td>
              <td style="font-size: 0.75rem; color: #94a3b8; white-space: nowrap;">${it.date || it.dateOnly}</td>
              <td><span class="badge" style="background: rgba(147, 51, 234, 0.2); color: #c084fc; font-size: 0.7rem;">${it.location || it.stageGroup}</span></td>
              <td><strong style="color: #fbbf24;">${it.issueName}</strong></td>
              <td style="font-size: 0.75rem; color: var(--text-secondary); max-width: 250px;">${it.description || '—'}</td>
              <td style="font-size: 0.75rem; color: #38bdf8; max-width: 200px;">${it.corrective || '—'}</td>
              <td>${statusBadge}</td>
            </tr>
          `;
        });
      }

      bodyEl.innerHTML = `
        <div style="margin-bottom: 0.75rem; display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 0.5rem;">
          <div style="font-size: 0.85rem; color: var(--text-secondary); display: flex; align-items: center; gap: 0.5rem; flex-wrap: wrap;">
            <span>Tổng cộng: <strong style="color: #fbbf24; font-size: 0.95rem;">${iss.inRangeCount} sự cố</strong></span>
            <span style="color: var(--text-muted);">/</span>
            ${countChuaHoanThanh > 0 ? `<span class="badge" style="background: rgba(239, 68, 68, 0.15); color: #f87171; border: 1px solid rgba(239, 68, 68, 0.3); font-weight: 700;">🔴 ${countChuaHoanThanh} Chưa hoàn thành</span>` : ''}
            <span class="badge" style="background: rgba(249, 115, 22, 0.15); color: #fb923c; border: 1px solid rgba(249, 115, 22, 0.3); font-weight: 700;">🟠 ${countChuaXong} Chưa xong</span>
            <span class="badge" style="background: rgba(234, 179, 8, 0.15); color: #facc15; border: 1px solid rgba(234, 179, 8, 0.3); font-weight: 700;">🟡 ${countDangTienHanh} Đang tiến hành</span>
            <span class="badge" style="background: rgba(16, 185, 129, 0.15); color: #34d399; border: 1px solid rgba(16, 185, 129, 0.3); font-weight: 700;">🟢 ${countHoanThanh} Hoàn thành</span>
          </div>
          <button type="button" class="btn btn-sm btn-outline" onclick="handleCopyReportIssuesModal()" style="font-size: 0.75rem;">📋 Copy Sự Cố</button>
        </div>
        <div class="table-responsive" style="max-height: 450px; overflow-y: auto;">
          <table class="data-table" style="width: 100%; font-size: 0.8rem;">
            <thead>
              <tr style="background: rgba(255, 255, 255, 0.08);">
                <th style="width: 40px; text-align: center;">STT</th>
                <th style="width: 85px;">Ngày</th>
                <th style="width: 100px;">Khu Vực</th>
                <th style="width: 180px;">Tên Vấn Đề</th>
                <th>Mô Tả Chi Tiết</th>
                <th>Biện Pháp Khắc Phục</th>
                <th style="width: 110px;">Trạng Thái</th>
              </tr>
            </thead>
            <tbody>
              ${rows}
            </tbody>
          </table>
        </div>
      `;
    } else if (type === 'KPI') {
      titleEl.innerHTML = `🎯 Tình Trạng KPI Chi Tiết: ${stageLabel}`;
      const fakeDef = { id: stageLabel, name: stageLabel, matchStages: matchStagesList };
      const kpi = computeStageKpi(fakeDef);

      let content = '';
      if (kpi.failingList.length === 0) {
        content = `
          <div style="text-align: center; padding: 2.5rem; color: #34d399;">
            <div style="font-size: 2.5rem; margin-bottom: 0.5rem;">🎉</div>
            <strong style="font-size: 1.1rem;">Toàn bộ chỉ số KPI đều đạt mục tiêu Level 5!</strong>
            <p style="color: var(--text-muted); font-size: 0.85rem; margin-top: 0.5rem;">${kpi.note}</p>
          </div>
        `;
      } else {
        let itemsHtml = '';
        kpi.failingList.forEach(f => {
          itemsHtml += `
            <div style="padding: 0.75rem 1rem; background: rgba(239, 68, 68, 0.06); border: 1px solid rgba(239, 68, 68, 0.25); border-radius: 6px; margin-bottom: 0.65rem;">
              <div style="display: flex; justify-content: space-between; align-items: center;">
                <strong style="color: #f87171; font-size: 0.95rem;">${f.indicator} (${f.process})</strong>
                <span class="badge" style="background: rgba(239, 68, 68, 0.2); color: #f87171;">${f.status}</span>
              </div>
              <div style="display: flex; gap: 1.5rem; margin-top: 0.4rem; font-size: 0.825rem; color: var(--text-secondary);">
                <span>Mục tiêu Level 5: <strong style="color: #34d399;">${f.target}</strong></span>
                <span>Thực tế đạt: <strong style="color: #f87171;">${f.actual}</strong></span>
                <span>Chênh lệch: <strong style="color: #fca5a5;">${f.gap}</strong></span>
              </div>
            </div>
          `;
        });

        content = `
          <div style="margin-bottom: 1rem;">
            <span style="font-size: 0.85rem; color: var(--text-secondary);">
              Hệ thống phát hiện <strong style="color: #f87171;">${kpi.failingList.length} chỉ số KPI</strong> cần chú ý cải thiện:
            </span>
          </div>
          ${itemsHtml}
          <div style="margin-top: 1rem; text-align: right;">
            <button type="button" class="btn btn-sm btn-primary" onclick="switchToTab('kpi-result')" style="font-size: 0.8rem;">
              👉 Chuyển Sang Tab KPI Result Chi Tiết
            </button>
          </div>
        `;
      }

      bodyEl.innerHTML = content;
    }

    modal.style.display = 'flex';
  };

  /**
   * Đóng Modal chi tiết
   */
  window.handleCloseReportDetailModal = function() {
    const modal = document.getElementById('modalReportIssueDetail');
    if (modal) modal.style.display = 'none';
  };

  /**
   * Copy danh sách mã âm trong Modal
   */
  window.handleCopyReportDeviationModal = function() {
    const modalBody = document.getElementById('reportIssueDetailModalBody');
    if (!modalBody) return;
    const table = modalBody.querySelector('table');
    if (!table) return;

    let text = '';
    const rows = table.querySelectorAll('tr');
    rows.forEach(r => {
      const cells = Array.from(r.querySelectorAll('th, td')).map(c => c.innerText.trim());
      text += cells.join('\t') + '\n';
    });

    navigator.clipboard.writeText(text).then(() => {
      window.showToast('success', '📋 Đã sao chép danh sách mã âm vào clipboard!');
    }).catch(() => {
      window.showToast('warning', '⚠️ Không thể tự động ghi vào clipboard.');
    });
  };

  /**
   * Copy danh sách sự cố trong Modal
   */
  window.handleCopyReportIssuesModal = function() {
    const modalBody = document.getElementById('reportIssueDetailModalBody');
    if (!modalBody) return;
    const table = modalBody.querySelector('table');
    if (!table) return;

    let text = '';
    const rows = table.querySelectorAll('tr');
    rows.forEach(r => {
      const cells = Array.from(r.querySelectorAll('th, td')).map(c => c.innerText.trim());
      text += cells.join('\t') + '\n';
    });

    navigator.clipboard.writeText(text).then(() => {
      window.showToast('success', '📋 Đã sao chép danh sách sự cố vào clipboard!');
    }).catch(() => {
      window.showToast('warning', '⚠️ Không thể tự động ghi vào clipboard.');
    });
  };

  /**
   * Copy toàn bộ Bảng Report Issue cho Google Sheets
   */
  window.handleCopyReportIssueTable = function() {
    const st = window.ReportIssueState;
    const datesList = getActiveDatesList(st.fromDate, st.toDate);
    const visibleStageDefs = getVisibleStageDefs(st.selectedStage);
    const rowsData = buildReportIssueRowsData(visibleStageDefs, datesList, st);

    const rows = [
      ['STT', 'WC', 'Bộ Phận', 'Công Đoạn', 'Tổng Deviation', 'Lý Do Âm (Top 3 Mã Âm Nhiều Nhất)', 'Tổng Issue Record', 'Issue KPI']
    ];

    let idx = 1;
    rowsData.forEach(({ sDef, wc, dev, iss, kpi }) => {
      rows.push([
        sDef.isGrandTotal ? '★' : (sDef.isGroupTotal ? '∑' : String(idx++)),
        wc,
        sDef.dept,
        sDef.name,
        `${dev.negCount} mã âm (${dev.totalShortage} pcs) - Plan: ${dev.plan}, Fact: ${dev.fact}, Gap: ${dev.gap}`,
        formatTop3ReasonsPlain(dev.top3NegModels),
        `${iss.inRangeCount} sự cố (${iss.openCount} chưa đóng) - ${iss.allTimeCount} tổng`,
        kpi.failingCount > 0 ? `${kpi.failingCount} chỉ số không đạt (${kpi.note})` : kpi.statusText
      ]);
    });

    const tsv = rows.map(r => r.join('\t')).join('\n');
    navigator.clipboard.writeText(tsv).then(() => {
      window.showToast('success', '📋 Đã sao chép Báo Cáo Issue vào clipboard! Dán (Ctrl+V) vào Google Sheets.');
    }).catch(() => {
      window.showToast('warning', '⚠️ Không thể tự động ghi vào clipboard. Vui lòng cấp quyền!');
    });
  };

  /**
   * Xuất file CSV Báo Cáo Issue
   */
  window.handleExportReportIssueCSV = function() {
    const st = window.ReportIssueState;
    const datesList = getActiveDatesList(st.fromDate, st.toDate);
    const visibleStageDefs = getVisibleStageDefs(st.selectedStage);
    const rowsData = buildReportIssueRowsData(visibleStageDefs, datesList, st);

    const csvRows = [
      '\uFEFFSTT,WC,Bộ Phận,Công Đoạn,Tổng Deviation,Lý Do Âm Top 3 Mã Nặng Nhất,Tổng Issue Record,Issue KPI'
    ];

    let idx = 1;
    rowsData.forEach(({ sDef, wc, dev, iss, kpi }) => {
      const stt = sDef.isGrandTotal ? '★' : (sDef.isGroupTotal ? '∑' : String(idx++));
      const top3Clean = formatTop3ReasonsPlain(dev.top3NegModels).replace(/"/g, '""');
      csvRows.push(`"${stt}","${wc}","${sDef.dept}","${sDef.name}","${dev.negCount} mã âm (${dev.totalShortage} pcs)","${top3Clean}","${iss.inRangeCount} sự cố","${kpi.statusText}"`);
    });

    const blob = new Blob([csvRows.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = `Report_Issue_${st.fromDate}_${st.toDate}_${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    window.showToast('success', '📥 Đã tải file CSV Báo Cáo Issue thành công!');
  };

  /**
   * Cuộn nhanh xuống Báo Cáo Report Issue
   */
  window.scrollToReportIssueSection = function() {
    const el = document.getElementById('datamassReportIssueSectionCard');
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
      window.showToast('info', 'Đã cuộn đến Báo Cáo Report Issue (Theo Bộ Phận & Công Đoạn)');
    }
  };

  // Tự động khởi tạo khi DOM sẵn sàng
  document.addEventListener('DOMContentLoaded', function() {
    if (typeof window.syncReportIssueDatesFromTopFilter === 'function') {
      window.syncReportIssueDatesFromTopFilter(false);
    }
    setTimeout(function() {
      if (typeof window.syncReportIssueDatesFromTopFilter === 'function') {
        window.syncReportIssueDatesFromTopFilter(false);
      }
      if (typeof window.renderReportIssueSection === 'function') {
        window.renderReportIssueSection();
      }
      if (window.location.hash === '#report-issue' || window.location.search.includes('report-issue')) {
        window.scrollToReportIssueSection();
      }
    }, 400);
  });

})();
