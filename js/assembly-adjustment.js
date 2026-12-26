/**
 * ====================================================================
 * KẾ HOẠCH ĐIỀU CHỈNH OVERTIME (ĐA CÔNG ĐOẠN - MULTI-PROCESS OVERTIME PLANNING)
 * ====================================================================
 * - Đồng bộ 100% với dữ liệu phần "1. TÌNH TRẠNG NHÂN LỰC & CÂN ĐỐI CA"
 * - Hỗ trợ lập kế hoạch điều chỉnh làm thêm (OT) cho tất cả các công đoạn:
 *   + ASSEMBLY (12 Lines: 1A, 2A, 3A, 1B, 2B, 3B, 1C, 2C, 3C, 1D, 2D, 3D)
 *   + HARD TEST (8 Lines: 1A, 2A, 1B, 2B, 1C, 2C, 1D, 2D)
 *   + OPTICS ASM, A IMP ASM, FOCUS, LONG TEST, TEST ROOM, QC, PKG, COM PKG, COM PKG AUTO, MB
 * - BỐ TRÍ THỨ TỰ BẢNG TỐI ƯU THEO YÊU CẦU:
 *   + Đưa 4 hàng chỉ số (Chênh Lệch / Ca, Chênh Lệch / Ngày, Số Line OT, Số Người OT) lên trên,
 *     ngay bên dưới hàng "2b. Thực Tế Có Số Line"
 *   + Các dòng Line chi tiết hiển thị bên dưới khối chỉ tiêu tổng quan
 * - CHỨC NĂNG CHỌN CÔNG ĐOẠN LINH HOẠT TRỰC TIẾP TRÊN THANH TIÊU ĐỀ
 * - ĐỊNH MỨC & CẤU HÌNH:
 *   + Số người từng Line lấy theo dữ liệu "Cấu Hình Line & Định Mức Nhân Lực" (window.MANPOWER_MASTER_DATA)
 *   + Đồng bộ Line Hành Chính (3D) theo cấu hình workShift (Ca Ngày) và workingDays (T2-T6)
 * - QUY TẮC AN TOÀN LAO ĐỘNG: 1 Line không được làm việc liên tục > 5 ngày (Bao gồm ca chính + ca OT)
 * - TÍCH HỢP CỘT TỔNG CỘNG Ở BÊN TRÁI (Cạnh Cột 1):
 *   + Hiển thị "OT X" (Ví dụ: OT 1, OT 2), nếu 0 OT thì để trống
 * - HEADER ĐƠN GIẢN CHUẨN CONCEPT (KÍP VÀNG / NGÀY / CA DAY-NIGHT)
 *   + Đóng băng từ hàng CA trở xuống và đóng băng cột TỔNG
 * - CHỨC NĂNG LẬP KẾ HOẠCH & ĐỒNG BỘ ĐA NGƯỜI DÙNG:
 *   + Người lập Plan, Ngày lập Plan, Lưu Tạm, Hoàn Thành, Đồng Bộ Plan, Lịch Sử Plan
 */

