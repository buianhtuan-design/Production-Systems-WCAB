/* ==========================================================================
 * QUẢN LÝ NGUYÊN VẬT LIỆU — PHẦN 2: ĐÁNH GIÁ KẾ HOẠCH SẢN XUẤT
 * --------------------------------------------------------------------------
 * - Lấy dữ liệu trực tiếp từ động cơ WIP Control (window.AppStore.getWipControlData):
 *   + Mặc định luỹ kế từ đầu tuần nhà máy (Thứ 5) đến ngày hiện tại (hoặc ngày chọn).
 *   + Cột Chênh Lệch (GAP = Thực Tế - Kế Hoạch < 0) => Số lượng Model cần sản xuất
 *     = |GAP| = Kế Hoạch - Thực Tế.
 *   + Nhân với định mức BOM (Quantity) của từng loại nguyên vật liệu tương ứng và
 *     cộng dồn trên toàn bộ các Model cần sản xuất => Tổng SL NVL Cần (Required).
 *   + Nút "Tra Cứu" đồng bộ dữ liệu mới nhất & nạp Tồn hệ thống 1C => SL Có (Available).
 *   + So sánh SL Có vs SL Cần => Đánh giá ĐỦ / THỪA (+Dư) / THIẾU (-Thiếu).
 * ========================================================================== */

