/* ============================================================================
 * MỤC 7: QUẢN LÝ NGUYÊN VẬT LIỆU LẺ (THÙNG LẺ / TÚI LẺ SAU SẢN XUẤT)
 * - Nhận diện NVL theo Mã 1C Code từ ảnh chụp phiếu SFPD -> tự động hiển thị Tên NVL.
 * - Cảnh báo khi không nhận diện được Mã 1C Code trên phiếu.
 * - Cảnh báo nếu Mã 1C Code KHÔNG thuộc Công đoạn đang chọn theo BOM (BOM_MASTER_DATA).
 * - Cảnh báo các nội dung còn thiếu trên mẫu phiếu SFPD (bỏ qua phần Tên linh kiện):
 *   Mã 1C, Phân loại [WL / #], Tình trạng / Status, Feeder Lập Phiếu, Leader Xác Nhận.
 * - Luồng hành động chuẩn: Hoàn Thành Nhập → Ghi Nhận & Gửi GLD | Lưu Tạm | Hủy Phiếu.
 * - Theo dõi trạng thái: 🟠 Còn tồn lẻ -> ✅ Đã hết + danh sách GLD kiểm tra hàng ngày.
 * ============================================================================ */
(function () {
  'use strict';

  const PM_STORAGE_KEY = 'AJAX_MAT_PARTIAL_BOXES_V1';
  const PM_DRAFTS_STORAGE_KEY = 'AJAX_MAT_PARTIAL_BOX_DRAFTS_V1';
  const GH_PM_API_URL = 'https://api.github.com/repos/buianhtuan-design/Production-Systems-WCAB/contents/partial_materials.json';
  const WORKCELL_OPTIONS = ['WCA', 'WCB', 'UEA', 'Fire', 'Video', 'Kho Tổng'];
  const STAGE_OPTIONS = ['ASSEMBLY', 'HARD TEST', 'PKG', 'LONG TEST', 'OPTICS ASM', 'FOCUS', 'SMD', 'DIP', 'REPAIR', 'KHÁC'];
  const UNIT_TYPE_OPTIONS = ['Thùng lẻ', 'Túi lẻ', 'Cụm unit', 'Cuộn / Reel lẻ', 'Khay lẻ'];

  const PmState = {
    viewTab: 'overview', // 'overview' | 'create' | 'list'
    loaded: false,
    loading: false,
    items: [],
    savedDrafts: [], // Phiếu lưu tạm của Feeder / User (chưa ghi nhận chính thức)
    activeDraftId: '',
    // Camera & Scan state
    isScanning: false,
    isCamOpen: false,
    camStream: null,
    camFacingMode: 'environment',
    // Form draft
    draftThumbUrl: '',
    draftPhotoTaken: false,
    draftArtCode: '',
    draftNomenclature: '',
    draftQuantity: '',
    draftUnitItems: [], // Danh sách nhiều Mã 1C khi Loại Đóng Gói = 'Cụm unit'
    draftClassification: '',
    draftSlipStatus: '',
    draftFeederSigned: '',
    draftLeaderSigned: '',
    draftMissingSlipFields: [],
    draftUnitType: 'Thùng lẻ',
    draftWorkcell: 'WCB',
    draftStage: 'ASSEMBLY',
    draftLocation: '',
    draftShift: '',
    draftAssignedGld: '',
    draftFeeder: '',
    draftNote: '',
    draftScanSource: '',
    // Filter & UI
    statusFilter: 'OPEN', // 'ALL' | 'OPEN' | 'USED' | 'NEED_GLD'
    wcFilter: 'ALL',
    stageFilter: 'ALL',
    dateShiftFilter: '', // '' or 'YYYY-MM-DD|Ca Ngày'
    searchQuery: '',
    previewImgUrl: '',
    previewImgTitle: '',
    // Admin inline edit
    editingId: '',
    editArt: '',
    editNomen: '',
    editQty: '',
    editUnitType: 'Thùng lẻ',
    editWorkcell: 'WCB',
    editStage: 'ASSEMBLY',
    editLocation: '',
    editNote: ''
  };

  window.MatPartialBoxesState = PmState;

  function escapeHtml(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function formatNumber(n) {
    const num = Number(n);
    if (!Number.isFinite(num)) return '0';
    return num.toLocaleString('vi-VN', { maximumFractionDigits: 4 });
  }

  function normalize1C(raw) {
    const s = String(raw == null ? '' : raw).trim();
    if (!s) return '';
    if (/^\d+$/.test(s)) return s.replace(/^0+/, '') || '0';
    return s.toUpperCase();
  }

  function padCode9(raw) {
    const norm = normalize1C(raw);
    if (!norm) return '';
    return /^\d+$/.test(norm) ? norm.padStart(9, '0') : norm;
  }

  function normalizeStageKey(raw) {
    const s = String(raw || '').trim().toUpperCase().replace(/\s+/g, ' ');
    if (!s) return '';
    if (s === 'ASM' || s === 'ASSY' || s.includes('ASSEMBLY')) return 'ASSEMBLY';
    if (s === 'HT' || s.includes('HARD TEST') || s.includes('HARDTEST')) return 'HARD TEST';
    if (s === 'PKG' || s.includes('PACK')) return 'PKG';
    if (s.includes('LONG TEST') || s.includes('LONGTEST') || s === 'LT') return 'LONG TEST';
    if (s.includes('OPTIC')) return 'OPTICS ASM';
    if (s.includes('FOCUS')) return 'FOCUS';
    if (s.includes('SMD') || s.includes('SMT')) return 'SMD';
    if (s.includes('DIP')) return 'DIP';
    if (s.includes('REPAIR')) return 'REPAIR';
    return s;
  }

  function nowDateTimeStr() {
    const d = new Date();
    const p = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
  }

  function getTodayWorkDateStr() {
    const now = new Date();
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    if (now.getHours() < 8) d.setDate(d.getDate() - 1);
    const p = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
  }

  function getCurrentShiftLabel() {
    const h = new Date().getHours();
    return (h >= 8 && h < 20) ? 'Ca Ngày' : 'Ca Đêm';
  }

  function getCurrentUserLabel() {
    try {
      if (window.UserAuth && typeof window.UserAuth.getCurrentUser === 'function') {
        const u = window.UserAuth.getCurrentUser();
        if (u) return u.fullName || u.username || 'Feeder';
      }
    } catch (e) {}
    return 'Feeder';
  }

  function getCurrentUsername() {
    try {
      if (window.UserAuth && typeof window.UserAuth.getCurrentUser === 'function') {
        const u = window.UserAuth.getCurrentUser();
        if (u && u.username) return String(u.username).trim().toLowerCase();
      }
    } catch (e) {}
    return '';
  }

  function isAdminOrSupport() {
    try {
      if (window.UserAuth) {
        if (typeof window.UserAuth.isAdminOrSupport === 'function') return Boolean(window.UserAuth.isAdminOrSupport());
        if (typeof window.UserAuth.isAdmin === 'function') return Boolean(window.UserAuth.isAdmin());
      }
    } catch (e) {}
    return false;
  }

  function canGldDailyCheck() {
    if (isAdminOrSupport()) return true;
    try {
      if (window.UserAuth) {
        if (typeof window.UserAuth.canConfirmIO === 'function' && window.UserAuth.canConfirmIO()) return true;
        if (typeof window.UserAuth.hasRole === 'function' && window.UserAuth.hasRole('gld')) return true;
      }
    } catch (e) {}
    return false;
  }

  /* ========================================================================
   * TRA CỨU TÊN 1C & KIỂM TRA CÔNG ĐOẠN THEO BOM (BOM_MASTER_DATA)
   * ======================================================================== */
  let _bomStageIndexCache = null;
  let _bomStageIndexSize = 0;

  function getBomStageIndex() {
    const raw = window.BOM_MASTER_DATA;
    if (!raw || typeof raw !== 'object') return new Map();
    const keys = Object.keys(raw);
    if (_bomStageIndexCache && _bomStageIndexSize === keys.length) return _bomStageIndexCache;

    const map = new Map();
    keys.forEach(k => {
      const bom = raw[k];
      if (!bom || typeof bom !== 'object') return;
      const bomStage = normalizeStageKey(bom.stage || bom.process || '');
      const specCode = String(bom.specCode || bom.productCode || k || '').trim();
      const prodName = String(bom.productName || '').trim();
      const mats = Array.isArray(bom.materials) ? bom.materials : [];
      mats.forEach(m => {
        if (!m || !m.materialCode) return;
        const norm = normalize1C(m.materialCode);
        if (!norm) return;
        const stg = normalizeStageKey(m.stage || m.process || bomStage);
        if (!map.has(norm)) {
          map.set(norm, { stages: new Set(), models: new Map(), nomenclature: m.nomenclature || m.spec || '' });
        }
        const entry = map.get(norm);
        if (stg) entry.stages.add(stg);
        if (prodName && !entry.models.has(specCode || prodName)) {
          entry.models.set(specCode || prodName, { specCode, productName: prodName, stage: stg || bomStage });
        }
        if (!entry.nomenclature && (m.nomenclature || m.spec)) entry.nomenclature = m.nomenclature || m.spec;
      });
    });

    _bomStageIndexCache = map;
    _bomStageIndexSize = keys.length;
    return map;
  }

  function lookupModelsForCodes(codesArr) {
    const idx = getBomStageIndex();
    const list = (Array.isArray(codesArr) ? codesArr : [codesArr]).map(normalize1C).filter(Boolean);
    if (list.length === 0) return [];
    const perCodeMaps = list.map(c => (idx.get(c) && idx.get(c).models) ? idx.get(c).models : new Map());
    // Nếu Cụm unit nhiều mã: ưu tiên giao điểm (Model dùng chung các mã), nếu giao điểm rỗng thì lấy hợp nhất
    let chosen = new Map();
    if (perCodeMaps.length > 1) {
      const nonEmpty = perCodeMaps.filter(m => m.size > 0);
      if (nonEmpty.length > 0) {
        nonEmpty[0].forEach((val, k) => {
          if (nonEmpty.every(m => m.has(k))) chosen.set(k, val);
        });
      }
    }
    if (chosen.size === 0) {
      perCodeMaps.forEach(m => m.forEach((val, k) => { if (!chosen.has(k)) chosen.set(k, val); }));
    }
    return Array.from(chosen.values());
  }

  function parseDmDateToMs(rawDate) {
    const m = String(rawDate || '').trim().match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
    if (!m) return 0;
    // Data_Mass dates are M/D/YYYY (e.g. 12/23/2026)
    return new Date(Number(m[3]), Number(m[1]) - 1, Number(m[2])).getTime();
  }

  function formatDmDateShort(rawDate) {
    const m = String(rawDate || '').trim().match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
    if (!m) return String(rawDate || '');
    return `${String(m[2]).padStart(2, '0')}/${String(m[1]).padStart(2, '0')}`;
  }

  function lookupPlanDatesForModels(modelsArr) {
    if (!Array.isArray(modelsArr) || modelsArr.length === 0) return [];
    const dm = (window.AppStore && window.AppStore.dataMass)
      || window.DATAMASS_DATA_V01
      || window.DATAMASS_DATA_V00
      || null;
    if (!dm || !Array.isArray(dm.items)) return [];

    const specSet = new Set(modelsArr.map(m => String(m.specCode || '').trim().toLowerCase()).filter(Boolean));
    const nameSet = new Set(modelsArr.map(m => String(m.productName || '').trim().toLowerCase()).filter(Boolean));

    const now = new Date();
    const todayMs = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();

    const dateQtyMap = new Map(); // rawDate -> { ms, label, qty }
    dm.items.forEach(row => {
      if (!row || !row.plan || typeof row.plan !== 'object') return;
      const rSpec = String(row.specCode || '').trim().toLowerCase();
      const rProd = String(row.productName1C || '').trim().toLowerCase();
      const rModel = String(row.model || '').trim().toLowerCase();
      const matched = (rSpec && specSet.has(rSpec))
        || (rProd && nameSet.has(rProd))
        || (rModel && Array.from(nameSet).some(n => n.includes(rModel) || rModel.includes(n)));
      if (!matched) return;

      Object.entries(row.plan).forEach(([dKey, qty]) => {
        const q = Number(qty) || 0;
        if (q <= 0) return;
        const ms = parseDmDateToMs(dKey);
        if (!ms) return;
        if (!dateQtyMap.has(dKey)) {
          dateQtyMap.set(dKey, { rawDate: dKey, ms, label: formatDmDateShort(dKey), qty: 0 });
        }
        dateQtyMap.get(dKey).qty += q;
      });
    });

    const allDates = Array.from(dateQtyMap.values()).sort((a, b) => a.ms - b.ms);
    const upcoming = allDates.filter(d => d.ms >= todayMs);
    if (upcoming.length > 0) return upcoming.slice(0, 4).map(d => ({ ...d, isUpcoming: true }));
    // Nếu không có KH sắp tới, trả về tối đa 2 ngày KH gần nhất gần đây làm tham khảo
    return allDates.slice(-2).map(d => ({ ...d, isUpcoming: false }));
  }

  let _inv1CIndexCache = null;
  let _inv1CIndexSize = 0;

  function getInv1CIndex() {
    const master = window.INVENTORY_1C_MASTER_DATA;
    if (!master || typeof master !== 'object') return new Map();
    const keys = Object.keys(master);
    if (_inv1CIndexCache && _inv1CIndexSize === keys.length) return _inv1CIndexCache;
    const map = new Map();
    keys.forEach(k => {
      const it = master[k];
      if (!it || typeof it !== 'object') return;
      const norm = normalize1C(it.code);
      if (!norm) return;
      if (!map.has(norm)) {
        map.set(norm, {
          nomenclature: it.nomen || it.nomenclature || it.name || k || '',
          code9: padCode9(it.code || norm),
          isSfg: Boolean(it.isSfg),
          warehouses: it.warehouses || {},
          foundIn1C: true
        });
      }
    });
    _inv1CIndexCache = map;
    _inv1CIndexSize = keys.length;
    return map;
  }

  function lookupNomenclatureByArt(rawArt) {
    const norm = normalize1C(rawArt);
    if (!norm) return { nomenclature: '', code9: '', isSfg: false, foundIn1C: false, warehouses: {} };

    // 1. Tra cứu chính xác từ window.INVENTORY_1C_MASTER_DATA (dữ liệu tồn kho 1C mới nhất)
    const invHit = getInv1CIndex().get(norm);
    if (invHit) return invHit;

    // 2. Fallback từ window.INVENTORY_1C_DATA (nếu có)
    const inv = window.INVENTORY_1C_DATA || {};
    const list = Array.isArray(inv.items) ? inv.items : (Array.isArray(inv) ? inv : []);
    for (let i = 0; i < list.length; i++) {
      const it = list[i];
      if (!it) continue;
      if (normalize1C(it.code) === norm) {
        return {
          nomenclature: it.nomen || it.nomenclature || it.name || '',
          code9: padCode9(it.code || norm),
          isSfg: Boolean(it.isSfg),
          warehouses: it.warehouses || {},
          foundIn1C: true
        };
      }
    }

    // 3. Fallback từ BOM_MASTER_DATA
    const bomEntry = getBomStageIndex().get(norm);
    if (bomEntry && bomEntry.nomenclature) {
      return {
        nomenclature: bomEntry.nomenclature,
        code9: padCode9(norm),
        isSfg: false,
        warehouses: {},
        foundIn1C: true
      };
    }
    return { nomenclature: '', code9: padCode9(norm), isSfg: false, foundIn1C: false, warehouses: {} };
  }

  function evaluateBomStageCheck(rawArt, selectedStage) {
    const norm = normalize1C(rawArt);
    if (!norm) return { status: 'EMPTY', bomStages: [], message: '' };
    const bomEntry = getBomStageIndex().get(norm);
    const sel = normalizeStageKey(selectedStage);
    const invHit = getInv1CIndex().get(norm);
    const whHint = invHit && invHit.warehouses
      ? Object.keys(invHit.warehouses).filter(w => Number(invHit.warehouses[w]) > 0).slice(0, 3).join(', ')
      : '';

    if (!bomEntry || bomEntry.stages.size === 0) {
      if (sel && sel !== 'KHÁC') {
        return {
          status: 'MISMATCH',
          bomStages: [],
          message: `CẢNH BÁO CÔNG ĐOẠN BOM: Mã 1C "${padCode9(norm)}" KHÔNG dùng cho công đoạn "${selectedStage}" theo BOM!${whHint ? ` (Đang tồn ở kho: ${whHint})` : ''} Vui lòng kiểm tra lại mã 1C hoặc công đoạn!`
        };
      }
      return {
        status: 'NOT_IN_BOM',
        bomStages: [],
        message: `Mã 1C "${padCode9(norm)}" chưa có trong dữ liệu BOM hiện tại — vui lòng kiểm tra lại mã NVL hoặc công đoạn!`
      };
    }
    const stagesArr = Array.from(bomEntry.stages);
    if (sel && sel !== 'KHÁC' && !bomEntry.stages.has(sel)) {
      return {
        status: 'MISMATCH',
        bomStages: stagesArr,
        message: `CẢNH BÁO CÔNG ĐOẠN BOM: Mã 1C "${padCode9(norm)}" KHÔNG dùng cho công đoạn "${selectedStage}" theo BOM! (Theo BOM mã này thuộc công đoạn: ${stagesArr.join(', ')}). Vui lòng kiểm tra lại!`
      };
    }
    return {
      status: 'OK',
      bomStages: stagesArr,
      message: `Khớp công đoạn BOM (${stagesArr.join(', ')})`
    };
  }

  function saveLocalCache() {
    try { localStorage.setItem(PM_STORAGE_KEY, JSON.stringify(PmState.items)); } catch (e) {}
    try { localStorage.setItem(PM_DRAFTS_STORAGE_KEY, JSON.stringify(PmState.savedDrafts)); } catch (e) {}
  }

  function loadLocalCache() {
    try {
      const raw = localStorage.getItem(PM_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) PmState.items = parsed;
      }
    } catch (e) {}
    try {
      const rawD = localStorage.getItem(PM_DRAFTS_STORAGE_KEY);
      if (rawD) {
        const parsedD = JSON.parse(rawD);
        if (Array.isArray(parsedD)) PmState.savedDrafts = parsedD;
      }
    } catch (e) {}
  }

  loadLocalCache();

  async function loadPartialMaterials(force = false) {
    if (PmState.loading) return;
    if (PmState.loaded && !force) return;
    PmState.loading = true;
    try {
      const t = Date.now();
      const isGhPages = typeof window !== 'undefined' && window.location && /\.github\.io$/i.test(window.location.hostname || '');
      let loadedItems = null;

      if (!isGhPages) {
        const apiRes = await fetch(`/api/partial-materials?_t=${t}`, { cache: 'no-store' })
          .then(r => r.ok ? r.json() : null)
          .catch(() => null);
        if (apiRes && apiRes.success && Array.isArray(apiRes.items)) {
          loadedItems = apiRes.items;
        }
      }

      // Trên GitHub Pages (hoặc khi không có API local): ưu tiên đọc trực tiếp từ GitHub API có Token (5.000 req/h, 0s cache) rồi fallback file tĩnh
      if (!loadedItems) {
        try {
          if (typeof window.githubFetchJsonFileFresh === 'function') {
            const freshGh = await window.githubFetchJsonFileFresh(GH_PM_API_URL);
            if (Array.isArray(freshGh)) loadedItems = freshGh;
          }
          if (!loadedItems) {
            const token = typeof window.getGhSyncToken === 'function' ? window.getGhSyncToken() : '';
            const headers = { 'Accept': 'application/vnd.github+json' };
            if (token) headers['Authorization'] = `token ${token}`;
            const ghResp = await fetch(`${GH_PM_API_URL}?ref=main&_t=${t}`, {
              headers,
              cache: 'no-store'
            });
            if (ghResp && ghResp.ok) {
              const ghData = await ghResp.json();
              if (ghData && ghData.content) {
                const b64 = String(ghData.content).replace(/\s+/g, '');
                const bin = atob(b64);
                const bytes = Uint8Array.from(bin, ch => ch.charCodeAt(0));
                const decoded = new TextDecoder('utf-8').decode(bytes);
                const parsedGh = JSON.parse(decoded);
                if (Array.isArray(parsedGh)) loadedItems = parsedGh;
              }
            }
          }
        } catch (e) {}
      }

      if (!loadedItems) {
        const staticRes = await fetch(`./partial_materials.json?_t=${t}`, { cache: 'no-store' })
          .then(r => r.ok ? r.json() : null)
          .catch(() => null);
        if (Array.isArray(staticRes)) loadedItems = staticRes;
      }

      if (Array.isArray(loadedItems) && (loadedItems.length > 0 || PmState.items.length === 0)) {
        PmState.items = loadedItems;
      }
      saveLocalCache();
    } catch (e) {}
    PmState.loaded = true;
    PmState.loading = false;
    rerender();
  }

  async function persistPartialAction(payload) {
    saveLocalCache();
    try {
      const resp = await fetch('/api/partial-materials', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      if (resp && resp.ok) {
        const data = await resp.json();
        if (data && data.success && Array.isArray(data.items)) {
          PmState.items = data.items;
          saveLocalCache();
          return true;
        }
      }
    } catch (e) {}

    if (typeof window.githubUpdateJsonFileWithRetry === 'function') {
      try {
        const act = String((payload && payload.action) || 'upsert');
        const res = await window.githubUpdateJsonFileWithRetry(
          GH_PM_API_URL,
          `Partial Materials update [${act}]`,
          (remoteList) => {
            const list = Array.isArray(remoteList) ? remoteList.slice() : [];
            if (act === 'delete' && payload && payload.id) {
              return list.filter(x => x && x.id !== payload.id);
            }
            const targetId = (payload && payload.item && payload.item.id) || (payload && payload.id) || '';
            const localItem = targetId ? PmState.items.find(x => x && x.id === targetId) : null;
            if (localItem) {
              const idx = list.findIndex(x => x && x.id === localItem.id);
              if (idx >= 0) list[idx] = localItem;
              else list.unshift(localItem);
              return list;
            }
            // Fallback merge all local items by id (preserving any remote items added by other users)
            const byId = new Map(list.filter(x => x && x.id).map(x => [x.id, x]));
            PmState.items.forEach(it => { if (it && it.id) byId.set(it.id, it); });
            return Array.from(byId.values());
          }
        );
        if (res && res.ok && Array.isArray(res.data)) {
          PmState.items = res.data;
          saveLocalCache();
          return true;
        }
      } catch (e) {}
    }
    return false;
  }

  function stopPmCamera() {
    if (PmState.camStream) {
      try { PmState.camStream.getTracks().forEach(t => t.stop()); } catch (e) {}
      PmState.camStream = null;
    }
    PmState.isCamOpen = false;
  }

  function rerender() {
    if (window.MaterialMgmtState && window.MaterialMgmtState.activeSubFunc === 'partial_boxes' && typeof window.renderMaterialManagementView === 'function') {
      window.renderMaterialManagementView();
    }
  }

  /* ========================================================================
   * NHẬN DIỆN PHIẾU SFPD (NVL LẺ THÙNG / LẺ TÚI) + CẢNH BÁO MỤC CÒN THIẾU
   * ======================================================================== */
  function readSlipImageAndQr(fileOrDataUrl) {
    return new Promise((resolve, reject) => {
      const processImg = (src) => {
        const img = new Image();
        img.onload = () => {
          try {
            const maxOcr = 1400;
            let w = img.naturalWidth || img.width || 1000;
            let h = img.naturalHeight || img.height || 750;
            if (w > maxOcr || h > maxOcr) {
              const r = Math.min(maxOcr / w, maxOcr / h);
              w = Math.max(1, Math.round(w * r));
              h = Math.max(1, Math.round(h * r));
            }
            const c = document.createElement('canvas');
            c.width = w;
            c.height = h;
            const ctx = c.getContext('2d', { willReadFrequently: true });
            ctx.drawImage(img, 0, 0, w, h);
            const ocrDataUrl = c.toDataURL('image/jpeg', 0.85);

            const maxTh = 320;
            const rt = Math.min(1, maxTh / Math.max(w, h));
            const ct = document.createElement('canvas');
            ct.width = Math.max(1, Math.round(w * rt));
            ct.height = Math.max(1, Math.round(h * rt));
            ct.getContext('2d').drawImage(img, 0, 0, ct.width, ct.height);
            const thumbDataUrl = ct.toDataURL('image/jpeg', 0.75);

            let qrParsed = { artCode: '', quantity: '', qrRaw: '' };
            if (typeof window.jsQR === 'function') {
              const tryQr = (canvasEl) => {
                try {
                  const gctx = canvasEl.getContext('2d', { willReadFrequently: true });
                  const idata = gctx.getImageData(0, 0, canvasEl.width, canvasEl.height);
                  const res = window.jsQR(idata.data, canvasEl.width, canvasEl.height, { inversionAttempts: 'attemptBoth' });
                  return (res && res.data) ? String(res.data).trim() : '';
                } catch (e) { return ''; }
              };
              let rawHit = tryQr(c);
              if (!rawHit) {
                const qx = Math.floor(w * 0.45);
                const qw = Math.max(1, w - qx);
                const qh = Math.max(1, Math.floor(h * 0.55));
                const cq = document.createElement('canvas');
                cq.width = qw;
                cq.height = qh;
                cq.getContext('2d').drawImage(c, qx, 0, qw, qh, 0, 0, qw, qh);
                rawHit = tryQr(cq);
              }
              if (rawHit) {
                qrParsed.qrRaw = rawHit;
                if (rawHit.includes('$')) {
                  const parts = rawHit.split('$').map(s => s.trim());
                  if (parts[0] && /^\d{4,12}$/.test(parts[0])) qrParsed.artCode = padCode9(parts[0]);
                  if (parts[2] && /^\d+(?:[.,]\d+)?$/.test(parts[2])) qrParsed.quantity = parts[2].replace(',', '.');
                } else {
                  const m = rawHit.match(/\b(\d{5,9})\b/);
                  if (m) qrParsed.artCode = padCode9(m[1]);
                }
              }
            }
            resolve({ ocrDataUrl, thumbDataUrl, qrParsed });
          } catch (err) { reject(err); }
        };
        img.onerror = () => reject(new Error('Không đọc được ảnh phiếu NVL lẻ.'));
        img.src = src;
      };
      if (typeof fileOrDataUrl === 'string') processImg(fileOrDataUrl);
      else {
        const reader = new FileReader();
        reader.onload = (e) => processImg(e.target.result);
        reader.onerror = () => reject(new Error('Lỗi đọc file ảnh.'));
        reader.readAsDataURL(fileOrDataUrl);
      }
    });
  }

  let _tesseractLoadPromise = null;
  function ensureTesseractLoaded() {
    if (window.Tesseract && typeof window.Tesseract.recognize === 'function') {
      return Promise.resolve(window.Tesseract);
    }
    if (_tesseractLoadPromise) return _tesseractLoadPromise;
    _tesseractLoadPromise = new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = 'https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.min.js';
      s.async = true;
      s.onload = () => {
        if (window.Tesseract) resolve(window.Tesseract);
        else reject(new Error('Tesseract loaded without global'));
      };
      s.onerror = () => reject(new Error('Không tải được thư viện OCR trình duyệt'));
      document.head.appendChild(s);
    });
    return _tesseractLoadPromise;
  }

  function rotateAndEnhanceDataUrl(srcDataUrl, angleDeg) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => {
        try {
          const w0 = img.naturalWidth || img.width || 1000;
          const h0 = img.naturalHeight || img.height || 750;
          const maxDim = 1500;
          const scale = Math.min(1, maxDim / Math.max(w0, h0));
          const w = Math.max(1, Math.round(w0 * scale));
          const h = Math.max(1, Math.round(h0 * scale));
          const rad = (angleDeg * Math.PI) / 180;
          const swap = angleDeg === 90 || angleDeg === 270;
          const c = document.createElement('canvas');
          c.width = swap ? h : w;
          c.height = swap ? w : h;
          const ctx = c.getContext('2d', { willReadFrequently: true });
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, c.width, c.height);
          ctx.translate(c.width / 2, c.height / 2);
          ctx.rotate(rad);
          ctx.drawImage(img, -w / 2, -h / 2, w, h);

          // Tăng tương phản nhẹ giúp đọc tốt cả chữ viết tay lẫn số trên nền xám/xanh lá
          try {
            const imgData = ctx.getImageData(0, 0, c.width, c.height);
            const d = imgData.data;
            for (let i = 0; i < d.length; i += 4) {
              const gray = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
              const boosted = Math.max(0, Math.min(255, (gray - 128) * 1.45 + 135));
              d[i] = boosted;
              d[i + 1] = boosted;
              d[i + 2] = boosted;
            }
            ctx.putImageData(imgData, 0, 0);
          } catch (e) {}

          resolve({ dataUrl: c.toDataURL('image/jpeg', 0.9), width: w0, height: h0 });
        } catch (err) { reject(err); }
      };
      img.onerror = () => reject(new Error('Image load failed'));
      img.src = srcDataUrl;
    });
  }

  function parseSfpdClientOcrText(rawText) {
    const text = String(rawText || '');
    const lines = text.split(/\r?\n/).map(s => s.trim()).filter(Boolean);
    const fullLower = text.toLowerCase();
    const isCumUnit = /c[uụ]m\s*unit|linh\s*ki[eệ]n\s*[1-9]/i.test(text);
    const isSfpdForm = /sfpd|1c\s*code|m[aã]\s*1c|feeder|leader|s[oốô]\s*l[uư][oợ]ng|q'?ty|ph[aâ]n\s*lo[aạ]i/i.test(text);

    // Tìm tất cả ứng viên mã 1C (5-12 chữ số, kể cả dạng có khoảng trắng như "0000 128563")
    const invIdx = getInv1CIndex();
    const codeCandidates = [];
    const seenNorm = new Set();

    lines.forEach((ln, li) => {
      if (/ph[eê]\s*duy[eệ]t|l[aậ]p\s*:|dec\.?\s*26/i.test(ln)) return;
      const compact = ln.replace(/(\d)\s+(\d)/g, '$1$2').replace(/(\d)\s+(\d)/g, '$1$2');
      const matches = compact.match(/\d{5,12}/g) || [];
      matches.forEach(rawDigits => {
        const norm = normalize1C(rawDigits);
        if (!norm || norm.length < 4 || norm.length > 9) return;
        if (seenNorm.has(norm)) return;
        seenNorm.add(norm);
        const inMaster = invIdx.has(norm);
        codeCandidates.push({ code9: padCode9(norm), norm, inMaster, lineIdx: li, lineText: ln });
      });
    });

    const masterHits = codeCandidates.filter(c => c.inMaster);
    const chosenCodes = masterHits.length > 0 ? masterHits : codeCandidates;

    // Tìm Số Lượng / Q'ty (ưu tiên dòng chứa "Số Lượng / Q'ty", "Phân loại", hoặc số kèm "PCS")
    let qtyDetected = '';
    const pcsMatch = text.match(/(\d+(?:[.,]\d+)?)\s*pcs\b/i);
    if (pcsMatch) {
      qtyDetected = pcsMatch[1].replace(',', '.');
    }
    if (!qtyDetected) {
      for (let i = 0; i < lines.length; i++) {
        const ln = lines[i];
        if (/s[oốô]\s*l[uư][oợ]ng|q'?ty|ph[aâ]n\s*lo[aạ]i|wl\s*\//i.test(ln)) {
          const cleaned = ln.replace(/1c|wl/gi, ' ');
          const mSame = cleaned.match(/\b(\d{1,5})\b/);
          if (mSame) { qtyDetected = mSame[1]; break; }
          if (i + 1 < lines.length) {
            const mNext = lines[i + 1].match(/\b(\d{1,4})\b/);
            if (mNext) { qtyDetected = mNext[1]; break; }
          }
        }
      }
    }
    if (!qtyDetected && chosenCodes.length > 0) {
      // Nếu dòng ngay dưới dòng Mã 1C toàn các số nhỏ lặp lại (VD: "2 2 2 2 2 2 2" hoặc "45 45 45")
      const codeLineIdx = chosenCodes[0].lineIdx;
      for (let j = codeLineIdx + 1; j <= Math.min(lines.length - 1, codeLineIdx + 3); j++) {
        const smallNums = lines[j].match(/\b\d{1,4}\b/g) || [];
        if (smallNums.length >= 2) {
          qtyDetected = smallNums[0];
          break;
        }
      }
    }

    const slipStatus = /\b(ok|ng|pass|fail)\b/i.test(text) ? (text.match(/\b(ok|ng|pass|fail)\b/i)[1].toUpperCase()) : '';
    const feederLine = lines.find(l => /feeder/i.test(l)) || '';
    const leaderLine = lines.find(l => /leader/i.test(l)) || '';
    const feederSigned = feederLine.replace(/feeder\s*(l[aậ]p\s*phi[eế]u|confirm)?[:\s]*/i, '').trim();
    const leaderSigned = leaderLine.replace(/leader\s*(x[aá]c\s*nh[aậ]n|confirm)?[:\s]*/i, '').trim();

    const unitItems = (isCumUnit || chosenCodes.length > 1)
      ? chosenCodes.map(c => ({ artCode: c.code9, quantity: qtyDetected }))
      : [];

    const artCode = chosenCodes.length > 0 ? chosenCodes[0].code9 : '';
    const missingFields = [];
    if (!artCode) missingFields.push('Mã 1C [ 1C Code ]');
    if (!qtyDetected) missingFields.push("Số Lượng / Q'ty");
    if (!slipStatus) missingFields.push('Tình trạng / Status');
    if (!feederSigned) missingFields.push('Feeder Lập Phiếu');
    if (!leaderSigned) missingFields.push('Leader Xác Nhận');

    return {
      isSfpdForm: isSfpdForm || Boolean(artCode),
      isCumUnit: isCumUnit || unitItems.length > 1,
      unitItems,
      artCode,
      classification: qtyDetected,
      slipStatus,
      feederSigned,
      leaderSigned,
      missingFields,
      masterHitCount: masterHits.length
    };
  }

  async function runClientSideSfpdOcr(ocrDataUrl) {
    try {
      const Tess = await ensureTesseractLoaded();
      const probe = await rotateAndEnhanceDataUrl(ocrDataUrl, 0);
      // Ảnh chụp phiếu SFPD bằng ĐT thường là ảnh dọc (height > width) xoay 90° ngược chiều kim đồng hồ -> thử xoay +90° trước
      const angles = (probe.height > probe.width * 1.12) ? [90, 0, 270] : [0, 90, 270];
      let bestParsed = null;
      let bestScore = -1;

      for (let i = 0; i < angles.length; i++) {
        const ang = angles[i];
        const prep = ang === 0 ? probe : await rotateAndEnhanceDataUrl(ocrDataUrl, ang);
        const res = await Tess.recognize(prep.dataUrl, 'eng');
        const txt = (res && res.data && res.data.text) ? res.data.text : '';
        const parsed = parseSfpdClientOcrText(txt);
        const score = (parsed.masterHitCount * 20) + (parsed.unitItems.length * 5) + (parsed.artCode ? 10 : 0) + (parsed.classification ? 6 : 0) + (parsed.isSfpdForm ? 4 : 0);
        if (score > bestScore) {
          bestScore = score;
          bestParsed = parsed;
        }
        if (parsed.masterHitCount >= 1 && parsed.classification) break;
      }
      return bestParsed;
    } catch (e) {
      return null;
    }
  }

  async function analyzePartialSlipImage(fileOrDataUrl) {
    PmState.isScanning = true;
    rerender();
    try {
      const { ocrDataUrl, thumbDataUrl, qrParsed } = await readSlipImageAndQr(fileOrDataUrl);
      let slipParsed = null;
      let usedClientOcr = false;
      try {
        const resp = await fetch('/api/ocr-partial-slip', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ dataUrl: ocrDataUrl })
        });
        if (resp && resp.ok) {
          const data = await resp.json();
          if (data && data.success && data.parsed) slipParsed = data.parsed;
        }
      } catch (e) {}

      // Fallback OCR trực tiếp trên trình duyệt (dành cho GitHub Pages / Smartphone khi không kết nối server local)
      if (!slipParsed && !qrParsed.artCode) {
        if (window.showToast) window.showToast('info', '🔎 Đang nhận diện chữ & mã 1C trên phiếu SFPD (tự xoay ảnh)...');
        slipParsed = await runClientSideSfpdOcr(ocrDataUrl);
        if (slipParsed) usedClientOcr = true;
      }

      const artCode = (slipParsed && slipParsed.artCode) || qrParsed.artCode || '';
      const masterInfo = lookupNomenclatureByArt(artCode);
      const parsedUnitItems = (slipParsed && Array.isArray(slipParsed.unitItems)) ? slipParsed.unitItems : [];
      const isCumUnit = Boolean((slipParsed && slipParsed.isCumUnit) || parsedUnitItems.length > 1);

      PmState.draftThumbUrl = thumbDataUrl;
      PmState.draftPhotoTaken = true;
      PmState.draftArtCode = artCode ? padCode9(artCode) : '';
      PmState.draftNomenclature = masterInfo.nomenclature || '';
      PmState.draftClassification = (slipParsed && slipParsed.classification) || '';
      PmState.draftSlipStatus = (slipParsed && slipParsed.slipStatus) || '';
      PmState.draftFeederSigned = (slipParsed && slipParsed.feederSigned) || '';
      PmState.draftLeaderSigned = (slipParsed && slipParsed.leaderSigned) || '';
      PmState.draftMissingSlipFields = (slipParsed && Array.isArray(slipParsed.missingFields)) ? slipParsed.missingFields : (!artCode ? ['Mã 1C [ 1C Code ]'] : []);

      if (isCumUnit && parsedUnitItems.length > 0) {
        PmState.draftUnitType = 'Cụm unit';
        PmState.draftUnitItems = parsedUnitItems.map(u => {
          const code9 = padCode9(u.artCode || '');
          const inf = lookupNomenclatureByArt(code9);
          return {
            artCode: code9,
            nomenclature: inf.nomenclature || '',
            quantity: String(u.quantity || '')
          };
        });
      }

      // Tự động điền Số Lượng Lẻ từ giá trị số nhận diện trên phiếu (QR hoặc ô Phân loại)
      let detectedQty = qrParsed.quantity || '';
      if (!detectedQty && PmState.draftClassification) {
        const mQty = String(PmState.draftClassification).match(/(\d+(?:[.,]\d+)?)/);
        if (mQty) detectedQty = mQty[1].replace(',', '.');
      }
      if (detectedQty) {
        PmState.draftQuantity = String(detectedQty);
      }

      const sources = [];
      if (usedClientOcr) sources.push('Smartphone OCR (Tự xoay)');
      else if (slipParsed && slipParsed.isSfpdForm) sources.push('Form SFPD Vision OCR');
      else if (slipParsed) sources.push('Vision OCR');
      if (qrParsed.qrRaw || (slipParsed && slipParsed.qrRaw)) sources.push('QR 1C');
      if (masterInfo.nomenclature) sources.push('Tự động tên 1C');
      PmState.draftScanSource = sources.length > 0 ? sources.join(' + ') : 'Ảnh phiếu';

      // Cảnh báo ngay qua Toast
      if (window.showToast) {
        if (!artCode) {
          window.showToast('error', '⚠️ CẢNH BÁO: Không nhận diện được Mã 1C Code trên phiếu! Vui lòng kiểm tra lại ảnh chụp hoặc mã 1C.');
        } else {
          const bomCheck = evaluateBomStageCheck(artCode, PmState.draftStage);
          const missCnt = PmState.draftMissingSlipFields.length;
          if (bomCheck.status === 'MISMATCH') {
            window.showToast('warning', `⚠️ ${bomCheck.message}`);
          } else if (missCnt > 0) {
            window.showToast('warning', `⚠️ Phiếu SFPD còn thiếu ${missCnt} mục: ${PmState.draftMissingSlipFields.join(', ')}`);
          } else {
            window.showToast('success', `✅ Nhận diện Mã 1C: ${padCode9(artCode)} — ${masterInfo.nomenclature || 'Đã đọc đủ phiếu'}`);
          }
        }
      }
    } catch (e) {
      if (window.showToast) window.showToast('error', 'Không xử lý được ảnh phiếu NVL lẻ.');
    } finally {
      PmState.isScanning = false;
      rerender();
    }
  }

  /* ========================================================================
   * RENDER MỤC 7: QUẢN LÝ NGUYÊN VẬT LIỆU LẺ
   * ======================================================================== */
  function renderMaterialPartialBoxesSection(subTabBarHtml) {
    if (!PmState.loaded && !PmState.loading) {
      loadPartialMaterials(false);
    }
    const autoPmProfile = (window.ApprovalScopeHelper && typeof window.ApprovalScopeHelper.getCurrentUserAutoLineShift === 'function')
      ? window.ApprovalScopeHelper.getCurrentUserAutoLineShift()
      : { line: '', kip: '', shiftLabel: getCurrentShiftLabel(), workcell: '', assignedGldName: '' };
    if (!PmState.draftFeeder) PmState.draftFeeder = getCurrentUserLabel();
    if (!PmState.draftLocation && autoPmProfile.line) PmState.draftLocation = autoPmProfile.line;
    if (!PmState.draftShift) PmState.draftShift = autoPmProfile.shiftLabel || getCurrentShiftLabel();
    if (!PmState.draftAssignedGld) {
      const autoGld = (window.ApprovalScopeHelper && window.ApprovalScopeHelper.resolveGldForScope([PmState.draftLocation, PmState.draftFeeder].filter(Boolean).join(' '))) || null;
      if (autoGld && autoGld.fullName) PmState.draftAssignedGld = autoGld.fullName;
      else if (autoPmProfile.assignedGldName) PmState.draftAssignedGld = autoPmProfile.assignedGldName;
    }
    const pmGldUsersList = (window.ApprovalScopeHelper && typeof window.ApprovalScopeHelper.getAllGldUsers === 'function')
      ? window.ApprovalScopeHelper.getAllGldUsers()
      : [];

    const todayWork = getTodayWorkDateStr();
    const admin = isAdminOrSupport();
    const isGld = canGldDailyCheck();
    const allItems = Array.isArray(PmState.items) ? PmState.items : [];
    const savedDrafts = Array.isArray(PmState.savedDrafts) ? PmState.savedDrafts : [];

    const getDisplayQty = (it) => {
      if (!it) return 0;
      if (it.unitType === 'Cụm unit' && Array.isArray(it.unitItems) && it.unitItems.length > 0) {
        const firstQ = Number(it.unitItems[0].quantity);
        if (Number.isFinite(firstQ) && firstQ > 0) return firstQ;
      }
      return Number(it.quantity) || 0;
    };

    const openItems = allItems.filter(it => it && (it.status || 'OPEN') === 'OPEN');
    const usedItems = allItems.filter(it => it && it.status === 'USED');
    const needGldToday = openItems.filter(it => it.gldCheckedDate !== todayWork);
    const checkedGldToday = openItems.filter(it => it.gldCheckedDate === todayWork);
    const totalOpenQty = openItems.reduce((acc, it) => acc + getDisplayQty(it), 0);

    // Đánh giá cảnh báo tức thời cho phiếu đang nhập
    const codeLookup = PmState.draftArtCode ? lookupNomenclatureByArt(PmState.draftArtCode) : { foundIn1C: false, nomenclature: '' };
    const bomCheck = evaluateBomStageCheck(PmState.draftArtCode, PmState.draftStage);
    const missingCodeAfterPhoto = PmState.draftPhotoTaken && !String(PmState.draftArtCode || '').trim();
    const missingSlipFields = Array.isArray(PmState.draftMissingSlipFields) ? PmState.draftMissingSlipFields : [];

    const qLow = (PmState.searchQuery || '').trim().toLowerCase();
    const filtered = allItems.filter(it => {
      if (!it) return false;
      const st = it.status || 'OPEN';
      if (PmState.statusFilter === 'OPEN' && st !== 'OPEN') return false;
      if (PmState.statusFilter === 'USED' && st !== 'USED') return false;
      if (PmState.statusFilter === 'NEED_GLD' && !(st === 'OPEN' && it.gldCheckedDate !== todayWork)) return false;
      if (PmState.wcFilter !== 'ALL' && (it.workcell || '') !== PmState.wcFilter) return false;
      if (PmState.stageFilter !== 'ALL' && (it.stage || '') !== PmState.stageFilter) return false;
      if (PmState.dateShiftFilter) {
        const key = `${it.workDate || todayWork}|${it.shiftLabel || 'Ca Ngày'}`;
        if (key !== PmState.dateShiftFilter) return false;
      }
      if (qLow) {
        const uHay = Array.isArray(it.unitItems) ? it.unitItems.map(u => `${u.artCode || ''} ${u.nomenclature || ''}`).join(' ') : '';
        const hay = `${it.artCode || ''} ${it.nomenclature || ''} ${uHay} ${it.unitType || ''} ${it.workcell || ''} ${it.stage || ''} ${it.location || ''} ${it.feederName || ''} ${it.note || ''}`.toLowerCase();
        if (!hay.includes(qLow)) return false;
      }
      return true;
    });

    const chipBtn = (key, label, color) => {
      const active = PmState.statusFilter === key;
      return `<button type="button" onclick="window.setMatPmFilter('statusFilter', '${key}')" style="padding: 0.36rem 0.75rem; min-height: 36px; border-radius: 999px; font-size: 0.76rem; font-weight: 800; cursor: pointer; background: ${active ? color : 'rgba(15,23,42,0.8)'}; color: ${active ? '#fff' : '#cbd5e1'}; border: 1px solid ${active ? color : 'rgba(100,116,139,0.45)'};">${label}</button>`;
    };

    const viewTabBtn = (key, label, highlight = false) => {
      const active = PmState.viewTab === key;
      const style = active
        ? 'background: linear-gradient(135deg, #0284c7, #2563eb); color: #fff; border: 1px solid #38bdf8;'
        : (highlight
          ? 'background: rgba(245,158,11,0.18); color: #fbbf24; border: 1px solid rgba(245,158,11,0.55);'
          : 'background: rgba(30,41,59,0.85); color: #cbd5e1; border: 1px solid rgba(100,116,139,0.45);');
      return `<button type="button" onclick="window.setMatPmViewTab('${key}')" style="padding: 0.46rem 0.9rem; min-height: 40px; border-radius: 9px; font-size: 0.8rem; font-weight: 800; cursor: pointer; ${style}">${label}</button>`;
    };

    // Tổng hợp theo Ngày & Ca làm việc (giống Mục 6)
    const shiftMap = new Map();
    allItems.forEach(it => {
      if (!it) return;
      const wd = it.workDate || todayWork;
      const sl = it.shiftLabel || 'Ca Ngày';
      const key = `${wd}|${sl}`;
      if (!shiftMap.has(key)) {
        shiftMap.set(key, { key, workDate: wd, shiftLabel: sl, total: 0, open: 0, needGld: 0, gldChecked: 0, used: 0, openQty: 0 });
      }
      const r = shiftMap.get(key);
      r.total += 1;
      if ((it.status || 'OPEN') === 'OPEN') {
        r.open += 1;
        r.openQty += getDisplayQty(it);
        if (it.gldCheckedDate === todayWork) r.gldChecked += 1;
        else r.needGld += 1;
      } else {
        r.used += 1;
      }
    });
    const shiftRows = Array.from(shiftMap.values()).sort((a, b) => {
      if (a.workDate !== b.workDate) return b.workDate.localeCompare(a.workDate);
      return a.shiftLabel === 'Ca Đêm' ? -1 : 1;
    });

    const overviewHtml = `
      <div id="matPmOverviewCard" data-fs-section="Tổng Quan NVL Lẻ Theo Ngày & Ca" style="background: linear-gradient(135deg, rgba(15,23,42,0.96), rgba(30,41,59,0.92)); border: 1px solid rgba(56,189,248,0.35); border-radius: 14px; padding: 1rem 1.15rem;">
        <div style="display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 0.55rem; margin-bottom: 0.85rem;">
          <div>
            <div style="font-size: 0.96rem; font-weight: 900; color: #38bdf8;">📊 TỔNG THỂ TÌNH TRẠNG NVL LẺ THEO NGÀY &amp; CA LÀM VIỆC</div>
            <div style="font-size: 0.74rem; color: #94a3b8;">Quy chuẩn ca: <strong>Ca Ngày (08:00–19:59)</strong> • <strong>Ca Đêm (20:00–07:59 hôm sau)</strong>. Bấm vào từng dòng Ngày/Ca để mở danh sách thùng/túi/cụm unit lẻ tương ứng.</div>
          </div>
          <button type="button" onclick="window.toggleGlobalSectionFullscreen('matPmOverviewCard', 'Tổng Quan NVL Lẻ Theo Ngày & Ca')" style="padding: 0.42rem 0.78rem; min-height: 38px; border-radius: 8px; font-size: 0.77rem; font-weight: 800; cursor: pointer; background: rgba(245,158,11,0.16); color: #fbbf24; border: 1px solid rgba(245,158,11,0.45);">
            ⛶ Toàn màn hình
          </button>
        </div>

        <!-- 5 THẺ KPI TỔNG QUAN GIỐNG MỤC 6 -->
        <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 170px), 1fr)); gap: 0.65rem; margin-bottom: 0.95rem;">
          <div style="background: rgba(245,158,11,0.14); border: 1px solid rgba(245,158,11,0.45); border-radius: 12px; padding: 0.75rem 0.9rem;">
            <div style="font-size: 0.71rem; color: #fbbf24; font-weight: 800;">🟠 CÒN TỒN LẺ</div>
            <div style="font-size: 1.35rem; font-weight: 900; color: #fde68a; font-family: monospace;">${openItems.length} phiếu</div>
          </div>
          <div style="background: rgba(168,85,247,0.15); border: 1px solid rgba(168,85,247,0.45); border-radius: 12px; padding: 0.75rem 0.9rem;">
            <div style="font-size: 0.71rem; color: #c084fc; font-weight: 800;">⭐ CHỜ GLD KT (${escapeHtml(todayWork)})</div>
            <div style="font-size: 1.35rem; font-weight: 900; color: #e9d5ff; font-family: monospace;">${needGldToday.length} phiếu</div>
          </div>
          <div style="background: rgba(56,189,248,0.14); border: 1px solid rgba(56,189,248,0.45); border-radius: 12px; padding: 0.75rem 0.9rem;">
            <div style="font-size: 0.71rem; color: #38bdf8; font-weight: 800;">✔️ GLD ĐÃ KT HÔM NAY</div>
            <div style="font-size: 1.35rem; font-weight: 900; color: #bae6fd; font-family: monospace;">${checkedGldToday.length} phiếu</div>
          </div>
          <div style="background: rgba(16,185,129,0.14); border: 1px solid rgba(16,185,129,0.45); border-radius: 12px; padding: 0.75rem 0.9rem;">
            <div style="font-size: 0.71rem; color: #34d399; font-weight: 800;">✅ ĐÃ SỬ DỤNG HẾT</div>
            <div style="font-size: 1.35rem; font-weight: 900; color: #6ee7b7; font-family: monospace;">${usedItems.length} phiếu</div>
          </div>
          <div style="background: rgba(30,41,59,0.85); border: 1px solid rgba(148,163,184,0.4); border-radius: 12px; padding: 0.75rem 0.9rem;">
            <div style="font-size: 0.71rem; color: #cbd5e1; font-weight: 800;">📦 TỔNG SL LẺ ĐANG CÒN</div>
            <div style="font-size: 1.35rem; font-weight: 900; color: #fde68a; font-family: monospace;">${formatNumber(totalOpenQty)}</div>
          </div>
        </div>

        <div style="max-height: 52vh; overflow: auto; -webkit-overflow-scrolling: touch; border: 1px solid rgba(51,65,85,0.8); border-radius: 10px;">
          <table id="matPmShiftSummaryTable" style="width: 100%; border-collapse: separate; border-spacing: 0; font-size: 0.8rem;">
            <thead>
              <tr style="background: #1e293b;">
                <th style="position: sticky; top: 0; z-index: 8; background: #1e293b; padding: 0.56rem 0.65rem; text-align: left; color: #f8fafc; border-bottom: 1.5px solid rgba(56,189,248,0.4);">Ngày Làm Việc</th>
                <th style="position: sticky; top: 0; z-index: 8; background: #1e293b; padding: 0.56rem 0.65rem; text-align: center; color: #fde68a; border-bottom: 1.5px solid rgba(56,189,248,0.4);">Ca Làm Việc</th>
                <th style="position: sticky; top: 0; z-index: 8; background: #1e293b; padding: 0.56rem 0.6rem; text-align: right; color: #f8fafc; border-bottom: 1.5px solid rgba(56,189,248,0.4);">Tổng Phiếu</th>
                <th style="position: sticky; top: 0; z-index: 8; background: #1e293b; padding: 0.56rem 0.6rem; text-align: right; color: #fbbf24; border-bottom: 1.5px solid rgba(56,189,248,0.4);">🟠 Còn tồn lẻ</th>
                <th style="position: sticky; top: 0; z-index: 8; background: #1e293b; padding: 0.56rem 0.6rem; text-align: right; color: #c084fc; border-bottom: 1.5px solid rgba(56,189,248,0.4);">⭐ Chờ GLD KT</th>
                <th style="position: sticky; top: 0; z-index: 8; background: #1e293b; padding: 0.56rem 0.6rem; text-align: right; color: #38bdf8; border-bottom: 1.5px solid rgba(56,189,248,0.4);">✔️ Đã KT hôm nay</th>
                <th style="position: sticky; top: 0; z-index: 8; background: #1e293b; padding: 0.56rem 0.6rem; text-align: right; color: #34d399; border-bottom: 1.5px solid rgba(56,189,248,0.4);">✅ Đã hết</th>
                <th style="position: sticky; top: 0; z-index: 8; background: #1e293b; padding: 0.56rem 0.65rem; text-align: right; color: #fde68a; border-bottom: 1.5px solid rgba(56,189,248,0.4);">Tổng SL Lẻ Còn</th>
              </tr>
            </thead>
            <tbody>
              ${shiftRows.length === 0 ? `
                <tr><td colspan="8" style="padding: 1.8rem; text-align: center; color: #94a3b8;">Chưa có dữ liệu NVL lẻ theo ngày/ca. Bấm <strong>➕ Chụp &amp; Tạo Phiếu NVL Lẻ</strong> để ghi nhận!</td></tr>
              ` : shiftRows.map((r, idx) => `
                <tr onclick="window.jumpMatPmToListWithShift('${escapeHtml(r.key)}')" style="cursor: pointer; border-bottom: 1px solid rgba(51,65,85,0.45); background: ${idx % 2 === 0 ? 'rgba(15,23,42,0.52)' : 'rgba(30,41,59,0.3)'};">
                  <td style="padding: 0.52rem 0.65rem; font-family: monospace; font-weight: 800; color: #f8fafc;">${escapeHtml(r.workDate)}</td>
                  <td style="padding: 0.52rem 0.65rem; text-align: center;"><span style="padding: 0.14rem 0.55rem; border-radius: 999px; font-size: 0.73rem; font-weight: 800; ${r.shiftLabel === 'Ca Ngày' ? 'background: rgba(245,158,11,0.18); color: #fbbf24;' : 'background: rgba(99,102,241,0.2); color: #a5b4fc;'}">${r.shiftLabel === 'Ca Ngày' ? '☀️ Ca Ngày' : '🌙 Ca Đêm'}</span></td>
                  <td style="padding: 0.52rem 0.6rem; text-align: right; font-family: monospace; font-weight: 900; color: #f8fafc;">${r.total}</td>
                  <td style="padding: 0.52rem 0.6rem; text-align: right; font-family: monospace; font-weight: 800; color: #fbbf24;">${r.open}</td>
                  <td style="padding: 0.52rem 0.6rem; text-align: right; font-family: monospace; font-weight: 800; color: #c084fc;">${r.needGld}</td>
                  <td style="padding: 0.52rem 0.6rem; text-align: right; font-family: monospace; font-weight: 800; color: #38bdf8;">${r.gldChecked}</td>
                  <td style="padding: 0.52rem 0.6rem; text-align: right; font-family: monospace; font-weight: 800; color: #34d399;">${r.used}</td>
                  <td style="padding: 0.52rem 0.65rem; text-align: right; font-family: monospace; font-weight: 800; color: #fde68a;">${formatNumber(r.openQty)}</td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      </div>
    `;

    return `
      <div style="width: 100%; max-width: 100%; margin: 0; padding: 0.2rem 0 2.2rem 0;">
        ${subTabBarHtml}

        <!-- THANH ĐIỀU HƯỚNG 3 KHU VỰC TÁCH BIỆT GIỐNG MỤC 6 -->
        <div style="background: linear-gradient(135deg, rgba(15,23,42,0.96), rgba(30,41,59,0.92)); border: 1px solid rgba(56,189,248,0.35); border-radius: 14px; padding: 0.85rem 1.05rem; margin-bottom: 0.95rem;">
          <div style="display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 0.65rem;">
            <div style="display: flex; flex-wrap: wrap; gap: 0.45rem;">
              ${viewTabBtn('overview', '📊 Tổng Quan Ngày / Ca')}
              ${viewTabBtn('create', savedDrafts.length > 0 ? `➕ Chụp & Tạo Phiếu NVL Lẻ (${savedDrafts.length} lưu tạm)` : '➕ Chụp & Tạo Phiếu NVL Lẻ', savedDrafts.length > 0)}
              ${viewTabBtn('list', `📋 Danh Sách NVL Lẻ (${allItems.length})`)}
            </div>
            <div style="display: flex; flex-wrap: wrap; gap: 0.4rem; font-size: 0.73rem;">
              <span style="background: rgba(245,158,11,0.16); color: #fbbf24; border: 1px solid rgba(245,158,11,0.4); padding: 0.2rem 0.55rem; border-radius: 999px; font-weight: 800;">🟠 Còn tồn: ${openItems.length}</span>
              <span style="background: rgba(168,85,247,0.16); color: #c084fc; border: 1px solid rgba(168,85,247,0.4); padding: 0.2rem 0.55rem; border-radius: 999px; font-weight: 800;">⭐ Chờ GLD KT: ${needGldToday.length}</span>
              <span style="background: rgba(16,185,129,0.16); color: #34d399; border: 1px solid rgba(16,185,129,0.4); padding: 0.2rem 0.55rem; border-radius: 999px; font-weight: 800;">✅ Đã hết: ${usedItems.length}</span>
            </div>
          </div>
        </div>

        ${PmState.viewTab === 'overview' ? overviewHtml : ''}

        <!-- KHU VỰC 2: CHỤP PHIẾU SFPD NVL LẺ + THANH HÀNH ĐỘNG CHUẨN (ẢNH 1) -->
        ${PmState.viewTab === 'create' ? `
        <div id="matPmCaptureCard" style="background: linear-gradient(135deg, rgba(15,23,42,0.97), rgba(30,41,59,0.92)); border: 1.5px solid rgba(245,158,11,0.45); border-radius: 14px; padding: 1rem 1.15rem; margin-bottom: 1rem;">
          <!-- THANH HÀNH ĐỘNG CHUẨN NHƯ ẢNH 1 -->
          <div style="display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 0.6rem; padding-bottom: 0.8rem; margin-bottom: 0.85rem; border-bottom: 1px solid rgba(71,85,105,0.5);">
            <div>
              <div style="font-size: 0.96rem; font-weight: 900; color: #fbbf24;">📷 CHỤP PHIẾU SFPD NVL LẺ (NHẬN DIỆN THEO MÃ 1C + KIỂM TRA BOM &amp; PHIẾU)</div>
              <div style="font-size: 0.74rem; color: #94a3b8;">Chỉ cần nhận diện <strong>Mã 1C Code</strong> → tự động điền <strong>Tên NVL</strong>, đối chiếu <strong>Công đoạn theo BOM</strong> &amp; cảnh báo các mục còn thiếu trên mẫu phiếu SFPD (bỏ qua phần Tên).</div>
            </div>
            <div style="display: flex; flex-wrap: wrap; gap: 0.42rem; align-items: center;">
              <button id="btnMatPmCompleteSubmit" type="button" onclick="window.addMatPartialBox()" style="padding: 0.46rem 0.92rem; min-height: 40px; border-radius: 9px; font-size: 0.8rem; font-weight: 900; cursor: pointer; background: linear-gradient(135deg, #d97706, #f59e0b); color: #fff; border: 1px solid #fbbf24;">
                📤 Hoàn Thành Nhập → Ghi Nhận &amp; Gửi GLD
              </button>
              <button id="btnMatPmSaveDraft" type="button" onclick="window.saveMatPmDraft()" style="padding: 0.46rem 0.85rem; min-height: 40px; border-radius: 9px; font-size: 0.8rem; font-weight: 800; cursor: pointer; background: rgba(56,189,248,0.18); color: #38bdf8; border: 1px solid rgba(56,189,248,0.5);">
                💾 Lưu Tạm
              </button>
              <button id="btnMatPmCancelDraft" type="button" onclick="window.cancelMatPmDraft()" style="padding: 0.46rem 0.85rem; min-height: 40px; border-radius: 9px; font-size: 0.8rem; font-weight: 800; cursor: pointer; background: rgba(239,68,68,0.18); color: #fca5a5; border: 1px solid rgba(239,68,68,0.5);">
                ❌ Hủy Phiếu
              </button>
              ${admin ? `
                <button type="button" onclick="window.scrollToMatPmListForAdminEdit()" style="padding: 0.42rem 0.78rem; min-height: 40px; border-radius: 8px; font-size: 0.77rem; font-weight: 800; cursor: pointer; background: rgba(245,158,11,0.16); color: #fbbf24; border: 1px solid rgba(245,158,11,0.45);">
                  ✏️ Sửa Phiếu (Admin)
                </button>
              ` : ''}
              <button type="button" onclick="window.copyMatPmTable()" style="padding: 0.42rem 0.78rem; min-height: 40px; border-radius: 8px; font-size: 0.77rem; font-weight: 800; cursor: pointer; background: rgba(56,189,248,0.16); color: #38bdf8; border: 1px solid rgba(56,189,248,0.45);">
                📋 Copy Sheet
              </button>
              <button type="button" onclick="window.toggleGlobalSectionFullscreen('matPmListCard', 'Danh Sách Thùng/Túi NVL Lẻ')" style="padding: 0.42rem 0.78rem; min-height: 40px; border-radius: 8px; font-size: 0.77rem; font-weight: 800; cursor: pointer; background: rgba(245,158,11,0.16); color: #fbbf24; border: 1px solid rgba(245,158,11,0.45);">
                ⛶ Toàn màn hình
              </button>
            </div>
          </div>

          <!-- 3 NÚT CAMERA CHỤP PHIẾU SFPD -->
          <div style="display: flex; flex-wrap: wrap; gap: 0.45rem; margin-bottom: 0.75rem;">
            <label style="display: inline-flex; align-items: center; justify-content: center; gap: 0.35rem; padding: 0.5rem 0.95rem; min-height: 44px; border-radius: 9px; font-size: 0.82rem; font-weight: 900; cursor: pointer; background: linear-gradient(135deg, #059669, #10b981); color: #fff; border: 1px solid #34d399; box-shadow: 0 3px 10px rgba(16,185,129,0.3);">
              📸 Chụp Camera ĐT
              <input id="matPmNativeCamInput" type="file" accept="image/*" capture="environment" onchange="window.handleMatPmSlipFile(this)" style="display: none;" />
            </label>
            <button type="button" onclick="window.toggleMatPmCamera()" style="padding: 0.5rem 0.9rem; min-height: 44px; border-radius: 9px; font-size: 0.8rem; font-weight: 800; cursor: pointer; background: ${PmState.isCamOpen ? 'rgba(239,68,68,0.22)' : 'rgba(16,185,129,0.16)'}; color: ${PmState.isCamOpen ? '#fca5a5' : '#34d399'}; border: 1px solid ${PmState.isCamOpen ? '#ef4444' : 'rgba(16,185,129,0.5)'};">
              ${PmState.isCamOpen ? '⏹️ Đóng Camera' : '📷 Camera Trực Tiếp'}
            </button>
            <label style="display: inline-flex; align-items: center; justify-content: center; gap: 0.35rem; padding: 0.5rem 0.9rem; min-height: 44px; border-radius: 9px; font-size: 0.8rem; font-weight: 800; cursor: pointer; background: rgba(56,189,248,0.18); color: #38bdf8; border: 1px solid rgba(56,189,248,0.48);">
              🖼️ Chọn Ảnh Phiếu SFPD
              <input id="matPmFileInput" type="file" accept="image/*" onchange="window.handleMatPmSlipFile(this)" style="display: none;" />
            </label>
          </div>

          ${PmState.isCamOpen ? `
            <div style="margin-bottom: 0.75rem; background: #020617; border: 1.5px solid rgba(245,158,11,0.55); border-radius: 10px; padding: 0.55rem; text-align: center; max-width: 500px;">
              <video id="matPmCamVideo" autoplay playsinline muted style="width: 100%; max-height: 270px; border-radius: 8px; background: #000; object-fit: cover;"></video>
              <div style="margin-top: 0.5rem; display: flex; flex-wrap: wrap; justify-content: center; gap: 0.45rem;">
                <button type="button" onclick="window.captureMatPmCamFrame()" style="padding: 0.48rem 1.15rem; min-height: 42px; border-radius: 9px; font-size: 0.82rem; font-weight: 900; cursor: pointer; background: linear-gradient(135deg, #d97706, #f59e0b); color: #fff; border: 1px solid #fcd34d;">📸 Chụp &amp; Đọc Phiếu Ngay</button>
                <button type="button" onclick="window.switchMatPmCamFacing()" style="padding: 0.48rem 0.85rem; min-height: 42px; border-radius: 9px; font-size: 0.78rem; font-weight: 800; cursor: pointer; background: rgba(56,189,248,0.16); color: #38bdf8; border: 1px solid rgba(56,189,248,0.45);">🔄 Đổi Camera</button>
              </div>
            </div>
          ` : ''}

          ${PmState.isScanning ? `
            <div style="padding: 0.65rem 0.85rem; border-radius: 9px; background: rgba(56,189,248,0.14); border: 1px solid rgba(56,189,248,0.45); color: #38bdf8; font-weight: 800; font-size: 0.82rem; margin-bottom: 0.65rem;">
              ⏳ Đang nhận diện Mã 1C &amp; kiểm tra các mục trên mẫu phiếu SFPD...
            </div>
          ` : ''}

          <!-- CẢNH BÁO 1: KHÔNG NHẬN DIỆN ĐƯỢC MÃ 1C CODE TRÊN PHIẾU -->
          ${missingCodeAfterPhoto ? `
            <div id="matPmWarnNo1CCode" style="padding: 0.68rem 0.9rem; border-radius: 9px; background: rgba(239,68,68,0.2); border: 1.5px solid #ef4444; color: #fecaca; font-size: 0.82rem; font-weight: 900; margin-bottom: 0.6rem;">
              ⚠️ CẢNH BÁO: KHÔNG NHẬN DIỆN ĐƯỢC MÃ 1C CODE TRÊN PHIẾU CHỤP! Yêu cầu người tạo kiểm tra lại ảnh chụp hoặc kiểm tra dòng "Mã 1C [ 1C Code ]" trên phiếu trước khi lưu!
            </div>
          ` : ''}

          <!-- CẢNH BÁO 1B: MÃ 1C KHÔNG TỒN TẠI TRONG DỮ LIỆU TÊN 1C -->
          ${PmState.draftArtCode && !codeLookup.foundIn1C ? `
            <div id="matPmWarnUnknown1C" style="padding: 0.6rem 0.85rem; border-radius: 9px; background: rgba(245,158,11,0.18); border: 1.5px solid #f59e0b; color: #fde68a; font-size: 0.8rem; font-weight: 800; margin-bottom: 0.6rem;">
              ⚠️ CẢNH BÁO MÃ 1C: Mã "${escapeHtml(padCode9(PmState.draftArtCode))}" không tìm thấy trong danh mục 1C hiện tại — vui lòng kiểm tra lại Mã 1C!
            </div>
          ` : ''}

          <!-- CẢNH BÁO 2: KIỂM TRA MÃ 1C THEO CÔNG ĐOẠN BOM -->
          ${bomCheck.status === 'MISMATCH' ? `
            <div id="matPmWarnBomStage" style="padding: 0.68rem 0.9rem; border-radius: 9px; background: rgba(239,68,68,0.2); border: 1.5px solid #ef4444; color: #fecaca; font-size: 0.82rem; font-weight: 900; margin-bottom: 0.6rem;">
              ⚠️ ${escapeHtml(bomCheck.message)}
            </div>
          ` : (bomCheck.status === 'NOT_IN_BOM' ? `
            <div id="matPmWarnNotInBom" style="padding: 0.58rem 0.85rem; border-radius: 9px; background: rgba(245,158,11,0.14); border: 1px solid rgba(245,158,11,0.5); color: #fde68a; font-size: 0.78rem; font-weight: 800; margin-bottom: 0.6rem;">
              ℹ️ ${escapeHtml(bomCheck.message)}
            </div>
          ` : (bomCheck.status === 'OK' ? `
            <div id="matPmOkBomStage" style="padding: 0.45rem 0.8rem; border-radius: 8px; background: rgba(16,185,129,0.14); border: 1px solid rgba(16,185,129,0.45); color: #34d399; font-size: 0.78rem; font-weight: 800; margin-bottom: 0.6rem;">
              ✅ ${escapeHtml(bomCheck.message)}
            </div>
          ` : ''))}

          <!-- CẢNH BÁO 3: KIỂM TRA NỘI DUNG CÒN THIẾU TRÊN MẪU PHIẾU SFPD (BỎ QUA PHẦN TÊN) -->
          ${PmState.draftPhotoTaken ? `
            <div id="matPmSlipChecklistBanner" style="padding: 0.68rem 0.9rem; border-radius: 9px; background: ${missingSlipFields.length > 0 ? 'rgba(245,158,11,0.16)' : 'rgba(16,185,129,0.14)'}; border: 1.5px solid ${missingSlipFields.length > 0 ? '#f59e0b' : '#10b981'}; color: ${missingSlipFields.length > 0 ? '#fde68a' : '#6ee7b7'}; font-size: 0.8rem; margin-bottom: 0.7rem;">
              <div style="font-weight: 900; margin-bottom: 0.35rem;">
                ${missingSlipFields.length > 0
                  ? `⚠️ CẢNH BÁO THIẾU NỘI DUNG TRÊN PHIẾU SFPD (${missingSlipFields.length} mục chưa điền — phần Tên linh kiện được bỏ qua):`
                  : '✅ PHIẾU SFPD ĐÃ ĐIỀN ĐẦY ĐỦ CÁC MỤC BẮT BUỘC (phần Tên linh kiện tự điền theo Mã 1C):'}
              </div>
              <div style="display: flex; flex-wrap: wrap; gap: 0.4rem; font-size: 0.75rem;">
                <span style="padding: 0.16rem 0.5rem; border-radius: 6px; font-weight: 800; ${PmState.draftArtCode ? 'background:rgba(16,185,129,0.2);color:#34d399;' : 'background:rgba(239,68,68,0.25);color:#fca5a5;'}">
                  ${PmState.draftArtCode ? `✅ Mã 1C: ${escapeHtml(PmState.draftArtCode)}` : '❌ Thiếu: Mã 1C [ 1C Code ]'}
                </span>
                <span style="padding: 0.16rem 0.5rem; border-radius: 6px; font-weight: 800; ${PmState.draftClassification ? 'background:rgba(16,185,129,0.2);color:#34d399;' : 'background:rgba(239,68,68,0.25);color:#fca5a5;'}">
                  ${PmState.draftClassification ? `✅ Phân loại: ${escapeHtml(PmState.draftClassification)}` : '❌ Thiếu: Phân loại [ WL / # ..... ]'}
                </span>
                <span style="padding: 0.16rem 0.5rem; border-radius: 6px; font-weight: 800; ${PmState.draftSlipStatus ? 'background:rgba(16,185,129,0.2);color:#34d399;' : 'background:rgba(239,68,68,0.25);color:#fca5a5;'}">
                  ${PmState.draftSlipStatus ? `✅ Tình trạng: ${escapeHtml(PmState.draftSlipStatus)}` : '❌ Thiếu: Tình trạng / Status'}
                </span>
                <span style="padding: 0.16rem 0.5rem; border-radius: 6px; font-weight: 800; ${PmState.draftFeederSigned ? 'background:rgba(16,185,129,0.2);color:#34d399;' : 'background:rgba(239,68,68,0.25);color:#fca5a5;'}">
                  ${PmState.draftFeederSigned ? `✅ Feeder Lập Phiếu: ${escapeHtml(PmState.draftFeederSigned)}` : '❌ Thiếu: Feeder Lập Phiếu'}
                </span>
                <span style="padding: 0.16rem 0.5rem; border-radius: 6px; font-weight: 800; ${PmState.draftLeaderSigned ? 'background:rgba(16,185,129,0.2);color:#34d399;' : 'background:rgba(239,68,68,0.25);color:#fca5a5;'}">
                  ${PmState.draftLeaderSigned ? `✅ Leader Xác Nhận: ${escapeHtml(PmState.draftLeaderSigned)}` : '❌ Thiếu: Leader Xác Nhận'}
                </span>
              </div>
            </div>
          ` : ''}

          <div style="display: flex; flex-wrap: wrap; gap: 0.85rem; align-items: flex-start;">
            ${PmState.draftThumbUrl ? `
              <div style="flex: 0 0 145px;">
                <img src="${PmState.draftThumbUrl}" alt="Ảnh phiếu SFPD" style="width: 145px; height: 108px; object-fit: cover; border-radius: 9px; border: 1.5px solid ${missingCodeAfterPhoto ? '#ef4444' : '#fbbf24'};" />
                <div style="font-size: 0.68rem; color: #fbbf24; font-weight: 700; margin-top: 0.2rem;">${escapeHtml(PmState.draftScanSource || 'Ảnh phiếu')}</div>
              </div>
            ` : ''}

            <div style="flex: 1 1 360px; display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 155px), 1fr)); gap: 0.55rem;">
              <div>
                <label style="display: block; font-size: 0.72rem; font-weight: 800; color: #38bdf8; margin-bottom: 0.18rem;">Mã 1C Code *</label>
                <input type="text" id="matPmDraftArtInput" value="${escapeHtml(PmState.draftArtCode)}" oninput="window.handleMatPmArtInput(this.value)" placeholder="VD: 201985 hoặc 000026893" style="width: 100%; box-sizing: border-box; min-height: 42px; background: rgba(15,23,42,0.96); border: 1.5px solid ${missingCodeAfterPhoto ? '#ef4444' : 'rgba(56,189,248,0.5)'}; border-radius: 8px; padding: 0.4rem 0.65rem; color: #38bdf8; font-family: monospace; font-weight: 900; font-size: 0.86rem;" />
              </div>
              <div style="grid-column: span 2;">
                <label style="display: block; font-size: 0.72rem; font-weight: 800; color: #f8fafc; margin-bottom: 0.18rem;">Tên Nguyên Vật Liệu / SFG (Tự động theo Mã 1C)</label>
                <input type="text" id="matPmDraftNomenInput" value="${escapeHtml(PmState.draftNomenclature)}" oninput="window.setMatPmField('draftNomenclature', this.value)" placeholder="Tự động hiển thị khi có Mã 1C..." style="width: 100%; box-sizing: border-box; min-height: 42px; background: rgba(15,23,42,0.96); border: 1px solid rgba(100,116,139,0.55); border-radius: 8px; padding: 0.4rem 0.65rem; color: #f8fafc; font-size: 0.84rem;" />
              </div>
              <div>
                <label style="display: block; font-size: 0.72rem; font-weight: 800; color: #34d399; margin-bottom: 0.18rem;">Số Lượng Lẻ *</label>
                <input type="number" step="any" id="matPmDraftQtyInput" value="${escapeHtml(PmState.draftQuantity)}" oninput="window.setMatPmField('draftQuantity', this.value)" placeholder="VD: 120" style="width: 100%; box-sizing: border-box; min-height: 42px; background: rgba(15,23,42,0.96); border: 1.5px solid rgba(16,185,129,0.5); border-radius: 8px; padding: 0.4rem 0.65rem; color: #34d399; font-family: monospace; font-weight: 900; font-size: 0.88rem;" />
              </div>
              <div>
                <label style="display: block; font-size: 0.72rem; font-weight: 800; color: #fbbf24; margin-bottom: 0.18rem;">Loại Đóng Gói</label>
                <select id="matPmDraftUnitSelect" onchange="window.handleMatPmUnitTypeChange(this.value)" style="width: 100%; box-sizing: border-box; min-height: 42px; background: rgba(15,23,42,0.96); border: 1px solid rgba(245,158,11,0.45); border-radius: 8px; padding: 0.4rem 0.65rem; color: #fde68a; font-weight: 800; font-size: 0.84rem;">
                  ${UNIT_TYPE_OPTIONS.map(u => `<option value="${u}" ${PmState.draftUnitType === u ? 'selected' : ''}>${u}</option>`).join('')}
                </select>
              </div>
              <div>
                <label style="display: block; font-size: 0.72rem; font-weight: 800; color: #38bdf8; margin-bottom: 0.18rem;">Workcell</label>
                <select id="matPmDraftWcSelect" onchange="window.setMatPmField('draftWorkcell', this.value)" style="width: 100%; box-sizing: border-box; min-height: 42px; background: rgba(15,23,42,0.96); border: 1px solid rgba(56,189,248,0.45); border-radius: 8px; padding: 0.4rem 0.65rem; color: #f8fafc; font-weight: 800; font-size: 0.84rem;">
                  ${WORKCELL_OPTIONS.map(wc => `<option value="${wc}" ${PmState.draftWorkcell === wc ? 'selected' : ''}>${wc}</option>`).join('')}
                </select>
              </div>
              <div>
                <label style="display: block; font-size: 0.72rem; font-weight: 800; color: #c084fc; margin-bottom: 0.18rem;">Công Đoạn (Kiểm tra BOM)</label>
                <select id="matPmDraftStageSelect" onchange="window.handleMatPmStageChange(this.value)" style="width: 100%; box-sizing: border-box; min-height: 42px; background: rgba(15,23,42,0.96); border: 1.5px solid ${bomCheck.status === 'MISMATCH' ? '#ef4444' : 'rgba(168,85,247,0.45)'}; border-radius: 8px; padding: 0.4rem 0.65rem; color: #e9d5ff; font-weight: 800; font-size: 0.84rem;">
                  ${STAGE_OPTIONS.map(stg => `<option value="${stg}" ${PmState.draftStage === stg ? 'selected' : ''}>${stg}</option>`).join('')}
                </select>
              </div>
              <div>
                <label style="display: block; font-size: 0.72rem; font-weight: 800; color: #38bdf8; margin-bottom: 0.18rem;">Vị Trí / Line Để Thùng Lẻ *</label>
                <input type="text" id="matPmDraftLocInput" list="matPmLineOptionsList" value="${escapeHtml(PmState.draftLocation)}" onchange="window.handleMatPmLocChange(this.value)" oninput="window.setMatPmField('draftLocation', this.value)" placeholder="VD: Line 1A, HT A, Kệ A2..." style="width: 100%; box-sizing: border-box; min-height: 42px; background: rgba(15,23,42,0.96); border: 1px solid rgba(56,189,248,0.45); border-radius: 8px; padding: 0.4rem 0.65rem; color: #f8fafc; font-weight: 700; font-size: 0.83rem;" />
                <datalist id="matPmLineOptionsList">
                  ${['Line 1A', 'Line 2A', 'Line 3A', 'Line 1B', 'Line 2B', 'Line 3B', 'Line 1C', 'Line 2C', 'Line 3C', 'Line 1D', 'Line 2D', 'Line 3D', 'HT A', 'HT B', 'HT C', 'HT D', 'Kíp A', 'Kíp B', 'Kíp C', 'Kíp D'].map(opt => `<option value="${opt}"></option>`).join('')}
                </datalist>
              </div>
              <div>
                <label style="display: block; font-size: 0.72rem; font-weight: 800; color: #fde68a; margin-bottom: 0.18rem;">Ca Làm Việc *</label>
                <select id="matPmDraftShiftSelect" onchange="window.setMatPmField('draftShift', this.value)" style="width: 100%; box-sizing: border-box; min-height: 42px; background: rgba(15,23,42,0.96); border: 1px solid rgba(251,191,36,0.45); border-radius: 8px; padding: 0.4rem 0.65rem; color: #fde68a; font-weight: 800; font-size: 0.83rem;">
                  <option value="Ca Ngày" ${(PmState.draftShift || 'Ca Ngày') === 'Ca Ngày' ? 'selected' : ''}>☀️ Ca Ngày (08:00–19:59)</option>
                  <option value="Ca Đêm" ${PmState.draftShift === 'Ca Đêm' ? 'selected' : ''}>🌙 Ca Đêm (20:00–07:59)</option>
                </select>
              </div>
              <div>
                <label style="display: block; font-size: 0.72rem; font-weight: 800; color: #34d399; margin-bottom: 0.18rem;">Người Ghi Nhận (Feeder)</label>
                <input type="text" id="matPmDraftFeederInput" value="${escapeHtml(PmState.draftFeeder)}" oninput="window.setMatPmField('draftFeeder', this.value)" placeholder="Tên Feeder / User..." style="width: 100%; box-sizing: border-box; min-height: 42px; background: rgba(15,23,42,0.96); border: 1px solid rgba(16,185,129,0.45); border-radius: 8px; padding: 0.4rem 0.65rem; color: #f8fafc; font-weight: 700; font-size: 0.83rem;" />
              </div>
              <div>
                <label style="display: block; font-size: 0.72rem; font-weight: 800; color: #fbbf24; margin-bottom: 0.18rem;">⭐ Gửi GLD Kiểm Tra</label>
                <select id="matPmDraftAssignedGldSelect" onchange="window.setMatPmField('draftAssignedGld', this.value)" style="width: 100%; box-sizing: border-box; min-height: 42px; background: rgba(15,23,42,0.96); border: 1px solid rgba(245,158,11,0.5); border-radius: 8px; padding: 0.4rem 0.65rem; color: #fbbf24; font-weight: 800; font-size: 0.83rem;">
                  <option value="">-- Tự động theo Line/Kíp --</option>
                  ${pmGldUsersList.map(g => `<option value="${escapeHtml(g.fullName)}" ${PmState.draftAssignedGld === g.fullName ? 'selected' : ''}>${escapeHtml(g.fullName)}${g.team ? ' (' + escapeHtml(g.team) + ')' : ''}</option>`).join('')}
                </select>
              </div>
              <div style="grid-column: span 2;">
                <label style="display: block; font-size: 0.72rem; font-weight: 800; color: #94a3b8; margin-bottom: 0.18rem;">Ghi chú (tùy chọn)</label>
                <input type="text" value="${escapeHtml(PmState.draftNote)}" oninput="window.setMatPmField('draftNote', this.value)" placeholder="VD: Phân loại WL / dư sau chạy lô..." style="width: 100%; box-sizing: border-box; min-height: 42px; background: rgba(15,23,42,0.96); border: 1px solid rgba(100,116,139,0.5); border-radius: 8px; padding: 0.4rem 0.65rem; color: #f8fafc; font-size: 0.83rem;" />
              </div>
            </div>
          </div>

          ${PmState.draftUnitType === 'Cụm unit' ? (() => {
            const uItems = (Array.isArray(PmState.draftUnitItems) && PmState.draftUnitItems.length > 0)
              ? PmState.draftUnitItems
              : [{ artCode: PmState.draftArtCode || '', nomenclature: PmState.draftNomenclature || '', quantity: PmState.draftQuantity || '' }];
            const uCodes = uItems.map(x => x.artCode).filter(Boolean);
            const uModels = lookupModelsForCodes(uCodes);
            const uPlans = lookupPlanDatesForModels(uModels);
            return `
              <div id="matPmCumUnitEditor" style="margin-top: 0.9rem; padding: 0.85rem 0.95rem; border-radius: 12px; background: rgba(15,23,42,0.9); border: 1.5px solid rgba(250,204,21,0.5);">
                <div style="display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 0.5rem; margin-bottom: 0.6rem;">
                  <div>
                    <div style="font-size: 0.84rem; font-weight: 900; color: #fde047;">🧩 DANH SÁCH NHIỀU MÃ 1C TRONG CỤM UNIT (${uItems.length} linh kiện — theo mẫu FORM BIỂU THỊ CỤM UNIT SFPD)</div>
                    ${uModels.length > 0 ? `<div style="font-size: 0.73rem; color: #38bdf8; margin-top: 0.15rem;">🏷️ Model sử dụng: <strong>${uModels.slice(0, 3).map(m => escapeHtml(m.productName)).join(' • ')}${uModels.length > 3 ? ` (+${uModels.length - 3})` : ''}</strong> ${uPlans.length > 0 ? `• 📅 Check KH: <strong style="color:#34d399;">${uPlans.map(p => `${p.label} (${formatNumber(p.qty)})`).join(', ')}</strong>` : '• <span style="color:#94a3b8;">Chưa có KH sắp tới</span>'}</div>` : ''}
                  </div>
                  <button type="button" id="btnAddCumUnitRow" onclick="window.addMatPmUnitItemRow()" style="padding: 0.36rem 0.78rem; min-height: 36px; border-radius: 8px; font-size: 0.76rem; font-weight: 800; cursor: pointer; background: rgba(16,185,129,0.2); color: #34d399; border: 1px solid rgba(16,185,129,0.5);">
                    ➕ Thêm Mã 1C Vào Cụm Unit
                  </button>
                </div>
                <div style="overflow-x: auto;">
                  <table style="width: 100%; border-collapse: collapse; font-size: 0.77rem;">
                    <thead>
                      <tr style="background: rgba(30,41,59,0.9); color: #cbd5e1;">
                        <th style="padding: 0.42rem; text-align: center; width: 92px;">Linh Kiện</th>
                        <th style="padding: 0.42rem; text-align: left; width: 135px; color: #38bdf8;">Mã 1C Code *</th>
                        <th style="padding: 0.42rem; text-align: left; min-width: 220px;">Tên NVL / SFG (Tự động 1C)</th>
                        <th style="padding: 0.42rem; text-align: right; width: 95px; color: #34d399;">SL Lẻ *</th>
                        <th style="padding: 0.42rem; text-align: center; width: 140px;">Kiểm tra BOM</th>
                        <th style="padding: 0.42rem; text-align: center; width: 46px;">Xóa</th>
                      </tr>
                    </thead>
                    <tbody>
                      ${uItems.map((ui, i) => {
                        const bc = evaluateBomStageCheck(ui.artCode, PmState.draftStage);
                        return `
                          <tr style="border-top: 1px solid rgba(51,65,85,0.5);">
                            <td style="padding: 0.35rem; text-align: center; font-weight: 800; color: #fde047;">Linh kiện ${i + 1}</td>
                            <td style="padding: 0.35rem;"><input type="text" id="matPmCumArt_${i}" value="${escapeHtml(ui.artCode || '')}" oninput="window.updateMatPmUnitItemField(${i}, 'artCode', this.value)" placeholder="VD: 81550" style="width:100%;box-sizing:border-box;background:#0f172a;border:1px solid rgba(56,189,248,0.5);border-radius:6px;padding:0.3rem 0.45rem;color:#38bdf8;font-family:monospace;font-weight:800;font-size:0.8rem;"/></td>
                            <td style="padding: 0.35rem; color: #f8fafc;">${escapeHtml(ui.nomenclature || '(Tự điền khi nhập Mã 1C)')}</td>
                            <td style="padding: 0.35rem;"><input type="number" step="any" id="matPmCumQty_${i}" value="${escapeHtml(ui.quantity || '')}" oninput="window.updateMatPmUnitItemField(${i}, 'quantity', this.value)" placeholder="45" style="width:100%;box-sizing:border-box;background:#0f172a;border:1px solid rgba(16,185,129,0.5);border-radius:6px;padding:0.3rem 0.45rem;color:#34d399;font-family:monospace;font-weight:800;font-size:0.8rem;text-align:right;"/></td>
                            <td style="padding: 0.35rem; text-align: center;">
                              ${bc.status === 'OK' ? `<span style="color:#34d399;font-weight:800;font-size:0.7rem;">✅ Khớp (${escapeHtml(bc.bomStages.join(','))})</span>`
                                : (bc.status === 'MISMATCH' ? `<span style="color:#fca5a5;font-weight:800;font-size:0.7rem;">⚠️ Sai CĐ (${escapeHtml(bc.bomStages.join(',') || 'Khác')})</span>`
                                : '<span style="color:#64748b;font-size:0.7rem;">—</span>')}
                            </td>
                            <td style="padding: 0.35rem; text-align: center;">
                              ${uItems.length > 1 ? `<button type="button" onclick="window.removeMatPmUnitItemRow(${i})" style="background:rgba(239,68,68,0.18);color:#f87171;border:1px solid rgba(239,68,68,0.4);border-radius:5px;padding:0.2rem 0.4rem;cursor:pointer;">🗑️</button>` : '—'}
                            </td>
                          </tr>
                        `;
                      }).join('')}
                    </tbody>
                  </table>
                </div>
              </div>
            `;
          })() : ''}
        </div>

        <!-- DANH SÁCH PHIẾU LƯU TẠM (CHƯA GHI NHẬN CHÍNH THỨC) -->
        ${savedDrafts.length > 0 ? `
          <div id="matPmSavedDraftsBox" style="background: rgba(15,23,42,0.92); border: 1px solid rgba(56,189,248,0.45); border-radius: 14px; padding: 0.9rem 1.1rem; margin-bottom: 1rem;">
            <div style="font-size: 0.86rem; font-weight: 900; color: #38bdf8; margin-bottom: 0.5rem;">
              💾 PHIẾU NVL LẺ ĐANG LƯU TẠM (${savedDrafts.length} phiếu — Chưa ghi nhận vào danh sách GLD)
            </div>
            <div style="display: flex; flex-direction: column; gap: 0.45rem;">
              ${savedDrafts.map(d => `
                <div style="display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 0.55rem; padding: 0.55rem 0.75rem; border-radius: 9px; background: rgba(30,41,59,0.75); border: 1px solid rgba(56,189,248,0.3);">
                  <div style="font-size: 0.78rem;">
                    <strong style="color:#38bdf8; font-family:monospace;">${escapeHtml(d.draftArtCode || '(Chưa có mã 1C)')}</strong>
                    <span style="color:#f8fafc; margin-left:0.35rem;">${escapeHtml(d.draftNomenclature || '')}</span>
                    <span style="color:#34d399; font-weight:800; margin-left:0.4rem;">SL: ${escapeHtml(d.draftQuantity || '—')}</span>
                    <span style="color:#94a3b8; margin-left:0.4rem;">[${escapeHtml(d.draftWorkcell)} • ${escapeHtml(d.draftStage)}] • Lưu lúc ${escapeHtml(d.savedAt || '')}</span>
                  </div>
                  <div style="display: flex; gap: 0.35rem;">
                    <button type="button" onclick="window.resumeMatPmDraft('${escapeHtml(d.id)}')" style="padding: 0.32rem 0.7rem; border-radius: 7px; font-size: 0.75rem; font-weight: 800; cursor: pointer; background: rgba(56,189,248,0.2); color: #38bdf8; border: 1px solid rgba(56,189,248,0.5);">✏️ Tiếp Tục Nhập</button>
                    <button type="button" onclick="window.deleteMatPmSavedDraft('${escapeHtml(d.id)}')" style="padding: 0.32rem 0.65rem; border-radius: 7px; font-size: 0.75rem; font-weight: 800; cursor: pointer; background: rgba(239,68,68,0.18); color: #fca5a5; border: 1px solid rgba(239,68,68,0.5);">❌ Hủy</button>
                  </div>
                </div>
              `).join('')}
            </div>
          </div>
        ` : ''}
        ` : ''}

        <!-- KHU VỰC 3: DANH SÁCH THÙNG / TÚI / CỤM UNIT NVL LẺ CHO GLD KIỂM TRA HÀNG NGÀY (ĐÓNG BĂNG TIÊU ĐỀ) -->
        ${PmState.viewTab === 'list' ? `
        <div id="matPmListCard" data-fs-section="Danh Sách NVL Lẻ (Thùng/Túi/Cụm Unit)" style="background: linear-gradient(135deg, rgba(15,23,42,0.96), rgba(30,41,59,0.92)); border: 1px solid rgba(56,189,248,0.35); border-radius: 14px; padding: 1rem 1.15rem;">
          <div style="display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 0.6rem; margin-bottom: 0.7rem;">
            <div>
              <div style="font-size: 0.95rem; font-weight: 900; color: #38bdf8;">📋 DANH SÁCH THÙNG / TÚI / CỤM UNIT NVL LẺ (GLD KIỂM TRA HÀNG NGÀY)</div>
              <div style="font-size: 0.74rem; color: #94a3b8;">Đang hiển thị <strong>${filtered.length}</strong> / ${allItems.length} phiếu lẻ${PmState.dateShiftFilter ? ` • Lọc ca: <strong>${escapeHtml(PmState.dateShiftFilter.replace('|', ' '))}</strong> <button type="button" onclick="window.setMatPmFilter('dateShiftFilter', '')" style="background:none;border:none;color:#f87171;cursor:pointer;font-weight:800;">✕ Bỏ lọc ca</button>` : ''} • Khi sử dụng hết bấm <strong>✅ Đã Hết</strong>.</div>
            </div>
            <div style="display: flex; flex-wrap: wrap; gap: 0.45rem;">
              ${isGld && needGldToday.length > 0 ? `
                <button id="btnMatPmGldBulkCheck" type="button" onclick="window.gldBulkCheckMatPartialBoxes()" style="padding: 0.44rem 0.9rem; min-height: 40px; border-radius: 8px; font-size: 0.78rem; font-weight: 900; cursor: pointer; background: linear-gradient(135deg, #7c3aed, #9333ea); color: #fff; border: 1px solid #c084fc;">
                  ⭐ GLD Xác Nhận Đã KT Tất Cả (${needGldToday.length})
                </button>
              ` : ''}
              <button type="button" onclick="window.copyMatPmTable()" style="padding: 0.42rem 0.78rem; min-height: 40px; border-radius: 8px; font-size: 0.77rem; font-weight: 800; cursor: pointer; background: rgba(56,189,248,0.16); color: #38bdf8; border: 1px solid rgba(56,189,248,0.45);">
                📋 Copy Sheet
              </button>
              <button type="button" onclick="window.toggleGlobalSectionFullscreen('matPmListCard', 'Danh Sách Thùng/Túi/Cụm Unit NVL Lẻ')" style="padding: 0.42rem 0.78rem; min-height: 40px; border-radius: 8px; font-size: 0.77rem; font-weight: 800; cursor: pointer; background: rgba(245,158,11,0.16); color: #fbbf24; border: 1px solid rgba(245,158,11,0.45);">
                ⛶ Toàn màn hình
              </button>
            </div>
          </div>

          <!-- BỘ LỌC TÌNH TRẠNG / WORKCELL / CÔNG ĐOẠN / TÌM KIẾM -->
          <div style="display: flex; flex-wrap: wrap; align-items: center; gap: 0.45rem; margin-bottom: 0.75rem;">
            ${chipBtn('OPEN', `🟠 Còn tồn lẻ (${openItems.length})`, '#d97706')}
            ${chipBtn('NEED_GLD', `⭐ Chờ GLD KT hôm nay (${needGldToday.length})`, '#7c3aed')}
            ${chipBtn('USED', `✅ Đã hết (${usedItems.length})`, '#059669')}
            ${chipBtn('ALL', `Tất cả (${allItems.length})`, '#0284c7')}
            <select onchange="window.setMatPmFilter('wcFilter', this.value)" style="min-height: 36px; background: rgba(15,23,42,0.95); border: 1px solid rgba(100,116,139,0.5); border-radius: 8px; padding: 0.25rem 0.55rem; color: #f8fafc; font-size: 0.78rem; font-weight: 700;">
              <option value="ALL">Tất cả Workcell</option>
              ${WORKCELL_OPTIONS.map(w => `<option value="${w}" ${PmState.wcFilter === w ? 'selected' : ''}>${w}</option>`).join('')}
            </select>
            <select onchange="window.setMatPmFilter('stageFilter', this.value)" style="min-height: 36px; background: rgba(15,23,42,0.95); border: 1px solid rgba(100,116,139,0.5); border-radius: 8px; padding: 0.25rem 0.55rem; color: #f8fafc; font-size: 0.78rem; font-weight: 700;">
              <option value="ALL">Tất cả Công đoạn</option>
              ${STAGE_OPTIONS.map(s => `<option value="${s}" ${PmState.stageFilter === s ? 'selected' : ''}>${s}</option>`).join('')}
            </select>
            <input type="text" value="${escapeHtml(PmState.searchQuery)}" oninput="window.setMatPmFilter('searchQuery', this.value)" placeholder="🔍 Tìm Mã 1C, tên NVL, vị trí, Feeder..." style="flex: 1 1 200px; min-height: 36px; background: rgba(15,23,42,0.95); border: 1px solid rgba(100,116,139,0.5); border-radius: 8px; padding: 0.3rem 0.7rem; color: #f8fafc; font-size: 0.78rem;" />
          </div>

          <!-- BẢNG DANH SÁCH ĐÓNG BĂNG TIÊU ĐỀ -->
          <div style="max-height: 58vh; overflow: auto; -webkit-overflow-scrolling: touch; border: 1px solid rgba(51,65,85,0.85); border-radius: 10px;">
            <table id="matPmTable" style="width: 100%; border-collapse: separate; border-spacing: 0; font-size: 0.78rem;">
              <thead>
                <tr style="background: #1e293b;">
                  <th style="position: sticky; top: 0; z-index: 8; background: #1e293b; padding: 0.54rem 0.45rem; text-align: center; color: #94a3b8; border-bottom: 1.5px solid rgba(56,189,248,0.4); width: 38px;">STT</th>
                  <th style="position: sticky; top: 0; z-index: 8; background: #1e293b; padding: 0.54rem 0.45rem; text-align: center; color: #94a3b8; border-bottom: 1.5px solid rgba(56,189,248,0.4); width: 64px;">Ảnh phiếu</th>
                  <th style="position: sticky; top: 0; z-index: 8; background: #1e293b; padding: 0.54rem 0.55rem; text-align: left; color: #38bdf8; border-bottom: 1.5px solid rgba(56,189,248,0.4); width: 112px;">Mã 1C Code</th>
                  <th style="position: sticky; top: 0; z-index: 8; background: #1e293b; padding: 0.54rem 0.6rem; text-align: left; color: #f8fafc; border-bottom: 1.5px solid rgba(56,189,248,0.4); min-width: 210px;">Tên NVL / Cảnh Báo Phiếu &amp; BOM</th>
                  <th style="position: sticky; top: 0; z-index: 8; background: #1e293b; padding: 0.54rem 0.55rem; text-align: left; color: #38bdf8; border-bottom: 1.5px solid rgba(56,189,248,0.4); min-width: 175px;">Model Sử Dụng</th>
                  <th style="position: sticky; top: 0; z-index: 8; background: #1e293b; padding: 0.54rem 0.55rem; text-align: left; color: #34d399; border-bottom: 1.5px solid rgba(56,189,248,0.4); min-width: 150px;">Check KH (Data_Mass)</th>
                  <th style="position: sticky; top: 0; z-index: 8; background: #1e293b; padding: 0.54rem 0.55rem; text-align: right; color: #34d399; border-bottom: 1.5px solid rgba(56,189,248,0.4); width: 88px;">SL Lẻ</th>
                  <th style="position: sticky; top: 0; z-index: 8; background: #1e293b; padding: 0.54rem 0.5rem; text-align: center; color: #fbbf24; border-bottom: 1.5px solid rgba(56,189,248,0.4); width: 105px;">Loại / Đóng gói</th>
                  <th style="position: sticky; top: 0; z-index: 8; background: #1e293b; padding: 0.54rem 0.55rem; text-align: left; color: #c084fc; border-bottom: 1.5px solid rgba(56,189,248,0.4); min-width: 130px;">Khu Vực / Vị Trí</th>
                  <th style="position: sticky; top: 0; z-index: 8; background: #1e293b; padding: 0.54rem 0.55rem; text-align: center; color: #fde68a; border-bottom: 1.5px solid rgba(56,189,248,0.4); min-width: 128px;">Tình Trạng</th>
                  <th style="position: sticky; top: 0; z-index: 8; background: #1e293b; padding: 0.54rem 0.55rem; text-align: center; color: #c084fc; border-bottom: 1.5px solid rgba(56,189,248,0.4); min-width: 140px;">GLD Kiểm Tra Hàng Ngày</th>
                  <th style="position: sticky; top: 0; z-index: 8; background: #1e293b; padding: 0.54rem 0.55rem; text-align: center; color: #f59e0b; border-bottom: 1.5px solid rgba(56,189,248,0.4); min-width: 150px;">Xác Nhận Thực Tế (Support/Admin)</th>
                  <th style="position: sticky; top: 0; z-index: 8; background: #1e293b; padding: 0.54rem 0.55rem; text-align: left; color: #94a3b8; border-bottom: 1.5px solid rgba(56,189,248,0.4); min-width: 125px;">Feeder / Thời gian</th>
                  <th style="position: sticky; top: 0; z-index: 8; background: #1e293b; padding: 0.54rem 0.5rem; text-align: center; color: #94a3b8; border-bottom: 1.5px solid rgba(56,189,248,0.4); min-width: 120px;">Thao Tác</th>
                </tr>
              </thead>
              <tbody>
                ${filtered.length === 0 ? `
                  <tr><td colspan="14" style="padding: 1.8rem; text-align: center; color: #94a3b8;">Chưa có thùng / túi / cụm unit NVL lẻ nào khớp bộ lọc. Hãy chụp ảnh phiếu SFPD ở mục <strong>➕ Chụp &amp; Tạo Phiếu NVL Lẻ</strong> rồi ấn <strong>📤 Hoàn Thành Nhập</strong>!</td></tr>
                ` : filtered.map((it, idx) => {
                  const isOpen = (it.status || 'OPEN') === 'OPEN';
                  const checkedToday = it.gldCheckedDate === todayWork;
                  const isEditing = admin && PmState.editingId === it.id;
                  const unitItemsList = (Array.isArray(it.unitItems) && it.unitItems.length > 0) ? it.unitItems : null;
                  const rowCodes = unitItemsList ? unitItemsList.map(u => u.artCode).filter(Boolean) : [it.artCode];
                  const rowBomCheck = evaluateBomStageCheck(rowCodes[0] || it.artCode, it.stage);
                  const rowMissing = Array.isArray(it.missingSlipFields) ? it.missingSlipFields : [];
                  const rowModels = lookupModelsForCodes(rowCodes);
                  const rowPlans = lookupPlanDatesForModels(rowModels);

                  if (isEditing) {
                    return `
                      <tr style="background: rgba(245,158,11,0.14); border-bottom: 1px solid rgba(245,158,11,0.5);">
                        <td style="padding: 0.45rem; text-align: center; color: #fbbf24;">✏️</td>
                        <td style="padding: 0.35rem; text-align: center;">${it.thumbDataUrl ? `<img src="${it.thumbDataUrl}" style="width:48px;height:36px;object-fit:cover;border-radius:5px;"/>` : '—'}</td>
                        <td style="padding: 0.35rem;"><input type="text" value="${escapeHtml(PmState.editArt)}" oninput="window.setMatPmField('editArt', this.value)" style="width:96px;background:#0f172a;border:1px solid #fbbf24;color:#38bdf8;border-radius:5px;padding:0.25rem;font-family:monospace;font-size:0.76rem;"/></td>
                        <td colspan="3" style="padding: 0.35rem;"><input type="text" value="${escapeHtml(PmState.editNomen)}" oninput="window.setMatPmField('editNomen', this.value)" style="width:100%;background:#0f172a;border:1px solid #fbbf24;color:#f8fafc;border-radius:5px;padding:0.25rem;font-size:0.76rem;"/></td>
                        <td style="padding: 0.35rem;"><input type="number" step="any" value="${escapeHtml(PmState.editQty)}" oninput="window.setMatPmField('editQty', this.value)" style="width:74px;background:#0f172a;border:1px solid #fbbf24;color:#34d399;border-radius:5px;padding:0.25rem;font-family:monospace;font-size:0.76rem;text-align:right;"/></td>
                        <td style="padding: 0.35rem;"><select onchange="window.setMatPmField('editUnitType', this.value)" style="background:#0f172a;border:1px solid #fbbf24;color:#fde68a;border-radius:5px;padding:0.25rem;font-size:0.74rem;">${UNIT_TYPE_OPTIONS.map(u => `<option value="${u}" ${PmState.editUnitType === u ? 'selected' : ''}>${u}</option>`).join('')}</select></td>
                        <td style="padding: 0.35rem;"><input type="text" value="${escapeHtml(PmState.editLocation)}" oninput="window.setMatPmField('editLocation', this.value)" placeholder="Vị trí..." style="width:110px;background:#0f172a;border:1px solid #fbbf24;color:#f8fafc;border-radius:5px;padding:0.25rem;font-size:0.74rem;"/></td>
                        <td colspan="4" style="padding: 0.35rem;"><input type="text" value="${escapeHtml(PmState.editNote)}" oninput="window.setMatPmField('editNote', this.value)" placeholder="Ghi chú..." style="width:100%;background:#0f172a;border:1px solid #fbbf24;color:#cbd5e1;border-radius:5px;padding:0.25rem;font-size:0.74rem;"/></td>
                        <td style="padding: 0.35rem; text-align: center; white-space: nowrap;">
                          <button type="button" onclick="window.saveMatPmEdit('${escapeHtml(it.id)}')" style="background:#059669;color:#fff;border:none;border-radius:5px;padding:0.28rem 0.55rem;font-size:0.74rem;cursor:pointer;margin-right:0.2rem;">💾 Lưu</button>
                          <button type="button" onclick="window.cancelMatPmEdit()" style="background:rgba(100,116,139,0.5);color:#fff;border:none;border-radius:5px;padding:0.28rem 0.5rem;font-size:0.74rem;cursor:pointer;">✕</button>
                        </td>
                      </tr>
                    `;
                  }

                  const codeCellHtml = unitItemsList
                    ? unitItemsList.map(u => `<div style="margin-bottom:0.16rem;">${escapeHtml(u.artCode)}</div>`).join('')
                    : escapeHtml(it.artCode || '');

                  const nomenCellHtml = unitItemsList
                    ? unitItemsList.map((u, uiIdx) => `<div style="font-size:0.73rem;margin-bottom:0.16rem;"><strong style="color:#fde047;">LK${uiIdx + 1}:</strong> ${escapeHtml(u.nomenclature || lookupNomenclatureByArt(u.artCode).nomenclature || '—')}</div>`).join('')
                    : `<div>${escapeHtml(it.nomenclature || '')}</div>`;

                  const modelsCellHtml = rowModels.length > 0
                    ? rowModels.slice(0, 3).map(m => `<div style="font-size:0.73rem;color:#e0f2fe;font-weight:700;margin-bottom:0.14rem;">• ${escapeHtml(m.productName)}</div>`).join('')
                      + (rowModels.length > 3 ? `<div style="font-size:0.68rem;color:#94a3b8;">+${rowModels.length - 3} model khác</div>` : '')
                    : '<span style="color:#64748b;font-size:0.72rem;">—</span>';

                  const checkKhHtml = rowPlans.length > 0
                    ? rowPlans.map(p => `<div style="display:inline-block;margin:0.1rem 0.2rem 0.1rem 0;padding:0.14rem 0.45rem;border-radius:6px;font-size:0.71rem;font-weight:800;font-family:monospace;${p.isUpcoming ? 'background:rgba(16,185,129,0.18);color:#34d399;border:1px solid rgba(16,185,129,0.45);' : 'background:rgba(148,163,184,0.16);color:#cbd5e1;border:1px solid rgba(148,163,184,0.35);'}">📅 ${escapeHtml(p.label)} (${formatNumber(p.qty)})</div>`).join('')
                    : '<span style="color:#64748b;font-size:0.72rem;">⚪ Chưa có KH</span>';

                  return `
                    <tr style="border-bottom: 1px solid rgba(51,65,85,0.45); background: ${idx % 2 === 0 ? 'rgba(15,23,42,0.52)' : 'rgba(30,41,59,0.3)'};">
                      <td style="padding: 0.48rem 0.45rem; text-align: center; color: #94a3b8; font-weight: 700;">${idx + 1}</td>
                      <td style="padding: 0.32rem 0.45rem; text-align: center;">
                        ${it.thumbDataUrl ? `<img src="${it.thumbDataUrl}" onclick="window.openMatPmPhotoPreview('${escapeHtml(it.id)}')" title="Bấm xem ảnh lớn" style="width: 52px; height: 38px; object-fit: cover; border-radius: 5px; border: 1px solid rgba(245,158,11,0.5); cursor: pointer;" />` : '<span style="color:#64748b;">—</span>'}
                      </td>
                      <td style="padding: 0.48rem 0.55rem; font-family: monospace; font-weight: 900; color: #38bdf8; font-size: 0.8rem;">${codeCellHtml}</td>
                      <td style="padding: 0.48rem 0.6rem; color: #f8fafc; font-weight: 600;">
                        ${nomenCellHtml}
                        ${rowBomCheck.status === 'MISMATCH' ? `<div style="margin-top:0.18rem;"><span style="display:inline-block;padding:0.1rem 0.42rem;border-radius:5px;font-size:0.68rem;font-weight:800;background:rgba(239,68,68,0.22);color:#fca5a5;border:1px solid #ef4444;">⚠️ Sai CĐ BOM (BOM: ${escapeHtml(rowBomCheck.bomStages.join(', ') || 'Khác')})</span></div>` : ''}
                        ${rowMissing.length > 0 ? `<div style="margin-top:0.16rem;"><span style="display:inline-block;padding:0.1rem 0.42rem;border-radius:5px;font-size:0.68rem;font-weight:800;background:rgba(245,158,11,0.18);color:#fde68a;border:1px solid rgba(245,158,11,0.5);">⚠️ Phiếu thiếu: ${escapeHtml(rowMissing.join(', '))}</span></div>` : ''}
                        ${it.note ? `<div style="font-size: 0.7rem; color: #94a3b8; font-style: italic; margin-top: 0.12rem;">📝 ${escapeHtml(it.note)}</div>` : ''}
                      </td>
                      <td style="padding: 0.48rem 0.55rem;">${modelsCellHtml}</td>
                      <td style="padding: 0.48rem 0.55rem;">${checkKhHtml}</td>
                      <td style="padding: 0.48rem 0.55rem; text-align: right; font-family: monospace; font-weight: 900; color: ${isOpen ? '#34d399' : '#94a3b8'}; font-size: 0.9rem;">${formatNumber(getDisplayQty(it))}</td>
                      <td style="padding: 0.48rem 0.5rem; text-align: center;">
                        <span style="display: inline-block; padding: 0.14rem 0.48rem; border-radius: 999px; font-size: 0.71rem; font-weight: 800; background: ${it.unitType === 'Cụm unit' ? 'rgba(250,204,21,0.2)' : 'rgba(245,158,11,0.16)'}; color: #fde68a; border: 1px solid rgba(245,158,11,0.45);">
                          ${it.unitType === 'Cụm unit' ? '🧩' : '📦'} ${escapeHtml(it.unitType || 'Thùng lẻ')}
                        </span>
                      </td>
                      <td style="padding: 0.48rem 0.55rem; font-size: 0.74rem;">
                        <strong style="color:#38bdf8;">${escapeHtml(it.workcell || 'WCB')}</strong> • <span style="color:#c084fc;font-weight:700;">${escapeHtml(it.stage || 'ASSEMBLY')}</span>
                        ${it.location ? `<div style="color:#fde68a; font-size:0.71rem; margin-top:0.1rem;">📍 ${escapeHtml(it.location)}</div>` : ''}
                      </td>
                      <td style="padding: 0.48rem 0.55rem; text-align: center;">
                        ${isOpen ? `
                          <span style="display: inline-block; padding: 0.16rem 0.55rem; border-radius: 999px; font-size: 0.72rem; font-weight: 900; background: rgba(245,158,11,0.2); color: #fbbf24; border: 1px solid rgba(245,158,11,0.5);">
                            🟠 Còn tồn lẻ
                          </span>
                        ` : `
                          <span style="display: inline-block; padding: 0.16rem 0.55rem; border-radius: 999px; font-size: 0.72rem; font-weight: 900; background: rgba(16,185,129,0.2); color: #34d399; border: 1px solid rgba(16,185,129,0.5);">
                            ✅ Đã hết
                          </span>
                          ${it.usedBy ? `<div style="font-size:0.67rem;color:#94a3b8;margin-top:0.12rem;">${escapeHtml(it.usedBy)}</div>` : ''}
                          ${it.usedAt ? `<div style="font-size:0.64rem;color:#64748b;font-family:monospace;">${escapeHtml(it.usedAt)}</div>` : ''}
                        `}
                      </td>
                      <td style="padding: 0.48rem 0.55rem; text-align: center;">
                        ${!isOpen ? `
                          <span style="font-size: 0.71rem; color: #64748b;">Đã đóng (Hết)</span>
                        ` : (checkedToday ? `
                          <span style="display: inline-block; padding: 0.14rem 0.5rem; border-radius: 999px; font-size: 0.71rem; font-weight: 800; background: rgba(16,185,129,0.18); color: #34d399; border: 1px solid rgba(16,185,129,0.45);">
                            ✔️ Đã KT hôm nay
                          </span>
                          <div style="font-size: 0.66rem; color: #94a3b8; margin-top: 0.12rem;">${escapeHtml(it.gldCheckedBy || '')}</div>
                          <div style="font-size: 0.63rem; color: #64748b; font-family: monospace;">${escapeHtml(it.gldCheckedAt || '')}</div>
                        ` : (() => {
                          const pmAssignedGld = it.assignedGldName || (window.ApprovalScopeHelper && window.ApprovalScopeHelper.resolveGldForScope([it.location, it.feederName].filter(Boolean).join(' '))?.fullName) || '';
                          return `
                          <div style="margin-bottom: 0.2rem;">
                            <span style="display: inline-block; padding: 0.12rem 0.46rem; border-radius: 999px; font-size: 0.7rem; font-weight: 800; background: rgba(168,85,247,0.18); color: #d8b4fe; border: 1px solid rgba(168,85,247,0.45);">
                              ⏳ Chờ GLD KT
                            </span>
                            ${pmAssignedGld ? `<div style="font-size: 0.68rem; color: #fbbf24; font-weight: 700; margin-top: 0.12rem;">⭐ ${escapeHtml(pmAssignedGld)}</div>` : ''}
                          </div>
                          ${isGld ? `
                            <button type="button" onclick="window.gldCheckMatPartialBox('${escapeHtml(it.id)}')" style="padding: 0.2rem 0.55rem; border-radius: 6px; font-size: 0.71rem; font-weight: 800; cursor: pointer; background: rgba(124,58,237,0.3); color: #e9d5ff; border: 1px solid #c084fc;">
                              ⭐ Đã KT
                            </button>
                          ` : ''}
                        `; })())}
                      </td>
                      <td style="padding: 0.48rem 0.55rem; text-align: center;">
                        ${it.actualConfirmed ? `
                          <span style="display: inline-block; padding: 0.15rem 0.52rem; border-radius: 999px; font-size: 0.71rem; font-weight: 900; background: rgba(16,185,129,0.22); color: #34d399; border: 1px solid rgba(16,185,129,0.5);">
                            🏆 Đã XN Thực Tế
                          </span>
                          <div style="font-size: 0.66rem; color: #fde68a; font-weight: 700; margin-top: 0.12rem;">${escapeHtml(it.actualConfirmedBy || '')}</div>
                          <div style="font-size: 0.63rem; color: #64748b; font-family: monospace;">${escapeHtml(it.actualConfirmedAt || '')}</div>
                        ` : `
                          <div style="margin-bottom: 0.2rem;">
                            <span style="display: inline-block; padding: 0.12rem 0.46rem; border-radius: 999px; font-size: 0.7rem; font-weight: 800; background: rgba(245,158,11,0.16); color: #fbbf24; border: 1px solid rgba(245,158,11,0.45);">
                              ⏳ Chờ Support/Admin
                            </span>
                          </div>
                          ${admin ? `
                            <button type="button" onclick="window.actualConfirmMatPartialBox('${escapeHtml(it.id)}')" style="padding: 0.22rem 0.55rem; border-radius: 6px; font-size: 0.71rem; font-weight: 900; cursor: pointer; background: linear-gradient(135deg, #d97706, #f59e0b); color: #fff; border: 1px solid #fcd34d;">
                              🏆 Xác Nhận Thực Tế
                            </button>
                          ` : ''}
                        `}
                      </td>
                      <td style="padding: 0.48rem 0.55rem; font-size: 0.73rem;">
                        <div style="color:#f8fafc; font-weight:700;">${escapeHtml(it.feederName || '—')}</div>
                        <div style="color:#94a3b8; font-size:0.67rem; font-family:monospace;">${escapeHtml(it.createdAt || '')}</div>
                      </td>
                      <td style="padding: 0.48rem 0.5rem; text-align: center; white-space: nowrap;">
                        ${isOpen ? `
                          <button type="button" onclick="window.markMatPartialBoxUsed('${escapeHtml(it.id)}')" title="Đánh dấu thùng/túi lẻ đã sử dụng hết" style="padding: 0.28rem 0.6rem; border-radius: 6px; font-size: 0.73rem; font-weight: 900; cursor: pointer; background: linear-gradient(135deg, #059669, #10b981); color: #fff; border: 1px solid #34d399; margin-right: 0.2rem;">
                            ✅ Đã Hết
                          </button>
                        ` : (isGld ? `
                          <button type="button" onclick="window.reopenMatPartialBox('${escapeHtml(it.id)}')" title="Mở lại trạng thái Còn tồn lẻ" style="padding: 0.24rem 0.5rem; border-radius: 6px; font-size: 0.71rem; font-weight: 800; cursor: pointer; background: rgba(245,158,11,0.16); color: #fbbf24; border: 1px solid rgba(245,158,11,0.45); margin-right: 0.2rem;">
                            ↩️ Mở lại
                          </button>
                        ` : '')}
                        ${admin ? `
                          <button type="button" onclick="window.startMatPmEdit('${escapeHtml(it.id)}')" title="Admin sửa dòng" style="padding: 0.24rem 0.42rem; border-radius: 6px; font-size: 0.71rem; cursor: pointer; background: rgba(245,158,11,0.16); color: #fbbf24; border: 1px solid rgba(245,158,11,0.45); margin-right: 0.18rem;">✏️</button>
                          <button type="button" onclick="window.deleteMatPartialBox('${escapeHtml(it.id)}')" title="Admin xóa dòng" style="padding: 0.24rem 0.42rem; border-radius: 6px; font-size: 0.71rem; cursor: pointer; background: rgba(239,68,68,0.16); color: #f87171; border: 1px solid rgba(239,68,68,0.45);">🗑️</button>
                        ` : ''}
                      </td>
                    </tr>
                  `;
                }).join('')}
              </tbody>
            </table>
          </div>
        </div>
        ` : ''}

        ${PmState.previewImgUrl ? `
          <div onclick="window.closeMatPmPhotoPreview()" style="position: fixed; inset: 0; background: rgba(0,0,0,0.85); z-index: 1000010; display: flex; align-items: center; justify-content: center; padding: 1rem;">
            <div onclick="event.stopPropagation()" style="background: #0f172a; border: 1.5px solid #38bdf8; border-radius: 12px; padding: 0.9rem; max-width: min(94vw, 680px); text-align: center;">
              <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:0.55rem;">
                <span style="font-weight:800; color:#38bdf8; font-size:0.86rem;">🖼️ ${escapeHtml(PmState.previewImgTitle || 'Ảnh phiếu NVL lẻ')}</span>
                <button type="button" onclick="window.closeMatPmPhotoPreview()" style="background:none;border:none;color:#f8fafc;font-size:1.2rem;cursor:pointer;">✕</button>
              </div>
              <img src="${PmState.previewImgUrl}" style="max-width:100%; max-height:72vh; border-radius:8px; border:1px solid rgba(148,163,184,0.4);" />
            </div>
          </div>
        ` : ''}
      </div>
    `;
  }

  /* ========================================================================
   * PUBLIC HANDLERS
   * ======================================================================== */
  window.renderMaterialPartialBoxesSection = renderMaterialPartialBoxesSection;
  window.stopMatPmCamera = stopPmCamera;

  window.setMatPmViewTab = function (tab) {
    stopPmCamera();
    PmState.viewTab = tab || 'overview';
    rerender();
  };

  window.jumpMatPmToListWithShift = function (key) {
    PmState.dateShiftFilter = key || '';
    PmState.statusFilter = 'ALL';
    PmState.viewTab = 'list';
    rerender();
  };

  window.setMatPmField = function (field, val) {
    PmState[field] = val;
    if (field === 'draftQuantity' && PmState.draftUnitType === 'Cụm unit' && Array.isArray(PmState.draftUnitItems) && PmState.draftUnitItems.length > 0) {
      PmState.draftUnitItems.forEach((u, i) => {
        if (u) u.quantity = val || '';
        const qEl = document.getElementById(`matPmCumQty_${i}`);
        if (qEl && document.activeElement !== qEl) qEl.value = val || '';
      });
    }
  };

  window.setMatPmFilter = function (field, val) {
    PmState[field] = val;
    rerender();
  };

  window.handleMatPmArtInput = function (val) {
    PmState.draftArtCode = val || '';
    const info = lookupNomenclatureByArt(val);
    PmState.draftNomenclature = info.nomenclature || '';
    rerender();
    const el = document.getElementById('matPmDraftArtInput');
    if (el) {
      el.focus();
      try { el.setSelectionRange(el.value.length, el.value.length); } catch (e) {}
    }
  };

  window.handleMatPmStageChange = function (val) {
    PmState.draftStage = val || 'ASSEMBLY';
    rerender();
  };

  window.handleMatPmUnitTypeChange = function (val) {
    PmState.draftUnitType = val || 'Thùng lẻ';
    if (PmState.draftUnitType === 'Cụm unit') {
      if (!Array.isArray(PmState.draftUnitItems) || PmState.draftUnitItems.length === 0) {
        PmState.draftUnitItems = [
          {
            artCode: PmState.draftArtCode || '',
            nomenclature: PmState.draftNomenclature || '',
            quantity: PmState.draftQuantity || ''
          }
        ];
      }
    }
    rerender();
  };

  window.addMatPmUnitItemRow = function () {
    if (!Array.isArray(PmState.draftUnitItems) || PmState.draftUnitItems.length === 0) {
      PmState.draftUnitItems = [
        {
          artCode: PmState.draftArtCode || '',
          nomenclature: PmState.draftNomenclature || '',
          quantity: PmState.draftQuantity || ''
        }
      ];
    }
    const defaultQty = (PmState.draftUnitItems[0] && PmState.draftUnitItems[0].quantity) || PmState.draftQuantity || '';
    PmState.draftUnitItems.push({ artCode: '', nomenclature: '', quantity: defaultQty });
    rerender();
    const newIdx = PmState.draftUnitItems.length - 1;
    const el = document.getElementById(`matPmCumArt_${newIdx}`);
    if (el) el.focus();
  };

  window.removeMatPmUnitItemRow = function (idx) {
    if (!Array.isArray(PmState.draftUnitItems) || PmState.draftUnitItems.length <= 1) return;
    PmState.draftUnitItems.splice(idx, 1);
    const first = PmState.draftUnitItems[0];
    if (first) {
      PmState.draftArtCode = first.artCode || '';
      PmState.draftNomenclature = first.nomenclature || '';
      PmState.draftQuantity = first.quantity || '';
    }
    rerender();
  };

  window.updateMatPmUnitItemField = function (idx, field, val) {
    if (!Array.isArray(PmState.draftUnitItems) || PmState.draftUnitItems.length === 0) {
      PmState.draftUnitItems = [
        {
          artCode: PmState.draftArtCode || '',
          nomenclature: PmState.draftNomenclature || '',
          quantity: PmState.draftQuantity || ''
        }
      ];
    }
    if (!PmState.draftUnitItems[idx]) return;
    PmState.draftUnitItems[idx][field] = val || '';
    if (field === 'artCode') {
      const info = lookupNomenclatureByArt(val);
      PmState.draftUnitItems[idx].nomenclature = info.nomenclature || '';
      if (idx === 0) {
        PmState.draftArtCode = val || '';
        PmState.draftNomenclature = info.nomenclature || '';
      }
      rerender();
      const el = document.getElementById(`matPmCumArt_${idx}`);
      if (el) {
        el.focus();
        try { el.setSelectionRange(el.value.length, el.value.length); } catch (e) {}
      }
    } else if (field === 'quantity') {
      // Mặc định số lượng các linh kiện trong Cụm unit là như nhau
      PmState.draftQuantity = val || '';
      const mainQ = document.getElementById('matPmDraftQtyInput');
      if (mainQ && document.activeElement !== mainQ) mainQ.value = val || '';
      PmState.draftUnitItems.forEach((u, i) => {
        if (u) u.quantity = val || '';
        const qEl = document.getElementById(`matPmCumQty_${i}`);
        if (qEl && i !== idx) qEl.value = val || '';
      });
    }
  };

  window.handleMatPmSlipFile = function (inputEl) {
    if (!inputEl || !inputEl.files || !inputEl.files[0]) return;
    const f = inputEl.files[0];
    inputEl.value = '';
    analyzePartialSlipImage(f);
  };

  window.toggleMatPmCamera = async function () {
    if (PmState.isCamOpen) {
      stopPmCamera();
      rerender();
      return;
    }
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      const fb = document.getElementById('matPmNativeCamInput');
      if (fb) fb.click();
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: PmState.camFacingMode || 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } },
        audio: false
      });
      PmState.camStream = stream;
      PmState.isCamOpen = true;
      rerender();
      setTimeout(() => {
        const v = document.getElementById('matPmCamVideo');
        if (v && PmState.camStream) {
          v.srcObject = PmState.camStream;
          v.play().catch(() => {});
          try { v.scrollIntoView({ behavior: 'smooth', block: 'center' }); } catch (e) {}
        }
      }, 80);
    } catch (e) {
      const fb = document.getElementById('matPmNativeCamInput');
      if (fb) fb.click();
    }
  };

  window.switchMatPmCamFacing = async function () {
    PmState.camFacingMode = PmState.camFacingMode === 'environment' ? 'user' : 'environment';
    stopPmCamera();
    await window.toggleMatPmCamera();
  };

  window.captureMatPmCamFrame = function () {
    const v = document.getElementById('matPmCamVideo');
    if (!v || !v.videoWidth) return;
    const c = document.createElement('canvas');
    c.width = v.videoWidth;
    c.height = v.videoHeight;
    c.getContext('2d').drawImage(v, 0, 0, c.width, c.height);
    const dataUrl = c.toDataURL('image/jpeg', 0.9);
    stopPmCamera();
    analyzePartialSlipImage(dataUrl);
  };

  window.clearMatPmDraft = function () {
    PmState.activeDraftId = '';
    PmState.draftThumbUrl = '';
    PmState.draftPhotoTaken = false;
    PmState.draftArtCode = '';
    PmState.draftNomenclature = '';
    PmState.draftQuantity = '';
    PmState.draftUnitItems = [];
    PmState.draftClassification = '';
    PmState.draftSlipStatus = '';
    PmState.draftFeederSigned = '';
    PmState.draftLeaderSigned = '';
    PmState.draftMissingSlipFields = [];
    PmState.draftLocation = '';
    PmState.draftNote = '';
    PmState.draftScanSource = '';
    rerender();
  };

  window.saveMatPmDraft = function () {
    const hasCumUnit = PmState.draftUnitType === 'Cụm unit' && Array.isArray(PmState.draftUnitItems) && PmState.draftUnitItems.some(u => u && (u.artCode || u.quantity));
    if (!PmState.draftArtCode && !PmState.draftThumbUrl && !PmState.draftQuantity && !hasCumUnit) {
      if (window.showToast) window.showToast('warning', '⚠️ Chưa có dữ liệu phiếu để lưu tạm.');
      return;
    }
    const nowStr = nowDateTimeStr();
    const id = PmState.activeDraftId || `pmd_${Date.now()}`;
    const snap = {
      id,
      savedAt: nowStr,
      draftThumbUrl: PmState.draftThumbUrl,
      draftPhotoTaken: PmState.draftPhotoTaken,
      draftArtCode: PmState.draftArtCode,
      draftNomenclature: PmState.draftNomenclature,
      draftQuantity: PmState.draftQuantity,
      draftUnitItems: Array.isArray(PmState.draftUnitItems) ? PmState.draftUnitItems.map(u => ({ ...u })) : [],
      draftClassification: PmState.draftClassification,
      draftSlipStatus: PmState.draftSlipStatus,
      draftFeederSigned: PmState.draftFeederSigned,
      draftLeaderSigned: PmState.draftLeaderSigned,
      draftMissingSlipFields: PmState.draftMissingSlipFields,
      draftUnitType: PmState.draftUnitType,
      draftWorkcell: PmState.draftWorkcell,
      draftStage: PmState.draftStage,
      draftLocation: PmState.draftLocation,
      draftFeeder: PmState.draftFeeder,
      draftNote: PmState.draftNote,
      draftScanSource: PmState.draftScanSource
    };
    const idx = PmState.savedDrafts.findIndex(d => d && d.id === id);
    if (idx >= 0) PmState.savedDrafts[idx] = snap;
    else PmState.savedDrafts.unshift(snap);
    saveLocalCache();
    window.clearMatPmDraft();
    if (window.showToast) window.showToast('success', '💾 Đã lưu tạm phiếu NVL lẻ! Chưa ghi nhận chính thức cho tới khi ấn "📤 Hoàn Thành Nhập".');
  };

  window.resumeMatPmDraft = function (draftId) {
    const d = PmState.savedDrafts.find(x => x && x.id === draftId);
    if (!d) return;
    PmState.activeDraftId = d.id;
    PmState.draftThumbUrl = d.draftThumbUrl || '';
    PmState.draftPhotoTaken = Boolean(d.draftPhotoTaken);
    PmState.draftArtCode = d.draftArtCode || '';
    PmState.draftNomenclature = d.draftNomenclature || '';
    PmState.draftQuantity = d.draftQuantity || '';
    PmState.draftUnitItems = Array.isArray(d.draftUnitItems) ? d.draftUnitItems.map(u => ({ ...u })) : [];
    PmState.draftClassification = d.draftClassification || '';
    PmState.draftSlipStatus = d.draftSlipStatus || '';
    PmState.draftFeederSigned = d.draftFeederSigned || '';
    PmState.draftLeaderSigned = d.draftLeaderSigned || '';
    PmState.draftMissingSlipFields = Array.isArray(d.draftMissingSlipFields) ? d.draftMissingSlipFields : [];
    PmState.draftUnitType = d.draftUnitType || 'Thùng lẻ';
    PmState.draftWorkcell = d.draftWorkcell || 'WCB';
    PmState.draftStage = d.draftStage || 'ASSEMBLY';
    PmState.draftLocation = d.draftLocation || '';
    PmState.draftFeeder = d.draftFeeder || getCurrentUserLabel();
    PmState.draftNote = d.draftNote || '';
    PmState.draftScanSource = d.draftScanSource || '';
    rerender();
  };

  window.deleteMatPmSavedDraft = function (draftId) {
    if (typeof window.confirm === 'function' && !window.confirm('Xác nhận HỦY phiếu NVL lẻ đang lưu tạm này?')) return;
    PmState.savedDrafts = PmState.savedDrafts.filter(x => x && x.id !== draftId);
    if (PmState.activeDraftId === draftId) PmState.activeDraftId = '';
    saveLocalCache();
    rerender();
  };

  window.cancelMatPmDraft = function () {
    const hasCumUnit = PmState.draftUnitType === 'Cụm unit' && Array.isArray(PmState.draftUnitItems) && PmState.draftUnitItems.some(u => u && (u.artCode || u.quantity));
    if (PmState.draftArtCode || PmState.draftThumbUrl || PmState.draftQuantity || hasCumUnit) {
      if (typeof window.confirm === 'function' && !window.confirm('Xác nhận HỦY phiếu đang nhập này? Dữ liệu chưa lưu sẽ bị xóa bỏ.')) return;
    }
    if (PmState.activeDraftId) {
      PmState.savedDrafts = PmState.savedDrafts.filter(x => x && x.id !== PmState.activeDraftId);
      saveLocalCache();
    }
    window.clearMatPmDraft();
    if (window.showToast) window.showToast('info', '❌ Đã hủy phiếu NVL lẻ đang nhập.');
  };

  window.scrollToMatPmListForAdminEdit = function () {
    PmState.viewTab = 'list';
    rerender();
    if (window.showToast) window.showToast('info', '✏️ Admin bấm nút ✏️ ở cột Thao Tác trên từng dòng để sửa phiếu NVL lẻ.');
  };

  window.addMatPartialBox = async function () {
    const isCumUnit = PmState.draftUnitType === 'Cụm unit';
    const rawUnitRows = isCumUnit && Array.isArray(PmState.draftUnitItems) && PmState.draftUnitItems.length > 0
      ? PmState.draftUnitItems
      : null;

    let art9 = '';
    let nom = '';
    let qtyNum = 0;
    let normalizedUnitItems = [];
    let bomStageStatus = 'OK';
    const warnings = [];

    if (rawUnitRows) {
      const cleaned = [];
      const fallbackUnitQty = parseFloat(String(PmState.draftQuantity || (rawUnitRows[0] && rawUnitRows[0].quantity) || '').replace(',', '.'));
      for (let i = 0; i < rawUnitRows.length; i++) {
        const r = rawUnitRows[i] || {};
        const cRaw = String(r.artCode || '').trim();
        let qVal = parseFloat(String(r.quantity || '').replace(',', '.'));
        if ((!Number.isFinite(qVal) || qVal <= 0) && Number.isFinite(fallbackUnitQty) && fallbackUnitQty > 0 && cRaw) {
          qVal = fallbackUnitQty;
        }
        if (!cRaw && (!Number.isFinite(qVal) || qVal <= 0)) continue;
        if (!cRaw) {
          if (window.showToast) window.showToast('error', `⚠️ Linh kiện ${i + 1} trong Cụm unit đang thiếu Mã 1C Code!`);
          return;
        }
        if (!Number.isFinite(qVal) || qVal <= 0) {
          if (window.showToast) window.showToast('warning', `⚠️ Linh kiện ${i + 1} (${cRaw}) chưa có Số lượng lẻ hợp lệ (> 0)!`);
          return;
        }
        const c9 = padCode9(cRaw);
        const mi = lookupNomenclatureByArt(c9);
        const bc = evaluateBomStageCheck(c9, PmState.draftStage);
        if (bc.status === 'MISMATCH') {
          bomStageStatus = 'MISMATCH';
          warnings.push(`LK${i + 1} (${c9}): ${bc.message}`);
        }
        cleaned.push({
          artCode: c9,
          normCode: normalize1C(c9),
          nomenclature: (r.nomenclature || '').trim() || mi.nomenclature || '(Chưa có tên 1C)',
          quantity: qVal
        });
      }
      if (cleaned.length === 0) {
        if (window.showToast) window.showToast('error', '⚠️ Vui lòng nhập ít nhất 1 Mã 1C Code và Số lượng lẻ trong Cụm unit!');
        return;
      }
      // Mặc định số lượng các loại NVL tạo thành Cụm unit là như nhau (số lượng của 1 bộ Cụm unit)
      const uniformUnitQty = cleaned[0].quantity;
      cleaned.forEach(u => { u.quantity = uniformUnitQty; });
      normalizedUnitItems = cleaned;
      art9 = cleaned[0].artCode;
      nom = cleaned.length === 1 ? cleaned[0].nomenclature : `Cụm unit (${cleaned.length} mã 1C)`;
      qtyNum = uniformUnitQty;
    } else {
      const artRaw = (PmState.draftArtCode || '').trim();
      qtyNum = parseFloat(String(PmState.draftQuantity || '').replace(',', '.'));
      if (!artRaw) {
        if (window.showToast) window.showToast('error', '⚠️ CẢNH BÁO: Chưa có Mã 1C Code — yêu cầu kiểm tra lại phiếu trước khi hoàn thành nhập!');
        return;
      }
      if (!Number.isFinite(qtyNum) || qtyNum <= 0) {
        if (window.showToast) window.showToast('warning', '⚠️ Vui lòng nhập Số lượng lẻ hợp lệ (> 0)!');
        return;
      }
      art9 = padCode9(artRaw);
      const masterInfo = lookupNomenclatureByArt(art9);
      const bomCheck = evaluateBomStageCheck(art9, PmState.draftStage);
      bomStageStatus = bomCheck.status;
      if (bomCheck.status === 'MISMATCH') warnings.push(bomCheck.message);
      nom = (PmState.draftNomenclature || '').trim() || masterInfo.nomenclature || '(Chưa có tên 1C)';
    }

    if (PmState.draftMissingSlipFields && PmState.draftMissingSlipFields.length > 0) {
      warnings.push(`Phiếu SFPD còn thiếu: ${PmState.draftMissingSlipFields.join(', ')}`);
    }
    if (warnings.length > 0 && typeof window.confirm === 'function') {
      const okProceed = window.confirm(`⚠️ CẢNH BÁO TRƯỚC KHI GHI NHẬN:\n- ${warnings.join('\n- ')}\n\nBạn vẫn muốn ghi nhận phiếu NVL lẻ này và gửi GLD kiểm tra?`);
      if (!okProceed) return;
    }

    const nowStr = nowDateTimeStr();

    const locVal = (PmState.draftLocation || '').trim();
    const feederVal = (PmState.draftFeeder || '').trim() || getCurrentUserLabel();
    const resolvedPmGld = PmState.draftAssignedGld
      || (window.ApprovalScopeHelper && window.ApprovalScopeHelper.resolveGldForScope([locVal, feederVal].filter(Boolean).join(' '))?.fullName)
      || '';
    const pmScopeInfo = (window.ApprovalScopeHelper && typeof window.ApprovalScopeHelper.extractScope === 'function')
      ? window.ApprovalScopeHelper.extractScope([locVal, feederVal].filter(Boolean).join(' '))
      : { line: '', kip: '' };

    const newItem = {
      id: `pm_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      artCode: art9,
      normCode: normalize1C(art9),
      nomenclature: nom,
      quantity: qtyNum,
      unitType: PmState.draftUnitType || 'Thùng lẻ',
      unitItems: normalizedUnitItems,
      workcell: PmState.draftWorkcell || 'WCB',
      stage: PmState.draftStage || 'ASSEMBLY',
      location: locVal,
      kip: pmScopeInfo.kip || '',
      assignedGldName: resolvedPmGld,
      status: 'OPEN',
      feederName: feederVal,
      feederUsername: getCurrentUsername(),
      createdAt: nowStr,
      workDate: getTodayWorkDateStr(),
      shiftLabel: (PmState.draftShift || '').trim() || getCurrentShiftLabel(),
      updatedAt: nowStr,
      usedAt: '',
      usedBy: '',
      gldCheckedDate: '',
      gldCheckedBy: '',
      gldCheckedAt: '',
      actualConfirmed: false,
      actualConfirmedBy: '',
      actualConfirmedRole: '',
      actualConfirmedAt: '',
      classification: PmState.draftClassification || '',
      slipStatus: PmState.draftSlipStatus || '',
      feederSigned: PmState.draftFeederSigned || '',
      leaderSigned: PmState.draftLeaderSigned || '',
      missingSlipFields: Array.isArray(PmState.draftMissingSlipFields) ? PmState.draftMissingSlipFields.slice() : [],
      bomStageStatus,
      note: (PmState.draftNote || '').trim(),
      thumbDataUrl: PmState.draftThumbUrl || '',
      scanSource: PmState.draftScanSource || ''
    };

    if (PmState.activeDraftId) {
      PmState.savedDrafts = PmState.savedDrafts.filter(x => x && x.id !== PmState.activeDraftId);
    }
    PmState.items.unshift(newItem);
    await persistPartialAction({ action: 'upsert', item: newItem });
    window.clearMatPmDraft();
    const summaryLbl = normalizedUnitItems.length > 1
      ? `${newItem.unitType} (${normalizedUnitItems.length} mã 1C, tổng SL: ${formatNumber(qtyNum)})`
      : `${newItem.unitType} mã ${art9} (SL: ${formatNumber(qtyNum)})`;
    const gldHint = newItem.assignedGldName ? ` — gửi GLD kiểm tra: ${newItem.assignedGldName}` : ' & gửi vào danh sách GLD kiểm tra';
    if (window.showToast) window.showToast('success', `📤 Đã ghi nhận ${summaryLbl}${gldHint}!`);
  };

  window.handleMatPmLocChange = function (val) {
    PmState.draftLocation = val || '';
    if (window.ApprovalScopeHelper && typeof window.ApprovalScopeHelper.resolveGldForScope === 'function') {
      const g = window.ApprovalScopeHelper.resolveGldForScope([PmState.draftLocation, PmState.draftFeeder].filter(Boolean).join(' '));
      if (g && g.fullName) {
        PmState.draftAssignedGld = g.fullName;
        rerender();
      }
    }
  };

  window.markMatPartialBoxUsed = async function (id) {
    const it = PmState.items.find(x => x && x.id === id);
    if (!it) return;
    if (typeof window.confirm === 'function' && !window.confirm(`Xác nhận ${it.unitType || 'Thùng lẻ'} mã "${it.artCode}" (SL: ${formatNumber(it.quantity)}) ĐÃ SỬ DỤNG HẾT?`)) {
      return;
    }
    const nowStr = nowDateTimeStr();
    const userLbl = getCurrentUserLabel();
    it.status = 'USED';
    it.usedBy = userLbl;
    it.usedAt = nowStr;
    it.updatedAt = nowStr;
    await persistPartialAction({ action: 'mark_used', id, usedBy: userLbl });
    if (window.showToast) window.showToast('success', `✅ Đã chuyển mã ${it.artCode} sang trạng thái ĐÃ HẾT!`);
    rerender();
  };

  window.reopenMatPartialBox = async function (id) {
    if (!canGldDailyCheck()) return;
    const it = PmState.items.find(x => x && x.id === id);
    if (!it) return;
    it.status = 'OPEN';
    it.usedBy = '';
    it.usedAt = '';
    it.updatedAt = nowDateTimeStr();
    await persistPartialAction({ action: 'reopen', id });
    if (window.showToast) window.showToast('info', `↩️ Đã mở lại trạng thái Còn tồn lẻ cho mã ${it.artCode}.`);
    rerender();
  };

  window.gldCheckMatPartialBox = async function (id) {
    if (!canGldDailyCheck()) {
      if (window.showToast) window.showToast('error', '⛔ Chỉ GLD / Support / Admin mới có quyền xác nhận kiểm tra hàng ngày.');
      return;
    }
    const it = PmState.items.find(x => x && x.id === id);
    if (!it) return;
    if (window.ApprovalScopeHelper && typeof window.ApprovalScopeHelper.canApproveFeederRecord === 'function') {
      const check = window.ApprovalScopeHelper.canApproveFeederRecord(it, true);
      if (!check.allowed) {
        if (window.showToast) window.showToast('error', check.reason);
        else alert(check.reason);
        return;
      }
    }
    const todayWork = getTodayWorkDateStr();
    const nowStr = nowDateTimeStr();
    const checker = getCurrentUserLabel();
    it.gldCheckedDate = todayWork;
    it.gldCheckedBy = checker;
    it.gldCheckedAt = nowStr;
    it.updatedAt = nowStr;
    await persistPartialAction({ action: 'gld_check', id, checkedBy: checker, checkDate: todayWork });
    if (window.showToast) window.showToast('success', `⭐ GLD (${checker}) đã xác nhận kiểm tra thùng lẻ mã ${it.artCode} hôm nay!`);
    rerender();
  };

  window.gldBulkCheckMatPartialBoxes = async function () {
    if (!canGldDailyCheck()) {
      if (window.showToast) window.showToast('error', '⛔ Chỉ GLD / Support / Admin mới có quyền xác nhận kiểm tra hàng ngày.');
      return;
    }
    const todayWork = getTodayWorkDateStr();
    const targets = PmState.items.filter(it => it && (it.status || 'OPEN') === 'OPEN' && it.gldCheckedDate !== todayWork);
    if (targets.length === 0) return;
    if (typeof window.confirm === 'function' && !window.confirm(`GLD xác nhận ĐÃ KIỂM TRA toàn bộ ${targets.length} thùng/túi NVL lẻ đang còn tồn cho ngày ${todayWork}?`)) {
      return;
    }
    const nowStr = nowDateTimeStr();
    const checker = getCurrentUserLabel();
    const ids = targets.map(t => t.id);
    targets.forEach(it => {
      it.gldCheckedDate = todayWork;
      it.gldCheckedBy = checker;
      it.gldCheckedAt = nowStr;
      it.updatedAt = nowStr;
    });
    await persistPartialAction({ action: 'gld_check_bulk', ids, checkedBy: checker, checkDate: todayWork });
    if (window.showToast) window.showToast('success', `⭐ GLD (${checker}) đã xác nhận kiểm tra xong ${targets.length} thùng/túi NVL lẻ hôm nay!`);
    rerender();
  };

  window.actualConfirmMatPartialBox = async function (id) {
    if (!isAdminOrSupport()) {
      if (window.showToast) window.showToast('error', '⛔ Chỉ Admin hoặc Support mới có quyền Xác Nhận Thực Tế cuối cùng!');
      return;
    }
    const it = PmState.items.find(x => x && x.id === id);
    if (!it) return;
    const roleLabel = (window.isAdminUser && window.isAdminUser()) ? 'Admin' : 'Support';
    if (typeof window.confirm === 'function' && !window.confirm(`🏆 ${roleLabel} XÁC NHẬN THỰC TẾ cuối cùng cho phiếu "${it.artCode}" (${it.unitType || 'Thùng lẻ'}, SL: ${formatNumber(it.quantity)})?`)) {
      return;
    }
    const nowStr = nowDateTimeStr();
    const confirmer = getCurrentUserLabel();
    it.actualConfirmed = true;
    it.actualConfirmedBy = confirmer;
    it.actualConfirmedRole = roleLabel;
    it.actualConfirmedAt = nowStr;
    it.updatedAt = nowStr;
    await persistPartialAction({ action: 'actual_confirm', id, confirmedBy: confirmer, confirmedRole: roleLabel });
    if (window.showToast) window.showToast('success', `🏆 ${roleLabel} (${confirmer}) đã Xác Nhận Thực Tế phiếu ${it.artCode}!`);
    rerender();
  };

  window.startMatPmEdit = function (id) {
    if (!isAdminOrSupport()) return;
    const it = PmState.items.find(x => x && x.id === id);
    if (!it) return;
    PmState.editingId = id;
    PmState.editArt = it.artCode || '';
    PmState.editNomen = it.nomenclature || '';
    PmState.editQty = String(it.quantity || '');
    PmState.editUnitType = it.unitType || 'Thùng lẻ';
    PmState.editWorkcell = it.workcell || 'WCB';
    PmState.editStage = it.stage || 'ASSEMBLY';
    PmState.editLocation = it.location || '';
    PmState.editNote = it.note || '';
    rerender();
  };

  window.cancelMatPmEdit = function () {
    PmState.editingId = '';
    rerender();
  };

  window.saveMatPmEdit = async function (id) {
    if (!isAdminOrSupport()) return;
    const it = PmState.items.find(x => x && x.id === id);
    if (!it) return;
    it.artCode = padCode9(PmState.editArt || it.artCode);
    it.normCode = normalize1C(it.artCode);
    it.nomenclature = (PmState.editNomen || '').trim() || it.nomenclature;
    const qn = parseFloat(String(PmState.editQty || '').replace(',', '.'));
    if (Number.isFinite(qn) && qn > 0) it.quantity = qn;
    it.unitType = PmState.editUnitType || it.unitType;
    it.location = (PmState.editLocation || '').trim();
    it.note = (PmState.editNote || '').trim();
    it.updatedAt = nowDateTimeStr();
    PmState.editingId = '';
    await persistPartialAction({ action: 'upsert', item: it });
    if (window.showToast) window.showToast('success', '✅ Đã lưu chỉnh sửa thùng NVL lẻ!');
    rerender();
  };

  window.deleteMatPartialBox = async function (id) {
    if (!isAdminOrSupport()) return;
    const it = PmState.items.find(x => x && x.id === id);
    if (!it) return;
    if (typeof window.confirm === 'function' && !window.confirm(`Admin xác nhận XÓA thùng/túi lẻ mã "${it.artCode}"?`)) return;
    PmState.items = PmState.items.filter(x => x && x.id !== id);
    await persistPartialAction({ action: 'delete', id });
    if (window.showToast) window.showToast('info', `🗑️ Đã xóa dòng mã ${it.artCode}.`);
    rerender();
  };

  window.openMatPmPhotoPreview = function (id) {
    const it = PmState.items.find(x => x && x.id === id);
    if (!it || !it.thumbDataUrl) return;
    PmState.previewImgUrl = it.thumbDataUrl;
    PmState.previewImgTitle = `${it.artCode} — ${it.nomenclature} (SL: ${formatNumber(it.quantity)})`;
    rerender();
  };

  window.closeMatPmPhotoPreview = function () {
    PmState.previewImgUrl = '';
    PmState.previewImgTitle = '';
    rerender();
  };

  window.copyMatPmTable = function () {
    const rows = ['STT\tMã 1C\tTên NVL/SFG\tModel Sử Dụng\tCheck KH (Data_Mass)\tSL Lẻ\tLoại\tWorkcell\tCông đoạn\tVị trí\tTình trạng\tGLD Kiểm Tra\tXác Nhận Thực Tế (Support/Admin)\tCảnh báo phiếu\tFeeder\tThời gian'];
    PmState.items.forEach((it, i) => {
      const uList = Array.isArray(it.unitItems) && it.unitItems.length > 0 ? it.unitItems : null;
      const codesStr = uList ? uList.map(u => u.artCode).join('; ') : (it.artCode || '');
      const nomenStr = uList ? uList.map((u, idx) => `LK${idx + 1}: ${u.nomenclature || ''}`).join(' | ') : (it.nomenclature || '');
      const displayQty = (it.unitType === 'Cụm unit' && uList && Number(uList[0].quantity) > 0) ? Number(uList[0].quantity) : (it.quantity || 0);
      const rowCodes = uList ? uList.map(u => u.artCode) : [it.artCode];
      const rowModels = lookupModelsForCodes(rowCodes);
      const rowPlans = lookupPlanDatesForModels(rowModels);
      const modelsStr = rowModels.map(m => m.productName).join('; ') || '—';
      const plansStr = rowPlans.map(p => `${p.label}(${p.qty})`).join(', ') || 'Chưa có KH';
      const actualStr = it.actualConfirmed ? `Đã XN: ${it.actualConfirmedBy || ''} (${it.actualConfirmedAt || ''})` : 'Chờ Support/Admin';
      rows.push([
        i + 1,
        codesStr,
        nomenStr,
        modelsStr,
        plansStr,
        displayQty,
        it.unitType || 'Thùng lẻ',
        it.workcell || '',
        it.stage || '',
        it.location || '',
        (it.status || 'OPEN') === 'OPEN' ? 'Còn tồn lẻ' : `Đã hết (${it.usedAt || ''})`,
        it.gldCheckedDate ? `${it.gldCheckedBy || 'GLD'} (${it.gldCheckedAt || ''})` : 'Chưa KT',
        actualStr,
        Array.isArray(it.missingSlipFields) && it.missingSlipFields.length > 0 ? `Thiếu: ${it.missingSlipFields.join(', ')}` : 'Đủ',
        it.feederName || '',
        it.createdAt || ''
      ].join('\t'));
    });
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(rows.join('\n')).then(() => {
        if (window.showToast) window.showToast('success', `📋 Đã copy ${PmState.items.length} dòng NVL lẻ để dán vào Excel / Google Sheets!`);
      });
    }
  };

  // Tự động đồng bộ liên tục mỗi 15 giây khi đang mở Mục 7 (không làm gián đoạn khi đang gõ hoặc quét Camera)
  if (!window._matPmContinuousPollerStarted) {
    window._matPmContinuousPollerStarted = true;
    setInterval(() => {
      if (document.visibilityState === 'hidden') return;
      const tabEl = document.getElementById('tab-material-mgmt');
      if (!tabEl || !tabEl.classList.contains('active')) return;
      if (!window.MaterialMgmtState || window.MaterialMgmtState.activeSubFunc !== 'partial_boxes') return;
      if (PmState.isCamOpen || PmState.isScanning || PmState.editingId) return;
      const ae = document.activeElement;
      if (ae && (ae.tagName === 'INPUT' || ae.tagName === 'TEXTAREA' || ae.tagName === 'SELECT')) return;
      loadPartialMaterials(true);
    }, 15000);
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible' && window.MaterialMgmtState && window.MaterialMgmtState.activeSubFunc === 'partial_boxes') {
        loadPartialMaterials(true);
      }
    });
  }
})();
