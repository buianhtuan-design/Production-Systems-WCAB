/**
 * Ajax ProPlan MES - PRODUCT REPAIR & LIFECYCLE HISTORY MODULE (QR CODE)
 * ======================================================================
 * Phân hệ Quản Lý Lịch Sử Sản Phẩm & Sửa Chữa qua mã QR Code
 * - Dữ liệu lấy từ data input từ các user (product_repair_history.json & API).
 * - Tách thành 2 chức năng riêng biệt:
 *   1. Chức năng cho người nhập data (Tối ưu điện thoại di động):
 *      - CHỈ hiển thị phần Quét QR Camera + Form nhập lỗi siêu tốc 1 chạm (Quick Touch Chips).
 *      - Không hiển thị bảng chi tiết hay biểu đồ rườm rà.
 *      - Chế độ "Lưu & Quét Tiếp" liên tục trên dây chuyền sản xuất.
 *   2. Chức năng cho Admin và Viewer:
 *      - CHỈ show data được tổng hợp: KPIs, Biểu đồ Pareto Top 5 lỗi, Phân bổ Công đoạn / Workcell (WCA vs WCB),
 *        Bộ lọc đa chiều và Bảng lịch sử sửa chữa chi tiết.
 *      - Tích hợp xuất CSV và Copy TSV chuẩn format sheet "Repair history" trong Google Sheets.
 */

(function() {
  'use strict';

  // Không dùng dữ liệu mẫu ảo — dữ liệu chỉ lấy từ thao tác input thực tế của các tài khoản KTV / Admin
  const DEFAULT_SEED_RECORDS = [];
  const LEGACY_SEED_ID = 'PRH_ASM_98a1204d551';
  const GH_REPAIR_HISTORY_API_URL = 'https://api.github.com/repos/buianhtuan-design/Production-Systems-WCAB/contents/product_repair_history.json';
  const GH_REPAIR_DELETE_API_URL = 'https://api.github.com/repos/buianhtuan-design/Production-Systems-WCAB/contents/repair_delete_requests.json';
  const CLOUD_IMPORT_MIN_ISO = '2026-12-01T06:50:00Z';

  window._sessionDeletedRepairIds = window._sessionDeletedRepairIds || new Set();
  window._sessionSavedRepairMap = window._sessionSavedRepairMap || new Map();

  function isGitHubPagesOrigin() {
    return typeof window !== 'undefined' && window.location && /\.github\.io$/i.test(window.location.hostname || '');
  }

  // Định dạng YYYY-MM-DD HH:mm:ss theo giờ địa phương
  function formatLocalDateTime(dt = new Date()) {
    const d = dt instanceof Date ? dt : new Date(dt);
    const pad = n => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
  }

  function parseDateTimeLoose(str) {
    if (!str) return null;
    const s = String(str).trim();
    if (!s) return null;
    // Ưu tiên parse định dạng YYYY-MM-DD HH:mm(:ss) theo giờ địa phương chuẩn
    const m = s.match(/^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{1,2}):(\d{2})(?::(\d{2}))?)?$/);
    if (m) {
      const y = Number(m[1]), mo = Number(m[2]) - 1, day = Number(m[3]);
      const hh = m[4] !== undefined ? Number(m[4]) : 8;
      const mm = m[5] !== undefined ? Number(m[5]) : 0;
      const ss = m[6] !== undefined ? Number(m[6]) : 0;
      const dLocal = new Date(y, mo, day, hh, mm, ss);
      return isNaN(dLocal.getTime()) ? null : dLocal;
    }
    const iso = s.includes('T') ? s : s.replace(' ', 'T');
    const d = new Date(iso);
    return isNaN(d.getTime()) ? null : d;
  }

  /**
   * Quy luật phân loại Ngày & Ca sản xuất:
   * - Ca Ngày (DAY):  08:00 AM -> 19:59:59 (trước 20:00 PM) cùng ngày
   * - Ca Đêm (NIGHT): 20:00 PM ngày D -> 07:59:59 AM ngày D + 1 (từ 00:00 -> 07:59 AM thuộc Ca Đêm ngày D - 1)
   */
  function computeProductionDateAndShiftFromDateObj(dt) {
    const d = (dt instanceof Date && !isNaN(dt.getTime())) ? dt : new Date();
    const pad = n => String(n).padStart(2, '0');
    const hour = d.getHours();
    const prodDt = new Date(d.getFullYear(), d.getMonth(), d.getDate());
    if (hour < 8) {
      prodDt.setDate(prodDt.getDate() - 1);
    }
    const prodDate = `${prodDt.getFullYear()}-${pad(prodDt.getMonth() + 1)}-${pad(prodDt.getDate())}`;
    const shift = (hour >= 8 && hour < 20) ? 'DAY' : 'NIGHT';
    const shiftName = shift === 'DAY' ? 'Ca Ngày' : 'Ca Đêm';
    return { prodDate, shift, shiftName };
  }

  function resolveRecordProductionDateShift(r) {
    if (!r) return { prodDate: '--', shift: 'DAY', shiftName: 'Ca Ngày' };
    if (r._manualDateOverride && r.date) {
      const sh = (r.shift || 'DAY').toUpperCase() === 'NIGHT' ? 'NIGHT' : 'DAY';
      return {
        prodDate: r.date,
        shift: sh,
        shiftName: r.shiftName || (sh === 'DAY' ? 'Ca Ngày' : 'Ca Đêm')
      };
    }
    const tsStr = r.scanTime || r.timestamp || r.completedTime || r.createdAt || '';
    const parsed = parseDateTimeLoose(tsStr);
    if (parsed) {
      return computeProductionDateAndShiftFromDateObj(parsed);
    }
    const fallbackShift = (r.shift || 'DAY').toUpperCase() === 'NIGHT' ? 'NIGHT' : 'DAY';
    return {
      prodDate: r.date || '--',
      shift: fallbackShift,
      shiftName: r.shiftName || (fallbackShift === 'DAY' ? 'Ca Ngày' : 'Ca Đêm')
    };
  }

  function formatRepairDuration(startStr, endStr) {
    const d1 = parseDateTimeLoose(startStr);
    const d2 = parseDateTimeLoose(endStr);
    if (!d1 || !d2) return '';
    const diffSec = Math.max(0, Math.round((d2.getTime() - d1.getTime()) / 1000));
    if (diffSec < 60) return `${diffSec} giây`;
    const mins = Math.floor(diffSec / 60);
    const secs = diffSec % 60;
    if (mins < 60) return secs > 0 ? `${mins}p ${secs}s` : `${mins} phút`;
    const hours = Math.floor(mins / 60);
    const remMins = mins % 60;
    return `${hours}g ${remMins}p`;
  }

  function splitDateTimeDisplay(str) {
    if (!str) return { datePart: '--', timePart: '--' };
    const s = String(str).trim();
    const parts = s.split(' ');
    if (parts.length >= 2) {
      return { datePart: parts[0], timePart: parts[1] };
    }
    return { datePart: s, timePart: '' };
  }

  function isLegacySeedRecord(r) {
    if (!r) return false;
    return r.id === LEGACY_SEED_ID && r.note === 'Sản phẩm lỗi công đoạn Assembly chuyển KTV phân tích mạch RF';
  }

  let initialRecords = [];
  try {
    const cached = localStorage.getItem('AJAX_PRODUCT_REPAIR_HISTORY');
    if (cached) {
      const parsed = JSON.parse(cached);
      if (Array.isArray(parsed)) {
        initialRecords = parsed.filter(r => !isLegacySeedRecord(r));
      }
    }
  } catch (e) {}

  let initialDeleteRequests = [];
  try {
    const cachedDel = localStorage.getItem('AJAX_REPAIR_DELETE_REQUESTS');
    if (cachedDel) {
      const parsedDel = JSON.parse(cachedDel);
      if (Array.isArray(parsedDel)) initialDeleteRequests = parsedDel;
    }
  } catch (e) {}

  // Lấy Ngày & Ca sản xuất hiện tại theo quy luật Ca Ngày (08:00-20:00) & Ca Đêm (20:00-08:00 hôm sau)
  function getCurrentProductionShiftInfo() {
    return computeProductionDateAndShiftFromDateObj(new Date());
  }

  function getTodayDateString() {
    return getCurrentProductionShiftInfo().prodDate;
  }

  // Khởi tạo chế độ ban đầu (SubView): 'input' hoặc 'summary'
  function getInitialSubView() {
    try {
      const hash = window.location.hash || '';
      if (hash.includes('product-qr-history/input')) return 'input';
      if (hash.includes('product-qr-history/summary')) return 'summary';
      const saved = localStorage.getItem('AJAX_PRH_ACTIVE_SUBVIEW');
      if (saved === 'input' || saved === 'summary') return saved;
      // Nếu là màn hình điện thoại (<= 768px), ưu tiên chế độ nhập data
      if (window.innerWidth <= 768) return 'input';
    } catch (e) {}
    return 'summary';
  }

  // State Quản Lý Lịch Sử Sản Phẩm
  window.ProductHistoryState = {
    records: initialRecords,
    activeSubView: getInitialSubView(), // 'input' hoặc 'summary'
    _lastAuthIdentityKey: '',
    pendingLineFilter: 'ALL',
    isPendingListCollapsed: false,
    _batchScanDedupMap: {},
    isBarcodeReaderActive: false,
    barcodeReaderCount: 0,
    barcodeReaderLastCode: '',
    barcodeReaderLastTime: '',
    selectedInlineRowIds: [],
    inlineEditingRowIds: [],
    inlineEditDraftMap: {},
    inlineEditFocusField: '',
    inlineBulkField: 'issueArea',
    inlineBulkValue: '',
    duplicateQrConfirm: null,
    summaryLookup: {
      isOpen: false,
      query: '',
      isScanning: false,
      mediaStream: null,
      cameraZoom: 1,
      cameraDeviceId: ''
    },
    
    // Draft form nhập data trên Mobile (Mặc định theo Ngày/Ca sản xuất hiện tại)
    mobileDraft: {
      recordId: '',
      qrCode: '',
      scanTime: '',
      scannedAt: '',
      batchMode: false,
      batchQrItems: [],
      confirmedRecurringMap: {},
      model: '',
      stage: 'ASSEMBLY',
      workcell: 'WCA',
      line: 'Line 1C',
      issueArea: '',
      date: getTodayDateString(),
      shift: getCurrentProductionShiftInfo().shift,
      repairer: '',
      repairerUsername: '',
      receivedBy: '',
      defectDesc: '',
      rootCause: '',
      action: '',
      result: 'Đang sửa',
      status: 'Đang sửa',
      note: ''
    },

    // Bộ lọc cho chế độ Tổng hợp (Admin & Viewer)
    selectedStage: 'ALL',
    selectedIssueArea: 'ALL',
    selectedWorkcell: 'ALL',
    selectedDate: '',
    fromDate: '',
    toDate: '',
    selectedShift: 'ALL',
    selectedLine: 'ALL',
    selectedModel: 'ALL',
    selectedDefect: 'ALL',
    selectedRepairer: 'ALL',
    selectedResult: 'ALL',
    selectedStatus: 'ALL',
    searchKeyword: '',
    scannedQrFilter: '',

    // Camera scanner
    isCameraScanning: false,
    mediaStream: null,
    cameraZoom: 1,
    cameraDeviceId: '',
    availableCameras: [],
    editingRecordId: null,
    lastSyncInfo: '',

    // Quản lý yêu cầu xin phê duyệt xóa dữ liệu sản phẩm lỗi từ KTV
    deleteRequests: initialDeleteRequests,
    pendingDeleteRecordId: null
  };

  const STAGE_OPTIONS = [
    { value: 'HARD TEST', label: '🔬 HARD TEST' },
    { value: 'ASSEMBLY', label: '🔧 ASSEMBLY' },
    { value: 'SMD', label: '⚡ SMD' },
    { value: 'DIP', label: '🔌 DIP' },
    { value: 'OPTICS ASM', label: '🔭 OPTICS ASM' },
    { value: 'FOCUS', label: '🎯 FOCUS' },
    { value: 'LONG TEST', label: '⏱️ LONG TEST' },
    { value: 'QC', label: '🔍 QC' }
  ];

  // Danh sách các Line của Hard Test
  const HARD_TEST_LINES = ['HT A', 'HT B', 'HT C', 'HT D', 'HT Common'];

  // Danh sách các Line của Assembly (theo phần lập kế hoạch + Line Common)
  const ASSEMBLY_LINES = [
    'Line 1A', 'Line 2A', 'Line 3A',
    'Line 1B', 'Line 2B', 'Line 3B',
    'Line 1C', 'Line 2C', 'Line 3C',
    'Line 1D', 'Line 2D', 'Line 3D',
    'Line Common'
  ];

  function normalizeLegacyLineName(rawLine) {
    const s = String(rawLine == null ? '' : rawLine).trim();
    if (!s) return s;
    if (s.toLowerCase() === 'line support') return 'Line Common';
    return s;
  }

  // Danh sách các Line đầy đủ (dùng cho filter & select)
  const LINE_OPTIONS = [
    ...HARD_TEST_LINES,
    ...ASSEMBLY_LINES
  ];

  // Danh sách Khu vực / Nơi phát sinh (kèm hỗ trợ nhập tự do)
  const ISSUE_AREA_OPTIONS = [
    'SMD',
    'DIP',
    'Assembly',
    'Hard Test',
    'Long Test',
    'Test Room',
    'QC',
    'PKG',
    'MB',
    'Kho'
  ];

  function resolveRecordIssueArea(r) {
    if (!r) return '--';
    const explicit = (r.issueArea || '').trim();
    if (explicit) return explicit;
    return (r.stage || '').trim() || '--';
  }

  // Gợi ý nhanh các lỗi phổ biến (Quick Touch Chips 1 chạm cho điện thoại)
  const COMMON_DEFECTS = [
    'Không lên đèn / nguồn',
    'Mất sóng RF 868MHz',
    'Kẹt nút nhấn Tamper',
    'Kẹt motor van WaterStop',
    'Chập nguồn VCC 3.0V',
    'Hàn kênh chân IC',
    'Liệt phím bấm số',
    'Lỗi cảm biến rung / gia tốc',
    'Lỗi cảm biến PIR hồng ngoại',
    'Kẹt lẫy ngàm vỏ sau'
  ];

  const COMMON_CAUSES = [
    'PCB NG',
    'Hở chân tiếp xúc IC / Anten',
    'Lệch khớp bánh răng giảm tốc',
    'Thiếc lem chân tụ / chập mạch',
    'Bavia mép ép nhựa vỏ lưng',
    'Linh kiện kho cấp bị lỗi',
    'Màng than silicon rách tiếp điểm',
    'Lắp lệch vị trí switch tamper'
  ];

  const COMMON_ACTIONS = [
    'Chạy lại Hardtest',
    'Hàn lại chân & gia cố keo UV',
    'Căn chỉnh cơ cấu bánh răng',
    'Hút thiếc lem & vệ sinh board',
    'Gọt bavia & lắp ráp hoàn chỉnh',
    'Thay linh kiện mới từ kho',
    'Thay màng phím silicon mới',
    'Calibrate lại cảm biến'
  ];

  // ==========================================
  // HỆ THỐNG PHÂN QUYỀN (USER PERMISSION CHECK)
  // ==========================================
  function getCurrentUserRole() {
    if (window.UserAuth && typeof window.UserAuth.getCurrentRole === 'function') {
      return window.UserAuth.getCurrentRole();
    }
    return localStorage.getItem('AJAX_USER_ROLE') || 'viewer';
  }

  function getCurrentUserInfo() {
    let authUser = null;
    if (window.UserAuth && typeof window.UserAuth.getCurrentUser === 'function') {
      try {
        authUser = window.UserAuth.getCurrentUser();
      } catch (e) {}
    }
    if (!authUser || !authUser.fullName) {
      try {
        const raw = localStorage.getItem('AJAX_CURRENT_USER_INFO');
        if (raw) {
          const parsed = JSON.parse(raw);
          if (parsed && (parsed.fullName || parsed.username)) {
            authUser = parsed;
          }
        }
      } catch (e) {}
    }
    if (authUser && (authUser.fullName || authUser.username)) {
      const roleArr = Array.isArray(authUser.roles) && authUser.roles.length > 0
        ? authUser.roles.map(x => String(x || '').trim().toLowerCase()).filter(Boolean)
        : [String(authUser.role || getCurrentUserRole()).toLowerCase()];
      return {
        username: String(authUser.username || '').trim(),
        fullName: String(authUser.fullName || authUser.username || '').trim(),
        role: String(authUser.role || getCurrentUserRole()).toLowerCase(),
        roles: roleArr
      };
    }

    if (window.AppStore && window.AppStore.currentUser && (window.AppStore.currentUser.fullName || window.AppStore.currentUser.username)) {
      const cu = window.AppStore.currentUser;
      const roleArr = Array.isArray(cu.roles) && cu.roles.length > 0
        ? cu.roles.map(x => String(x || '').trim().toLowerCase()).filter(Boolean)
        : [String(cu.role || getCurrentUserRole()).toLowerCase()];
      return {
        username: String(cu.username || '').trim(),
        fullName: String(cu.fullName || cu.username || '').trim(),
        role: String(cu.role || getCurrentUserRole()).toLowerCase(),
        roles: roleArr
      };
    }

    const planner = localStorage.getItem('AJAX_SIM_PLANNER_NAME');
    if (planner && planner.trim()) {
      return { username: '', fullName: planner.trim(), role: getCurrentUserRole(), roles: [getCurrentUserRole()] };
    }

    const role = getCurrentUserRole();
    if (role === 'admin') return { username: 'admin', fullName: 'Bùi Anh Tuấn (Admin)', role, roles: ['admin'] };
    if (role === 'ktv') return { username: '', fullName: 'Kỹ Thuật Viên Sửa Chữa (KTV)', role, roles: ['ktv'] };
    if (role === 'planner') return { username: '', fullName: 'Lập Kế Hoạch (Planner)', role, roles: ['planner'] };
    if (role === 'editor') return { username: '', fullName: 'KTV Sửa Chữa (Editor)', role, roles: ['editor'] };
    return { username: '', fullName: 'Khách (Chỉ xem)', role: 'viewer', roles: ['viewer'] };
  }

  function getCurrentUserIdentityKey() {
    const info = getCurrentUserInfo();
    const roleKey = (Array.isArray(info.roles) && info.roles.length > 0) ? info.roles.join('+') : info.role;
    return `${roleKey}::${info.username || info.fullName}`;
  }

  function getCurrentUserName() {
    return getCurrentUserInfo().fullName;
  }

  function canUserInputData() {
    if (window.UserAuth && typeof window.UserAuth.canEditKtv === 'function') {
      return !!window.UserAuth.canEditKtv();
    }
    const info = getCurrentUserInfo();
    const roles = Array.isArray(info.roles) ? info.roles : [info.role];
    return roles.includes('admin') || roles.includes('support') || roles.includes('gld') || roles.includes('ld') || roles.includes('ktv') || roles.includes('editor');
  }

  function canUserConfirmRepair() {
    if (window.UserAuth && typeof window.UserAuth.canConfirmRepair === 'function') {
      return !!window.UserAuth.canConfirmRepair();
    }
    const info = getCurrentUserInfo();
    const roles = Array.isArray(info.roles) ? info.roles : [info.role];
    return roles.includes('admin') || roles.includes('support') || roles.includes('gld') || roles.includes('ld');
  }

  function isAdminOrSupportUser() {
    if (window.UserAuth && typeof window.UserAuth.isAdminOrSupport === 'function') {
      return !!window.UserAuth.isAdminOrSupport();
    }
    return getCurrentUserRole() === 'admin' || getCurrentUserRole() === 'support';
  }

  const LD_CONFIRM_CONFIG_STORAGE_KEY = 'AJAX_PRH_LD_CONFIRM_CONFIG_V1';
  let _ldConfirmConfig = {
    enabled: true,
    windowMinutes: 120, // Mặc định 2 giờ làm việc (120 phút)
    updatedAt: '',
    updatedBy: ''
  };
  let _ldConfirmPanelOpen = false;
  let _ldConfirmDraftMinutes = 120;
  let _ldConfirmDraftEnabled = true;
  let _ldConfirmLastFetchAt = 0;

  // Khôi phục cache cấu hình thời gian xác nhận LD/GLD ngay khi mở trang
  try {
    const rawCfg = localStorage.getItem(LD_CONFIRM_CONFIG_STORAGE_KEY);
    if (rawCfg) {
      const parsedCfg = JSON.parse(rawCfg);
      if (parsedCfg && typeof parsedCfg === 'object') {
        _ldConfirmConfig.enabled = parsedCfg.enabled !== false;
        const m = Number(parsedCfg.windowMinutes);
        if (Number.isFinite(m) && m >= 5 && m <= 1440) _ldConfirmConfig.windowMinutes = Math.round(m);
        _ldConfirmConfig.updatedAt = String(parsedCfg.updatedAt || '');
        _ldConfirmConfig.updatedBy = String(parsedCfg.updatedBy || '');
      }
    }
  } catch (e) {}

  function getLdConfirmConfig() {
    return _ldConfirmConfig;
  }

  function isLdConfirmLockEnabled() {
    return _ldConfirmConfig.enabled !== false;
  }

  function getLdConfirmWindowMs() {
    const mins = Math.max(5, Math.min(1440, Number(_ldConfirmConfig.windowMinutes) || 120));
    return mins * 60 * 1000;
  }

  function formatLdConfirmWindowLabel(minsInput, compact = false) {
    const mins = Math.max(5, Math.min(1440, Number(minsInput || _ldConfirmConfig.windowMinutes) || 120));
    if (mins < 60) return compact ? `${mins}p` : `${mins} phút`;
    const hrs = mins / 60;
    const hrStr = Number.isInteger(hrs) ? String(hrs) : hrs.toFixed(1).replace(/\.0$/, '');
    return compact ? `${hrStr}h` : `${hrStr} giờ`;
  }

  function applyLdConfirmConfigObject(cfgObj, shouldRerender = false) {
    if (!cfgObj || typeof cfgObj !== 'object') return false;
    const nextEnabled = cfgObj.enabled !== false;
    const rawMins = Number(cfgObj.windowMinutes);
    const nextMins = (Number.isFinite(rawMins) && rawMins >= 5 && rawMins <= 1440) ? Math.round(rawMins) : 120;
    const nextUpdatedAt = String(cfgObj.updatedAt || '');
    const nextUpdatedBy = String(cfgObj.updatedBy || '');
    const changed = (
      _ldConfirmConfig.enabled !== nextEnabled ||
      _ldConfirmConfig.windowMinutes !== nextMins ||
      _ldConfirmConfig.updatedAt !== nextUpdatedAt
    );
    _ldConfirmConfig = {
      enabled: nextEnabled,
      windowMinutes: nextMins,
      updatedAt: nextUpdatedAt,
      updatedBy: nextUpdatedBy
    };
    try {
      localStorage.setItem(LD_CONFIRM_CONFIG_STORAGE_KEY, JSON.stringify(_ldConfirmConfig));
    } catch (e) {}
    if (changed && shouldRerender && typeof window.renderProductHistoryView === 'function') {
      const tabEl = document.getElementById('tab-product-qr-history');
      if (tabEl && tabEl.classList.contains('active')) {
        window.renderProductHistoryView();
      }
    }
    return changed;
  }

  async function loadLdConfirmConfigFromServer(force = false) {
    const now = Date.now();
    if (!force && (now - _ldConfirmLastFetchAt < 12000)) return _ldConfirmConfig;
    _ldConfirmLastFetchAt = now;
    try {
      if (!isGitHubPagesOrigin()) {
        const resp = await fetch('/api/ld-confirm-config?t=' + now, { cache: 'no-store' });
        if (resp && resp.ok) {
          const data = await resp.json();
          if (data && data.success && data.config) {
            applyLdConfirmConfigObject(data.config, true);
            return _ldConfirmConfig;
          }
        }
      }
    } catch (e) {}

    // GitHub Pages / Smartphone hoặc fallback đọc từ GitHub Cloud (ETag 304 = 0 quota)
    try {
      if (typeof window.githubFetchJsonFileFresh === 'function') {
        const ghCfg = await window.githubFetchJsonFileFresh('ld_confirm_config.json');
        if (ghCfg && typeof ghCfg === 'object') {
          applyLdConfirmConfigObject(ghCfg, true);
          return _ldConfirmConfig;
        }
      }
    } catch (e) {}

    try {
      const resp2 = await fetch('./ld_confirm_config.json?t=' + now, { cache: 'no-store' });
      if (resp2 && resp2.ok) {
        const staticCfg = await resp2.json();
        if (staticCfg && typeof staticCfg === 'object') {
          applyLdConfirmConfigObject(staticCfg, true);
        }
      }
    } catch (e) {}
    return _ldConfirmConfig;
  }

  window.togglePrhLdConfirmConfigPanel = function() {
    if (getCurrentUserRole() !== 'admin') {
      if (window.showToast) window.showToast('error', '⛔ Chỉ tài khoản Admin mới có quyền điều chỉnh thời gian quy định xác nhận LD/GLD!');
      return;
    }
    _ldConfirmPanelOpen = !_ldConfirmPanelOpen;
    if (_ldConfirmPanelOpen) {
      _ldConfirmDraftMinutes = _ldConfirmConfig.windowMinutes || 120;
      _ldConfirmDraftEnabled = _ldConfirmConfig.enabled !== false;
    }
    window.renderProductHistoryView();
  };

  window.setPrhLdConfirmPresetMinutes = function(mins) {
    const val = Math.max(5, Math.min(1440, Number(mins) || 120));
    _ldConfirmDraftMinutes = val;
    const inp = document.getElementById('prhLdConfirmMinutesInput');
    if (inp) inp.value = String(val);
    window.renderProductHistoryView();
  };

  window.handlePrhLdConfirmDraftInput = function(field, val) {
    if (field === 'minutes') {
      const n = Number(val);
      if (Number.isFinite(n)) _ldConfirmDraftMinutes = n;
    } else if (field === 'enabled') {
      _ldConfirmDraftEnabled = Boolean(val);
      window.renderProductHistoryView();
    }
  };

  window.savePrhLdConfirmConfig = async function() {
    if (getCurrentUserRole() !== 'admin') {
      if (window.showToast) window.showToast('error', '⛔ Chỉ tài khoản Admin mới có quyền lưu cài đặt này!');
      return;
    }
    const inp = document.getElementById('prhLdConfirmMinutesInput');
    const rawVal = inp ? Number(inp.value) : Number(_ldConfirmDraftMinutes);
    if (!Number.isFinite(rawVal) || rawVal < 5 || rawVal > 1440) {
      if (window.showToast) window.showToast('warning', '⚠️ Vui lòng nhập thời gian hợp lệ từ 5 phút đến 1440 phút (24 giờ).');
      return;
    }
    const mins = Math.round(rawVal);
    const enabled = Boolean(_ldConfirmDraftEnabled);
    const adminName = (window.UserAuth && window.UserAuth.getCurrentUser && window.UserAuth.getCurrentUser()?.fullName) || 'Admin';
    const nowStr = new Date().toISOString().replace('T', ' ').slice(0, 19);
    const nextCfg = {
      enabled,
      windowMinutes: mins,
      updatedAt: nowStr,
      updatedBy: adminName
    };

    applyLdConfirmConfigObject(nextCfg, false);
    let syncedTarget = '';

    if (!isGitHubPagesOrigin()) {
      try {
        const resp = await fetch('/api/ld-confirm-config', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(nextCfg)
        });
        if (resp && resp.ok) {
          const data = await resp.json();
          if (data && data.success && data.config) {
            applyLdConfirmConfigObject(data.config, false);
            syncedTarget = 'Local & GitHub Cloud';
          }
        }
      } catch (e) {}
    }

    if (!syncedTarget && typeof window.githubUpdateJsonAnyWithRetry === 'function') {
      try {
        const ghRes = await window.githubUpdateJsonAnyWithRetry(
          'ld_confirm_config.json',
          `Admin config: LD/GLD confirm window = ${mins}p (${enabled ? 'ON' : 'OFF'})`,
          () => nextCfg,
          nextCfg
        );
        if (ghRes && ghRes.ok) syncedTarget = 'GitHub Cloud';
      } catch (e) {}
    }

    _ldConfirmPanelOpen = false;
    window.renderProductHistoryView();
    if (window.showToast) {
      const modeTxt = enabled ? `khóa nhập mới sau ${formatLdConfirmWindowLabel(mins)}` : `tạm tắt khóa (chỉ cảnh báo sau ${formatLdConfirmWindowLabel(mins)})`;
      window.showToast('success', `✅ Admin đã cập nhật quy định xác nhận LD/GLD: ${modeTxt}${syncedTarget ? ' — đã đồng bộ ' + syncedTarget : ''}!`);
    }
  };

  function getRecordAgeMsForLdGate(rec) {
    if (!rec) return 0;
    const ms = typeof getRecordPrimaryTimeMs === 'function' ? getRecordPrimaryTimeMs(rec) : 0;
    if (!ms || ms <= 0) return 0;
    return Math.max(0, Date.now() - ms);
  }

  function getTodayProdDateStrForLdGate() {
    try {
      const now = new Date();
      const d = new Date(now.getFullYear(), now.getMonth(), now.getDate());
      if (now.getHours() < 8) d.setDate(d.getDate() - 1);
      const p = (n) => String(n).padStart(2, '0');
      return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
    } catch (e) {
      return getTodayDateString();
    }
  }

  function getPendingUnconfirmedTodayRecords() {
    const s = window.ProductHistoryState;
    const todayProd = getTodayProdDateStrForLdGate();
    return (s && Array.isArray(s.records) ? s.records : []).filter(r => {
      if (!r || r.ldConfirmed) return false;
      const pm = resolveRecordProductionDateShift(r);
      return pm && pm.prodDate === todayProd;
    });
  }

  function getOverdueUnconfirmedRepairRecords(ignoreEnabledFlag = false) {
    if (!ignoreEnabledFlag && !isLdConfirmLockEnabled()) return [];
    const winMs = getLdConfirmWindowMs();
    return getPendingUnconfirmedTodayRecords().filter(r => getRecordAgeMsForLdGate(r) >= winMs);
  }

  function getLdGateRoleLabel() {
    const roles = (window.UserAuth && typeof window.UserAuth.getRoles === 'function') ? window.UserAuth.getRoles() : [getCurrentUserRole()];
    if (roles.includes('admin')) return 'Admin';
    if (roles.includes('support')) return 'Support';
    if (roles.includes('gld')) return 'GLD';
    if (roles.includes('ld')) return 'LD';
    return 'LD/GLD';
  }

  window.handleConfirmRepairByLdGld = async function(recordId) {
    if (!canUserConfirmRepair()) {
      const msg = '⛔ Chỉ tài khoản LD, GLD, Support hoặc Admin mới có quyền xác nhận sản phẩm lỗi!';
      if (window.showToast) window.showToast('error', msg);
      else alert(msg);
      return;
    }
    const s = window.ProductHistoryState;
    const rec = (s.records || []).find(r => r && r.id === recordId);
    if (!rec) return;
    if (window.ApprovalScopeHelper && typeof window.ApprovalScopeHelper.canApproveRepairRecord === 'function') {
      const check = window.ApprovalScopeHelper.canApproveRepairRecord(rec);
      if (!check.allowed) {
        if (window.showToast) window.showToast('error', check.reason);
        else alert(check.reason);
        return;
      }
    }
    const nowStr = new Date().toISOString().replace('T', ' ').slice(0, 19);
    const updated = {
      ...rec,
      ldConfirmed: true,
      ldConfirmedBy: getCurrentUserName(),
      ldConfirmedRole: getLdGateRoleLabel(),
      ldConfirmedAt: nowStr
    };
    const idx = s.records.findIndex(r => r && r.id === recordId);
    if (idx >= 0) s.records[idx] = updated;
    await saveProductRepairRecord(updated);
    if (window.showToast) window.showToast('success', `✅ ${updated.ldConfirmedRole} (${updated.ldConfirmedBy}) đã xác nhận sản phẩm QR "${rec.qrCode || rec.id}"!`);
    window.renderProductHistoryView();
  };

  window.handleBulkConfirmRepairsByLdGld = async function(scope = 'TODAY') {
    if (!canUserConfirmRepair()) {
      const msg = '⛔ Chỉ tài khoản LD, GLD, Support hoặc Admin mới có quyền xác nhận hàng loạt!';
      if (window.showToast) window.showToast('error', msg);
      else alert(msg);
      return;
    }
    const s = window.ProductHistoryState;
    const rawTargets = scope === 'FILTERED'
      ? getFilteredRecords().filter(r => r && !r.ldConfirmed)
      : getPendingUnconfirmedTodayRecords();

    const targets = (window.ApprovalScopeHelper && typeof window.ApprovalScopeHelper.canApproveRepairRecord === 'function')
      ? rawTargets.filter(r => window.ApprovalScopeHelper.canApproveRepairRecord(r).allowed)
      : rawTargets;

    if (rawTargets.length === 0) {
      if (window.showToast) window.showToast('info', '✅ Tất cả sản phẩm lỗi trong phạm vi này đều đã được LD/GLD xác nhận.');
      return;
    }
    if (targets.length === 0) {
      const msg = '⛔ Không có bản ghi nào thuộc đúng Line / Kíp phụ trách của bạn để xác nhận (chỉ LD đúng Line, SFPD GLD đúng Kíp, Support hoặc Admin được duyệt)!';
      if (window.showToast) window.showToast('warning', msg);
      else alert(msg);
      return;
    }
    if (!confirm(`Xác nhận ${getLdGateRoleLabel()} (${getCurrentUserName()}) PHÊ DUYỆT & XÁC NHẬN ${targets.length} sản phẩm lỗi chưa xác nhận?`)) {
      return;
    }
    const nowStr = new Date().toISOString().replace('T', ' ').slice(0, 19);
    const confirmer = getCurrentUserName();
    const roleLbl = getLdGateRoleLabel();
    const updatedBatch = targets.map(r => ({
      ...r,
      ldConfirmed: true,
      ldConfirmedBy: confirmer,
      ldConfirmedRole: roleLbl,
      ldConfirmedAt: nowStr
    }));
    const byId = new Map(updatedBatch.map(u => [u.id, u]));
    s.records = (s.records || []).map(r => (r && byId.has(r.id) ? byId.get(r.id) : r));
    await saveProductRepairRecordsBatch(updatedBatch);
    if (window.showToast) window.showToast('success', `✅ ${roleLbl} (${confirmer}) đã xác nhận thành công ${updatedBatch.length} sản phẩm lỗi! Khung nhập liệu đã được mở khóa.`);
    window.renderProductHistoryView();
  };

  function showRequireAuthModal() {
    if (typeof window.openRoleSwitchModal === 'function') {
      window.openRoleSwitchModal();
      if (window.showToast) {
        window.showToast('warning', '🔒 Bạn cần đăng nhập tài khoản KTV hoặc Admin để tiếp nhận và lưu dữ liệu sửa chữa!');
      }
      return;
    }
    const modal = document.getElementById('authRequireModal');
    if (modal) {
      modal.style.display = 'flex';
      return;
    }
    const overlay = document.getElementById('authLockOverlay');
    if (overlay) {
      overlay.style.display = 'flex';
      overlay.style.opacity = '1';
    }
    if (window.showToast) {
      window.showToast('warning', '🔒 Bạn cần đăng nhập tài khoản KTV hoặc Admin để lưu dữ liệu sửa chữa!');
    }
  }

  // Hiệu ứng âm thanh Beep & Rung trên Mobile (tương thích iOS Safari)
  let _sharedAudioCtx = null;
  function unlockAudioContextForIOS() {
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      if (!_sharedAudioCtx) {
        _sharedAudioCtx = new AudioCtx();
      }
      if (_sharedAudioCtx.state === 'suspended') {
        _sharedAudioCtx.resume().catch(() => {});
      }
    } catch (e) {}
  }

  function playBeepSound() {
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = _sharedAudioCtx || new AudioCtx();
      if (ctx.state === 'suspended') {
        ctx.resume().catch(() => {});
      }
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(880, ctx.currentTime);
      gain.gain.setValueAtTime(0.35, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + 0.15);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.15);
    } catch (e) {}
  }

  function triggerVibrate() {
    try {
      if (navigator.vibrate) navigator.vibrate([100, 50, 100]);
    } catch (e) {}
  }

  function normalizeStageForModelPool(stName) {
    const u = String(stName || '').trim().toUpperCase();
    if (!u) return '';
    if (u === 'HARDTEST' || u === 'SUM HARD TEST' || u === 'SUM HARDTEST') return 'HARD TEST';
    if (u === 'DIP' || u === 'THT' || u === 'SELECTIVE' || u.startsWith('DIP. SELECTIV') || u.startsWith('DIP SELECTIV')) return 'DIP';
    if (u === 'LONGTEST' || u === 'LONG TEST') return 'LONG TEST';
    if (u === 'OPTICSASM' || u === 'OPTICS ASM') return 'OPTICS ASM';
    return u;
  }

  function cleanModel1CLabel(name) {
    return String(name || '').replace(/\u00a0/g, ' ').replace(/\s*\(Vietnam\)\s*$/i, '').replace(/\s+/g, ' ').trim();
  }

  function classifyInventory1CModelStage(name) {
    const low = String(name || '').toLowerCase();
    if (!low || low.includes('тест блок') || low.includes('test block') || low.includes('golden sample')) return [];
    if (/_hrd\b/i.test(low)) return ['HARD TEST'];
    if (/_dip\d*\b/i.test(low)) return ['DIP'];
    if (low.includes('плата з компонентами')) return ['SMD'];
    if (low.includes('(напівфабрикат)')) return ['ASSEMBLY', 'LONG TEST'];
    return [];
  }

  // Lấy danh sách Tên Model Mã 1C (productName1C) đầy đủ theo Công đoạn từ DataMass, BOM, Inventory 1C, Hardtest/Assembly Capacity & Lịch sử
  function getAvailable1CModelOptions(filterStage = null) {
    const modelsSet = new Set();
    const targetStage = (filterStage && filterStage !== 'ALL') ? normalizeStageForModelPool(filterStage) : null;
    const addModel = (rawName) => {
      const cleaned = cleanModel1CLabel(rawName);
      if (cleaned) modelsSet.add(cleaned);
    };

    // 1. Quét toàn bộ DataMass (V01, V00 & dữ liệu đang hiển thị) theo đúng công đoạn (không bị giới hạn bởi filter WCA/WCB)
    const itemArrays = [
      window.AppStore && window.AppStore.dataMass && window.AppStore.dataMass.items,
      window.DATAMASS_DATA_V01 && window.DATAMASS_DATA_V01.items,
      window.DATAMASS_DATA_V00 && window.DATAMASS_DATA_V00.items,
      window.DEFAULT_DATAMASS_DATA && window.DEFAULT_DATAMASS_DATA.items
    ];
    itemArrays.forEach(arr => {
      if (!Array.isArray(arr)) return;
      arr.forEach(r => {
        if (!r) return;
        const st = normalizeStageForModelPool(r.stage);
        if (!targetStage || st === targetStage) {
          addModel(r.productName1C || r.productNameEnglish || r.model);
        }
      });
    });

    // 2. Bổ sung đầy đủ từ BOM_MASTER_DATA (cả cấp thành phẩm/bán thành phẩm chính & SFG con trong materials)
    const bomSource = window.BOM_MASTER_DATA || window.BOM_DATA || (window.AppStore && window.AppStore.bomData);
    if (bomSource && typeof bomSource === 'object') {
      Object.values(bomSource).forEach(entry => {
        if (!entry || typeof entry !== 'object') return;
        const st = normalizeStageForModelPool(entry.stage || entry.process);
        const matchesStage = !targetStage
          || st === targetStage
          || (targetStage === 'QC' && st === 'PKG');
        if (matchesStage && entry.productName) {
          addModel(entry.productName);
        }
        if (Array.isArray(entry.materials)) {
          entry.materials.forEach(mat => {
            if (!mat || mat.category !== 'SFG' || !mat.nomenclature) return;
            const inferredStages = classifyInventory1CModelStage(mat.nomenclature);
            if (!targetStage || inferredStages.includes(targetStage)) {
              addModel(mat.nomenclature);
            }
          });
        }
      });
    }

    // 3. Bổ sung mã 1C thực tế từ INVENTORY_1C_MASTER_DATA (phân loại chuẩn theo hậu tố (напівфабрикат), _HRD, _DIP, плата з компонентами)
    const invMaster = window.INVENTORY_1C_MASTER_DATA || window.INVENTORY_1C_DATA || (window.AppStore && window.AppStore.inventory1C);
    const invNamesList = invMaster
      ? (Array.isArray(invMaster.allNomens) ? invMaster.allNomens : Object.keys(invMaster))
      : [];
    invNamesList.forEach(nomen => {
      if (!nomen || typeof nomen !== 'string') return;
      const inferredStages = classifyInventory1CModelStage(nomen);
      if (inferredStages.length > 0 && (!targetStage || inferredStages.includes(targetStage))) {
        addModel(nomen);
      }
    });

    // 4. Bổ sung từ định mức Hardtest / Assembly Capacity
    const htCap = window.HARDTEST_CAPACITY_DATA || (window.AppStore && window.AppStore.getHardtestCapacityData && window.AppStore.getHardtestCapacityData());
    if (htCap && Array.isArray(htCap.items)) {
      htCap.items.forEach(c => {
        if (!c) return;
        const st = normalizeStageForModelPool(c.stage);
        if (!targetStage || st === targetStage) {
          addModel(c.productName1C || c.board);
        }
      });
    }
    if (!targetStage || targetStage === 'ASSEMBLY') {
      const asmCap = window.ASSEMBLY_CAPACITY_DATA || (window.AppStore && window.AppStore.getAssemblyCapacityData && window.AppStore.getAssemblyCapacityData());
      if (asmCap && Array.isArray(asmCap.items)) {
        asmCap.items.forEach(c => {
          if (c && c.norm > 0 && c.board && c.productName1C) {
            addModel(c.productName1C);
          }
        });
      }
    }

    // 5. Bổ sung từ lịch sử sản xuất Mass History
    const mhSource = window.MASS_HISTORY_DATA || (window.AppStore && window.AppStore.massHistory);
    if (Array.isArray(mhSource)) {
      mhSource.forEach(r => {
        if (!r) return;
        const st = normalizeStageForModelPool(r.process || r.stage);
        const matchesStage = !targetStage
          || st === targetStage
          || (targetStage === 'QC' && (st === 'PKG' || st === 'MB'));
        if (matchesStage) {
          addModel(r.model || r.productName1C);
        }
      });
    }

    // 6. Bổ sung các model đã ghi nhận trong bảng lịch sử sửa chữa nếu cùng công đoạn
    if (window.ProductHistoryState && Array.isArray(window.ProductHistoryState.records)) {
      window.ProductHistoryState.records.forEach(r => {
        if (!r) return;
        const st = normalizeStageForModelPool(r.stage);
        if (!targetStage || st === targetStage) {
          addModel(r.model);
        }
      });
    }

    // Fallback cuối cùng nếu lọc theo stage mà hoàn toàn không có model nào
    if (modelsSet.size === 0 && targetStage) {
      itemArrays.forEach(arr => {
        if (!Array.isArray(arr)) return;
        arr.forEach(r => {
          if (r) addModel(r.productName1C || r.productNameEnglish || r.model);
        });
      });
    }

    return Array.from(modelsSet).sort((a, b) => a.localeCompare(b, 'vi', { sensitivity: 'base' }));
  }

  // Alias tương thích
  function getAvailableModelOptions(filterStage = null) {
    return getAvailable1CModelOptions(filterStage);
  }

  // ==========================================
  // API TẢI / LƯU / XÓA DỮ LIỆU (ĐỒNG BỘ 2 CHIỀU LOCAL <-> GITHUB CLOUD)
  // ==========================================
  async function readGitHubJsonArray(apiUrl) {
    try {
      // Ưu tiên dùng githubFetchJsonFileFresh có ETag (If-None-Match -> HTTP 304 tốn 0 API quota!)
      if (typeof window.githubFetchJsonFileFresh === 'function') {
        const fresh = await window.githubFetchJsonFileFresh(apiUrl);
        if (Array.isArray(fresh)) return fresh;
      }
      const ghHeaders = { 'Accept': 'application/vnd.github+json' };
      const ghTok = (typeof window.getGhSyncToken === 'function') ? window.getGhSyncToken() : '';
      if (ghTok) ghHeaders['Authorization'] = `token ${ghTok}`;

      const res = await fetch(`${apiUrl}?ref=main`, {
        cache: 'no-store',
        headers: ghHeaders
      });
      if (!res || !res.ok) return null;
      const meta = await res.json();
      if (!meta) return null;
      let b64 = String(meta.content || '').replace(/\s+/g, '');
      if ((!b64 || meta.encoding === 'none') && meta.git_url) {
        const blobRes = await fetch(meta.git_url, {
          cache: 'no-store',
          headers: ghHeaders
        });
        if (!blobRes || !blobRes.ok) return null;
        const blobData = await blobRes.json();
        b64 = String((blobData && blobData.content) || '').replace(/\s+/g, '');
      }
      if (!b64) return null;

      const binStr = atob(b64);
      const bytes = new Uint8Array(binStr.length);
      for (let i = 0; i < binStr.length; i++) {
        bytes[i] = binStr.charCodeAt(i);
      }
      const utf8Text = (typeof TextDecoder !== 'undefined')
        ? new TextDecoder('utf-8').decode(bytes)
        : decodeURIComponent(escape(binStr));
      const parsed = JSON.parse(utf8Text);
      return Array.isArray(parsed) ? parsed : null;
    } catch (e) {
      return null;
    }
  }

  function getRecordUpdateScore(r) {
    if (!r) return 0;
    const candidates = [r.completedAt, r.statusUpdatedAt, r.completedTime, r.timestamp, r.createdAt, r.scanTime, r.scannedAt];
    for (let i = 0; i < candidates.length; i++) {
      const dt = parseDateTimeLoose(candidates[i]);
      if (dt) return dt.getTime();
    }
    return 0;
  }

  function compareRepairRecordsPriority(a, b) {
    const aPending = isPendingRepairRecord(a) ? 0 : 1;
    const bPending = isPendingRepairRecord(b) ? 0 : 1;
    if (aPending !== bPending) return aPending - bPending;

    const scoreDiff = getRecordUpdateScore(b) - getRecordUpdateScore(a);
    if (scoreDiff !== 0) return scoreDiff;

    const aStr = String((a && (a.timestamp || a.scanTime || a.createdAt)) || '');
    const bStr = String((b && (b.timestamp || b.scanTime || b.createdAt)) || '');
    if (aStr !== bStr) return bStr.localeCompare(aStr);

    return String((b && b.id) || '').localeCompare(String((a && a.id) || ''));
  }

  async function syncProductRepairRecordsToGitHubCloud(recordsOrId, action = 'save') {
    if (typeof window.githubUpdateJsonFileWithRetry !== 'function') return false;
    const isDelete = action === 'delete' || action === 'delete_batch';
    if (isDelete) {
      const rawIds = Array.isArray(recordsOrId) ? recordsOrId : [recordsOrId];
      const idSet = new Set(rawIds.map(x => String(x || '')).filter(Boolean));
      if (idSet.size === 0) return false;
      const idArray = Array.from(idSet);
      const commitMsg = idArray.length === 1
        ? `KTV Product Repair [delete]: ${idArray[0]}`
        : `KTV Product Repair [delete_batch]: ${idArray.length} bản ghi`;
      const res = await window.githubUpdateJsonFileWithRetry(
        GH_REPAIR_HISTORY_API_URL,
        commitMsg,
        (list) => (Array.isArray(list) ? list : []).filter(r => r && !isLegacySeedRecord(r) && !idSet.has(String(r.id || '')))
      );
      return !!(res && res.ok);
    }

    const batchList = (Array.isArray(recordsOrId) ? recordsOrId : [recordsOrId]).filter(r => r && r.id);
    if (batchList.length === 0) return false;

    const commitMsg = batchList.length === 1
      ? `KTV Product Repair [${batchList[0].result || batchList[0].status || 'save'}]: ${batchList[0].qrCode || batchList[0].id}`
      : `KTV Product Repair Batch [${batchList.length} QR]: ${batchList[0].defectDesc || batchList[0].stage || 'save'}`;

    const res = await window.githubUpdateJsonFileWithRetry(
      GH_REPAIR_HISTORY_API_URL,
      commitMsg,
      (list) => {
        const cleanList = (Array.isArray(list) ? list : []).filter(r => r && !isLegacySeedRecord(r));
        for (let i = batchList.length - 1; i >= 0; i--) {
          const rec = batchList[i];
          const idx = cleanList.findIndex(r => r.id === rec.id);
          if (idx >= 0) {
            const prev = cleanList[idx];
            cleanList[idx] = {
              ...prev,
              ...rec,
              scanTime: rec.scanTime || prev.scanTime || prev.timestamp || rec.timestamp || '',
              scannedAt: rec.scannedAt || prev.scannedAt || prev.createdAt || rec.createdAt || ''
            };
          } else {
            cleanList.unshift(rec);
          }
        }
        return deduplicateSimultaneousRepairRecords(cleanList);
      }
    );
    return !!(res && res.ok);
  }

  async function syncProductRepairRecordToGitHubCloud(recordOrId, action = 'save') {
    return await syncProductRepairRecordsToGitHubCloud(recordOrId, action);
  }

  async function syncRepairDeleteRequestToGitHubCloud(reqObjOrId, action = 'submit', extraMeta = {}) {
    if (typeof window.githubUpdateJsonFileWithRetry !== 'function') return false;
    const reqId = typeof reqObjOrId === 'string' ? reqObjOrId : (reqObjOrId && reqObjOrId.id);
    if (!reqId) return false;

    const commitMsg = `Repair delete request [${action}]: ${reqId}`;
    let approvedRecordId = null;

    const reqRes = await window.githubUpdateJsonFileWithRetry(
      GH_REPAIR_DELETE_API_URL,
      commitMsg,
      (list) => {
        const arr = Array.isArray(list) ? list : [];
        if (action === 'submit' && typeof reqObjOrId === 'object') {
          const filtered = arr.filter(r => r && r.id !== reqId);
          filtered.unshift(reqObjOrId);
          return filtered;
        }
        const target = arr.find(r => r && r.id === reqId);
        if (!target) return null;
        if (action === 'approve') {
          target.status = 'APPROVED';
          target.reviewedBy = extraMeta.adminName || 'Admin';
          target.reviewedAt = extraMeta.reviewedAt || formatLocalDateTime(new Date());
          approvedRecordId = target.recordId;
        } else if (action === 'reject') {
          target.status = 'REJECTED';
          target.reviewedBy = extraMeta.adminName || 'Admin';
          target.reviewedAt = extraMeta.reviewedAt || formatLocalDateTime(new Date());
          target.rejectReason = extraMeta.rejectReason || '';
        }
        return arr;
      }
    );

    if (action === 'approve' && approvedRecordId) {
      await syncProductRepairRecordToGitHubCloud(approvedRecordId, 'delete');
    }
    return !!(reqRes && reqRes.ok);
  }

  function getRecordRichnessScore(r) {
    if (!r) return 0;
    let sc = 0;
    if (!isPendingRepairRecord(r)) sc += 100;
    if ((r.result || '') === 'OK' || (r.status || '') === 'Input Line') sc += 50;
    if ((r.rootCause || '').trim()) sc += 15;
    if ((r.action || '').trim()) sc += 15;
    if ((r.completedTime || '').trim()) sc += 10;
    if ((r.note || '').trim()) sc += 5;
    return sc;
  }

  function getRecordPrimaryTimeMs(r) {
    if (!r) return 0;
    const candidates = [r.createdAt, r.scannedAt, r.scanTime, r.timestamp];
    for (let i = 0; i < candidates.length; i++) {
      const dt = parseDateTimeLoose(candidates[i]);
      if (dt) return dt.getTime();
    }
    return 0;
  }

  function getRecordKtvKey(r) {
    if (!r) return '';
    return String(r.repairerUsername || r.repairer || '').trim().toLowerCase();
  }

  // Tự động gộp / loại bỏ các bản ghi trùng lặp do cùng 1 KTV nhập double cùng 1 mã QR trong cùng 1 thời điểm
  function deduplicateSimultaneousRepairRecords(recordsList) {
    if (!Array.isArray(recordsList) || recordsList.length <= 1) return Array.isArray(recordsList) ? recordsList : [];
    const byQr = new Map();
    const noQr = [];
    recordsList.forEach(r => {
      if (!r) return;
      const qr = String(r.qrCode || '').trim().toLowerCase();
      if (!qr) {
        noQr.push(r);
        return;
      }
      if (!byQr.has(qr)) byQr.set(qr, []);
      byQr.get(qr).push(r);
    });

    const kept = [...noQr];
    byQr.forEach(group => {
      if (group.length === 1) {
        kept.push(group[0]);
        return;
      }
      const sorted = group.slice().sort((a, b) => getRecordPrimaryTimeMs(a) - getRecordPrimaryTimeMs(b));
      const clusters = [];
      sorted.forEach(rec => {
        const recScan = String(rec.scanTime || rec.scannedAt || '').trim();
        const recMs = getRecordPrimaryTimeMs(rec);
        const recStage = String(rec.stage || '').trim().toLowerCase();
        const recDefect = String(rec.defectDesc || '').trim().toLowerCase();
        const recKtv = getRecordKtvKey(rec);

        const lastCluster = clusters.length > 0 ? clusters[clusters.length - 1] : null;
        if (lastCluster) {
          const prev = lastCluster[lastCluster.length - 1];
          const prevScan = String(prev.scanTime || prev.scannedAt || '').trim();
          const prevMs = getRecordPrimaryTimeMs(prev);
          const prevStage = String(prev.stage || '').trim().toLowerCase();
          const prevDefect = String(prev.defectDesc || '').trim().toLowerCase();
          const prevKtv = getRecordKtvKey(prev);

          const sameKtv = (!recKtv || !prevKtv || recKtv === prevKtv);
          const sameScanTime = Boolean(recScan && prevScan && recScan === prevScan);
          const within60Sec = (recMs > 0 && prevMs > 0 && Math.abs(recMs - prevMs) <= 60000);
          const sameContext = (!recStage || !prevStage || recStage === prevStage) &&
            (!recDefect || !prevDefect || recDefect === prevDefect);

          if (sameKtv && (sameScanTime || (within60Sec && sameContext))) {
            lastCluster.push(rec);
            return;
          }
        }
        clusters.push([rec]);
      });

      clusters.forEach(cl => {
        if (cl.length === 1) {
          kept.push(cl[0]);
          return;
        }
        cl.sort((a, b) => {
          const richDiff = getRecordRichnessScore(b) - getRecordRichnessScore(a);
          if (richDiff !== 0) return richDiff;
          return getRecordUpdateScore(b) - getRecordUpdateScore(a);
        });
        kept.push(cl[0]);
      });
    });

    return kept;
  }

  const PENDING_OUTBOX_STORAGE_KEY = 'AJAX_PRODUCT_REPAIR_OUTBOX_V1';
  let _flushOutboxInFlight = false;

  function readPendingRepairOutbox() {
    try {
      const raw = localStorage.getItem(PENDING_OUTBOX_STORAGE_KEY);
      const parsed = raw ? JSON.parse(raw) : [];
      if (!Array.isArray(parsed)) return [];
      const tombstones = readDeletedRepairTombstones();
      const maxAgeMs = 48 * 60 * 60 * 1000;
      const now = Date.now();
      const valid = parsed.filter(r => {
        if (!r || !r.id) return false;
        if (tombstones.has(String(r.id))) return false;
        const ts = getRecordPrimaryTimeMs(r);
        if (ts > 0 && (now - ts) > maxAgeMs) return false;
        return true;
      });
      if (valid.length !== parsed.length) {
        writePendingRepairOutbox(valid);
      }
      return valid;
    } catch (e) {
      return [];
    }
  }

  function writePendingRepairOutbox(list) {
    try {
      const clean = Array.isArray(list) ? list.filter(r => r && r.id) : [];
      if (clean.length === 0) {
        localStorage.removeItem(PENDING_OUTBOX_STORAGE_KEY);
      } else {
        localStorage.setItem(PENDING_OUTBOX_STORAGE_KEY, JSON.stringify(clean));
      }
    } catch (e) {}
  }

  function addRecordsToPendingOutbox(records) {
    const incoming = (Array.isArray(records) ? records : [records]).filter(r => r && r.id);
    if (incoming.length === 0) return;
    const map = new Map();
    readPendingRepairOutbox().forEach(r => map.set(r.id, r));
    incoming.forEach(r => map.set(r.id, r));
    writePendingRepairOutbox(Array.from(map.values()));
  }

  function removeIdsFromPendingOutbox(ids) {
    const idSet = new Set((Array.isArray(ids) ? ids : [ids]).map(x => String(x || '')).filter(Boolean));
    if (idSet.size === 0) return;
    const next = readPendingRepairOutbox().filter(r => !idSet.has(String(r.id || '')));
    writePendingRepairOutbox(next);
  }

  async function flushPendingRepairOutbox() {
    if (_flushOutboxInFlight) return false;
    const pending = readPendingRepairOutbox();
    if (pending.length === 0) return true;
    _flushOutboxInFlight = true;
    try {
      const ok = await syncProductRepairRecordsToGitHubCloud(pending, 'save');
      if (ok) {
        removeIdsFromPendingOutbox(pending.map(r => r.id));
      }
      return ok;
    } catch (e) {
      return false;
    } finally {
      _flushOutboxInFlight = false;
    }
  }

  const DELETED_TOMBSTONES_STORAGE_KEY = 'AJAX_PRODUCT_REPAIR_DELETED_TOMBSTONES_V1';
  const DELETED_TOMBSTONE_TTL_MS = 24 * 60 * 60 * 1000;

  function readDeletedRepairTombstones() {
    const out = new Set();
    try {
      const raw = localStorage.getItem(DELETED_TOMBSTONES_STORAGE_KEY);
      const parsed = raw ? JSON.parse(raw) : {};
      const now = Date.now();
      let changed = false;
      if (parsed && typeof parsed === 'object') {
        Object.keys(parsed).forEach(id => {
          const ts = Number(parsed[id]) || 0;
          if (ts > 0 && (now - ts) < DELETED_TOMBSTONE_TTL_MS) {
            out.add(id);
          } else {
            delete parsed[id];
            changed = true;
          }
        });
        if (changed) {
          localStorage.setItem(DELETED_TOMBSTONES_STORAGE_KEY, JSON.stringify(parsed));
        }
      }
    } catch (e) {}
    return out;
  }

  function addDeletedRepairTombstones(ids) {
    const list = (Array.isArray(ids) ? ids : [ids]).map(x => String(x || '').trim()).filter(Boolean);
    if (list.length === 0) return;
    try {
      const raw = localStorage.getItem(DELETED_TOMBSTONES_STORAGE_KEY);
      const parsed = (raw ? JSON.parse(raw) : {}) || {};
      const now = Date.now();
      list.forEach(id => { parsed[id] = now; });
      localStorage.setItem(DELETED_TOMBSTONES_STORAGE_KEY, JSON.stringify(parsed));
    } catch (e) {}
  }

  function removeDeletedRepairTombstone(id) {
    const key = String(id || '').trim();
    if (!key) return;
    try {
      const raw = localStorage.getItem(DELETED_TOMBSTONES_STORAGE_KEY);
      const parsed = raw ? JSON.parse(raw) : null;
      if (parsed && typeof parsed === 'object' && key in parsed) {
        delete parsed[key];
        localStorage.setItem(DELETED_TOMBSTONES_STORAGE_KEY, JSON.stringify(parsed));
      }
    } catch (e) {}
  }

  async function loadRepairArchiveOnce() {
    // Không tự động nạp lại file archive tĩnh để tránh hồi sinh các bản ghi Admin đã xóa khi F5
    return [];
  }

  function mergeRepairRecordsAuthoritative(localApiRecords, ghApiRecords, deletedSet) {
    const map = new Map();
    const minCloudImportMs = Date.parse(CLOUD_IMPORT_MIN_ISO);

    function upsert(r) {
      if (!r || !r.id) return;
      if (isLegacySeedRecord(r)) return;
      if (deletedSet && deletedSet.has(r.id)) return;
      const normLine = normalizeLegacyLineName(r.line);
      const cleanRec = (normLine !== r.line) ? { ...r, line: normLine } : r;
      const existing = map.get(cleanRec.id);
      if (!existing) {
        map.set(cleanRec.id, cleanRec);
      } else if (getRecordUpdateScore(cleanRec) >= getRecordUpdateScore(existing)) {
        map.set(cleanRec.id, {
          ...existing,
          ...cleanRec,
          scanTime: cleanRec.scanTime || existing.scanTime || existing.timestamp || '',
          scannedAt: cleanRec.scannedAt || existing.scannedAt || existing.createdAt || ''
        });
      }
    }

    if (Array.isArray(localApiRecords)) {
      localApiRecords.forEach(upsert);
    }
    if (Array.isArray(ghApiRecords)) {
      ghApiRecords.forEach(r => {
        if (!r || !r.id) return;
        // Trên Local trước khi push sạch origin/main, chỉ kéo bản ghi mới từ Cloud tránh hồi sinh dữ liệu cũ trước cutover
        if (!isGitHubPagesOrigin() && Array.isArray(localApiRecords)) {
          const recScore = getRecordUpdateScore(r);
          if (recScore > 0 && recScore < minCloudImportMs && !map.has(r.id)) {
            return;
          }
        }
        upsert(r);
      });
    }

    // Luôn bảo toàn các bản ghi KTV chưa kịp đẩy lên Cloud (Pending Outbox)
    readPendingRepairOutbox().forEach(upsert);

    if (window._sessionSavedRepairMap instanceof Map) {
      window._sessionSavedRepairMap.forEach((rec) => upsert(rec));
    }

    return deduplicateSimultaneousRepairRecords(Array.from(map.values()))
      .sort((a, b) => getRecordUpdateScore(b) - getRecordUpdateScore(a));
  }

  let _lastProductRepairPullAt = 0;
  let _productRepairPollingStarted = false;

  async function loadProductRepairHistory(silent = false) {
    _lastProductRepairPullAt = Date.now();
    // Nạp lớp lưu trữ lịch sử chỉ đọc (1 lần/phiên) để bảo vệ dữ liệu các ngày trước
    await loadRepairArchiveOnce();
    // Tự động đẩy lại các bản ghi KTV còn tồn trong Outbox lên Cloud trước khi kéo bản mới nhất
    await flushPendingRepairOutbox();
    // Chỉ tải danh sách yêu cầu xóa khi mở ở chế độ Tổng hợp / lần nạp chủ động (tiết kiệm 50% request)
    if (!silent || (window.ProductHistoryState && window.ProductHistoryState.subViewMode !== 'input')) {
      await loadRepairDeleteRequests();
    }

    const isGh = isGitHubPagesOrigin();
    const apiPromise = !isGh
      ? fetch('/api/product-repair-history?t=' + Date.now(), { cache: 'no-store' })
          .then(res => (res && res.ok ? res.json() : null))
          .then(data => (data && Array.isArray(data.records) ? data.records : null))
          .catch(() => null)
      : Promise.resolve(null);

    const ghPromise = readGitHubJsonArray(GH_REPAIR_HISTORY_API_URL);

    const [localApiRecords, ghApiRecords] = await Promise.all([apiPromise, ghPromise]);

    let fallbackStatic = null;
    if (localApiRecords === null && ghApiRecords === null) {
      try {
        const res = await fetch('./product_repair_history.json?t=' + Date.now(), { cache: 'no-store' });
        if (res && res.ok) {
          const parsed = await res.json();
          if (Array.isArray(parsed)) fallbackStatic = parsed;
        }
      } catch (e) {}
    }

    const hasAuthoritative = (localApiRecords !== null || ghApiRecords !== null || fallbackStatic !== null);
    if (hasAuthoritative) {
      const deletedSet = new Set(window._sessionDeletedRepairIds || []);
      readDeletedRepairTombstones().forEach(id => deletedSet.add(id));
      (window.ProductHistoryState.deleteRequests || []).forEach(req => {
        if (req && req.status === 'APPROVED' && req.recordId) {
          deletedSet.add(req.recordId);
        }
      });

      const merged = isGh
        ? mergeRepairRecordsAuthoritative(null, ghApiRecords !== null ? ghApiRecords : fallbackStatic, deletedSet)
        : mergeRepairRecordsAuthoritative(localApiRecords !== null ? localApiRecords : fallbackStatic, ghApiRecords, deletedSet);

      // Nếu chạy Local và có bản ghi mới từ KTV điện thoại trên GitHub chưa có trong file Local, đồng bộ xuống file Local
      if (!isGh && Array.isArray(localApiRecords) && Array.isArray(ghApiRecords)) {
        const localIds = new Map(localApiRecords.map(r => [r.id, r]));
        const newerFromCloud = merged.filter(r => {
          const loc = localIds.get(r.id);
          return !loc || getRecordUpdateScore(r) > getRecordUpdateScore(loc);
        });
        for (let i = 0; i < newerFromCloud.length; i++) {
          try {
            await fetch('/api/product-repair-history', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ action: 'save', record: newerFromCloud[i] })
            });
          } catch (e) {}
        }
      }

      const prevJson = JSON.stringify(window.ProductHistoryState.records || []);
      const nextJson = JSON.stringify(merged);
      window.ProductHistoryState.records = merged;
      window.ProductHistoryState.lastSyncInfo = formatLocalDateTime(new Date());

      try {
        localStorage.setItem('AJAX_PRODUCT_REPAIR_HISTORY', nextJson);
      } catch (e) {}

      if (prevJson !== nextJson || !silent) {
        const tabEl = document.getElementById('tab-product-qr-history');
        const activeEl = document.activeElement;
        const isTyping = silent && activeEl && tabEl && tabEl.contains(activeEl) &&
          (activeEl.tagName === 'INPUT' || activeEl.tagName === 'TEXTAREA' || activeEl.tagName === 'SELECT');
        const hasInlineActive = (window.ProductHistoryState.inlineEditingRowIds && window.ProductHistoryState.inlineEditingRowIds.length > 0)
          || (window.ProductHistoryState.selectedInlineRowIds && window.ProductHistoryState.selectedInlineRowIds.length > 0);
        if (tabEl && tabEl.classList.contains('active') && !window.ProductHistoryState.isCameraScanning && !isTyping && !hasInlineActive) {
          window.renderProductHistoryView();
        }
      }
      return merged;
    }

    return window.ProductHistoryState.records;
  }

  async function loadRepairDeleteRequests() {
    const isGh = isGitHubPagesOrigin();
    const apiPromise = !isGh
      ? fetch('/api/repair-delete-requests?t=' + Date.now(), { cache: 'no-store' })
          .then(res => (res && res.ok ? res.json() : null))
          .then(data => (data && Array.isArray(data.requests) ? data.requests : null))
          .catch(() => null)
      : Promise.resolve(null);

    const ghPromise = readGitHubJsonArray(GH_REPAIR_DELETE_API_URL);

    const [apiList, ghList] = await Promise.all([apiPromise, ghPromise]);
    let staticList = null;
    if (apiList === null && ghList === null) {
      try {
        const res = await fetch('./repair_delete_requests.json?t=' + Date.now(), { cache: 'no-store' });
        if (res && res.ok) {
          const parsed = await res.json();
          if (Array.isArray(parsed)) staticList = parsed;
        }
      } catch (e) {}
    }

    const reqMap = new Map();
    const addReq = r => {
      if (!r || !r.id) return;
      const prev = reqMap.get(r.id);
      if (!prev) {
        reqMap.set(r.id, r);
      } else if (prev.status === 'PENDING' && r.status !== 'PENDING') {
        reqMap.set(r.id, r);
      }
    };

    if (Array.isArray(apiList)) apiList.forEach(addReq);
    if (Array.isArray(ghList)) ghList.forEach(addReq);
    if (Array.isArray(staticList)) staticList.forEach(addReq);

    if (apiList !== null || ghList !== null || staticList !== null) {
      const mergedReqs = Array.from(reqMap.values());
      window.ProductHistoryState.deleteRequests = mergedReqs;
      try {
        localStorage.setItem('AJAX_REPAIR_DELETE_REQUESTS', JSON.stringify(mergedReqs));
      } catch (e) {}
      return mergedReqs;
    }
    return window.ProductHistoryState.deleteRequests || [];
  }

  function startProductRepairAutoSync() {
    if (_productRepairPollingStarted) return;
    _productRepairPollingStarted = true;

    // Ngay khi khởi động: đẩy ngay các bản ghi còn kẹt trong Outbox của điện thoại lên Cloud chung
    setTimeout(() => { flushPendingRepairOutbox(); }, 1800);

    setInterval(() => {
      if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return;
      const tabEl = document.getElementById('tab-product-qr-history');
      if (!tabEl || !tabEl.classList.contains('active')) {
        // Vẫn âm thầm đẩy Outbox nếu người dùng đang ở tab khác nhưng có dữ liệu chưa lên Cloud
        flushPendingRepairOutbox();
        return;
      }
      if (window.ProductHistoryState && window.ProductHistoryState.isCameraScanning) return;
      loadProductRepairHistory(true);
      loadLdConfirmConfigFromServer(false);
    }, 15000);

    if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
      window.addEventListener('online', () => {
        loadProductRepairHistory(true);
      });
    }
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') {
          const tabEl = document.getElementById('tab-product-qr-history');
          if (tabEl && tabEl.classList.contains('active')) {
            loadProductRepairHistory(true);
          } else {
            flushPendingRepairOutbox();
          }
        }
      });
    }
  }

  async function saveProductRepairRecordsBatch(recordsList) {
    const cleanRecords = (Array.isArray(recordsList) ? recordsList : [recordsList]).filter(Boolean);
    if (cleanRecords.length === 0) return [];

    const now = new Date();
    const nowStr = formatLocalDateTime(now);
    const state = window.ProductHistoryState;

    for (let i = cleanRecords.length - 1; i >= 0; i--) {
      const record = cleanRecords[i];
      if (!record.id) record.id = `PRH_${Date.now()}_${i}`;
      if (!record.createdAt) record.createdAt = now.toISOString();
      if (!record.scanTime) record.scanTime = record.timestamp || nowStr;
      if (!record.scannedAt) record.scannedAt = record.createdAt || now.toISOString();
      if (!record.timestamp) record.timestamp = nowStr;

      if (window._sessionDeletedRepairIds instanceof Set) {
        window._sessionDeletedRepairIds.delete(record.id);
      }
      if (window._sessionSavedRepairMap instanceof Map) {
        window._sessionSavedRepairMap.set(record.id, record);
      }

      const existingIdx = state.records.findIndex(r => r.id === record.id);
      if (existingIdx >= 0) {
        state.records[existingIdx] = record;
      } else {
        state.records.unshift(record);
      }
    }

    state.records = deduplicateSimultaneousRepairRecords(state.records);

    try {
      localStorage.setItem('AJAX_PRODUCT_REPAIR_HISTORY', JSON.stringify(state.records));
    } catch (e) {}

    // Đưa vào hàng đợi đồng bộ bền vững trước khi gửi lên Cloud (đảm bảo không mất dữ liệu KTV khi mạng yếu hoặc xung đột SHA)
    addRecordsToPendingOutbox(cleanRecords);

    let apiOk = false;
    if (!isGitHubPagesOrigin()) {
      try {
        const payload = cleanRecords.length === 1
          ? { action: 'save', record: cleanRecords[0] }
          : { action: 'save_batch', records: cleanRecords };
        const res = await fetch('/api/product-repair-history', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload)
        });
        apiOk = !!(res && res.ok);
      } catch (e) {}
    }

    let ghOk = false;
    try {
      ghOk = await syncProductRepairRecordsToGitHubCloud(cleanRecords, 'save');
    } catch (e) {}

    if (ghOk) {
      removeIdsFromPendingOutbox(cleanRecords.map(r => r.id));
    }

    const synced = apiOk || ghOk;
    cleanRecords.forEach(r => { r._synced = ghOk || (!isGitHubPagesOrigin() && apiOk); });
    window.ProductHistoryState.lastSyncInfo = formatLocalDateTime(new Date());

    if (!ghOk && window.showToast) {
      window.showToast('warning', '⚠️ Đã lưu vào hàng đợi đồng bộ — hệ thống sẽ tự động đẩy lên GitHub Cloud sau vài giây để Admin & Viewer nhận đủ dữ liệu!');
    }

    if (document.getElementById('tab-product-qr-history')?.classList.contains('active')) {
      window.renderProductHistoryView();
    }
    return cleanRecords;
  }

  async function saveProductRepairRecord(record) {
    const saved = await saveProductRepairRecordsBatch([record]);
    return saved[0] || record;
  }

  async function deleteProductRepairRecordsBatch(recordIds, options = {}) {
    const { isBatch = false } = options;
    if (!canUserInputData()) {
      showRequireAuthModal();
      return false;
    }

    const ids = Array.from(new Set((Array.isArray(recordIds) ? recordIds : [recordIds]).map(x => String(x || '').trim()).filter(Boolean)));
    if (ids.length === 0) return false;
    const idSet = new Set(ids);

    const state = window.ProductHistoryState;
    if (window._sessionDeletedRepairIds instanceof Set) {
      ids.forEach(id => window._sessionDeletedRepairIds.add(id));
    }
    addDeletedRepairTombstones(ids);
    removeIdsFromPendingOutbox(ids);
    if (window._sessionSavedRepairMap instanceof Map) {
      ids.forEach(id => window._sessionSavedRepairMap.delete(id));
    }

    state.records = (state.records || []).filter(r => !idSet.has(String(r.id || '')));
    state.selectedInlineRowIds = (state.selectedInlineRowIds || []).filter(id => !idSet.has(String(id || '')));
    state.inlineEditingRowIds = (state.inlineEditingRowIds || []).filter(id => !idSet.has(String(id || '')));
    if (state.inlineEditDraftMap) {
      ids.forEach(id => { delete state.inlineEditDraftMap[id]; });
    }

    try {
      localStorage.setItem('AJAX_PRODUCT_REPAIR_HISTORY', JSON.stringify(state.records));
    } catch (e) {}

    let apiOk = false;
    let ghOk = false;

    if (!isGitHubPagesOrigin()) {
      try {
        const res = await fetch('/api/product-repair-history', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(
            ids.length === 1
              ? { action: 'delete', id: ids[0] }
              : { action: 'delete_batch', ids }
          )
        });
        apiOk = !!(res && res.ok);
      } catch (e) {}
    }

    try {
      ghOk = await syncProductRepairRecordsToGitHubCloud(
        ids.length === 1 ? ids[0] : ids,
        ids.length === 1 ? 'delete' : 'delete_batch'
      );
    } catch (e) {}

    state.lastSyncInfo = formatLocalDateTime(new Date());
    if (window.showToast) {
      const msg = isBatch || ids.length > 1
        ? `🗑️ Đã xóa hàng loạt ${ids.length} bản ghi & đồng bộ${ghOk ? ' (Local + GitHub)' : ''}`
        : '🗑️ Đã xóa bản ghi sửa chữa & đồng bộ';
      window.showToast((apiOk || ghOk) ? 'success' : 'warning', msg);
    }
    window.renderProductHistoryView();
    return apiOk || ghOk;
  }

  async function deleteProductRepairRecord(recordId) {
    if (!canUserInputData()) {
      showRequireAuthModal();
      return;
    }

    if (!confirm('Bạn có chắc chắn muốn xóa bản ghi lịch sử sửa chữa này không?')) return;
    await deleteProductRepairRecordsBatch([recordId], { isBatch: false });
  }

  // ==========================================
  // TÍNH TOÁN FILTER & KPIs TỔNG HỢP (CHO ADMIN & VIEWER)
  // ==========================================
  function getFilteredRecords() {
    const s = window.ProductHistoryState;
    return s.records.filter(r => {
      if (s.selectedStage !== 'ALL' && (r.stage || '') !== s.selectedStage) return false;
      if (s.selectedIssueArea && s.selectedIssueArea !== 'ALL') {
        const recArea = resolveRecordIssueArea(r).toLowerCase();
        if (recArea !== String(s.selectedIssueArea).trim().toLowerCase()) return false;
      }
      if (s.selectedWorkcell !== 'ALL' && (r.workcell || '').toUpperCase() !== s.selectedWorkcell.toUpperCase()) return false;
      if (s.selectedDate || s.fromDate || s.toDate || s.selectedShift !== 'ALL') {
        const prodMeta = resolveRecordProductionDateShift(r);
        if (s.selectedDate && prodMeta.prodDate !== s.selectedDate) return false;
        if (s.fromDate && prodMeta.prodDate && prodMeta.prodDate < s.fromDate) return false;
        if (s.toDate && prodMeta.prodDate && prodMeta.prodDate > s.toDate) return false;
        if ((s.fromDate || s.toDate) && !prodMeta.prodDate) return false;
        if (s.selectedShift !== 'ALL' && prodMeta.shift !== s.selectedShift) return false;
      }
      if (s.selectedLine !== 'ALL' && (r.line || '') !== s.selectedLine) return false;
      if (s.selectedModel !== 'ALL' && !(r.model || '').toLowerCase().includes(s.selectedModel.toLowerCase())) return false;
      if (s.selectedDefect && s.selectedDefect !== 'ALL') {
        const recDefect = ((r.defectDesc || 'Khác').trim() || 'Khác').toLowerCase();
        if (recDefect !== String(s.selectedDefect).trim().toLowerCase()) return false;
      }
      if (s.selectedRepairer !== 'ALL' && (r.repairer || '') !== s.selectedRepairer) return false;
      if (s.selectedResult !== 'ALL' && (r.result || '') !== s.selectedResult) return false;
      if (s.selectedStatus !== 'ALL' && (r.status || '') !== s.selectedStatus) return false;

      if (s.scannedQrFilter) {
        const qrMatch = (r.qrCode || '').toLowerCase().includes(s.scannedQrFilter.toLowerCase());
        if (!qrMatch) return false;
      }

      if (s.searchKeyword) {
        const kw = s.searchKeyword.toLowerCase();
        const match = (r.model || '').toLowerCase().includes(kw)
          || (r.qrCode || '').toLowerCase().includes(kw)
          || (r.issueArea || '').toLowerCase().includes(kw)
          || (r.defectDesc || '').toLowerCase().includes(kw)
          || (r.rootCause || '').toLowerCase().includes(kw)
          || (r.action || '').toLowerCase().includes(kw)
          || (r.repairer || '').toLowerCase().includes(kw)
          || (r.note || '').toLowerCase().includes(kw);
        if (!match) return false;
      }
      return true;
    }).sort(compareRepairRecordsPriority);
  }

  function isPendingRepairRecord(r) {
    if (!r) return false;
    return r.result === 'Đang sửa' || r.result === 'Chờ linh kiện' || r.status === 'Đang sửa' || r.status === 'Chờ test lại';
  }

  function buildQrOccurrenceCountMap(records) {
    const map = {};
    (records || []).forEach(r => {
      const qr = (r.qrCode || '').trim().toLowerCase();
      if (!qr) return;
      map[qr] = (map[qr] || 0) + 1;
    });
    return map;
  }

  function computeSummaryKpis(records) {
    const total = records.length;
    const uniqueQrs = new Set(records.map(r => (r.qrCode || '').trim()).filter(Boolean)).size;
    const okCount = records.filter(r => (r.result === 'OK' || r.status === 'Input Line') && !isPendingRepairRecord(r) && r.result !== 'Hủy (Scrap)').length;
    const pendingRecords = records
      .filter(isPendingRepairRecord)
      .slice()
      .sort((a, b) => (b.scanTime || b.timestamp || '').localeCompare(a.scanTime || a.timestamp || ''));
    const pendingCount = pendingRecords.length;
    const ngCount = records.filter(r => r.result === 'NG' || r.result === 'Hủy (Scrap)' || r.result === 'Hủy' || r.status === 'Hủy (Scrap)').length;
    const passRate = total > 0 ? Math.round((okCount / total) * 100) : 100;
    return { total, uniqueQrs, okCount, pendingCount, pendingRecords, ngCount, passRate };
  }

  function computeAnalyticsData(records) {
    const aggregateBy = (getKey) => {
      const map = {};
      records.forEach(r => {
        const key = getKey(r);
        if (!map[key]) {
          map[key] = { name: key, count: 0, qrSet: new Set(), pendingCount: 0 };
        }
        map[key].count += 1;
        const qr = (r.qrCode || '').trim().toLowerCase();
        if (qr) map[key].qrSet.add(qr);
        if (isPendingRepairRecord(r)) map[key].pendingCount += 1;
      });
      return Object.values(map)
        .map(item => ({
          name: item.name,
          count: item.count,
          uniqueQrs: item.qrSet.size,
          pendingCount: item.pendingCount
        }))
        .sort((a, b) => b.count - a.count || b.uniqueQrs - a.uniqueQrs || a.name.localeCompare(b.name));
    };

    const stageList = aggregateBy(r => (r.stage || 'Chưa gán').trim() || 'Chưa gán');
    const lineList = aggregateBy(r => (r.line || 'Chưa gán').trim() || 'Chưa gán');
    const modelList = aggregateBy(r => (r.model || 'Chưa chọn Model').trim() || 'Chưa chọn Model');
    const causeList = aggregateBy(r => {
      const rc = (r.rootCause || '').trim();
      return rc || 'Chưa xác định';
    });
    const defectList = aggregateBy(r => (r.defectDesc || 'Khác').trim() || 'Khác');

    const wcaCount = records.filter(r => (r.workcell || '').toUpperCase() === 'WCA').length;
    const wcbCount = records.filter(r => (r.workcell || '').toUpperCase() === 'WCB').length;

    const repairerMap = {};
    records.forEach(r => {
      const rep = r.repairer || 'Chưa ghi';
      repairerMap[rep] = (repairerMap[rep] || 0) + 1;
    });

    return {
      stageList,
      lineList,
      modelList,
      causeList,
      defectList,
      topDefects: defectList.slice(0, 5),
      wcaCount,
      wcbCount,
      repairerMap
    };
  }

  // Chuyển đổi giữa 2 chức năng (Chế độ Người nhập data vs Admin & Viewer)
  window.switchProductHistorySubView = function(viewName) {
    if (viewName !== 'input' && viewName !== 'summary') viewName = 'summary';
    window.ProductHistoryState.activeSubView = viewName;
    try {
      localStorage.setItem('AJAX_PRH_ACTIVE_SUBVIEW', viewName);
      if (typeof history !== 'undefined' && typeof history.replaceState === 'function') {
        history.replaceState(null, '', '#product-qr-history/' + viewName);
      }
    } catch (e) {}

    // Nếu chuyển sang chế độ khác, dừng camera đang chạy nếu có
    if (window.ProductHistoryState.isCameraScanning) {
      window.handleStopCameraScanner(true);
    }
    if (window.ProductHistoryState.summaryLookup && window.ProductHistoryState.summaryLookup.isScanning) {
      stopCameraStreamForTarget('summary');
    }

    window.renderProductHistoryView();
  };

  // ==========================================
  // RENDER MAIN CONTAINER
  // ==========================================
  window.renderProductHistoryView = function(containerId = 'productHistoryContainer') {
    const container = document.getElementById(containerId);
    if (!container) return;

    const s = window.ProductHistoryState;
    const activeVideo = document.getElementById('mobileCameraVideo');
    if (s && s.isCameraScanning && s.mediaStream && activeVideo && activeVideo.srcObject === s.mediaStream) {
      return;
    }
    const activeSummaryVideo = document.getElementById('summaryCameraVideo');
    if (s && s.summaryLookup && s.summaryLookup.isScanning && s.summaryLookup.mediaStream && activeSummaryVideo && activeSummaryVideo.srcObject === s.summaryLookup.mediaStream) {
      return;
    }

    if (Date.now() - _lastProductRepairPullAt > 5000 && !(s && s.isCameraScanning)) {
      loadProductRepairHistory(true);
    }
    const activeSubView = s.activeSubView || 'summary';
    const isAuthorized = canUserInputData();
    const currentUserRole = getCurrentUserRole();
    const currentUserInfo = getCurrentUserInfo();
    const currentUserName = currentUserInfo.fullName;
    const authIdentityKey = getCurrentUserIdentityKey();
    const activeVer = (window.AppStore && window.AppStore.appVersion) || 'V01';

    // Luôn đồng bộ người sửa chữa theo tài khoản KTV/Admin hiện tại mỗi khi đổi tài khoản hoặc khởi tạo form
    if (
      authIdentityKey !== s._lastAuthIdentityKey ||
      !s.mobileDraft.repairer ||
      (isAuthorized && s.mobileDraft.repairer === 'Khách (Chỉ xem)')
    ) {
      s.mobileDraft.repairer = currentUserName;
      s.mobileDraft.repairerUsername = currentUserInfo.username || '';
      s._lastAuthIdentityKey = authIdentityKey;
    }

    // Bảo toàn modal timeline đang mở nếu có sự kiện re-render đồng bộ ngầm và tránh trùng ID trên body
    const staleLifecycleModal = document.getElementById('qrLifecycleModal');
    const openLifecycleQr = (staleLifecycleModal && staleLifecycleModal.style && staleLifecycleModal.style.display === 'flex')
      ? (document.getElementById('lifecycleQrCodeText')?.textContent || '').trim()
      : '';
    if (staleLifecycleModal && staleLifecycleModal.parentNode === document.body) {
      staleLifecycleModal.remove();
    }
    const stalePickerModal = document.getElementById('pendingQrPickerModal');
    const wasPickerOpen = Boolean(stalePickerModal && stalePickerModal.style && stalePickerModal.style.display === 'flex');
    if (stalePickerModal && stalePickerModal.parentNode === document.body) {
      stalePickerModal.remove();
    }
    const staleDupModal = document.getElementById('qrDuplicateConfirmModal');
    if (staleDupModal && staleDupModal.parentNode === document.body) {
      staleDupModal.remove();
    }
    const staleLookupModal = document.getElementById('summaryQrLookupModal');
    const wasLookupOpen = Boolean((s.summaryLookup && s.summaryLookup.isOpen) || (staleLookupModal && staleLookupModal.style && staleLookupModal.style.display === 'flex'));
    if (staleLookupModal && staleLookupModal.parentNode === document.body) {
      staleLookupModal.remove();
    }

    container.innerHTML = `
      <style>
        @keyframes scanLaserAnim {
          0% { transform: translateY(-110px); opacity: 0.3; }
          50% { transform: translateY(0px); opacity: 1; }
          100% { transform: translateY(110px); opacity: 0.3; }
        }
        .prh-quick-chip {
          background: rgba(255, 255, 255, 0.06);
          color: #cbd5e1;
          border: 1px solid rgba(255, 255, 255, 0.12);
          border-radius: 6px;
          padding: 0.35rem 0.65rem;
          font-size: 0.8rem;
          font-weight: 600;
          cursor: pointer;
          transition: all 0.15s ease-in-out;
          display: inline-flex;
          align-items: center;
          gap: 0.3rem;
          user-select: none;
        }
        .prh-quick-chip:hover {
          background: rgba(56, 189, 248, 0.2);
          border-color: #38bdf8;
          color: #fff;
          transform: translateY(-1px);
        }
        .prh-quick-chip.active {
          background: #0284c7;
          border-color: #38bdf8;
          color: #fff;
          font-weight: 800;
          box-shadow: 0 0 10px rgba(56, 189, 248, 0.4);
        }
        .prh-quick-chip-danger.active {
          background: #dc2626 !important;
          border-color: #f87171 !important;
          color: #fff !important;
        }
        .prh-quick-chip-warning.active {
          background: #d97706 !important;
          border-color: #fbbf24 !important;
          color: #fff !important;
        }
        .prh-quick-chip-success.active {
          background: #059669 !important;
          border-color: #34d399 !important;
          color: #fff !important;
        }
      </style>

      <div class="product-history-module" style="padding: 0.75rem 1rem; display: flex; flex-direction: column; gap: 0.85rem; color: #f1f5f9; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;">

        <!-- BỘ CHUYỂN ĐỔI 2 CHỨC NĂNG RIÊNG BIỆT (SUB-TABS SWITCHER) -->
        <div class="ph-subview-switcher" style="display: flex; gap: 0.5rem; background: #0f172a; padding: 0.4rem; border-radius: 10px; border: 1.5px solid rgba(255,255,255,0.12); box-shadow: 0 6px 16px rgba(0,0,0,0.4); flex-wrap: wrap;">
          
          <!-- 1. CHỨC NĂNG DÀNH CHO NGƯỜI NHẬP DATA (TỐI ƯU MOBILE) -->
          <button
            type="button"
            class="ph-subview-btn"
            onclick="window.switchProductHistorySubView('input')"
            style="flex: 1; min-width: 260px; padding: 0.75rem 1rem; border-radius: 8px; font-weight: 800; cursor: pointer; display: flex; align-items: center; gap: 0.65rem; transition: all 0.2s; border: ${activeSubView === 'input' ? '1.5px solid #38bdf8' : '1px solid transparent'}; background: ${activeSubView === 'input' ? 'linear-gradient(135deg, #0369a1, #0284c7)' : 'transparent'}; color: ${activeSubView === 'input' ? '#fff' : '#94a3b8'}; box-shadow: ${activeSubView === 'input' ? '0 4px 14px rgba(2, 132, 199, 0.4)' : 'none'};"
          >
            <span class="ph-subview-ico" style="font-size: 1.45rem; line-height: 1;">📱</span>
            <div style="text-align: left;">
              <div class="ph-subview-title" style="font-size: 0.95rem; font-weight: 900; letter-spacing: 0.3px;">1. NGƯỜI NHẬP DATA (ĐIỆN THOẠI)</div>
              <div class="ph-subview-desc" style="font-size: 0.72rem; font-weight: 500; opacity: 0.9; margin-top: 0.1rem;">Chỉ để phần Quét QR &amp; Nhập lỗi nhanh • Không hiện bảng rườm rà</div>
            </div>
            ${activeSubView === 'input' ? '<span class="ph-subview-active-pill" style="margin-left: auto; background: #fff; color: #0284c7; font-size: 0.7rem; font-weight: 900; padding: 0.15rem 0.5rem; border-radius: 20px;">ĐANG CHỌN</span>' : ''}
          </button>

          <!-- 2. CHỨC NĂNG DÀNH CHO ADMIN & VIEWER (TỔNG HỢP & BÁO CÁO) -->
          <button
            type="button"
            class="ph-subview-btn"
            onclick="window.switchProductHistorySubView('summary')"
            style="flex: 1; min-width: 260px; padding: 0.75rem 1rem; border-radius: 8px; font-weight: 800; cursor: pointer; display: flex; align-items: center; gap: 0.65rem; transition: all 0.2s; border: ${activeSubView === 'summary' ? '1.5px solid #a78bfa' : '1px solid transparent'}; background: ${activeSubView === 'summary' ? 'linear-gradient(135deg, #6d28d9, #7c3aed)' : 'transparent'}; color: ${activeSubView === 'summary' ? '#fff' : '#94a3b8'}; box-shadow: ${activeSubView === 'summary' ? '0 4px 14px rgba(124, 58, 237, 0.4)' : 'none'};"
          >
            <span class="ph-subview-ico" style="font-size: 1.45rem; line-height: 1;">📊</span>
            <div style="text-align: left;">
              <div class="ph-subview-title" style="font-size: 0.95rem; font-weight: 900; letter-spacing: 0.3px;">2. ADMIN &amp; VIEWER (TỔNG HỢP DATA)</div>
              <div class="ph-subview-desc" style="font-size: 0.72rem; font-weight: 500; opacity: 0.9; margin-top: 0.1rem;">Chỉ show data tổng hợp: KPIs, Biểu đồ Pareto, Bảng chi tiết &amp; Export Sheet</div>
            </div>
            ${activeSubView === 'summary' ? '<span class="ph-subview-active-pill" style="margin-left: auto; background: #fff; color: #7c3aed; font-size: 0.7rem; font-weight: 900; padding: 0.15rem 0.5rem; border-radius: 20px;">ĐANG CHỌN</span>' : ''}
          </button>
        </div>

        <!-- HIỂN THỊ NỘI DUNG TƯƠNG ỨNG VỚI 1 TRONG 2 CHỨC NĂNG -->
        ${activeSubView === 'input' ? renderDataInputView(s, isAuthorized, currentUserName, currentUserRole) : renderAggregatedSummaryView(s, activeVer, isAuthorized, currentUserName, currentUserRole)}

      </div>

      <!-- MODAL XEM DÒNG THỜI GIAN VÒNG ĐỜI (TIMELINE LIFECYCLE) + MÃ QR TRA CỨU -->
      <div id="qrLifecycleModal" class="modal-backdrop" style="display: none; position: fixed; inset: 0; background: rgba(0,0,0,0.85); z-index: 10000; align-items: center; justify-content: center; padding: 0.75rem;">
        <div class="modal-card" style="background: #1e293b; border: 1.5px solid rgba(56, 189, 248, 0.5); border-radius: 12px; width: 100%; max-width: 680px; max-height: 88vh; overflow-y: auto; box-shadow: 0 15px 35px rgba(0,0,0,0.6); padding: 1.25rem;">
          <div style="display: flex; align-items: center; justify-content: space-between; border-bottom: 1px solid rgba(255,255,255,0.1); padding-bottom: 0.75rem; margin-bottom: 1rem;">
            <div style="font-weight: 800; font-size: 1rem; color: #38bdf8; display: flex; align-items: center; gap: 0.4rem; flex-wrap: wrap;">
              <span>🕒 DÒNG THỜI GIAN SỬA CHỮA:</span>
              <span id="lifecycleQrCodeText" class="font-mono" style="color: #f8fafc; background: #0f172a; padding: 0.15rem 0.5rem; border-radius: 4px; border: 1px solid rgba(56, 189, 248, 0.3);"></span>
            </div>
            <button type="button" onclick="window.handleCloseQrLifecycleModal()" style="background: none; border: none; font-size: 1.25rem; color: #94a3b8; cursor: pointer; padding: 0.2rem 0.5rem;">✕</button>
          </div>
          <div id="lifecycleContent"></div>
          <div style="margin-top: 1rem; text-align: right;">
            <button type="button" class="btn btn-secondary" onclick="window.handleCloseQrLifecycleModal()" style="padding: 0.45rem 1rem; border-radius: 6px; background: rgba(255,255,255,0.1); color: #fff; border: 1px solid rgba(255,255,255,0.2); cursor: pointer;">Đóng</button>
          </div>
        </div>
      </div>

      <!-- MODAL CHỌN NHANH SẢN PHẨM ĐANG SỬA / CHỜ LINH KIỆN -->
      <div id="pendingQrPickerModal" class="modal-backdrop" style="display: none; position: fixed; inset: 0; background: rgba(0,0,0,0.85); z-index: 10000; align-items: center; justify-content: center; padding: 0.75rem;">
        <div class="modal-card" style="background: #1e293b; border: 1.5px solid rgba(251, 191, 36, 0.55); border-radius: 12px; width: 100%; max-width: 640px; max-height: 85vh; overflow-y: auto; box-shadow: 0 15px 35px rgba(0,0,0,0.6); padding: 1.25rem;">
          <div style="display: flex; align-items: center; justify-content: space-between; border-bottom: 1px solid rgba(255,255,255,0.1); padding-bottom: 0.75rem; margin-bottom: 0.85rem;">
            <div style="font-weight: 800; font-size: 1rem; color: #fbbf24; display: flex; align-items: center; gap: 0.4rem;">
              <span>⏳ DANH SÁCH MÃ QR ĐANG SỬA / CHỜ LINH KIỆN</span>
            </div>
            <button type="button" onclick="window.handleClosePendingQrPickerModal()" style="background: none; border: none; font-size: 1.25rem; color: #94a3b8; cursor: pointer; padding: 0.2rem 0.5rem;">✕</button>
          </div>
          <div id="pendingQrPickerContent"></div>
        </div>
      </div>

      <!-- MODAL CẢNH BÁO TRÙNG LẶP QR & XÁC NHẬN LỖI PHÁT SINH LẠI -->
      <div id="qrDuplicateConfirmModal" class="modal-backdrop" style="display: none; position: fixed; inset: 0; background: rgba(0,0,0,0.86); z-index: 10002; align-items: center; justify-content: center; padding: 0.75rem;">
        <div class="modal-card" style="background: #1e293b; border: 2px solid #f59e0b; border-radius: 12px; width: 100%; max-width: 540px; max-height: 90vh; overflow-y: auto; box-shadow: 0 18px 40px rgba(0,0,0,0.7); padding: 1.2rem;">
          <div style="display: flex; align-items: center; justify-content: space-between; border-bottom: 1px solid rgba(255,255,255,0.12); padding-bottom: 0.65rem; margin-bottom: 0.85rem;">
            <div style="font-weight: 900; font-size: 1rem; color: #fbbf24; display: flex; align-items: center; gap: 0.45rem;">
              <span style="font-size: 1.25rem;">⚠️</span>
              <span>CẢNH BÁO MÃ QR ĐÃ ĐƯỢC INPUT TRƯỚC ĐÓ</span>
            </div>
            <button type="button" onclick="window.handleCancelDuplicateRecurringQr()" style="background: none; border: none; font-size: 1.25rem; color: #94a3b8; cursor: pointer; padding: 0.2rem 0.5rem;">✕</button>
          </div>
          <div id="qrDuplicateConfirmContent"></div>
        </div>
      </div>

      <!-- MODAL QUÉT QR TRA CỨU LỊCH SỬ TRONG TAB TỔNG HỢP DATA -->
      <div id="summaryQrLookupModal" class="modal-backdrop" style="display: none; position: fixed; inset: 0; background: rgba(0,0,0,0.86); z-index: 10000; align-items: center; justify-content: center; padding: 0.75rem;">
        <div class="modal-card" style="background: #1e293b; border: 1.5px solid rgba(56, 189, 248, 0.55); border-radius: 12px; width: 100%; max-width: 680px; max-height: 90vh; overflow-y: auto; box-shadow: 0 18px 40px rgba(0,0,0,0.7); padding: 1.15rem;">
          <div style="display: flex; align-items: center; justify-content: space-between; border-bottom: 1px solid rgba(255,255,255,0.1); padding-bottom: 0.7rem; margin-bottom: 0.85rem;">
            <div style="font-weight: 900; font-size: 1rem; color: #38bdf8; display: flex; align-items: center; gap: 0.45rem;">
              <span>📷</span>
              <span>SCAN QR TRA CỨU LỊCH SỬ ĐÃ INPUT TRONG TAB TỔNG HỢP</span>
            </div>
            <button type="button" onclick="window.handleCloseSummaryQrLookupModal()" style="background: none; border: none; font-size: 1.25rem; color: #94a3b8; cursor: pointer; padding: 0.2rem 0.5rem;">✕</button>
          </div>
          <div id="summaryQrLookupContent"></div>
        </div>
      </div>

      <!-- MODAL CẢNH BÁO YÊU CẦU ĐĂNG NHẬP CHO VIEWER -->
      <div id="authRequireModal" class="modal-backdrop" style="display: none; position: fixed; inset: 0; background: rgba(0,0,0,0.85); z-index: 10001; align-items: center; justify-content: center; padding: 1rem;">
        <div style="background: #1e293b; border: 2px solid #fbbf24; border-radius: 12px; width: 100%; max-width: 440px; padding: 1.5rem; text-align: center; box-shadow: 0 15px 35px rgba(0,0,0,0.6);">
          <div style="font-size: 2.5rem; margin-bottom: 0.5rem;">🔒</div>
          <div style="font-weight: 800; font-size: 1.15rem; color: #f8fafc; margin-bottom: 0.5rem;">Yêu Cầu Tài Khoản Kỹ Thuật Viên</div>
          <div style="font-size: 0.85rem; color: #cbd5e1; line-height: 1.5; margin-bottom: 1.25rem;">
            Chức năng nhập dữ liệu sửa chữa chỉ dành cho <strong>Kỹ Thuật Viên (Editor)</strong> hoặc <strong>Admin</strong> được phân quyền. Bạn đang ở tài khoản Khách (Viewer).
          </div>
          <div style="display: flex; gap: 0.5rem; justify-content: center; flex-wrap: wrap;">
            <button type="button" class="btn btn-secondary" onclick="document.getElementById('authRequireModal').style.display='none'" style="padding: 0.5rem 0.85rem; background: rgba(255,255,255,0.1); color: #cbd5e1; border: 1px solid rgba(255,255,255,0.2); border-radius: 6px; cursor: pointer;">Đóng</button>
            <button type="button" class="btn btn-secondary" onclick="document.getElementById('authRequireModal').style.display='none'; window.handleOpenAccessRequestModal();" style="padding: 0.5rem 0.95rem; background: rgba(56, 189, 248, 0.15); color: #38bdf8; border: 1px solid rgba(56, 189, 248, 0.45); border-radius: 6px; cursor: pointer; font-weight: 800;">📝 Xin Cấp Quyền</button>
            <button type="button" class="btn btn-primary" onclick="window.handleOpenLoginFromDefect()" style="padding: 0.5rem 1.15rem; background: #f59e0b; color: #000; font-weight: 800; border: none; border-radius: 6px; cursor: pointer;">🔑 Đăng Nhập KTV</button>
          </div>
        </div>
      </div>
    `;

    // Khởi tạo các event sau khi HTML mount
    setupMobileInputEvents();

    // Khôi phục modal tra cứu QR nếu người dùng đang mở trước khi đồng bộ nền
    if (s.duplicateQrConfirm && typeof window.renderDuplicateQrConfirmModal === 'function') {
      window.renderDuplicateQrConfirmModal();
    } else if (wasLookupOpen && typeof window.handleOpenSummaryQrLookupModal === 'function') {
      window.handleOpenSummaryQrLookupModal(false);
    } else if (openLifecycleQr && typeof window.handleOpenQrLifecycleModal === 'function') {
      window.handleOpenQrLifecycleModal(encodeURIComponent(openLifecycleQr));
    } else if (wasPickerOpen && typeof window.handleClickPendingKpiCard === 'function') {
      window.handleClickPendingKpiCard();
    }
  };

  // =========================================================================
  // CHỨC NĂNG 1: DÀNH CHO NGƯỜI NHẬP DATA (CHỈ HIỂN THỊ PHẦN NHẬP DATA MOBILE)
  // =========================================================================
  function renderDataInputView(s, isAuthorized, currentUserName, currentUserRole) {
    const draft = s.mobileDraft;
    const currentUserInfo = getCurrentUserInfo();
    const currentStage = draft.stage || 'ASSEMBLY';
    const stageModelOptions = getAvailable1CModelOptions(currentStage);
    const currentStageLines = currentStage === 'HARD TEST' 
      ? HARD_TEST_LINES 
      : (currentStage === 'ASSEMBLY' ? ASSEMBLY_LINES : LINE_OPTIONS);

    // Danh sách các sản phẩm đang chờ sửa chữa (In-Progress Repairs) + bộ lọc theo Line
    const pendingRepairs = s.records.filter(r =>
      r.result === 'Đang sửa' || r.result === 'Chờ linh kiện' || r.status === 'Đang sửa'
    );
    const pendingLineCounts = {};
    pendingRepairs.forEach(r => {
      const ln = (r.line || 'Chưa rõ Line').trim() || 'Chưa rõ Line';
      pendingLineCounts[ln] = (pendingLineCounts[ln] || 0) + 1;
    });
    const pendingLinesAvailable = Object.keys(pendingLineCounts).sort((a, b) => a.localeCompare(b));
    if (s.pendingLineFilter && s.pendingLineFilter !== 'ALL' && !pendingLineCounts[s.pendingLineFilter]) {
      s.pendingLineFilter = 'ALL';
    }
    const activePendingLine = s.pendingLineFilter || 'ALL';
    const filteredPendingRepairs = activePendingLine === 'ALL'
      ? pendingRepairs
      : pendingRepairs.filter(r => ((r.line || 'Chưa rõ Line').trim() || 'Chưa rõ Line') === activePendingLine);

    const batchItems = Array.isArray(draft.batchQrItems) ? draft.batchQrItems : [];
    const isBatchMode = !!draft.batchMode;

    // Kiểm tra lịch sử QR đã từng sửa / phát sinh lại chưa
    let qrHistoryBadge = '';
    if (draft.qrCode && draft.qrCode.trim()) {
      const priorCompleted = findPriorCompletedRecordsForQr(draft.qrCode, draft.recordId || '');
      const existingMatches = s.records
        .filter(r => (r.qrCode || '').trim().toLowerCase() === draft.qrCode.trim().toLowerCase())
        .sort((a, b) => (b.timestamp || '').localeCompare(a.timestamp || ''));
      if (existingMatches.length > 0) {
        const last = existingMatches[0];
        const isConfirmedRecurring = isQrRecurringConfirmed(draft, draft.qrCode);
        const needsDupConfirm = !draft.recordId && priorCompleted.length > 0 && !isConfirmedRecurring;
        const badgeBorder = needsDupConfirm ? 'rgba(245, 158, 11, 0.75)' : (isConfirmedRecurring ? 'rgba(16, 185, 129, 0.65)' : 'rgba(56, 189, 248, 0.5)');
        const badgeBg = needsDupConfirm ? 'rgba(245, 158, 11, 0.14)' : (isConfirmedRecurring ? 'rgba(16, 185, 129, 0.12)' : 'rgba(56, 189, 248, 0.12)');
        const titleColor = needsDupConfirm ? '#fbbf24' : (isConfirmedRecurring ? '#34d399' : '#38bdf8');
        const titleText = needsDupConfirm
          ? `⚠️ CẢNH BÁO TRÙNG LẶP: MÃ QR ĐÃ ĐƯỢC INPUT ${priorCompleted.length} LẦN!`
          : (isConfirmedRecurring
            ? `✅ ĐÃ XÁC NHẬN "Lỗi phát sinh lại" (${existingMatches.length} lần trước ➔ Ghi chú: Lỗi phát sinh lại)`
            : `🔍 MÃ QR ĐÃ TỪNG SỬA CHỮA: ${existingMatches.length} LẦN`);
        qrHistoryBadge = `
          <div style="background: ${badgeBg}; border: 1.5px solid ${badgeBorder}; border-radius: 8px; padding: 0.65rem 0.85rem; display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 0.5rem; margin-top: 0.4rem;">
            <div>
              <div style="font-weight: 800; color: ${titleColor}; font-size: 0.825rem;">${titleText}</div>
              <div style="font-size: 0.75rem; color: #cbd5e1; margin-top: 0.15rem;">
                Model: <strong>${last.model || '--'}</strong> • Gần nhất: <span style="color: #34d399; font-weight: 700;">${last.status || 'Input Line'}</span> (${last.timestamp || last.date})
              </div>
            </div>
            <div style="display: flex; gap: 0.4rem; flex-wrap: wrap;">
              ${needsDupConfirm ? `
                <button type="button" onclick="window.handlePromptDuplicateQrConfirm('${encodeURIComponent(draft.qrCode)}', 'single')" style="background: #f59e0b; color: #0f172a; border: none; font-weight: 900; font-size: 0.75rem; padding: 0.32rem 0.7rem; border-radius: 6px; cursor: pointer;">
                  ⚠️ Xác nhận "Lỗi phát sinh lại"
                </button>
              ` : ''}
              <button type="button" onclick="window.handleOpenQrLifecycleModal('${encodeURIComponent(draft.qrCode)}')" style="background: rgba(56, 189, 248, 0.25); color: #38bdf8; border: 1px solid rgba(56, 189, 248, 0.6); font-weight: 700; font-size: 0.75rem; padding: 0.3rem 0.65rem; border-radius: 6px; cursor: pointer;">
                👁️ Xem Lịch Sử Cũ
              </button>
            </div>
          </div>
        `;
      }
    }

    // Danh sách các sản phẩm vừa nhập hôm nay của KTV (để đối chiếu nhanh)
    const todayStr = getTodayDateString();
    const myRecentToday = s.records.filter(r => (r.date === todayStr || (r.timestamp && r.timestamp.startsWith(todayStr)))).slice(0, 4);

    return `
      <div style="display: flex; flex-direction: column; gap: 0.85rem; max-width: 760px; margin: 0 auto; width: 100%;">
        
        <!-- HEADER NHẬP DATA TỐI GIẢN -->
        <div style="background: var(--bg-surface, #1e293b); padding: 0.75rem 1rem; border-radius: 8px; border: 1px solid rgba(56, 189, 248, 0.3); display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 0.5rem;">
          <div>
            <div style="font-weight: 900; font-size: 1rem; color: #38bdf8; display: flex; align-items: center; gap: 0.4rem;">
              <span>📱 NHẬP DỮ LIỆU SỬA CHỮA (MOBILE)</span>
            </div>
            <div style="font-size: 0.75rem; color: #94a3b8; margin-top: 0.15rem;">
              Quét mã QR sản phẩm -> Bấm chọn nhanh 1 chạm -> Lưu và quét tiếp sản phẩm khác
            </div>
          </div>
          <div>
            ${isAuthorized ? `
              <span class="badge" style="background: rgba(16, 185, 129, 0.2); color: #34d399; border: 1px solid rgba(16, 185, 129, 0.4); font-size: 0.75rem; padding: 0.2rem 0.6rem; border-radius: 6px; font-weight: 700;">
                👤 ${currentUserName}${currentUserInfo.username ? ` (@${currentUserInfo.username})` : ''}
              </span>
            ` : `
              <div style="display: flex; gap: 0.4rem;">
                <button type="button" onclick="window.handleOpenLoginFromDefect()" style="background: rgba(245, 158, 11, 0.2); color: #fbbf24; border: 1px solid rgba(245, 158, 11, 0.5); font-size: 0.75rem; padding: 0.25rem 0.65rem; border-radius: 6px; font-weight: 800; cursor: pointer;">
                  🔑 Đăng nhập KTV
                </button>
                <button type="button" onclick="window.handleOpenAccessRequestModal()" style="background: rgba(56, 189, 248, 0.15); color: #38bdf8; border: 1px solid rgba(56, 189, 248, 0.45); font-size: 0.75rem; padding: 0.25rem 0.65rem; border-radius: 6px; font-weight: 800; cursor: pointer;">
                  📝 Xin Cấp Quyền
                </button>
              </div>
            `}
          </div>
        </div>

        ${!isAuthorized ? `
          <div style="background: rgba(245, 158, 11, 0.12); border: 1.5px solid rgba(245, 158, 11, 0.45); border-radius: 8px; padding: 0.75rem 1rem; display: flex; align-items: center; justify-content: space-between; gap: 0.75rem; flex-wrap: wrap;">
            <div style="display: flex; align-items: center; gap: 0.5rem; font-size: 0.825rem; color: #fbbf24;">
              <span style="font-size: 1.15rem;">👁️</span>
              <div>
                <strong>Chế độ Xem (Viewer):</strong> Bạn chỉ có quyền tra cứu số liệu. Để quét mã QR hoặc lưu dữ liệu sửa chữa, vui lòng đăng nhập tài khoản KTV hoặc Xin cấp quyền.
              </div>
            </div>
            <div style="display: flex; gap: 0.4rem;">
              <button type="button" onclick="window.handleOpenLoginFromDefect()" style="background: #f59e0b; color: #000; font-weight: 800; font-size: 0.75rem; padding: 0.35rem 0.75rem; border: none; border-radius: 5px; cursor: pointer;">🔑 Đăng Nhập KTV</button>
            </div>
          </div>
        ` : ''}

        <!-- KHU VỰC QUÉT QR CODE (HỖ TRỢ QUÉT 1 MÃ LẺ HOẶC QUÉT LOẠT NHIỀU MÃ QR CÙNG 1 LỖI) -->
        <div style="background: #0f172a; border: 2px solid ${s.isCameraScanning ? '#38bdf8' : (isBatchMode ? 'rgba(16, 185, 129, 0.55)' : 'rgba(56, 189, 248, 0.4)')}; border-radius: 12px; padding: 0.9rem; box-shadow: 0 6px 20px rgba(0,0,0,0.5);">

          <!-- CHỌN CHẾ ĐỘ QUÉT: 1 MÃ LẺ vs QUÉT LOẠT NHIỀU QR -->
          <div style="display: flex; gap: 0.45rem; margin-bottom: 0.75rem; flex-wrap: wrap;">
            <button
              type="button"
              onclick="window.handleToggleBatchQrMode(false)"
              class="prh-quick-chip ${!isBatchMode ? 'active' : ''}"
              style="flex: 1; min-width: 145px; justify-content: center; padding: 0.5rem 0.75rem; font-size: 0.8rem; font-weight: 800; ${!isBatchMode ? 'background: rgba(56, 189, 248, 0.22); border-color: #38bdf8; color: #38bdf8;' : ''}"
            >
              📷 Quét 1 Mã QR Lẻ
            </button>
            <button
              type="button"
              onclick="window.handleToggleBatchQrMode(true)"
              class="prh-quick-chip ${isBatchMode ? 'active prh-quick-chip-success' : ''}"
              style="flex: 1; min-width: 185px; justify-content: center; padding: 0.5rem 0.75rem; font-size: 0.8rem; font-weight: 800; ${isBatchMode ? 'background: rgba(16, 185, 129, 0.22); border-color: #34d399; color: #34d399;' : ''}"
            >
              📦 Quét Loạt Nhiều QR (${batchItems.length} mã)
            </button>
          </div>
          
          ${s.isCameraScanning ? `
            <!-- KHUNG CAMERA HOẠT ĐỘNG TRỰC TIẾP TRÊN MOBILE -->
            <div style="text-align: center;">
              <div style="font-size: 0.85rem; font-weight: 800; color: ${isBatchMode ? '#34d399' : '#38bdf8'}; margin-bottom: 0.4rem; display: flex; align-items: center; justify-content: center; gap: 0.4rem;">
                <span class="pulse-dot" style="display: inline-block; width: 8px; height: 8px; border-radius: 50%; background: #ef4444;"></span>
                <span>${isBatchMode ? 'ĐANG QUÉT LOẠT LIÊN TỤC NHIỀU MÃ QR...' : 'ĐANG BẬT CAMERA QUÉT MÃ QR...'}</span>
              </div>
              <div id="mobileCameraStatusText" style="font-size: 0.72rem; font-weight: 700; color: #94a3b8; margin-bottom: 0.5rem;">
                📷 Đang khởi động camera...
              </div>

              <div style="position: relative; width: 100%; max-width: 420px; height: 280px; margin: 0 auto; background: #000; border-radius: 10px; overflow: hidden; border: 2px solid ${isBatchMode ? '#34d399' : '#38bdf8'};">
                <video id="mobileCameraVideo" autoplay playsinline webkit-playsinline muted style="width: 100%; height: 100%; object-fit: cover; display: block; transform: scale(${s.cameraZoom === 2 ? 1.85 : 1}); transition: transform 0.2s ease;"></video>

                <!-- Nút chạm phát thủ công nếu iOS Safari chặn autoplay -->
                <button
                  type="button"
                  id="mobileCameraTapPlayBtn"
                  onclick="window.handleRetryCameraPlay()"
                  style="display: none; position: absolute; inset: 0; width: 100%; height: 100%; background: rgba(0, 0, 0, 0.72); color: #fff; border: none; cursor: pointer; flex-direction: column; align-items: center; justify-content: center; gap: 0.4rem; z-index: 5;"
                >
                  <span style="font-size: 2rem;">▶️</span>
                  <span style="font-weight: 800; font-size: 0.9rem; color: #38bdf8;">Chạm để hiển thị Camera trên iPhone</span>
                </button>
                
                <!-- Laser scan animation -->
                <div style="position: absolute; inset: 15px; border: 2px dashed rgba(56, 189, 248, 0.85); border-radius: 10px; pointer-events: none; display: flex; flex-direction: column; justify-content: center; align-items: center; z-index: 3;">
                  <div style="width: 100%; height: 2px; background: linear-gradient(90deg, transparent, #34d399, transparent); box-shadow: 0 0 12px #34d399; animation: scanLaserAnim 1.8s infinite ease-in-out;"></div>
                  <div style="margin-top: auto; margin-bottom: 8px; font-size: 0.72rem; font-weight: 700; color: #34d399; background: rgba(0,0,0,0.65); padding: 0.15rem 0.5rem; border-radius: 4px;">
                    ${isBatchMode ? 'Quét lần lượt từng mã QR -> Camera tự cộng dồn vào danh sách' : 'Hướng camera iPhone / Android về mã QR / DataMatrix trên sản phẩm'}
                  </div>
                </div>
              </div>

              <!-- BANNER TRỰC TIẾP KHI ĐANG QUÉT LOẠT NHIỀU QR BẰNG CAMERA -->
              <div id="mobileBatchQrLiveBanner" style="${isBatchMode ? '' : 'display: none;'} margin: 0.65rem auto 0; max-width: 420px; background: rgba(16, 185, 129, 0.1); border: 1.5px solid rgba(16, 185, 129, 0.45); border-radius: 8px; padding: 0.55rem 0.7rem; text-align: left;">
                <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 0.35rem;">
                  <span style="font-size: 0.76rem; font-weight: 800; color: #34d399;">📦 Đã quét vào loạt: <strong id="mobileBatchLiveCount">${batchItems.length}</strong> mã QR</span>
                  <button type="button" onclick="window.handleStopCameraScanner()" style="background: #10b981; color: #000; border: none; border-radius: 5px; padding: 0.25rem 0.6rem; font-size: 0.72rem; font-weight: 900; cursor: pointer;">✅ Xong Quét (${batchItems.length})</button>
                </div>
                <div id="mobileBatchLiveChips" style="display: flex; flex-wrap: wrap; gap: 0.3rem; max-height: 90px; overflow-y: auto;">
                  ${batchItems.length === 0 ? '<span style="font-size: 0.72rem; color: #94a3b8; font-style: italic;">Đang chờ quét mã QR đầu tiên...</span>' : batchItems.map(it => `
                    <span style="font-family: monospace; font-size: 0.72rem; font-weight: 700; background: #0b1329; color: #38bdf8; border: 1px solid rgba(56, 189, 248, 0.45); padding: 0.15rem 0.45rem; border-radius: 4px;">
                      ${it.qrCode} <span style="color: #94a3b8; font-size: 0.65rem;">(${(it.scanTime || '').split(' ')[1] || ''})</span>
                    </span>
                  `).join('')}
                </div>
              </div>

              <div style="margin-top: 0.75rem; display: flex; justify-content: center; flex-wrap: wrap; gap: 0.5rem;">
                <button type="button" class="btn" onclick="window.handleToggleCameraZoom()" style="padding: 0.45rem 0.85rem; background: rgba(56, 189, 248, 0.2); color: #38bdf8; border: 1px solid rgba(56, 189, 248, 0.45); border-radius: 6px; font-weight: 700; cursor: pointer; font-size: 0.8rem;">
                  🔍 Zoom ${s.cameraZoom === 2 ? '1x' : '2x'}
                </button>
                <button type="button" class="btn" onclick="window.handleSwitchCameraDevice()" style="padding: 0.45rem 0.85rem; background: rgba(168, 85, 247, 0.2); color: #c084fc; border: 1px solid rgba(168, 85, 247, 0.45); border-radius: 6px; font-weight: 700; cursor: pointer; font-size: 0.8rem;">
                  🔄 Đổi Camera
                </button>
                <button type="button" class="btn" onclick="window.handleStopCameraScanner()" style="padding: 0.45rem 1.05rem; background: rgba(239, 68, 68, 0.25); color: #f87171; border: 1px solid rgba(239, 68, 68, 0.5); border-radius: 6px; font-weight: 700; cursor: pointer; font-size: 0.8rem;">
                  ✕ Đóng Camera
                </button>
              </div>
            </div>
          ` : `
            <!-- KHUNG KÍCH HOẠT CAMERA, BARCODE READER & Ô NHẬP QR CODE -->
            <div style="display: flex; flex-direction: column; gap: 0.65rem;">
              <div style="display: flex; flex-wrap: wrap; gap: 0.5rem;">
                <button
                  type="button"
                  class="btn"
                  onclick="window.handleStartCameraForMobileInput()"
                  style="flex: 1 1 240px; padding: 0.75rem 1rem; border-radius: 8px; background: ${isBatchMode ? 'linear-gradient(135deg, #059669, #0284c7)' : '#0284c7'}; color: #fff; font-weight: 900; font-size: 0.92rem; border: none; cursor: pointer; display: flex; align-items: center; justify-content: center; gap: 0.5rem; box-shadow: 0 4px 12px rgba(2, 132, 199, 0.4);"
                >
                  <span style="font-size: 1.2rem;">${isBatchMode ? '📦' : '📷'}</span>
                  <span>${isBatchMode ? 'BẬT CAMERA QUÉT LOẠT NHIỀU MÃ QR' : 'BẬT CAMERA QUÉT MÃ QR CODE'}</span>
                </button>
                <button
                  type="button"
                  id="phBarcodeReaderToggleBtn"
                  class="btn"
                  onclick="window.handleTogglePhBarcodeReader()"
                  style="flex: 1 1 220px; padding: 0.75rem 1rem; border-radius: 8px; ${s.isBarcodeReaderActive ? 'background: linear-gradient(135deg, #10b981, #0d9488); color: #022c22; border: 1.5px solid #5eead4; box-shadow: 0 4px 14px rgba(16, 185, 129, 0.45);' : 'background: linear-gradient(135deg, rgba(14, 165, 233, 0.2), rgba(16, 185, 129, 0.2)); color: #5eead4; border: 1.5px solid rgba(45, 212, 191, 0.55);'} font-weight: 900; font-size: 0.9rem; cursor: pointer; display: flex; align-items: center; justify-content: center; gap: 0.45rem;"
                  title="Kích hoạt chế độ nhận mã QR/Barcode từ thiết bị súng quét USB / Bluetooth (HID Keyboard Wedge)"
                >
                  <span style="font-size: 1.15rem;">🔫</span>
                  <span>${s.isBarcodeReaderActive ? 'BARCODE READER: ĐANG BẬT' : 'QUÉT BẰNG BARCODE READER'}</span>
                </button>
              </div>

              ${s.isBarcodeReaderActive ? `
                <!-- KHUNG NHẬN MÃ TỪ SÚNG QUÉT BARCODE / 2D QR READER (USB / BLUETOOTH) -->
                <div id="phBarcodeReaderPanel" onclick="if(event.target.tagName !== 'BUTTON' && event.target.tagName !== 'INPUT') { var el = document.getElementById('phBarcodeReaderInput'); if(el) el.focus(); }" style="background: linear-gradient(135deg, rgba(6, 78, 59, 0.35), rgba(15, 23, 42, 0.96)); border: 1.5px solid #2dd4bf; border-radius: 10px; padding: 0.75rem 0.85rem; box-shadow: 0 6px 20px rgba(16, 185, 129, 0.18);">
                  <div style="display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 0.4rem; margin-bottom: 0.5rem;">
                    <div style="display: flex; align-items: center; gap: 0.45rem; flex-wrap: wrap;">
                      <span class="pulse-dot" style="display: inline-block; width: 9px; height: 9px; border-radius: 50%; background: #34d399; box-shadow: 0 0 8px #34d399;"></span>
                      <span style="font-size: 0.8rem; font-weight: 900; color: #5eead4;">
                        🔫 BARCODE READER SẴN SÀNG (${isBatchMode ? 'QUÉT LOẠT LIÊN TỤC' : 'QUÉT 1 MÃ LẺ'})
                      </span>
                      <span id="phBarcodeReaderFocusBadge" style="font-size: 0.69rem; font-weight: 800; padding: 0.12rem 0.45rem; border-radius: 999px; background: rgba(16, 185, 129, 0.25); color: #6ee7b7; border: 1px solid rgba(52, 211, 153, 0.5);">
                        🟢 Chống gõ dấu VN • Sẵn sàng
                      </span>
                      <span style="font-size: 0.7rem; font-weight: 800; padding: 0.12rem 0.45rem; border-radius: 999px; background: rgba(56, 189, 248, 0.18); color: #7dd3fc; border: 1px solid rgba(56, 189, 248, 0.4);">
                        Đã bắn: ${s.barcodeReaderCount || 0} mã
                      </span>
                    </div>
                    <button
                      type="button"
                      onclick="window.handleTogglePhBarcodeReader(false)"
                      style="background: rgba(239, 68, 68, 0.2); color: #fca5a5; border: 1px solid rgba(239, 68, 68, 0.45); border-radius: 6px; padding: 0.22rem 0.55rem; font-size: 0.72rem; font-weight: 800; cursor: pointer;"
                    >
                      ✕ Tắt Barcode Reader
                    </button>
                  </div>
                  <div style="display: flex; gap: 0.45rem; margin-bottom: 0.42rem;">
                    <input
                      type="text"
                      id="phBarcodeReaderInput"
                      class="font-mono"
                      autocomplete="off"
                      autocorrect="off"
                      autocapitalize="off"
                      spellcheck="false"
                      placeholder="Bắn súng Barcode / 2D QR Reader vào tem sản phẩm (hỗ trợ cả có/không Enter & chống Telex Mac)..."
                      onkeydown="window.handlePhBarcodeReaderKeyDown(event, this)"
                      oninput="window.handlePhBarcodeReaderTyping(this.value)"
                      onfocus="var b=document.getElementById('phBarcodeReaderFocusBadge'); if(b){ b.textContent='🟢 Focus OK • Chống gõ dấu VN'; b.style.color='#6ee7b7'; }"
                      onblur="var b=document.getElementById('phBarcodeReaderFocusBadge'); if(b){ b.textContent='🟡 Chế độ nghe toàn trang (Click ô để focus)'; b.style.color='#fde047'; }"
                      style="flex: 1; padding: 0.6rem 0.8rem; font-size: 0.92rem; font-weight: 800; background: #020617; color: #5eead4; border: 2px solid #2dd4bf; border-radius: 8px; outline: none; box-sizing: border-box;"
                    />
                    <button
                      type="button"
                      onclick="window.handlePhBarcodeReaderSubmit(document.getElementById('phBarcodeReaderInput')?.value || '')"
                      style="flex-shrink: 0; background: #10b981; color: #022c22; border: none; border-radius: 8px; padding: 0 0.9rem; font-weight: 900; font-size: 0.8rem; cursor: pointer;"
                    >
                      ⚡ Nhận Mã
                    </button>
                  </div>
                  <div style="display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 0.4rem; font-size: 0.72rem; color: #94a3b8;">
                    <span>💡 Hỗ trợ súng USB &amp; Bluetooth HID trên MacBook/Windows (tự động chống Telex/Unikey). <span id="phBarcodeReaderLiveEcho" class="font-mono" style="color:#fde047; font-weight:800;"></span></span>
                    ${s.barcodeReaderLastCode ? `
                      <span class="font-mono" style="color: #6ee7b7; font-weight: 800;">
                        ✅ Gần nhất: ${s.barcodeReaderLastCode} (${s.barcodeReaderLastTime || ''})
                      </span>
                    ` : ''}
                  </div>
                </div>
              ` : ''}

              ${isBatchMode ? `
                <!-- CHẾ ĐỘ QUÉT / NHẬP LOẠT NHIỀU MÃ QR CÙNG 1 LỖI -->
                <div style="background: rgba(16, 185, 129, 0.08); border: 1.5px solid rgba(16, 185, 129, 0.4); border-radius: 8px; padding: 0.7rem;">
                  <div style="display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 0.4rem; margin-bottom: 0.4rem;">
                    <span style="font-size: 0.78rem; font-weight: 800; color: #34d399;">
                      📦 DANH SÁCH MÃ QR QUÉT LOẠT CÙNG 1 LỖI (${batchItems.length} MÃ):
                    </span>
                    ${batchItems.length > 0 ? `
                      <button type="button" onclick="window.handleClearBatchQrQueue()" style="background: rgba(239, 68, 68, 0.18); color: #f87171; border: 1px solid rgba(239, 68, 68, 0.4); border-radius: 5px; padding: 0.2rem 0.5rem; font-size: 0.7rem; font-weight: 800; cursor: pointer;">
                        🗑️ Xóa hết (${batchItems.length})
                      </button>
                    ` : ''}
                  </div>
                  <div style="font-size: 0.72rem; color: #cbd5e1; margin-bottom: 0.45rem;">
                    Quét liên tiếp bằng Camera hoặc bắn/nhập nhiều mã (nhấn <strong>Enter</strong> hoặc cách nhau bởi dấu phẩy / xuống dòng), sau đó điền thông tin lỗi bên dưới để lưu 1 lần cho tất cả!
                  </div>
                  <div style="display: flex; gap: 0.4rem; margin-bottom: 0.5rem;">
                    <input
                      type="text"
                      id="mobileBatchQrManualInput"
                      class="font-mono"
                      placeholder="Bắn máy quét / gõ QR rồi bấm Thêm hoặc Enter (nhiều mã cách dấu phẩy)..."
                      onkeydown="if(event.key === 'Enter') { event.preventDefault(); window.handleAddBatchQrFromInput(); }"
                      style="flex: 1; padding: 0.55rem 0.75rem; font-size: 0.875rem; font-weight: 700; background: #0b1329; color: #34d399; border: 1.5px solid rgba(52, 211, 153, 0.55); border-radius: 6px; outline: none; box-sizing: border-box;"
                    />
                    <button
                      type="button"
                      onclick="window.handleAddBatchQrFromInput()"
                      style="flex-shrink: 0; background: #10b981; color: #000; border: none; border-radius: 6px; padding: 0 0.85rem; font-weight: 900; font-size: 0.8rem; cursor: pointer;"
                    >
                      ➕ Thêm QR
                    </button>
                  </div>
                  <div id="mobileBatchQrQueueList" style="display: flex; flex-wrap: wrap; gap: 0.35rem; max-height: 165px; overflow-y: auto;">
                    ${batchItems.length === 0 ? `
                      <div style="width: 100%; padding: 0.55rem; text-align: center; font-size: 0.75rem; color: #94a3b8; border: 1px dashed rgba(148, 163, 184, 0.35); border-radius: 6px;">
                        Chưa có mã QR nào trong danh sách loạt. Hãy bật Camera quét liên tục hoặc nhập mã ở trên.
                      </div>
                    ` : batchItems.map((it, idx) => `
                      <div style="display: inline-flex; align-items: center; gap: 0.35rem; background: #0b1329; border: 1px solid ${it.inProgressId ? '#f59e0b' : 'rgba(56, 189, 248, 0.55)'}; border-radius: 6px; padding: 0.25rem 0.5rem;">
                        <span style="font-size: 0.68rem; color: #94a3b8; font-weight: 800;">#${idx + 1}</span>
                        <span style="font-family: monospace; font-size: 0.8rem; font-weight: 800; color: #38bdf8;">${it.qrCode}</span>
                        ${it.scanTime ? `<span style="font-family: monospace; font-size: 0.66rem; color: #34d399;">${(it.scanTime.split(' ')[1] || it.scanTime)}</span>` : ''}
                        ${it.inProgressId ? `<span style="font-size: 0.62rem; background: rgba(245, 158, 11, 0.2); color: #fbbf24; padding: 0.05rem 0.3rem; border-radius: 3px; font-weight: 800;">Đang sửa</span>` : ''}
                        <button
                          type="button"
                          onclick="window.handleRemoveBatchQrItem('${encodeURIComponent(it.qrCode)}')"
                          style="background: rgba(239, 68, 68, 0.2); color: #f87171; border: none; border-radius: 4px; width: 18px; height: 18px; display: inline-flex; align-items: center; justify-content: center; font-size: 0.7rem; font-weight: 900; cursor: pointer; padding: 0;"
                          title="Xóa mã QR này khỏi loạt"
                        >✕</button>
                      </div>
                    `).join('')}
                  </div>
                </div>
              ` : `
                <!-- Ô NHẬP MÃ QR CODE TRỰC TIẾP (CHẾ ĐỘ 1 MÃ LẺ) -->
                <div>
                  <div style="display: flex; justify-content: space-between; align-items: center; gap: 0.5rem; flex-wrap: wrap; margin-bottom: 0.25rem;">
                    <span style="font-size: 0.75rem; font-weight: 700; color: #38bdf8;">
                      MÃ QR CODE SẢN PHẨM (BẮT BUỘC):
                    </span>
                    <span id="mobileScanTimeBadge" style="display: ${draft.scanTime ? 'inline-block' : 'none'}; font-family: monospace; font-size: 0.72rem; font-weight: 800; color: #34d399; background: rgba(16, 185, 129, 0.15); border: 1px solid rgba(16, 185, 129, 0.35); padding: 0.12rem 0.45rem; border-radius: 4px;">
                      📷 Scan QR: ${draft.scanTime || ''}
                    </span>
                  </div>
                  <div style="display: flex; gap: 0.4rem;">
                    <input
                      type="text"
                      id="mobileInputQrCode"
                      class="font-mono"
                      placeholder="Quét hoặc gõ mã QR (VD: device 31c0794b142)..."
                      value="${draft.qrCode}"
                      oninput="window.handleMobileDraftChange('qrCode', this.value)"
                      onblur="window.handleCheckQrDuplicatePrompt(false)"
                      onkeydown="if(event.key === 'Enter') { event.preventDefault(); window.handleCheckQrInputHistory(); }"
                      style="flex: 1; padding: 0.65rem 0.85rem; font-size: 1rem; font-weight: 700; background: #0b1329; color: #38bdf8; border: 2px solid #38bdf8; border-radius: 8px; outline: none; box-sizing: border-box;"
                    />
                    ${draft.qrCode ? `
                      <button type="button" onclick="window.handleClearMobileQr()" style="padding: 0 0.75rem; background: rgba(239, 68, 68, 0.2); color: #f87171; border: 1px solid rgba(239, 68, 68, 0.4); border-radius: 8px; font-weight: 800; cursor: pointer;">
                        ✕
                      </button>
                    ` : ''}
                  </div>
                </div>

                ${qrHistoryBadge}
              `}
            </div>
          `}
        </div>

        <!-- DANH SÁCH SẢN PHẨM ĐANG CHỜ SỬA CHỮA (CÓ BỘ LỌC THEO LINE + THU GỌN) -->
        ${pendingRepairs.length > 0 ? `
          <div style="background: rgba(245, 158, 11, 0.08); border: 1.5px solid rgba(245, 158, 11, 0.45); border-radius: 10px; padding: 0.75rem 0.85rem;">
            <div style="display: flex; justify-content: space-between; align-items: center; gap: 0.5rem; flex-wrap: wrap; margin-bottom: ${s.isPendingListCollapsed ? '0' : '0.5rem'};">
              <div style="font-size: 0.825rem; font-weight: 800; color: #fbbf24; display: flex; align-items: center; gap: 0.4rem;">
                <span style="font-size: 1rem;">🔧</span>
                <span>DANH SÁCH SẢN PHẨM ĐANG SỬA CHỮA (${filteredPendingRepairs.length}${activePendingLine !== 'ALL' ? ` / ${pendingRepairs.length}` : ''} SẢN PHẨM)</span>
              </div>
              <div style="display: flex; align-items: center; gap: 0.45rem;">
                <select
                  id="pendingRepairsLineFilterSelect"
                  onchange="window.handleSetPendingLineFilter(this.value)"
                  style="padding: 0.25rem 0.5rem; font-size: 0.75rem; font-weight: 800; background: #0f172a; color: #fbbf24; border: 1px solid rgba(245, 158, 11, 0.55); border-radius: 5px; cursor: pointer;"
                >
                  <option value="ALL" ${activePendingLine === 'ALL' ? 'selected' : ''}>Tất cả các Line (${pendingRepairs.length})</option>
                  ${pendingLinesAvailable.map(ln => `
                    <option value="${ln.replace(/"/g, '&quot;')}" ${activePendingLine === ln ? 'selected' : ''}>${ln} (${pendingLineCounts[ln]})</option>
                  `).join('')}
                </select>
                <button
                  type="button"
                  onclick="window.handleTogglePendingListCollapse()"
                  style="background: rgba(255,255,255,0.08); color: #cbd5e1; border: 1px solid rgba(255,255,255,0.2); border-radius: 5px; padding: 0.25rem 0.55rem; font-size: 0.72rem; font-weight: 800; cursor: pointer;"
                >
                  ${s.isPendingListCollapsed ? '▼ Mở rộng' : '▲ Thu gọn'}
                </button>
              </div>
            </div>

            ${!s.isPendingListCollapsed ? `
              <!-- Nút lọc nhanh 1 chạm theo từng Line đang có hàng chờ sửa -->
              <div style="display: flex; flex-wrap: wrap; gap: 0.35rem; margin-bottom: 0.55rem;">
                <button
                  type="button"
                  onclick="window.handleSetPendingLineFilter('ALL')"
                  style="padding: 0.22rem 0.55rem; font-size: 0.72rem; font-weight: 800; border-radius: 5px; cursor: pointer; border: 1px solid ${activePendingLine === 'ALL' ? '#f59e0b' : 'rgba(255,255,255,0.18)'}; background: ${activePendingLine === 'ALL' ? 'rgba(245, 158, 11, 0.28)' : 'rgba(15, 23, 42, 0.75)'}; color: ${activePendingLine === 'ALL' ? '#fbbf24' : '#cbd5e1'};"
                >
                  All (${pendingRepairs.length})
                </button>
                ${pendingLinesAvailable.map(ln => {
                  const isLineActive = activePendingLine === ln;
                  return `
                    <button
                      type="button"
                      onclick="window.handleSetPendingLineFilter('${ln.replace(/'/g, "\\'")}')"
                      style="padding: 0.22rem 0.55rem; font-size: 0.72rem; font-weight: 800; border-radius: 5px; cursor: pointer; border: 1px solid ${isLineActive ? '#38bdf8' : 'rgba(255,255,255,0.18)'}; background: ${isLineActive ? 'rgba(56, 189, 248, 0.25)' : 'rgba(15, 23, 42, 0.75)'}; color: ${isLineActive ? '#38bdf8' : '#cbd5e1'};"
                    >
                      ${ln} (${pendingLineCounts[ln]})
                    </button>
                  `;
                }).join('')}
              </div>

              <div style="display: flex; flex-direction: column; gap: 0.45rem; max-height: 250px; overflow-y: auto;">
                ${filteredPendingRepairs.map(r => {
                  const isSelected = draft.recordId === r.id;
                  return `
                    <div
                      onclick="window.handleEditInMobileDraft('${r.id}')"
                      style="background: #0f172a; border: 1.5px solid ${isSelected ? '#38bdf8' : 'rgba(245, 158, 11, 0.35)'}; border-radius: 8px; padding: 0.55rem 0.75rem; display: flex; justify-content: space-between; align-items: center; cursor: pointer; transition: all 0.15s; gap: 0.5rem; ${isSelected ? 'box-shadow: 0 0 10px rgba(56, 189, 248, 0.3);' : ''}"
                    >
                      <div style="overflow: hidden; text-overflow: ellipsis; white-space: nowrap; flex: 1;">
                        <div style="display: flex; align-items: center; gap: 0.4rem; flex-wrap: wrap;">
                          <span style="font-family: monospace; font-size: 0.825rem; font-weight: 800; color: #38bdf8;">${r.qrCode}</span>
                          <span style="font-size: 0.68rem; padding: 0.1rem 0.35rem; border-radius: 4px; background: rgba(168, 85, 247, 0.2); color: #c084fc; border: 1px solid rgba(168, 85, 247, 0.4); font-weight: 700;">${r.stage}</span>
                          <span style="font-size: 0.72rem; color: #fbbf24; font-weight: 700;">${r.line || ''}</span>
                          <span style="font-size: 0.68rem; color: #f59e0b; font-weight: 800; padding: 0.1rem 0.35rem; border-radius: 3px; background: rgba(245, 158, 11, 0.15); border: 1px solid rgba(245, 158, 11, 0.3);">${r.result || 'Đang sửa'}</span>
                        </div>
                        <div style="font-size: 0.75rem; color: #cbd5e1; margin-top: 0.2rem; overflow: hidden; text-overflow: ellipsis;">
                          <strong>${r.model || 'Chưa chọn Model'}</strong>
                        </div>
                        <div style="font-size: 0.725rem; color: #f87171; margin-top: 0.1rem; overflow: hidden; text-overflow: ellipsis;">
                          ⚠️ Lỗi: <strong>${r.defectDesc || '--'}</strong>
                        </div>
                      </div>
                      <button
                        type="button"
                        onclick="event.stopPropagation(); window.handleEditInMobileDraft('${r.id}');"
                        style="flex-shrink: 0; background: linear-gradient(135deg, #f59e0b, #d97706); color: #000; font-weight: 900; font-size: 0.75rem; padding: 0.45rem 0.75rem; border-radius: 6px; border: none; cursor: pointer; display: flex; align-items: center; gap: 0.3rem; box-shadow: 0 2px 6px rgba(245, 158, 11, 0.35);"
                      >
                        <span>✏️</span>
                        <span>Sửa tiếp</span>
                      </button>
                    </div>
                  `;
                }).join('')}
              </div>
            ` : ''}
          </div>
        ` : ''}

        <!-- FORM NHẬP CHI TIẾT SỬA CHỮA (TỐI ƯU GIAO DIỆN CHẠM TRÊN ĐIỆN THOẠI) -->
        <div style="background: var(--bg-surface, #1e293b); border: 1px solid rgba(255, 255, 255, 0.1); border-radius: 12px; padding: 1rem; display: flex; flex-direction: column; gap: 0.85rem; box-shadow: 0 4px 15px rgba(0,0,0,0.3);">

          <!-- BANNER BƯỚC 2: SẢN PHẨM ĐANG TRONG QUÁ TRÌNH SỬA CHỮA -->
          ${draft.recordId && (draft.result === 'Đang sửa' || draft.status === 'Đang sửa' || draft.result === 'Chờ linh kiện') ? `
            <div style="background: rgba(245, 158, 11, 0.12); border: 2px solid #f59e0b; border-radius: 10px; padding: 0.85rem 1rem; box-shadow: 0 4px 15px rgba(245, 158, 11, 0.25);">
              <div style="display: flex; justify-content: space-between; align-items: flex-start; gap: 0.5rem;">
                <div>
                  <div style="color: #fbbf24; font-weight: 900; font-size: 0.95rem; display: flex; align-items: center; gap: 0.4rem; flex-wrap: wrap;">
                    <span>🔧 BƯỚC 2: HOÀN TẤT SỬA SẢN PHẨM [${draft.qrCode}]</span>
                    <span class="badge" style="background: #f59e0b; color: #000; font-weight: 800; font-size: 0.7rem; padding: 0.15rem 0.45rem;">${draft.stage} - ${draft.line}</span>
                  </div>
                  <div style="color: #f87171; font-weight: 700; font-size: 0.825rem; margin-top: 0.35rem;">
                    ⚠️ Lỗi đã tiếp nhận: <strong>${draft.defectDesc}</strong>
                  </div>
                  ${draft.scanTime ? `
                    <div style="color: #38bdf8; font-size: 0.75rem; font-weight: 700; margin-top: 0.25rem; font-family: monospace;">
                      📷 Thời gian Scan QR tiếp nhận: ${draft.scanTime}
                    </div>
                  ` : ''}
                  <div style="color: #cbd5e1; font-size: 0.775rem; margin-top: 0.25rem;">
                    👉 Hãy nhập <strong>Nguyên nhân</strong> &amp; <strong>Cách xử lý</strong> bên dưới, sau đó bấm <strong>"✅ ĐÃ SỬA XONG OK"</strong> hoặc <strong>"🗑️ BÁO HỦY"</strong>!
                  </div>
                </div>
                <button
                  type="button"
                  onclick="window.handleResetMobileDraft()"
                  style="flex-shrink: 0; background: rgba(255,255,255,0.1); color: #cbd5e1; border: 1px solid rgba(255,255,255,0.2); border-radius: 6px; padding: 0.35rem 0.65rem; font-size: 0.75rem; font-weight: 700; cursor: pointer;"
                  title="Đóng chế độ sửa này và tạo sản phẩm mới"
                >
                  ✕ Nhập sản phẩm khác
                </button>
              </div>
            </div>
          ` : ''}
          
          <!-- 1. CÔNG ĐOẠN PHÁT SINH LỖI (CHIPS 1 CHẠM - CHỌN TRƯỚC ĐỂ LỌC MODEL) -->
          <div>
            <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 0.35rem;">
              <label style="font-size: 0.78rem; font-weight: 800; color: #38bdf8;">
                1. CÔNG ĐOẠN PHÁT SINH LỖI:
              </label>
              <span style="font-size: 0.72rem; color: #34d399; font-weight: 800;">
                Đang chọn: ${draft.stage || 'HARD TEST'}
              </span>
            </div>
            <div style="display: flex; flex-wrap: wrap; gap: 0.4rem;">
              ${STAGE_OPTIONS.map(opt => `
                <button
                  type="button"
                  class="prh-quick-chip ${draft.stage === opt.value ? 'active' : ''}"
                  onclick="window.handleMobileStageChange('${opt.value}')"
                >
                  ${opt.label}
                </button>
              `).join('')}
            </div>
          </div>

          <!-- 2. MODEL SẢN PHẨM (TÊN MÃ 1C CODE) -->
          <div style="position: relative;">
            <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 0.35rem;">
              <label style="font-size: 0.78rem; font-weight: 800; color: #cbd5e1;">
                2. MODEL SẢN PHẨM (MÃ 1C):
              </label>
              <span style="font-size: 0.72rem; color: #38bdf8; font-weight: 800;">
                (${stageModelOptions.length} Model ${draft.stage || 'HARD TEST'})
              </span>
            </div>

            <!-- Dropdown chọn nhanh Tên Model Mã 1C của công đoạn -->
            <select
              id="mobileInputModelSelect"
              onchange="window.handleMobileSelectModel(this.value)"
              style="width: 100%; padding: 0.55rem 0.75rem; font-size: 0.85rem; font-weight: 600; background: #0f172a; color: #38bdf8; border: 1.5px solid rgba(56, 189, 248, 0.4); border-radius: 6px; box-sizing: border-box; margin-bottom: 0.4rem;"
            >
              <option value="">-- Bấm chọn Model Mã 1C (${stageModelOptions.length} Model ${draft.stage || 'HARD TEST'}) --</option>
              ${stageModelOptions.map(m => `
                <option value="${m.replace(/"/g, '&quot;')}" ${draft.model === m ? 'selected' : ''}>
                  ${m}
                </option>
              `).join('')}
            </select>

            <!-- Ô gõ ký tự tìm kiếm và gợi ý model tương tự -->
            <div style="position: relative;">
              <input
                type="text"
                id="mobileInputModel"
                list="mobileModelDatalist"
                placeholder="Gõ từ khóa để gợi ý Model (VD: Door, SS.005, Hub, 8EU...)"
                value="${(draft.model || '').replace(/"/g, '&quot;')}"
                oninput="window.handleMobileInputModel(this.value)"
                onfocus="window.handleShowModelSuggestions(this.value)"
                autocomplete="off"
                style="width: 100%; padding: 0.6rem 0.75rem; font-size: 0.875rem; font-weight: 600; background: #0b1329; color: #f8fafc; border: 1.5px solid rgba(255,255,255,0.2); border-radius: 6px; box-sizing: border-box;"
              />
              <datalist id="mobileModelDatalist">
                ${stageModelOptions.map(m => `<option value="${m.replace(/"/g, '&quot;')}">`).join('')}
              </datalist>

              <!-- Hộp gợi ý tương tự khi KTV gõ ký tự (Live Suggestions Container) -->
              <div
                id="mobileModelSuggestionsBox"
                style="display: none; position: absolute; top: calc(100% + 4px); left: 0; right: 0; background: #1e293b; border: 1.5px solid #38bdf8; border-radius: 8px; max-height: 230px; overflow-y: auto; z-index: 1000; box-shadow: 0 10px 25px rgba(0,0,0,0.6);"
              ></div>
            </div>
          </div>

          <!-- 3. WORKCELL (XƯỞNG WCA & WCB) & CA LÀM VIỆC -->
          <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 0.75rem;">
            <!-- Workcell -->
            <div>
              <label style="display: block; font-size: 0.78rem; font-weight: 800; color: #fbbf24; margin-bottom: 0.35rem;">
                3. WORKCELL:
              </label>
              <div style="display: flex; gap: 0.4rem;">
                <button
                  type="button"
                  class="prh-quick-chip ${draft.workcell === 'WCA' ? 'active' : ''}"
                  onclick="window.handleMobileDraftChange('workcell', 'WCA', true)"
                  style="flex: 1; justify-content: center; padding: 0.5rem 0.25rem; font-weight: 800;"
                >
                  🏢 WCA
                </button>
                <button
                  type="button"
                  class="prh-quick-chip ${draft.workcell === 'WCB' ? 'active' : ''}"
                  onclick="window.handleMobileDraftChange('workcell', 'WCB', true)"
                  style="flex: 1; justify-content: center; padding: 0.5rem 0.25rem; font-weight: 800;"
                >
                  🏭 WCB
                </button>
              </div>
            </div>

            <!-- Ca làm việc -->
            <div>
              <label style="display: block; font-size: 0.78rem; font-weight: 800; color: #cbd5e1; margin-bottom: 0.35rem;">
                CA LÀM VIỆC:
              </label>
              <div style="display: flex; gap: 0.4rem;">
                <button
                  type="button"
                  class="prh-quick-chip ${draft.shift === 'DAY' ? 'active' : ''}"
                  onclick="window.handleMobileDraftChange('shift', 'DAY', true)"
                  style="flex: 1; justify-content: center; padding: 0.5rem 0.25rem; font-weight: 800;"
                >
                  ☀️ Ca Ngày
                </button>
                <button
                  type="button"
                  class="prh-quick-chip ${draft.shift === 'NIGHT' ? 'active' : ''}"
                  onclick="window.handleMobileDraftChange('shift', 'NIGHT', true)"
                  style="flex: 1; justify-content: center; padding: 0.5rem 0.25rem; font-weight: 800;"
                >
                  🌙 Ca Đêm
                </button>
              </div>
            </div>
          </div>

          <!-- 4. CHỌN LINE SẢN XUẤT -->
          <div>
            <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 0.35rem;">
              <label style="font-size: 0.78rem; font-weight: 800; color: #cbd5e1;">
                4. LINE SẢN XUẤT:
              </label>
              <span style="font-size: 0.72rem; color: #fbbf24; font-weight: 800;">
                ${draft.line ? `Đang chọn: ${draft.line}` : '(Bấm chọn chip hoặc dropdown)'}
              </span>
            </div>

            <!-- Dropdown chọn đầy đủ các Line (HT A-D, HT Common, Assembly 1A-3D, Line Common) -->
            <select
              id="mobileInputLineSelect"
              onchange="window.handleMobileDraftChange('line', this.value, true)"
              style="width: 100%; padding: 0.5rem 0.75rem; font-size: 0.85rem; font-weight: 700; background: #0f172a; color: #fbbf24; border: 1.5px solid rgba(251, 191, 36, 0.4); border-radius: 6px; box-sizing: border-box; margin-bottom: 0.45rem;"
            >
              <option value="">-- Chọn Line sản xuất --</option>
              <optgroup label="Hard Test Lines (HT A, HT B, HT C, HT D, HT Common)">
                ${HARD_TEST_LINES.map(l => `<option value="${l}" ${draft.line === l ? 'selected' : ''}>${l}</option>`).join('')}
              </optgroup>
              <optgroup label="Assembly Lines (12 Line Kế Hoạch + Line Common)">
                ${ASSEMBLY_LINES.map(l => `<option value="${l}" ${draft.line === l ? 'selected' : ''}>${l}</option>`).join('')}
              </optgroup>
            </select>

            <!-- Các nút chip 1 chạm tiện lợi (Tự động thích ứng theo công đoạn đang chọn) -->
            <div style="display: flex; flex-wrap: wrap; gap: 0.35rem;">
              ${currentStageLines.map(l => `
                <button
                  type="button"
                  class="prh-quick-chip ${draft.line === l ? 'active prh-quick-chip-warning' : ''}"
                  onclick="window.handleMobileDraftChange('line', '${l}', true)"
                  style="font-size: 0.78rem; padding: 0.35rem 0.65rem; font-weight: 700;"
                >
                  ${l}
                </button>
              `).join('')}
            </div>
          </div>

          <!-- 4B. KHU VỰC PHÁT SINH (NƠI PHÁT SINH LỖI - CHỌN CHIP HOẶC NHẬP TỰ DO) -->
          ${(() => {
            const customAreas = s.records.map(r => (r.issueArea || '').trim()).filter(Boolean);
            const allAreaChoices = Array.from(new Set([...ISSUE_AREA_OPTIONS, ...customAreas]));
            const curArea = (draft.issueArea || '').trim();
            return `
              <div>
                <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 0.35rem; gap: 0.4rem; flex-wrap: wrap;">
                  <label style="font-size: 0.78rem; font-weight: 800; color: #2dd4bf;">
                    📍 KHU VỰC PHÁT SINH:
                  </label>
                  <span id="mobileIssueAreaLabel" style="font-size: 0.72rem; color: #2dd4bf; font-weight: 800;">
                    ${curArea ? `Đang chọn: ${curArea}` : '(Chọn nhanh hoặc nhập tự do)'}
                  </span>
                </div>
                <div style="display: flex; flex-wrap: wrap; gap: 0.35rem; margin-bottom: 0.45rem;">
                  ${allAreaChoices.map(area => {
                    const isAreaActive = curArea.toLowerCase() === area.toLowerCase();
                    const escArea = area.replace(/'/g, "\\'");
                    return `
                      <button
                        type="button"
                        class="prh-quick-chip ${isAreaActive ? 'active' : ''}"
                        onclick="window.handleMobileDraftChange('issueArea', ${isAreaActive ? "''" : `'${escArea}'`}, true)"
                        style="font-size: 0.76rem; padding: 0.32rem 0.6rem; font-weight: 700; ${isAreaActive ? 'background: rgba(45, 212, 191, 0.22); border-color: #2dd4bf; color: #2dd4bf;' : ''}"
                      >
                        ${area}
                      </button>
                    `;
                  }).join('')}
                </div>
                <input
                  type="text"
                  id="mobileInputIssueArea"
                  list="mobileIssueAreaDatalist"
                  placeholder="Hoặc gõ nhập tự do Khu vực phát sinh (VD: SMD, DIP, Kho, IQC...)"
                  value="${(draft.issueArea || '').replace(/"/g, '&quot;')}"
                  oninput="window.handleMobileDraftChange('issueArea', this.value)"
                  style="width: 100%; padding: 0.52rem 0.75rem; font-size: 0.85rem; font-weight: 600; background: #0f172a; color: #2dd4bf; border: 1.5px solid rgba(45, 212, 191, 0.4); border-radius: 6px; box-sizing: border-box;"
                />
                <datalist id="mobileIssueAreaDatalist">
                  ${allAreaChoices.map(a => `<option value="${a.replace(/"/g, '&quot;')}">`).join('')}
                </datalist>
              </div>
            `;
          })()}

          <!-- 5. NỘI DUNG LỖI PHÁT SINH -->
          <div>
            <label style="display: block; font-size: 0.78rem; font-weight: 800; color: #f87171; margin-bottom: 0.35rem;">
              5. NỘI DUNG LỖI PHÁT SINH:
            </label>
            <input
              type="text"
              id="mobileInputDefectDesc"
              placeholder="Nhập nội dung lỗi phát sinh (VD: Không lên nguồn, mất sóng RF, kẹt phím bấm...)"
              value="${draft.defectDesc}"
              oninput="window.handleMobileDraftChange('defectDesc', this.value)"
              style="width: 100%; padding: 0.6rem 0.75rem; font-size: 0.9rem; font-weight: 600; background: #0f172a; color: #f87171; border: 1.5px solid rgba(248, 113, 113, 0.4); border-radius: 6px; box-sizing: border-box;"
            />
          </div>

          <!-- 6. NGUYÊN NHÂN LỖI -->
          <div>
            <label style="display: block; font-size: 0.78rem; font-weight: 800; color: #fbbf24; margin-bottom: 0.35rem;">
              6. NGUYÊN NHÂN GÂY LỖI:
            </label>
            <input
              type="text"
              id="mobileInputRootCause"
              placeholder="Nhập nguyên nhân gây ra lỗi (VD: Chập IC nguồn, bavia mép nhựa, hở chân anten...)"
              value="${draft.rootCause}"
              oninput="window.handleMobileDraftChange('rootCause', this.value)"
              style="width: 100%; padding: 0.6rem 0.75rem; font-size: 0.85rem; font-weight: 600; background: #0f172a; color: #fbbf24; border: 1.5px solid rgba(251, 191, 36, 0.4); border-radius: 6px; box-sizing: border-box;"
            />
          </div>

          <!-- 7. CÁCH XỬ LÝ / KHẮC PHỤC -->
          <div>
            <label style="display: block; font-size: 0.78rem; font-weight: 800; color: #38bdf8; margin-bottom: 0.35rem;">
              7. CÁCH XỬ LÝ (GIẢI PHÁP SỬA CHỮA):
            </label>
            <input
              type="text"
              id="mobileInputAction"
              placeholder="Nhập giải pháp / cách khắc phục đã thực hiện (VD: Hàn lại linh kiện, gọt bavia, thay phụ tùng...)"
              value="${draft.action}"
              oninput="window.handleMobileDraftChange('action', this.value)"
              style="width: 100%; padding: 0.6rem 0.75rem; font-size: 0.85rem; font-weight: 600; background: #0f172a; color: #38bdf8; border: 1.5px solid rgba(56, 189, 248, 0.4); border-radius: 6px; box-sizing: border-box;"
            />
          </div>

          <!-- 8. KẾT QUẢ & HIỆN TRẠNG TIẾP THEO -->
          <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 0.75rem;">
            <!-- Kết quả -->
            <div>
              <label style="display: block; font-size: 0.78rem; font-weight: 800; color: #34d399; margin-bottom: 0.35rem;">
                8. KẾT QUẢ:
              </label>
              <div style="display: flex; flex-direction: column; gap: 0.3rem;">
                <button
                  type="button"
                  class="prh-quick-chip ${draft.result === 'Đang sửa' ? 'active prh-quick-chip-warning' : ''}"
                  onclick="window.handleMobileDraftChange('result', 'Đang sửa'); window.handleMobileDraftChange('status', 'Đang sửa', true);"
                  style="justify-content: center; padding: 0.45rem;"
                >
                  🔧 Đang sửa
                </button>
                <button
                  type="button"
                  class="prh-quick-chip ${draft.result === 'OK' ? 'active prh-quick-chip-success' : ''}"
                  onclick="window.handleMobileDraftChange('result', 'OK'); window.handleMobileDraftChange('status', 'Input Line', true);"
                  style="justify-content: center; padding: 0.45rem;"
                >
                  ✅ OK (Đã sửa)
                </button>
                <button
                  type="button"
                  class="prh-quick-chip ${draft.result === 'Chờ linh kiện' ? 'active prh-quick-chip-warning' : ''}"
                  onclick="window.handleMobileDraftChange('result', 'Chờ linh kiện'); window.handleMobileDraftChange('status', 'Đang sửa', true);"
                  style="justify-content: center; padding: 0.45rem;"
                >
                  ⏳ Chờ linh kiện
                </button>
                <button
                  type="button"
                  class="prh-quick-chip ${draft.result === 'Hủy (Scrap)' ? 'active prh-quick-chip-danger' : ''}"
                  onclick="window.handleMobileDraftChange('result', 'Hủy (Scrap)'); window.handleMobileDraftChange('status', 'Hủy (Scrap)', true);"
                  style="justify-content: center; padding: 0.45rem;"
                >
                  🗑️ Hủy (Scrap)
                </button>
              </div>
            </div>

            <!-- Hiện trạng tiếp theo -->
            <div>
              <label style="display: block; font-size: 0.78rem; font-weight: 800; color: #38bdf8; margin-bottom: 0.35rem;">
                HIỆN TRẠNG:
              </label>
              <div style="display: flex; flex-direction: column; gap: 0.3rem;">
                <button
                  type="button"
                  class="prh-quick-chip ${draft.status === 'Đang sửa' ? 'active' : ''}"
                  onclick="window.handleMobileDraftChange('status', 'Đang sửa', true)"
                  style="justify-content: center; padding: 0.45rem;"
                >
                  🔧 Đang sửa
                </button>
                <button
                  type="button"
                  class="prh-quick-chip ${draft.status === 'Input Line' ? 'active' : ''}"
                  onclick="window.handleMobileDraftChange('status', 'Input Line', true)"
                  style="justify-content: center; padding: 0.45rem;"
                >
                  ➡️ Input Line
                </button>
                <button
                  type="button"
                  class="prh-quick-chip ${draft.status === 'Hủy (Scrap)' ? 'active prh-quick-chip-danger' : ''}"
                  onclick="window.handleMobileDraftChange('status', 'Hủy (Scrap)', true)"
                  style="justify-content: center; padding: 0.45rem;"
                >
                  🗑️ Hủy (Scrap)
                </button>
                <button
                  type="button"
                  class="prh-quick-chip ${draft.status === 'Chờ test lại' ? 'active' : ''}"
                  onclick="window.handleMobileDraftChange('status', 'Chờ test lại', true)"
                  style="justify-content: center; padding: 0.45rem;"
                >
                  🧪 Chờ test lại
                </button>
              </div>
            </div>
          </div>

          <!-- 9. NGƯỜI SỬA CHỮA & GHI CHÚ -->
          <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 0.75rem;">
            <div>
              <label style="display: block; font-size: 0.75rem; font-weight: 700; color: #34d399; margin-bottom: 0.25rem;">
                Người sửa chữa (Tài khoản KTV đang đăng nhập):
              </label>
              <input
                type="text"
                id="mobileInputRepairer"
                value="${draft.repairer || currentUserName}"
                oninput="window.handleMobileDraftChange('repairer', this.value)"
                style="width: 100%; padding: 0.45rem 0.65rem; font-size: 0.8rem; font-weight: 700; background: #0f172a; color: #34d399; border: 1px solid rgba(52, 211, 153, 0.35); border-radius: 6px; box-sizing: border-box;"
              />
              ${draft.receivedBy && draft.receivedBy !== (draft.repairer || currentUserName) ? `
                <div style="font-size: 0.68rem; color: #94a3b8; margin-top: 0.2rem;">
                  Tiếp nhận ban đầu: <strong style="color: #cbd5e1;">${draft.receivedBy}</strong>
                </div>
              ` : ''}
            </div>
            <div>
              <label style="display: block; font-size: 0.75rem; font-weight: 700; color: #cbd5e1; margin-bottom: 0.25rem;">Ngày sửa chữa:</label>
              <input
                type="date"
                value="${draft.date}"
                oninput="window.handleMobileDraftChange('date', this.value)"
                style="width: 100%; padding: 0.45rem 0.65rem; font-size: 0.8rem; background: #0f172a; color: #f8fafc; border: 1px solid rgba(255,255,255,0.15); border-radius: 6px; box-sizing: border-box;"
              />
            </div>
          </div>

          <div>
            <label style="display: block; font-size: 0.75rem; font-weight: 700; color: #cbd5e1; margin-bottom: 0.25rem;">Ghi chú thêm (Tùy chọn):</label>
            <input
              type="text"
              id="mobileInputNote"
              placeholder="Ghi chú thêm linh kiện thay thế, thông số đo..."
              value="${draft.note}"
              oninput="window.handleMobileDraftChange('note', this.value)"
              style="width: 100%; padding: 0.45rem 0.65rem; font-size: 0.8rem; background: #0f172a; color: #f8fafc; border: 1px solid rgba(255,255,255,0.15); border-radius: 6px; box-sizing: border-box;"
            />
          </div>

          <!-- CẢNH BÁO & KHÓA NHẬP THEO THỜI GIAN QUY ĐỊNH XÁC NHẬN CỦA LD / GLD -->
          ${(() => {
            const winMs = getLdConfirmWindowMs();
            const winLbl = formatLdConfirmWindowLabel();
            const winCompact = formatLdConfirmWindowLabel(null, true);
            const lockEnabled = isLdConfirmLockEnabled();
            const pendingToday = getPendingUnconfirmedTodayRecords();
            const overdueList = pendingToday.filter(r => getRecordAgeMsForLdGate(r) >= winMs);
            const isLockedByLd2h = lockEnabled && !(draft && draft.editingRecordId) && overdueList.length > 0;
            if (isLockedByLd2h) {
              const oldestAgeMin = Math.max(...overdueList.map(r => Math.floor(getRecordAgeMsForLdGate(r) / 60000)));
              const oldestHrs = (oldestAgeMin / 60).toFixed(1);
              return `
                <div id="prhLd2hLockBanner" style="margin-top: 0.45rem; padding: 0.75rem 0.9rem; border-radius: 9px; background: rgba(239, 68, 68, 0.2); border: 1.5px solid #ef4444; color: #fecaca; font-size: 0.8rem;">
                  <div style="font-weight: 900; color: #fca5a5; margin-bottom: 0.3rem;">
                    🔒 ĐÃ KHÓA NHẬP SẢN PHẨM MỚI — QUÁ ${winLbl.toUpperCase()} CHƯA CÓ XÁC NHẬN CỦA LD / GLD!
                  </div>
                  <div style="line-height: 1.45; margin-bottom: 0.5rem;">
                    Hiện có <strong>${overdueList.length} sản phẩm lỗi</strong> trong ca/ngày hôm nay đã quá <strong>${winLbl}</strong> làm việc (lâu nhất <strong>${oldestHrs}h</strong>) nhưng chưa có xác nhận của <strong>LD / GLD</strong>. Vui lòng báo <strong>LD / GLD</strong> xác nhận để mở khóa nhập tiếp!
                  </div>
                  <div style="display: flex; flex-wrap: wrap; gap: 0.45rem;">
                    ${canUserConfirmRepair() ? `
                      <button type="button" onclick="window.handleBulkConfirmRepairsByLdGld('TODAY')" style="padding: 0.38rem 0.8rem; border-radius: 6px; border: 1px solid #34d399; background: #059669; color: #fff; font-weight: 800; font-size: 0.76rem; cursor: pointer;">
                        ✅ ${getLdGateRoleLabel()} Xác Nhận Ngay ${pendingToday.length} Sản Phẩm Hôm Nay
                      </button>
                    ` : ''}
                    <button type="button" onclick="window.handleSwitchRepairSubTab('viewer')" style="padding: 0.38rem 0.8rem; border-radius: 6px; border: 1px solid #fca5a5; background: rgba(220,38,38,0.4); color: #fff; font-weight: 700; font-size: 0.76rem; cursor: pointer;">
                      📋 Xem Danh Sách Chờ LD/GLD Xác Nhận
                    </button>
                  </div>
                </div>
              `;
            }
            if (pendingToday.length > 0) {
              const oldestAgeMs = Math.max(...pendingToday.map(r => getRecordAgeMsForLdGate(r)));
              const remainMin = Math.max(0, Math.ceil((winMs - oldestAgeMs) / 60000));
              const statusDesc = !lockEnabled
                ? `(Admin đang tắt khóa nhập — chỉ cảnh báo sau ${winCompact})`
                : (remainMin > 0 ? `(còn <strong>~${remainMin} phút</strong> trước ngưỡng khóa ${winCompact})` : `(đã quá ngưỡng ${winCompact})`);
              return `
                <div style="margin-top: 0.45rem; padding: 0.5rem 0.75rem; border-radius: 8px; background: rgba(245, 158, 11, 0.14); border: 1px solid rgba(245, 158, 11, 0.45); color: #fde68a; font-size: 0.76rem; display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 0.45rem;">
                  <span>⏳ Hôm nay có <strong>${pendingToday.length} sản phẩm lỗi</strong> chờ LD/GLD xác nhận ${statusDesc}.</span>
                  ${canUserConfirmRepair() ? `
                    <button type="button" onclick="window.handleBulkConfirmRepairsByLdGld('TODAY')" style="padding: 0.26rem 0.65rem; border-radius: 5px; border: 1px solid #34d399; background: #059669; color: #fff; font-weight: 800; font-size: 0.72rem; cursor: pointer;">
                      ✅ ${getLdGateRoleLabel()} Xác Nhận (${pendingToday.length})
                    </button>
                  ` : ''}
                </div>
              `;
            }
            return '';
          })()}

          <!-- CÁC NÚT BẤM HÀNH ĐỘNG TO BẢN (HỖ TRỢ LƯU ĐƠN LẺ & LƯU LOẠT NHIỀU QR) -->
          <div style="margin-top: 0.5rem; display: flex; flex-direction: column; gap: 0.6rem;">
            ${(() => {
              const batchSuffix = isBatchMode ? ` (${batchItems.length} MÃ QR)` : '';
              const winCompactUp = formatLdConfirmWindowLabel(null, true).toUpperCase();
              const isLockedByLd2h = !(draft && draft.editingRecordId) && getOverdueUnconfirmedRepairRecords().length > 0;
              const disabledAttr = isLockedByLd2h ? 'disabled' : '';
              const lockOpacity = isLockedByLd2h ? 'opacity: 0.45; cursor: not-allowed;' : 'cursor: pointer;';
              return `
                <!-- NÚT 1: LƯU TIẾP NHẬN (BƯỚC 1 - TRẠNG THÁI: ĐANG SỬA) -->
                <button
                  type="button"
                  ${disabledAttr}
                  onclick="window.handleSaveReceiptInProgress(false)"
                  style="width: 100%; padding: 0.85rem 1rem; border-radius: 8px; background: linear-gradient(135deg, #d97706, #b45309); color: #fff; font-size: 0.95rem; font-weight: 900; border: none; ${lockOpacity} display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 0.15rem; box-shadow: 0 4px 15px rgba(217, 119, 6, 0.4);"
                >
                  <div style="display: flex; align-items: center; gap: 0.4rem;">
                    <span style="font-size: 1.15rem;">${isLockedByLd2h ? '🔒' : '🔧'}</span>
                    <span>${isLockedByLd2h ? `BỊ KHÓA (CHỜ LD/GLD XÁC NHẬN SAU ${winCompactUp})` : `1. LƯU TIẾP NHẬN${batchSuffix} ➔ TRẠNG THÁI: ĐANG SỬA`}</span>
                  </div>
                  <div style="font-size: 0.72rem; opacity: 0.9; font-weight: 600;">${isBatchMode ? '(Lưu toàn bộ loạt mã QR đã quét với cùng lỗi này vào danh sách Đang sửa)' : '(Quét QR & Nhập lỗi trước, lưu vào danh sách đang sửa)'}</div>
                </button>

                <!-- NÚT 2: HOÀN TẤT ĐÃ SỬA XONG (BƯỚC 2 - OK - INPUT LINE) -->
                <button
                  type="button"
                  ${disabledAttr}
                  onclick="window.handleSaveCompletedRepair('OK')"
                  style="width: 100%; padding: 0.85rem 1rem; border-radius: 8px; background: linear-gradient(135deg, #059669, #047857); color: #fff; font-size: 0.95rem; font-weight: 900; border: none; ${lockOpacity} display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 0.15rem; box-shadow: 0 4px 15px rgba(5, 150, 105, 0.4);"
                >
                  <div style="display: flex; align-items: center; gap: 0.4rem;">
                    <span style="font-size: 1.15rem;">${isLockedByLd2h ? '🔒' : '✅'}</span>
                    <span>${isLockedByLd2h ? `BỊ KHÓA (CHỜ LD/GLD XÁC NHẬN SAU ${winCompactUp})` : `2. HOÀN TẤT${batchSuffix} ➔ ĐÃ SỬA XONG (OK - INPUT LINE)`}</span>
                  </div>
                  <div style="font-size: 0.72rem; opacity: 0.9; font-weight: 600;">(Đã tìm ra nguyên nhân &amp; cách xử lý đạt chuẩn, hồi phục về chuyền)</div>
                </button>

                <!-- NÚT 3: KHÔNG SỬA ĐƯỢC ➔ BÁO HỦY PHẾ PHẨM (SCRAP) -->
                <button
                  type="button"
                  ${disabledAttr}
                  onclick="window.handleSaveCompletedRepair('SCRAP')"
                  style="width: 100%; padding: 0.75rem 1rem; border-radius: 8px; background: linear-gradient(135deg, #dc2626, #991b1b); color: #fff; font-size: 0.9rem; font-weight: 800; border: none; ${lockOpacity} display: flex; align-items: center; justify-content: center; gap: 0.4rem; box-shadow: 0 4px 15px rgba(220, 38, 38, 0.35);"
                >
                  <span>${isLockedByLd2h ? '🔒' : '🗑️'}</span>
                  <span>${isLockedByLd2h ? `BỊ KHÓA (CHỜ LD/GLD XÁC NHẬN SAU ${winCompactUp})` : `3. KHÔNG SỬA ĐƯỢC${batchSuffix} ➔ BÁO HỦY PHẾ PHẨM (SCRAP)`}</span>
                </button>
              `;
            })()}

            <!-- NÚT 4 & 5: LƯU & QUÉT TIẾP & ĐẶT LẠI FORM -->
            <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 0.5rem; margin-top: 0.15rem;">
              <button
                type="button"
                onclick="window.handleSaveReceiptInProgress(true)"
                style="padding: 0.65rem 0.75rem; border-radius: 6px; background: rgba(56, 189, 248, 0.15); color: #38bdf8; font-size: 0.8rem; font-weight: 800; border: 1px solid rgba(56, 189, 248, 0.4); cursor: pointer; display: flex; align-items: center; justify-content: center; gap: 0.35rem;"
              >
                <span>📷</span>
                <span>Lưu &amp; Quét Tiếp</span>
              </button>

              <button
                type="button"
                onclick="window.handleResetMobileDraft()"
                style="padding: 0.65rem 0.75rem; background: rgba(255,255,255,0.05); color: #94a3b8; border: 1px dashed rgba(255,255,255,0.2); border-radius: 6px; font-size: 0.8rem; cursor: pointer; font-weight: 700;"
              >
                🔄 Xóa trắng form
              </button>
            </div>

          </div>

        </div>

        <!-- MỤC GẬP MỞ NHANH: CÁC SẢN PHẨM VỪA NHẬP HÔM NAY (ĐỐI CHIẾU NHANH) -->
        ${myRecentToday.length > 0 ? `
          <div style="background: rgba(15, 23, 42, 0.7); border: 1px solid rgba(255, 255, 255, 0.08); border-radius: 8px; padding: 0.75rem 0.85rem;">
            <div style="font-size: 0.78rem; font-weight: 800; color: #94a3b8; display: flex; justify-content: space-between; align-items: center; margin-bottom: 0.5rem;">
              <span>📋 BẠN VỪA NHẬP HÔM NAY (${myRecentToday.length} SẢN PHẨM GẦN NHẤT)</span>
              <span style="font-size: 0.7rem; color: #64748b;">Chỉ hiện 4 sản phẩm gần đây</span>
            </div>
            <div style="display: flex; flex-direction: column; gap: 0.4rem;">
              ${myRecentToday.map((r, idx) => `
                <div style="background: #1e293b; padding: 0.5rem 0.65rem; border-radius: 6px; border: 1px solid rgba(255,255,255,0.06); display: flex; justify-content: space-between; align-items: center; font-size: 0.75rem; gap: 0.5rem;">
                  <div style="overflow: hidden; text-overflow: ellipsis; white-space: nowrap;">
                    <span style="color: #38bdf8; font-weight: 800; font-family: monospace;">${r.qrCode}</span>
                    <span style="color: #cbd5e1; margin-left: 0.35rem;">${r.model || ''}</span>
                    <span style="color: #f87171; margin-left: 0.35rem;">(${r.defectDesc || ''})</span>
                  </div>
                  <div style="display: flex; align-items: center; gap: 0.35rem; flex-shrink: 0;">
                    <span style="font-weight: 800; color: ${r.result === 'OK' ? '#34d399' : '#fbbf24'};">${r.result || 'OK'}</span>
                    ${isAuthorized ? (() => {
                      const isPendingDel = (s.deleteRequests || []).some(req => req.recordId === r.id && req.status === 'PENDING');
                      return `
                        <button type="button" onclick="window.handleEditInMobileDraft('${r.id}')" title="Sửa lại" style="background: none; border: none; color: #38bdf8; cursor: pointer; font-size: 0.85rem;">✏️</button>
                        ${isPendingDel ? `
                          <button type="button" onclick="window.handleShowPendingDeleteInfo('${r.id}')" style="background: rgba(245, 158, 11, 0.2); color: #fbbf24; border: 1px solid rgba(245, 158, 11, 0.5); border-radius: 4px; padding: 0.1rem 0.35rem; font-size: 0.68rem; font-weight: 800; cursor: pointer;" title="Đang chờ Admin phê duyệt xóa">⏳ Chờ duyệt xóa</button>
                        ` : `
                          <button type="button" onclick="window.handleDeleteRepairRecord('${r.id}')" title="Xóa bản ghi" style="background: none; border: none; color: #f87171; cursor: pointer; font-size: 0.85rem;">🗑️</button>
                        `}
                      `;
                    })() : ''}
                  </div>
                </div>
              `).join('')}
            </div>
          </div>
        ` : ''}

      </div>
    `;
  }

  // =========================================================================
  // CHỨC NĂNG 2: DÀNH CHO ADMIN & VIEWER (CHỈ SHOW DATA TỔNG HỢP & BÁO CÁO)
  // =========================================================================
  function renderAnalyticsBreakdownCard({ title, accentColor, items, totalCount, filterField, currentFilterVal, unitLabel = 'lượt', showUniqueCount = false, maxItems = 10, emptyText = 'Chưa có dữ liệu', extraFooterHtml = '' }) {
    const safeItems = Array.isArray(items) ? items : [];
    const visibleItems = safeItems.slice(0, maxItems);
    return `
      <div style="background: #0f172a; padding: 0.85rem; border-radius: 8px; border: 1px solid rgba(255,255,255,0.08); display: flex; flex-direction: column;">
        <div style="font-size: 0.78rem; font-weight: 800; color: ${accentColor}; margin-bottom: 0.6rem; display: flex; align-items: center; justify-content: space-between; gap: 0.35rem;">
          <span>${title}</span>
          <span style="font-size: 0.68rem; color: #94a3b8; font-weight: 600;">${safeItems.length} nhóm</span>
        </div>
        <div style="display: flex; flex-direction: column; gap: 0.48rem; max-height: 230px; overflow-y: auto; padding-right: 0.15rem;">
          ${visibleItems.length === 0 ? `<div style="font-size: 0.75rem; color: #64748b; font-style: italic;">${emptyText}</div>` : visibleItems.map((item, idx) => {
            const pct = totalCount > 0 ? Math.round((item.count / totalCount) * 100) : 0;
            const isSelected = filterField && currentFilterVal && currentFilterVal !== 'ALL' && currentFilterVal.toLowerCase() === item.name.toLowerCase();
            const canFilter = Boolean(filterField && item.name && item.name !== 'Chưa gán' && item.name !== 'Chưa chọn Model');
            const clickAttr = canFilter
              ? `onclick="window.handleFilterChange('${filterField}', ${isSelected ? `'ALL'` : `'${String(item.name).replace(/'/g, "\\'")}'`})"`
              : '';
            return `
              <div ${clickAttr} style="${canFilter ? 'cursor: pointer;' : ''} padding: 0.25rem 0.35rem; border-radius: 5px; background: ${isSelected ? 'rgba(56, 189, 248, 0.12)' : 'transparent'}; border: 1px solid ${isSelected ? 'rgba(56, 189, 248, 0.45)' : 'transparent'};" title="${canFilter ? 'Bấm để lọc nhanh theo mục này' : ''}">
                <div style="display: flex; justify-content: space-between; align-items: baseline; gap: 0.4rem; font-size: 0.74rem; margin-bottom: 0.18rem;">
                  <span style="color: #e2e8f0; font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;" title="${item.name}">
                    <span style="color: #64748b; font-size: 0.68rem; margin-right: 0.2rem;">#${idx + 1}</span>${item.name}
                  </span>
                  <span style="color: ${accentColor}; font-weight: 800; white-space: nowrap;">
                    ${item.count} ${unitLabel}${showUniqueCount && item.uniqueQrs ? ` <span style="color: #94a3b8; font-weight: 600;">(${item.uniqueQrs} mã QR)</span>` : ''} <span style="color: #94a3b8; font-weight: 600;">(${pct}%)</span>
                  </span>
                </div>
                <div style="height: 6px; background: rgba(255,255,255,0.09); border-radius: 3px; overflow: hidden;">
                  <div style="height: 100%; width: ${pct}%; background: ${accentColor}; border-radius: 3px;"></div>
                </div>
              </div>
            `;
          }).join('')}
        </div>
        ${extraFooterHtml}
      </div>
    `;
  }

  function normalizeLineKeyForMatch(rawLine) {
    const s = String(rawLine || '').trim();
    if (!s) return '';
    return s.replace(/^line\s+/i, '').trim().toUpperCase();
  }

  function toIsoDateSafe(dateVal) {
    if (!dateVal) return '';
    if (typeof dateVal === 'string') {
      const t = dateVal.trim();
      if (/^\d{4}-\d{2}-\d{2}$/.test(t)) return t;
      if (window.AppStore && typeof window.AppStore.toISODate === 'function') {
        const converted = window.AppStore.toISODate(t);
        if (/^\d{4}-\d{2}-\d{2}$/.test(converted || '')) return converted;
      }
      const m = t.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
      if (m) {
        const a = parseInt(m[1], 10);
        const b = parseInt(m[2], 10);
        const y = m[3];
        const mm = a > 12 ? b : a;
        const dd = a > 12 ? a : b;
        return `${y}-${String(mm).padStart(2, '0')}-${String(dd).padStart(2, '0')}`;
      }
    }
    return '';
  }

  function getMasterSchedulePeriodIso() {
    let mFrom = '';
    let mTo = '';
    if (window.AppStore) {
      mFrom = toIsoDateSafe(window.AppStore.fromDate);
      mTo = toIsoDateSafe(window.AppStore.toDate);
      if ((!mFrom || !mTo) && typeof window.AppStore.getFactoryWeekRange === 'function') {
        const fw = window.AppStore.getFactoryWeekRange();
        if (fw) {
          if (!mFrom) mFrom = toIsoDateSafe(fw.fromDate || fw.from);
          if (!mTo) mTo = toIsoDateSafe(fw.toDate || fw.to);
        }
      }
    }
    return { fromDate: mFrom, toDate: mTo };
  }

  function getActiveWorkingLinesFromCapacityPlan() {
    const daySet = new Set();
    const nightSet = new Set();
    const addToSet = (arr, targetSet) => {
      if (!Array.isArray(arr)) return;
      arr.forEach(item => {
        const key = normalizeLineKeyForMatch(item);
        if (key && key !== 'NONE') targetSet.add(key);
      });
    };
    if (window.AppStore) {
      addToSet(window.AppStore.simWorkingLinesDay, daySet);
      addToSet(window.AppStore.simWorkingLinesNight, nightSet);
      if (daySet.size === 0 && window.AppStore.completedPlanLatest) {
        addToSet(window.AppStore.completedPlanLatest.workingLinesDay, daySet);
      }
      if (nightSet.size === 0 && window.AppStore.completedPlanLatest) {
        addToSet(window.AppStore.completedPlanLatest.workingLinesNight, nightSet);
      }
    }
    return { daySet, nightSet };
  }

  function computeMasterShiftProductionTotals(fromIso, toIso, selectedStage) {
    const res = {
      hasData: false,
      planDay: 0,
      factDay: 0,
      planNight: 0,
      factNight: 0,
      dailyByIso: {}
    };
    if (!window.AppStore || typeof window.AppStore.getStageDailySummaries !== 'function') return res;
    if (!fromIso || !toIso) return res;

    try {
      const stageArg = (selectedStage && selectedStage !== 'ALL') ? selectedStage : 'ALL';
      const summary = window.AppStore.getStageDailySummaries({
        fromDate: fromIso,
        toDate: toIso,
        shiftFilter: 'ALL',
        stageFilter: stageArg
      });
      const list = (summary && Array.isArray(summary.summaries)) ? summary.summaries : [];
      list.forEach(stObj => {
        (stObj.daily || []).forEach(d => {
          const iso = toIsoDateSafe(d.date);
          const pd = Number(d.planDay || 0);
          const fd = Number(d.factDay || 0);
          const pn = Number(d.planNight || 0);
          const fn = Number(d.factNight || 0);
          res.planDay += pd;
          res.factDay += fd;
          res.planNight += pn;
          res.factNight += fn;
          if (iso) {
            if (!res.dailyByIso[iso]) {
              res.dailyByIso[iso] = { planDay: 0, factDay: 0, planNight: 0, factNight: 0 };
            }
            res.dailyByIso[iso].planDay += pd;
            res.dailyByIso[iso].factDay += fd;
            res.dailyByIso[iso].planNight += pn;
            res.dailyByIso[iso].factNight += fn;
          }
        });
      });
      res.hasData = (res.planDay + res.factDay + res.planNight + res.factNight) > 0;
    } catch (e) {}
    return res;
  }

  function buildLineShiftManagementSection(s, filtered) {
    const masterPeriod = getMasterSchedulePeriodIso();
    const effFrom = s.selectedDate || s.fromDate || masterPeriod.fromDate || '';
    const effTo = s.selectedDate || s.toDate || masterPeriod.toDate || '';
    const isUsingCustomRange = Boolean(s.selectedDate || s.fromDate || s.toDate);

    const { daySet: capDayLines, nightSet: capNightLines } = getActiveWorkingLinesFromCapacityPlan();
    const masterProd = computeMasterShiftProductionTotals(effFrom, effTo, s.selectedStage);

    // 1. Tổng hợp lỗi theo từng Line × Ca (Ngày / Đêm)
    const lineStatsMap = new Map();
    const ensureLineRow = (displayLine) => {
      const cleanName = String(displayLine || '').trim() || 'Chưa gán Line';
      const normKey = normalizeLineKeyForMatch(cleanName) || '__UNASSIGNED__';
      if (!lineStatsMap.has(normKey)) {
        lineStatsMap.set(normKey, {
          key: normKey,
          line: cleanName,
          stages: new Set(),
          dayTotal: 0,
          dayPending: 0,
          dayOk: 0,
          dayScrap: 0,
          nightTotal: 0,
          nightPending: 0,
          nightOk: 0,
          nightScrap: 0,
          total: 0,
          qrSet: new Set(),
          defectMap: {},
          runningDay: capDayLines.has(normKey),
          runningNight: capNightLines.has(normKey)
        });
      }
      return lineStatsMap.get(normKey);
    };

    // 2. Tổng hợp lỗi theo từng Ngày × Ca sản xuất
    const dateShiftMap = new Map();

    filtered.forEach(r => {
      const prodMeta = resolveRecordProductionDateShift(r);
      const isNight = prodMeta.shift === 'NIGHT';
      const isPending = isPendingRepairRecord(r);
      const isScrap = r.result === 'NG' || r.result === 'Hủy (Scrap)' || r.result === 'Hủy' || r.status === 'Hủy (Scrap)';
      const isOk = !isPending && !isScrap;
      const qrNorm = (r.qrCode || '').trim().toLowerCase();
      const defectLabel = (r.defectDesc || 'Khác').trim() || 'Khác';

      const row = ensureLineRow(r.line);
      if (r.stage) row.stages.add(r.stage);
      row.total += 1;
      if (qrNorm) row.qrSet.add(qrNorm);
      row.defectMap[defectLabel] = (row.defectMap[defectLabel] || 0) + 1;
      if (isNight) {
        row.nightTotal += 1;
        if (isPending) row.nightPending += 1;
        else if (isScrap) row.nightScrap += 1;
        else if (isOk) row.nightOk += 1;
      } else {
        row.dayTotal += 1;
        if (isPending) row.dayPending += 1;
        else if (isScrap) row.dayScrap += 1;
        else if (isOk) row.dayOk += 1;
      }

      const dKey = prodMeta.prodDate || 'Chưa rõ ngày';
      if (!dateShiftMap.has(dKey)) {
        dateShiftMap.set(dKey, {
          date: dKey,
          dayTotal: 0,
          dayPending: 0,
          dayOk: 0,
          dayScrap: 0,
          dayLines: {},
          nightTotal: 0,
          nightPending: 0,
          nightOk: 0,
          nightScrap: 0,
          nightLines: {}
        });
      }
      const dEntry = dateShiftMap.get(dKey);
      const lineLbl = row.line;
      if (isNight) {
        dEntry.nightTotal += 1;
        if (isPending) dEntry.nightPending += 1;
        else if (isScrap) dEntry.nightScrap += 1;
        else if (isOk) dEntry.nightOk += 1;
        dEntry.nightLines[lineLbl] = (dEntry.nightLines[lineLbl] || 0) + 1;
      } else {
        dEntry.dayTotal += 1;
        if (isPending) dEntry.dayPending += 1;
        else if (isScrap) dEntry.dayScrap += 1;
        else if (isOk) dEntry.dayOk += 1;
        dEntry.dayLines[lineLbl] = (dEntry.dayLines[lineLbl] || 0) + 1;
      }
    });

    // Bổ sung các Line đang được bố trí chạy bên Lập Kế Hoạch Sản Xuất (dù 0 lỗi) để theo dõi tập trung
    const allCapRunningKeys = new Set([...capDayLines, ...capNightLines]);
    allCapRunningKeys.forEach(normKey => {
      if (!lineStatsMap.has(normKey)) {
        const displayName = /^(HT\s|LINE\s|SUPPORT)/i.test(normKey) ? normKey : `Line ${normKey}`;
        ensureLineRow(displayName);
      }
    });

    const lineRows = Array.from(lineStatsMap.values()).sort((a, b) => {
      if (b.total !== a.total) return b.total - a.total;
      const aActive = (a.runningDay || a.runningNight) ? 1 : 0;
      const bActive = (b.runningDay || b.runningNight) ? 1 : 0;
      if (bActive !== aActive) return bActive - aActive;
      return a.line.localeCompare(b.line, 'vi', { numeric: true });
    });

    const grandDay = lineRows.reduce((acc, x) => acc + x.dayTotal, 0);
    const grandDayPending = lineRows.reduce((acc, x) => acc + x.dayPending, 0);
    const grandNight = lineRows.reduce((acc, x) => acc + x.nightTotal, 0);
    const grandNightPending = lineRows.reduce((acc, x) => acc + x.nightPending, 0);
    const grandTotal = grandDay + grandNight;

    const dayRatePct = masterProd.factDay > 0 ? ((grandDay / masterProd.factDay) * 100).toFixed(2) : null;
    const nightRatePct = masterProd.factNight > 0 ? ((grandNight / masterProd.factNight) * 100).toFixed(2) : null;
    const totalFact = masterProd.factDay + masterProd.factNight;
    const totalRatePct = totalFact > 0 ? ((grandTotal / totalFact) * 100).toFixed(2) : null;

    const dateRows = Array.from(dateShiftMap.values()).sort((a, b) => b.date.localeCompare(a.date)).slice(0, 14);
    const formatVnDate = (iso) => {
      if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return iso || '--';
      const [y, m, d] = iso.split('-');
      return `${d}/${m}/${y}`;
    };

    const periodBadgeText = isUsingCustomRange
      ? (s.selectedDate
          ? `Ngày ${formatVnDate(s.selectedDate)}`
          : `${s.fromDate ? formatVnDate(s.fromDate) : '...'} ➔ ${s.toDate ? formatVnDate(s.toDate) : '...'}`)
      : (masterPeriod.fromDate && masterPeriod.toDate
          ? `Tất cả ngày (Đối chiếu KH Tổng Thể: ${formatVnDate(masterPeriod.fromDate)} ➔ ${formatVnDate(masterPeriod.toDate)})`
          : 'Tất cả thời gian');

    return `
      <!-- CÔNG CỤ QUẢN LÝ LỖI SỬA CHỮA THEO TỪNG LINE & TỪNG CA SẢN XUẤT (ĐỒNG BỘ KẾ HOẠCH TỔNG THỂ & LẬP KẾ HOẠCH) -->
      <div id="lineShiftManagementPanel" style="background: var(--bg-surface, #1e293b); border: 1px solid rgba(56, 189, 248, 0.35); border-radius: 8px; padding: 0.9rem 1.1rem;">
        <div style="display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 0.55rem; margin-bottom: 0.7rem;">
          <div>
            <div style="font-size: 0.84rem; font-weight: 900; color: #38bdf8; text-transform: uppercase; display: flex; align-items: center; gap: 0.45rem; flex-wrap: wrap;">
              <span>🏭 QUẢN LÝ LỖI SỬA CHỮA THEO TỪNG LINE &amp; TỪNG CA SẢN XUẤT</span>
              <span style="font-size: 0.7rem; font-weight: 700; text-transform: none; background: rgba(56, 189, 248, 0.14); color: #7dd3fc; border: 1px solid rgba(56, 189, 248, 0.35); padding: 0.12rem 0.5rem; border-radius: 4px;">
                📅 ${periodBadgeText}
              </span>
            </div>
            <div style="font-size: 0.72rem; color: #94a3b8; margin-top: 0.16rem;">
              Đồng bộ ca/kíp trực từ Kế hoạch tổng thể &amp; Line chạy từ Lập kế hoạch sản xuất • Bấm vào từng ô để lọc bảng chi tiết • Ô cảnh báo đỏ = Line có lịch làm việc nhưng chưa có dữ liệu sửa chữa.
            </div>
          </div>

          <div style="display: flex; align-items: center; gap: 0.4rem; flex-wrap: wrap;">
            <!-- Công cụ chọn Từ ngày -> Đến ngày ngay tại bảng ma trận -->
            <div style="display: inline-flex; align-items: center; gap: 0.3rem; background: #0f172a; border: 1px solid rgba(56, 189, 248, 0.4); border-radius: 6px; padding: 0.2rem 0.45rem;">
              <span style="font-size: 0.7rem; font-weight: 800; color: #38bdf8;">📅 Từ</span>
              <input
                type="date"
                id="matrixFromDateInput"
                value="${s.fromDate || s.selectedDate || '2026-12-01'}"
                onchange="window.handleProductHistoryDateRangeChange('fromDate', this.value)"
                style="padding: 0.2rem 0.35rem; font-size: 0.74rem; background: #1e293b; color: #f8fafc; border: 1px solid rgba(255,255,255,0.15); border-radius: 4px;"
                title="Chọn ngày bắt đầu theo dõi"
              />
              <span style="font-size: 0.7rem; font-weight: 800; color: #94a3b8;">➔ Đến</span>
              <input
                type="date"
                id="matrixToDateInput"
                value="${s.toDate || s.selectedDate || getTodayDateString()}"
                onchange="window.handleProductHistoryDateRangeChange('toDate', this.value)"
                style="padding: 0.2rem 0.35rem; font-size: 0.74rem; background: #1e293b; color: #f8fafc; border: 1px solid rgba(255,255,255,0.15); border-radius: 4px;"
                title="Chọn ngày kết thúc theo dõi"
              />
            </div>
            ${masterPeriod.fromDate && masterPeriod.toDate ? `
              <button
                type="button"
                onclick="window.handleProductHistoryDatePreset('MASTER')"
                style="padding: 0.3rem 0.6rem; font-size: 0.72rem; font-weight: 800; background: rgba(56, 189, 248, 0.18); color: #38bdf8; border: 1px solid rgba(56, 189, 248, 0.45); border-radius: 5px; cursor: pointer;"
                title="Áp dụng ngay khoảng ngày Từ ${formatVnDate(masterPeriod.fromDate)} đến ${formatVnDate(masterPeriod.toDate)} của Kế hoạch tổng thể"
              >
                🔗 Đồng bộ KH Tổng (${formatVnDate(masterPeriod.fromDate)}–${formatVnDate(masterPeriod.toDate)})
              </button>
            ` : ''}
            <button
              type="button"
              onclick="window.handleProductHistoryDatePreset('FROM_DEC1')"
              style="padding: 0.3rem 0.6rem; font-size: 0.72rem; font-weight: 700; background: rgba(16, 185, 129, 0.16); color: #34d399; border: 1px solid rgba(16, 185, 129, 0.45); border-radius: 5px; cursor: pointer;"
              title="Hiển thị bảng ma trận từ 01/12/2026 đến hôm nay"
            >
              📅 Từ 01/12 ➔ Nay
            </button>
            <button
              type="button"
              onclick="window.handleProductHistoryDatePreset('FACTORY_WEEK')"
              style="padding: 0.3rem 0.6rem; font-size: 0.72rem; font-weight: 700; background: rgba(139, 92, 246, 0.18); color: #c4b5fd; border: 1px solid rgba(139, 92, 246, 0.45); border-radius: 5px; cursor: pointer;"
            >
              📆 Tuần Nhà Máy
            </button>
          </div>
        </div>

        <!-- MA TRẬN QUẢN LÝ LỖI THEO KHU VỰC × NGÀY × CA (KÍP TRỰC TỪ 01/12 TRỞ ĐI) -->
        ${(() => {
          const MIN_MATRIX_ISO = '2026-12-01';
          const todayIso = getTodayDateString();
          const latestRecIso = dateRows.length > 0 && /^\d{4}-\d{2}-\d{2}$/.test(dateRows[0].date) ? dateRows[0].date : '';
          let matStart = MIN_MATRIX_ISO;
          let matEnd = todayIso >= MIN_MATRIX_ISO ? todayIso : MIN_MATRIX_ISO;
          if (masterPeriod.toDate && masterPeriod.toDate > matEnd) matEnd = masterPeriod.toDate;
          if (latestRecIso && latestRecIso > matEnd) matEnd = latestRecIso;

          if (s.selectedDate) {
            matStart = s.selectedDate >= MIN_MATRIX_ISO ? s.selectedDate : MIN_MATRIX_ISO;
            matEnd = matStart;
          } else if (s.fromDate || s.toDate) {
            matStart = (s.fromDate && s.fromDate >= MIN_MATRIX_ISO) ? s.fromDate : MIN_MATRIX_ISO;
            const targetEnd = s.toDate || masterPeriod.toDate || todayIso;
            matEnd = targetEnd >= matStart ? targetEnd : matStart;
          }

          // Tạo danh sách các ngày liên tiếp từ matStart -> matEnd (tối đa 62 ngày)
          const matrixDates = [];
          const [sy, sm, sd] = matStart.split('-').map(Number);
          const [ey, em, ed] = matEnd.split('-').map(Number);
          const curDt = new Date(sy, (sm || 1) - 1, sd || 1);
          const endDt = new Date(ey, (em || 1) - 1, ed || 1);
          const DAY_NAMES_VI = ['Chủ Nhật', 'Thứ 2', 'Thứ 3', 'Thứ 4', 'Thứ 5', 'Thứ 6', 'Thứ 7'];
          while (curDt <= endDt && matrixDates.length < 62) {
            const yy = curDt.getFullYear();
            const mm = curDt.getMonth() + 1;
            const dd = curDt.getDate();
            const iso = `${yy}-${String(mm).padStart(2, '0')}-${String(dd).padStart(2, '0')}`;
            const rot = (typeof window.getShiftRotation === 'function')
              ? window.getShiftRotation(iso)
              : { day: 'A', night: 'B', off: ['C', 'D'] };
            matrixDates.push({
              iso,
              shortDate: `${dd}/${mm}/${yy}`,
              weekday: DAY_NAMES_VI[curDt.getDay()],
              rot
            });
            curDt.setDate(curDt.getDate() + 1);
          }

          const STANDARD_AREAS = [
            { label: 'HT A', kip: 'A', normKey: 'HT A' },
            { label: 'Line 1A', kip: 'A', normKey: '1A' },
            { label: 'Line 2A', kip: 'A', normKey: '2A' },
            { label: 'Line 3A', kip: 'A', normKey: '3A' },
            { label: 'HT B', kip: 'B', normKey: 'HT B' },
            { label: 'Line 1B', kip: 'B', normKey: '1B' },
            { label: 'Line 2B', kip: 'B', normKey: '2B' },
            { label: 'Line 3B', kip: 'B', normKey: '3B' },
            { label: 'HT C', kip: 'C', normKey: 'HT C' },
            { label: 'Line 1C', kip: 'C', normKey: '1C' },
            { label: 'Line 2C', kip: 'C', normKey: '2C' },
            { label: 'Line 3C', kip: 'C', normKey: '3C' },
            { label: 'HT D', kip: 'D', normKey: 'HT D' },
            { label: 'Line 1D', kip: 'D', normKey: '1D' },
            { label: 'Line 2D', kip: 'D', normKey: '2D' },
            { label: 'Line 3D', kip: 'D', normKey: '3D' },
            { label: 'HT Common', kip: null, normKey: 'HT COMMON' },
            { label: 'Line Common', kip: null, normKey: 'COMMON' }
          ];
          const stdKeySet = new Set(STANDARD_AREAS.map(a => a.normKey));

          const resolveAreaNormKey = (rawLine) => {
            const norm = normalizeLineKeyForMatch(rawLine);
            if (!norm) return '__UNASSIGNED__';
            if (/^(?:HT|HARD\s*TEST)[\s\-_]*COMMON$/.test(norm)) return 'HT COMMON';
            if (norm.startsWith('SUPPORT') || norm.startsWith('COMMON')) return 'COMMON';
            const mHt = norm.match(/^(?:HT|HARD\s*TEST)[\s\-_]*([ABCD])$/);
            if (mHt) return `HT ${mHt[1]}`;
            const mAsm = norm.match(/^([123])[\s\-_]*([ABCD])$/);
            if (mAsm) return `${mAsm[1]}${mAsm[2]}`;
            return norm;
          };

          // Gom dữ liệu (tổng số lỗi / số chưa sửa) theo Khu Vực × Ngày × Ca (chỉ lấy >= 01/12/2026)
          const cellStats = {};
          const extraAreasMap = new Map();
          const colTotals = {};
          const rowTotals = {};

          filtered.forEach(r => {
            const prodMeta = resolveRecordProductionDateShift(r);
            const iso = prodMeta.prodDate || '';
            if (!iso || iso < matStart || iso > matEnd) return;
            const shift = prodMeta.shift === 'NIGHT' ? 'NIGHT' : 'DAY';
            const aKey = resolveAreaNormKey(r.line);
            const isPend = isPendingRepairRecord(r);

            if (!stdKeySet.has(aKey) && !extraAreasMap.has(aKey)) {
              extraAreasMap.set(aKey, {
                label: (r.line || '').trim() || 'Chưa gán Line',
                kip: null,
                normKey: aKey
              });
            }

            const ck = `${aKey}|||${iso}|||${shift}`;
            if (!cellStats[ck]) cellStats[ck] = { total: 0, pending: 0 };
            cellStats[ck].total += 1;
            if (isPend) cellStats[ck].pending += 1;

            const colK = `${iso}|||${shift}`;
            if (!colTotals[colK]) colTotals[colK] = { total: 0, pending: 0 };
            colTotals[colK].total += 1;
            if (isPend) colTotals[colK].pending += 1;

            if (!rowTotals[aKey]) rowTotals[aKey] = { total: 0, pending: 0 };
            rowTotals[aKey].total += 1;
            if (isPend) rowTotals[aKey].pending += 1;
          });

          const allMatrixAreas = [...STANDARD_AREAS, ...Array.from(extraAreasMap.values())];
          const grandMatTotal = Object.values(rowTotals).reduce((a, x) => a + x.total, 0);
          const grandMatPending = Object.values(rowTotals).reduce((a, x) => a + x.pending, 0);

          return `
            <div style="background: #0f172a; border: 1px solid rgba(56, 189, 248, 0.25); border-radius: 7px; overflow: hidden;">
              <div style="padding: 0.55rem 0.75rem; background: rgba(56, 189, 248, 0.1); border-bottom: 1px solid rgba(255,255,255,0.1); display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 0.45rem;">
                <span style="font-size: 0.76rem; font-weight: 800; color: #38bdf8;">
                  📋 BẢNG THEO DÕI SỐ LỖI THEO KHU VỰC × CA / KÍP TRỰC (TỪ ${formatVnDate(matStart)} ➔ ${formatVnDate(matEnd)} • ĐỊNH DẠNG: TỔNG LỖI / CHƯA SỬA)
                </span>
                <div style="display: flex; align-items: center; gap: 0.5rem; font-size: 0.68rem; color: #cbd5e1; flex-wrap: wrap;">
                  <span style="display: inline-flex; align-items: center; gap: 0.25rem;">
                    <span style="width: 11px; height: 11px; border-radius: 2px; background: rgba(251, 191, 36, 0.24); border: 1px solid rgba(251, 191, 36, 0.6); display: inline-block;"></span>
                    Ca Ngày làm việc
                  </span>
                  <span style="display: inline-flex; align-items: center; gap: 0.25rem;">
                    <span style="width: 11px; height: 11px; border-radius: 2px; background: rgba(139, 92, 246, 0.25); border: 1px solid rgba(167, 139, 250, 0.6); display: inline-block;"></span>
                    Ca Đêm làm việc
                  </span>
                  <span style="display: inline-flex; align-items: center; gap: 0.25rem;">
                    <span style="width: 11px; height: 11px; border-radius: 2px; background: rgba(239, 68, 68, 0.26); border: 1.5px solid #f87171; display: inline-block;"></span>
                    <span style="color: #fca5a5; font-weight: 700;">⚠️ Chưa có dữ liệu sửa chữa</span>
                  </span>
                  <span style="display: inline-flex; align-items: center; gap: 0.25rem;">
                    <span style="width: 11px; height: 11px; border-radius: 2px; background: #070b14; border: 1px solid rgba(71, 85, 105, 0.6); display: inline-block;"></span>
                    Kíp nghỉ làm
                  </span>
                </div>
              </div>

              <div style="overflow-x: auto; max-height: 520px;">
                <table id="lineShiftKipMatrixTable" style="width: 100%; border-collapse: separate; border-spacing: 0; font-size: 0.75rem; min-width: ${Math.max(660, 240 + matrixDates.length * 190)}px;">
                  <thead style="position: sticky; top: 0; z-index: 4;">
                    <!-- HÀNG 1: NGÀY + TỔNG (ĐÓNG BĂNG) + THỨ (KÍP NGÀY / KÍP ĐÊM) -->
                    <tr style="background: #1e293b;">
                      <th style="position: sticky; left: 0; z-index: 6; background: #1e293b; padding: 0.45rem 0.65rem; text-align: left; color: #f8fafc; font-weight: 800; border: 1px solid rgba(148, 163, 184, 0.25); width: 132px; min-width: 132px; max-width: 132px; box-sizing: border-box;">
                        Ngày
                      </th>
                      <th rowspan="2" data-frozen-total-col="1" style="position: sticky; left: 132px; z-index: 6; padding: 0.45rem 0.55rem; text-align: center; color: #38bdf8; font-weight: 900; border: 1px solid rgba(148, 163, 184, 0.25); border-right: 2px solid rgba(56, 189, 248, 0.45); background: #172554; width: 102px; min-width: 102px; box-sizing: border-box; box-shadow: 3px 0 8px rgba(0, 0, 0, 0.35);">
                        Tổng<br><span style="font-size: 0.63rem; color: #93c5fd; font-weight: 600;">Lỗi / Chưa sửa</span>
                      </th>
                      ${matrixDates.map(d => `
                        <th colspan="2" style="padding: 0.4rem 0.5rem; text-align: center; color: #f8fafc; font-weight: 800; border: 1px solid rgba(148, 163, 184, 0.25); background: #1e293b;">
                          <div onclick="window.handleQuickFilterLineShift('ALL', 'ALL', '${d.iso}')" style="cursor: pointer; font-size: 0.78rem; color: #38bdf8;" title="Bấm lọc riêng ngày ${d.shortDate}">
                            ${d.shortDate}
                          </div>
                          <div style="font-size: 0.69rem; color: #cbd5e1; font-weight: 700; margin-top: 0.08rem;">
                            ${d.weekday} (${d.rot.day}/${d.rot.night})
                          </div>
                        </th>
                      `).join('')}
                    </tr>
                    <!-- HÀNG 2: KHU VỰC + NGÀY - KÍP X / ĐÊM - KÍP Y -->
                    <tr style="background: #162033;">
                      <th style="position: sticky; left: 0; z-index: 6; background: #162033; padding: 0.4rem 0.65rem; text-align: left; color: #cbd5e1; font-weight: 800; border: 1px solid rgba(148, 163, 184, 0.25); width: 132px; min-width: 132px; max-width: 132px; box-sizing: border-box;">
                        Khu Vực
                      </th>
                      ${matrixDates.map(d => {
                        const dayProd = masterProd.dailyByIso[d.iso];
                        return `
                          <th
                            onclick="window.handleQuickFilterLineShift('ALL', 'DAY', '${d.iso}')"
                            style="cursor: pointer; padding: 0.36rem 0.4rem; text-align: center; color: #fbbf24; font-weight: 800; border: 1px solid rgba(148, 163, 184, 0.25); min-width: 95px; background: rgba(251, 191, 36, 0.08);"
                            title="Bấm lọc Ca Ngày - Kíp ${d.rot.day} (${d.shortDate})"
                          >
                            <div>Ngày - Kíp ${d.rot.day}</div>
                            ${dayProd && dayProd.factDay > 0 ? `<div style="font-size:0.61rem;color:#94a3b8;font-weight:600;">Fact ${dayProd.factDay.toLocaleString('vi-VN')}</div>` : ''}
                          </th>
                          <th
                            onclick="window.handleQuickFilterLineShift('ALL', 'NIGHT', '${d.iso}')"
                            style="cursor: pointer; padding: 0.36rem 0.4rem; text-align: center; color: #c4b5fd; font-weight: 800; border: 1px solid rgba(148, 163, 184, 0.25); min-width: 95px; background: rgba(139, 92, 246, 0.1);"
                            title="Bấm lọc Ca Đêm - Kíp ${d.rot.night} (${d.shortDate})"
                          >
                            <div>Đêm - Kíp ${d.rot.night}</div>
                            ${dayProd && dayProd.factNight > 0 ? `<div style="font-size:0.61rem;color:#94a3b8;font-weight:600;">Fact ${dayProd.factNight.toLocaleString('vi-VN')}</div>` : ''}
                          </th>
                        `;
                      }).join('')}
                    </tr>
                  </thead>
                  <tbody>
                    ${allMatrixAreas.map(area => {
                      const escapedLabel = area.label.replace(/'/g, "\\'");
                      const isRowSel = s.selectedLine === area.label;
                      const rt = rowTotals[area.normKey] || { total: 0, pending: 0 };
                      const kipBadgeColor = area.kip === 'A' ? '#38bdf8' : (area.kip === 'B' ? '#34d399' : (area.kip === 'C' ? '#c4b5fd' : (area.kip === 'D' ? '#fbbf24' : '#94a3b8')));

                      return `
                        <tr style="background: ${isRowSel ? 'rgba(56, 189, 248, 0.12)' : 'transparent'};">
                          <td
                            onclick="window.handleQuickFilterLineShift('${escapedLabel}', 'ALL', '')"
                            style="position: sticky; left: 0; z-index: 3; background: ${isRowSel ? '#172e4a' : '#111827'}; padding: 0.42rem 0.6rem; font-weight: 800; color: #f8fafc; border: 1px solid rgba(148, 163, 184, 0.22); white-space: nowrap; cursor: pointer; width: 132px; min-width: 132px; max-width: 132px; box-sizing: border-box;"
                            title="Bấm lọc toàn bộ lỗi của ${area.label}"
                          >
                            <div style="display: flex; align-items: center; justify-content: space-between; gap: 0.35rem;">
                              <span>${area.label}</span>
                              ${area.kip ? `<span style="font-size: 0.6rem; font-weight: 800; color: ${kipBadgeColor}; opacity: 0.85;">Kíp ${area.kip}</span>` : ''}
                            </div>
                          </td>
                          <td
                            onclick="window.handleQuickFilterLineShift('${escapedLabel}', 'ALL', '')"
                            data-frozen-total-cell="1"
                            style="position: sticky; left: 132px; z-index: 3; cursor: pointer; padding: 0.42rem 0.5rem; text-align: center; border: 1px solid ${rt.total === 0 ? 'rgba(248, 113, 113, 0.65)' : 'rgba(148, 163, 184, 0.25)'}; border-right: 2px solid rgba(56, 189, 248, 0.4); background: ${rt.total === 0 ? '#2b161d' : (isRowSel ? '#1b3556' : '#14223d')}; font-family: monospace; font-weight: 900; white-space: nowrap; width: 102px; min-width: 102px; box-sizing: border-box; box-shadow: 3px 0 8px rgba(0, 0, 0, 0.35);"
                            title="Tổng ${area.label}: ${rt.total} lỗi / ${rt.pending} chưa sửa"
                          >
                            ${rt.total > 0
                              ? `<span style="color: #38bdf8;">${rt.total}</span> <span style="color: #64748b;">/</span> <span style="color: ${rt.pending > 0 ? '#f87171' : '#34d399'};">${rt.pending}</span>`
                              : `<span style="color: #fca5a5; font-size: 0.72rem;" title="Khu vực này chưa có dữ liệu sửa chữa trong giai đoạn đang chọn">⚠️ 0 / 0</span>`}
                          </td>
                          ${matrixDates.map(d => {
                            const isKipOff = Boolean(area.kip && Array.isArray(d.rot.off) && d.rot.off.includes(area.kip));
                            const renderShiftCell = (shiftKey) => {
                              const shiftKip = shiftKey === 'DAY' ? d.rot.day : d.rot.night;
                              const isActiveWork = !area.kip || area.kip === shiftKip;
                              const st = cellStats[`${area.normKey}|||${d.iso}|||${shiftKey}`] || { total: 0, pending: 0 };

                              if (isKipOff) {
                                return `
                                  <td
                                    ${st.total > 0 ? `onclick="window.handleQuickFilterLineShift('${escapedLabel}', '${shiftKey}', '${d.iso}')"` : ''}
                                    data-cell-state="off"
                                    style="padding: 0.36rem 0.4rem; text-align: center; border: 1px solid rgba(71, 85, 105, 0.32); background: #070b14; color: #475569; ${st.total > 0 ? 'cursor: pointer;' : ''}"
                                    title="${area.label} (Kíp ${area.kip}) nghỉ làm ngày ${d.shortDate}${st.total > 0 ? ` • Ghi nhận ${st.total} lỗi / ${st.pending} chưa sửa` : ''}"
                                  >
                                    ${st.total > 0 ? `<span style="font-size: 0.7rem; color: #94a3b8; font-weight: 700;">${st.total} / <span style="color:${st.pending > 0 ? '#f87171' : '#34d399'};">${st.pending}</span></span>` : '&nbsp;'}
                                  </td>
                                `;
                              }

                              if (!isActiveWork) {
                                return `
                                  <td
                                    ${st.total > 0 ? `onclick="window.handleQuickFilterLineShift('${escapedLabel}', '${shiftKey}', '${d.iso}')"` : ''}
                                    data-cell-state="other-shift"
                                    style="padding: 0.36rem 0.4rem; text-align: center; border: 1px solid rgba(148, 163, 184, 0.18); background: rgba(15, 23, 42, 0.55); ${st.total > 0 ? 'cursor: pointer;' : ''}"
                                    title="${area.label} làm ${area.kip === d.rot.day ? 'Ca Ngày' : 'Ca Đêm'} ngày ${d.shortDate}${st.total > 0 ? ` • Phát sinh ca này: ${st.total} / ${st.pending}` : ''}"
                                  >
                                    ${st.total > 0 ? `<span style="font-size: 0.73rem; font-weight: 700; color: #cbd5e1;">${st.total} / <span style="color:${st.pending > 0 ? '#f87171' : '#34d399'};">${st.pending}</span></span>` : '&nbsp;'}
                                  </td>
                                `;
                              }

                              if (st.total === 0) {
                                return `
                                  <td
                                    onclick="window.handleQuickFilterLineShift('${escapedLabel}', '${shiftKey}', '${d.iso}')"
                                    data-cell-state="working-empty-warn"
                                    style="cursor: pointer; padding: 0.36rem 0.4rem; text-align: center; border: 1.5px solid rgba(248, 113, 113, 0.72); background: rgba(239, 68, 68, 0.2); font-family: monospace;"
                                    title="⚠️ CẢNH BÁO: ${area.label} (${shiftKey === 'DAY' ? 'Ca Ngày' : 'Ca Đêm'} - Kíp ${shiftKip}, ${d.shortDate}) có lịch làm việc nhưng CHƯA CÓ dữ liệu sửa chữa!"
                                  >
                                    <span style="display: inline-flex; align-items: center; gap: 0.2rem; color: #fca5a5; font-weight: 900; font-size: 0.74rem; background: rgba(220, 38, 38, 0.28); border: 1px solid rgba(248, 113, 113, 0.65); padding: 0.05rem 0.32rem; border-radius: 4px;">
                                      ⚠️ 0 / 0
                                    </span>
                                  </td>
                                `;
                              }

                              const activeBg = shiftKey === 'DAY'
                                ? 'rgba(251, 191, 36, 0.16)'
                                : 'rgba(139, 92, 246, 0.18)';
                              const numColor = shiftKey === 'DAY' ? '#fbbf24' : '#c4b5fd';
                              return `
                                <td
                                  onclick="window.handleQuickFilterLineShift('${escapedLabel}', '${shiftKey}', '${d.iso}')"
                                  data-cell-state="working"
                                  style="cursor: pointer; padding: 0.36rem 0.4rem; text-align: center; border: 1px solid rgba(148, 163, 184, 0.25); background: ${activeBg}; font-family: monospace;"
                                  title="${area.label} • ${shiftKey === 'DAY' ? 'Ca Ngày' : 'Ca Đêm'} (Kíp ${shiftKip}) ngày ${d.shortDate}: ${st.total} tổng lỗi / ${st.pending} chưa sửa (Bấm để lọc)"
                                >
                                  <span style="font-weight: 900; font-size: 0.8rem; color: ${numColor};">${st.total}</span> <span style="color: #64748b;">/</span> <span style="font-weight: 900; font-size: 0.8rem; color: ${st.pending > 0 ? '#f87171' : '#34d399'};">${st.pending}</span>
                                </td>
                              `;
                            };
                            return renderShiftCell('DAY') + renderShiftCell('NIGHT');
                          }).join('')}
                        </tr>
                      `;
                    }).join('')}
                    <!-- HÀNG TỔNG CỘNG -->
                    <tr style="background: #172554; font-weight: 900;">
                      <td style="position: sticky; left: 0; z-index: 3; background: #172554; padding: 0.45rem 0.6rem; color: #f8fafc; border: 1px solid rgba(148, 163, 184, 0.3); width: 132px; min-width: 132px; max-width: 132px; box-sizing: border-box;">
                        TỔNG CỘNG
                      </td>
                      <td style="position: sticky; left: 132px; z-index: 3; background: #172554; padding: 0.45rem 0.5rem; text-align: center; border: 1px solid rgba(148, 163, 184, 0.3); border-right: 2px solid rgba(56, 189, 248, 0.45); font-family: monospace; color: #38bdf8; width: 102px; min-width: 102px; box-sizing: border-box; box-shadow: 3px 0 8px rgba(0, 0, 0, 0.35);">
                        ${grandMatTotal} / <span style="color: ${grandMatPending > 0 ? '#f87171' : '#34d399'};">${grandMatPending}</span>
                      </td>
                      ${matrixDates.map(d => {
                        const td = colTotals[`${d.iso}|||DAY`] || { total: 0, pending: 0 };
                        const tn = colTotals[`${d.iso}|||NIGHT`] || { total: 0, pending: 0 };
                        return `
                          <td style="padding: 0.45rem 0.4rem; text-align: center; border: 1px solid rgba(148, 163, 184, 0.3); font-family: monospace; color: #fbbf24;">
                            ${td.total} / <span style="color: ${td.pending > 0 ? '#f87171' : '#34d399'};">${td.pending}</span>
                          </td>
                          <td style="padding: 0.45rem 0.4rem; text-align: center; border: 1px solid rgba(148, 163, 184, 0.3); font-family: monospace; color: #c4b5fd;">
                            ${tn.total} / <span style="color: ${tn.pending > 0 ? '#f87171' : '#34d399'};">${tn.pending}</span>
                          </td>
                        `;
                      }).join('')}
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>
          `;
        })()}
      </div>
    `;
  }

  function renderAggregatedSummaryView(s, activeVer, isAuthorized, currentUserName, currentUserRole) {
    const filtered = getFilteredRecords();
    const kpi = computeSummaryKpis(filtered);
    const analytics = computeAnalyticsData(filtered);
    const qrOccMap = buildQrOccurrenceCountMap(s.records);
    const repairersList = Array.from(new Set(s.records.map(r => r.repairer).filter(Boolean))).sort();
    const lineFilterOptions = Array.from(new Set([
      ...LINE_OPTIONS,
      ...s.records.map(r => (r.line || '').trim()).filter(Boolean)
    ]));
    const issueAreaSeenLower = new Set();
    const issueAreaFilterOptions = [];
    [
      ...ISSUE_AREA_OPTIONS,
      ...s.records.map(r => resolveRecordIssueArea(r)).filter(v => v && v !== '--')
    ].forEach(area => {
      const lower = String(area).trim().toLowerCase();
      if (!lower || issueAreaSeenLower.has(lower)) return;
      issueAreaSeenLower.add(lower);
      issueAreaFilterOptions.push(String(area).trim());
    });

    return `
      <div style="display: flex; flex-direction: column; gap: 0.85rem;">

        <!-- HEADER VÀ CÁC NÚT XUẤT BÁO CÁO -->
        <div style="display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 0.75rem; background: var(--bg-surface, #1e293b); padding: 0.85rem 1.15rem; border-radius: 8px; border: 1px solid rgba(139, 92, 246, 0.35);">
          <div>
            <div style="font-weight: 900; font-size: 1.05rem; color: #a78bfa; display: flex; align-items: center; gap: 0.5rem; flex-wrap: wrap;">
              <span>📊 TỔNG HỢP &amp; PHÂN TÍCH LỊCH SỬ SỬA CHỮA (ADMIN &amp; VIEWER)</span>
              <span class="badge" style="background: rgba(59, 130, 246, 0.2); color: #60a5fa; border: 1px solid rgba(59, 130, 246, 0.4); font-size: 0.725rem; padding: 0.15rem 0.5rem; border-radius: 4px; font-weight: 800;">
                Phiên bản ${activeVer}
              </span>
            </div>
            <div style="font-size: 0.78rem; color: #94a3b8; margin-top: 0.2rem;">
              Dữ liệu được thu thập từ các lượt quét mã QR &amp; ghi nhận lỗi của các user -> Tự động tổng hợp và sẵn sàng export sheet Repair history.
            </div>
          </div>

          <div style="display: flex; align-items: center; gap: 0.5rem; flex-wrap: wrap;">
            ${currentUserRole === 'admin' ? `
            <button
              type="button"
              class="btn btn-secondary"
              onclick="window.handleOpenAdminDeleteApprovalModal()"
              style="font-weight: 800; display: inline-flex; align-items: center; gap: 0.35rem; padding: 0.5rem 0.85rem; border-radius: 6px; background: ${(s.deleteRequests || []).some(r => r.status === 'PENDING') ? 'linear-gradient(135deg, #ef4444, #dc2626)' : 'rgba(239, 68, 68, 0.15)'}; color: ${(s.deleteRequests || []).some(r => r.status === 'PENDING') ? '#fff' : '#f87171'}; border: 1px solid rgba(239, 68, 68, 0.45); cursor: pointer; box-shadow: ${(s.deleteRequests || []).some(r => r.status === 'PENDING') ? '0 4px 12px rgba(239, 68, 68, 0.4)' : 'none'};"
              title="Xem và xét duyệt các yêu cầu xin xóa dữ liệu sản phẩm lỗi từ KTV"
            >
              <span>🔔</span>
              <span>Duyệt Xin Xóa (${(s.deleteRequests || []).filter(r => r.status === 'PENDING').length})</span>
            </button>
            ` : ''}
            <button
              type="button"
              class="btn btn-primary"
              onclick="window.handleOpenSummaryQrLookupModal(true)"
              style="font-weight: 800; display: inline-flex; align-items: center; gap: 0.35rem; padding: 0.5rem 0.9rem; border-radius: 6px; background: linear-gradient(135deg, #0284c7, #0369a1); color: #fff; border: 1px solid #38bdf8; cursor: pointer; box-shadow: 0 3px 10px rgba(2, 132, 199, 0.35);"
              title="Quét Camera / Ảnh / Nhập mã QR để kiểm tra nhanh đã được input trong tab Tổng hợp hay chưa"
            >
              <span>📷 Quét QR Tra Cứu</span>
            </button>
            <button
              type="button"
              class="btn btn-secondary"
              onclick="window.handleExportRepairCsv()"
              style="font-weight: 800; display: inline-flex; align-items: center; gap: 0.35rem; padding: 0.5rem 0.85rem; border-radius: 6px; background: rgba(16, 185, 129, 0.15); color: #34d399; border: 1px solid rgba(16, 185, 129, 0.45); cursor: pointer;"
              title="Xuất file CSV chuẩn format sheet Repair history"
            >
              <span>📤 Xuất Sheet 'Repair history'</span>
            </button>
            <button
              type="button"
              class="btn btn-secondary"
              onclick="window.handleCopyRepairClipboard()"
              style="font-weight: 800; display: inline-flex; align-items: center; gap: 0.35rem; padding: 0.5rem 0.85rem; border-radius: 6px; background: rgba(245, 158, 11, 0.15); color: #fbbf24; border: 1px solid rgba(245, 158, 11, 0.45); cursor: pointer;"
              title="Copy dữ liệu để mở Google Sheets và dán vào sheet Repair history"
            >
              <span>📋 Copy Cho Sheet Repair history</span>
            </button>
            <button
              type="button"
              class="btn btn-secondary"
              onclick="window.handleReloadProductHistory()"
              title="Tải lại dữ liệu mới nhất từ máy chủ"
              style="padding: 0.5rem 0.75rem; border-radius: 6px; background: rgba(148, 163, 184, 0.15); color: #cbd5e1; border: 1px solid rgba(148, 163, 184, 0.35); cursor: pointer;"
            >
              <span>🔄 Làm mới</span>
            </button>
            <button
              type="button"
              class="btn btn-primary"
              onclick="window.switchProductHistorySubView('input')"
              style="font-weight: 800; padding: 0.5rem 0.85rem; border-radius: 6px; background: #0284c7; color: #fff; border: none; cursor: pointer;"
            >
              <span>📱 Mở Màn Hình Nhập Data</span>
            </button>
          </div>
        </div>

        <!-- BỘ LỌC DỮ LIỆU ĐA CHIỀU (ĐƯA LÊN TRÊN CÙNG) -->
        <div style="background: var(--bg-surface, #1e293b); padding: 0.85rem 1rem; border-radius: 8px; border: 1px solid rgba(56, 189, 248, 0.28);">
          <div style="font-size: 0.8rem; font-weight: 800; color: #38bdf8; text-transform: uppercase; margin-bottom: 0.65rem; display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 0.4rem;">
            <div style="display: flex; align-items: center; gap: 0.5rem; flex-wrap: wrap;">
              <span>🔍 Bộ Lọc Dữ Liệu Tổng Hợp (Công Đoạn / Ngày / Ca / Line / Model / KTV)</span>
              <span style="font-size: 0.69rem; font-weight: 700; text-transform: none; background: rgba(251, 191, 36, 0.14); color: #fbbf24; border: 1px solid rgba(251, 191, 36, 0.35); padding: 0.12rem 0.45rem; border-radius: 4px;" title="Mọi lượt quét từ 08:00 đến 20:00 thuộc Ca Ngày; từ 20:00 đến 08:00 sáng hôm sau thuộc Ca Đêm của ngày hôm trước">
                ⏰ Ca Ngày: 08:00–20:00 • Ca Đêm: 20:00–08:00 hôm sau
              </span>
            </div>
            <button type="button" class="btn btn-xs" onclick="window.handleResetProductHistoryFilters()" style="padding: 0.2rem 0.6rem; font-size: 0.725rem; background: rgba(148, 163, 184, 0.15); color: #cbd5e1; border: 1px solid rgba(148, 163, 184, 0.3); border-radius: 4px; cursor: pointer;">
              🔄 Xóa bộ lọc
            </button>
          </div>

          <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 0.65rem; align-items: end;">
            <!-- Công Đoạn -->
            <div>
              <label style="display: block; font-size: 0.72rem; font-weight: 700; color: #94a3b8; margin-bottom: 0.25rem;">Công Đoạn :</label>
              <select class="select-filter" onchange="window.handleFilterChange('selectedStage', this.value)" style="width: 100%; padding: 0.4rem 0.5rem; font-size: 0.8rem; background: #0f172a; color: #f8fafc; border: 1px solid rgba(255,255,255,0.15); border-radius: 6px;">
                <option value="ALL" ${s.selectedStage === 'ALL' ? 'selected' : ''}>-- Tất cả công đoạn --</option>
                ${STAGE_OPTIONS.map(opt => `<option value="${opt.value}" ${s.selectedStage === opt.value ? 'selected' : ''}>${opt.label}</option>`).join('')}
              </select>
            </div>

            <!-- Nơi Phát Sinh -->
            <div>
              <label style="display: block; font-size: 0.72rem; font-weight: 700; color: #2dd4bf; margin-bottom: 0.25rem;">Nơi Phát Sinh :</label>
              <select class="select-filter" onchange="window.handleFilterChange('selectedIssueArea', this.value)" style="width: 100%; padding: 0.4rem 0.5rem; font-size: 0.8rem; background: #0f172a; color: #2dd4bf; border: 1px solid rgba(45, 212, 191, 0.35); border-radius: 6px;">
                <option value="ALL" ${!s.selectedIssueArea || s.selectedIssueArea === 'ALL' ? 'selected' : ''}>-- Tất cả khu vực --</option>
                ${issueAreaFilterOptions.map(a => `<option value="${a.replace(/"/g, '&quot;')}" ${(s.selectedIssueArea || '').toLowerCase() === a.toLowerCase() ? 'selected' : ''}>${a}</option>`).join('')}
              </select>
            </div>

            <!-- Workcell -->
            <div>
              <label style="display: block; font-size: 0.72rem; font-weight: 700; color: #94a3b8; margin-bottom: 0.25rem;">Workcell :</label>
              <select class="select-filter" onchange="window.handleFilterChange('selectedWorkcell', this.value)" style="width: 100%; padding: 0.4rem 0.5rem; font-size: 0.8rem; background: #0f172a; color: #f8fafc; border: 1px solid rgba(255,255,255,0.15); border-radius: 6px;">
                <option value="ALL" ${s.selectedWorkcell === 'ALL' ? 'selected' : ''}>⭐ Tất cả xưởng</option>
                <option value="WCA" ${s.selectedWorkcell === 'WCA' ? 'selected' : ''}>🏢 Xưởng WCA</option>
                <option value="WCB" ${s.selectedWorkcell === 'WCB' ? 'selected' : ''}>🏭 Xưởng WCB</option>
              </select>
            </div>

            <!-- Khoảng Thời Gian Theo Giai Đoạn (Đồng bộ Kế Hoạch Tổng Thể) -->
            <div style="grid-column: span 2; min-width: 270px;">
              <label style="display: flex; align-items: center; justify-content: space-between; font-size: 0.72rem; font-weight: 700; color: #38bdf8; margin-bottom: 0.25rem; gap: 0.35rem;">
                <span>📅 Giai Đoạn (Từ ngày ➔ Đến ngày):</span>
                <span style="display: inline-flex; gap: 0.25rem;">
                  <button type="button" onclick="window.handleProductHistoryDatePreset('MASTER')" style="padding: 0.08rem 0.35rem; font-size: 0.65rem; font-weight: 800; background: rgba(56, 189, 248, 0.18); color: #38bdf8; border: 1px solid rgba(56, 189, 248, 0.45); border-radius: 4px; cursor: pointer;" title="Đồng bộ giai đoạn theo Kế Hoạch Tổng Thể">🔗 KH Tổng</button>
                  <button type="button" onclick="window.handleProductHistoryDatePreset('FACTORY_WEEK')" style="padding: 0.08rem 0.35rem; font-size: 0.65rem; font-weight: 700; background: rgba(139, 92, 246, 0.18); color: #c4b5fd; border: 1px solid rgba(139, 92, 246, 0.4); border-radius: 4px; cursor: pointer;" title="Lọc theo tuần nhà máy (Thứ 5 ➔ Thứ 4)">Tuần NM</button>
                  <button type="button" onclick="window.handleProductHistoryDatePreset('TODAY')" style="padding: 0.08rem 0.35rem; font-size: 0.65rem; font-weight: 700; background: rgba(16, 185, 129, 0.16); color: #34d399; border: 1px solid rgba(16, 185, 129, 0.4); border-radius: 4px; cursor: pointer;">Hôm nay</button>
                  <button type="button" onclick="window.handleProductHistoryDatePreset('ALL')" style="padding: 0.08rem 0.35rem; font-size: 0.65rem; font-weight: 700; background: rgba(148, 163, 184, 0.16); color: #cbd5e1; border: 1px solid rgba(148, 163, 184, 0.35); border-radius: 4px; cursor: pointer;">Tất cả</button>
                </span>
              </label>
              <div style="display: flex; align-items: center; gap: 0.35rem;">
                <input type="date" id="prhFromDateInput" value="${s.fromDate || s.selectedDate || ''}" onchange="window.handleProductHistoryDateRangeChange('fromDate', this.value)" style="flex: 1; padding: 0.38rem 0.45rem; font-size: 0.78rem; background: #0f172a; color: #f8fafc; border: 1px solid rgba(56, 189, 248, 0.35); border-radius: 6px;" title="Từ ngày sản xuất">
                <span style="color: #64748b; font-size: 0.75rem; font-weight: 700;">➔</span>
                <input type="date" id="prhToDateInput" value="${s.toDate || s.selectedDate || ''}" onchange="window.handleProductHistoryDateRangeChange('toDate', this.value)" style="flex: 1; padding: 0.38rem 0.45rem; font-size: 0.78rem; background: #0f172a; color: #f8fafc; border: 1px solid rgba(56, 189, 248, 0.35); border-radius: 6px;" title="Đến ngày sản xuất">
              </div>
            </div>

            <!-- Ca -->
            <div>
              <label style="display: block; font-size: 0.72rem; font-weight: 700; color: #94a3b8; margin-bottom: 0.25rem;">Ca :</label>
              <select class="select-filter" onchange="window.handleFilterChange('selectedShift', this.value)" style="width: 100%; padding: 0.4rem 0.5rem; font-size: 0.8rem; background: #0f172a; color: #f8fafc; border: 1px solid rgba(255,255,255,0.15); border-radius: 6px;">
                <option value="ALL" ${s.selectedShift === 'ALL' ? 'selected' : ''}>-- Cả 2 Ca --</option>
                <option value="DAY" ${s.selectedShift === 'DAY' ? 'selected' : ''}>☀️ Ca Ngày</option>
                <option value="NIGHT" ${s.selectedShift === 'NIGHT' ? 'selected' : ''}>🌙 Ca Đêm</option>
              </select>
            </div>

            <!-- Line -->
            <div>
              <label style="display: block; font-size: 0.72rem; font-weight: 700; color: #94a3b8; margin-bottom: 0.25rem;">Line :</label>
              <select class="select-filter" onchange="window.handleFilterChange('selectedLine', this.value)" style="width: 100%; padding: 0.4rem 0.5rem; font-size: 0.8rem; background: #0f172a; color: #f8fafc; border: 1px solid rgba(255,255,255,0.15); border-radius: 6px;">
                <option value="ALL" ${s.selectedLine === 'ALL' ? 'selected' : ''}>-- Tất cả các Line --</option>
                ${lineFilterOptions.map(l => `<option value="${l}" ${s.selectedLine === l ? 'selected' : ''}>${l}</option>`).join('')}
              </select>
            </div>

            <!-- Model -->
            <div>
              <label style="display: block; font-size: 0.72rem; font-weight: 700; color: #94a3b8; margin-bottom: 0.25rem;">Model :</label>
              <input type="text" placeholder="Tìm theo Model..." value="${s.selectedModel === 'ALL' ? '' : s.selectedModel}" oninput="window.handleFilterChange('selectedModel', this.value || 'ALL')" style="width: 100%; padding: 0.38rem 0.5rem; font-size: 0.8rem; background: #0f172a; color: #f8fafc; border: 1px solid rgba(255,255,255,0.15); border-radius: 6px;">
            </div>

            <!-- Người Sửa Chữa -->
            <div>
              <label style="display: block; font-size: 0.72rem; font-weight: 700; color: #94a3b8; margin-bottom: 0.25rem;">Người Sửa Chữa :</label>
              <select class="select-filter" onchange="window.handleFilterChange('selectedRepairer', this.value)" style="width: 100%; padding: 0.4rem 0.5rem; font-size: 0.8rem; background: #0f172a; color: #f8fafc; border: 1px solid rgba(255,255,255,0.15); border-radius: 6px;">
                <option value="ALL" ${s.selectedRepairer === 'ALL' ? 'selected' : ''}>-- Tất cả KTV --</option>
                ${repairersList.map(rep => `<option value="${rep}" ${s.selectedRepairer === rep ? 'selected' : ''}>${rep}</option>`).join('')}
              </select>
            </div>

            <!-- Kết Quả -->
            <div>
              <label style="display: block; font-size: 0.72rem; font-weight: 700; color: #94a3b8; margin-bottom: 0.25rem;">Kết Quả :</label>
              <select class="select-filter" onchange="window.handleFilterChange('selectedResult', this.value)" style="width: 100%; padding: 0.4rem 0.5rem; font-size: 0.8rem; background: #0f172a; color: #f8fafc; border: 1px solid rgba(255,255,255,0.15); border-radius: 6px;">
                <option value="ALL" ${s.selectedResult === 'ALL' ? 'selected' : ''}>-- Tất cả kết quả --</option>
                <option value="Đang sửa" ${s.selectedResult === 'Đang sửa' ? 'selected' : ''}>🔧 Đang sửa</option>
                <option value="OK" ${s.selectedResult === 'OK' ? 'selected' : ''}>✅ OK (Đạt)</option>
                <option value="Chờ linh kiện" ${s.selectedResult === 'Chờ linh kiện' ? 'selected' : ''}>⏳ Chờ linh kiện</option>
                <option value="Hủy (Scrap)" ${s.selectedResult === 'Hủy (Scrap)' ? 'selected' : ''}>🗑️ Hủy (Scrap)</option>
                <option value="NG" ${s.selectedResult === 'NG' ? 'selected' : ''}>❌ NG</option>
              </select>
            </div>
          </div>
        </div>

        <!-- THẺ KPI TỔNG QUAN -->
        <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(185px, 1fr)); gap: 0.65rem;">
          <div style="background: var(--bg-surface, #1e293b); padding: 0.85rem 1rem; border-radius: 8px; border: 1px solid rgba(255, 255, 255, 0.08);">
            <div style="font-size: 0.72rem; color: #94a3b8; font-weight: 700; text-transform: uppercase;">TỔNG LƯỢT SỬA CHỮA</div>
            <div style="font-size: 1.65rem; font-weight: 900; color: #38bdf8; margin-top: 0.2rem;">
              ${kpi.total} <span style="font-size: 0.8rem; color: #94a3b8; font-weight: 500;">lượt</span>
            </div>
          </div>

          <div style="background: var(--bg-surface, #1e293b); padding: 0.85rem 1rem; border-radius: 8px; border: 1px solid rgba(255, 255, 255, 0.08);">
            <div style="font-size: 0.72rem; color: #94a3b8; font-weight: 700; text-transform: uppercase;">MÃ QR SẢN PHẨM DUY NHẤT</div>
            <div style="font-size: 1.65rem; font-weight: 900; color: #a78bfa; margin-top: 0.2rem;">
              ${kpi.uniqueQrs} <span style="font-size: 0.8rem; color: #94a3b8; font-weight: 500;">mã</span>
            </div>
          </div>

          <div style="background: var(--bg-surface, #1e293b); padding: 0.85rem 1rem; border-radius: 8px; border: 1px solid rgba(255, 255, 255, 0.08);">
            <div style="font-size: 0.72rem; color: #94a3b8; font-weight: 700; text-transform: uppercase;">SỬA THÀNH CÔNG (OK / INPUT LINE)</div>
            <div style="font-size: 1.65rem; font-weight: 900; color: #34d399; margin-top: 0.2rem;">
              ${kpi.okCount} <span style="font-size: 0.8rem; color: #94a3b8; font-weight: 500;">sản phẩm</span>
            </div>
          </div>

          <div
            id="kpiPendingRepairsCard"
            role="button"
            tabindex="0"
            onclick="window.handleClickPendingKpiCard()"
            onmouseover="this.style.transform='translateY(-1px)'; this.style.borderColor='rgba(251, 191, 36, 0.85)';"
            onmouseout="this.style.transform='none'; this.style.borderColor='${kpi.pendingCount > 0 ? 'rgba(251, 191, 36, 0.5)' : 'rgba(255, 255, 255, 0.08)'}';"
            title="${kpi.pendingCount > 0 ? 'Bấm để mở ngay chi tiết & mã QR sản phẩm đang sửa' : 'Hiện không có sản phẩm đang sửa'}"
            style="background: var(--bg-surface, #1e293b); padding: 0.85rem 1rem; border-radius: 8px; border: 1.5px solid ${kpi.pendingCount > 0 ? 'rgba(251, 191, 36, 0.5)' : 'rgba(255, 255, 255, 0.08)'}; cursor: ${kpi.pendingCount > 0 ? 'pointer' : 'default'}; transition: all 0.15s;"
          >
            <div style="font-size: 0.72rem; color: #fbbf24; font-weight: 800; text-transform: uppercase; display: flex; align-items: center; justify-content: space-between; gap: 0.35rem;">
              <span>ĐANG SỬA / CHỜ LINH KIỆN</span>
              ${kpi.pendingCount > 0 ? `<span style="font-size: 0.65rem; background: rgba(251, 191, 36, 0.18); color: #fbbf24; padding: 0.08rem 0.38rem; border-radius: 99px; border: 1px solid rgba(251, 191, 36, 0.4);">👆 Xem QR</span>` : ''}
            </div>
            <div style="font-size: 1.65rem; font-weight: 900; color: #fbbf24; margin-top: 0.2rem;">
              ${kpi.pendingCount} <span style="font-size: 0.8rem; color: #94a3b8; font-weight: 500;">sản phẩm</span>
            </div>
            ${kpi.pendingCount > 0 ? `
              <div style="margin-top: 0.35rem; display: flex; flex-wrap: wrap; gap: 0.25rem;">
                ${kpi.pendingRecords.slice(0, 3).map(pr => `
                  <span style="font-family: monospace; font-size: 0.68rem; font-weight: 800; color: #fde68a; background: rgba(245, 158, 11, 0.16); border: 1px solid rgba(245, 158, 11, 0.35); padding: 0.08rem 0.38rem; border-radius: 4px;">
                    🔍 ${pr.qrCode || '--'}
                  </span>
                `).join('')}
                ${kpi.pendingRecords.length > 3 ? `<span style="font-size: 0.68rem; color: #94a3b8;">+${kpi.pendingRecords.length - 3} mã khác</span>` : ''}
              </div>
            ` : ''}
          </div>

          <div style="background: var(--bg-surface, #1e293b); padding: 0.85rem 1rem; border-radius: 8px; border: 1px solid rgba(255, 255, 255, 0.08);">
            <div style="font-size: 0.72rem; color: #94a3b8; font-weight: 700; text-transform: uppercase;">TỈ LỆ SỬA THÀNH CÔNG</div>
            <div style="font-size: 1.65rem; font-weight: 900; color: ${kpi.passRate >= 90 ? '#34d399' : '#fbbf24'}; margin-top: 0.2rem;">
              ${kpi.passRate}%
            </div>
          </div>
        </div>

        <!-- KHỐI TỔNG HỢP & PHÂN TÍCH DATA THEO 5 CHIỀU: CÔNG ĐOẠN / LINE / SỐ LƯỢNG SP LỖI / NGUYÊN NHÂN PHÁT SINH / NỘI DUNG LỖI -->
        <div style="background: var(--bg-surface, #1e293b); border: 1px solid rgba(139, 92, 246, 0.3); border-radius: 8px; padding: 1rem 1.15rem;">
          <div style="font-size: 0.825rem; font-weight: 800; color: #a78bfa; text-transform: uppercase; margin-bottom: 0.75rem; display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 0.5rem;">
            <span>📊 PHÂN TÍCH PHÂN BỐ DỮ LIỆU SỬA CHỮA (THEO CÔNG ĐOẠN / LINE / SẢN PHẨM LỖI / NGUYÊN NHÂN / NỘI DUNG LỖI)</span>
            <span style="font-size: 0.725rem; color: #94a3b8; font-weight: 500;">Dành cho Admin &amp; Quản lý chất lượng • Bấm vào dòng để lọc nhanh</span>
          </div>

          <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(240px, 1fr)); gap: 0.85rem;">
            ${renderAnalyticsBreakdownCard({
              title: '🔬 1. Theo Công Đoạn',
              accentColor: '#38bdf8',
              items: analytics.stageList,
              totalCount: kpi.total,
              filterField: 'selectedStage',
              currentFilterVal: s.selectedStage,
              unitLabel: 'SP',
              showUniqueCount: false
            })}

            ${renderAnalyticsBreakdownCard({
              title: '🏭 2. Theo Line',
              accentColor: '#34d399',
              items: analytics.lineList,
              totalCount: kpi.total,
              filterField: 'selectedLine',
              currentFilterVal: s.selectedLine,
              unitLabel: 'SP',
              showUniqueCount: false
            })}

            ${renderAnalyticsBreakdownCard({
              title: '📦 3. Theo Số Lượng Sản Phẩm Lỗi',
              accentColor: '#fbbf24',
              items: analytics.modelList,
              totalCount: kpi.total,
              filterField: 'selectedModel',
              currentFilterVal: s.selectedModel,
              unitLabel: 'lượt',
              showUniqueCount: true,
              maxItems: 12
            })}

            ${renderAnalyticsBreakdownCard({
              title: '🧩 4. Theo Nguyên Nhân Phát Sinh',
              accentColor: '#f87171',
              items: analytics.causeList,
              totalCount: kpi.total,
              filterField: null,
              unitLabel: 'lượt',
              showUniqueCount: false
            })}

            ${renderAnalyticsBreakdownCard({
              title: '⚠️ 5. Theo Nội Dung Lỗi',
              accentColor: '#fb923c',
              items: analytics.defectList,
              totalCount: kpi.total,
              filterField: 'selectedDefect',
              currentFilterVal: s.selectedDefect,
              unitLabel: 'lượt',
              showUniqueCount: true,
              maxItems: 15
            })}
          </div>

          <div style="margin-top: 0.75rem; padding-top: 0.65rem; border-top: 1px solid rgba(255,255,255,0.08); display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 0.6rem;">
            <div style="display: flex; align-items: center; gap: 0.5rem; flex-wrap: wrap;">
              <span style="font-size: 0.72rem; color: #94a3b8; font-weight: 700;">🏢 Workcell (V01):</span>
              <span style="font-size: 0.72rem; background: rgba(56, 189, 248, 0.14); color: #38bdf8; border: 1px solid rgba(56, 189, 248, 0.3); padding: 0.12rem 0.5rem; border-radius: 4px; font-weight: 800;">WCA: ${analytics.wcaCount} SP</span>
              <span style="font-size: 0.72rem; background: rgba(251, 191, 36, 0.14); color: #fbbf24; border: 1px solid rgba(251, 191, 36, 0.3); padding: 0.12rem 0.5rem; border-radius: 4px; font-weight: 800;">WCB: ${analytics.wcbCount} SP</span>
            </div>
            <div style="display: flex; align-items: center; gap: 0.35rem; flex-wrap: wrap;">
              <span style="font-size: 0.72rem; color: #94a3b8; font-weight: 700;">👤 KTV Tham Gia:</span>
              ${Object.entries(analytics.repairerMap).map(([rep, cnt]) => `
                <span style="font-size: 0.72rem; background: rgba(56, 189, 248, 0.15); color: #38bdf8; border: 1px solid rgba(56, 189, 248, 0.3); padding: 0.12rem 0.45rem; border-radius: 4px;">
                  ${rep}: <strong>${cnt}</strong>
                </span>
              `).join('')}
            </div>
          </div>
        </div>

        ${buildLineShiftManagementSection(s, filtered)}

        <!-- BẢNG LỊCH SỬ SỬA CHỮA CHI TIẾT (TỔNG HỢP) -->
        <div style="background: var(--bg-surface, #1e293b); border-radius: 8px; border: 1px solid rgba(255, 255, 255, 0.08); overflow: hidden;">
          <div style="padding: 0.75rem 1rem; border-bottom: 1px solid rgba(255, 255, 255, 0.08); display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 0.5rem;">
            <div style="font-weight: 800; font-size: 0.9rem; color: #f8fafc; display: flex; align-items: center; gap: 0.45rem; flex-wrap: wrap;">
              <span>📋 BẢNG LỊCH SỬ SỬA CHỮA CHI TIẾT</span>
              <span class="badge" style="background: rgba(56, 189, 248, 0.15); color: #38bdf8; font-size: 0.75rem; padding: 0.15rem 0.45rem; border-radius: 4px;">
                Hiển thị ${filtered.length} bản ghi
              </span>
              <span style="font-size: 0.7rem; color: #38bdf8; font-weight: 700; background: rgba(56, 189, 248, 0.1); border: 1px solid rgba(56, 189, 248, 0.3); padding: 0.12rem 0.45rem; border-radius: 4px;" title="Tự động ưu tiên các sản phẩm chưa xử lý xong lên đầu, sau đó sắp xếp mới nhất lên trên">
                ⇅ Ưu tiên: Chưa xử lý ➔ Mới nhất
              </span>
              ${s.lastSyncInfo ? `
                <span style="font-size: 0.7rem; color: #34d399; font-weight: 600; background: rgba(16, 185, 129, 0.12); border: 1px solid rgba(16, 185, 129, 0.3); padding: 0.12rem 0.45rem; border-radius: 4px;">
                  🔄 Đồng bộ: ${s.lastSyncInfo}
                </span>
              ` : ''}
              ${currentUserRole === 'admin' ? `
                <span style="font-size: 0.7rem; color: #fbbf24; font-weight: 700; background: rgba(245, 158, 11, 0.12); border: 1px solid rgba(245, 158, 11, 0.35); padding: 0.12rem 0.48rem; border-radius: 4px;">
                  📝 Admin: Tích chọn nhiều dòng để sửa / xóa hàng loạt hoặc chạm ô bất kỳ để sửa trực tiếp
                </span>
              ` : ''}
            </div>
            <div style="display: flex; align-items: center; gap: 0.45rem; flex-wrap: wrap;">
              ${s.scannedQrFilter ? `
                <span style="display: inline-flex; align-items: center; gap: 0.3rem; font-size: 0.72rem; font-weight: 800; background: rgba(56, 189, 248, 0.16); color: #38bdf8; border: 1px solid rgba(56, 189, 248, 0.5); padding: 0.22rem 0.5rem; border-radius: 5px;">
                  <span>🎯 Lọc QR:</span>
                  <span class="font-mono">${s.scannedQrFilter}</span>
                  <button type="button" onclick="window.handleClearScannedQrFilter()" style="background: none; border: none; color: #f87171; font-weight: 900; cursor: pointer; padding: 0 0.15rem;" title="Bỏ lọc QR này">✕</button>
                </span>
              ` : ''}
              <button
                type="button"
                onclick="window.handleOpenSummaryQrLookupModal(true)"
                style="padding: 0.35rem 0.65rem; font-size: 0.75rem; font-weight: 800; background: rgba(56, 189, 248, 0.16); color: #38bdf8; border: 1px solid rgba(56, 189, 248, 0.5); border-radius: 5px; cursor: pointer; display: inline-flex; align-items: center; gap: 0.3rem;"
                title="Quét QR kiểm tra đã được input hay chưa"
              >
                <span>📷 Scan Tra Cứu</span>
              </button>
              <input
                type="text"
                placeholder="Tìm nhanh trong bảng..."
                value="${s.searchKeyword}"
                oninput="window.handleFilterChange('searchKeyword', this.value)"
                style="padding: 0.35rem 0.75rem; font-size: 0.775rem; background: #0f172a; color: #f8fafc; border: 1px solid rgba(255,255,255,0.15); border-radius: 4px; min-width: 220px;"
              />
            </div>
          </div>

          ${currentUserRole === 'admin' ? renderAdminBatchEditToolbar(filtered, issueAreaFilterOptions, lineFilterOptions, repairersList) : ''}

          <!-- THANH XÁC NHẬN SẢN PHẨM LỖI CỦA LD / GLD (THỜI GIAN QUY ĐỊNH LINH HOẠT DO ADMIN CÀI ĐẶT) -->
          ${(() => {
            const winMs = getLdConfirmWindowMs();
            const winLbl = formatLdConfirmWindowLabel();
            const winCompact = formatLdConfirmWindowLabel(null, true);
            const lockEnabled = isLdConfirmLockEnabled();
            const isAdminOnly = getCurrentUserRole() === 'admin';
            const unconfFiltered = filtered.filter(r => r && !r.ldConfirmed);
            const pendingToday = getPendingUnconfirmedTodayRecords();
            const overdueToday = pendingToday.filter(r => getRecordAgeMsForLdGate(r) >= winMs);
            const canConfirm = canUserConfirmRepair();
            const presets = [
              { m: 30, label: '30p' },
              { m: 60, label: '1h' },
              { m: 120, label: '2h' },
              { m: 180, label: '3h' },
              { m: 240, label: '4h' },
              { m: 360, label: '6h' },
              { m: 480, label: '8h' },
              { m: 720, label: '12h' }
            ];
            return `
              <div id="ldGldConfirmToolbar" style="display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 0.55rem; padding: 0.55rem 0.95rem; background: ${overdueToday.length > 0 && lockEnabled ? 'rgba(239,68,68,0.14)' : 'rgba(15,23,42,0.85)'}; border-bottom: 1px solid ${overdueToday.length > 0 && lockEnabled ? 'rgba(239,68,68,0.45)' : 'rgba(56,189,248,0.22)'}; font-size: 0.78rem;">
                <div style="display: flex; flex-wrap: wrap; align-items: center; gap: 0.5rem;">
                  <span style="font-weight: 900; color: #38bdf8;">🎖️ XÁC NHẬN LD / GLD (QUY ĐỊNH ${winLbl.toUpperCase()}):</span>
                  <span style="padding: 0.14rem 0.55rem; border-radius: 999px; font-weight: 800; background: ${!lockEnabled ? 'rgba(245,158,11,0.18)' : (overdueToday.length > 0 ? 'rgba(239,68,68,0.25)' : 'rgba(16,185,129,0.16)')}; color: ${!lockEnabled ? '#fbbf24' : (overdueToday.length > 0 ? '#fca5a5' : '#34d399')}; border: 1px solid ${!lockEnabled ? 'rgba(245,158,11,0.5)' : (overdueToday.length > 0 ? '#ef4444' : 'rgba(16,185,129,0.4)')};">
                    ${!lockEnabled ? `🔓 Tắt khóa (Chỉ cảnh báo • ${overdueToday.length} SP quá ${winCompact})` : (overdueToday.length > 0 ? `🔴 ${overdueToday.length} SP quá ${winCompact} (Đang khóa nhập mới)` : `🟢 Không có SP quá ${winCompact}`)}
                  </span>
                  <span style="color: #fbbf24; font-weight: 700;">⏳ Chờ XN hôm nay: ${pendingToday.length} • Trong bảng lọc: ${unconfFiltered.length}</span>
                </div>
                <div style="display: flex; flex-wrap: wrap; align-items: center; gap: 0.4rem;">
                  ${isAdminOnly ? `
                    <button id="btnAdminLdConfirmSettings" type="button" onclick="window.togglePrhLdConfirmConfigPanel()" style="padding: 0.3rem 0.75rem; border-radius: 6px; border: 1px solid rgba(245,158,11,0.6); background: ${_ldConfirmPanelOpen ? 'rgba(245,158,11,0.32)' : 'rgba(245,158,11,0.16)'}; color: #fbbf24; font-weight: 800; font-size: 0.74rem; cursor: pointer;">
                      ⚙️ Cài đặt thời gian XN (${winCompact})
                    </button>
                  ` : ''}
                  ${canConfirm && pendingToday.length > 0 ? `
                    <button type="button" onclick="window.handleBulkConfirmRepairsByLdGld('TODAY')" style="padding: 0.3rem 0.75rem; border-radius: 6px; border: 1px solid #34d399; background: #059669; color: #fff; font-weight: 800; font-size: 0.74rem; cursor: pointer;">
                      ✅ ${getLdGateRoleLabel()} Xác Nhận Hôm Nay (${pendingToday.length})
                    </button>
                  ` : ''}
                  ${canConfirm && unconfFiltered.length > 0 ? `
                    <button type="button" onclick="window.handleBulkConfirmRepairsByLdGld('FILTERED')" style="padding: 0.3rem 0.75rem; border-radius: 6px; border: 1px solid #38bdf8; background: rgba(2,132,199,0.3); color: #e0f2fe; font-weight: 800; font-size: 0.74rem; cursor: pointer;">
                      ✅ Xác Nhận Bảng Lọc (${unconfFiltered.length})
                    </button>
                  ` : ''}
                </div>
              </div>
              ${isAdminOnly && _ldConfirmPanelOpen ? `
                <div id="prhLdConfirmConfigPanel" style="padding: 0.75rem 0.95rem; background: rgba(15,23,42,0.94); border-bottom: 1.5px solid rgba(245,158,11,0.55); display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 0.65rem; font-size: 0.78rem;">
                  <div style="display: flex; flex-wrap: wrap; align-items: center; gap: 0.55rem;">
                    <span style="font-weight: 900; color: #fbbf24;">⚙️ ADMIN CÀI ĐẶT THỜI GIAN QUY ĐỊNH XÁC NHẬN LD / GLD:</span>
                    <label style="display: inline-flex; align-items: center; gap: 0.35rem; cursor: pointer; font-weight: 800; color: ${_ldConfirmDraftEnabled ? '#34d399' : '#f87171'}; padding: 0.22rem 0.55rem; border-radius: 6px; border: 1px solid ${_ldConfirmDraftEnabled ? 'rgba(16,185,129,0.45)' : 'rgba(239,68,68,0.45)'}; background: ${_ldConfirmDraftEnabled ? 'rgba(16,185,129,0.12)' : 'rgba(239,68,68,0.12)'};">
                      <input id="prhLdConfirmEnabledCheckbox" type="checkbox" ${_ldConfirmDraftEnabled ? 'checked' : ''} onchange="window.handlePrhLdConfirmDraftInput('enabled', this.checked)" />
                      ${_ldConfirmDraftEnabled ? '🔒 Bật khóa nhập mới khi quá hạn' : '🔓 Tạm tắt khóa (Chỉ cảnh báo)'}
                    </label>
                    <div style="display: inline-flex; flex-wrap: wrap; align-items: center; gap: 0.28rem;">
                      ${presets.map(p => `
                        <button type="button" onclick="window.setPrhLdConfirmPresetMinutes(${p.m})" style="padding: 0.22rem 0.5rem; border-radius: 5px; font-size: 0.73rem; font-weight: 800; cursor: pointer; border: 1px solid ${Number(_ldConfirmDraftMinutes) === p.m ? '#38bdf8' : 'rgba(148,163,184,0.35)'}; background: ${Number(_ldConfirmDraftMinutes) === p.m ? 'rgba(2,132,199,0.38)' : 'rgba(30,41,59,0.8)'}; color: ${Number(_ldConfirmDraftMinutes) === p.m ? '#ffffff' : '#cbd5e1'};">
                          ${p.label}
                        </button>
                      `).join('')}
                    </div>
                    <div style="display: inline-flex; align-items: center; gap: 0.35rem;">
                      <span style="color: #94a3b8; font-weight: 700;">Tùy chỉnh:</span>
                      <input id="prhLdConfirmMinutesInput" type="number" min="5" max="1440" step="5" value="${Number(_ldConfirmDraftMinutes) || 120}" oninput="window.handlePrhLdConfirmDraftInput('minutes', this.value)" style="width: 74px; padding: 0.24rem 0.45rem; border-radius: 6px; border: 1px solid rgba(56,189,248,0.55); background: #0f172a; color: #38bdf8; font-family: monospace; font-weight: 900; text-align: right; font-size: 0.8rem;" />
                      <span style="color: #cbd5e1; font-weight: 700;">phút (${formatLdConfirmWindowLabel(_ldConfirmDraftMinutes)})</span>
                    </div>
                  </div>
                  <div style="display: flex; flex-wrap: wrap; align-items: center; gap: 0.4rem;">
                    <button id="btnSavePrhLdConfirmConfig" type="button" onclick="window.savePrhLdConfirmConfig()" style="padding: 0.34rem 0.85rem; border-radius: 6px; border: 1px solid #34d399; background: #059669; color: #fff; font-weight: 900; font-size: 0.76rem; cursor: pointer;">
                      💾 Lưu &amp; Đồng Bộ Tất Cả User
                    </button>
                    <button type="button" onclick="window.togglePrhLdConfirmConfigPanel()" style="padding: 0.34rem 0.65rem; border-radius: 6px; border: 1px solid rgba(148,163,184,0.4); background: rgba(71,85,105,0.45); color: #e2e8f0; font-weight: 700; font-size: 0.75rem; cursor: pointer;">
                      ✕ Đóng
                    </button>
                  </div>
                </div>
              ` : ''}
            `;
          })()}

          <datalist id="inlineIssueAreaDatalist">
            ${issueAreaFilterOptions.map(a => `<option value="${a.replace(/"/g, '&quot;')}">`).join('')}
          </datalist>
          <datalist id="inlineLineDatalist">
            ${lineFilterOptions.map(l => `<option value="${l.replace(/"/g, '&quot;')}">`).join('')}
          </datalist>
          <datalist id="inlineRepairerDatalist">
            ${repairersList.map(rep => `<option value="${rep.replace(/"/g, '&quot;')}">`).join('')}
          </datalist>
          <datalist id="inlineDefectDatalist">
            ${Array.from(new Set([...COMMON_DEFECTS, ...s.records.map(x => x.defectDesc).filter(Boolean)])).map(d => `<option value="${String(d).replace(/"/g, '&quot;')}">`).join('')}
          </datalist>
          <datalist id="inlineCauseDatalist">
            ${Array.from(new Set([...COMMON_CAUSES, ...s.records.map(x => x.rootCause).filter(Boolean)])).map(c => `<option value="${String(c).replace(/"/g, '&quot;')}">`).join('')}
          </datalist>
          <datalist id="inlineActionDatalist">
            ${Array.from(new Set([...COMMON_ACTIONS, ...s.records.map(x => x.action).filter(Boolean)])).map(a => `<option value="${String(a).replace(/"/g, '&quot;')}">`).join('')}
          </datalist>

          <div style="overflow-x: auto; max-height: 640px;">
            <table class="table" style="width: 100%; border-collapse: collapse; font-size: 0.8rem;">
              <thead style="background: #0f172a; position: sticky; top: 0; z-index: 10; border-bottom: 1.5px solid rgba(255,255,255,0.15);">
                <tr>
                  ${currentUserRole === 'admin' ? `
                    <th style="padding: 0.6rem 0.4rem; text-align: center; width: 38px;">
                      <input
                        type="checkbox"
                        ${filtered.length > 0 && filtered.every(r => (s.selectedInlineRowIds || []).includes(r.id)) ? 'checked' : ''}
                        onchange="window.handleToggleAllFilteredInlineSelect(this.checked)"
                        title="Chọn / Bỏ chọn tất cả bản ghi đang hiển thị để sửa hoặc xóa hàng loạt"
                        style="width: 15px; height: 15px; cursor: pointer; accent-color: #f59e0b;"
                      />
                    </th>
                  ` : ''}
                  <th style="padding: 0.6rem 0.45rem; text-align: center; width: 45px; color: #94a3b8;">STT</th>
                  <th style="padding: 0.6rem 0.55rem; text-align: center; min-width: 120px; color: #2dd4bf;">Nơi Phát Sinh</th>
                  <th style="padding: 0.6rem 0.55rem; text-align: left; min-width: 190px; color: #f8fafc;">Model</th>
                  <th style="padding: 0.6rem 0.55rem; text-align: left; min-width: 165px; color: #38bdf8;">QR Code</th>
                  <th style="padding: 0.6rem 0.55rem; text-align: center; min-width: 110px; color: #c084fc;">Số Lần Phát Sinh</th>
                  <th style="padding: 0.6rem 0.55rem; text-align: left; min-width: 155px; color: #f87171;">Nội Dung Lỗi</th>
                  <th style="padding: 0.6rem 0.55rem; text-align: left; min-width: 155px; color: #fbbf24;">Nguyên Nhân</th>
                  <th style="padding: 0.6rem 0.55rem; text-align: left; min-width: 165px; color: #38bdf8;">Cách Xử Lý</th>
                  <th style="padding: 0.6rem 0.55rem; text-align: center; min-width: 90px; color: #34d399;">Kết Quả</th>
                  <th style="padding: 0.6rem 0.55rem; text-align: center; min-width: 95px; color: #38bdf8;">Hiện trạng</th>
                  <th style="padding: 0.6rem 0.55rem; text-align: center; min-width: 95px; color: #cbd5e1;">Công Đoạn</th>
                  <th style="padding: 0.6rem 0.55rem; text-align: center; min-width: 75px; color: #fbbf24;">Workcell</th>
                  <th style="padding: 0.6rem 0.55rem; text-align: center; min-width: 80px; color: #cbd5e1;">Line</th>
                  <th style="padding: 0.6rem 0.55rem; text-align: center; min-width: 110px; color: #cbd5e1;">Ngày / Ca</th>
                  <th style="padding: 0.6rem 0.55rem; text-align: center; min-width: 135px; color: #38bdf8;">TG Scan QR</th>
                  <th style="padding: 0.6rem 0.55rem; text-align: center; min-width: 155px; color: #34d399;">TG Sửa OK / Chuyển TT</th>
                  <th style="padding: 0.6rem 0.55rem; text-align: center; min-width: 120px; color: #f8fafc;">Người Sửa Chữa</th>
                  <th style="padding: 0.6rem 0.55rem; text-align: center; min-width: 145px; color: #c084fc;">Xác Nhận LD/GLD</th>
                  <th style="padding: 0.6rem 0.45rem; text-align: center; min-width: 90px; color: #94a3b8;">Hành Động</th>
                </tr>
              </thead>
              <tbody>
                ${filtered.length === 0 ? `
                  <tr>
                    <td colspan="${currentUserRole === 'admin' ? 20 : 19}" style="text-align: center; padding: 2.5rem; color: #94a3b8;">
                      <div style="font-size: 1.5rem; margin-bottom: 0.5rem;">🔍</div>
                      <div>Không tìm thấy bản ghi sửa chữa nào phù hợp</div>
                      <div style="font-size: 0.75rem; color: #64748b; margin-top: 0.25rem;">Thử điều chỉnh lại bộ lọc hoặc chuyển sang tab "Người Nhập Data" để ghi nhận mới</div>
                    </td>
                  </tr>
                ` : filtered.map((r, idx) => {
                  const isOk = (r.result === 'OK' || r.status === 'Input Line') && r.result !== 'Đang sửa' && r.status !== 'Đang sửa' && r.result !== 'Hủy (Scrap)';
                  const isPending = r.result === 'Đang sửa' || r.result === 'Chờ linh kiện' || r.status === 'Đang sửa' || r.status === 'Chờ test lại';
                  const isScrap = r.result === 'Hủy (Scrap)' || r.result === 'Hủy' || r.result === 'NG' || r.status === 'Hủy (Scrap)';
                  const resBg = isOk ? 'rgba(16, 185, 129, 0.15)' : (isPending ? 'rgba(245, 158, 11, 0.15)' : 'rgba(239, 68, 68, 0.15)');
                  const resColor = isOk ? '#34d399' : (isPending ? '#fbbf24' : '#f87171');
                  const wc = (r.workcell || 'WCA').toUpperCase();
                  const wcBg = wc === 'WCA' ? 'rgba(56, 189, 248, 0.15)' : 'rgba(245, 158, 11, 0.15)';
                  const wcColor = wc === 'WCA' ? '#38bdf8' : '#fbbf24';

                  const isStatusOk = r.status === 'Input Line';
                  const isStatusPending = r.status === 'Đang sửa' || r.status === 'Chờ test lại';
                  const isStatusScrap = r.status === 'Hủy (Scrap)' || r.status === 'Phế phẩm';
                  const statusBg = isStatusOk ? 'rgba(56, 189, 248, 0.1)' : (isStatusPending ? 'rgba(245, 158, 11, 0.15)' : 'rgba(239, 68, 68, 0.15)');
                  const statusColor = isStatusOk ? '#38bdf8' : (isStatusPending ? '#fbbf24' : '#f87171');

                  const scanRaw = r.scanTime || r.timestamp || '';
                  const scanParts = splitDateTimeDisplay(scanRaw);
                  const okRaw = r.completedTime || (isOk ? (r.statusUpdatedAt || r.timestamp || '') : (r.statusUpdatedAt && r.statusUpdatedAt !== scanRaw ? r.statusUpdatedAt : ''));
                  const okParts = splitDateTimeDisplay(okRaw);
                  const durLabel = (scanRaw && okRaw) ? formatRepairDuration(scanRaw, okRaw) : '';
                  const transitionText = r.statusTransition || (isOk ? 'Đang sửa ➔ Input Line' : (r.status || ''));

                  const qrNorm = (r.qrCode || '').trim().toLowerCase();
                  const occCount = qrNorm ? (qrOccMap[qrNorm] || 1) : 1;
                  const occBg = occCount >= 3 ? 'rgba(239, 68, 68, 0.18)' : (occCount === 2 ? 'rgba(245, 158, 11, 0.18)' : 'rgba(192, 132, 252, 0.14)');
                  const occColor = occCount >= 3 ? '#f87171' : (occCount === 2 ? '#fbbf24' : '#c084fc');

                  const explicitArea = (r.issueArea || '').trim();
                  const issueAreaLabel = resolveRecordIssueArea(r);
                  const areaBg = explicitArea ? 'rgba(45, 212, 191, 0.16)' : 'rgba(148, 163, 184, 0.12)';
                  const areaColor = explicitArea ? '#2dd4bf' : '#cbd5e1';
                  const areaBorder = explicitArea ? 'rgba(45, 212, 191, 0.4)' : 'rgba(148, 163, 184, 0.28)';

                  const prodMeta = resolveRecordProductionDateShift(r);
                  const isAdminUser = currentUserRole === 'admin';
                  const isRowChecked = isAdminUser && (s.selectedInlineRowIds || []).includes(r.id);
                  const isRowEditing = isAdminUser && (s.inlineEditingRowIds || []).includes(r.id);

                  if (isRowEditing) {
                    return renderAdminInlineEditableRow(r, idx, prodMeta, scanRaw, okRaw, qrOccMap, occBg, occColor, occCount, isRowChecked);
                  }

                  const cellEditAttr = (fieldKey) => isAdminUser
                    ? `onclick="window.handleStartInlineEditRow('${r.id}', '${fieldKey}')" title="Admin: Bấm để sửa trực tiếp ô này tại bảng" style-hover="editable"`
                    : '';
                  const cellEditCursor = isAdminUser ? 'cursor: pointer;' : '';

                  return `
                    <tr style="border-bottom: 1px solid rgba(255, 255, 255, 0.05); background: ${isRowChecked ? 'rgba(245, 158, 11, 0.08)' : 'transparent'}; transition: background 0.15s;" onmouseover="this.style.background='${isRowChecked ? 'rgba(245, 158, 11, 0.14)' : 'rgba(255,255,255,0.03)'}'" onmouseout="this.style.background='${isRowChecked ? 'rgba(245, 158, 11, 0.08)' : 'transparent'}'">
                      ${isAdminUser ? `
                        <td style="padding: 0.55rem 0.4rem; text-align: center;">
                          <input
                            type="checkbox"
                            ${isRowChecked ? 'checked' : ''}
                            onchange="window.handleToggleInlineRowSelect('${r.id}', this.checked)"
                            title="Chọn dòng này để sửa &amp; lưu hàng loạt"
                            style="width: 15px; height: 15px; cursor: pointer; accent-color: #f59e0b;"
                          />
                        </td>
                      ` : ''}
                      <td style="padding: 0.55rem 0.45rem; text-align: center; color: #94a3b8; font-weight: 700;">${idx + 1}</td>

                      <td ${cellEditAttr('issueArea')} style="padding: 0.55rem 0.55rem; text-align: center; ${cellEditCursor}">
                        <span style="display: inline-block; padding: 0.16rem 0.5rem; border-radius: 5px; font-size: 0.725rem; font-weight: 800; background: ${areaBg}; color: ${areaColor}; border: 1px solid ${areaBorder};" title="${isAdminUser ? 'Bấm để sửa Nơi Phát Sinh (Admin)' : (explicitArea ? 'Khu vực phát sinh được KTV chọn/nhập' : 'Mặc định theo công đoạn bản ghi')}">
                          ${explicitArea ? `📍 ${issueAreaLabel}` : issueAreaLabel}
                        </span>
                      </td>

                      <td ${cellEditAttr('model')} style="padding: 0.55rem 0.55rem; color: #f8fafc; font-weight: 600; ${cellEditCursor}">
                        <div>${r.model || 'Chưa chọn Model'}</div>
                        ${r.modelGroup ? `<div style="font-size: 0.7rem; color: #94a3b8;">Nhóm: ${r.modelGroup}</div>` : ''}
                      </td>

                      <td style="padding: 0.55rem 0.55rem;">
                        <button
                          type="button"
                          class="btn btn-xs"
                          onclick="window.handleOpenQrLifecycleModal('${encodeURIComponent(r.qrCode || '')}')"
                          style="font-family: monospace; font-size: 0.775rem; background: rgba(56, 189, 248, 0.12); color: #38bdf8; border: 1px solid rgba(56, 189, 248, 0.35); padding: 0.2rem 0.45rem; border-radius: 4px; cursor: pointer; display: inline-flex; align-items: center; gap: 0.3rem;"
                          title="Bấm để xem mã QR quét tra cứu &amp; toàn bộ lịch sử các lần sửa"
                        >
                          <span>${r.qrCode || '--'}</span>
                          <span style="font-size: 0.7rem; opacity: 0.85;">📱</span>
                        </button>
                      </td>

                      <td style="padding: 0.55rem 0.55rem; text-align: center;">
                        <button
                          type="button"
                          class="btn btn-xs"
                          onclick="window.handleOpenQrLifecycleModal('${encodeURIComponent(r.qrCode || '')}')"
                          style="font-size: 0.75rem; font-weight: 800; background: ${occBg}; color: ${occColor}; border: 1px solid ${occColor}55; padding: 0.18rem 0.55rem; border-radius: 99px; cursor: pointer;"
                          title="Mã QR này đã phát sinh ${occCount} lần (bấm để xem chi tiết)"
                        >
                          ${occCount} lần
                        </button>
                      </td>

                      <td ${cellEditAttr('defectDesc')} style="padding: 0.55rem 0.55rem; color: #f87171; font-weight: 600; ${cellEditCursor}">
                        <div>${r.defectDesc || '--'}</div>
                        ${(r.note || '').trim() ? `
                          <div style="margin-top: 0.22rem;">
                            <span style="display: inline-block; font-size: 0.67rem; font-weight: 800; padding: 0.1rem 0.38rem; border-radius: 4px; background: rgba(245, 158, 11, 0.16); color: #fbbf24; border: 1px solid rgba(245, 158, 11, 0.42);">
                              📌 ${(r.note || '').trim()}
                            </span>
                          </div>
                        ` : ''}
                      </td>

                      <td ${cellEditAttr('rootCause')} style="padding: 0.55rem 0.55rem; color: #fbbf24; ${cellEditCursor}">
                        ${r.rootCause || '<span style="color: #64748b; font-style: italic;">(Chưa xác định)</span>'}
                      </td>

                      <td ${cellEditAttr('action')} style="padding: 0.55rem 0.55rem; color: #38bdf8; ${cellEditCursor}">
                        ${r.action || '<span style="color: #64748b; font-style: italic;">(Đang xử lý)</span>'}
                      </td>

                      <td ${cellEditAttr('result')} style="padding: 0.55rem 0.55rem; text-align: center; ${cellEditCursor}">
                        <span style="display: inline-block; padding: 0.15rem 0.5rem; border-radius: 4px; font-weight: 800; font-size: 0.725rem; background: ${resBg}; color: ${resColor}; border: 1px solid ${resColor}55;">
                          ${r.result || 'OK'}
                        </span>
                      </td>

                      <td ${cellEditAttr('status')} style="padding: 0.55rem 0.55rem; text-align: center; ${cellEditCursor}">
                        <span style="display: inline-block; padding: 0.15rem 0.45rem; border-radius: 4px; font-size: 0.725rem; font-weight: 700; background: ${statusBg}; color: ${statusColor}; border: 1px solid ${statusColor}55;">
                          ${r.status || 'Đang sửa'}
                        </span>
                      </td>

                      <td ${cellEditAttr('stage')} style="padding: 0.55rem 0.55rem; text-align: center; color: #cbd5e1; font-weight: 600; ${cellEditCursor}">
                        ${r.stage || 'STAGE'}
                      </td>

                      <td ${cellEditAttr('workcell')} style="padding: 0.55rem 0.55rem; text-align: center; ${cellEditCursor}">
                        <span style="display: inline-block; padding: 0.15rem 0.45rem; border-radius: 4px; font-size: 0.725rem; font-weight: 800; background: ${wcBg}; color: ${wcColor}; border: 1px solid ${wcColor}55;">
                          ${wc}
                        </span>
                      </td>

                      <td ${cellEditAttr('line')} style="padding: 0.55rem 0.55rem; text-align: center; color: #cbd5e1; ${cellEditCursor}">
                        ${r.line || '--'}
                      </td>

                      <td ${cellEditAttr('date')} style="padding: 0.55rem 0.55rem; text-align: center; font-size: 0.725rem; ${cellEditCursor}" title="Quy luật Ca: Ngày 08:00–20:00, Đêm 20:00–08:00 hôm sau">
                        <div>${prodMeta.prodDate}</div>
                        <div style="color: #fbbf24; font-weight: 600;">${prodMeta.shiftName}</div>
                      </td>

                      <td ${cellEditAttr('scanTime')} style="padding: 0.55rem 0.55rem; text-align: center; font-size: 0.725rem; font-family: monospace; ${cellEditCursor}">
                        ${scanRaw ? `
                          <div style="color: #38bdf8; font-weight: 800;">📷 ${scanParts.timePart || scanParts.datePart}</div>
                          ${scanParts.timePart ? `<div style="color: #94a3b8; font-size: 0.68rem;">${scanParts.datePart}</div>` : ''}
                        ` : '<span style="color: #64748b;">--</span>'}
                      </td>

                      <td ${cellEditAttr('completedTime')} style="padding: 0.55rem 0.55rem; text-align: center; font-size: 0.725rem; ${cellEditCursor}">
                        ${okRaw && (!isPending || r.result === 'Chờ linh kiện' || r.status === 'Chờ test lại') ? `
                          <div style="font-family: monospace; color: ${isOk ? '#34d399' : (isScrap ? '#f87171' : '#fbbf24')}; font-weight: 800;">
                            ${isOk ? '✅' : (isScrap ? '🗑️' : '🔄')} ${okParts.timePart || okParts.datePart}
                          </div>
                          ${okParts.timePart ? `<div style="font-family: monospace; color: #94a3b8; font-size: 0.68rem;">${okParts.datePart}</div>` : ''}
                          ${durLabel ? `<div style="color: #38bdf8; font-size: 0.66rem; font-weight: 700; margin-top: 0.1rem;">⏱️ ${durLabel}</div>` : ''}
                          ${transitionText ? `<div style="color: #94a3b8; font-size: 0.64rem; opacity: 0.9;">${transitionText}</div>` : ''}
                        ` : `
                          <div style="color: #fbbf24; font-size: 0.7rem; font-style: italic; font-weight: 700;">⏳ Chưa hoàn tất (Đang sửa)</div>
                          ${r.statusUpdatedAt ? `<div style="font-family: monospace; color: #94a3b8; font-size: 0.66rem; margin-top: 0.1rem;">Tiếp nhận: ${splitDateTimeDisplay(r.statusUpdatedAt).timePart || r.statusUpdatedAt}</div>` : ''}
                        `}
                      </td>

                      <td ${cellEditAttr('repairer')} style="padding: 0.55rem 0.55rem; text-align: center; font-weight: 600; color: #f8fafc; ${cellEditCursor}">
                        ${r.repairer || '--'}
                      </td>

                      <td style="padding: 0.5rem 0.55rem; text-align: center;">
                        ${r.ldConfirmed ? `
                          <span style="display: inline-block; padding: 0.14rem 0.48rem; border-radius: 999px; font-size: 0.7rem; font-weight: 800; background: rgba(16,185,129,0.18); color: #34d399; border: 1px solid rgba(16,185,129,0.45);">
                            ✅ ${r.ldConfirmedRole || 'LD/GLD'} Đã XN
                          </span>
                          <div style="font-size: 0.66rem; color: #94a3b8; margin-top: 0.12rem;">${r.ldConfirmedBy || ''}</div>
                          ${r.ldConfirmedAt ? `<div style="font-size: 0.62rem; color: #64748b; font-family: monospace;">${r.ldConfirmedAt}</div>` : ''}
                        ` : (() => {
                          const isOver2h = getRecordAgeMsForLdGate(r) >= getLdConfirmWindowMs() && resolveRecordProductionDateShift(r).prodDate === getTodayProdDateStrForLdGate();
                          const winCompactRow = formatLdConfirmWindowLabel(null, true);
                          return `
                            <div style="margin-bottom: 0.22rem;">
                              <span style="display: inline-block; padding: 0.12rem 0.45rem; border-radius: 999px; font-size: 0.69rem; font-weight: 800; background: ${isOver2h ? 'rgba(239,68,68,0.22)' : 'rgba(245,158,11,0.16)'}; color: ${isOver2h ? '#fca5a5' : '#fbbf24'}; border: 1px solid ${isOver2h ? '#ef4444' : 'rgba(245,158,11,0.45)'};">
                                ${isOver2h ? `🔴 Quá ${winCompactRow} • Chờ LD/GLD` : '⏳ Chờ LD/GLD'}
                              </span>
                            </div>
                            ${canUserConfirmRepair() ? `
                              <button type="button" onclick="window.handleConfirmRepairByLdGld('${r.id}')" style="padding: 0.18rem 0.5rem; border-radius: 5px; font-size: 0.7rem; font-weight: 800; cursor: pointer; background: rgba(16,185,129,0.22); color: #34d399; border: 1px solid rgba(16,185,129,0.55);">
                                ✅ Xác nhận
                              </button>
                            ` : ''}
                          `;
                        })()}
                      </td>

                      <td style="padding: 0.55rem 0.45rem; text-align: center;">
                        ${isAuthorized ? `
                        <div style="display: inline-flex; gap: 0.25rem;">
                          ${isAdminUser ? `
                            <button
                              type="button"
                              class="btn btn-xs"
                              onclick="window.handleStartInlineEditRow('${r.id}', 'defectDesc')"
                              style="padding: 0.2rem 0.45rem; background: rgba(245, 158, 11, 0.16); color: #fbbf24; border: 1px solid rgba(245, 158, 11, 0.45); border-radius: 4px; cursor: pointer;"
                              title="Admin: Sửa trực tiếp các cột trên dòng này"
                            >
                              📝
                            </button>
                          ` : ''}
                          <button
                            type="button"
                            class="btn btn-xs"
                            onclick="window.handleEditInMobileDraft('${r.id}')"
                            style="padding: 0.2rem 0.45rem; background: rgba(56, 189, 248, 0.15); color: #38bdf8; border: 1px solid rgba(56, 189, 248, 0.4); border-radius: 4px; cursor: pointer;"
                            title="Mở bản ghi lên form nhập"
                          >
                            ✏️
                          </button>
                          ${(() => {
                            const isPendingDel = (s.deleteRequests || []).some(req => req.recordId === r.id && req.status === 'PENDING');
                            if (isPendingDel) {
                              return `
                                <button
                                  type="button"
                                  class="btn btn-xs"
                                  onclick="window.handleShowPendingDeleteInfo('${r.id}')"
                                  style="padding: 0.2rem 0.45rem; background: rgba(245, 158, 11, 0.2); color: #fbbf24; border: 1px solid rgba(245, 158, 11, 0.5); border-radius: 4px; cursor: pointer; font-size: 0.7rem; font-weight: 800;"
                                  title="KTV đã gửi yêu cầu xin xóa, đang chờ Admin phê duyệt"
                                >
                                  ⏳ Chờ duyệt xóa
                                </button>
                              `;
                            }
                            return `
                              <button
                                type="button"
                                class="btn btn-xs"
                                onclick="window.handleDeleteRepairRecord('${r.id}')"
                                style="padding: 0.2rem 0.45rem; background: rgba(239, 68, 68, 0.15); color: #f87171; border: 1px solid rgba(239, 68, 68, 0.4); border-radius: 4px; cursor: pointer;"
                                title="${currentUserRole === 'admin' ? 'Admin: Xóa trực tiếp' : 'KTV: Xin phê duyệt xóa từ Admin'}"
                              >
                                🗑️
                              </button>
                            `;
                          })()}
                        </div>
                        ` : `
                        <span style="color: #64748b; font-size: 0.725rem; font-style: italic;">Chỉ xem</span>
                        `}
                      </td>
                    </tr>
                  `;
                }).join('')}
              </tbody>
            </table>
          </div>
        </div>

      </div>
    `;
  }

  function escapeHtmlAttrVal(val) {
    return String(val || '').replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }

  const INLINE_EDIT_FIELDS = [
    'issueArea', 'model', 'qrCode', 'defectDesc', 'rootCause', 'action',
    'result', 'status', 'stage', 'workcell', 'line', 'date', 'shift',
    'scanTime', 'completedTime', 'repairer'
  ];

  function createInitialInlineDraftForRecord(r) {
    const prodMeta = resolveRecordProductionDateShift(r);
    const isOk = (r.result === 'OK' || r.status === 'Input Line') && !isPendingRepairRecord(r) && r.result !== 'Hủy (Scrap)';
    const scanRaw = r.scanTime || r.timestamp || '';
    const okRaw = r.completedTime || (isOk ? (r.statusUpdatedAt || r.timestamp || '') : (r.statusUpdatedAt && r.statusUpdatedAt !== scanRaw ? r.statusUpdatedAt : ''));
    return {
      issueArea: (r.issueArea || '').trim(),
      model: r.model || '',
      qrCode: r.qrCode || '',
      defectDesc: r.defectDesc || '',
      rootCause: r.rootCause || '',
      action: r.action || '',
      result: r.result || 'OK',
      status: r.status || 'Input Line',
      stage: r.stage || 'ASSEMBLY',
      workcell: (r.workcell || 'WCA').toUpperCase(),
      line: r.line || '',
      date: prodMeta.prodDate !== '--' ? prodMeta.prodDate : (r.date || getTodayDateString()),
      shift: prodMeta.shift || 'DAY',
      scanTime: scanRaw,
      completedTime: okRaw,
      repairer: r.repairer || ''
    };
  }

  function syncCurrentInlineDomIntoDraftMap() {
    const s = window.ProductHistoryState;
    if (!s.inlineEditDraftMap) s.inlineEditDraftMap = {};
    (s.inlineEditingRowIds || []).forEach(rid => {
      const rec = s.records.find(x => x.id === rid);
      const baseDraft = s.inlineEditDraftMap[rid] || (rec ? createInitialInlineDraftForRecord(rec) : {});
      INLINE_EDIT_FIELDS.forEach(f => {
        const el = typeof document !== 'undefined' ? document.getElementById(`inlineEdit_${rid}_${f}`) : null;
        if (el) {
          baseDraft[f] = String(el.value || '');
        }
      });
      s.inlineEditDraftMap[rid] = baseDraft;
    });
  }

  function buildUpdatedRecordFromInlineDraft(existing, draftVals, nowTs) {
    const prevMeta = resolveRecordProductionDateShift(existing);
    const nextQr = String(draftVals.qrCode || '').trim();
    const nextDate = String(draftVals.date || '').trim() || prevMeta.prodDate;
    const nextShift = String(draftVals.shift || '').trim() || prevMeta.shift;
    const nextScanTime = String(draftVals.scanTime || '').trim();
    const nextCompletedTime = String(draftVals.completedTime || '').trim();
    const nextResult = String(draftVals.result || '').trim() || existing.result || 'OK';
    const nextStatus = String(draftVals.status || '').trim() || existing.status || 'Input Line';

    const scanChanged = nextScanTime !== (existing.scanTime || existing.timestamp || '');
    const dateOrShiftChanged = (nextDate !== prevMeta.prodDate || nextShift !== prevMeta.shift);
    const scanDt = nextScanTime ? parseDateTimeLoose(nextScanTime) : null;
    const scanDerived = scanDt ? computeProductionDateAndShiftFromDateObj(scanDt) : null;

    let finalDate = nextDate;
    let finalShift = nextShift;
    let manualOverride = Boolean(existing._manualDateOverride);
    if (dateOrShiftChanged) {
      manualOverride = true;
    } else if (scanChanged && scanDerived) {
      finalDate = scanDerived.prodDate;
      finalShift = scanDerived.shift;
      manualOverride = false;
    }
    if (scanDerived && finalDate === scanDerived.prodDate && finalShift === scanDerived.shift) {
      manualOverride = false;
    }

    const finalCompletedTime = (nextResult === 'Đang sửa' || nextStatus === 'Đang sửa') ? '' : (nextCompletedTime || '');
    const completedDt = finalCompletedTime ? parseDateTimeLoose(finalCompletedTime) : null;
    const durStr = (nextScanTime && finalCompletedTime) ? formatRepairDuration(nextScanTime, finalCompletedTime) : '';

    const updatedRecord = {
      ...existing,
      issueArea: String(draftVals.issueArea || '').trim(),
      model: String(draftVals.model || '').trim() || existing.model || '',
      qrCode: nextQr,
      defectDesc: String(draftVals.defectDesc || '').trim(),
      rootCause: String(draftVals.rootCause || '').trim(),
      action: String(draftVals.action || '').trim(),
      result: nextResult,
      status: nextStatus,
      stage: String(draftVals.stage || '').trim() || existing.stage || 'ASSEMBLY',
      workcell: (String(draftVals.workcell || '').trim() || existing.workcell || 'WCA').toUpperCase(),
      line: String(draftVals.line || '').trim() || existing.line || '',
      date: finalDate,
      shift: finalShift,
      shiftName: finalShift === 'DAY' ? 'Ca Ngày' : 'Ca Đêm',
      scanTime: nextScanTime || existing.scanTime || '',
      completedTime: finalCompletedTime,
      completedAt: completedDt ? completedDt.toISOString() : (finalCompletedTime ? (existing.completedAt || '') : ''),
      repairDuration: durStr,
      repairer: String(draftVals.repairer || '').trim() || existing.repairer || '',
      statusUpdatedAt: nowTs,
      timestamp: finalCompletedTime || nextScanTime || nowTs,
      _manualDateOverride: manualOverride
    };
    if (!updatedRecord._manualDateOverride) {
      delete updatedRecord._manualDateOverride;
    }
    return updatedRecord;
  }

  function renderAdminBatchEditToolbar(filtered, issueAreaFilterOptions, lineFilterOptions, repairersList) {
    const s = window.ProductHistoryState;
    const selIds = s.selectedInlineRowIds || [];
    const editIds = s.inlineEditingRowIds || [];
    const targetIds = Array.from(new Set([...editIds, ...selIds]));
    const bulkField = s.inlineBulkField || 'issueArea';
    const bulkValue = s.inlineBulkValue || '';
    const bulkDatalistMap = {
      issueArea: 'inlineIssueAreaDatalist',
      defectDesc: 'inlineDefectDatalist',
      rootCause: 'inlineCauseDatalist',
      action: 'inlineActionDatalist',
      line: 'inlineLineDatalist',
      repairer: 'inlineRepairerDatalist'
    };

    const renderBulkValueInput = () => {
      if (bulkField === 'result') {
        return `<select id="inlineBulkValueInput" onchange="window.handleInlineBulkControlChange('inlineBulkValue', this.value)" style="padding: 0.28rem 0.45rem; font-size: 0.76rem; background: #0f172a; color: #f8fafc; border: 1px solid rgba(56,189,248,0.45); border-radius: 5px;">
          ${['OK', 'Đang sửa', 'Chờ linh kiện', 'Hủy (Scrap)', 'NG'].map(o => `<option value="${o}" ${bulkValue === o ? 'selected' : ''}>${o}</option>`).join('')}
        </select>`;
      }
      if (bulkField === 'status') {
        return `<select id="inlineBulkValueInput" onchange="window.handleInlineBulkControlChange('inlineBulkValue', this.value)" style="padding: 0.28rem 0.45rem; font-size: 0.76rem; background: #0f172a; color: #f8fafc; border: 1px solid rgba(56,189,248,0.45); border-radius: 5px;">
          ${['Input Line', 'Đang sửa', 'Chờ test lại', 'Hủy (Scrap)', 'Phế phẩm'].map(o => `<option value="${o}" ${bulkValue === o ? 'selected' : ''}>${o}</option>`).join('')}
        </select>`;
      }
      if (bulkField === 'stage') {
        return `<select id="inlineBulkValueInput" onchange="window.handleInlineBulkControlChange('inlineBulkValue', this.value)" style="padding: 0.28rem 0.45rem; font-size: 0.76rem; background: #0f172a; color: #f8fafc; border: 1px solid rgba(56,189,248,0.45); border-radius: 5px;">
          ${STAGE_OPTIONS.map(o => `<option value="${o.value}" ${bulkValue === o.value ? 'selected' : ''}>${o.value}</option>`).join('')}
        </select>`;
      }
      if (bulkField === 'workcell') {
        return `<select id="inlineBulkValueInput" onchange="window.handleInlineBulkControlChange('inlineBulkValue', this.value)" style="padding: 0.28rem 0.45rem; font-size: 0.76rem; background: #0f172a; color: #f8fafc; border: 1px solid rgba(56,189,248,0.45); border-radius: 5px;">
          <option value="WCA" ${bulkValue === 'WCA' ? 'selected' : ''}>WCA</option>
          <option value="WCB" ${bulkValue === 'WCB' ? 'selected' : ''}>WCB</option>
        </select>`;
      }
      if (bulkField === 'shift') {
        return `<select id="inlineBulkValueInput" onchange="window.handleInlineBulkControlChange('inlineBulkValue', this.value)" style="padding: 0.28rem 0.45rem; font-size: 0.76rem; background: #0f172a; color: #f8fafc; border: 1px solid rgba(56,189,248,0.45); border-radius: 5px;">
          <option value="DAY" ${bulkValue === 'DAY' ? 'selected' : ''}>Ca Ngày (08:00-20:00)</option>
          <option value="NIGHT" ${bulkValue === 'NIGHT' ? 'selected' : ''}>Ca Đêm (20:00-08:00)</option>
        </select>`;
      }
      if (bulkField === 'date') {
        return `<input type="date" id="inlineBulkValueInput" value="${escapeHtmlAttrVal(bulkValue)}" oninput="window.handleInlineBulkControlChange('inlineBulkValue', this.value)" style="padding: 0.25rem 0.45rem; font-size: 0.76rem; background: #0f172a; color: #f8fafc; border: 1px solid rgba(56,189,248,0.45); border-radius: 5px;" />`;
      }
      const listAttr = bulkDatalistMap[bulkField] ? `list="${bulkDatalistMap[bulkField]}"` : '';
      return `<input type="text" id="inlineBulkValueInput" ${listAttr} value="${escapeHtmlAttrVal(bulkValue)}" placeholder="Nhập giá trị muốn áp dụng hàng loạt..." oninput="window.handleInlineBulkControlChange('inlineBulkValue', this.value)" style="min-width: 210px; padding: 0.28rem 0.55rem; font-size: 0.76rem; background: #0f172a; color: #f8fafc; border: 1px solid rgba(56,189,248,0.45); border-radius: 5px;" />`;
    };

    return `
      <div id="adminBatchEditToolbar" style="padding: 0.6rem 1rem; background: ${editIds.length > 0 || selIds.length > 0 ? 'rgba(245, 158, 11, 0.1)' : 'rgba(15, 23, 42, 0.55)'}; border-bottom: 1px solid ${editIds.length > 0 || selIds.length > 0 ? 'rgba(245, 158, 11, 0.4)' : 'rgba(255,255,255,0.08)'}; display: flex; flex-direction: column; gap: 0.5rem;">
        <div style="display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 0.5rem;">
          <div style="display: flex; align-items: center; gap: 0.45rem; flex-wrap: wrap;">
            <span style="font-size: 0.75rem; font-weight: 800; color: #fbbf24;">🛠️ CHỈNH SỬA HÀNG LOẠT (ADMIN):</span>
            <span style="font-size: 0.72rem; background: rgba(245, 158, 11, 0.16); color: #fde68a; border: 1px solid rgba(245, 158, 11, 0.35); padding: 0.12rem 0.45rem; border-radius: 4px; font-weight: 700;">
              ☑️ Đã chọn: ${selIds.length}
            </span>
            <span style="font-size: 0.72rem; background: rgba(56, 189, 248, 0.16); color: #38bdf8; border: 1px solid rgba(56, 189, 248, 0.35); padding: 0.12rem 0.45rem; border-radius: 4px; font-weight: 700;">
              📝 Đang mở sửa: ${editIds.length} dòng
            </span>
          </div>

          <div style="display: flex; align-items: center; gap: 0.4rem; flex-wrap: wrap;">
            ${selIds.length > 0 ? `
              <button
                type="button"
                onclick="window.handleOpenBatchInlineEdit('SELECTED')"
                style="padding: 0.32rem 0.7rem; font-size: 0.75rem; font-weight: 800; background: rgba(245, 158, 11, 0.22); color: #fbbf24; border: 1px solid rgba(245, 158, 11, 0.55); border-radius: 5px; cursor: pointer;"
              >
                📝 Mở sửa ${selIds.length} dòng đã chọn
              </button>
            ` : ''}
            <button
              type="button"
              id="adminBatchDeleteBtn"
              onclick="window.handleDeleteSelectedRepairRecords()"
              style="${selIds.length > 0
                ? 'padding: 0.34rem 0.8rem; font-size: 0.76rem; font-weight: 900; background: linear-gradient(135deg, #ef4444, #dc2626); color: #fff; border: 1px solid rgba(248, 113, 113, 0.7); border-radius: 5px; cursor: pointer; box-shadow: 0 3px 10px rgba(239, 68, 68, 0.35);'
                : 'padding: 0.32rem 0.7rem; font-size: 0.75rem; font-weight: 700; background: rgba(239, 68, 68, 0.12); color: #fca5a5; border: 1px solid rgba(239, 68, 68, 0.35); border-radius: 5px; cursor: pointer;'}"
              title="${selIds.length > 0 ? `Xóa vĩnh viễn hàng loạt ${selIds.length} bản ghi đang tích chọn` : 'Tích chọn các dòng ở cột ngoài cùng bên trái để xóa hàng loạt'}"
            >
              🗑️ Xóa đã chọn (${selIds.length})
            </button>
            ${filtered.length > 0 ? `
              <button
                type="button"
                onclick="window.handleOpenBatchInlineEdit('ALL_FILTERED')"
                style="padding: 0.32rem 0.7rem; font-size: 0.75rem; font-weight: 700; background: rgba(56, 189, 248, 0.15); color: #38bdf8; border: 1px solid rgba(56, 189, 248, 0.4); border-radius: 5px; cursor: pointer;"
                title="Mở chế độ sửa trực tiếp cho toàn bộ ${filtered.length} dòng đang lọc"
              >
                ✏️ Sửa tất cả (${filtered.length})
              </button>
            ` : ''}
            ${editIds.length > 0 ? `
              <button
                type="button"
                onclick="window.handleSaveBatchInlineEditRows()"
                style="padding: 0.35rem 0.85rem; font-size: 0.78rem; font-weight: 900; background: linear-gradient(135deg, #10b981, #059669); color: #000; border: none; border-radius: 5px; cursor: pointer; box-shadow: 0 3px 10px rgba(16, 185, 129, 0.35);"
              >
                💾 LƯU HÀNG LOẠT (${editIds.length} dòng)
              </button>
            ` : ''}
            ${(editIds.length > 0 || selIds.length > 0) ? `
              <button
                type="button"
                onclick="window.handleCancelInlineEditRow()"
                style="padding: 0.32rem 0.65rem; font-size: 0.75rem; font-weight: 700; background: rgba(239, 68, 68, 0.16); color: #f87171; border: 1px solid rgba(239, 68, 68, 0.4); border-radius: 5px; cursor: pointer;"
              >
                ✕ Hủy tất cả
              </button>
            ` : ''}
          </div>
        </div>

        ${targetIds.length > 0 ? `
          <div style="display: flex; align-items: center; gap: 0.45rem; flex-wrap: wrap; padding-top: 0.45rem; border-top: 1px dashed rgba(245, 158, 11, 0.3);">
            <span style="font-size: 0.72rem; color: #cbd5e1; font-weight: 700;">⚡ Điền nhanh 1 cột cho ${targetIds.length} dòng đang chọn/sửa:</span>
            <select id="inlineBulkFieldSelect" onchange="window.handleInlineBulkFieldSelectChange(this.value)" style="padding: 0.28rem 0.45rem; font-size: 0.76rem; background: #0f172a; color: #2dd4bf; font-weight: 700; border: 1px solid rgba(45,212,191,0.45); border-radius: 5px;">
              <option value="issueArea" ${bulkField === 'issueArea' ? 'selected' : ''}>Nơi Phát Sinh</option>
              <option value="model" ${bulkField === 'model' ? 'selected' : ''}>Model</option>
              <option value="defectDesc" ${bulkField === 'defectDesc' ? 'selected' : ''}>Nội Dung Lỗi</option>
              <option value="rootCause" ${bulkField === 'rootCause' ? 'selected' : ''}>Nguyên Nhân</option>
              <option value="action" ${bulkField === 'action' ? 'selected' : ''}>Cách Xử Lý</option>
              <option value="result" ${bulkField === 'result' ? 'selected' : ''}>Kết Quả</option>
              <option value="status" ${bulkField === 'status' ? 'selected' : ''}>Hiện trạng</option>
              <option value="stage" ${bulkField === 'stage' ? 'selected' : ''}>Công Đoạn</option>
              <option value="workcell" ${bulkField === 'workcell' ? 'selected' : ''}>Workcell</option>
              <option value="line" ${bulkField === 'line' ? 'selected' : ''}>Line</option>
              <option value="date" ${bulkField === 'date' ? 'selected' : ''}>Ngày sản xuất</option>
              <option value="shift" ${bulkField === 'shift' ? 'selected' : ''}>Ca làm việc</option>
              <option value="repairer" ${bulkField === 'repairer' ? 'selected' : ''}>Người Sửa Chữa</option>
            </select>
            ${renderBulkValueInput()}
            <button
              type="button"
              onclick="window.handleApplyInlineBulkField()"
              style="padding: 0.3rem 0.7rem; font-size: 0.75rem; font-weight: 800; background: rgba(56, 189, 248, 0.22); color: #38bdf8; border: 1px solid rgba(56, 189, 248, 0.5); border-radius: 5px; cursor: pointer;"
            >
              ⚡ Áp dụng vào ${targetIds.length} dòng
            </button>
          </div>
        ` : ''}
      </div>
    `;
  }

  function renderAdminInlineEditableRow(r, idx, prodMeta, scanRaw, okRaw, qrOccMap, occBg, occColor, occCount, isRowChecked) {
    const rid = r.id;
    const s = window.ProductHistoryState;
    if (!s.inlineEditDraftMap) s.inlineEditDraftMap = {};
    if (!s.inlineEditDraftMap[rid]) {
      s.inlineEditDraftMap[rid] = createInitialInlineDraftForRecord(r);
    }
    const dv = s.inlineEditDraftMap[rid];

    const inpStyle = 'width: 100%; min-width: 85px; padding: 0.3rem 0.4rem; font-size: 0.75rem; background: #0b1329; color: #f8fafc; border: 1.5px solid rgba(56, 189, 248, 0.55); border-radius: 5px; box-sizing: border-box;';
    const selStyle = 'width: 100%; min-width: 78px; padding: 0.28rem 0.35rem; font-size: 0.75rem; background: #0b1329; color: #f8fafc; border: 1.5px solid rgba(56, 189, 248, 0.55); border-radius: 5px; box-sizing: border-box;';
    const kdAttr = `onkeydown="window.handleInlineEditKeyDown(event, '${rid}')"`;
    const chgInp = (f) => `oninput="window.handleInlineFieldDraftChange('${rid}', '${f}', this.value)"`;
    const chgSel = (f) => `onchange="window.handleInlineFieldDraftChange('${rid}', '${f}', this.value)"`;

    const resultChoices = Array.from(new Set(['OK', 'Đang sửa', 'Chờ linh kiện', 'Hủy (Scrap)', 'NG', dv.result || 'OK']));
    const statusChoices = Array.from(new Set(['Input Line', 'Đang sửa', 'Chờ test lại', 'Hủy (Scrap)', 'Phế phẩm', dv.status || 'Input Line']));
    const stageValues = Array.from(new Set([...STAGE_OPTIONS.map(o => o.value), dv.stage || 'ASSEMBLY']));

    return `
      <tr id="inlineEditRow_${rid}" style="background: rgba(245, 158, 11, 0.1); border-bottom: 2px solid rgba(245, 158, 11, 0.55);">
        <td style="padding: 0.45rem 0.4rem; text-align: center;">
          <input
            type="checkbox"
            ${isRowChecked ? 'checked' : ''}
            onchange="window.handleToggleInlineRowSelect('${rid}', this.checked)"
            style="width: 15px; height: 15px; cursor: pointer; accent-color: #f59e0b;"
          />
        </td>

        <td style="padding: 0.45rem; text-align: center; color: #fbbf24; font-weight: 800;">${idx + 1}</td>

        <td style="padding: 0.45rem;">
          <input type="text" id="inlineEdit_${rid}_issueArea" list="inlineIssueAreaDatalist" value="${escapeHtmlAttrVal(dv.issueArea)}" placeholder="${escapeHtmlAttrVal(dv.stage || r.stage || '')}" ${chgInp('issueArea')} ${kdAttr} style="${inpStyle} min-width: 105px; color: #2dd4bf;" />
        </td>

        <td style="padding: 0.45rem;">
          <input type="text" id="inlineEdit_${rid}_model" value="${escapeHtmlAttrVal(dv.model)}" ${chgInp('model')} ${kdAttr} style="${inpStyle} min-width: 170px;" />
        </td>

        <td style="padding: 0.45rem;">
          <input type="text" id="inlineEdit_${rid}_qrCode" value="${escapeHtmlAttrVal(dv.qrCode)}" ${chgInp('qrCode')} ${kdAttr} style="${inpStyle} min-width: 120px; font-family: monospace; color: #38bdf8;" />
        </td>

        <td style="padding: 0.45rem; text-align: center;">
          <span style="font-size: 0.72rem; font-weight: 800; background: ${occBg}; color: ${occColor}; border: 1px solid ${occColor}55; padding: 0.15rem 0.45rem; border-radius: 99px;">
            ${occCount} lần
          </span>
        </td>

        <td style="padding: 0.45rem;">
          <input type="text" id="inlineEdit_${rid}_defectDesc" list="inlineDefectDatalist" value="${escapeHtmlAttrVal(dv.defectDesc)}" ${chgInp('defectDesc')} ${kdAttr} style="${inpStyle} min-width: 135px; color: #fca5a5;" />
        </td>

        <td style="padding: 0.45rem;">
          <input type="text" id="inlineEdit_${rid}_rootCause" list="inlineCauseDatalist" value="${escapeHtmlAttrVal(dv.rootCause)}" placeholder="(Chưa xác định)" ${chgInp('rootCause')} ${kdAttr} style="${inpStyle} min-width: 135px; color: #fbbf24;" />
        </td>

        <td style="padding: 0.45rem;">
          <input type="text" id="inlineEdit_${rid}_action" list="inlineActionDatalist" value="${escapeHtmlAttrVal(dv.action)}" placeholder="(Đang xử lý)" ${chgInp('action')} ${kdAttr} style="${inpStyle} min-width: 145px; color: #38bdf8;" />
        </td>

        <td style="padding: 0.45rem;">
          <select id="inlineEdit_${rid}_result" ${chgSel('result')} style="${selStyle}">
            ${resultChoices.map(opt => `<option value="${escapeHtmlAttrVal(opt)}" ${opt === dv.result ? 'selected' : ''}>${opt}</option>`).join('')}
          </select>
        </td>

        <td style="padding: 0.45rem;">
          <select id="inlineEdit_${rid}_status" ${chgSel('status')} style="${selStyle}">
            ${statusChoices.map(opt => `<option value="${escapeHtmlAttrVal(opt)}" ${opt === dv.status ? 'selected' : ''}>${opt}</option>`).join('')}
          </select>
        </td>

        <td style="padding: 0.45rem;">
          <select id="inlineEdit_${rid}_stage" ${chgSel('stage')} style="${selStyle}">
            ${stageValues.map(opt => `<option value="${escapeHtmlAttrVal(opt)}" ${opt === dv.stage ? 'selected' : ''}>${opt}</option>`).join('')}
          </select>
        </td>

        <td style="padding: 0.45rem;">
          <select id="inlineEdit_${rid}_workcell" ${chgSel('workcell')} style="${selStyle} min-width: 68px;">
            <option value="WCA" ${dv.workcell === 'WCA' ? 'selected' : ''}>WCA</option>
            <option value="WCB" ${dv.workcell === 'WCB' ? 'selected' : ''}>WCB</option>
          </select>
        </td>

        <td style="padding: 0.45rem;">
          <input type="text" id="inlineEdit_${rid}_line" list="inlineLineDatalist" value="${escapeHtmlAttrVal(dv.line)}" ${chgInp('line')} ${kdAttr} style="${inpStyle} min-width: 85px;" />
        </td>

        <td style="padding: 0.45rem;">
          <div style="display: flex; flex-direction: column; gap: 0.25rem; min-width: 112px;">
            <input type="date" id="inlineEdit_${rid}_date" value="${escapeHtmlAttrVal(dv.date)}" ${chgInp('date')} style="${inpStyle} padding: 0.22rem 0.35rem;" />
            <select id="inlineEdit_${rid}_shift" ${chgSel('shift')} style="${selStyle} padding: 0.2rem 0.35rem;">
              <option value="DAY" ${dv.shift === 'DAY' ? 'selected' : ''}>Ca Ngày</option>
              <option value="NIGHT" ${dv.shift === 'NIGHT' ? 'selected' : ''}>Ca Đêm</option>
            </select>
          </div>
        </td>

        <td style="padding: 0.45rem;">
          <input type="text" id="inlineEdit_${rid}_scanTime" value="${escapeHtmlAttrVal(dv.scanTime)}" placeholder="YYYY-MM-DD HH:mm:ss" ${chgInp('scanTime')} ${kdAttr} style="${inpStyle} min-width: 145px; font-family: monospace; font-size: 0.72rem;" />
        </td>

        <td style="padding: 0.45rem;">
          <input type="text" id="inlineEdit_${rid}_completedTime" value="${escapeHtmlAttrVal(dv.completedTime)}" placeholder="YYYY-MM-DD HH:mm:ss" ${chgInp('completedTime')} ${kdAttr} style="${inpStyle} min-width: 145px; font-family: monospace; font-size: 0.72rem;" />
        </td>

        <td style="padding: 0.45rem;">
          <input type="text" id="inlineEdit_${rid}_repairer" list="inlineRepairerDatalist" value="${escapeHtmlAttrVal(dv.repairer)}" ${chgInp('repairer')} ${kdAttr} style="${inpStyle} min-width: 115px;" />
        </td>

        <td style="padding: 0.45rem; text-align: center; font-size: 0.7rem; color: ${r.ldConfirmed ? '#34d399' : '#fbbf24'};">
          ${r.ldConfirmed ? `✅ ${r.ldConfirmedBy || 'Đã XN'}` : '⏳ Chờ LD/GLD'}
        </td>

        <td style="padding: 0.45rem; text-align: center;">
          <div style="display: inline-flex; flex-direction: column; gap: 0.25rem;">
            <button
              type="button"
              onclick="window.handleSaveInlineEditRow('${rid}')"
              style="padding: 0.28rem 0.55rem; background: #10b981; color: #000; font-weight: 900; font-size: 0.74rem; border: none; border-radius: 4px; cursor: pointer; white-space: nowrap;"
              title="Lưu riêng dòng này"
            >
              💾 Lưu
            </button>
            <button
              type="button"
              onclick="window.handleCancelInlineEditRow('${rid}')"
              style="padding: 0.22rem 0.55rem; background: rgba(148, 163, 184, 0.2); color: #cbd5e1; font-weight: 700; font-size: 0.72rem; border: 1px solid rgba(148, 163, 184, 0.4); border-radius: 4px; cursor: pointer; white-space: nowrap;"
              title="Đóng sửa dòng này"
            >
              ✕ Hủy
            </button>
          </div>
        </td>
      </tr>
    `;
  }

  window.handleInlineFieldDraftChange = function(recordId, field, value) {
    const s = window.ProductHistoryState;
    if (!s.inlineEditDraftMap) s.inlineEditDraftMap = {};
    if (!s.inlineEditDraftMap[recordId]) {
      const rec = s.records.find(x => x.id === recordId);
      s.inlineEditDraftMap[recordId] = rec ? createInitialInlineDraftForRecord(rec) : {};
    }
    s.inlineEditDraftMap[recordId][field] = value;
  };

  window.handleToggleInlineRowSelect = function(recordId, checked) {
    if (getCurrentUserRole() !== 'admin') return;
    syncCurrentInlineDomIntoDraftMap();
    const s = window.ProductHistoryState;
    const cur = new Set(s.selectedInlineRowIds || []);
    if (checked) cur.add(recordId);
    else cur.delete(recordId);
    s.selectedInlineRowIds = Array.from(cur);
    window.renderProductHistoryView();
  };

  window.handleToggleAllFilteredInlineSelect = function(checked) {
    if (getCurrentUserRole() !== 'admin') return;
    syncCurrentInlineDomIntoDraftMap();
    const s = window.ProductHistoryState;
    const filteredIds = getFilteredRecords().map(r => r.id);
    const cur = new Set(s.selectedInlineRowIds || []);
    filteredIds.forEach(id => {
      if (checked) cur.add(id);
      else cur.delete(id);
    });
    s.selectedInlineRowIds = Array.from(cur);
    window.renderProductHistoryView();
  };

  window.handleInlineBulkControlChange = function(key, val) {
    window.ProductHistoryState[key] = val;
  };

  window.handleInlineBulkFieldSelectChange = function(field) {
    syncCurrentInlineDomIntoDraftMap();
    const s = window.ProductHistoryState;
    s.inlineBulkField = field;
    const defaults = { result: 'OK', status: 'Input Line', stage: 'ASSEMBLY', workcell: 'WCA', shift: 'DAY', date: getTodayDateString() };
    s.inlineBulkValue = defaults[field] || '';
    window.renderProductHistoryView();
  };

  window.handleOpenBatchInlineEdit = function(mode = 'SELECTED') {
    if (getCurrentUserRole() !== 'admin') {
      if (window.showToast) window.showToast('warning', '⚠️ Chỉ tài khoản Admin mới có quyền sửa hàng loạt trên bảng!');
      return;
    }
    syncCurrentInlineDomIntoDraftMap();
    const s = window.ProductHistoryState;
    const targetIds = mode === 'ALL_FILTERED'
      ? getFilteredRecords().map(r => r.id)
      : (s.selectedInlineRowIds || []);

    if (targetIds.length === 0) {
      if (window.showToast) window.showToast('warning', '⚠️ Vui lòng tích chọn ít nhất 1 sản phẩm trên bảng!');
      return;
    }

    const editSet = new Set(s.inlineEditingRowIds || []);
    targetIds.forEach(id => {
      editSet.add(id);
      if (!s.inlineEditDraftMap[id]) {
        const rec = s.records.find(x => x.id === id);
        if (rec) s.inlineEditDraftMap[id] = createInitialInlineDraftForRecord(rec);
      }
    });
    s.inlineEditingRowIds = Array.from(editSet);
    window.renderProductHistoryView();
    if (window.showToast) {
      window.showToast('info', `📝 Đã mở sửa trực tiếp ${targetIds.length} dòng. Sửa xong bấm "💾 LƯU HÀNG LOẠT"!`);
    }
  };

  window.handleApplyInlineBulkField = function() {
    if (getCurrentUserRole() !== 'admin') return;
    syncCurrentInlineDomIntoDraftMap();
    const s = window.ProductHistoryState;
    const bulkField = s.inlineBulkField || 'issueArea';
    const inpEl = document.getElementById('inlineBulkValueInput');
    const val = inpEl ? String(inpEl.value || '') : String(s.inlineBulkValue || '');
    s.inlineBulkValue = val;

    const targetIds = Array.from(new Set([...(s.inlineEditingRowIds || []), ...(s.selectedInlineRowIds || [])]));
    if (targetIds.length === 0) {
      if (window.showToast) window.showToast('warning', '⚠️ Hãy chọn hoặc mở sửa ít nhất 1 dòng trước!');
      return;
    }

    const editSet = new Set(s.inlineEditingRowIds || []);
    targetIds.forEach(id => {
      editSet.add(id);
      if (!s.inlineEditDraftMap[id]) {
        const rec = s.records.find(x => x.id === id);
        if (rec) s.inlineEditDraftMap[id] = createInitialInlineDraftForRecord(rec);
      }
      s.inlineEditDraftMap[id][bulkField] = bulkField === 'workcell' ? val.trim().toUpperCase() : val;
    });
    s.inlineEditingRowIds = Array.from(editSet);
    window.renderProductHistoryView();
    if (window.showToast) {
      window.showToast('success', `⚡ Đã điền nhanh vào ${targetIds.length} dòng. Bấm "💾 LƯU HÀNG LOẠT" để xác nhận lưu!`);
    }
  };

  window.handleStartInlineEditRow = function(recordId, focusField = 'defectDesc') {
    if (getCurrentUserRole() !== 'admin') {
      if (window.showToast) window.showToast('warning', '⚠️ Chỉ tài khoản Admin mới có quyền sửa trực tiếp ngay trên bảng!');
      return;
    }
    syncCurrentInlineDomIntoDraftMap();
    const s = window.ProductHistoryState;
    const editSet = new Set(s.inlineEditingRowIds || []);
    editSet.add(recordId);
    s.inlineEditingRowIds = Array.from(editSet);
    if (!s.inlineEditDraftMap[recordId]) {
      const rec = s.records.find(x => x.id === recordId);
      if (rec) s.inlineEditDraftMap[recordId] = createInitialInlineDraftForRecord(rec);
    }
    s.inlineEditFocusField = focusField || 'defectDesc';
    window.renderProductHistoryView();
    setTimeout(() => {
      const targetEl = document.getElementById(`inlineEdit_${recordId}_${s.inlineEditFocusField}`);
      if (targetEl) {
        targetEl.focus();
        if (typeof targetEl.select === 'function' && targetEl.tagName === 'INPUT' && targetEl.type === 'text') {
          targetEl.select();
        }
      }
    }, 30);
  };

  window.handleCancelInlineEditRow = function(recordId = null) {
    const s = window.ProductHistoryState;
    if (recordId) {
      syncCurrentInlineDomIntoDraftMap();
      s.inlineEditingRowIds = (s.inlineEditingRowIds || []).filter(id => id !== recordId);
      if (s.inlineEditDraftMap) delete s.inlineEditDraftMap[recordId];
    } else {
      s.inlineEditingRowIds = [];
      s.selectedInlineRowIds = [];
      s.inlineEditDraftMap = {};
      s.inlineEditFocusField = '';
    }
    window.renderProductHistoryView();
  };

  window.handleInlineEditKeyDown = function(ev, recordId) {
    if (!ev) return;
    if (ev.key === 'Enter') {
      ev.preventDefault();
      const s = window.ProductHistoryState;
      if ((s.inlineEditingRowIds || []).length > 1) {
        window.handleSaveBatchInlineEditRows();
      } else {
        window.handleSaveInlineEditRow(recordId);
      }
    } else if (ev.key === 'Escape') {
      ev.preventDefault();
      window.handleCancelInlineEditRow(recordId);
    }
  };

  window.handleSaveInlineEditRow = async function(recordId) {
    if (getCurrentUserRole() !== 'admin') {
      if (window.showToast) window.showToast('warning', '⚠️ Chỉ Admin mới có quyền lưu chỉnh sửa trực tiếp trên bảng!');
      return;
    }
    syncCurrentInlineDomIntoDraftMap();
    const s = window.ProductHistoryState;
    const existing = s.records.find(item => item.id === recordId);
    if (!existing) return;

    const draftVals = s.inlineEditDraftMap[recordId] || createInitialInlineDraftForRecord(existing);
    if (!String(draftVals.qrCode || '').trim()) {
      if (window.showToast) window.showToast('warning', '⚠️ Mã QR Code không được để trống!');
      return;
    }

    const updatedRecord = buildUpdatedRecordFromInlineDraft(existing, draftVals, formatLocalDateTime(new Date()));
    s.inlineEditingRowIds = (s.inlineEditingRowIds || []).filter(id => id !== recordId);
    s.selectedInlineRowIds = (s.selectedInlineRowIds || []).filter(id => id !== recordId);
    if (s.inlineEditDraftMap) delete s.inlineEditDraftMap[recordId];

    const saved = await saveProductRepairRecord(updatedRecord);
    window.renderProductHistoryView();
    if (window.showToast) {
      window.showToast(saved && saved._synced ? 'success' : 'info', `✅ Đã cập nhật trực tiếp bản ghi [${updatedRecord.qrCode}] trên bảng!`);
    }
  };

  window.handleSaveBatchInlineEditRows = async function() {
    if (getCurrentUserRole() !== 'admin') {
      if (window.showToast) window.showToast('warning', '⚠️ Chỉ Admin mới có quyền lưu chỉnh sửa hàng loạt!');
      return;
    }
    syncCurrentInlineDomIntoDraftMap();
    const s = window.ProductHistoryState;
    const editIds = (s.inlineEditingRowIds || []).slice();
    if (editIds.length === 0) {
      if (window.showToast) window.showToast('warning', '⚠️ Chưa có dòng nào đang mở chỉnh sửa để lưu!');
      return;
    }

    const nowTs = formatLocalDateTime(new Date());
    const updates = [];
    for (let i = 0; i < editIds.length; i++) {
      const rid = editIds[i];
      const existing = s.records.find(x => x.id === rid);
      if (!existing) continue;
      const draftVals = s.inlineEditDraftMap[rid] || createInitialInlineDraftForRecord(existing);
      if (!String(draftVals.qrCode || '').trim()) {
        if (window.showToast) window.showToast('warning', `⚠️ Dòng #${i + 1} (${existing.qrCode || 'chưa rõ'}) đang bị để trống Mã QR Code!`);
        return;
      }
      updates.push(buildUpdatedRecordFromInlineDraft(existing, draftVals, nowTs));
    }

    if (updates.length === 0) return;
    s.inlineEditingRowIds = [];
    s.selectedInlineRowIds = [];
    s.inlineEditDraftMap = {};
    s.inlineEditFocusField = '';

    const savedList = await saveProductRepairRecordsBatch(updates);
    window.renderProductHistoryView();
    if (window.showToast) {
      const synced = savedList.length > 0 && savedList[0]._synced;
      window.showToast(synced ? 'success' : 'info', `💾✅ Đã lưu hàng loạt ${updates.length} bản ghi chỉnh sửa thành công!`);
    }
  };

  // ==========================================
  // XỬ LÝ FORM NHẬP DATA TRÊN MOBILE (HANDLERS)
  // ==========================================
  function setupMobileInputEvents() {
    if (!window.__mobileSuggestionsBound) {
      window.__mobileSuggestionsBound = true;
      document.addEventListener('click', function(e) {
        const box = document.getElementById('mobileModelSuggestionsBox');
        const inp = document.getElementById('mobileInputModel');
        if (box && box.style.display !== 'none') {
          if (!box.contains(e.target) && e.target !== inp) {
            box.style.display = 'none';
          }
        }
      });
    }
  }

  window.handleMobileDraftChange = function(field, value, shouldRerender = false) {
    window.ProductHistoryState.mobileDraft[field] = value;
    if (field === 'issueArea' && !shouldRerender) {
      const areaLbl = document.getElementById('mobileIssueAreaLabel');
      if (areaLbl) {
        const cleanVal = String(value || '').trim();
        areaLbl.textContent = cleanVal ? `Đang chọn: ${cleanVal}` : '(Chọn nhanh hoặc nhập tự do)';
      }
    }
    // Nếu thay đổi mã QR, ghi nhận thời gian scan/nhập QR nếu chưa có & kiểm tra sản phẩm đang sửa hoặc model tương ứng
    if (field === 'qrCode') {
      const qrTrim = (value || '').trim().toLowerCase();
      if (qrTrim) {
        if (!window.ProductHistoryState.mobileDraft.scanTime) {
          const now = new Date();
          window.ProductHistoryState.mobileDraft.scanTime = formatLocalDateTime(now);
          window.ProductHistoryState.mobileDraft.scannedAt = now.toISOString();
        }
        const scanBadgeEl = document.getElementById('mobileScanTimeBadge');
        if (scanBadgeEl) {
          scanBadgeEl.textContent = `📷 Scan QR: ${window.ProductHistoryState.mobileDraft.scanTime}`;
          scanBadgeEl.style.display = 'inline-block';
        }
        // Kiểm tra xem có sản phẩm nào đang sửa dở với mã QR này không
        const inProgress = window.ProductHistoryState.records.find(r => 
          (r.qrCode || '').trim().toLowerCase() === qrTrim &&
          (r.result === 'Đang sửa' || r.result === 'Chờ linh kiện' || r.status === 'Đang sửa')
        );
        if (inProgress && window.ProductHistoryState.mobileDraft.recordId !== inProgress.id) {
          window.handleEditInMobileDraft(inProgress.id);
          return;
        }

        const found = window.ProductHistoryState.records.find(r => (r.qrCode || '').trim().toLowerCase() === qrTrim);
        if (found && found.model && !window.ProductHistoryState.mobileDraft.model) {
          window.ProductHistoryState.mobileDraft.model = found.model;
          const modelInp = document.getElementById('mobileInputModel');
          if (modelInp) modelInp.value = found.model;
          const modelSel = document.getElementById('mobileInputModelSelect');
          if (modelSel) modelSel.value = found.model;
        }
      } else {
        window.ProductHistoryState.mobileDraft.scanTime = '';
        window.ProductHistoryState.mobileDraft.scannedAt = '';
        window.ProductHistoryState.mobileDraft.confirmedRecurringMap = {};
        window.ProductHistoryState.mobileDraft.note = stripRecurringNoteText(window.ProductHistoryState.mobileDraft.note || '');
        const scanBadgeEl = document.getElementById('mobileScanTimeBadge');
        if (scanBadgeEl) {
          scanBadgeEl.textContent = '';
          scanBadgeEl.style.display = 'none';
        }
      }
    }
    if (shouldRerender) {
      window.renderProductHistoryView();
    }
  };

  window.handleMobileSelectModel = function(modelVal) {
    window.ProductHistoryState.mobileDraft.model = modelVal;
    const inp = document.getElementById('mobileInputModel');
    if (inp) inp.value = modelVal;
    const box = document.getElementById('mobileModelSuggestionsBox');
    if (box) box.style.display = 'none';
  };

  window.handleMobileInputModel = function(query) {
    window.ProductHistoryState.mobileDraft.model = query;
    const sel = document.getElementById('mobileInputModelSelect');
    if (sel) sel.value = query;
    window.handleShowModelSuggestions(query);
  };

  window.handleShowModelSuggestions = function(query) {
    const box = document.getElementById('mobileModelSuggestionsBox');
    if (!box) return;
    const stage = window.ProductHistoryState.mobileDraft.stage || 'HARD TEST';
    const models = getAvailable1CModelOptions(stage);
    const q = (query || '').trim().toLowerCase();
    
    if (!q) {
      box.style.display = 'none';
      return;
    }

    const matches = models.filter(m => m.toLowerCase().includes(q)).slice(0, 30);
    if (matches.length === 0) {
      box.innerHTML = `
        <div style="padding: 0.65rem 0.85rem; font-size: 0.8rem; color: #94a3b8; font-style: italic;">
          Không tìm thấy model nào chứa "${query}" trong ${stage}
        </div>
      `;
      box.style.display = 'block';
      return;
    }

    const stageLabel = stage === 'HARD TEST' ? 'Hard Test' : (stage === 'ASSEMBLY' ? 'Assembly' : stage);
    box.innerHTML = `
      <div style="padding: 0.4rem 0.65rem; background: rgba(56, 189, 248, 0.15); font-size: 0.72rem; font-weight: 800; color: #38bdf8; border-bottom: 1px solid rgba(255,255,255,0.1); display: flex; justify-content: space-between; align-items: center;">
        <span>🔍 GỢI Ý ${matches.length} MODEL (${stageLabel}):</span>
        <button type="button" onclick="document.getElementById('mobileModelSuggestionsBox').style.display='none'" style="background: none; border: none; cursor: pointer; color: #f87171; font-weight: 800; font-size: 0.75rem;">✕ Đóng</button>
      </div>
      ${matches.map(m => {
        const safeText = m.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
        const reg = new RegExp(`(${q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')})`, 'gi');
        const highlighted = safeText.replace(reg, '<mark style="background: rgba(251, 191, 36, 0.4); color: #fbbf24; padding: 0 2px; border-radius: 2px;">$1</mark>');
        const escapedModel = m.replace(/'/g, "\\'");
        return `
          <div
            onclick="window.handlePickModelSuggestion('${escapedModel}')"
            style="padding: 0.55rem 0.75rem; font-size: 0.825rem; color: #f8fafc; border-bottom: 1px solid rgba(255,255,255,0.06); cursor: pointer; transition: background 0.15s;"
            onmouseenter="this.style.background='rgba(56, 189, 248, 0.2)'"
            onmouseleave="this.style.background='transparent'"
          >
            ${highlighted}
          </div>
        `;
      }).join('')}
    `;
    box.style.display = 'block';
  };

  window.handlePickModelSuggestion = function(modelVal) {
    window.ProductHistoryState.mobileDraft.model = modelVal;
    const inp = document.getElementById('mobileInputModel');
    if (inp) inp.value = modelVal;
    const sel = document.getElementById('mobileInputModelSelect');
    if (sel) sel.value = modelVal;
    const box = document.getElementById('mobileModelSuggestionsBox');
    if (box) box.style.display = 'none';
  };

  window.handleMobileStageChange = function(stageVal) {
    window.ProductHistoryState.mobileDraft.stage = stageVal;
    
    // Tự động kiểm tra xem model đã chọn có thuộc công đoạn mới không, nếu không thuộc thì reset
    const newStageModels = getAvailable1CModelOptions(stageVal);
    if (!newStageModels.includes(window.ProductHistoryState.mobileDraft.model)) {
      window.ProductHistoryState.mobileDraft.model = '';
    }

    // Tự động điều chỉnh Line phù hợp với công đoạn mới
    const curLine = window.ProductHistoryState.mobileDraft.line;
    if (stageVal === 'HARD TEST' && !HARD_TEST_LINES.includes(curLine)) {
      window.ProductHistoryState.mobileDraft.line = HARD_TEST_LINES[0]; // 'HT A'
    } else if (stageVal === 'ASSEMBLY' && !ASSEMBLY_LINES.includes(curLine)) {
      window.ProductHistoryState.mobileDraft.line = ASSEMBLY_LINES[0]; // 'Line 1A'
    }
    window.renderProductHistoryView();
  };

  window.handleMobileQuickSelect = function(field, value) {
    window.ProductHistoryState.mobileDraft[field] = value;
    if (field === 'defectDesc') {
      const el = document.getElementById('mobileInputDefectDesc');
      if (el) el.value = value;
    } else if (field === 'rootCause') {
      const el = document.getElementById('mobileInputRootCause');
      if (el) el.value = value;
    } else if (field === 'action') {
      const el = document.getElementById('mobileInputAction');
      if (el) el.value = value;
    }
    // Re-render để cập nhật trạng thái active của chips
    window.renderProductHistoryView();
  };

  const RECURRING_DEFECT_NOTE = 'Lỗi phát sinh lại';

  function isInProgressRecord(r) {
    return Boolean(r && (r.result === 'Đang sửa' || r.result === 'Chờ linh kiện' || r.status === 'Đang sửa'));
  }

  function findPriorCompletedRecordsForQr(qrCode, excludeRecordId = '') {
    const cleanLower = String(qrCode || '').trim().toLowerCase();
    if (!cleanLower) return [];
    const s = window.ProductHistoryState;
    return (s.records || [])
      .filter(r =>
        (r.qrCode || '').trim().toLowerCase() === cleanLower &&
        r.id !== excludeRecordId &&
        !isInProgressRecord(r)
      )
      .sort((a, b) => (b.timestamp || b.createdAt || '').localeCompare(a.timestamp || a.createdAt || ''));
  }

  function isQrRecurringConfirmed(d, qrCode) {
    const cleanLower = String(qrCode || '').trim().toLowerCase();
    if (!cleanLower || !d) return false;
    return Boolean(d.confirmedRecurringMap && d.confirmedRecurringMap[cleanLower]);
  }

  function ensureRecurringNoteText(noteText) {
    const raw = String(noteText || '').trim();
    if (raw.toLowerCase().includes(RECURRING_DEFECT_NOTE.toLowerCase())) return raw;
    return raw ? `${raw} • ${RECURRING_DEFECT_NOTE}` : RECURRING_DEFECT_NOTE;
  }

  function stripRecurringNoteText(noteText) {
    const raw = String(noteText || '').trim();
    if (!raw) return '';
    const cleaned = raw
      .split(/\s*•\s*|\s*,\s*|\s*\|\s*/)
      .map(p => p.trim())
      .filter(p => p && p.toLowerCase() !== RECURRING_DEFECT_NOTE.toLowerCase())
      .join(' • ');
    return cleaned;
  }

  function getUnconfirmedDuplicateItems(d, targets) {
    if (!Array.isArray(targets) || targets.length === 0) return [];
    return targets.filter(item => {
      if (!item || !item.qrCode || item.inProgressId) return false;
      const priors = findPriorCompletedRecordsForQr(item.qrCode, (d && d.recordId) || '');
      return priors.length > 0 && !isQrRecurringConfirmed(d, item.qrCode);
    });
  }

  window.openDuplicateQrConfirmForTargets = function(qrList, sourceMode = 'single', pendingSaveAction = null) {
    const s = window.ProductHistoryState;
    const uniqueQrs = [];
    const seen = new Set();
    (Array.isArray(qrList) ? qrList : [qrList]).forEach(q => {
      const clean = String(q || '').trim();
      const low = clean.toLowerCase();
      if (clean && !seen.has(low)) {
        seen.add(low);
        uniqueQrs.push(clean);
      }
    });
    if (uniqueQrs.length === 0) return false;

    const entries = uniqueQrs
      .map(q => ({
        qrCode: q,
        priorRecords: findPriorCompletedRecordsForQr(q, (s.mobileDraft && s.mobileDraft.recordId) || '')
      }))
      .filter(ent => ent.priorRecords.length > 0);

    if (entries.length === 0) return false;

    const modalEl = document.getElementById('qrDuplicateConfirmModal');
    if (s.duplicateQrConfirm && modalEl && modalEl.style && modalEl.style.display === 'flex' && !pendingSaveAction) {
      const existingKeys = s.duplicateQrConfirm.entries.map(e => String(e.qrCode || '').trim().toLowerCase()).join('|');
      const incomingKeys = entries.map(e => String(e.qrCode || '').trim().toLowerCase()).join('|');
      if (existingKeys === incomingKeys) {
        return true;
      }
    }

    if (document.activeElement && typeof document.activeElement.blur === 'function') {
      try { document.activeElement.blur(); } catch (e) {}
    }

    s.duplicateQrConfirm = {
      entries,
      sourceMode,
      pendingSaveAction
    };
    window.renderDuplicateQrConfirmModal();
    return true;
  };

  window.handlePromptDuplicateQrConfirm = function(encodedQr, sourceMode = 'single') {
    const qrCode = decodeURIComponent(encodedQr || '');
    return window.openDuplicateQrConfirmForTargets([qrCode], sourceMode, null);
  };

  window.renderDuplicateQrConfirmModal = function() {
    const s = window.ProductHistoryState;
    const dup = s.duplicateQrConfirm;
    const modal = document.getElementById('qrDuplicateConfirmModal');
    const content = document.getElementById('qrDuplicateConfirmContent');
    if (!modal || !content || !dup || !Array.isArray(dup.entries) || dup.entries.length === 0) {
      if (modal) modal.style.display = 'none';
      return;
    }

    if (modal.parentNode !== document.body) {
      document.body.appendChild(modal);
    }

    const totalDupCount = dup.entries.length;
    const firstEnt = dup.entries[0];
    const hasPendingSave = Boolean(dup.pendingSaveAction);

    content.innerHTML = `
      <div style="display: flex; flex-direction: column; gap: 0.75rem;">
        <div style="background: rgba(245, 158, 11, 0.14); border: 1.5px solid rgba(245, 158, 11, 0.55); border-radius: 8px; padding: 0.75rem 0.9rem; color: #fde68a; font-size: 0.85rem; line-height: 1.5;">
          ${totalDupCount === 1
            ? `Mã QR <strong class="font-mono" style="color: #fff; background: #0f172a; padding: 0.12rem 0.45rem; border-radius: 4px; border: 1px solid rgba(245,158,11,0.45);">${firstEnt.qrCode}</strong> đã được input vào hệ thống <strong>${firstEnt.priorRecords.length} lần</strong> trước đây.`
            : `Phát hiện <strong>${totalDupCount} mã QR</strong> đã từng được input vào hệ thống trước đây.`
          }
          <div style="margin-top: 0.35rem; color: #f8fafc; font-weight: 700;">
            Vui lòng kiểm tra và xác nhận đây là <span style="color: #fbbf24;">"Lỗi phát sinh lại"</span> để hệ thống tự động ghi vào phần <strong>Ghi chú</strong>.
          </div>
        </div>

        <div style="display: flex; flex-direction: column; gap: 0.5rem; max-height: 230px; overflow-y: auto;">
          ${dup.entries.map(ent => {
            const latest = ent.priorRecords[0] || {};
            return `
              <div style="background: rgba(15, 23, 42, 0.8); border: 1px solid rgba(255,255,255,0.12); border-radius: 8px; padding: 0.65rem 0.8rem;">
                <div style="display: flex; align-items: center; justify-content: space-between; gap: 0.4rem; flex-wrap: wrap;">
                  <span class="font-mono" style="font-weight: 900; color: #38bdf8; font-size: 0.9rem;">${ent.qrCode}</span>
                  <span style="font-size: 0.72rem; font-weight: 800; color: #fbbf24; background: rgba(245,158,11,0.18); border: 1px solid rgba(245,158,11,0.4); padding: 0.12rem 0.45rem; border-radius: 99px;">
                    Đã phát sinh ${ent.priorRecords.length} lần
                  </span>
                </div>
                <div style="font-size: 0.76rem; color: #cbd5e1; margin-top: 0.25rem; line-height: 1.45;">
                  <div>• Lần gần nhất: <strong>${latest.timestamp || latest.date || '--'}</strong> (${latest.shiftName || (latest.shift === 'NIGHT' ? 'Ca Đêm' : 'Ca Ngày')})</div>
                  <div>• Công đoạn / Nơi PS: <strong>${latest.stage || '--'}</strong> / <strong>${resolveRecordIssueArea(latest)}</strong> • Line: <strong>${latest.line || '--'}</strong></div>
                  <div>• Lỗi cũ: <span style="color: #f87171; font-weight: 700;">${latest.defectDesc || '--'}</span> • KQ: <strong style="color: #34d399;">${latest.status || latest.result || '--'}</strong></div>
                </div>
              </div>
            `;
          }).join('')}
        </div>

        <div style="background: rgba(16, 185, 129, 0.1); border: 1px dashed rgba(16, 185, 129, 0.45); border-radius: 7px; padding: 0.55rem 0.8rem; font-size: 0.78rem; color: #a7f3d0;">
          📝 Nội dung tự động ghi vào <strong>Ghi chú</strong>: <strong style="color: #34d399;">"${RECURRING_DEFECT_NOTE}"</strong>
        </div>

        <div style="display: flex; justify-content: flex-end; gap: 0.5rem; flex-wrap: wrap; margin-top: 0.2rem;">
          ${totalDupCount === 1 ? `
            <button
              type="button"
              onclick="window.handleOpenQrLifecycleModal('${encodeURIComponent(firstEnt.qrCode)}')"
              style="padding: 0.55rem 0.85rem; border-radius: 7px; background: rgba(56, 189, 248, 0.16); color: #38bdf8; border: 1px solid rgba(56, 189, 248, 0.45); font-weight: 800; font-size: 0.8rem; cursor: pointer;"
            >
              🕒 Xem Lịch Sử Cũ
            </button>
          ` : ''}
          <button
            type="button"
            onclick="window.handleCancelDuplicateRecurringQr()"
            style="padding: 0.55rem 0.9rem; border-radius: 7px; background: rgba(239, 68, 68, 0.16); color: #f87171; border: 1px solid rgba(239, 68, 68, 0.45); font-weight: 800; font-size: 0.8rem; cursor: pointer;"
          >
            ✕ ${hasPendingSave ? 'Quay lại kiểm tra' : 'Hủy / Bỏ mã trùng'}
          </button>
          <button
            type="button"
            id="confirmDuplicateRecurringQrBtn"
            onclick="window.handleConfirmDuplicateRecurringQr()"
            style="padding: 0.58rem 1.05rem; border-radius: 7px; background: linear-gradient(135deg, #d97706, #b45309); color: #fff; border: 1px solid #fbbf24; font-weight: 900; font-size: 0.82rem; cursor: pointer; box-shadow: 0 3px 10px rgba(217, 119, 6, 0.4);"
          >
            ✅ Xác nhận "Lỗi phát sinh lại"${hasPendingSave ? ' & Lưu' : ''}
          </button>
        </div>
      </div>
    `;

    modal.style.display = 'flex';
  };

  window.handleConfirmDuplicateRecurringQr = async function() {
    const s = window.ProductHistoryState;
    const dup = s.duplicateQrConfirm;
    const d = s.mobileDraft;
    if (!dup || !d) return;

    if (!d.confirmedRecurringMap) d.confirmedRecurringMap = {};
    dup.entries.forEach(ent => {
      const low = String(ent.qrCode || '').trim().toLowerCase();
      if (low) d.confirmedRecurringMap[low] = true;
    });

    d.note = ensureRecurringNoteText(d.note);
    const noteEl = document.getElementById('mobileInputNote');
    if (noteEl) noteEl.value = d.note;

    const pendingAction = dup.pendingSaveAction;
    s.duplicateQrConfirm = null;
    const modal = document.getElementById('qrDuplicateConfirmModal');
    if (modal) modal.style.display = 'none';

    if (window.showToast) {
      window.showToast('warning', `✅ Đã xác nhận "${RECURRING_DEFECT_NOTE}" và tự động ghi vào phần Ghi chú`);
    }

    if (pendingAction && pendingAction.type === 'RECEIPT') {
      await window.handleSaveReceiptInProgress(!!pendingAction.scanNext);
      return;
    }
    if (pendingAction && pendingAction.type === 'COMPLETE') {
      await window.handleSaveCompletedRepair(pendingAction.statusType || 'OK');
      return;
    }

    window.renderProductHistoryView();
  };

  window.handleCancelDuplicateRecurringQr = function() {
    const s = window.ProductHistoryState;
    const dup = s.duplicateQrConfirm;
    const d = s.mobileDraft;
    s.duplicateQrConfirm = null;

    const modal = document.getElementById('qrDuplicateConfirmModal');
    if (modal) modal.style.display = 'none';

    if (dup && d && !dup.pendingSaveAction) {
      const dupLowers = new Set(dup.entries.map(e => String(e.qrCode || '').trim().toLowerCase()));
      if (dup.sourceMode === 'batch' && Array.isArray(d.batchQrItems)) {
        d.batchQrItems = d.batchQrItems.filter(it => !dupLowers.has(String(it.qrCode || '').trim().toLowerCase()));
      } else if (dup.sourceMode === 'single') {
        if (dupLowers.has(String(d.qrCode || '').trim().toLowerCase())) {
          d.qrCode = '';
          d.scanTime = '';
          d.scannedAt = '';
        }
      }
      if (!d.confirmedRecurringMap || Object.keys(d.confirmedRecurringMap).length === 0) {
        d.note = stripRecurringNoteText(d.note);
      }
      if (window.showToast) {
        window.showToast('info', 'Đã bỏ qua mã QR trùng lặp chưa xác nhận');
      }
    }

    window.renderProductHistoryView();
  };

  window.handleCheckQrDuplicatePrompt = function(shouldToastNew = false) {
    const s = window.ProductHistoryState;
    if (s.duplicateQrConfirm) return true;
    const d = s.mobileDraft;
    if (!d || d.batchMode || d.recordId) return false;
    const qrVal = (d.qrCode || '').trim();
    if (!qrVal) return false;

    const inProgress = s.records.find(r =>
      (r.qrCode || '').trim().toLowerCase() === qrVal.toLowerCase() &&
      isInProgressRecord(r)
    );
    if (inProgress) return false;

    const priorRecords = findPriorCompletedRecordsForQr(qrVal);
    if (priorRecords.length > 0 && !isQrRecurringConfirmed(d, qrVal)) {
      window.openDuplicateQrConfirmForTargets([qrVal], 'single', null);
      return true;
    }
    if (shouldToastNew && priorRecords.length === 0 && window.showToast) {
      window.showToast('info', `Mã QR mới: ${qrVal}`);
    }
    return false;
  };

  window.handleClearMobileQr = function() {
    const d = window.ProductHistoryState.mobileDraft;
    const oldLow = (d.qrCode || '').trim().toLowerCase();
    d.qrCode = '';
    d.scanTime = '';
    d.scannedAt = '';
    if (oldLow && d.confirmedRecurringMap) {
      delete d.confirmedRecurringMap[oldLow];
    }
    if (!d.confirmedRecurringMap || Object.keys(d.confirmedRecurringMap).length === 0) {
      d.note = stripRecurringNoteText(d.note);
    }
    const inp = document.getElementById('mobileInputQrCode');
    if (inp) inp.value = '';
    window.renderProductHistoryView();
  };

  window.handleCheckQrInputHistory = function() {
    const d = window.ProductHistoryState.mobileDraft;
    const qrVal = (d.qrCode || '').trim();
    if (!qrVal) return;

    // Kiểm tra xem có sản phẩm nào đang sửa dở với mã QR này không
    const inProgress = window.ProductHistoryState.records.find(r => 
      (r.qrCode || '').trim().toLowerCase() === qrVal.toLowerCase() &&
      isInProgressRecord(r)
    );
    if (inProgress) {
      window.handleEditInMobileDraft(inProgress.id);
      return;
    }

    const prompted = window.handleCheckQrDuplicatePrompt(false);
    if (prompted) return;

    const matches = window.ProductHistoryState.records.filter(r => (r.qrCode || '').toLowerCase().includes(qrVal.toLowerCase()));
    if (matches.length > 0) {
      if (window.showToast) window.showToast('info', `🔍 Tìm thấy ${matches.length} lần sửa chữa trước đây của mã QR: ${qrVal}`);
    } else {
      if (window.showToast) window.showToast('info', `Mã QR mới: ${qrVal}`);
    }
    window.renderProductHistoryView();
  };

  function resetMobileDraftPreservingContext(d, keepBatchMode = false) {
    const userInfo = getCurrentUserInfo();
    const prev = d || {};
    const curShiftInfo = getCurrentProductionShiftInfo();
    window.ProductHistoryState.duplicateQrConfirm = null;
    window.ProductHistoryState.mobileDraft = {
      recordId: '',
      qrCode: '',
      scanTime: '',
      scannedAt: '',
      batchMode: keepBatchMode,
      batchQrItems: [],
      confirmedRecurringMap: {},
      model: '',
      stage: prev.stage || 'ASSEMBLY',
      workcell: prev.workcell || 'WCA',
      line: prev.line || 'Line 1C',
      issueArea: prev.issueArea || '',
      date: curShiftInfo.prodDate,
      shift: curShiftInfo.shift,
      repairer: userInfo.fullName,
      repairerUsername: userInfo.username || '',
      receivedBy: '',
      defectDesc: '',
      rootCause: '',
      action: '',
      result: 'Đang sửa',
      status: 'Đang sửa',
      note: ''
    };
  }

  function updateBatchCameraLiveBannerUI() {
    const items = (window.ProductHistoryState.mobileDraft && window.ProductHistoryState.mobileDraft.batchQrItems) || [];
    const countEl = document.getElementById('mobileBatchLiveCount');
    if (countEl) countEl.textContent = String(items.length);
    const doneBtn = document.querySelector('#mobileBatchQrLiveBanner button');
    if (doneBtn) doneBtn.textContent = `✅ Xong Quét (${items.length})`;
    const chipsEl = document.getElementById('mobileBatchLiveChips');
    if (chipsEl) {
      if (items.length === 0) {
        chipsEl.innerHTML = '<span style="font-size: 0.72rem; color: #94a3b8; font-style: italic;">Đang chờ quét mã QR đầu tiên...</span>';
      } else {
        chipsEl.innerHTML = items.map(it => `
          <span style="font-family: monospace; font-size: 0.72rem; font-weight: 700; background: #0b1329; color: #38bdf8; border: 1px solid rgba(56, 189, 248, 0.45); padding: 0.15rem 0.45rem; border-radius: 4px;">
            ${it.qrCode} <span style="color: #94a3b8; font-size: 0.65rem;">(${(it.scanTime || '').split(' ')[1] || ''})</span>
          </span>
        `).join('');
        chipsEl.scrollTop = chipsEl.scrollHeight;
      }
    }
  }

  function addQrToBatchQueue(rawQr, scanTimeStr, scannedAtIso) {
    const s = window.ProductHistoryState;
    const d = s.mobileDraft;
    const cleaned = String(rawQr || '').trim();
    if (!cleaned) return { added: false, reason: 'empty' };

    if (!Array.isArray(d.batchQrItems)) d.batchQrItems = [];
    const dup = d.batchQrItems.some(it => (it.qrCode || '').trim().toLowerCase() === cleaned.toLowerCase());
    if (dup) return { added: false, reason: 'duplicate', qrCode: cleaned };

    const inProgress = s.records.find(r =>
      (r.qrCode || '').trim().toLowerCase() === cleaned.toLowerCase() &&
      isInProgressRecord(r)
    );
    const priorRecords = findPriorCompletedRecordsForQr(cleaned, inProgress ? inProgress.id : '');
    const existing = inProgress || priorRecords[0] || s.records.find(r => (r.qrCode || '').trim().toLowerCase() === cleaned.toLowerCase());
    if (existing) {
      if (!d.model && existing.model) d.model = existing.model;
      if (!d.defectDesc && existing.defectDesc) d.defectDesc = existing.defectDesc;
    }

    d.batchQrItems.push({
      qrCode: cleaned,
      scanTime: (inProgress && (inProgress.scanTime || inProgress.timestamp)) || scanTimeStr,
      scannedAt: (inProgress && (inProgress.scannedAt || inProgress.createdAt)) || scannedAtIso,
      inProgressId: inProgress ? inProgress.id : '',
      receivedBy: inProgress ? (inProgress.receivedBy || inProgress.repairer || '') : ''
    });
    return {
      added: true,
      qrCode: cleaned,
      total: d.batchQrItems.length,
      inProgress,
      priorRecords,
      needsRecurringConfirm: !inProgress && priorRecords.length > 0 && !isQrRecurringConfirmed(d, cleaned)
    };
  }

  window.handleToggleBatchQrMode = function(enableBatch) {
    const s = window.ProductHistoryState;
    const d = s.mobileDraft;
    const nextBatch = !!enableBatch;
    if (!!d.batchMode === nextBatch) return;

    d.batchMode = nextBatch;
    if (!Array.isArray(d.batchQrItems)) d.batchQrItems = [];

    if (nextBatch) {
      const singleQr = (d.qrCode || '').trim();
      if (singleQr) {
        const now = new Date();
        addQrToBatchQueue(singleQr, d.scanTime || formatLocalDateTime(now), d.scannedAt || now.toISOString());
      }
      d.recordId = '';
      d.qrCode = '';
    } else if (!d.qrCode && d.batchQrItems.length === 1) {
      d.qrCode = d.batchQrItems[0].qrCode;
      d.scanTime = d.batchQrItems[0].scanTime || '';
      d.scannedAt = d.batchQrItems[0].scannedAt || '';
    }
    window.renderProductHistoryView();
  };

  window.handleAddBatchQrFromInput = function() {
    const inp = document.getElementById('mobileBatchQrManualInput');
    if (!inp) return;
    const raw = (inp.value || '').trim();
    if (!raw) return;

    const parts = raw.split(/[\n,;]+/).map(x => x.trim()).filter(Boolean);
    const now = new Date();
    const scanTimeStr = formatLocalDateTime(now);
    const scannedAtIso = now.toISOString();
    let addedCount = 0;
    let dupCount = 0;
    const recurringQrsToConfirm = [];

    parts.forEach(part => {
      const res = addQrToBatchQueue(part, scanTimeStr, scannedAtIso);
      if (res.added) {
        addedCount++;
        if (res.needsRecurringConfirm) recurringQrsToConfirm.push(res.qrCode);
      } else if (res.reason === 'duplicate') {
        dupCount++;
      }
    });

    inp.value = '';
    window.renderProductHistoryView();
    if (recurringQrsToConfirm.length > 0) {
      window.openDuplicateQrConfirmForTargets(recurringQrsToConfirm, 'batch', null);
    } else if (window.showToast) {
      if (addedCount > 0) {
        window.showToast('success', `📦 Đã thêm ${addedCount} mã QR vào danh sách loạt${dupCount > 0 ? ` (bỏ qua ${dupCount} mã trùng)` : ''}`);
      } else if (dupCount > 0) {
        window.showToast('info', 'Mã QR này đã có trong danh sách loạt');
      }
    }
  };

  window.handleRemoveBatchQrItem = function(encodedQr) {
    const targetQr = decodeURIComponent(encodedQr || '').trim().toLowerCase();
    const d = window.ProductHistoryState.mobileDraft;
    if (!Array.isArray(d.batchQrItems)) return;
    d.batchQrItems = d.batchQrItems.filter(it => (it.qrCode || '').trim().toLowerCase() !== targetQr);
    window.renderProductHistoryView();
  };

  window.handleClearBatchQrQueue = function() {
    const d = window.ProductHistoryState.mobileDraft;
    d.batchQrItems = [];
    window.renderProductHistoryView();
  };

  window.handleSetPendingLineFilter = function(lineVal) {
    window.ProductHistoryState.pendingLineFilter = lineVal || 'ALL';
    window.renderProductHistoryView();
  };

  window.handleTogglePendingListCollapse = function() {
    window.ProductHistoryState.isPendingListCollapsed = !window.ProductHistoryState.isPendingListCollapsed;
    window.renderProductHistoryView();
  };

  window.handleResetMobileDraft = function() {
    const curKeepBatch = !!(window.ProductHistoryState.mobileDraft && window.ProductHistoryState.mobileDraft.batchMode);
    resetMobileDraftPreservingContext(window.ProductHistoryState.mobileDraft, curKeepBatch);
    window.renderProductHistoryView();
    if (window.showToast) window.showToast('info', 'Đã đặt lại form để tiếp nhận sản phẩm lỗi mới');
  };

  window.handleEditInMobileDraft = function(recordId) {
    if (!canUserInputData()) {
      showRequireAuthModal();
      return;
    }
    const r = window.ProductHistoryState.records.find(item => item.id === recordId);
    if (!r) return;

    const currentUserInfo = getCurrentUserInfo();
    const activeRepairerName = currentUserInfo.fullName;

    window.ProductHistoryState.mobileDraft = {
      recordId: r.id,
      qrCode: r.qrCode || '',
      scanTime: r.scanTime || r.timestamp || '',
      scannedAt: r.scannedAt || r.createdAt || '',
      batchMode: false,
      batchQrItems: [],
      model: r.model || '',
      stage: r.stage || 'ASSEMBLY',
      workcell: (r.workcell || 'WCA').toUpperCase(),
      line: r.line || (r.stage === 'HARD TEST' ? 'HT A' : 'Line 1C'),
      issueArea: r.issueArea || '',
      date: r.date || getTodayDateString(),
      shift: r.shift || 'DAY',
      repairer: activeRepairerName,
      repairerUsername: currentUserInfo.username || '',
      receivedBy: r.receivedBy || r.repairer || activeRepairerName,
      defectDesc: r.defectDesc || '',
      rootCause: r.rootCause || '',
      action: r.action || '',
      result: r.result || 'Đang sửa',
      status: r.status || 'Đang sửa',
      note: r.note || ''
    };

    window.ProductHistoryState.activeSubView = 'input';
    window.renderProductHistoryView();
    if (window.showToast) {
      window.showToast('info', `✏️ Đã tải sản phẩm [${r.qrCode}] lên form (KTV xử lý: ${activeRepairerName})`);
    }

    setTimeout(() => {
      const causeInput = document.getElementById('mobileInputRootCause');
      if (causeInput) {
        causeInput.focus();
        causeInput.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
    }, 150);
  };

  function collectTargetQrItemsFromDraft(d) {
    if (d.batchMode) {
      const queued = Array.isArray(d.batchQrItems) ? [...d.batchQrItems] : [];
      const manualInput = document.getElementById('mobileBatchQrManualInput');
      if (manualInput && manualInput.value.trim()) {
        const extraParts = manualInput.value.trim().split(/[\n,;]+/).map(x => x.trim()).filter(Boolean);
        const now = new Date();
        const nowStr = formatLocalDateTime(now);
        const nowIso = now.toISOString();
        extraParts.forEach(part => {
          if (!queued.some(it => (it.qrCode || '').trim().toLowerCase() === part.toLowerCase())) {
            const inProg = window.ProductHistoryState.records.find(r =>
              (r.qrCode || '').trim().toLowerCase() === part.toLowerCase() &&
              (r.result === 'Đang sửa' || r.result === 'Chờ linh kiện' || r.status === 'Đang sửa')
            );
            queued.push({
              qrCode: part,
              scanTime: (inProg && (inProg.scanTime || inProg.timestamp)) || nowStr,
              scannedAt: (inProg && (inProg.scannedAt || inProg.createdAt)) || nowIso,
              inProgressId: inProg ? inProg.id : '',
              receivedBy: inProg ? (inProg.receivedBy || inProg.repairer || '') : ''
            });
          }
        });
      }
      return queued;
    }

    const singleQr = (d.qrCode || '').trim();
    if (!singleQr) return [];
    return [{
      qrCode: singleQr,
      scanTime: d.scanTime || '',
      scannedAt: d.scannedAt || '',
      inProgressId: d.recordId || '',
      receivedBy: d.receivedBy || ''
    }];
  }

  function resolveEffectiveRepairerForSave(d) {
    const userInfo = getCurrentUserInfo();
    const typed = (d.repairer || '').trim();
    const chosen = (typed && typed !== 'Khách (Chỉ xem)') ? typed : userInfo.fullName;
    return {
      repairer: chosen,
      repairerUsername: userInfo.username || d.repairerUsername || ''
    };
  }

  function buildRepairRecordForTarget(d, item, index, now, mode, statusType) {
    const timestamp = formatLocalDateTime(now);
    const nowIso = now.toISOString();
    const targetId = item.inProgressId || (!d.batchMode && d.recordId) || '';
    const existingRec = targetId ? window.ProductHistoryState.records.find(r => r.id === targetId) : null;
    const scanTime = item.scanTime || (existingRec && (existingRec.scanTime || existingRec.timestamp)) || timestamp;
    const scannedAt = item.scannedAt || (existingRec && (existingRec.scannedAt || existingRec.createdAt)) || nowIso;
    const scanDt = parseDateTimeLoose(scanTime) || now;
    const derivedShift = computeProductionDateAndShiftFromDateObj(scanDt);
    const effectiveDate = (existingRec && existingRec._manualDateOverride && existingRec.date) ? existingRec.date : derivedShift.prodDate;
    const effectiveShift = (existingRec && existingRec._manualDateOverride && existingRec.shift) ? existingRec.shift : derivedShift.shift;
    const shiftName = effectiveShift === 'DAY' ? 'Ca Ngày' : 'Ca Đêm';
    const repInfo = resolveEffectiveRepairerForSave(d);
    const receivedBy = item.receivedBy || d.receivedBy || (existingRec && (existingRec.receivedBy || existingRec.repairer)) || repInfo.repairer;
    const issueAreaVal = (d.issueArea || '').trim() || (existingRec && existingRec.issueArea) || '';
    const isItemRecurring = !targetId && isQrRecurringConfirmed(d, item.qrCode);
    const hasBatchRecurringOthers = Boolean(d.confirmedRecurringMap && Object.keys(d.confirmedRecurringMap).length > 0);
    const noteVal = isItemRecurring
      ? ensureRecurringNoteText(d.note || '')
      : (hasBatchRecurringOthers ? stripRecurringNoteText(d.note || '') : (d.note || ''));

    if (mode === 'RECEIPT') {
      return {
        id: targetId || `PRH_${Date.now()}_${index}`,
        qrCode: item.qrCode,
        scanTime,
        scannedAt,
        statusUpdatedAt: timestamp,
        completedTime: '',
        completedAt: '',
        statusTransition: existingRec ? `${existingRec.status || 'Đang sửa'} ➔ Đang sửa` : 'Tiếp nhận lỗi ➔ Đang sửa',
        model: d.model || (d.stage === 'ASSEMBLY' ? 'Ajax StreetSiren white EU (напівфабрикат)' : 'Ajax Model'),
        stage: d.stage || 'ASSEMBLY',
        workcell: d.workcell || 'WCA',
        line: d.line || (d.stage === 'HARD TEST' ? 'HT A' : 'Line 1C'),
        issueArea: issueAreaVal,
        date: effectiveDate,
        shift: effectiveShift,
        shiftName,
        ...(existingRec && existingRec._manualDateOverride ? { _manualDateOverride: true } : {}),
        repairer: repInfo.repairer,
        repairerUsername: repInfo.repairerUsername,
        receivedBy,
        defectDesc: (d.defectDesc || '').trim(),
        rootCause: d.rootCause || '',
        action: d.action || '',
        result: 'Đang sửa',
        status: 'Đang sửa',
        note: noteVal,
        timestamp,
        createdAt: (existingRec && existingRec.createdAt) || nowIso
      };
    }

    let resultVal = 'OK';
    let statusVal = 'Input Line';
    let completedTime = timestamp;
    let completedAt = nowIso;
    let statusTransition = `${(existingRec && existingRec.status) || d.status || 'Đang sửa'} ➔ Input Line (OK)`;

    if (statusType === 'SCRAP') {
      resultVal = 'Hủy (Scrap)';
      statusVal = 'Hủy (Scrap)';
      completedTime = '';
      completedAt = '';
      statusTransition = `${(existingRec && existingRec.status) || d.status || 'Đang sửa'} ➔ Hủy (Scrap)`;
    } else if (statusType === 'WAITING_PARTS') {
      resultVal = 'Chờ linh kiện';
      statusVal = 'Đang sửa';
      completedTime = '';
      completedAt = '';
      statusTransition = `${(existingRec && existingRec.status) || d.status || 'Đang sửa'} ➔ Chờ linh kiện`;
    }

    return {
      id: targetId || `PRH_${Date.now()}_${index}`,
      qrCode: item.qrCode,
      scanTime,
      scannedAt,
      statusUpdatedAt: timestamp,
      completedTime,
      completedAt,
      statusTransition,
      repairDuration: completedTime ? formatRepairDuration(scanTime, completedTime) : '',
      model: d.model || (d.stage === 'ASSEMBLY' ? 'Ajax StreetSiren white EU (напівфабрикат)' : 'Ajax Model'),
      stage: d.stage || 'ASSEMBLY',
      workcell: d.workcell || 'WCA',
      line: d.line || (d.stage === 'HARD TEST' ? 'HT A' : 'Line 1C'),
      issueArea: issueAreaVal,
      date: effectiveDate,
      shift: effectiveShift,
      shiftName,
      ...(existingRec && existingRec._manualDateOverride ? { _manualDateOverride: true } : {}),
      repairer: repInfo.repairer,
      repairerUsername: repInfo.repairerUsername,
      receivedBy,
      defectDesc: (d.defectDesc || '').trim(),
      rootCause: d.rootCause || (statusType === 'SCRAP' ? 'Hư hỏng không thể phục hồi' : 'PCB NG'),
      action: d.action || (statusType === 'SCRAP' ? 'Báo hủy phế phẩm (Scrap)' : 'Đã sửa chữa và kiểm tra lại'),
      result: resultVal,
      status: statusVal,
      note: noteVal,
      timestamp,
      createdAt: (existingRec && existingRec.createdAt) || nowIso
    };
  }

  // Kiểm tra trùng thời điểm nhập (KTV bấm lưu double cùng 1 mã QR trong cùng thời điểm / trong vòng 3 phút)
  function findSimultaneousDuplicateTargets(draft, targets) {
    const records = (window.ProductHistoryState && Array.isArray(window.ProductHistoryState.records))
      ? window.ProductHistoryState.records
      : [];
    const nowMs = Date.now();
    const hits = [];

    (targets || []).forEach(item => {
      const targetId = item.inProgressId || (!draft.batchMode && draft.recordId) || '';
      if (targetId) return; // Đang cập nhật bản ghi Đang sửa sẵn có -> không phải nhập lặp mới
      const qrNorm = String(item.qrCode || '').trim().toLowerCase();
      if (!qrNorm) return;
      const itemScan = String(item.scanTime || draft.scanTime || '').trim();

      const matched = records.find(rec => {
        if (!rec) return false;
        if (String(rec.qrCode || '').trim().toLowerCase() !== qrNorm) return false;
        if (draft.confirmedRecurringMap && draft.confirmedRecurringMap[qrNorm]) return false;
        const recScan = String(rec.scanTime || '').trim();
        if (itemScan && recScan && itemScan === recScan) return true;
        const recMs = getRecordPrimaryTimeMs(rec);
        return recMs > 0 && Math.abs(nowMs - recMs) <= 180000; // Trong vòng 3 phút
      });

      if (matched) {
        hits.push({ qrCode: item.qrCode, existing: matched });
      }
    });
    return hits;
  }

  function alertSimultaneousDuplicateWarning(hits) {
    const lines = hits.slice(0, 6).map((h, i) => {
      const ex = h.existing || {};
      return `${i + 1}. QR: ${h.qrCode} (Đã nhập lúc ${ex.timestamp || ex.scanTime || '--'} • KTV: ${ex.repairer || '--'} • Lỗi: ${ex.defectDesc || '--'})`;
    });
    if (hits.length > 6) lines.push(`... và ${hits.length - 6} mã QR khác`);
    alert(
      `⚠️ CẢNH BÁO TRÙNG THỜI ĐIỂM NHẬP!\n\n` +
      `Hệ thống phát hiện ${hits.length} mã QR vừa được nhập trong cùng thời điểm:\n` +
      lines.join('\n') +
      `\n\nVui lòng kiểm tra lại xem bạn đã nhập mã này chưa để tránh bị nhập lặp (double)!`
    );
    if (window.showToast) {
      window.showToast('warning', `⚠️ Phát hiện ${hits.length} mã QR nhập trùng cùng thời điểm — vui lòng kiểm tra lại đã nhập chưa!`);
    }
  }

  // BƯỚC 1: LƯU TIẾP NHẬN SẢN PHẨM LỖI (HỖ TRỢ ĐƠN LẺ & QUÉT LOẠT NHIỀU QR - TRẠNG THÁI: ĐANG SỬA)
  window.handleSaveReceiptInProgress = async function(scanNext = false) {
    if (!canUserInputData()) {
      showRequireAuthModal();
      return;
    }
    const _dCheck = window.ProductHistoryState && window.ProductHistoryState.mobileDraft;
    if (!(_dCheck && _dCheck.editingRecordId)) {
      const overdue = getOverdueUnconfirmedRepairRecords();
      if (overdue.length > 0) {
        const msg = `🔒 KHÔNG THỂ NHẬP THÊM SẢN PHẨM MỚI! Hiện có ${overdue.length} sản phẩm lỗi hôm nay đã quá ${formatLdConfirmWindowLabel()} làm việc nhưng chưa được LD / GLD xác nhận. Vui lòng báo LD / GLD xác nhận để mở khóa!`;
        if (window.showToast) window.showToast('error', msg);
        alert(msg);
        return;
      }
    }
    if (window._prhMobileSaveInFlight) {
      if (window.showToast) window.showToast('warning', '⏳ Đang lưu dữ liệu, vui lòng chờ giây lát để tránh nhập lặp (double)!');
      return;
    }

    const d = window.ProductHistoryState.mobileDraft;
    const targets = collectTargetQrItemsFromDraft(d);
    const defectDesc = (d.defectDesc || '').trim();

    if (targets.length === 0) {
      alert(d.batchMode
        ? 'Danh sách Quét Loạt đang trống! Vui lòng bật Camera quét hoặc thêm ít nhất 1 mã QR.'
        : 'Vui lòng quét hoặc nhập Mã QR Code sản phẩm lỗi!');
      const inp = document.getElementById(d.batchMode ? 'mobileBatchQrManualInput' : 'mobileInputQrCode');
      if (inp) inp.focus();
      return;
    }

    if (!defectDesc) {
      alert('Vui lòng nhập Nội Dung Lỗi phát sinh của sản phẩm!');
      const inp = document.getElementById('mobileInputDefectDesc');
      if (inp) inp.focus();
      return;
    }

    const simDups = findSimultaneousDuplicateTargets(d, targets);
    if (simDups.length > 0) {
      alertSimultaneousDuplicateWarning(simDups);
      return;
    }

    const unconfirmedDup = getUnconfirmedDuplicateItems(d, targets);
    if (unconfirmedDup.length > 0) {
      window.openDuplicateQrConfirmForTargets(
        unconfirmedDup.map(it => it.qrCode),
        d.batchMode ? 'batch' : 'single',
        { type: 'RECEIPT', scanNext }
      );
      return;
    }

    window._prhMobileSaveInFlight = true;
    try {
      const now = new Date();
      const recordsToSave = targets.map((item, idx) => buildRepairRecordForTarget(d, item, idx, now, 'RECEIPT', 'Đang sửa'));
      const savedList = await saveProductRepairRecordsBatch(recordsToSave);
      const synced = savedList.length > 0 && savedList[0]._synced;

      if (window.showToast && synced) {
        if (recordsToSave.length > 1) {
          window.showToast('warning', `📦🔧 ĐÃ LƯU LOẠT ${recordsToSave.length} MÃ QR ➔ ĐANG SỬA (KTV: ${recordsToSave[0].repairer})`);
        } else {
          window.showToast('warning', `🔧 ĐÃ LƯU & ĐỒNG BỘ TIẾP NHẬN: QR [${recordsToSave[0].qrCode}] ➔ ĐANG SỬA (Scan lúc ${recordsToSave[0].scanTime})`);
        }
      }

      resetMobileDraftPreservingContext(d, !!d.batchMode);

      if (scanNext) {
        window.renderProductHistoryView();
        setTimeout(() => {
          window.handleStartCameraForMobileInput();
        }, 350);
      } else {
        window.renderProductHistoryView();
      }
    } finally {
      window._prhMobileSaveInFlight = false;
    }
  };

  // BƯỚC 2: HOÀN TẤT SỬA CHỮA (HỖ TRỢ ĐƠN LẺ & QUÉT LOẠT NHIỀU QR - OK / SCRAP / CHỜ LINH KIỆN)
  window.handleSaveCompletedRepair = async function(statusType = 'OK') {
    if (!canUserInputData()) {
      showRequireAuthModal();
      return;
    }
    const _dCheck2 = window.ProductHistoryState && window.ProductHistoryState.mobileDraft;
    if (!(_dCheck2 && _dCheck2.editingRecordId)) {
      const overdue = getOverdueUnconfirmedRepairRecords();
      if (overdue.length > 0) {
        const msg = `🔒 KHÔNG THỂ NHẬP THÊM SẢN PHẨM MỚI! Hiện có ${overdue.length} sản phẩm lỗi hôm nay đã quá ${formatLdConfirmWindowLabel()} làm việc nhưng chưa được LD / GLD xác nhận. Vui lòng báo LD / GLD xác nhận để mở khóa!`;
        if (window.showToast) window.showToast('error', msg);
        alert(msg);
        return;
      }
    }
    if (window._prhMobileSaveInFlight) {
      if (window.showToast) window.showToast('warning', '⏳ Đang lưu dữ liệu, vui lòng chờ giây lát để tránh nhập lặp (double)!');
      return;
    }

    const d = window.ProductHistoryState.mobileDraft;
    const targets = collectTargetQrItemsFromDraft(d);
    const defectDesc = (d.defectDesc || '').trim();

    if (targets.length === 0) {
      alert(d.batchMode
        ? 'Danh sách Quét Loạt đang trống! Vui lòng bật Camera quét hoặc thêm ít nhất 1 mã QR.'
        : 'Vui lòng quét hoặc nhập Mã QR Code sản phẩm!');
      const inp = document.getElementById(d.batchMode ? 'mobileBatchQrManualInput' : 'mobileInputQrCode');
      if (inp) inp.focus();
      return;
    }

    if (!defectDesc) {
      alert('Vui lòng nhập Nội Dung Lỗi phát sinh!');
      const inp = document.getElementById('mobileInputDefectDesc');
      if (inp) inp.focus();
      return;
    }

    if (statusType === 'OK') {
      const rootCause = (d.rootCause || '').trim();
      const action = (d.action || '').trim();
      if (!rootCause) {
        alert('Vui lòng nhập Nguyên Nhân gây ra lỗi trước khi hoàn tất sửa chữa (OK)!');
        const inp = document.getElementById('mobileInputRootCause');
        if (inp) inp.focus();
        return;
      }
      if (!action) {
        alert('Vui lòng nhập Cách Xử Lý / Khắc Phục đã thực hiện trước khi lưu trạng thái OK!');
        const inp = document.getElementById('mobileInputAction');
        if (inp) inp.focus();
        return;
      }
    }

    const simDups = findSimultaneousDuplicateTargets(d, targets);
    if (simDups.length > 0) {
      alertSimultaneousDuplicateWarning(simDups);
      return;
    }

    const unconfirmedDup = getUnconfirmedDuplicateItems(d, targets);
    if (unconfirmedDup.length > 0) {
      window.openDuplicateQrConfirmForTargets(
        unconfirmedDup.map(it => it.qrCode),
        d.batchMode ? 'batch' : 'single',
        { type: 'COMPLETE', statusType }
      );
      return;
    }

    if (statusType === 'SCRAP') {
      const label = targets.length > 1
        ? `${targets.length} sản phẩm trong danh sách Quét Loạt`
        : `sản phẩm QR [${targets[0].qrCode}]`;
      const confirmed = confirm(`Xác nhận báo HỦY PHẾ PHẨM (Scrap) cho ${label}?`);
      if (!confirmed) return;
    }

    window._prhMobileSaveInFlight = true;
    try {
      const now = new Date();
      const timestamp = formatLocalDateTime(now);
      const recordsToSave = targets.map((item, idx) => buildRepairRecordForTarget(d, item, idx, now, 'COMPLETE', statusType));
      const savedList = await saveProductRepairRecordsBatch(recordsToSave);
      const synced = savedList.length > 0 && savedList[0]._synced;

      if (window.showToast && synced) {
        const isBatch = recordsToSave.length > 1;
        const targetDesc = isBatch ? `LOẠT ${recordsToSave.length} MÃ QR` : `QR [${recordsToSave[0].qrCode}]`;
        if (statusType === 'OK') {
          window.showToast('success', `✅ ĐÃ HOÀN TẤT & ĐỒNG BỘ: ${targetDesc} ➔ OK (Input Line) lúc ${timestamp}`);
        } else if (statusType === 'SCRAP') {
          window.showToast('error', `🗑️ ĐÃ GHI NHẬN HỦY (SCRAP): ${targetDesc} lúc ${timestamp}`);
        } else {
          window.showToast('info', `⏳ ĐÃ LƯU CHỜ LINH KIỆN: ${targetDesc} lúc ${timestamp}`);
        }
      }

      resetMobileDraftPreservingContext(d, !!d.batchMode);
      window.renderProductHistoryView();
    } finally {
      window._prhMobileSaveInFlight = false;
    }
  };

  // Hàm tương thích ngược handleSaveMobileDraft
  window.handleSaveMobileDraft = async function(scanNext = false) {
    const d = window.ProductHistoryState.mobileDraft;
    if (d.result === 'Đang sửa' || d.status === 'Đang sửa') {
      return await window.handleSaveReceiptInProgress(scanNext);
    } else if (d.result === 'Hủy (Scrap)' || d.result === 'NG') {
      return await window.handleSaveCompletedRepair('SCRAP');
    } else {
      return await window.handleSaveCompletedRepair('OK');
    }
  };

  // ==========================================
  // CAMERA SCANNER FOR MOBILE INPUT (iOS SAFARI + ANDROID CHROME)
  // ==========================================
  function handleQrDecodedSuccess(rawValue, sourceLabel = 'QR') {
    const s = window.ProductHistoryState;
    const cleaned = String(rawValue || '').trim();
    if (!cleaned) return false;

    const now = new Date();
    const scanTimeStr = formatLocalDateTime(now);
    const scannedAtIso = now.toISOString();

    // CHẾ ĐỘ QUÉT LOẠT NHIỀU MÃ QR CÙNG 1 LỖI: giữ nguyên Camera & cộng dồn vào danh sách
    if (s.mobileDraft && s.mobileDraft.batchMode) {
      const dedupKey = cleaned.toLowerCase();
      const nowMs = now.getTime();
      if (!s._batchScanDedupMap) s._batchScanDedupMap = {};
      if (s._batchScanDedupMap[dedupKey] && (nowMs - s._batchScanDedupMap[dedupKey] < 1600)) {
        return false;
      }
      s._batchScanDedupMap[dedupKey] = nowMs;

      const addedRes = addQrToBatchQueue(cleaned, scanTimeStr, scannedAtIso);
      if (addedRes.added) {
        playBeepSound();
        triggerVibrate();
        if (addedRes.needsRecurringConfirm) {
          window.handleStopCameraScanner();
          window.openDuplicateQrConfirmForTargets([cleaned], 'batch', null);
          return true;
        }
        updateBatchCameraLiveBannerUI();
        if (window.showToast) {
          window.showToast('success', `📦 +1 QR [${cleaned}] ➔ Tổng loạt: ${addedRes.total} mã`);
        }
      } else if (addedRes.reason === 'duplicate' && window.showToast) {
        window.showToast('info', `Mã [${cleaned}] đã có trong danh sách loạt`);
      }
      return false;
    }

    playBeepSound();
    triggerVibrate();
    window.handleStopCameraScanner();
    if (window.showToast) {
      window.showToast('success', `📱 ĐÃ NHẬN DIỆN ${sourceLabel}: ${cleaned} (${scanTimeStr})`);
    }

    // Kiểm tra xem có sản phẩm nào đang sửa dở với mã QR này không
    const inProgress = s.records.find(r =>
      (r.qrCode || '').trim().toLowerCase() === cleaned.toLowerCase() &&
      isInProgressRecord(r)
    );
    if (inProgress) {
      window.handleEditInMobileDraft(inProgress.id);
      return true;
    }

    // Gán mã QR và thời gian Scan QR thực tế vào draft
    s.mobileDraft.qrCode = cleaned;
    s.mobileDraft.scanTime = scanTimeStr;
    s.mobileDraft.scannedAt = scannedAtIso;

    // Tự động tìm model nếu mã này đã từng sửa
    const existing = s.records.find(r => (r.qrCode || '').trim().toLowerCase() === cleaned.toLowerCase());
    if (existing) {
      if (existing.model) s.mobileDraft.model = existing.model;
      if (existing.workcell) s.mobileDraft.workcell = existing.workcell;
      if (existing.line) s.mobileDraft.line = existing.line;
    }

    const priorCompleted = findPriorCompletedRecordsForQr(cleaned);
    window.renderProductHistoryView();
    if (priorCompleted.length > 0 && !isQrRecurringConfirmed(s.mobileDraft, cleaned)) {
      window.openDuplicateQrConfirmForTargets([cleaned], 'single', null);
    }
    return true;
  }

  // ==========================================
  // HARDWARE BARCODE / 2D QR READER (USB / BLUETOOTH HID — MACOS / WIN)
  // ==========================================
  let _phBrController = null;

  function focusPhBarcodeReaderInput() {
    setTimeout(() => {
      const s = window.ProductHistoryState;
      if (!s || !s.isBarcodeReaderActive || s.duplicateQrConfirm) return;
      const inp = document.getElementById('phBarcodeReaderInput');
      if (inp) {
        try {
          inp.focus({ preventScroll: true });
        } catch (e) {
          try { inp.focus(); } catch (e2) {}
        }
      }
    }, 35);
  }

  function processPhBarcodeCode(cleaned) {
    const s = window.ProductHistoryState;
    if (!cleaned) {
      focusPhBarcodeReaderInput();
      return;
    }

    const now = new Date();
    s.barcodeReaderCount = (s.barcodeReaderCount || 0) + 1;
    s.barcodeReaderLastCode = cleaned;
    s.barcodeReaderLastTime = now.toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit', second: '2-digit' });

    const isBatch = !!(s.mobileDraft && s.mobileDraft.batchMode);
    handleQrDecodedSuccess(cleaned, 'Barcode Reader');
    if (isBatch && !s.duplicateQrConfirm) {
      window.renderProductHistoryView();
    }
    focusPhBarcodeReaderInput();
  }

  function getPhBrController() {
    if (!_phBrController && window.AjaxBarcodeReaderHelper && typeof window.AjaxBarcodeReaderHelper.createController === 'function') {
      _phBrController = window.AjaxBarcodeReaderHelper.createController({
        isActive: () => {
          const s = window.ProductHistoryState;
          if (!s || !s.isBarcodeReaderActive || s.activeSubView !== 'input' || s.duplicateQrConfirm) return false;
          const tabEl = document.getElementById('tab-product-qr-history');
          return !!(tabEl && tabEl.classList.contains('active'));
        },
        getInputEl: () => document.getElementById('phBarcodeReaderInput'),
        onLiveEcho: (txt) => {
          const el = document.getElementById('phBarcodeReaderLiveEcho');
          if (el) el.textContent = txt ? `Đang nhận: "${txt}"` : '';
        },
        onSubmit: (cleaned) => processPhBarcodeCode(cleaned)
      });
    }
    return _phBrController;
  }

  window.handleTogglePhBarcodeReader = function(forceState) {
    const s = window.ProductHistoryState;
    const next = typeof forceState === 'boolean' ? forceState : !s.isBarcodeReaderActive;
    if (next && s.isCameraScanning && typeof window.handleStopCameraScanner === 'function') {
      window.handleStopCameraScanner();
    }
    s.isBarcodeReaderActive = next;
    const ctrl = getPhBrController();
    if (ctrl) ctrl.clearTimers();
    window.renderProductHistoryView();
    if (next) {
      focusPhBarcodeReaderInput();
      if (window.showToast) {
        window.showToast('success', '🔫 Đã bật chế độ Barcode Reader (Chống gõ dấu Mac/Win) — Sẵn sàng bắn mã!');
      }
    }
  };

  window.handlePhBarcodeReaderKeyDown = function(e, inputEl) {
    const ctrl = getPhBrController();
    if (ctrl) {
      ctrl.handleInputKeyDown(e, inputEl);
    } else if (e && (e.key === 'Enter' || e.code === 'NumpadEnter' || e.key === 'Tab')) {
      e.preventDefault();
      window.handlePhBarcodeReaderSubmit(inputEl ? inputEl.value : '');
    }
  };

  window.handlePhBarcodeReaderTyping = function(val) {
    const ctrl = getPhBrController();
    if (ctrl) ctrl.handleInputTyping(val);
  };

  window.handlePhBarcodeReaderSubmit = function(rawVal) {
    const ctrl = getPhBrController();
    if (ctrl) {
      ctrl.submitNow(rawVal);
      return;
    }
    const cleaned = String(rawVal || '').replace(/[\r\n\t]+/g, '').trim();
    const inp = document.getElementById('phBarcodeReaderInput');
    if (inp) inp.value = '';
    processPhBarcodeCode(cleaned);
  };

  // Global HID Keyboard Wedge listener: bắt chuỗi súng bắn mã ngay cả khi không focus vào ô input
  if (typeof document !== 'undefined' && !window.__phBarcodeWedgeBound) {
    window.__phBarcodeWedgeBound = true;
    document.addEventListener('keydown', (e) => {
      const ctrl = getPhBrController();
      if (ctrl) ctrl.handleGlobalKeyDown(e);
    }, true);
  }

  function prepareVideoElementForIOS(video) {
    if (!video) return;
    video.muted = true;
    video.defaultMuted = true;
    video.playsInline = true;
    video.autoplay = true;
    video.setAttribute('playsinline', 'true');
    video.setAttribute('webkit-playsinline', 'true');
    video.setAttribute('muted', 'true');
    video.setAttribute('autoplay', 'true');
  }

  function getCameraTargetConfig(target = 'mobile') {
    const s = window.ProductHistoryState;
    if (target === 'summary') {
      const lk = s.summaryLookup || (s.summaryLookup = {
        isOpen: false,
        query: '',
        isScanning: false,
        mediaStream: null,
        cameraZoom: 1,
        cameraDeviceId: ''
      });
      return {
        target: 'summary',
        isScanning: () => !!lk.isScanning,
        setScanning: (v) => { lk.isScanning = !!v; },
        getStream: () => lk.mediaStream,
        setStream: (st) => { lk.mediaStream = st; },
        getZoom: () => lk.cameraZoom || 1,
        setZoom: (z) => { lk.cameraZoom = z; },
        getDeviceId: () => lk.cameraDeviceId || '',
        setDeviceId: (id) => { lk.cameraDeviceId = id || ''; },
        videoId: 'summaryCameraVideo',
        statusId: 'summaryCameraStatusText',
        tapBtnId: 'summaryCameraTapPlayBtn',
        zoomBtnSelector: '#summaryQrLookupModal button[data-camera-zoom="summary"]',
        rerender: () => {
          if (typeof window.renderSummaryQrLookupModalContent === 'function') {
            window.renderSummaryQrLookupModalContent();
          }
        },
        onDecoded: (rawVal, srcLabel) => handleSummaryQrLookupDecoded(rawVal, srcLabel)
      };
    }

    return {
      target: 'mobile',
      isScanning: () => !!s.isCameraScanning,
      setScanning: (v) => { s.isCameraScanning = !!v; },
      getStream: () => s.mediaStream,
      setStream: (st) => { s.mediaStream = st; },
      getZoom: () => s.cameraZoom || 1,
      setZoom: (z) => { s.cameraZoom = z; },
      getDeviceId: () => s.cameraDeviceId || '',
      setDeviceId: (id) => { s.cameraDeviceId = id || ''; },
      videoId: 'mobileCameraVideo',
      statusId: 'mobileCameraStatusText',
      tapBtnId: 'mobileCameraTapPlayBtn',
      zoomBtnSelector: 'button[onclick="window.handleToggleCameraZoom()"]',
      rerender: () => { window.renderProductHistoryView(); },
      onDecoded: (rawVal, srcLabel) => handleQrDecodedSuccess(rawVal, srcLabel)
    };
  }

  function updateCameraStatusUIForTarget(target, statusText, showTapBtn = false) {
    const cfg = getCameraTargetConfig(target);
    const statusEl = document.getElementById(cfg.statusId);
    if (statusEl && statusText) statusEl.textContent = statusText;
    const tapBtn = document.getElementById(cfg.tapBtnId);
    if (tapBtn) tapBtn.style.display = showTapBtn ? 'flex' : 'none';
  }

  function updateCameraStatusUI(statusText, showTapBtn = false) {
    updateCameraStatusUIForTarget('mobile', statusText, showTapBtn);
  }

  function buildZXingReader() {
    if (!window.ZXing || typeof window.ZXing.MultiFormatReader !== 'function') return null;
    try {
      const reader = new window.ZXing.MultiFormatReader();
      if (window.ZXing.DecodeHintType && window.ZXing.BarcodeFormat) {
        const hints = new Map();
        hints.set(window.ZXing.DecodeHintType.TRY_HARDER, true);
        hints.set(window.ZXing.DecodeHintType.POSSIBLE_FORMATS, [
          window.ZXing.BarcodeFormat.QR_CODE,
          window.ZXing.BarcodeFormat.DATA_MATRIX,
          window.ZXing.BarcodeFormat.CODE_128,
          window.ZXing.BarcodeFormat.CODE_39,
          window.ZXing.BarcodeFormat.EAN_13,
          window.ZXing.BarcodeFormat.AZTEC
        ]);
        reader.setHints(hints);
      }
      return reader;
    } catch (e) {
      return null;
    }
  }

  function decodeCanvasWithEngines(canvas, ctx, zxingReader) {
    if (!canvas || !ctx || canvas.width <= 0 || canvas.height <= 0) return null;

    if (typeof window.jsQR === 'function') {
      try {
        const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
        const qrRes = window.jsQR(imgData.data, canvas.width, canvas.height, { inversionAttempts: 'attemptBoth' });
        if (qrRes && qrRes.data) return { data: qrRes.data, format: 'QR' };
      } catch (e) {}
    }

    if (zxingReader && window.ZXing && window.ZXing.HTMLCanvasElementLuminanceSource && window.ZXing.BinaryBitmap && window.ZXing.HybridBinarizer) {
      try {
        const source = new window.ZXing.HTMLCanvasElementLuminanceSource(canvas);
        const bitmap = new window.ZXing.BinaryBitmap(new window.ZXing.HybridBinarizer(source));
        const res = zxingReader.decode(bitmap);
        if (res && typeof res.getText === 'function' && res.getText()) {
          return { data: res.getText(), format: 'QR/2D' };
        }
      } catch (e) {
        if (typeof window.ZXing.InvertedLuminanceSource === 'function') {
          try {
            const source = new window.ZXing.HTMLCanvasElementLuminanceSource(canvas);
            const invSource = new window.ZXing.InvertedLuminanceSource(source);
            const invBitmap = new window.ZXing.BinaryBitmap(new window.ZXing.HybridBinarizer(invSource));
            const resInv = zxingReader.decode(invBitmap);
            if (resInv && typeof resInv.getText === 'function' && resInv.getText()) {
              return { data: resInv.getText(), format: 'QR/2D' };
            }
          } catch (e2) {}
        }
      } finally {
        try { if (typeof zxingReader.reset === 'function') zxingReader.reset(); } catch (e3) {}
      }
    }
    return null;
  }

  function stopCameraStreamForTarget(target = 'mobile', skipRerender = false) {
    const cfg = getCameraTargetConfig(target);
    cfg.setScanning(false);
    const stream = cfg.getStream();
    if (stream) {
      try {
        stream.getTracks().forEach(track => track.stop());
      } catch (e) {}
      cfg.setStream(null);
    }
    if (!skipRerender) {
      cfg.rerender();
    }
  }

  window.handleRetryCameraPlayForTarget = async function(target = 'mobile') {
    const cfg = getCameraTargetConfig(target);
    const video = document.getElementById(cfg.videoId);
    if (!video) return;
    prepareVideoElementForIOS(video);
    const stream = cfg.getStream();
    if (stream && video.srcObject !== stream) {
      video.srcObject = stream;
    }
    try {
      await video.play();
      updateCameraStatusUIForTarget(target, `🎥 Camera đã bật (${video.videoWidth || '?'}×${video.videoHeight || '?'}) — Đưa mã QR vào khung`, false);
    } catch (err) {
      updateCameraStatusUIForTarget(target, '⚠️ Safari chặn tự phát — hãy kiểm tra quyền Camera', true);
    }
  };

  window.handleRetryCameraPlay = async function() {
    return window.handleRetryCameraPlayForTarget('mobile');
  };

  window.handleToggleCameraZoomForTarget = function(target = 'mobile') {
    const cfg = getCameraTargetConfig(target);
    const nextZoom = cfg.getZoom() === 2 ? 1 : 2;
    cfg.setZoom(nextZoom);
    const video = document.getElementById(cfg.videoId);
    if (video) {
      video.style.transform = `scale(${nextZoom === 2 ? 1.85 : 1})`;
    }
    try {
      const stream = cfg.getStream();
      if (stream) {
        const track = stream.getVideoTracks()[0];
        if (track && typeof track.getCapabilities === 'function' && typeof track.applyConstraints === 'function') {
          const caps = track.getCapabilities();
          if (caps && caps.zoom) {
            const targetZoom = nextZoom === 2 ? Math.min(caps.zoom.max || 2, 2) : (caps.zoom.min || 1);
            track.applyConstraints({ advanced: [{ zoom: targetZoom }] }).catch(() => {});
          }
        }
      }
    } catch (e) {}
    const zoomBtns = document.querySelectorAll(cfg.zoomBtnSelector);
    zoomBtns.forEach(btn => { btn.textContent = `🔍 Zoom ${nextZoom === 2 ? '1x' : '2x'}`; });
    if (window.showToast) {
      window.showToast('info', nextZoom === 2 ? '🔍 Đã bật Zoom 2x để quét tem QR nhỏ' : '🔍 Đã chuyển về Zoom 1x');
    }
  };

  window.handleToggleCameraZoom = function() {
    window.handleToggleCameraZoomForTarget('mobile');
  };

  window.handleSwitchCameraDeviceForTarget = async function(target = 'mobile') {
    const s = window.ProductHistoryState;
    const cfg = getCameraTargetConfig(target);
    try {
      if (navigator.mediaDevices && typeof navigator.mediaDevices.enumerateDevices === 'function') {
        const devs = await navigator.mediaDevices.enumerateDevices();
        const cams = devs.filter(d => d.kind === 'videoinput');
        if (cams.length > 0) s.availableCameras = cams;
      }
    } catch (e) {}

    const cams = s.availableCameras || [];
    if (cams.length <= 1) {
      if (window.showToast) window.showToast('info', 'Thiết bị hiện chỉ báo 1 ống kính khả dụng');
      return;
    }

    const curIdx = cams.findIndex(c => c.deviceId === cfg.getDeviceId());
    const nextCam = cams[(curIdx + 1) % cams.length];
    cfg.setDeviceId(nextCam.deviceId);
    cfg.setScanning(false);
    await window.handleStartCameraForTarget(target, nextCam.deviceId);
  };

  window.handleSwitchCameraDevice = async function() {
    return window.handleSwitchCameraDeviceForTarget('mobile');
  };

  window.handleStartCameraForTarget = async function(target = 'mobile', overrideDeviceId = null) {
    const s = window.ProductHistoryState;
    const cfg = getCameraTargetConfig(target);
    if (cfg.isScanning() && !overrideDeviceId) return;

    // Đảm bảo chỉ mở 1 luồng camera tại một thời điểm để tránh tranh chấp phần cứng trên Mobile
    const otherTarget = target === 'mobile' ? 'summary' : 'mobile';
    stopCameraStreamForTarget(otherTarget, true);

    // Kích hoạt AudioContext & render trước khung <video> đồng bộ ngay trong cú chạm để giữ quyền phát của iPhone Safari
    unlockAudioContextForIOS();

    const prevStream = cfg.getStream();
    if (prevStream) {
      try {
        prevStream.getTracks().forEach(track => track.stop());
      } catch (e) {}
      cfg.setStream(null);
    }

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      const httpsNote = (typeof window !== 'undefined' && !window.isSecureContext)
        ? '\n\nLưu ý cho iPhone/Safari: Vui lòng mở web qua HTTPS (link GitHub/Render) hoặc localhost để Safari cấp quyền Camera.'
        : '';
      alert('Trình duyệt không hỗ trợ truy cập Camera trực tiếp. Vui lòng nhập trực tiếp mã QR.' + httpsNote);
      return;
    }

    // Dựng trước DOM <video> và kích hoạt gesture đồng bộ cho iOS WebKit trước khi await getUserMedia
    cfg.setScanning(true);
    const existingVid = document.getElementById(cfg.videoId);
    if (existingVid) existingVid.srcObject = null;
    cfg.rerender();

    const syncVideo = document.getElementById(cfg.videoId);
    if (syncVideo) {
      prepareVideoElementForIOS(syncVideo);
      try { syncVideo.play().catch(() => {}); } catch (e) {}
    }

    try {
      const targetDeviceId = typeof overrideDeviceId === 'string' && overrideDeviceId ? overrideDeviceId : (cfg.getDeviceId() || '');
      const constraintsCandidates = [];

      if (targetDeviceId) {
        constraintsCandidates.push({
          video: { deviceId: { exact: targetDeviceId }, width: { ideal: 1280 }, height: { ideal: 720 } },
          audio: false
        });
        constraintsCandidates.push({
          video: { deviceId: { exact: targetDeviceId } },
          audio: false
        });
      }

      constraintsCandidates.push(
        { video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false },
        { video: { facingMode: 'environment' }, audio: false },
        { video: true, audio: false }
      );

      let stream = null;
      let lastErr = null;
      for (let i = 0; i < constraintsCandidates.length; i++) {
        try {
          stream = await navigator.mediaDevices.getUserMedia(constraintsCandidates[i]);
          if (stream) break;
        } catch (err) {
          lastErr = err;
        }
      }
      if (!stream) {
        throw lastErr || new Error('Không mở được Camera');
      }

      if (!cfg.isScanning()) {
        try { stream.getTracks().forEach(track => track.stop()); } catch (e) {}
        return;
      }

      // Lưu deviceId thực tế & bật lấy nét liên tục (trên thiết bị hỗ trợ)
      try {
        const videoTrack = stream.getVideoTracks()[0];
        if (videoTrack) {
          const settings = typeof videoTrack.getSettings === 'function' ? videoTrack.getSettings() : null;
          if (settings && settings.deviceId) cfg.setDeviceId(settings.deviceId);
          if (typeof videoTrack.getCapabilities === 'function' && typeof videoTrack.applyConstraints === 'function') {
            const caps = videoTrack.getCapabilities();
            if (caps && Array.isArray(caps.focusMode) && caps.focusMode.includes('continuous')) {
              videoTrack.applyConstraints({ advanced: [{ focusMode: 'continuous' }] }).catch(() => {});
            }
          }
        }
        if (navigator.mediaDevices && typeof navigator.mediaDevices.enumerateDevices === 'function') {
          navigator.mediaDevices.enumerateDevices().then(devs => {
            s.availableCameras = devs.filter(d => d.kind === 'videoinput');
          }).catch(() => {});
        }
      } catch (e) {}

      cfg.setStream(stream);

      let video = document.getElementById(cfg.videoId);
      if (!video) {
        cfg.rerender();
        video = document.getElementById(cfg.videoId);
      }

      if (video && cfg.isScanning()) {
        prepareVideoElementForIOS(video);
        video.srcObject = stream;
        try {
          await video.play();
          updateCameraStatusUIForTarget(target, '🎥 Đang quét mã QR / DataMatrix...', false);
        } catch (playErr) {
          console.warn('Video play error on iOS:', playErr);
          updateCameraStatusUIForTarget(target, '⚠️ Chạm vào khung video bên dưới để bật hình ảnh Camera', true);
        }
        startScanningLoop(video, target);
      }
    } catch (err) {
      console.error('Lỗi mở camera:', err);
      cfg.setScanning(false);
      cfg.rerender();
      alert('Không thể mở Camera: ' + (err && err.message ? err.message : err) + '. Hãy vào Cài đặt Safari/Trình duyệt -> Cấp quyền Camera cho trang web.');
    }
  };

  window.handleStartCameraForMobileInput = async function(overrideDeviceId = null) {
    return window.handleStartCameraForTarget('mobile', overrideDeviceId);
  };

  window.handleStopCameraForTarget = function(target = 'mobile', skipRerender = false) {
    stopCameraStreamForTarget(target, skipRerender);
  };

  window.handleStopCameraScanner = function(skipRerender = false) {
    stopCameraStreamForTarget('mobile', !!skipRerender);
  };

  function startScanningLoop(video, target = 'mobile') {
    const cfg = getCameraTargetConfig(target);
    let detector = null;
    if (window.BarcodeDetector) {
      try {
        detector = new window.BarcodeDetector({ formats: ['qr_code', 'data_matrix', 'code_128', 'ean_13'] });
      } catch (e) {
        try {
          detector = new window.BarcodeDetector({ formats: ['qr_code'] });
        } catch (e2) {}
      }
    }

    const zxingReader = buildZXingReader();
    const scanCanvas = document.createElement('canvas');
    const scanCtx = scanCanvas.getContext('2d', { willReadFrequently: true });
    let tickCount = 0;

    function scanVideoCanvasFrame() {
      if (!scanCtx || !video || video.videoWidth <= 0 || video.videoHeight <= 0) return null;
      const vw = video.videoWidth;
      const vh = video.videoHeight;
      tickCount++;
      const curZoom = cfg.getZoom();

      // Nếu bật Zoom 2x hoặc tick chẵn: quét vùng trung tâm phóng đại để bắt tem QR nhỏ / bo mạch
      if (curZoom === 2 || tickCount % 2 === 0) {
        const cropRatio = curZoom === 2 ? 0.5 : 0.65;
        const cropW = Math.max(1, Math.round(vw * cropRatio));
        const cropH = Math.max(1, Math.round(vh * cropRatio));
        const sx = Math.round((vw - cropW) / 2);
        const sy = Math.round((vh - cropH) / 2);
        const targetW = Math.min(cropW, 720);
        const targetH = Math.round((targetW / cropW) * cropH);
        scanCanvas.width = targetW;
        scanCanvas.height = targetH;
        scanCtx.drawImage(video, sx, sy, cropW, cropH, 0, 0, targetW, targetH);
      } else {
        const scale = Math.min(1, 800 / Math.max(vw, vh));
        const cw = Math.max(1, Math.round(vw * scale));
        const ch = Math.max(1, Math.round(vh * scale));
        scanCanvas.width = cw;
        scanCanvas.height = ch;
        scanCtx.drawImage(video, 0, 0, vw, vh, 0, 0, cw, ch);
      }

      // Chạy ZXing ở mỗi 2 tick để giải mã cả DataMatrix & Code128 mà vẫn giữ khung hình mượt trên iPhone
      return decodeCanvasWithEngines(scanCanvas, scanCtx, tickCount % 2 === 1 ? zxingReader : null);
    }

    async function scanLoop() {
      if (!cfg.isScanning() || !video || video.ended) return;

      try {
        if (video.paused && video.srcObject) {
          updateCameraStatusUIForTarget(target, '⚠️ Chạm vào khung bên dưới để tiếp tục Camera', true);
        } else if (video.readyState >= 2 && video.videoWidth > 0 && video.videoHeight > 0) {
          const engines = [
            detector ? 'Native' : '',
            typeof window.jsQR === 'function' ? 'jsQR' : '',
            zxingReader ? 'ZXing' : ''
          ].filter(Boolean).join('+');
          updateCameraStatusUIForTarget(target, `🎥 ${video.videoWidth}×${video.videoHeight} • Đang quét (${engines || 'Canvas'})`, false);

          // Engine 1: Native BarcodeDetector (Android Chrome / Desktop Chromium)
          if (detector) {
            const codes = await detector.detect(video);
            if (codes && codes.length > 0 && codes[0].rawValue) {
              if (cfg.onDecoded(codes[0].rawValue, 'QR')) return;
            }
          }

          // Engine 2 & 3: jsQR + ZXing MultiFormatReader (iPhone iOS Safari & Cross-browser)
          const decoded = scanVideoCanvasFrame();
          if (decoded && decoded.data) {
            if (cfg.onDecoded(decoded.data, decoded.format || 'QR')) return;
          }
        }
      } catch (err) {}

      if (cfg.isScanning()) {
        setTimeout(() => {
          if (cfg.isScanning()) {
            requestAnimationFrame(scanLoop);
          }
        }, 90);
      }
    }

    requestAnimationFrame(scanLoop);
  }

  window.handleUploadQrImageForTarget = async function(e, target = 'mobile') {
    const file = e && e.target && e.target.files && e.target.files[0];
    if (!file) return;
    const cfg = getCameraTargetConfig(target);

    try {
      const img = new Image();
      const objUrl = URL.createObjectURL(file);
      img.src = objUrl;
      img.onload = async () => {
        try {
          if (window.BarcodeDetector) {
            try {
              const detector = new window.BarcodeDetector({ formats: ['qr_code', 'data_matrix', 'code_128', 'ean_13'] });
              const codes = await detector.detect(img);
              if (codes && codes.length > 0 && codes[0].rawValue) {
                cfg.onDecoded(codes[0].rawValue, 'ảnh QR');
                return;
              }
            } catch (eDet) {}
          }

          const canvas = document.createElement('canvas');
          const ctx = canvas.getContext('2d', { willReadFrequently: true });
          const scale = Math.min(1, 1024 / Math.max(img.width, img.height));
          canvas.width = Math.max(1, Math.round(img.width * scale));
          canvas.height = Math.max(1, Math.round(img.height * scale));
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

          const decoded = decodeCanvasWithEngines(canvas, ctx, buildZXingReader());
          if (decoded && decoded.data) {
            cfg.onDecoded(decoded.data, 'ảnh QR');
            return;
          }

          alert('Không tìm thấy mã QR trong ảnh vừa chọn. Vui lòng thử chụp lại góc thẳng và rõ nét hơn.');
        } catch (err2) {
          alert('Lỗi phân tích ảnh QR: ' + err2.message);
        } finally {
          try { URL.revokeObjectURL(objUrl); } catch (er) {}
        }
      };
    } catch (err) {
      alert('Không thể đọc ảnh: ' + err.message);
    }
  };

  window.handleUploadQrImageForMobile = async function(e) {
    return window.handleUploadQrImageForTarget(e, 'mobile');
  };

  // ==========================================
  // SCAN QR TRA CỨU TRONG TAB TỔNG HỢP DATA (ADMIN & VIEWER)
  // ==========================================
  function handleSummaryQrLookupDecoded(rawValue, sourceLabel = 'QR') {
    const cleaned = String(rawValue || '').trim();
    if (!cleaned) return false;

    const s = window.ProductHistoryState;
    if (!s.summaryLookup) s.summaryLookup = {};
    s.summaryLookup.query = cleaned;
    stopCameraStreamForTarget('summary', true);
    playBeepSound();
    triggerVibrate();

    const exactCount = (s.records || []).filter(r =>
      (r.qrCode || '').trim().toLowerCase() === cleaned.toLowerCase()
    ).length;

    if (window.showToast) {
      window.showToast(
        exactCount > 0 ? 'success' : 'warning',
        exactCount > 0
          ? `✅ QR [${cleaned}] (${sourceLabel}): ĐÃ ĐƯỢC INPUT (${exactCount} lần)`
          : `⚠️ QR [${cleaned}] (${sourceLabel}): CHƯA TỪNG ĐƯỢC INPUT trong tab Tổng hợp`
      );
    }

    window.renderSummaryQrLookupModalContent();
    return true;
  }

  function buildSummaryLookupResultHtml(queryRaw) {
    const s = window.ProductHistoryState;
    const allRecords = s.records || [];
    const q = String(queryRaw || '').trim();

    if (!q) {
      return `
        <div style="background: rgba(15, 23, 42, 0.72); border: 1px dashed rgba(148, 163, 184, 0.35); border-radius: 8px; padding: 1rem; text-align: center; color: #94a3b8; font-size: 0.84rem; line-height: 1.5;">
          Quét Camera trực tiếp, chọn ảnh QR, dùng súng bắn mã vạch hoặc nhập mã QR vào ô trên để kiểm tra xem mã này <strong>đã từng được input</strong> trong Tab Tổng hợp hay chưa.
          <div style="margin-top: 0.35rem; font-size: 0.75rem; color: #64748b;">
            Hiện có <strong style="color: #38bdf8;">${allRecords.length}</strong> bản ghi lịch sử sửa chữa đang được đồng bộ.
          </div>
        </div>
      `;
    }

    const qLower = q.toLowerCase();
    const exactMatches = allRecords
      .filter(r => (r.qrCode || '').trim().toLowerCase() === qLower)
      .sort((a, b) => (b.timestamp || b.createdAt || '').localeCompare(a.timestamp || a.createdAt || ''));

    if (exactMatches.length > 0) {
      const latest = exactMatches[0];
      const matchedQr = (latest.qrCode || q).trim();
      const latestStatus = latest.status || latest.result || 'Input Line';
      const isPending = isInProgressRecord(latest);
      const isScrap = latestStatus === 'Hủy (Scrap)' || latest.result === 'Hủy (Scrap)';
      const stColor = isPending ? '#fbbf24' : (isScrap ? '#f87171' : '#34d399');
      const qrBoxHtml = renderLifecycleQrBoxHtml(matchedQr, 96);

      return `
        <div style="display: flex; flex-direction: column; gap: 0.75rem;">
          <div style="background: rgba(16, 185, 129, 0.14); border: 1.5px solid rgba(16, 185, 129, 0.55); border-radius: 9px; padding: 0.8rem 0.9rem; display: flex; align-items: center; justify-content: space-between; gap: 0.75rem; flex-wrap: wrap;">
            <div style="flex: 1; min-width: 220px;">
              <div style="font-weight: 900; font-size: 0.95rem; color: #34d399; display: flex; align-items: center; gap: 0.35rem;">
                <span>✅ ĐÃ ĐƯỢC INPUT TRONG TAB TỔNG HỢP</span>
                <span style="background: rgba(16, 185, 129, 0.25); border: 1px solid rgba(16, 185, 129, 0.5); color: #6ee7b7; padding: 0.1rem 0.45rem; border-radius: 99px; font-size: 0.75rem;">
                  ${exactMatches.length} lần
                </span>
              </div>
              <div style="margin-top: 0.35rem; font-size: 0.8rem; color: #e2e8f0; line-height: 1.5;">
                <div>• Mã QR: <strong class="font-mono" style="color: #38bdf8;">${matchedQr}</strong> • Model: <strong>${latest.model || '--'}</strong></div>
                <div>• Hiện trạng mới nhất: <strong style="color: ${stColor};">${latestStatus}</strong> (${latest.result || '--'})</div>
                <div>• Công đoạn / Nơi PS: <strong>${latest.stage || '--'}</strong> / <strong>${resolveRecordIssueArea(latest)}</strong> • ${latest.workcell || 'WCA'} - <strong>${latest.line || '--'}</strong></div>
                <div>• Ngày / Ca: <strong>${latest.date || '--'}</strong> (${latest.shiftName || (latest.shift === 'NIGHT' ? 'Ca Đêm' : 'Ca Ngày')}) • Lần cuối: <strong>${latest.timestamp || '--'}</strong></div>
                <div>• KTV: <strong>${latest.repairer || '--'}</strong> • Lỗi: <span style="color: #f87171; font-weight: 700;">${latest.defectDesc || '--'}</span></div>
                ${(latest.note || '').trim() ? `<div>• Ghi chú: <span style="color: #fbbf24; font-weight: 800;">📌 ${(latest.note || '').trim()}</span></div>` : ''}
              </div>
            </div>
            ${qrBoxHtml}
          </div>

          <div style="max-height: 185px; overflow-y: auto; display: flex; flex-direction: column; gap: 0.4rem;">
            ${exactMatches.slice(0, 5).map((m, idx) => `
              <div style="background: rgba(15, 23, 42, 0.75); border: 1px solid rgba(255,255,255,0.08); border-radius: 6px; padding: 0.5rem 0.7rem; font-size: 0.75rem; color: #cbd5e1; display: flex; justify-content: space-between; gap: 0.5rem; flex-wrap: wrap;">
                <div>
                  <strong style="color: #38bdf8;">Lần ${exactMatches.length - idx}:</strong>
                  <span>${m.stage || '--'} (${resolveRecordIssueArea(m)}) • ${m.line || '--'}</span> —
                  <span style="color: #f87171;">${m.defectDesc || '--'}</span>
                  ${(m.note || '').trim() ? `<span style="color: #fbbf24; font-weight: 700;"> [📌 ${m.note.trim()}]</span>` : ''}
                </div>
                <div style="text-align: right; color: #94a3b8;">
                  <strong style="color: ${isInProgressRecord(m) ? '#fbbf24' : '#34d399'};">${m.result || m.status || 'OK'}</strong> • ${m.timestamp || m.date || ''}
                </div>
              </div>
            `).join('')}
          </div>

          <div style="display: flex; gap: 0.5rem; justify-content: flex-end; flex-wrap: wrap;">
            <button
              type="button"
              onclick="window.handleCloseSummaryQrLookupModal(); window.handleOpenQrLifecycleModal('${encodeURIComponent(matchedQr)}');"
              style="padding: 0.5rem 0.9rem; border-radius: 7px; background: rgba(56, 189, 248, 0.18); color: #38bdf8; border: 1px solid rgba(56, 189, 248, 0.55); font-weight: 800; font-size: 0.8rem; cursor: pointer;"
            >
              🕒 Xem Dòng Thời Gian Chi Tiết
            </button>
            <button
              type="button"
              onclick="window.handleFilterSummaryByScannedQr('${encodeURIComponent(matchedQr)}')"
              style="padding: 0.5rem 0.95rem; border-radius: 7px; background: #0284c7; color: #fff; border: none; font-weight: 800; font-size: 0.8rem; cursor: pointer;"
            >
              🎯 Lọc Bảng Theo QR Này
            </button>
          </div>
        </div>
      `;
    }

    // Không khớp chính xác: kiểm tra gợi ý khớp gần đúng (contains) nếu có
    const partialQrs = Array.from(new Set(
      allRecords
        .filter(r => (r.qrCode || '').toLowerCase().includes(qLower))
        .map(r => (r.qrCode || '').trim())
        .filter(Boolean)
    )).slice(0, 6);

    return `
      <div style="display: flex; flex-direction: column; gap: 0.7rem;">
        <div style="background: rgba(239, 68, 68, 0.12); border: 1.5px solid rgba(239, 68, 68, 0.5); border-radius: 9px; padding: 0.85rem 0.95rem;">
          <div style="font-weight: 900; font-size: 0.95rem; color: #f87171;">
            ❌ CHƯA TỪNG ĐƯỢC INPUT TRONG TAB TỔNG HỢP DATA
          </div>
          <div style="margin-top: 0.3rem; font-size: 0.82rem; color: #e2e8f0; line-height: 1.5;">
            Mã QR <strong class="font-mono" style="color: #fff; background: #0f172a; padding: 0.12rem 0.45rem; border-radius: 4px; border: 1px solid rgba(255,255,255,0.2);">${q}</strong> chưa có bản ghi nào trong <strong>${allRecords.length} bản ghi</strong> hiện tại của hệ thống.
          </div>
        </div>

        ${partialQrs.length > 0 ? `
          <div style="background: rgba(245, 158, 11, 0.1); border: 1px solid rgba(245, 158, 11, 0.4); border-radius: 7px; padding: 0.65rem 0.8rem;">
            <div style="font-size: 0.76rem; font-weight: 800; color: #fbbf24; margin-bottom: 0.35rem;">💡 Gợi ý mã QR gần giống đã từng input:</div>
            <div style="display: flex; flex-wrap: wrap; gap: 0.35rem;">
              ${partialQrs.map(pq => `
                <button
                  type="button"
                  onclick="window.handlePickPartialLookupQr('${encodeURIComponent(pq)}')"
                  style="font-family: monospace; font-size: 0.76rem; font-weight: 700; padding: 0.25rem 0.55rem; border-radius: 5px; background: #0f172a; color: #38bdf8; border: 1px solid rgba(56, 189, 248, 0.45); cursor: pointer;"
                >
                  ${pq}
                </button>
              `).join('')}
            </div>
          </div>
        ` : ''}

        <div style="display: flex; justify-content: flex-end;">
          <button
            type="button"
            onclick="window.handleStartNewInputFromLookup('${encodeURIComponent(q)}')"
            style="padding: 0.5rem 0.9rem; border-radius: 7px; background: rgba(16, 185, 129, 0.16); color: #34d399; border: 1px solid rgba(16, 185, 129, 0.5); font-weight: 800; font-size: 0.8rem; cursor: pointer;"
          >
            📱 Chuyển sang Nhập Lỗi Mới cho QR này
          </button>
        </div>
      </div>
    `;
  }

  window.renderSummaryQrLookupModalContent = function() {
    const s = window.ProductHistoryState;
    const lk = s.summaryLookup || (s.summaryLookup = {
      isOpen: false, query: '', isScanning: false, mediaStream: null, cameraZoom: 1, cameraDeviceId: ''
    });
    const modal = document.getElementById('summaryQrLookupModal');
    const content = document.getElementById('summaryQrLookupContent');
    if (!modal || !content) return;

    if (modal.parentNode !== document.body) {
      document.body.appendChild(modal);
    }

    const activeVideo = document.getElementById('summaryCameraVideo');
    const keepVideoAlive = Boolean(lk.isScanning && lk.mediaStream && activeVideo && activeVideo.srcObject === lk.mediaStream);
    if (keepVideoAlive) {
      const box = document.getElementById('summaryLookupResultBox');
      if (box) box.innerHTML = buildSummaryLookupResultHtml(lk.query);
      return;
    }

    const escQ = (lk.query || '').replace(/"/g, '&quot;');
    content.innerHTML = `
      <div style="display: flex; flex-direction: column; gap: 0.75rem;">
        <div style="display: flex; gap: 0.45rem; flex-wrap: wrap;">
          ${!lk.isScanning ? `
            <button
              type="button"
              onclick="window.handleStartCameraForTarget('summary')"
              style="flex: 2; min-width: 190px; padding: 0.6rem 0.85rem; border-radius: 8px; background: linear-gradient(135deg, #0284c7, #0369a1); color: #fff; border: 1px solid #38bdf8; font-weight: 900; font-size: 0.85rem; cursor: pointer;"
            >
              📷 BẬT CAMERA QUÉT QR TRA CỨU
            </button>
          ` : `
            <button
              type="button"
              onclick="window.handleStopCameraForTarget('summary')"
              style="flex: 2; min-width: 180px; padding: 0.6rem 0.85rem; border-radius: 8px; background: #dc2626; color: #fff; border: none; font-weight: 900; font-size: 0.85rem; cursor: pointer;"
            >
              ⏹️ DỪNG CAMERA
            </button>
            <button
              type="button"
              data-camera-zoom="summary"
              onclick="window.handleToggleCameraZoomForTarget('summary')"
              style="padding: 0.6rem 0.75rem; border-radius: 8px; background: rgba(56, 189, 248, 0.18); color: #38bdf8; border: 1px solid rgba(56, 189, 248, 0.5); font-weight: 800; font-size: 0.8rem; cursor: pointer;"
            >
              🔍 Zoom ${lk.cameraZoom === 2 ? '1x' : '2x'}
            </button>
            <button
              type="button"
              onclick="window.handleSwitchCameraDeviceForTarget('summary')"
              style="padding: 0.6rem 0.75rem; border-radius: 8px; background: rgba(168, 85, 247, 0.18); color: #c084fc; border: 1px solid rgba(168, 85, 247, 0.5); font-weight: 800; font-size: 0.8rem; cursor: pointer;"
            >
              🔄 Đổi Cam
            </button>
          `}

          <label style="flex: 1; min-width: 150px; padding: 0.6rem 0.75rem; border-radius: 8px; background: rgba(255,255,255,0.08); color: #cbd5e1; border: 1px solid rgba(255,255,255,0.2); font-weight: 800; font-size: 0.8rem; cursor: pointer; display: inline-flex; align-items: center; justify-content: center; gap: 0.3rem; margin: 0;">
            <span>🖼️ Chọn Ảnh QR</span>
            <input type="file" accept="image/*" style="display: none;" onchange="window.handleUploadQrImageForTarget(event, 'summary')" />
          </label>
        </div>

        ${lk.isScanning ? `
          <div id="summaryCameraContainer" style="background: #000; border-radius: 10px; padding: 0.5rem; border: 2px solid #38bdf8; text-align: center;">
            <div style="position: relative; width: 100%; max-height: 250px; overflow: hidden; border-radius: 8px; background: #0f172a;">
              <video id="summaryCameraVideo" autoplay playsinline webkit-playsinline muted style="width: 100%; height: 240px; object-fit: cover; display: block; transition: transform 0.2s ease; transform: scale(${lk.cameraZoom === 2 ? 1.85 : 1});"></video>
              <button
                type="button"
                id="summaryCameraTapPlayBtn"
                onclick="window.handleRetryCameraPlayForTarget('summary')"
                style="display: none; position: absolute; inset: 0; width: 100%; height: 100%; background: rgba(2, 6, 23, 0.78); border: none; color: #38bdf8; font-weight: 900; font-size: 0.9rem; cursor: pointer; align-items: center; justify-content: center; flex-direction: column; gap: 0.35rem; z-index: 3;"
              >
                <span style="font-size: 1.6rem;">▶️</span>
                <span>Chạm để bật Camera</span>
              </button>
            </div>
            <div id="summaryCameraStatusText" style="font-size: 0.72rem; font-weight: 700; color: #94a3b8; margin-top: 0.35rem;">
              🎥 Đang khởi tạo Camera tra cứu...
            </div>
          </div>
        ` : ''}

        <div style="display: flex; gap: 0.4rem; flex-wrap: wrap;">
          <input
            type="text"
            id="summaryLookupManualInput"
            class="font-mono"
            placeholder="Quét súng barcode hoặc nhập mã QR để kiểm tra lịch sử..."
            value="${escQ}"
            oninput="window.handleSummaryLookupInputChange(this.value)"
            onkeydown="if(event.key === 'Enter') { event.preventDefault(); window.handleSubmitSummaryLookup(); }"
            style="flex: 1; min-width: 210px; padding: 0.55rem 0.8rem; font-size: 0.9rem; font-weight: 700; background: #0b1329; color: #38bdf8; border: 1.5px solid #38bdf8; border-radius: 8px; outline: none;"
          />
          ${lk.query ? `
            <button
              type="button"
              onclick="window.handleSummaryLookupInputChange('', true)"
              style="padding: 0 0.7rem; border-radius: 8px; background: rgba(239,68,68,0.18); color: #f87171; border: 1px solid rgba(239,68,68,0.4); font-weight: 800; cursor: pointer;"
              title="Xóa mã đang tra cứu"
            >
              ✕
            </button>
          ` : ''}
          <button
            type="button"
            onclick="window.handleSubmitSummaryLookup()"
            style="padding: 0.55rem 0.95rem; border-radius: 8px; background: #0284c7; color: #fff; border: none; font-weight: 800; font-size: 0.82rem; cursor: pointer;"
          >
            🔍 Tra Cứu
          </button>
        </div>

        <div id="summaryLookupResultBox">
          ${buildSummaryLookupResultHtml(lk.query)}
        </div>
      </div>
    `;
  };

  window.handleOpenSummaryQrLookupModal = function(resetQuery = false) {
    const s = window.ProductHistoryState;
    if (!s.summaryLookup) {
      s.summaryLookup = { isOpen: false, query: '', isScanning: false, mediaStream: null, cameraZoom: 1, cameraDeviceId: '' };
    }
    s.summaryLookup.isOpen = true;
    if (resetQuery) s.summaryLookup.query = '';
    const modal = document.getElementById('summaryQrLookupModal');
    if (!modal) return;
    if (modal.parentNode !== document.body) {
      document.body.appendChild(modal);
    }
    window.renderSummaryQrLookupModalContent();
    modal.style.display = 'flex';
    setTimeout(() => {
      const inp = document.getElementById('summaryLookupManualInput');
      if (inp && !s.summaryLookup.isScanning) inp.focus();
    }, 80);
  };

  window.handleCloseSummaryQrLookupModal = function() {
    const s = window.ProductHistoryState;
    if (s.summaryLookup) {
      s.summaryLookup.isOpen = false;
    }
    stopCameraStreamForTarget('summary', true);
    const modal = document.getElementById('summaryQrLookupModal');
    if (modal) modal.style.display = 'none';
  };

  window.handleSummaryLookupInputChange = function(value, resetInputDom = false) {
    const s = window.ProductHistoryState;
    if (!s.summaryLookup) s.summaryLookup = {};
    s.summaryLookup.query = String(value || '');
    if (resetInputDom) {
      window.renderSummaryQrLookupModalContent();
      return;
    }
    const resultBox = document.getElementById('summaryLookupResultBox');
    if (resultBox) {
      resultBox.innerHTML = buildSummaryLookupResultHtml(s.summaryLookup.query);
    }
  };

  window.handleSubmitSummaryLookup = function() {
    const inp = document.getElementById('summaryLookupManualInput');
    const val = inp ? inp.value : ((window.ProductHistoryState.summaryLookup && window.ProductHistoryState.summaryLookup.query) || '');
    handleSummaryQrLookupDecoded(val, 'nhập/quét QR');
  };

  window.handlePickPartialLookupQr = function(encodedQr) {
    const qrCode = decodeURIComponent(encodedQr || '');
    const s = window.ProductHistoryState;
    if (!s.summaryLookup) s.summaryLookup = {};
    s.summaryLookup.query = qrCode;
    window.renderSummaryQrLookupModalContent();
  };

  window.handleFilterSummaryByScannedQr = function(encodedQr) {
    const qrCode = decodeURIComponent(encodedQr || '').trim();
    window.handleCloseSummaryQrLookupModal();
    window.ProductHistoryState.scannedQrFilter = qrCode;
    window.ProductHistoryState.activeSubView = 'summary';
    window.renderProductHistoryView();
    if (window.showToast && qrCode) {
      window.showToast('info', `🎯 Đang lọc bảng theo mã QR: ${qrCode}`);
    }
  };

  window.handleClearScannedQrFilter = function() {
    window.ProductHistoryState.scannedQrFilter = '';
    window.renderProductHistoryView();
  };

  window.handleStartNewInputFromLookup = function(encodedQr) {
    const qrCode = decodeURIComponent(encodedQr || '').trim();
    window.handleCloseSummaryQrLookupModal();
    if (!canUserInputData()) {
      showRequireAuthModal();
      return;
    }
    const s = window.ProductHistoryState;
    const now = new Date();
    resetMobileDraftPreservingContext(s.mobileDraft, false);
    s.mobileDraft.qrCode = qrCode;
    s.mobileDraft.scanTime = formatLocalDateTime(now);
    s.mobileDraft.scannedAt = now.toISOString();
    s.activeSubView = 'input';
    window.renderProductHistoryView();
  };

  // ==========================================
  // BỘ LỌC VÀ TÌM KIẾM CHO ADMIN & VIEWER
  // ==========================================
  window.handleFilterChange = function(field, value) {
    window.ProductHistoryState[field] = value;
    window.renderProductHistoryView();
  };

  window.handleProductHistoryDateRangeChange = function(field, value) {
    const s = window.ProductHistoryState;
    s.selectedDate = '';
    s[field] = String(value || '').trim();
    if (s.fromDate && s.toDate && s.fromDate > s.toDate) {
      if (field === 'fromDate') s.toDate = s.fromDate;
      else s.fromDate = s.toDate;
    }
    window.renderProductHistoryView();
  };

  window.handleProductHistoryDatePreset = function(preset) {
    const s = window.ProductHistoryState;
    s.selectedDate = '';
    if (preset === 'MASTER') {
      const mp = getMasterSchedulePeriodIso();
      if (mp.fromDate || mp.toDate) {
        s.fromDate = mp.fromDate;
        s.toDate = mp.toDate;
        if (window.showToast) window.showToast('success', `🔗 Đã đồng bộ giai đoạn theo Kế Hoạch Tổng Thể (${s.fromDate} ➔ ${s.toDate})`);
      } else if (window.showToast) {
        window.showToast('warning', '⚠️ Chưa có giai đoạn đang chọn ở Kế Hoạch Tổng Thể!');
      }
    } else if (preset === 'FACTORY_WEEK') {
      const fw = (window.AppStore && typeof window.AppStore.getFactoryWeekRange === 'function')
        ? window.AppStore.getFactoryWeekRange()
        : null;
      if (fw) {
        s.fromDate = toIsoDateSafe(fw.fromDate || fw.from);
        s.toDate = toIsoDateSafe(fw.toDate || fw.to);
        if (window.showToast) window.showToast('info', `📆 Đã chọn Tuần Nhà Máy (${s.fromDate} ➔ ${s.toDate})`);
      }
    } else if (preset === 'FROM_DEC1') {
      s.fromDate = '2026-12-01';
      s.toDate = getTodayDateString();
      if (window.showToast) window.showToast('info', `📅 Đã chọn giai đoạn từ 01/12/2026 ➔ ${s.toDate}`);
    } else if (preset === 'TODAY') {
      const todayIso = getTodayDateString();
      s.fromDate = todayIso;
      s.toDate = todayIso;
    } else if (preset === 'ALL') {
      s.fromDate = '';
      s.toDate = '';
    }
    window.renderProductHistoryView();
  };

  window.handleQuickFilterLineShift = function(lineVal, shiftVal, dateIso) {
    const s = window.ProductHistoryState;
    const nextLine = (lineVal && lineVal !== 'Chưa gán Line') ? lineVal : 'ALL';
    const nextShift = shiftVal || 'ALL';
    const nextDate = (dateIso && /^\d{4}-\d{2}-\d{2}$/.test(dateIso)) ? dateIso : '';

    const sameLine = s.selectedLine === nextLine;
    const sameShift = s.selectedShift === nextShift;
    const sameDate = !nextDate || (s.fromDate === nextDate && s.toDate === nextDate);

    if (sameLine && sameShift && sameDate && (nextLine !== 'ALL' || nextShift !== 'ALL' || nextDate)) {
      if (nextLine !== 'ALL') s.selectedLine = 'ALL';
      if (nextShift !== 'ALL') s.selectedShift = 'ALL';
      if (nextDate) { s.fromDate = ''; s.toDate = ''; s.selectedDate = ''; }
    } else {
      if (lineVal !== undefined && lineVal !== null) s.selectedLine = nextLine;
      if (shiftVal !== undefined && shiftVal !== null) s.selectedShift = nextShift;
      if (nextDate) {
        s.selectedDate = '';
        s.fromDate = nextDate;
        s.toDate = nextDate;
      }
    }
    window.renderProductHistoryView();
  };

  window.handleResetProductHistoryFilters = function() {
    const s = window.ProductHistoryState;
    s.selectedStage = 'ALL';
    s.selectedIssueArea = 'ALL';
    s.selectedWorkcell = 'ALL';
    s.selectedDate = '';
    s.fromDate = '';
    s.toDate = '';
    s.selectedShift = 'ALL';
    s.selectedLine = 'ALL';
    s.selectedModel = 'ALL';
    s.selectedDefect = 'ALL';
    s.selectedRepairer = 'ALL';
    s.selectedResult = 'ALL';
    s.selectedStatus = 'ALL';
    s.searchKeyword = '';
    s.scannedQrFilter = '';
    s.selectedInlineRowIds = [];
    s.inlineEditingRowIds = [];
    s.inlineEditDraftMap = {};
    s.inlineEditFocusField = '';
    window.renderProductHistoryView();
    if (window.showToast) window.showToast('info', 'Đã đặt lại toàn bộ bộ lọc');
  };

  // =========================================================================
  // PHÂN QUYỀN XÓA: KHÓA QUYỀN XÓA ĐỐI VỚI KTV -> PHẢI XIN PHÊ DUYỆT ADMIN
  // =========================================================================
  window.handleDeleteRepairRecord = function(recordId) {
    const role = getCurrentUserRole();
    const r = window.ProductHistoryState.records.find(item => item.id === recordId);
    if (!r) return;

    // NẾU LÀ ADMIN: Có toàn quyền xóa trực tiếp sau khi xác nhận
    if (role === 'admin') {
      const confirmed = confirm(
        `[ADMIN TOÀN QUYỀN]
` +
        `Bạn có chắc chắn muốn XÓA VĨNH VIỄN dữ liệu sửa chữa của sản phẩm lỗi này không?

` +
        `• QR Code: ${r.qrCode}
` +
        `• Model: ${r.model}
` +
        `• Lỗi phát sinh: ${r.defectDesc}
` +
        `• Công đoạn: ${r.stage} (${r.line || ''})`
      );
      if (!confirmed) return;
      deleteProductRepairRecord(recordId);
      return;
    }

    // NẾU LÀ KTV HOẶC CÁC USER KHÁC: BỊ KHÓA QUYỀN XÓA TRỰC TIẾP!
    // Mở Modal yêu cầu xin phê duyệt xóa và nhập đầy đủ lý do
    window.handleOpenDeleteRequestModal(recordId);
  };

  window.handleDeleteSelectedRepairRecords = async function() {
    if (getCurrentUserRole() !== 'admin') {
      if (window.showToast) window.showToast('warning', '⚠️ Chỉ tài khoản Admin mới có quyền xóa hàng loạt!');
      return;
    }

    const s = window.ProductHistoryState;
    const selectedIds = Array.from(new Set((s.selectedInlineRowIds || []).map(x => String(x || '').trim()).filter(Boolean)));
    const recordMap = new Map((s.records || []).map(r => [String(r.id || ''), r]));
    const targets = selectedIds.map(id => recordMap.get(id)).filter(Boolean);

    if (targets.length === 0) {
      if (window.showToast) {
        window.showToast('warning', '⚠️ Vui lòng tích chọn ít nhất 1 dòng ở cột ngoài cùng bên trái để xóa hàng loạt!');
      }
      return;
    }

    const previewLines = targets.slice(0, 5).map((r, idx) =>
      `${idx + 1}. QR: ${r.qrCode || r.id} | ${r.model || ''} | ${r.defectDesc || ''}`
    );
    if (targets.length > 5) {
      previewLines.push(`... và ${targets.length - 5} bản ghi khác`);
    }

    const confirmed = confirm(
      `[ADMIN XÓA HÀNG LOẠT - TOÀN QUYỀN]\n` +
      `Bạn có chắc chắn muốn XÓA VĨNH VIỄN ${targets.length} bản ghi lịch sử sửa chữa đã chọn không?\n` +
      `Thao tác này sẽ xóa cả trên Local và GitHub Cloud!\n\n` +
      previewLines.join('\n')
    );
    if (!confirmed) return;

    await deleteProductRepairRecordsBatch(targets.map(r => r.id), { isBatch: true });
  };

  window.handleOpenDeleteRequestModal = function(recordId) {
    const r = window.ProductHistoryState.records.find(item => item.id === recordId);
    if (!r) return;

    // Kiểm tra xem đã có yêu cầu xin xóa PENDING chưa
    const existingReq = (window.ProductHistoryState.deleteRequests || []).find(
      req => req.recordId === recordId && req.status === 'PENDING'
    );
    if (existingReq) {
      alert(
        `⚠️ BẢN GHI NÀY ĐÃ ĐƯỢC GỬI YÊU CẦU XIN XÓA ĐANG CHỜ ADMIN DUYỆT!

` +
        `• Người gửi yêu cầu: ${existingReq.requester}
` +
        `• Thời gian gửi: ${existingReq.timestamp || existingReq.createdAt}
` +
        `• Lý do xin xóa: ${existingReq.reason}

` +
        `Vui lòng chờ Admin xem xét phê duyệt!`
      );
      return;
    }

    window.ProductHistoryState.pendingDeleteRecordId = recordId;
    renderDeleteRequestModal(r);
  };

  window.handleCloseDeleteRequestModal = function() {
    window.ProductHistoryState.pendingDeleteRecordId = null;
    const modal = document.getElementById('repairDeleteRequestModal');
    if (modal) modal.remove();
  };

  window.handleSubmitRepairDeleteRequest = async function() {
    const recordId = window.ProductHistoryState.pendingDeleteRecordId;
    if (!recordId) return;
    const r = window.ProductHistoryState.records.find(item => item.id === recordId);
    if (!r) return;

    const reasonEl = document.getElementById('repairDeleteReasonInput');
    const reason = (reasonEl ? reasonEl.value : '').trim();

    if (!reason || reason.length < 8) {
      alert('Vui lòng nhập đầy đủ và chi tiết lý do vì sao xin xóa dữ liệu của sản phẩm lỗi (tối thiểu 8 ký tự) để Admin có căn cứ xem xét phê duyệt!');
      if (reasonEl) reasonEl.focus();
      return;
    }

    const requester = getCurrentUserName();
    const req = {
      id: 'DEL_REQ_' + Date.now(),
      recordId: r.id,
      qrCode: r.qrCode || '',
      model: r.model || '',
      stage: r.stage || '',
      line: r.line || '',
      workcell: r.workcell || 'WCA',
      defectDesc: r.defectDesc || '',
      result: r.result || 'Đang sửa',
      requester,
      reason,
      status: 'PENDING',
      createdAt: new Date().toISOString(),
      timestamp: `${getTodayDateString()} ${new Date().toTimeString().split(' ')[0]}`
    };

    if (!Array.isArray(window.ProductHistoryState.deleteRequests)) {
      window.ProductHistoryState.deleteRequests = [];
    }
    window.ProductHistoryState.deleteRequests.unshift(req);

    try {
      localStorage.setItem('AJAX_REPAIR_DELETE_REQUESTS', JSON.stringify(window.ProductHistoryState.deleteRequests));
    } catch (e) {}

    if (!isGitHubPagesOrigin()) {
      try {
        await fetch('/api/repair-delete-requests', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'submit', request: req })
        });
      } catch (e) {}
    }

    try {
      await syncRepairDeleteRequestToGitHubCloud(req, 'submit');
    } catch (e) {}

    window.handleCloseDeleteRequestModal();

    if (window.showToast) {
      window.showToast('warning', `📤 ĐÃ GỬI YÊU CẦU: Xin xóa mã QR [${r.qrCode}] đã được gửi đến Admin chờ phê duyệt!`);
    }
    window.renderProductHistoryView();
  };

  function renderDeleteRequestModal(r) {
    let existing = document.getElementById('repairDeleteRequestModal');
    if (existing) existing.remove();

    const requester = getCurrentUserName();
    const modalHtml = `
      <div id="repairDeleteRequestModal" style="position: fixed; inset: 0; background: rgba(0,0,0,0.85); backdrop-filter: blur(6px); display: flex; align-items: center; justify-content: center; z-index: 10001; padding: 1rem; animation: fadeIn 0.2s ease;">
        <div style="background: #1e293b; border: 2px solid #ef4444; border-radius: 12px; width: 100%; max-width: 520px; box-shadow: 0 20px 40px rgba(0,0,0,0.7); overflow: hidden; display: flex; flex-direction: column;">
          
          <!-- Header -->
          <div style="background: linear-gradient(135deg, rgba(239, 68, 68, 0.2), rgba(185, 28, 28, 0.25)); border-bottom: 1.5px solid rgba(239, 68, 68, 0.4); padding: 0.85rem 1.15rem; display: flex; align-items: center; justify-content: space-between;">
            <div style="font-weight: 900; font-size: 1rem; color: #f87171; display: flex; align-items: center; gap: 0.5rem;">
              <span>🔒 📋</span>
              <span>YÊU CẦU XIN PHÊ DUYỆT XÓA DỮ LIỆU</span>
            </div>
            <button type="button" onclick="window.handleCloseDeleteRequestModal()" style="background: none; border: none; color: #94a3b8; font-size: 1.2rem; cursor: pointer; padding: 0.2rem 0.4rem;">✕</button>
          </div>

          <!-- Body -->
          <div style="padding: 1.15rem; display: flex; flex-direction: column; gap: 0.85rem;">
            
            <div style="background: rgba(245, 158, 11, 0.12); border: 1px solid rgba(245, 158, 11, 0.35); border-radius: 6px; padding: 0.6rem 0.75rem; font-size: 0.775rem; color: #fbbf24; line-height: 1.4;">
              ⚠️ <strong>Quyền hạn KTV:</strong> Bạn không thể tự ý xóa dữ liệu sửa chữa. Mọi thao tác xóa phải được <strong>Admin phê duyệt</strong> và có đầy đủ lý do minh bạch.
            </div>

            <!-- Tóm tắt thông tin sản phẩm lỗi xin xóa -->
            <div style="background: #0f172a; border: 1px solid rgba(255,255,255,0.1); border-radius: 8px; padding: 0.75rem 0.85rem; font-size: 0.8rem;">
              <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 0.35rem;">
                <span style="font-family: monospace; font-size: 0.95rem; font-weight: 900; color: #38bdf8;">${r.qrCode}</span>
                <span style="font-size: 0.7rem; padding: 0.1rem 0.4rem; border-radius: 4px; background: rgba(168, 85, 247, 0.2); color: #c084fc; font-weight: 700;">${r.stage} - ${r.line || ''}</span>
              </div>
              <div style="color: #f8fafc; font-weight: 700; margin-bottom: 0.25rem;">${r.model || 'Chưa chọn Model'}</div>
              <div style="color: #f87171; font-size: 0.75rem;">Nội dung lỗi: <strong>${r.defectDesc || '--'}</strong></div>
              <div style="color: #94a3b8; font-size: 0.72rem; margin-top: 0.25rem;">
                Kết quả: <strong style="color: #fbbf24;">${r.result || 'Đang sửa'}</strong> • Người ghi nhận: <strong>${r.repairer || '--'}</strong>
              </div>
            </div>

            <!-- Người gửi yêu cầu -->
            <div>
              <label style="display: block; font-size: 0.75rem; font-weight: 700; color: #cbd5e1; margin-bottom: 0.25rem;">Người gửi yêu cầu xin xóa:</label>
              <input type="text" value="${requester}" readonly style="width: 100%; padding: 0.5rem 0.75rem; font-size: 0.825rem; font-weight: 700; background: #0b1329; color: #38bdf8; border: 1px solid rgba(255,255,255,0.15); border-radius: 6px; box-sizing: border-box;" />
            </div>

            <!-- Lý do xin xóa (BẮT BUỘC) -->
            <div>
              <label style="display: block; font-size: 0.78rem; font-weight: 800; color: #f87171; margin-bottom: 0.35rem;">
                LÝ DO VÌ SAO XIN XÓA DỮ LIỆU CỦA SẢN PHẨM LỖI (BẮT BUỘC):
              </label>
              <textarea
                id="repairDeleteReasonInput"
                rows="3"
                placeholder="Ví dụ: Quét nhầm mã QR bo mạch khác khi thao tác, ghi nhận nhầm nội dung lỗi không thể sửa lại, sản phẩm thử nghiệm nhập thử hệ thống..."
                style="width: 100%; padding: 0.6rem 0.75rem; font-size: 0.85rem; font-family: inherit; background: #0f172a; color: #f8fafc; border: 1.5px solid rgba(239, 68, 68, 0.45); border-radius: 6px; box-sizing: border-box; resize: vertical;"
              ></textarea>
              <div style="font-size: 0.7rem; color: #94a3b8; margin-top: 0.25rem;">
                * Lý do chi tiết sẽ được chuyển trực tiếp cho Admin xem xét để quyết định duyệt xóa hay từ chối.
              </div>
            </div>

          </div>

          <!-- Footer -->
          <div style="background: rgba(15, 23, 42, 0.9); border-top: 1px solid rgba(255, 255, 255, 0.1); padding: 0.75rem 1.15rem; display: flex; justify-content: flex-end; gap: 0.5rem;">
            <button
              type="button"
              onclick="window.handleCloseDeleteRequestModal()"
              style="padding: 0.55rem 1rem; border-radius: 6px; background: rgba(255,255,255,0.08); color: #cbd5e1; border: 1px solid rgba(255,255,255,0.2); font-weight: 700; font-size: 0.825rem; cursor: pointer;"
            >
              ✕ Hủy bỏ
            </button>
            <button
              type="button"
              onclick="window.handleSubmitRepairDeleteRequest()"
              style="padding: 0.55rem 1.25rem; border-radius: 6px; background: linear-gradient(135deg, #ef4444, #dc2626); color: #fff; font-weight: 900; font-size: 0.85rem; border: none; cursor: pointer; display: flex; align-items: center; gap: 0.35rem; box-shadow: 0 4px 12px rgba(239, 68, 68, 0.4);"
            >
              <span>📤</span>
              <span>GỬI YÊU CẦU CHO ADMIN</span>
            </button>
          </div>

        </div>
      </div>
    `;

    document.body.insertAdjacentHTML('beforeend', modalHtml);
    setTimeout(() => {
      const inp = document.getElementById('repairDeleteReasonInput');
      if (inp) inp.focus();
    }, 100);
  }

  // =========================================================================
  // GIAO DIỆN XÉT DUYỆT CỦA ADMIN (ADMIN DELETE APPROVAL WORKFLOW)
  // =========================================================================
  window.handleOpenAdminDeleteApprovalModal = function() {
    renderAdminDeleteApprovalModal();
  };

  window.handleCloseAdminDeleteApprovalModal = function() {
    const modal = document.getElementById('adminDeleteApprovalModal');
    if (modal) modal.remove();
  };

  window.handleAdminApproveDelete = async function(requestId) {
    const s = window.ProductHistoryState;
    const req = (s.deleteRequests || []).find(r => r.id === requestId);
    if (!req) return;

    const confirmed = confirm(
      `[ADMIN PHÊ DUYỆT XÓA]
` +
      `Xác nhận phê duyệt và XÓA VĨNH VIỄN sản phẩm [${req.qrCode}] khỏi hệ thống?

` +
      `• Lý do của KTV: ${req.reason}`
    );
    if (!confirmed) return;

    const adminName = getCurrentUserName();

    // 1. Cập nhật trạng thái request
    req.status = 'APPROVED';
    req.reviewedBy = adminName;
    req.reviewedAt = `${getTodayDateString()} ${new Date().toTimeString().split(' ')[0]}`;

    // 2. Xóa bản ghi trong records
    const recId = req.recordId;
    if (window._sessionDeletedRepairIds instanceof Set && recId) {
      window._sessionDeletedRepairIds.add(recId);
    }
    if (window._sessionSavedRepairMap instanceof Map && recId) {
      window._sessionSavedRepairMap.delete(recId);
    }
    s.records = s.records.filter(r => r.id !== recId);

    try {
      localStorage.setItem('AJAX_PRODUCT_REPAIR_HISTORY', JSON.stringify(s.records));
      localStorage.setItem('AJAX_REPAIR_DELETE_REQUESTS', JSON.stringify(s.deleteRequests));
    } catch (e) {}

    // 3. Gửi API lưu kết quả & đồng bộ GitHub Cloud
    if (!isGitHubPagesOrigin()) {
      try {
        await fetch('/api/repair-delete-requests', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'approve', requestId, adminName })
        });
      } catch (e) {}

      try {
        await fetch('/api/product-repair-history', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'delete', id: recId })
        });
      } catch (e) {}
    }

    try {
      await syncRepairDeleteRequestToGitHubCloud(requestId, 'approve', { adminName, reviewedAt: req.reviewedAt });
    } catch (e) {}

    window.handleCloseAdminDeleteApprovalModal();

    if (window.showToast) {
      window.showToast('success', `✅ ĐÃ PHÊ DUYỆT: Bản ghi sản phẩm [${req.qrCode}] đã được xóa vĩnh viễn!`);
    }
    window.renderProductHistoryView();
  };

  window.handleAdminRejectDelete = async function(requestId) {
    const s = window.ProductHistoryState;
    const req = (s.deleteRequests || []).find(r => r.id === requestId);
    if (!req) return;

    const rejectReason = prompt('Nhập lý do từ chối yêu cầu xin xóa này (để KTV được biết):', 'Dữ liệu sản phẩm lỗi cần được lưu giữ để thống kê tỷ lệ Scrap/NG.');
    if (rejectReason === null) return; // KTV bấm cancel

    const adminName = getCurrentUserName();
    req.status = 'REJECTED';
    req.reviewedBy = adminName;
    req.reviewedAt = `${getTodayDateString()} ${new Date().toTimeString().split(' ')[0]}`;
    req.rejectReason = rejectReason.trim() || 'Admin từ chối yêu cầu xóa.';

    try {
      localStorage.setItem('AJAX_REPAIR_DELETE_REQUESTS', JSON.stringify(s.deleteRequests));
    } catch (e) {}

    if (!isGitHubPagesOrigin()) {
      try {
        await fetch('/api/repair-delete-requests', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'reject', requestId, adminName, rejectReason: req.rejectReason })
        });
      } catch (e) {}
    }

    try {
      await syncRepairDeleteRequestToGitHubCloud(requestId, 'reject', {
        adminName,
        reviewedAt: req.reviewedAt,
        rejectReason: req.rejectReason
      });
    } catch (e) {}

    window.handleCloseAdminDeleteApprovalModal();

    if (window.showToast) {
      window.showToast('info', `❌ ĐÃ TỪ CHỐI XIN XÓA: Dữ liệu sản phẩm [${req.qrCode}] được giữ nguyên an toàn!`);
    }
    window.renderProductHistoryView();
  };

  window.handleShowPendingDeleteInfo = function(recordId) {
    const s = window.ProductHistoryState;
    const req = (s.deleteRequests || []).find(r => r.recordId === recordId && r.status === 'PENDING');
    if (!req) return;

    alert(
      `⏳ YÊU CẦU XIN XÓA ĐANG CHỜ ADMIN DUYỆT:

` +
      `• Mã QR: ${req.qrCode}
` +
      `• Model: ${req.model}
` +
      `• Người gửi: ${req.requester} (${req.timestamp || req.createdAt})
` +
      `• Lý do xin xóa: ${req.reason}

` +
      `Vui lòng chờ Admin phê duyệt trước khi bản ghi bị xóa!`
    );
  };

  function renderAdminDeleteApprovalModal() {
    let existing = document.getElementById('adminDeleteApprovalModal');
    if (existing) existing.remove();

    const s = window.ProductHistoryState;
    const pendingList = (s.deleteRequests || []).filter(r => r.status === 'PENDING');
    const historyList = (s.deleteRequests || []).filter(r => r.status !== 'PENDING').slice(0, 10);

    const modalHtml = `
      <div id="adminDeleteApprovalModal" style="position: fixed; inset: 0; background: rgba(0,0,0,0.85); backdrop-filter: blur(6px); display: flex; align-items: center; justify-content: center; z-index: 10001; padding: 1rem; animation: fadeIn 0.2s ease;">
        <div style="background: #1e293b; border: 2px solid #ef4444; border-radius: 12px; width: 100%; max-width: 650px; max-height: 85vh; box-shadow: 0 20px 40px rgba(0,0,0,0.7); overflow: hidden; display: flex; flex-direction: column;">
          
          <!-- Header -->
          <div style="background: linear-gradient(135deg, rgba(239, 68, 68, 0.25), rgba(185, 28, 28, 0.3)); border-bottom: 1.5px solid rgba(239, 68, 68, 0.4); padding: 0.85rem 1.15rem; display: flex; align-items: center; justify-content: space-between;">
            <div style="font-weight: 900; font-size: 1.05rem; color: #f87171; display: flex; align-items: center; gap: 0.5rem;">
              <span>👑 🔔</span>
              <span>PHÊ DUYỆT YÊU CẦU XIN XÓA DỮ LIỆU (ADMIN)</span>
              <span class="badge" style="background: #ef4444; color: #fff; font-size: 0.72rem; padding: 0.15rem 0.5rem; border-radius: 4px; font-weight: 800;">
                ${pendingList.length} Đang Chờ
              </span>
            </div>
            <button type="button" onclick="window.handleCloseAdminDeleteApprovalModal()" style="background: none; border: none; color: #94a3b8; font-size: 1.2rem; cursor: pointer; padding: 0.2rem 0.4rem;">✕</button>
          </div>

          <!-- Body -->
          <div style="padding: 1.15rem; overflow-y: auto; display: flex; flex-direction: column; gap: 0.85rem;">
            
            ${pendingList.length === 0 ? `
              <div style="text-align: center; padding: 2rem 1rem; color: #94a3b8; font-size: 0.875rem;">
                <div style="font-size: 2rem; margin-bottom: 0.5rem;">🎉</div>
                <div style="font-weight: 700; color: #34d399;">Hiện không có yêu cầu xin xóa dữ liệu nào đang chờ duyệt!</div>
                <div style="font-size: 0.75rem; color: #64748b; margin-top: 0.25rem;">Tất cả dữ liệu sản phẩm lỗi đang được lưu giữ đầy đủ và bảo mật.</div>
              </div>
            ` : `
              <div style="font-size: 0.78rem; font-weight: 800; color: #fbbf24; margin-bottom: -0.25rem;">
                DANH SÁCH YÊU CẦU CỦA KTV CẦN ADMIN XEM XÉT (${pendingList.length} YÊU CẦU):
              </div>
              <div style="display: flex; flex-direction: column; gap: 0.75rem;">
                ${pendingList.map(req => `
                  <div style="background: #0f172a; border: 1.5px solid rgba(239, 68, 68, 0.4); border-radius: 8px; padding: 0.85rem; display: flex; flex-direction: column; gap: 0.5rem;">
                    
                    <div style="display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 0.4rem;">
                      <div style="display: flex; align-items: center; gap: 0.45rem;">
                        <span style="font-family: monospace; font-size: 0.95rem; font-weight: 900; color: #38bdf8;">${req.qrCode}</span>
                        <span style="font-size: 0.68rem; padding: 0.1rem 0.35rem; border-radius: 4px; background: rgba(168, 85, 247, 0.2); color: #c084fc; font-weight: 700;">${req.stage} - ${req.line || ''}</span>
                      </div>
                      <span style="font-size: 0.72rem; color: #94a3b8;">Gửi lúc: <strong>${req.timestamp || req.createdAt}</strong></span>
                    </div>

                    <div style="font-size: 0.825rem; color: #f8fafc; font-weight: 700;">
                      ${req.model}
                    </div>

                    <div style="font-size: 0.75rem; color: #f87171;">
                      Nội dung lỗi: <strong>${req.defectDesc || '--'}</strong>
                    </div>

                    <!-- Lý do xin xóa của KTV -->
                    <div style="background: rgba(245, 158, 11, 0.12); border-left: 3px solid #f59e0b; padding: 0.5rem 0.75rem; border-radius: 0 6px 6px 0; font-size: 0.8rem; color: #fbbf24;">
                      <div style="font-size: 0.7rem; color: #f59e0b; font-weight: 800; margin-bottom: 0.15rem;">
                        👤 KTV ${req.requester} xin xóa với lý do:
                      </div>
                      <div style="font-weight: 600; line-height: 1.4;">"${req.reason}"</div>
                    </div>

                    <!-- Nút hành động của Admin -->
                    <div style="display: flex; justify-content: flex-end; gap: 0.5rem; margin-top: 0.25rem;">
                      <button
                        type="button"
                        onclick="window.handleAdminRejectDelete('${req.id}')"
                        style="padding: 0.45rem 0.85rem; border-radius: 6px; background: rgba(255,255,255,0.08); color: #cbd5e1; border: 1px solid rgba(255,255,255,0.2); font-weight: 700; font-size: 0.78rem; cursor: pointer;"
                      >
                        ❌ Từ chối xóa
                      </button>
                      <button
                        type="button"
                        onclick="window.handleAdminApproveDelete('${req.id}')"
                        style="padding: 0.45rem 1rem; border-radius: 6px; background: linear-gradient(135deg, #ef4444, #dc2626); color: #fff; font-weight: 900; font-size: 0.8rem; border: none; cursor: pointer; display: flex; align-items: center; gap: 0.35rem; box-shadow: 0 3px 10px rgba(239, 68, 68, 0.4);"
                      >
                        <span>✅</span>
                        <span>Phê duyệt &amp; Xóa vĩnh viễn</span>
                      </button>
                    </div>

                  </div>
                `).join('')}
              </div>
            `}

            ${historyList.length > 0 ? `
              <div style="margin-top: 0.5rem; border-top: 1px solid rgba(255,255,255,0.1); padding-top: 0.75rem;">
                <div style="font-size: 0.75rem; font-weight: 800; color: #94a3b8; margin-bottom: 0.35rem;">
                  LỊCH SỬ XÉT DUYỆT GẦN ĐÂY:
                </div>
                <div style="display: flex; flex-direction: column; gap: 0.3rem;">
                  ${historyList.map(h => `
                    <div style="background: rgba(15, 23, 42, 0.5); padding: 0.4rem 0.65rem; border-radius: 4px; display: flex; justify-content: space-between; align-items: center; font-size: 0.72rem;">
                      <div>
                        <span style="font-family: monospace; font-weight: 700; color: #38bdf8;">${h.qrCode}</span>
                        <span style="color: #cbd5e1; margin-left: 0.35rem;">(${h.requester})</span>
                      </div>
                      <span style="font-weight: 800; color: ${h.status === 'APPROVED' ? '#ef4444' : '#34d399'};">
                        ${h.status === 'APPROVED' ? 'Đã duyệt xóa' : 'Đã từ chối'}
                      </span>
                    </div>
                  `).join('')}
                </div>
              </div>
            ` : ''}

          </div>

          <!-- Footer -->
          <div style="background: rgba(15, 23, 42, 0.9); border-top: 1px solid rgba(255, 255, 255, 0.1); padding: 0.65rem 1.15rem; display: flex; justify-content: flex-end;">
            <button
              type="button"
              onclick="window.handleCloseAdminDeleteApprovalModal()"
              style="padding: 0.45rem 1rem; border-radius: 6px; background: rgba(255,255,255,0.1); color: #cbd5e1; border: 1px solid rgba(255,255,255,0.2); font-weight: 700; font-size: 0.8rem; cursor: pointer;"
            >
              Đóng
            </button>
          </div>

        </div>
      </div>
    `;

    document.body.insertAdjacentHTML('beforeend', modalHtml);
  }

  window.handleOpenLoginFromDefect = function() {
    const authModal = document.getElementById('authRequireModal');
    if (authModal) authModal.style.display = 'none';
    const overlay = document.getElementById('authLockOverlay');
    if (overlay) {
      overlay.style.display = 'flex';
      overlay.style.opacity = '1';
    }
  };

  // ==========================================
  // DÒNG THỜI GIAN VÒNG ĐỜI SẢN PHẨM (TIMELINE) + SINH MÃ QR TRA CỨU OFFLINE
  // ==========================================
  function escapeXmlAttr(str) {
    return String(str || '').replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }

  function buildQrSvgMarkup(text, sizePx = 118) {
    const cleanText = String(text || '').trim();
    if (!cleanText) return '';
    try {
      if (typeof window !== 'undefined' && window.ZXing && window.ZXing.QRCodeWriter && window.ZXing.BarcodeFormat) {
        const hints = new Map();
        if (window.ZXing.EncodeHintType && window.ZXing.EncodeHintType.MARGIN !== undefined) {
          hints.set(window.ZXing.EncodeHintType.MARGIN, 2);
        }
        if (window.ZXing.EncodeHintType && window.ZXing.EncodeHintType.ERROR_CORRECTION !== undefined && window.ZXing.QRCodeDecoderErrorCorrectionLevel) {
          hints.set(window.ZXing.EncodeHintType.ERROR_CORRECTION, window.ZXing.QRCodeDecoderErrorCorrectionLevel.M);
        }
        const writer = new window.ZXing.QRCodeWriter();
        const matrix = writer.encode(cleanText, window.ZXing.BarcodeFormat.QR_CODE, 0, 0, hints);
        const w = matrix.getWidth();
        const h = matrix.getHeight();
        let rects = '';
        for (let y = 0; y < h; y++) {
          for (let x = 0; x < w; x++) {
            if (matrix.get(x, y)) {
              rects += `<rect x="${x}" y="${y}" width="1" height="1" fill="#000000"/>`;
            }
          }
        }
        return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${sizePx}" height="${sizePx}" shape-rendering="crispEdges" role="img" aria-label="QR ${escapeXmlAttr(cleanText)}" style="display:block; background:#ffffff;">${rects}</svg>`;
      }
    } catch (e) {
      console.warn('Không thể tạo SVG QR offline:', e);
    }
    return `<div style="width:${sizePx}px; height:${sizePx}px; display:flex; align-items:center; justify-content:center; font-size:0.7rem; color:#0f172a; font-family:monospace; text-align:center; padding:6px;">QR: ${escapeXmlAttr(cleanText)}</div>`;
  }

  function renderLifecycleQrBoxHtml(qrCode, sizePx = 118) {
    const encoded = encodeURIComponent(qrCode || '');
    const svg = buildQrSvgMarkup(qrCode, sizePx);
    return `
      <div
        id="lifecycleQrScanCard"
        data-zoom="${sizePx > 150 ? 'large' : 'normal'}"
        onclick="window.toggleLifecycleQrZoom('${encoded}')"
        title="Quét mã QR này bằng camera điện thoại để tra cứu lịch sử (Bấm để phóng to / thu nhỏ)"
        style="background: #ffffff; padding: 8px 10px 6px; border-radius: 8px; border: 2px solid #38bdf8; box-shadow: 0 4px 14px rgba(56, 189, 248, 0.25); display: inline-flex; flex-direction: column; align-items: center; cursor: pointer; flex-shrink: 0;"
      >
        ${svg}
        <div style="margin-top: 4px; font-family: monospace; font-size: 0.72rem; font-weight: 900; color: #0f172a; letter-spacing: 0.3px;">${qrCode}</div>
        <div style="font-size: 0.62rem; font-weight: 700; color: #0284c7; margin-top: 1px;">📷 Quét QR tra cứu (${sizePx > 150 ? 'Thu nhỏ' : 'Phóng to'})</div>
      </div>
    `;
  }

  window.toggleLifecycleQrZoom = function(encodedQr) {
    const card = document.getElementById('lifecycleQrScanCard');
    if (!card) return;
    const qrCode = decodeURIComponent(encodedQr);
    const nextSize = card.getAttribute('data-zoom') === 'large' ? 118 : 210;
    const tempWrap = document.createElement('div');
    tempWrap.innerHTML = renderLifecycleQrBoxHtml(qrCode, nextSize).trim();
    if (tempWrap.firstChild && card.parentNode) {
      card.parentNode.replaceChild(tempWrap.firstChild, card);
    }
  };

  window.handleOpenQrLifecycleModal = function(encodedQr) {
    const qrCode = decodeURIComponent(encodedQr);
    const modal = document.getElementById('qrLifecycleModal');
    const qrText = document.getElementById('lifecycleQrCodeText');
    const content = document.getElementById('lifecycleContent');
    if (!modal || !content) return;

    if (modal.parentNode !== document.body) {
      document.body.appendChild(modal);
    }

    qrText.textContent = qrCode;
    const matches = window.ProductHistoryState.records
      .filter(r => (r.qrCode || '').trim().toLowerCase() === qrCode.trim().toLowerCase())
      .sort((a, b) => (b.timestamp || '').localeCompare(a.timestamp || ''));

    const qrScanBox = renderLifecycleQrBoxHtml(qrCode, 118);

    if (matches.length === 0) {
      content.innerHTML = `
        <div style="display: flex; align-items: center; justify-content: space-between; gap: 1rem; flex-wrap: wrap; background: rgba(15, 23, 42, 0.7); padding: 1rem; border-radius: 8px; border: 1px solid rgba(255,255,255,0.08);">
          <div style="flex: 1; min-width: 200px; color: #94a3b8; font-size: 0.85rem;">
            Chưa có lịch sử sửa chữa cho mã QR <strong style="color: #f8fafc; font-family: monospace;">${qrCode}</strong>.
          </div>
          ${qrScanBox}
        </div>
      `;
    } else {
      const latestStatus = matches[0].status || 'OK';
      const isPendingStatus = latestStatus === 'Đang sửa' || latestStatus === 'Chờ test lại' || matches[0].result === 'Đang sửa';
      const badgeBg = isPendingStatus ? 'rgba(245, 158, 11, 0.2)' : 'rgba(16, 185, 129, 0.2)';
      const badgeColor = isPendingStatus ? '#fbbf24' : '#34d399';
      const badgeBorder = isPendingStatus ? 'rgba(245, 158, 11, 0.45)' : 'rgba(16, 185, 129, 0.4)';

      content.innerHTML = `
        <div style="margin-bottom: 1rem; background: rgba(15, 23, 42, 0.78); padding: 0.85rem 1rem; border-radius: 8px; border: 1px solid rgba(56, 189, 248, 0.25); display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 0.85rem;">
          <div style="flex: 1; min-width: 220px; display: flex; flex-direction: column; gap: 0.45rem;">
            <div style="font-weight: 800; font-size: 0.95rem; color: #f8fafc;">${matches[0].model || 'Model'}</div>
            <div style="font-size: 0.78rem; color: #94a3b8;">
              Tổng số lần phát sinh lỗi / sửa chữa: <strong style="color: #38bdf8; font-size: 0.85rem;">${matches.length} lần</strong>
            </div>
            <div style="display: flex; flex-wrap: wrap; gap: 0.4rem; align-items: center; margin-top: 0.1rem;">
              <span class="badge" style="font-size: 0.78rem; font-weight: 800; padding: 0.22rem 0.65rem; border-radius: 6px; background: ${badgeBg}; color: ${badgeColor}; border: 1px solid ${badgeBorder};">
                Hiện trạng: ${latestStatus}
              </span>
              <span style="font-size: 0.72rem; color: #cbd5e1; background: rgba(56, 189, 248, 0.12); padding: 0.18rem 0.5rem; border-radius: 6px; border: 1px solid rgba(56, 189, 248, 0.25);">
                ${matches[0].stage || 'STAGE'} • ${matches[0].line || 'Line'} (${matches[0].workcell || 'WCA'})
              </span>
            </div>
          </div>
          ${qrScanBox}
        </div>

        <div class="timeline-container" style="position: relative; padding-left: 1.5rem; display: flex; flex-direction: column; gap: 1.25rem;">
          <div style="position: absolute; left: 6px; top: 8px; bottom: 8px; width: 2px; background: rgba(56, 189, 248, 0.3);"></div>
          
          ${matches.map((m, idx) => {
            const mScan = m.scanTime || m.timestamp || '';
            const mOkOrUpd = m.completedTime || ((m.result === 'OK' || m.status === 'Input Line') ? (m.statusUpdatedAt || m.timestamp || '') : (m.statusUpdatedAt && m.statusUpdatedAt !== mScan ? m.statusUpdatedAt : ''));
            const mDur = (mScan && mOkOrUpd) ? formatRepairDuration(mScan, mOkOrUpd) : '';
            return `
            <div style="position: relative;">
              <div style="position: absolute; left: -1.5rem; top: 3px; width: 14px; height: 14px; border-radius: 50%; background: #38bdf8; border: 3px solid #0f172a; box-shadow: 0 0 8px #38bdf8;"></div>
              
              <div style="background: rgba(15, 23, 42, 0.9); border: 1px solid rgba(255,255,255,0.08); border-radius: 8px; padding: 0.85rem;">
                <div style="display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 0.4rem; margin-bottom: 0.4rem;">
                  <span style="font-weight: 800; color: #38bdf8; font-size: 0.85rem;">
                    Lần ${matches.length - idx}: ${m.stage || 'STAGE'} • ${m.line || 'Line'} (${m.workcell || 'WCA'})${m.issueArea ? ` • Nơi PS: ${m.issueArea}` : ''}
                  </span>
                  <span style="font-size: 0.725rem; color: #94a3b8;">${m.timestamp || m.date} • ${m.shiftName || m.shift}</span>
                </div>

                <div style="display: flex; flex-wrap: wrap; gap: 0.65rem; font-size: 0.72rem; font-family: monospace; margin-bottom: 0.45rem; background: rgba(15, 23, 42, 0.75); padding: 0.35rem 0.6rem; border-radius: 5px; border: 1px solid rgba(56, 189, 248, 0.2);">
                  <span style="color: #38bdf8;">📷 Scan QR: <strong>${mScan || '--'}</strong></span>
                  <span style="color: ${m.completedTime || m.result === 'OK' ? '#34d399' : '#fbbf24'};">🔄 Sửa OK / Chuyển TT: <strong>${mOkOrUpd || 'Chưa hoàn tất'}</strong></span>
                  ${mDur ? `<span style="color: #a78bfa;">⏱️ ${mDur}</span>` : ''}
                </div>

                <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 0.4rem; font-size: 0.775rem; margin-bottom: 0.45rem;">
                  <div><strong style="color: #f87171;">Lỗi:</strong> <span style="color: #cbd5e1;">${m.defectDesc || '--'}</span></div>
                  <div><strong style="color: #fbbf24;">Nguyên nhân:</strong> <span style="color: #cbd5e1;">${m.rootCause || '--'}</span></div>
                  <div style="grid-column: 1 / -1;"><strong style="color: #38bdf8;">Cách xử lý:</strong> <span style="color: #f8fafc;">${m.action || '--'}</span></div>
                </div>

                <div style="display: flex; justify-content: space-between; align-items: center; font-size: 0.725rem; border-top: 1px solid rgba(255,255,255,0.06); padding-top: 0.4rem; color: #94a3b8;">
                  <span>KTV: <strong style="color: #f8fafc;">${m.repairer || 'N/A'}</strong></span>
                  <span>Kết quả: <strong style="color: #34d399;">${m.result || 'OK'}</strong> • Hướng đi: <strong style="color: #38bdf8;">${m.status || 'Input Line'}</strong></span>
                </div>

                ${m.note ? `<div style="margin-top: 0.4rem; font-size: 0.725rem; color: #94a3b8; font-style: italic; background: rgba(0,0,0,0.3); padding: 0.3rem 0.5rem; border-radius: 4px;">Ghi chú: ${m.note}</div>` : ''}
              </div>
            </div>
          `;
          }).join('')}
        </div>
      `;
    }

    modal.style.display = 'flex';
  };

  window.handleCloseQrLifecycleModal = function() {
    const modal = document.getElementById('qrLifecycleModal');
    if (modal) modal.style.display = 'none';
  };

  window.handleClickPendingKpiCard = function() {
    const filtered = getFilteredRecords();
    const pendingList = filtered
      .filter(isPendingRepairRecord)
      .slice()
      .sort((a, b) => (b.scanTime || b.timestamp || '').localeCompare(a.scanTime || a.timestamp || ''));

    if (pendingList.length === 0) {
      if (window.showToast) window.showToast('info', 'Hiện tại không có sản phẩm nào đang sửa / chờ linh kiện.');
      return;
    }

    // Nếu chỉ có 1 mã QR đang sửa -> load trực tiếp chi tiết & QR tra cứu của mã đó ngay lập tức
    if (pendingList.length === 1) {
      const targetQr = pendingList[0].qrCode || '';
      if (targetQr) {
        window.handleOpenQrLifecycleModal(encodeURIComponent(targetQr));
      }
      return;
    }

    // Nếu có nhiều mã QR đang sửa -> mở danh sách chọn nhanh, bấm bất kỳ dòng nào để load chi tiết mã QR đó
    const pickerModal = document.getElementById('pendingQrPickerModal');
    const pickerContent = document.getElementById('pendingQrPickerContent');
    if (!pickerModal || !pickerContent) {
      window.handleOpenQrLifecycleModal(encodeURIComponent(pendingList[0].qrCode || ''));
      return;
    }
    if (pickerModal.parentNode !== document.body) {
      document.body.appendChild(pickerModal);
    }

    pickerContent.innerHTML = `
      <div style="font-size: 0.8rem; color: #cbd5e1; margin-bottom: 0.75rem; display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 0.4rem;">
        <span>Đang có <strong style="color: #fbbf24;">${pendingList.length} sản phẩm</strong> chưa hoàn tất. Bấm vào mã QR để mở chi tiết &amp; mã QR tra cứu:</span>
        <button type="button" onclick="window.handleClosePendingQrPickerModal(); window.handleFilterChange('selectedResult', 'Đang sửa');" style="padding: 0.25rem 0.6rem; font-size: 0.72rem; font-weight: 800; background: rgba(245, 158, 11, 0.18); color: #fbbf24; border: 1px solid rgba(245, 158, 11, 0.45); border-radius: 5px; cursor: pointer;">
          🔍 Lọc bảng theo Đang sửa
        </button>
      </div>
      <div style="display: flex; flex-direction: column; gap: 0.45rem; max-height: 55vh; overflow-y: auto;">
        ${pendingList.map((item, i) => `
          <div
            onclick="window.handleClosePendingQrPickerModal(); window.handleOpenQrLifecycleModal('${encodeURIComponent(item.qrCode || '')}');"
            style="background: #0f172a; border: 1px solid rgba(251, 191, 36, 0.35); border-radius: 7px; padding: 0.6rem 0.75rem; cursor: pointer; display: flex; align-items: center; justify-content: space-between; gap: 0.65rem; flex-wrap: wrap;"
            onmouseover="this.style.borderColor='#38bdf8'; this.style.background='rgba(56,189,248,0.08)';"
            onmouseout="this.style.borderColor='rgba(251,191,36,0.35)'; this.style.background='#0f172a';"
          >
            <div style="flex: 1; min-width: 210px;">
              <div style="display: flex; align-items: center; gap: 0.45rem; flex-wrap: wrap;">
                <span style="color: #64748b; font-size: 0.72rem; font-weight: 700;">#${i + 1}</span>
                <span style="font-family: monospace; font-weight: 900; font-size: 0.85rem; color: #38bdf8;">${item.qrCode || '--'}</span>
                <span style="font-size: 0.7rem; background: rgba(245, 158, 11, 0.16); color: #fbbf24; border: 1px solid rgba(245, 158, 11, 0.4); padding: 0.08rem 0.4rem; border-radius: 4px; font-weight: 700;">${item.status || item.result || 'Đang sửa'}</span>
              </div>
              <div style="font-size: 0.76rem; color: #e2e8f0; margin-top: 0.2rem; font-weight: 600;">${item.model || 'Model'} • ${item.stage || ''} • ${item.line || ''}</div>
              <div style="font-size: 0.72rem; color: #f87171; margin-top: 0.1rem;">Lỗi: ${item.defectDesc || '--'} • <span style="color:#94a3b8;">KTV: ${item.repairer || '--'}</span></div>
            </div>
            <span style="font-size: 0.74rem; font-weight: 800; color: #38bdf8; white-space: nowrap;">📱 Xem chi tiết &amp; QR ➔</span>
          </div>
        `).join('')}
      </div>
    `;
    pickerModal.style.display = 'flex';
  };

  window.handleClosePendingQrPickerModal = function() {
    const pickerModal = document.getElementById('pendingQrPickerModal');
    if (pickerModal) pickerModal.style.display = 'none';
  };

  // ==========================================
  // XUẤT RA SHEET "Repair history" GOOGLE SHEETS
  // ==========================================
  const REPAIR_EXPORT_HEADERS = [
    'STT', 'Model', 'QR Code', 'Nội Dung Lỗi', 'Nguyên Nhân',
    'Cách Xử Lý', 'Kết Quả', 'Hiện trạng', 'Công Đoạn',
    'Workcell', 'Line', 'Ngày', 'Ca', 'Người Sửa Chữa', 'Ghi Chú',
    'TG Scan QR', 'TG Sửa OK / Chuyển Trạng Thái', 'Thời Gian Ghi Nhận'
  ];

  function buildRepairExportMatrix(rows) {
    return (rows || []).map((r, idx) => {
      const prodMeta = resolveRecordProductionDateShift(r);
      return [
        String(idx + 1),
        r.model || '',
        r.qrCode || '',
        r.defectDesc || '',
        r.rootCause || '',
        r.action || '',
        r.result || '',
        r.status || '',
        r.stage || '',
        r.workcell || 'WCA',
        r.line || '',
        prodMeta.prodDate !== '--' ? prodMeta.prodDate : (r.date || ''),
        prodMeta.shiftName,
        r.repairer || '',
        r.note || '',
        r.scanTime || r.timestamp || '',
        r.completedTime || r.statusUpdatedAt || '',
        r.timestamp || ''
      ];
    });
  }

  window.handleExportRepairCsv = function() {
    if (!isGitHubPagesOrigin()) {
      const link = document.createElement('a');
      link.href = '/api/export-repair-history-sheet';
      link.download = 'Repair_history_export_' + new Date().toISOString().slice(0,10) + '.csv';
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
    } else {
      const rows = getFilteredRecords();
      const matrix = buildRepairExportMatrix(rows);
      const csvLines = [
        REPAIR_EXPORT_HEADERS.map(h => `"${String(h).replace(/"/g, '""')}"`).join(','),
        ...matrix.map(cols => cols.map(v => `"${String(v).replace(/"/g, '""')}"`).join(','))
      ];
      const blob = new Blob(['\uFEFF' + csvLines.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
      const link = document.createElement('a');
      link.href = URL.createObjectURL(blob);
      link.download = 'Repair_history_export_' + new Date().toISOString().slice(0,10) + '.csv';
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
    }

    if (window.showToast) {
      window.showToast('success', '📥 Đã xuất file CSV chuẩn định dạng sheet "Repair history" trong Google Sheets!');
    }
  };

  window.handleCopyRepairClipboard = function() {
    const rows = getFilteredRecords();
    const matrix = buildRepairExportMatrix(rows);
    const tsvRows = [
      REPAIR_EXPORT_HEADERS.join('\t'),
      ...matrix.map(cols => cols.join('\t'))
    ];

    navigator.clipboard.writeText(tsvRows.join('\r\n')).then(() => {
      if (window.showToast) {
        window.showToast('success', `📋 Đã sao chép ${rows.length} bản ghi! Mở Google Sheets -> sheet 'Repair history' -> bấm Ctrl+V tại ô A1 để dán.`);
      }
    }).catch(() => {
      alert('Không thể sao chép vào bộ nhớ tạm. Hãy thử sử dụng nút Xuất Sheet CSV.');
    });
  };

  window.handleReloadProductHistory = async function() {
    await Promise.all([loadProductRepairHistory(), loadLdConfirmConfigFromServer(true)]);
    window.renderProductHistoryView();
    if (window.showToast) window.showToast('success', '🔄 Đã làm mới dữ liệu lịch sử sản phẩm');
  };

  // Tự động tải dữ liệu & bật đồng bộ real-time khi trang khởi động
  document.addEventListener('DOMContentLoaded', () => {
    loadLdConfirmConfigFromServer(true);
    loadProductRepairHistory();
    startProductRepairAutoSync();
  });

})();
