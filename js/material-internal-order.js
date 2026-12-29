/* ==========================================================================
 * QUẢN LÝ NGUYÊN VẬT LIỆU — MỤC 6: QUẢN LÝ INTERNAL ORDER
 * - Tách rõ 4 khu vực:
 *     1) 📊 Tổng Quan Theo Ngày / Ca Làm Việc (Ca Ngày / Ca Đêm)
 *     2) ➕ Tạo Phiếu Internal Order (có Workcell + Công Đoạn Nhận)
 *     3) 📋 Danh Sách Internal Order (lọc theo Tình trạng: Đang nhận / Chờ Xác Nhận / Chờ Approval / Đã Approval)
 *     4) 🛡️ Phân Quyền IO (User gửi Request xin quyền Người nhận / Người xác nhận Leader-Group LD / Approval -> Admin duyệt)
 * - Chụp / Chọn tem label NVL tự nhận diện Art (Mã 1C), Tên NVL/SFG, Date, Quantity, RECID.
 * - CHẶN TUYỆT ĐỐI TRÙNG RECID trên toàn hệ thống (không cho phép xác nhận khi trùng).
 * - Quy trình 3 bước: Người nhận hoàn thành -> Leader/Group LD xác nhận -> Approval phê duyệt.
 * - Admin có toàn quyền Sửa / Xóa mọi Internal Order, mọi dòng mã & RECID.
 * - Áp dụng nguyên tắc ĐÓNG BĂNG tiêu đề bảng & bộ lọc cho toàn bộ các bảng.
 * ========================================================================== */