(function() {
  'use strict';

  // ====================================================================
  // 1. CẤU HÌNH CÁC CÔNG ĐOẠN SẢN XUẤT (STAGE CONFIGURATIONS)
  // ====================================================================
  const STAGE_CONFIGS = {
    'ASSEMBLY': {
      id: 'ASSEMBLY',
      name: '🔧 ASSEMBLY',
      shortName: 'Assembly',
      lines: [
        '1A', '2A', '3A',
        '1B', '2B', '3B',
        '1C', '2C', '3C',
        '1D', '2D', '3D'
      ],
      standardStaffing: 14.0,
      standardTotal: 19.0,
      hasHcLine: false,
      hcLineId: null
    },
    'HARD TEST': {
      id: 'HARD TEST',
      name: '🔬 HARD TEST',
      shortName: 'Hard Test',
      lines: ['1A', '2A', '1B', '2B', '1C', '2C', '1D', '2D'],
      standardStaffing: 12.0,
      standardTotal: 13.0,
      hasHcLine: false
    },
    'OPTICS ASM': {
      id: 'OPTICS ASM',
      name: '🔭 OPTICS ASM',
      shortName: 'Optics ASM',
      lines: ['1A', '1B', '1C', '1D'],
      standardStaffing: 3.0,
      standardTotal: 3.0,
      hasHcLine: false
    },
    'A IMP ASM': {
      id: 'A IMP ASM',
      name: '⚙️ A IMP ASM',
      shortName: 'A Imp ASM',
      lines: ['1A', '1B', '1C', '1D'],
      standardStaffing: 2.0,
      standardTotal: 2.0,
      hasHcLine: false
    },
    'FOCUS': {
      id: 'FOCUS',
      name: '🎯 FOCUS',
      shortName: 'Focus',
      lines: ['1A', '1B', '1C', '1D'],
      standardStaffing: 3.0,
      standardTotal: 3.0,
      hasHcLine: false
    },
    'LONG TEST': {
      id: 'LONG TEST',
      name: '⏱️ LONG TEST',
      shortName: 'Long Test',
      lines: ['1A', '1B', '1C', '1D'],
      standardStaffing: 3.0,
      standardTotal: 3.0,
      hasHcLine: false
    },
    'TEST ROOM': {
      id: 'TEST ROOM',
      name: '🌡️ TEST ROOM',
      shortName: 'Test Room',
      lines: ['1A', '1B', '1C', '1D'],
      standardStaffing: 3.0,
      standardTotal: 3.0,
      hasHcLine: false
    },
    'QC': {
      id: 'QC',
      name: '🔍 QC',
      shortName: 'QC',
      lines: ['1A', '2A', '1B', '2B', '1C', '2C', '1D', '2D'],
      standardStaffing: 7.0,
      standardTotal: 8.0,
      hasHcLine: false
    },
    'PKG': {
      id: 'PKG',
      name: '📦 PKG',
      shortName: 'PKG',
      lines: ['1A', '2A', '1B', '2B', '1C', '2C', '1D', '2D'],
      standardStaffing: 9.0,
      standardTotal: 10.0,
      hasHcLine: false
    },
    'COM PKG': {
      id: 'COM PKG',
      name: '📦 COM PKG',
      shortName: 'COM PKG',
      lines: ['1A', '1B', '1C', '1D'],
      standardStaffing: 4.0,
      standardTotal: 5.0,
      hasHcLine: false
    },
    'COM PKG AUTO': {
      id: 'COM PKG AUTO',
      name: '🤖 COM PKG AUTO',
      shortName: 'COM PKG AUTO',
      lines: ['1A', '1B', '1C', '1D'],
      standardStaffing: 3.0,
      standardTotal: 4.0,
      hasHcLine: false
    },
    'MB': {
      id: 'MB',
      name: '💻 MB',
      shortName: 'MB',
      lines: ['1A', '1B', '1C', '1D'],
      standardStaffing: 3.0,
      standardTotal: 3.0,
      hasHcLine: false
    }
  };

  const DEFAULT_STAGE = 'ASSEMBLY';
  const SELECTED_STAGE_KEY = 'AJAX_OVERTIME_ADJ_SELECTED_STAGE';
  const COLLAPSED_KEY = 'AJAX_ASSEMBLY_ADJUSTMENT_COLLAPSED';
  const DATE_VIEW_KEY = 'AJAX_ASSEMBLY_ADJUSTMENT_DATE_VIEW';
  const PLANNER_KEY = 'AJAX_ASSEMBLY_ADJ_PLANNER';
  const PLAN_DATE_KEY = 'AJAX_ASSEMBLY_ADJ_DATE';
  const HISTORY_KEY = 'AJAX_ASSEMBLY_ADJ_HISTORY';
  const LATEST_SYNC_KEY = 'AJAX_ASSEMBLY_ADJ_LATEST_SYNC';
  const DRAFT_TS_KEY = 'AJAX_ASSEMBLY_ADJ_DRAFT_TS';
  const LAST_REMOTE_ID_KEY = 'AJAX_ASSEMBLY_ADJ_LAST_REMOTE_ID';
  const FROM_DATE_KEY = 'AJAX_OVERTIME_ADJ_FROM_DATE';
  const TO_DATE_KEY = 'AJAX_OVERTIME_ADJ_TO_DATE';

  function shortenYear26(str) {
    if (str === null || str === undefined) return '';
    return String(str).replace(/\/20(\d{2})\b/g, '/$1').replace(/\b20(\d{2})-/g, '$1-');
  }

  function generateDateRange(fromIso, toIso) {
    const startNorm = normalizeDateKey(fromIso);
    const endNorm = normalizeDateKey(toIso);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(startNorm) || !/^\d{4}-\d{2}-\d{2}$/.test(endNorm)) return [];
    const sp = startNorm.split('-').map(Number);
    const ep = endNorm.split('-').map(Number);
    const dStart = new Date(sp[0], sp[1] - 1, sp[2]);
    const dEnd = new Date(ep[0], ep[1] - 1, ep[2]);
    if (isNaN(dStart.getTime()) || isNaN(dEnd.getTime()) || dStart > dEnd) return [];
    const out = [];
    const cur = new Date(dStart.getTime());
    let guard = 0;
    while (cur <= dEnd && guard < 62) {
      const y = cur.getFullYear();
      const m = String(cur.getMonth() + 1).padStart(2, '0');
      const d = String(cur.getDate()).padStart(2, '0');
      out.push(`${y}-${m}-${d}`);
      cur.setDate(cur.getDate() + 1);
      guard++;
    }
    return out;
  }

  function markLocalDraftModified(ts) {
    try {
      localStorage.setItem(DRAFT_TS_KEY, String(ts || Date.now()));
    } catch (e) {}
  }

  function getLocalDraftTimestamp() {
    try {
      const raw = localStorage.getItem(DRAFT_TS_KEY);
      return raw ? (parseInt(raw, 10) || 0) : 0;
    } catch (e) {
      return 0;
    }
  }

  /**
   * Chuẩn hóa khóa ngày dạng YYYY-MM-DD (hỗ trợ cả YYYY-MM-DD, MM/DD/YYYY và DD/MM/YYYY)
   */
  function normalizeDateKey(dateStr) {
    if (!dateStr) return '';
    const s = String(dateStr).trim();
    if (s.includes('/')) {
      const parts = s.split('/');
      if (parts.length === 3) {
        const p0 = parts[0].trim();
        const p1 = parts[1].trim();
        const p2 = parts[2].trim();
        let y, m, d;
        if (p0.length === 4) {
          y = p0; m = p1; d = p2;
        } else {
          y = p2.padStart(4, '20');
          const n0 = parseInt(p0, 10);
          const n1 = parseInt(p1, 10);
          if (n0 > 12 && n1 >= 1 && n1 <= 12) {
            d = p0; m = p1;
          } else {
            m = p0; d = p1;
          }
        }
        return `${y}-${String(parseInt(m, 10)).padStart(2, '0')}-${String(parseInt(d, 10)).padStart(2, '0')}`;
      }
    }
    if (s.includes('-')) {
      const parts = s.split('-');
      if (parts.length === 3 && parts[0].length === 4) {
        return `${parts[0]}-${String(parseInt(parts[1], 10)).padStart(2, '0')}-${String(parseInt(parts[2], 10)).padStart(2, '0')}`;
      }
    }
    return s;
  }

  /**
   * Chuẩn hóa toàn bộ otMap / compOffMap về 1 khóa duy nhất YYYY-MM-DD_Day hoặc YYYY-MM-DD_Night
   * Loại bỏ khóa trùng lặp dạng MM/DD/YYYY_Shift gây lỗi nhảy ca hoặc đếm trùng khi web refresh
   */
  function sanitizeShiftLineMap(rawMap) {
    const clean = {};
    if (!rawMap || typeof rawMap !== 'object') return clean;
    const entries = Object.entries(rawMap);
    const canonicalKeysPresent = new Set();
    entries.forEach(([k]) => {
      if (/^\d{4}-\d{2}-\d{2}_(Day|Night)$/.test(k)) {
        canonicalKeysPresent.add(k);
      }
    });
    entries.forEach(([k, val]) => {
      if (!Array.isArray(val)) return;
      const lastIdx = k.lastIndexOf('_');
      if (lastIdx <= 0) return;
      const datePart = k.slice(0, lastIdx);
      const shiftPart = k.slice(lastIdx + 1);
      if (shiftPart !== 'Day' && shiftPart !== 'Night') return;
      const normKey = `${normalizeDateKey(datePart)}_${shiftPart}`;
      if (k !== normKey && canonicalKeysPresent.has(normKey)) {
        return;
      }
      const dedup = Array.from(new Set(val.filter(Boolean).map(v => String(v).trim())));
      if (dedup.length > 0) {
        clean[normKey] = dedup;
      }
    });
    return clean;
  }

  const sanitizeOtMap = sanitizeShiftLineMap;

  function countShiftMapEntries(map) {
    let cnt = 0;
    Object.values(map || {}).forEach(arr => {
      if (Array.isArray(arr)) cnt += arr.length;
    });
    return cnt;
  }

  function getTodayFormatted() {
    const d = new Date();
    const dd = String(d.getDate()).padStart(2, '0');
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const yy = String(d.getFullYear()).slice(-2);
    return `${dd}/${mm}/${yy}`;
  }

  function getStageStorageKey(stage) {
    const s = stage || window.AssemblyAdjustmentStore?.selectedStage || DEFAULT_STAGE;
    return (s === 'ASSEMBLY') ? 'AJAX_ASSEMBLY_ADJUSTMENT_PLAN' : `AJAX_OVERTIME_ADJ_${s}`;
  }

  function getCompOffStorageKey(stage) {
    const s = stage || window.AssemblyAdjustmentStore?.selectedStage || DEFAULT_STAGE;
    return `AJAX_COMP_OFF_ADJ_${s}`;
  }

  function getMakeUpStorageKey(stage) {
    const s = stage || window.AssemblyAdjustmentStore?.selectedStage || DEFAULT_STAGE;
    return `AJAX_MAKE_UP_ADJ_${s}`;
  }

  // Dữ liệu mẫu khởi tạo ban đầu cho Assembly (chỉ dùng khóa chuẩn duy nhất YYYY-MM-DD_Shift)
  function getSampleDefaultOtMap(stage) {
    const s = stage || DEFAULT_STAGE;
    if (s === 'ASSEMBLY') {
      return {
        '2026-11-18_Night': ['1C', '3C'],
        '2026-11-19_Day': ['1D', '2D'],
        '2026-11-19_Night': ['2C']
      };
    }
    return {};
  }

  function loadStoredShiftLineMap(storageKey, fallbackMap = {}) {
    try {
      const saved = localStorage.getItem(storageKey);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed && typeof parsed === 'object') return sanitizeShiftLineMap(parsed);
      }
    } catch (e) {}
    return fallbackMap;
  }

  function saveStoredShiftLineMap(storageKey, map) {
    const clean = sanitizeShiftLineMap(map);
    try {
      localStorage.setItem(storageKey, JSON.stringify(clean));
    } catch (e) {}
    return clean;
  }

  function loadStoredOtMap(stage) {
    const s = stage || window.AssemblyAdjustmentStore?.selectedStage || DEFAULT_STAGE;
    return loadStoredShiftLineMap(getStageStorageKey(s), getSampleDefaultOtMap(s));
  }

  function saveStoredOtMap(map, stage) {
    const s = stage || window.AssemblyAdjustmentStore?.selectedStage || DEFAULT_STAGE;
    return saveStoredShiftLineMap(getStageStorageKey(s), map);
  }

  function loadStoredCompOffMap(stage) {
    return loadStoredShiftLineMap(getCompOffStorageKey(stage), {});
  }

  function saveStoredCompOffMap(map, stage) {
    return saveStoredShiftLineMap(getCompOffStorageKey(stage), map);
  }

  function loadStoredMakeUpMap(stage) {
    return loadStoredShiftLineMap(getMakeUpStorageKey(stage), {});
  }

  function saveStoredMakeUpMap(map, stage) {
    return saveStoredShiftLineMap(getMakeUpStorageKey(stage), map);
  }

  function loadHistoryPlans() {
    try {
      const saved = localStorage.getItem(HISTORY_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) return parsed;
      }
    } catch (e) {}
    return [];
  }

  function saveHistoryPlans(hist) {
    try {
      localStorage.setItem(HISTORY_KEY, JSON.stringify(hist));
    } catch (e) {}
  }

  /**
   * Kiểm tra quyền Admin dành riêng cho Kế Hoạch Điều Chỉnh Overtime
   * Theo yêu cầu: Chỉ quyền Admin mới được input và chỉnh sửa data; các user khác (Editor, Viewer) chỉ được xem.
   */
  function isAdjustmentAdmin() {
    if (window.UserAuth && typeof window.UserAuth.isAdmin === 'function') {
      return window.UserAuth.isAdmin();
    }
    try {
      const r = localStorage.getItem('AJAX_USER_ROLE') || sessionStorage.getItem('AJAX_USER_ROLE');
      if (r === 'admin') return true;
      if (r === 'editor' || r === 'viewer') return false;
    } catch(e) {}
    return false;
  }

  /**
   * Kiểm tra quyền Lập Kế Hoạch Overtime:
   * 1. Admin: Luôn có toàn quyền lập và điều chỉnh.
   * 2. Các User khác (Editor/Viewer/KTV...): Chỉ được phép lập KHI ĐÃ ĐƯỢC ADMIN PHÊ DUYỆT CẤP QUYỀN.
   */
  function canUserPlanOvertime() {
    if (isAdjustmentAdmin()) return true;
    if (window.UserAuth && typeof window.UserAuth.canEdit === 'function' && window.UserAuth.canEdit()) return true;
    const r = window.UserAuth ? window.UserAuth.getCurrentRole() : (localStorage.getItem('AJAX_USER_ROLE') || 'viewer');
    if (r === 'planner' || r === 'editor' || r === 'admin') return true;

    const store = window.AssemblyAdjustmentStore;
    const approvedList = (store && Array.isArray(store.approvedOtPlanners)) ? store.approvedOtPlanners : [];

    let currentUname = '';
    let currentFullName = '';
    if (window.UserAuth && typeof window.UserAuth.getCurrentUser === 'function') {
      const u = window.UserAuth.getCurrentUser();
      currentUname = (u?.username || '').trim().toLowerCase();
      currentFullName = (u?.fullName || '').trim().toLowerCase();
    }
    if (!currentUname) {
      try {
        const r = localStorage.getItem('AJAX_USER_ROLE') || sessionStorage.getItem('AJAX_USER_ROLE');
        if (r) currentUname = r.toLowerCase();
      } catch(e) {}
    }
    if (!currentFullName) {
      try {
        const n = localStorage.getItem('AJAX_SIM_PLANNER_NAME') || sessionStorage.getItem('AJAX_SIM_PLANNER_NAME');
        if (n) currentFullName = n.toLowerCase();
      } catch(e) {}
    }

    return approvedList.some(au => {
      if (!au) return false;
      if (typeof au === 'string') {
        const str = au.trim().toLowerCase();
        return (currentUname && str === currentUname) || (currentFullName && str === currentFullName);
      }
      if (typeof au === 'object') {
        const u = (au.username || '').trim().toLowerCase();
        const f = (au.fullName || '').trim().toLowerCase();
        return (currentUname && u && currentUname === u) || (currentFullName && f && currentFullName === f);
      }
      return false;
    });
  }
  window.canUserPlanOvertime = canUserPlanOvertime;

  // Khởi tạo Stage đã chọn từ Storage hoặc default
  const initialStage = localStorage.getItem(SELECTED_STAGE_KEY) || DEFAULT_STAGE;
  const validStage = STAGE_CONFIGS[initialStage] ? initialStage : DEFAULT_STAGE;

  // Store toàn cục quản lý Kế Hoạch Điều Chỉnh Overtime, Nghỉ Bù & Làm Bù
  const TOOL_MODE_KEY = 'AJAX_ADJ_TOOL_MODE';
  const storedToolMode = localStorage.getItem(TOOL_MODE_KEY) || 'AUTO';

  function getAdjLoggedInUserMeta() {
    try {
      if (window.UserAuth && typeof window.UserAuth.getCurrentUser === 'function') {
        const u = window.UserAuth.getCurrentUser();
        if (u && (u.fullName || u.name || u.username)) {
          return {
            fullName: String(u.fullName || u.name || u.username).trim(),
            username: String(u.username || '').trim(),
            role: String(u.position || u.role || '').trim()
          };
        }
      }
    } catch (e) {}
    return { fullName: 'Bùi Anh Tuấn', username: 'admin', role: 'Admin' };
  }

  function getAdjShiftMetaFromDate(dateObj) {
    const d = dateObj instanceof Date && !isNaN(dateObj.getTime()) ? dateObj : new Date();
    const h = d.getHours();
    const isDay = (h >= 8 && h < 20);
    const pad = n => String(n).padStart(2, '0');
    const dateStr = `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()}`;
    const timeStr = `${pad(h)}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
    const prodDateObj = (!isDay && h < 8) ? new Date(d.getFullYear(), d.getMonth(), d.getDate() - 1) : d;
    const prodIso = `${prodDateObj.getFullYear()}-${pad(prodDateObj.getMonth() + 1)}-${pad(prodDateObj.getDate())}`;
    const rot = (typeof window.getShiftRotation === 'function') ? window.getShiftRotation(prodIso) : { day: 'A', night: 'B' };
    const activeKip = isDay ? rot.day : rot.night;
    const shiftStr = isDay ? `☀️ Ca Ngày (Kíp ${activeKip})` : `🌙 Ca Đêm (Kíp ${activeKip})`;
    return { dateStr, timeStr, shiftStr, isDay, prodIso, activeKip, rot };
  }

  function getAdjEffectivePlannerName() {
    const st = window.AssemblyAdjustmentStore;
    if (st && st._manualPlannerOverride) return st._manualPlannerOverride;
    const u = getAdjLoggedInUserMeta();
    if (u && u.fullName) return u.fullName;
    return (st && st.plannerName) ? st.plannerName : 'Bùi Anh Tuấn';
  }

  function getAdjLatestTimeShiftInfo() {
    // Luôn hiển thị thời gian thực tế hiện tại (Ngày / Giờ / Ca / Kíp sản xuất) khi truy cập
    const nowMeta = getAdjShiftMetaFromDate(new Date());
    return {
      dateStr: nowMeta.dateStr,
      timeStr: nowMeta.timeStr,
      shiftStr: nowMeta.shiftStr
    };
  }

  function startAdjLiveClock() {
    if (window._adjPlanLiveClockTimer) return;
    window._adjPlanLiveClockTimer = setInterval(() => {
      const dateEl = document.getElementById('adjPlanDateBadge');
      const timeEl = document.getElementById('adjPlanTimeBadge');
      const shiftEl = document.getElementById('adjPlanShiftBadge');
      if (!dateEl && !timeEl && !shiftEl) return;
      const t = getAdjShiftMetaFromDate(new Date());
      if (dateEl) dateEl.textContent = t.dateStr;
      if (timeEl) timeEl.textContent = t.timeStr;
      if (shiftEl) shiftEl.textContent = t.shiftStr;
    }, 1000);
  }
  startAdjLiveClock();

  window.AssemblyAdjustmentStore = {
    selectedStage: validStage,
    otMap: loadStoredOtMap(validStage),
    compOffMap: loadStoredCompOffMap(validStage),
    makeUpMap: loadStoredMakeUpMap(validStage),
    toolMode: ['AUTO', 'OT', 'NB', 'LB'].includes(storedToolMode) ? storedToolMode : 'AUTO',
    isCollapsed: localStorage.getItem(COLLAPSED_KEY) === 'true',
    dateViewMode: localStorage.getItem(DATE_VIEW_KEY) || 'ACTIVE_SCHEDULE',
    customFromDate: localStorage.getItem(FROM_DATE_KEY) || '',
    customToDate: localStorage.getItem(TO_DATE_KEY) || '',
    plannerName: localStorage.getItem(PLANNER_KEY) || (window.AppStore?.simPlannerName || 'Lê Ngọc Duy GLD'),
    planDate: shortenYear26(localStorage.getItem(PLAN_DATE_KEY) || getTodayFormatted()),
    history: loadHistoryPlans(),
    approvedOtPlanners: (function() {
      try {
        const s = localStorage.getItem('AJAX_APPROVED_OT_PLANNERS');
        return s ? JSON.parse(s) : [];
      } catch(e) { return []; }
    })(),
    otRequests: (function() {
      try {
        const s = localStorage.getItem('AJAX_OT_PLANNING_REQUESTS');
        return s ? JSON.parse(s) : [];
      } catch(e) { return []; }
    })(),
    otPendingCount: 0
  };

  // BroadcastChannel cho phép đồng bộ thời gian thực giữa các tab / user
  let adjSyncChannel = null;
  try {
    adjSyncChannel = new BroadcastChannel('AJAX_ASSEMBLY_ADJUSTMENT_SYNC');
    adjSyncChannel.onmessage = function(ev) {
      if (ev && ev.data && ev.data.type === 'ADJUSTMENT_PLAN_COMPLETED' && ev.data.plan) {
        handleIncomingAdjPlan(ev.data.plan, false);
      }
    };
  } catch (e) {
    console.warn('BroadcastChannel not supported for adjustment sync:', e);
  }

  // Cross-tab fallback qua localStorage storage event
  window.addEventListener('storage', (ev) => {
    if (ev && ev.key === LATEST_SYNC_KEY && ev.newValue) {
      try {
        const payload = JSON.parse(ev.newValue);
        if (payload && payload.plan) {
          handleIncomingAdjPlan(payload.plan, false);
        }
      } catch (e) {}
    }
  });

  const RAW_GITHUB_BASE = 'https://raw.githubusercontent.com/buianhtuan-design/Production-Systems-WCAB/main/';
  const GITHUB_API_CONTENTS_BASE = 'https://api.github.com/repos/buianhtuan-design/Production-Systems-WCAB/contents/';

  function sanitizePlanRecord(plan) {
    if (!plan || typeof plan !== 'object') return null;
    const copy = JSON.parse(JSON.stringify(plan));
    [
      ['otMap', 'otCount', 'allStagesOtMap', 'totalOtCountAllStages'],
      ['compOffMap', 'compOffCount', 'allStagesCompOffMap', 'totalCompOffCountAllStages'],
      ['makeUpMap', 'makeUpCount', 'allStagesMakeUpMap', 'totalMakeUpCountAllStages']
    ].forEach(([mapKey, cntKey, allKey, totalKey]) => {
      if (copy[mapKey] && typeof copy[mapKey] === 'object') {
        copy[mapKey] = sanitizeShiftLineMap(copy[mapKey]);
        copy[cntKey] = countShiftMapEntries(copy[mapKey]);
      }
      if (copy[allKey] && typeof copy[allKey] === 'object') {
        const cleanAll = {};
        let totalCnt = 0;
        Object.keys(copy[allKey]).forEach(stg => {
          const cleanM = sanitizeShiftLineMap(copy[allKey][stg]);
          cleanAll[stg] = cleanM;
          totalCnt += countShiftMapEntries(cleanM);
        });
        copy[allKey] = cleanAll;
        copy[totalKey] = totalCnt;
      }
    });
    if (copy.planDate) copy.planDate = shortenYear26(copy.planDate);
    if (copy.dateStr) copy.dateStr = shortenYear26(copy.dateStr);
    return copy;
  }

  function getPlanTimestampMs(plan) {
    if (!plan || typeof plan !== 'object') return 0;
    const t = new Date(plan.completedAt || plan.createdAt || 0).getTime();
    return Number.isFinite(t) ? t : 0;
  }

  async function safeFetchJson(url) {
    try {
      const res = await fetch(url, { cache: 'no-store' });
      if (!res || !res.ok) return null;
      return await res.json();
    } catch (e) {
      return null;
    }
  }

  /**
   * Đọc trực tiếp file JSON mới nhất từ GitHub Contents API (KHÔNG bị delay cache 5 phút như raw.githubusercontent.com)
   */
  async function safeFetchGitHubApiJson(filename, bust) {
    if (typeof window.githubFetchJsonFileFresh === 'function') {
      const fresh = await window.githubFetchJsonFileFresh(filename);
      if (fresh !== null) return fresh;
    }
    try {
      const token = typeof window.getGhSyncToken === 'function' ? window.getGhSyncToken() : '';
      const url = `${GITHUB_API_CONTENTS_BASE}${encodeURIComponent(filename)}?ref=main&t=${bust}`;
      const headers = { 'Accept': 'application/vnd.github+json' };
      if (token) headers['Authorization'] = `token ${token}`;
      const res = await fetch(url, {
        cache: 'no-store',
        headers
      });
      if (!res || !res.ok) return null;
      const meta = await res.json();
      if (!meta || !meta.content) return null;
      const b64 = String(meta.content).replace(/\s+/g, '');
      const binStr = atob(b64);
      const bytes = new Uint8Array(binStr.length);
      for (let i = 0; i < binStr.length; i++) {
        bytes[i] = binStr.charCodeAt(i);
      }
      const utf8Text = (typeof TextDecoder !== 'undefined')
        ? new TextDecoder('utf-8').decode(bytes)
        : decodeURIComponent(escape(binStr));
      return JSON.parse(utf8Text);
    } catch (e) {
      return null;
    }
  }

  async function fetchRemoteOvertimeBundle() {
    const bust = Date.now();
    const isGh = typeof window !== 'undefined' && window.location && /\.github\.io$/i.test(window.location.hostname || '');

    // 1. Server local API (/api/overtime-adjustment) nếu đang chạy Local/LAN
    const apiPromise = !isGh
      ? safeFetchJson('/api/overtime-adjustment?t=' + bust)
      : Promise.resolve(null);

    // 2. GitHub Contents API (tức thời 0s cache, giải quyết triệt để độ trễ GitHub Pages / Raw CDN)
    const ghApiLatestPromise = safeFetchGitHubApiJson('overtime_adjustment_latest.json', bust);
    const ghApiHistPromise = safeFetchGitHubApiJson('overtime_adjustment_history.json', bust);

    // 3. Static files cùng origin
    const staticLatestPromise = safeFetchJson('./overtime_adjustment_latest.json?t=' + bust);
    const staticHistPromise = safeFetchJson('./overtime_adjustment_history.json?t=' + bust);

    // 4. Fallback Raw GitHub (nếu GitHub API bị rate-limit trên GitHub Pages)
    const rawLatestPromise = isGh
      ? safeFetchJson(RAW_GITHUB_BASE + 'overtime_adjustment_latest.json?t=' + bust)
      : Promise.resolve(null);
    const rawHistPromise = isGh
      ? safeFetchJson(RAW_GITHUB_BASE + 'overtime_adjustment_history.json?t=' + bust)
      : Promise.resolve(null);

    const [apiData, ghApiLatest, ghApiHist, staticLatest, staticHist, rawLatest, rawHist] = await Promise.all([
      apiPromise, ghApiLatestPromise, ghApiHistPromise, staticLatestPromise, staticHistPromise, rawLatestPromise, rawHistPromise
    ]);

    // Xếp hạng các nguồn theo thời gian completedAt mới nhất để KHÔNG bị nguồn cũ (CDN cache) kéo ngược dữ liệu hoặc hồi sinh lịch sử đã xóa
    const sources = [];
    if (apiData && apiData.success && (apiData.latestPlan || (Array.isArray(apiData.history) && apiData.history.length > 0))) {
      const lp = sanitizePlanRecord(apiData.latestPlan || (apiData.history && apiData.history[0]));
      const hl = Array.isArray(apiData.history) ? apiData.history.map(sanitizePlanRecord).filter(Boolean) : [];
      sources.push({ name: 'local_api', priority: isGh ? 1 : 4, latestPlan: lp, history: hl, ts: getPlanTimestampMs(lp) });
    }
    if ((ghApiLatest && ghApiLatest.id) || (Array.isArray(ghApiHist) && ghApiHist.length > 0)) {
      const lp = sanitizePlanRecord(ghApiLatest && ghApiLatest.id ? ghApiLatest : (Array.isArray(ghApiHist) ? ghApiHist[0] : null));
      const hl = Array.isArray(ghApiHist) ? ghApiHist.map(sanitizePlanRecord).filter(Boolean) : [];
      sources.push({ name: 'github_api', priority: isGh ? 4 : 3, latestPlan: lp, history: hl, ts: getPlanTimestampMs(lp) });
    }
    if ((rawLatest && rawLatest.id) || (Array.isArray(rawHist) && rawHist.length > 0)) {
      const lp = sanitizePlanRecord(rawLatest && rawLatest.id ? rawLatest : (Array.isArray(rawHist) ? rawHist[0] : null));
      const hl = Array.isArray(rawHist) ? rawHist.map(sanitizePlanRecord).filter(Boolean) : [];
      sources.push({ name: 'github_raw', priority: 2, latestPlan: lp, history: hl, ts: getPlanTimestampMs(lp) });
    }
    if ((staticLatest && staticLatest.id) || (Array.isArray(staticHist) && staticHist.length > 0)) {
      const lp = sanitizePlanRecord(staticLatest && staticLatest.id ? staticLatest : (Array.isArray(staticHist) ? staticHist[0] : null));
      const hl = Array.isArray(staticHist) ? staticHist.map(sanitizePlanRecord).filter(Boolean) : [];
      sources.push({ name: 'static_file', priority: 1, latestPlan: lp, history: hl, ts: getPlanTimestampMs(lp) });
    }

    if (sources.length === 0) {
      return { success: false, latestPlan: null, history: [], source: 'none' };
    }

    // Chọn nguồn có completedAt MỚI NHẤT (nếu bằng nhau thì chọn nguồn ưu tiên cao hơn: local_api trên Local, github_api trên GitHub)
    sources.sort((a, b) => (b.ts - a.ts) || (b.priority - a.priority));
    const best = sources[0];
    const latestPlan = best.latestPlan;

    // Lấy danh sách lịch sử chuẩn từ chính nguồn mới nhất đó (không trộn lịch sử cũ từ CDN cache bị trễ)
    const histMap = new Map();
    const primaryHist = (Array.isArray(best.history) && best.history.length > 0)
      ? best.history
      : (sources.find(s => Array.isArray(s.history) && s.history.length > 0)?.history || []);
    primaryHist.forEach(item => {
      if (item && item.id) histMap.set(item.id, item);
    });
    if (latestPlan && latestPlan.id) {
      histMap.set(latestPlan.id, latestPlan);
    }
    const cleanHistory = Array.from(histMap.values())
      .sort((a, b) => getPlanTimestampMs(b) - getPlanTimestampMs(a))
      .slice(0, 30);

    return {
      success: !!latestPlan,
      latestPlan,
      history: cleanHistory,
      source: best.name
    };
  }

  function handleIncomingAdjPlan(remotePlan, isManual, optionalHistory) {
    const cleanPlan = sanitizePlanRecord(remotePlan);
    if (!cleanPlan) return;
    const store = window.AssemblyAdjustmentStore;
    const isAdmin = isAdjustmentAdmin();

    // 1. Cập nhật tất cả các công đoạn nếu remotePlan có allStagesOtMap / allStagesCompOffMap / allStagesMakeUpMap
    [
      ['allStagesOtMap', saveStoredOtMap],
      ['allStagesCompOffMap', saveStoredCompOffMap],
      ['allStagesMakeUpMap', saveStoredMakeUpMap]
    ].forEach(([allKey, saveFn]) => {
      if (cleanPlan[allKey] && typeof cleanPlan[allKey] === 'object') {
        Object.keys(cleanPlan[allKey]).forEach(stg => {
          const m = cleanPlan[allKey][stg];
          if (m && typeof m === 'object') saveFn(m, stg);
        });
      }
    });

    const incomingStage = (cleanPlan.stage && STAGE_CONFIGS[cleanPlan.stage]) ? cleanPlan.stage : (store.selectedStage || DEFAULT_STAGE);
    let cleanIncomingMap = {};
    if (cleanPlan.otMap && typeof cleanPlan.otMap === 'object') {
      cleanIncomingMap = saveStoredOtMap(cleanPlan.otMap, incomingStage);
    }
    let cleanIncomingCompOffMap = null;
    if (cleanPlan.compOffMap && typeof cleanPlan.compOffMap === 'object') {
      cleanIncomingCompOffMap = saveStoredCompOffMap(cleanPlan.compOffMap, incomingStage);
    }
    let cleanIncomingMakeUpMap = null;
    if (cleanPlan.makeUpMap && typeof cleanPlan.makeUpMap === 'object') {
      cleanIncomingMakeUpMap = saveStoredMakeUpMap(cleanPlan.makeUpMap, incomingStage);
    }

    // Khi người dùng chủ động bấm Đồng Bộ Plan: chuyển đúng sang công đoạn của bản kế hoạch mới nhất
    if (isManual && incomingStage && STAGE_CONFIGS[incomingStage]) {
      store.selectedStage = incomingStage;
      try {
        localStorage.setItem(SELECTED_STAGE_KEY, incomingStage);
      } catch (e) {}
    }

    if (store.selectedStage === incomingStage) {
      store.otMap = { ...cleanIncomingMap };
      store.compOffMap = cleanIncomingCompOffMap ? { ...cleanIncomingCompOffMap } : loadStoredCompOffMap(store.selectedStage);
      store.makeUpMap = cleanIncomingMakeUpMap ? { ...cleanIncomingMakeUpMap } : loadStoredMakeUpMap(store.selectedStage);
    } else {
      store.otMap = loadStoredOtMap(store.selectedStage);
      store.compOffMap = loadStoredCompOffMap(store.selectedStage);
      store.makeUpMap = loadStoredMakeUpMap(store.selectedStage);
    }

    if (cleanPlan.planner) {
      store.plannerName = cleanPlan.planner;
      localStorage.setItem(PLANNER_KEY, cleanPlan.planner);
    }
    if (cleanPlan.dateStr || cleanPlan.planDate) {
      store.planDate = shortenYear26(cleanPlan.dateStr || cleanPlan.planDate);
      store._lastCompletedDateStr = cleanPlan.dateStr || cleanPlan.planDate;
      localStorage.setItem(PLAN_DATE_KEY, store.planDate);
    }
    if (cleanPlan.timeStr) {
      store._lastCompletedTimeStr = cleanPlan.timeStr;
    }
    if (cleanPlan.shiftStr) {
      store._lastCompletedShiftStr = cleanPlan.shiftStr;
    } else if (cleanPlan.timeStr) {
      const hh = parseInt(String(cleanPlan.timeStr).split(':')[0], 10);
      if (!isNaN(hh)) store._lastCompletedShiftStr = (hh >= 8 && hh < 20) ? '☀️ Ca Ngày' : '🌙 Ca Đêm';
    }
    // Tự động gộp vào Lịch Sử Plan của các user đang hoạt động nếu chưa có
    if (cleanPlan.id) {
      if (!Array.isArray(store.history)) store.history = [];
      if (!store.history.some(h => h && h.id === cleanPlan.id)) {
        store.history.unshift(cleanPlan);
        if (store.history.length > 30) store.history = store.history.slice(0, 30);
        saveHistoryPlans(store.history);
      }
    }
    if (cleanPlan.customFromDate && cleanPlan.customToDate && (isManual || (!store.customFromDate && !store.customToDate))) {
      store.customFromDate = normalizeDateKey(cleanPlan.customFromDate);
      store.customToDate = normalizeDateKey(cleanPlan.customToDate);
      try {
        localStorage.setItem(FROM_DATE_KEY, store.customFromDate);
        localStorage.setItem(TO_DATE_KEY, store.customToDate);
      } catch (e) {}
    }

    // Ghi nhận ID bản remote đã đồng bộ (và cập nhật mốc draft khi người dùng chủ động đồng bộ)
    try {
      if (cleanPlan.id) {
        localStorage.setItem(LAST_REMOTE_ID_KEY, cleanPlan.id);
      }
      if (isManual) {
        const rTs = getPlanTimestampMs(cleanPlan) || Date.now();
        markLocalDraftModified(Math.max(Date.now(), rTs));
      }
    } catch (e) {}

    // Cập nhật Lịch Sử chuẩn xác từ nguồn mới nhất
    if (Array.isArray(optionalHistory) && optionalHistory.length > 0) {
      store.history = optionalHistory.map(sanitizePlanRecord).filter(Boolean).slice(0, 30);
      saveHistoryPlans(store.history);
    } else if (cleanPlan.id) {
      if (!Array.isArray(store.history)) store.history = [];
      store.history = [cleanPlan, ...store.history.filter(h => h && h.id !== cleanPlan.id)].slice(0, 30);
      saveHistoryPlans(store.history);
    }

    // Khi đồng bộ thủ công, đưa cuộn bảng về đầu để người dùng nhìn thấy đầy đủ từ dòng 1 (không bị trôi ẩn hàng trên)
    if (isManual) {
      const wrap = document.querySelector('#datamassAssemblyAdjustmentPlanContainer .assembly-adj-scroll-wrap');
      if (wrap) {
        wrap.scrollTop = 0;
        wrap.scrollLeft = 0;
      }
    }

    window.renderAssemblyAdjustmentPlan(window.__LATEST_SCHEDULE__, window.__LATEST_MP_STAGES__);
    if (window.showToast && !isManual) {
      const stageName = STAGE_CONFIGS[incomingStage]?.name || incomingStage;
      window.showToast('info', `🔔 Đã đồng bộ Kế Hoạch Điều Chỉnh [${stageName}] từ [${cleanPlan.planner || 'User'}] (${cleanPlan.planDate || ''})!`);
    }
  }

  /**
   * Lấy cấu hình Master Manpower từ window.MANPOWER_MASTER_DATA hoặc default
   */
  function getMasterManpowerConfig() {
    if (window.MANPOWER_MASTER_DATA && typeof window.MANPOWER_MASTER_DATA === 'object') {
      return window.MANPOWER_MASTER_DATA;
    }
    if (typeof window.getStandardManpowerDefaults === 'function') {
      return window.getStandardManpowerDefaults();
    }
    return {};
  }

  /**
   * Lấy định mức nhân lực của từng Line từ Cấu Hình Line & Định Mức Nhân Lực
   * @param {string} lineName - Mã line (ví dụ: '1A', '2B', '3D'...)
   * @param {string} stage - Mã công đoạn (ASSEMBLY, HARD TEST...)
   * @returns { direct: number, total: number, owningKip: string }
   */
  function getLineStaffingConfig(lineName, stage) {
    const stageId = stage || window.AssemblyAdjustmentStore?.selectedStage || DEFAULT_STAGE;
    const master = getMasterManpowerConfig();

    if (stageId === 'ASSEMBLY') {
      for (const code of ['A', 'B', 'C', 'D', 'HC']) {
        const k = master[code];
        if (!k) continue;

        if (k.assyLinesDirect && k.assyLinesDirect[lineName] !== undefined) {
          const d = parseFloat(k.assyLinesDirect[lineName]) || 14.0;
          const t = (k.assyLinesTotal && k.assyLinesTotal[lineName] !== undefined)
            ? (parseFloat(k.assyLinesTotal[lineName]) || 19.0)
            : 19.0;
          return { owningKip: code, direct: d, total: t };
        }

        if (Array.isArray(k.lines) && k.lines.includes(lineName)) {
          const d = (k.assyLinesDirect && k.assyLinesDirect[lineName] !== undefined)
            ? (parseFloat(k.assyLinesDirect[lineName]) || 14.0)
            : 14.0;
          const t = (k.assyLinesTotal && k.assyLinesTotal[lineName] !== undefined)
            ? (parseFloat(k.assyLinesTotal[lineName]) || 19.0)
            : 19.0;
          return { owningKip: code, direct: d, total: t };
        }
      }

      // Fallback Assembly
      let owningKip = 'A';
      if (lineName.endsWith('B')) owningKip = 'B';
      else if (lineName.endsWith('C')) owningKip = 'C';
      else if (lineName.endsWith('D')) owningKip = 'D';

      const defaultDirect = 14.0;
      const defaultTotal = 19.0;
      return { owningKip, direct: defaultDirect, total: defaultTotal };
    }

    if (stageId === 'HARD TEST') {
      let owningKip = 'A';
      if (lineName.endsWith('B')) owningKip = 'B';
      else if (lineName.endsWith('C')) owningKip = 'C';
      else if (lineName.endsWith('D')) owningKip = 'D';

      const k = master[owningKip] || {};
      const htDir = parseFloat(k.htDirect) || 24.0;
      const htTot = parseFloat(k.htTotal) || 26.0;
      // Hard Test chia 2 line mỗi kíp (1A/2A, 1B/2B, 1C/2C, 1D/2D)
      const d = Math.round((htDir / 2.0) * 10) / 10;
      const t = Math.round((htTot / 2.0) * 10) / 10;
      return { owningKip, direct: d, total: t };
    }

    // Các công đoạn khác
    const cfg = STAGE_CONFIGS[stageId] || STAGE_CONFIGS[DEFAULT_STAGE];
    let owningKip = 'A';
    if (lineName.endsWith('B')) owningKip = 'B';
    else if (lineName.endsWith('C')) owningKip = 'C';
    else if (lineName.endsWith('D')) owningKip = 'D';

    const d = cfg.standardStaffing || 3.0;
    const t = cfg.standardTotal || (d + 1.0);
    return { owningKip, direct: d, total: t };
  }

  /**
   * Định dạng ngày hiển thị gọn DD/MM/YY (rút gọn 2026 -> 26 tiết kiệm không gian)
   */
  function formatDateDisplay(dateStr) {
    if (!dateStr) return '';
    const norm = normalizeDateKey(dateStr);
    const parts = norm.split('-');
    if (parts.length === 3) {
      const yy = parts[0].length === 4 ? parts[0].slice(-2) : parts[0];
      return `${parts[2]}/${parts[1]}/${yy}`;
    }
    return shortenYear26(dateStr);
  }

  function escapeHtml(str) {
    if (str === null || str === undefined) return '';
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  /**
   * Dịch chuyển ngày dạng YYYY-MM-DD theo số ngày offset (+/-)
   */
  function shiftDateStr(dateStr, offsetDays) {
    const norm = normalizeDateKey(dateStr);
    const parts = norm.split('-');
    if (parts.length !== 3) return dateStr;
    const y = parseInt(parts[0], 10);
    const m = parseInt(parts[1], 10) - 1;
    const d = parseInt(parts[2], 10);
    const dt = new Date(y, m, d + offsetDays);
    const rY = dt.getFullYear();
    const rM = String(dt.getMonth() + 1).padStart(2, '0');
    const rD = String(dt.getDate()).padStart(2, '0');
    return `${rY}-${rM}-${rD}`;
  }

  /**
   * Xác định danh sách các Line hoạt động chính thức (tiêu chuẩn) cho 1 ca theo từng công đoạn
   */
  function getStandardWorkingLines(dateStr, shift, stage) {
    const stageId = stage || window.AssemblyAdjustmentStore?.selectedStage || DEFAULT_STAGE;
    const rot = (typeof window.getShiftRotation === 'function') 
      ? window.getShiftRotation(dateStr) 
      : { day: 'A', night: 'B' };
    
    const kip = (shift === 'Night') ? rot.night : rot.day;

    if (stageId === 'ASSEMBLY') {
      const master = getMasterManpowerConfig();
      const kipConfig = master[kip];
      let workingLines = [];

      // 1. Line theo Kíp trực on-duty (chỉ tính các line có nhân lực trực tiếp > 0)
      if (kipConfig && kipConfig.assyLinesDirect) {
        workingLines = Object.keys(kipConfig.assyLinesDirect).filter(lId => Number(kipConfig.assyLinesDirect[lId]) > 0);
        if (workingLines.length === 0) {
          workingLines = Object.keys(kipConfig.assyLinesDirect);
        }
      } else if (kipConfig && Array.isArray(kipConfig.lines)) {
        workingLines = [...kipConfig.lines];
      } else {
        if (kip === 'A') workingLines = ['1A', '2A', '3A'];
        else if (kip === 'B') workingLines = ['1B', '2B', '3B'];
        else if (kip === 'C') workingLines = ['1C', '2C', '3C'];
        else if (kip === 'D') workingLines = ['1D', '2D', '3D'];
      }

      // 2. Line Hành Chính (HC) — chỉ tính là Line sản xuất khi có nhân lực trực tiếp > 0 (tránh đếm HC gián tiếp = 0 người thành Line thứ 7)
      const hcConfig = master.HC || {};
      const hcLines = hcConfig.assyLinesDirect
        ? Object.keys(hcConfig.assyLinesDirect).filter(lId => Number(hcConfig.assyLinesDirect[lId]) > 0)
        : (Number(hcConfig.assyDirect) > 0 && Array.isArray(hcConfig.lines) ? hcConfig.lines : []);
      const hcShift = hcConfig.workShift || 'Day';
      const hcDays = hcConfig.workingDays || 'Mon-Fri';

      const normDate = normalizeDateKey(dateStr);
      const parts = normDate.split('-');
      if (parts.length === 3) {
        const dObj = new Date(parseInt(parts[0], 10), parseInt(parts[1], 10) - 1, parseInt(parts[2], 10));
        const dayOfWeek = dObj.getDay(); // 0 = CN, 1 = T2, ..., 6 = T7
        
        let isHcWorkDay = false;
        if (hcDays === 'Mon-Fri') isHcWorkDay = (dayOfWeek >= 1 && dayOfWeek <= 5);
        else if (hcDays === 'Mon-Sat') isHcWorkDay = (dayOfWeek >= 1 && dayOfWeek <= 6);
        else isHcWorkDay = true;

        if (shift === hcShift && isHcWorkDay) {
          hcLines.forEach(lId => {
            if (!workingLines.includes(lId)) {
              workingLines.push(lId);
            }
          });
        }
      }

      return { kip, workingLines };
    }

    // Các công đoạn khác: lấy line có hậu tố kíp on-duty
    const cfg = STAGE_CONFIGS[stageId] || STAGE_CONFIGS[DEFAULT_STAGE];
    const allLines = cfg.lines || [];
    const workingLines = allLines.filter(l => l.endsWith(kip));
    return { kip, workingLines };
  }

  /**
   * Đọc danh sách Line từ 1 map theo ngày & ca (dùng chung cho OT và Nghỉ Bù)
   */
  function getAssignedLinesFromMap(dateStr, shift, rawMap) {
    const map = rawMap || {};
    const norm = normalizeDateKey(dateStr);
    const key1 = `${norm}_${shift}`;

    if (Object.prototype.hasOwnProperty.call(map, key1)) {
      return Array.isArray(map[key1]) ? [...map[key1]] : [];
    }

    const raw = String(dateStr).trim();
    const key2 = `${raw}_${shift}`;
    if (Object.prototype.hasOwnProperty.call(map, key2)) {
      return Array.isArray(map[key2]) ? [...map[key2]] : [];
    }

    // Fallback kiểm tra nếu map chưa được sanitize (ví dụ khóa dạng MM/DD/YYYY_Shift trong bản cũ)
    for (const [k, v] of Object.entries(map)) {
      if (!k.endsWith(`_${shift}`)) continue;
      const dPart = k.slice(0, k.lastIndexOf('_'));
      if (normalizeDateKey(dPart) === norm) {
        return Array.isArray(v) ? [...v] : [];
      }
    }
    return [];
  }

  /**
   * Lấy danh sách line OT đã phân bổ cho 1 ca theo công đoạn
   */
  function getAssignedOtLines(dateStr, shift, stage, customOtMap) {
    const store = window.AssemblyAdjustmentStore;
    const map = customOtMap || store.otMap || {};
    return getAssignedLinesFromMap(dateStr, shift, map);
  }

  /**
   * Lấy danh sách line Nghỉ Bù đã điều chỉnh cho 1 ca theo công đoạn
   */
  function getAssignedCompOffLines(dateStr, shift, stage, customCompOffMap) {
    const store = window.AssemblyAdjustmentStore;
    const map = customCompOffMap || store.compOffMap || {};
    return getAssignedLinesFromMap(dateStr, shift, map);
  }

  /**
   * Lấy danh sách line Làm Bù đã điều chỉnh cho 1 ca theo công đoạn
   */
  function getAssignedMakeUpLines(dateStr, shift, stage, customMakeUpMap) {
    const store = window.AssemblyAdjustmentStore;
    const map = customMakeUpMap || store.makeUpMap || {};
    return getAssignedLinesFromMap(dateStr, shift, map);
  }

  /**
   * Kiểm tra xem 1 Line có làm việc (chính thức trừ Nghỉ Bù, hoặc OT / Làm Bù) trong ngày dateStr hay không
   */
  function isLineWorkingOnCalendarDate(lineName, dateStr, otMap, stage, compOffMap, makeUpMap) {
    const stageId = stage || window.AssemblyAdjustmentStore?.selectedStage || DEFAULT_STAGE;
    const compOffDay = getAssignedCompOffLines(dateStr, 'Day', stageId, compOffMap);
    const compOffNight = getAssignedCompOffLines(dateStr, 'Night', stageId, compOffMap);

    // 1. Ca Ngày chính thức (trừ khi Line đó đã đánh dấu Nghỉ Bù)
    const dayStd = getStandardWorkingLines(dateStr, 'Day', stageId);
    if (dayStd.workingLines.includes(lineName) && !compOffDay.includes(lineName)) return true;

    // 2. Ca Đêm chính thức (trừ khi Line đó đã đánh dấu Nghỉ Bù)
    const nightStd = getStandardWorkingLines(dateStr, 'Night', stageId);
    if (nightStd.workingLines.includes(lineName) && !compOffNight.includes(lineName)) return true;

    // 3. Ca Ngày OT / Làm Bù
    const otDay = getAssignedOtLines(dateStr, 'Day', stageId, otMap);
    if (otDay.includes(lineName)) return true;
    const makeUpDay = getAssignedMakeUpLines(dateStr, 'Day', stageId, makeUpMap);
    if (makeUpDay.includes(lineName)) return true;

    // 4. Ca Đêm OT / Làm Bù
    const otNight = getAssignedOtLines(dateStr, 'Night', stageId, otMap);
    if (otNight.includes(lineName)) return true;
    const makeUpNight = getAssignedMakeUpLines(dateStr, 'Night', stageId, makeUpMap);
    if (makeUpNight.includes(lineName)) return true;

    return false;
  }

  /**
   * QUY TẮC AN TOÀN: 1 LINE KHÔNG ĐƯỢC LÀM VIỆC LIÊN TỤC > 5 NGÀY (áp dụng cho cả OT & Làm Bù)
   */
  function checkConsecutiveWorkingDays(lineName, targetDateStr, targetShift, currentOtMap, stage, currentMakeUpMap, targetMode = 'OT') {
    const store = window.AssemblyAdjustmentStore;
    const stageId = stage || store?.selectedStage || DEFAULT_STAGE;
    const compOffMap = store?.compOffMap || {};
    const normTarget = normalizeDateKey(targetDateStr);
    const targetKey = `${normTarget}_${targetShift}`;

    const testOtMap = JSON.parse(JSON.stringify(currentOtMap || {}));
    const testMakeUpMap = JSON.parse(JSON.stringify((currentMakeUpMap !== undefined ? currentMakeUpMap : store?.makeUpMap) || {}));
    const destMap = (targetMode === 'LB') ? testMakeUpMap : testOtMap;

    if (!Array.isArray(destMap[targetKey])) destMap[targetKey] = [];
    if (!destMap[targetKey].includes(lineName)) {
      destMap[targetKey].push(lineName);
    }

    // Đếm số ngày làm việc liên tục ngay trước ngày mục tiêu
    let streakBefore = 0;
    let firstDate = normTarget;
    for (let i = 1; i <= 14; i++) {
      const prevDate = shiftDateStr(normTarget, -i);
      if (isLineWorkingOnCalendarDate(lineName, prevDate, testOtMap, stageId, compOffMap, testMakeUpMap)) {
        streakBefore++;
        firstDate = prevDate;
      } else {
        break;
      }
    }

    // Đếm số ngày làm việc liên tục ngay sau ngày mục tiêu
    let streakAfter = 0;
    let lastDate = normTarget;
    for (let i = 1; i <= 14; i++) {
      const nextDate = shiftDateStr(normTarget, i);
      if (isLineWorkingOnCalendarDate(lineName, nextDate, testOtMap, stageId, compOffMap, testMakeUpMap)) {
        streakAfter++;
        lastDate = nextDate;
      } else {
        break;
      }
    }

    const totalConsecutive = streakBefore + 1 + streakAfter;
    if (totalConsecutive > 5) {
      return {
        allowed: false,
        consecutiveDays: totalConsecutive,
        firstDate: formatDateDisplay(firstDate),
        lastDate: formatDateDisplay(lastDate)
      };
    }

    return {
      allowed: true,
      consecutiveDays: totalConsecutive,
      firstDate: formatDateDisplay(firstDate),
      lastDate: formatDateDisplay(lastDate)
    };
  }

  /**
   * Helper tìm giá trị manpower trong object daily với nhiều biến thể định dạng ngày
   */
  function getDailyManpowerValue(dailyObj, dateStr, suffix) {
    if (!dailyObj || typeof dailyObj !== 'object') return undefined;
    const norm = normalizeDateKey(dateStr); // YYYY-MM-DD
    const raw = String(dateStr).trim();
    const parts = norm.split('-');
    const mNum = parseInt(parts[1], 10);
    const dNum = parseInt(parts[2], 10);
    const y = parts[0];
    const mdy1 = `${mNum}/${dNum}/${y}`;
    const mdy2 = `${parts[1]}/${parts[2]}/${y}`;

    const variants = [
      `${raw}${suffix}`,
      `${mdy1}${suffix}`,
      `${mdy2}${suffix}`,
      `${norm}${suffix}`
    ];

    for (const k of variants) {
      if (dailyObj[k] !== undefined && dailyObj[k] !== null && dailyObj[k] !== '') {
        const num = parseFloat(dailyObj[k]);
        if (!isNaN(num)) return num;
      }
    }
    return undefined;
  }

  /**
   * Lấy dữ liệu Kế Hoạch Nhân Lực cho 1 ngày cụ thể theo từng công đoạn
   * Đồng bộ 100% với Bảng 1 "TÌNH TRẠNG NHÂN LỰC & CÂN ĐỐI CA"
   */
  function toResolvedPlanEntry(dObj) {
    if (typeof window.resolveDayNightPlanPeople === 'function') {
      const r = window.resolveDayNightPlanPeople(dObj);
      return { total: r.planTotal, planDay: r.planDay, planNight: r.planNight };
    }
    const hasDay = (typeof dObj.peopleDay === 'number' && !isNaN(dObj.peopleDay));
    const hasNight = (typeof dObj.peopleNight === 'number' && !isNaN(dObj.peopleNight));
    const tot = (typeof dObj.people === 'number' && !isNaN(dObj.people)) ? dObj.people : 0;
    const planDay = (hasDay || hasNight) ? (hasDay ? dObj.peopleDay : 0) : Math.round(tot * 0.6 * 10) / 10;
    const planNight = (hasDay || hasNight) ? (hasNight ? dObj.peopleNight : 0) : Math.round((tot - planDay) * 10) / 10;
    return {
      total: Math.round(((tot > 0 || (!hasDay && !hasNight)) ? tot : (planDay + planNight)) * 10) / 10,
      planDay: Math.round(planDay * 10) / 10,
      planNight: Math.round(planNight * 10) / 10
    };
  }

  function toMdYVariant(dateStr) {
    const norm = normalizeDateKey(dateStr);
    const parts = norm.split('-');
    if (parts.length !== 3) return String(dateStr || '').trim();
    return `${parseInt(parts[1], 10)}/${parseInt(parts[2], 10)}/${parts[0]}`;
  }

  function getStagePlanForDate(stageName, dateStr, stageDailyMap) {
    const norm = normalizeDateKey(dateStr);
    const raw = String(dateStr).trim();

    if (stageDailyMap) {
      if (stageDailyMap[norm]) return stageDailyMap[norm];
      if (stageDailyMap[raw]) return stageDailyMap[raw];
    }

    const matchStage = (s) => {
      if (!s) return false;
      if (s.stage === stageName || s.saveStage === stageName) return true;
      if (stageName === 'HARD TEST' && (s.isHardtestGroup || s.stage === 'SUM HARDTEST' || s.saveStage === 'HARDTEST_TOTAL')) return true;
      return false;
    };

    const stages = window.__LATEST_MP_STAGES__ || [];
    const foundStage = stages.find(matchStage);
    if (foundStage && Array.isArray(foundStage.daily)) {
      const found = foundStage.daily.find(d => normalizeDateKey(d.date) === norm || d.date === raw);
      if (found) return toResolvedPlanEntry(found);
    }

    const sched = window.__LATEST_SCHEDULE__;
    if (sched && Array.isArray(sched.stageSummaries)) {
      const sTarget = sched.stageSummaries.find(matchStage);
      if (sTarget && Array.isArray(sTarget.daily)) {
        const found = sTarget.daily.find(d => normalizeDateKey(d.date) === norm || d.date === raw);
        if (found) return toResolvedPlanEntry(found);
      }
    }

    // Tổng Hard Test đồng bộ 100% theo công thức getHardtestTotalPlanForDate (SUM HARDTEST + OPTICS ASM + A IMP ASM)
    if ((stageName === 'HARD TEST' || stageName === 'SUM HARDTEST') && window.AppStore && typeof window.AppStore.getHardtestTotalPlanForDate === 'function') {
      const mdyKey = toMdYVariant(dateStr);
      const pDay = window.AppStore.getHardtestTotalPlanForDate(mdyKey, 'Day');
      const pNight = window.AppStore.getHardtestTotalPlanForDate(mdyKey, 'Night');
      if (pDay > 0 || pNight > 0) {
        return {
          total: Math.round((pDay + pNight) * 10) / 10,
          planDay: Math.round(pDay * 10) / 10,
          planNight: Math.round(pNight * 10) / 10
        };
      }
    }

    const mpSource = (window.AppStore && window.AppStore.dataMass && window.AppStore.dataMass.manpower)
      ? window.AppStore.dataMass.manpower
      : (window.DEFAULT_DATAMASS_DATA ? window.DEFAULT_DATAMASS_DATA.manpower : null);

    if (Array.isArray(mpSource)) {
      const targetMp = mpSource.find(m => (m.stage === stageName || (stageName === 'HARD TEST' && m.stage === 'SUM HARDTEST')) && m.metric === 'People');
      if (targetMp && targetMp.daily) {
        const valDay = getDailyManpowerValue(targetMp.daily, dateStr, '_Day');
        const valNight = getDailyManpowerValue(targetMp.daily, dateStr, '_Night');
        const valTotal = getDailyManpowerValue(targetMp.daily, dateStr, '');
        const hasDay = (valDay !== undefined);
        const hasNight = (valNight !== undefined);

        if (hasDay || hasNight || valTotal !== undefined) {
          const pDay = (hasDay || hasNight) ? (hasDay ? valDay : 0) : Math.round((valTotal || 0) * 0.6 * 10) / 10;
          const pNight = (hasDay || hasNight) ? (hasNight ? valNight : 0) : Math.round(((valTotal || 0) - pDay) * 10) / 10;
          return {
            total: Math.round(((valTotal !== undefined ? valTotal : (pDay + pNight)) || 0) * 10) / 10,
            planDay: Math.round(pDay * 10) / 10,
            planNight: Math.round(pNight * 10) / 10
          };
        }
      }
    }

    return { total: 0, planDay: 0, planNight: 0 };
  }

  /**
   * Tính toán toàn bộ các chỉ tiêu của 1 cột (Ngày & Ca)
   */
  function sumLinesHeadcount(lineNames, stageId, field = 'total') {
    let total = 0;
    (lineNames || []).forEach(lName => {
      const cfg = getLineStaffingConfig(lName, stageId);
      total += (cfg && typeof cfg[field] === 'number') ? cfg[field] : 0;
    });
    return Math.round(total * 10) / 10;
  }

  function calculateShiftAdjustmentMetrics(dateStr, shift, stageDailyMap, stage) {
    const stageId = stage || window.AssemblyAdjustmentStore?.selectedStage || DEFAULT_STAGE;
    const stageConfig = STAGE_CONFIGS[stageId] || STAGE_CONFIGS[DEFAULT_STAGE];
    const activeLines = stageConfig.lines || STAGE_CONFIGS[DEFAULT_STAGE].lines;

    const { kip, workingLines } = getStandardWorkingLines(dateStr, shift, stageId);
    const assignedOt = getAssignedOtLines(dateStr, shift, stageId);
    const assignedCompOff = getAssignedCompOffLines(dateStr, shift, stageId);
    const assignedMakeUp = getAssignedMakeUpLines(dateStr, shift, stageId);

    // Loại bỏ line OT / Làm Bù nếu trùng với line làm việc chính thức; Làm Bù và OT loại trừ lẫn nhau trên cùng 1 ô ca
    const validOtLines = assignedOt.filter(l => !workingLines.includes(l));
    const validCompOffLines = assignedCompOff.filter(l => workingLines.includes(l));
    const validMakeUpLines = assignedMakeUp.filter(l => !workingLines.includes(l) && !validOtLines.includes(l));

    const planData = getStagePlanForDate(stageId, dateStr, stageDailyMap);
    const planValue = (shift === 'Day') ? planData.planDay : planData.planNight;
    const standardDivisor = stageConfig.standardStaffing || 14.0;
    const planLines = Math.round((planValue / standardDivisor) * 10) / 10;

    const baseNormalCount = workingLines.length;
    const otCount = validOtLines.length;
    const compOffCount = validCompOffLines.length;
    const makeUpCount = validMakeUpLines.length;
    const normalCount = Math.max(0, baseNormalCount - compOffCount);
    const totalLines = Math.max(0, baseNormalCount + otCount + makeUpCount - compOffCount); // 2b. Thực Tế Có Số Line
    const diffLines = Math.round((totalLines - planLines) * 10) / 10; // Chênh Lệch Sau Điều Chỉnh / Ca

    const otPeople = sumLinesHeadcount(validOtLines, stageId, 'total');
    const compOffPeople = sumLinesHeadcount(validCompOffLines, stageId, 'total');
    const compOffDirectPeople = sumLinesHeadcount(validCompOffLines, stageId, 'direct');
    const makeUpPeople = sumLinesHeadcount(validMakeUpLines, stageId, 'total');
    const makeUpDirectPeople = sumLinesHeadcount(validMakeUpLines, stageId, 'direct');

    const linesStatus = {};
    activeLines.forEach(lineName => {
      const lineCfg = getLineStaffingConfig(lineName, stageId);
      if (workingLines.includes(lineName)) {
        if (validCompOffLines.includes(lineName)) {
          linesStatus[lineName] = {
            status: 'COMP_OFF',
            text: 'NB',
            directVal: lineCfg.direct,
            totalVal: lineCfg.total,
            isOt: false,
            isCompOff: true,
            isMakeUp: false,
            isWorking: false
          };
        } else {
          linesStatus[lineName] = {
            status: 'NORMAL',
            text: String(Math.round(lineCfg.direct)),
            directVal: lineCfg.direct,
            totalVal: lineCfg.total,
            isOt: false,
            isCompOff: false,
            isMakeUp: false,
            isWorking: true
          };
        }
      } else if (validOtLines.includes(lineName)) {
        linesStatus[lineName] = {
          status: 'OT',
          text: 'OT',
          directVal: lineCfg.direct,
          totalVal: lineCfg.total,
          isOt: true,
          isCompOff: false,
          isMakeUp: false,
          isWorking: false
        };
      } else if (validMakeUpLines.includes(lineName)) {
        linesStatus[lineName] = {
          status: 'MAKE_UP',
          text: 'LB',
          directVal: lineCfg.direct,
          totalVal: lineCfg.total,
          isOt: false,
          isCompOff: false,
          isMakeUp: true,
          isWorking: true
        };
      } else {
        linesStatus[lineName] = {
          status: 'OFF',
          text: '',
          directVal: lineCfg.direct,
          totalVal: lineCfg.total,
          isOt: false,
          isCompOff: false,
          isMakeUp: false,
          isWorking: false
        };
      }
    });

    return {
      dateStr,
      shift,
      kip,
      planValue,
      planLines,
      normalCount,
      otCount,
      compOffCount,
      makeUpCount,
      totalLines,
      diffLines,
      otPeople,
      compOffPeople,
      compOffDirectPeople,
      makeUpPeople,
      makeUpDirectPeople,
      validOtLines,
      validCompOffLines,
      validMakeUpLines,
      workingLines,
      linesStatus
    };
  }

  /**
   * Xác định danh sách ngày cần hiển thị trong bảng điều chỉnh
   * Ưu tiên tuyệt đối khoảng thời gian người dùng đã chọn riêng (customFromDate -> customToDate),
   * giữ nguyên vẹn 100% không bị đổi lại khi web refresh / auto-sync.
   */
  function resolveAdjustmentDates(schedule) {
    const store = window.AssemblyAdjustmentStore;

    // 1. Ưu tiên tuyệt đối khoảng thời gian riêng đã chọn & lưu trong localStorage
    if (store.customFromDate && store.customToDate) {
      const customRange = generateDateRange(store.customFromDate, store.customToDate);
      if (customRange.length > 0) {
        return customRange;
      }
    }

    const mode = store.dateViewMode || 'ACTIVE_SCHEDULE';

    if (mode === 'ACTIVE_SCHEDULE') {
      if (schedule && Array.isArray(schedule.selectedDates) && schedule.selectedDates.length > 0) {
        return schedule.selectedDates;
      }
      if (schedule && Array.isArray(schedule.dates) && schedule.dates.length > 0) {
        return schedule.dates.slice(0, 7);
      }
    }

    if (mode === 'CONCEPT_WEEK') {
      return [
        '2026-11-17',
        '2026-11-18',
        '2026-11-19',
        '2026-11-20',
        '2026-11-21',
        '2026-11-22',
        '2026-11-23'
      ];
    }

    if (schedule && Array.isArray(schedule.selectedDates) && schedule.selectedDates.length > 0) {
      return schedule.selectedDates;
    }
    return [
      '2026-11-17',
      '2026-11-18',
      '2026-11-19',
      '2026-11-20',
      '2026-11-21',
      '2026-11-22',
      '2026-11-23'
    ];
  }

  /**
   * Thay đổi & cố định khoảng thời gian riêng cho Kế Hoạch Điều Chỉnh Overtime
   */
  window.handleAdjustmentDateRangeChange = function(fromVal, toVal) {
    const store = window.AssemblyAdjustmentStore;
    let fNorm = normalizeDateKey(fromVal);
    let tNorm = normalizeDateKey(toVal);

    if (!fNorm && !tNorm) {
      store.customFromDate = '';
      store.customToDate = '';
      try {
        localStorage.removeItem(FROM_DATE_KEY);
        localStorage.removeItem(TO_DATE_KEY);
      } catch (e) {}
      window.renderAssemblyAdjustmentPlan(window.__LATEST_SCHEDULE__, window.__LATEST_MP_STAGES__);
      return;
    }

    if (fNorm && !tNorm) tNorm = fNorm;
    if (!fNorm && tNorm) fNorm = tNorm;
    if (fNorm > tNorm) {
      const tmp = fNorm;
      fNorm = tNorm;
      tNorm = tmp;
    }

    store.customFromDate = fNorm;
    store.customToDate = tNorm;
    try {
      localStorage.setItem(FROM_DATE_KEY, fNorm);
      localStorage.setItem(TO_DATE_KEY, tNorm);
    } catch (e) {}

    window.renderAssemblyAdjustmentPlan(window.__LATEST_SCHEDULE__, window.__LATEST_MP_STAGES__);
    if (window.showToast) {
      window.showToast('success', `📅 Đã cố định khoảng thời gian Overtime: ${formatDateDisplay(fNorm)} → ${formatDateDisplay(tNorm)} (giữ nguyên khi tải lại trang)!`);
    }
  };

  /**
   * Chuyển đổi công đoạn cần lập kế hoạch điều chỉnh
   */
  window.handleAdjustmentStageChange = function(newStage) {
    if (!newStage || !STAGE_CONFIGS[newStage]) return;
    const store = window.AssemblyAdjustmentStore;
    store.selectedStage = newStage;
    localStorage.setItem(SELECTED_STAGE_KEY, newStage);
    store.otMap = loadStoredOtMap(newStage);
    store.compOffMap = loadStoredCompOffMap(newStage);
    store.makeUpMap = loadStoredMakeUpMap(newStage);
    window.renderAssemblyAdjustmentPlan(window.__LATEST_SCHEDULE__, window.__LATEST_MP_STAGES__);
    if (window.showToast) {
      window.showToast('info', `Đã chuyển Kế Hoạch Điều Chỉnh Overtime, Nghỉ Bù & Làm Bù sang công đoạn: ${STAGE_CONFIGS[newStage].name}`);
    }
  };

  /**
   * RENDER CHÍNH: KẾ HOẠCH ĐIỀU CHỈNH OVERTIME BÊN DƯỚI BIỂU ĐỒ
   */
  window.renderAssemblyAdjustmentPlan = function(schedule, stagesForManpower) {
    const container = document.getElementById('datamassAssemblyAdjustmentPlanContainer');
    if (!container) return;

    // Lưu vị trí cuộn trước khi re-render để không bị giật / nhảy trang
    const prevWinY = window.scrollY || window.pageYOffset || document.documentElement.scrollTop || 0;
    const prevWinX = window.scrollX || window.pageXOffset || document.documentElement.scrollLeft || 0;
    const prevScrollWrap = container.querySelector('.assembly-adj-scroll-wrap');
    const prevWrapTop = prevScrollWrap ? prevScrollWrap.scrollTop : null;
    const prevWrapLeft = prevScrollWrap ? prevScrollWrap.scrollLeft : null;

    const store = window.AssemblyAdjustmentStore;
    const isAdmin = isAdjustmentAdmin();
    const canPlan = canUserPlanOvertime();
    const isCollapsed = Boolean(store.isCollapsed);
    const activeSched = schedule || window.__LATEST_SCHEDULE__;
    const dates = resolveAdjustmentDates(activeSched);

    const activeStageId = store.selectedStage || DEFAULT_STAGE;
    const activeStageConfig = STAGE_CONFIGS[activeStageId] || STAGE_CONFIGS[DEFAULT_STAGE];
    const activeLines = activeStageConfig.lines || STAGE_CONFIGS[DEFAULT_STAGE].lines;

    // Xây dựng bản đồ stageDailyMap đồng bộ 100% với Bảng 1 & Biểu đồ trên toàn bộ khoảng ngày đang hiển thị
    const stageDailyMap = {};
    const stages = window.__LATEST_MP_STAGES__ || [];
    const matchStage = (s) => {
      if (!s) return false;
      if (s.stage === activeStageId || s.saveStage === activeStageId) return true;
      if (activeStageId === 'HARD TEST' && (s.isHardtestGroup || s.stage === 'SUM HARDTEST' || s.saveStage === 'HARDTEST_TOTAL')) return true;
      return false;
    };

    const fillDailyMapFromSummary = (sumObj) => {
      if (!sumObj || !Array.isArray(sumObj.daily)) return;
      sumObj.daily.forEach(d => {
        const entry = toResolvedPlanEntry(d);
        stageDailyMap[normalizeDateKey(d.date)] = entry;
        stageDailyMap[String(d.date).trim()] = entry;
      });
    };

    if (window.AppStore && typeof window.AppStore.getStageDailySummaries === 'function' && dates.length > 0) {
      try {
        const queryStage = (activeStageId === 'HARD TEST') ? 'HARDTEST_TOTAL' : activeStageId;
        const freshRes = window.AppStore.getStageDailySummaries({
          fromDate: toMdYVariant(dates[0]),
          toDate: toMdYVariant(dates[dates.length - 1]),
          shiftFilter: 'ALL',
          stageFilter: queryStage
        });
        const freshSum = freshRes.hardtestGroupSummary && activeStageId === 'HARD TEST'
          ? freshRes.hardtestGroupSummary
          : ((freshRes.summaries || []).find(matchStage) || freshRes.totalSummary);
        fillDailyMapFromSummary(freshSum);
      } catch (e) {}
    }

    const currentStageSum = (stagesForManpower || []).find(matchStage)
      || stages.find(matchStage)
      || (activeSched && activeSched.stageSummaries ? activeSched.stageSummaries.find(matchStage) : null);

    if (currentStageSum && Array.isArray(currentStageSum.daily)) {
      currentStageSum.daily.forEach(d => {
        const normD = normalizeDateKey(d.date);
        if (!stageDailyMap[normD]) {
          const entry = toResolvedPlanEntry(d);
          stageDailyMap[normD] = entry;
          stageDailyMap[String(d.date).trim()] = entry;
        }
      });
    }

    const columns = [];
    dates.forEach(dStr => {
      columns.push({ dateStr: dStr, shift: 'Day' });
      columns.push({ dateStr: dStr, shift: 'Night' });
    });

    const colsData = columns.map(col => calculateShiftAdjustmentMetrics(col.dateStr, col.shift, stageDailyMap, activeStageId));

    // ====================================================================
    // TÍNH TOÁN CỘT TỔNG CỘNG (SUMMARY COLUMN) - ĐƯỢC CHUYỂN SANG BÊN TRÁI
    // ====================================================================
    const summary = {
      totalPlanValue: colsData.reduce((acc, c) => acc + c.planValue, 0),
      totalPlanLines: Math.round(colsData.reduce((acc, c) => acc + c.planLines, 0) * 10) / 10,
      totalActualLines: colsData.reduce((acc, c) => acc + c.totalLines, 0),
      totalDiffLines: 0,
      totalOtLinesCount: colsData.reduce((acc, c) => acc + c.otCount, 0),
      totalOtPeopleCount: Math.round(colsData.reduce((acc, c) => acc + c.otPeople, 0) * 10) / 10,
      totalCompOffLinesCount: colsData.reduce((acc, c) => acc + (c.compOffCount || 0), 0),
      totalCompOffPeopleCount: Math.round(colsData.reduce((acc, c) => acc + (c.compOffPeople || 0), 0) * 10) / 10,
      totalMakeUpLinesCount: colsData.reduce((acc, c) => acc + (c.makeUpCount || 0), 0),
      totalMakeUpPeopleCount: Math.round(colsData.reduce((acc, c) => acc + (c.makeUpPeople || 0), 0) * 10) / 10,
      totalShortageShifts: colsData.filter(c => c.diffLines < 0).length,
      linesSummary: {}
    };
    summary.totalDiffLines = Math.round((summary.totalActualLines - summary.totalPlanLines) * 10) / 10;

    activeLines.forEach(lineName => {
      const lineCfg = getLineStaffingConfig(lineName, activeStageId);
      let otShifts = 0;
      let compOffShifts = 0;
      let makeUpShifts = 0;
      let normalShifts = 0;

      colsData.forEach(c => {
        if (c.validOtLines.includes(lineName)) otShifts++;
        if (c.validCompOffLines && c.validCompOffLines.includes(lineName)) compOffShifts++;
        if (c.validMakeUpLines && c.validMakeUpLines.includes(lineName)) makeUpShifts++;
        if (c.workingLines.includes(lineName) && !(c.validCompOffLines && c.validCompOffLines.includes(lineName))) normalShifts++;
      });

      const totalLineOtPeople = Math.round(otShifts * lineCfg.total * 10) / 10;
      const totalLineCompOffPeople = Math.round(compOffShifts * lineCfg.total * 10) / 10;
      const totalLineMakeUpPeople = Math.round(makeUpShifts * lineCfg.total * 10) / 10;
      summary.linesSummary[lineName] = {
        otShifts,
        compOffShifts,
        makeUpShifts,
        normalShifts,
        totalLineOtPeople,
        totalLineCompOffPeople,
        totalLineMakeUpPeople,
        direct: lineCfg.direct,
        total: lineCfg.total,
        owningKip: lineCfg.owningKip
      };
    });

    const activeToolMode = store.toolMode || 'AUTO';

    const historyCount = (store.history || []).length;
    const activeFromIso = store.customFromDate || (dates.length > 0 ? normalizeDateKey(dates[0]) : '');
    const activeToIso = store.customToDate || (dates.length > 0 ? normalizeDateKey(dates[dates.length - 1]) : '');

    let html = `
      <div class="section-card assembly-adjustment-card" id="assemblyAdjustmentSectionCard" style="border: 1px solid rgba(245, 158, 11, 0.35); box-shadow: 0 4px 20px rgba(0, 0, 0, 0.25);">
        <!-- Header Row: Tiêu đề + Chọn công đoạn + Chọn khoảng ngày cố định + Thu gọn -->
        <div class="section-header-row" style="flex-wrap: wrap; gap: 0.65rem; justify-content: space-between; align-items: center; border-bottom: 1px solid var(--border-glass, rgba(255, 255, 255, 0.08)); padding-bottom: 0.75rem;">
          <div class="section-title-wrap" style="display: flex; align-items: center; gap: 0.65rem;">
            <div class="section-icon-badge" style="background: rgba(245, 158, 11, 0.18); border-color: rgba(245, 158, 11, 0.45); color: #fbbf24; font-size: 1.25rem;">
              ⚡
            </div>
            <div>
              <div style="display: flex; align-items: center; gap: 0.55rem; flex-wrap: wrap;">
                <h2 style="font-size: 1.05rem; font-weight: 800; color: #f8fafc; margin: 0; letter-spacing: -0.01em;">
                  📋 KẾ HOẠCH ĐIỀU CHỈNH OVERTIME
                </h2>
                <button type="button" class="btn-section-fs" onclick="window.toggleSectionFullscreen('#assemblyAdjustmentSectionCard', 'Kế Hoạch Điều Chỉnh Overtime')" title="Mở rộng toàn màn hình Kế Hoạch Điều Chỉnh Overtime">
                  ⛶ Mở rộng toàn màn hình
                </button>

                ${isAdmin ? `
                  <span class="badge" style="background: rgba(16, 185, 129, 0.2); color: #34d399; font-size: 0.72rem; font-weight: 700; border: 1px solid rgba(52, 211, 153, 0.4); padding: 0.15rem 0.5rem; border-radius: 4px; display: inline-flex; align-items: center; gap: 0.25rem;">
                    👑 Admin (Toàn Quyền Lập OT)
                  </span>
                  <button type="button" class="btn btn-secondary" onclick="window.handleOpenAdminOtPermissionsModal()" style="padding: 0.2rem 0.65rem; font-size: 0.725rem; font-weight: 700; color: #fbbf24; border-color: rgba(245, 158, 11, 0.45); display: inline-flex; align-items: center; gap: 0.35rem; border-radius: 6px; background: rgba(245, 158, 11, 0.12); cursor: pointer;" title="Quản lý và phê duyệt quyền lập kế hoạch Overtime cho các User khác">
                    <span>👥 Duyệt Quyền Lập OT</span>
                    ${store.otPendingCount > 0 ? `<span style="background: #ef4444; color: #fff; padding: 1px 6px; border-radius: 10px; font-size: 0.68rem; font-weight: 800;">${store.otPendingCount} chờ</span>` : ''}
                  </button>
                ` : (canPlan ? `
                  <span class="badge" style="background: rgba(16, 185, 129, 0.2); color: #34d399; font-size: 0.72rem; font-weight: 700; border: 1px solid rgba(52, 211, 153, 0.4); padding: 0.15rem 0.5rem; border-radius: 4px; display: inline-flex; align-items: center; gap: 0.25rem;" title="Tài khoản của bạn đã được Admin phê duyệt cấp quyền lập kế hoạch Overtime!">
                    ✅ Đã Được Admin Cấp Quyền Lập OT
                  </span>
                ` : `
                  <span class="badge" style="background: rgba(239, 68, 68, 0.18); color: #fca5a5; font-size: 0.72rem; font-weight: 700; border: 1px solid rgba(248, 113, 113, 0.4); padding: 0.15rem 0.5rem; border-radius: 4px; display: inline-flex; align-items: center; gap: 0.25rem;" title="Mặc định chỉ Admin mới có quyền lập Overtime. Các user khác cần gửi yêu cầu để Admin phê duyệt.">
                    🔒 Chỉ Xem (Cần Admin cấp quyền)
                  </span>
                  <button type="button" class="btn btn-secondary" onclick="window.handleOpenRequestOtPermissionModal()" style="padding: 0.2rem 0.65rem; font-size: 0.725rem; font-weight: 700; color: #38bdf8; border-color: rgba(56, 189, 248, 0.45); display: inline-flex; align-items: center; gap: 0.35rem; border-radius: 6px; background: rgba(56, 189, 248, 0.12); cursor: pointer;" title="Gửi yêu cầu tới Admin Bùi Anh Tuấn để xin cấp quyền lập kế hoạch Overtime">
                    <span>📝 Xin Quyền Lập Kế Hoạch OT</span>
                  </button>
                `)}

                <!-- CHỨC NĂNG CHỌN CÔNG ĐOẠN BÊN CẠNH -->
                <div style="display: inline-flex; align-items: center; gap: 0.35rem; background: rgba(15, 23, 42, 0.85); padding: 0.18rem 0.5rem; border-radius: 6px; border: 1px solid rgba(167, 139, 250, 0.45);">
                  <span style="font-size: 0.75rem; font-weight: 700; color: #c4b5fd;">Công đoạn:</span>
                  <select id="adjStageSelect" class="select-filter" onchange="window.handleAdjustmentStageChange(this.value)" style="padding: 0.2rem 0.55rem; font-size: 0.775rem; font-weight: 800; border-radius: 4px; background: #1e1b4b; border: 1px solid #8b5cf6; color: #fde047; cursor: pointer; outline: none;" title="Chọn công đoạn để lập kế hoạch điều chỉnh Overtime">
                    ${Object.keys(STAGE_CONFIGS).map(stKey => `
                      <option value="${stKey}" ${stKey === activeStageId ? 'selected' : ''}>${STAGE_CONFIGS[stKey].name}</option>
                    `).join('')}
                  </select>
                </div>

                <!-- BỘ CHỌN KHOẢNG NGÀY RIÊNG (CỐ ĐỊNH KHÔNG ĐỔI KHI WEB REFRESH) -->
                <div class="adj-date-range-picker" style="display: inline-flex; align-items: center; gap: 0.35rem; background: rgba(15, 23, 42, 0.9); padding: 0.18rem 0.55rem; border-radius: 8px; border: 1px solid rgba(96, 165, 250, 0.4); font-size: 0.75rem; color: #e2e8f0;" title="Chọn khoảng thời gian riêng cho Kế Hoạch Điều Chỉnh Overtime — giữ nguyên cố định khi web refresh">
                  <span style="font-weight: 800; color: #60a5fa;">📅 Ngày:</span>
                  <span style="font-weight: 600; color: #cbd5e1;">Từ</span>
                  <input type="date" id="adjFromDateInput" value="${activeFromIso}"
                         onchange="window.handleAdjustmentDateRangeChange(this.value, document.getElementById('adjToDateInput')?.value)"
                         style="padding: 0.16rem 0.45rem; font-size: 0.75rem; font-weight: 700; border-radius: 6px; background: #0f172a; border: 1px solid rgba(148, 163, 184, 0.45); color: #f8fafc; cursor: pointer; outline: none; color-scheme: dark;" />
                  <span style="font-weight: 600; color: #cbd5e1;">Đến</span>
                  <input type="date" id="adjToDateInput" value="${activeToIso}"
                         onchange="window.handleAdjustmentDateRangeChange(document.getElementById('adjFromDateInput')?.value, this.value)"
                         style="padding: 0.16rem 0.45rem; font-size: 0.75rem; font-weight: 700; border-radius: 6px; background: #0f172a; border: 1px solid rgba(148, 163, 184, 0.45); color: #f8fafc; cursor: pointer; outline: none; color-scheme: dark;" />
                </div>

                <!-- THANH CHỌN XƯỞNG CHO KẾ HOẠCH ĐIỀU CHỈNH OVERTIME (V01) -->
                ${(typeof window.createFactoryFilterHtml === 'function') ? window.createFactoryFilterHtml('margin-left: 0.25rem;') : ''}

                <button type="button" class="btn-filter-toggle" onclick="window.toggleAssemblyAdjustmentCollapse()" style="font-size: 0.75rem; padding: 0.2rem 0.6rem;" title="Thu gọn hoặc Mở rộng Bảng Điều Chỉnh">
                  ${isCollapsed ? '🔽 Mở rộng' : '🔼 Thu gọn'}
                </button>
              </div>
            </div>
          </div>

          <!-- Quick Action Buttons Toolbar -->
          <div style="display: flex; gap: 0.45rem; align-items: center; flex-wrap: wrap;">
            <!-- Người lập Plan (tự động theo User đăng nhập) -->
            ${(() => {
              const effPlanner = getAdjEffectivePlannerName();
              const effTime = getAdjLatestTimeShiftInfo();
              return canPlan ? `
                <button type="button" class="btn btn-secondary sim-btn-planner" onclick="window.handleEditAssemblyAdjPlannerName()" style="padding: 0.2rem 0.65rem; font-size: 0.725rem; font-weight: 700; color: #38bdf8; border-color: rgba(56, 189, 248, 0.45); display: inline-flex; align-items: center; gap: 0.35rem; border-radius: 6px; background: rgba(15, 23, 42, 0.8); cursor: pointer;" title="Tự động lấy theo User đăng nhập — Bấm để sửa tay nếu cần">
                  <span>👤 Người lập: <strong id="adjPlannerBadgeName" style="color: #fbbf24;">${escapeHtml(effPlanner)}</strong></span>
                  <span style="font-size: 0.65rem; opacity: 0.8;">✏️</span>
                </button>
                <button type="button" class="btn btn-secondary adj-plan-datetime-badge" onclick="window.handleEditAssemblyAdjPlanDate()" style="padding: 0.2rem 0.65rem; font-size: 0.725rem; font-weight: 700; color: #38bdf8; border-color: rgba(56, 189, 248, 0.45); display: inline-flex; align-items: center; gap: 0.35rem; border-radius: 6px; background: rgba(15, 23, 42, 0.8); cursor: pointer; white-space: nowrap;" title="Ngày / Giờ / Ca lập Kế Hoạch Điều Chỉnh — Bấm để chỉnh sửa Ngày lập nếu cần">
                  <span>📅 <strong id="adjPlanDateBadge" style="color: #38bdf8;">${escapeHtml(effTime.dateStr)}</strong></span>
                  <span style="opacity: 0.6;">•</span>
                  <span>⏰ <strong id="adjPlanTimeBadge">${escapeHtml(effTime.timeStr)}</strong></span>
                  <span style="opacity: 0.6;">•</span>
                  <span><strong id="adjPlanShiftBadge">${escapeHtml(effTime.shiftStr)}</strong></span>
                  <span style="font-size: 0.65rem; opacity: 0.8;">✏️</span>
                </button>
              ` : `
                <div style="padding: 0.2rem 0.65rem; font-size: 0.725rem; font-weight: 700; color: #94a3b8; border: 1px solid rgba(148, 163, 184, 0.25); display: inline-flex; align-items: center; gap: 0.35rem; border-radius: 6px; background: rgba(15, 23, 42, 0.5); cursor: default;" title="Người lập Plan (Tự động theo User đăng nhập)">
                  <span>👤 Người lập: <strong id="adjPlannerBadgeName" style="color: #fbbf24;">${escapeHtml(effPlanner)}</strong></span>
                </div>
                <div class="adj-plan-datetime-badge" style="padding: 0.2rem 0.65rem; font-size: 0.725rem; font-weight: 700; color: #94a3b8; border: 1px solid rgba(148, 163, 184, 0.25); display: inline-flex; align-items: center; gap: 0.35rem; border-radius: 6px; background: rgba(15, 23, 42, 0.5); cursor: default; white-space: nowrap;" title="Ngày / Giờ / Ca lập Kế Hoạch Điều Chỉnh">
                  <span>📅 <strong id="adjPlanDateBadge" style="color: #38bdf8;">${escapeHtml(effTime.dateStr)}</strong></span>
                  <span style="opacity: 0.6;">•</span>
                  <span>⏰ <strong id="adjPlanTimeBadge">${escapeHtml(effTime.timeStr)}</strong></span>
                  <span style="opacity: 0.6;">•</span>
                  <span><strong id="adjPlanShiftBadge">${escapeHtml(effTime.shiftStr)}</strong></span>
                </div>
              `;
            })()}

            <!-- Lưu Tạm -->
            ${canPlan ? `
              <button type="button" class="btn btn-secondary" onclick="window.handleSaveAssemblyAdjDraft()" style="padding: 0.2rem 0.6rem; font-size: 0.725rem; font-weight: 700; color: #38bdf8; border-color: rgba(56, 189, 248, 0.45); display: inline-flex; align-items: center; gap: 0.3rem; border-radius: 6px; background: rgba(56, 189, 248, 0.12); cursor: pointer;" title="Lưu tạm tiến độ Kế Hoạch Điều Chỉnh">
                <span>💾 Lưu Tạm</span>
              </button>
            ` : `
              <button type="button" class="btn btn-secondary" disabled style="padding: 0.2rem 0.6rem; font-size: 0.725rem; font-weight: 700; color: #64748b; border-color: rgba(100, 116, 139, 0.3); display: inline-flex; align-items: center; gap: 0.3rem; border-radius: 6px; background: rgba(15, 23, 42, 0.4); opacity: 0.45; cursor: not-allowed;" title="[Khóa] Cần quyền Admin hoặc được Admin phê duyệt để Lưu Tạm">
                <span>💾 Lưu Tạm 🔒</span>
              </button>
            `}

            <!-- Hoàn Thành -->
            ${canPlan ? `
              <button type="button" class="btn btn-primary" onclick="window.handleCompleteAssemblyAdjPlan()" style="padding: 0.2rem 0.65rem; font-size: 0.725rem; font-weight: 700; color: #fff; background: linear-gradient(135deg, #059669 0%, #10b981 100%); border-color: #10b981; display: inline-flex; align-items: center; gap: 0.3rem; border-radius: 6px; box-shadow: 0 2px 8px rgba(16, 185, 129, 0.3); cursor: pointer;" title="Hoàn thành Kế Hoạch Điều Chỉnh, lưu lịch sử và đồng bộ cho tất cả User">
                <span>✅ Hoàn Thành</span>
              </button>
            ` : `
              <button type="button" class="btn btn-primary" disabled style="padding: 0.2rem 0.65rem; font-size: 0.725rem; font-weight: 700; color: #94a3b8; background: rgba(30, 41, 59, 0.6); border: 1px solid rgba(100, 116, 139, 0.3); display: inline-flex; align-items: center; gap: 0.3rem; border-radius: 6px; opacity: 0.45; cursor: not-allowed;" title="[Khóa] Cần quyền Admin hoặc được Admin phê duyệt để Hoàn Thành">
                <span>✅ Hoàn Thành 🔒</span>
              </button>
            `}

            <!-- Đồng Bộ Plan -->
            <button type="button" class="btn btn-secondary" onclick="window.handleForceSyncAssemblyAdjPlan()" style="padding: 0.2rem 0.65rem; font-size: 0.725rem; font-weight: 700; color: #34d399; border-color: rgba(52, 211, 153, 0.45); display: inline-flex; align-items: center; gap: 0.35rem; border-radius: 6px; background: rgba(52, 211, 153, 0.1); cursor: pointer;" title="Đồng bộ ngay lập tức bản Kế Hoạch Điều Chỉnh mới nhất giữa các User / Tabs">
              <span>🔄 Đồng Bộ Plan</span>
            </button>

            <!-- Lịch Sử Plan -->
            <button type="button" class="btn btn-secondary" onclick="window.handleOpenAssemblyAdjHistoryModal()" style="padding: 0.2rem 0.6rem; font-size: 0.725rem; font-weight: 700; color: #fbbf24; border-color: rgba(251, 191, 36, 0.45); display: inline-flex; align-items: center; gap: 0.3rem; border-radius: 6px; background: rgba(251, 191, 36, 0.1); cursor: pointer;" title="Xem lịch sử các bản Kế Hoạch Điều Chỉnh đã hoàn thành">
              <span>📜 Lịch Sử Plan</span>
              <span id="adjHistoryBadge" style="background: rgba(251, 191, 36, 0.3); color: #fbbf24; padding: 0.05rem 0.35rem; border-radius: 9999px; font-size: 0.65rem; font-weight: 800;">${historyCount}</span>
            </button>

            <!-- Reset -->
            ${isAdmin ? `
              <button type="button" class="btn btn-secondary" onclick="window.handleResetAssemblyAdjustmentPlan()" style="padding: 0.2rem 0.6rem; font-size: 0.725rem; font-weight: 700; color: #f87171; border-color: rgba(248, 113, 113, 0.45); display: inline-flex; align-items: center; gap: 0.3rem; border-radius: 6px; background: rgba(248, 113, 113, 0.12); cursor: pointer;" title="Đặt lại toàn bộ Line OT của công đoạn này về mặc định">
                <span>🔄 Reset</span>
              </button>
            ` : `
              <button type="button" class="btn btn-secondary" disabled style="padding: 0.2rem 0.6rem; font-size: 0.725rem; font-weight: 700; color: #64748b; border-color: rgba(100, 116, 139, 0.3); display: inline-flex; align-items: center; gap: 0.3rem; border-radius: 6px; background: rgba(15, 23, 42, 0.4); opacity: 0.45; cursor: not-allowed;" title="[Khóa] Chỉ Quản Trị Viên (Admin) mới có quyền Reset">
                <span>🔄 Reset 🔒</span>
              </button>
            `}

            <!-- Cấu Hình Line Kíp (Chỉ Admin) -->
            ${isAdmin ? `
              <button type="button" class="btn btn-secondary" onclick="window.openKipLineConfigModal()" style="font-size: 0.725rem; padding: 0.2rem 0.55rem;" title="Mở modal Cấu Hình Line & Định Mức Nhân Lực (Chỉ Admin)">
                <span>⚙️ Cấu Hình Line Kíp</span>
              </button>
            ` : ''}

            <!-- Copy Cho Sheet -->
            <button type="button" class="btn btn-sheet-copy" onclick="window.handleCopyAssemblyAdjustmentTable()" style="font-size: 0.725rem; padding: 0.2rem 0.55rem;" title="Sao chép bảng Kế Hoạch Điều Chỉnh cho Google Sheets / Excel">
              <span>📋 Copy Cho Sheet</span>
            </button>

            <!-- Xuất CSV -->
            <button type="button" class="btn btn-sheet-export" onclick="window.handleExportAssemblyAdjustmentCSV()" style="font-size: 0.725rem; padding: 0.2rem 0.55rem;" title="Tải file CSV UTF-8">
              <span>📥 Xuất CSV</span>
            </button>

            <!-- Áp Dụng Bảng 1 -->
            ${isAdmin ? `
              <button type="button" class="btn btn-primary" onclick="window.handleApplyAssemblyAdjustmentToTable1()" style="font-size: 0.725rem; padding: 0.2rem 0.55rem; background: linear-gradient(135deg, #059669, #10b981); border: none; cursor: pointer;" title="Đưa số người làm thêm (Số Người OT) vào dòng Thực Tế Bổ Sung của Bảng 1">
                <span>👥 Áp Dụng Bảng 1</span>
              </button>
            ` : `
              <button type="button" class="btn btn-primary" disabled style="font-size: 0.725rem; padding: 0.2rem 0.55rem; background: rgba(30, 41, 59, 0.6); border: 1px solid rgba(100, 116, 139, 0.3); color: #94a3b8; opacity: 0.45; cursor: not-allowed;" title="[Khóa] Chỉ Quản Trị Viên (Admin) mới có quyền Áp Dụng Bảng 1">
                <span>👥 Áp Dụng Bảng 1 🔒</span>
              </button>
            `}
          </div>
        </div>

        <!-- Body Container (Hỗ trợ thu gọn/mở rộng) -->
        <div id="assemblyAdjustmentTableBodyWrap" style="${isCollapsed ? 'display: none;' : 'margin-top: 0.75rem;'}">
          <!-- THANH TÍCH HỢP CHỌN CHẾ ĐỘ ĐIỀU CHỈNH: OT • NGHỈ BÙ (NB) • LÀM BÙ (LB) -->
          <div id="adjToolModeBar" style="display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 0.5rem; margin-bottom: 0.55rem; padding: 0.45rem 0.75rem; background: rgba(15, 23, 42, 0.78); border: 1px solid rgba(148, 163, 184, 0.25); border-radius: 8px;">
            <div style="display: flex; align-items: center; gap: 0.45rem; flex-wrap: wrap;">
              <span style="font-size: 0.76rem; font-weight: 800; color: #e2e8f0;">🎛️ Tích hợp chọn điều chỉnh:</span>
              <button type="button" onclick="window.handleSetAssemblyToolMode('AUTO')" data-tool-mode="AUTO"
                      style="padding: 0.24rem 0.6rem; font-size: 0.74rem; font-weight: 800; border-radius: 6px; cursor: pointer; border: 1.5px solid ${activeToolMode === 'AUTO' ? '#a855f7' : 'rgba(148,163,184,0.28)'}; background: ${activeToolMode === 'AUTO' ? 'rgba(168, 85, 247, 0.25)' : 'rgba(15,23,42,0.75)'}; color: ${activeToolMode === 'AUTO' ? '#e9d5ff' : '#cbd5e1'};"
                      title="Mặc định thông minh: Bấm ô trống (+) để bật/tắt OT; bấm ô số (VD: 14) để bật/tắt Nghỉ Bù (NB); bấm ô LB để tắt LB">
                ✨ Tự động (OT &amp; NB)
              </button>
              <button type="button" onclick="window.handleSetAssemblyToolMode('OT')" data-tool-mode="OT"
                      style="padding: 0.24rem 0.6rem; font-size: 0.74rem; font-weight: 900; border-radius: 6px; cursor: pointer; border: 1.5px solid ${activeToolMode === 'OT' ? '#facc15' : 'rgba(250,204,21,0.35)'}; background: ${activeToolMode === 'OT' ? '#fde047' : 'rgba(250,204,21,0.1)'}; color: ${activeToolMode === 'OT' ? '#000000' : '#fde047'};"
                      title="Chế độ OT: Bấm vào các ô ca đang nghỉ (+) để bật/hủy Tăng Ca (OT)">
                ⚡ OT (${summary.totalOtLinesCount})
              </button>
              <button type="button" onclick="window.handleSetAssemblyToolMode('NB')" data-tool-mode="NB"
                      style="padding: 0.24rem 0.6rem; font-size: 0.74rem; font-weight: 900; border-radius: 6px; cursor: pointer; border: 1.5px solid ${activeToolMode === 'NB' ? '#38bdf8' : 'rgba(56,189,248,0.35)'}; background: ${activeToolMode === 'NB' ? '#38bdf8' : 'rgba(56,189,248,0.1)'}; color: ${activeToolMode === 'NB' ? '#082f49' : '#38bdf8'};"
                      title="Chế độ Nghỉ Bù (NB): Bấm vào các ô Line đang có lịch làm (VD: 14) để cho Nghỉ Bù">
                🛌 Nghỉ Bù - NB (${summary.totalCompOffLinesCount})
              </button>
              <button type="button" onclick="window.handleSetAssemblyToolMode('LB')" data-tool-mode="LB"
                      style="padding: 0.24rem 0.6rem; font-size: 0.74rem; font-weight: 900; border-radius: 6px; cursor: pointer; border: 1.5px solid ${activeToolMode === 'LB' ? '#4ade80' : 'rgba(74,222,128,0.35)'}; background: ${activeToolMode === 'LB' ? '#4ade80' : 'rgba(74,222,128,0.1)'}; color: ${activeToolMode === 'LB' ? '#052e16' : '#4ade80'};"
                      title="Chế độ Làm Bù (LB): Bấm vào các ô ca đang nghỉ (+) để bố trí Line Làm Bù">
                🔄 Làm Bù - LB (${summary.totalMakeUpLinesCount})
              </button>
            </div>
            <div style="font-size: 0.72rem; color: #94a3b8;">
              <strong style="color: ${activeToolMode === 'LB' ? '#4ade80' : (activeToolMode === 'NB' ? '#38bdf8' : (activeToolMode === 'OT' ? '#fde047' : '#e9d5ff'))};">
                ${activeToolMode === 'LB' ? '🔄 Đang chọn: LÀM BÙ (LB) — bấm ô (+) hoặc OT để chuyển thành LB'
                  : (activeToolMode === 'NB' ? '🛌 Đang chọn: NGHỈ BÙ (NB) — bấm ô có số người (14) để cho NB'
                  : (activeToolMode === 'OT' ? '⚡ Đang chọn: TĂNG CA (OT) — bấm ô (+) hoặc LB để chuyển thành OT'
                  : '✨ Chế độ Tự động: (+) ➔ OT • (14) ➔ NB • Chọn nút 🔄 Làm Bù để gán LB'))}
              </strong>
            </div>
          </div>

          <div class="table-container assembly-adj-scroll-wrap" style="overflow: auto; max-height: 620px; border: 1px solid var(--border-glass, #334155); border-radius: 8px;">
            <table class="data-table assembly-adj-table" id="assemblyAdjustmentTable" style="width: 100%; border-collapse: separate; border-spacing: 0; font-size: 0.8rem;">
              <thead>
                <!-- HEADER DUY NHẤT GỘP 2 DÒNG GỌN (DD/MM/26 + Day/Night - Kíp) & ĐÓNG BĂNG CỐ ĐỊNH Ở ĐỈNH BẢNG (top: 0) -->
                <tr class="adj-header-shift-row" style="background: var(--bg-card-solid, #1e293b);">
                  <th class="sticky-col-header" style="position: sticky; top: 0; left: 0; z-index: 35; background: var(--bg-card-solid, #1e293b); color: #f8fafc; font-weight: 800; border-right: 1px solid var(--border-glass, #334155); border-bottom: 2px solid var(--border-glass, #475569); text-align: left; padding: 0.35rem 0.55rem; min-width: 220px; max-width: 220px; width: 220px; height: 42px; box-sizing: border-box; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; text-transform: none;">
                    📅 CA SẢN XUẤT
                  </th>
                  <!-- CỘT TỔNG CỘNG: CỐ ĐỊNH BÊN TRÁI CẠNH CỘT 1 -->
                  <th class="sticky-col-summary-header" style="position: sticky; top: 0; left: 220px; z-index: 34; background: #0f172a; color: #fbbf24; font-weight: 900; font-size: 0.72rem; text-align: center; border-right: 2px solid rgba(245, 158, 11, 0.5); border-bottom: 2px solid var(--border-glass, #475569); padding: 0.3rem 0.2rem; min-width: 75px; max-width: 75px; width: 75px; height: 42px; box-sizing: border-box; box-shadow: 4px 0 10px rgba(0,0,0,0.25); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; text-transform: none;">
                    <div style="line-height: 1.25;">TỔNG</div>
                    <div style="line-height: 1.25; font-size: 0.68rem;">(${colsData.length} ca)</div>
                  </th>
                  ${colsData.map(cd => {
                    const isDay = cd.shift === 'Day';
                    return `
                      <th style="position: sticky; top: 0; z-index: 25; background: var(--bg-card-solid, #1e293b); color: #f8fafc; font-weight: 800; font-size: 0.73rem; text-align: center; border-right: 1px solid var(--border-glass, #334155); border-bottom: 2px solid var(--border-glass, #475569); padding: 0.25rem 0.3rem; min-width: 68px; height: 42px; box-sizing: border-box; white-space: nowrap; text-transform: none; line-height: 1.25;" title="Ngày ${formatDateDisplay(cd.dateStr)} • Ca ${cd.shift} • Kíp ${cd.kip}">
                        <div style="line-height: 1.25;">${formatDateDisplay(cd.dateStr)}</div>
                        <div style="line-height: 1.25;"><span style="color: ${isDay ? '#fbbf24' : '#c084fc'};">${cd.shift}</span> - <span style="color: #fde047;">${cd.kip}</span></div>
                      </th>
                    `;
                  }).join('')}
                </tr>
              </thead>

              <tbody>
                <!-- 1. KẾ HOẠCH CẦN (PLAN) -->
                <tr class="adj-row-plan" style="background: rgba(59, 130, 246, 0.08);">
                  <td class="sticky-col-cell" style="position: sticky; left: 0; z-index: 10; background: #0f1a30; font-weight: 700; color: #93c5fd; border-right: 1px solid var(--border-glass, #334155); border-bottom: 1px solid var(--border-glass, #334155); padding: 0.35rem 0.55rem; min-width: 220px; max-width: 220px; width: 220px; box-sizing: border-box; white-space: nowrap;">
                    👷 1. Kế Hoạch Cần (Plan)
                  </td>
                  <!-- TỔNG CỘNG PLAN (BÊN TRÁI) -->
                  <td class="sticky-col-summary-cell" style="position: sticky; left: 220px; z-index: 9; text-align: right; font-weight: 900; color: #93c5fd; font-size: 0.85rem; border-right: 2px solid rgba(245, 158, 11, 0.5); border-bottom: 1px solid var(--border-glass, #334155); padding: 0.35rem 0.5rem; background: #0b1329; box-shadow: 4px 0 10px rgba(0,0,0,0.25); min-width: 75px; max-width: 75px; width: 75px; box-sizing: border-box;">
                    ${summary.totalPlanValue.toFixed(1)}
                  </td>
                  ${colsData.map(cd => `
                    <td style="text-align: right; font-weight: 700; color: #93c5fd; border-right: 1px solid var(--border-glass, #334155); border-bottom: 1px solid var(--border-glass, #334155); padding: 0.35rem 0.55rem;">
                      ${cd.planValue.toFixed(1)}
                    </td>
                  `).join('')}
                </tr>

                <!-- 1B. KẾ HOẠCH CẦN SỐ LINE -->
                <tr class="adj-row-plan-lines" style="background: rgba(147, 51, 234, 0.06);">
                  <td class="sticky-col-cell" style="position: sticky; left: 0; z-index: 10; background: #16122c; font-weight: 700; color: #c084fc; border-right: 1px solid var(--border-glass, #334155); border-bottom: 1px solid var(--border-glass, #334155); padding: 0.35rem 0.55rem; min-width: 220px; max-width: 220px; width: 220px; box-sizing: border-box; white-space: nowrap;">
                    🏭 1b. Kế Hoạch Cần Số Line
                  </td>
                  <!-- TỔNG CỘNG LINE CẦN (BÊN TRÁI) -->
                  <td class="sticky-col-summary-cell" style="position: sticky; left: 220px; z-index: 9; text-align: right; font-weight: 900; color: #c084fc; font-size: 0.85rem; border-right: 2px solid rgba(245, 158, 11, 0.5); border-bottom: 1px solid var(--border-glass, #334155); padding: 0.35rem 0.5rem; background: #0b1329; box-shadow: 4px 0 10px rgba(0,0,0,0.25); min-width: 75px; max-width: 75px; width: 75px; box-sizing: border-box;">
                    ${summary.totalPlanLines.toFixed(1)}
                  </td>
                  ${colsData.map(cd => `
                    <td style="text-align: right; font-weight: 800; color: #c084fc; border-right: 1px solid var(--border-glass, #334155); border-bottom: 1px solid var(--border-glass, #334155); padding: 0.35rem 0.55rem;">
                      ${cd.planLines.toFixed(1)}
                    </td>
                  `).join('')}
                </tr>

                <!-- 2B. THỰC TẾ CÓ SỐ LINE -->
                <tr class="adj-row-act-lines" style="background: rgba(16, 185, 129, 0.08); border-bottom: 1px solid var(--border-glass, #334155);">
                  <td class="sticky-col-cell" style="position: sticky; left: 0; z-index: 10; background: #0c1e1c; font-weight: 800; color: #34d399; border-right: 1px solid var(--border-glass, #334155); border-bottom: 1px solid var(--border-glass, #334155); padding: 0.35rem 0.55rem; min-width: 220px; max-width: 220px; width: 220px; box-sizing: border-box; white-space: nowrap;">
                    🏭 2b. Thực Tế Có Số Line
                  </td>
                  <!-- TỔNG CỘNG LINE THỰC TẾ (BÊN TRÁI) -->
                  <td class="sticky-col-summary-cell" style="position: sticky; left: 220px; z-index: 9; text-align: right; font-weight: 900; color: #34d399; font-size: 0.95rem; border-right: 2px solid rgba(245, 158, 11, 0.5); border-bottom: 1px solid var(--border-glass, #334155); padding: 0.35rem 0.5rem; background: #0b1329; box-shadow: 4px 0 10px rgba(0,0,0,0.25); min-width: 75px; max-width: 75px; width: 75px; box-sizing: border-box;">
                    ${summary.totalActualLines}
                  </td>
                  ${colsData.map(cd => `
                    <td style="text-align: right; font-weight: 900; color: #34d399; font-size: 0.95rem; border-right: 1px solid var(--border-glass, #334155); border-bottom: 1px solid var(--border-glass, #334155); padding: 0.35rem 0.55rem;">
                      ${cd.totalLines}
                    </td>
                  `).join('')}
                </tr>

                <!-- ======================================================== -->
                <!-- 4 HÀNG CHỈ TIÊU ĐƯỢC ĐƯA LÊN TRÊN, BÊN DƯỚI HÀNG 2B      -->
                <!-- ======================================================== -->

                <!-- HÀNG 1: CHÊNH LỆCH / CA -->
                <tr class="adj-row-diff" style="background: rgba(15, 23, 42, 0.85); border-bottom: 1px solid var(--border-glass, #334155);">
                  <td class="sticky-col-cell" style="position: sticky; left: 0; z-index: 10; background: #0b1329; font-weight: 900; color: #f8fafc; border-right: 1px solid var(--border-glass, #334155); border-bottom: 1px solid var(--border-glass, #334155); padding: 0.35rem 0.55rem; min-width: 220px; max-width: 220px; width: 220px; box-sizing: border-box; white-space: nowrap;" title="Chênh lệch giữa số line thực tế có và số line kế hoạch cần của từng ca">
                    ⚖️ Chênh Lệch / Ca
                  </td>
                  <!-- TỔNG CỘNG CHÊNH LỆCH THEO CA (BÊN TRÁI) -->
                  <td class="sticky-col-summary-cell" style="position: sticky; left: 220px; z-index: 9; text-align: right; font-weight: 900; font-size: 0.95rem; border-right: 2px solid rgba(245, 158, 11, 0.5); border-bottom: 1px solid var(--border-glass, #334155); padding: 0.35rem 0.5rem; background: ${summary.totalDiffLines >= 0 ? 'rgba(16, 185, 129, 0.25)' : 'rgba(239, 68, 68, 0.25)'}; color: ${summary.totalDiffLines >= 0 ? '#4ade80' : '#f87171'}; box-shadow: 4px 0 10px rgba(0,0,0,0.25); min-width: 75px; max-width: 75px; width: 75px; box-sizing: border-box;">
                    ${(summary.totalDiffLines > 0 ? '+' : '') + summary.totalDiffLines.toFixed(1)}
                  </td>
                  ${colsData.map(cd => {
                    const isNeg = cd.diffLines < 0;
                    const diffText = (cd.diffLines > 0 ? '+' : '') + cd.diffLines.toFixed(1);
                    return `
                      <td style="text-align: right; font-weight: 900; font-size: 0.95rem; border-right: 1px solid var(--border-glass, #334155); border-bottom: 1px solid var(--border-glass, #334155); padding: 0.35rem 0.55rem; background: ${isNeg ? 'rgba(239, 68, 68, 0.15)' : 'rgba(16, 185, 129, 0.12)'}; color: ${isNeg ? '#f87171' : '#34d399'};" title="${isNeg ? 'Thiếu line so với kế hoạch cần' : 'Đạt / vượt số line yêu cầu'} (Ca ${cd.shift})">
                        ${diffText}
                      </td>
                    `;
                  }).join('')}
                </tr>

                <!-- HÀNG 2: CHÊNH LỆCH / NGÀY (GỒM CẢ CA NGÀY VÀ CA ĐÊM) -->
                <tr class="adj-row-diff-daily" style="background: rgba(30, 41, 59, 0.95); border-bottom: 1px solid var(--border-glass, #334155);">
                  <td class="sticky-col-cell" style="position: sticky; left: 0; z-index: 10; background: #070d1e; font-weight: 900; color: #38bdf8; border-right: 1px solid var(--border-glass, #334155); border-bottom: 1px solid var(--border-glass, #334155); padding: 0.35rem 0.55rem; min-width: 220px; max-width: 220px; width: 220px; box-sizing: border-box; white-space: nowrap;" title="Tổng chênh lệch sau điều chỉnh theo từng ngày (gồm cả Ca Ngày + Ca Đêm)">
                    📅 Chênh Lệch / Ngày
                  </td>
                  <!-- TỔNG CỘNG CHÊNH LỆCH THEO NGÀY (TOÀN KỲ) -->
                  <td class="sticky-col-summary-cell" style="position: sticky; left: 220px; z-index: 9; text-align: right; font-weight: 900; font-size: 0.95rem; border-right: 2px solid rgba(245, 158, 11, 0.5); border-bottom: 1px solid var(--border-glass, #334155); padding: 0.35rem 0.5rem; background: ${summary.totalDiffLines >= 0 ? 'rgba(16, 185, 129, 0.3)' : 'rgba(239, 68, 68, 0.3)'}; color: ${summary.totalDiffLines >= 0 ? '#34d399' : '#f87171'}; box-shadow: 4px 0 10px rgba(0,0,0,0.25); min-width: 75px; max-width: 75px; width: 75px; box-sizing: border-box;">
                    ${(summary.totalDiffLines > 0 ? '+' : '') + summary.totalDiffLines.toFixed(1)}
                  </td>
                  ${dates.map(dStr => {
                    const dayCol = colsData.find(c => c.dateStr === dStr && c.shift === 'Day');
                    const nightCol = colsData.find(c => c.dateStr === dStr && c.shift === 'Night');
                    const dayDiff = dayCol ? dayCol.diffLines : 0;
                    const nightDiff = nightCol ? nightCol.diffLines : 0;
                    const dailyDiff = Math.round((dayDiff + nightDiff) * 10) / 10;
                    const isNeg = dailyDiff < 0;
                    const diffText = (dailyDiff > 0 ? '+' : '') + dailyDiff.toFixed(1);
                    return `
                      <td colspan="2" style="text-align: center; font-weight: 900; font-size: 0.95rem; border-right: 1px solid var(--border-glass, #334155); border-bottom: 1px solid var(--border-glass, #334155); padding: 0.35rem 0.55rem; background: ${isNeg ? 'rgba(239, 68, 68, 0.22)' : 'rgba(16, 185, 129, 0.2)'}; color: ${isNeg ? '#f87171' : '#34d399'};" title="Tổng chênh lệch ngày ${formatDateDisplay(dStr)}: ${diffText} line (Ca Ngày: ${dayDiff > 0 ? '+' : ''}${dayDiff} | Ca Đêm: ${nightDiff > 0 ? '+' : ''}${nightDiff})">
                        ${diffText}
                      </td>
                    `;
                  }).join('')}
                </tr>

                <!-- HÀNG 3: SỐ LINE OT -->
                <tr class="adj-row-ot-lines" style="background: rgba(245, 158, 11, 0.05); border-bottom: 1px solid var(--border-glass, #334155);">
                  <td class="sticky-col-cell" style="position: sticky; left: 0; z-index: 10; background: #1c1911; font-weight: 700; color: #facc15; border-right: 1px solid var(--border-glass, #334155); border-bottom: 1px solid var(--border-glass, #334155); padding: 0.35rem 0.55rem; min-width: 220px; max-width: 220px; width: 220px; box-sizing: border-box; white-space: nowrap;">
                    ⚡ Số Line OT
                  </td>
                  <!-- TỔNG SỐ LINE OT (BÊN TRÁI) -->
                  <td class="sticky-col-summary-cell" style="position: sticky; left: 220px; z-index: 9; text-align: right; font-weight: 900; color: #000000; background: #fde047; border-right: 2px solid #d97706; border-bottom: 1px solid rgba(0,0,0,0.15); padding: 0.35rem 0.5rem; font-size: 0.88rem; box-shadow: 4px 0 10px rgba(0,0,0,0.25); min-width: 75px; max-width: 75px; width: 75px; box-sizing: border-box;">
                    ${summary.totalOtLinesCount > 0 ? summary.totalOtLinesCount : ''}
                  </td>
                  ${colsData.map(cd => `
                    <td style="text-align: right; font-weight: 800; color: #facc15; border-right: 1px solid var(--border-glass, #334155); border-bottom: 1px solid var(--border-glass, #334155); padding: 0.35rem 0.55rem;">
                      ${cd.otCount > 0 ? cd.otCount : ''}
                    </td>
                  `).join('')}
                </tr>

                <!-- HÀNG 4: SỐ NGƯỜI OT -->
                <tr class="adj-row-ot-people" style="background: rgba(245, 158, 11, 0.08); border-bottom: 1px solid var(--border-glass, #334155);">
                  <td class="sticky-col-cell" style="position: sticky; left: 0; z-index: 10; background: #1f1b0e; font-weight: 800; color: #fbbf24; border-right: 1px solid var(--border-glass, #334155); border-bottom: 1px solid var(--border-glass, #334155); padding: 0.35rem 0.55rem; min-width: 220px; max-width: 220px; width: 220px; box-sizing: border-box; white-space: nowrap;">
                    👥 Số Người OT
                  </td>
                  <!-- TỔNG SỐ NGƯỜI OT (BÊN TRÁI) -->
                  <td class="sticky-col-summary-cell" style="position: sticky; left: 220px; z-index: 9; text-align: right; font-weight: 900; color: #000000; background: #fde047; border-right: 2px solid #d97706; border-bottom: 1px solid rgba(0,0,0,0.15); padding: 0.35rem 0.5rem; font-size: 0.88rem; box-shadow: 4px 0 10px rgba(0,0,0,0.25); min-width: 75px; max-width: 75px; width: 75px; box-sizing: border-box;">
                    ${summary.totalOtPeopleCount > 0 ? summary.totalOtPeopleCount : ''}
                  </td>
                  ${colsData.map(cd => `
                    <td style="text-align: right; font-weight: 900; color: #fbbf24; font-size: 0.88rem; border-right: 1px solid var(--border-glass, #334155); border-bottom: 1px solid var(--border-glass, #334155); padding: 0.35rem 0.55rem;">
                      ${cd.otPeople > 0 ? cd.otPeople : ''}
                    </td>
                  `).join('')}
                </tr>

                <!-- HÀNG 5: SỐ LINE NGHỈ BÙ -->
                <tr class="adj-row-compoff-lines" style="background: rgba(56, 189, 248, 0.06); border-bottom: 1px solid var(--border-glass, #334155);">
                  <td class="sticky-col-cell" style="position: sticky; left: 0; z-index: 10; background: #0c1b2a; font-weight: 700; color: #38bdf8; border-right: 1px solid var(--border-glass, #334155); border-bottom: 1px solid var(--border-glass, #334155); padding: 0.35rem 0.55rem; min-width: 220px; max-width: 220px; width: 220px; box-sizing: border-box; white-space: nowrap;">
                    🛌 Số Line Nghỉ Bù
                  </td>
                  <!-- TỔNG SỐ LINE NGHỈ BÙ (BÊN TRÁI) -->
                  <td class="sticky-col-summary-cell" style="position: sticky; left: 220px; z-index: 9; text-align: right; font-weight: 900; color: #082f49; background: #7dd3fc; border-right: 2px solid #0284c7; border-bottom: 1px solid rgba(0,0,0,0.15); padding: 0.35rem 0.5rem; font-size: 0.88rem; box-shadow: 4px 0 10px rgba(0,0,0,0.25); min-width: 75px; max-width: 75px; width: 75px; box-sizing: border-box;">
                    ${summary.totalCompOffLinesCount > 0 ? summary.totalCompOffLinesCount : ''}
                  </td>
                  ${colsData.map(cd => `
                    <td style="text-align: right; font-weight: 800; color: #38bdf8; border-right: 1px solid var(--border-glass, #334155); border-bottom: 1px solid var(--border-glass, #334155); padding: 0.35rem 0.55rem;">
                      ${cd.compOffCount > 0 ? cd.compOffCount : ''}
                    </td>
                  `).join('')}
                </tr>

                <!-- HÀNG 6: SỐ NGƯỜI NGHỈ BÙ -->
                <tr class="adj-row-compoff-people" style="background: rgba(56, 189, 248, 0.09); border-bottom: 1px solid var(--border-glass, #334155);">
                  <td class="sticky-col-cell" style="position: sticky; left: 0; z-index: 10; background: #0e2033; font-weight: 800; color: #7dd3fc; border-right: 1px solid var(--border-glass, #334155); border-bottom: 1px solid var(--border-glass, #334155); padding: 0.35rem 0.55rem; min-width: 220px; max-width: 220px; width: 220px; box-sizing: border-box; white-space: nowrap;">
                    💤 Số Người Nghỉ Bù
                  </td>
                  <!-- TỔNG SỐ NGƯỜI NGHỈ BÙ (BÊN TRÁI) -->
                  <td class="sticky-col-summary-cell" style="position: sticky; left: 220px; z-index: 9; text-align: right; font-weight: 900; color: #082f49; background: #7dd3fc; border-right: 2px solid #0284c7; border-bottom: 1px solid rgba(0,0,0,0.15); padding: 0.35rem 0.5rem; font-size: 0.88rem; box-shadow: 4px 0 10px rgba(0,0,0,0.25); min-width: 75px; max-width: 75px; width: 75px; box-sizing: border-box;">
                    ${summary.totalCompOffPeopleCount > 0 ? summary.totalCompOffPeopleCount : ''}
                  </td>
                  ${colsData.map(cd => `
                    <td style="text-align: right; font-weight: 900; color: #7dd3fc; font-size: 0.88rem; border-right: 1px solid var(--border-glass, #334155); border-bottom: 1px solid var(--border-glass, #334155); padding: 0.35rem 0.55rem;" title="${cd.compOffCount > 0 ? `Nghỉ bù ${cd.compOffCount} Line (${cd.compOffPeople} tổng / ${cd.compOffDirectPeople} trực tiếp)` : ''}">
                      ${cd.compOffPeople > 0 ? cd.compOffPeople : ''}
                    </td>
                  `).join('')}
                </tr>

                <!-- HÀNG 7: SỐ LINE LÀM BÙ -->
                <tr class="adj-row-makeup-lines" style="background: rgba(74, 222, 128, 0.06); border-bottom: 1px solid var(--border-glass, #334155);">
                  <td class="sticky-col-cell" style="position: sticky; left: 0; z-index: 10; background: #0a1f16; font-weight: 700; color: #4ade80; border-right: 1px solid var(--border-glass, #334155); border-bottom: 1px solid var(--border-glass, #334155); padding: 0.35rem 0.55rem; min-width: 220px; max-width: 220px; width: 220px; box-sizing: border-box; white-space: nowrap;">
                    🔄 Số Line Làm Bù
                  </td>
                  <!-- TỔNG SỐ LINE LÀM BÙ (BÊN TRÁI) -->
                  <td class="sticky-col-summary-cell" style="position: sticky; left: 220px; z-index: 9; text-align: right; font-weight: 900; color: #052e16; background: #86efac; border-right: 2px solid #16a34a; border-bottom: 1px solid rgba(0,0,0,0.15); padding: 0.35rem 0.5rem; font-size: 0.88rem; box-shadow: 4px 0 10px rgba(0,0,0,0.25); min-width: 75px; max-width: 75px; width: 75px; box-sizing: border-box;">
                    ${summary.totalMakeUpLinesCount > 0 ? summary.totalMakeUpLinesCount : ''}
                  </td>
                  ${colsData.map(cd => `
                    <td style="text-align: right; font-weight: 800; color: #4ade80; border-right: 1px solid var(--border-glass, #334155); border-bottom: 1px solid var(--border-glass, #334155); padding: 0.35rem 0.55rem;">
                      ${cd.makeUpCount > 0 ? cd.makeUpCount : ''}
                    </td>
                  `).join('')}
                </tr>

                <!-- HÀNG 8: SỐ NGƯỜI LÀM BÙ (CÓ BORDER DÀY PHÂN TÁCH VỚI KHỐI LINE) -->
                <tr class="adj-row-makeup-people" style="background: rgba(74, 222, 128, 0.09); border-bottom: 2px solid var(--border-glass, #475569);">
                  <td class="sticky-col-cell" style="position: sticky; left: 0; z-index: 10; background: #0c261b; font-weight: 800; color: #86efac; border-right: 1px solid var(--border-glass, #334155); border-bottom: 2px solid var(--border-glass, #475569); padding: 0.35rem 0.55rem; min-width: 220px; max-width: 220px; width: 220px; box-sizing: border-box; white-space: nowrap;">
                    🧑‍🔧 Số Người Làm Bù
                  </td>
                  <!-- TỔNG SỐ NGƯỜI LÀM BÙ (BÊN TRÁI) -->
                  <td class="sticky-col-summary-cell" style="position: sticky; left: 220px; z-index: 9; text-align: right; font-weight: 900; color: #052e16; background: #86efac; border-right: 2px solid #16a34a; border-bottom: 2px solid var(--border-glass, #475569); padding: 0.35rem 0.5rem; font-size: 0.88rem; box-shadow: 4px 0 10px rgba(0,0,0,0.25); min-width: 75px; max-width: 75px; width: 75px; box-sizing: border-box;">
                    ${summary.totalMakeUpPeopleCount > 0 ? summary.totalMakeUpPeopleCount : ''}
                  </td>
                  ${colsData.map(cd => `
                    <td style="text-align: right; font-weight: 900; color: #86efac; font-size: 0.88rem; border-right: 1px solid var(--border-glass, #334155); border-bottom: 2px solid var(--border-glass, #475569); padding: 0.35rem 0.55rem;" title="${cd.makeUpCount > 0 ? `Làm bù ${cd.makeUpCount} Line (${cd.makeUpPeople} tổng / ${cd.makeUpDirectPeople} trực tiếp)` : ''}">
                      ${cd.makeUpPeople > 0 ? cd.makeUpPeople : ''}
                    </td>
                  `).join('')}
                </tr>

                <!-- ======================================================== -->
                <!-- CÁC DÒNG LINE CHI TIẾT CỦA CÔNG ĐOẠN ĐANG CHỌN           -->
                <!-- ======================================================== -->
                ${activeLines.map(lineName => {
                  const lineSum = summary.linesSummary[lineName] || { otShifts: 0, compOffShifts: 0, makeUpShifts: 0, direct: 14, total: 19 };
                  const otCount = lineSum.otShifts;
                  const compOffShifts = lineSum.compOffShifts || 0;
                  const makeUpShifts = lineSum.makeUpShifts || 0;
                  const lineDisplayName = activeStageConfig.id === 'ASSEMBLY' ? `Line ${lineName}` : `${activeStageConfig.id} ${lineName}`;
                  return `
                    <tr class="adj-row-line hover-row" data-line="${lineName}">
                      <td class="sticky-col-cell" style="position: sticky; left: 0; z-index: 10; background: var(--bg-card-solid, #1e293b); font-weight: 800; color: var(--text-primary, #f8fafc); border-right: 1px solid var(--border-glass, #334155); border-bottom: 1px solid var(--border-glass, #334155); padding: 0.35rem 0.55rem; min-width: 220px; max-width: 220px; width: 220px; box-sizing: border-box; white-space: nowrap;">
                        ${lineDisplayName}
                        <small style="font-size: 0.68rem; color: var(--text-muted); font-weight: normal; margin-left: 0.35rem;">
                          (${lineSum.direct}ng / ${lineSum.total}ng)
                        </small>
                      </td>

                      <!-- CỘT TỔNG CỘNG CHO TỪNG LINE (HIỂN THỊ "OT X" / "NB Y" / "LB Z", NẾU 0 THÌ ĐỂ TRỐNG) -->
                      <td class="sticky-col-summary-cell" style="position: sticky; left: 220px; z-index: 9; text-align: center; border-right: 2px solid rgba(245, 158, 11, 0.5); border-bottom: 1px solid var(--border-glass, #334155); padding: 0.3rem 0.35rem; background: #0b1329; box-shadow: 4px 0 10px rgba(0,0,0,0.25); min-width: 75px; max-width: 75px; width: 75px; box-sizing: border-box;">
                        ${(otCount > 0 || compOffShifts > 0 || makeUpShifts > 0) ? `
                          <div style="display: flex; flex-direction: column; gap: 0.18rem; align-items: center;">
                            ${otCount > 0 ? `
                              <span style="background: #fde047; color: #000000; font-weight: 900; font-size: 0.72rem; padding: 0.1rem 0.42rem; border-radius: 4px; display: inline-block;" title="${lineDisplayName} có ${otCount} ca làm thêm (OT)">
                                OT ${otCount}
                              </span>
                            ` : ''}
                            ${compOffShifts > 0 ? `
                              <span style="background: #38bdf8; color: #082f49; font-weight: 900; font-size: 0.72rem; padding: 0.1rem 0.42rem; border-radius: 4px; display: inline-block;" title="${lineDisplayName} có ${compOffShifts} ca Nghỉ Bù">
                                NB ${compOffShifts}
                              </span>
                            ` : ''}
                            ${makeUpShifts > 0 ? `
                              <span style="background: #4ade80; color: #052e16; font-weight: 900; font-size: 0.72rem; padding: 0.1rem 0.42rem; border-radius: 4px; display: inline-block;" title="${lineDisplayName} có ${makeUpShifts} ca Làm Bù">
                                LB ${makeUpShifts}
                              </span>
                            ` : ''}
                          </div>
                        ` : ''}
                      </td>

                      <!-- CÁC Ô THEO TỪNG CA -->
                      ${colsData.map(cd => {
                        const st = cd.linesStatus[lineName];
                        if (!st) return '<td></td>';
                        if (st.status === 'NORMAL') {
                          if (canPlan) {
                            return `
                              <td class="adj-cell-normal" onclick="window.handleAssemblyCellClick('${cd.dateStr}', '${cd.shift}', '${lineName}', 'NORMAL')"
                                  style="text-align: center; font-weight: 700; color: var(--text-primary, #f8fafc); border-right: 1px solid var(--border-glass, #334155); border-bottom: 1px solid var(--border-glass, #334155); padding: 0.35rem 0.4rem; background: rgba(255, 255, 255, 0.02); cursor: pointer;"
                                  title="Line chính thức Kíp ${cd.kip} (${st.text}ng trực tiếp / ${st.totalVal}ng tổng) • Click để cho Line NGHỈ BÙ (NB)">
                                ${st.text}
                              </td>
                            `;
                          } else {
                            return `
                              <td style="text-align: center; font-weight: 700; color: var(--text-primary, #f8fafc); border-right: 1px solid var(--border-glass, #334155); border-bottom: 1px solid var(--border-glass, #334155); padding: 0.35rem 0.4rem; background: rgba(255, 255, 255, 0.02);" title="Line chính thức của Kíp ${cd.kip} (${st.text} người trực tiếp theo Cấu Hình Line &amp; Định Mức)">
                                ${st.text}
                              </td>
                            `;
                          }
                        } else if (st.status === 'COMP_OFF') {
                          if (canPlan) {
                            return `
                              <td class="adj-cell-compoff" onclick="window.handleAssemblyCellClick('${cd.dateStr}', '${cd.shift}', '${lineName}', 'COMP_OFF')"
                                  style="text-align: center; font-weight: 900; background: #38bdf8; color: #082f49; border-right: 1px solid rgba(0,0,0,0.12); border-bottom: 1px solid rgba(0,0,0,0.15); padding: 0.35rem 0.4rem; cursor: pointer; transition: transform 0.1s ease;"
                                  title="Line đang NGHỈ BÙ (${st.directVal}ng trực tiếp / ${st.totalVal}ng tổng) • Click để HỦY Nghỉ Bù">
                                <span style="display: inline-block; padding: 0.1rem 0.35rem; border-radius: 4px; font-weight: 900;">
                                  NB
                                </span>
                              </td>
                            `;
                          } else {
                            return `
                              <td class="adj-cell-compoff adj-cell-readonly" onclick="window.handleAssemblyCellClick('${cd.dateStr}', '${cd.shift}', '${lineName}', 'COMP_OFF')"
                                  style="text-align: center; font-weight: 900; background: #0284c7; color: #f8fafc; border-right: 1px solid rgba(0,0,0,0.12); border-bottom: 1px solid rgba(0,0,0,0.15); padding: 0.35rem 0.4rem; cursor: not-allowed; opacity: 0.88;"
                                  title="[Chỉ Xem] Line đang NGHỈ BÙ (${st.totalVal} người)">
                                <span style="display: inline-block; padding: 0.1rem 0.35rem; border-radius: 4px; font-weight: 900;">
                                  NB
                                </span>
                              </td>
                            `;
                          }
                        } else if (st.status === 'OT') {
                          if (canPlan) {
                            return `
                              <td class="adj-cell-ot" onclick="window.handleAssemblyCellClick('${cd.dateStr}', '${cd.shift}', '${lineName}', 'OT')"
                                  style="text-align: center; font-weight: 900; background: #fde047; color: #000000; border-right: 1px solid rgba(0,0,0,0.12); border-bottom: 1px solid rgba(0,0,0,0.15); padding: 0.35rem 0.4rem; cursor: pointer; transition: transform 0.1s ease;"
                                  title="Line làm thêm (OT): ${st.totalVal} người • Click để ${activeToolMode === 'LB' ? 'chuyển sang Làm Bù (LB)' : 'HỦY chọn OT'}">
                                <span style="display: inline-block; padding: 0.1rem 0.35rem; border-radius: 4px; font-weight: 900;">
                                  OT
                                </span>
                              </td>
                            `;
                          } else {
                            return `
                              <td class="adj-cell-ot adj-cell-readonly" onclick="window.handleAssemblyCellClick('${cd.dateStr}', '${cd.shift}', '${lineName}', 'OT')"
                                  style="text-align: center; font-weight: 900; background: #eab308; color: #000000; border-right: 1px solid rgba(0,0,0,0.12); border-bottom: 1px solid rgba(0,0,0,0.15); padding: 0.35rem 0.4rem; cursor: not-allowed; opacity: 0.88;"
                                  title="[Chỉ Xem: Cần quyền Admin hoặc được Admin duyệt để chỉnh sửa] Line làm thêm (OT): ${st.totalVal} người">
                                <span style="display: inline-block; padding: 0.1rem 0.35rem; border-radius: 4px; font-weight: 900;">
                                  OT
                                </span>
                              </td>
                            `;
                          }
                        } else if (st.status === 'MAKE_UP') {
                          if (canPlan) {
                            return `
                              <td class="adj-cell-makeup" onclick="window.handleAssemblyCellClick('${cd.dateStr}', '${cd.shift}', '${lineName}', 'MAKE_UP')"
                                  style="text-align: center; font-weight: 900; background: #4ade80; color: #052e16; border-right: 1px solid rgba(0,0,0,0.12); border-bottom: 1px solid rgba(0,0,0,0.15); padding: 0.35rem 0.4rem; cursor: pointer; transition: transform 0.1s ease;"
                                  title="Line LÀM BÙ (LB): ${st.directVal}ng trực tiếp / ${st.totalVal}ng tổng • Click để ${activeToolMode === 'OT' ? 'chuyển sang OT' : 'HỦY Làm Bù'}">
                                <span style="display: inline-block; padding: 0.1rem 0.35rem; border-radius: 4px; font-weight: 900;">
                                  LB
                                </span>
                              </td>
                            `;
                          } else {
                            return `
                              <td class="adj-cell-makeup adj-cell-readonly" onclick="window.handleAssemblyCellClick('${cd.dateStr}', '${cd.shift}', '${lineName}', 'MAKE_UP')"
                                  style="text-align: center; font-weight: 900; background: #16a34a; color: #f0fdf4; border-right: 1px solid rgba(0,0,0,0.12); border-bottom: 1px solid rgba(0,0,0,0.15); padding: 0.35rem 0.4rem; cursor: not-allowed; opacity: 0.88;"
                                  title="[Chỉ Xem] Line LÀM BÙ (LB): ${st.totalVal} người">
                                <span style="display: inline-block; padding: 0.1rem 0.35rem; border-radius: 4px; font-weight: 900;">
                                  LB
                                </span>
                              </td>
                            `;
                          }
                        } else {
                          if (canPlan) {
                            return `
                              <td class="adj-cell-empty" onclick="window.handleAssemblyCellClick('${cd.dateStr}', '${cd.shift}', '${lineName}', 'OFF')"
                                  style="text-align: center; color: var(--text-muted, #64748b); border-right: 1px solid var(--border-glass, #334155); border-bottom: 1px solid var(--border-glass, #334155); padding: 0.35rem 0.4rem; cursor: pointer;"
                                  title="Line đang nghỉ (${st.totalVal} người) • Click để bật ${activeToolMode === 'LB' ? 'Làm Bù (LB)' : 'làm thêm (OT)'}">
                                <span class="adj-hover-plus" style="opacity: 0.15; font-size: 0.7rem; font-weight: 700;">+</span>
                              </td>
                            `;
                          } else {
                            return `
                              <td class="adj-cell-empty adj-cell-readonly" onclick="window.handleAssemblyCellClick('${cd.dateStr}', '${cd.shift}', '${lineName}', 'OFF')"
                                  style="text-align: center; color: var(--text-muted, #64748b); border-right: 1px solid var(--border-glass, #334155); border-bottom: 1px solid var(--border-glass, #334155); padding: 0.35rem 0.4rem; cursor: not-allowed;"
                                  title="[Chỉ Xem: Cần quyền Admin hoặc được Admin duyệt để chỉnh sửa] Line đang nghỉ (${st.totalVal} người)">
                                <span style="opacity: 0.12; font-size: 0.7rem;">-</span>
                              </td>
                            `;
                          }
                        }
                      }).join('')}
                    </tr>
                  `;
                }).join('')}
              </tbody>
            </table>
          </div>

          <!-- Bottom Legend -->
          <div style="display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 0.75rem; margin-top: 0.55rem; padding: 0.4rem 0.75rem; background: rgba(15, 23, 42, 0.4); border-radius: 6px; font-size: 0.75rem; color: var(--text-muted, #94a3b8);">
            <div style="display: flex; gap: 1rem; align-items: center; flex-wrap: wrap;">
              ${canPlan ? `
                <span>💡 <strong>Hướng dẫn:</strong> Dùng thanh <strong>Tích hợp chọn</strong> phía trên để đặt/hủy <strong style="color: #fde047;">OT</strong> (ô +), <strong style="color: #38bdf8;">Nghỉ Bù - NB</strong> (ô đang làm 14), hoặc <strong style="color: #4ade80;">Làm Bù - LB</strong> (ô +).</span>
                <span style="color: #fbbf24; font-weight: 700;">🛡️ Giới hạn an toàn: 1 Line không được làm liên tục quá 5 ngày.</span>
              ` : `
                <span>👁️ <strong>Chế độ: Chỉ Xem</strong> — <span style="color: #fca5a5; font-weight: 600;">Chỉ tài khoản Quản Trị Viên (Admin) mới có quyền bật/hủy Line OT / NB / LB và lưu kế hoạch.</span></span>
                <span style="color: #fbbf24; font-weight: 700;">🛡️ Giới hạn an toàn: 1 Line không được làm liên tục quá 5 ngày.</span>
              `}
            </div>
            <div>
              <span>Đồng bộ 100% <strong>Bảng Nhân Lực &amp; Cân Đối Ca</strong> • Công đoạn: <strong style="color: #fde047;">${activeStageConfig.name}</strong> • Định mức theo <strong>Cấu Hình Line Kíp</strong></span>
            </div>
          </div>
        </div>
      </div>
    `;

    container.innerHTML = html;

    // Khôi phục lại vị trí cuộn mượt mà
    const restoreScroll = () => {
      if (prevWinY > 0 || prevWinX > 0) {
        window.scrollTo(prevWinX, prevWinY);
      }
      const newWrap = container.querySelector('.assembly-adj-scroll-wrap');
      if (newWrap && prevWrapTop !== null) {
        newWrap.scrollTop = prevWrapTop;
        newWrap.scrollLeft = prevWrapLeft;
      }
    };
    restoreScroll();
    if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(restoreScroll);
    }
  };

  function ensureCanPlanOvertimeOrWarn() {
    if (canUserPlanOvertime()) return true;
    const warnMsg = '⚠️ Bạn chưa được cấp quyền điều chỉnh Overtime / Nghỉ Bù / Làm Bù! Vui lòng bấm "📝 Xin Quyền Lập Kế Hoạch OT" để gửi yêu cầu tới Admin Bùi Anh Tuấn.';
    if (window.showToast) {
      window.showToast('warning', warnMsg);
    } else {
      alert(warnMsg);
    }
    return false;
  }

  /**
   * Chuyển đổi chế độ chọn tích hợp: AUTO | OT | NB | LB
   */
  window.handleSetAssemblyToolMode = function(mode) {
    const validModes = ['AUTO', 'OT', 'NB', 'LB'];
    const nextMode = validModes.includes(mode) ? mode : 'AUTO';
    const store = window.AssemblyAdjustmentStore;
    store.toolMode = nextMode;
    try {
      localStorage.setItem(TOOL_MODE_KEY, nextMode);
    } catch (e) {}
    window.renderAssemblyAdjustmentPlan(window.__LATEST_SCHEDULE__, window.__LATEST_MP_STAGES__);
  };

  /**
   * Bộ điều phối click ô ca thống nhất cho OT, Nghỉ Bù (NB) và Làm Bù (LB)
   */
  window.handleAssemblyCellClick = function(dateStr, shift, lineName, cellStatus) {
    if (!ensureCanPlanOvertimeOrWarn()) return;
    const mode = (window.AssemblyAdjustmentStore && window.AssemblyAdjustmentStore.toolMode) || 'AUTO';

    if (cellStatus === 'NORMAL') {
      if (mode === 'OT' || mode === 'LB') {
        const label = mode === 'LB' ? 'Làm Bù (LB)' : 'Tăng Ca (OT)';
        if (window.showToast) {
          window.showToast('info', `Line ${lineName} đang làm chính thức — hãy bấm ô trống (+) đang nghỉ để đặt ${label}, hoặc chọn chế độ "Nghỉ Bù - NB".`);
        }
        return;
      }
      window.toggleAssemblyLineCompOff(dateStr, shift, lineName);
      return;
    }

    if (cellStatus === 'COMP_OFF') {
      window.toggleAssemblyLineCompOff(dateStr, shift, lineName);
      return;
    }

    if (mode === 'NB') {
      if (window.showToast) {
        window.showToast('info', `Line ${lineName} đang nghỉ ca này — hãy bấm vào ô có số người (VD: 14) để cho Nghỉ Bù (NB).`);
      }
      return;
    }

    if (mode === 'LB') {
      window.toggleAssemblyLineMakeUp(dateStr, shift, lineName, { switchFromOt: cellStatus === 'OT' });
      return;
    }

    if (cellStatus === 'MAKE_UP' && mode === 'AUTO') {
      window.toggleAssemblyLineMakeUp(dateStr, shift, lineName);
      return;
    }

    // Chế độ AUTO (trên OFF/OT) hoặc OT: đặt/hủy OT (hoặc chuyển LB -> OT khi đang ở chế độ OT)
    window.toggleAssemblyLineOt(dateStr, shift, lineName, { switchFromMakeUp: cellStatus === 'MAKE_UP' && mode === 'OT' });
  };

  function toggleOffSlotAdjustment(dateStr, shift, lineName, targetType, options = {}) {
    if (!ensureCanPlanOvertimeOrWarn()) return;
    const store = window.AssemblyAdjustmentStore;
    const currentStage = store.selectedStage || DEFAULT_STAGE;
    const norm = normalizeDateKey(dateStr);
    const key = `${norm}_${shift}`;

    store.otMap = sanitizeShiftLineMap(store.otMap);
    store.makeUpMap = sanitizeShiftLineMap(store.makeUpMap);

    const isMakeUp = (targetType === 'LB');
    const primaryMap = isMakeUp ? store.makeUpMap : store.otMap;
    const otherMap = isMakeUp ? store.otMap : store.makeUpMap;
    const savePrimary = isMakeUp ? saveStoredMakeUpMap : saveStoredOtMap;
    const saveOther = isMakeUp ? saveStoredOtMap : saveStoredMakeUpMap;

    let currentList = Array.isArray(primaryMap[key]) ? [...primaryMap[key]] : [];
    const existingIdx = currentList.indexOf(lineName);

    if (existingIdx !== -1) {
      currentList.splice(existingIdx, 1);
      if (currentList.length > 0) primaryMap[key] = currentList;
      else delete primaryMap[key];

      if (isMakeUp) store.makeUpMap = savePrimary(primaryMap, currentStage);
      else store.otMap = savePrimary(primaryMap, currentStage);

      markLocalDraftModified();
      window.renderAssemblyAdjustmentPlan(window.__LATEST_SCHEDULE__, window.__LATEST_MP_STAGES__);
      if (window.showToast) {
        const label = isMakeUp ? 'Làm Bù (LB)' : 'làm thêm (OT)';
        window.showToast('info', `🗑️ Đã hủy Line ${lineName} ${label} cho ${shift === 'Day' ? 'Ca Ngày' : 'Ca Đêm'} ${formatDateDisplay(dateStr)}!`);
      }
      return;
    }

    // Kiểm tra quy tắc an toàn 1 Line không làm liên tục > 5 ngày
    const safetyCheck = checkConsecutiveWorkingDays(lineName, dateStr, shift, store.otMap, currentStage, store.makeUpMap, isMakeUp ? 'LB' : 'OT');
    if (!safetyCheck.allowed) {
      const warnMsg = `⚠️ VI PHẠM NGUYÊN TẮC AN TOÀN: Line ${lineName} không được làm việc liên tục quá 5 ngày! (Hiện tại nếu thêm ca này sẽ là ${safetyCheck.consecutiveDays} ngày làm việc liên tục từ ${safetyCheck.firstDate} đến ${safetyCheck.lastDate}). Vui lòng bố trí Line khác!`;
      if (window.showToast) window.showToast('danger', warnMsg);
      else alert(warnMsg);
      return;
    }

    // Loại bỏ trạng thái đối nghịch (OT <-> LB) nếu đang chuyển đổi trực tiếp trên cùng ô
    if (Array.isArray(otherMap[key]) && otherMap[key].includes(lineName)) {
      const filteredOther = otherMap[key].filter(l => l !== lineName);
      if (filteredOther.length > 0) otherMap[key] = filteredOther;
      else delete otherMap[key];
      if (isMakeUp) store.otMap = saveOther(otherMap, currentStage);
      else store.makeUpMap = saveOther(otherMap, currentStage);
    }

    currentList.push(lineName);
    primaryMap[key] = currentList;
    if (isMakeUp) store.makeUpMap = savePrimary(primaryMap, currentStage);
    else store.otMap = savePrimary(primaryMap, currentStage);

    markLocalDraftModified();
    window.renderAssemblyAdjustmentPlan(window.__LATEST_SCHEDULE__, window.__LATEST_MP_STAGES__);
    const lineStaff = getLineStaffingConfig(lineName, currentStage);
    if (window.showToast) {
      if (isMakeUp) {
        window.showToast('info', `🔄 Đã bật Line ${lineName} LÀM BÙ (+${lineStaff.direct} trực tiếp / +${lineStaff.total} tổng) cho ${shift === 'Day' ? 'Ca Ngày' : 'Ca Đêm'} ${formatDateDisplay(dateStr)}!`);
      } else {
        window.showToast('info', `⚡ Đã bật Line ${lineName} làm thêm (${lineStaff.total} người OT) cho ${shift === 'Day' ? 'Ca Ngày' : 'Ca Đêm'} ${formatDateDisplay(dateStr)}!`);
      }
    }
  }

  /**
   * Bật / Tắt một Line OT (Kèm kiểm tra quy định an toàn không làm việc liên tục > 5 ngày)
   */
  window.toggleAssemblyLineOt = function(dateStr, shift, lineName, options = {}) {
    toggleOffSlotAdjustment(dateStr, shift, lineName, 'OT', options);
  };

  /**
   * Bật / Tắt một Line Làm Bù - LB (Kèm kiểm tra quy định an toàn không làm việc liên tục > 5 ngày)
   */
  window.toggleAssemblyLineMakeUp = function(dateStr, shift, lineName, options = {}) {
    toggleOffSlotAdjustment(dateStr, shift, lineName, 'LB', options);
  };

  /**
   * Bật / Tắt Nghỉ Bù (NB) cho 1 Line đang làm việc chính thức trong ca
   */
  window.toggleAssemblyLineCompOff = function(dateStr, shift, lineName) {
    if (!ensureCanPlanOvertimeOrWarn()) return;
    const store = window.AssemblyAdjustmentStore;
    const currentStage = store.selectedStage || DEFAULT_STAGE;
    const { workingLines } = getStandardWorkingLines(dateStr, shift, currentStage);
    if (!workingLines.includes(lineName)) {
      if (window.showToast) window.showToast('warning', `Line ${lineName} không thuộc ca làm chính thức ngày ${formatDateDisplay(dateStr)}.`);
      return;
    }

    const norm = normalizeDateKey(dateStr);
    const key = `${norm}_${shift}`;
    store.compOffMap = sanitizeShiftLineMap(store.compOffMap);

    let currentList = Array.isArray(store.compOffMap[key]) ? [...store.compOffMap[key]] : [];
    const existingIdx = currentList.indexOf(lineName);
    const lineStaff = getLineStaffingConfig(lineName, currentStage);

    if (existingIdx !== -1) {
      currentList.splice(existingIdx, 1);
      if (currentList.length > 0) {
        store.compOffMap[key] = currentList;
      } else {
        delete store.compOffMap[key];
      }
      store.compOffMap = saveStoredCompOffMap(store.compOffMap, currentStage);
      markLocalDraftModified();
      window.renderAssemblyAdjustmentPlan(window.__LATEST_SCHEDULE__, window.__LATEST_MP_STAGES__);
      if (window.showToast) {
        window.showToast('info', `↩️ Đã hủy Nghỉ Bù Line ${lineName} (${shift === 'Day' ? 'Ca Ngày' : 'Ca Đêm'} ${formatDateDisplay(dateStr)}) — làm việc bình thường!`);
      }
    } else {
      currentList.push(lineName);
      store.compOffMap[key] = currentList;
      store.compOffMap = saveStoredCompOffMap(store.compOffMap, currentStage);
      markLocalDraftModified();
      window.renderAssemblyAdjustmentPlan(window.__LATEST_SCHEDULE__, window.__LATEST_MP_STAGES__);
      if (window.showToast) {
        window.showToast('info', `🛌 Đã điều chỉnh Line ${lineName} NGHỈ BÙ (-${lineStaff.direct} trực tiếp / -${lineStaff.total} tổng) cho ${shift === 'Day' ? 'Ca Ngày' : 'Ca Đêm'} ${formatDateDisplay(dateStr)}!`);
      }
    }
  };

  /**
   * Chỉnh sửa tên Người lập Plan
   */
  window.handleEditAssemblyAdjPlannerName = function() {
    if (!canUserPlanOvertime()) {
      if (window.showToast) window.showToast('warning', '⚠️ Bạn chưa được cấp quyền đổi Người lập Plan! Vui lòng xin quyền từ Admin.');
      return;
    }
    const store = window.AssemblyAdjustmentStore;
    const current = getAdjEffectivePlannerName();
    const newName = window.prompt('Nhập họ tên Người lập Plan (Kế hoạch Điều Chỉnh Line OT):', current);
    if (newName !== null) {
      const clean = newName.trim();
      const finalName = clean || getAdjLoggedInUserMeta().fullName || 'Bùi Anh Tuấn';
      store.plannerName = finalName;
      store._manualPlannerOverride = finalName;
      localStorage.setItem(PLANNER_KEY, finalName);
      window.renderAssemblyAdjustmentPlan(window.__LATEST_SCHEDULE__, window.__LATEST_MP_STAGES__);
      if (window.showToast) {
        window.showToast('success', `👤 Đã cập nhật Người lập Plan: ${finalName}`);
      }
    }
  };

  /**
   * Chỉnh sửa Ngày lập Plan
   */
  window.handleEditAssemblyAdjPlanDate = function() {
    if (!canUserPlanOvertime()) {
      if (window.showToast) window.showToast('warning', '⚠️ Bạn chưa được cấp quyền đổi Ngày lập Plan! Vui lòng xin quyền từ Admin.');
      return;
    }
    const store = window.AssemblyAdjustmentStore;
    const current = shortenYear26(store.planDate || getTodayFormatted());
    const newDate = window.prompt('Nhập Ngày lập Plan (DD/MM/YY):', current);
    if (newDate !== null) {
      const clean = newDate.trim();
      const finalDate = shortenYear26(clean || getTodayFormatted());
      store.planDate = finalDate;
      localStorage.setItem(PLAN_DATE_KEY, finalDate);
      window.renderAssemblyAdjustmentPlan(window.__LATEST_SCHEDULE__, window.__LATEST_MP_STAGES__);
      if (window.showToast) {
        window.showToast('success', `📅 Đã cập nhật Ngày lập Plan: ${finalDate}`);
      }
    }
  };

  /**
   * Lưu Tạm Kế Hoạch Điều Chỉnh (bảo toàn 100% cả OT lẫn khoảng ngày khi web refresh / F5)
   */
  window.handleSaveAssemblyAdjDraft = function() {
    if (!canUserPlanOvertime()) {
      if (window.showToast) window.showToast('warning', '⚠️ Bạn chưa được cấp quyền Lưu Tạm Kế Hoạch Điều Chỉnh Overtime! Vui lòng xin quyền từ Admin.');
      return;
    }
    const store = window.AssemblyAdjustmentStore;
    const currentStage = store.selectedStage || DEFAULT_STAGE;
    store.otMap = saveStoredOtMap(store.otMap, currentStage);
    store.compOffMap = saveStoredCompOffMap(store.compOffMap, currentStage);
    store.makeUpMap = saveStoredMakeUpMap(store.makeUpMap, currentStage);
    localStorage.setItem(SELECTED_STAGE_KEY, currentStage);
    localStorage.setItem(PLANNER_KEY, store.plannerName || 'Lê Ngọc Duy GLD');
    localStorage.setItem(PLAN_DATE_KEY, shortenYear26(store.planDate || getTodayFormatted()));

    const activeDates = resolveAdjustmentDates(window.__LATEST_SCHEDULE__);
    const saveFrom = store.customFromDate || (activeDates.length > 0 ? normalizeDateKey(activeDates[0]) : '');
    const saveTo = store.customToDate || (activeDates.length > 0 ? normalizeDateKey(activeDates[activeDates.length - 1]) : '');
    if (saveFrom && saveTo) {
      store.customFromDate = saveFrom;
      store.customToDate = saveTo;
      try {
        localStorage.setItem(FROM_DATE_KEY, saveFrom);
        localStorage.setItem(TO_DATE_KEY, saveTo);
      } catch (e) {}
    }

    markLocalDraftModified();

    const draftOtCount = countShiftMapEntries(store.otMap);
    const draftCompOffCount = countShiftMapEntries(store.compOffMap);
    const draftMakeUpCount = countShiftMapEntries(store.makeUpMap);

    if (window.showToast) {
      window.showToast('success', `💾 Đã lưu tạm thành công Kế Hoạch Điều Chỉnh (${draftOtCount} ca OT / ${draftCompOffCount} ca NB / ${draftMakeUpCount} ca LB) — an toàn khi tải lại trang!`);
    }
  };

  /**
   * Hoàn Thành Kế Hoạch Điều Chỉnh & Đồng bộ đa người dùng
   */
  window.handleCompleteAssemblyAdjPlan = async function() {
    if (!canUserPlanOvertime()) {
      if (window.showToast) window.showToast('warning', '⚠️ Bạn chưa được cấp quyền Hoàn Thành Kế Hoạch Điều Chỉnh Overtime! Vui lòng xin quyền từ Admin.');
      return;
    }
    const store = window.AssemblyAdjustmentStore;
    const currentStage = store.selectedStage || DEFAULT_STAGE;
    const now = new Date();
    const planId = 'ADJ_' + now.getTime();
    
    // 1. Chuẩn hóa & lưu lại map OT + Nghỉ Bù + Làm Bù của công đoạn hiện tại vào storage
    store.otMap = saveStoredOtMap(store.otMap, currentStage);
    store.compOffMap = saveStoredCompOffMap(store.compOffMap, currentStage);
    store.makeUpMap = saveStoredMakeUpMap(store.makeUpMap, currentStage);

    // 2. Thu thập toàn bộ map OT / CompOff / MakeUp đã chuẩn hóa của TẤT CẢ các công đoạn
    const allStagesOtMap = {};
    let totalOtCountAllStages = 0;
    const allStagesCompOffMap = {};
    let totalCompOffCountAllStages = 0;
    const allStagesMakeUpMap = {};
    let totalMakeUpCountAllStages = 0;

    Object.keys(STAGE_CONFIGS).forEach(stgKey => {
      const map = sanitizeShiftLineMap((stgKey === currentStage) ? (store.otMap || {}) : loadStoredOtMap(stgKey));
      const count = countShiftMapEntries(map);
      if (count > 0 || stgKey === currentStage) {
        allStagesOtMap[stgKey] = JSON.parse(JSON.stringify(map || {}));
        totalOtCountAllStages += count;
      }

      const compMap = sanitizeShiftLineMap((stgKey === currentStage) ? (store.compOffMap || {}) : loadStoredCompOffMap(stgKey));
      const compCount = countShiftMapEntries(compMap);
      if (compCount > 0 || stgKey === currentStage) {
        allStagesCompOffMap[stgKey] = JSON.parse(JSON.stringify(compMap || {}));
        totalCompOffCountAllStages += compCount;
      }

      const muMap = sanitizeShiftLineMap((stgKey === currentStage) ? (store.makeUpMap || {}) : loadStoredMakeUpMap(stgKey));
      const muCount = countShiftMapEntries(muMap);
      if (muCount > 0 || stgKey === currentStage) {
        allStagesMakeUpMap[stgKey] = JSON.parse(JSON.stringify(muMap || {}));
        totalMakeUpCountAllStages += muCount;
      }
    });

    // Đếm tổng số ca OT, Nghỉ Bù & Làm Bù công đoạn hiện tại
    const otCount = countShiftMapEntries(store.otMap);
    const compOffCount = countShiftMapEntries(store.compOffMap);
    const makeUpCount = countShiftMapEntries(store.makeUpMap);

    const activeDates = resolveAdjustmentDates(window.__LATEST_SCHEDULE__);
    const saveFrom = store.customFromDate || (activeDates.length > 0 ? normalizeDateKey(activeDates[0]) : '');
    const saveTo = store.customToDate || (activeDates.length > 0 ? normalizeDateKey(activeDates[activeDates.length - 1]) : '');
    if (saveFrom && saveTo) {
      store.customFromDate = saveFrom;
      store.customToDate = saveTo;
      try {
        localStorage.setItem(FROM_DATE_KEY, saveFrom);
        localStorage.setItem(TO_DATE_KEY, saveTo);
      } catch (e) {}
    }

    const loggedAdjUser = getAdjLoggedInUserMeta();
    const adjShiftMeta = getAdjShiftMetaFromDate(now);
    const finalAdjPlanner = getAdjEffectivePlannerName();
    store.plannerName = finalAdjPlanner;
    store.planDate = shortenYear26(adjShiftMeta.dateStr);
    store._lastCompletedDateStr = adjShiftMeta.dateStr;
    store._lastCompletedTimeStr = adjShiftMeta.timeStr;
    store._lastCompletedShiftStr = adjShiftMeta.shiftStr;
    try {
      localStorage.setItem(PLANNER_KEY, finalAdjPlanner);
      localStorage.setItem(PLAN_DATE_KEY, store.planDate);
    } catch (e) {}

    const record = {
      id: planId,
      stage: currentStage,
      stageName: STAGE_CONFIGS[currentStage]?.name || currentStage,
      planner: finalAdjPlanner,
      plannerUsername: loggedAdjUser.username || '',
      plannerRole: loggedAdjUser.role || '',
      planDate: shortenYear26(adjShiftMeta.dateStr),
      customFromDate: saveFrom,
      customToDate: saveTo,
      completedAt: now.toISOString(),
      timeStr: adjShiftMeta.timeStr,
      dateStr: adjShiftMeta.dateStr,
      shiftStr: adjShiftMeta.shiftStr,
      otCount,
      otMap: JSON.parse(JSON.stringify(store.otMap || {})),
      allStagesOtMap,
      totalOtCountAllStages,
      compOffCount,
      compOffMap: JSON.parse(JSON.stringify(store.compOffMap || {})),
      allStagesCompOffMap,
      totalCompOffCountAllStages,
      makeUpCount,
      makeUpMap: JSON.parse(JSON.stringify(store.makeUpMap || {})),
      allStagesMakeUpMap,
      totalMakeUpCountAllStages
    };

    if (!Array.isArray(store.history)) store.history = [];
    store.history.unshift(record);
    if (store.history.length > 30) store.history = store.history.slice(0, 30);
    saveHistoryPlans(store.history);

    // Ghi nhận mốc hoàn thành & ID để auto-sync không ghi đè ngược
    markLocalDraftModified(now.getTime());
    try {
      localStorage.setItem(LAST_REMOTE_ID_KEY, planId);
    } catch (e) {}

    // Phát broadcast đồng bộ tới tất cả tabs & browsers trên cùng máy
    if (adjSyncChannel) {
      try {
        adjSyncChannel.postMessage({ type: 'ADJUSTMENT_PLAN_COMPLETED', plan: record });
      } catch (e) {}
    }
    try {
      localStorage.setItem(LATEST_SYNC_KEY, JSON.stringify({ plan: record, ts: Date.now() }));
    } catch (e) {}

    window.renderAssemblyAdjustmentPlan(window.__LATEST_SCHEDULE__, window.__LATEST_MP_STAGES__);

    // Gửi lên Server API /api/overtime-adjustment để lưu file JSON & đẩy thẳng lên GitHub qua GitHub API
    let serverSyncSuccess = false;
    let githubPushed = false;
    let githubErr = '';
    const isGh = typeof window !== 'undefined' && window.location && /\.github\.io$/i.test(window.location.hostname || '');
    if (!isGh) {
      try {
        const res = await fetch('/api/overtime-adjustment', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ plan: record, history: store.history })
        });
        if (res && res.ok) {
          serverSyncSuccess = true;
          try {
            const resJson = await res.json();
            githubPushed = Boolean(resJson && resJson.githubPushed);
            githubErr = (resJson && resJson.githubError) ? String(resJson.githubError) : '';
          } catch (e) {}
        }
      } catch (e) {}
    }

    // Fallback trực tiếp lên GitHub Cloud (GitHub Pages / Smartphone hoặc khi Local chưa đẩy được)
    if (!githubPushed && typeof window.githubUpdateJsonAnyWithRetry === 'function') {
      try {
        const [rLatest, rHist] = await Promise.all([
          window.githubUpdateJsonAnyWithRetry(
            'overtime_adjustment_latest.json',
            `OVT Adjustment Plan [${record.stageName || 'ASSEMBLY'}] by ${record.planner || 'User'}`,
            () => record,
            {}
          ),
          window.githubUpdateJsonAnyWithRetry(
            'overtime_adjustment_history.json',
            `OVT Adjustment History [${record.stageName || 'ASSEMBLY'}]`,
            (remoteHist) => {
              const list = Array.isArray(remoteHist) ? remoteHist.slice() : [];
              const filtered = list.filter(h => h && h.id !== record.id);
              filtered.unshift(record);
              return filtered.slice(0, 60);
            },
            []
          )
        ]);
        if (rLatest && rLatest.ok && rHist && rHist.ok) {
          githubPushed = true;
        }
      } catch (ghErr) {
        githubErr = String(ghErr && ghErr.message || ghErr);
      }
    }

    if (window.showToast) {
      let syncNote = ' • Đã lưu thành công trên trình duyệt!';
      if (githubPushed) {
        syncNote = ' • 🚀 Đã đồng bộ trực tiếp lên Cloud (GitHub) — Tất cả User khác sẽ tự động cập nhật trong giây lát!';
      } else if (serverSyncSuccess) {
        syncNote = githubErr
          ? ` • Đã lưu máy chủ Local (lỗi đẩy GitHub: ${githubErr.slice(0, 80)})`
          : ' • Đã lưu máy chủ Local (chưa đẩy được lên GitHub, kiểm tra kết nối mạng).';
      }
      window.showToast('success', `✅ ĐÃ HOÀN THÀNH KẾ HOẠCH ĐIỀU CHỈNH [${record.stageName}]! Người lập: ${record.planner}${syncNote}`);
    }
  };

  /**
   * Đồng Bộ Ngay Lập Tức Kế Hoạch Mới Nhất (Đa Nguồn: Server Local, GitHub API tức thời, Static JSON, GitHub Raw)
   */
  window.handleForceSyncAssemblyAdjPlan = async function() {
    if (window.showToast) {
      window.showToast('info', '⏳ Đang kiểm tra và tải kế hoạch điều chỉnh Overtime mới nhất từ máy chủ / GitHub...');
    }

    try {
      if (typeof window.fetchOtPlanningPermissions === "function") window.fetchOtPlanningPermissions();
      const bundle = await fetchRemoteOvertimeBundle();
      if (bundle && bundle.latestPlan) {
        const plan = bundle.latestPlan;
        const store = window.AssemblyAdjustmentStore;
        const localLatest = (store.history && store.history[0]) ? store.history[0] : null;
        const localTs = getPlanTimestampMs(localLatest);
        const remoteTs = getPlanTimestampMs(plan);

        // Chống trôi ngược về bản cũ nếu bản trên máy cục bộ mới hơn bản trên remote
        if (localTs > 0 && remoteTs > 0 && remoteTs < localTs) {
          const confirmRollback = window.confirm(
            `⚠️ Bản trên server/GitHub (${plan.planner || 'User'} • ${plan.planDate || ''} lúc ${plan.timeStr || ''}) CŨ HƠN bản đang có trên máy bạn (${localLatest.planner || 'User'} • ${localLatest.planDate || ''} lúc ${localLatest.timeStr || ''}).\n\nBạn có chắc chắn muốn tải đè bản cũ hơn không?`
          );
          if (!confirmRollback) {
            if (window.showToast) {
              window.showToast('info', '🛡️ Đã giữ nguyên kế hoạch mới hơn trên máy bạn (không ghi đè bằng bản cũ).');
            }
            return;
          }
        }

        handleIncomingAdjPlan(plan, true, bundle.history);
        if (window.showToast) {
          const stgName = STAGE_CONFIGS[plan.stage]?.name || plan.stage || 'ASSEMBLY';
          const rangeText = (plan.customFromDate && plan.customToDate)
            ? ` • Kỳ ${formatDateDisplay(plan.customFromDate)}→${formatDateDisplay(plan.customToDate)}`
            : '';
          window.showToast('success', `🔄 ĐÃ ĐỒNG BỘ THÀNH CÔNG: [${stgName}] từ [${plan.planner || 'User'}] (${plan.planDate || plan.dateStr || ''} lúc ${plan.timeStr || ''} • ${plan.otCount || 0} ca OT${rangeText})!`);
        }
        return;
      }
    } catch (e) {
      console.warn('Lỗi khi fetch remote overtime bundle:', e);
    }

    // Fallback: Kiểm tra LATEST_SYNC_KEY trong localStorage nếu không gọi được mạng
    try {
      const syncStr = localStorage.getItem(LATEST_SYNC_KEY);
      if (syncStr) {
        const payload = JSON.parse(syncStr);
        if (payload && payload.plan) {
          handleIncomingAdjPlan(payload.plan, true);
          if (window.showToast) {
            window.showToast('success', `🔄 ĐÃ ĐỒNG BỘ: Kế hoạch điều chỉnh từ [${payload.plan.planner || 'User'}]!`);
          }
          return;
        }
      }
    } catch (e) {}

    window.renderAssemblyAdjustmentPlan(window.__LATEST_SCHEDULE__, window.__LATEST_MP_STAGES__);
    if (window.showToast) {
      window.showToast('info', '✅ Kế Hoạch Điều Chỉnh hiện tại đã là bản mới nhất!');
    }
  };

  /**
   * Mở modal Lịch Sử Plan Điều Chỉnh
   */
  window.handleOpenAssemblyAdjHistoryModal = function() {
    const store = window.AssemblyAdjustmentStore;
    const isAdmin = isAdjustmentAdmin();
    const history = store.history || [];

    let modal = document.getElementById('assemblyAdjHistoryModal');
    if (!modal) {
      modal = document.createElement('div');
      modal.id = 'assemblyAdjHistoryModal';
      modal.className = 'modal-backdrop';
      modal.style.cssText = 'position: fixed; inset: 0; background: rgba(0,0,0,0.7); z-index: 9999; display: flex; align-items: center; justify-content: center; backdrop-filter: blur(4px);';
      document.body.appendChild(modal);
    }

    modal.innerHTML = `
      <div class="modal-card" style="background: var(--bg-card-solid, #1e293b); border: 1px solid var(--border-glass, #334155); border-radius: 12px; width: 92%; max-width: 680px; max-height: 85vh; display: flex; flex-direction: column; box-shadow: 0 10px 40px rgba(0,0,0,0.5);">
        <div style="padding: 1rem 1.25rem; border-bottom: 1px solid var(--border-glass, #334155); display: flex; justify-content: space-between; align-items: center;">
          <div style="display: flex; align-items: center; gap: 0.5rem;">
            <span style="font-size: 1.25rem;">📜</span>
            <h3 style="margin: 0; font-size: 1.05rem; font-weight: 800; color: #f8fafc;">
              LỊCH SỬ KẾ HOẠCH ĐIỀU CHỈNH OVERTIME (${history.length} bản ghi)
            </h3>
          </div>
          <button type="button" class="btn btn-secondary" onclick="document.getElementById('assemblyAdjHistoryModal').style.display='none'" style="font-size: 0.8rem; padding: 0.25rem 0.6rem;">
            ✕ Đóng
          </button>
        </div>

        <div style="padding: 1rem; overflow-y: auto; flex: 1;">
          ${history.length === 0 ? `
            <div style="text-align: center; padding: 3rem 1rem; color: var(--text-muted, #94a3b8);">
              <div style="font-size: 2.2rem; margin-bottom: 0.5rem;">📭</div>
              <strong>Chưa có bản ghi lịch sử nào.</strong>
              <div style="font-size: 0.8rem; margin-top: 0.25rem;">Khi bạn bấm nút <strong style="color: #10b981;">✅ Hoàn Thành</strong>, hệ thống sẽ tự động lưu một bản ghi lịch sử tại đây.</div>
            </div>
          ` : `
            <div style="display: flex; flex-direction: column; gap: 0.65rem;">
              ${history.map((h, idx) => {
                let shiftLabel = h.shiftStr || '';
                if (!shiftLabel && h.timeStr) {
                  const hh = parseInt(String(h.timeStr).split(':')[0], 10);
                  if (!isNaN(hh)) shiftLabel = (hh >= 8 && hh < 20) ? '☀️ Ca Ngày' : '🌙 Ca Đêm';
                }
                const userMetaTxt = (h.plannerUsername || h.plannerRole)
                  ? ` (${h.plannerUsername ? `@${h.plannerUsername}` : ''}${h.plannerUsername && h.plannerRole ? ' • ' : ''}${h.plannerRole || ''})`
                  : '';
                return `
                <div style="background: rgba(15, 23, 42, 0.6); border: 1px solid var(--border-glass, #334155); border-radius: 8px; padding: 0.75rem 1rem; display: flex; justify-content: space-between; align-items: center; gap: 0.75rem;">
                  <div>
                    <div style="display: flex; align-items: center; gap: 0.5rem; flex-wrap: wrap;">
                      <span class="badge" style="background: rgba(56, 189, 248, 0.15); color: #38bdf8; font-weight: 800; font-size: 0.72rem;">#${history.length - idx}</span>
                      <span class="badge" style="background: rgba(245, 158, 11, 0.2); color: #fbbf24; font-weight: 700; font-size: 0.72rem;">${escapeHtml(h.stageName || h.stage || 'ASSEMBLY')}</span>
                      <strong style="color: #fbbf24; font-size: 0.88rem;">👤 ${escapeHtml(h.planner || 'User')}<span style="font-weight: 600; font-size: 0.75rem; opacity: 0.85;">${escapeHtml(userMetaTxt)}</span></strong>
                      <span style="color: var(--text-muted); font-size: 0.78rem;">📅 ${escapeHtml(shortenYear26(h.dateStr || h.planDate))} • ⏰ ${escapeHtml(h.timeStr || '')}${shiftLabel ? ` • <strong>${escapeHtml(shiftLabel)}</strong>` : ''}</span>
                    </div>
                    <div style="font-size: 0.78rem; color: #94a3b8; margin-top: 0.25rem;">
                      ⚡ <strong style="color: #fde047;">${h.otCount || 0} ca OT</strong> • 🛌 <strong style="color: #38bdf8;">${h.compOffCount || 0} ca Nghỉ Bù</strong> • 🔄 <strong style="color: #4ade80;">${h.makeUpCount || 0} ca Làm Bù</strong>
                    </div>
                  </div>
                  <div style="display: flex; gap: 0.35rem;">
                    ${isAdmin ? `
                      <button type="button" class="btn btn-primary" onclick="window.handleRestoreAssemblyAdjHistory('${h.id}')" style="font-size: 0.75rem; padding: 0.3rem 0.65rem; background: #0284c7; border-color: #0284c7; cursor: pointer;">
                        🔄 Khôi Phục
                      </button>
                      <button type="button" class="btn btn-secondary" onclick="window.handleDeleteAssemblyAdjHistory('${h.id}')" style="font-size: 0.75rem; padding: 0.3rem 0.5rem; color: #f87171; cursor: pointer;" title="Xóa bản ghi">
                        🗑️
                      </button>
                    ` : `
                      <span style="font-size: 0.75rem; color: #94a3b8; font-style: italic; padding: 0.3rem 0.5rem; background: rgba(15, 23, 42, 0.5); border-radius: 4px; border: 1px solid rgba(148, 163, 184, 0.2);">
                        👁️ Chỉ Xem
                      </span>
                    `}
                  </div>
                </div>
              `;
              }).join('')}
            </div>
          `}
        </div>
      </div>
    `;

    modal.style.display = 'flex';
  };

  /**
   * Khôi phục 1 bản Kế hoạch Điều Chỉnh từ Lịch Sử
   */
  window.handleRestoreAssemblyAdjHistory = function(planId) {
    if (!isAdjustmentAdmin()) {
      if (window.showToast) window.showToast('warning', '⚠️ Chỉ tài khoản Quản Trị Viên (Admin) mới có quyền Khôi phục bản ghi lịch sử Kế Hoạch Điều Chỉnh!');
      return;
    }
    const store = window.AssemblyAdjustmentStore;
    const found = (store.history || []).find(h => h.id === planId);
    if (!found) return;

    if (!confirm(`Bạn có chắc chắn muốn khôi phục bản kế hoạch của [${found.planner}] lập ngày ${shortenYear26(found.planDate || found.dateStr)}?`)) return;

    const restoredStage = found.stage || DEFAULT_STAGE;
    store.selectedStage = restoredStage;
    localStorage.setItem(SELECTED_STAGE_KEY, restoredStage);

    // Khôi phục tất cả công đoạn nếu bản ghi có allStagesOtMap / allStagesCompOffMap / allStagesMakeUpMap
    [
      ['allStagesOtMap', saveStoredOtMap],
      ['allStagesCompOffMap', saveStoredCompOffMap],
      ['allStagesMakeUpMap', saveStoredMakeUpMap]
    ].forEach(([allKey, saveFn]) => {
      if (found[allKey] && typeof found[allKey] === 'object') {
        Object.keys(found[allKey]).forEach(stg => {
          const m = found[allKey][stg];
          if (m && typeof m === 'object') saveFn(m, stg);
        });
      }
    });

    store.otMap = saveStoredOtMap(found.otMap || {}, restoredStage);
    store.compOffMap = saveStoredCompOffMap(found.compOffMap || {}, restoredStage);
    store.makeUpMap = saveStoredMakeUpMap(found.makeUpMap || {}, restoredStage);
    markLocalDraftModified();
    store.plannerName = found.planner;
    localStorage.setItem(PLANNER_KEY, found.planner);
    if (found.planDate) {
      store.planDate = shortenYear26(found.planDate);
      localStorage.setItem(PLAN_DATE_KEY, store.planDate);
    }
    if (found.customFromDate && found.customToDate) {
      store.customFromDate = normalizeDateKey(found.customFromDate);
      store.customToDate = normalizeDateKey(found.customToDate);
      try {
        localStorage.setItem(FROM_DATE_KEY, store.customFromDate);
        localStorage.setItem(TO_DATE_KEY, store.customToDate);
      } catch (e) {}
    }

    const modal = document.getElementById('assemblyAdjHistoryModal');
    if (modal) modal.style.display = 'none';

    window.renderAssemblyAdjustmentPlan(window.__LATEST_SCHEDULE__, window.__LATEST_MP_STAGES__);
    if (window.showToast) {
      window.showToast('success', `🔄 Đã khôi phục thành công Kế Hoạch Điều Chỉnh của [${found.planner}]!`);
    }
  };

  /**
   * Xóa 1 bản ghi lịch sử (đồng bộ cả máy chủ Local & GitHub nếu đang chạy Local)
   */
  window.handleDeleteAssemblyAdjHistory = async function(planId) {
    if (!isAdjustmentAdmin()) {
      if (window.showToast) window.showToast('warning', '⚠️ Chỉ tài khoản Quản Trị Viên (Admin) mới có quyền Xóa bản ghi lịch sử Kế Hoạch Điều Chỉnh!');
      return;
    }
    const store = window.AssemblyAdjustmentStore;
    if (!confirm('Bạn có chắc chắn muốn xóa bản ghi lịch sử này?')) return;
    store.history = (store.history || []).filter(h => h.id !== planId);
    saveHistoryPlans(store.history);
    window.handleOpenAssemblyAdjHistoryModal();
    window.renderAssemblyAdjustmentPlan(window.__LATEST_SCHEDULE__, window.__LATEST_MP_STAGES__);

    const isGh = typeof window !== 'undefined' && window.location && /\.github\.io$/i.test(window.location.hostname || '');
    let deletedOnServer = false;
    if (!isGh) {
      try {
        const res = await fetch('/api/overtime-adjustment', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'delete_history', id: planId })
        });
        if (res && res.ok) deletedOnServer = true;
      } catch (e) {}
    }
    if (!deletedOnServer && typeof window.githubUpdateJsonAnyWithRetry === 'function') {
      try {
        await window.githubUpdateJsonAnyWithRetry(
          'overtime_adjustment_history.json',
          `Delete OVT history [${planId}]`,
          (remoteHist) => (Array.isArray(remoteHist) ? remoteHist.filter(h => h && h.id !== planId) : []),
          []
        );
      } catch (e) {}
    }
  };

  /**
   * Thu gọn / Mở rộng Section Kế Hoạch Điều Chỉnh
   */
  window.toggleAssemblyAdjustmentCollapse = function(forceCollapse) {
    const store = window.AssemblyAdjustmentStore;
    const body = document.getElementById('assemblyAdjustmentTableBodyWrap');
    if (!body) return;

    const currentHidden = (body.style.display === 'none');
    const shouldHide = (typeof forceCollapse === 'boolean') ? forceCollapse : !currentHidden;

    store.isCollapsed = shouldHide;
    localStorage.setItem(COLLAPSED_KEY, shouldHide ? 'true' : 'false');
    window.renderAssemblyAdjustmentPlan(window.__LATEST_SCHEDULE__, window.__LATEST_MP_STAGES__);
  };

  /**
   * Đặt lại toàn bộ Line OT đã chọn về mặc định của công đoạn hiện tại
   */
  window.handleResetAssemblyAdjustmentPlan = function() {
    if (!isAdjustmentAdmin()) {
      if (window.showToast) window.showToast('warning', '⚠️ Chỉ tài khoản Quản Trị Viên (Admin) mới có quyền Đặt lại (Reset) Kế Hoạch Điều Chỉnh Overtime!');
      return;
    }
    const store = window.AssemblyAdjustmentStore;
    const currentStage = store.selectedStage || DEFAULT_STAGE;
    const stageName = STAGE_CONFIGS[currentStage]?.name || currentStage;
    if (!confirm(`Bạn có chắc chắn muốn đặt lại tất cả Line Overtime, Nghỉ Bù & Làm Bù của công đoạn [${stageName}] về mặc định ban đầu không?`)) return;
    store.otMap = saveStoredOtMap(getSampleDefaultOtMap(currentStage), currentStage);
    store.compOffMap = saveStoredCompOffMap({}, currentStage);
    store.makeUpMap = saveStoredMakeUpMap({}, currentStage);
    markLocalDraftModified();
    window.renderAssemblyAdjustmentPlan(window.__LATEST_SCHEDULE__, window.__LATEST_MP_STAGES__);
    if (window.showToast) {
      window.showToast('success', `Đã đặt lại Kế Hoạch Điều Chỉnh Overtime, Nghỉ Bù & Làm Bù công đoạn [${stageName}] về mặc định!`);
    }
  };

  /**
   * Đưa số người làm thêm (Số Người OT) vào dòng Thực Tế Bổ Sung của Bảng 1 Tình Trạng Nhân Lực
   */
  window.handleApplyAssemblyAdjustmentToTable1 = function() {
    if (!canUserPlanOvertime()) {
      if (window.showToast) window.showToast('warning', '⚠️ Bạn chưa được cấp quyền Áp dụng số người OT vào Bảng 1! Vui lòng xin quyền từ Admin.');
      return;
    }
    const store = window.AssemblyAdjustmentStore;
    const currentStage = store.selectedStage || DEFAULT_STAGE;
    const dates = resolveAdjustmentDates(window.__LATEST_SCHEDULE__);
    let appliedCount = 0;

    const targetSaveStage = (currentStage === 'HARD TEST' || currentStage === 'SUM HARDTEST') ? 'HARDTEST_TOTAL' : currentStage;

    dates.forEach(dStr => {
      ['Day', 'Night'].forEach(shift => {
        const metrics = calculateShiftAdjustmentMetrics(dStr, shift, null, currentStage);
        const netAdjustment = Math.round((metrics.otPeople + (metrics.makeUpPeople || 0) - (metrics.compOffPeople || 0)) * 10) / 10;
        if (netAdjustment !== 0 || metrics.otPeople > 0 || (metrics.compOffPeople || 0) > 0 || (metrics.makeUpPeople || 0) > 0) {
          if (window.AppStore && typeof window.AppStore.setActualSupplement === 'function') {
            window.AppStore.setActualSupplement(dStr, shift, targetSaveStage, netAdjustment);
            appliedCount++;
          }
        }
      });
    });

    if (typeof renderDataMassView === 'function') {
      renderDataMassView();
    }

    if (window.showToast) {
      window.showToast('success', `Đã áp dụng thành công chênh lệch OT + Làm Bù - Nghỉ Bù của ${appliedCount} ca công đoạn [${STAGE_CONFIGS[currentStage]?.name || currentStage}] vào Bảng 1 (Tình Trạng Nhân Lực & Cân Đối Ca)!`);
    }
  };

  /**
   * Sao chép toàn bộ bảng Kế Hoạch Điều Chỉnh (kèm Cột Tổng Cộng) cho Google Sheets & Excel
   */
  window.handleCopyAssemblyAdjustmentTable = function() {
    const table = document.getElementById('assemblyAdjustmentTable');
    if (!table) return;

    let tsv = '';
    const rows = table.querySelectorAll('tr');
    rows.forEach(r => {
      const cells = r.querySelectorAll('th, td');
      const rowVals = [];
      cells.forEach(c => {
        let txt = (c.innerText || '').trim().replace(/\r?\n/g, ' ');
        rowVals.push(txt);
        const span = c.colSpan || 1;
        for (let s = 1; s < span; s++) {
          rowVals.push('');
        }
      });
      tsv += rowVals.join('\t') + '\r\n';
    });

    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(tsv).then(() => {
        if (window.showToast) window.showToast('success', '📋 Đã sao chép Bảng Kế Hoạch Điều Chỉnh (kèm Cột Tổng Cộng)! Bạn có thể dán (Ctrl+V) ngay vào Google Sheets hoặc Excel.');
      }).catch(() => {
        fallbackCopyText(tsv);
      });
    } else {
      fallbackCopyText(tsv);
    }
  };

  function fallbackCopyText(text) {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    try {
      document.execCommand('copy');
      if (window.showToast) window.showToast('success', '📋 Đã sao chép Bảng Kế Hoạch Điều Chỉnh cho Google Sheets!');
    } catch (e) {}
    document.body.removeChild(ta);
  }

  /**
   * Xuất file CSV bảng Kế Hoạch Điều Chỉnh chuẩn UTF-8 có BOM (kèm Cột Tổng Cộng)
   */
  window.handleExportAssemblyAdjustmentCSV = function() {
    const table = document.getElementById('assemblyAdjustmentTable');
    if (!table) return;

    const store = window.AssemblyAdjustmentStore;
    const currentStage = store.selectedStage || DEFAULT_STAGE;

    let csv = '\uFEFF';
    const rows = table.querySelectorAll('tr');
    rows.forEach(r => {
      const cells = r.querySelectorAll('th, td');
      const rowVals = [];
      cells.forEach(c => {
        let txt = (c.innerText || '').trim().replace(/"/g, '""');
        rowVals.push(`"${txt}"`);
        const span = c.colSpan || 1;
        for (let s = 1; s < span; s++) {
          rowVals.push('""');
        }
      });
      csv += rowVals.join(',') + '\r\n';
    });

    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `Ke_Hoach_Dieu_Chinh_Overtime_${currentStage}_${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    if (window.showToast) window.showToast('success', '📥 Đã tải xuống file CSV Kế Hoạch Điều Chỉnh (kèm Cột Tổng Cộng)!');
  };

  // Tự động kiểm tra và đồng bộ kế hoạch Overtime mới nhất khi khởi động trang
  // BẢO VỆ 100% BẢN LƯU TẠM (DRAFT): KHÔNG bao giờ ghi đè bản người dùng đã sửa / ấn Lưu Tạm bằng bản remote cũ!

  // ========================================================
  // HỆ THỐNG XIN CẤP QUYỀN & PHÊ DUYỆT LẬP KẾ HOẠCH OVERTIME
  // ========================================================

  window.fetchOtPlanningPermissions = async function() {
    try {
      let res = await fetch('/api/ot-planning-permission?t=' + Date.now(), { cache: 'no-store' });
      if (!res.ok) {
        res = await fetch('./ot_planning_permissions.json?t=' + Date.now(), { cache: 'no-store' });
      }
      if (res.ok) {
        const data = await res.json();
        if (data && (data.success !== false)) {
          const store = window.AssemblyAdjustmentStore;
          const approved = Array.isArray(data.approvedUsers) ? data.approvedUsers : [];
          const reqs = Array.isArray(data.requests) ? data.requests : [];
          const pCount = typeof data.pendingCount === 'number'
            ? data.pendingCount
            : reqs.filter(r => (r.status || 'PENDING') === 'PENDING').length;

          if (store) {
            store.approvedOtPlanners = approved;
            store.otRequests = reqs;
            store.otPendingCount = pCount;
          }
          try {
            localStorage.setItem('AJAX_APPROVED_OT_PLANNERS', JSON.stringify(approved));
            localStorage.setItem('AJAX_OT_PLANNING_REQUESTS', JSON.stringify(reqs));
          } catch(e) {}

          // Cập nhật lại UI kế hoạch Overtime nếu đang hiển thị
          if (typeof window.renderAssemblyAdjustmentPlan === 'function') {
            window.renderAssemblyAdjustmentPlan(window.__LATEST_SCHEDULE__, window.__LATEST_MP_STAGES__);
          }

          // Cập nhật nội dung modal Admin nếu đang mở
          const adminModal = document.getElementById('modalAdminOtPermissions');
          if (adminModal && adminModal.style.display === 'flex') {
            window.renderAdminOtPermissionsModalContent();
          }
        }
      }
    } catch (err) {
      // Fallback offline từ localStorage
      try {
        const store = window.AssemblyAdjustmentStore;
        if (store) {
          const cachedApproved = localStorage.getItem('AJAX_APPROVED_OT_PLANNERS');
          if (cachedApproved) store.approvedOtPlanners = JSON.parse(cachedApproved);
          const cachedReqs = localStorage.getItem('AJAX_OT_PLANNING_REQUESTS');
          if (cachedReqs) store.otRequests = JSON.parse(cachedReqs);
        }
      } catch(e) {}
    }
  };

  /**
   * Mở modal xin cấp quyền lập Kế Hoạch Overtime (dành cho Editor / Viewer / KTV)
   */
  window.handleOpenRequestOtPermissionModal = function() {
    let modal = document.getElementById('modalRequestOtPermission');
    if (!modal) {
      modal = document.createElement('div');
      modal.id = 'modalRequestOtPermission';
      modal.className = 'modal-backdrop';
      modal.style.cssText = 'position: fixed; inset: 0; background: rgba(0,0,0,0.75); z-index: 99999; display: flex; align-items: center; justify-content: center; backdrop-filter: blur(4px);';
      document.body.appendChild(modal);
    }

    const curUser = (window.UserAuth && typeof window.UserAuth.getCurrentUser === 'function') ? window.UserAuth.getCurrentUser() : {};
    const defaultName = curUser.fullName || localStorage.getItem('AJAX_SIM_PLANNER_NAME') || '';
    const defaultUname = curUser.username || '';
    const defaultEmpId = curUser.employeeId || '';
    const defaultPos = curUser.position || 'Kế hoạch viên';
    const defaultTeam = curUser.team || 'Team Lắp Ráp';

    modal.innerHTML = `
      <div class="modal-card" style="background: var(--bg-card-solid, #1e293b); border: 1px solid rgba(56, 189, 248, 0.45); border-radius: 12px; width: 92%; max-width: 540px; box-shadow: 0 10px 40px rgba(0,0,0,0.6); overflow: hidden;">
        <div style="padding: 1rem 1.25rem; border-bottom: 1px solid rgba(255,255,255,0.08); display: flex; justify-content: space-between; align-items: center; background: rgba(15, 23, 42, 0.7);">
          <div style="display: flex; align-items: center; gap: 0.55rem;">
            <span style="font-size: 1.25rem;">📝</span>
            <h3 style="margin: 0; font-size: 1rem; font-weight: 800; color: #f8fafc;">
              YÊU CẦU CẤP QUYỀN LẬP KẾ HOẠCH OVERTIME
            </h3>
          </div>
          <button type="button" class="btn btn-secondary" onclick="window.handleCloseRequestOtPermissionModal()" style="font-size: 0.8rem; padding: 0.25rem 0.55rem;">✕</button>
        </div>

        <div style="padding: 1.25rem;">
          <div style="background: rgba(56, 189, 248, 0.1); border: 1px solid rgba(56, 189, 248, 0.25); border-radius: 8px; padding: 0.75rem 1rem; margin-bottom: 1rem; font-size: 0.8rem; color: #bae6fd; line-height: 1.45;">
            ℹ️ Mặc định chức năng lập và điều chỉnh kế hoạch Overtime do <strong>Admin Bùi Anh Tuấn</strong> phụ trách. Để được cấp quyền lập kế hoạch, vui lòng gửi thông tin bên dưới để Admin phê duyệt.
          </div>

          <form id="formOtPermissionRequest" onsubmit="window.handleSubmitOtPermissionRequest(event)">
            <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 0.75rem; margin-bottom: 0.75rem;">
              <div>
                <label style="display: block; font-size: 0.75rem; font-weight: 700; color: #94a3b8; margin-bottom: 0.25rem;">
                  Họ và Tên <span style="color: #ef4444;">*</span>
                </label>
                <input type="text" id="inputOtReqFullName" required value="${escapeHtml(defaultName)}" placeholder="Ví dụ: Nguyễn Văn A" class="form-input" style="width: 100%; font-size: 0.85rem; padding: 0.45rem 0.65rem; background: #0f172a; border: 1px solid #334155; border-radius: 6px; color: #f8fafc;">
              </div>
              <div>
                <label style="display: block; font-size: 0.75rem; font-weight: 700; color: #94a3b8; margin-bottom: 0.25rem;">
                  Mã Nhân Viên <span style="color: #ef4444;">*</span>
                </label>
                <input type="text" id="inputOtReqEmployeeId" required value="${escapeHtml(defaultEmpId)}" placeholder="Ví dụ: NV-1025" class="form-input" style="width: 100%; font-size: 0.85rem; padding: 0.45rem 0.65rem; background: #0f172a; border: 1px solid #334155; border-radius: 6px; color: #f8fafc;">
              </div>
            </div>

            <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 0.75rem; margin-bottom: 0.75rem;">
              <div>
                <label style="display: block; font-size: 0.75rem; font-weight: 700; color: #94a3b8; margin-bottom: 0.25rem;">
                  Chức Vụ <span style="color: #ef4444;">*</span>
                </label>
                <input type="text" id="inputOtReqPosition" required value="${escapeHtml(defaultPos)}" placeholder="Ví dụ: Kế hoạch viên / Tổ trưởng" class="form-input" style="width: 100%; font-size: 0.85rem; padding: 0.45rem 0.65rem; background: #0f172a; border: 1px solid #334155; border-radius: 6px; color: #f8fafc;">
              </div>
              <div>
                <label style="display: block; font-size: 0.75rem; font-weight: 700; color: #94a3b8; margin-bottom: 0.25rem;">
                  Team / Phân Xưởng <span style="color: #ef4444;">*</span>
                </label>
                <input type="text" id="inputOtReqTeam" required value="${escapeHtml(defaultTeam)}" placeholder="Ví dụ: Team Lắp Ráp WCA" class="form-input" style="width: 100%; font-size: 0.85rem; padding: 0.45rem 0.65rem; background: #0f172a; border: 1px solid #334155; border-radius: 6px; color: #f8fafc;">
              </div>
            </div>

            <div style="margin-bottom: 0.75rem;">
              <label style="display: block; font-size: 0.75rem; font-weight: 700; color: #94a3b8; margin-bottom: 0.25rem;">
                Tài Khoản Đăng Nhập (Username)
              </label>
              <input type="text" id="inputOtReqUsername" value="${escapeHtml(defaultUname)}" readonly class="form-input" style="width: 100%; font-size: 0.85rem; padding: 0.45rem 0.65rem; background: #0f172a; border: 1px solid #334155; border-radius: 6px; color: #38bdf8; font-family: monospace; opacity: 0.9;">
            </div>

            <div style="margin-bottom: 1.25rem;">
              <label style="display: block; font-size: 0.75rem; font-weight: 700; color: #94a3b8; margin-bottom: 0.25rem;">
                Lý Do / Nhiệm Vụ Xin Lập OT <span style="color: #ef4444;">*</span>
              </label>
              <textarea id="inputOtReqReason" required rows="3" placeholder="Ví dụ: Phụ trách lập kế hoạch điều chỉnh Overtime cho chuyền Assembly và WCA tuần 48..." class="form-input" style="width: 100%; font-size: 0.825rem; padding: 0.5rem 0.65rem; background: #0f172a; border: 1px solid #334155; border-radius: 6px; color: #f8fafc; resize: vertical;"></textarea>
            </div>

            <div style="display: flex; justify-content: flex-end; gap: 0.65rem; border-top: 1px solid rgba(255,255,255,0.08); padding-top: 1rem;">
              <button type="button" class="btn btn-secondary" onclick="window.handleCloseRequestOtPermissionModal()" style="font-size: 0.825rem; padding: 0.45rem 0.85rem;">Hủy</button>
              <button type="submit" class="btn btn-primary" style="font-size: 0.825rem; padding: 0.45rem 1.15rem; background: linear-gradient(135deg, #0284c7 0%, #38bdf8 100%); border-color: #38bdf8; color: #000; font-weight: 800; cursor: pointer;">
                📤 Gửi Yêu Cầu Tới Admin
              </button>
            </div>
          </form>
        </div>
      </div>
    `;

    modal.style.display = 'flex';
  };

  window.handleCloseRequestOtPermissionModal = function() {
    const modal = document.getElementById('modalRequestOtPermission');
    if (modal) modal.style.display = 'none';
  };

  window.handleSubmitOtPermissionRequest = async function(e) {
    if (e && e.preventDefault) e.preventDefault();
    const fullName = (document.getElementById('inputOtReqFullName')?.value || '').trim();
    const employeeId = (document.getElementById('inputOtReqEmployeeId')?.value || '').trim();
    const position = (document.getElementById('inputOtReqPosition')?.value || '').trim();
    const team = (document.getElementById('inputOtReqTeam')?.value || '').trim();
    const username = (document.getElementById('inputOtReqUsername')?.value || '').trim();
    const reason = (document.getElementById('inputOtReqReason')?.value || '').trim();

    if (!fullName || !reason) {
      alert('Vui lòng điền đầy đủ Họ và tên và Lý do xin lập OT!');
      return;
    }

    try {
      const res = await fetch('/api/ot-planning-permission', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'request',
          request: {
            fullName,
            employeeId,
            position,
            team,
            username,
            reason
          }
        })
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Lỗi gửi yêu cầu');
      }

      window.handleCloseRequestOtPermissionModal();
      if (window.showToast) {
        window.showToast('success', `🎉 Đã gửi yêu cầu cấp quyền lập Kế Hoạch Overtime của "${fullName}" tới Admin Bùi Anh Tuấn! Vui lòng chờ Admin phê duyệt.`);
      } else {
        alert(`Đã gửi yêu cầu cấp quyền lập Kế Hoạch Overtime của "${fullName}" tới Admin Bùi Anh Tuấn! Vui lòng chờ Admin phê duyệt.`);
      }

      if (typeof window.fetchOtPlanningPermissions === 'function') {
        window.fetchOtPlanningPermissions();
      }
    } catch(err) {
      console.error('handleSubmitOtPermissionRequest failed:', err);
      alert('⚠️ Không thể gửi yêu cầu: ' + err.message);
    }
  };

  /**
   * Mở modal Admin phê duyệt & quản lý quyền lập Overtime
   */
  window.handleOpenAdminOtPermissionsModal = function() {
    if (!isAdjustmentAdmin()) {
      if (window.showToast) window.showToast('warning', '⚠️ Chỉ Quản Trị Viên (Admin) mới có quyền truy cập bảng phê duyệt!');
      return;
    }

    let modal = document.getElementById('modalAdminOtPermissions');
    if (!modal) {
      modal = document.createElement('div');
      modal.id = 'modalAdminOtPermissions';
      modal.className = 'modal-backdrop';
      modal.style.cssText = 'position: fixed; inset: 0; background: rgba(0,0,0,0.75); z-index: 99999; display: flex; align-items: center; justify-content: center; backdrop-filter: blur(4px);';
      document.body.appendChild(modal);
    }

    modal.style.display = 'flex';
    window.renderAdminOtPermissionsModalContent();
    if (typeof window.fetchOtPlanningPermissions === 'function') {
      window.fetchOtPlanningPermissions();
    }
  };

  window.handleCloseAdminOtPermissionsModal = function() {
    const modal = document.getElementById('modalAdminOtPermissions');
    if (modal) modal.style.display = 'none';
  };

  window.renderAdminOtPermissionsModalContent = function() {
    const modal = document.getElementById('modalAdminOtPermissions');
    if (!modal) return;
    const store = window.AssemblyAdjustmentStore;
    const requests = (store && Array.isArray(store.otRequests)) ? store.otRequests : [];
    const approvedList = (store && Array.isArray(store.approvedOtPlanners)) ? store.approvedOtPlanners : [];
    const pendingRequests = requests.filter(r => (r.status || 'PENDING') === 'PENDING');

    modal.innerHTML = `
      <div class="modal-card" style="background: var(--bg-card-solid, #1e293b); border: 1px solid rgba(245, 158, 11, 0.4); border-radius: 12px; width: 94%; max-width: 840px; max-height: 88vh; display: flex; flex-direction: column; box-shadow: 0 10px 40px rgba(0,0,0,0.6); overflow: hidden;">
        <!-- Header -->
        <div style="padding: 1rem 1.25rem; border-bottom: 1px solid rgba(255,255,255,0.08); display: flex; justify-content: space-between; align-items: center; background: rgba(15, 23, 42, 0.7);">
          <div style="display: flex; align-items: center; gap: 0.65rem;">
            <span style="font-size: 1.35rem;">👥</span>
            <div>
              <h3 style="margin: 0; font-size: 1.05rem; font-weight: 800; color: #f8fafc;">
                PHÊ DUYỆT &amp; QUẢN LÝ QUYỀN LẬP KẾ HOẠCH OVERTIME
              </h3>
              <div style="font-size: 0.75rem; color: #94a3b8; margin-top: 2px;">
                Quản trị viên: <strong style="color: #fbbf24;">Bùi Anh Tuấn (Admin)</strong> • Toàn quyền cấp phép &amp; thu hồi
              </div>
            </div>
          </div>
          <div style="display: flex; gap: 0.5rem; align-items: center;">
            <button type="button" class="btn btn-secondary" onclick="window.fetchOtPlanningPermissions()" style="font-size: 0.75rem; padding: 0.3rem 0.65rem; color: #38bdf8;">🔄 Làm Mới</button>
            <button type="button" class="btn btn-secondary" onclick="window.handleCloseAdminOtPermissionsModal()" style="font-size: 0.8rem; padding: 0.3rem 0.6rem;">✕ Đóng</button>
          </div>
        </div>

        <!-- Body -->
        <div style="padding: 1.25rem; overflow-y: auto; flex: 1; display: flex; flex-direction: column; gap: 1.25rem;">
          <!-- Section 1: Yêu cầu chờ duyệt -->
          <div style="background: rgba(15, 23, 42, 0.6); border: 1px solid rgba(245, 158, 11, 0.3); border-radius: 8px; padding: 1rem;">
            <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 0.75rem;">
              <div style="display: flex; align-items: center; gap: 0.45rem;">
                <span style="font-size: 1rem;">⏳</span>
                <strong style="color: #fbbf24; font-size: 0.9rem;">YÊU CẦU ĐANG CHỜ PHÊ DUYỆT</strong>
              </div>
              <span class="badge" style="background: ${pendingRequests.length > 0 ? 'rgba(239, 68, 68, 0.2)' : 'rgba(16, 185, 129, 0.2)'}; color: ${pendingRequests.length > 0 ? '#fca5a5' : '#34d399'}; font-weight: 800; font-size: 0.75rem; padding: 0.2rem 0.55rem; border-radius: 4px;">
                ${pendingRequests.length} Yêu Cầu Chờ
              </span>
            </div>

            ${pendingRequests.length === 0 ? `
              <div style="text-align: center; padding: 1.5rem; color: #94a3b8; font-size: 0.825rem;">
                ✅ Hiện không có yêu cầu xin quyền lập Overtime nào đang chờ duyệt.
              </div>
            ` : `
              <div style="overflow-x: auto;">
                <table style="width: 100%; border-collapse: collapse; font-size: 0.8rem;">
                  <thead>
                    <tr style="border-bottom: 1px solid #334155; color: #94a3b8; text-align: left;">
                      <th style="padding: 0.5rem;">STT</th>
                      <th style="padding: 0.5rem;">Họ &amp; Tên</th>
                      <th style="padding: 0.5rem;">Mã NV / Team</th>
                      <th style="padding: 0.5rem;">Tài Khoản</th>
                      <th style="padding: 0.5rem;">Thời Gian</th>
                      <th style="padding: 0.5rem;">Lý Do</th>
                      <th style="padding: 0.5rem; text-align: center;">Thao Tác</th>
                    </tr>
                  </thead>
                  <tbody>
                    ${pendingRequests.map((r, idx) => `
                      <tr style="border-bottom: 1px solid rgba(255,255,255,0.05);">
                        <td style="padding: 0.55rem; text-align: center; font-weight: 700; color: #64748b;">${idx + 1}</td>
                        <td style="padding: 0.55rem;">
                          <strong style="color: #f8fafc;">${escapeHtml(r.fullName)}</strong>
                          <div style="font-size: 0.72rem; color: #38bdf8;">${escapeHtml(r.position || '')}</div>
                        </td>
                        <td style="padding: 0.55rem;">
                          <span style="font-family: monospace; color: #fbbf24; font-weight: 700;">${escapeHtml(r.employeeId || '--')}</span>
                          <div style="font-size: 0.72rem; color: #94a3b8;">${escapeHtml(r.team || '--')}</div>
                        </td>
                        <td style="padding: 0.55rem; font-family: monospace; color: #38bdf8;">${escapeHtml(r.username || '--')}</td>
                        <td style="padding: 0.55rem; font-size: 0.725rem; color: #94a3b8;">${escapeHtml(r.requestedAt || '')}</td>
                        <td style="padding: 0.55rem; font-size: 0.75rem; color: #cbd5e1; max-width: 200px;">${escapeHtml(r.reason || '')}</td>
                        <td style="padding: 0.55rem; text-align: center;">
                          <div style="display: inline-flex; gap: 0.35rem;">
                            <button type="button" class="btn btn-primary" onclick="window.handleApproveOtRequest('${r.id}')" style="font-size: 0.725rem; padding: 0.25rem 0.55rem; background: #059669; border-color: #10b981; color: #fff; cursor: pointer;">
                              ✅ Phê Duyệt
                            </button>
                            <button type="button" class="btn btn-secondary" onclick="window.handleRejectOtRequest('${r.id}')" style="font-size: 0.725rem; padding: 0.25rem 0.55rem; color: #f87171; border-color: rgba(248, 113, 113, 0.4); cursor: pointer;">
                              ❌ Từ Chối
                            </button>
                          </div>
                        </td>
                      </tr>
                    `).join('')}
                  </tbody>
                </table>
              </div>
            `}
          </div>

          <!-- Section 2: Danh sách đã được cấp quyền -->
          <div style="background: rgba(15, 23, 42, 0.6); border: 1px solid rgba(16, 185, 129, 0.3); border-radius: 8px; padding: 1rem;">
            <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 0.75rem;">
              <div style="display: flex; align-items: center; gap: 0.45rem;">
                <span style="font-size: 1rem;">✅</span>
                <strong style="color: #34d399; font-size: 0.9rem;">DANH SÁCH ĐÃ ĐƯỢC DUYỆT QUYỀN LẬP OT</strong>
              </div>
              <span class="badge" style="background: rgba(16, 185, 129, 0.15); color: #34d399; font-weight: 800; font-size: 0.75rem; padding: 0.2rem 0.55rem; border-radius: 4px;">
                ${approvedList.length} Người Dùng
              </span>
            </div>

            ${approvedList.length === 0 ? `
              <div style="text-align: center; padding: 1.5rem; color: #94a3b8; font-size: 0.825rem;">
                Hiện chưa có người dùng nào khác được cấp quyền. Mặc định chỉ Admin Bùi Anh Tuấn được lập OT.
              </div>
            ` : `
              <div style="overflow-x: auto;">
                <table style="width: 100%; border-collapse: collapse; font-size: 0.8rem;">
                  <thead>
                    <tr style="border-bottom: 1px solid #334155; color: #94a3b8; text-align: left;">
                      <th style="padding: 0.5rem;">STT</th>
                      <th style="padding: 0.5rem;">Họ &amp; Tên</th>
                      <th style="padding: 0.5rem;">Tài Khoản</th>
                      <th style="padding: 0.5rem;">Mã NV / Team</th>
                      <th style="padding: 0.5rem;">Ngày Cấp Quyền</th>
                      <th style="padding: 0.5rem;">Người Duyệt</th>
                      <th style="padding: 0.5rem; text-align: center;">Thao Tác</th>
                    </tr>
                  </thead>
                  <tbody>
                    ${approvedList.map((u, idx) => {
                      const uObj = (typeof u === 'string') ? { username: u, fullName: u } : u;
                      return `
                        <tr style="border-bottom: 1px solid rgba(255,255,255,0.05);">
                          <td style="padding: 0.55rem; text-align: center; font-weight: 700; color: #64748b;">${idx + 1}</td>
                          <td style="padding: 0.55rem;">
                            <strong style="color: #38bdf8;">${escapeHtml(uObj.fullName || uObj.username)}</strong>
                            <div style="font-size: 0.72rem; color: #94a3b8;">${escapeHtml(uObj.position || '')}</div>
                          </td>
                          <td style="padding: 0.55rem; font-family: monospace; color: #fbbf24;">${escapeHtml(uObj.username || '--')}</td>
                          <td style="padding: 0.55rem;">
                            <span style="font-family: monospace; color: #94a3b8;">${escapeHtml(uObj.employeeId || '--')}</span>
                            <div style="font-size: 0.72rem; color: #64748b;">${escapeHtml(uObj.team || '--')}</div>
                          </td>
                          <td style="padding: 0.55rem; font-size: 0.725rem; color: #94a3b8;">${escapeHtml(uObj.approvedAt || '--')}</td>
                          <td style="padding: 0.55rem; font-size: 0.75rem; color: #34d399; font-weight: 700;">${escapeHtml(uObj.approvedBy || 'Admin')}</td>
                          <td style="padding: 0.55rem; text-align: center;">
                            <button type="button" class="btn btn-secondary" onclick="window.handleRevokeOtPermission('${uObj.username || ''}', '${uObj.fullName || ''}')" style="font-size: 0.725rem; padding: 0.25rem 0.55rem; color: #f87171; border-color: rgba(248, 113, 113, 0.4); cursor: pointer;" title="Thu hồi quyền lập Overtime của tài khoản này">
                              🚫 Thu Hồi Quyền
                            </button>
                          </td>
                        </tr>
                      `;
                    }).join('')}
                  </tbody>
                </table>
              </div>
            `}
          </div>

          <!-- Section 3: Cấp quyền trực tiếp nhanh -->
          <div style="background: rgba(15, 23, 42, 0.4); border: 1px dashed rgba(56, 189, 248, 0.3); border-radius: 8px; padding: 0.85rem 1rem;">
            <div style="font-size: 0.825rem; font-weight: 700; color: #38bdf8; margin-bottom: 0.5rem; display: flex; align-items: center; gap: 0.35rem;">
              <span>➕</span> Cấp Quyền Lập OT Trực Tiếp Cho Tài Khoản (Không Cần Gửi Đơn):
            </div>
            <div style="display: flex; gap: 0.5rem; flex-wrap: wrap;">
              <input type="text" id="directOtUsername" placeholder="Tên đăng nhập (Username)" class="form-input" style="flex: 1; min-width: 140px; font-size: 0.8rem; padding: 0.35rem 0.6rem; background: #0f172a; border: 1px solid #334155; border-radius: 6px; color: #f8fafc;">
              <input type="text" id="directOtFullName" placeholder="Họ và Tên hiển thị" class="form-input" style="flex: 1.5; min-width: 160px; font-size: 0.8rem; padding: 0.35rem 0.6rem; background: #0f172a; border: 1px solid #334155; border-radius: 6px; color: #f8fafc;">
              <button type="button" class="btn btn-primary" onclick="window.handleDirectAddOtApprovedUser()" style="font-size: 0.8rem; padding: 0.35rem 0.85rem; background: #0284c7; border-color: #0284c7; color: #fff; font-weight: 700; cursor: pointer;">
                + Cấp Quyền Ngay
              </button>
            </div>
          </div>
        </div>
      </div>
    `;
  };

  window.handleApproveOtRequest = async function(requestId) {
    if (!isAdjustmentAdmin()) return;
    try {
      const res = await fetch('/api/ot-planning-permission', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'approve',
          requestId,
          reviewedBy: 'Bùi Anh Tuấn (Admin)'
        })
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.error || 'Lỗi phê duyệt');
      
      const store = window.AssemblyAdjustmentStore;
      if (store) {
        store.approvedOtPlanners = data.approvedUsers || [];
        store.otRequests = data.requests || [];
        store.otPendingCount = data.pendingCount || 0;
      }
      try {
        localStorage.setItem('AJAX_APPROVED_OT_PLANNERS', JSON.stringify(data.approvedUsers || []));
        localStorage.setItem('AJAX_OT_PLANNING_REQUESTS', JSON.stringify(data.requests || []));
      } catch(e) {}

      if (window.showToast) window.showToast('success', '✅ Đã phê duyệt cấp quyền lập Kế Hoạch Overtime thành công!');
      window.renderAdminOtPermissionsModalContent();
      window.renderAssemblyAdjustmentPlan(window.__LATEST_SCHEDULE__, window.__LATEST_MP_STAGES__);
    } catch(err) {
      alert('⚠️ Không thể phê duyệt: ' + err.message);
    }
  };

  window.handleRejectOtRequest = async function(requestId) {
    if (!isAdjustmentAdmin()) return;
    const reason = window.prompt('Nhập lý do từ chối yêu cầu cấp quyền:', 'Admin chưa phân công nhiệm vụ lập OT');
    if (reason === null) return;

    try {
      const res = await fetch('/api/ot-planning-permission', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'reject',
          requestId,
          reason,
          reviewedBy: 'Bùi Anh Tuấn (Admin)'
        })
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.error || 'Lỗi từ chối');

      const store = window.AssemblyAdjustmentStore;
      if (store) {
        store.approvedOtPlanners = data.approvedUsers || [];
        store.otRequests = data.requests || [];
        store.otPendingCount = data.pendingCount || 0;
      }
      try {
        localStorage.setItem('AJAX_APPROVED_OT_PLANNERS', JSON.stringify(data.approvedUsers || []));
        localStorage.setItem('AJAX_OT_PLANNING_REQUESTS', JSON.stringify(data.requests || []));
      } catch(e) {}

      if (window.showToast) window.showToast('info', 'Đã từ chối yêu cầu cấp quyền.');
      window.renderAdminOtPermissionsModalContent();
      window.renderAssemblyAdjustmentPlan(window.__LATEST_SCHEDULE__, window.__LATEST_MP_STAGES__);
    } catch(err) {
      alert('⚠️ Không thể từ chối: ' + err.message);
    }
  };

  window.handleRevokeOtPermission = async function(username, fullName) {
    if (!isAdjustmentAdmin()) return;
    if (!confirm(`Bạn có chắc chắn muốn thu hồi quyền lập Kế Hoạch Overtime của "${fullName || username}"?`)) return;

    try {
      const res = await fetch('/api/ot-planning-permission', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'revoke',
          username,
          fullName,
          reviewedBy: 'Bùi Anh Tuấn (Admin)'
        })
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.error || 'Lỗi thu hồi quyền');

      const store = window.AssemblyAdjustmentStore;
      if (store) {
        store.approvedOtPlanners = data.approvedUsers || [];
        store.otRequests = data.requests || [];
        store.otPendingCount = data.pendingCount || 0;
      }
      try {
        localStorage.setItem('AJAX_APPROVED_OT_PLANNERS', JSON.stringify(data.approvedUsers || []));
        localStorage.setItem('AJAX_OT_PLANNING_REQUESTS', JSON.stringify(data.requests || []));
      } catch(e) {}

      if (window.showToast) window.showToast('success', `🚫 Đã thu hồi quyền lập Overtime của "${fullName || username}" thành công!`);
      window.renderAdminOtPermissionsModalContent();
      window.renderAssemblyAdjustmentPlan(window.__LATEST_SCHEDULE__, window.__LATEST_MP_STAGES__);
    } catch(err) {
      alert('⚠️ Không thể thu hồi quyền: ' + err.message);
    }
  };

  window.handleDirectAddOtApprovedUser = async function() {
    if (!isAdjustmentAdmin()) return;
    const username = (document.getElementById('directOtUsername')?.value || '').trim();
    const fullName = (document.getElementById('directOtFullName')?.value || '').trim();
    if (!username && !fullName) {
      alert('Vui lòng nhập Tên đăng nhập hoặc Họ tên!');
      return;
    }

    try {
      const res = await fetch('/api/ot-planning-permission', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'add_approved',
          user: {
            username,
            fullName: fullName || username,
            employeeId: '--',
            position: 'Kế hoạch viên',
            team: 'Phân Xưởng'
          }
        })
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.error || 'Lỗi cấp quyền');

      const store = window.AssemblyAdjustmentStore;
      if (store) {
        store.approvedOtPlanners = data.approvedUsers || [];
        store.otRequests = data.requests || [];
        store.otPendingCount = data.pendingCount || 0;
      }
      try {
        localStorage.setItem('AJAX_APPROVED_OT_PLANNERS', JSON.stringify(data.approvedUsers || []));
        localStorage.setItem('AJAX_OT_PLANNING_REQUESTS', JSON.stringify(data.requests || []));
      } catch(e) {}

      if (window.showToast) window.showToast('success', `✅ Đã cấp quyền lập Overtime cho "${fullName || username}" thành công!`);
      window.renderAdminOtPermissionsModalContent();
      window.renderAssemblyAdjustmentPlan(window.__LATEST_SCHEDULE__, window.__LATEST_MP_STAGES__);
    } catch(err) {
      alert('⚠️ Không thể cấp quyền: ' + err.message);
    }
  };

  async function initOvertimeSyncOnLoad() {
    try {
      const bundle = await fetchRemoteOvertimeBundle();
      if (bundle && bundle.latestPlan) {
        const remotePlan = bundle.latestPlan;
        const store = window.AssemblyAdjustmentStore;

        const localLatestTime = (store.history && store.history[0] && store.history[0].completedAt)
          ? new Date(store.history[0].completedAt).getTime()
          : 0;
        const localDraftTs = getLocalDraftTimestamp();
        const lastSyncedRemoteId = localStorage.getItem(LAST_REMOTE_ID_KEY) || '';
        const hasExistingLocalOt = !!localStorage.getItem(getStageStorageKey(store.selectedStage || DEFAULT_STAGE));
        const remoteTime = new Date(remotePlan.completedAt || remotePlan.createdAt || 0).getTime();

        const isStrictlyNewerThanDraft = remoteTime > localDraftTs;
        const isStrictlyNewerThanLocal = remoteTime > localLatestTime;
        const isUnseenRemote = !remotePlan.id || (remotePlan.id !== lastSyncedRemoteId);

        if ((!hasExistingLocalOt && localDraftTs === 0) || (isStrictlyNewerThanDraft && isStrictlyNewerThanLocal && isUnseenRemote)) {
          handleIncomingAdjPlan(remotePlan, false, bundle.history);
          console.log('[Overtime Auto-Sync] ✅ Đã tự động nạp kế hoạch Overtime mới nhất:', remotePlan.id, 'từ', bundle.source);
        } else {
          // Bảo toàn nguyên vẹn bản Lưu Tạm trên máy; chỉ cập nhật lịch sử khi remote mới hơn hoặc bằng local (tránh hồi sinh bản cũ đã xóa)
          if (Array.isArray(bundle.history) && bundle.history.length > 0 && remoteTime >= localLatestTime) {
            store.history = bundle.history.slice(0, 30);
            saveHistoryPlans(store.history);
            const badge = document.getElementById('adjHistoryBadge');
            if (badge) badge.textContent = String(store.history.length);
          }
          console.log('[Overtime Auto-Sync] 🛡️ Bảo toàn bản Lưu Tạm local của người dùng (không ghi đè bằng bản remote cũ).');
        }
      }
    } catch (e) {
      console.warn('[Overtime Auto-Sync] Lỗi nạp khởi đầu:', e);
    }
  }

  function startOvertimeContinuousPolling() {
    if (window._ovtContinuousPollingStarted) return;
    window._ovtContinuousPollingStarted = true;
    setInterval(() => {
      if (document.visibilityState === 'hidden') return;
      const tabDm = document.getElementById('tab-datamass');
      if (!tabDm || !tabDm.classList.contains('active')) return;
      initOvertimeSyncOnLoad();
    }, 15000);
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') {
        initOvertimeSyncOnLoad();
      }
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => {
      setTimeout(initOvertimeSyncOnLoad, 600);
      startOvertimeContinuousPolling();
    });
  } else {
    setTimeout(initOvertimeSyncOnLoad, 600);
    startOvertimeContinuousPolling();
  }

})();
