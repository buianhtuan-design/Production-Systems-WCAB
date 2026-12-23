/* ==========================================================================
 * QUẢN LÝ NGUYÊN VẬT LIỆU — MỤC 4: TRA CỨU SFG / MATERIAL THỰC TẾ
 * - Hỗ trợ luồng PHÊ DUYỆT ADMIN:
 *     + User (KTV / Planner / Viewer): Gắn ảnh thực tế -> Gửi yêu cầu phê duyệt
 *       (lưu vào material_photo_requests.json, đồng bộ 2 chiều Local <-> GitHub Cloud).
 *     + Admin: Xem danh sách Chờ Admin Duyệt -> bấm ✅ Phê Duyệt để chuyển ảnh
 *       chính thức vào Tệp Lịch Sử Ảnh (material_photo_catalog.json), hoặc ❌ Từ Chối;
 *       Admin cũng có quyền gắn & lưu trực tiếp vào Tệp Lịch Sử.
 * - Khi đi kiểm tra thực tế (Desktop & Smartphone):
 *     1) Nhập Mã 1C Code / Tên SFG-NVL
 *     2) Chụp / Chọn ảnh thực tế để nhận dạng (Visual Fingerprint + QR fallback)
 *        -> hiển thị Tên 1C, Mã 1C, Ảnh mẫu đối chiếu, Tồn kho 1C & Danh sách Model sử dụng.
 * ========================================================================== */