(function () {
  'use strict';

  const IO_STORAGE_KEY = 'AJAX_MAT_INTERNAL_ORDERS_V1';
  const IO_DRAFTS_STORAGE_KEY = 'AJAX_MAT_INTERNAL_ORDER_DRAFTS_V1';
  const IO_ROLES_STORAGE_KEY = 'AJAX_MAT_INTERNAL_ORDER_ROLES_V1';
  const STAGE_OPTIONS = ['ASSEMBLY', 'HARD TEST', 'PKG', 'LONG TEST', 'OPTICS ASM', 'FOCUS', 'SMD', 'DIP', 'REPAIR', 'KHÁC'];
  const WORKCELL_OPTIONS = ['WCA', 'WCB', 'UEA', 'Fire', 'Video', 'Kho Tổng'];

  const IoState = {
    viewTab: 'list', // 'overview' | 'create' | 'list' | 'roles'
    loaded: false,
    loading: false,
    orders: [],
    draftOrders: [], // Phiếu nháp / lưu tạm của người tạo — chỉ ghi nhận vào orders sau khi ấn Hoàn Thành Nhập
    rolesData: { grants: {}, requests: [] },
    activeOrderId: '',
    // Form tạo mới Order
    newOrderName: '',
    newOrderWorkcell: 'WCB',
    newOrderStage: 'ASSEMBLY',
    newOrderLine: '',
    newOrderShift: '',
    newOrderAssignedGld: '',
    newOrderReceiver: '',
    newOrderNote: '',
    // Scan / Draft item
    isScanning: false,
    isCamOpen: false,
    camStream: null,
    camFacingMode: 'environment',
    draftThumbUrl: '',
    draftArtCode: '',
    draftNomenclature: '',
    draftDate: '',
    draftQuantity: '',
    draftRecid: '',
    draftScanSource: '',
    // Admin inline edit item / order
    editingItemId: '',
    editItemArt: '',
    editItemNomen: '',
    editItemDate: '',
    editItemQty: '',
    editItemRecid: '',
    editingOrderMeta: false,
    editOrderName: '',
    editOrderWorkcell: '',
    editOrderStage: '',
    editOrderReceiver: '',
    editOrderNote: '',
    // Bộ lọc danh sách
    statusFilter: 'ALL', // 'ALL' | 'DRAFT' | 'WAIT_CONFIRM' | 'WAIT_APPROVAL' | 'APPROVED'
    wcFilter: 'ALL',
    stageFilter: 'ALL',
    dateShiftFilter: '', // '' or 'YYYY-MM-DD|DAY'
    orderListQuery: '',
    itemListQuery: '',
    // Form xin quyền IO
    reqRoleReceiver: true,
    reqRoleConfirmer: false,
    reqRoleApprover: false,
    reqRoleNote: '',
    // Nhận diện lô nhiều ảnh tem WMS cùng lúc
    camMode: 'single', // 'single' | 'batch' | 'sheet'
    batchCapturedQueue: [], // [{ id, dataUrl, thumbDataUrl, name }]
    batchScanStatus: '',
    batchScanResults: [],
    // Chụp & nhận diện Tờ Phiếu Internal Order (Накладная на перемещение)
    isScanningPrintedSheet: false,
    printedSheetScanStatus: '',
    printedSheetPreview: null
  };

  window.MatInternalOrderState = IoState;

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

  function nowDateTimeStr() {
    const d = new Date();
    const p = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
  }

  function todayDotStr() {
    const d = new Date();
    const p = (n) => String(n).padStart(2, '0');
    return `${p(d.getDate())}.${p(d.getMonth() + 1)}.${d.getFullYear()}`;
  }

  function computeWorkDateAndShift(tsStr) {
    let d = new Date();
    if (tsStr) {
      const m = String(tsStr).match(/(\d{4})-(\d{2})-(\d{2})[\sT](\d{2}):(\d{2})/);
      if (m) d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4]), Number(m[5]));
    }
    const p = (n) => String(n).padStart(2, '0');
    const h = d.getHours();
    const prodDt = new Date(d.getFullYear(), d.getMonth(), d.getDate());
    if (h < 8) prodDt.setDate(prodDt.getDate() - 1);
    const workDate = `${prodDt.getFullYear()}-${p(prodDt.getMonth() + 1)}-${p(prodDt.getDate())}`;
    const shift = (h >= 8 && h < 20) ? 'DAY' : 'NIGHT';
    return { workDate, shift, shiftLabel: shift === 'DAY' ? 'Ca Ngày' : 'Ca Đêm' };
  }

  function defaultOrderName() {
    const d = new Date();
    const p = (n) => String(n).padStart(2, '0');
    return `IO-${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}`;
  }

  function isAdminUser() {
    try {
      if (window.UserAuth) {
        if (typeof window.UserAuth.isAdminOrSupport === 'function') return Boolean(window.UserAuth.isAdminOrSupport());
        if (typeof window.UserAuth.isAdmin === 'function') return Boolean(window.UserAuth.isAdmin());
      }
    } catch (e) {}
    return false;
  }

  function getCurrentUserLabel() {
    try {
      if (window.UserAuth && typeof window.UserAuth.getCurrentUser === 'function') {
        const u = window.UserAuth.getCurrentUser();
        if (u) return u.fullName || u.username || 'User';
      }
      if (window.UserAuth && window.UserAuth.currentUser) {
        return window.UserAuth.currentUser.fullName || window.UserAuth.currentUser.username || 'User';
      }
    } catch (e) {}
    return 'User';
  }

  function getCurrentUsername() {
    try {
      if (window.UserAuth && typeof window.UserAuth.getCurrentUser === 'function') {
        const u = window.UserAuth.getCurrentUser();
        if (u && u.username) return String(u.username).trim().toLowerCase();
      }
      if (window.UserAuth && window.UserAuth.currentUser) {
        return String(window.UserAuth.currentUser.username || '').trim().toLowerCase();
      }
    } catch (e) {}
    return '';
  }

  function getMyIoRoles() {
    if (isAdminUser()) return ['receiver', 'confirmer', 'approver'];
    const set = new Set();
    try {
      if (window.UserAuth) {
        if (typeof window.UserAuth.canReceiveIO === 'function' && window.UserAuth.canReceiveIO()) set.add('receiver');
        if (typeof window.UserAuth.canConfirmIO === 'function' && window.UserAuth.canConfirmIO()) set.add('confirmer');
        if (typeof window.UserAuth.canApproveIO === 'function' && window.UserAuth.canApproveIO()) set.add('approver');
        if (typeof window.UserAuth.hasRole === 'function') {
          if (window.UserAuth.hasRole('gld') || window.UserAuth.hasRole('ld') || window.UserAuth.hasRole('feeder') || window.UserAuth.hasRole('planner')) {
            set.add('receiver');
          }
          if (window.UserAuth.hasRole('gld') || window.UserAuth.hasRole('planner')) {
            set.add('confirmer');
          }
        }
      }
    } catch (e) {}
    const uname = getCurrentUsername();
    if (uname) {
      const grants = (IoState.rolesData && IoState.rolesData.grants) || {};
      const entry = grants[uname];
      if (entry && Array.isArray(entry.roles)) {
        entry.roles.forEach(r => set.add(r));
      }
    }
    return Array.from(set);
  }

  function hasIoRole(roleKey) {
    if (isAdminUser()) return true;
    return getMyIoRoles().includes(roleKey);
  }

  function findAnyOrderById(orderId) {
    if (!orderId) return null;
    const d = (IoState.draftOrders || []).find(o => o && o.id === orderId);
    if (d) return d;
    return (IoState.orders || []).find(o => o && o.id === orderId) || null;
  }

  function isLocalDraftOrder(order) {
    return Boolean(order && order.isLocalDraft);
  }

  function normalizeOrderStatus(o) {
    if (!o) return 'DRAFT';
    const st = String(o.status || '').toUpperCase();
    if (st === 'APPROVED') return 'APPROVED';
    if (st === 'WAIT_APPROVAL' || st === 'CONFIRMED') return 'WAIT_APPROVAL';
    if (st === 'WAIT_CONFIRM' || st === 'COMPLETED') return 'WAIT_CONFIRM';
    return 'DRAFT';
  }

  function getStatusMeta(status) {
    if (status === 'APPROVED') {
      return { label: '🟢 Đã Approval', short: 'Đã Approval', color: '#34d399', bg: 'rgba(16,185,129,0.2)', border: 'rgba(16,185,129,0.5)' };
    }
    if (status === 'WAIT_APPROVAL') {
      return { label: '🟣 Đã xác nhận • Chờ Approval', short: 'Chờ Approval', color: '#c084fc', bg: 'rgba(168,85,247,0.2)', border: 'rgba(168,85,247,0.5)' };
    }
    if (status === 'WAIT_CONFIRM') {
      return { label: '🟡 Chờ Leader/Group LD xác nhận', short: 'Chờ Xác Nhận', color: '#fbbf24', bg: 'rgba(245,158,11,0.2)', border: 'rgba(245,158,11,0.5)' };
    }
    return { label: '⏳ Đang nhận hàng', short: 'Đang nhận', color: '#38bdf8', bg: 'rgba(56,189,248,0.16)', border: 'rgba(56,189,248,0.45)' };
  }

  // Kiểm tra trùng RECID trên TOÀN BỘ tất cả Internal Orders (chính thức + phiếu lưu tạm)
  function findDuplicateRecid(recidRaw, excludeItemId = '') {
    const clean = String(recidRaw || '').trim();
    if (!clean) return null;
    const allOrds = [].concat(IoState.orders || [], IoState.draftOrders || []);
    for (let i = 0; i < allOrds.length; i++) {
      const ord = allOrds[i];
      if (!ord || !Array.isArray(ord.items)) continue;
      for (let j = 0; j < ord.items.length; j++) {
        const it = ord.items[j];
        if (!it) continue;
        if (excludeItemId && it.id === excludeItemId) continue;
        if (String(it.recid || '').trim() === clean) {
          return { orderId: ord.id, orderName: ord.name || ord.id, item: it };
        }
      }
    }
    return null;
  }

  function lookupNomenclatureByArt(rawArt) {
    const norm = normalize1C(rawArt);
    if (!norm) return { nomenclature: '', isSfg: false };
    const code9 = padCode9(norm);
    if (typeof window.ensureMaterialIndex === 'function') {
      const matMap = window.ensureMaterialIndex();
      const e = matMap.get(norm);
      if (e && e.nomenclature) return { nomenclature: e.nomenclature, isSfg: Boolean(e.isSfg) };
    }
    const inv = window.INVENTORY_1C_MASTER_DATA || {};
    const rec = inv[code9] || inv[norm] || null;
    if (rec && (rec.nomen || rec.nomenclature)) {
      const nom = String(rec.nomen || rec.nomenclature).trim();
      return { nomenclature: nom, isSfg: /^ajax\b/i.test(nom) };
    }
    return { nomenclature: '', isSfg: false };
  }

  function saveLocalCache() {
    try { localStorage.setItem(IO_STORAGE_KEY, JSON.stringify(IoState.orders)); } catch (e) {}
    try { localStorage.setItem(IO_DRAFTS_STORAGE_KEY, JSON.stringify(IoState.draftOrders)); } catch (e) {}
    try { localStorage.setItem(IO_ROLES_STORAGE_KEY, JSON.stringify(IoState.rolesData)); } catch (e) {}
  }

  function loadLocalCache() {
    try {
      const raw = localStorage.getItem(IO_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) IoState.orders = parsed;
      }
    } catch (e) {}
    try {
      const rawD = localStorage.getItem(IO_DRAFTS_STORAGE_KEY);
      if (rawD) {
        const parsedD = JSON.parse(rawD);
        if (Array.isArray(parsedD)) IoState.draftOrders = parsedD;
      }
    } catch (e) {}
    try {
      const rawR = localStorage.getItem(IO_ROLES_STORAGE_KEY);
      if (rawR) {
        const parsedR = JSON.parse(rawR);
        if (parsedR && typeof parsedR === 'object') {
          IoState.rolesData = {
            grants: parsedR.grants || {},
            requests: Array.isArray(parsedR.requests) ? parsedR.requests : []
          };
        }
      }
    } catch (e) {}
  }

  loadLocalCache();

  const GH_IO_ORDERS_API_URL = 'https://api.github.com/repos/buianhtuan-design/Production-Systems-WCAB/contents/internal_orders.json';

  async function loadAllFromServer(force = false) {
    if (IoState.loading) return;
    if (IoState.loaded && !force) return;
    IoState.loading = true;
    try {
      const t = Date.now();
      const [ordApi, roleApi] = await Promise.all([
        fetch(`/api/internal-orders?_t=${t}`, { cache: 'no-store' }).then(r => r.ok ? r.json() : null).catch(() => null),
        fetch(`/api/internal-order-roles?_t=${t}`, { cache: 'no-store' }).then(r => r.ok ? r.json() : null).catch(() => null)
      ]);
      if (ordApi && ordApi.success && Array.isArray(ordApi.orders)) {
        IoState.orders = ordApi.orders;
      } else {
        // Trên GitHub Pages / Smartphone: đọc trực tiếp GitHub Contents API (có token, 0s cache), fallback ./internal_orders.json
        let remoteOrders = null;
        if (typeof window.githubFetchJsonFileFresh === 'function') {
          const ghOrd = await window.githubFetchJsonFileFresh(GH_IO_ORDERS_API_URL);
          if (Array.isArray(ghOrd)) remoteOrders = ghOrd;
        }
        if (!Array.isArray(remoteOrders)) {
          const staticOrders = await fetch(`./internal_orders.json?_t=${t}`, { cache: 'no-store' }).then(r => r.ok ? r.json() : null).catch(() => null);
          if (Array.isArray(staticOrders)) remoteOrders = staticOrders;
        }
        if (Array.isArray(remoteOrders) && (remoteOrders.length > 0 || IoState.orders.length === 0)) {
          IoState.orders = remoteOrders;
        }
      }

      if (roleApi && roleApi.success && roleApi.rolesData) {
        IoState.rolesData = {
          grants: roleApi.rolesData.grants || {},
          requests: Array.isArray(roleApi.rolesData.requests) ? roleApi.rolesData.requests : []
        };
      } else {
        const staticRoles = await fetch(`./internal_order_roles.json?_t=${t}`, { cache: 'no-store' }).then(r => r.ok ? r.json() : null).catch(() => null);
        if (staticRoles && typeof staticRoles === 'object') {
          IoState.rolesData = {
            grants: staticRoles.grants || {},
            requests: Array.isArray(staticRoles.requests) ? staticRoles.requests : []
          };
        }
      }
      saveLocalCache();
    } catch (e) {}
    IoState.loaded = true;
    IoState.loading = false;
    if (window.MaterialMgmtState && window.MaterialMgmtState.activeSubFunc === 'internal_order' && typeof window.renderMaterialManagementView === 'function') {
      window.renderMaterialManagementView();
    }
  }

  async function persistOrderAction(payload) {
    saveLocalCache();
    try {
      const resp = await fetch('/api/internal-orders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      if (resp && resp.ok) {
        const data = await resp.json();
        if (data && data.success && Array.isArray(data.orders)) {
          IoState.orders = data.orders;
          saveLocalCache();
          return true;
        }
      }
    } catch (e) {}

    // Fallback cho GitHub Pages / Smartphone: đồng bộ trực tiếp internal_orders.json lên GitHub Cloud
    if (typeof window.githubUpdateJsonFileWithRetry === 'function') {
      try {
        const act = String((payload && payload.action) || 'upsert_order');
        const res = await window.githubUpdateJsonFileWithRetry(
          GH_IO_ORDERS_API_URL,
          `Internal Order update [${act}]`,
          (remoteList) => {
            const list = Array.isArray(remoteList) ? remoteList.slice() : [];
            if (act === 'delete_order' && payload.orderId) {
              return list.filter(o => o && o.id !== payload.orderId);
            }
            if (payload && payload.order && payload.order.id) {
              const idx = list.findIndex(o => o && o.id === payload.order.id);
              if (idx >= 0) list[idx] = payload.order;
              else list.unshift(payload.order);
              return list;
            }
            return IoState.orders;
          }
        );
        if (res && res.ok && Array.isArray(res.data)) {
          IoState.orders = res.data;
          saveLocalCache();
          return true;
        }
      } catch (cloudErr) {}
    }
    return false;
  }

  async function persistRoleAction(payload) {
    saveLocalCache();
    try {
      const resp = await fetch('/api/internal-order-roles', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      if (resp && resp.ok) {
        const data = await resp.json();
        if (data && data.success && data.rolesData) {
          IoState.rolesData = data.rolesData;
          saveLocalCache();
          return true;
        }
      }
    } catch (e) {}
    return false;
  }

  function stopIoCamera() {
    if (IoState.camStream) {
      try { IoState.camStream.getTracks().forEach(t => t.stop()); } catch (e) {}
      IoState.camStream = null;
    }
    IoState.isCamOpen = false;
    IoState.camMode = 'single';
  }

  /* ========================================================================
   * NHẬN DIỆN TEM LABEL NVL: QR (Art$RECID$Qty) + macOS Vision OCR
   * ======================================================================== */
  function readImageToDataUrlAndQr(fileOrDataUrl) {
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

            const maxTh = 280;
            const rt = Math.min(1, maxTh / Math.max(w, h));
            const ct = document.createElement('canvas');
            ct.width = Math.max(1, Math.round(w * rt));
            ct.height = Math.max(1, Math.round(h * rt));
            ct.getContext('2d').drawImage(img, 0, 0, ct.width, ct.height);
            const thumbDataUrl = ct.toDataURL('image/jpeg', 0.72);

            // Multi-pass QR decoding (tối ưu cho ảnh chụp từ camera Smartphone độ phân giải cao & góc phải tem Ajax)
            const parseQrPayload = (raw) => {
              const out = { artCode: '', recid: '', quantity: '', qrRaw: raw };
              if (raw.includes('$')) {
                const parts = raw.split('$').map(s => s.trim());
                if (parts[0] && /^\d{4,12}$/.test(parts[0])) out.artCode = padCode9(parts[0]);
                if (parts[1]) out.recid = parts[1];
                if (parts[2] && /^\d+(?:[.,]\d+)?$/.test(parts[2])) out.quantity = parts[2].replace(',', '.');
              } else {
                const m = raw.match(/\b(\d{5,9})\b/);
                if (m) out.artCode = padCode9(m[1]);
              }
              return out;
            };

            let qrParsed = { artCode: '', recid: '', quantity: '', qrRaw: '' };
            if (typeof window.jsQR === 'function') {
              const tryCanvasQr = (canvasEl) => {
                try {
                  const gctx = canvasEl.getContext('2d', { willReadFrequently: true });
                  const idata = gctx.getImageData(0, 0, canvasEl.width, canvasEl.height);
                  const res = window.jsQR(idata.data, canvasEl.width, canvasEl.height, { inversionAttempts: 'attemptBoth' });
                  return (res && res.data) ? String(res.data).trim() : '';
                } catch (e) { return ''; }
              };

              // Pass 1: Toàn khung 1400px
              let rawHit = tryCanvasQr(c);

              // Pass 2: Góc trên-phải (vị trí QR chuẩn trên tem nhãn 1C Ajax)
              if (!rawHit) {
                const qx = Math.floor(w * 0.45);
                const qw = Math.max(1, w - qx);
                const qh = Math.max(1, Math.floor(h * 0.55));
                const cq = document.createElement('canvas');
                cq.width = qw;
                cq.height = qh;
                cq.getContext('2d').drawImage(c, qx, 0, qw, qh, 0, 0, qw, qh);
                rawHit = tryCanvasQr(cq);
              }

              // Pass 3: Thu gọn 800px (giảm nhiễu hạt ảnh camera điện thoại thiếu sáng)
              if (!rawHit && Math.max(w, h) > 850) {
                const rs = 800 / Math.max(w, h);
                const cs = document.createElement('canvas');
                cs.width = Math.max(1, Math.round(w * rs));
                cs.height = Math.max(1, Math.round(h * rs));
                cs.getContext('2d').drawImage(c, 0, 0, cs.width, cs.height);
                rawHit = tryCanvasQr(cs);
              }

              // Pass 4: Khử chói túi bóng & tăng tương phản cục bộ trước khi giải mã QR
              if (!rawHit) {
                try {
                  const cg = enhanceWmsCanvasForGlare(c, 'glare', 0);
                  rawHit = tryCanvasQr(cg);
                } catch (eQrG) {}
              }

              if (rawHit) {
                qrParsed = parseQrPayload(rawHit);
              }
            }

            // Tạo thêm ảnh đã khử chói/tăng sắc nét để OCR đọc tốt qua màng túi bóng & ánh sáng chói
            let glareEnhancedDataUrl = ocrDataUrl;
            try {
              const cg2 = enhanceWmsCanvasForGlare(c, 'glare', 0);
              glareEnhancedDataUrl = cg2.toDataURL('image/jpeg', 0.9);
            } catch (eEnh) {}

            resolve({ ocrDataUrl, glareEnhancedDataUrl, thumbDataUrl, qrParsed, imgWidth: w, imgHeight: h, sourceCanvas: c });
          } catch (err) { reject(err); }
        };
        img.onerror = () => reject(new Error('Không thể đọc ảnh tem.'));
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

  /* ========================================================================
   * KHỬ CHÓI MÀNG TÚI BÓNG, TĂNG SẮC NÉT & OCR CLIENT-SIDE (TESSERACT.JS FALLBACK)
   * ======================================================================== */
  function enhanceWmsCanvasForGlare(srcCanvasOrImg, mode = 'glare', rotateDeg = 0) {
    const sw = srcCanvasOrImg.naturalWidth || srcCanvasOrImg.width || 1000;
    const sh = srcCanvasOrImg.naturalHeight || srcCanvasOrImg.height || 750;
    const maxDim = mode === 'sheet' ? 2000 : 1500;
    let tw = sw;
    let th = sh;
    if (tw > maxDim || th > maxDim) {
      const r = Math.min(maxDim / tw, maxDim / th);
      tw = Math.max(1, Math.round(tw * r));
      th = Math.max(1, Math.round(th * r));
    }

    const rot = ((rotateDeg % 360) + 360) % 360;
    const swap = (rot === 90 || rot === 270);
    const out = document.createElement('canvas');
    out.width = swap ? th : tw;
    out.height = swap ? tw : th;
    const ctx = out.getContext('2d', { willReadFrequently: true });

    ctx.save();
    if (rot === 90) {
      ctx.translate(out.width, 0);
      ctx.rotate(Math.PI / 2);
    } else if (rot === 180) {
      ctx.translate(out.width, out.height);
      ctx.rotate(Math.PI);
    } else if (rot === 270) {
      ctx.translate(0, out.height);
      ctx.rotate(-Math.PI / 2);
    }
    ctx.drawImage(srcCanvasOrImg, 0, 0, tw, th);
    ctx.restore();

    const w = out.width;
    const h = out.height;
    const imgData = ctx.getImageData(0, 0, w, h);
    const d = imgData.data;
    const n = w * h;
    const gray = new Uint8Array(n);

    // 1. Chuyển xám + nén vùng lóa bóng đèn trên màng túi bóng (highlight glare suppression)
    const hist = new Uint32Array(256);
    for (let i = 0, p = 0; i < n; i++, p += 4) {
      let g = Math.round(0.299 * d[p] + 0.587 * d[p + 1] + 0.114 * d[p + 2]);
      if (g > 230) g = 230 + Math.round((g - 230) * 0.35);
      gray[i] = g;
      hist[g]++;
    }

    // 2. Kéo dãn tương phản theo phân vị 3% - 97% (loại nhiễu lóa chói)
    let lo = 0, hi = 255, acc = 0;
    const loTarget = Math.floor(n * 0.03);
    const hiTarget = Math.floor(n * 0.97);
    for (let v = 0; v < 256; v++) {
      acc += hist[v];
      if (acc >= loTarget) { lo = v; break; }
    }
    acc = 0;
    for (let v = 255; v >= 0; v--) {
      acc += hist[v];
      if (acc >= (n - hiTarget)) { hi = v; break; }
    }
    const span = Math.max(20, hi - lo);
    const stretched = new Uint8Array(n);
    for (let i = 0; i < n; i++) {
      let v = Math.round(((gray[i] - lo) * 255) / span);
      if (v < 0) v = 0;
      else if (v > 255) v = 255;
      stretched[i] = v;
    }

    if (mode === 'adaptive') {
      // Ngưỡng thích nghi cục bộ bằng Integral Image (xử lý bóng đổ & lóa không đều trên túi bóng)
      const integral = new Float64Array((w + 1) * (h + 1));
      for (let y = 1; y <= h; y++) {
        let rowSum = 0;
        const srcRow = (y - 1) * w;
        const curRow = y * (w + 1);
        const prevRow = (y - 1) * (w + 1);
        for (let x = 1; x <= w; x++) {
          rowSum += stretched[srcRow + (x - 1)];
          integral[curRow + x] = integral[prevRow + x] + rowSum;
        }
      }
      const rad = 14;
      const C = 11;
      for (let y = 0; y < h; y++) {
        const y1 = Math.max(0, y - rad);
        const y2 = Math.min(h - 1, y + rad);
        const r1 = y1 * (w + 1);
        const r2 = (y2 + 1) * (w + 1);
        for (let x = 0; x < w; x++) {
          const x1 = Math.max(0, x - rad);
          const x2 = Math.min(w - 1, x + rad);
          const area = (x2 - x1 + 1) * (y2 - y1 + 1);
          const sum = integral[r2 + (x2 + 1)] - integral[r1 + (x2 + 1)] - integral[r2 + x1] + integral[r1 + x1];
          const mean = sum / area;
          const idx = y * w + x;
          const val = stretched[idx] < (mean - C) ? 0 : 255;
          const p = idx * 4;
          d[p] = d[p + 1] = d[p + 2] = val;
          d[p + 3] = 255;
        }
      }
    } else {
      // Unsharp mask 3x3 giúp nét chữ in trên phiếu/tem WMS cực sắc nét
      for (let y = 1; y < h - 1; y++) {
        for (let x = 1; x < w - 1; x++) {
          const idx = y * w + x;
          const center = stretched[idx];
          const avg = (
            stretched[idx - w - 1] + stretched[idx - w] + stretched[idx - w + 1] +
            stretched[idx - 1] + stretched[idx + 1] +
            stretched[idx + w - 1] + stretched[idx + w] + stretched[idx + w + 1]
          ) * 0.125;
          let sharp = Math.round(center + (center - avg) * 1.45);
          if (sharp < 0) sharp = 0;
          else if (sharp > 255) sharp = 255;
          const p = idx * 4;
          d[p] = d[p + 1] = d[p + 2] = sharp;
          d[p + 3] = 255;
        }
      }
    }
    ctx.putImageData(imgData, 0, 0);
    return out;
  }

  let _ioTesseractLoadPromise = null;
  function ensureIoTesseractLoaded() {
    if (window.Tesseract && typeof window.Tesseract.recognize === 'function') {
      return Promise.resolve(window.Tesseract);
    }
    if (_ioTesseractLoadPromise) return _ioTesseractLoadPromise;
    _ioTesseractLoadPromise = new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = 'https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.min.js';
      s.async = true;
      s.onload = () => {
        if (window.Tesseract) resolve(window.Tesseract);
        else reject(new Error('Tesseract loaded without global object'));
      };
      s.onerror = () => {
        _ioTesseractLoadPromise = null;
        reject(new Error('Không tải được bộ OCR Tesseract'));
      };
      document.head.appendChild(s);
    });
    return _ioTesseractLoadPromise;
  }

  async function runClientSideOcr(dataUrl, lang = 'eng') {
    try {
      const Tess = await ensureIoTesseractLoaded();
      const res = await Tess.recognize(dataUrl, lang);
      return (res && res.data && res.data.text) ? String(res.data.text) : '';
    } catch (e) {
      return '';
    }
  }

  function repairOcrDigits(rawToken) {
    return String(rawToken || '')
      .replace(/[OoQqDd]/g, '0')
      .replace(/[Il|!]/g, '1')
      .replace(/[Zz]/g, '2')
      .replace(/[Ss]/g, '5')
      .replace(/[Gg]/g, '6')
      .replace(/[Bb]/g, '8')
      .replace(/[^0-9]/g, '');
  }

  function parseWmsLabelOcrText(rawText) {
    const text = String(rawText || '');
    const out = { artCode: '', recid: '', quantity: '', labelDate: '', nomenclature: '' };
    if (!text.trim()) return out;

    // 1. Art / Mã 1C (9 chữ số bắt đầu bằng 000...)
    const artMatch = text.match(/(?:Art|Code|Mã|Ma)[\s.:#-]*([0-9OoIl|SsBbGgZz]{5,11})/i)
      || text.match(/\b(0{2,5}[0-9OoIl|SsBbGgZz]{4,7})\b/);
    if (artMatch) {
      const digits = repairOcrDigits(artMatch[1]);
      if (digits.length >= 5 && digits.length <= 10) {
        out.artCode = padCode9(digits);
      }
    }

    // 2. RECID (chuỗi 10-16 chữ số)
    const recidMatch = text.match(/RECID[\s.:#-]*([0-9OoIl|]{9,18})/i)
      || text.match(/\b(400\d{8,13})\b/);
    if (recidMatch) {
      out.recid = repairOcrDigits(recidMatch[1]);
    }

    // 3. Quantity
    const qtyMatch = text.match(/(?:Quantity|Qty|SL|So\s*luong|Кол-во|Количество)[\s.:#-]*([0-9][0-9\s,.]*)/i)
      || text.match(/\b([0-9]{1,3}(?:[.,][0-9]{3})+|[0-9]{1,6})\s*(?:pcs|pieces|pc|шт)\b/i);
    if (qtyMatch) {
      const qClean = String(qtyMatch[1]).replace(/\s+/g, '').replace(/,(?=\d{3}\b)/g, '').replace(/\.(?=\d{3}\b)/g, '').replace(',', '.');
      if (Number(qClean) > 0) out.quantity = qClean;
    }

    // 4. Date (DD.MM.YYYY hoặc DD/MM/YYYY)
    const dateMatch = text.match(/\b(\d{2}[./-]\d{2}[./-]\d{4})\b/);
    if (dateMatch) {
      out.labelDate = dateMatch[1].replace(/[/-]/g, '.');
    }
    return out;
  }

  function parsePrintedInternalOrderText(rawText) {
    const text = String(rawText || '');
    const lines = text.split(/\r?\n/).map(l => l.trim()).filter(Boolean);

    // 1. Mã Internal Order (VD: Internal order VTN00009558) & Số phiếu (№ 53646)
    let orderCode = '';
    let docNo = '';
    const mIo = text.match(/Internal\s*order\s*[:#-]?\s*([A-Z0-9]{4,16})/i)
      || text.match(/\b(VTN\d{5,12})\b/i);
    if (mIo) orderCode = mIo[1].toUpperCase();
    const mDoc = text.match(/(?:№|No\.?|N°|#)\s*(\d{4,8})\b/i);
    if (mDoc) docNo = mDoc[1];

    const orderName = orderCode
      ? (docNo ? `${orderCode} (№ ${docNo})` : orderCode)
      : (docNo ? `IO-${docNo}` : '');

    // 2. Workcell & Công đoạn từ dòng Получатель (VD: B workcell ASSEMBLY VTP)
    let workcell = '';
    const mWc = text.match(/\b([AB])\s*workcell\b/i)
      || text.match(/\bWC\s*([AB])\b/i)
      || text.match(/workcell\s*([AB])\b/i);
    if (mWc) workcell = `WC${mWc[1].toUpperCase()}`;

    let stage = '';
    const upper = text.toUpperCase();
    if (upper.includes('ASSEMBLY')) stage = 'ASSEMBLY';
    else if (upper.includes('HARD TEST') || upper.includes('HARDTEST')) stage = 'HARDTEST';
    else if (upper.includes('LONG TEST')) stage = 'LONGTEST';
    else if (upper.includes('LAQ')) stage = 'LAQ';
    else if (upper.includes('PKG') || upper.includes('PACK')) stage = 'PKG';
    else if (upper.includes('DIP')) stage = 'DIP';
    else if (upper.includes('SMT') || upper.includes('SMD')) stage = 'SMT';

    // 3. Quét tất cả các dòng bảng (№ | Code | Товар | Количество)
    // Hỗ trợ cả 3 kiểu OCR: theo từng hàng ngang, nhiều dòng/ô, hoặc đọc theo từng cột dọc (Apple Vision)
    const items = [];
    const seenCodes = new Set();

    const extractQtyFromStr = (str) => {
      if (!str) return 0;
      const mP = String(str).match(/(\d{1,3}(?:[.,\s]\d{3})+|\d{1,6}(?:[.,]\d+)?)\s*(?:Pieces|Piece|Pcs|pc|шт|Pce|Pleces|P1eces)/i);
      if (mP) {
        const qStr = mP[1].replace(/\s+/g, '').replace(/,(?=\d{3}\b)/g, '').replace(/\.(?=\d{3}\b)/g, '').replace(',', '.');
        return Number(qStr) || 0;
      }
      return 0;
    };

    const findCodeInLine = (line) => {
      const tokens = String(line || '').split(/\s+/);
      for (let i = 0; i < tokens.length; i++) {
        const cleaned = repairOcrDigits(tokens[i]);
        if (cleaned.length === 9 && cleaned.startsWith('00')) {
          return { code: cleaned, codeIdx: i, tokens };
        }
        if (cleaned.length >= 6 && cleaned.length <= 9 && /^0{2,5}\d{3,6}$/.test(cleaned)) {
          const cand9 = padCode9(cleaned);
          const master = lookupNomenclatureByArt(cand9);
          if (master && master.nomenclature) {
            return { code: cand9, codeIdx: i, tokens };
          }
        }
      }
      return null;
    };

    // Thu thập toàn bộ chuỗi "X Pieces" theo đúng thứ tự xuất hiện (dùng cho trường hợp OCR đọc theo cột dọc)
    const allPiecesQtys = [];
    lines.forEach(ln => {
      const re = /(\d{1,3}(?:[.,\s]\d{3})+|\d{1,6}(?:[.,]\d+)?)\s*(?:Pieces|Piece|Pcs|pc|шт|Pce|Pleces|P1eces)/gi;
      let m;
      while ((m = re.exec(ln)) !== null) {
        const qStr = m[1].replace(/\s+/g, '').replace(/,(?=\d{3}\b)/g, '').replace(/\.(?=\d{3}\b)/g, '').replace(',', '.');
        const n = Number(qStr) || 0;
        if (n > 0) allPiecesQtys.push(n);
      }
    });

    for (let li = 0; li < lines.length; li++) {
      const hit = findCodeInLine(lines[li]);
      if (!hit) continue;
      const foundCode = hit.code;
      const restOfLine = hit.tokens.slice(hit.codeIdx + 1).join(' ');

      // Tìm SL ngay trên cùng dòng
      let qty = extractQtyFromStr(restOfLine);
      if (!qty) {
        const tailNums = restOfLine.match(/(\d{1,3}(?:[.,]\d{3})+|\d{1,6})\s*$/);
        if (tailNums) {
          const qStr = tailNums[1].replace(/,(?=\d{3}\b)/g, '').replace(/\.(?=\d{3}\b)/g, '');
          qty = Number(qStr) || 0;
        }
      }
      // Nếu cùng dòng chưa có SL -> tìm tối đa 3 dòng kế tiếp (trước khi gặp mã 1C tiếp theo)
      if (!qty) {
        for (let look = 1; look <= 3 && (li + look) < lines.length; look++) {
          if (findCodeInLine(lines[li + look])) break;
          const qNext = extractQtyFromStr(lines[li + look]);
          if (qNext > 0) {
            qty = qNext;
            break;
          }
        }
      }

      const master = lookupNomenclatureByArt(foundCode);
      const fallbackNom = restOfLine
        .replace(/(\d{1,3}(?:[.,\s]\d{3})+|\d{1,6}(?:[.,]\d+)?)\s*(?:Pieces|Piece|Pcs|pc|шт|Pce|Pleces|P1eces)?\s*$/i, '')
        .trim();

      if (seenCodes.has(foundCode)) {
        const prev = items.find(x => x.artCode === foundCode);
        if (prev && qty > 0 && prev.quantity === 0) prev.quantity = qty;
        continue;
      }
      seenCodes.add(foundCode);
      items.push({
        artCode: foundCode,
        nomenclature: (master && master.nomenclature) || fallbackNom || `Mã 1C ${foundCode}`,
        quantity: qty,
        matchedMaster: Boolean(master && master.nomenclature)
      });
    }

    // Nếu đa số mã chưa khớp SL (do OCR đọc theo từng cột dọc: cột Code xong mới tới cột Quantity) -> map theo thứ tự cột
    const missingQtyCount = items.filter(it => !it.quantity || it.quantity <= 0).length;
    if (items.length > 0 && missingQtyCount >= Math.ceil(items.length * 0.5) && allPiecesQtys.length >= Math.ceil(items.length * 0.5)) {
      items.forEach((it, idx) => {
        if ((!it.quantity || it.quantity <= 0) && allPiecesQtys[idx]) {
          it.quantity = allPiecesQtys[idx];
        }
      });
    }
    items.forEach(it => {
      if (!it.quantity || it.quantity <= 0) it.quantity = 1;
    });

    return { orderName, orderCode, docNo, workcell, stage, items };
  }

  async function extractSingleLabelData(fileOrDataUrl) {
    const { ocrDataUrl, glareEnhancedDataUrl, thumbDataUrl, qrParsed, sourceCanvas } = await readImageToDataUrlAndQr(fileOrDataUrl);
    let ocrParsed = null;
    let usedClientOcr = false;

    // 1. Thử OCR server Local (macOS Vision) với ảnh đã khử chói trước
    try {
      const resp = await fetch('/api/ocr-internal-label', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ dataUrl: glareEnhancedDataUrl || ocrDataUrl })
      });
      if (resp && resp.ok) {
        const data = await resp.json();
        if (data && data.success && data.parsed) ocrParsed = data.parsed;
      }
    } catch (e) {}

    // 2. Nếu chưa có đủ Art / Qty (trên GitHub Pages / Smartphone hoặc ảnh chói màng túi bóng) -> chạy Client OCR 2 pass
    const hasArt0 = Boolean((ocrParsed && ocrParsed.artCode) || qrParsed.artCode);
    const hasQty0 = Boolean((ocrParsed && ocrParsed.quantity) || qrParsed.quantity);
    if (!hasArt0 || !hasQty0) {
      usedClientOcr = true;
      const t1 = await runClientSideOcr(glareEnhancedDataUrl || ocrDataUrl, 'eng');
      let cParsed = parseWmsLabelOcrText(t1);

      // Pass 2: Ngưỡng thích nghi cục bộ (chống lóa túi bóng) nếu Pass 1 vẫn thiếu Art
      if (!cParsed.artCode && sourceCanvas) {
        try {
          const cAdapt = enhanceWmsCanvasForGlare(sourceCanvas, 'adaptive', 0);
          const t2 = await runClientSideOcr(cAdapt.toDataURL('image/png'), 'eng');
          const cParsed2 = parseWmsLabelOcrText(t2);
          cParsed = {
            artCode: cParsed.artCode || cParsed2.artCode,
            recid: cParsed.recid || cParsed2.recid,
            quantity: cParsed.quantity || cParsed2.quantity,
            labelDate: cParsed.labelDate || cParsed2.labelDate,
            nomenclature: cParsed.nomenclature || cParsed2.nomenclature
          };
        } catch (eAd) {}
      }

      ocrParsed = {
        artCode: (ocrParsed && ocrParsed.artCode) || cParsed.artCode,
        recid: (ocrParsed && ocrParsed.recid) || cParsed.recid,
        quantity: (ocrParsed && ocrParsed.quantity) || cParsed.quantity,
        labelDate: (ocrParsed && ocrParsed.labelDate) || cParsed.labelDate,
        nomenclature: (ocrParsed && ocrParsed.nomenclature) || cParsed.nomenclature,
        qrRaw: (ocrParsed && ocrParsed.qrRaw) || ''
      };
    }

    const artCode = (ocrParsed && ocrParsed.artCode) || qrParsed.artCode || '';
    const recid = (ocrParsed && ocrParsed.recid) || qrParsed.recid || '';
    const quantity = (ocrParsed && ocrParsed.quantity) || qrParsed.quantity || '1';
    const labelDate = (ocrParsed && ocrParsed.labelDate) || todayDotStr();
    const masterInfo = lookupNomenclatureByArt(artCode);
    const nomenclature = masterInfo.nomenclature || (ocrParsed && ocrParsed.nomenclature) || '';

    const sources = [];
    if (qrParsed.qrRaw || (ocrParsed && ocrParsed.qrRaw)) sources.push('QR 1C');
    if (ocrParsed && (ocrParsed.artCode || ocrParsed.quantity)) sources.push(usedClientOcr ? 'OCR Khử Chói' : 'OCR Vision');
    if (masterInfo.nomenclature) sources.push('Chuẩn hóa 1C');

    return {
      thumbDataUrl,
      artCode: artCode ? padCode9(artCode) : '',
      nomenclature,
      labelDate,
      quantity: String(quantity || '1'),
      recid,
      scanSource: sources.length > 0 ? sources.join(' + ') : 'Nhập tay / Kiểm tra lại'
    };
  }

  async function analyzeLabelImage(fileOrDataUrl) {
    IoState.isScanning = true;
    rerender();
    try {
      const res = await extractSingleLabelData(fileOrDataUrl);

      IoState.draftThumbUrl = res.thumbDataUrl;
      IoState.draftArtCode = res.artCode;
      IoState.draftNomenclature = res.nomenclature;
      IoState.draftDate = res.labelDate;
      IoState.draftQuantity = res.quantity;
      IoState.draftRecid = res.recid;
      IoState.draftScanSource = res.scanSource;

      const dup = findDuplicateRecid(res.recid);
      if (window.showToast) {
        if (dup) {
          window.showToast('error', `⛔ CHẶN TRÙNG RECID ${res.recid}! Tem này đã được xác nhận trong phiếu "${dup.orderName}" — không thể xác nhận lại.`);
        } else if (res.artCode) {
          window.showToast('success', `✅ Nhận diện tem: Art ${res.artCode} • SL ${res.quantity} • Date ${res.labelDate}`);
        } else {
          window.showToast('warning', '⚠️ Chưa đọc rõ mã Art trên tem — vui lòng chụp lại rõ hơn hoặc nhập tay.');
        }
      }
    } catch (e) {
      if (window.showToast) window.showToast('error', 'Không xử lý được ảnh tem label.');
    } finally {
      IoState.isScanning = false;
      rerender();
    }
  }

  function rerender() {
    if (typeof window.renderMaterialManagementView === 'function') {
      window.renderMaterialManagementView();
    }
    if (IoState.isCamOpen && IoState.camStream) {
      setTimeout(() => {
        const videoId = IoState.camMode === 'sheet' ? 'matIoSheetCamVideo' : 'matIoCamVideo';
        const v = document.getElementById(videoId);
        if (v && v.srcObject !== IoState.camStream) {
          v.srcObject = IoState.camStream;
          v.play().catch(() => {});
        }
      }, 25);
    }
  }

  function renderRoleBadge(roleKey) {
    if (roleKey === 'receiver') return '<span style="background: rgba(56,189,248,0.16); color: #38bdf8; border: 1px solid rgba(56,189,248,0.45); padding: 0.14rem 0.5rem; border-radius: 999px; font-size: 0.72rem; font-weight: 800;">📦 Người nhận</span>';
    if (roleKey === 'confirmer') return '<span style="background: rgba(245,158,11,0.18); color: #fbbf24; border: 1px solid rgba(245,158,11,0.48); padding: 0.14rem 0.5rem; border-radius: 999px; font-size: 0.72rem; font-weight: 800;">✅ Người xác nhận (Leader/Group LD)</span>';
    if (roleKey === 'approver') return '<span style="background: rgba(16,185,129,0.18); color: #34d399; border: 1px solid rgba(16,185,129,0.48); padding: 0.14rem 0.5rem; border-radius: 999px; font-size: 0.72rem; font-weight: 800;">🏆 Người Approval</span>';
    return '';
  }

  /* ========================================================================
   * RENDER CHI TIẾT 1 INTERNAL ORDER ĐANG MỞ (NHƯ ẢNH 1 + WORKFLOW 3 BƯỚC)
   * ======================================================================== */
  function renderActiveOrderView(order) {
    const admin = isAdminUser();
    const canReceive = hasIoRole('receiver');
    const canConfirm = hasIoRole('confirmer');
    const canApprove = hasIoRole('approver');

    const status = normalizeOrderStatus(order);
    const stMeta = getStatusMeta(status);
    const items = Array.isArray(order.items) ? order.items : [];
    const uniqueArts = new Set(items.map(it => normalize1C(it.artCode)).filter(Boolean)).size;
    const totalQty = items.reduce((acc, it) => acc + (Number(it.quantity) || 0), 0);
    const ws = computeWorkDateAndShift(order.receivedAt);

    const dupHit = findDuplicateRecid(IoState.draftRecid);
    const qLow = IoState.itemListQuery.trim().toLowerCase();
    const filteredItems = items.filter(it => {
      if (!qLow) return true;
      return `${it.artCode || ''} ${it.nomenclature || ''} ${it.labelDate || ''} ${it.recid || ''}`.toLowerCase().includes(qLow);
    });

    const canEditItemsNow = admin || (status === 'DRAFT' && canReceive);

    // Hiển thị nội dung cột Người xác nhận / Tình trạng & Approval trên từng dòng (như yêu cầu Ảnh 1)
    const activeAssignedGld = order.assignedGldName || (window.ApprovalScopeHelper && window.ApprovalScopeHelper.resolveGldForScope([order.line, order.receiver].filter(Boolean).join(' '))?.fullName) || '';
    const confirmColHtml = order.confirmedBy
      ? `<div style="color:#34d399; font-weight:800; font-size:0.74rem;">✅ ${escapeHtml(order.confirmedBy)}</div><div style="color:#94a3b8; font-size:0.67rem;">${escapeHtml(order.confirmedAt || '')}</div>`
      : (status === 'WAIT_CONFIRM'
        ? `<span style="color:#fbbf24; font-weight:800; font-size:0.73rem;">🟡 Chờ XN${activeAssignedGld ? ': ' + escapeHtml(activeAssignedGld) : ''}</span>`
        : '<span style="color:#64748b; font-size:0.73rem;">⏳ Chưa gửi</span>');

    const approvalColHtml = order.approvedBy
      ? `<div style="color:#34d399; font-weight:900; font-size:0.74rem;">🏆 ${escapeHtml(order.approvedBy)}</div><div style="color:#94a3b8; font-size:0.67rem;">${escapeHtml(order.approvedAt || '')}</div>`
      : (status === 'WAIT_APPROVAL'
        ? '<span style="color:#c084fc; font-weight:800; font-size:0.73rem;">🟣 Chờ Approval</span>'
        : '<span style="color:#64748b; font-size:0.73rem;">—</span>');

    return `
      <div id="matIoActiveOrderCard" data-fs-section="Internal Order: ${escapeHtml(order.name)}" style="background: linear-gradient(135deg, rgba(15,23,42,0.97), rgba(30,41,59,0.92)); border: 1.5px solid ${stMeta.border}; border-radius: 14px; padding: 1rem 1.15rem; margin-bottom: 1rem;">
        <!-- HEADER THÔNG TIN PHIẾU & CÁC NÚT CHUYỂN TRẠNG THÁI 3 BƯỚC -->
        <div style="display: flex; flex-wrap: wrap; align-items: flex-start; justify-content: space-between; gap: 0.75rem; padding-bottom: 0.85rem; margin-bottom: 0.9rem; border-bottom: 1px solid rgba(71,85,105,0.55);">
          <div style="flex: 1 1 380px;">
            <div style="display: flex; flex-wrap: wrap; align-items: center; gap: 0.45rem; margin-bottom: 0.35rem;">
              <button type="button" onclick="window.closeMatIoActiveOrder()" style="padding: 0.3rem 0.68rem; border-radius: 7px; font-size: 0.76rem; font-weight: 800; cursor: pointer; background: rgba(71,85,105,0.45); color: #e2e8f0; border: 1px solid rgba(100,116,139,0.5);">
                ${isLocalDraftOrder(order) ? '← Quay lại Tạo Order' : '← Danh sách Order'}
              </button>
              <span style="font-size: 1.06rem; font-weight: 900; color: #38bdf8;">🧾 ${escapeHtml(order.name)}</span>
              <span style="padding: 0.16rem 0.55rem; border-radius: 999px; font-size: 0.73rem; font-weight: 800; background: rgba(14,165,233,0.18); color: #38bdf8; border: 1px solid rgba(14,165,233,0.45);">🏭 ${escapeHtml(order.workcell || 'WCB')}</span>
              <span style="padding: 0.16rem 0.55rem; border-radius: 999px; font-size: 0.73rem; font-weight: 800; background: rgba(168,85,247,0.18); color: #c084fc; border: 1px solid rgba(168,85,247,0.45);">⚙️ CĐ: ${escapeHtml(order.stage || 'ASSEMBLY')}</span>
              <span style="padding: 0.16rem 0.6rem; border-radius: 999px; font-size: 0.73rem; font-weight: 800; background: ${stMeta.bg}; color: ${stMeta.color}; border: 1px solid ${stMeta.border};">${isLocalDraftOrder(order) ? '📝 Lưu Tạm (Chưa ghi nhận)' : stMeta.label}</span>
            </div>
            <div style="font-size: 0.78rem; color: #cbd5e1; line-height: 1.55;">
              ${order.line ? `📍 Line: <strong style="color:#38bdf8;">${escapeHtml(order.line)}</strong> • ` : ''}
              📅 Ngày/Ca: <strong style="color:#fde68a;">${escapeHtml(order.workDate || ws.workDate)} (${escapeHtml(order.shiftLabel || ws.shiftLabel)})</strong> •
              📦 Người nhận: <strong style="color:#f8fafc;">${escapeHtml(order.receiver || '—')}</strong> (${escapeHtml(order.receivedAt || '')})
              ${order.confirmedBy ? ` • ✅ Xác nhận: <strong style="color:#34d399;">${escapeHtml(order.confirmedBy)}</strong> (${escapeHtml(order.confirmedAt || '')})` : (activeAssignedGld ? ` • ⭐ GLD xác nhận: <strong style="color:#fbbf24;">${escapeHtml(activeAssignedGld)}</strong>` : '')}
              ${order.approvedBy ? ` • 🏆 Approval: <strong style="color:#34d399;">${escapeHtml(order.approvedBy)}</strong> (${escapeHtml(order.approvedAt || '')})` : ''}
              ${order.note ? `<div style="color:#94a3b8; font-size:0.75rem; margin-top:0.15rem;">📝 Ghi chú: ${escapeHtml(order.note)}</div>` : ''}
            </div>
          </div>

          <!-- THANH HÀNH ĐỘNG THEO VAI TRÒ & QUY TRÌNH -->
          <div style="display: flex; flex-wrap: wrap; gap: 0.45rem; align-items: center;">
            ${status === 'DRAFT' && (canReceive || admin) ? `
              <button id="btnMatIoCompleteSubmit" type="button" onclick="window.submitMatIoForConfirm('${escapeHtml(order.id)}')" style="padding: 0.46rem 0.9rem; min-height: 40px; border-radius: 9px; font-size: 0.8rem; font-weight: 900; cursor: pointer; background: linear-gradient(135deg, #d97706, #f59e0b); color: #fff; border: 1px solid #fbbf24;">
                📤 Hoàn Thành Nhập → Ghi Nhận &amp; Gửi GLD
              </button>
              <button id="btnMatIoSaveDraft" type="button" onclick="window.saveMatIoDraftOrder('${escapeHtml(order.id)}')" style="padding: 0.46rem 0.85rem; min-height: 40px; border-radius: 9px; font-size: 0.8rem; font-weight: 800; cursor: pointer; background: rgba(56,189,248,0.18); color: #38bdf8; border: 1px solid rgba(56,189,248,0.5);">
                💾 Lưu Tạm
              </button>
              <button id="btnMatIoCancelDraft" type="button" onclick="window.cancelMatIoDraftOrder('${escapeHtml(order.id)}')" style="padding: 0.46rem 0.85rem; min-height: 40px; border-radius: 9px; font-size: 0.8rem; font-weight: 800; cursor: pointer; background: rgba(239,68,68,0.18); color: #fca5a5; border: 1px solid rgba(239,68,68,0.5);">
                ❌ Hủy Phiếu
              </button>
            ` : ''}
            ${status === 'WAIT_CONFIRM' && canConfirm ? `
              <button type="button" onclick="window.confirmMatIoByLeader('${escapeHtml(order.id)}')" style="padding: 0.46rem 0.9rem; min-height: 40px; border-radius: 9px; font-size: 0.8rem; font-weight: 900; cursor: pointer; background: linear-gradient(135deg, #7c3aed, #9333ea); color: #fff; border: 1px solid #c084fc;">
                ✅ Leader/Group LD Xác Nhận
              </button>
            ` : ''}
            ${status === 'WAIT_APPROVAL' && canApprove ? `
              <button type="button" onclick="window.approveMatIoOrder('${escapeHtml(order.id)}')" style="padding: 0.46rem 0.9rem; min-height: 40px; border-radius: 9px; font-size: 0.8rem; font-weight: 900; cursor: pointer; background: linear-gradient(135deg, #059669, #10b981); color: #fff; border: 1px solid #34d399;">
                🏆 Phê Duyệt (Approval)
              </button>
            ` : ''}
            ${admin ? `
              <button type="button" onclick="window.toggleMatIoEditOrderMeta()" style="padding: 0.42rem 0.78rem; min-height: 40px; border-radius: 8px; font-size: 0.77rem; font-weight: 800; cursor: pointer; background: rgba(245,158,11,0.16); color: #fbbf24; border: 1px solid rgba(245,158,11,0.45);">
                ✏️ Sửa Phiếu (Admin)
              </button>
            ` : ''}
            <button type="button" onclick="window.copyMatIoItemsTable()" style="padding: 0.42rem 0.78rem; min-height: 40px; border-radius: 8px; font-size: 0.77rem; font-weight: 800; cursor: pointer; background: rgba(56,189,248,0.16); color: #38bdf8; border: 1px solid rgba(56,189,248,0.45);">
              📋 Copy Sheet
            </button>
            <button type="button" onclick="window.toggleGlobalSectionFullscreen('matIoActiveOrderCard', 'Internal Order: ${escapeHtml(order.name)}')" style="padding: 0.42rem 0.78rem; min-height: 40px; border-radius: 8px; font-size: 0.77rem; font-weight: 800; cursor: pointer; background: rgba(245,158,11,0.16); color: #fbbf24; border: 1px solid rgba(245,158,11,0.45);">
              ⛶ Toàn màn hình
            </button>
          </div>
        </div>

        <!-- ADMIN: FORM SỬA THÔNG TIN PHIẾU -->
        ${admin && IoState.editingOrderMeta ? `
          <div style="background: rgba(245,158,11,0.1); border: 1.5px solid rgba(245,158,11,0.5); border-radius: 11px; padding: 0.85rem; margin-bottom: 0.9rem;">
            <div style="font-size: 0.82rem; font-weight: 900; color: #fbbf24; margin-bottom: 0.55rem;">✏️ ADMIN CHỈNH SỬA THÔNG TIN INTERNAL ORDER</div>
            <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(170px, 1fr)); gap: 0.55rem; margin-bottom: 0.6rem;">
              <input type="text" value="${escapeHtml(IoState.editOrderName)}" oninput="window.setMatIoField('editOrderName', this.value)" placeholder="Tên Order" style="background: #0f172a; border: 1px solid rgba(245,158,11,0.5); border-radius: 7px; padding: 0.4rem 0.6rem; color: #f8fafc; font-size: 0.82rem; font-weight: 700;" />
              <select onchange="window.setMatIoField('editOrderWorkcell', this.value)" style="background: #0f172a; border: 1px solid rgba(245,158,11,0.5); border-radius: 7px; padding: 0.4rem 0.6rem; color: #f8fafc; font-size: 0.82rem;">
                ${WORKCELL_OPTIONS.map(w => `<option value="${w}" ${IoState.editOrderWorkcell === w ? 'selected' : ''}>${w}</option>`).join('')}
              </select>
              <select onchange="window.setMatIoField('editOrderStage', this.value)" style="background: #0f172a; border: 1px solid rgba(245,158,11,0.5); border-radius: 7px; padding: 0.4rem 0.6rem; color: #f8fafc; font-size: 0.82rem;">
                ${STAGE_OPTIONS.map(s => `<option value="${s}" ${IoState.editOrderStage === s ? 'selected' : ''}>${s}</option>`).join('')}
              </select>
              <input type="text" value="${escapeHtml(IoState.editOrderReceiver)}" oninput="window.setMatIoField('editOrderReceiver', this.value)" placeholder="Người nhận" style="background: #0f172a; border: 1px solid rgba(245,158,11,0.5); border-radius: 7px; padding: 0.4rem 0.6rem; color: #f8fafc; font-size: 0.82rem;" />
              <input type="text" value="${escapeHtml(IoState.editOrderNote)}" oninput="window.setMatIoField('editOrderNote', this.value)" placeholder="Ghi chú" style="background: #0f172a; border: 1px solid rgba(245,158,11,0.5); border-radius: 7px; padding: 0.4rem 0.6rem; color: #f8fafc; font-size: 0.82rem;" />
            </div>
            <div style="display: flex; gap: 0.45rem;">
              <button type="button" onclick="window.saveMatIoEditOrderMeta()" style="padding: 0.4rem 0.9rem; border-radius: 7px; font-size: 0.78rem; font-weight: 800; cursor: pointer; background: #059669; color: #fff; border: none;">💾 Lưu thay đổi</button>
              <button type="button" onclick="window.toggleMatIoEditOrderMeta()" style="padding: 0.4rem 0.8rem; border-radius: 7px; font-size: 0.78rem; cursor: pointer; background: rgba(100,116,139,0.4); color: #cbd5e1; border: none;">Hủy</button>
            </div>
          </div>
        ` : ''}

        <!-- KHUNG CHỤP / QUÉT TEM LABEL NVL (HIỂN THỊ KHI ĐANG NHẬN HOẶC ADMIN) -->
        ${canEditItemsNow ? `
          <div style="background: rgba(15,23,42,0.85); border: 1px solid rgba(16,185,129,0.42); border-radius: 12px; padding: 0.9rem 1rem; margin-bottom: 1rem;">
            <div style="display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 0.55rem; margin-bottom: 0.65rem;">
              <div>
                <div style="font-size: 0.88rem; font-weight: 900; color: #34d399;">📷 CHỤP / QUÉT TEM LABEL NVL NHẬN HÀNG (CHẶN TUYỆT ĐỐI TRÙNG RECID)</div>
                <div style="font-size: 0.73rem; color: #94a3b8;">Tự động nhận diện <strong>Art (Mã 1C)</strong>, <strong>Tên NVL/SFG</strong>, <strong>Date</strong>, <strong>Quantity</strong> &amp; <strong>RECID</strong>.</div>
              </div>
              <div style="display: flex; flex-wrap: wrap; gap: 0.45rem;">
                <label style="display: inline-flex; align-items: center; justify-content: center; gap: 0.35rem; padding: 0.5rem 0.95rem; min-height: 44px; border-radius: 9px; font-size: 0.82rem; font-weight: 900; cursor: pointer; background: linear-gradient(135deg, #059669, #10b981); color: #fff; border: 1px solid #34d399; box-shadow: 0 3px 10px rgba(16,185,129,0.3);">
                  📸 Chụp Camera ĐT
                  <input id="matIoNativeCamFallback" type="file" accept="image/*" capture="environment" onchange="window.handleMatIoLabelFile(this)" style="display: none;" />
                </label>
                <button type="button" onclick="window.toggleMatIoCamera()" style="padding: 0.5rem 0.9rem; min-height: 44px; border-radius: 9px; font-size: 0.8rem; font-weight: 800; cursor: pointer; background: ${IoState.isCamOpen && IoState.camMode === 'single' ? 'rgba(239,68,68,0.22)' : 'rgba(16,185,129,0.16)'}; color: ${IoState.isCamOpen && IoState.camMode === 'single' ? '#fca5a5' : '#34d399'}; border: 1px solid ${IoState.isCamOpen && IoState.camMode === 'single' ? '#ef4444' : 'rgba(16,185,129,0.5)'};">
                  ${IoState.isCamOpen && IoState.camMode === 'single' ? '⏹️ Đóng Camera Trực Tiếp' : '📷 Camera Trực Tiếp'}
                </button>
                <label style="display: inline-flex; align-items: center; justify-content: center; gap: 0.35rem; padding: 0.5rem 0.9rem; min-height: 44px; border-radius: 9px; font-size: 0.8rem; font-weight: 800; cursor: pointer; background: rgba(56,189,248,0.18); color: #38bdf8; border: 1px solid rgba(56,189,248,0.48);">
                  🖼️ Chọn Ảnh Thư Viện
                  <input id="matIoLabelFileInput" type="file" accept="image/*" onchange="window.handleMatIoLabelFile(this)" style="display: none;" />
                </label>
                <button id="btnMatIoBatchCamToggle" type="button" onclick="window.toggleMatIoBatchCamera()" style="padding: 0.5rem 0.95rem; min-height: 44px; border-radius: 9px; font-size: 0.8rem; font-weight: 900; cursor: pointer; background: ${IoState.isCamOpen && IoState.camMode === 'batch' ? 'rgba(239,68,68,0.24)' : 'linear-gradient(135deg, #4f46e5, #7c3aed)'}; color: ${IoState.isCamOpen && IoState.camMode === 'batch' ? '#fca5a5' : '#fff'}; border: 1px solid ${IoState.isCamOpen && IoState.camMode === 'batch' ? '#ef4444' : '#a78bfa'}; box-shadow: 0 3px 10px rgba(124,58,237,0.3);">
                  ${IoState.isCamOpen && IoState.camMode === 'batch' ? '⏹️ Đóng Camera Chụp Lô' : '📸 Chụp Nhiều Ảnh Tem (Lô)'}
                </button>
                <label id="btnMatIoBatchMultiLabel" style="display: inline-flex; align-items: center; justify-content: center; gap: 0.35rem; padding: 0.5rem 0.9rem; min-height: 44px; border-radius: 9px; font-size: 0.8rem; font-weight: 800; cursor: pointer; background: rgba(124,58,237,0.18); color: #c4b5fd; border: 1px solid rgba(167,139,250,0.5);">
                  📚 Chọn Nhiều Ảnh (Thư viện)
                  <input id="matIoBatchFilesInput" type="file" accept="image/*" multiple onchange="window.handleMatIoBatchFiles(this)" style="display: none;" />
                </label>
              </div>
            </div>

            ${IoState.isCamOpen && IoState.camMode === 'batch' ? `
              <div id="matIoBatchCamBox" style="margin-bottom: 0.8rem; background: #020617; border: 1.5px solid rgba(167,139,250,0.65); border-radius: 12px; padding: 0.7rem; max-width: 620px;">
                <div style="display: flex; align-items: center; justify-content: space-between; gap: 0.5rem; margin-bottom: 0.45rem;">
                  <div style="font-size: 0.8rem; font-weight: 900; color: #c4b5fd;">📸 CHỤP LIÊN TIẾP NHIỀU TEM WMS (${(IoState.batchCapturedQueue || []).length} ảnh đã chụp)</div>
                  <button type="button" onclick="window.toggleMatIoBatchCamera()" style="padding: 0.25rem 0.6rem; border-radius: 6px; font-size: 0.72rem; font-weight: 800; cursor: pointer; background: rgba(239,68,68,0.2); color: #fca5a5; border: 1px solid rgba(239,68,68,0.5);">⏹️ Đóng</button>
                </div>
                <video id="matIoCamVideo" autoplay playsinline muted style="width: 100%; max-height: 300px; border-radius: 9px; background: #000; object-fit: cover;"></video>
                <div style="margin-top: 0.55rem; display: flex; flex-wrap: wrap; justify-content: center; gap: 0.45rem;">
                  <button id="btnMatIoSnapBatchFrame" type="button" onclick="window.captureMatIoBatchFrame()" style="padding: 0.52rem 1.2rem; min-height: 44px; border-radius: 9px; font-size: 0.84rem; font-weight: 900; cursor: pointer; background: linear-gradient(135deg, #4f46e5, #7c3aed); color: #fff; border: 1px solid #a78bfa;">
                    📸 Chụp Thêm Tem (+1)
                  </button>
                  ${(IoState.batchCapturedQueue || []).length > 0 ? `
                    <button id="btnMatIoProcessBatchQueue" type="button" onclick="window.processMatIoBatchQueue()" style="padding: 0.52rem 1.2rem; min-height: 44px; border-radius: 9px; font-size: 0.84rem; font-weight: 900; cursor: pointer; background: linear-gradient(135deg, #059669, #10b981); color: #fff; border: 1px solid #34d399;">
                      🚀 Quét &amp; Nhận Diện Tất Cả (${IoState.batchCapturedQueue.length} ảnh)
                    </button>
                  ` : ''}
                  <button type="button" onclick="window.switchMatIoCamFacing()" style="padding: 0.48rem 0.85rem; min-height: 44px; border-radius: 9px; font-size: 0.78rem; font-weight: 800; cursor: pointer; background: rgba(56,189,248,0.16); color: #38bdf8; border: 1px solid rgba(56,189,248,0.45);">🔄 Đổi Camera</button>
                </div>
                ${(IoState.batchCapturedQueue || []).length > 0 ? `
                  <div style="margin-top: 0.6rem; padding-top: 0.55rem; border-top: 1px solid rgba(71,85,105,0.5);">
                    <div style="display: flex; align-items: center; justify-content: space-between; margin-bottom: 0.35rem;">
                      <span style="font-size: 0.73rem; font-weight: 800; color: #94a3b8;">Ảnh đã chụp chờ nhận diện (${IoState.batchCapturedQueue.length}):</span>
                      <button type="button" onclick="window.clearMatIoBatchQueue()" style="padding: 0.16rem 0.48rem; border-radius: 5px; font-size: 0.7rem; font-weight: 700; cursor: pointer; background: rgba(100,116,139,0.35); color: #cbd5e1; border: none;">🗑️ Xóa tất cả</button>
                    </div>
                    <div style="display: flex; flex-wrap: wrap; gap: 0.4rem;">
                      ${IoState.batchCapturedQueue.map((qItem, qIdx) => `
                        <div style="position: relative; width: 68px; height: 52px;">
                          <img src="${qItem.thumbDataUrl}" alt="Tem ${qIdx + 1}" style="width: 68px; height: 52px; object-fit: cover; border-radius: 6px; border: 1.5px solid #a78bfa;" />
                          <span style="position: absolute; bottom: 2px; left: 3px; background: rgba(2,6,23,0.82); color: #fff; font-size: 0.64rem; font-weight: 900; padding: 0 3px; border-radius: 3px;">#${qIdx + 1}</span>
                          <button type="button" onclick="window.removeMatIoBatchQueueItem(${qIdx})" title="Xóa ảnh này" style="position: absolute; top: -5px; right: -5px; width: 18px; height: 18px; border-radius: 999px; background: #ef4444; color: #fff; border: none; font-size: 0.65rem; font-weight: 900; cursor: pointer; line-height: 1;">✕</button>
                        </div>
                      `).join('')}
                    </div>
                  </div>
                ` : ''}
              </div>
            ` : ''}

            ${IoState.batchScanStatus ? `
              <div id="matIoBatchProgressBanner" style="padding: 0.65rem 0.85rem; border-radius: 9px; background: rgba(124,58,237,0.16); border: 1.5px solid rgba(167,139,250,0.55); color: #ddd6fe; font-weight: 800; font-size: 0.8rem; margin-bottom: 0.65rem;">
                ⏳ ${escapeHtml(IoState.batchScanStatus)}
              </div>
            ` : ''}

            ${Array.isArray(IoState.batchScanResults) && IoState.batchScanResults.length > 0 ? `
              <div id="matIoBatchResultsBox" style="padding: 0.7rem 0.85rem; border-radius: 10px; background: rgba(15,23,42,0.92); border: 1px solid rgba(167,139,250,0.45); margin-bottom: 0.7rem;">
                <div style="display: flex; align-items: center; justify-content: space-between; gap: 0.5rem; margin-bottom: 0.45rem;">
                  <div style="font-size: 0.78rem; font-weight: 900; color: #c4b5fd;">📚 KẾT QUẢ QUÉT LÔ NHIỀU ẢNH TEM WMS (${IoState.batchScanResults.length} ảnh)</div>
                  <button type="button" onclick="window.clearMatIoBatchResults()" style="padding: 0.22rem 0.55rem; border-radius: 6px; font-size: 0.71rem; font-weight: 800; cursor: pointer; background: rgba(100,116,139,0.35); color: #cbd5e1; border: none;">✕ Đóng</button>
                </div>
                <div style="display: flex; flex-direction: column; gap: 0.32rem; max-height: 190px; overflow-y: auto;">
                  ${IoState.batchScanResults.map((br, bIdx) => {
                    const color = br.status === 'ADDED' ? '#34d399' : (br.status === 'DUP' ? '#f87171' : '#fbbf24');
                    const icon = br.status === 'ADDED' ? '✅' : (br.status === 'DUP' ? '⛔' : '⚠️');
                    return `
                      <div style="display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 0.4rem; padding: 0.35rem 0.55rem; border-radius: 7px; background: rgba(30,41,59,0.65); border: 1px solid rgba(71,85,105,0.5); font-size: 0.74rem;">
                        <div style="display: flex; align-items: center; gap: 0.45rem; flex: 1 1 220px;">
                          ${br.thumbDataUrl ? `<img src="${br.thumbDataUrl}" style="width: 34px; height: 26px; object-fit: cover; border-radius: 4px; border: 1px solid ${color};" />` : ''}
                          <div>
                            <span style="color: ${color}; font-weight: 900;">${icon} ${escapeHtml(br.fileName || ('Ảnh ' + (bIdx + 1)))}</span>
                            <span style="color: #cbd5e1; margin-left: 0.35rem;">${escapeHtml(br.message || '')}</span>
                          </div>
                        </div>
                        ${br.status === 'REVIEW' ? `
                          <button type="button" onclick="window.loadMatIoBatchResultToDraft(${bIdx})" style="padding: 0.24rem 0.58rem; border-radius: 6px; font-size: 0.72rem; font-weight: 800; cursor: pointer; background: rgba(245,158,11,0.22); color: #fbbf24; border: 1px solid rgba(245,158,11,0.5);">✏️ Nạp vào form sửa</button>
                        ` : ''}
                      </div>
                    `;
                  }).join('')}
                </div>
              </div>
            ` : ''}

            ${IoState.isCamOpen && IoState.camMode === 'single' ? `
              <div style="margin-bottom: 0.75rem; background: #020617; border: 1.5px solid rgba(16,185,129,0.55); border-radius: 10px; padding: 0.55rem; text-align: center; max-width: 500px;">
                <video id="matIoCamVideo" autoplay playsinline muted style="width: 100%; max-height: 270px; border-radius: 8px; background: #000; object-fit: cover;"></video>
                <div style="margin-top: 0.5rem; display: flex; flex-wrap: wrap; justify-content: center; gap: 0.45rem;">
                  <button type="button" onclick="window.captureMatIoCamFrame()" style="padding: 0.48rem 1.15rem; min-height: 42px; border-radius: 9px; font-size: 0.82rem; font-weight: 900; cursor: pointer; background: linear-gradient(135deg, #059669, #10b981); color: #fff; border: 1px solid #34d399;">📸 Chụp &amp; Đọc Tem Ngay</button>
                  <button type="button" onclick="window.switchMatIoCamFacing()" style="padding: 0.48rem 0.85rem; min-height: 42px; border-radius: 9px; font-size: 0.78rem; font-weight: 800; cursor: pointer; background: rgba(56,189,248,0.16); color: #38bdf8; border: 1px solid rgba(56,189,248,0.45);">🔄 Đổi Camera</button>
                </div>
              </div>
            ` : ''}

            ${IoState.isScanning ? `
              <div style="padding: 0.7rem; border-radius: 9px; background: rgba(56,189,248,0.12); border: 1px solid rgba(56,189,248,0.4); color: #38bdf8; font-weight: 800; font-size: 0.82rem; margin-bottom: 0.65rem;">
                ⏳ Đang nhận diện QR &amp; chữ trên tem nhãn...
              </div>
            ` : ''}

            ${dupHit ? `
              <div id="matIoDupRecidBlockBanner" style="padding: 0.65rem 0.85rem; border-radius: 9px; background: rgba(239,68,68,0.2); border: 1.5px solid #ef4444; color: #fecaca; font-size: 0.82rem; font-weight: 900; margin-bottom: 0.65rem;">
                ⛔ KHÔNG THỂ XÁC NHẬN — TRÙNG RECID "${escapeHtml(IoState.draftRecid)}"! Tem này đã tồn tại trong Internal Order "${escapeHtml(dupHit.orderName)}" (Art: ${escapeHtml(dupHit.item.artCode)}, SL: ${formatNumber(dupHit.item.quantity)}). Nguyên tắc RECID không được trùng nhau!
              </div>
            ` : ''}

            <div style="display: flex; flex-wrap: wrap; gap: 0.8rem; align-items: flex-start;">
              ${IoState.draftThumbUrl ? `
                <div style="flex: 0 0 135px;">
                  <img src="${IoState.draftThumbUrl}" alt="Tem label" style="width: 135px; height: 100px; object-fit: cover; border-radius: 9px; border: 1.5px solid ${dupHit ? '#ef4444' : '#34d399'};" />
                  <div style="font-size: 0.68rem; color: #34d399; font-weight: 700; margin-top: 0.2rem;">${escapeHtml(IoState.draftScanSource || 'Ảnh tem')}</div>
                </div>
              ` : ''}

              <div style="flex: 1 1 340px; display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 150px), 1fr)); gap: 0.5rem;">
                <div>
                  <label style="display: block; font-size: 0.72rem; font-weight: 800; color: #38bdf8; margin-bottom: 0.18rem;">Art (Mã 1C Code) *</label>
                  <input type="text" id="matIoDraftArtInput" value="${escapeHtml(IoState.draftArtCode)}" oninput="window.handleMatIoDraftArtInput(this.value)" placeholder="VD: 000026893" style="width: 100%; box-sizing: border-box; min-height: 40px; background: rgba(15,23,42,0.96); border: 1.5px solid rgba(56,189,248,0.5); border-radius: 8px; padding: 0.38rem 0.6rem; color: #38bdf8; font-family: monospace; font-weight: 900; font-size: 0.85rem;" />
                </div>
                <div style="grid-column: span 2;">
                  <label style="display: block; font-size: 0.72rem; font-weight: 800; color: #f8fafc; margin-bottom: 0.18rem;">Tên NVL / SFG (Nomenclature) *</label>
                  <input type="text" id="matIoDraftNomenInput" value="${escapeHtml(IoState.draftNomenclature)}" oninput="window.setMatIoField('draftNomenclature', this.value)" placeholder="Tự động điền từ tem hoặc 1C..." style="width: 100%; box-sizing: border-box; min-height: 40px; background: rgba(15,23,42,0.96); border: 1px solid rgba(100,116,139,0.5); border-radius: 8px; padding: 0.38rem 0.6rem; color: #f8fafc; font-weight: 700; font-size: 0.81rem;" />
                </div>
                <div>
                  <label style="display: block; font-size: 0.72rem; font-weight: 800; color: #cbd5e1; margin-bottom: 0.18rem;">Date (Ngày tem)</label>
                  <input type="text" id="matIoDraftDateInput" value="${escapeHtml(IoState.draftDate)}" oninput="window.setMatIoField('draftDate', this.value)" placeholder="19.12.2026" style="width: 100%; box-sizing: border-box; min-height: 40px; background: rgba(15,23,42,0.96); border: 1px solid rgba(100,116,139,0.5); border-radius: 8px; padding: 0.38rem 0.6rem; color: #fde68a; font-family: monospace; font-weight: 700; font-size: 0.83rem;" />
                </div>
                <div>
                  <label style="display: block; font-size: 0.72rem; font-weight: 800; color: #34d399; margin-bottom: 0.18rem;">Quantity *</label>
                  <input type="number" step="any" id="matIoDraftQtyInput" value="${escapeHtml(IoState.draftQuantity)}" oninput="window.setMatIoField('draftQuantity', this.value)" placeholder="4" style="width: 100%; box-sizing: border-box; min-height: 40px; background: rgba(15,23,42,0.96); border: 1.5px solid rgba(16,185,129,0.5); border-radius: 8px; padding: 0.38rem 0.6rem; color: #34d399; font-family: monospace; font-weight: 900; font-size: 0.86rem;" />
                </div>
                <div>
                  <label style="display: block; font-size: 0.72rem; font-weight: 800; color: ${dupHit ? '#f87171' : '#94a3b8'}; margin-bottom: 0.18rem;">RECID (Duy nhất — Không trùng)</label>
                  <input type="text" id="matIoDraftRecidInput" value="${escapeHtml(IoState.draftRecid)}" oninput="window.handleMatIoDraftRecidInput(this.value)" placeholder="4004000557086" style="width: 100%; box-sizing: border-box; min-height: 40px; background: rgba(15,23,42,0.96); border: 1.5px solid ${dupHit ? '#ef4444' : 'rgba(100,116,139,0.5)'}; border-radius: 8px; padding: 0.38rem 0.6rem; color: ${dupHit ? '#fca5a5' : '#cbd5e1'}; font-family: monospace; font-size: 0.82rem;" />
                </div>
              </div>
            </div>

            <div style="display: flex; flex-wrap: wrap; gap: 0.5rem; margin-top: 0.7rem;">
              <button
                type="button"
                id="btnConfirmAddMatIoItem"
                ${dupHit ? 'disabled' : ''}
                onclick="window.confirmAddMatIoItem()"
                style="padding: 0.52rem 1.2rem; min-height: 42px; border-radius: 9px; font-size: 0.84rem; font-weight: 900; ${dupHit ? 'background: rgba(100,116,139,0.35); color: #94a3b8; border: 1px solid rgba(100,116,139,0.4); cursor: not-allowed;' : 'background: linear-gradient(135deg, #0284c7, #2563eb); color: #fff; border: 1px solid #38bdf8; cursor: pointer;'}"
              >
                ${dupHit ? '⛔ Bị Chặn Do Trùng RECID' : '✅ Xác Nhận & Lưu Vào Internal Order'}
              </button>
              ${(IoState.draftArtCode || IoState.draftThumbUrl || IoState.draftRecid) ? `
                <button type="button" onclick="window.clearMatIoDraft()" style="padding: 0.52rem 0.85rem; min-height: 42px; border-radius: 9px; font-size: 0.79rem; font-weight: 700; cursor: pointer; background: rgba(71,85,105,0.45); color: #cbd5e1; border: 1px solid rgba(100,116,139,0.5);">↺ Xóa nháp</button>
              ` : ''}
            </div>
          </div>
        ` : ''}

        <!-- BẢNG DANH SÁCH NVL ĐÃ XÁC NHẬN NHẬN — GỘP THEO MÃ 1C & TỔNG SỐ LƯỢNG (KHÔNG TÍNH THEO SỐ LẦN CHỤP) -->
        ${(() => {
          const groupMap = new Map();
          filteredItems.forEach(it => {
            const artKey = padCode9(it.artCode) || String(it.artCode || it.nomenclature || it.id || '').trim().toUpperCase();
            if (!groupMap.has(artKey)) {
              groupMap.set(artKey, {
                artKey,
                artCode: padCode9(it.artCode) || it.artCode || '',
                nomenclature: it.nomenclature || '',
                thumbDataUrl: it.thumbDataUrl || '',
                totalQty: 0,
                dates: [],
                receivers: [],
                latestReceivedAt: it.receivedAt || '',
                entries: []
              });
            }
            const g = groupMap.get(artKey);
            if (!g.nomenclature && it.nomenclature) g.nomenclature = it.nomenclature;
            if (!g.thumbDataUrl && it.thumbDataUrl) g.thumbDataUrl = it.thumbDataUrl;
            g.totalQty += Number(it.quantity) || 0;
            if (it.labelDate && !g.dates.includes(it.labelDate)) g.dates.push(it.labelDate);
            const rcv = it.receivedBy || order.receiver || '';
            if (rcv && !g.receivers.includes(rcv)) g.receivers.push(rcv);
            if (it.receivedAt && (!g.latestReceivedAt || String(it.receivedAt) > String(g.latestReceivedAt))) {
              g.latestReceivedAt = it.receivedAt;
            }
            g.entries.push(it);
          });
          const groupedRows = Array.from(groupMap.values());
          const canModifyRows = admin || (status === 'DRAFT' && canReceive);

          return `
            <div style="display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 0.55rem; margin-bottom: 0.55rem;">
              <div style="display: flex; flex-wrap: wrap; align-items: center; gap: 0.5rem; font-size: 0.82rem; font-weight: 800; color: #f8fafc;">
                <span>📋 DANH SÁCH NVL ĐÃ XÁC NHẬN NHẬN THEO MÃ (${groupedRows.length} mã 1C)</span>
                <span style="background: rgba(16,185,129,0.16); color: #34d399; border: 1px solid rgba(16,185,129,0.4); padding: 0.14rem 0.55rem; border-radius: 999px; font-family: monospace;">Tổng SL: ${formatNumber(totalQty)}</span>
              </div>
              <input type="text" value="${escapeHtml(IoState.itemListQuery)}" oninput="window.handleMatIoItemSearch(this.value)" placeholder="🔍 Tìm Art, tên NVL, RECID..." style="background: rgba(15,23,42,0.95); border: 1px solid rgba(100,116,139,0.5); border-radius: 8px; padding: 0.36rem 0.7rem; color: #f8fafc; font-size: 0.78rem; min-width: 210px;" />
            </div>

            <div style="max-height: 54vh; overflow: auto; -webkit-overflow-scrolling: touch; border: 1px solid rgba(51,65,85,0.8); border-radius: 10px;">
              <table id="matIoItemsTable" style="width: 100%; border-collapse: separate; border-spacing: 0; font-size: 0.78rem;">
                <thead>
                  <tr style="background: #1e293b;">
                    <th style="position: sticky; top: 0; z-index: 8; background: #1e293b; padding: 0.54rem 0.45rem; text-align: center; color: #94a3b8; border-bottom: 1.5px solid rgba(56,189,248,0.4); width: 38px;">STT</th>
                    <th style="position: sticky; top: 0; z-index: 8; background: #1e293b; padding: 0.54rem 0.45rem; text-align: center; color: #94a3b8; border-bottom: 1.5px solid rgba(56,189,248,0.4); width: 60px;">Ảnh</th>
                    <th style="position: sticky; top: 0; z-index: 8; background: #1e293b; padding: 0.54rem 0.55rem; text-align: left; color: #38bdf8; border-bottom: 1.5px solid rgba(56,189,248,0.4); width: 108px;">Art (Mã 1C)</th>
                    <th style="position: sticky; top: 0; z-index: 8; background: #1e293b; padding: 0.54rem 0.6rem; text-align: left; color: #f8fafc; border-bottom: 1.5px solid rgba(56,189,248,0.4); min-width: 210px;">Tên NVL / SFG (Nomenclature)</th>
                    <th style="position: sticky; top: 0; z-index: 8; background: #1e293b; padding: 0.54rem 0.55rem; text-align: right; color: #34d399; border-bottom: 1.5px solid rgba(56,189,248,0.4); width: 92px;">Tổng SL</th>
                    <th style="position: sticky; top: 0; z-index: 8; background: #1e293b; padding: 0.54rem 0.5rem; text-align: center; color: #fde68a; border-bottom: 1.5px solid rgba(56,189,248,0.4); width: 96px;">Date</th>
                    <th style="position: sticky; top: 0; z-index: 8; background: #1e293b; padding: 0.54rem 0.55rem; text-align: left; color: #cbd5e1; border-bottom: 1.5px solid rgba(56,189,248,0.4); min-width: 155px;">RECID (Chống trùng)</th>
                    <th style="position: sticky; top: 0; z-index: 8; background: #1e293b; padding: 0.54rem 0.55rem; text-align: left; color: #38bdf8; border-bottom: 1.5px solid rgba(56,189,248,0.4); min-width: 115px;">Người nhận</th>
                    <th style="position: sticky; top: 0; z-index: 8; background: #1e293b; padding: 0.54rem 0.55rem; text-align: left; color: #fbbf24; border-bottom: 1.5px solid rgba(56,189,248,0.4); min-width: 135px;">Người xác nhận / Tình trạng</th>
                    <th style="position: sticky; top: 0; z-index: 8; background: #1e293b; padding: 0.54rem 0.55rem; text-align: left; color: #34d399; border-bottom: 1.5px solid rgba(56,189,248,0.4); min-width: 125px;">Approval</th>
                    <th style="position: sticky; top: 0; z-index: 8; background: #1e293b; padding: 0.54rem 0.5rem; text-align: left; color: #94a3b8; border-bottom: 1.5px solid rgba(56,189,248,0.4); width: 125px;">Thời gian nhận</th>
                  </tr>
                </thead>
                <tbody>
                  ${groupedRows.length === 0 ? `
                    <tr><td colspan="11" style="padding: 1.5rem; text-align: center; color: #94a3b8;">Chưa có mã NVL nào trong Internal Order này.</td></tr>
                  ` : groupedRows.map((g, idx) => {
                    const editingEntry = admin ? g.entries.find(e => e.id === IoState.editingItemId) : null;
                    const editRowHtml = editingEntry ? `
                      <tr style="background: rgba(245,158,11,0.12); border-bottom: 1px solid rgba(245,158,11,0.5);">
                        <td style="padding: 0.45rem; text-align: center; color: #fbbf24;">✏️</td>
                        <td style="padding: 0.35rem; text-align: center;">${editingEntry.thumbDataUrl ? `<img src="${editingEntry.thumbDataUrl}" style="width:46px;height:34px;object-fit:cover;border-radius:4px;"/>` : '—'}</td>
                        <td style="padding: 0.35rem;"><input type="text" value="${escapeHtml(IoState.editItemArt)}" oninput="window.setMatIoField('editItemArt', this.value)" style="width:95px;background:#0f172a;border:1px solid #fbbf24;color:#38bdf8;border-radius:5px;padding:0.25rem;font-family:monospace;font-size:0.76rem;"/></td>
                        <td style="padding: 0.35rem;"><input type="text" value="${escapeHtml(IoState.editItemNomen)}" oninput="window.setMatIoField('editItemNomen', this.value)" style="width:100%;background:#0f172a;border:1px solid #fbbf24;color:#f8fafc;border-radius:5px;padding:0.25rem;font-size:0.76rem;"/></td>
                        <td style="padding: 0.35rem;"><input type="number" step="any" value="${escapeHtml(IoState.editItemQty)}" oninput="window.setMatIoField('editItemQty', this.value)" style="width:74px;background:#0f172a;border:1px solid #fbbf24;color:#34d399;border-radius:5px;padding:0.25rem;font-family:monospace;font-size:0.76rem;text-align:right;"/></td>
                        <td style="padding: 0.35rem;"><input type="text" value="${escapeHtml(IoState.editItemDate)}" oninput="window.setMatIoField('editItemDate', this.value)" style="width:82px;background:#0f172a;border:1px solid #fbbf24;color:#fde68a;border-radius:5px;padding:0.25rem;font-family:monospace;font-size:0.75rem;"/></td>
                        <td style="padding: 0.35rem;"><input type="text" value="${escapeHtml(IoState.editItemRecid)}" oninput="window.setMatIoField('editItemRecid', this.value)" style="width:125px;background:#0f172a;border:1px solid #fbbf24;color:#cbd5e1;border-radius:5px;padding:0.25rem;font-family:monospace;font-size:0.75rem;"/></td>
                        <td colspan="3" style="padding: 0.35rem; color: #fde68a; font-size: 0.72rem;">Admin đang chỉnh sửa mã / RECID này...</td>
                        <td style="padding: 0.35rem; text-align: center; white-space: nowrap;">
                          <button type="button" onclick="window.saveMatIoEditItem('${escapeHtml(editingEntry.id)}')" style="background:#059669;color:#fff;border:none;border-radius:5px;padding:0.28rem 0.55rem;font-size:0.74rem;cursor:pointer;margin-right:0.25rem;">💾 Lưu</button>
                          <button type="button" onclick="window.cancelMatIoEditItem()" style="background:rgba(100,116,139,0.5);color:#fff;border:none;border-radius:5px;padding:0.28rem 0.5rem;font-size:0.74rem;cursor:pointer;">✕</button>
                        </td>
                      </tr>
                    ` : '';

                    const recidPillsHtml = g.entries.map(e => `
                      <div style="display: flex; align-items: center; justify-content: space-between; gap: 0.3rem; padding: 0.14rem 0.38rem; margin-bottom: 0.16rem; border-radius: 5px; background: rgba(15,23,42,0.75); border: 1px solid rgba(100,116,139,0.35); font-family: monospace; font-size: 0.71rem;">
                        <span style="color: #cbd5e1;">${escapeHtml(e.recid || '—')} <strong style="color:#34d399;">(${formatNumber(e.quantity)})</strong></span>
                        ${canModifyRows ? `
                          <span style="display: inline-flex; gap: 0.18rem;">
                            ${admin ? `<button type="button" onclick="window.startMatIoEditItem('${escapeHtml(e.id)}')" title="Admin sửa RECID / SL này" style="background: rgba(245,158,11,0.18); color: #fbbf24; border: 1px solid rgba(245,158,11,0.4); border-radius: 4px; padding: 0.08rem 0.28rem; font-size: 0.66rem; cursor: pointer;">✏️</button>` : ''}
                            <button type="button" onclick="window.deleteMatIoItem('${escapeHtml(e.id)}')" title="Xóa RECID này" style="background: rgba(239,68,68,0.18); color: #f87171; border: 1px solid rgba(239,68,68,0.4); border-radius: 4px; padding: 0.08rem 0.28rem; font-size: 0.66rem; cursor: pointer;">🗑️</button>
                          </span>
                        ` : ''}
                      </div>
                    `).join('');

                    return `
                      <tr style="border-bottom: 1px solid rgba(51,65,85,0.45); background: ${idx % 2 === 0 ? 'rgba(15,23,42,0.52)' : 'rgba(30,41,59,0.3)'};">
                        <td style="padding: 0.48rem 0.45rem; text-align: center; color: #94a3b8; font-weight: 700;">${idx + 1}</td>
                        <td style="padding: 0.32rem 0.45rem; text-align: center;">${g.thumbDataUrl ? `<img src="${g.thumbDataUrl}" alt="Tem" style="width: 48px; height: 36px; object-fit: cover; border-radius: 5px; border: 1px solid rgba(148,163,184,0.4);" />` : '—'}</td>
                        <td style="padding: 0.48rem 0.55rem; font-family: monospace; font-weight: 900; color: #38bdf8; font-size: 0.82rem;">${escapeHtml(g.artCode)}</td>
                        <td style="padding: 0.48rem 0.6rem; color: #f8fafc; font-weight: 600;">${escapeHtml(g.nomenclature || '')}</td>
                        <td style="padding: 0.48rem 0.55rem; text-align: right; font-family: monospace; font-weight: 900; color: #34d399; font-size: 0.92rem;">${formatNumber(g.totalQty)}</td>
                        <td style="padding: 0.48rem 0.5rem; text-align: center; font-family: monospace; color: #fde68a; font-size: 0.74rem;">${g.dates.length > 0 ? g.dates.map(d => escapeHtml(d)).join('<br/>') : '—'}</td>
                        <td style="padding: 0.4rem 0.5rem;">${recidPillsHtml}</td>
                        <td style="padding: 0.48rem 0.55rem; color: #e2e8f0; font-size: 0.74rem; font-weight: 700;">${escapeHtml(g.receivers.join(', ') || order.receiver || '—')}</td>
                        <td style="padding: 0.48rem 0.55rem;">${confirmColHtml}</td>
                        <td style="padding: 0.48rem 0.55rem;">${approvalColHtml}</td>
                        <td style="padding: 0.48rem 0.5rem; color: #94a3b8; font-size: 0.72rem;">${escapeHtml(g.latestReceivedAt || '')}</td>
                      </tr>
                      ${editRowHtml}
                    `;
                  }).join('')}
                </tbody>
              </table>
            </div>
          `;
        })()}
      </div>
    `;
  }

  /* ========================================================================
   * MAIN RENDER: SUB-TAB 6 — QUẢN LÝ INTERNAL ORDER
   * ======================================================================== */
  function renderMaterialInternalOrderSection(subTabBarHtml) {
    if (!IoState.loaded && !IoState.loading) {
      loadAllFromServer(false);
    }

    const admin = isAdminUser();
    const canReceive = hasIoRole('receiver');
    const orders = Array.isArray(IoState.orders) ? IoState.orders : [];
    const draftOrders = Array.isArray(IoState.draftOrders) ? IoState.draftOrders : [];
    const activeOrder = IoState.activeOrderId ? findAnyOrderById(IoState.activeOrderId) : null;

    // Đếm tổng hợp theo tình trạng
    const cntDraft = orders.filter(o => normalizeOrderStatus(o) === 'DRAFT').length;
    const cntWaitConfirm = orders.filter(o => normalizeOrderStatus(o) === 'WAIT_CONFIRM').length;
    const cntWaitApproval = orders.filter(o => normalizeOrderStatus(o) === 'WAIT_APPROVAL').length;
    const cntApproved = orders.filter(o => normalizeOrderStatus(o) === 'APPROVED').length;
    const pendingRoleReqs = ((IoState.rolesData && IoState.rolesData.requests) || []).filter(r => r && r.status === 'PENDING');

    const tabBtn = (key, label, highlight = false) => {
      const active = !activeOrder && IoState.viewTab === key;
      const style = active
        ? 'background: linear-gradient(135deg, #0284c7, #2563eb); color: #fff; border: 1px solid #38bdf8;'
        : (highlight
          ? 'background: rgba(245,158,11,0.18); color: #fbbf24; border: 1px solid rgba(245,158,11,0.55);'
          : 'background: rgba(30,41,59,0.85); color: #cbd5e1; border: 1px solid rgba(100,116,139,0.45);');
      return `<button type="button" onclick="window.setMatIoViewTab('${key}')" style="padding: 0.46rem 0.9rem; min-height: 40px; border-radius: 9px; font-size: 0.8rem; font-weight: 800; cursor: pointer; ${style}">${label}</button>`;
    };

    let mainBodyHtml = '';

    if (activeOrder) {
      mainBodyHtml = renderActiveOrderView(activeOrder);
    }
    // ------------------------------------------------------------------
    // VIEW 1: TỔNG QUAN TÌNH TRẠNG INTERNAL ORDER THEO NGÀY / CA LÀM VIỆC
    // ------------------------------------------------------------------
    else if (IoState.viewTab === 'overview') {
      const shiftMap = new Map();
      let grandItems = 0;
      let grandQty = 0;

      orders.forEach(o => {
        const ws = computeWorkDateAndShift(o.receivedAt);
        const workDate = o.workDate || ws.workDate;
        const shift = o.shift || ws.shift;
        const shiftLabel = o.shiftLabel || ws.shiftLabel;
        const key = `${workDate}|${shift}`;
        let row = shiftMap.get(key);
        if (!row) {
          row = { key, workDate, shift, shiftLabel, total: 0, draft: 0, waitConfirm: 0, waitApproval: 0, approved: 0, totalItems: 0, totalQty: 0 };
          shiftMap.set(key, row);
        }
        const st = normalizeOrderStatus(o);
        row.total += 1;
        if (st === 'DRAFT') row.draft += 1;
        else if (st === 'WAIT_CONFIRM') row.waitConfirm += 1;
        else if (st === 'WAIT_APPROVAL') row.waitApproval += 1;
        else if (st === 'APPROVED') row.approved += 1;

        const oItems = Array.isArray(o.items) ? o.items : [];
        const oUniqueArts = new Set(oItems.map(it => padCode9(it.artCode) || String(it.artCode || it.nomenclature || it.id || '').trim())).size;
        const oQty = oItems.reduce((acc, it) => acc + (Number(it.quantity) || 0), 0);
        row.totalItems += oUniqueArts;
        row.totalQty += oQty;
        grandItems += oUniqueArts;
        grandQty += oQty;
      });

      const shiftRows = Array.from(shiftMap.values()).sort((a, b) => {
        if (a.workDate !== b.workDate) return b.workDate.localeCompare(a.workDate);
        return a.shift === 'NIGHT' ? -1 : 1;
      });

      mainBodyHtml = `
        <div id="matIoOverviewCard" data-fs-section="Tổng Quan Internal Order Theo Ngày & Ca" style="background: linear-gradient(135deg, rgba(15,23,42,0.96), rgba(30,41,59,0.92)); border: 1px solid rgba(56,189,248,0.35); border-radius: 14px; padding: 1rem 1.15rem;">
          <div style="display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 0.6rem; margin-bottom: 0.85rem;">
            <div>
              <div style="font-size: 0.98rem; font-weight: 900; color: #38bdf8;">📊 TỔNG THỂ TÌNH TRẠNG INTERNAL ORDER THEO NGÀY &amp; CA LÀM VIỆC</div>
              <div style="font-size: 0.75rem; color: #94a3b8;">Quy chuẩn ca: <strong>Ca Ngày (08:00–19:59)</strong> • <strong>Ca Đêm (20:00–07:59 hôm sau)</strong>. Bấm vào từng dòng Ngày/Ca để xem danh sách phiếu tương ứng.</div>
            </div>
            <button type="button" onclick="window.toggleGlobalSectionFullscreen('matIoOverviewCard', 'Tổng Quan Internal Order Theo Ngày & Ca')" style="padding: 0.4rem 0.8rem; border-radius: 8px; font-size: 0.77rem; font-weight: 800; cursor: pointer; background: rgba(245,158,11,0.16); color: #fbbf24; border: 1px solid rgba(245,158,11,0.45);">⛶ Toàn màn hình</button>
          </div>

          <!-- THẺ KPI TỔNG THỂ THEO TÌNH TRẠNG -->
          <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(165px, 1fr)); gap: 0.6rem; margin-bottom: 0.95rem;">
            <div onclick="window.jumpMatIoToListWithStatus('DRAFT')" style="cursor:pointer; background: rgba(56,189,248,0.12); border: 1px solid rgba(56,189,248,0.4); border-radius: 10px; padding: 0.65rem 0.8rem;">
              <div style="font-size: 0.72rem; font-weight: 800; color: #38bdf8;">⏳ ĐANG NHẬN</div>
              <div style="font-size: 1.25rem; font-weight: 900; color: #f8fafc; font-family: monospace;">${cntDraft} phiếu</div>
            </div>
            <div onclick="window.jumpMatIoToListWithStatus('WAIT_CONFIRM')" style="cursor:pointer; background: rgba(245,158,11,0.14); border: 1px solid rgba(245,158,11,0.45); border-radius: 10px; padding: 0.65rem 0.8rem;">
              <div style="font-size: 0.72rem; font-weight: 800; color: #fbbf24;">🟡 CHỜ XÁC NHẬN (LD)</div>
              <div style="font-size: 1.25rem; font-weight: 900; color: #f8fafc; font-family: monospace;">${cntWaitConfirm} phiếu</div>
            </div>
            <div onclick="window.jumpMatIoToListWithStatus('WAIT_APPROVAL')" style="cursor:pointer; background: rgba(168,85,247,0.14); border: 1px solid rgba(168,85,247,0.45); border-radius: 10px; padding: 0.65rem 0.8rem;">
              <div style="font-size: 0.72rem; font-weight: 800; color: #c084fc;">🟣 CHỜ APPROVAL</div>
              <div style="font-size: 1.25rem; font-weight: 900; color: #f8fafc; font-family: monospace;">${cntWaitApproval} phiếu</div>
            </div>
            <div onclick="window.jumpMatIoToListWithStatus('APPROVED')" style="cursor:pointer; background: rgba(16,185,129,0.14); border: 1px solid rgba(16,185,129,0.45); border-radius: 10px; padding: 0.65rem 0.8rem;">
              <div style="font-size: 0.72rem; font-weight: 800; color: #34d399;">🟢 ĐÃ APPROVAL</div>
              <div style="font-size: 1.25rem; font-weight: 900; color: #f8fafc; font-family: monospace;">${cntApproved} phiếu</div>
            </div>
            <div style="background: rgba(15,23,42,0.8); border: 1px solid rgba(71,85,105,0.55); border-radius: 10px; padding: 0.65rem 0.8rem;">
              <div style="font-size: 0.72rem; font-weight: 800; color: #94a3b8;">📦 TỔNG TEM / TỔNG SL</div>
              <div style="font-size: 1.05rem; font-weight: 900; color: #fde68a; font-family: monospace; margin-top: 0.15rem;">${formatNumber(grandItems)} tem • ${formatNumber(grandQty)}</div>
            </div>
          </div>

          <!-- BẢNG TỔNG HỢP THEO NGÀY x CA (ĐÓNG BĂNG TIÊU ĐỀ CỘT) -->
          <div style="max-height: 52vh; overflow: auto; -webkit-overflow-scrolling: touch; border: 1px solid rgba(51,65,85,0.8); border-radius: 10px;">
            <table id="matIoShiftSummaryTable" style="width: 100%; border-collapse: separate; border-spacing: 0; font-size: 0.81rem;">
              <thead>
                <tr style="background: #1e293b;">
                  <th style="position: sticky; top: 0; z-index: 8; background: #1e293b; padding: 0.56rem 0.65rem; text-align: left; color: #f8fafc; border-bottom: 1.5px solid rgba(56,189,248,0.4);">Ngày Làm Việc</th>
                  <th style="position: sticky; top: 0; z-index: 8; background: #1e293b; padding: 0.56rem 0.65rem; text-align: center; color: #fde68a; border-bottom: 1.5px solid rgba(56,189,248,0.4);">Ca Làm Việc</th>
                  <th style="position: sticky; top: 0; z-index: 8; background: #1e293b; padding: 0.56rem 0.6rem; text-align: right; color: #f8fafc; border-bottom: 1.5px solid rgba(56,189,248,0.4);">Tổng Phiếu</th>
                  <th style="position: sticky; top: 0; z-index: 8; background: #1e293b; padding: 0.56rem 0.6rem; text-align: right; color: #38bdf8; border-bottom: 1.5px solid rgba(56,189,248,0.4);">⏳ Đang nhận</th>
                  <th style="position: sticky; top: 0; z-index: 8; background: #1e293b; padding: 0.56rem 0.6rem; text-align: right; color: #fbbf24; border-bottom: 1.5px solid rgba(56,189,248,0.4);">🟡 Chờ Xác Nhận</th>
                  <th style="position: sticky; top: 0; z-index: 8; background: #1e293b; padding: 0.56rem 0.6rem; text-align: right; color: #c084fc; border-bottom: 1.5px solid rgba(56,189,248,0.4);">🟣 Chờ Approval</th>
                  <th style="position: sticky; top: 0; z-index: 8; background: #1e293b; padding: 0.56rem 0.6rem; text-align: right; color: #34d399; border-bottom: 1.5px solid rgba(56,189,248,0.4);">🟢 Đã Approval</th>
                  <th style="position: sticky; top: 0; z-index: 8; background: #1e293b; padding: 0.56rem 0.65rem; text-align: right; color: #fde68a; border-bottom: 1.5px solid rgba(56,189,248,0.4);">Tổng Tem / Tổng SL</th>
                </tr>
              </thead>
              <tbody>
                ${shiftRows.length === 0 ? `
                  <tr><td colspan="8" style="padding: 1.6rem; text-align: center; color: #94a3b8;">Chưa có dữ liệu Internal Order theo ngày/ca.</td></tr>
                ` : shiftRows.map((r, idx) => `
                  <tr onclick="window.jumpMatIoToListWithShift('${escapeHtml(r.key)}')" style="cursor: pointer; border-bottom: 1px solid rgba(51,65,85,0.45); background: ${idx % 2 === 0 ? 'rgba(15,23,42,0.52)' : 'rgba(30,41,59,0.3)'};">
                    <td style="padding: 0.52rem 0.65rem; font-family: monospace; font-weight: 800; color: #f8fafc;">${escapeHtml(r.workDate)}</td>
                    <td style="padding: 0.52rem 0.65rem; text-align: center;"><span style="padding: 0.14rem 0.55rem; border-radius: 999px; font-size: 0.73rem; font-weight: 800; ${r.shift === 'DAY' ? 'background: rgba(245,158,11,0.18); color: #fbbf24;' : 'background: rgba(99,102,241,0.2); color: #a5b4fc;'}">${r.shift === 'DAY' ? '☀️ Ca Ngày' : '🌙 Ca Đêm'}</span></td>
                    <td style="padding: 0.52rem 0.6rem; text-align: right; font-family: monospace; font-weight: 900; color: #f8fafc;">${r.total}</td>
                    <td style="padding: 0.52rem 0.6rem; text-align: right; font-family: monospace; font-weight: 800; color: #38bdf8;">${r.draft}</td>
                    <td style="padding: 0.52rem 0.6rem; text-align: right; font-family: monospace; font-weight: 800; color: #fbbf24;">${r.waitConfirm}</td>
                    <td style="padding: 0.52rem 0.6rem; text-align: right; font-family: monospace; font-weight: 800; color: #c084fc;">${r.waitApproval}</td>
                    <td style="padding: 0.52rem 0.6rem; text-align: right; font-family: monospace; font-weight: 800; color: #34d399;">${r.approved}</td>
                    <td style="padding: 0.52rem 0.65rem; text-align: right; font-family: monospace; font-weight: 800; color: #fde68a;">${formatNumber(r.totalItems)} mã / ${formatNumber(r.totalQty)}</td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>
        </div>
      `;
    }
    // ------------------------------------------------------------------
    // VIEW 2: TẠO PHIẾU INTERNAL ORDER MỚI (TÁCH RIÊNG, CÓ CÔNG ĐOẠN NHẬN + KHÓA CHỜ GLD XÁC NHẬN)
    // ------------------------------------------------------------------
    else if (IoState.viewTab === 'create') {
      const autoProfile = (window.ApprovalScopeHelper && typeof window.ApprovalScopeHelper.getCurrentUserAutoLineShift === 'function')
        ? window.ApprovalScopeHelper.getCurrentUserAutoLineShift()
        : { line: '', kip: '', shiftLabel: 'Ca Ngày', workcell: '', assignedGldName: '' };
      if (!IoState.newOrderName) IoState.newOrderName = defaultOrderName();
      if (!IoState.newOrderReceiver) IoState.newOrderReceiver = getCurrentUserLabel();
      if (!IoState.newOrderLine && autoProfile.line) IoState.newOrderLine = autoProfile.line;
      if (!IoState.newOrderShift) IoState.newOrderShift = autoProfile.shiftLabel || 'Ca Ngày';
      if (!IoState.newOrderAssignedGld) {
        const autoGld = (window.ApprovalScopeHelper && window.ApprovalScopeHelper.resolveGldForScope([IoState.newOrderLine, IoState.newOrderReceiver].filter(Boolean).join(' '))) || null;
        if (autoGld && autoGld.fullName) IoState.newOrderAssignedGld = autoGld.fullName;
        else if (autoProfile.assignedGldName) IoState.newOrderAssignedGld = autoProfile.assignedGldName;
      }
      const gldUsersList = (window.ApprovalScopeHelper && typeof window.ApprovalScopeHelper.getAllGldUsers === 'function')
        ? window.ApprovalScopeHelper.getAllGldUsers()
        : [];
      const LINE_DATALIST_OPTS = ['Line 1A', 'Line 2A', 'Line 3A', 'Line 1B', 'Line 2B', 'Line 3B', 'Line 1C', 'Line 2C', 'Line 3C', 'Line 1D', 'Line 2D', 'Line 3D', 'HT A', 'HT B', 'HT C', 'HT D', 'Kíp A', 'Kíp B', 'Kíp C', 'Kíp D'];

      mainBodyHtml = `
        <div id="matIoCreateOrderCard" style="background: linear-gradient(135deg, rgba(15,23,42,0.96), rgba(30,41,59,0.92)); border: 1.5px solid rgba(16,185,129,0.45); border-radius: 14px; padding: 1.1rem 1.2rem; margin-bottom: 1rem;">
          <div style="font-size: 1rem; font-weight: 900; color: #34d399; margin-bottom: 0.25rem;">➕ TẠO PHIẾU INTERNAL ORDER MỚI</div>
          <div style="font-size: 0.76rem; color: #94a3b8; margin-bottom: 0.9rem;">
            Điền đầy đủ <strong>Tên Internal Order</strong>, <strong>Workcell</strong>, <strong>Công đoạn nhận</strong>, <strong>Line</strong>, <strong>Ca làm việc</strong> và <strong>Người nhận</strong> (tự động lấy theo thông tin User). Sau khi ấn <strong>"📤 Hoàn Thành Nhập"</strong>, phiếu tự động gửi <strong>GLD phụ trách</strong> xác nhận.
          </div>

          ${!canReceive ? `
            <div style="padding: 1rem; border-radius: 10px; background: rgba(245,158,11,0.14); border: 1px solid rgba(245,158,11,0.5); color: #fde68a; font-size: 0.84rem; display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 0.7rem;">
              <span>⚠️ Tài khoản của bạn chưa được Admin cấp quyền <strong>📦 Nhận Internal Order</strong> để tạo phiếu mới.</span>
              <button type="button" onclick="window.setMatIoViewTab('roles')" style="padding: 0.45rem 0.95rem; border-radius: 8px; font-size: 0.8rem; font-weight: 800; cursor: pointer; background: #d97706; color: #fff; border: none;">📝 Gửi Yêu Cầu Cấp Quyền Cho Admin</button>
            </div>
          ` : `
            <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 195px), 1fr)); gap: 0.7rem; margin-bottom: 0.9rem;">
              <div>
                <label style="display: block; font-size: 0.74rem; font-weight: 800; color: #38bdf8; margin-bottom: 0.25rem;">Tên / Mã Internal Order *</label>
                <input type="text" id="matIoNewNameInput" value="${escapeHtml(IoState.newOrderName)}" oninput="window.setMatIoField('newOrderName', this.value)" placeholder="VD: IO-20261222-WCB-01" style="width: 100%; box-sizing: border-box; min-height: 42px; background: rgba(15,23,42,0.96); border: 1.5px solid rgba(56,189,248,0.5); border-radius: 8px; padding: 0.44rem 0.75rem; color: #f8fafc; font-weight: 800; font-size: 0.86rem;" />
              </div>
              <div>
                <label style="display: block; font-size: 0.74rem; font-weight: 800; color: #38bdf8; margin-bottom: 0.25rem;">Workcell nhận *</label>
                <select id="matIoNewWorkcellSelect" onchange="window.setMatIoField('newOrderWorkcell', this.value)" style="width: 100%; box-sizing: border-box; min-height: 42px; background: rgba(15,23,42,0.96); border: 1px solid rgba(56,189,248,0.45); border-radius: 8px; padding: 0.44rem 0.75rem; color: #f8fafc; font-weight: 800; font-size: 0.85rem;">
                  ${WORKCELL_OPTIONS.map(wc => `<option value="${wc}" ${IoState.newOrderWorkcell === wc ? 'selected' : ''}>${wc}</option>`).join('')}
                </select>
              </div>
              <div>
                <label style="display: block; font-size: 0.74rem; font-weight: 800; color: #c084fc; margin-bottom: 0.25rem;">Công đoạn nhận *</label>
                <select id="matIoNewStageSelect" onchange="window.setMatIoField('newOrderStage', this.value)" style="width: 100%; box-sizing: border-box; min-height: 42px; background: rgba(15,23,42,0.96); border: 1.5px solid rgba(168,85,247,0.5); border-radius: 8px; padding: 0.44rem 0.75rem; color: #e9d5ff; font-weight: 800; font-size: 0.85rem;">
                  ${STAGE_OPTIONS.map(stg => `<option value="${stg}" ${IoState.newOrderStage === stg ? 'selected' : ''}>${stg}</option>`).join('')}
                </select>
              </div>
              <div>
                <label style="display: block; font-size: 0.74rem; font-weight: 800; color: #38bdf8; margin-bottom: 0.25rem;">Line / Khu vực *</label>
                <input type="text" id="matIoNewLineInput" list="matIoLineOptionsList" value="${escapeHtml(IoState.newOrderLine)}" onchange="window.handleMatIoLineChange(this.value)" oninput="window.setMatIoField('newOrderLine', this.value)" placeholder="VD: Line 1A, HT A, Kíp A..." style="width: 100%; box-sizing: border-box; min-height: 42px; background: rgba(15,23,42,0.96); border: 1px solid rgba(56,189,248,0.45); border-radius: 8px; padding: 0.44rem 0.75rem; color: #f8fafc; font-weight: 800; font-size: 0.85rem;" />
                <datalist id="matIoLineOptionsList">
                  ${LINE_DATALIST_OPTS.map(opt => `<option value="${opt}"></option>`).join('')}
                </datalist>
              </div>
              <div>
                <label style="display: block; font-size: 0.74rem; font-weight: 800; color: #fde68a; margin-bottom: 0.25rem;">Ca làm việc *</label>
                <select id="matIoNewShiftSelect" onchange="window.setMatIoField('newOrderShift', this.value)" style="width: 100%; box-sizing: border-box; min-height: 42px; background: rgba(15,23,42,0.96); border: 1px solid rgba(251,191,36,0.45); border-radius: 8px; padding: 0.44rem 0.75rem; color: #fde68a; font-weight: 800; font-size: 0.85rem;">
                  <option value="Ca Ngày" ${(IoState.newOrderShift || 'Ca Ngày') === 'Ca Ngày' ? 'selected' : ''}>☀️ Ca Ngày (08:00–19:59)</option>
                  <option value="Ca Đêm" ${IoState.newOrderShift === 'Ca Đêm' ? 'selected' : ''}>🌙 Ca Đêm (20:00–07:59)</option>
                </select>
              </div>
              <div>
                <label style="display: block; font-size: 0.74rem; font-weight: 800; color: #34d399; margin-bottom: 0.25rem;">Người nhận *</label>
                <input type="text" id="matIoNewReceiverInput" value="${escapeHtml(IoState.newOrderReceiver)}" oninput="window.setMatIoField('newOrderReceiver', this.value)" placeholder="Họ tên người nhận..." style="width: 100%; box-sizing: border-box; min-height: 42px; background: rgba(15,23,42,0.96); border: 1px solid rgba(16,185,129,0.45); border-radius: 8px; padding: 0.44rem 0.75rem; color: #f8fafc; font-weight: 700; font-size: 0.85rem;" />
              </div>
              <div>
                <label style="display: block; font-size: 0.74rem; font-weight: 800; color: #fbbf24; margin-bottom: 0.25rem;">⭐ Gửi GLD xác nhận</label>
                <select id="matIoNewAssignedGldSelect" onchange="window.setMatIoField('newOrderAssignedGld', this.value)" style="width: 100%; box-sizing: border-box; min-height: 42px; background: rgba(15,23,42,0.96); border: 1px solid rgba(245,158,11,0.5); border-radius: 8px; padding: 0.44rem 0.75rem; color: #fbbf24; font-weight: 800; font-size: 0.85rem;">
                  <option value="">-- Tự động theo Line/Kíp --</option>
                  ${gldUsersList.map(g => `<option value="${escapeHtml(g.fullName)}" ${IoState.newOrderAssignedGld === g.fullName ? 'selected' : ''}>${escapeHtml(g.fullName)}${g.team ? ' (' + escapeHtml(g.team) + ')' : ''}</option>`).join('')}
                </select>
              </div>
              <div style="grid-column: 1 / -1;">
                <label style="display: block; font-size: 0.74rem; font-weight: 800; color: #94a3b8; margin-bottom: 0.25rem;">Ghi chú (tùy chọn)</label>
                <input type="text" value="${escapeHtml(IoState.newOrderNote)}" oninput="window.setMatIoField('newOrderNote', this.value)" placeholder="VD: Cấp liệu đầu ca ngày cho Line 2B..." style="width: 100%; box-sizing: border-box; min-height: 40px; background: rgba(15,23,42,0.96); border: 1px solid rgba(100,116,139,0.5); border-radius: 8px; padding: 0.42rem 0.75rem; color: #f8fafc; font-size: 0.83rem;" />
              </div>
            </div>
            <div style="display: flex; flex-wrap: wrap; align-items: center; gap: 0.65rem;">
              <button id="btnCreateMatInternalOrder" type="button" onclick="window.createMatInternalOrder()" style="padding: 0.6rem 1.4rem; min-height: 46px; border-radius: 10px; font-size: 0.88rem; font-weight: 900; cursor: pointer; background: linear-gradient(135deg, #059669, #10b981); color: #fff; border: 1px solid #34d399; box-shadow: 0 4px 14px rgba(16,185,129,0.35);">
                🚀 Tạo Phiếu Nháp &amp; Bắt Đầu Chụp Tem Nhận Hàng
              </button>
              <button id="btnMatIoScanPrintedSheetCam" type="button" onclick="window.toggleMatIoSheetCamera()" style="display: inline-flex; align-items: center; justify-content: center; gap: 0.4rem; padding: 0.6rem 1.25rem; min-height: 46px; border-radius: 10px; font-size: 0.86rem; font-weight: 900; cursor: pointer; background: ${IoState.isCamOpen && IoState.camMode === 'sheet' ? 'rgba(239,68,68,0.24)' : 'linear-gradient(135deg, #0284c7, #2563eb)'}; color: ${IoState.isCamOpen && IoState.camMode === 'sheet' ? '#fca5a5' : '#fff'}; border: 1px solid ${IoState.isCamOpen && IoState.camMode === 'sheet' ? '#ef4444' : '#38bdf8'}; box-shadow: 0 4px 14px rgba(37,99,235,0.35);">
                ${IoState.isCamOpen && IoState.camMode === 'sheet' ? '⏹️ Đóng Camera Tờ Phiếu' : '📄 Chụp Tờ Phiếu Internal Order'}
              </button>
              <input id="matIoPrintedSheetCamInput" type="file" accept="image/*" capture="environment" onchange="window.handleMatIoPrintedSheetFile(this)" style="display: none;" />
              <label id="btnMatIoScanPrintedSheetGallery" style="display: inline-flex; align-items: center; justify-content: center; gap: 0.35rem; padding: 0.6rem 1.05rem; min-height: 46px; border-radius: 10px; font-size: 0.84rem; font-weight: 800; cursor: pointer; background: rgba(56,189,248,0.16); color: #38bdf8; border: 1.5px solid rgba(56,189,248,0.5);">
                🖼️ Chọn Ảnh Tờ Phiếu IO
                <input id="matIoPrintedSheetFileInput" type="file" accept="image/*" onchange="window.handleMatIoPrintedSheetFile(this)" style="display: none;" />
              </label>
            </div>

            ${IoState.isCamOpen && IoState.camMode === 'sheet' ? `
              <div id="matIoSheetCamBox" style="margin-top: 0.85rem; background: #020617; border: 1.5px solid rgba(56,189,248,0.65); border-radius: 12px; padding: 0.75rem; max-width: 680px;">
                <div style="display: flex; align-items: center; justify-content: space-between; gap: 0.5rem; margin-bottom: 0.45rem;">
                  <div style="font-size: 0.82rem; font-weight: 900; color: #38bdf8;">📄 CAMERA CHỤP TỜ PHIẾU INTERNAL ORDER (Đặt thẳng toàn bộ bảng mã 1C vào khung hình)</div>
                  <button type="button" onclick="window.toggleMatIoSheetCamera()" style="padding: 0.25rem 0.6rem; border-radius: 6px; font-size: 0.72rem; font-weight: 800; cursor: pointer; background: rgba(239,68,68,0.2); color: #fca5a5; border: 1px solid rgba(239,68,68,0.5);">⏹️ Đóng</button>
                </div>
                <video id="matIoSheetCamVideo" autoplay playsinline muted style="width: 100%; max-height: 360px; border-radius: 9px; background: #000; object-fit: cover;"></video>
                <div style="margin-top: 0.55rem; display: flex; flex-wrap: wrap; justify-content: center; gap: 0.5rem;">
                  <button id="btnMatIoCaptureSheetNow" type="button" onclick="window.captureMatIoPrintedSheetFrame()" style="padding: 0.55rem 1.35rem; min-height: 44px; border-radius: 9px; font-size: 0.85rem; font-weight: 900; cursor: pointer; background: linear-gradient(135deg, #0284c7, #2563eb); color: #fff; border: 1px solid #38bdf8;">
                    📸 Chụp &amp; Đọc Tờ Phiếu Ngay
                  </button>
                  <button type="button" onclick="window.switchMatIoCamFacing()" style="padding: 0.5rem 0.9rem; min-height: 44px; border-radius: 9px; font-size: 0.8rem; font-weight: 800; cursor: pointer; background: rgba(56,189,248,0.16); color: #38bdf8; border: 1px solid rgba(56,189,248,0.45);">🔄 Đổi Camera</button>
                </div>
              </div>
            ` : ''}

            ${IoState.isScanningPrintedSheet ? `
              <div id="matIoPrintedSheetProgress" style="margin-top: 0.85rem; padding: 0.75rem 0.95rem; border-radius: 10px; background: rgba(56,189,248,0.14); border: 1.5px solid rgba(56,189,248,0.5); color: #38bdf8; font-weight: 800; font-size: 0.83rem;">
                ⏳ ${escapeHtml(IoState.printedSheetScanStatus || 'Đang nhận diện tờ phiếu Internal Order (tự động xoay & khử chói)...')}
              </div>
            ` : ''}

            ${IoState.printedSheetPreview ? (() => {
              const pv = IoState.printedSheetPreview;
              const pvItems = Array.isArray(pv.items) ? pv.items : [];
              const pvTotalQty = pvItems.reduce((acc, it) => acc + (Number(it.quantity) || 0), 0);
              return `
                <div id="matIoPrintedSheetPreviewBox" style="margin-top: 0.95rem; padding: 0.95rem 1.05rem; border-radius: 12px; background: rgba(15,23,42,0.92); border: 1.5px solid rgba(56,189,248,0.55);">
                  <div style="display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 0.6rem; margin-bottom: 0.7rem;">
                    <div style="display: flex; align-items: center; gap: 0.65rem;">
                      ${pv.thumbDataUrl ? `<img src="${pv.thumbDataUrl}" alt="Tờ phiếu IO" style="width: 68px; height: 52px; object-fit: cover; border-radius: 7px; border: 1.5px solid #38bdf8;" />` : ''}
                      <div>
                        <div style="font-size: 0.9rem; font-weight: 900; color: #38bdf8;">📄 KẾT QUẢ NHẬN DIỆN TỜ PHIẾU INTERNAL ORDER (${pvItems.length} mã NVL • Tổng SL: ${formatNumber(pvTotalQty)})</div>
                        <div style="font-size: 0.74rem; color: #94a3b8; margin-top: 0.12rem;">
                          Nguồn: <strong style="color:#34d399;">${escapeHtml(pv.source || 'OCR')}</strong>
                          ${pv.orderName ? ` • Phiếu: <strong style="color:#f8fafc;">${escapeHtml(pv.orderName)}</strong>` : ''}
                          ${pv.workcell ? ` • WC: <strong style="color:#38bdf8;">${escapeHtml(pv.workcell)}</strong>` : ''}
                          ${pv.stage ? ` • CĐ: <strong style="color:#c084fc;">${escapeHtml(pv.stage)}</strong>` : ''}
                        </div>
                      </div>
                    </div>
                    <div style="display: flex; flex-wrap: wrap; gap: 0.45rem;">
                      <button id="btnCreateMatIoFromPrintedSheet" type="button" onclick="window.createMatIoFromPrintedSheet()" style="padding: 0.48rem 1.05rem; min-height: 40px; border-radius: 9px; font-size: 0.82rem; font-weight: 900; cursor: pointer; background: linear-gradient(135deg, #059669, #10b981); color: #fff; border: 1px solid #34d399;">
                        ✅ Tạo Phiếu Nháp Từ Tờ Phiếu Này (${pvItems.length} mã)
                      </button>
                      <button type="button" onclick="window.clearMatIoSheetPreview()" style="padding: 0.45rem 0.8rem; min-height: 40px; border-radius: 9px; font-size: 0.78rem; font-weight: 800; cursor: pointer; background: rgba(100,116,139,0.38); color: #cbd5e1; border: 1px solid rgba(100,116,139,0.5);">
                        ✕ Hủy
                      </button>
                    </div>
                  </div>
                  ${pvItems.length === 0 ? `
                    <div style="padding: 0.85rem; border-radius: 8px; background: rgba(245,158,11,0.14); border: 1px solid rgba(245,158,11,0.45); color: #fde68a; font-size: 0.8rem; font-weight: 700;">
                      ⚠️ Chưa tách được dòng mã 1C nào từ ảnh tờ phiếu. Bạn có thể chụp lại rõ nét / thẳng góc hơn hoặc tạo phiếu nháp thủ công ở nút bên trái.
                    </div>
                  ` : `
                    <div style="max-height: 42vh; overflow: auto; border: 1px solid rgba(51,65,85,0.8); border-radius: 9px;">
                      <table style="width: 100%; border-collapse: separate; border-spacing: 0; font-size: 0.77rem;">
                        <thead>
                          <tr style="background: #1e293b;">
                            <th style="position: sticky; top: 0; z-index: 6; background: #1e293b; padding: 0.45rem; text-align: center; color: #94a3b8; width: 38px;">STT</th>
                            <th style="position: sticky; top: 0; z-index: 6; background: #1e293b; padding: 0.45rem 0.55rem; text-align: left; color: #38bdf8; width: 120px;">Mã 1C Code</th>
                            <th style="position: sticky; top: 0; z-index: 6; background: #1e293b; padding: 0.45rem 0.55rem; text-align: left; color: #f8fafc;">Tên NVL / SFG (Tự khớp 1C Master)</th>
                            <th style="position: sticky; top: 0; z-index: 6; background: #1e293b; padding: 0.45rem 0.55rem; text-align: right; color: #34d399; width: 110px;">Số Lượng</th>
                            <th style="position: sticky; top: 0; z-index: 6; background: #1e293b; padding: 0.45rem; text-align: center; color: #f87171; width: 46px;">Xóa</th>
                          </tr>
                        </thead>
                        <tbody>
                          ${pvItems.map((it, pIdx) => `
                            <tr style="border-bottom: 1px solid rgba(51,65,85,0.45); background: ${pIdx % 2 === 0 ? 'rgba(15,23,42,0.55)' : 'rgba(30,41,59,0.32)'};">
                              <td style="padding: 0.36rem; text-align: center; color: #94a3b8; font-weight: 700;">${pIdx + 1}</td>
                              <td style="padding: 0.32rem 0.45rem;">
                                <input type="text" value="${escapeHtml(it.artCode)}" onchange="window.updateMatIoSheetPreviewItem(${pIdx}, 'artCode', this.value)" style="width: 105px; background: #0f172a; border: 1px solid rgba(56,189,248,0.5); border-radius: 6px; padding: 0.25rem 0.4rem; color: #38bdf8; font-family: monospace; font-weight: 900; font-size: 0.78rem;" />
                              </td>
                              <td style="padding: 0.32rem 0.45rem;">
                                <input type="text" value="${escapeHtml(it.nomenclature)}" onchange="window.updateMatIoSheetPreviewItem(${pIdx}, 'nomenclature', this.value)" style="width: 100%; box-sizing: border-box; background: #0f172a; border: 1px solid rgba(100,116,139,0.45); border-radius: 6px; padding: 0.25rem 0.45rem; color: #f8fafc; font-weight: 600; font-size: 0.77rem;" />
                              </td>
                              <td style="padding: 0.32rem 0.45rem; text-align: right;">
                                <input type="number" step="any" value="${escapeHtml(it.quantity)}" onchange="window.updateMatIoSheetPreviewItem(${pIdx}, 'quantity', this.value)" style="width: 92px; text-align: right; background: #0f172a; border: 1px solid rgba(16,185,129,0.5); border-radius: 6px; padding: 0.25rem 0.4rem; color: #34d399; font-family: monospace; font-weight: 900; font-size: 0.8rem;" />
                              </td>
                              <td style="padding: 0.32rem; text-align: center;">
                                <button type="button" onclick="window.removeMatIoSheetPreviewItem(${pIdx})" title="Xóa dòng này" style="background: rgba(239,68,68,0.18); color: #f87171; border: 1px solid rgba(239,68,68,0.45); border-radius: 5px; padding: 0.18rem 0.42rem; font-size: 0.72rem; cursor: pointer;">✕</button>
                              </td>
                            </tr>
                          `).join('')}
                        </tbody>
                      </table>
                    </div>
                  `}
                </div>
              `;
            })() : ''}
          `}
        </div>

        ${draftOrders.length > 0 ? `
          <div id="matIoSavedDraftsBox" style="background: rgba(15,23,42,0.92); border: 1px solid rgba(56,189,248,0.4); border-radius: 14px; padding: 1rem 1.15rem;">
            <div style="font-size: 0.9rem; font-weight: 900; color: #38bdf8; margin-bottom: 0.55rem;">
              💾 PHIẾU ĐANG LƯU TẠM CỦA BẠN (${draftOrders.length} phiếu — Chưa ghi nhận chính thức)
            </div>
            <div style="display: flex; flex-direction: column; gap: 0.5rem;">
              ${draftOrders.map(dOrd => {
                const dItems = Array.isArray(dOrd.items) ? dOrd.items : [];
                const dArts = new Set(dItems.map(it => padCode9(it.artCode) || it.id)).size;
                const dQty = dItems.reduce((acc, it) => acc + (Number(it.quantity) || 0), 0);
                return `
                  <div style="display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 0.6rem; padding: 0.65rem 0.8rem; border-radius: 10px; background: rgba(30,41,59,0.75); border: 1px solid rgba(56,189,248,0.3);">
                    <div>
                      <div style="font-weight: 900; color: #f8fafc; font-size: 0.86rem;">
                        🧾 ${escapeHtml(dOrd.name)}
                        <span style="color:#38bdf8; font-size:0.74rem; margin-left:0.35rem;">[${escapeHtml(dOrd.workcell || 'WCB')} • ${escapeHtml(dOrd.stage || 'ASSEMBLY')}]</span>
                      </div>
                      <div style="font-size: 0.74rem; color: #94a3b8; margin-top: 0.15rem;">
                        👤 ${escapeHtml(dOrd.receiver || '—')} • 📦 <strong style="color:#34d399;">${dArts} mã / Tổng SL: ${formatNumber(dQty)}</strong> • 🕒 Lưu tạm: ${escapeHtml(dOrd.draftSavedAt || dOrd.updatedAt || dOrd.receivedAt || '')}
                      </div>
                    </div>
                    <div style="display: flex; flex-wrap: wrap; gap: 0.4rem;">
                      <button type="button" onclick="window.openMatInternalOrder('${escapeHtml(dOrd.id)}')" style="padding: 0.4rem 0.8rem; min-height: 38px; border-radius: 8px; font-size: 0.78rem; font-weight: 800; cursor: pointer; background: rgba(56,189,248,0.2); color: #38bdf8; border: 1px solid rgba(56,189,248,0.5);">
                        ✏️ Tiếp Tục Nhập
                      </button>
                      <button type="button" onclick="window.cancelMatIoDraftOrder('${escapeHtml(dOrd.id)}')" style="padding: 0.4rem 0.75rem; min-height: 38px; border-radius: 8px; font-size: 0.78rem; font-weight: 800; cursor: pointer; background: rgba(239,68,68,0.18); color: #fca5a5; border: 1px solid rgba(239,68,68,0.5);">
                        ❌ Hủy Phiếu
                      </button>
                    </div>
                  </div>
                `;
              }).join('')}
            </div>
          </div>
        ` : ''}
      `;
    }
    // ------------------------------------------------------------------
    // VIEW 3: PHÂN QUYỀN INTERNAL ORDER (REQUEST -> ADMIN DUYỆT)
    // ------------------------------------------------------------------
    else if (IoState.viewTab === 'roles') {
      const myRoles = getMyIoRoles();
      const grants = (IoState.rolesData && IoState.rolesData.grants) || {};
      const requests = (IoState.rolesData && IoState.rolesData.requests) || [];
      const grantRows = Object.entries(grants);

      mainBodyHtml = `
        <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 340px), 1fr)); gap: 1rem;">
          <!-- CỘT 1: QUYỀN HIỆN TẠI & GỬI YÊU CẦU CẤP QUYỀN -->
          <div style="background: rgba(15,23,42,0.95); border: 1px solid rgba(56,189,248,0.4); border-radius: 14px; padding: 1rem 1.1rem;">
            <div style="font-size: 0.94rem; font-weight: 900; color: #38bdf8; margin-bottom: 0.35rem;">📝 ĐĂNG KÝ QUYỀN INTERNAL ORDER (GỬI ADMIN DUYỆT)</div>
            <div style="font-size: 0.76rem; color: #94a3b8; margin-bottom: 0.75rem;">
              Tài khoản của bạn: <strong style="color:#f8fafc;">${escapeHtml(getCurrentUserLabel())}</strong><br/>
              Quyền hiện tại: ${myRoles.length > 0 ? myRoles.map(renderRoleBadge).join(' ') : '<span style="color:#fca5a5;">Chưa được cấp quyền IO</span>'}
            </div>

            ${admin ? `
              <div style="padding: 0.75rem; border-radius: 9px; background: rgba(16,185,129,0.14); border: 1px solid rgba(16,185,129,0.45); color: #34d399; font-size: 0.8rem; font-weight: 700;">
                👑 Tài khoản <strong>Admin</strong> mặc định có toàn quyền: <strong>Người nhận</strong>, <strong>Người xác nhận (Leader/Group LD)</strong>, <strong>Approval</strong>, <strong>Sửa/Xóa mọi Order &amp; RECID</strong> và <strong>Phê duyệt quyền cho User</strong>.
              </div>
            ` : `
              <div style="display: flex; flex-direction: column; gap: 0.45rem; margin-bottom: 0.75rem; font-size: 0.82rem; color: #e2e8f0;">
                <label style="display: flex; align-items: center; gap: 0.45rem; cursor: pointer;">
                  <input type="checkbox" ${IoState.reqRoleReceiver ? 'checked' : ''} onchange="window.setMatIoField('reqRoleReceiver', this.checked)" />
                  📦 <strong>Người nhận (Receiver)</strong> — Tạo phiếu, chụp tem nhận NVL &amp; gửi xác nhận
                </label>
                <label style="display: flex; align-items: center; gap: 0.45rem; cursor: pointer;">
                  <input type="checkbox" ${IoState.reqRoleConfirmer ? 'checked' : ''} onchange="window.setMatIoField('reqRoleConfirmer', this.checked)" />
                  ✅ <strong>Người xác nhận (Leader / Group LD)</strong> — Kiểm tra &amp; xác nhận phiếu
                </label>
                <label style="display: flex; align-items: center; gap: 0.45rem; cursor: pointer;">
                  <input type="checkbox" ${IoState.reqRoleApprover ? 'checked' : ''} onchange="window.setMatIoField('reqRoleApprover', this.checked)" />
                  🏆 <strong>Người Approval</strong> — Phê duyệt cuối cùng cho Internal Order
                </label>
              </div>
              <input type="text" value="${escapeHtml(IoState.reqRoleNote)}" oninput="window.setMatIoField('reqRoleNote', this.value)" placeholder="Ghi chú chức vụ / bộ phận (VD: Group LD WCB)..." style="width: 100%; box-sizing: border-box; min-height: 40px; background: rgba(15,23,42,0.96); border: 1px solid rgba(100,116,139,0.5); border-radius: 8px; padding: 0.4rem 0.7rem; color: #f8fafc; font-size: 0.8rem; margin-bottom: 0.65rem;" />
              <button type="button" onclick="window.submitMatIoRoleRequest()" style="padding: 0.52rem 1.1rem; min-height: 42px; border-radius: 9px; font-size: 0.83rem; font-weight: 900; cursor: pointer; background: linear-gradient(135deg, #0284c7, #2563eb); color: #fff; border: 1px solid #38bdf8;">
                📨 Gửi Yêu Cầu Cấp Quyền Cho Admin
              </button>
            `}
          </div>

          <!-- CỘT 2: DANH SÁCH YÊU CẦU CHỜ ADMIN DUYỆT & USER ĐÃ CẤP QUYỀN -->
          <div style="background: rgba(15,23,42,0.95); border: 1px solid rgba(245,158,11,0.45); border-radius: 14px; padding: 1rem 1.1rem;">
            <div style="font-size: 0.94rem; font-weight: 900; color: #fbbf24; margin-bottom: 0.6rem;">
              🛡️ YÊU CẦU PHÊ DUYỆT QUYỀN (${pendingRoleReqs.length} chờ duyệt)
            </div>
            ${requests.length === 0 ? `
              <div style="padding: 1rem; text-align: center; color: #94a3b8; font-size: 0.8rem; border: 1px dashed rgba(100,116,139,0.5); border-radius: 9px; margin-bottom: 0.85rem;">Chưa có yêu cầu cấp quyền Internal Order nào.</div>
            ` : `
              <div style="display: flex; flex-direction: column; gap: 0.5rem; max-height: 260px; overflow-y: auto; margin-bottom: 0.9rem;">
                ${requests.map(r => `
                  <div style="background: rgba(30,41,59,0.75); border: 1px solid ${r.status === 'PENDING' ? 'rgba(245,158,11,0.5)' : 'rgba(71,85,105,0.5)'}; border-radius: 9px; padding: 0.6rem 0.75rem;">
                    <div style="display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 0.4rem;">
                      <div>
                        <strong style="color:#f8fafc; font-size:0.83rem;">${escapeHtml(r.fullName)}</strong>
                        <span style="color:#94a3b8; font-size:0.74rem;">(${escapeHtml(r.username)}) • ${escapeHtml(r.submittedAt || '')}</span>
                      </div>
                      <span style="font-size: 0.71rem; font-weight: 800; padding: 0.12rem 0.48rem; border-radius: 999px; ${r.status === 'APPROVED' ? 'background:rgba(16,185,129,0.2);color:#34d399;' : (r.status === 'REJECTED' ? 'background:rgba(239,68,68,0.2);color:#f87171;' : 'background:rgba(245,158,11,0.2);color:#fbbf24;')}">${r.status}</span>
                    </div>
                    <div style="margin-top: 0.3rem; display: flex; flex-wrap: wrap; gap: 0.3rem;">${(r.requestedRoles || []).map(renderRoleBadge).join('')}</div>
                    ${r.note ? `<div style="font-size: 0.73rem; color: #cbd5e1; margin-top: 0.25rem;">📝 ${escapeHtml(r.note)}</div>` : ''}
                    ${admin && r.status === 'PENDING' ? `
                      <div style="display: flex; gap: 0.4rem; margin-top: 0.45rem;">
                        <button type="button" onclick="window.approveMatIoRoleRequest('${escapeHtml(r.id)}')" style="padding: 0.3rem 0.7rem; border-radius: 6px; font-size: 0.75rem; font-weight: 800; cursor: pointer; background: #059669; color: #fff; border: none;">✅ Duyệt quyền</button>
                        <button type="button" onclick="window.rejectMatIoRoleRequest('${escapeHtml(r.id)}')" style="padding: 0.3rem 0.7rem; border-radius: 6px; font-size: 0.75rem; font-weight: 800; cursor: pointer; background: rgba(239,68,68,0.2); color: #fca5a5; border: 1px solid rgba(239,68,68,0.5);">❌ Từ chối</button>
                      </div>
                    ` : ''}
                  </div>
                `).join('')}
              </div>
            `}

            <div style="font-size: 0.84rem; font-weight: 800; color: #34d399; margin-bottom: 0.4rem;">👥 DANH SÁCH USER ĐÃ ĐƯỢC CẤP QUYỀN (${grantRows.length})</div>
            ${grantRows.length === 0 ? `
              <div style="font-size: 0.76rem; color: #94a3b8;">Chưa có user nào ngoài Admin được cấp quyền.</div>
            ` : `
              <div style="display: flex; flex-direction: column; gap: 0.4rem;">
                ${grantRows.map(([un, g]) => `
                  <div style="display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 0.4rem; padding: 0.45rem 0.65rem; background: rgba(15,23,42,0.7); border-radius: 8px; border: 1px solid rgba(71,85,105,0.5);">
                    <div>
                      <strong style="color:#f8fafc; font-size:0.8rem;">${escapeHtml(g.fullName || un)}</strong> <span style="color:#94a3b8; font-size:0.72rem;">(${escapeHtml(un)})</span>
                      <div style="margin-top: 0.2rem; display: flex; flex-wrap: wrap; gap: 0.25rem;">${(g.roles || []).map(renderRoleBadge).join('')}</div>
                    </div>
                    ${admin ? `<button type="button" onclick="window.revokeMatIoUserRoles('${escapeHtml(un)}')" style="padding: 0.25rem 0.55rem; border-radius: 6px; font-size: 0.71rem; cursor: pointer; background: rgba(239,68,68,0.16); color: #f87171; border: 1px solid rgba(239,68,68,0.4);">Thu hồi</button>` : ''}
                  </div>
                `).join('')}
              </div>
            `}
          </div>
        </div>
      `;
    }
    // ------------------------------------------------------------------
    // VIEW 4: DANH SÁCH INTERNAL ORDER THEO TÌNH TRẠNG (MẶC ĐỊNH)
    // ------------------------------------------------------------------
    else {
      const oq = IoState.orderListQuery.trim().toLowerCase();
      const filteredOrders = orders.filter(o => {
        const st = normalizeOrderStatus(o);
        if (IoState.statusFilter !== 'ALL' && st !== IoState.statusFilter) return false;
        if (IoState.wcFilter !== 'ALL' && String(o.workcell || '') !== IoState.wcFilter) return false;
        if (IoState.stageFilter !== 'ALL' && String(o.stage || '') !== IoState.stageFilter) return false;
        if (IoState.dateShiftFilter) {
          const ws = computeWorkDateAndShift(o.receivedAt);
          const key = `${o.workDate || ws.workDate}|${o.shift || ws.shift}`;
          if (key !== IoState.dateShiftFilter) return false;
        }
        if (oq) {
          const hay = `${o.name || ''} ${o.workcell || ''} ${o.stage || ''} ${o.receiver || ''} ${o.confirmedBy || ''} ${o.approvedBy || ''} ${o.note || ''}`.toLowerCase();
          if (!hay.includes(oq)) return false;
        }
        return true;
      });

      const statusChip = (key, label, count) => {
        const act = IoState.statusFilter === key;
        return `<button type="button" onclick="window.setMatIoStatusFilter('${key}')" style="padding: 0.36rem 0.72rem; border-radius: 8px; font-size: 0.76rem; font-weight: 800; cursor: pointer; ${act ? 'background: #0284c7; color: #fff; border: 1px solid #38bdf8;' : 'background: rgba(30,41,59,0.85); color: #cbd5e1; border: 1px solid rgba(100,116,139,0.45);'}">${label} (${count})</button>`;
      };

      mainBodyHtml = `
        <div id="matIoOrdersListCard" data-fs-section="Danh Sách Internal Order" style="background: linear-gradient(135deg, rgba(15,23,42,0.96), rgba(30,41,59,0.92)); border: 1px solid rgba(56,189,248,0.35); border-radius: 14px; padding: 1rem 1.15rem;">
          <!-- BỘ LỌC TÌNH TRẠNG & WORKCELL / CÔNG ĐOẠN -->
          <div style="display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 0.6rem; margin-bottom: 0.75rem;">
            <div style="display: flex; flex-wrap: wrap; gap: 0.4rem;">
              ${statusChip('ALL', 'Tất cả', orders.length)}
              ${statusChip('DRAFT', '⏳ Đang nhận', cntDraft)}
              ${statusChip('WAIT_CONFIRM', '🟡 Chờ Xác Nhận', cntWaitConfirm)}
              ${statusChip('WAIT_APPROVAL', '🟣 Chờ Approval', cntWaitApproval)}
              ${statusChip('APPROVED', '🟢 Đã Approval', cntApproved)}
            </div>
            <div style="display: flex; flex-wrap: wrap; gap: 0.45rem; align-items: center;">
              ${IoState.dateShiftFilter ? `<button type="button" onclick="window.clearMatIoDateShiftFilter()" style="padding: 0.32rem 0.65rem; border-radius: 7px; font-size: 0.74rem; font-weight: 800; cursor: pointer; background: rgba(245,158,11,0.2); color: #fbbf24; border: 1px solid rgba(245,158,11,0.5);">📅 ${escapeHtml(IoState.dateShiftFilter.replace('|', ' • '))} ✕</button>` : ''}
              <select onchange="window.setMatIoFieldAndRender('wcFilter', this.value)" style="background: rgba(15,23,42,0.95); border: 1px solid rgba(100,116,139,0.5); border-radius: 8px; padding: 0.36rem 0.6rem; color: #f8fafc; font-size: 0.77rem; font-weight: 700;">
                <option value="ALL">Tất cả Workcell</option>
                ${WORKCELL_OPTIONS.map(w => `<option value="${w}" ${IoState.wcFilter === w ? 'selected' : ''}>${w}</option>`).join('')}
              </select>
              <select onchange="window.setMatIoFieldAndRender('stageFilter', this.value)" style="background: rgba(15,23,42,0.95); border: 1px solid rgba(100,116,139,0.5); border-radius: 8px; padding: 0.36rem 0.6rem; color: #f8fafc; font-size: 0.77rem; font-weight: 700;">
                <option value="ALL">Tất cả Công đoạn</option>
                ${STAGE_OPTIONS.map(s => `<option value="${s}" ${IoState.stageFilter === s ? 'selected' : ''}>${s}</option>`).join('')}
              </select>
              <input type="text" value="${escapeHtml(IoState.orderListQuery)}" oninput="window.handleMatIoOrderSearch(this.value)" placeholder="🔍 Tìm tên Order, người nhận..." style="background: rgba(15,23,42,0.95); border: 1px solid rgba(100,116,139,0.5); border-radius: 8px; padding: 0.38rem 0.7rem; color: #f8fafc; font-size: 0.79rem; min-width: 195px;" />
            </div>
          </div>

          <!-- BẢNG DANH SÁCH INTERNAL ORDER (ĐÓNG BĂNG TIÊU ĐỀ CỘT) -->
          <div style="max-height: 56vh; overflow: auto; -webkit-overflow-scrolling: touch; border: 1px solid rgba(51,65,85,0.8); border-radius: 10px;">
            <table id="matIoOrdersTable" style="width: 100%; border-collapse: separate; border-spacing: 0; font-size: 0.79rem;">
              <thead>
                <tr style="background: #1e293b;">
                  <th style="position: sticky; top: 0; z-index: 8; background: #1e293b; padding: 0.56rem 0.45rem; text-align: center; color: #94a3b8; border-bottom: 1.5px solid rgba(56,189,248,0.4); width: 40px;">STT</th>
                  <th style="position: sticky; top: 0; z-index: 8; background: #1e293b; padding: 0.56rem 0.65rem; text-align: left; color: #38bdf8; border-bottom: 1.5px solid rgba(56,189,248,0.4); min-width: 165px;">Tên Internal Order</th>
                  <th style="position: sticky; top: 0; z-index: 8; background: #1e293b; padding: 0.56rem 0.55rem; text-align: center; color: #38bdf8; border-bottom: 1.5px solid rgba(56,189,248,0.4); width: 82px;">Workcell</th>
                  <th style="position: sticky; top: 0; z-index: 8; background: #1e293b; padding: 0.56rem 0.55rem; text-align: center; color: #c084fc; border-bottom: 1.5px solid rgba(56,189,248,0.4); width: 96px;">Công đoạn</th>
                  <th style="position: sticky; top: 0; z-index: 8; background: #1e293b; padding: 0.56rem 0.55rem; text-align: left; color: #fde68a; border-bottom: 1.5px solid rgba(56,189,248,0.4); width: 125px;">Ngày / Ca</th>
                  <th style="position: sticky; top: 0; z-index: 8; background: #1e293b; padding: 0.56rem 0.6rem; text-align: left; color: #f8fafc; border-bottom: 1.5px solid rgba(56,189,248,0.4); min-width: 125px;">Người nhận</th>
                  <th style="position: sticky; top: 0; z-index: 8; background: #1e293b; padding: 0.56rem 0.6rem; text-align: left; color: #fbbf24; border-bottom: 1.5px solid rgba(56,189,248,0.4); min-width: 145px;">Người xác nhận / Tình trạng</th>
                  <th style="position: sticky; top: 0; z-index: 8; background: #1e293b; padding: 0.56rem 0.6rem; text-align: left; color: #34d399; border-bottom: 1.5px solid rgba(56,189,248,0.4); min-width: 130px;">Approval</th>
                  <th style="position: sticky; top: 0; z-index: 8; background: #1e293b; padding: 0.56rem 0.55rem; text-align: right; color: #34d399; border-bottom: 1.5px solid rgba(56,189,248,0.4); width: 112px;">Tem / Tổng SL</th>
                  <th style="position: sticky; top: 0; z-index: 8; background: #1e293b; padding: 0.56rem 0.5rem; text-align: center; color: #94a3b8; border-bottom: 1.5px solid rgba(56,189,248,0.4); width: 110px;">Thao tác</th>
                </tr>
              </thead>
              <tbody>
                ${filteredOrders.length === 0 ? `
                  <tr><td colspan="10" style="padding: 1.8rem; text-align: center; color: #94a3b8;">Không có phiếu Internal Order nào khớp bộ lọc. Bấm <strong>➕ 2. Tạo Phiếu Internal Order</strong> để tạo phiếu mới!</td></tr>
                ` : filteredOrders.map((o, idx) => {
                  const st = normalizeOrderStatus(o);
                  const oItems = Array.isArray(o.items) ? o.items : [];
                  const oQty = oItems.reduce((acc, it) => acc + (Number(it.quantity) || 0), 0);
                  const ws = computeWorkDateAndShift(o.receivedAt);
                  const assignedGld = o.assignedGldName || (window.ApprovalScopeHelper && window.ApprovalScopeHelper.resolveGldForScope([o.line, o.receiver].filter(Boolean).join(' '))?.fullName) || '';
                  const cHtml = o.confirmedBy
                    ? `<div style="color:#34d399;font-weight:800;font-size:0.74rem;">✅ ${escapeHtml(o.confirmedBy)}</div><div style="color:#94a3b8;font-size:0.67rem;">${escapeHtml(o.confirmedAt || '')}</div>`
                    : (st === 'WAIT_CONFIRM'
                      ? `<div style="color:#fbbf24;font-weight:800;font-size:0.74rem;">🟡 Chờ xác nhận</div>${assignedGld ? `<div style="color:#f59e0b;font-weight:700;font-size:0.7rem;">⭐ GLD: ${escapeHtml(assignedGld)}</div>` : ''}`
                      : `<div style="color:#38bdf8;">⏳ Đang nhận</div>${assignedGld ? `<div style="color:#94a3b8;font-size:0.68rem;">GLD: ${escapeHtml(assignedGld)}</div>` : ''}`);
                  const aHtml = o.approvedBy
                    ? `<div style="color:#34d399;font-weight:900;font-size:0.74rem;">🏆 ${escapeHtml(o.approvedBy)}</div><div style="color:#94a3b8;font-size:0.67rem;">${escapeHtml(o.approvedAt || '')}</div>`
                    : (st === 'WAIT_APPROVAL' ? '<span style="color:#c084fc;font-weight:800;">🟣 Chờ Approval</span>' : '<span style="color:#64748b;">—</span>');
                  return `
                    <tr onclick="window.openMatInternalOrder('${escapeHtml(o.id)}')" style="cursor: pointer; border-bottom: 1px solid rgba(51,65,85,0.45); background: ${idx % 2 === 0 ? 'rgba(15,23,42,0.52)' : 'rgba(30,41,59,0.3)'};">
                      <td style="padding: 0.5rem 0.45rem; text-align: center; color: #94a3b8;">${idx + 1}</td>
                      <td style="padding: 0.5rem 0.65rem; font-weight: 800; color: #38bdf8;">${escapeHtml(o.name)}</td>
                      <td style="padding: 0.5rem 0.55rem; text-align: center; color: #38bdf8; font-weight: 800;">${escapeHtml(o.workcell || '—')}</td>
                      <td style="padding: 0.5rem 0.55rem; text-align: center; color: #c084fc; font-weight: 800;">${escapeHtml(o.stage || 'ASSEMBLY')}${o.line ? `<div style="color:#38bdf8;font-size:0.69rem;font-weight:700;">📍 ${escapeHtml(o.line)}</div>` : ''}</td>
                      <td style="padding: 0.5rem 0.55rem; font-family: monospace; color: #fde68a; font-size: 0.74rem;">${escapeHtml(o.workDate || ws.workDate)}<div style="color:#94a3b8;font-size:0.68rem;">${escapeHtml(o.shiftLabel || ws.shiftLabel)}</div></td>
                      <td style="padding: 0.5rem 0.6rem; color: #f8fafc; font-weight: 700; font-size: 0.76rem;">${escapeHtml(o.receiver || '—')}<div style="color:#94a3b8;font-size:0.67rem;">${escapeHtml(o.receivedAt || '')}</div></td>
                      <td style="padding: 0.5rem 0.6rem;">${cHtml}</td>
                      <td style="padding: 0.5rem 0.6rem;">${aHtml}</td>
                      <td style="padding: 0.5rem 0.55rem; text-align: right; font-family: monospace; font-weight: 800; color: #34d399;">${new Set(oItems.map(it => padCode9(it.artCode) || String(it.artCode || it.nomenclature || it.id || '').trim())).size} mã / ${formatNumber(oQty)}</td>
                      <td style="padding: 0.5rem 0.5rem; text-align: center; white-space: nowrap;">
                        <button type="button" onclick="event.stopPropagation(); window.openMatInternalOrder('${escapeHtml(o.id)}')" style="padding: 0.24rem 0.5rem; border-radius: 6px; font-size: 0.72rem; font-weight: 800; cursor: pointer; background: rgba(56,189,248,0.18); color: #38bdf8; border: 1px solid rgba(56,189,248,0.45); margin-right: 0.22rem;">👁️ Mở</button>
                        ${admin ? `<button type="button" onclick="event.stopPropagation(); window.deleteMatInternalOrder('${escapeHtml(o.id)}')" title="Admin xóa phiếu" style="padding: 0.24rem 0.45rem; border-radius: 6px; font-size: 0.72rem; cursor: pointer; background: rgba(239,68,68,0.16); color: #f87171; border: 1px solid rgba(239,68,68,0.4);">🗑️</button>` : ''}
                      </td>
                    </tr>
                  `;
                }).join('')}
              </tbody>
            </table>
          </div>
        </div>
      `;
    }

    return `
      <div style="width: 100%; max-width: 100%; margin: 0; padding: 0.2rem 0 2.2rem 0;">
        ${subTabBarHtml}

        <!-- THANH ĐIỀU HƯỚNG 4 KHU VỰC TÁCH BIỆT CỦA INTERNAL ORDER -->
        <div style="background: linear-gradient(135deg, rgba(15,23,42,0.96), rgba(30,41,59,0.92)); border: 1px solid rgba(56,189,248,0.35); border-radius: 14px; padding: 0.85rem 1.05rem; margin-bottom: 0.95rem;">
          <div style="display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 0.65rem;">
            <div style="display: flex; flex-wrap: wrap; gap: 0.45rem;">
              ${tabBtn('overview', '📊 Tổng Quan Ngày / Ca')}
              ${tabBtn('create', draftOrders.length > 0 ? `➕ Tạo Internal Order (${draftOrders.length} lưu tạm)` : '➕ Tạo Internal Order', draftOrders.length > 0)}
              ${tabBtn('list', `📋 Danh Sách Order (${orders.length})`)}
              ${tabBtn('roles', admin ? `🛡️ Duyệt Quyền IO (${pendingRoleReqs.length})` : '📝 Xin Quyền IO', admin && pendingRoleReqs.length > 0)}
            </div>
            <div style="display: flex; flex-wrap: wrap; gap: 0.4rem; font-size: 0.73rem;">
              <span style="background: rgba(245,158,11,0.16); color: #fbbf24; border: 1px solid rgba(245,158,11,0.4); padding: 0.2rem 0.55rem; border-radius: 999px; font-weight: 800;">🟡 Chờ XN: ${cntWaitConfirm}</span>
              <span style="background: rgba(168,85,247,0.16); color: #c084fc; border: 1px solid rgba(168,85,247,0.4); padding: 0.2rem 0.55rem; border-radius: 999px; font-weight: 800;">🟣 Chờ Approval: ${cntWaitApproval}</span>
              <span style="background: rgba(16,185,129,0.16); color: #34d399; border: 1px solid rgba(16,185,129,0.4); padding: 0.2rem 0.55rem; border-radius: 999px; font-weight: 800;">🟢 Đã Approval: ${cntApproved}</span>
            </div>
          </div>
        </div>

        ${mainBodyHtml}
      </div>
    `;
  }

  /* ========================================================================
   * PUBLIC HANDLERS
   * ======================================================================== */
  window.renderMaterialInternalOrderSection = renderMaterialInternalOrderSection;
  window.stopMatIoCamera = stopIoCamera;

  window.setMatIoViewTab = function (tab) {
    stopIoCamera();
    IoState.activeOrderId = '';
    IoState.editingOrderMeta = false;
    IoState.editingItemId = '';
    IoState.viewTab = tab || 'list';
    rerender();
  };

  window.setMatIoField = function (field, val) {
    IoState[field] = val;
  };

  window.setMatIoFieldAndRender = function (field, val) {
    IoState[field] = val;
    rerender();
  };

  window.setMatIoStatusFilter = function (st) {
    IoState.statusFilter = st || 'ALL';
    rerender();
  };

  window.clearMatIoDateShiftFilter = function () {
    IoState.dateShiftFilter = '';
    rerender();
  };

  window.jumpMatIoToListWithStatus = function (st) {
    IoState.statusFilter = st || 'ALL';
    IoState.dateShiftFilter = '';
    IoState.viewTab = 'list';
    rerender();
  };

  window.jumpMatIoToListWithShift = function (key) {
    IoState.dateShiftFilter = key || '';
    IoState.statusFilter = 'ALL';
    IoState.viewTab = 'list';
    rerender();
  };

  window.handleMatIoLineChange = function (val) {
    IoState.newOrderLine = val || '';
    if (window.ApprovalScopeHelper && typeof window.ApprovalScopeHelper.resolveGldForScope === 'function') {
      const g = window.ApprovalScopeHelper.resolveGldForScope([IoState.newOrderLine, IoState.newOrderReceiver].filter(Boolean).join(' '));
      if (g && g.fullName) {
        IoState.newOrderAssignedGld = g.fullName;
        rerender();
      }
    }
  };

  window.createMatInternalOrder = async function () {
    if (!hasIoRole('receiver')) {
      if (window.showToast) window.showToast('error', '⛔ Bạn chưa có quyền Nhận Internal Order.');
      return;
    }
    const name = (IoState.newOrderName || '').trim() || defaultOrderName();
    const receiver = (IoState.newOrderReceiver || '').trim() || getCurrentUserLabel();
    const lineVal = (IoState.newOrderLine || '').trim();
    const nowStr = nowDateTimeStr();
    const ws = computeWorkDateAndShift(nowStr);
    const chosenShiftLabel = (IoState.newOrderShift || '').trim() || ws.shiftLabel;
    const chosenShift = chosenShiftLabel.includes('Đêm') ? 'NIGHT' : 'DAY';
    const resolvedGld = IoState.newOrderAssignedGld
      || (window.ApprovalScopeHelper && window.ApprovalScopeHelper.resolveGldForScope([lineVal, receiver].filter(Boolean).join(' '))?.fullName)
      || '';
    const scopeInfo = (window.ApprovalScopeHelper && typeof window.ApprovalScopeHelper.extractScope === 'function')
      ? window.ApprovalScopeHelper.extractScope([lineVal, receiver].filter(Boolean).join(' '))
      : { line: '', kip: '' };

    const newOrder = {
      id: `io_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      name,
      workcell: IoState.newOrderWorkcell || 'WCB',
      stage: IoState.newOrderStage || 'ASSEMBLY',
      line: lineVal,
      kip: scopeInfo.kip || '',
      assignedGldName: resolvedGld,
      receiver,
      receiverUsername: getCurrentUsername(),
      receivedAt: nowStr,
      workDate: ws.workDate,
      shift: chosenShift,
      shiftLabel: chosenShiftLabel,
      updatedAt: nowStr,
      draftSavedAt: nowStr,
      status: 'DRAFT',
      isLocalDraft: true, // Chỉ ghi nhận vào Danh sách Order chính thức sau khi ấn Hoàn Thành Nhập
      confirmedBy: '',
      confirmedAt: '',
      approvedBy: '',
      approvedAt: '',
      note: (IoState.newOrderNote || '').trim(),
      items: []
    };
    IoState.draftOrders.unshift(newOrder);
    IoState.activeOrderId = newOrder.id;
    IoState.newOrderName = '';
    IoState.newOrderNote = '';
    saveLocalCache();
    if (window.showToast) window.showToast('info', `📝 Đã mở phiếu nháp "${name}" — hãy chụp tem NVL rồi ấn "📤 Hoàn Thành Nhập" để ghi nhận chính thức (hoặc Lưu Tạm / Hủy).`);
    rerender();
  };

  window.openMatInternalOrder = function (orderId) {
    stopIoCamera();
    IoState.activeOrderId = orderId || '';
    IoState.itemListQuery = '';
    IoState.editingItemId = '';
    IoState.editingOrderMeta = false;
    rerender();
  };

  window.closeMatIoActiveOrder = function () {
    const cur = findAnyOrderById(IoState.activeOrderId);
    const wasDraft = isLocalDraftOrder(cur);
    stopIoCamera();
    IoState.activeOrderId = '';
    IoState.editingItemId = '';
    IoState.editingOrderMeta = false;
    IoState.viewTab = wasDraft ? 'create' : 'list';
    rerender();
  };

  // LƯU TẠM PHIẾU ĐANG TẠO (chưa ghi nhận vào Danh sách Order chính thức)
  window.saveMatIoDraftOrder = async function (orderId) {
    const order = findAnyOrderById(orderId || IoState.activeOrderId);
    if (!order) return;
    order.draftSavedAt = nowDateTimeStr();
    order.updatedAt = order.draftSavedAt;
    if (isLocalDraftOrder(order)) {
      saveLocalCache();
    } else {
      await persistOrderAction({ action: 'upsert_order', order });
    }
    stopIoCamera();
    IoState.activeOrderId = '';
    IoState.viewTab = 'create';
    if (window.showToast) window.showToast('success', `💾 Đã lưu tạm phiếu "${order.name}"! Bạn có thể tiếp tục nhập bất cứ lúc nào trong mục "➕ Tạo Internal Order".`);
    rerender();
  };

  // HỦY PHIẾU ĐANG TẠO / LƯU TẠM (xóa bỏ hoàn toàn, không ghi nhận)
  window.cancelMatIoDraftOrder = async function (orderId) {
    const order = findAnyOrderById(orderId || IoState.activeOrderId);
    if (!order) return;
    if (normalizeOrderStatus(order) !== 'DRAFT' && !isAdminUser()) {
      if (window.showToast) window.showToast('error', '⛔ Phiếu đã hoàn thành nhập — chỉ Admin mới có thể xóa.');
      return;
    }
    if (typeof window.confirm === 'function' && !window.confirm(`Xác nhận HỦY bỏ phiếu "${order.name}"? Toàn bộ dữ liệu nháp của phiếu này sẽ bị xóa và không được ghi nhận.`)) {
      return;
    }
    stopIoCamera();
    if (isLocalDraftOrder(order)) {
      IoState.draftOrders = (IoState.draftOrders || []).filter(o => o && o.id !== order.id);
      saveLocalCache();
    } else {
      IoState.orders = (IoState.orders || []).filter(o => o && o.id !== order.id);
      await persistOrderAction({ action: 'delete_order', orderId: order.id });
    }
    if (IoState.activeOrderId === order.id) {
      IoState.activeOrderId = '';
      IoState.viewTab = 'create';
    }
    if (window.showToast) window.showToast('info', `❌ Đã hủy phiếu "${order.name}".`);
    rerender();
  };

  window.deleteMatInternalOrder = async function (orderId) {
    if (!isAdminUser()) {
      if (window.showToast) window.showToast('error', '⛔ Chỉ Admin mới có quyền xóa Internal Order.');
      return;
    }
    const target = IoState.orders.find(o => o.id === orderId);
    if (!target) return;
    if (typeof window.confirm === 'function' && !window.confirm(`Admin xác nhận XÓA Internal Order "${target.name}"?`)) return;
    IoState.orders = IoState.orders.filter(o => o.id !== orderId);
    if (IoState.activeOrderId === orderId) IoState.activeOrderId = '';
    await persistOrderAction({ action: 'delete_order', orderId });
    if (window.showToast) window.showToast('info', `Đã xóa Internal Order "${target.name}".`);
    rerender();
  };

  // WORKFLOW STEP 1 -> 2: Người nhận xác nhận HOÀN THÀNH NHẬP -> Ghi nhận chính thức vào Danh sách Order & Chờ GLD xác nhận
  window.submitMatIoForConfirm = async function (orderId) {
    if (!hasIoRole('receiver') && !isAdminUser()) {
      if (window.showToast) window.showToast('error', '⛔ Bạn không có quyền Người nhận.');
      return;
    }
    const order = findAnyOrderById(orderId);
    if (!order) return;
    if (!order.items || order.items.length === 0) {
      if (window.showToast) window.showToast('warning', '⚠️ Phiếu chưa có tem NVL nào — vui lòng quét ít nhất 1 tem trước khi hoàn thành nhập!');
      return;
    }
    const wasLocalDraft = isLocalDraftOrder(order);
    order.status = 'WAIT_CONFIRM';
    order.submittedForConfirmAt = nowDateTimeStr();
    order.updatedAt = order.submittedForConfirmAt;
    if (!order.assignedGldName && window.ApprovalScopeHelper && typeof window.ApprovalScopeHelper.resolveGldForScope === 'function') {
      const g = window.ApprovalScopeHelper.resolveGldForScope([order.line, order.receiver].filter(Boolean).join(' '));
      if (g && g.fullName) order.assignedGldName = g.fullName;
    }
    delete order.isLocalDraft;
    delete order.draftSavedAt;

    if (wasLocalDraft) {
      IoState.draftOrders = (IoState.draftOrders || []).filter(o => o && o.id !== order.id);
      if (!IoState.orders.some(o => o && o.id === order.id)) {
        IoState.orders.unshift(order);
      }
    }
    await persistOrderAction({ action: 'upsert_order', order });
    const gldNote = order.assignedGldName ? ` — đã gửi GLD xác nhận: ${order.assignedGldName}` : ' — chuyển sang Chờ GLD xác nhận';
    if (window.showToast) window.showToast('success', `📤 Đã ghi nhận chính thức phiếu "${order.name}"${gldNote}!`);
    rerender();
  };

  // WORKFLOW STEP 2 -> 3: Leader / Group LD xác nhận -> Chờ Approval
  window.confirmMatIoByLeader = async function (orderId) {
    if (!hasIoRole('confirmer')) {
      if (window.showToast) window.showToast('error', '⛔ Bạn chưa được cấp quyền Người xác nhận (Leader / Group LD).');
      return;
    }
    const order = IoState.orders.find(o => o.id === orderId);
    if (!order) return;
    if (window.ApprovalScopeHelper && typeof window.ApprovalScopeHelper.canApproveFeederRecord === 'function') {
      const check = window.ApprovalScopeHelper.canApproveFeederRecord(order, false);
      if (!check.allowed) {
        if (window.showToast) window.showToast('error', check.reason);
        else alert(check.reason);
        return;
      }
    }
    order.status = 'WAIT_APPROVAL';
    order.confirmedBy = getCurrentUserLabel();
    order.confirmedAt = nowDateTimeStr();
    order.updatedAt = order.confirmedAt;
    await persistOrderAction({ action: 'upsert_order', order });
    if (window.showToast) window.showToast('success', `✅ ${order.confirmedBy} đã xác nhận phiếu "${order.name}" — chuyển sang Chờ Approval!`);
    rerender();
  };

  // WORKFLOW STEP 3: Approval phê duyệt cuối cùng
  window.approveMatIoOrder = async function (orderId) {
    if (!hasIoRole('approver')) {
      if (window.showToast) window.showToast('error', '⛔ Bạn chưa được cấp quyền Approval.');
      return;
    }
    const order = IoState.orders.find(o => o.id === orderId);
    if (!order) return;
    order.status = 'APPROVED';
    order.approvedBy = getCurrentUserLabel();
    order.approvedAt = nowDateTimeStr();
    order.updatedAt = order.approvedAt;
    await persistOrderAction({ action: 'upsert_order', order });
    if (window.showToast) window.showToast('success', `🏆 ${order.approvedBy} đã Approval hoàn tất phiếu "${order.name}"!`);
    rerender();
  };

  // ADMIN SỬA THÔNG TIN PHIẾU
  window.toggleMatIoEditOrderMeta = function () {
    if (!isAdminUser()) return;
    const order = findAnyOrderById(IoState.activeOrderId);
    if (!order) return;
    IoState.editingOrderMeta = !IoState.editingOrderMeta;
    if (IoState.editingOrderMeta) {
      IoState.editOrderName = order.name || '';
      IoState.editOrderWorkcell = order.workcell || 'WCB';
      IoState.editOrderStage = order.stage || 'ASSEMBLY';
      IoState.editOrderReceiver = order.receiver || '';
      IoState.editOrderNote = order.note || '';
    }
    rerender();
  };

  window.saveMatIoEditOrderMeta = async function () {
    if (!isAdminUser()) return;
    const order = findAnyOrderById(IoState.activeOrderId);
    if (!order) return;
    order.name = (IoState.editOrderName || '').trim() || order.name;
    order.workcell = IoState.editOrderWorkcell || order.workcell;
    order.stage = IoState.editOrderStage || order.stage;
    order.receiver = (IoState.editOrderReceiver || '').trim() || order.receiver;
    order.note = (IoState.editOrderNote || '').trim();
    order.updatedAt = nowDateTimeStr();
    IoState.editingOrderMeta = false;
    if (isLocalDraftOrder(order)) saveLocalCache();
    else await persistOrderAction({ action: 'upsert_order', order });
    if (window.showToast) window.showToast('success', '✅ Admin đã cập nhật thông tin phiếu Internal Order!');
    rerender();
  };

  // ADMIN SỬA TỪNG DÒNG MÃ / RECID
  window.startMatIoEditItem = function (itemId) {
    if (!isAdminUser()) return;
    const order = findAnyOrderById(IoState.activeOrderId);
    if (!order) return;
    const it = (order.items || []).find(x => x.id === itemId);
    if (!it) return;
    IoState.editingItemId = itemId;
    IoState.editItemArt = it.artCode || '';
    IoState.editItemNomen = it.nomenclature || '';
    IoState.editItemDate = it.labelDate || '';
    IoState.editItemQty = String(it.quantity || '');
    IoState.editItemRecid = it.recid || '';
    rerender();
  };

  window.cancelMatIoEditItem = function () {
    IoState.editingItemId = '';
    rerender();
  };

  window.saveMatIoEditItem = async function (itemId) {
    if (!isAdminUser()) return;
    const order = findAnyOrderById(IoState.activeOrderId);
    if (!order) return;
    const it = (order.items || []).find(x => x.id === itemId);
    if (!it) return;
    const newRecid = (IoState.editItemRecid || '').trim();
    if (newRecid) {
      const dup = findDuplicateRecid(newRecid, itemId);
      if (dup) {
        if (window.showToast) window.showToast('error', `⛔ Không thể lưu — RECID "${newRecid}" đã trùng với phiếu "${dup.orderName}"!`);
        return;
      }
    }
    it.artCode = padCode9(IoState.editItemArt || it.artCode);
    it.normCode = normalize1C(it.artCode);
    it.nomenclature = (IoState.editItemNomen || '').trim() || it.nomenclature;
    it.labelDate = (IoState.editItemDate || '').trim();
    const qn = parseFloat(String(IoState.editItemQty || '').replace(',', '.'));
    if (Number.isFinite(qn) && qn > 0) it.quantity = qn;
    it.recid = newRecid;
    order.updatedAt = nowDateTimeStr();
    IoState.editingItemId = '';
    if (isLocalDraftOrder(order)) saveLocalCache();
    else await persistOrderAction({ action: 'upsert_order', order });
    if (window.showToast) window.showToast('success', '✅ Admin đã lưu chỉnh sửa dòng mã / RECID!');
    rerender();
  };

  window.handleMatIoDraftArtInput = function (val) {
    IoState.draftArtCode = val || '';
    const info = lookupNomenclatureByArt(val);
    if (info.nomenclature) {
      IoState.draftNomenclature = info.nomenclature;
      const nomInp = document.getElementById('matIoDraftNomenInput');
      if (nomInp) nomInp.value = info.nomenclature;
    }
  };

  window.handleMatIoDraftRecidInput = function (val) {
    IoState.draftRecid = val || '';
    rerender();
    const inp = document.getElementById('matIoDraftRecidInput');
    if (inp) {
      inp.focus();
      try { inp.setSelectionRange(inp.value.length, inp.value.length); } catch (e) {}
    }
  };

  window.clearMatIoDraft = function () {
    IoState.draftThumbUrl = '';
    IoState.draftArtCode = '';
    IoState.draftNomenclature = '';
    IoState.draftDate = '';
    IoState.draftQuantity = '';
    IoState.draftRecid = '';
    IoState.draftScanSource = '';
    rerender();
  };

  window.confirmAddMatIoItem = async function () {
    const order = findAnyOrderById(IoState.activeOrderId);
    if (!order) return;
    const artRaw = (IoState.draftArtCode || '').trim();
    const qtyNum = parseFloat(String(IoState.draftQuantity || '').replace(',', '.'));
    const recid = (IoState.draftRecid || '').trim();

    // CHẶN TUYỆT ĐỐI TRÙNG RECID
    if (recid) {
      const dup = findDuplicateRecid(recid);
      if (dup) {
        if (window.showToast) window.showToast('error', `⛔ CHẶN TRÙNG RECID ${recid}! Đã tồn tại trong phiếu "${dup.orderName}" — nguyên tắc không cho phép xác nhận trùng.`);
        rerender();
        return;
      }
    }
    if (!artRaw) {
      if (window.showToast) window.showToast('warning', 'Vui lòng chụp tem hoặc nhập Art (Mã 1C Code).');
      return;
    }
    if (!Number.isFinite(qtyNum) || qtyNum <= 0) {
      if (window.showToast) window.showToast('warning', 'Vui lòng nhập Quantity hợp lệ (> 0).');
      return;
    }
    const art9 = padCode9(artRaw);
    const masterInfo = lookupNomenclatureByArt(art9);
    const nom = (IoState.draftNomenclature || '').trim() || masterInfo.nomenclature || '(Chưa có tên 1C)';

    const item = {
      id: `ioi_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      artCode: art9,
      normCode: normalize1C(art9),
      nomenclature: nom,
      isSfg: masterInfo.isSfg || /^ajax\b/i.test(nom),
      labelDate: (IoState.draftDate || '').trim() || todayDotStr(),
      quantity: qtyNum,
      recid,
      receivedAt: nowDateTimeStr(),
      receivedBy: order.receiver || getCurrentUserLabel(),
      thumbDataUrl: IoState.draftThumbUrl || ''
    };

    order.items = Array.isArray(order.items) ? order.items : [];
    order.items.unshift(item);
    order.updatedAt = nowDateTimeStr();

    if (isLocalDraftOrder(order)) {
      saveLocalCache();
    } else {
      await persistOrderAction({ action: 'upsert_order', order });
    }
    window.clearMatIoDraft();
    if (window.showToast) window.showToast('success', `✅ Đã thêm ${art9} (SL: ${formatNumber(qtyNum)}) vào "${order.name}"!`);
  };

  window.deleteMatIoItem = async function (itemId) {
    const order = findAnyOrderById(IoState.activeOrderId);
    if (!order) return;
    const status = normalizeOrderStatus(order);
    if (!isAdminUser() && status !== 'DRAFT') {
      if (window.showToast) window.showToast('error', '⛔ Chỉ Admin mới có quyền xóa dòng sau khi phiếu đã gửi xác nhận.');
      return;
    }
    order.items = (order.items || []).filter(it => it.id !== itemId);
    order.updatedAt = nowDateTimeStr();
    if (isLocalDraftOrder(order)) {
      saveLocalCache();
    } else {
      await persistOrderAction({ action: 'upsert_order', order });
    }
    rerender();
  };

  // ROLE REQUEST HANDLERS
  window.submitMatIoRoleRequest = async function () {
    const roles = [];
    if (IoState.reqRoleReceiver) roles.push('receiver');
    if (IoState.reqRoleConfirmer) roles.push('confirmer');
    if (IoState.reqRoleApprover) roles.push('approver');
    if (roles.length === 0) {
      if (window.showToast) window.showToast('warning', 'Vui lòng tích chọn ít nhất 1 quyền cần đăng ký.');
      return;
    }
    const uname = getCurrentUsername() || getCurrentUserLabel().toLowerCase().replace(/\s+/g, '.');
    const reqObj = {
      id: `ior_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      username: uname,
      fullName: getCurrentUserLabel(),
      requestedRoles: roles,
      note: (IoState.reqRoleNote || '').trim(),
      status: 'PENDING',
      submittedAt: nowDateTimeStr()
    };
    IoState.rolesData.requests.unshift(reqObj);
    IoState.reqRoleNote = '';
    await persistRoleAction({ action: 'request_role', request: reqObj });
    if (window.showToast) window.showToast('success', '📨 Đã gửi yêu cầu cấp quyền Internal Order cho Admin phê duyệt!');
    rerender();
  };

  window.approveMatIoRoleRequest = async function (reqId) {
    if (!isAdminUser()) return;
    await persistRoleAction({ action: 'approve_request', requestId: reqId, reviewedBy: getCurrentUserLabel() });
    if (window.showToast) window.showToast('success', '✅ Admin đã phê duyệt quyền Internal Order cho User!');
    rerender();
  };

  window.rejectMatIoRoleRequest = async function (reqId) {
    if (!isAdminUser()) return;
    const reason = (typeof window.prompt === 'function') ? (window.prompt('Lý do từ chối (tùy chọn):', '') || '') : '';
    await persistRoleAction({ action: 'reject_request', requestId: reqId, reviewedBy: getCurrentUserLabel(), rejectReason: reason });
    if (window.showToast) window.showToast('info', '❌ Đã từ chối yêu cầu cấp quyền.');
    rerender();
  };

  window.revokeMatIoUserRoles = async function (username) {
    if (!isAdminUser()) return;
    await persistRoleAction({ action: 'set_grant', username, roles: [], reviewedBy: getCurrentUserLabel() });
    if (window.showToast) window.showToast('info', `Đã thu hồi quyền IO của ${username}.`);
    rerender();
  };

  // CAMERA & FILE HANDLERS
  window.handleMatIoLabelFile = async function (inputEl) {
    const file = inputEl && inputEl.files && inputEl.files[0];
    if (!file) return;
    await analyzeLabelImage(file);
    try { inputEl.value = ''; } catch (e) {}
  };

  window.clearMatIoBatchResults = function () {
    IoState.batchScanResults = [];
    IoState.batchScanStatus = '';
    rerender();
  };

  window.loadMatIoBatchResultToDraft = function (idx) {
    const br = (IoState.batchScanResults || [])[idx];
    if (!br) return;
    IoState.draftArtCode = br.artCode || '';
    IoState.draftNomenclature = br.nomenclature || '';
    IoState.draftDate = br.labelDate || '';
    IoState.draftQuantity = br.quantity || '';
    IoState.draftRecid = br.recid || '';
    IoState.draftThumbUrl = br.thumbDataUrl || '';
    IoState.draftScanSource = br.source || 'Quét lô';
    rerender();
  };

  async function runMatIoBatchSources(entries) {
    if (!Array.isArray(entries) || !entries.length) return;
    const order = findAnyOrderById(IoState.activeOrderId);
    if (!order) {
      if (window.showToast) window.showToast('warning', 'Vui lòng mở một phiếu Internal Order trước khi quét lô.');
      return;
    }

    IoState.isScanning = true;
    IoState.batchScanResults = [];
    let addedCount = 0;
    let dupCount = 0;
    let reviewCount = 0;
    const receiverLabel = getCurrentUserLabel();

    for (let i = 0; i < entries.length; i++) {
      const entry = entries[i];
      const fileName = entry.name || `Tem #${i + 1}`;
      IoState.batchScanStatus = `Đang khử chói & nhận diện tem ${i + 1}/${entries.length}: ${fileName}...`;
      rerender();
      try {
        const res = await extractSingleLabelData(entry.source);
        const art = padCode9(res.artCode || '');
        const qty = Number(res.quantity) || 0;
        const recid = String(res.recid || '').trim();
        const nom = res.nomenclature || (art ? (lookupNomenclatureByArt(art)?.nomenclature || '') : '');

        if (recid) {
          const dupHit = findDuplicateRecid(recid, '');
          if (dupHit) {
            dupCount++;
            IoState.batchScanResults.push({
              fileName,
              status: 'DUP',
              thumbDataUrl: res.thumbDataUrl || '',
              artCode: art,
              nomenclature: nom,
              quantity: qty ? String(qty) : '',
              labelDate: res.labelDate || '',
              recid,
              source: res.source || '',
              message: `Trùng RECID ${recid} (đã có ở "${dupHit.orderName}") — đã tự chặn.`
            });
            continue;
          }
        }

        if (art && qty > 0) {
          const newItem = {
            id: `ioi_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
            artCode: art,
            nomenclature: nom || `Mã 1C ${art}`,
            labelDate: res.labelDate || '',
            quantity: qty,
            recid,
            thumbDataUrl: res.thumbDataUrl || '',
            receivedBy: receiverLabel,
            receivedAt: nowDateTimeStr()
          };
          if (!Array.isArray(order.items)) order.items = [];
          order.items.unshift(newItem);
          order.updatedAt = nowDateTimeStr();
          addedCount++;
          IoState.batchScanResults.push({
            fileName,
            status: 'ADDED',
            thumbDataUrl: res.thumbDataUrl || '',
            artCode: art,
            nomenclature: newItem.nomenclature,
            quantity: String(qty),
            labelDate: newItem.labelDate,
            recid,
            source: res.source || '',
            message: `Đã nhận: ${art} • SL ${formatNumber(qty)}${recid ? ' • RECID ' + recid : ''} (${res.source})`
          });
        } else {
          reviewCount++;
          IoState.batchScanResults.push({
            fileName,
            status: 'REVIEW',
            thumbDataUrl: res.thumbDataUrl || '',
            artCode: art,
            nomenclature: nom,
            quantity: qty ? String(qty) : '',
            labelDate: res.labelDate || '',
            recid,
            source: res.source || '',
            message: `Ảnh bị lóa/mờ (${art ? 'Art ' + art : 'chưa rõ Art'}, ${qty > 0 ? 'SL ' + qty : 'chưa rõ SL'}) — bấm "Nạp vào form sửa".`
          });
        }
      } catch (err) {
        reviewCount++;
        IoState.batchScanResults.push({
          fileName,
          status: 'REVIEW',
          thumbDataUrl: '',
          artCode: '',
          nomenclature: '',
          quantity: '',
          labelDate: '',
          recid: '',
          source: 'Lỗi đọc ảnh',
          message: `Không đọc được ảnh (${err && err.message ? err.message : 'lỗi ảnh'}).`
        });
      }
    }

    IoState.isScanning = false;
    IoState.batchScanStatus = '';
    if (addedCount > 0) {
      if (isLocalDraftOrder(order)) {
        order.draftSavedAt = nowDateTimeStr();
        saveLocalCache();
      } else {
        await persistOrderAction({ action: 'upsert_order', order });
      }
    }
    if (window.showToast) {
      window.showToast(
        addedCount > 0 ? 'success' : 'warning',
        `📚 Quét lô ${entries.length} ảnh hoàn tất: ✅ +${addedCount} tem vào phiếu${dupCount ? `, ⛔ ${dupCount} trùng RECID` : ''}${reviewCount ? `, ⚠️ ${reviewCount} cần kiểm tra lại` : ''}.`
      );
    }
    rerender();
  }

  window.handleMatIoBatchFiles = async function (inputEl) {
    const files = inputEl && inputEl.files ? Array.from(inputEl.files) : [];
    if (!files.length) return;
    await runMatIoBatchSources(files.map(f => ({ name: f.name, source: f })));
    try { inputEl.value = ''; } catch (e) {}
  };

  window.captureMatIoBatchFrame = function () {
    const v = document.getElementById('matIoCamVideo');
    if (!v || !v.videoWidth) {
      if (window.showToast) window.showToast('warning', 'Camera đang khởi động, vui lòng đợi 1 giây rồi bấm chụp lại.');
      return;
    }
    const c = document.createElement('canvas');
    c.width = v.videoWidth;
    c.height = v.videoHeight;
    c.getContext('2d').drawImage(v, 0, 0);
    const dataUrl = c.toDataURL('image/jpeg', 0.92);

    const tc = document.createElement('canvas');
    const ts = Math.min(1, 180 / Math.max(c.width, c.height));
    tc.width = Math.max(1, Math.round(c.width * ts));
    tc.height = Math.max(1, Math.round(c.height * ts));
    tc.getContext('2d').drawImage(c, 0, 0, tc.width, tc.height);
    const thumbDataUrl = tc.toDataURL('image/jpeg', 0.7);

    if (!Array.isArray(IoState.batchCapturedQueue)) IoState.batchCapturedQueue = [];
    const idx = IoState.batchCapturedQueue.length + 1;
    IoState.batchCapturedQueue.push({
      id: `q_${Date.now()}_${idx}`,
      name: `Ảnh chụp tem #${idx}`,
      dataUrl,
      thumbDataUrl
    });
    if (window.showToast) window.showToast('info', `📸 Đã chụp ảnh #${idx} — tiếp tục chụp thêm hoặc bấm "Quét & Nhận Diện Tất Cả".`);
    rerender();
  };

  window.removeMatIoBatchQueueItem = function (idx) {
    if (!Array.isArray(IoState.batchCapturedQueue)) return;
    IoState.batchCapturedQueue.splice(idx, 1);
    rerender();
  };

  window.clearMatIoBatchQueue = function () {
    IoState.batchCapturedQueue = [];
    rerender();
  };

  window.processMatIoBatchQueue = async function () {
    const queue = Array.isArray(IoState.batchCapturedQueue) ? IoState.batchCapturedQueue.slice() : [];
    if (!queue.length) return;
    stopIoCamera();
    IoState.batchCapturedQueue = [];
    await runMatIoBatchSources(queue.map(q => ({ name: q.name, source: q.dataUrl })));
  };

  // CHỤP / NHẬN DIỆN TỜ PHIẾU INTERNAL ORDER (A4)
  async function processPrintedSheetSource(fileOrDataUrl) {
    if (!fileOrDataUrl) return;

    IoState.isScanningPrintedSheet = true;
    IoState.printedSheetScanStatus = 'Đang nạp ảnh tờ phiếu Internal Order...';
    rerender();

    try {
      // Load ảnh vào canvas gốc (max 2200px để giữ chữ bảng sắc nét)
      const imgObj = await new Promise((resolve, reject) => {
        const loadSrc = (src) => {
          const im = new Image();
          im.onload = () => resolve(im);
          im.onerror = reject;
          im.src = src;
        };
        if (typeof fileOrDataUrl === 'string') {
          loadSrc(fileOrDataUrl);
        } else {
          const reader = new FileReader();
          reader.onload = () => loadSrc(reader.result);
          reader.onerror = reject;
          reader.readAsDataURL(fileOrDataUrl);
        }
      });

      const baseCanvas = document.createElement('canvas');
      const maxDim = 2200;
      const scale = Math.min(1, maxDim / Math.max(imgObj.width || 1, imgObj.height || 1));
      baseCanvas.width = Math.max(1, Math.round((imgObj.width || 1) * scale));
      baseCanvas.height = Math.max(1, Math.round((imgObj.height || 1) * scale));
      baseCanvas.getContext('2d').drawImage(imgObj, 0, 0, baseCanvas.width, baseCanvas.height);

      // Tạo thumbnail xem trước
      const tCanvas = document.createElement('canvas');
      const tScale = Math.min(1, 320 / Math.max(baseCanvas.width, baseCanvas.height));
      tCanvas.width = Math.max(1, Math.round(baseCanvas.width * tScale));
      tCanvas.height = Math.max(1, Math.round(baseCanvas.height * tScale));
      tCanvas.getContext('2d').drawImage(baseCanvas, 0, 0, tCanvas.width, tCanvas.height);
      const thumbDataUrl = tCanvas.toDataURL('image/jpeg', 0.72);

      // Helper chạy OCR 1 góc xoay (ưu tiên macOS Vision Local, fallback Client Tesseract.js v5)
      const ocrSheetAtAngle = async (deg, useServer) => {
        const enhCanvas = enhanceWmsCanvasForGlare(baseCanvas, 'sheet', deg);
        const dataUrl = enhCanvas.toDataURL('image/jpeg', 0.92);
        let rawText = '';
        let source = '';

        if (useServer) {
          try {
            const resp = await fetch('/api/ocr-internal-label', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ dataUrl })
            });
            if (resp && resp.ok) {
              const data = await resp.json();
              if (data && data.success && data.parsed && Array.isArray(data.parsed.rawLines)) {
                rawText = data.parsed.rawLines.join('\n');
                source = `Vision OCR (xoay ${deg}°)`;
              }
            }
          } catch (e) {}
        }

        if (!rawText) {
          rawText = await runClientSideOcr(dataUrl, 'eng');
          source = `Client OCR Khử Chói (xoay ${deg}°)`;
        }
        const parsed = parsePrintedInternalOrderText(rawText);
        return { parsed, rawText, source, deg };
      };

      // Tự động thử các góc xoay: nếu ảnh dọc (height > width) nhưng tờ phiếu in ngang -> ưu tiên 0°, 270°, 90°
      const anglesToTry = [0, 270, 90];
      let best = null;
      let serverAvailable = true;

      for (let ai = 0; ai < anglesToTry.length; ai++) {
        const deg = anglesToTry[ai];
        IoState.printedSheetScanStatus = `Đang đọc tờ phiếu Internal Order (thử góc xoay ${deg}° — bước ${ai + 1}/${anglesToTry.length})...`;
        rerender();
        const attempt = await ocrSheetAtAngle(deg, serverAvailable);
        if (attempt.source.startsWith('Client OCR')) serverAvailable = false;

        const score = (attempt.parsed.items.length * 10)
          + (attempt.parsed.orderCode ? 5 : 0)
          + (attempt.parsed.workcell ? 3 : 0)
          + (attempt.parsed.stage ? 2 : 0);

        if (!best || score > best.score) {
          best = { ...attempt, score };
        }
        // Nếu đã đọc được rõ ràng (>= 3 mã hoặc có cả orderCode & items) thì dừng sớm cho nhanh
        if (attempt.parsed.items.length >= 3 && attempt.parsed.orderCode) break;
      }

      const parsed = (best && best.parsed) || { orderName: '', workcell: '', stage: '', items: [] };
      if (parsed.orderName) IoState.newOrderName = parsed.orderName;
      if (parsed.workcell && WORKCELL_OPTIONS.includes(parsed.workcell)) IoState.newOrderWorkcell = parsed.workcell;
      if (parsed.stage && STAGE_OPTIONS.includes(parsed.stage)) IoState.newOrderStage = parsed.stage;

      IoState.printedSheetPreview = {
        orderName: parsed.orderName || IoState.newOrderName || defaultOrderName(),
        workcell: parsed.workcell || IoState.newOrderWorkcell || 'WCB',
        stage: parsed.stage || IoState.newOrderStage || 'ASSEMBLY',
        items: parsed.items || [],
        thumbDataUrl,
        source: (best && best.source) || 'OCR',
        rawText: (best && best.rawText) || ''
      };

      if (window.showToast) {
        window.showToast(
          parsed.items.length > 0 ? 'success' : 'warning',
          parsed.items.length > 0
            ? `📄 Đã nhận diện tờ phiếu "${IoState.printedSheetPreview.orderName}" với ${parsed.items.length} mã NVL! Kiểm tra nhanh rồi bấm "Tạo Phiếu Nháp Từ Tờ Phiếu Này".`
            : '⚠️ Đã đọc ảnh nhưng chưa tách được bảng mã 1C. Hãy kiểm tra hoặc chụp lại thẳng góc, đủ sáng hơn.'
        );
      }
    } catch (err) {
      if (window.showToast) window.showToast('error', `❌ Lỗi đọc ảnh tờ phiếu: ${err && err.message ? err.message : err}`);
    } finally {
      IoState.isScanningPrintedSheet = false;
      IoState.printedSheetScanStatus = '';
      rerender();
    }
  }

  window.handleMatIoPrintedSheetFile = async function (inputEl) {
    const file = inputEl && inputEl.files && inputEl.files[0];
    if (!file) return;
    await processPrintedSheetSource(file);
    try { inputEl.value = ''; } catch (e) {}
  };

  window.captureMatIoPrintedSheetFrame = async function () {
    const v = document.getElementById('matIoSheetCamVideo');
    if (!v || !v.videoWidth) {
      if (window.showToast) window.showToast('warning', 'Camera đang khởi động, vui lòng đợi 1 giây rồi bấm chụp lại.');
      return;
    }
    const c = document.createElement('canvas');
    c.width = v.videoWidth;
    c.height = v.videoHeight;
    c.getContext('2d').drawImage(v, 0, 0);
    const dataUrl = c.toDataURL('image/jpeg', 0.94);
    stopIoCamera();
    await processPrintedSheetSource(dataUrl);
  };

  window.updateMatIoSheetPreviewItem = function (idx, field, val) {
    if (!IoState.printedSheetPreview || !Array.isArray(IoState.printedSheetPreview.items)) return;
    const item = IoState.printedSheetPreview.items[idx];
    if (!item) return;
    if (field === 'artCode') {
      const code = padCode9(val);
      item.artCode = code || String(val || '').trim();
      const master = lookupNomenclatureByArt(item.artCode);
      if (master && master.nomenclature) item.nomenclature = master.nomenclature;
    } else if (field === 'quantity') {
      item.quantity = Number(val) || 0;
    } else {
      item[field] = val;
    }
    rerender();
  };

  window.removeMatIoSheetPreviewItem = function (idx) {
    if (!IoState.printedSheetPreview || !Array.isArray(IoState.printedSheetPreview.items)) return;
    IoState.printedSheetPreview.items.splice(idx, 1);
    rerender();
  };

  window.clearMatIoSheetPreview = function () {
    IoState.printedSheetPreview = null;
    rerender();
  };

  window.createMatIoFromPrintedSheet = async function () {
    if (!hasIoRole('receiver')) {
      if (window.showToast) window.showToast('error', '⛔ Bạn chưa có quyền Nhận Internal Order.');
      return;
    }
    const pv = IoState.printedSheetPreview;
    if (!pv || !Array.isArray(pv.items) || pv.items.length === 0) {
      if (window.showToast) window.showToast('warning', 'Không có mã NVL nào từ tờ phiếu để tạo Internal Order.');
      return;
    }

    const name = (IoState.newOrderName || pv.orderName || '').trim() || defaultOrderName();
    const receiver = (IoState.newOrderReceiver || '').trim() || getCurrentUserLabel();
    const lineVal = (IoState.newOrderLine || '').trim();
    const nowStr = nowDateTimeStr();
    const ws = computeWorkDateAndShift(nowStr);
    const chosenShiftLabel = (IoState.newOrderShift || '').trim() || ws.shiftLabel;
    const chosenShift = chosenShiftLabel.includes('Đêm') ? 'NIGHT' : 'DAY';
    const resolvedGld = IoState.newOrderAssignedGld
      || (window.ApprovalScopeHelper && window.ApprovalScopeHelper.resolveGldForScope([lineVal, receiver].filter(Boolean).join(' '))?.fullName)
      || '';
    const scopeInfo = (window.ApprovalScopeHelper && typeof window.ApprovalScopeHelper.extractScope === 'function')
      ? window.ApprovalScopeHelper.extractScope([lineVal, receiver].filter(Boolean).join(' '))
      : { line: '', kip: '' };

    const items = pv.items
      .filter(it => (it.artCode || '').trim())
      .map((it, idx) => ({
        id: `ioi_${Date.now()}_${idx}_${Math.random().toString(36).slice(2, 5)}`,
        artCode: padCode9(it.artCode) || String(it.artCode).trim(),
        nomenclature: String(it.nomenclature || '').trim() || `Mã 1C ${it.artCode}`,
        labelDate: ws.workDate || '',
        quantity: Number(it.quantity) || 1,
        recid: '',
        thumbDataUrl: '',
        receivedBy: receiver,
        receivedAt: nowStr
      }));

    const newOrder = {
      id: `io_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      name,
      workcell: IoState.newOrderWorkcell || pv.workcell || 'WCB',
      stage: IoState.newOrderStage || pv.stage || 'ASSEMBLY',
      line: lineVal,
      kip: scopeInfo.kip || '',
      assignedGldName: resolvedGld,
      receiver,
      receiverUsername: getCurrentUsername(),
      receivedAt: nowStr,
      workDate: ws.workDate,
      shift: chosenShift,
      shiftLabel: chosenShiftLabel,
      updatedAt: nowStr,
      draftSavedAt: nowStr,
      status: 'DRAFT',
      isLocalDraft: true,
      confirmedBy: '',
      confirmedAt: '',
      approvedBy: '',
      approvedAt: '',
      note: (IoState.newOrderNote || '').trim() || `Tạo tự động từ ảnh tờ phiếu IO (${pv.source || 'OCR'})`,
      items
    };

    IoState.draftOrders.unshift(newOrder);
    IoState.activeOrderId = newOrder.id;
    IoState.newOrderName = '';
    IoState.newOrderNote = '';
    IoState.printedSheetPreview = null;
    saveLocalCache();
    if (window.showToast) {
      window.showToast('success', `✅ Đã tạo phiếu nháp "${name}" gồm ${items.length} mã NVL từ tờ phiếu IO! Hãy kiểm tra lại rồi ấn "📤 Hoàn Thành Nhập".`);
    }
    rerender();
  };

  async function startIoCameraStream(mode, idealW, idealH, fallbackInputId) {
    stopIoCamera();
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      if (window.showToast) window.showToast('warning', 'Trình duyệt không hỗ trợ Camera trực tiếp — đang mở chụp ảnh từ thiết bị...');
      const fb = fallbackInputId ? document.getElementById(fallbackInputId) : null;
      if (fb) fb.click();
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: { ideal: IoState.camFacingMode },
          width: { ideal: idealW || 1280 },
          height: { ideal: idealH || 720 }
        },
        audio: false
      });
      IoState.camStream = stream;
      IoState.camMode = mode || 'single';
      IoState.isCamOpen = true;
      rerender();
      setTimeout(() => {
        const videoId = IoState.camMode === 'sheet' ? 'matIoSheetCamVideo' : 'matIoCamVideo';
        const v = document.getElementById(videoId);
        if (v) { v.srcObject = stream; v.play().catch(() => {}); }
      }, 60);
    } catch (e) {
      if (window.showToast) {
        window.showToast('warning', '⚠️ Không mở được Camera trực tiếp (vui lòng cấp quyền Camera trên trình duyệt) — chuyển sang chọn ảnh dự phòng.');
      }
      const fb = fallbackInputId ? document.getElementById(fallbackInputId) : null;
      if (fb) fb.click();
    }
  }

  window.toggleMatIoCamera = async function () {
    if (IoState.isCamOpen && IoState.camMode === 'single') { stopIoCamera(); rerender(); return; }
    await startIoCameraStream('single', 1280, 720, 'matIoNativeCamFallback');
  };

  window.toggleMatIoBatchCamera = async function () {
    if (IoState.isCamOpen && IoState.camMode === 'batch') { stopIoCamera(); rerender(); return; }
    await startIoCameraStream('batch', 1280, 720, 'matIoBatchFilesInput');
  };

  window.toggleMatIoSheetCamera = async function () {
    if (IoState.isCamOpen && IoState.camMode === 'sheet') { stopIoCamera(); rerender(); return; }
    await startIoCameraStream('sheet', 1920, 1080, 'matIoPrintedSheetCamInput');
  };

  window.switchMatIoCamFacing = async function () {
    const prevMode = IoState.camMode || 'single';
    IoState.camFacingMode = IoState.camFacingMode === 'environment' ? 'user' : 'environment';
    if (prevMode === 'sheet') {
      await startIoCameraStream('sheet', 1920, 1080, 'matIoPrintedSheetCamInput');
    } else if (prevMode === 'batch') {
      await startIoCameraStream('batch', 1280, 720, 'matIoBatchFilesInput');
    } else {
      await startIoCameraStream('single', 1280, 720, 'matIoNativeCamFallback');
    }
  };

  window.captureMatIoCamFrame = async function () {
    const v = document.getElementById('matIoCamVideo');
    if (!v || !v.videoWidth) return;
    const c = document.createElement('canvas');
    c.width = v.videoWidth;
    c.height = v.videoHeight;
    c.getContext('2d').drawImage(v, 0, 0);
    const dataUrl = c.toDataURL('image/jpeg', 0.9);
    stopIoCamera();
    await analyzeLabelImage(dataUrl);
  };

  window.handleMatIoOrderSearch = function (val) { IoState.orderListQuery = val || ''; rerender(); };
  window.handleMatIoItemSearch = function (val) { IoState.itemListQuery = val || ''; rerender(); };

  window.copyMatIoItemsTable = function () {
    const order = IoState.orders.find(o => o.id === IoState.activeOrderId);
    if (!order) return;
    const lines = [['Internal Order', 'Workcell', 'Công đoạn', 'Ngày', 'Ca', 'Người nhận', 'Người xác nhận', 'Approval', 'STT', 'Art (Mã 1C)', 'Tên NVL / SFG', 'Date', 'Quantity', 'RECID', 'Thời gian quét'].join('\t')];
    const ws = computeWorkDateAndShift(order.receivedAt);
    (order.items || []).forEach((it, idx) => {
      lines.push([order.name, order.workcell, order.stage || 'ASSEMBLY', order.workDate || ws.workDate, order.shiftLabel || ws.shiftLabel, order.receiver, order.confirmedBy || 'Chờ xác nhận', order.approvedBy || 'Chờ Approval', idx + 1, it.artCode, it.nomenclature, it.labelDate, it.quantity, it.recid, it.receivedAt].join('\t'));
    });
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(lines.join('\n')).then(() => {
        if (window.showToast) window.showToast('success', `✅ Đã copy ${(order.items || []).length} dòng Internal Order "${order.name}" vào Clipboard!`);
      }).catch(() => {});
    }
  };

  // Tự động đồng bộ liên tục mỗi 15 giây khi đang mở Mục 6 (không làm gián đoạn khi đang gõ hoặc quét Camera)
  if (!window._matIoContinuousPollerStarted) {
    window._matIoContinuousPollerStarted = true;
    setInterval(() => {
      if (document.visibilityState === 'hidden') return;
      const tabEl = document.getElementById('tab-material-mgmt');
      if (!tabEl || !tabEl.classList.contains('active')) return;
      if (!window.MaterialMgmtState || window.MaterialMgmtState.activeSubFunc !== 'internal_order') return;
      if (IoState.isCamOpen || IoState.isScanning || IoState.isScanningPrintedSheet) return;
      const ae = document.activeElement;
      if (ae && (ae.tagName === 'INPUT' || ae.tagName === 'TEXTAREA' || ae.tagName === 'SELECT')) return;
      loadAllFromServer(true);
    }, 15000);
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible' && window.MaterialMgmtState && window.MaterialMgmtState.activeSubFunc === 'internal_order') {
        loadAllFromServer(true);
      }
    });
  }
})();