(function () {
  'use strict';

  const STORAGE_KEY = 'AJAX_MAT_PLAN_EVAL_STATE_V1';

  function getTodayIso() {
    const now = new Date();
    const y = now.getFullYear();
    const m = String(now.getMonth() + 1).padStart(2, '0');
    const d = String(now.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }

  function getDefaultFactoryWeekToTodayRange() {
    let fromDate = '';
    let toDate = '';
    let weekEndDate = '';

    if (window.AppStore && typeof window.AppStore.getFactoryWeekRange === 'function') {
      const r = window.AppStore.getFactoryWeekRange();
      if (r && r.fromDate && r.toDate) {
        fromDate = r.fromDate;
        toDate = r.toDate;
      }
    } else if (typeof window.getFactoryWeekRange === 'function') {
      const r = window.getFactoryWeekRange();
      if (r && r.fromDate && r.toDate) {
        fromDate = r.fromDate;
        toDate = r.toDate;
      }
    }

    if (!fromDate || !toDate) {
      let todayStr = getTodayIso();
      let todayObj = (window.AppStore && window.AppStore.parseDate)
        ? window.AppStore.parseDate(todayStr)
        : new Date(todayStr);
      if (!todayObj || isNaN(todayObj.getTime())) {
        todayObj = new Date();
        todayStr = getTodayIso();
      }
      const dayOfWeek = todayObj.getDay();
      const diffToThursday = (dayOfWeek - 4 + 7) % 7;
      const startOfWeek = new Date(todayObj.getFullYear(), todayObj.getMonth(), todayObj.getDate() - diffToThursday);
      const pad = n => String(n).padStart(2, '0');
      fromDate = `${startOfWeek.getFullYear()}-${pad(startOfWeek.getMonth() + 1)}-${pad(startOfWeek.getDate())}`;
      toDate = todayStr;
    }

    // Tính ngày kết thúc chu kỳ tuần nhà máy (Thứ 4 = fromDate + 6 ngày)
    try {
      const parts = fromDate.split('-').map(Number);
      if (parts.length === 3 && parts[0] > 2000) {
        const st = new Date(parts[0], parts[1] - 1, parts[2]);
        const ed = new Date(st.getFullYear(), st.getMonth(), st.getDate() + 6);
        const pad = n => String(n).padStart(2, '0');
        weekEndDate = `${ed.getFullYear()}-${pad(ed.getMonth() + 1)}-${pad(ed.getDate())}`;
      }
    } catch (e) {}

    return { fromDate, toDate, weekEndDate: weekEndDate || toDate };
  }

  function toIsoDate(str) {
    const def = getDefaultFactoryWeekToTodayRange();
    if (!str) return def.fromDate;
    if (typeof str === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(str.trim())) return str.trim();
    const d = (window.AppStore && window.AppStore.parseDate) ? window.AppStore.parseDate(str) : new Date(str);
    if (!d || isNaN(d.getTime())) return def.fromDate;
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  }

  function toVnDate(str) {
    if (!str) return '';
    if (typeof str === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(str.trim())) {
      const [y, m, d] = str.trim().split('-');
      return `${d}/${m}/${y}`;
    }
    const d = (window.AppStore && window.AppStore.parseDate) ? window.AppStore.parseDate(str) : new Date(str);
    if (!d || isNaN(d.getTime())) return String(str);
    const day = String(d.getDate()).padStart(2, '0');
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const y = d.getFullYear();
    return `${day}/${m}/${y}`;
  }

  function escapeHtml(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function round4(n) {
    const num = Number(n);
    if (!Number.isFinite(num)) return 0;
    return Math.round(num * 10000) / 10000;
  }

  function formatNum(n) {
    const num = round4(n);
    if (Math.abs(num - Math.round(num)) < 1e-6) {
      return Math.round(num).toLocaleString('vi-VN');
    }
    return num.toLocaleString('vi-VN', { maximumFractionDigits: 4 });
  }

  function normalize1CCode(raw) {
    const s = String(raw == null ? '' : raw).trim();
    if (!s) return '';
    if (/^\d+$/.test(s)) {
      return s.replace(/^0+/, '') || '0';
    }
    return s.toUpperCase();
  }

  function pad1CCode9(raw) {
    const norm = normalize1CCode(raw);
    if (!norm) return '';
    if (/^\d+$/.test(norm)) {
      return norm.padStart(9, '0');
    }
    return norm;
  }

  const defRange = getDefaultFactoryWeekToTodayRange();

  const WAREHOUSE_MODES = [
    { value: 'ALL', label: '🌐 Tất cả kho 1C (Tổng tồn hệ thống)', shortLabel: 'Tổng Tồn 1C' },
    { value: 'USABLE_ALL', label: '✅ Tồn Khả Dụng SX (Tất cả kho sạch • Loại kho Lỗi/Hủy/Lost)', shortLabel: 'Tồn Khả Dụng SX' },
    { value: 'STAGE_ONLY', label: '⭐ Chỉ Kho Công Đoạn Đang Lọc (Loại kho lỗi/hủy)', shortLabel: 'Kho Công Đoạn' },
    { value: 'WCA_ALL', label: '🏢 Tổng Xưởng WCA (A workcell)', shortLabel: 'Tổng WCA' },
    { value: 'A workcell ASSEMBLY VTP', label: '🏢 WCA ASSEMBLY (A workcell ASSEMBLY VTP)', shortLabel: 'WCA ASM' },
    { value: 'A workcell Hard Test VTP', label: '⚡ WCA Hard Test (A workcell Hard Test VTP)', shortLabel: 'WCA HT' },
    { value: 'A workcell PKG VTP', label: '📦 WCA PKG (A workcell PKG VTP)', shortLabel: 'WCA PKG' },
    { value: 'A workcell Long Test VTP', label: '⏱️ WCA Long Test (A workcell Long Test VTP)', shortLabel: 'WCA LT' },
    { value: 'WCB_ALL', label: '🏭 Tổng Xưởng WCB (B workcell)', shortLabel: 'Tổng WCB' },
    { value: 'B workcell ASSEMBLY VTP', label: '🏭 WCB ASSEMBLY (B workcell ASSEMBLY VTP)', shortLabel: 'WCB ASM' },
    { value: 'B workcell Hard Test VTP', label: '⚡ WCB Hard Test (B workcell Hard Test VTP)', shortLabel: 'WCB HT' },
    { value: 'B workcell PKG VTP', label: '📦 WCB PKG (B workcell PKG VTP)', shortLabel: 'WCB PKG' },
    { value: 'B workcell workcell Repair of semiFG VTP', label: '🔧 WCB Repair SemiFG', shortLabel: 'WCB Rep Semi' },
    { value: 'UEA workcell Repair of board VTP', label: '📟 UEA Repair Board', shortLabel: 'UEA Rep Board' },
    { value: 'WH of components VTP', label: '🧱 Kho Linh Kiện Tổng (WH of components VTP)', shortLabel: 'WH Components' },
    { value: 'ASM_BOTH', label: '🏢+🏭 Tổng Kho Assembly (WCA + WCB + Fire)', shortLabel: 'Tổng Kho ASM' }
  ];

  function parseStagesFromFilter(raw) {
    if (Array.isArray(raw)) {
      return Array.from(new Set(raw.map(s => String(s || '').trim()).filter(s => s && s !== 'ALL')));
    }
    const s = String(raw || '').trim();
    if (!s || s === 'ALL') return [];
    if (s.includes(',')) {
      return Array.from(new Set(s.split(',').map(x => x.trim()).filter(x => x && x !== 'ALL')));
    }
    return [s];
  }

  function syncLegacyStageFilterFromSelected() {
    const arr = Array.isArray(PlanEvalState.selectedStages) ? PlanEvalState.selectedStages.filter(Boolean) : [];
    if (arr.length === 0) {
      PlanEvalState.stageFilter = 'ALL';
    } else if (arr.length === 1) {
      PlanEvalState.stageFilter = arr[0];
    } else {
      PlanEvalState.stageFilter = arr.join(',');
    }
  }

  function getActiveWorkcell() {
    if (window.AppStore && ['ALL', 'WCA', 'WCB'].includes(window.AppStore.factoryFilter)) {
      return window.AppStore.factoryFilter;
    }
    try {
      const saved = localStorage.getItem('AJAX_PROPLAN_FACTORY');
      if (saved && ['ALL', 'WCA', 'WCB'].includes(saved)) return saved;
    } catch (e) {}
    return 'ALL';
  }

  function loadInitialState() {
    const defaultStage = (window.WipStore && window.WipStore.stageFilter) || 'ASSEMBLY';
    const base = {
      viewMode: 'BY_MATERIAL', // 'BY_MATERIAL' | 'BY_MODEL'
      fromDate: defRange.fromDate,
      toDate: defRange.toDate,
      stageFilter: defaultStage,
      selectedStages: parseStagesFromFilter(defaultStage), // Mảng công đoạn được tích chọn đồng thời (rỗng = Tất cả Công Đoạn)
      stageDropdownOpen: false,
      stageSearchText: '',
      modelFilter: 'ALL',
      lastStepFilter: 'ALL',
      warehouseMode: 'ALL',
      selectedWarehouses: [], // Mảng tên kho 1C được tích chọn đồng thời (rỗng = dùng warehouseMode)
      whDropdownOpen: false,
      whSearchText: '',
      evalFilter: 'ALL',       // 'ALL' | 'SHORTAGE' | 'ENOUGH' | 'SURPLUS' | 'SUFFICIENT_ALL'
      categoryFilter: 'ALL',   // 'ALL' | 'SFG' | 'MATERIAL'
      sortBy: 'SHORTAGE_DESC', // 'SHORTAGE_DESC' | 'REQ_DESC' | 'SURPLUS_DESC' | 'COVERAGE_ASC' | 'CODE_ASC'
      search: '',
      expandedMatKeys: {},
      isLoading: false,
      lastLookupAt: ''
    };
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') {
          const parsedStages = Array.isArray(parsed.selectedStages)
            ? parseStagesFromFilter(parsed.selectedStages)
            : parseStagesFromFilter(parsed.stageFilter || base.stageFilter);
          return {
            ...base,
            viewMode: parsed.viewMode === 'BY_MODEL' ? 'BY_MODEL' : 'BY_MATERIAL',
            stageFilter: parsedStages.length === 0 ? 'ALL' : (parsedStages.length === 1 ? parsedStages[0] : parsedStages.join(',')),
            selectedStages: parsedStages,
            warehouseMode: parsed.warehouseMode || 'ALL',
            selectedWarehouses: Array.isArray(parsed.selectedWarehouses) ? parsed.selectedWarehouses.filter(Boolean) : [],
            evalFilter: parsed.evalFilter || 'ALL',
            categoryFilter: parsed.categoryFilter || 'ALL',
            sortBy: parsed.sortBy || 'SHORTAGE_DESC',
            fromDate: parsed.fromDate || defRange.fromDate,
            toDate: parsed.toDate || defRange.toDate,
            lastLookupAt: parsed.lastLookupAt || ''
          };
        }
      }
    } catch (e) {}
    return base;
  }

  const PlanEvalState = loadInitialState();
  window.MatPlanEvalState = PlanEvalState;

  function saveState() {
    try {
      syncLegacyStageFilterFromSelected();
      localStorage.setItem(STORAGE_KEY, JSON.stringify({
        viewMode: PlanEvalState.viewMode,
        fromDate: PlanEvalState.fromDate,
        toDate: PlanEvalState.toDate,
        stageFilter: PlanEvalState.stageFilter,
        selectedStages: Array.isArray(PlanEvalState.selectedStages) ? PlanEvalState.selectedStages : [],
        warehouseMode: PlanEvalState.warehouseMode,
        selectedWarehouses: Array.isArray(PlanEvalState.selectedWarehouses) ? PlanEvalState.selectedWarehouses : [],
        evalFilter: PlanEvalState.evalFilter,
        categoryFilter: PlanEvalState.categoryFilter,
        sortBy: PlanEvalState.sortBy,
        lastLookupAt: PlanEvalState.lastLookupAt
      }));
    } catch (e) {}
  }

  function isStageMatchingWarehouse(whName, stages) {
    const w = String(whName || '').trim();
    if (!w) return false;
    if (/defect|disposal|shortage|surplus|rtv|lost|blocking|clarification|transit|samples/i.test(w)) {
      return false;
    }
    const list = Array.isArray(stages) && stages.length > 0 ? stages : [];
    for (let i = 0; i < list.length; i++) {
      const up = String(list[i] || '').toUpperCase();
      if (up === 'ALL') return true;
      if (up.includes('ASSEMBLY') && /assembly/i.test(w)) return true;
      if (up.includes('HARD TEST') && /hard\s*test/i.test(w)) return true;
      if (up.includes('LONG TEST') && /long\s*test/i.test(w)) return true;
      if (up.includes('SMD') && /\bsmt\b|\bsmd\b/i.test(w)) return true;
      if (up.includes('DIP') && /\btht\b|\bdip\b/i.test(w)) return true;
      if (up.includes('PKG') && /\bpkg\b|pack/i.test(w)) return true;
      if ((up.includes('OPTICS') || up.includes('FOCUS')) && /optics|focus|assembly|hard\s*test/i.test(w)) return true;
    }
    return false;
  }

  /**
   * Tra cứu tồn kho 1C chính xác cho 1 mã NVL (khớp 100% logic WIP Control & Quản lý NVL)
   */
  function lookupMaterial1CStock(materialCode, nomenclature, warehouseMode, relatedStages) {
    const invMap = window.INVENTORY_1C_MASTER_DATA || {};
    let rec = null;

    if (materialCode) {
      const rawStr = String(materialCode).trim();
      const cleanStr = normalize1CCode(rawStr);
      const pad9 = pad1CCode9(rawStr);
      rec = invMap[rawStr] || (cleanStr && invMap[cleanStr]) || (pad9 && invMap[pad9]) || null;
    }

    if (!rec && nomenclature) {
      const nom = String(nomenclature).trim();
      if (invMap[nom]) {
        rec = invMap[nom];
      } else {
        const nomLow = nom.toLowerCase();
        const keys = Object.keys(invMap);
        for (let i = 0; i < keys.length; i++) {
          const r = invMap[keys[i]];
          const rNom = (r && (r.nomen || r.nomenclature)) ? String(r.nomen || r.nomenclature).trim().toLowerCase() : '';
          if (keys[i].trim().toLowerCase() === nomLow || (rNom && rNom === nomLow)) {
            rec = r;
            break;
          }
        }
      }
    }

    if (!rec) {
      return {
        foundIn1C: false,
        availQty: 0,
        total1C: 0,
        stageStock: 0,
        whTotalA: 0,
        whTotalB: 0,
        whAsmA: 0,
        whAsmB: 0,
        whComponents: 0,
        warehousesList: []
      };
    }

    const whs = rec.warehouses || {};
    let whAsmA = 0, whHardTestA = 0, whPkgA = 0, whLongTestA = 0, whTotalA = 0;
    let whAsmB = 0, whHardTestB = 0, whPkgB = 0, whRepairSemiB = 0, whTotalB = 0;
    let whFireAsm = 0, whRepairBoard = 0, whComponents = 0, stageStock = 0;
    let usable1C = 0, nonUsable1C = 0;
    const warehousesList = [];

    Object.entries(whs).forEach(([wn, wq]) => {
      const q = round4(wq);
      if (q === 0) return;
      const wl = String(wn || '').toLowerCase();
      const isNonUsable = /defect|disposal|shortage|surplus|rtv|lost|blocking|clarification|samples/i.test(wn);
      if (isNonUsable) {
        if (q > 0) nonUsable1C = round4(nonUsable1C + q);
      } else if (q > 0) {
        usable1C = round4(usable1C + q);
      }
      const isStageWh = isStageMatchingWarehouse(wn, relatedStages);
      if (isStageWh && q > 0) stageStock = round4(stageStock + q);

      if (wl.startsWith('a workcell')) {
        whTotalA = round4(whTotalA + q);
        if (wl.includes('assembly')) whAsmA = round4(whAsmA + q);
        else if (wl.includes('hard test')) whHardTestA = round4(whHardTestA + q);
        else if (wl.includes('pkg')) whPkgA = round4(whPkgA + q);
        else if (wl.includes('long test')) whLongTestA = round4(whLongTestA + q);
      } else if (wl.startsWith('b workcell')) {
        whTotalB = round4(whTotalB + q);
        if (wl.includes('assembly')) whAsmB = round4(whAsmB + q);
        else if (wl.includes('hard test')) whHardTestB = round4(whHardTestB + q);
        else if (wl.includes('pkg')) whPkgB = round4(whPkgB + q);
        else if (wl.includes('repair') && wl.includes('semi')) whRepairSemiB = round4(whRepairSemiB + q);
      } else if (wl.includes('fire workcell') && wl.includes('assembly')) {
        whFireAsm = round4(whFireAsm + q);
      } else if (wl.includes('repair of board')) {
        whRepairBoard = round4(whRepairBoard + q);
      } else if (wl === 'wh of components vtp') {
        whComponents = round4(whComponents + q);
      }

      warehousesList.push({ name: wn, qty: q, isStageWh });
    });

    warehousesList.sort((a, b) => {
      if (a.isStageWh !== b.isStageWh) return a.isStageWh ? -1 : 1;
      return b.qty - a.qty;
    });

    const total1C = typeof rec.total === 'number'
      ? round4(rec.total)
      : round4(warehousesList.reduce((acc, x) => acc + x.qty, 0));

    let availQty = total1C;
    const customList = Array.isArray(PlanEvalState.selectedWarehouses) ? PlanEvalState.selectedWarehouses : [];
    const mode = warehouseMode || 'ALL';
    if (customList.length > 0) {
      let customSum = 0;
      for (let i = 0; i < customList.length; i++) {
        const wName = customList[i];
        if (whs[wName] !== undefined) {
          customSum = round4(customSum + (Number(whs[wName]) || 0));
        }
      }
      availQty = customSum;
    } else if (mode === 'ALL') {
      availQty = total1C;
    } else if (mode === 'USABLE_ALL') {
      availQty = usable1C;
    } else if (mode === 'STAGE_ONLY') {
      availQty = stageStock;
    } else if (mode === 'WCA_ALL') {
      availQty = whTotalA;
    } else if (mode === 'WCB_ALL') {
      availQty = whTotalB;
    } else if (mode === 'ASM_BOTH') {
      availQty = round4(whAsmA + whAsmB + whFireAsm + (Number(whs['WH ASSEMBLY_VTP']) || 0));
    } else if (mode === 'A workcell ASSEMBLY VTP') {
      availQty = whAsmA;
    } else if (mode === 'A workcell Hard Test VTP') {
      availQty = whHardTestA;
    } else if (mode === 'A workcell PKG VTP') {
      availQty = whPkgA;
    } else if (mode === 'A workcell Long Test VTP') {
      availQty = whLongTestA;
    } else if (mode === 'B workcell ASSEMBLY VTP') {
      availQty = whAsmB;
    } else if (mode === 'B workcell Hard Test VTP') {
      availQty = whHardTestB;
    } else if (mode === 'B workcell PKG VTP') {
      availQty = whPkgB;
    } else if (mode === 'B workcell workcell Repair of semiFG VTP') {
      availQty = whRepairSemiB;
    } else if (mode === 'UEA workcell Repair of board VTP') {
      availQty = whRepairBoard;
    } else if (mode === 'WH of components VTP') {
      availQty = whComponents;
    } else if (whs[mode] !== undefined) {
      availQty = round4(whs[mode]);
    }

    // Không lấy tồn âm làm số lượng có sẵn để sản xuất
    const effectiveAvail = availQty > 0 ? availQty : 0;

    return {
      foundIn1C: true,
      availQty: effectiveAvail,
      rawAvailQty: availQty,
      total1C,
      usable1C,
      nonUsable1C,
      stageStock,
      whTotalA,
      whTotalB,
      whAsmA,
      whAsmB,
      whComponents,
      warehousesList
    };
  }

  function classifyEvalStatus(availQty, reqQty) {
    const diff = round4(availQty - reqQty);
    if (reqQty <= 0) {
      return {
        status: 'NO_DEMAND',
        diffQty: diff,
        shortageQty: 0,
        surplusQty: availQty > 0 ? availQty : 0,
        coveragePct: 100
      };
    }
    const pct = Math.min(999, Math.max(0, (availQty / reqQty) * 100));
    if (diff < -1e-6) {
      return {
        status: 'SHORTAGE', // THIẾU
        diffQty: diff,
        shortageQty: round4(Math.abs(diff)),
        surplusQty: 0,
        coveragePct: pct
      };
    }
    if (Math.abs(diff) <= 1e-6) {
      return {
        status: 'ENOUGH', // VỪA ĐỦ 100%
        diffQty: 0,
        shortageQty: 0,
        surplusQty: 0,
        coveragePct: 100
      };
    }
    return {
      status: 'SURPLUS', // ĐỦ & THỪA
      diffQty: diff,
      shortageQty: 0,
      surplusQty: diff,
      coveragePct: 100
    };
  }

  function renderEvalStatusBadgeHtml(statusObj) {
    if (statusObj.status === 'SHORTAGE') {
      return `
        <div style="display: inline-flex; flex-direction: column; align-items: flex-end; gap: 0.12rem;">
          <span style="display: inline-flex; align-items: center; gap: 0.28rem; padding: 0.22rem 0.55rem; border-radius: 6px; font-size: 0.74rem; font-weight: 800; background: rgba(239, 68, 68, 0.18); color: #fca5a5; border: 1px solid rgba(239, 68, 68, 0.5); white-space: nowrap;">
            🔴 THIẾU -${formatNum(statusObj.shortageQty)}
          </span>
          <span style="font-size: 0.67rem; color: #f87171; font-weight: 700;">
            Đáp ứng ${statusObj.coveragePct.toFixed(1)}%
          </span>
        </div>
      `;
    }
    if (statusObj.status === 'ENOUGH') {
      return `
        <span style="display: inline-flex; align-items: center; gap: 0.28rem; padding: 0.24rem 0.58rem; border-radius: 6px; font-size: 0.74rem; font-weight: 800; background: rgba(16, 185, 129, 0.2); color: #6ee7b7; border: 1px solid rgba(16, 185, 129, 0.5); white-space: nowrap;">
          🟢 VỪA ĐỦ (100%)
        </span>
      `;
    }
    if (statusObj.status === 'SURPLUS') {
      return `
        <div style="display: inline-flex; flex-direction: column; align-items: flex-end; gap: 0.12rem;">
          <span style="display: inline-flex; align-items: center; gap: 0.28rem; padding: 0.22rem 0.55rem; border-radius: 6px; font-size: 0.74rem; font-weight: 800; background: rgba(56, 189, 248, 0.16); color: #7dd3fc; border: 1px solid rgba(56, 189, 248, 0.45); white-space: nowrap;">
            🟢 ĐỦ SX • THỪA +${formatNum(statusObj.surplusQty)}
          </span>
          <span style="font-size: 0.67rem; color: #34d399; font-weight: 700;">
            Đạt 100% KH • Dư trả/lưu kho
          </span>
        </div>
      `;
    }
    return `<span style="font-size: 0.72rem; color: #94a3b8;">Đã đạt KH</span>`;
  }

  /**
   * Tổng hợp dữ liệu Đánh Giá Kế Hoạch Sản Xuất từ WIP Control + BOM + Inventory 1C
   */
  function computePlanEvaluation() {
    if (!window.AppStore || typeof window.AppStore.getWipControlData !== 'function') {
      return null;
    }

    const fromIso = toIsoDate(PlanEvalState.fromDate);
    const toIso = toIsoDate(PlanEvalState.toDate);

    // Lấy toàn bộ Model của các công đoạn / bộ lọc hiện tại (giống hệt WIP Control, hỗ trợ nhiều Công đoạn)
    const activeStages = Array.isArray(PlanEvalState.selectedStages) ? PlanEvalState.selectedStages.filter(Boolean) : [];
    const wipAll = window.AppStore.getWipControlData({
      stageFilter: activeStages.length > 0 ? activeStages : 'ALL',
      modelFilter: PlanEvalState.modelFilter || 'ALL',
      lastStepFilter: PlanEvalState.lastStepFilter || 'ALL',
      statusFilter: 'ALL',
      gapFilter: 'HAS_GAP', // Khớp mặc định WIP Control (⚡ Chỉ Mã Có GAP ≠ 0)
      sortBy: 'GAP_ASC',
      search: '',
      fromDate: fromIso,
      toDate: toIso,
      date: toIso,
      pageIndex: 0,
      pageSize: 999999
    });

    const allWipItems = Array.isArray(wipAll.items) ? wipAll.items : [];
    // Các Model có GAP < 0 (Thực Tế < Kế Hoạch) => Cần sản xuất bù số lượng thiếu hụt |GAP|
    const deficitModels = allWipItems.filter(it => Number(it.gapQty) < 0);
    const modelsWithoutBom = [];

    // Bước 1: Cộng dồn tổng nhu cầu từng mã NVL trên toàn bộ các Model có GAP < 0
    const matMap = new Map();

    deficitModels.forEach(it => {
      const needProdQty = round4(Math.abs(Number(it.gapQty) || 0));
      if (needProdQty <= 0) return;

      const bomMats = Array.isArray(it.bomMaterials) ? it.bomMaterials : [];
      if (bomMats.length === 0) {
        modelsWithoutBom.push(it);
        return;
      }

      bomMats.forEach(mat => {
        if (!mat) return;
        const rawCode = String(mat.materialCode || mat.code || '').trim();
        const normCode = normalize1CCode(rawCode);
        const code9 = pad1CCode9(rawCode);
        const cleanNomen = String(mat.nomenclature || mat.specSub || mat.spec || '').trim();
        const matKey = normCode ? `CODE:${normCode}` : `NAME:${cleanNomen.toLowerCase()}`;
        if (!normCode && !cleanNomen) return;

        const qtyPerUnit = round4(
          mat.quantity !== undefined && mat.quantity !== null
            ? mat.quantity
            : (mat.qty !== undefined && mat.qty !== null ? mat.qty : 1)
        );
        if (qtyPerUnit <= 0) return;

        const reqForModel = round4(needProdQty * qtyPerUnit);
        const isSfg = cleanNomen.toLowerCase().startsWith('ajax') || String(mat.category || '').toUpperCase() === 'SFG';

        let entry = matMap.get(matKey);
        if (!entry) {
          entry = {
            matKey,
            rawCode,
            normCode,
            code9: code9 || rawCode || '—',
            nomenclature: cleanNomen || '(Chưa có tên NVL)',
            isSfg,
            category: isSfg ? 'SFG' : 'Material',
            totalReqQty: 0,
            stagesSet: new Set(),
            modelUsages: []
          };
          matMap.set(matKey, entry);
        } else {
          if (!entry.nomenclature && cleanNomen) entry.nomenclature = cleanNomen;
          if (isSfg) {
            entry.isSfg = true;
            entry.category = 'SFG';
          }
        }

        entry.totalReqQty = round4(entry.totalReqQty + reqForModel);
        if (it.stage) entry.stagesSet.add(it.stage);
        entry.modelUsages.push({
          stage: it.stage,
          groupModel: it.model || '—',
          productName1C: it.productName1C || '',
          specCode: it.specCode || '',
          lastStep: it.lastStep || '—',
          planQty: it.planQty || 0,
          factQty: it.factQty || 0,
          gapQty: it.gapQty || 0,
          needProdQty,
          qtyPerUnit,
          reqForModel
        });
      });
    });

    // Bước 2: Đối chiếu Tồn hệ thống 1C (SL Có) cho từng mã NVL
    const allMaterials = [];
    matMap.forEach(entry => {
      const relatedStages = activeStages.length > 0
        ? activeStages
        : Array.from(entry.stagesSet);
      const stockInfo = lookupMaterial1CStock(
        entry.code9 !== '—' ? entry.code9 : entry.rawCode,
        entry.nomenclature,
        PlanEvalState.warehouseMode,
        relatedStages
      );
      const evalInfo = classifyEvalStatus(stockInfo.availQty, entry.totalReqQty);

      entry.stockInfo = stockInfo;
      entry.availQty = stockInfo.availQty;
      entry.evalInfo = evalInfo;
      entry.stages = Array.from(entry.stagesSet);
      entry.modelUsages.sort((a, b) => b.reqForModel - a.reqForModel);
      allMaterials.push(entry);
    });

    // Bước 3: Đánh giá ngược lên từng Model (Model nào đủ 100% linh kiện, Model nào bị thiếu NVL)
    const evaluatedModels = deficitModels.map(it => {
      const needProdQty = round4(Math.abs(Number(it.gapQty) || 0));
      const bomMats = Array.isArray(it.bomMaterials) ? it.bomMaterials : [];
      let shortageMatCount = 0;
      let bottleneckMat = null;
      let maxBuildableByOwnReq = needProdQty;

      const matRows = bomMats.map(mat => {
        const rawCode = String(mat.materialCode || mat.code || '').trim();
        const normCode = normalize1CCode(rawCode);
        const cleanNomen = String(mat.nomenclature || mat.specSub || mat.spec || '').trim();
        const matKey = normCode ? `CODE:${normCode}` : `NAME:${cleanNomen.toLowerCase()}`;
        const qtyPerUnit = round4(
          mat.quantity !== undefined && mat.quantity !== null
            ? mat.quantity
            : (mat.qty !== undefined && mat.qty !== null ? mat.qty : 1)
        );
        const reqForModel = round4(needProdQty * qtyPerUnit);
        const aggEntry = matMap.get(matKey);
        const availQty = aggEntry ? aggEntry.availQty : 0;
        const totalReqQty = aggEntry ? aggEntry.totalReqQty : reqForModel;
        const sharedModelsCount = aggEntry ? aggEntry.modelUsages.length : 1;

        // Đánh giá theo tổng nhu cầu toàn kế hoạch (tránh ảo tưởng đủ khi nhiều Model dùng chung 1 mã pin/vỏ)
        const globalEval = aggEntry ? aggEntry.evalInfo : classifyEvalStatus(availQty, totalReqQty);
        const possibleSetsAlone = qtyPerUnit > 0 ? Math.floor((availQty + 1e-6) / qtyPerUnit) : needProdQty;

        if (globalEval.status === 'SHORTAGE') {
          shortageMatCount++;
          if (possibleSetsAlone < maxBuildableByOwnReq) {
            maxBuildableByOwnReq = possibleSetsAlone;
          }
          if (!bottleneckMat || globalEval.coveragePct < bottleneckMat.coveragePct) {
            bottleneckMat = {
              code9: aggEntry ? aggEntry.code9 : pad1CCode9(rawCode),
              nomenclature: cleanNomen,
              shortageQty: globalEval.shortageQty,
              coveragePct: globalEval.coveragePct
            };
          }
        }

        return {
          code9: aggEntry ? aggEntry.code9 : (pad1CCode9(rawCode) || rawCode || '—'),
          normCode,
          nomenclature: cleanNomen,
          isSfg: aggEntry ? aggEntry.isSfg : cleanNomen.toLowerCase().startsWith('ajax'),
          qtyPerUnit,
          reqForModel,
          totalReqQty,
          sharedModelsCount,
          availQty,
          stockInfo: aggEntry ? aggEntry.stockInfo : null,
          globalEval
        };
      });

      const hasBom = bomMats.length > 0;
      const isModelReady = hasBom && shortageMatCount === 0;

      return {
        ...it,
        needProdQty,
        hasBom,
        isModelReady,
        shortageMatCount,
        totalBomCount: matRows.length,
        maxBuildableByOwnReq: Math.max(0, Math.min(needProdQty, maxBuildableByOwnReq)),
        bottleneckMat,
        matRows
      };
    });

    // Bước 4: Áp dụng bộ lọc hiển thị (Search, Category, EvalStatus, Sort)
    const q = String(PlanEvalState.search || '').trim().toLowerCase();

    const filteredMaterials = allMaterials.filter(m => {
      if (PlanEvalState.categoryFilter === 'SFG' && !m.isSfg) return false;
      if (PlanEvalState.categoryFilter === 'MATERIAL' && m.isSfg) return false;

      const st = m.evalInfo.status;
      if (PlanEvalState.evalFilter === 'SHORTAGE' && st !== 'SHORTAGE') return false;
      if (PlanEvalState.evalFilter === 'ENOUGH' && st !== 'ENOUGH') return false;
      if (PlanEvalState.evalFilter === 'SURPLUS' && st !== 'SURPLUS') return false;
      if (PlanEvalState.evalFilter === 'SUFFICIENT_ALL' && st !== 'ENOUGH' && st !== 'SURPLUS') return false;

      if (q) {
        const usageText = m.modelUsages.map(u => `${u.groupModel} ${u.productName1C} ${u.specCode}`).join(' ');
        const hay = `${m.code9} ${m.normCode} ${m.nomenclature} ${m.category} ${usageText}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    filteredMaterials.sort((a, b) => {
      const sort = PlanEvalState.sortBy || 'SHORTAGE_DESC';
      if (sort === 'SHORTAGE_DESC') {
        if ((a.evalInfo.status === 'SHORTAGE') !== (b.evalInfo.status === 'SHORTAGE')) {
          return a.evalInfo.status === 'SHORTAGE' ? -1 : 1;
        }
        if (b.evalInfo.shortageQty !== a.evalInfo.shortageQty) {
          return b.evalInfo.shortageQty - a.evalInfo.shortageQty;
        }
        return b.totalReqQty - a.totalReqQty;
      }
      if (sort === 'REQ_DESC') {
        return b.totalReqQty - a.totalReqQty;
      }
      if (sort === 'SURPLUS_DESC') {
        return b.evalInfo.diffQty - a.evalInfo.diffQty;
      }
      if (sort === 'COVERAGE_ASC') {
        return a.evalInfo.coveragePct - b.evalInfo.coveragePct;
      }
      if (sort === 'CODE_ASC') {
        return String(a.code9).localeCompare(String(b.code9));
      }
      return 0;
    });

    const filteredModels = evaluatedModels.filter(it => {
      if (PlanEvalState.evalFilter === 'SHORTAGE' && it.isModelReady) return false;
      if ((PlanEvalState.evalFilter === 'SUFFICIENT_ALL' || PlanEvalState.evalFilter === 'SURPLUS' || PlanEvalState.evalFilter === 'ENOUGH') && !it.isModelReady) {
        return false;
      }
      if (q) {
        const matText = it.matRows.map(r => `${r.code9} ${r.nomenclature}`).join(' ');
        const hay = `${it.stage} ${it.model} ${it.productName1C} ${it.specCode} ${it.lastStep} ${matText}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    // Thống kê KPI tổng hợp
    const shortageMats = allMaterials.filter(m => m.evalInfo.status === 'SHORTAGE');
    const enoughMats = allMaterials.filter(m => m.evalInfo.status === 'ENOUGH');
    const surplusMats = allMaterials.filter(m => m.evalInfo.status === 'SURPLUS');
    const totalShortagePcs = round4(shortageMats.reduce((s, m) => s + m.evalInfo.shortageQty, 0));
    const totalNeedProdModelsPcs = round4(deficitModels.reduce((s, it) => s + Math.abs(Number(it.gapQty) || 0), 0));
    const readyModelsCount = evaluatedModels.filter(it => it.isModelReady).length;
    const blockedModelsCount = evaluatedModels.filter(it => it.hasBom && !it.isModelReady).length;

    return {
      fromIso,
      toIso,
      dateRangeText: wipAll.dateRangeText || `${toVnDate(fromIso)} → ${toVnDate(toIso)}`,
      activeDatesCount: Array.isArray(wipAll.activeDates) ? wipAll.activeDates.length : 0,
      wipStats: wipAll.stats || { totalPlan: 0, totalFact: 0, totalGap: 0, totalItems: 0 },
      totalWipItems: allWipItems.length,
      deficitModelsCount: deficitModels.length,
      modelsWithoutBomCount: modelsWithoutBom.length,
      totalNeedProdModelsPcs,
      totalUniqueMats: allMaterials.length,
      shortageMatsCount: shortageMats.length,
      enoughMatsCount: enoughMats.length,
      surplusMatsCount: surplusMats.length,
      sufficientTotalCount: enoughMats.length + surplusMats.length,
      totalShortagePcs,
      readyModelsCount,
      blockedModelsCount,
      allMaterials,
      filteredMaterials,
      evaluatedModels,
      filteredModels
    };
  }

  function getDistinctFilterOptions() {
    const stages = (window.AppStore && typeof window.AppStore.getWipDistinctStages === 'function')
      ? window.AppStore.getWipDistinctStages()
      : ['ASSEMBLY', 'HARD TEST', 'PKG', 'COM PKG', 'LONG TEST', 'DIP', 'SMD', 'OPTICS ASM'];

    const items = (window.AppStore && window.AppStore.dataMass && Array.isArray(window.AppStore.dataMass.items))
      ? window.AppStore.dataMass.items
      : [];

    const modelSet = new Set();
    const lastStepSet = new Set();
    const selectedStages = Array.isArray(PlanEvalState.selectedStages) ? PlanEvalState.selectedStages.filter(Boolean) : [];
    const stageSet = selectedStages.length > 0 ? new Set(selectedStages) : null;

    items.forEach(it => {
      if (!it) return;
      if (stageSet && !stageSet.has(it.stage)) return;
      if (it.model) modelSet.add(it.model);
      if (it.lastStep && String(it.lastStep).trim()) lastStepSet.add(String(it.lastStep).trim());
    });

    return {
      stages,
      models: Array.from(modelSet).sort((a, b) => a.localeCompare(b)),
      lastSteps: Array.from(lastStepSet).sort((a, b) => a.localeCompare(b))
    };
  }

  function renderByMaterialTableHtml(evalData, whMeta) {
    const list = evalData.filteredMaterials;
    if (list.length === 0) {
      return `
        <div style="padding: 2.2rem 1.2rem; text-align: center; color: #94a3b8; background: rgba(15, 23, 42, 0.75); border: 1px dashed rgba(100, 116, 139, 0.45); border-radius: 12px;">
          <div style="font-size: 1.8rem; margin-bottom: 0.4rem;">📭</div>
          <div style="font-size: 0.92rem; font-weight: 800; color: #e2e8f0; margin-bottom: 0.25rem;">
            Không có mã Nguyên Vật Liệu nào khớp bộ lọc hiện tại
          </div>
          <div style="font-size: 0.8rem; color: #94a3b8;">
            ${evalData.deficitModelsCount === 0
              ? 'Toàn bộ Model trong khoảng ngày này đã đạt hoặc vượt kế hoạch (không có chênh lệch âm cần sản xuất thêm).'
              : 'Thử đổi bộ lọc Trạng thái Đánh giá / Loại linh kiện hoặc xóa từ khóa tìm kiếm.'}
          </div>
        </div>
      `;
    }

    const rowsHtml = list.map((m, idx) => {
      const isExpanded = Boolean(PlanEvalState.expandedMatKeys[m.matKey]);
      const ev = m.evalInfo;
      const st = m.stockInfo;
      const diffColor = ev.status === 'SHORTAGE' ? '#f87171' : (ev.status === 'SURPLUS' ? '#38bdf8' : '#34d399');
      const diffSign = ev.diffQty > 0 ? '+' : '';
      const rowBg = ev.status === 'SHORTAGE'
        ? 'rgba(127, 29, 29, 0.14)'
        : (m.isSfg ? 'rgba(250, 204, 21, 0.07)' : 'transparent');

      const topWhPreview = (st.warehousesList || []).slice(0, 3).map(w => {
        const badgeStyle = w.isStageWh
          ? 'background: rgba(245, 158, 11, 0.18); color: #fde047; border: 1px solid rgba(245, 158, 11, 0.45);'
          : 'background: rgba(30, 41, 59, 0.85); color: #cbd5e1; border: 1px solid rgba(71, 85, 105, 0.5);';
        return `<span style="display: inline-block; font-size: 0.67rem; padding: 0.1rem 0.38rem; border-radius: 4px; margin: 1px 2px; ${badgeStyle}">${escapeHtml(w.name)}: <strong>${formatNum(w.qty)}</strong></span>`;
      }).join('');
      const moreWhCount = Math.max(0, (st.warehousesList || []).length - 3);

      const safeKeyAttr = encodeURIComponent(m.matKey);
      const jumpCode = m.code9 !== '—' ? m.code9 : m.rawCode;

      const detailRowHtml = isExpanded ? `
        <tr style="background: rgba(2, 6, 23, 0.78);">
          <td colspan="9" style="padding: 0.75rem 1rem; border-bottom: 2px solid rgba(56, 189, 248, 0.35);">
            <div style="display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: 0.5rem; margin-bottom: 0.55rem;">
              <div style="font-size: 0.78rem; font-weight: 800; color: #38bdf8;">
                📋 Chi tiết ${m.modelUsages.length} Model cần sử dụng mã <span class="font-mono" style="color: #fde047;">${escapeHtml(m.code9)}</span> (${escapeHtml(m.nomenclature)}):
              </div>
              ${st.warehousesList && st.warehousesList.length > 0 ? `
                <div style="font-size: 0.72rem; color: #94a3b8;">
                  🏭 Phân bổ kho 1C (${st.warehousesList.length} kho • Tổng 1C: <strong style="color:#34d399;">${formatNum(st.total1C)}</strong>):
                  ${st.warehousesList.map(w => `<span style="display:inline-block; padding: 0.1rem 0.4rem; margin-left: 4px; border-radius: 4px; background: rgba(30,41,59,0.9); border: 1px solid ${w.isStageWh ? '#f59e0b' : 'rgba(100,116,139,0.4)'}; color: ${w.isStageWh ? '#fde047' : '#e2e8f0'};">${w.isStageWh ? '⭐ ' : ''}${escapeHtml(w.name)}: <b>${formatNum(w.qty)}</b></span>`).join('')}
                </div>
              ` : `<div style="font-size: 0.72rem; color: #f87171;">⚠️ Mã này hiện chưa có tồn trên Sheet Inventory 1C (Tồn = 0)</div>`}
            </div>
            <div style="overflow-x: auto; border: 1px solid rgba(51, 65, 85, 0.7); border-radius: 8px;">
              <table style="width: 100%; border-collapse: collapse; font-size: 0.76rem;">
                <thead>
                  <tr style="background: rgba(30, 41, 59, 0.95); color: #94a3b8;">
                    <th style="padding: 0.42rem 0.55rem; text-align: left;">Công Đoạn</th>
                    <th style="padding: 0.42rem 0.55rem; text-align: left;">Group Model</th>
                    <th style="padding: 0.42rem 0.55rem; text-align: left;">Model (Mã 1C)</th>
                    <th style="padding: 0.42rem 0.55rem; text-align: left;">Last Step</th>
                    <th style="padding: 0.42rem 0.55rem; text-align: right; color: #60a5fa;">Kế Hoạch</th>
                    <th style="padding: 0.42rem 0.55rem; text-align: right; color: #34d399;">Thực Tế</th>
                    <th style="padding: 0.42rem 0.55rem; text-align: right; color: #f87171;">Chênh Lệch (Cần SX)</th>
                    <th style="padding: 0.42rem 0.55rem; text-align: right; color: #fbbf24;">Quantity (ĐM)</th>
                    <th style="padding: 0.42rem 0.55rem; text-align: right; color: #fde047;">SL NVL Cần</th>
                  </tr>
                </thead>
                <tbody>
                  ${m.modelUsages.map(u => `
                    <tr style="border-top: 1px solid rgba(51, 65, 85, 0.45);">
                      <td style="padding: 0.4rem 0.55rem; font-weight: 700; color: #c084fc; white-space: nowrap;">${escapeHtml(u.stage)}</td>
                      <td style="padding: 0.4rem 0.55rem; font-weight: 700; color: #38bdf8; white-space: nowrap;">${escapeHtml(u.groupModel)}</td>
                      <td style="padding: 0.4rem 0.55rem; color: #f8fafc;">${escapeHtml(u.productName1C)} <span class="font-mono" style="color:#64748b; font-size:0.7rem;">(${escapeHtml(u.specCode)})</span></td>
                      <td style="padding: 0.4rem 0.55rem; color: #fbbf24; font-size: 0.72rem; white-space: nowrap;">${escapeHtml(u.lastStep)}</td>
                      <td class="font-mono" style="padding: 0.4rem 0.55rem; text-align: right; color: #60a5fa; font-weight: 700;">${formatNum(u.planQty)}</td>
                      <td class="font-mono" style="padding: 0.4rem 0.55rem; text-align: right; color: #e2e8f0; font-weight: 700;">${formatNum(u.factQty)}</td>
                      <td class="font-mono" style="padding: 0.4rem 0.55rem; text-align: right; color: #f87171; font-weight: 800;">${formatNum(u.gapQty)} (Cần ${formatNum(u.needProdQty)})</td>
                      <td class="font-mono" style="padding: 0.4rem 0.55rem; text-align: right; color: #fbbf24; font-weight: 700;">${formatNum(u.qtyPerUnit)}</td>
                      <td class="font-mono" style="padding: 0.4rem 0.55rem; text-align: right; color: #fde047; font-weight: 900;">${formatNum(u.reqForModel)}</td>
                    </tr>
                  `).join('')}
                </tbody>
              </table>
            </div>
          </td>
        </tr>
      ` : '';

      return `
        <tr style="background: ${rowBg}; border-bottom: 1px solid rgba(51, 65, 85, 0.55); transition: background 0.15s;">
          <td style="padding: 0.55rem 0.5rem; text-align: center; color: #94a3b8; font-weight: 700; font-size: 0.78rem;">${idx + 1}</td>
          <td style="padding: 0.55rem 0.6rem; white-space: nowrap;">
            <div style="display: flex; align-items: center; gap: 0.35rem;">
              <span onclick="window.jumpFromPlanEvalToLookup('${escapeHtml(jumpCode)}')" title="Bấm để mở chi tiết mã ${escapeHtml(m.code9)} ở Phần 1 (Tra cứu NVL)" class="font-mono" style="cursor: pointer; font-weight: 800; font-size: 0.8rem; padding: 0.18rem 0.48rem; border-radius: 5px; ${m.isSfg ? 'background: #facc15; color: #0f172a;' : 'background: rgba(59, 130, 246, 0.18); color: #60a5fa; border: 1px solid rgba(59, 130, 246, 0.35);'}">
                ${escapeHtml(m.code9)}
              </span>
              <button type="button" onclick="window.copyMaterialText('${escapeHtml(m.code9)}', 'Mã 1C ${escapeHtml(m.code9)}')" title="Copy mã 1C" style="background: transparent; border: none; color: #94a3b8; cursor: pointer; font-size: 0.72rem; padding: 2px;">📋</button>
            </div>
          </td>
          <td style="padding: 0.55rem 0.65rem; min-width: 230px;">
            <div style="font-size: 0.81rem; font-weight: 700; color: ${m.isSfg ? '#fde047' : '#f1f5f9'}; line-height: 1.35;">
              ${escapeHtml(m.nomenclature)}
            </div>
            ${topWhPreview ? `<div style="margin-top: 0.22rem;">${topWhPreview}${moreWhCount > 0 ? `<span style="font-size: 0.66rem; color: #94a3b8;"> +${moreWhCount} kho</span>` : ''}</div>` : ''}
          </td>
          <td style="padding: 0.55rem 0.5rem; text-align: center; white-space: nowrap;">
            ${m.isSfg
              ? `<span style="padding: 0.16rem 0.48rem; border-radius: 5px; font-size: 0.7rem; font-weight: 900; background: #facc15; color: #0f172a;">SFG</span>`
              : `<span style="padding: 0.15rem 0.45rem; border-radius: 5px; font-size: 0.7rem; font-weight: 700; background: rgba(148, 163, 184, 0.16); color: #cbd5e1; border: 1px solid rgba(148, 163, 184, 0.3);">Material</span>`}
          </td>
          <td style="padding: 0.55rem 0.55rem; text-align: center; white-space: nowrap;">
            <button type="button" onclick="window.toggleMatPlanEvalExpand(decodeURIComponent('${safeKeyAttr}'))" style="padding: 0.24rem 0.55rem; border-radius: 6px; font-size: 0.74rem; font-weight: 800; cursor: pointer; background: ${isExpanded ? 'rgba(56, 189, 248, 0.25)' : 'rgba(30, 41, 59, 0.9)'}; color: #38bdf8; border: 1px solid rgba(56, 189, 248, 0.4);">
              ${isExpanded ? '▲' : '▼'} ${m.modelUsages.length} Model
            </button>
          </td>
          <td class="font-mono" style="padding: 0.55rem 0.65rem; text-align: right; font-size: 0.86rem; font-weight: 900; color: #fbbf24; background: rgba(245, 158, 11, 0.06); white-space: nowrap;">
            ${formatNum(m.totalReqQty)}
          </td>
          <td class="font-mono" style="padding: 0.55rem 0.65rem; text-align: right; font-size: 0.86rem; font-weight: 900; color: ${m.availQty > 0 ? '#34d399' : '#94a3b8'}; background: rgba(16, 185, 129, 0.06); white-space: nowrap;" title="Tổng toàn bộ kho 1C: ${formatNum(st.total1C)} | Tồn khả dụng SX: ${formatNum(st.usable1C || 0)} | Kho công đoạn: ${formatNum(st.stageStock)}">
            <div>${formatNum(m.availQty)}</div>
            ${PlanEvalState.warehouseMode === 'ALL' && st.nonUsable1C > 0 ? `<div style="font-size: 0.65rem; color: #fbbf24; font-weight: 600;" title="Có ${formatNum(st.nonUsable1C)} nằm ở kho lỗi/hủy/mẫu/lost">Khả dụng: ${formatNum(st.usable1C)}</div>` : ''}
            ${PlanEvalState.warehouseMode !== 'ALL' && st.total1C !== m.availQty ? `<div style="font-size: 0.66rem; color: #94a3b8; font-weight: 600;">Tổng 1C: ${formatNum(st.total1C)}</div>` : ''}
          </td>
          <td class="font-mono" style="padding: 0.55rem 0.65rem; text-align: right; font-size: 0.86rem; font-weight: 900; color: ${diffColor}; white-space: nowrap;">
            ${diffSign}${formatNum(ev.diffQty)}
          </td>
          <td style="padding: 0.55rem 0.65rem; text-align: right; white-space: nowrap;">
            ${renderEvalStatusBadgeHtml(ev)}
          </td>
        </tr>
        ${detailRowHtml}
      `;
    }).join('');

    return `
      <div style="background: rgba(15, 23, 42, 0.92); border: 1px solid rgba(71, 85, 105, 0.65); border-radius: 12px; overflow: hidden;">
        <div style="overflow-x: auto; max-height: 700px; overflow-y: auto;">
          <table style="width: 100%; border-collapse: collapse; font-size: 0.8rem;">
            <thead>
              <tr style="background: #0f172a; position: sticky; top: 0; z-index: 15; border-bottom: 2px solid rgba(56, 189, 248, 0.4);">
                <th style="padding: 0.65rem 0.5rem; text-align: center; color: #94a3b8; width: 46px;">STT</th>
                <th style="padding: 0.65rem 0.6rem; text-align: left; color: #fbbf24; width: 125px;">Material_Code</th>
                <th style="padding: 0.65rem 0.65rem; text-align: left; color: #fbbf24;">Tên Nguyên Vật Liệu (Nomenclature)</th>
                <th style="padding: 0.65rem 0.5rem; text-align: center; color: #fbbf24; width: 82px;">Loại</th>
                <th style="padding: 0.65rem 0.55rem; text-align: center; color: #38bdf8; width: 105px;">Model Sử Dụng</th>
                <th style="padding: 0.65rem 0.65rem; text-align: right; color: #fbbf24; background: rgba(245, 158, 11, 0.1); width: 130px;" title="Tổng số lượng NVL cần = Cộng dồn (|Chênh lệch Model âm| × Quantity BOM)">
                  SL CẦN SX<br><span style="font-size: 0.66rem; font-weight: 600; color: #fde047;">(|GAP| × Qty)</span>
                </th>
                <th style="padding: 0.65rem 0.65rem; text-align: right; color: #34d399; background: rgba(16, 185, 129, 0.1); width: 135px;" title="Số lượng tồn hệ thống 1C đang có theo chế độ kho đã chọn">
                  TỒN 1C (SL CÓ)<br><span style="font-size: 0.66rem; font-weight: 600; color: #6ee7b7;">(${escapeHtml(whMeta.shortLabel)})</span>
                </th>
                <th style="padding: 0.65rem 0.65rem; text-align: right; color: #e2e8f0; width: 130px;" title="Chênh lệch NVL = SL Có (Tồn 1C) − SL Cần SX">
                  THỪA / THIẾU<br><span style="font-size: 0.66rem; font-weight: 600; color: #94a3b8;">(SL Có − SL Cần)</span>
                </th>
                <th style="padding: 0.65rem 0.65rem; text-align: right; color: #38bdf8; width: 175px;">
                  ĐÁNH GIÁ ĐÁP ỨNG<br><span style="font-size: 0.66rem; font-weight: 600; color: #94a3b8;">(Đủ / Thừa / Thiếu)</span>
                </th>
              </tr>
            </thead>
            <tbody>
              ${rowsHtml}
            </tbody>
          </table>
        </div>
      </div>
    `;
  }

  function resolveWarehouseMeta(mode) {
    const customList = Array.isArray(PlanEvalState.selectedWarehouses) ? PlanEvalState.selectedWarehouses : [];
    if (customList.length === 1) {
      const wn = customList[0];
      const short = wn.replace(/\s*VTP$/i, '').replace(/^workcell\s+/i, '');
      return { value: wn, label: `☑️ ${wn}`, shortLabel: short, title: wn };
    }
    if (customList.length > 1) {
      return {
        value: 'CUSTOM_MULTI',
        label: `☑️ Đã chọn ${customList.length} kho`,
        shortLabel: `${customList.length} kho đã chọn`,
        title: `Tổng tồn ${customList.length} kho đã tích:\n• ${customList.join('\n• ')}`
      };
    }
    const found = WAREHOUSE_MODES.find(w => w.value === mode);
    if (found) return { ...found, title: found.label };
    if (mode && typeof mode === 'string') {
      const short = mode.replace(/\s*VTP$/i, '').replace(/^workcell\s+/i, '');
      return { value: mode, label: `🏭 ${mode}`, shortLabel: short, title: mode };
    }
    return { ...WAREHOUSE_MODES[0], title: WAREHOUSE_MODES[0].label };
  }

  let _cachedInvRef = null;
  let _cachedWhGroups = null;

  function getAllDiscoveredWarehouses() {
    const invMap = window.INVENTORY_1C_MASTER_DATA || {};
    if (_cachedInvRef === invMap && _cachedWhGroups) return _cachedWhGroups;

    const wcaSet = new Set();
    const wcbSet = new Set();
    const otherSet = new Set();

    // Đảm bảo các kho chuẩn phổ biến luôn có mặt
    [
      'A workcell ASSEMBLY VTP', 'A workcell Hard Test VTP', 'A workcell PKG VTP', 'A workcell Long Test VTP',
      'B workcell ASSEMBLY VTP', 'B workcell Hard Test VTP', 'B workcell PKG VTP', 'B workcell workcell Repair of semiFG VTP',
      'WH of components VTP', 'UEA workcell Repair of board VTP'
    ].forEach(wn => {
      const wl = wn.toLowerCase();
      if (wl.startsWith('a workcell')) wcaSet.add(wn);
      else if (wl.startsWith('b workcell')) wcbSet.add(wn);
      else otherSet.add(wn);
    });

    const keys = Object.keys(invMap);
    for (let i = 0; i < keys.length; i++) {
      const rec = invMap[keys[i]];
      if (!rec || !rec.warehouses) continue;
      const whNames = Object.keys(rec.warehouses);
      for (let j = 0; j < whNames.length; j++) {
        const wn = String(whNames[j] || '').trim();
        if (!wn) continue;
        const wl = wn.toLowerCase();
        if (wl.startsWith('a workcell')) wcaSet.add(wn);
        else if (wl.startsWith('b workcell')) wcbSet.add(wn);
        else otherSet.add(wn);
      }
    }

    const wca = Array.from(wcaSet).sort((a, b) => a.localeCompare(b));
    const wcb = Array.from(wcbSet).sort((a, b) => a.localeCompare(b));
    const other = Array.from(otherSet).sort((a, b) => {
      if (a === 'WH of components VTP') return -1;
      if (b === 'WH of components VTP') return 1;
      return a.localeCompare(b);
    });
    const all = [...wca, ...wcb, ...other];

    _cachedInvRef = invMap;
    _cachedWhGroups = { wca, wcb, other, all };
    return _cachedWhGroups;
  }

  function renderWorkcellSelectorHtml(activeFac) {
    const cur = ['ALL', 'WCA', 'WCB'].includes(activeFac) ? activeFac : 'ALL';
    const btnBase = 'padding: 0.28rem 0.55rem; border-radius: 7px; font-size: 0.74rem; font-weight: 800; cursor: pointer; transition: all 0.15s; white-space: nowrap; display: inline-flex; align-items: center; gap: 0.22rem; border: 1px solid transparent;';
    const activeStyle = 'background: linear-gradient(135deg, #2563eb, #1d4ed8); color: #ffffff; border-color: #60a5fa; box-shadow: 0 2px 10px rgba(37, 99, 235, 0.45);';
    const idleStyle = 'background: transparent; color: #cbd5e1; border-color: transparent;';

    return `
      <div id="matEvalWorkcellWrap" style="display: inline-flex; flex-wrap: wrap; align-items: center; gap: 0.35rem; max-width: 100%; box-sizing: border-box; padding: 0.18rem 0.3rem 0.18rem 0.5rem; border-radius: 10px; background: rgba(15, 23, 42, 0.85); border: 1px solid rgba(56, 189, 248, 0.4);">
        <span style="font-size: 0.74rem; font-weight: 800; color: #38bdf8; white-space: nowrap; display: inline-flex; align-items: center; gap: 0.2rem;">
          🏭 Xưởng:
        </span>
        <div class="btn-group factory-filter-btn-group" id="matEvalFactoryFilterGroup" style="display: inline-flex; flex-wrap: wrap; align-items: center; gap: 0.15rem; max-width: 100%; background: rgba(2, 6, 23, 0.85); padding: 0.15rem; border-radius: 8px; border: 1px solid rgba(71, 85, 105, 0.55);">
          <button type="button" class="btn-mode ${cur === 'ALL' ? 'active' : ''}" data-factory="ALL" onclick="window.setMatPlanEvalWorkcell('ALL')" title="Quản lý tập trung WC A + WC B (Tự động chọn kho WCA + WCB)" style="${btnBase} ${cur === 'ALL' ? activeStyle : idleStyle}">
            ⭐ Tất Cả
          </button>
          <button type="button" class="btn-mode ${cur === 'WCA' ? 'active' : ''}" data-factory="WCA" onclick="window.setMatPlanEvalWorkcell('WCA')" title="Lọc kế hoạch & kho 1C tương ứng Xưởng WCA (A workcell)" style="${btnBase} ${cur === 'WCA' ? activeStyle : idleStyle}">
            🏢 Xưởng WCA
          </button>
          <button type="button" class="btn-mode ${cur === 'WCB' ? 'active' : ''}" data-factory="WCB" onclick="window.setMatPlanEvalWorkcell('WCB')" title="Lọc kế hoạch & kho 1C tương ứng Xưởng WCB (B workcell)" style="${btnBase} ${cur === 'WCB' ? activeStyle : idleStyle}">
            🏭 Xưởng WCB
          </button>
        </div>
      </div>
    `;
  }

  function renderStageMultiSelectHtml(stages) {
    const stageList = Array.isArray(stages) ? stages : [];
    const selectedArr = Array.isArray(PlanEvalState.selectedStages) ? PlanEvalState.selectedStages.filter(Boolean) : [];
    const selectedSet = new Set(selectedArr);
    const isOpen = Boolean(PlanEvalState.stageDropdownOpen);
    const searchQ = String(PlanEvalState.stageSearchText || '').trim().toLowerCase();
    const filteredStages = searchQ ? stageList.filter(st => st.toLowerCase().includes(searchQ)) : stageList;

    let triggerLabel = '🌐 Tất cả Công Đoạn';
    let triggerTitle = 'Đang đánh giá trên Tất cả Công Đoạn';
    if (selectedArr.length === 1) {
      triggerLabel = `🔧 ${selectedArr[0]}`;
      triggerTitle = `Công đoạn đang chọn: ${selectedArr[0]}`;
    } else if (selectedArr.length > 1) {
      triggerLabel = `☑️ Đã chọn ${selectedArr.length} CĐ`;
      triggerTitle = `Đang gộp ${selectedArr.length} công đoạn:\n• ${selectedArr.join('\n• ')}`;
    }

    const countBadge = selectedArr.length > 0
      ? `<span style="background: #c084fc; color: #1e1b4b; padding: 0.05rem 0.42rem; border-radius: 999px; font-size: 0.7rem; font-weight: 900;">${selectedArr.length} CĐ</span>`
      : '';

    return `
      <div id="matEvalStagePickerWrap" style="position: relative; display: inline-flex; align-items: center; gap: 0.32rem; background: rgba(88, 28, 135, 0.25); padding: 0.2rem 0.48rem; border-radius: 9px; border: 1px solid rgba(192, 132, 252, 0.5);">
        <span style="font-size: 0.75rem; font-weight: 800; color: #d8b4fe; white-space: nowrap;">🏭 Công Đoạn:</span>
        <button type="button" id="matEvalStageTriggerBtn" onclick="window.toggleMatEvalStageDropdown(event)" title="${escapeHtml(triggerTitle)}" style="display: inline-flex; align-items: center; gap: 0.4rem; padding: 0.32rem 0.62rem; border-radius: 7px; font-size: 0.77rem; font-weight: 800; background: #1e1033; color: #e9d5ff; border: 1px solid rgba(192, 132, 252, 0.55); cursor: pointer; max-width: 245px;">
          <span style="overflow: hidden; text-overflow: ellipsis; white-space: nowrap;">${escapeHtml(triggerLabel)}</span>
          ${countBadge}
          <span style="font-size: 0.65rem; color: #c084fc;">${isOpen ? '▲' : '▼'}</span>
        </button>

        ${isOpen ? `
          <div id="matEvalStagePopover" onclick="event.stopPropagation()" style="position: absolute; top: calc(100% + 6px); left: 0; z-index: 1210; width: 360px; max-width: 92vw; background: #0f172a; border: 1.5px solid rgba(192, 132, 252, 0.6); border-radius: 12px; box-shadow: 0 16px 38px rgba(0, 0, 0, 0.85); padding: 0.75rem;">
            <div style="display: flex; align-items: center; justify-content: space-between; gap: 0.4rem; margin-bottom: 0.5rem; padding-bottom: 0.45rem; border-bottom: 1px solid rgba(71, 85, 105, 0.5);">
              <span style="font-size: 0.78rem; font-weight: 900; color: #d8b4fe;">☑️ CHỌN ĐỒNG THỜI CÔNG ĐOẠN (${stageList.length} CĐ)</span>
              <button type="button" onclick="window.toggleMatEvalStageDropdown(event, false)" style="padding: 0.2rem 0.55rem; border-radius: 6px; font-size: 0.72rem; font-weight: 800; cursor: pointer; background: rgba(192, 132, 252, 0.22); color: #e9d5ff; border: 1px solid rgba(192, 132, 252, 0.5);">✓ Xong</button>
            </div>

            <!-- Nút chọn nhanh theo cụm công đoạn -->
            <div style="display: flex; flex-wrap: wrap; gap: 0.3rem; margin-bottom: 0.55rem;">
              <button type="button" onclick="window.setMatEvalStagePreset('ALL')" style="padding: 0.22rem 0.48rem; border-radius: 6px; font-size: 0.7rem; font-weight: 800; cursor: pointer; background: ${selectedSet.size === 0 ? '#7e22ce' : 'rgba(30,41,59,0.9)'}; color: ${selectedSet.size === 0 ? '#fff' : '#cbd5e1'}; border: 1px solid rgba(192,132,252,0.45);">🌐 Tất cả CĐ</button>
              <button type="button" onclick="window.setMatEvalStagePreset('CORE_ASM')" style="padding: 0.22rem 0.48rem; border-radius: 6px; font-size: 0.7rem; font-weight: 800; cursor: pointer; background: rgba(168,85,247,0.18); color: #d8b4fe; border: 1px solid rgba(168,85,247,0.45);">🔧 ASM + HT + PKG</button>
              <button type="button" onclick="window.setMatEvalStagePreset('OPTICS')" style="padding: 0.22rem 0.48rem; border-radius: 6px; font-size: 0.7rem; font-weight: 800; cursor: pointer; background: rgba(56,189,248,0.16); color: #7dd3fc; border: 1px solid rgba(56,189,248,0.45);">🔬 Optics + Focus</button>
              <button type="button" onclick="window.setMatEvalStagePreset('SMT_DIP')" style="padding: 0.22rem 0.48rem; border-radius: 6px; font-size: 0.7rem; font-weight: 800; cursor: pointer; background: rgba(251,191,36,0.16); color: #fde047; border: 1px solid rgba(251,191,36,0.45);">🔌 SMT / DIP</button>
              ${selectedSet.size > 0 ? `<button type="button" onclick="window.setMatEvalStagePreset('CLEAR')" style="padding: 0.22rem 0.48rem; border-radius: 6px; font-size: 0.7rem; font-weight: 800; cursor: pointer; background: rgba(239,68,68,0.16); color: #fca5a5; border: 1px solid rgba(239,68,68,0.45);">✗ Bỏ tích (${selectedSet.size})</button>` : ''}
            </div>

            <!-- Ô tìm nhanh công đoạn -->
            <input type="text" id="matEvalStageSearchInput" value="${escapeHtml(PlanEvalState.stageSearchText || '')}" oninput="window.handleMatEvalStageSearch(this.value)" placeholder="🔎 Tìm nhanh công đoạn (VD: ASSEMBLY, HARD TEST, PKG)..." style="width: 100%; box-sizing: border-box; padding: 0.36rem 0.6rem; border-radius: 7px; font-size: 0.76rem; background: #020617; color: #f8fafc; border: 1px solid rgba(192, 132, 252, 0.45); margin-bottom: 0.55rem;" />

            <!-- Danh sách Checkbox Công Đoạn -->
            <div style="max-height: 280px; overflow-y: auto; padding-right: 0.2rem; display: flex; flex-direction: column; gap: 0.16rem;">
              ${filteredStages.length > 0 ? filteredStages.map(st => {
                const checked = selectedSet.has(st);
                const encSt = encodeURIComponent(st);
                return `
                  <label style="display: flex; align-items: center; gap: 0.48rem; padding: 0.32rem 0.48rem; border-radius: 6px; cursor: pointer; font-size: 0.77rem; font-weight: ${checked ? '800' : '600'}; background: ${checked ? 'rgba(168, 85, 247, 0.22)' : 'rgba(30, 41, 59, 0.45)'}; border: 1px solid ${checked ? 'rgba(192, 132, 252, 0.6)' : 'rgba(71, 85, 105, 0.3)'}; color: ${checked ? '#f3e8ff' : '#e2e8f0'};">
                    <input type="checkbox" ${checked ? 'checked' : ''} onchange="window.toggleMatEvalStageCheckbox(decodeURIComponent('${encSt}'))" style="width: 15px; height: 15px; accent-color: #a855f7; cursor: pointer; flex-shrink: 0;" />
                    <span style="flex: 1; word-break: break-word;">🔧 ${escapeHtml(st)}</span>
                  </label>
                `;
              }).join('') : `<div style="padding: 0.8rem; text-align: center; font-size: 0.75rem; color: #94a3b8;">Không tìm thấy công đoạn khớp "${escapeHtml(PlanEvalState.stageSearchText)}"</div>`}
            </div>

            <div style="margin-top: 0.5rem; padding-top: 0.45rem; border-top: 1px solid rgba(71, 85, 105, 0.45); display: flex; justify-content: space-between; align-items: center; font-size: 0.72rem; color: #94a3b8;">
              <span>${selectedSet.size > 0 ? `Đang cộng gộp <strong style="color:#d8b4fe;">${selectedSet.size} công đoạn</strong>` : 'Chưa tích riêng (đang xem Tất cả Công Đoạn)'}</span>
              <button type="button" onclick="window.toggleMatEvalStageDropdown(event, false)" style="padding: 0.24rem 0.65rem; border-radius: 6px; font-size: 0.73rem; font-weight: 800; cursor: pointer; background: #7e22ce; color: #fff; border: 1px solid #c084fc;">Áp dụng</button>
            </div>
          </div>
        ` : ''}
      </div>
    `;
  }

  function renderWarehouseMultiSelectHtml(whMeta, activeFac) {
    const groups = getAllDiscoveredWarehouses();
    const selectedSet = new Set(Array.isArray(PlanEvalState.selectedWarehouses) ? PlanEvalState.selectedWarehouses : []);
    const isOpen = Boolean(PlanEvalState.whDropdownOpen);
    const searchQ = String(PlanEvalState.whSearchText || '').trim().toLowerCase();
    const curFac = ['ALL', 'WCA', 'WCB'].includes(activeFac) ? activeFac : getActiveWorkcell();

    const renderGroupCheckboxes = (title, icon, list, accentColor, highlightTag) => {
      const filtered = searchQ ? list.filter(wn => wn.toLowerCase().includes(searchQ)) : list;
      if (filtered.length === 0) return '';
      return `
        <div style="margin-bottom: 0.45rem;">
          <div style="display: flex; align-items: center; justify-content: space-between; gap: 0.35rem; font-size: 0.69rem; font-weight: 800; color: ${accentColor}; text-transform: uppercase; letter-spacing: 0.03em; padding: 0.2rem 0.25rem; border-bottom: 1px solid rgba(71,85,105,0.4); margin-bottom: 0.25rem;">
            <span>${icon} ${title} (${filtered.length})</span>
            ${highlightTag ? `<span style="font-size: 0.62rem; padding: 0.06rem 0.35rem; border-radius: 999px; background: rgba(56,189,248,0.2); color: #7dd3fc; border: 1px solid rgba(56,189,248,0.45); text-transform: none;">${highlightTag}</span>` : ''}
          </div>
          <div style="display: flex; flex-direction: column; gap: 0.16rem;">
            ${filtered.map(wn => {
              const checked = selectedSet.has(wn);
              const encWn = encodeURIComponent(wn);
              const isNonUsable = /defect|disposal|shortage|surplus|rtv|lost|blocking|clarification|samples/i.test(wn);
              return `
                <label style="display: flex; align-items: center; gap: 0.48rem; padding: 0.3rem 0.45rem; border-radius: 6px; cursor: pointer; font-size: 0.76rem; font-weight: ${checked ? '800' : '600'}; background: ${checked ? 'rgba(16, 185, 129, 0.2)' : 'rgba(30, 41, 59, 0.45)'}; border: 1px solid ${checked ? 'rgba(16, 185, 129, 0.55)' : 'rgba(71, 85, 105, 0.3)'}; color: ${checked ? '#a7f3d0' : (isNonUsable ? '#fca5a5' : '#e2e8f0')};">
                  <input type="checkbox" ${checked ? 'checked' : ''} onchange="window.toggleMatEvalWarehouseCheckbox(decodeURIComponent('${encWn}'))" style="width: 15px; height: 15px; accent-color: #10b981; cursor: pointer; flex-shrink: 0;" />
                  <span style="flex: 1; word-break: break-word;">${escapeHtml(wn)}</span>
                  ${isNonUsable ? `<span style="font-size: 0.62rem; padding: 0.06rem 0.3rem; border-radius: 4px; background: rgba(239,68,68,0.18); color: #fca5a5;">Lỗi/Phụ</span>` : ''}
                </label>
              `;
            }).join('')}
          </div>
        </div>
      `;
    };

    const countBadge = selectedSet.size > 0
      ? `<span style="background: #10b981; color: #022c22; padding: 0.05rem 0.42rem; border-radius: 999px; font-size: 0.7rem; font-weight: 900;">${selectedSet.size} kho</span>`
      : '';

    // Ưu tiên đẩy nhóm kho của Workcell đang chọn lên đầu danh sách
    const wcaBlock = renderGroupCheckboxes('Kho Xưởng WCA (A workcell)', '🏢', groups.wca, '#38bdf8', curFac === 'WCA' ? '★ Xưởng đang chọn' : (curFac === 'ALL' ? 'WC A' : ''));
    const wcbBlock = renderGroupCheckboxes('Kho Xưởng WCB (B workcell)', '🏭', groups.wcb, '#fbbf24', curFac === 'WCB' ? '★ Xưởng đang chọn' : (curFac === 'ALL' ? 'WC B' : ''));
    const otherBlock = renderGroupCheckboxes('Kho Linh Kiện Chung & Kho Khác (1C)', '📦', groups.other, '#6ee7b7', '');
    const orderedGroupsHtml = curFac === 'WCB'
      ? `${wcbBlock}${wcaBlock}${otherBlock}`
      : `${wcaBlock}${wcbBlock}${otherBlock}`;

    return `
      <div id="matEvalWhPickerWrap" style="position: relative; display: inline-flex; align-items: center; gap: 0.32rem; background: rgba(6, 78, 59, 0.28); padding: 0.2rem 0.48rem; border-radius: 9px; border: 1px solid rgba(16, 185, 129, 0.5);">
        <span style="font-size: 0.75rem; font-weight: 800; color: #34d399; white-space: nowrap;">📦 Kho 1C:</span>
        <button type="button" id="matEvalWhTriggerBtn" onclick="window.toggleMatEvalWhDropdown(event)" title="${escapeHtml(whMeta.title || whMeta.label)}" style="display: inline-flex; align-items: center; gap: 0.42rem; padding: 0.32rem 0.62rem; border-radius: 7px; font-size: 0.77rem; font-weight: 800; background: #062019; color: #6ee7b7; border: 1px solid rgba(16, 185, 129, 0.55); cursor: pointer; max-width: 280px;">
          <span style="overflow: hidden; text-overflow: ellipsis; white-space: nowrap;">${escapeHtml(whMeta.label)}</span>
          ${countBadge}
          <span style="font-size: 0.65rem; color: #34d399;">${isOpen ? '▲' : '▼'}</span>
        </button>

        ${isOpen ? `
          <div id="matEvalWhPopover" onclick="event.stopPropagation()" style="position: absolute; top: calc(100% + 6px); left: 0; z-index: 1200; width: 410px; max-width: 92vw; background: #0f172a; border: 1.5px solid rgba(16, 185, 129, 0.6); border-radius: 12px; box-shadow: 0 16px 38px rgba(0, 0, 0, 0.85); padding: 0.75rem;">
            <div style="display: flex; align-items: center; justify-content: space-between; gap: 0.4rem; margin-bottom: 0.5rem; padding-bottom: 0.45rem; border-bottom: 1px solid rgba(71, 85, 105, 0.5);">
              <span style="font-size: 0.78rem; font-weight: 900; color: #6ee7b7;">☑️ CHỌN ĐỒNG THỜI KHO 1C (${groups.all.length} kho)</span>
              <button type="button" onclick="window.toggleMatEvalWhDropdown(event, false)" style="padding: 0.2rem 0.55rem; border-radius: 6px; font-size: 0.72rem; font-weight: 800; cursor: pointer; background: rgba(16, 185, 129, 0.22); color: #6ee7b7; border: 1px solid rgba(16, 185, 129, 0.5);">✓ Xong</button>
            </div>

            <!-- Nút chọn nhanh theo nhóm -->
            <div style="display: flex; flex-wrap: wrap; gap: 0.3rem; margin-bottom: 0.55rem;">
              <button type="button" onclick="window.setMatEvalWhPreset('ALL')" style="padding: 0.22rem 0.48rem; border-radius: 6px; font-size: 0.7rem; font-weight: 800; cursor: pointer; background: ${selectedSet.size === 0 && PlanEvalState.warehouseMode === 'ALL' ? '#059669' : 'rgba(30,41,59,0.9)'}; color: ${selectedSet.size === 0 && PlanEvalState.warehouseMode === 'ALL' ? '#fff' : '#cbd5e1'}; border: 1px solid rgba(16,185,129,0.4);">🌐 Tất cả kho</button>
              <button type="button" onclick="window.setMatEvalWhPreset('WC_AB_CHECK')" style="padding: 0.22rem 0.48rem; border-radius: 6px; font-size: 0.7rem; font-weight: 800; cursor: pointer; background: rgba(99,102,241,0.2); color: #c7d2fe; border: 1px solid rgba(129,140,248,0.5);">🏢+🏭 WCA + WCB</button>
              <button type="button" onclick="window.setMatEvalWhPreset('WCA_CHECK')" style="padding: 0.22rem 0.48rem; border-radius: 6px; font-size: 0.7rem; font-weight: 800; cursor: pointer; background: rgba(56,189,248,0.16); color: #7dd3fc; border: 1px solid rgba(56,189,248,0.45);">🏢 Tích WCA</button>
              <button type="button" onclick="window.setMatEvalWhPreset('WCB_CHECK')" style="padding: 0.22rem 0.48rem; border-radius: 6px; font-size: 0.7rem; font-weight: 800; cursor: pointer; background: rgba(251,191,36,0.16); color: #fbbf24; border: 1px solid rgba(251,191,36,0.45);">🏭 Tích WCB</button>
              <button type="button" onclick="window.setMatEvalWhPreset('STAGE_CHECK')" style="padding: 0.22rem 0.48rem; border-radius: 6px; font-size: 0.7rem; font-weight: 800; cursor: pointer; background: rgba(245,158,11,0.16); color: #fde047; border: 1px solid rgba(245,158,11,0.45);">⭐ Tích kho CĐ</button>
              <button type="button" onclick="window.setMatEvalWhPreset('USABLE_CHECK')" style="padding: 0.22rem 0.48rem; border-radius: 6px; font-size: 0.7rem; font-weight: 800; cursor: pointer; background: rgba(16,185,129,0.16); color: #6ee7b7; border: 1px solid rgba(16,185,129,0.45);">✅ Tích kho sạch SX</button>
              ${selectedSet.size > 0 ? `<button type="button" onclick="window.setMatEvalWhPreset('CLEAR')" style="padding: 0.22rem 0.48rem; border-radius: 6px; font-size: 0.7rem; font-weight: 800; cursor: pointer; background: rgba(239,68,68,0.16); color: #fca5a5; border: 1px solid rgba(239,68,68,0.45);">✗ Bỏ tích (${selectedSet.size})</button>` : ''}
            </div>

            <!-- Ô tìm nhanh kho -->
            <input type="text" id="matEvalWhSearchInput" value="${escapeHtml(PlanEvalState.whSearchText || '')}" oninput="window.handleMatEvalWhSearch(this.value)" placeholder="🔎 Tìm nhanh tên kho 1C (VD: Assembly, WCB, components)..." style="width: 100%; box-sizing: border-box; padding: 0.36rem 0.6rem; border-radius: 7px; font-size: 0.76rem; background: #020617; color: #f8fafc; border: 1px solid rgba(16, 185, 129, 0.45); margin-bottom: 0.55rem;" />

            <!-- Danh sách Checkbox theo nhóm -->
            <div style="max-height: 295px; overflow-y: auto; padding-right: 0.2rem;">
              ${orderedGroupsHtml}
            </div>

            <div style="margin-top: 0.5rem; padding-top: 0.45rem; border-top: 1px solid rgba(71, 85, 105, 0.45); display: flex; justify-content: space-between; align-items: center; font-size: 0.72rem; color: #94a3b8;">
              <span>${selectedSet.size > 0 ? `Đang cộng dồn <strong style="color:#34d399;">${selectedSet.size} kho</strong> đã tích` : 'Chưa tích kho lẻ (đang tính Tổng toàn hệ thống 1C)'}</span>
              <button type="button" onclick="window.toggleMatEvalWhDropdown(event, false)" style="padding: 0.24rem 0.65rem; border-radius: 6px; font-size: 0.73rem; font-weight: 800; cursor: pointer; background: #0284c7; color: #fff; border: 1px solid #38bdf8;">Áp dụng</button>
            </div>
          </div>
        ` : ''}
      </div>
    `;
  }

  function renderByModelTableHtml(evalData, whMeta) {
    const models = evalData.filteredModels;
    if (models.length === 0) {
      return `
        <div style="padding: 2.2rem 1.2rem; text-align: center; color: #94a3b8; background: rgba(15, 23, 42, 0.75); border: 1px dashed rgba(100, 116, 139, 0.45); border-radius: 12px;">
          <div style="font-size: 1.8rem; margin-bottom: 0.4rem;">📋</div>
          <div style="font-size: 0.92rem; font-weight: 800; color: #e2e8f0;">
            Không có Model thiếu kế hoạch nào khớp bộ lọc hiện tại
          </div>
        </div>
      `;
    }

    const blocksHtml = models.map((it, mIdx) => {
      const visibleMats = it.matRows.filter(r => {
        if (PlanEvalState.categoryFilter === 'SFG' && !r.isSfg) return false;
        if (PlanEvalState.categoryFilter === 'MATERIAL' && r.isSfg) return false;
        return true;
      });

      const readyBadge = !it.hasBom
        ? `<div style="margin-top:0.22rem;"><span style="display:inline-block; padding: 0.12rem 0.42rem; border-radius: 4px; font-size: 0.66rem; font-weight: 800; background: rgba(245, 158, 11, 0.2); color: #fde047; border: 1px solid rgba(245, 158, 11, 0.5);">⚠️ Chưa gắn BOM</span></div>`
        : (it.isModelReady
          ? `<div style="margin-top:0.22rem;"><span style="display:inline-block; padding: 0.12rem 0.42rem; border-radius: 4px; font-size: 0.66rem; font-weight: 800; background: rgba(16, 185, 129, 0.2); color: #6ee7b7; border: 1px solid rgba(16, 185, 129, 0.5);">✅ Đủ ${it.totalBomCount}/${it.totalBomCount} NVL</span></div>`
          : `<div style="margin-top:0.22rem;"><span style="display:inline-block; padding: 0.12rem 0.42rem; border-radius: 4px; font-size: 0.66rem; font-weight: 800; background: rgba(239, 68, 68, 0.2); color: #fca5a5; border: 1px solid rgba(239, 68, 68, 0.5);">🔴 Thiếu ${it.shortageMatCount}/${it.totalBomCount} NVL (~${formatNum(it.maxBuildableByOwnReq)} bộ)</span></div>`);

      const spanCount = Math.max(1, visibleMats.length);
      const modelLeftCells = `
        <td rowspan="${spanCount}" style="padding: 0.4rem 0.25rem; text-align: center; font-weight: 800; color: #94a3b8; vertical-align: top; background: rgba(15, 23, 42, 0.72); border-right: 1px solid rgba(51, 65, 85, 0.5);">${mIdx + 1}</td>
        <td rowspan="${spanCount}" style="padding: 0.4rem 0.35rem; font-weight: 800; color: #c084fc; vertical-align: top; background: rgba(15, 23, 42, 0.72); border-right: 1px solid rgba(51, 65, 85, 0.5); word-break: break-word; font-size: 0.71rem;">
          🔧 ${escapeHtml(it.stage)}
        </td>
        <td rowspan="${spanCount}" style="padding: 0.4rem 0.38rem; font-weight: 800; color: #38bdf8; vertical-align: top; background: rgba(15, 23, 42, 0.72); border-right: 1px solid rgba(51, 65, 85, 0.5); word-break: break-word; font-size: 0.73rem;">
          ${escapeHtml(it.model)}
        </td>
        <td rowspan="${spanCount}" style="padding: 0.4rem 0.45rem; font-weight: 700; color: #f8fafc; vertical-align: top; background: rgba(15, 23, 42, 0.72); border-right: 1px solid rgba(51, 65, 85, 0.5); word-break: break-word; line-height: 1.3;">
          <div style="font-size: 0.75rem;">${escapeHtml(it.productName1C)}</div>
          <div style="font-size: 0.66rem; color: #94a3b8; margin-top: 0.14rem;">
            Spec: <span class="font-mono" style="color:#60a5fa;">${escapeHtml(it.specCode || '—')}</span> • <span style="color:#fbbf24;">${escapeHtml(it.lastStep || '—')}</span>
          </div>
          ${readyBadge}
        </td>
        <td rowspan="${spanCount}" class="font-mono" style="padding: 0.4rem 0.35rem; text-align: right; font-weight: 800; color: #60a5fa; vertical-align: top; background: rgba(15, 23, 42, 0.72); border-right: 1px solid rgba(51, 65, 85, 0.45); font-size: 0.75rem;">
          ${formatNum(it.planQty)}
        </td>
        <td rowspan="${spanCount}" class="font-mono" style="padding: 0.4rem 0.35rem; text-align: right; font-weight: 800; color: #e2e8f0; vertical-align: top; background: rgba(15, 23, 42, 0.72); border-right: 1px solid rgba(51, 65, 85, 0.45); font-size: 0.75rem;">
          ${formatNum(it.factQty)}
        </td>
        <td rowspan="${spanCount}" class="font-mono" style="padding: 0.4rem 0.38rem; text-align: right; font-weight: 900; color: #f87171; vertical-align: top; background: rgba(127, 29, 29, 0.22); border-right: 2px solid rgba(59, 130, 246, 0.45); font-size: 0.75rem;">
          ${formatNum(it.gapQty)}
          <div style="font-size: 0.65rem; color: #fde047; margin-top: 0.12rem;">Cần: ${formatNum(it.needProdQty)}</div>
        </td>
      `;

      if (visibleMats.length === 0) {
        return `
          <tr style="border-top: 2px solid rgba(59, 130, 246, 0.55); border-bottom: 1px solid rgba(51, 65, 85, 0.5);">
            ${modelLeftCells}
            <td colspan="8" style="padding: 0.45rem 0.6rem; color: #94a3b8; font-size: 0.73rem;">Không có linh kiện khớp bộ lọc loại NVL.</td>
          </tr>
        `;
      }

      return visibleMats.map((r, rIdx) => {
        const ev = r.globalEval;
        const diffColor = ev.status === 'SHORTAGE' ? '#f87171' : (ev.status === 'SURPLUS' ? '#38bdf8' : '#34d399');
        const diffSign = ev.diffQty > 0 ? '+' : '';
        const matBg = ev.status === 'SHORTAGE'
          ? 'background: rgba(127, 29, 29, 0.16);'
          : (r.isSfg ? 'background: rgba(250, 204, 21, 0.12);' : '');
        const topBorder = rIdx === 0 ? 'border-top: 2px solid rgba(59, 130, 246, 0.55);' : 'border-top: 1px solid rgba(51, 65, 85, 0.42);';

        return `
          <tr style="${topBorder}">
            ${rIdx === 0 ? modelLeftCells : ''}
            <td style="${matBg} padding: 0.36rem 0.38rem; vertical-align: middle;">
              <span onclick="window.jumpFromPlanEvalToLookup('${escapeHtml(r.code9)}')" title="Bấm để mở ở Phần 1 (Tra cứu NVL)" class="font-mono" style="cursor: pointer; display: inline-block; font-weight: 800; font-size: 0.73rem; padding: 0.1rem 0.32rem; border-radius: 4px; ${r.isSfg ? 'background:#facc15; color:#0f172a;' : 'color:#60a5fa; background:rgba(59,130,246,0.14);'}">${escapeHtml(r.code9)}</span>
            </td>
            <td style="${matBg} padding: 0.36rem 0.42rem; font-size: 0.74rem; color: ${r.isSfg ? '#fde047' : '#e2e8f0'}; font-weight: ${r.isSfg ? '700' : '500'}; word-break: break-word; line-height: 1.28; vertical-align: middle;">
              ${escapeHtml(r.nomenclature)}
            </td>
            <td class="font-mono" style="${matBg} padding: 0.36rem 0.3rem; text-align: right; font-weight: 700; color: #fbbf24; font-size: 0.74rem; vertical-align: middle;">
              ${formatNum(r.qtyPerUnit)}
            </td>
            <td style="${matBg} padding: 0.36rem 0.25rem; text-align: center; vertical-align: middle;">
              ${r.isSfg
                ? `<span style="font-size:0.64rem; font-weight:900; padding:0.08rem 0.3rem; border-radius:4px; background:#facc15; color:#0f172a;">SFG</span>`
                : `<span style="font-size:0.65rem; color:#94a3b8;">Mat</span>`}
            </td>
            <td class="font-mono" style="${matBg} padding: 0.36rem 0.35rem; text-align: right; font-weight: 800; color: #fde047; font-size: 0.74rem; vertical-align: middle;">
              ${formatNum(r.reqForModel)}
            </td>
            <td class="font-mono" style="${matBg} padding: 0.36rem 0.35rem; text-align: right; font-weight: 700; color: #fbbf24; font-size: 0.74rem; vertical-align: middle;" title="Cộng dồn ${r.sharedModelsCount} Model cùng dùng mã này">
              ${formatNum(r.totalReqQty)}${r.sharedModelsCount > 1 ? `<div style="font-size:0.61rem; color:#94a3b8;">(${r.sharedModelsCount} M)</div>` : ''}
            </td>
            <td class="font-mono" style="${matBg} padding: 0.36rem 0.38rem; text-align: right; font-weight: 800; color: ${r.availQty > 0 ? '#34d399' : '#94a3b8'}; font-size: 0.75rem; vertical-align: middle; border-left: 1px solid rgba(16, 185, 129, 0.28);">
              ${formatNum(r.availQty)}
            </td>
            <td style="${matBg} padding: 0.36rem 0.4rem; text-align: right; vertical-align: middle;">
              <div class="font-mono" style="font-weight: 900; color: ${diffColor}; font-size: 0.74rem;">${diffSign}${formatNum(ev.diffQty)}</div>
              <div style="font-size: 0.64rem; font-weight: 800; color: ${diffColor}; white-space: nowrap;">
                ${ev.status === 'SHORTAGE' ? `🔴 Thiếu ${formatNum(ev.shortageQty)}` : (ev.status === 'ENOUGH' ? '🟢 Vừa đủ' : `🟢 Đủ • +${formatNum(ev.surplusQty)}`)}
              </div>
            </td>
          </tr>
        `;
      }).join('');
    }).join('');

    const maxH = PlanEvalState.isFullscreen ? 'calc(100vh - 235px)' : '76vh';

    return `
      <div style="background: rgba(15, 23, 42, 0.94); border: 1px solid rgba(71, 85, 105, 0.65); border-radius: 12px; overflow: hidden; width: 100%;">
        <div style="overflow-x: auto; max-height: ${maxH}; overflow-y: auto; width: 100%;">
          <table style="width: 100%; min-width: 1060px; table-layout: fixed; border-collapse: collapse; font-size: 0.74rem;">
            <colgroup>
              <col style="width: 2.6%;" />
              <col style="width: 6.2%;" />
              <col style="width: 7.4%;" />
              <col style="width: 15.2%;" />
              <col style="width: 4.8%;" />
              <col style="width: 4.8%;" />
              <col style="width: 5.8%;" />
              <col style="width: 7.0%;" />
              <col style="width: 16.4%;" />
              <col style="width: 3.0%;" />
              <col style="width: 3.4%;" />
              <col style="width: 5.0%;" />
              <col style="width: 5.6%;" />
              <col style="width: 5.6%;" />
              <col style="width: 7.2%;" />
            </colgroup>
            <thead>
              <tr style="background: #0f172a; position: sticky; top: 0; z-index: 15; border-bottom: 2px solid rgba(56, 189, 248, 0.45); font-size: 0.71rem; line-height: 1.2;">
                <th style="padding: 0.48rem 0.2rem; text-align: center; color: #94a3b8;">STT</th>
                <th style="padding: 0.48rem 0.3rem; text-align: left; color: #cbd5e1;">Công<br>Đoạn</th>
                <th style="padding: 0.48rem 0.35rem; text-align: left; color: #38bdf8;">Group<br>Model</th>
                <th style="padding: 0.48rem 0.4rem; text-align: left; color: #f8fafc;">Model (Mã 1C)<br><span style="font-size:0.62rem; color:#94a3b8; font-weight:600;">Spec • Last Step • Đánh giá</span></th>
                <th style="padding: 0.48rem 0.3rem; text-align: right; color: #60a5fa;">Kế<br>Hoạch</th>
                <th style="padding: 0.48rem 0.3rem; text-align: right; color: #34d399;">Thực<br>Tế</th>
                <th style="padding: 0.48rem 0.35rem; text-align: right; color: #f87171; border-right: 2px solid rgba(59, 130, 246, 0.45);">Chênh<br>Lệch</th>
                <th style="padding: 0.48rem 0.35rem; text-align: left; color: #fbbf24;">Material<br>Code</th>
                <th style="padding: 0.48rem 0.4rem; text-align: left; color: #fbbf24;">Tên Nguyên Liệu<br>(Nomenclature)</th>
                <th style="padding: 0.48rem 0.25rem; text-align: right; color: #fbbf24;">Qty</th>
                <th style="padding: 0.48rem 0.2rem; text-align: center; color: #fbbf24;">Loại</th>
                <th style="padding: 0.48rem 0.3rem; text-align: right; color: #fde047;">Cần<br>(Model)</th>
                <th style="padding: 0.48rem 0.3rem; text-align: right; color: #fbbf24;">Tổng Cần<br>(Toàn KH)</th>
                <th style="padding: 0.48rem 0.35rem; text-align: right; color: #34d399; border-left: 1px solid rgba(16, 185, 129, 0.35);">Tồn 1C<br><span style="font-size:0.61rem; font-weight:600;">(${escapeHtml(whMeta.shortLabel)})</span></th>
                <th style="padding: 0.48rem 0.38rem; text-align: right; color: #38bdf8;">Thừa / Thiếu<br><span style="font-size:0.61rem; font-weight:600;">(Có − Cần)</span></th>
              </tr>
            </thead>
            <tbody>
              ${blocksHtml}
            </tbody>
          </table>
        </div>
      </div>
    `;
  }

  function renderMaterialPlanEvalSection(subTabHeaderHtml) {
    saveState();
    const evalData = computePlanEvaluation();
    if (!evalData) {
      return `
        <div style="width: 100%; max-width: 100%; margin: 0 auto; padding: 0.25rem 0 2rem 0;">
          ${subTabHeaderHtml || ''}
          <div style="padding: 2rem; text-align: center; color: #94a3b8;">Đang khởi tạo dữ liệu Kế hoạch &amp; Tồn kho 1C...</div>
        </div>
      `;
    }

    const opts = getDistinctFilterOptions();
    const whMeta = resolveWarehouseMeta(PlanEvalState.warehouseMode);
    const activeVer = (window.AppStore && window.AppStore.appVersion) || 'V00';
    const activeFac = (window.AppStore && window.AppStore.factoryFilter) || 'ALL';
    const inv1CInfo = (typeof window.getInventory1CUpdateInfo === 'function' ? window.getInventory1CUpdateInfo() : window.INVENTORY_1C_META) || {};
    const inv1CDisp = inv1CInfo.displayText || '';

    const isGlobalFs = (typeof window.isAppGlobalFullscreen === 'function' && window.isAppGlobalFullscreen()) || Boolean(PlanEvalState.isFullscreen);

    const sectionHtml = `
      <div style="width: 100%; max-width: 100%; margin: 0; padding: 0.25rem 0 2rem 0;">
        ${isGlobalFs ? '' : (subTabHeaderHtml || '')}

        <!-- KHỐI 1: BỘ LỌC KẾ HOẠCH LUỸ KẾ TUẦN & NÚT TRA CỨU TỒN HỆ THỐNG 1C -->
        <div style="background: linear-gradient(135deg, rgba(15, 23, 42, 0.96), rgba(30, 41, 59, 0.92)); border: 1px solid rgba(56, 189, 248, 0.35); border-radius: 14px; padding: 0.9rem 1.05rem; margin-bottom: 0.8rem;">
          <div style="display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 0.65rem; margin-bottom: 0.75rem; padding-bottom: 0.6rem; border-bottom: 1px solid rgba(71, 85, 105, 0.45);">
            <div>
              <div style="font-size: 0.94rem; font-weight: 900; color: #38bdf8; display: flex; align-items: center; gap: 0.45rem; flex-wrap: wrap;">
                <span>📊 ĐÁNH GIÁ KHẢ NĂNG ĐÁP ỨNG NGUYÊN VẬT LIỆU THEO KẾ HOẠCH SẢN XUẤT</span>
                <span style="font-size: 0.72rem; padding: 0.16rem 0.5rem; border-radius: 999px; background: rgba(59,130,246,0.18); color: #93c5fd; border: 1px solid rgba(59,130,246,0.4);">
                  Phiên bản ${escapeHtml(activeVer)}${activeVer === 'V01' && activeFac !== 'ALL' ? ` • ${escapeHtml(activeFac)}` : ''}
                </span>
                <span id="matEvalInv1CUpdateBadge" style="font-size: 0.73rem; font-weight: 800; padding: 0.18rem 0.6rem; border-radius: 999px; background: rgba(6, 182, 212, 0.16); color: #22d3ee; border: 1px solid rgba(6, 182, 212, 0.45); display: inline-flex; align-items: center; gap: 0.35rem;" title="Thời gian Update Ngày & Giờ mới nhất trên Sheet Inventory 1C (Hệ thống tự động tải lên khi thay đổi Ngày/Giờ)">
                  <span style="display:inline-block; width:7px; height:7px; border-radius:50%; background:#10b981; box-shadow:0 0 6px #10b981;"></span>
                  <span id="matEvalInv1CUpdateText">🕒 Update 1C: ${inv1CDisp ? escapeHtml(inv1CDisp) : 'Đang đồng bộ...'}</span>
                </span>
              </div>
              <div style="font-size: 0.75rem; color: #94a3b8; margin-top: 0.18rem;">
                Công thức chuẩn từ <strong>WIP Control</strong>: <code>SL Cần SX = |Chênh lệch âm (Thực tế − Kế hoạch)| × Quantity BOM</code> &nbsp;➔&nbsp; Đối chiếu với <code>Tồn hệ thống 1C (SL Có)</code> (tự động cập nhật khi Sheet <strong>Inventory 1C</strong> đổi Ngày/Giờ Update).
              </div>
            </div>

            <div style="display: flex; flex-wrap: wrap; align-items: center; gap: 0.4rem;">
              <button type="button" onclick="window.setMatPlanEvalQuickRange('WEEK_TO_TODAY')" style="padding: 0.34rem 0.65rem; border-radius: 7px; font-size: 0.73rem; font-weight: 700; cursor: pointer; background: rgba(56, 189, 248, 0.15); color: #7dd3fc; border: 1px solid rgba(56, 189, 248, 0.4);" title="Đặt về luỹ kế từ Thứ 5 đầu tuần đến ngày hiện tại">
                📅 Đầu tuần → Hôm nay
              </button>
              <button type="button" onclick="window.setMatPlanEvalQuickRange('FULL_WEEK')" style="padding: 0.34rem 0.65rem; border-radius: 7px; font-size: 0.73rem; font-weight: 700; cursor: pointer; background: rgba(168, 85, 247, 0.15); color: #d8b4fe; border: 1px solid rgba(168, 85, 247, 0.4);" title="Đặt khoảng ngày cho trọn chu kỳ 7 ngày tuần hiện tại (Thứ 5 → Thứ 4)">
                📆 Cả tuần KH (7 ngày)
              </button>
              <button type="button" onclick="window.syncMatPlanEvalFromWipTab()" style="padding: 0.34rem 0.65rem; border-radius: 7px; font-size: 0.73rem; font-weight: 700; cursor: pointer; background: rgba(16, 185, 129, 0.15); color: #6ee7b7; border: 1px solid rgba(16, 185, 129, 0.4);" title="Lấy nguyên bộ lọc Ngày, Công đoạn, Group Model, Kho 1C đang chọn ở Tab WIP Control">
                🔗 Lấy bộ lọc từ Tab WIP
              </button>
              <button type="button" id="btnMatEvalFullscreenToggle" onclick="window.toggleMatPlanEvalFullscreen()" style="padding: 0.34rem 0.7rem; border-radius: 7px; font-size: 0.73rem; font-weight: 800; cursor: pointer; background: ${isGlobalFs ? 'rgba(239, 68, 68, 0.2)' : 'rgba(245, 158, 11, 0.16)'}; color: ${isGlobalFs ? '#fca5a5' : '#fde047'}; border: 1px solid ${isGlobalFs ? 'rgba(239, 68, 68, 0.5)' : 'rgba(245, 158, 11, 0.45)'};" title="Mở rộng toàn màn hình để xem trọn tất cả các cột">
                ${isGlobalFs ? '✕ Thu về khung thường' : '⛶ Mở rộng toàn màn hình'}
              </button>
            </div>
          </div>

          <!-- HÀNG ĐIỀU KHIỂN CHÍNH: KHOẢNG NGÀY + TRA CỨU + CHỌN XƯỞNG (WORKCELL) + CHỌN NHIỀU CÔNG ĐOẠN + CHỌN ĐỒNG THỜI KHO 1C + GROUP MODEL + LAST STEP -->
          <div style="display: flex; flex-wrap: wrap; align-items: center; gap: 0.55rem; margin-bottom: 0.65rem;">
            <!-- Cụm Chọn Ngày & Nút Tra Cứu -->
            <div style="display: inline-flex; flex-wrap: wrap; align-items: center; gap: 0.38rem; background: rgba(2, 6, 23, 0.72); padding: 0.36rem 0.65rem; border-radius: 10px; border: 1.5px solid rgba(59, 130, 246, 0.45);">
              <span style="font-size: 0.75rem; font-weight: 800; color: #60a5fa;">📅 Kế Hoạch:</span>
              <span style="font-size: 0.72rem; color: #94a3b8;">Từ</span>
              <input type="date" id="matEvalFromDate" value="${escapeHtml(evalData.fromIso)}" onchange="window.handleMatPlanEvalDateChange()" class="font-mono" style="padding: 0.26rem 0.45rem; font-size: 0.77rem; font-weight: 700; border-radius: 6px; border: 1px solid rgba(96, 165, 250, 0.45); background: #0f172a; color: #f8fafc;" />
              <span style="font-size: 0.72rem; color: #94a3b8;">Đến</span>
              <input type="date" id="matEvalToDate" value="${escapeHtml(evalData.toIso)}" onchange="window.handleMatPlanEvalDateChange()" class="font-mono" style="padding: 0.26rem 0.45rem; font-size: 0.77rem; font-weight: 700; border-radius: 6px; border: 1px solid rgba(96, 165, 250, 0.45); background: #0f172a; color: #f8fafc;" />
              <button type="button" id="btnMatPlanEvalLookup" onclick="window.handleMatPlanEvalLookup()" ${PlanEvalState.isLoading ? 'disabled' : ''} style="padding: 0.34rem 0.85rem; border-radius: 7px; font-size: 0.79rem; font-weight: 800; cursor: pointer; background: linear-gradient(135deg, #2563eb, #0284c7); color: #fff; border: 1px solid #60a5fa; box-shadow: 0 3px 10px rgba(37, 99, 235, 0.35); display: inline-flex; align-items: center; gap: 0.32rem;">
                <span>${PlanEvalState.isLoading ? '🔄' : '📥'}</span>
                <span>${PlanEvalState.isLoading ? 'Đang đồng bộ 1C...' : 'Tra Cứu'}</span>
              </button>
            </div>

            <!-- 0. Chọn WorkCell (Tất Cả / Xưởng WCA / Xưởng WCB) & Đồng bộ kho tương ứng -->
            ${renderWorkcellSelectorHtml(activeFac)}

            <!-- 1. Chọn ĐỒNG THỜI nhiều Công đoạn -->
            ${renderStageMultiSelectHtml(opts.stages)}

            <!-- 2. Chọn ĐỒNG THỜI nhiều Kho 1C (Tích chọn ngay bên cạnh Công Đoạn) -->
            ${renderWarehouseMultiSelectHtml(whMeta, activeFac)}

            <!-- 3. Group Model -->
            <div style="display: inline-flex; align-items: center; gap: 0.32rem;">
              <span style="font-size: 0.75rem; font-weight: 700; color: #cbd5e1;">📱 Group Model:</span>
              <select onchange="window.updateMatPlanEvalFilter('modelFilter', this.value)" style="padding: 0.36rem 0.55rem; border-radius: 8px; font-size: 0.77rem; font-weight: 700; background: #0f172a; color: #f8fafc; border: 1px solid rgba(100, 116, 139, 0.5); max-width: 175px; cursor: pointer;">
                <option value="ALL" ${PlanEvalState.modelFilter === 'ALL' ? 'selected' : ''}>Tất cả Model (${opts.models.length})</option>
                ${opts.models.map(md => `<option value="${escapeHtml(md)}" ${PlanEvalState.modelFilter === md ? 'selected' : ''}>${escapeHtml(md)}</option>`).join('')}
              </select>
            </div>

            <!-- 4. Last Step -->
            <div style="display: inline-flex; align-items: center; gap: 0.32rem;">
              <span style="font-size: 0.75rem; font-weight: 700; color: #cbd5e1;">🏷️ Last Step:</span>
              <select onchange="window.updateMatPlanEvalFilter('lastStepFilter', this.value)" style="padding: 0.36rem 0.55rem; border-radius: 8px; font-size: 0.77rem; font-weight: 700; background: #0f172a; color: #fbbf24; border: 1px solid rgba(245, 158, 11, 0.4); max-width: 175px; cursor: pointer;">
                <option value="ALL" ${PlanEvalState.lastStepFilter === 'ALL' ? 'selected' : ''}>Tất cả Last Step</option>
                ${opts.lastSteps.map(ls => `<option value="${escapeHtml(ls)}" ${PlanEvalState.lastStepFilter === ls ? 'selected' : ''}>${escapeHtml(ls)}</option>`).join('')}
              </select>
            </div>
          </div>

          <!-- HÀNG LỌC PHỤ: CHẾ ĐỘ XEM + TRẠNG THÁI ĐỦ/THỪA/THIẾU + LOẠI NVL + TÌM KIẾM + XUẤT FILE -->
          <div style="display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 0.55rem;">
            <div style="display: flex; flex-wrap: wrap; align-items: center; gap: 0.45rem;">
              <!-- Switcher Góc nhìn -->
              <div style="display: inline-flex; background: rgba(2, 6, 23, 0.8); padding: 0.2rem; border-radius: 8px; border: 1px solid rgba(71, 85, 105, 0.6);">
                <button type="button" onclick="window.updateMatPlanEvalFilter('viewMode', 'BY_MATERIAL')" style="padding: 0.32rem 0.7rem; border-radius: 6px; font-size: 0.75rem; font-weight: 800; cursor: pointer; border: none; ${PlanEvalState.viewMode === 'BY_MATERIAL' ? 'background: #0284c7; color: #fff;' : 'background: transparent; color: #94a3b8;'}">
                  🧱 Tổng Hợp Theo Mã NVL
                </button>
                <button type="button" onclick="window.updateMatPlanEvalFilter('viewMode', 'BY_MODEL')" style="padding: 0.32rem 0.7rem; border-radius: 6px; font-size: 0.75rem; font-weight: 800; cursor: pointer; border: none; ${PlanEvalState.viewMode === 'BY_MODEL' ? 'background: #0284c7; color: #fff;' : 'background: transparent; color: #94a3b8;'}">
                  📋 Chi Tiết Theo Model &amp; BOM
                </button>
              </div>

              <!-- Lọc Kết quả Đánh giá -->
              <select onchange="window.updateMatPlanEvalFilter('evalFilter', this.value)" style="padding: 0.36rem 0.6rem; border-radius: 8px; font-size: 0.76rem; font-weight: 700; background: #0f172a; color: #e2e8f0; border: 1px solid rgba(100, 116, 139, 0.5); cursor: pointer;">
                <option value="ALL" ${PlanEvalState.evalFilter === 'ALL' ? 'selected' : ''}>⚖️ Tất cả đánh giá (${evalData.totalUniqueMats})</option>
                <option value="SHORTAGE" ${PlanEvalState.evalFilter === 'SHORTAGE' ? 'selected' : ''}>🔴 Chỉ mã THIẾU (${evalData.shortageMatsCount})</option>
                <option value="SUFFICIENT_ALL" ${PlanEvalState.evalFilter === 'SUFFICIENT_ALL' ? 'selected' : ''}>🟢 Tất cả mã ĐỦ &amp; THỪA (${evalData.sufficientTotalCount})</option>
                <option value="ENOUGH" ${PlanEvalState.evalFilter === 'ENOUGH' ? 'selected' : ''}>🟢 Chỉ mã VỪA ĐỦ (${evalData.enoughMatsCount})</option>
                <option value="SURPLUS" ${PlanEvalState.evalFilter === 'SURPLUS' ? 'selected' : ''}>🟦 Chỉ mã THỪA / CÒN DƯ (${evalData.surplusMatsCount})</option>
              </select>

              <!-- Lọc Loại SFG / Material -->
              <select onchange="window.updateMatPlanEvalFilter('categoryFilter', this.value)" style="padding: 0.36rem 0.6rem; border-radius: 8px; font-size: 0.76rem; font-weight: 700; background: #0f172a; color: #fde047; border: 1px solid rgba(250, 204, 21, 0.35); cursor: pointer;">
                <option value="ALL" ${PlanEvalState.categoryFilter === 'ALL' ? 'selected' : ''}>🧩 SFG + Material</option>
                <option value="SFG" ${PlanEvalState.categoryFilter === 'SFG' ? 'selected' : ''}>🟨 Chỉ Bán Thành Phẩm (SFG)</option>
                <option value="MATERIAL" ${PlanEvalState.categoryFilter === 'MATERIAL' ? 'selected' : ''}>🔩 Chỉ Linh Kiện / NVL (Material)</option>
              </select>

              <!-- Sắp xếp -->
              ${PlanEvalState.viewMode === 'BY_MATERIAL' ? `
                <select onchange="window.updateMatPlanEvalFilter('sortBy', this.value)" style="padding: 0.36rem 0.6rem; border-radius: 8px; font-size: 0.76rem; font-weight: 700; background: #0f172a; color: #cbd5e1; border: 1px solid rgba(100, 116, 139, 0.5); cursor: pointer;">
                  <option value="SHORTAGE_DESC" ${PlanEvalState.sortBy === 'SHORTAGE_DESC' ? 'selected' : ''}>⬇️ Thiếu nhiều nhất lên đầu</option>
                  <option value="REQ_DESC" ${PlanEvalState.sortBy === 'REQ_DESC' ? 'selected' : ''}>⬇️ SL Cần SX cao nhất</option>
                  <option value="SURPLUS_DESC" ${PlanEvalState.sortBy === 'SURPLUS_DESC' ? 'selected' : ''}>⬇️ Thừa nhiều nhất lên đầu</option>
                  <option value="COVERAGE_ASC" ${PlanEvalState.sortBy === 'COVERAGE_ASC' ? 'selected' : ''}>⬆️ % Đáp ứng thấp nhất</option>
                  <option value="CODE_ASC" ${PlanEvalState.sortBy === 'CODE_ASC' ? 'selected' : ''}>🔤 Theo Material_Code</option>
                </select>
              ` : ''}
            </div>

            <div style="display: flex; flex-wrap: wrap; align-items: center; gap: 0.45rem; flex: 1; justify-content: flex-end; min-width: 250px;">
              <input
                type="text"
                id="matPlanEvalSearchInput"
                value="${escapeHtml(PlanEvalState.search)}"
                oninput="window.handleMatPlanEvalSearch(this.value)"
                placeholder="🔎 Tìm Mã 1C, Tên NVL, Model..."
                style="min-width: 210px; flex: 1; max-width: 300px; padding: 0.38rem 0.7rem; border-radius: 8px; font-size: 0.78rem; background: rgba(2, 6, 23, 0.85); color: #f8fafc; border: 1px solid rgba(56, 189, 248, 0.4);"
              />
              <button type="button" onclick="window.copyMatPlanEvalToClipboard()" style="padding: 0.38rem 0.72rem; border-radius: 8px; font-size: 0.75rem; font-weight: 800; cursor: pointer; background: rgba(16, 185, 129, 0.18); color: #34d399; border: 1px solid rgba(16, 185, 129, 0.45); white-space: nowrap;" title="Copy bảng kết quả đang lọc để dán thẳng vào Google Sheet / Excel">
                📋 Copy Google Sheet
              </button>
              <button type="button" onclick="window.exportMatPlanEvalCsv()" style="padding: 0.38rem 0.72rem; border-radius: 8px; font-size: 0.75rem; font-weight: 800; cursor: pointer; background: rgba(59, 130, 246, 0.18); color: #60a5fa; border: 1px solid rgba(59, 130, 246, 0.45); white-space: nowrap;">
                📥 Xuất Excel (CSV)
              </button>
            </div>
          </div>
        </div>

        <!-- KHỐI 2: DẢI THẺ KPI TỔNG HỢP KẾ HOẠCH WIP & KẾT QUẢ ĐỦ / THỪA / THIẾU -->
        <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(215px, 1fr)); gap: 0.65rem; margin-bottom: 0.9rem;">
          <!-- Card 1: Tổng hợp Kế hoạch từ WIP Control -->
          <div style="background: linear-gradient(135deg, rgba(15, 23, 42, 0.94), rgba(30, 41, 59, 0.88)); border: 1px solid rgba(59, 130, 246, 0.4); border-radius: 12px; padding: 0.75rem 0.95rem;">
            <div style="font-size: 0.71rem; font-weight: 800; color: #93c5fd; text-transform: uppercase;">📅 Kỳ Kế Hoạch (${escapeHtml(evalData.dateRangeText)})</div>
            <div class="font-mono" style="font-size: 1.18rem; font-weight: 900; color: #f87171; margin-top: 0.22rem;">
              Cần SX: ${formatNum(evalData.totalNeedProdModelsPcs)} <span style="font-size: 0.75rem; color: #cbd5e1;">pcs</span>
            </div>
            <div style="font-size: 0.72rem; color: #94a3b8; margin-top: 0.18rem;">
              KH: <strong style="color:#60a5fa;">${formatNum(evalData.wipStats.totalPlan)}</strong> • TT: <strong style="color:#34d399;">${formatNum(evalData.wipStats.totalFact)}</strong> • <strong>${evalData.deficitModelsCount}</strong>/${evalData.totalWipItems} Model âm
            </div>
          </div>

          <!-- Card 2: Tổng mã NVL tham gia -->
          <div onclick="window.updateMatPlanEvalFilter('evalFilter', 'ALL')" style="cursor: pointer; background: linear-gradient(135deg, rgba(15, 23, 42, 0.94), rgba(30, 41, 59, 0.88)); border: 1px solid ${PlanEvalState.evalFilter === 'ALL' ? '#fbbf24' : 'rgba(245, 158, 11, 0.35)'}; border-radius: 12px; padding: 0.75rem 0.95rem;">
            <div style="font-size: 0.71rem; font-weight: 800; color: #fde047; text-transform: uppercase;">🧱 Tổng Mã NVL Cần Dùng</div>
            <div class="font-mono" style="font-size: 1.22rem; font-weight: 900; color: #fbbf24; margin-top: 0.22rem;">
              ${formatNum(evalData.totalUniqueMats)} <span style="font-size: 0.75rem; color: #cbd5e1;">mã 1C</span>
            </div>
            <div style="font-size: 0.72rem; color: #94a3b8; margin-top: 0.18rem;">
              Kho: <strong style="color:#6ee7b7;">${escapeHtml(whMeta.shortLabel)}</strong>${inv1CDisp ? ` • 1C: <strong style="color:#22d3ee;">${escapeHtml(inv1CDisp)}</strong>` : ''}
            </div>
          </div>

          <!-- Card 3: Mã THIẾU NVL -->
          <div onclick="window.updateMatPlanEvalFilter('evalFilter', 'SHORTAGE')" style="cursor: pointer; background: linear-gradient(135deg, rgba(69, 10, 10, 0.55), rgba(15, 23, 42, 0.92)); border: 1.5px solid ${PlanEvalState.evalFilter === 'SHORTAGE' ? '#f87171' : 'rgba(239, 68, 68, 0.45)'}; border-radius: 12px; padding: 0.75rem 0.95rem;">
            <div style="font-size: 0.71rem; font-weight: 800; color: #fca5a5; text-transform: uppercase;">🔴 Mã NVL THIẾU (Có &lt; Cần)</div>
            <div class="font-mono" style="font-size: 1.22rem; font-weight: 900; color: #f87171; margin-top: 0.22rem;">
              ${formatNum(evalData.shortageMatsCount)} <span style="font-size: 0.75rem; color: #fecaca;">mã thiếu</span>
            </div>
            <div style="font-size: 0.72rem; color: #fca5a5; margin-top: 0.18rem;">
              Tổng lượng thiếu: <strong>-${formatNum(evalData.totalShortagePcs)}</strong> (Bấm để lọc)
            </div>
          </div>

          <!-- Card 4: Mã ĐỦ & THỪA -->
          <div onclick="window.updateMatPlanEvalFilter('evalFilter', 'SUFFICIENT_ALL')" style="cursor: pointer; background: linear-gradient(135deg, rgba(6, 78, 59, 0.45), rgba(15, 23, 42, 0.92)); border: 1.5px solid ${PlanEvalState.evalFilter === 'SUFFICIENT_ALL' ? '#34d399' : 'rgba(16, 185, 129, 0.45)'}; border-radius: 12px; padding: 0.75rem 0.95rem;">
            <div style="font-size: 0.71rem; font-weight: 800; color: #6ee7b7; text-transform: uppercase;">🟢 Mã ĐỦ &amp; THỪA (Có ≥ Cần)</div>
            <div class="font-mono" style="font-size: 1.22rem; font-weight: 900; color: #34d399; margin-top: 0.22rem;">
              ${formatNum(evalData.sufficientTotalCount)} <span style="font-size: 0.75rem; color: #a7f3d0;">mã đạt</span>
            </div>
            <div style="font-size: 0.72rem; color: #a7f3d0; margin-top: 0.18rem;">
              Vừa đủ: <strong>${evalData.enoughMatsCount}</strong> • Thừa (còn dư): <strong>${evalData.surplusMatsCount}</strong>
            </div>
          </div>

          <!-- Card 5: Khả năng chạy đủ bộ theo Model -->
          <div style="background: linear-gradient(135deg, rgba(15, 23, 42, 0.94), rgba(30, 41, 59, 0.88)); border: 1px solid rgba(168, 85, 247, 0.4); border-radius: 12px; padding: 0.75rem 0.95rem;">
            <div style="font-size: 0.71rem; font-weight: 800; color: #d8b4fe; text-transform: uppercase;">🚦 Đánh Giá Theo Model Âm</div>
            <div class="font-mono" style="font-size: 1.15rem; font-weight: 900; color: #e9d5ff; margin-top: 0.22rem;">
              <span style="color:#34d399;">${evalData.readyModelsCount} Đủ</span> / <span style="color:#f87171;">${evalData.blockedModelsCount} Thiếu</span>
            </div>
            <div style="font-size: 0.72rem; color: #94a3b8; margin-top: 0.18rem;">
              ${evalData.modelsWithoutBomCount > 0
                ? `<span style="color:#fbbf24;">⚠️ ${evalData.modelsWithoutBomCount} Model chưa có BOM</span>`
                : `100% Model âm (${evalData.deficitModelsCount}) đều có đủ định mức BOM`}
            </div>
          </div>
        </div>

        <!-- KHỐI 3: BẢNG KẾT QUẢ CHI TIẾT -->
        ${PlanEvalState.viewMode === 'BY_MODEL'
          ? renderByModelTableHtml(evalData, whMeta)
          : renderByMaterialTableHtml(evalData, whMeta)}
      </div>
    `;

    return sectionHtml;
  }

  function rerenderParentView(preserveSearchFocus = false, preserveWhSearchFocus = false, preserveStageSearchFocus = false) {
    let caret = null;
    let whCaret = null;
    let stgCaret = null;
    if (preserveSearchFocus) {
      const inp = document.getElementById('matPlanEvalSearchInput');
      if (inp) {
        caret = typeof inp.selectionStart === 'number' ? inp.selectionStart : inp.value.length;
      }
    }
    if (preserveWhSearchFocus) {
      const wInp = document.getElementById('matEvalWhSearchInput');
      if (wInp) {
        whCaret = typeof wInp.selectionStart === 'number' ? wInp.selectionStart : wInp.value.length;
      }
    }
    if (preserveStageSearchFocus) {
      const sInp = document.getElementById('matEvalStageSearchInput');
      if (sInp) {
        stgCaret = typeof sInp.selectionStart === 'number' ? sInp.selectionStart : sInp.value.length;
      }
    }
    if (typeof window.renderMaterialManagementView === 'function') {
      window.renderMaterialManagementView();
    }
    if (preserveSearchFocus) {
      const inp2 = document.getElementById('matPlanEvalSearchInput');
      if (inp2) {
        inp2.focus();
        if (caret !== null) {
          try { inp2.setSelectionRange(caret, caret); } catch (e) {}
        }
      }
    }
    if (preserveWhSearchFocus) {
      const wInp2 = document.getElementById('matEvalWhSearchInput');
      if (wInp2) {
        wInp2.focus();
        if (whCaret !== null) {
          try { wInp2.setSelectionRange(whCaret, whCaret); } catch (e) {}
        }
      }
    }
    if (preserveStageSearchFocus) {
      const sInp2 = document.getElementById('matEvalStageSearchInput');
      if (sInp2) {
        sInp2.focus();
        if (stgCaret !== null) {
          try { sInp2.setSelectionRange(stgCaret, stgCaret); } catch (e) {}
        }
      }
    }
  }

  function reloadScriptTag(srcBase) {
    return new Promise((resolve) => {
      try {
        const s = document.createElement('script');
        s.src = `${srcBase}?t=${Date.now()}`;
        s.onload = () => resolve(true);
        s.onerror = () => resolve(false);
        document.head.appendChild(s);
      } catch (e) {
        resolve(false);
      }
    });
  }

  // ==========================================================================
  // WINDOW HANDLERS
  // ==========================================================================
  window.renderMaterialPlanEvalSection = renderMaterialPlanEvalSection;
  window._computeMatPlanEvaluation = computePlanEvaluation;

  window.setMatPlanEvalWorkcell = function (factory) {
    if (!['ALL', 'WCA', 'WCB'].includes(factory)) factory = 'ALL';
    if (window.AppStore) {
      if (window.AppStore.appVersion !== 'V01' && factory !== 'ALL') {
        if (typeof window.handleVersionSwitch === 'function') {
          window.handleVersionSwitch('V01');
        } else if (typeof window.AppStore.setAppVersion === 'function') {
          window.AppStore.setAppVersion('V01');
        }
      }
      if (typeof window.AppStore.setFactoryFilter === 'function') {
        window.AppStore.setFactoryFilter(factory);
      }
    }

    // Đồng bộ nút chọn Xưởng trên toàn trang
    document.querySelectorAll('.factory-filter-btn-group .btn-mode, #factoryFilterGroup .btn-mode').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.factory === factory);
    });

    // Tự động chọn danh sách kho 1C tương ứng theo quy tắc tập trung WC A & WC B
    const groups = getAllDiscoveredWarehouses();
    if (factory === 'WCA') {
      PlanEvalState.selectedWarehouses = [...groups.wca];
      PlanEvalState.warehouseMode = 'WCA_ALL';
    } else if (factory === 'WCB') {
      PlanEvalState.selectedWarehouses = [...groups.wcb];
      PlanEvalState.warehouseMode = 'WCB_ALL';
    } else {
      PlanEvalState.selectedWarehouses = [...groups.wca, ...groups.wcb];
      PlanEvalState.warehouseMode = 'ALL';
    }

    PlanEvalState.modelFilter = 'ALL';
    PlanEvalState.lastStepFilter = 'ALL';
    PlanEvalState.whDropdownOpen = false;
    PlanEvalState.stageDropdownOpen = false;

    if (typeof window.renderDataMassView === 'function') {
      try { window.renderDataMassView(); } catch (e) {}
    }
    rerenderParentView(false);

    if (window.showToast) {
      const msgMap = {
        'ALL': `⭐ Đã chọn Tất Cả (WC A + WC B) • Tự động tích ${groups.wca.length + groups.wcb.length} kho WCA & WCB`,
        'WCA': `🏢 Đã chọn Xưởng WCA • Tự động tích ${groups.wca.length} kho WCA (A workcell)`,
        'WCB': `🏭 Đã chọn Xưởng WCB • Tự động tích ${groups.wcb.length} kho WCB (B workcell)`
      };
      window.showToast('info', msgMap[factory] || `Đã chọn ${factory}`);
    }
  };

  window.updateMatPlanEvalFilter = function (key, val) {
    PlanEvalState[key] = val;
    if (key === 'stageFilter') {
      PlanEvalState.selectedStages = parseStagesFromFilter(val);
      PlanEvalState.modelFilter = 'ALL';
      PlanEvalState.lastStepFilter = 'ALL';
    }
    rerenderParentView(false);
  };

  // --- Multi-select Công Đoạn ---
  window.toggleMatEvalStageDropdown = function (ev, forceState) {
    if (ev && typeof ev.stopPropagation === 'function') ev.stopPropagation();
    const next = typeof forceState === 'boolean' ? forceState : !PlanEvalState.stageDropdownOpen;
    PlanEvalState.stageDropdownOpen = next;
    if (next) PlanEvalState.whDropdownOpen = false;
    rerenderParentView(false);
    if (next) {
      setTimeout(() => {
        const sInp = document.getElementById('matEvalStageSearchInput');
        if (sInp) sInp.focus();
      }, 20);
    }
  };

  window.toggleMatEvalStageCheckbox = function (stageName) {
    if (!stageName) return;
    if (!Array.isArray(PlanEvalState.selectedStages)) {
      PlanEvalState.selectedStages = [];
    }
    const idx = PlanEvalState.selectedStages.indexOf(stageName);
    if (idx !== -1) {
      PlanEvalState.selectedStages.splice(idx, 1);
    } else {
      PlanEvalState.selectedStages.push(stageName);
    }
    syncLegacyStageFilterFromSelected();
    PlanEvalState.modelFilter = 'ALL';
    PlanEvalState.lastStepFilter = 'ALL';
    PlanEvalState.stageDropdownOpen = true;
    rerenderParentView(false);
  };

  window.setMatEvalStagePreset = function (preset) {
    const opts = getDistinctFilterOptions();
    const allStages = Array.isArray(opts.stages) ? opts.stages : [];
    if (preset === 'ALL' || preset === 'CLEAR') {
      PlanEvalState.selectedStages = [];
    } else if (preset === 'CORE_ASM') {
      PlanEvalState.selectedStages = allStages.filter(st => {
        const up = st.toUpperCase();
        return up === 'ASSEMBLY' || up === 'HARD TEST' || up === 'PKG' || up === 'COM PKG';
      });
    } else if (preset === 'OPTICS') {
      PlanEvalState.selectedStages = allStages.filter(st => {
        const up = st.toUpperCase();
        return up.includes('OPTICS') || up === 'FOCUS';
      });
    } else if (preset === 'SMT_DIP') {
      PlanEvalState.selectedStages = allStages.filter(st => {
        const up = st.toUpperCase();
        return up.includes('SMD') || up.includes('SMT') || up.includes('DIP');
      });
    }
    syncLegacyStageFilterFromSelected();
    PlanEvalState.modelFilter = 'ALL';
    PlanEvalState.lastStepFilter = 'ALL';
    PlanEvalState.stageDropdownOpen = true;
    rerenderParentView(false);
  };

  window.handleMatEvalStageSearch = function (val) {
    PlanEvalState.stageSearchText = val;
    PlanEvalState.stageDropdownOpen = true;
    rerenderParentView(false, false, true);
  };

  // --- Multi-select Kho 1C ---
  window.toggleMatEvalWhDropdown = function (ev, forceState) {
    if (ev && typeof ev.stopPropagation === 'function') ev.stopPropagation();
    const next = typeof forceState === 'boolean' ? forceState : !PlanEvalState.whDropdownOpen;
    PlanEvalState.whDropdownOpen = next;
    if (next) PlanEvalState.stageDropdownOpen = false;
    rerenderParentView(false);
    if (next) {
      setTimeout(() => {
        const wInp = document.getElementById('matEvalWhSearchInput');
        if (wInp) wInp.focus();
      }, 20);
    }
  };

  window.toggleMatEvalWarehouseCheckbox = function (whName) {
    if (!whName) return;
    if (!Array.isArray(PlanEvalState.selectedWarehouses)) {
      PlanEvalState.selectedWarehouses = [];
    }
    const idx = PlanEvalState.selectedWarehouses.indexOf(whName);
    if (idx !== -1) {
      PlanEvalState.selectedWarehouses.splice(idx, 1);
    } else {
      PlanEvalState.selectedWarehouses.push(whName);
    }
    PlanEvalState.whDropdownOpen = true;
    rerenderParentView(false);
  };

  window.setMatEvalWhPreset = function (preset) {
    const groups = getAllDiscoveredWarehouses();
    const curFac = getActiveWorkcell();
    if (preset === 'ALL' || preset === 'CLEAR') {
      PlanEvalState.selectedWarehouses = [];
      PlanEvalState.warehouseMode = 'ALL';
    } else if (preset === 'WC_AB_CHECK') {
      PlanEvalState.selectedWarehouses = [...groups.wca, ...groups.wcb];
      PlanEvalState.warehouseMode = 'ALL';
    } else if (preset === 'USABLE_CHECK') {
      const pool = curFac === 'WCA' ? groups.wca : (curFac === 'WCB' ? groups.wcb : groups.all);
      PlanEvalState.selectedWarehouses = pool.filter(wn => !/defect|disposal|shortage|surplus|rtv|lost|blocking|clarification|samples/i.test(wn));
      PlanEvalState.warehouseMode = 'USABLE_ALL';
    } else if (preset === 'STAGE_CHECK') {
      const stages = (Array.isArray(PlanEvalState.selectedStages) && PlanEvalState.selectedStages.length > 0)
        ? PlanEvalState.selectedStages
        : ['ALL'];
      const wcPool = curFac === 'WCA' ? groups.wca : (curFac === 'WCB' ? groups.wcb : [...groups.wca, ...groups.wcb]);
      const matched = wcPool.filter(wn => isStageMatchingWarehouse(wn, stages));
      PlanEvalState.selectedWarehouses = matched.length > 0 ? matched : groups.all.filter(wn => isStageMatchingWarehouse(wn, stages));
      PlanEvalState.warehouseMode = 'STAGE_ONLY';
    } else if (preset === 'WCA_CHECK') {
      PlanEvalState.selectedWarehouses = [...groups.wca];
      PlanEvalState.warehouseMode = 'WCA_ALL';
    } else if (preset === 'WCB_CHECK') {
      PlanEvalState.selectedWarehouses = [...groups.wcb];
      PlanEvalState.warehouseMode = 'WCB_ALL';
    }
    PlanEvalState.whDropdownOpen = true;
    rerenderParentView(false);
  };

  window.handleMatEvalWhSearch = function (val) {
    PlanEvalState.whSearchText = val;
    PlanEvalState.whDropdownOpen = true;
    rerenderParentView(false, true, false);
  };

  if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
    document.addEventListener('click', (e) => {
      let changed = false;
      if (PlanEvalState.whDropdownOpen) {
        const wrap = document.getElementById('matEvalWhPickerWrap');
        if (wrap && !wrap.contains(e.target)) {
          PlanEvalState.whDropdownOpen = false;
          changed = true;
        }
      }
      if (PlanEvalState.stageDropdownOpen) {
        const stgWrap = document.getElementById('matEvalStagePickerWrap');
        if (stgWrap && !stgWrap.contains(e.target)) {
          PlanEvalState.stageDropdownOpen = false;
          changed = true;
        }
      }
      if (changed) {
        rerenderParentView(false);
      }
    });
  }

  window.handleMatPlanEvalSearch = function (val) {
    PlanEvalState.search = val;
    rerenderParentView(true);
  };

  window.handleMatPlanEvalDateChange = function () {
    const fEl = document.getElementById('matEvalFromDate');
    const tEl = document.getElementById('matEvalToDate');
    if (fEl && fEl.value) PlanEvalState.fromDate = fEl.value;
    if (tEl && tEl.value) PlanEvalState.toDate = tEl.value;
    if (PlanEvalState.fromDate > PlanEvalState.toDate) {
      const tmp = PlanEvalState.fromDate;
      PlanEvalState.fromDate = PlanEvalState.toDate;
      PlanEvalState.toDate = tmp;
    }
    rerenderParentView(false);
  };

  window.setMatPlanEvalQuickRange = function (mode) {
    const r = getDefaultFactoryWeekToTodayRange();
    if (mode === 'FULL_WEEK') {
      PlanEvalState.fromDate = r.fromDate;
      PlanEvalState.toDate = r.weekEndDate || r.toDate;
    } else {
      PlanEvalState.fromDate = r.fromDate;
      PlanEvalState.toDate = r.toDate;
    }
    rerenderParentView(false);
  };

  window.toggleMatPlanEvalFullscreen = function () {
    if (typeof window.toggleAppGlobalFullscreen === 'function') {
      PlanEvalState.isFullscreen = window.toggleAppGlobalFullscreen();
    } else {
      PlanEvalState.isFullscreen = !PlanEvalState.isFullscreen;
    }
    rerenderParentView(false);
  };

  function exitMatEvalFullscreenSilently() {
    if (typeof window.toggleAppGlobalFullscreen === 'function' && window.isAppGlobalFullscreen()) {
      window.toggleAppGlobalFullscreen(false);
    }
    PlanEvalState.isFullscreen = false;
  }

  window.syncMatPlanEvalFromWipTab = function () {
    if (window.WipStore) {
      if (window.WipStore.fromDate) PlanEvalState.fromDate = toIsoDate(window.WipStore.fromDate);
      if (window.WipStore.toDate) PlanEvalState.toDate = toIsoDate(window.WipStore.toDate);
      if (window.WipStore.stageFilter) {
        PlanEvalState.selectedStages = parseStagesFromFilter(window.WipStore.stageFilter);
        syncLegacyStageFilterFromSelected();
      }
      if (window.WipStore.modelFilter) PlanEvalState.modelFilter = window.WipStore.modelFilter;
      if (window.WipStore.lastStepFilter) PlanEvalState.lastStepFilter = window.WipStore.lastStepFilter;
      if (window.WipStore.warehouseFilter) {
        PlanEvalState.selectedWarehouses = [];
        PlanEvalState.warehouseMode = window.WipStore.warehouseFilter || 'ALL';
      }
      if (window.showToast) {
        window.showToast('success', `🔗 Đã đồng bộ bộ lọc từ Tab WIP Control (${toVnDate(PlanEvalState.fromDate)} → ${toVnDate(PlanEvalState.toDate)} • ${PlanEvalState.stageFilter})!`);
      }
      rerenderParentView(false);
    }
  };

  window.toggleMatPlanEvalExpand = function (matKey) {
    if (!matKey) return;
    if (PlanEvalState.expandedMatKeys[matKey]) {
      delete PlanEvalState.expandedMatKeys[matKey];
    } else {
      PlanEvalState.expandedMatKeys[matKey] = true;
    }
    rerenderParentView(false);
  };

  window.jumpFromPlanEvalToLookup = function (code) {
    if (!code) return;
    exitMatEvalFullscreenSilently();
    if (window.MaterialMgmtState) {
      window.MaterialMgmtState.activeSubFunc = 'lookup';
      try { localStorage.setItem('AJAX_MAT_ACTIVE_SUBFUNC_V1', 'lookup'); } catch (e) {}
    }
    if (typeof window.selectMaterialByCode === 'function') {
      window.selectMaterialByCode(code);
    } else {
      rerenderParentView(false);
    }
  };

  /**
   * Ấn nút "Tra Cứu": Đồng bộ Google Sheets & Tồn hệ thống 1C mới nhất rồi tính toán Đủ / Thừa / Thiếu
   */
  window.handleMatPlanEvalLookup = async function () {
    const fEl = document.getElementById('matEvalFromDate');
    const tEl = document.getElementById('matEvalToDate');
    if (fEl && fEl.value) PlanEvalState.fromDate = fEl.value;
    if (tEl && tEl.value) PlanEvalState.toDate = tEl.value;
    if (PlanEvalState.fromDate > PlanEvalState.toDate) {
      const tmp = PlanEvalState.fromDate;
      PlanEvalState.fromDate = PlanEvalState.toDate;
      PlanEvalState.toDate = tmp;
    }

    PlanEvalState.isLoading = true;
    rerenderParentView(false);

    let syncMeta = null;
    try {
      const isGitHubPages = typeof window !== 'undefined' && window.location && /\.github\.io$/i.test(window.location.hostname || '');
      if (!isGitHubPages && typeof fetch === 'function') {
        const resp = await fetch('/api/sync?t=' + Date.now(), { method: 'GET', cache: 'no-store' });
        if (resp && resp.ok) {
          syncMeta = await resp.json();
          if (syncMeta && syncMeta.success) {
            await Promise.all([
              reloadScriptTag('js/inventory-1c-data.js'),
              reloadScriptTag('js/bom-data.js'),
              reloadScriptTag('js/mass-history-data.js'),
              reloadScriptTag('js/datamass-data.js')
            ]);

            if (window.AppStore) {
              const activeVer = window.AppStore.appVersion || 'V00';
              const freshDm = (activeVer === 'V01' && window.DATAMASS_DATA_V01)
                ? window.DATAMASS_DATA_V01
                : (window.DATAMASS_DATA_V00 || window.DEFAULT_DATAMASS_DATA);
              if (freshDm && typeof window.AppStore.updateLiveCloudData === 'function') {
                window.AppStore.updateLiveCloudData({ dataMass: freshDm });
              } else if (typeof window.AppStore.applyActiveVersionData === 'function') {
                window.AppStore.applyActiveVersionData();
              }
            }
          }
        } else if (window.SyncService && typeof window.SyncService.fetchLiveData === 'function') {
          await window.SyncService.fetchLiveData(true);
        }
      } else if (window.SyncService && typeof window.SyncService.fetchLiveData === 'function') {
        await window.SyncService.fetchLiveData(true);
      }

      if (window._MaterialMgmtHelpers && typeof window._MaterialMgmtHelpers.ensureMaterialIndex === 'function') {
        window._MaterialMgmtHelpers.ensureMaterialIndex(true);
      }
      PlanEvalState.lastLookupAt = new Date().toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
    } catch (err) {
      console.warn('MatPlanEval lookup fallback:', err);
    } finally {
      PlanEvalState.isLoading = false;
      rerenderParentView(false);
      const ev = computePlanEvaluation();
      if (window.showToast && ev) {
        window.showToast(
          'success',
          `✅ Đã tra cứu Tồn 1C & Đánh giá KH (${toVnDate(ev.fromIso)} → ${toVnDate(ev.toIso)}): ${ev.sufficientTotalCount} mã Đủ/Thừa • ${ev.shortageMatsCount} mã Thiếu!`
        );
      }
    }
  };

  function buildExportTsvRows() {
    const ev = computePlanEvaluation();
    if (!ev) return { header: [], rows: [], summary: null };
    const whMeta = resolveWarehouseMeta(PlanEvalState.warehouseMode);

    if (PlanEvalState.viewMode === 'BY_MODEL') {
      const header = [
        'STT', 'Công Đoạn', 'Group Model', 'Model (Mã 1C)', 'Spec Code', 'Last Step',
        'Kế Hoạch', 'Thực Tế', 'Chênh Lệch (GAP)', 'SL Model Cần SX',
        'Material_Code', 'Nomenclature', 'Loại', 'Quantity (ĐM)',
        'SL NVL Cần (Model này)', 'Tổng SL NVL Cần (Toàn KH)',
        `Tồn 1C (${whMeta.shortLabel})`, 'Thừa / Thiếu (Có - Tổng Cần)', 'Đánh Giá'
      ];
      const rows = [];
      ev.filteredModels.forEach((it, idx) => {
        it.matRows.forEach(r => {
          const statusLabel = r.globalEval.status === 'SHORTAGE'
            ? `THIẾU (-${r.globalEval.shortageQty})`
            : (r.globalEval.status === 'ENOUGH' ? 'VỪA ĐỦ' : `ĐỦ - THỪA (+${r.globalEval.surplusQty})`);
          rows.push([
            idx + 1, it.stage, it.model, it.productName1C, it.specCode, it.lastStep,
            it.planQty, it.factQty, it.gapQty, it.needProdQty,
            r.code9, r.nomenclature, r.isSfg ? 'SFG' : 'Material', r.qtyPerUnit,
            r.reqForModel, r.totalReqQty, r.availQty, r.globalEval.diffQty, statusLabel
          ]);
        });
      });
      return { header, rows, summary: ev };
    }

    const header = [
      'STT', 'Material_Code', 'Tên Nguyên Vật Liệu (Nomenclature)', 'Loại',
      'Số Model Cần Dùng', 'Danh Sách Model',
      'SL NVL Cần SX', `Tồn 1C (${whMeta.shortLabel})`, 'Tổng Tồn 1C Toàn Hệ Thống',
      'Thừa / Thiếu (Có - Cần)', 'Đánh Giá', '% Đáp Ứng'
    ];
    const rows = ev.filteredMaterials.map((m, idx) => {
      const statusLabel = m.evalInfo.status === 'SHORTAGE'
        ? `THIẾU (-${m.evalInfo.shortageQty})`
        : (m.evalInfo.status === 'ENOUGH' ? 'VỪA ĐỦ (100%)' : `ĐỦ SX - THỪA (+${m.evalInfo.surplusQty})`);
      const modelsStr = m.modelUsages.map(u => `${u.productName1C} (Cần ${u.reqForModel})`).join('; ');
      return [
        idx + 1,
        m.code9,
        m.nomenclature,
        m.category,
        m.modelUsages.length,
        modelsStr,
        m.totalReqQty,
        m.availQty,
        m.stockInfo.total1C,
        m.evalInfo.diffQty,
        statusLabel,
        `${m.evalInfo.coveragePct.toFixed(1)}%`
      ];
    });
    return { header, rows, summary: ev };
  }

  window.copyMatPlanEvalToClipboard = function () {
    const { header, rows } = buildExportTsvRows();
    if (!rows.length) {
      if (window.showToast) window.showToast('warning', 'Không có dữ liệu để copy!');
      return;
    }
    const tsv = [header.join('\t'), ...rows.map(r => r.join('\t'))].join('\n');
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(tsv).then(() => {
        if (window.showToast) window.showToast('success', `📋 Đã copy ${rows.length} dòng Đánh Giá KH SX (dán trực tiếp vào Google Sheet / Excel)!`);
      }).catch(() => {});
    }
  };

  window.exportMatPlanEvalCsv = function () {
    const { header, rows, summary } = buildExportTsvRows();
    if (!rows.length) {
      if (window.showToast) window.showToast('warning', 'Không có dữ liệu để xuất file!');
      return;
    }
    const csvEscape = (v) => {
      const s = String(v == null ? '' : v);
      if (/[",\n\r]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
      return s;
    };
    const csvContent = '\uFEFF' + [header.map(csvEscape).join(','), ...rows.map(r => r.map(csvEscape).join(','))].join('\r\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `Danh_Gia_NVL_Ke_Hoach_${summary.fromIso}_${summary.toIso}_${PlanEvalState.stageFilter}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  // Tự động cập nhật lại bảng Đánh Giá Kế Hoạch khi người dùng đổi V00/V01, WCA/WCB hoặc có đồng bộ mới
  if (window.AppStore && typeof window.AppStore.subscribe === 'function') {
    window.AppStore.subscribe(() => {
      try {
        if (!window.MaterialMgmtState || window.MaterialMgmtState.activeSubFunc !== 'plan_eval') return;
        const sec = typeof document !== 'undefined' ? document.getElementById('tab-material-mgmt') : null;
        if (!sec || !sec.classList.contains('active')) return;
        const activeEl = document.activeElement;
        if (activeEl && activeEl.id === 'matPlanEvalSearchInput') return;
        if (typeof window.renderMaterialManagementView === 'function') {
          window.renderMaterialManagementView('materialManagementContainer');
        }
      } catch (e) {}
    });
  }
})();