(function () {
  'use strict';

  const STORAGE_KEY = 'AJAX_MAT_PHOTO_CATALOG_V1';
  const REQ_STORAGE_KEY = 'AJAX_MAT_PHOTO_REQUESTS_V1';
  const GH_CATALOG_API = 'https://api.github.com/repos/buianhtuan-design/Production-Systems-WCAB/contents/material_photo_catalog.json';
  const GH_REQUESTS_API = 'https://api.github.com/repos/buianhtuan-design/Production-Systems-WCAB/contents/material_photo_requests.json';

  const VisualState = {
    mode: 'inspect', // 'inspect' | 'register' | 'pending' | 'library'
    loaded: false,
    loading: false,
    catalog: { version: 1, updatedAt: '', items: {} },
    requests: [],
    // Mode 1: Inspect (tra cứu thực tế)
    inspectQuery: '',
    selectedCode: '', // normCode
    scanPreviewDataUrl: '',
    scanQrDetectedCode: '',
    scanResults: [],
    scanStatusText: '',
    isInspectCamOpen: false,
    inspectCamStream: null,
    camFacingMode: 'environment', // 'environment' (camera sau) | 'user' (camera trước)
    // Mode 2: Register (gắn ảnh thực tế)
    regQuery: '',
    regSelectedCode: '',
    regNote: '',
    regPhotoLabel: 'Mặt trước',
    regPendingPhotos: [],
    isRegCamOpen: false,
    regCamStream: null,
    // Mode 3: Pending approvals filter
    pendingFilter: 'PENDING', // 'PENDING' | 'ALL'
    // Mode 4: Library
    libQuery: '',
    // Lightbox modal
    lightboxUrl: '',
    lightboxCaption: ''
  };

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

  function isAdminUser() {
    try {
      if (window.UserAuth && typeof window.UserAuth.isAdmin === 'function') {
        return Boolean(window.UserAuth.isAdmin());
      }
    } catch (e) {}
    return false;
  }

  function getCurrentUserLabel() {
    try {
      if (window.UserAuth && window.UserAuth.currentUser) {
        return window.UserAuth.currentUser.fullName || window.UserAuth.currentUser.username || 'User';
      }
    } catch (e) {}
    return 'User';
  }

  function getCurrentUsername() {
    try {
      if (window.UserAuth && window.UserAuth.currentUser) {
        return String(window.UserAuth.currentUser.username || '').trim().toLowerCase();
      }
    } catch (e) {}
    return '';
  }

  function isLocalServerOrigin() {
    return typeof window !== 'undefined' && window.location &&
      (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1' || window.location.port === '8088');
  }

  function getMaterialMap() {
    if (typeof window.ensureMaterialIndex === 'function') {
      return window.ensureMaterialIndex();
    }
    if (window.MaterialMgmtState && window.MaterialMgmtState._materialMap) {
      return window.MaterialMgmtState._materialMap;
    }
    return new Map();
  }

  function getActivePlanMap() {
    const items = (window.DATAMASS_DATA_V01 && Array.isArray(window.DATAMASS_DATA_V01.items) && window.DATAMASS_DATA_V01.items.length > 0)
      ? window.DATAMASS_DATA_V01.items
      : ((window.AppStore && window.AppStore.dataMass && Array.isArray(window.AppStore.dataMass.items)) ? window.AppStore.dataMass.items : []);
    if (VisualState._cachedPlanMap && VisualState._cachedPlanLen === items.length && items.length > 0) {
      return VisualState._cachedPlanMap;
    }
    const map = new Map();
    if (window.MaterialMgmtState && window.MaterialMgmtState._activePlanSpecSet) {
      window.MaterialMgmtState._activePlanSpecSet.forEach((v, k) => map.set(k, v));
    }
    const getWcFn = (window.AppStore && typeof window.AppStore.getItemWorkcell === 'function')
      ? (it) => window.AppStore.getItemWorkcell(it)
      : null;
    const hasPos = (obj) => obj && Object.values(obj).some(v => parseFloat(v) > 0);

    items.forEach(it => {
      if (!it) return;
      const specNorm = normalize1C(it.specCode || it.rawSpecCode || '');
      const nameKey = String(it.productName1C || it.productName || '').trim().toLowerCase();
      const wcs = [];
      const hasWca = it.wca && (hasPos(it.wca.plan) || hasPos(it.wca.fact) || hasPos(it.wca.planDay) || hasPos(it.wca.planNight));
      const hasWcb = it.wcb && (hasPos(it.wcb.plan) || hasPos(it.wcb.fact) || hasPos(it.wcb.planDay) || hasPos(it.wcb.planNight));
      if (hasWca) wcs.push('WCA');
      if (hasWcb) wcs.push('WCB');
      if (wcs.length === 0) {
        let wc = String(it.workcell || it.wc || it.factory || '').trim();
        if (!wc && getWcFn) {
          try { wc = String(getWcFn(it) || '').trim(); } catch (e) {}
        }
        if (wc) {
          const cleanWc = wc.toUpperCase().replace(/\s+/g, '');
          if (cleanWc === 'A' || cleanWc === 'WCA') wcs.push('WCA');
          else if (cleanWc === 'B' || cleanWc === 'WCB') wcs.push('WCB');
          else if (cleanWc === 'WCAB') { wcs.push('WCA'); wcs.push('WCB'); }
          else wcs.push(wc.toUpperCase());
        }
      }
      if (wcs.length === 0) return;
      const add = (key) => {
        if (!key) return;
        let rec = map.get(key);
        if (!rec) {
          rec = { workcells: new Set(), stages: new Set() };
          map.set(key, rec);
        }
        wcs.forEach(w => rec.workcells.add(w));
      };
      if (specNorm) add(`SPEC:${specNorm}`);
      if (nameKey) add(`NAME:${nameKey}`);
    });
    if (items.length > 0) {
      VisualState._cachedPlanMap = map;
      VisualState._cachedPlanLen = items.length;
    }
    return map;
  }

  function getEntryInfo(normCode) {
    const norm = normalize1C(normCode);
    if (!norm) return null;
    const matMap = getMaterialMap();
    const entry = matMap.get(norm);
    if (entry) return entry;
    const invMaster = window.INVENTORY_1C_MASTER_DATA || {};
    const code9 = padCode9(norm);
    const inv = invMaster[code9] || invMaster[norm] || null;
    if (inv) {
      return {
        normCode: norm,
        code9,
        nomenclature: String(inv.nomenclature || inv.name || '').trim(),
        isSfg: /^ajax\b/i.test(String(inv.nomenclature || '')),
        inv1c: inv,
        usages: []
      };
    }
    return null;
  }

  function search1CSuggestions(query, limit = 14) {
    const q = String(query || '').trim();
    if (!q) return [];
    const matMap = getMaterialMap();
    const qNorm = normalize1C(q);
    const qLow = q.toLowerCase();
    const exact = [];
    const starts = [];
    const contains = [];

    matMap.forEach(entry => {
      if (entry.normCode === qNorm || entry.code9 === q || entry.code9 === padCode9(qNorm)) {
        exact.push(entry);
      } else if (entry.normCode.startsWith(qNorm) || entry.code9.includes(qNorm)) {
        starts.push(entry);
      } else if ((entry.nomenclature || '').toLowerCase().includes(qLow)) {
        contains.push(entry);
      }
    });

    const items = VisualState.catalog.items || {};
    const sortWithPhotoFirst = (arr) => arr.sort((a, b) => {
      const pa = (items[a.normCode] && items[a.normCode].photos && items[a.normCode].photos.length) ? 1 : 0;
      const pb = (items[b.normCode] && items[b.normCode].photos && items[b.normCode].photos.length) ? 1 : 0;
      if (pa !== pb) return pb - pa;
      return (b.usages ? b.usages.length : 0) - (a.usages ? a.usages.length : 0);
    });

    return [...exact, ...sortWithPhotoFirst(starts), ...sortWithPhotoFirst(contains)].slice(0, limit);
  }

  function saveCacheLocal() {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(VisualState.catalog)); } catch (e) {}
    try { localStorage.setItem(REQ_STORAGE_KEY, JSON.stringify(VisualState.requests)); } catch (e) {}
  }

  function loadCacheLocal() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object' && parsed.items && typeof parsed.items === 'object') {
          VisualState.catalog = parsed;
        }
      }
    } catch (e) {}
    try {
      const rawR = localStorage.getItem(REQ_STORAGE_KEY);
      if (rawR) {
        const parsedR = JSON.parse(rawR);
        if (Array.isArray(parsedR)) VisualState.requests = parsedR;
      }
    } catch (e) {}
  }

  loadCacheLocal();

  /* ========================================================================
   * ĐỒNG BỘ 2 CHIỀU: LOCAL API <-> GITHUB CLOUD (DESKTOP & SMARTPHONE)
   * ======================================================================== */
  function utf8ToBase64(str) {
    const bytes = new TextEncoder().encode(str);
    let bin = '';
    for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    return btoa(bin);
  }

  function base64ToUtf8(b64) {
    const bin = atob(String(b64 || '').replace(/\s+/g, ''));
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new TextDecoder().decode(bytes);
  }

  async function readGitHubJson(apiUrl) {
    try {
      const headers = { 'Accept': 'application/vnd.github+json' };
      const tok = (typeof window.getGhSyncToken === 'function') ? window.getGhSyncToken() : '';
      if (tok) headers['Authorization'] = `token ${tok}`;
      const res = await fetch(`${apiUrl}?ref=main&t=${Date.now()}`, { cache: 'no-store', headers });
      if (!res || !res.ok) return null;
      const meta = await res.json();
      if (!meta || !meta.content) return null;
      return { data: JSON.parse(base64ToUtf8(meta.content)), sha: meta.sha };
    } catch (e) {
      return null;
    }
  }

  async function writeGitHubJson(apiUrl, dataObj, commitMsg) {
    try {
      const tok = (typeof window.getGhSyncToken === 'function') ? window.getGhSyncToken() : '';
      if (!tok) return false;
      const headers = {
        'Accept': 'application/vnd.github+json',
        'Authorization': `token ${tok}`,
        'Content-Type': 'application/json'
      };
      let sha = undefined;
      try {
        const getRes = await fetch(`${apiUrl}?ref=main&t=${Date.now()}`, { cache: 'no-store', headers });
        if (getRes && getRes.ok) {
          const meta = await getRes.json();
          sha = meta && meta.sha;
        }
      } catch (e) {}

      const body = {
        message: commitMsg || 'Update material visual catalog',
        content: utf8ToBase64(JSON.stringify(dataObj, null, 2)),
        branch: 'main'
      };
      if (sha) body.sha = sha;
      const putRes = await fetch(apiUrl, { method: 'PUT', headers, body: JSON.stringify(body) });
      return Boolean(putRes && putRes.ok);
    } catch (e) {
      return false;
    }
  }

  async function loadCatalogAndRequests(force = false) {
    if (VisualState.loading) return;
    if (VisualState.loaded && !force) return;
    VisualState.loading = true;
    try {
      if (isLocalServerOrigin()) {
        const [catRes, reqRes, ghCat, ghReq] = await Promise.all([
          fetch(`/api/material-photo-catalog?_t=${Date.now()}`, { cache: 'no-store' }).then(r => r.ok ? r.json() : null).catch(() => null),
          fetch(`/api/material-photo-requests?_t=${Date.now()}`, { cache: 'no-store' }).then(r => r.ok ? r.json() : null).catch(() => null),
          readGitHubJson(GH_CATALOG_API),
          readGitHubJson(GH_REQUESTS_API)
        ]);

        // Merge catalog (Local + GitHub)
        const mergedItems = {};
        if (ghCat && ghCat.data && ghCat.data.items && typeof ghCat.data.items === 'object') {
          Object.assign(mergedItems, ghCat.data.items);
        }
        if (catRes && catRes.catalog && catRes.catalog.items && typeof catRes.catalog.items === 'object') {
          Object.assign(mergedItems, catRes.catalog.items);
        }
        VisualState.catalog = {
          version: 1,
          updatedAt: (catRes && catRes.catalog && catRes.catalog.updatedAt) || (ghCat && ghCat.data && ghCat.data.updatedAt) || '',
          items: mergedItems
        };

        // Merge requests (Local + GitHub Cloud — đảm bảo Admin Local thấy ngay yêu cầu từ Smartphone GitHub)
        const reqMap = new Map();
        const ingestReqs = (arr) => {
          if (!Array.isArray(arr)) return;
          arr.forEach(r => {
            if (!r || !r.id) return;
            const prev = reqMap.get(r.id);
            if (!prev || (prev.status === 'PENDING' && r.status !== 'PENDING')) {
              reqMap.set(r.id, r);
            }
          });
        };
        ingestReqs(reqRes && reqRes.requests);
        ingestReqs(ghReq && ghReq.data);
        VisualState.requests = Array.from(reqMap.values()).sort((a, b) => String(b.submittedAt || '').localeCompare(String(a.submittedAt || '')));
      } else {
        // GitHub Pages / Smartphone
        const [ghCat, ghReq] = await Promise.all([
          readGitHubJson(GH_CATALOG_API),
          readGitHubJson(GH_REQUESTS_API)
        ]);
        if (ghCat && ghCat.data && ghCat.data.items) {
          VisualState.catalog = ghCat.data;
        } else {
          try {
            const r = await fetch(`material_photo_catalog.json?_t=${Date.now()}`, { cache: 'no-store' });
            if (r.ok) {
              const d = await r.json();
              if (d && d.items) VisualState.catalog = d;
            }
          } catch (e) {}
        }
        if (ghReq && Array.isArray(ghReq.data)) {
          VisualState.requests = ghReq.data;
        } else {
          try {
            const r = await fetch(`material_photo_requests.json?_t=${Date.now()}`, { cache: 'no-store' });
            if (r.ok) {
              const d = await r.json();
              if (Array.isArray(d)) VisualState.requests = d;
            }
          } catch (e) {}
        }
      }
      saveCacheLocal();
    } catch (e) {
      // Fallback cache
    } finally {
      VisualState.loaded = true;
      VisualState.loading = false;
      if (window.MaterialMgmtState && window.MaterialMgmtState.activeSubFunc === 'visual_catalog' && typeof window.renderMaterialManagementView === 'function') {
        window.renderMaterialManagementView();
      }
    }
  }

  async function persistCatalogAction(payload) {
    saveCacheLocal();
    if (isLocalServerOrigin()) {
      try {
        const resp = await fetch('/api/material-photo-catalog', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload)
        });
        if (resp.ok) {
          const data = await resp.json();
          if (data && data.success && data.catalog) {
            VisualState.catalog = data.catalog;
            saveCacheLocal();
            return { ok: true, synced: 'Local + GitHub' };
          }
        }
      } catch (e) {}
    } else {
      const okGh = await writeGitHubJson(GH_CATALOG_API, VisualState.catalog, `Admin cập nhật tệp lịch sử ảnh SFG/Material [${payload.action || 'save'}]`);
      if (okGh) return { ok: true, synced: 'GitHub Cloud' };
    }
    return { ok: true, synced: 'Local Cache' };
  }

  async function persistRequestAction(payload) {
    saveCacheLocal();
    if (isLocalServerOrigin()) {
      try {
        const resp = await fetch('/api/material-photo-requests', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload)
        });
        if (resp.ok) {
          const data = await resp.json();
          if (data && data.success) {
            if (Array.isArray(data.requests)) VisualState.requests = data.requests;
            if (data.catalog && data.catalog.items) VisualState.catalog = data.catalog;
            saveCacheLocal();
            return { ok: true, synced: 'Local + GitHub' };
          }
        }
      } catch (e) {}
    } else {
      const okReq = await writeGitHubJson(GH_REQUESTS_API, VisualState.requests, `Yêu cầu phê duyệt ảnh SFG/Material [${payload.action || 'submit'}]`);
      let okCat = true;
      if (payload.action === 'approve') {
        okCat = await writeGitHubJson(GH_CATALOG_API, VisualState.catalog, `Admin phê duyệt ảnh SFG/Material vào lịch sử`);
      }
      if (okReq && okCat) return { ok: true, synced: 'GitHub Cloud' };
    }
    return { ok: true, synced: 'Local Cache' };
  }

  /* ========================================================================
   * IMAGE PROCESSING & VISUAL FINGERPRINT MATCHING (PURE CANVAS — OFFLINE)
   * ======================================================================== */
  function rgbToHsv(r, g, b) {
    const rn = r / 255, gn = g / 255, bn = b / 255;
    const max = Math.max(rn, gn, bn), min = Math.min(rn, gn, bn);
    const d = max - min;
    let h = 0;
    if (d !== 0) {
      if (max === rn) h = ((gn - bn) / d) % 6;
      else if (max === gn) h = (bn - rn) / d + 2;
      else h = (rn - gn) / d + 4;
      h *= 60;
      if (h < 0) h += 360;
    }
    const s = max === 0 ? 0 : d / max;
    return [h, s, max];
  }

  function extractVisualSignatureFromImage(img) {
    const size = 64;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(img, 0, 0, size, size);
    const data = ctx.getImageData(0, 0, size, size).data;

    const histFull = new Array(36).fill(0);
    const histCenter = new Array(36).fill(0);
    const cMin = Math.floor(size * 0.2);
    const cMax = Math.floor(size * 0.8);

    const gridR = new Array(16).fill(0);
    const gridG = new Array(16).fill(0);
    const gridB = new Array(16).fill(0);
    const gridCnt = new Array(16).fill(0);
    const gray = new Float32Array(size * size);

    let fullTotal = 0;
    let centerTotal = 0;

    for (let y = 0; y < size; y++) {
      const gy = Math.min(3, Math.floor((y * 4) / size));
      for (let x = 0; x < size; x++) {
        const idx = (y * size + x) * 4;
        const r = data[idx], g = data[idx + 1], b = data[idx + 2];
        gray[y * size + x] = 0.299 * r + 0.587 * g + 0.114 * b;

        const [h, s, v] = rgbToHsv(r, g, b);
        let bin;
        if (s < 0.18 || v < 0.15) {
          bin = 24 + Math.min(11, Math.floor(v * 12));
        } else {
          bin = Math.min(23, Math.floor(h / 15));
        }

        histFull[bin]++;
        fullTotal++;
        if (x >= cMin && x < cMax && y >= cMin && y < cMax) {
          histCenter[bin]++;
          centerTotal++;
        }

        const gx = Math.min(3, Math.floor((x * 4) / size));
        const cell = gy * 4 + gx;
        gridR[cell] += r;
        gridG[cell] += g;
        gridB[cell] += b;
        gridCnt[cell]++;
      }
    }

    const hNorm = histFull.map(c => Number((c / (fullTotal || 1)).toFixed(4)));
    const chNorm = histCenter.map(c => Number((c / (centerTotal || 1)).toFixed(4)));

    const gridVec = [];
    for (let i = 0; i < 16; i++) {
      const cnt = gridCnt[i] || 1;
      gridVec.push(
        Number((gridR[i] / (cnt * 255)).toFixed(3)),
        Number((gridG[i] / (cnt * 255)).toFixed(3)),
        Number((gridB[i] / (cnt * 255)).toFixed(3))
      );
    }

    const edgeGrid = new Array(16).fill(0);
    let edgeSum = 0;
    for (let y = 1; y < size - 1; y++) {
      const gy = Math.min(3, Math.floor((y * 4) / size));
      for (let x = 1; x < size - 1; x++) {
        const tl = gray[(y - 1) * size + (x - 1)];
        const tc = gray[(y - 1) * size + x];
        const tr = gray[(y - 1) * size + (x + 1)];
        const ml = gray[y * size + (x - 1)];
        const mr = gray[y * size + (x + 1)];
        const bl = gray[(y + 1) * size + (x - 1)];
        const bc = gray[(y + 1) * size + x];
        const br = gray[(y + 1) * size + (x + 1)];
        const gxVal = -tl + tr - 2 * ml + 2 * mr - bl + br;
        const gyVal = -tl - 2 * tc - tr + bl + 2 * bc + br;
        const mag = Math.sqrt(gxVal * gxVal + gyVal * gyVal);
        const gx = Math.min(3, Math.floor((x * 4) / size));
        edgeGrid[gy * 4 + gx] += mag;
        edgeSum += mag;
      }
    }
    const eNorm = edgeGrid.map(v => Number((v / (edgeSum || 1)).toFixed(4)));

    return { h: hNorm, ch: chNorm, g: gridVec, e: eNorm };
  }

  function histIntersection(a, b) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return 0;
    let s = 0;
    for (let i = 0; i < a.length; i++) s += Math.min(a[i], b[i]);
    return s;
  }

  function cosineSim(a, b) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return 0;
    let dot = 0, na = 0, nb = 0;
    for (let i = 0; i < a.length; i++) {
      dot += a[i] * b[i];
      na += a[i] * a[i];
      nb += b[i] * b[i];
    }
    if (na === 0 || nb === 0) return 0;
    return dot / (Math.sqrt(na) * Math.sqrt(nb));
  }

  function compareVisualSignatures(sigA, sigB) {
    if (!sigA || !sigB) return 0;
    const simCenter = histIntersection(sigA.ch, sigB.ch);
    const simFull = histIntersection(sigA.h, sigB.h);
    const simGrid = cosineSim(sigA.g, sigB.g);
    const simEdge = histIntersection(sigA.e, sigB.e);
    const score = 0.45 * simCenter + 0.25 * simFull + 0.15 * simGrid + 0.15 * simEdge;
    return Math.max(0, Math.min(100, Math.round(score * 100)));
  }

  function compressAndAnalyzeImageFile(fileOrDataUrl) {
    return new Promise((resolve, reject) => {
      const loadImg = (src) => {
        const img = new Image();
        img.onload = () => {
          try {
            const maxDim = 560;
            let w = img.naturalWidth || img.width || 560;
            let h = img.naturalHeight || img.height || 560;
            if (w > maxDim || h > maxDim) {
              const ratio = Math.min(maxDim / w, maxDim / h);
              w = Math.max(1, Math.round(w * ratio));
              h = Math.max(1, Math.round(h * ratio));
            }
            const canvas = document.createElement('canvas');
            canvas.width = w;
            canvas.height = h;
            const ctx = canvas.getContext('2d', { willReadFrequently: true });
            ctx.drawImage(img, 0, 0, w, h);
            const dataUrl = canvas.toDataURL('image/jpeg', 0.76);
            const sig = extractVisualSignatureFromImage(img);

            let qrCodeDetected = '';
            if (typeof window.jsQR === 'function') {
              try {
                const imgData = ctx.getImageData(0, 0, w, h);
                const qr = window.jsQR(imgData.data, w, h, { inversionAttempts: 'dontInvert' });
                if (qr && qr.data) {
                  const rawQr = String(qr.data).trim();
                  const m = rawQr.match(/\b(\d{4,12})\b/);
                  qrCodeDetected = m ? normalize1C(m[1]) : normalize1C(rawQr);
                }
              } catch (e) {}
            }

            resolve({ dataUrl, sig, qrCodeDetected });
          } catch (err) {
            reject(err);
          }
        };
        img.onerror = () => reject(new Error('Không thể đọc file ảnh.'));
        img.src = src;
      };

      if (typeof fileOrDataUrl === 'string') {
        loadImg(fileOrDataUrl);
      } else {
        const reader = new FileReader();
        reader.onload = (e) => loadImg(e.target.result);
        reader.onerror = () => reject(new Error('Lỗi đọc file ảnh.'));
        reader.readAsDataURL(fileOrDataUrl);
      }
    });
  }

  function runVisualMatch(querySig, qrCodeDetected) {
    const items = VisualState.catalog.items || {};
    const results = [];
    const qrNorm = normalize1C(qrCodeDetected);

    Object.values(items).forEach(item => {
      if (!item || !item.normCode) return;
      const photos = Array.isArray(item.photos) ? item.photos : [];
      if (photos.length === 0) return;

      let bestScore = 0;
      let bestPhoto = photos[0];
      photos.forEach(p => {
        if (p && p.sig) {
          const sc = compareVisualSignatures(querySig, p.sig);
          if (sc > bestScore) {
            bestScore = sc;
            bestPhoto = p;
          }
        }
      });

      const isQrMatch = Boolean(qrNorm && item.normCode === qrNorm);
      results.push({
        normCode: item.normCode,
        code9: item.code9 || padCode9(item.normCode),
        nomenclature: item.nomenclature || '',
        isSfg: Boolean(item.isSfg),
        score: isQrMatch ? 100 : bestScore,
        qrMatch: isQrMatch,
        matchedPhoto: bestPhoto,
        item
      });
    });

    if (qrNorm && !results.some(r => r.normCode === qrNorm)) {
      const entry = getEntryInfo(qrNorm);
      if (entry) {
        results.unshift({
          normCode: entry.normCode,
          code9: entry.code9,
          nomenclature: entry.nomenclature,
          isSfg: entry.isSfg,
          score: 100,
          qrMatch: true,
          matchedPhoto: null,
          item: null
        });
      }
    }

    results.sort((a, b) => {
      if (a.qrMatch !== b.qrMatch) return a.qrMatch ? -1 : 1;
      return b.score - a.score;
    });

    return results.slice(0, 6);
  }

  function stopAllVisualCameras() {
    if (VisualState.inspectCamStream) {
      try { VisualState.inspectCamStream.getTracks().forEach(t => t.stop()); } catch (e) {}
      VisualState.inspectCamStream = null;
    }
    VisualState.isInspectCamOpen = false;
    if (VisualState.regCamStream) {
      try { VisualState.regCamStream.getTracks().forEach(t => t.stop()); } catch (e) {}
      VisualState.regCamStream = null;
    }
    VisualState.isRegCamOpen = false;
  }

  /* ========================================================================
   * RENDER CHI TIẾT 1 MÃ SFG / MATERIAL (ẢNH THỰC TẾ + TỒN 1C + MODEL SỬ DỤNG)
   * ======================================================================== */
  function renderSelectedItemDetail(normCode) {
    const entry = getEntryInfo(normCode);
    const catItem = (VisualState.catalog.items || {})[normCode] || null;
    if (!entry && !catItem) return '';

    const admin = isAdminUser();
    const code9 = (entry && entry.code9) || (catItem && catItem.code9) || padCode9(normCode);
    const nomenclature = (entry && entry.nomenclature) || (catItem && catItem.nomenclature) || '(Chưa có tên 1C)';
    const isSfg = Boolean((entry && entry.isSfg) || (catItem && catItem.isSfg));
    const photos = (catItem && Array.isArray(catItem.photos)) ? catItem.photos : [];
    const totalStock = (entry && entry.inv1c) ? (Number(entry.inv1c.total) || 0) : 0;
    const usages = (entry && Array.isArray(entry.usages)) ? entry.usages : [];
    const activePlanMap = getActivePlanMap();

    return `
      <div style="background: linear-gradient(135deg, rgba(15, 23, 42, 0.97), rgba(30, 41, 59, 0.92)); border: 1.5px solid rgba(16, 185, 129, 0.45); border-radius: 14px; padding: 1rem 1.1rem; margin-top: 1rem;">
        <div style="display: flex; flex-wrap: wrap; align-items: flex-start; justify-content: space-between; gap: 0.7rem; padding-bottom: 0.8rem; margin-bottom: 0.85rem; border-bottom: 1px solid rgba(71,85,105,0.5);">
          <div style="flex: 1 1 260px; min-width: 0;">
            <div style="display: flex; flex-wrap: wrap; align-items: center; gap: 0.4rem; margin-bottom: 0.35rem;">
              <span style="font-family: monospace; font-size: 0.92rem; font-weight: 900; color: #38bdf8; background: rgba(56,189,248,0.18); border: 1px solid rgba(56,189,248,0.45); padding: 0.2rem 0.6rem; border-radius: 8px;">
                Mã 1C: ${escapeHtml(code9)}
              </span>
              <span style="padding: 0.18rem 0.55rem; border-radius: 999px; font-size: 0.74rem; font-weight: 800; ${isSfg ? 'background: rgba(245,158,11,0.2); color: #fbbf24; border: 1px solid rgba(245,158,11,0.5);' : 'background: rgba(59,130,246,0.18); color: #60a5fa; border: 1px solid rgba(59,130,246,0.4);'}">
                ${isSfg ? '⭐ SFG' : '🧱 Material'}
              </span>
              <span style="padding: 0.18rem 0.55rem; border-radius: 999px; font-size: 0.74rem; font-weight: 800; background: rgba(16,185,129,0.16); color: #34d399; border: 1px solid rgba(16,185,129,0.4);">
                📦 Tồn 1C: ${formatNumber(totalStock)}
              </span>
              <span style="padding: 0.18rem 0.55rem; border-radius: 999px; font-size: 0.74rem; font-weight: 800; background: rgba(168,85,247,0.16); color: #c084fc; border: 1px solid rgba(168,85,247,0.4);">
                🏭 ${usages.length} Model/CĐ
              </span>
            </div>
            <div style="font-size: 1rem; font-weight: 900; color: #f8fafc; word-break: break-word;">${escapeHtml(nomenclature)}</div>
            ${catItem && catItem.note ? `
              <div style="margin-top: 0.35rem; font-size: 0.78rem; color: #fde68a; background: rgba(245,158,11,0.12); border: 1px solid rgba(245,158,11,0.3); padding: 0.3rem 0.6rem; border-radius: 8px; display: inline-block;">
                📝 Ghi chú: ${escapeHtml(catItem.note)}
              </div>
            ` : ''}
          </div>
          <div style="display: flex; flex-wrap: wrap; gap: 0.45rem;">
            <button type="button" onclick="window.openMatVisualRegisterForCode('${escapeHtml(normCode)}')" style="padding: 0.45rem 0.85rem; min-height: 40px; border-radius: 9px; font-size: 0.78rem; font-weight: 800; cursor: pointer; background: rgba(16,185,129,0.2); color: #34d399; border: 1px solid rgba(16,185,129,0.5);">
              ${admin ? '➕ Gắn / Thêm Ảnh' : '📨 Đề Xuất Gắn Ảnh'}
            </button>
            <button type="button" onclick="window.jumpFromBomToMatLookup('${escapeHtml(normCode)}')" style="padding: 0.45rem 0.85rem; min-height: 40px; border-radius: 9px; font-size: 0.78rem; font-weight: 800; cursor: pointer; background: rgba(56,189,248,0.16); color: #38bdf8; border: 1px solid rgba(56,189,248,0.45);">
              🔍 Tồn Kho (Mục 1)
            </button>
          </div>
        </div>

        <!-- ẢNH THỰC TẾ ĐÃ DUYỆT TRONG LỊCH SỬ -->
        <div style="margin-bottom: 1rem;">
          <div style="font-size: 0.84rem; font-weight: 800; color: #34d399; margin-bottom: 0.55rem;">
            📸 HÌNH ẢNH THỰC TẾ ĐÃ DUYỆT (${photos.length} ảnh)
          </div>
          ${photos.length === 0 ? `
            <div style="padding: 0.9rem; border-radius: 10px; background: rgba(15,23,42,0.65); border: 1px dashed rgba(100,116,139,0.5); color: #94a3b8; font-size: 0.8rem; display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 0.6rem;">
              <span>Chưa có ảnh thực tế nào trong tệp lịch sử cho mã <strong>${escapeHtml(code9)}</strong>.</span>
              <button type="button" onclick="window.openMatVisualRegisterForCode('${escapeHtml(normCode)}')" style="padding: 0.4rem 0.8rem; min-height: 38px; border-radius: 8px; font-size: 0.76rem; font-weight: 800; cursor: pointer; background: #059669; color: #fff; border: none;">
                ${admin ? '📷 Gắn Ảnh Ngay' : '📨 Gửi Ảnh Chờ Duyệt'}
              </button>
            </div>
          ` : `
            <div style="display: grid; grid-template-columns: repeat(auto-fill, minmax(140px, 1fr)); gap: 0.6rem;">
              ${photos.map(p => `
                <div style="background: rgba(15,23,42,0.85); border: 1px solid rgba(71,85,105,0.6); border-radius: 10px; overflow: hidden;">
                  <img src="${p.dataUrl}" alt="${escapeHtml(p.label || code9)}" onclick="window.openMatVisualLightboxUrl('${escapeHtml(p.id)}', '${escapeHtml(normCode)}')" style="width: 100%; height: 125px; object-fit: cover; display: block; cursor: zoom-in;" />
                  <div style="padding: 0.4rem 0.5rem; display: flex; align-items: center; justify-content: space-between; gap: 0.3rem;">
                    <div style="font-size: 0.72rem; color: #cbd5e1; font-weight: 700; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;">${escapeHtml(p.label || 'Ảnh thực tế')}</div>
                    ${admin ? `<button type="button" onclick="window.deleteMatVisualPhoto('${escapeHtml(normCode)}', '${escapeHtml(p.id)}')" title="Xóa ảnh này (Admin)" style="background: rgba(239,68,68,0.16); color: #f87171; border: 1px solid rgba(239,68,68,0.4); border-radius: 5px; padding: 0.14rem 0.38rem; font-size: 0.68rem; cursor: pointer;">🗑️</button>` : ''}
                  </div>
                </div>
              `).join('')}
            </div>
          `}
        </div>

        <!-- DANH SÁCH MODEL SỬ DỤNG ĐỂ SẢN XUẤT -->
        <div>
          <div style="font-size: 0.84rem; font-weight: 800; color: #38bdf8; margin-bottom: 0.55rem;">
            🏭 DANH SÁCH MODEL &amp; CÔNG ĐOẠN SỬ DỤNG ĐỂ SẢN XUẤT (${usages.length} dòng)
          </div>
          ${usages.length === 0 ? `
            <div style="padding: 0.9rem; border-radius: 10px; background: rgba(15,23,42,0.65); color: #94a3b8; font-size: 0.8rem;">
              Mã này hiện chưa xuất hiện trong BOM thành phẩm nào (có thể là mã thành phẩm cuối cùng hoặc chưa có trong BOM-Plan).
            </div>
          ` : `
            <div style="overflow-x: auto; -webkit-overflow-scrolling: touch; border: 1px solid rgba(51,65,85,0.75); border-radius: 10px;">
              <table style="width: 100%; border-collapse: collapse; font-size: 0.79rem;">
                <thead>
                  <tr style="background: rgba(30,41,59,0.96);">
                    <th style="padding: 0.5rem 0.55rem; text-align: center; color: #94a3b8; border-bottom: 1px solid rgba(71,85,105,0.6); width: 40px;">STT</th>
                    <th style="padding: 0.5rem 0.6rem; text-align: left; color: #38bdf8; border-bottom: 1px solid rgba(71,85,105,0.6); width: 105px;">Spec Code</th>
                    <th style="padding: 0.5rem 0.65rem; text-align: left; color: #f8fafc; border-bottom: 1px solid rgba(71,85,105,0.6); min-width: 210px;">Tên Model 1C Sản Xuất</th>
                    <th style="padding: 0.5rem 0.55rem; text-align: center; color: #c084fc; border-bottom: 1px solid rgba(71,85,105,0.6); width: 95px;">Công Đoạn</th>
                    <th style="padding: 0.5rem 0.55rem; text-align: center; color: #34d399; border-bottom: 1px solid rgba(71,85,105,0.6); width: 88px;">Workcell</th>
                    <th style="padding: 0.5rem 0.6rem; text-align: right; color: #fbbf24; border-bottom: 1px solid rgba(71,85,105,0.6); width: 82px;">Định Mức</th>
                    <th style="padding: 0.5rem 0.5rem; text-align: center; color: #94a3b8; border-bottom: 1px solid rgba(71,85,105,0.6); width: 76px;">BOM</th>
                  </tr>
                </thead>
                <tbody>
                  ${usages.map((u, idx) => {
                    const specNorm = normalize1C(u.modelSpecCode || u.specCode || u.parentSpec || '');
                    const spec9 = u.modelCode9 || padCode9(specNorm);
                    const mName = u.modelName || u.productName || '';
                    const mQty = u.quantity != null ? u.quantity : (u.qty != null ? u.qty : 1);
                    const meta = activePlanMap.get(`SPEC:${specNorm}`) || activePlanMap.get(`NAME:${String(mName).trim().toLowerCase()}`) || null;
                    const wcArr = (meta && meta.workcells && meta.workcells.size > 0)
                      ? Array.from(meta.workcells).sort()
                      : (Array.isArray(u.workcells) && u.workcells.length > 0 ? u.workcells : []);
                    const wcs = wcArr.length > 0 ? wcArr.join(' / ') : '—';
                    return `
                      <tr style="border-bottom: 1px solid rgba(51,65,85,0.45); background: ${idx % 2 === 0 ? 'rgba(15,23,42,0.52)' : 'rgba(30,41,59,0.3)'};">
                        <td style="padding: 0.48rem 0.55rem; text-align: center; color: #94a3b8;">${idx + 1}</td>
                        <td style="padding: 0.48rem 0.6rem; font-family: monospace; font-weight: 800; color: #38bdf8;">${escapeHtml(spec9)}</td>
                        <td style="padding: 0.48rem 0.65rem; color: #f8fafc; font-weight: 600;">${escapeHtml(mName)}</td>
                        <td style="padding: 0.48rem 0.55rem; text-align: center; color: #c084fc; font-weight: 700;">${escapeHtml(u.stage || '')}</td>
                        <td style="padding: 0.48rem 0.55rem; text-align: center; color: #34d399; font-weight: 800;">${escapeHtml(wcs)}</td>
                        <td style="padding: 0.48rem 0.6rem; text-align: right; font-family: monospace; font-weight: 800; color: #fbbf24;">${formatNumber(mQty)}</td>
                        <td style="padding: 0.48rem 0.5rem; text-align: center;">
                          <button type="button" onclick="window.jumpFromVisualToBom('${escapeHtml(specNorm)}')" style="padding: 0.24rem 0.5rem; border-radius: 6px; font-size: 0.71rem; font-weight: 700; cursor: pointer; background: rgba(56,189,248,0.16); color: #38bdf8; border: 1px solid rgba(56,189,248,0.4);">
                            📋 BOM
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
      </div>
    `;
  }

  /* ========================================================================
   * MAIN RENDER: SUB-TAB 4 — TRA CỨU SFG / MATERIAL THỰC TẾ
   * ======================================================================== */
  function renderMaterialVisualCatalogSection(subTabBarHtml) {
    if (!VisualState.loaded && !VisualState.loading) {
      loadCatalogAndRequests(false);
    }

    const admin = isAdminUser();
    const myUname = getCurrentUsername();
    const myLabel = getCurrentUserLabel();
    const itemsMap = VisualState.catalog.items || {};
    const savedItems = Object.values(itemsMap).filter(x => x && x.normCode);
    const totalSavedPhotos = savedItems.reduce((acc, it) => acc + ((it.photos && it.photos.length) || 0), 0);

    const allReqs = Array.isArray(VisualState.requests) ? VisualState.requests : [];
    const pendingReqs = allReqs.filter(r => r && r.status === 'PENDING');
    const myReqs = allReqs.filter(r => r && (
      (myUname && String(r.submittedUsername || '').toLowerCase() === myUname) ||
      String(r.submittedBy || '').toLowerCase() === myLabel.toLowerCase()
    ));

    const modeBtn = (key, label, highlightAmber = false) => {
      const active = VisualState.mode === key;
      const bg = active
        ? (highlightAmber ? 'background: linear-gradient(135deg, #d97706, #f59e0b); color: #fff; border: 1px solid #fbbf24;' : 'background: linear-gradient(135deg, #059669, #10b981); color: #fff; border: 1px solid #34d399; box-shadow: 0 4px 12px rgba(16,185,129,0.3);')
        : (highlightAmber ? 'background: rgba(245,158,11,0.16); color: #fbbf24; border: 1px solid rgba(245,158,11,0.55);' : 'background: rgba(30,41,59,0.85); color: #cbd5e1; border: 1px solid rgba(100,116,139,0.45);');
      return `<button type="button" onclick="window.setMatVisualMode('${key}')" style="padding: 0.5rem 0.85rem; min-height: 42px; border-radius: 9px; font-size: 0.8rem; font-weight: 800; cursor: pointer; flex: 1 1 auto; text-align: center; ${bg}">${label}</button>`;
    };

    let bodyHtml = '';

    // ------------------------------------------------------------------
    // MODE 1: TRA CỨU THỰC TẾ (NHẬP MÃ 1C HOẶC SCAN NHẬN DẠNG HÌNH ẢNH)
    // ------------------------------------------------------------------
    if (VisualState.mode === 'inspect') {
      const showSug = !VisualState.selectedCode && VisualState.inspectQuery.trim().length >= 2;
      const suggestions = showSug ? search1CSuggestions(VisualState.inspectQuery, 12) : [];

      bodyHtml = `
        <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 290px), 1fr)); gap: 0.9rem;">
          <!-- CỘT TRÁI: NHẬP MÃ 1C CODE / TÊN -->
          <div style="background: rgba(15,23,42,0.92); border: 1px solid rgba(56,189,248,0.35); border-radius: 13px; padding: 0.95rem;">
            <div style="font-size: 0.88rem; font-weight: 800; color: #38bdf8; margin-bottom: 0.5rem;">
              ⌨️ Cách 1: Nhập Mã 1C Code / Tên SFG-NVL
            </div>
            <div style="display: flex; gap: 0.45rem;">
              <input
                type="text"
                id="matVisualInspectInput"
                value="${escapeHtml(VisualState.inspectQuery)}"
                oninput="window.handleMatVisualInspectInput(this.value)"
                onkeydown="if (event.key === 'Enter') { event.preventDefault(); window.submitMatVisualInspect(); }"
                placeholder="VD: 000003659 hoặc tên NVL..."
                style="flex: 1; min-width: 0; min-height: 44px; background: rgba(15,23,42,0.96); border: 1.5px solid rgba(56,189,248,0.45); border-radius: 9px; padding: 0.5rem 0.75rem; color: #f8fafc; font-size: 0.86rem; font-weight: 700;"
              />
              <button type="button" onclick="window.submitMatVisualInspect()" style="padding: 0.5rem 0.95rem; min-height: 44px; border-radius: 9px; font-size: 0.82rem; font-weight: 800; cursor: pointer; background: #0284c7; color: #fff; border: 1px solid #38bdf8; flex-shrink: 0;">
                🔍 Tìm
              </button>
            </div>
            ${suggestions.length > 0 ? `
              <div style="margin-top: 0.55rem; background: rgba(15,23,42,0.98); border: 1px solid rgba(56,189,248,0.35); border-radius: 9px; max-height: 240px; overflow-y: auto;">
                ${suggestions.map(s => {
                  const pCnt = (itemsMap[s.normCode] && itemsMap[s.normCode].photos) ? itemsMap[s.normCode].photos.length : 0;
                  return `
                    <button type="button" onclick="window.selectMatVisualInspectCode('${escapeHtml(s.normCode)}')" style="width: 100%; text-align: left; padding: 0.55rem 0.7rem; background: transparent; border: none; border-bottom: 1px solid rgba(51,65,85,0.45); color: #f8fafc; cursor: pointer; display: flex; align-items: center; justify-content: space-between; gap: 0.4rem;">
                      <div style="min-width: 0;">
                        <span style="font-family: monospace; font-weight: 900; color: #38bdf8;">${escapeHtml(s.code9)}</span>
                        <span style="font-size: 0.79rem; color: #e2e8f0; margin-left: 0.35rem;">${escapeHtml(s.nomenclature)}</span>
                      </div>
                      ${pCnt > 0 ? `<span style="flex-shrink: 0; background: rgba(16,185,129,0.2); color: #34d399; border: 1px solid rgba(16,185,129,0.45); padding: 0.1rem 0.42rem; border-radius: 999px; font-size: 0.7rem; font-weight: 800;">📸 ${pCnt}</span>` : ''}
                    </button>
                  `;
                }).join('')}
              </div>
            ` : ''}
          </div>

          <!-- CỘT PHẢI: SCAN / NHẬN DẠNG BẰNG HÌNH ẢNH THỰC TẾ -->
          <div style="background: rgba(15,23,42,0.92); border: 1px solid rgba(16,185,129,0.4); border-radius: 13px; padding: 0.95rem;">
            <div style="font-size: 0.88rem; font-weight: 800; color: #34d399; margin-bottom: 0.4rem;">
              📷 Cách 2: Scan / Nhận Dạng Hình Ảnh Thực Tế
            </div>
            <div style="font-size: 0.74rem; color: #94a3b8; margin-bottom: 0.65rem;">
              Chụp trực tiếp hoặc chọn ảnh vật tư để đối chiếu với <strong>${savedItems.length} mã (${totalSavedPhotos} ảnh mẫu)</strong> (kiêm tự đọc QR).
            </div>
            <div style="display: flex; flex-wrap: wrap; gap: 0.45rem;">
              <button type="button" onclick="window.toggleMatVisualInspectCamera()" style="display: inline-flex; align-items: center; justify-content: center; gap: 0.35rem; padding: 0.5rem 0.9rem; min-height: 44px; border-radius: 9px; font-size: 0.82rem; font-weight: 800; cursor: pointer; flex: 1 1 165px; background: ${VisualState.isInspectCamOpen ? 'rgba(239,68,68,0.22)' : 'linear-gradient(135deg, #059669, #10b981)'}; color: ${VisualState.isInspectCamOpen ? '#fca5a5' : '#fff'}; border: 1px solid ${VisualState.isInspectCamOpen ? '#ef4444' : '#34d399'};">
                ${VisualState.isInspectCamOpen ? '⏹️ Đóng Camera' : '📷 Mở Camera Chụp Nhận Dạng'}
              </button>
              <label style="display: inline-flex; align-items: center; justify-content: center; gap: 0.35rem; padding: 0.5rem 0.9rem; min-height: 44px; border-radius: 9px; font-size: 0.82rem; font-weight: 800; cursor: pointer; flex: 1 1 155px; background: rgba(56,189,248,0.16); color: #38bdf8; border: 1px solid rgba(56,189,248,0.45);">
                🖼️ Chọn Ảnh Từ Thư Viện
                <input id="matVisualScanFileInput" type="file" accept="image/*" onchange="window.handleMatVisualScanFile(this)" style="display: none;" />
              </label>
              <input id="matVisualScanNativeCamFallback" type="file" accept="image/*" capture="environment" onchange="window.handleMatVisualScanFile(this)" style="display: none;" />
            </div>

            ${VisualState.isInspectCamOpen ? `
              <div style="margin-top: 0.7rem; background: #020617; border: 1.5px solid rgba(16,185,129,0.55); border-radius: 10px; padding: 0.6rem; text-align: center;">
                <video id="matVisualInspectVideo" autoplay playsinline muted style="width: 100%; max-height: 280px; border-radius: 8px; background: #000; object-fit: cover;"></video>
                <div style="margin-top: 0.55rem; display: flex; flex-wrap: wrap; justify-content: center; gap: 0.45rem;">
                  <button type="button" onclick="window.captureMatVisualInspectFrame()" style="padding: 0.52rem 1.2rem; min-height: 44px; border-radius: 9px; font-size: 0.84rem; font-weight: 900; cursor: pointer; background: linear-gradient(135deg, #059669, #10b981); color: #fff; border: 1px solid #34d399;">
                    📸 Chụp &amp; Nhận Dạng Ngay
                  </button>
                  <button type="button" onclick="window.switchMatVisualCameraFacing('inspect')" style="padding: 0.52rem 0.85rem; min-height: 44px; border-radius: 9px; font-size: 0.8rem; font-weight: 800; cursor: pointer; background: rgba(56,189,248,0.16); color: #38bdf8; border: 1px solid rgba(56,189,248,0.45);">
                    🔄 Đổi Camera
                  </button>
                </div>
              </div>
            ` : ''}
          </div>
        </div>

        <!-- KẾT QUẢ NHẬN DẠNG HÌNH ẢNH -->
        ${VisualState.scanPreviewDataUrl ? `
          <div style="margin-top: 0.95rem; background: linear-gradient(135deg, rgba(15,23,42,0.97), rgba(30,41,59,0.92)); border: 1.5px solid rgba(245,158,11,0.5); border-radius: 14px; padding: 0.95rem 1.05rem;">
            <div style="display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 0.5rem; margin-bottom: 0.75rem;">
              <div style="font-size: 0.9rem; font-weight: 900; color: #fbbf24;">
                🎯 KẾT QUẢ NHẬN DẠNG HÌNH ẢNH
                ${VisualState.scanStatusText ? `<span style="font-size: 0.74rem; color: #94a3b8; font-weight: 600; margin-left: 0.35rem;">(${escapeHtml(VisualState.scanStatusText)})</span>` : ''}
              </div>
              <button type="button" onclick="window.clearMatVisualScanResult()" style="padding: 0.34rem 0.7rem; border-radius: 7px; font-size: 0.75rem; font-weight: 700; cursor: pointer; background: rgba(100,116,139,0.25); color: #cbd5e1; border: 1px solid rgba(100,116,139,0.45);">
                ✕ Xóa
              </button>
            </div>

            <div style="display: flex; flex-wrap: wrap; gap: 0.9rem; align-items: flex-start;">
              <div style="flex: 0 0 150px;">
                <div style="font-size: 0.72rem; color: #94a3b8; font-weight: 700; margin-bottom: 0.25rem;">Ảnh vừa chụp / chọn:</div>
                <img src="${VisualState.scanPreviewDataUrl}" alt="Ảnh scan" style="width: 150px; height: 130px; object-fit: cover; border-radius: 10px; border: 2px solid #fbbf24;" />
              </div>

              <div style="flex: 1 1 250px; min-width: 0;">
                ${VisualState.scanResults.length === 0 ? `
                  <div style="padding: 0.9rem; border-radius: 10px; background: rgba(239,68,68,0.12); border: 1px solid rgba(239,68,68,0.35); color: #fca5a5; font-size: 0.8rem;">
                    Chưa có ảnh mẫu nào đã được Admin duyệt trong <strong>Tệp Lịch Sử Ảnh</strong> để so khớp. Hãy gắn ảnh mẫu trước nhé!
                  </div>
                ` : `
                  <div style="display: flex; flex-direction: column; gap: 0.55rem;">
                    ${VisualState.scanResults.map((m, idx) => {
                      const entry = getEntryInfo(m.normCode);
                      const usageCount = (entry && entry.usages) ? entry.usages.length : 0;
                      const topModels = (entry && entry.usages) ? entry.usages.slice(0, 3).map(u => `${u.modelName || u.productName || ''} (${u.stage})`).join(' • ') : '';
                      const scoreColor = m.score >= 75 ? '#34d399' : (m.score >= 55 ? '#fbbf24' : '#94a3b8');
                      return `
                        <div style="display: flex; flex-wrap: wrap; align-items: center; gap: 0.65rem; background: ${idx === 0 ? 'rgba(16,185,129,0.12)' : 'rgba(15,23,42,0.75)'}; border: 1px solid ${idx === 0 ? 'rgba(16,185,129,0.5)' : 'rgba(71,85,105,0.5)'}; border-radius: 10px; padding: 0.6rem 0.75rem;">
                          ${m.matchedPhoto ? `<img src="${m.matchedPhoto.dataUrl}" alt="${escapeHtml(m.code9)}" style="width: 58px; height: 58px; object-fit: cover; border-radius: 8px; border: 1px solid rgba(148,163,184,0.4);" />` : `<div style="width: 58px; height: 58px; border-radius: 8px; background: rgba(56,189,248,0.15); display: flex; align-items: center; justify-content: center; font-size: 1.3rem;">📦</div>`}
                          <div style="flex: 1 1 180px; min-width: 0;">
                            <div style="display: flex; flex-wrap: wrap; align-items: center; gap: 0.35rem;">
                              <span style="font-size: 0.72rem; font-weight: 900; padding: 0.12rem 0.45rem; border-radius: 999px; background: rgba(15,23,42,0.85); color: ${scoreColor}; border: 1px solid ${scoreColor};">
                                ${m.qrMatch ? '🎯 QR 100%' : `#${idx + 1} • ${m.score}%`}
                              </span>
                              <span style="font-family: monospace; font-weight: 900; color: #38bdf8; font-size: 0.84rem;">${escapeHtml(m.code9)}</span>
                              <span style="font-size: 0.71rem; color: #c084fc; font-weight: 700;">🏭 ${usageCount} Model</span>
                            </div>
                            <div style="font-size: 0.84rem; font-weight: 800; color: #f8fafc; margin-top: 0.18rem; word-break: break-word;">${escapeHtml(m.nomenclature)}</div>
                            ${topModels ? `<div style="font-size: 0.72rem; color: #94a3b8; margin-top: 0.12rem;">${escapeHtml(topModels)}${usageCount > 3 ? ` (+${usageCount - 3})` : ''}</div>` : ''}
                          </div>
                          <button type="button" onclick="window.selectMatVisualInspectCode('${escapeHtml(m.normCode)}')" style="padding: 0.42rem 0.75rem; min-height: 38px; border-radius: 8px; font-size: 0.76rem; font-weight: 800; cursor: pointer; background: rgba(56,189,248,0.18); color: #38bdf8; border: 1px solid rgba(56,189,248,0.45);">
                            👁️ Xem
                          </button>
                        </div>
                      `;
                    }).join('')}
                  </div>
                `}
              </div>
            </div>
          </div>
        ` : ''}

        <!-- CHI TIẾT MÃ ĐANG CHỌN -->
        ${VisualState.selectedCode ? renderSelectedItemDetail(VisualState.selectedCode) : ''}
      `;
    }

    // ------------------------------------------------------------------
    // MODE 2: GẮN ẢNH THỰC TẾ (USER -> GỬI ADMIN DUYỆT | ADMIN -> LƯU TRỰC TIẾP)
    // ------------------------------------------------------------------
    else if (VisualState.mode === 'register') {
      const regEntry = VisualState.regSelectedCode ? getEntryInfo(VisualState.regSelectedCode) : null;
      const showRegSug = !regEntry && VisualState.regQuery.trim().length >= 2;
      const regSuggestions = showRegSug ? search1CSuggestions(VisualState.regQuery, 12) : [];

      bodyHtml = `
        <div style="background: linear-gradient(135deg, rgba(15,23,42,0.96), rgba(30,41,59,0.92)); border: 1.5px solid ${admin ? 'rgba(16,185,129,0.45)' : 'rgba(245,158,11,0.5)'}; border-radius: 14px; padding: 1rem 1.1rem;">
          <div style="font-size: 0.94rem; font-weight: 900; color: ${admin ? '#34d399' : '#fbbf24'}; margin-bottom: 0.25rem;">
            ${admin ? '➕ GẮN ẢNH THỰC TẾ CHO MÃ 1C (ADMIN LƯU TRỰC TIẾP)' : '📨 ĐỀ XUẤT GẮN ẢNH THỰC TẾ (GỬI ADMIN PHÊ DUYỆT)'}
          </div>
          <div style="font-size: 0.76rem; color: #94a3b8; margin-bottom: 0.85rem;">
            ${admin
              ? 'Tài khoản <strong>Admin</strong>: ảnh gắn mới sẽ lưu trực tiếp vào <strong>Tệp Lịch Sử Ảnh</strong> chính thức và đồng bộ lên GitHub/Smartphone.'
              : 'Dữ liệu &amp; ảnh bạn nhập sẽ được gửi tới <strong>Admin phê duyệt</strong>. Sau khi Admin xác nhận <strong>✅ Duyệt</strong>, ảnh sẽ tự động chuyển vào <strong>Tệp Lịch Sử Ảnh</strong> dùng chung.'}
          </div>

          <!-- BƯỚC 1: CHỌN MÃ 1C -->
          <div style="margin-bottom: 0.85rem;">
            <label style="display: block; font-size: 0.78rem; font-weight: 800; color: #38bdf8; margin-bottom: 0.35rem;">Bước 1 — Nhập Mã 1C Code hoặc Tên SFG / Material:</label>
            <div style="display: flex; flex-wrap: wrap; gap: 0.45rem;">
              <input
                type="text"
                id="matVisualRegCodeInput"
                value="${escapeHtml(VisualState.regQuery)}"
                oninput="window.handleMatVisualRegInput(this.value)"
                onkeydown="if (event.key === 'Enter') { event.preventDefault(); window.submitMatVisualRegCode(); }"
                placeholder="VD: 000003659 hoặc tên linh kiện..."
                style="flex: 1 1 220px; min-width: 0; min-height: 44px; background: rgba(15,23,42,0.96); border: 1.5px solid rgba(56,189,248,0.45); border-radius: 9px; padding: 0.5rem 0.8rem; color: #f8fafc; font-size: 0.86rem; font-weight: 700;"
              />
              <button type="button" onclick="window.submitMatVisualRegCode()" style="padding: 0.5rem 0.95rem; min-height: 44px; border-radius: 9px; font-size: 0.82rem; font-weight: 800; cursor: pointer; background: #0284c7; color: #fff; border: 1px solid #38bdf8;">
                Chọn Mã 1C
              </button>
              ${regEntry ? `<button type="button" onclick="window.clearMatVisualRegCode()" style="padding: 0.5rem 0.8rem; min-height: 44px; border-radius: 9px; font-size: 0.8rem; font-weight: 700; cursor: pointer; background: rgba(71,85,105,0.6); color: #cbd5e1; border: none;">↺ Đổi</button>` : ''}
            </div>

            ${regSuggestions.length > 0 ? `
              <div style="margin-top: 0.5rem; background: rgba(15,23,42,0.98); border: 1px solid rgba(56,189,248,0.35); border-radius: 9px; max-height: 220px; overflow-y: auto;">
                ${regSuggestions.map(s => `
                  <button type="button" onclick="window.selectMatVisualRegCode('${escapeHtml(s.normCode)}')" style="width: 100%; text-align: left; padding: 0.52rem 0.7rem; background: transparent; border: none; border-bottom: 1px solid rgba(51,65,85,0.45); color: #f8fafc; cursor: pointer;">
                    <span style="font-family: monospace; font-weight: 900; color: #38bdf8;">${escapeHtml(s.code9)}</span>
                    <span style="font-size: 0.79rem; color: #e2e8f0; margin-left: 0.35rem;">${escapeHtml(s.nomenclature)}</span>
                  </button>
                `).join('')}
              </div>
            ` : ''}

            ${regEntry ? `
              <div style="margin-top: 0.65rem; padding: 0.7rem 0.9rem; border-radius: 10px; background: rgba(56,189,248,0.1); border: 1px solid rgba(56,189,248,0.4);">
                <div style="display: flex; flex-wrap: wrap; align-items: center; gap: 0.4rem;">
                  <span style="font-family: monospace; font-weight: 900; color: #38bdf8; font-size: 0.88rem;">${escapeHtml(regEntry.code9)}</span>
                  <span style="padding: 0.14rem 0.5rem; border-radius: 999px; font-size: 0.72rem; font-weight: 800; ${regEntry.isSfg ? 'background: rgba(245,158,11,0.2); color: #fbbf24;' : 'background: rgba(59,130,246,0.2); color: #60a5fa;'}">${regEntry.isSfg ? '⭐ SFG' : '🧱 Material'}</span>
                  <span style="font-size: 0.74rem; color: #34d399; font-weight: 700;">Dùng cho ${(regEntry.usages || []).length} Model/CĐ</span>
                </div>
                <div style="font-size: 0.92rem; font-weight: 900; color: #f8fafc; margin-top: 0.2rem; word-break: break-word;">${escapeHtml(regEntry.nomenclature)}</div>
              </div>
            ` : ''}
          </div>

          <!-- BƯỚC 2: CHỤP / CHỌN ẢNH & GHI CHÚ -->
          ${regEntry ? `
            <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 240px), 1fr)); gap: 0.7rem; margin-bottom: 0.8rem;">
              <div>
                <label style="display: block; font-size: 0.76rem; font-weight: 800; color: #cbd5e1; margin-bottom: 0.28rem;">Nhãn góc chụp:</label>
                <input type="text" value="${escapeHtml(VisualState.regPhotoLabel)}" oninput="window.setMatVisualRegField('regPhotoLabel', this.value)" placeholder="VD: Mặt trước, Tem cuộn..." style="width: 100%; box-sizing: border-box; min-height: 42px; background: rgba(15,23,42,0.95); border: 1px solid rgba(100,116,139,0.5); border-radius: 8px; padding: 0.45rem 0.7rem; color: #f8fafc; font-size: 0.82rem;" />
              </div>
              <div>
                <label style="display: block; font-size: 0.76rem; font-weight: 800; color: #cbd5e1; margin-bottom: 0.28rem;">Ghi chú nhận dạng / Vị trí kho:</label>
                <input type="text" value="${escapeHtml(VisualState.regNote)}" oninput="window.setMatVisualRegField('regNote', this.value)" placeholder="VD: Kệ A3 xưởng WCB, màu trắng..." style="width: 100%; box-sizing: border-box; min-height: 42px; background: rgba(15,23,42,0.95); border: 1px solid rgba(100,116,139,0.5); border-radius: 8px; padding: 0.45rem 0.7rem; color: #f8fafc; font-size: 0.82rem;" />
              </div>
            </div>

            <div style="display: flex; flex-wrap: wrap; gap: 0.5rem; margin-bottom: 0.85rem;">
              <button type="button" onclick="window.toggleMatVisualRegCamera()" style="display: inline-flex; align-items: center; justify-content: center; gap: 0.35rem; padding: 0.52rem 0.95rem; min-height: 44px; border-radius: 9px; font-size: 0.82rem; font-weight: 800; cursor: pointer; flex: 1 1 170px; background: ${VisualState.isRegCamOpen ? 'rgba(239,68,68,0.22)' : 'linear-gradient(135deg, #059669, #10b981)'}; color: ${VisualState.isRegCamOpen ? '#fca5a5' : '#fff'}; border: 1px solid ${VisualState.isRegCamOpen ? '#ef4444' : '#34d399'};">
                ${VisualState.isRegCamOpen ? '⏹️ Đóng Camera' : '📷 Mở Camera Chụp Ảnh'}
              </button>
              <label style="display: inline-flex; align-items: center; justify-content: center; gap: 0.35rem; padding: 0.52rem 0.95rem; min-height: 44px; border-radius: 9px; font-size: 0.82rem; font-weight: 800; cursor: pointer; flex: 1 1 170px; background: rgba(56,189,248,0.18); color: #38bdf8; border: 1px solid rgba(56,189,248,0.48);">
                🖼️ Chọn Ảnh Từ Máy / Thư Viện
                <input id="matVisualRegFileInput" type="file" accept="image/*" multiple onchange="window.handleMatVisualRegFiles(this)" style="display: none;" />
              </label>
              <input id="matVisualRegNativeCamFallback" type="file" accept="image/*" capture="environment" onchange="window.handleMatVisualRegFiles(this)" style="display: none;" />
            </div>

            ${VisualState.isRegCamOpen ? `
              <div style="margin-bottom: 0.85rem; background: #020617; border: 1.5px solid rgba(16,185,129,0.55); border-radius: 10px; padding: 0.6rem; text-align: center; max-width: 460px;">
                <video id="matVisualRegVideo" autoplay playsinline muted style="width: 100%; max-height: 280px; border-radius: 8px; background: #000; object-fit: cover;"></video>
                <div style="margin-top: 0.55rem; display: flex; flex-wrap: wrap; justify-content: center; gap: 0.45rem;">
                  <button type="button" onclick="window.captureMatVisualRegFrame()" style="padding: 0.5rem 1.15rem; min-height: 44px; border-radius: 8px; font-size: 0.82rem; font-weight: 900; cursor: pointer; background: linear-gradient(135deg, #059669, #10b981); color: #fff; border: 1px solid #34d399;">
                    📸 Chụp Thêm Ảnh Này
                  </button>
                  <button type="button" onclick="window.switchMatVisualCameraFacing('reg')" style="padding: 0.5rem 0.85rem; min-height: 44px; border-radius: 8px; font-size: 0.8rem; font-weight: 800; cursor: pointer; background: rgba(56,189,248,0.16); color: #38bdf8; border: 1px solid rgba(56,189,248,0.45);">
                    🔄 Đổi Camera
                  </button>
                </div>
              </div>
            ` : ''}

            ${VisualState.regPendingPhotos.length > 0 ? `
              <div style="margin-bottom: 0.9rem;">
                <div style="font-size: 0.78rem; font-weight: 800; color: #fbbf24; margin-bottom: 0.45rem;">Ảnh chờ gửi / lưu (${VisualState.regPendingPhotos.length} ảnh):</div>
                <div style="display: flex; flex-wrap: wrap; gap: 0.55rem;">
                  ${VisualState.regPendingPhotos.map((p, idx) => `
                    <div style="width: 115px; background: rgba(15,23,42,0.85); border: 1px solid rgba(245,158,11,0.5); border-radius: 9px; overflow: hidden;">
                      <img src="${p.dataUrl}" alt="${escapeHtml(p.label)}" style="width: 115px; height: 88px; object-fit: cover; display: block;" />
                      <div style="padding: 0.28rem 0.38rem; display: flex; align-items: center; justify-content: space-between;">
                        <span style="font-size: 0.68rem; color: #fde68a; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;">${escapeHtml(p.label)}</span>
                        <button type="button" onclick="window.removeMatVisualPendingPhoto(${idx})" style="background: none; border: none; color: #f87171; cursor: pointer; font-size: 0.78rem;">✕</button>
                      </div>
                    </div>
                  `).join('')}
                </div>
              </div>
            ` : ''}

            <button type="button" onclick="window.saveMatVisualCatalogItem()" style="width: 100%; max-width: 420px; padding: 0.68rem 1.25rem; min-height: 46px; border-radius: 10px; font-size: 0.88rem; font-weight: 900; cursor: pointer; background: ${admin ? 'linear-gradient(135deg, #059669, #10b981)' : 'linear-gradient(135deg, #d97706, #f59e0b)'}; color: #fff; border: 1px solid ${admin ? '#34d399' : '#fbbf24'}; box-shadow: 0 4px 14px rgba(0,0,0,0.28);">
              ${admin
                ? `💾 Lưu Trực Tiếp Vào Tệp Lịch Sử (${VisualState.regPendingPhotos.length} ảnh)`
                : `📨 Gửi Yêu Cầu Phê Duyệt Cho Admin (${VisualState.regPendingPhotos.length} ảnh)`}
            </button>
          ` : ''}
        </div>
      `;
    }

    // ------------------------------------------------------------------
    // MODE 3: HÀNG ĐỢI CHỜ ADMIN PHÊ DUYỆT (ADMIN DUYỆT / USER THEO DÕI)
    // ------------------------------------------------------------------
    else if (VisualState.mode === 'pending') {
      const listToShow = admin
        ? (VisualState.pendingFilter === 'PENDING' ? pendingReqs : allReqs)
        : myReqs;

      bodyHtml = `
        <div style="background: rgba(15,23,42,0.95); border: 1.5px solid rgba(245,158,11,0.45); border-radius: 14px; padding: 1rem 1.1rem;">
          <div style="display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 0.6rem; margin-bottom: 0.85rem;">
            <div>
              <div style="font-size: 0.94rem; font-weight: 900; color: #fbbf24;">
                ${admin ? `🛡️ PHÊ DUYỆT ẢNH THỰC TẾ TỪ USER (${pendingReqs.length} đang chờ duyệt)` : `⏳ YÊU CẦU GẮN ẢNH CỦA BẠN (${myReqs.length})`}
              </div>
              <div style="font-size: 0.74rem; color: #94a3b8; margin-top: 0.12rem;">
                ${admin
                  ? 'Kiểm tra hình ảnh thực tế do User gửi lên. Khi bấm <strong>✅ Phê Duyệt</strong>, ảnh sẽ tự động chuyển vào <strong>Tệp Lịch Sử Ảnh</strong> chính thức.'
                  : 'Theo dõi trạng thái phê duyệt từ Admin cho các hình ảnh bạn đã đề xuất.'}
              </div>
            </div>
            <div style="display: flex; flex-wrap: wrap; gap: 0.45rem;">
              ${admin ? `
                <button type="button" onclick="window.setMatVisualPendingFilter('PENDING')" style="padding: 0.36rem 0.7rem; border-radius: 8px; font-size: 0.75rem; font-weight: 800; cursor: pointer; ${VisualState.pendingFilter === 'PENDING' ? 'background: #d97706; color: #fff; border: 1px solid #fbbf24;' : 'background: rgba(30,41,59,0.85); color: #cbd5e1; border: 1px solid rgba(100,116,139,0.4);'}">Chờ duyệt (${pendingReqs.length})</button>
                <button type="button" onclick="window.setMatVisualPendingFilter('ALL')" style="padding: 0.36rem 0.7rem; border-radius: 8px; font-size: 0.75rem; font-weight: 800; cursor: pointer; ${VisualState.pendingFilter === 'ALL' ? 'background: #0284c7; color: #fff; border: 1px solid #38bdf8;' : 'background: rgba(30,41,59,0.85); color: #cbd5e1; border: 1px solid rgba(100,116,139,0.4);'}">Tất cả (${allReqs.length})</button>
              ` : ''}
              <button type="button" onclick="window.refreshMatVisualCatalog()" style="padding: 0.36rem 0.75rem; border-radius: 8px; font-size: 0.75rem; font-weight: 800; cursor: pointer; background: rgba(56,189,248,0.16); color: #38bdf8; border: 1px solid rgba(56,189,248,0.45);">
                🔄 Làm mới
              </button>
            </div>
          </div>

          ${listToShow.length === 0 ? `
            <div style="padding: 1.8rem 1rem; text-align: center; color: #94a3b8; border: 1px dashed rgba(100,116,139,0.5); border-radius: 10px;">
              <div style="font-size: 1.6rem; margin-bottom: 0.3rem;">✅</div>
              <div style="font-weight: 800; color: #e2e8f0;">${admin ? 'Không có yêu cầu nào đang chờ phê duyệt!' : 'Bạn chưa gửi yêu cầu gắn ảnh nào.'}</div>
            </div>
          ` : `
            <div style="display: flex; flex-direction: column; gap: 0.75rem;">
              ${listToShow.map(req => {
                const st = req.status || 'PENDING';
                const stBadge = st === 'APPROVED'
                  ? '<span style="background: rgba(16,185,129,0.2); color: #34d399; border: 1px solid rgba(16,185,129,0.5); padding: 0.16rem 0.55rem; border-radius: 999px; font-size: 0.72rem; font-weight: 800;">✅ Đã duyệt &amp; Lưu lịch sử</span>'
                  : (st === 'REJECTED'
                    ? '<span style="background: rgba(239,68,68,0.18); color: #f87171; border: 1px solid rgba(239,68,68,0.45); padding: 0.16rem 0.55rem; border-radius: 999px; font-size: 0.72rem; font-weight: 800;">❌ Đã từ chối</span>'
                    : '<span style="background: rgba(245,158,11,0.2); color: #fbbf24; border: 1px solid rgba(245,158,11,0.5); padding: 0.16rem 0.55rem; border-radius: 999px; font-size: 0.72rem; font-weight: 800;">⏳ Chờ Admin duyệt</span>');
                const reqPhotos = Array.isArray(req.photos) ? req.photos : [];
                return `
                  <div style="background: rgba(30,41,59,0.72); border: 1px solid ${st === 'PENDING' ? 'rgba(245,158,11,0.5)' : 'rgba(71,85,105,0.55)'}; border-radius: 12px; padding: 0.85rem 0.95rem;">
                    <div style="display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 0.45rem; margin-bottom: 0.5rem;">
                      <div style="display: flex; flex-wrap: wrap; align-items: center; gap: 0.4rem;">
                        ${stBadge}
                        <span style="font-family: monospace; font-weight: 900; color: #38bdf8; font-size: 0.88rem;">${escapeHtml(req.code9 || padCode9(req.normCode))}</span>
                        <span style="font-size: 0.74rem; color: #cbd5e1;">👤 ${escapeHtml(req.submittedBy || 'User')} • 🕒 ${escapeHtml(req.submittedAt || '')}</span>
                      </div>
                      ${admin && st === 'PENDING' ? `
                        <div style="display: flex; flex-wrap: wrap; gap: 0.4rem;">
                          <button type="button" onclick="window.approveMatVisualRequest('${escapeHtml(req.id)}')" style="padding: 0.42rem 0.85rem; min-height: 40px; border-radius: 8px; font-size: 0.79rem; font-weight: 900; cursor: pointer; background: linear-gradient(135deg, #059669, #10b981); color: #fff; border: 1px solid #34d399;">
                            ✅ Phê Duyệt &amp; Lưu Lịch Sử
                          </button>
                          <button type="button" onclick="window.rejectMatVisualRequest('${escapeHtml(req.id)}')" style="padding: 0.42rem 0.8rem; min-height: 40px; border-radius: 8px; font-size: 0.79rem; font-weight: 800; cursor: pointer; background: rgba(239,68,68,0.18); color: #fca5a5; border: 1px solid rgba(239,68,68,0.5);">
                            ❌ Từ Chối
                          </button>
                        </div>
                      ` : (admin ? `<button type="button" onclick="window.deleteMatVisualRequest('${escapeHtml(req.id)}')" style="padding: 0.28rem 0.55rem; border-radius: 6px; font-size: 0.72rem; cursor: pointer; background: rgba(100,116,139,0.22); color: #94a3b8; border: 1px solid rgba(100,116,139,0.4);">🗑️ Xóa log</button>` : '')}
                    </div>
                    <div style="font-size: 0.88rem; font-weight: 800; color: #f8fafc; margin-bottom: 0.3rem;">${escapeHtml(req.nomenclature || '')}</div>
                    ${req.note ? `<div style="font-size: 0.76rem; color: #fde68a; margin-bottom: 0.45rem;">📝 Ghi chú: ${escapeHtml(req.note)}</div>` : ''}
                    ${req.rejectReason ? `<div style="font-size: 0.75rem; color: #fca5a5; margin-bottom: 0.45rem;">Lý do từ chối: ${escapeHtml(req.rejectReason)}</div>` : ''}
                    ${reqPhotos.length > 0 ? `
                      <div style="display: flex; flex-wrap: wrap; gap: 0.5rem;">
                        ${reqPhotos.map(p => `
                          <img src="${p.dataUrl}" alt="${escapeHtml(p.label || '')}" onclick="window.openMatVisualRawLightbox('${escapeHtml(req.id)}', '${escapeHtml(p.id)}')" style="width: 110px; height: 90px; object-fit: cover; border-radius: 8px; border: 1px solid rgba(148,163,184,0.45); cursor: zoom-in;" />
                        `).join('')}
                      </div>
                    ` : ''}
                  </div>
                `;
              }).join('')}
            </div>
          `}
        </div>
      `;
    }

    // ------------------------------------------------------------------
    // MODE 4: TỆP LỊCH SỬ ẢNH THỰC TẾ ĐÃ DUYỆT
    // ------------------------------------------------------------------
    else {
      const qLow = VisualState.libQuery.trim().toLowerCase();
      const filteredLib = savedItems
        .filter(it => {
          if (!qLow) return true;
          return `${it.code9 || ''} ${it.normCode || ''} ${it.nomenclature || ''} ${it.note || ''}`.toLowerCase().includes(qLow);
        })
        .sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')));

      bodyHtml = `
        <div style="background: rgba(15,23,42,0.95); border: 1px solid rgba(71,85,105,0.65); border-radius: 14px; padding: 1rem 1.05rem;">
          <div style="display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 0.6rem; margin-bottom: 0.85rem;">
            <div style="font-size: 0.92rem; font-weight: 900; color: #f8fafc;">
              📚 TỆP LỊCH SỬ ẢNH ĐÃ DUYỆT (${filteredLib.length} mã • ${totalSavedPhotos} ảnh)
            </div>
            <div style="display: flex; flex-wrap: wrap; gap: 0.45rem; align-items: center; width: 100%; max-width: 460px;">
              <input
                type="text"
                id="matVisualLibSearchInput"
                value="${escapeHtml(VisualState.libQuery)}"
                oninput="window.handleMatVisualLibSearch(this.value)"
                placeholder="🔍 Tìm mã 1C, tên hoặc ghi chú..."
                style="flex: 1 1 180px; min-width: 0; min-height: 40px; background: rgba(15,23,42,0.96); border: 1px solid rgba(100,116,139,0.5); border-radius: 8px; padding: 0.4rem 0.7rem; color: #f8fafc; font-size: 0.8rem;"
              />
              <button type="button" onclick="window.exportMatVisualCatalogJson()" style="padding: 0.4rem 0.75rem; min-height: 40px; border-radius: 8px; font-size: 0.76rem; font-weight: 800; cursor: pointer; background: rgba(56,189,248,0.16); color: #38bdf8; border: 1px solid rgba(56,189,248,0.45);">
                📥 Xuất JSON
              </button>
            </div>
          </div>

          ${filteredLib.length === 0 ? `
            <div style="padding: 1.8rem 1rem; text-align: center; color: #94a3b8; border: 1px dashed rgba(71,85,105,0.6); border-radius: 10px;">
              <div style="font-size: 1.8rem; margin-bottom: 0.35rem;">📸</div>
              <div style="font-weight: 800; color: #e2e8f0; margin-bottom: 0.25rem;">Chưa có dữ liệu trong tệp lịch sử ảnh thực tế</div>
              <div style="font-size: 0.78rem; margin-bottom: 0.8rem;">${admin ? 'Gắn ảnh trực tiếp hoặc duyệt yêu cầu từ User để tạo thư viện ảnh mẫu.' : 'Hãy gửi ảnh thực tế để Admin phê duyệt lưu vào thư viện chung.'}</div>
              <button type="button" onclick="window.setMatVisualMode('register')" style="padding: 0.5rem 1rem; min-height: 42px; border-radius: 9px; font-size: 0.82rem; font-weight: 800; cursor: pointer; background: #059669; color: #fff; border: none;">
                ${admin ? '➕ Gắn Ảnh Thực Tế Ngay' : '📨 Đề Xuất Gắn Ảnh Ngay'}
              </button>
            </div>
          ` : `
            <div style="display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, 240px), 1fr)); gap: 0.8rem;">
              ${filteredLib.map(it => {
                const thumb = (it.photos && it.photos[0] && it.photos[0].dataUrl) || '';
                const entry = getEntryInfo(it.normCode);
                const uCnt = (entry && entry.usages) ? entry.usages.length : 0;
                return `
                  <div style="background: rgba(30,41,59,0.72); border: 1px solid rgba(71,85,105,0.6); border-radius: 12px; overflow: hidden; display: flex; flex-direction: column;">
                    ${thumb ? `<img src="${thumb}" alt="${escapeHtml(it.code9)}" onclick="window.selectMatVisualInspectCode('${escapeHtml(it.normCode)}')" style="width: 100%; height: 145px; object-fit: cover; cursor: pointer;" />` : `<div style="height: 145px; background: rgba(15,23,42,0.8); display: flex; align-items: center; justify-content: center; color: #64748b;">Không có ảnh</div>`}
                    <div style="padding: 0.65rem 0.75rem; flex: 1; display: flex; flex-direction: column; gap: 0.28rem;">
                      <div style="display: flex; align-items: center; justify-content: space-between; gap: 0.4rem;">
                        <span style="font-family: monospace; font-weight: 900; color: #38bdf8; font-size: 0.84rem;">${escapeHtml(it.code9 || padCode9(it.normCode))}</span>
                        <span style="font-size: 0.71rem; font-weight: 800; color: #34d399; background: rgba(16,185,129,0.16); padding: 0.1rem 0.45rem; border-radius: 999px;">📸 ${(it.photos || []).length} ảnh</span>
                      </div>
                      <div style="font-size: 0.82rem; font-weight: 800; color: #f8fafc; line-height: 1.35;">${escapeHtml(it.nomenclature || '')}</div>
                      <div style="font-size: 0.72rem; color: #c084fc; font-weight: 700;">🏭 Dùng cho ${uCnt} Model/CĐ</div>
                      ${it.note ? `<div style="font-size: 0.72rem; color: #fde68a;">📝 ${escapeHtml(it.note)}</div>` : ''}
                      <div style="font-size: 0.68rem; color: #94a3b8; margin-top: auto; padding-top: 0.2rem;">${escapeHtml(it.updatedAt || '—')} • ${escapeHtml(it.updatedBy || '')}</div>
                      <div style="display: flex; gap: 0.35rem; margin-top: 0.4rem;">
                        <button type="button" onclick="window.selectMatVisualInspectCode('${escapeHtml(it.normCode)}')" style="flex: 1; padding: 0.38rem; min-height: 36px; border-radius: 7px; font-size: 0.74rem; font-weight: 800; cursor: pointer; background: rgba(56,189,248,0.18); color: #38bdf8; border: 1px solid rgba(56,189,248,0.4);">👁️ Xem</button>
                        <button type="button" onclick="window.openMatVisualRegisterForCode('${escapeHtml(it.normCode)}')" style="flex: 1; padding: 0.38rem; min-height: 36px; border-radius: 7px; font-size: 0.74rem; font-weight: 800; cursor: pointer; background: rgba(16,185,129,0.18); color: #34d399; border: 1px solid rgba(16,185,129,0.4);">➕ Ảnh</button>
                        ${admin ? `<button type="button" onclick="window.deleteMatVisualItem('${escapeHtml(it.normCode)}')" style="padding: 0.38rem 0.55rem; min-height: 36px; border-radius: 7px; font-size: 0.74rem; font-weight: 800; cursor: pointer; background: rgba(239,68,68,0.16); color: #f87171; border: 1px solid rgba(239,68,68,0.4);">🗑️</button>` : ''}
                      </div>
                    </div>
                  </div>
                `;
              }).join('')}
            </div>
          `}
        </div>
      `;
    }

    const lightboxHtml = VisualState.lightboxUrl ? `
      <div onclick="window.closeMatVisualLightbox()" style="position: fixed; inset: 0; z-index: 99999; background: rgba(2,6,23,0.92); display: flex; flex-direction: column; align-items: center; justify-content: center; padding: 1rem; cursor: zoom-out;">
        <img src="${VisualState.lightboxUrl}" alt="Preview" style="max-width: 94vw; max-height: 80vh; border-radius: 12px; border: 2px solid #38bdf8; box-shadow: 0 20px 50px rgba(0,0,0,0.6);" />
        <div style="margin-top: 0.7rem; color: #f8fafc; font-weight: 800; font-size: 0.85rem; text-align: center;">${escapeHtml(VisualState.lightboxCaption)} — (Chạm để đóng)</div>
      </div>
    ` : '';

    return `
      <div style="width: 100%; max-width: 100%; margin: 0; padding: 0.2rem 0 2.2rem 0;">
        ${subTabBarHtml}

        <!-- BANNER CHẾ ĐỘ MỤC 4 -->
        <div style="background: linear-gradient(135deg, rgba(15, 23, 42, 0.96), rgba(30, 41, 59, 0.92)); border: 1px solid rgba(16, 185, 129, 0.38); border-radius: 14px; padding: 0.9rem 1rem; margin-bottom: 0.95rem;">
          <div style="display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 0.6rem; margin-bottom: 0.7rem;">
            <div>
              <div style="font-size: 0.96rem; font-weight: 900; color: #34d399;">
                📸 TRA CỨU SFG / MATERIAL THỰC TẾ &amp; TỆP LỊCH SỬ ẢNH
              </div>
              <div style="font-size: 0.75rem; color: #94a3b8; margin-top: 0.12rem;">
                User gắn ảnh ➔ <strong>Admin phê duyệt</strong> lưu vào tệp lịch sử ➔ Tra cứu thực tế theo <strong>Mã 1C</strong> hoặc <strong>Scan hình ảnh</strong>.
              </div>
            </div>
            <span style="background: rgba(16,185,129,0.16); color: #34d399; border: 1px solid rgba(16,185,129,0.4); padding: 0.24rem 0.68rem; border-radius: 999px; font-size: 0.74rem; font-weight: 800;">
              📚 ${savedItems.length} mã • ${totalSavedPhotos} ảnh
            </span>
          </div>

          <div style="display: flex; flex-wrap: wrap; gap: 0.45rem;">
            ${modeBtn('inspect', '🔍 Tra Cứu & Scan Ảnh')}
            ${modeBtn('register', admin ? '➕ Gắn Ảnh Thực Tế' : '📨 Gửi Ảnh Chờ Duyệt')}
            ${modeBtn('pending', admin ? `🛡️ Chờ Admin Duyệt (${pendingReqs.length})` : `⏳ Đã Gửi (${myReqs.length})`, admin && pendingReqs.length > 0)}
            ${modeBtn('library', `📚 Lịch Sử (${savedItems.length})`)}
          </div>
        </div>

        ${bodyHtml}
        ${lightboxHtml}
      </div>
    `;
  }

  function rerender() {
    if (typeof window.renderMaterialManagementView === 'function') {
      window.renderMaterialManagementView();
    }
  }

  /* ========================================================================
   * PUBLIC HANDLERS
   * ======================================================================== */
  window.renderMaterialVisualCatalogSection = renderMaterialVisualCatalogSection;
  window.stopMatVisualCameras = stopAllVisualCameras;

  window.MatVisualCatalog = {
    getPhotoCount: (normCode) => {
      const it = (VisualState.catalog.items || {})[normalize1C(normCode)];
      return (it && Array.isArray(it.photos)) ? it.photos.length : 0;
    },
    getPendingCount: () => (VisualState.requests || []).filter(r => r && r.status === 'PENDING').length,
    openCode: (normCode) => {
      const norm = normalize1C(normCode);
      if (!norm) return;
      VisualState.mode = 'inspect';
      VisualState.selectedCode = norm;
      VisualState.inspectQuery = padCode9(norm);
      rerender();
    }
  };

  window.setMatVisualMode = function (mode) {
    stopAllVisualCameras();
    VisualState.mode = mode || 'inspect';
    if (mode === 'pending' || mode === 'library') {
      loadCatalogAndRequests(true);
    }
    rerender();
  };

  window.refreshMatVisualCatalog = function () {
    loadCatalogAndRequests(true);
    if (window.showToast) window.showToast('info', '🔄 Đang đồng bộ danh sách ảnh & yêu cầu phê duyệt mới nhất...');
  };

  window.setMatVisualPendingFilter = function (f) {
    VisualState.pendingFilter = f || 'PENDING';
    rerender();
  };

  window.handleMatVisualInspectInput = function (val) {
    VisualState.inspectQuery = val || '';
    if (VisualState.selectedCode && normalize1C(val) !== VisualState.selectedCode) {
      VisualState.selectedCode = '';
    }
    rerender();
    const inp = document.getElementById('matVisualInspectInput');
    if (inp) {
      inp.focus();
      try { inp.setSelectionRange(inp.value.length, inp.value.length); } catch (e) {}
    }
  };

  window.selectMatVisualInspectCode = function (normCode) {
    stopAllVisualCameras();
    const norm = normalize1C(normCode);
    if (!norm) return;
    VisualState.mode = 'inspect';
    VisualState.selectedCode = norm;
    VisualState.inspectQuery = padCode9(norm);
    rerender();
  };

  window.submitMatVisualInspect = function () {
    const q = VisualState.inspectQuery.trim();
    if (!q) return;
    const norm = normalize1C(q);
    if (getEntryInfo(norm) || (VisualState.catalog.items || {})[norm]) {
      window.selectMatVisualInspectCode(norm);
      return;
    }
    const sug = search1CSuggestions(q, 3);
    if (sug.length > 0) {
      window.selectMatVisualInspectCode(sug[0].normCode);
    } else if (window.showToast) {
      window.showToast('warning', `Không tìm thấy mã 1C "${q}".`);
    }
  };

  window.openMatVisualRegisterForCode = function (normCode) {
    stopAllVisualCameras();
    const norm = normalize1C(normCode);
    VisualState.mode = 'register';
    VisualState.regSelectedCode = norm;
    VisualState.regQuery = padCode9(norm);
    const existing = (VisualState.catalog.items || {})[norm];
    VisualState.regNote = (existing && existing.note) || '';
    VisualState.regPendingPhotos = [];
    rerender();
  };

  window.handleMatVisualRegInput = function (val) {
    VisualState.regQuery = val || '';
    if (VisualState.regSelectedCode && normalize1C(val) !== VisualState.regSelectedCode) {
      VisualState.regSelectedCode = '';
    }
    rerender();
    const inp = document.getElementById('matVisualRegCodeInput');
    if (inp) {
      inp.focus();
      try { inp.setSelectionRange(inp.value.length, inp.value.length); } catch (e) {}
    }
  };

  window.selectMatVisualRegCode = function (normCode) {
    const norm = normalize1C(normCode);
    VisualState.regSelectedCode = norm;
    VisualState.regQuery = padCode9(norm);
    const existing = (VisualState.catalog.items || {})[norm];
    VisualState.regNote = (existing && existing.note) || '';
    VisualState.regPendingPhotos = [];
    rerender();
  };

  window.submitMatVisualRegCode = function () {
    const q = VisualState.regQuery.trim();
    if (!q) return;
    const norm = normalize1C(q);
    if (getEntryInfo(norm)) {
      window.selectMatVisualRegCode(norm);
      return;
    }
    const sug = search1CSuggestions(q, 3);
    if (sug.length > 0) {
      window.selectMatVisualRegCode(sug[0].normCode);
    } else if (window.showToast) {
      window.showToast('warning', `Không tìm thấy mã 1C "${q}" trong dữ liệu 1C/BOM.`);
    }
  };

  window.clearMatVisualRegCode = function () {
    stopAllVisualCameras();
    VisualState.regQuery = '';
    VisualState.regSelectedCode = '';
    VisualState.regNote = '';
    VisualState.regPendingPhotos = [];
    rerender();
  };

  window.setMatVisualRegField = function (field, val) {
    VisualState[field] = val || '';
  };

  window.handleMatVisualRegFiles = async function (inputEl) {
    const files = inputEl && inputEl.files ? Array.from(inputEl.files) : [];
    if (files.length === 0) return;
    for (let i = 0; i < files.length; i++) {
      try {
        const res = await compressAndAnalyzeImageFile(files[i]);
        VisualState.regPendingPhotos.push({
          id: `ph_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
          label: VisualState.regPhotoLabel.trim() || `Ảnh ${VisualState.regPendingPhotos.length + 1}`,
          dataUrl: res.dataUrl,
          sig: res.sig,
          addedAt: new Date().toLocaleString('vi-VN'),
          addedBy: getCurrentUserLabel()
        });
      } catch (e) {}
    }
    try { inputEl.value = ''; } catch (e) {}
    rerender();
  };

  window.removeMatVisualPendingPhoto = function (idx) {
    VisualState.regPendingPhotos.splice(idx, 1);
    rerender();
  };

  async function openCameraStreamWithFallback(facingMode) {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      return null;
    }
    try {
      return await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: facingMode || 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } },
        audio: false
      });
    } catch (e1) {
      try {
        return await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
      } catch (e2) {
        return null;
      }
    }
  }

  window.switchMatVisualCameraFacing = async function (which) {
    VisualState.camFacingMode = VisualState.camFacingMode === 'environment' ? 'user' : 'environment';
    if (which === 'reg') {
      VisualState.isRegCamOpen = false;
      await window.toggleMatVisualRegCamera();
    } else {
      VisualState.isInspectCamOpen = false;
      await window.toggleMatVisualInspectCamera();
    }
  };

  window.toggleMatVisualRegCamera = async function () {
    if (VisualState.isRegCamOpen) {
      stopAllVisualCameras();
      rerender();
      return;
    }
    stopAllVisualCameras();
    const stream = await openCameraStreamWithFallback(VisualState.camFacingMode);
    if (!stream) {
      // Fallback sang camera gốc trên thiết bị không hỗ trợ getUserMedia (VD: HTTP LAN trên iOS)
      const fb = document.getElementById('matVisualRegNativeCamFallback');
      if (fb) {
        if (window.showToast) window.showToast('info', '📱 Mở giao diện chụp ảnh thiết bị...');
        fb.click();
      } else if (window.showToast) {
        window.showToast('error', 'Không mở được Camera (kiểm tra quyền Camera của trình duyệt).');
      }
      return;
    }
    VisualState.regCamStream = stream;
    VisualState.isRegCamOpen = true;
    rerender();
    setTimeout(() => {
      const v = document.getElementById('matVisualRegVideo');
      if (v) { v.srcObject = stream; v.play().catch(() => {}); }
    }, 60);
  };

  window.captureMatVisualRegFrame = async function () {
    const v = document.getElementById('matVisualRegVideo');
    if (!v || !v.videoWidth) return;
    const c = document.createElement('canvas');
    c.width = v.videoWidth;
    c.height = v.videoHeight;
    c.getContext('2d').drawImage(v, 0, 0);
    const rawUrl = c.toDataURL('image/jpeg', 0.85);
    const res = await compressAndAnalyzeImageFile(rawUrl);
    VisualState.regPendingPhotos.push({
      id: `ph_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      label: VisualState.regPhotoLabel.trim() || `Chụp ${VisualState.regPendingPhotos.length + 1}`,
      dataUrl: res.dataUrl,
      sig: res.sig,
      addedAt: new Date().toLocaleString('vi-VN'),
      addedBy: getCurrentUserLabel()
    });
    if (window.showToast) window.showToast('success', '📸 Đã chụp thêm ảnh vào danh sách chờ!');
    rerender();
    setTimeout(() => {
      const v2 = document.getElementById('matVisualRegVideo');
      if (v2 && VisualState.regCamStream) { v2.srcObject = VisualState.regCamStream; v2.play().catch(() => {}); }
    }, 60);
  };

  window.saveMatVisualCatalogItem = async function () {
    const norm = normalize1C(VisualState.regSelectedCode);
    if (!norm) {
      if (window.showToast) window.showToast('warning', 'Vui lòng chọn Mã 1C Code trước khi lưu.');
      return;
    }
    const admin = isAdminUser();
    const existing = (VisualState.catalog.items || {})[norm];
    if (VisualState.regPendingPhotos.length === 0 && (!admin || !existing)) {
      if (window.showToast) window.showToast('warning', 'Vui lòng chụp hoặc chọn ít nhất 1 ảnh thực tế.');
      return;
    }

    const entry = getEntryInfo(norm);
    const nowStr = new Date().toLocaleString('vi-VN');
    const code9 = (entry && entry.code9) || padCode9(norm);
    const nomenclature = (entry && entry.nomenclature) || (existing && existing.nomenclature) || '';
    const isSfg = Boolean((entry && entry.isSfg) || (existing && existing.isSfg));

    if (admin) {
      // ADMIN: Lưu trực tiếp vào tệp lịch sử ảnh chính thức
      const mergedPhotos = existing && Array.isArray(existing.photos)
        ? [...existing.photos, ...VisualState.regPendingPhotos]
        : [...VisualState.regPendingPhotos];

      const item = {
        normCode: norm,
        code9,
        nomenclature,
        isSfg,
        note: VisualState.regNote.trim(),
        updatedBy: getCurrentUserLabel(),
        updatedAt: nowStr,
        photos: mergedPhotos.slice(0, 20)
      };

      VisualState.catalog.items[norm] = item;
      VisualState.catalog.updatedAt = nowStr;

      const r = await persistCatalogAction({
        action: 'upsert_item',
        item: { ...item, photos: VisualState.regPendingPhotos },
        mergePhotos: true
      });

      VisualState.regPendingPhotos = [];
      stopAllVisualCameras();
      VisualState.mode = 'inspect';
      VisualState.selectedCode = norm;
      VisualState.inspectQuery = code9;

      if (window.showToast) {
        window.showToast('success', `✅ Admin đã lưu ảnh cho mã ${code9} vào Tệp Lịch Sử (${r.synced})!`);
      }
      rerender();
    } else {
      // NON-ADMIN USER: Gửi yêu cầu phê duyệt cho Admin
      const newReq = {
        id: `mpr_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        normCode: norm,
        code9,
        nomenclature,
        isSfg,
        note: VisualState.regNote.trim(),
        submittedBy: getCurrentUserLabel(),
        submittedUsername: getCurrentUsername(),
        submittedAt: nowStr,
        status: 'PENDING',
        photos: VisualState.regPendingPhotos.slice(0, 10)
      };
      VisualState.requests.unshift(newReq);
      const r = await persistRequestAction({ action: 'submit', request: newReq });

      VisualState.regPendingPhotos = [];
      stopAllVisualCameras();
      VisualState.mode = 'pending';

      if (window.showToast) {
        window.showToast('success', `📨 Đã gửi yêu cầu gắn ảnh mã ${code9} cho Admin phê duyệt (${r.synced})!`);
      }
      rerender();
    }
  };

  window.approveMatVisualRequest = async function (reqId) {
    if (!isAdminUser()) {
      if (window.showToast) window.showToast('error', '⛔ Chỉ Admin mới có quyền phê duyệt.');
      return;
    }
    const target = (VisualState.requests || []).find(r => r && r.id === reqId);
    if (!target) return;

    const nowStr = new Date().toLocaleString('vi-VN');
    const reviewer = getCurrentUserLabel();
    target.status = 'APPROVED';
    target.reviewedBy = reviewer;
    target.reviewedAt = nowStr;

    const norm = normalize1C(target.normCode);
    const existing = (VisualState.catalog.items || {})[norm];
    const existingPhotos = existing && Array.isArray(existing.photos) ? existing.photos : [];
    const seenIds = new Set(existingPhotos.map(p => p && p.id).filter(Boolean));
    const mergedPhotos = [...existingPhotos];
    (target.photos || []).forEach(p => {
      if (p && (!p.id || !seenIds.has(p.id))) {
        mergedPhotos.push(p);
        if (p.id) seenIds.add(p.id);
      }
    });

    VisualState.catalog.items[norm] = {
      normCode: norm,
      code9: target.code9 || padCode9(norm),
      nomenclature: target.nomenclature || (existing && existing.nomenclature) || '',
      isSfg: Boolean(target.isSfg || (existing && existing.isSfg)),
      note: target.note || (existing && existing.note) || '',
      updatedBy: `${target.submittedBy || 'User'} (Duyệt: ${reviewer})`,
      updatedAt: nowStr,
      photos: mergedPhotos.slice(0, 20)
    };
    VisualState.catalog.updatedAt = nowStr;

    const r = await persistRequestAction({ action: 'approve', requestId: reqId, reviewedBy: reviewer });
    if (window.showToast) {
      window.showToast('success', `✅ Đã phê duyệt & chuyển ảnh mã ${target.code9} vào Tệp Lịch Sử (${r.synced})!`);
    }
    rerender();
  };

  window.rejectMatVisualRequest = async function (reqId) {
    if (!isAdminUser()) {
      if (window.showToast) window.showToast('error', '⛔ Chỉ Admin mới có quyền từ chối.');
      return;
    }
    const target = (VisualState.requests || []).find(r => r && r.id === reqId);
    if (!target) return;
    const reason = (typeof window.prompt === 'function')
      ? (window.prompt('Nhập lý do từ chối (tùy chọn):', '') || '')
      : '';
    target.status = 'REJECTED';
    target.reviewedBy = getCurrentUserLabel();
    target.reviewedAt = new Date().toLocaleString('vi-VN');
    target.rejectReason = reason.trim();

    await persistRequestAction({
      action: 'reject',
      requestId: reqId,
      reviewedBy: target.reviewedBy,
      rejectReason: target.rejectReason
    });
    if (window.showToast) window.showToast('info', `❌ Đã từ chối yêu cầu mã ${target.code9}.`);
    rerender();
  };

  window.deleteMatVisualRequest = async function (reqId) {
    if (!isAdminUser()) return;
    VisualState.requests = (VisualState.requests || []).filter(r => !(r && r.id === reqId));
    await persistRequestAction({ action: 'delete', requestId: reqId });
    rerender();
  };

  window.toggleMatVisualInspectCamera = async function () {
    if (VisualState.isInspectCamOpen) {
      stopAllVisualCameras();
      rerender();
      return;
    }
    stopAllVisualCameras();
    const stream = await openCameraStreamWithFallback(VisualState.camFacingMode);
    if (!stream) {
      const fb = document.getElementById('matVisualScanNativeCamFallback');
      if (fb) {
        if (window.showToast) window.showToast('info', '📱 Mở giao diện chụp ảnh thiết bị...');
        fb.click();
      } else if (window.showToast) {
        window.showToast('error', 'Không mở được Camera (kiểm tra quyền Camera của trình duyệt).');
      }
      return;
    }
    VisualState.inspectCamStream = stream;
    VisualState.isInspectCamOpen = true;
    rerender();
    setTimeout(() => {
      const v = document.getElementById('matVisualInspectVideo');
      if (v) { v.srcObject = stream; v.play().catch(() => {}); }
    }, 60);
  };

  window.captureMatVisualInspectFrame = async function () {
    const v = document.getElementById('matVisualInspectVideo');
    if (!v || !v.videoWidth) return;
    const c = document.createElement('canvas');
    c.width = v.videoWidth;
    c.height = v.videoHeight;
    c.getContext('2d').drawImage(v, 0, 0);
    const rawUrl = c.toDataURL('image/jpeg', 0.85);
    stopAllVisualCameras();
    const res = await compressAndAnalyzeImageFile(rawUrl);
    VisualState.scanPreviewDataUrl = res.dataUrl;
    VisualState.scanQrDetectedCode = res.qrCodeDetected || '';
    VisualState.scanResults = runVisualMatch(res.sig, res.qrCodeDetected);
    VisualState.scanStatusText = res.qrCodeDetected
      ? `Phát hiện mã QR: ${padCode9(res.qrCodeDetected)}`
      : `Đã đối chiếu với ${Object.keys(VisualState.catalog.items || {}).length} mã mẫu`;
    if (VisualState.scanResults.length > 0) {
      VisualState.selectedCode = VisualState.scanResults[0].normCode;
      VisualState.inspectQuery = VisualState.scanResults[0].code9;
    }
    rerender();
  };

  window.handleMatVisualScanFile = async function (inputEl) {
    const file = inputEl && inputEl.files && inputEl.files[0];
    if (!file) return;
    try {
      const res = await compressAndAnalyzeImageFile(file);
      VisualState.scanPreviewDataUrl = res.dataUrl;
      VisualState.scanQrDetectedCode = res.qrCodeDetected || '';
      VisualState.scanResults = runVisualMatch(res.sig, res.qrCodeDetected);
      VisualState.scanStatusText = res.qrCodeDetected
        ? `Phát hiện mã QR: ${padCode9(res.qrCodeDetected)}`
        : `Đã đối chiếu với ${Object.keys(VisualState.catalog.items || {}).length} mã mẫu`;
      if (VisualState.scanResults.length > 0) {
        VisualState.selectedCode = VisualState.scanResults[0].normCode;
        VisualState.inspectQuery = VisualState.scanResults[0].code9;
      }
    } catch (e) {
      if (window.showToast) window.showToast('error', 'Không đọc được file ảnh để nhận dạng.');
    }
    try { inputEl.value = ''; } catch (e) {}
    rerender();
  };

  window.clearMatVisualScanResult = function () {
    VisualState.scanPreviewDataUrl = '';
    VisualState.scanQrDetectedCode = '';
    VisualState.scanResults = [];
    VisualState.scanStatusText = '';
    rerender();
  };

  window.deleteMatVisualPhoto = async function (normCode, photoId) {
    if (!isAdminUser()) return;
    const norm = normalize1C(normCode);
    const it = (VisualState.catalog.items || {})[norm];
    if (!it) return;
    it.photos = (it.photos || []).filter(p => p.id !== photoId);
    await persistCatalogAction({ action: 'delete_photo', normCode: norm, photoId });
    if (window.showToast) window.showToast('info', 'Đã xóa ảnh khỏi tệp lịch sử.');
    rerender();
  };

  window.deleteMatVisualItem = async function (normCode) {
    if (!isAdminUser()) return;
    const norm = normalize1C(normCode);
    if (!VisualState.catalog.items[norm]) return;
    delete VisualState.catalog.items[norm];
    if (VisualState.selectedCode === norm) VisualState.selectedCode = '';
    await persistCatalogAction({ action: 'delete_item', normCode: norm });
    if (window.showToast) window.showToast('info', `Đã xóa mã ${padCode9(norm)} khỏi tệp lịch sử ảnh.`);
    rerender();
  };

  window.handleMatVisualLibSearch = function (val) {
    VisualState.libQuery = val || '';
    rerender();
    const inp = document.getElementById('matVisualLibSearchInput');
    if (inp) {
      inp.focus();
      try { inp.setSelectionRange(inp.value.length, inp.value.length); } catch (e) {}
    }
  };

  window.exportMatVisualCatalogJson = function () {
    const blob = new Blob([JSON.stringify(VisualState.catalog, null, 2)], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `material_photo_catalog_${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  window.openMatVisualLightboxUrl = function (photoId, normCode) {
    const it = (VisualState.catalog.items || {})[normalize1C(normCode)];
    if (!it) return;
    const p = (it.photos || []).find(x => x.id === photoId);
    if (!p) return;
    VisualState.lightboxUrl = p.dataUrl;
    VisualState.lightboxCaption = `${it.code9 || padCode9(normCode)} — ${it.nomenclature || ''} (${p.label || 'Ảnh thực tế'})`;
    rerender();
  };

  window.openMatVisualRawLightbox = function (reqId, photoId) {
    const req = (VisualState.requests || []).find(r => r && r.id === reqId);
    if (!req) return;
    const p = (req.photos || []).find(x => x.id === photoId);
    if (!p) return;
    VisualState.lightboxUrl = p.dataUrl;
    VisualState.lightboxCaption = `[Chờ duyệt] ${req.code9 || padCode9(req.normCode)} — ${req.nomenclature || ''}`;
    rerender();
  };

  window.closeMatVisualLightbox = function () {
    VisualState.lightboxUrl = '';
    VisualState.lightboxCaption = '';
    rerender();
  };

  window.jumpFromVisualToBom = function (normSpec) {
    if (typeof window.setMatSubFunc === 'function') window.setMatSubFunc('bom_lookup');
    if (typeof window.selectMatBomBySpec === 'function') window.selectMatBomBySpec(normSpec);
  };
})();
