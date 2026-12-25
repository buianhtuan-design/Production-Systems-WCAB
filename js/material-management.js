/* ==========================================================================
 * QUẢN LÝ NGUYÊN VẬT LIỆU (MATERIAL MANAGEMENT)
 * Chức năng 1: Tra cứu Nguyên Vật Liệu qua Scan QR / Barcode hoặc nhập tay
 * - Đọc Mã 1C Code & Tên nguyên liệu (Nomenclature) từ Tồn Kho 1C (INVENTORY_1C_MASTER_DATA)
 * - Tra cứu ngược từ BOM-Plan (BOM_MASTER_DATA) & Kiểm Soát Tồn Kho 1C để xác định:
 *   Nguyên vật liệu dùng cho Model nào, Công đoạn nào, Định mức & Tồn kho các kho.
 * ========================================================================== */

(function () {
  'use strict';

  const RECENT_SCANS_KEY = 'AJAX_MAT_RECENT_SCANS_V1';
  const SUBFUNC_STORAGE_KEY = 'AJAX_MAT_ACTIVE_SUBFUNC_V1';

  const VALID_SUBFUNCS = ['lookup', 'plan_eval', 'bom_lookup', 'visual_catalog', 'warehouse_stock', 'internal_order', 'partial_boxes', 'wip_control'];

  function getSavedSubFunc() {
    try {
      const saved = localStorage.getItem(SUBFUNC_STORAGE_KEY);
      if (VALID_SUBFUNCS.includes(saved)) return saved;
    } catch (e) {}
    return 'lookup';
  }

  const MaterialMgmtState = {
    activeSubFunc: getSavedSubFunc(), // 'lookup' = 1. Tra cứu NVL | 'plan_eval' = 2. Đánh Giá KH SX (giữ nguyên khi F5)
    query: '',
    rawScannedText: '',
    selectedCode: '', // normalized unpadded code e.g. '3659'
    stageFilter: 'ALL',
    modelSearch: '',
    onlyActivePlanModels: false,
    showWarehousesExpanded: true,
    showChildBom: false,
    // Batch multi-code QR scan state
    batchMode: false,
    batchCodes: [], // array of normCode strings in scan order
    batchLastBanner: '',
    _batchCooldownMap: {},
    showMultiInputBox: false,
    multiInputText: '',
    multiNotFoundCodes: [],
    // Camera scanner state
    isCameraScanning: false,
    // Hardware Barcode / 2D QR Reader state (USB / Bluetooth HID)
    isBarcodeReaderActive: false,
    barcodeReaderCount: 0,
    barcodeReaderLastCode: '',
    barcodeReaderLastBanner: '',
    barcodeReaderLastTime: '',
    mediaStream: null,
    cameraZoom: 1,
    cameraDeviceId: '',
    availableCameras: [],
    scanLoopTimer: null,
    scanAudioCtx: null,
    // Indexes built lazily
    _indexBuilt: false,
    _materialMap: null, // normCode -> { code9, normCode, nomenclature, isSfg, inv1c, usages: [], parentBom: null }
    _searchList: [],    // array of { code9, normCode, nomenclature, usageCount, stageCount, isSfg, totalStock }
    _activePlanSpecSet: null, // normSpec -> { workcells: Set, stages: Set, groupModel: string }
    recentScans: []
  };

  window.MaterialMgmtState = MaterialMgmtState;

  try {
    const saved = JSON.parse(localStorage.getItem(RECENT_SCANS_KEY) || '[]');
    if (Array.isArray(saved)) MaterialMgmtState.recentScans = saved.slice(0, 12);
  } catch (e) {}

  function saveRecentScan(code9, nomenclature) {
    if (!code9) return;
    const list = MaterialMgmtState.recentScans.filter(x => x && x.code9 !== code9);
    list.unshift({
      code9,
      nomenclature: nomenclature || '',
      time: new Date().toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit', second: '2-digit' })
    });
    MaterialMgmtState.recentScans = list.slice(0, 12);
    try {
      localStorage.setItem(RECENT_SCANS_KEY, JSON.stringify(MaterialMgmtState.recentScans));
    } catch (e) {}
  }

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

  function normalizeStageLabel(rawStage) {
    const s = String(rawStage || '').trim();
    if (!s) return 'KHÁC';
    const up = s.toUpperCase();
    if (up === 'ASSEMBLY') return 'ASSEMBLY';
    if (up === 'HARD TEST' || up === 'HARDTEST') return 'HARD TEST';
    if (up === 'SMD') return 'SMD';
    if (up === 'DIP') return 'DIP';
    if (up === 'OPTICS ASM' || up === 'OPTICS') return 'OPTICS ASM';
    if (up === 'FOCUS') return 'FOCUS';
    if (up === 'LONG TEST' || up === 'LONGTEST') return 'LONG TEST';
    if (up === 'PKG') return 'PKG';
    if (up === 'COM PKG' || up === 'COMP PKG') return 'Com PKG';
    return s;
  }

  function getStageBadgeStyle(stage) {
    const up = String(stage || '').toUpperCase();
    if (up === 'ASSEMBLY') return 'background: rgba(59, 130, 246, 0.18); color: #60a5fa; border: 1px solid rgba(59, 130, 246, 0.4);';
    if (up === 'HARD TEST') return 'background: rgba(168, 85, 247, 0.18); color: #c084fc; border: 1px solid rgba(168, 85, 247, 0.4);';
    if (up === 'SMD') return 'background: rgba(245, 158, 11, 0.18); color: #fbbf24; border: 1px solid rgba(245, 158, 11, 0.4);';
    if (up === 'DIP' || up.startsWith('DIP')) return 'background: rgba(249, 115, 22, 0.18); color: #fb923c; border: 1px solid rgba(249, 115, 22, 0.4);';
    if (up === 'PKG' || up === 'COM PKG') return 'background: rgba(16, 185, 129, 0.18); color: #34d399; border: 1px solid rgba(16, 185, 129, 0.4);';
    if (up === 'OPTICS ASM' || up === 'FOCUS') return 'background: rgba(6, 182, 212, 0.18); color: #22d3ee; border: 1px solid rgba(6, 182, 212, 0.4);';
    return 'background: rgba(148, 163, 184, 0.18); color: #cbd5e1; border: 1px solid rgba(148, 163, 184, 0.35);';
  }

  // Kiểm tra tên kho 1C có thuộc công đoạn mục tiêu hay không (ưu tiên hiển thị nổi bật lên đầu)
  function isWarehouseMatchingStages(whName, targetStages) {
    const w = String(whName || '').trim();
    if (!w || !Array.isArray(targetStages) || targetStages.length === 0) return false;
    // Loại trừ các kho lỗi / phế phẩm / kiểm kê thiếu / chuyển kho
    if (/defect|disposal|shortage|surplus|rtv|lost|blocking|clarification|transit|samples/i.test(w)) {
      return false;
    }
    for (let i = 0; i < targetStages.length; i++) {
      const up = String(targetStages[i] || '').toUpperCase();
      if (up === 'ASSEMBLY' && /assembly/i.test(w)) return true;
      if (up === 'HARD TEST' && /hard\s*test/i.test(w)) return true;
      if (up === 'LONG TEST' && /long\s*test/i.test(w)) return true;
      if (up === 'SMD' && /\bsmt\b|\bsmd\b/i.test(w)) return true;
      if ((up === 'DIP' || up.startsWith('DIP')) && /\btht\b|\bdip\b/i.test(w)) return true;
      if ((up === 'PKG' || up === 'COM PKG') && /\bpkg\b|pack/i.test(w)) return true;
      if ((up === 'OPTICS ASM' || up === 'FOCUS') && /optics|focus|assembly|hard\s*test/i.test(w)) return true;
    }
    return false;
  }

  function getStageWarehouseBreakdown(entry, stageFilter = 'ALL') {
    const inv = entry && entry.inv1c;
    const totalStock = inv ? (Number(inv.total) || 0) : 0;
    const rawWhs = inv && inv.warehouses
      ? Object.entries(inv.warehouses)
          .map(([name, qty]) => ({ name, qty: Number(qty) || 0 }))
          .filter(w => w.qty !== 0)
      : [];

    // Xác định danh sách công đoạn liên quan tới NVL này
    let targetStages = [];
    if (stageFilter && stageFilter !== 'ALL') {
      targetStages = [stageFilter];
    } else if (entry && Array.isArray(entry.usages) && entry.usages.length > 0) {
      const stgCounts = {};
      entry.usages.forEach(u => {
        stgCounts[u.stage] = (stgCounts[u.stage] || 0) + 1;
      });
      targetStages = Object.entries(stgCounts).sort((a, b) => b[1] - a[1]).map(x => x[0]);
    } else if (entry && entry.parentBom && entry.parentBom.stage) {
      targetStages = [entry.parentBom.stage];
    }

    const stageWhs = [];
    const otherWhs = [];
    rawWhs.forEach(w => {
      if (isWarehouseMatchingStages(w.name, targetStages)) {
        stageWhs.push({ ...w, isStageWh: true });
      } else {
        otherWhs.push({ ...w, isStageWh: false });
      }
    });

    stageWhs.sort((a, b) => b.qty - a.qty);
    otherWhs.sort((a, b) => b.qty - a.qty);

    const stageStockTotal = stageWhs.reduce((acc, w) => acc + (w.qty > 0 ? w.qty : 0), 0);
    return {
      targetStages,
      stageWhs,
      otherWhs,
      orderedWhs: [...stageWhs, ...otherWhs],
      stageStockTotal,
      totalStock
    };
  }

  // Xây dựng chỉ mục tra cứu ngược từ INVENTORY_1C_MASTER_DATA + BOM_MASTER_DATA + Data_Mass
  function ensureMaterialIndex(forceRebuild = false) {
    if (MaterialMgmtState._indexBuilt && !forceRebuild && MaterialMgmtState._materialMap) {
      return MaterialMgmtState._materialMap;
    }

    const matMap = new Map();
    const activePlanMap = new Map();

    // 1. Thu thập các Model đang có trong Kế hoạch tổng thể (Data_Mass / WIP Control)
    const dmList = [];
    if (window.AppData && Array.isArray(window.AppData.dataMass)) {
      dmList.push(...window.AppData.dataMass);
    } else if (Array.isArray(window.DATA_MASS_RAW)) {
      dmList.push(...window.DATA_MASS_RAW);
    }
    if (window.WipStore && Array.isArray(window.WipStore.items)) {
      dmList.push(...window.WipStore.items);
    }
    dmList.forEach(item => {
      if (!item) return;
      const specRaw = item.specCode || item.rawSpecCode || item.specificationCode || item.code1C || '';
      const normSpec = normalize1CCode(specRaw);
      const nameKey = String(item.productName1C || item.model1C || item.model || '').trim().toLowerCase();
      const wc = String(item.workcell || item.wc || '').trim().toUpperCase();
      const stg = normalizeStageLabel(item.stage || item.process || '');
      const grp = String(item.groupModel || item.group || '').trim();

      const register = (key) => {
        if (!key) return;
        if (!activePlanMap.has(key)) {
          activePlanMap.set(key, { workcells: new Set(), stages: new Set(), groupModel: grp });
        }
        const entry = activePlanMap.get(key);
        if (wc) entry.workcells.add(wc);
        if (stg) entry.stages.add(stg);
        if (grp && !entry.groupModel) entry.groupModel = grp;
      };
      if (normSpec) register(`SPEC:${normSpec}`);
      if (nameKey) register(`NAME:${nameKey}`);
    });

    function getOrCreateEntry(rawCode, fallbackNomen) {
      const norm = normalize1CCode(rawCode);
      if (!norm) return null;
      let entry = matMap.get(norm);
      if (!entry) {
        const code9 = pad1CCode9(norm);
        entry = {
          normCode: norm,
          code9,
          nomenclature: String(fallbackNomen || '').trim(),
          isSfg: false,
          inv1c: null,
          usages: [],
          _usageSeen: new Set(),
          parentBom: null
        };
        matMap.set(norm, entry);
      } else if (!entry.nomenclature && fallbackNomen) {
        entry.nomenclature = String(fallbackNomen).trim();
      }
      return entry;
    }

    // 2. Nạp dữ liệu từ Tồn Kho 1C (window.INVENTORY_1C_MASTER_DATA)
    const invMaster = window.INVENTORY_1C_MASTER_DATA || {};
    Object.keys(invMaster).forEach(k => {
      const rec = invMaster[k];
      if (!rec || typeof rec !== 'object') return;
      const rawCode = rec.code || k;
      const entry = getOrCreateEntry(rawCode, rec.nomen || rec.nomenclature || '');
      if (!entry) return;
      if (rec.nomen && !entry.nomenclature) entry.nomenclature = String(rec.nomen).trim();
      if (!entry.inv1c || (Number(rec.total) || 0) >= (Number(entry.inv1c.total) || 0)) {
        entry.inv1c = rec;
      }
    });

    // 3. Nạp dữ liệu từ Sheet BOM-Plan (window.BOM_MASTER_DATA)
    const bomMaster = window.BOM_MASTER_DATA || {};
    const seenBomParents = new Set();
    Object.keys(bomMaster).forEach(k => {
      const bom = bomMaster[k];
      if (!bom || typeof bom !== 'object') return;
      const parentSpecRaw = bom.specCode || bom.productCode || k;
      const parentSpecNorm = normalize1CCode(parentSpecRaw);
      const parentSpec9 = pad1CCode9(parentSpecNorm);
      const parentName = String(bom.productName || '').trim();
      const parentStage = normalizeStageLabel(bom.stage || bom.process || '');

      const parentDedupeKey = `${parentSpecNorm}|${parentName.toLowerCase()}|${parentStage}`;
      if (seenBomParents.has(parentDedupeKey)) return;
      seenBomParents.add(parentDedupeKey);

      // Ghi nhận thông tin Parent BOM nếu người dùng quét chính mã SFG / Model này
      if (parentSpecNorm) {
        const parentEntry = getOrCreateEntry(parentSpecNorm, parentName);
        if (parentEntry && (!parentEntry.parentBom || (bom.materials || []).length > (parentEntry.parentBom.materials || []).length)) {
          parentEntry.parentBom = {
            specCode: parentSpecNorm,
            code9: parentSpec9,
            productName: parentName,
            stage: parentStage,
            materials: Array.isArray(bom.materials) ? bom.materials : []
          };
        }
      }

      const planInfo = activePlanMap.get(`SPEC:${parentSpecNorm}`) || activePlanMap.get(`NAME:${parentName.toLowerCase()}`) || null;

      // Duyệt toàn bộ linh kiện/NVL trong BOM của Model này
      const mats = Array.isArray(bom.materials) ? bom.materials : [];
      mats.forEach(m => {
        if (!m) return;
        const matCodeRaw = m.materialCode || m.code || '';
        const matNomen = String(m.nomenclature || m.spec || '').trim();
        const matEntry = getOrCreateEntry(matCodeRaw, matNomen);
        if (!matEntry) return;
        if (matNomen && !matEntry.nomenclature) matEntry.nomenclature = matNomen;

        const matStage = normalizeStageLabel(m.stage || m.process || parentStage);
        const usageKey = `${parentSpecNorm}|${parentName.toLowerCase()}|${matStage}`;
        if (matEntry._usageSeen.has(usageKey)) return;
        matEntry._usageSeen.add(usageKey);

        const isSfgMat = String(m.category || '').toUpperCase() === 'SFG' || matNomen.toLowerCase().startsWith('ajax');
        if (isSfgMat) matEntry.isSfg = true;

        matEntry.usages.push({
          modelSpecCode: parentSpecNorm,
          modelCode9: parentSpec9,
          modelName: parentName || `Model ${parentSpecNorm}`,
          stage: matStage,
          quantity: Number(m.quantity) || 1,
          category: isSfgMat ? 'SFG' : (m.category || 'Material'),
          inActivePlan: Boolean(planInfo),
          workcells: planInfo ? Array.from(planInfo.workcells) : [],
          groupModel: planInfo ? planInfo.groupModel : ''
        });
      });
    });

    // Hoàn tất cờ isSfg (theo đúng quy tắc KIỂM SOÁT TỒN KHO 1C: Nomenclature bắt đầu bằng "Ajax") & sắp xếp
    const searchList = [];
    matMap.forEach(entry => {
      if (entry.nomenclature && entry.nomenclature.toLowerCase().startsWith('ajax')) {
        entry.isSfg = true;
      }
      entry.usages.sort((a, b) => {
        if (a.inActivePlan !== b.inActivePlan) return a.inActivePlan ? -1 : 1;
        const stgCmp = a.stage.localeCompare(b.stage);
        if (stgCmp !== 0) return stgCmp;
        return a.modelName.localeCompare(b.modelName);
      });
      delete entry._usageSeen;

      const stageSet = new Set(entry.usages.map(u => u.stage));
      searchList.push({
        normCode: entry.normCode,
        code9: entry.code9,
        nomenclature: entry.nomenclature,
        nomenLower: entry.nomenclature.toLowerCase(),
        usageCount: entry.usages.length,
        stageCount: stageSet.size,
        isSfg: entry.isSfg,
        totalStock: entry.inv1c ? (Number(entry.inv1c.total) || 0) : 0
      });
    });

    searchList.sort((a, b) => {
      if (b.usageCount !== a.usageCount) return b.usageCount - a.usageCount;
      return b.totalStock - a.totalStock;
    });

    MaterialMgmtState._materialMap = matMap;
    MaterialMgmtState._searchList = searchList;
    MaterialMgmtState._activePlanSpecSet = activePlanMap;
    MaterialMgmtState._indexBuilt = true;
    return matMap;
  }

  // Trích xuất mã 1C nguyên vật liệu thông minh từ chuỗi QR / Barcode bất kỳ
  function extractMaterialFromScan(rawInput) {
    const matMap = ensureMaterialIndex();
    const raw = String(rawInput == null ? '' : rawInput).trim();
    if (!raw) return null;

    // 1. Thử khớp trực tiếp toàn bộ chuỗi (có hoặc không có số 0 đầu)
    const directNorm = normalize1CCode(raw);
    if (matMap.has(directNorm)) return matMap.get(directNorm);

    // 2. Thử tách theo các ký tự phân cách phổ biến trên tem QR NVL (; | , \n \t space : =)
    const tokens = raw.split(/[\s;|,\t\r\n:=/?&#]+/).filter(Boolean);
    for (let i = 0; i < tokens.length; i++) {
      const tokNorm = normalize1CCode(tokens[i]);
      if (tokNorm && matMap.has(tokNorm)) {
        return matMap.get(tokNorm);
      }
    }

    // 3. Thử tìm các chuỗi số 4-10 chữ số nằm trong mã QR (VD: "1C000003659-LOT01" -> "000003659")
    const numMatches = raw.match(/\d{4,10}/g) || [];
    for (let i = 0; i < numMatches.length; i++) {
      const numNorm = normalize1CCode(numMatches[i]);
      if (numNorm && matMap.has(numNorm)) {
        return matMap.get(numNorm);
      }
    }

    // 4. Thử khớp chính xác theo Tên nguyên liệu (Nomenclature)
    const rawLower = raw.toLowerCase();
    for (let i = 0; i < MaterialMgmtState._searchList.length; i++) {
      const item = MaterialMgmtState._searchList[i];
      if (item.nomenLower === rawLower) {
        return matMap.get(item.normCode);
      }
    }

    return null;
  }

  function searchMaterialSuggestions(queryText, limit = 15) {
    ensureMaterialIndex();
    const q = String(queryText || '').trim().toLowerCase();
    if (!q) return [];
    const qNorm = normalize1CCode(q);
    const exactHits = [];
    const prefixHits = [];
    const partialHits = [];

    const list = MaterialMgmtState._searchList;
    for (let i = 0; i < list.length; i++) {
      const it = list[i];
      if (it.normCode === qNorm || it.code9.toLowerCase() === q) {
        exactHits.push(it);
      } else if (it.code9.toLowerCase().startsWith(q) || it.normCode.startsWith(qNorm)) {
        prefixHits.push(it);
      } else if (it.code9.includes(q) || it.nomenLower.includes(q)) {
        partialHits.push(it);
      }
      if (exactHits.length + prefixHits.length + partialHits.length >= limit * 4) break;
    }

    return [...exactHits, ...prefixHits, ...partialHits].slice(0, limit);
  }

  // ========================================================================
  // CAMERA QR / BARCODE SCANNER (Hỗ trợ iOS Safari, Android Chrome & Desktop)
  // ========================================================================
  function playMatBeep() {
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      if (!MaterialMgmtState.scanAudioCtx) {
        MaterialMgmtState.scanAudioCtx = new AudioCtx();
      }
      const ctx = MaterialMgmtState.scanAudioCtx;
      if (ctx.state === 'suspended') ctx.resume().catch(() => {});
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(1180, ctx.currentTime);
      gain.gain.setValueAtTime(0.18, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.14);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.15);
    } catch (e) {}
    try {
      if (navigator.vibrate) navigator.vibrate(70);
    } catch (e) {}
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

  function decodeCanvasCode(canvas, ctx, zxingReader, allowZXing = true) {
    if (!canvas || !ctx || canvas.width < 10 || canvas.height < 10) return '';
    if (typeof window.jsQR === 'function') {
      try {
        const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
        const qrRes = window.jsQR(imgData.data, canvas.width, canvas.height, { inversionAttempts: 'attemptBoth' });
        if (qrRes && qrRes.data) return String(qrRes.data).trim();
      } catch (e) {}
    }
    if (allowZXing && zxingReader && window.ZXing && window.ZXing.HTMLCanvasElementLuminanceSource && window.ZXing.BinaryBitmap && window.ZXing.HybridBinarizer) {
      try {
        const src = new window.ZXing.HTMLCanvasElementLuminanceSource(canvas);
        const bmp = new window.ZXing.BinaryBitmap(new window.ZXing.HybridBinarizer(src));
        const res = zxingReader.decode(bmp);
        if (res && typeof res.getText === 'function' && res.getText()) {
          return String(res.getText()).trim();
        }
      } catch (e) {}
      if (typeof window.ZXing.InvertedLuminanceSource === 'function') {
        try {
          const src = new window.ZXing.HTMLCanvasElementLuminanceSource(canvas);
          const inv = new window.ZXing.InvertedLuminanceSource(src);
          const bmp = new window.ZXing.BinaryBitmap(new window.ZXing.HybridBinarizer(inv));
          const res = zxingReader.decode(bmp);
          if (res && typeof res.getText === 'function' && res.getText()) {
            return String(res.getText()).trim();
          }
        } catch (e) {}
      }
    }
    return '';
  }

  function updateMatCameraStatus(text) {
    const el = document.getElementById('matCameraStatusText');
    if (el) el.textContent = text;
  }

  function stopMaterialCamera(skipRerender = false) {
    if (MaterialMgmtState.scanLoopTimer) {
      clearTimeout(MaterialMgmtState.scanLoopTimer);
      MaterialMgmtState.scanLoopTimer = null;
    }
    if (MaterialMgmtState.mediaStream) {
      try {
        MaterialMgmtState.mediaStream.getTracks().forEach(t => t.stop());
      } catch (e) {}
      MaterialMgmtState.mediaStream = null;
    }
    const video = document.getElementById('matQrVideo');
    if (video) {
      try {
        video.pause();
        video.srcObject = null;
      } catch (e) {}
    }
    MaterialMgmtState.isCameraScanning = false;
    if (!skipRerender) {
      renderMaterialManagementView();
    }
  }

  async function applyMatCameraZoom(zoomLevel) {
    MaterialMgmtState.cameraZoom = zoomLevel;
    const video = document.getElementById('matQrVideo');
    if (MaterialMgmtState.mediaStream) {
      const track = MaterialMgmtState.mediaStream.getVideoTracks()[0];
      if (track && typeof track.getCapabilities === 'function') {
        try {
          const caps = track.getCapabilities();
          if (caps && caps.zoom) {
            const clamped = Math.min(Math.max(zoomLevel, caps.zoom.min || 1), caps.zoom.max || 1);
            await track.applyConstraints({ advanced: [{ zoom: clamped }] });
          }
        } catch (e) {}
      }
    }
    if (video) {
      video.style.transform = zoomLevel > 1 ? `scale(${zoomLevel})` : 'none';
    }
    document.querySelectorAll('.mat-zoom-btn').forEach(btn => {
      const z = Number(btn.getAttribute('data-zoom') || 1);
      btn.style.background = z === zoomLevel ? '#0284c7' : 'rgba(15,23,42,0.75)';
      btn.style.color = z === zoomLevel ? '#fff' : '#cbd5e1';
      btn.style.borderColor = z === zoomLevel ? '#38bdf8' : 'rgba(148,163,184,0.35)';
    });
  }

  function startMatScanningLoop(video) {
    let detector = null;
    if (window.BarcodeDetector) {
      try {
        detector = new window.BarcodeDetector({ formats: ['qr_code', 'data_matrix', 'code_128', 'code_39', 'ean_13'] });
      } catch (e) {
        try {
          detector = new window.BarcodeDetector({ formats: ['qr_code'] });
        } catch (e2) {}
      }
    }
    const zxingReader = buildZXingReader();
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    let tick = 0;

    const engines = [
      detector ? 'BarcodeDetector' : '',
      typeof window.jsQR === 'function' ? 'jsQR' : '',
      zxingReader ? 'ZXing' : ''
    ].filter(Boolean).join(' + ');
    updateMatCameraStatus(`📷 Đang quét mã QR / Barcode (${engines || 'Canvas'})... Đưa mã vào khung xanh`);

    const step = async () => {
      if (!MaterialMgmtState.isCameraScanning || !video) return;
      tick++;
      try {
        if (video.readyState >= 2 && video.videoWidth > 0 && video.videoHeight > 0) {
          let foundCode = '';
          // Engine 1: Native BarcodeDetector
          if (detector) {
            try {
              const barcodes = await detector.detect(video);
              if (barcodes && barcodes.length > 0 && barcodes[0].rawValue) {
                foundCode = String(barcodes[0].rawValue).trim();
              }
            } catch (e) {}
          }
          // Engine 2 & 3: jsQR + ZXing trên vùng trung tâm & toàn khung
          if (!foundCode) {
            const vw = video.videoWidth;
            const vh = video.videoHeight;
            const targetW = Math.min(640, vw);
            const targetH = Math.round((vh / vw) * targetW);
            canvas.width = targetW;
            canvas.height = targetH;
            ctx.drawImage(video, 0, 0, targetW, targetH);
            foundCode = decodeCanvasCode(canvas, ctx, zxingReader, tick % 2 === 0);

            // Crop zoom vùng trung tâm nếu chưa thấy (hỗ trợ QR nhỏ trên tem linh kiện)
            if (!foundCode && tick % 2 === 1) {
              const cropSize = Math.round(Math.min(vw, vh) * 0.65);
              const sx = Math.round((vw - cropSize) / 2);
              const sy = Math.round((vh - cropSize) / 2);
              canvas.width = 480;
              canvas.height = 480;
              ctx.drawImage(video, sx, sy, cropSize, cropSize, 0, 0, 480, 480);
              foundCode = decodeCanvasCode(canvas, ctx, zxingReader, true);
            }
          }

          if (foundCode) {
            if (MaterialMgmtState.batchMode) {
              const nowMs = Date.now();
              const cooldownKey = String(foundCode).trim().toLowerCase();
              const lastHit = MaterialMgmtState._batchCooldownMap[cooldownKey] || 0;
              if (nowMs - lastHit >= 2000) {
                MaterialMgmtState._batchCooldownMap[cooldownKey] = nowMs;
                playMatBeep();
                const added = addScannedToBatch(foundCode, true);
                const bannerEl = document.getElementById('matCameraBatchBanner');
                if (bannerEl) {
                  bannerEl.textContent = added
                    ? `✅ Đã thêm ${added.code9} — ${added.nomenclature} (Tổng ${MaterialMgmtState.batchCodes.length} mã)`
                    : `⚠️ Không tìm thấy mã 1C cho QR: ${foundCode}`;
                  bannerEl.style.display = 'block';
                }
                updateBatchLiveSummaryStrip();
              }
            } else {
              playMatBeep();
              stopMaterialCamera(true);
              handleMaterialCodeScanned(foundCode);
              return;
            }
          }
        }
      } catch (e) {}

      if (MaterialMgmtState.isCameraScanning) {
        MaterialMgmtState.scanLoopTimer = setTimeout(step, 180);
      }
    };

    MaterialMgmtState.scanLoopTimer = setTimeout(step, 250);
  }

  async function startMaterialCamera() {
    if (MaterialMgmtState.isCameraScanning) {
      stopMaterialCamera(false);
      return;
    }

    if (!navigator.mediaDevices || typeof navigator.mediaDevices.getUserMedia !== 'function') {
      if (window.showToast) {
        window.showToast('warning', '⚠️ Trình duyệt không hỗ trợ Camera trực tiếp (hoặc đang chạy HTTP). Hãy dùng nút "Chụp / Chọn Ảnh QR"!');
      } else {
        alert('⚠️ Trình duyệt không hỗ trợ Camera trực tiếp (hoặc đang chạy HTTP). Hãy dùng nút "Chụp / Chọn Ảnh QR"!');
      }
      return;
    }

    MaterialMgmtState.isCameraScanning = true;
    renderMaterialManagementView();

    await new Promise(r => setTimeout(r, 60));
    const camBox = document.getElementById('matQrCameraLiveBox');
    if (camBox) {
      try { camBox.scrollIntoView({ behavior: 'smooth', block: 'center' }); } catch (e) {}
    }
    const video = document.getElementById('matQrVideo');
    if (!video) {
      MaterialMgmtState.isCameraScanning = false;
      return;
    }

    try {
      const constraints = {
        audio: false,
        video: MaterialMgmtState.cameraDeviceId
          ? { deviceId: { exact: MaterialMgmtState.cameraDeviceId }, width: { ideal: 1280 }, height: { ideal: 720 } }
          : { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } }
      };
      const stream = await navigator.mediaDevices.getUserMedia(constraints);
      MaterialMgmtState.mediaStream = stream;
      video.srcObject = stream;
      video.setAttribute('playsinline', 'true');
      video.muted = true;
      await video.play();
      if (camBox) {
        try { camBox.scrollIntoView({ behavior: 'smooth', block: 'center' }); } catch (e) {}
      }

      try {
        const devices = await navigator.mediaDevices.enumerateDevices();
        MaterialMgmtState.availableCameras = devices.filter(d => d.kind === 'videoinput');
      } catch (e) {}

      if (MaterialMgmtState.cameraZoom > 1) {
        applyMatCameraZoom(MaterialMgmtState.cameraZoom);
      }
      startMatScanningLoop(video);
    } catch (err) {
      console.warn('[MaterialMgmt] Camera error:', err);
      stopMaterialCamera(false);
      const msg = '⚠️ Không mở được Camera (' + (err && err.message ? err.message : 'bị từ chối quyền hoặc chưa dùng HTTPS') + '). Hãy dùng nút "🖼️ Chụp / Chọn Ảnh QR"!';
      if (window.showToast) window.showToast('error', msg);
      else alert(msg);
    }
  }

  async function switchMaterialCamera() {
    if (!MaterialMgmtState.availableCameras || MaterialMgmtState.availableCameras.length < 2) return;
    const idx = MaterialMgmtState.availableCameras.findIndex(c => c.deviceId === MaterialMgmtState.cameraDeviceId);
    const next = MaterialMgmtState.availableCameras[(idx + 1) % MaterialMgmtState.availableCameras.length];
    MaterialMgmtState.cameraDeviceId = next ? next.deviceId : '';
    stopMaterialCamera(true);
    await startMaterialCamera();
  }

  async function decodeImageMultiPass(img) {
    const iw = img.naturalWidth || img.width || 0;
    const ih = img.naturalHeight || img.height || 0;
    if (iw < 10 || ih < 10) return '';

    let detector = null;
    if (window.BarcodeDetector) {
      try {
        detector = new window.BarcodeDetector({ formats: ['qr_code', 'data_matrix', 'code_128', 'code_39', 'ean_13'] });
      } catch (e) {
        try {
          detector = new window.BarcodeDetector({ formats: ['qr_code'] });
        } catch (e2) {}
      }
    }
    const zxingReader = buildZXingReader();
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d', { willReadFrequently: true });

    async function tryCurrentCanvas() {
      if (detector) {
        try {
          const res = await detector.detect(canvas);
          if (res && res.length > 0 && res[0].rawValue) return String(res[0].rawValue).trim();
        } catch (e) {}
      }
      return decodeCanvasCode(canvas, ctx, zxingReader, true);
    }

    // Pass 1 & 2: Full image at 1600px and 900px (900px often cleans noisy smartphone gallery photos)
    const sizes = [1600, 900];
    for (let sIdx = 0; sIdx < sizes.length; sIdx++) {
      const maxSide = sizes[sIdx];
      let w = iw;
      let h = ih;
      if (Math.max(w, h) > maxSide) {
        const ratio = maxSide / Math.max(w, h);
        w = Math.round(w * ratio);
        h = Math.round(h * ratio);
      }
      canvas.width = w;
      canvas.height = h;
      ctx.clearRect(0, 0, w, h);
      ctx.drawImage(img, 0, 0, w, h);
      const hit = await tryCurrentCanvas();
      if (hit) return hit;
    }

    // Pass 3: Center 65% crop (handles small QR printed on large material reel/box photos)
    const cropW = Math.round(iw * 0.65);
    const cropH = Math.round(ih * 0.65);
    const sx = Math.round((iw - cropW) / 2);
    const sy = Math.round((ih - cropH) / 2);
    const cMax = 900;
    const cRatio = Math.min(1, cMax / Math.max(cropW, cropH));
    canvas.width = Math.max(10, Math.round(cropW * cRatio));
    canvas.height = Math.max(10, Math.round(cropH * cRatio));
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, sx, sy, cropW, cropH, 0, 0, canvas.width, canvas.height);
    const hitCenter = await tryCurrentCanvas();
    if (hitCenter) return hitCenter;

    // Pass 4: 90-degree rotated full image (for vertical Code128 / sideways smartphone screenshots)
    const rMax = 1100;
    const rRatio = Math.min(1, rMax / Math.max(iw, ih));
    const rw = Math.max(10, Math.round(iw * rRatio));
    const rh = Math.max(10, Math.round(ih * rRatio));
    canvas.width = rh;
    canvas.height = rw;
    ctx.save();
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.translate(canvas.width / 2, canvas.height / 2);
    ctx.rotate(Math.PI / 2);
    ctx.drawImage(img, -rw / 2, -rh / 2, rw, rh);
    ctx.restore();
    const hitRot = await tryCurrentCanvas();
    if (hitRot) return hitRot;

    return '';
  }

  async function decodeSinglePhotoFile(file) {
    let objectUrl = '';
    const loadImgFromUrl = (src) => new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = (err) => reject(err);
      img.src = src;
    });
    try {
      let img = null;
      if (typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
        try {
          objectUrl = URL.createObjectURL(file);
          img = await loadImgFromUrl(objectUrl);
        } catch (e) {
          img = null;
        }
      }
      if (!img) {
        const dataUrl = await new Promise((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(reader.result);
          reader.onerror = reject;
          reader.readAsDataURL(file);
        });
        img = await loadImgFromUrl(dataUrl);
      }
      return await decodeImageMultiPass(img);
    } finally {
      if (objectUrl && typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') {
        try { URL.revokeObjectURL(objectUrl); } catch (e) {}
      }
    }
  }

  async function handleMaterialPhotoUpload(inputEl) {
    const files = inputEl && inputEl.files ? Array.from(inputEl.files) : [];
    if (files.length === 0) return;

    const isMulti = files.length > 1 || MaterialMgmtState.batchMode;
    if (window.showToast) {
      window.showToast('info', files.length > 1 ? `⏳ Đang đọc mã QR từ ${files.length} ảnh...` : '⏳ Đang đọc mã QR / Barcode từ ảnh...');
    }

    try {
      if (isMulti) {
        if (!MaterialMgmtState.batchMode && files.length > 1) {
          MaterialMgmtState.batchMode = true;
        }
        let okCount = 0;
        for (let i = 0; i < files.length; i++) {
          try {
            const found = await decodeSinglePhotoFile(files[i]);
            if (found) {
              const entry = addScannedToBatch(found, true);
              if (entry) okCount++;
            }
          } catch (e) {}
        }
        if (okCount > 0) {
          playMatBeep();
          if (window.showToast) {
            window.showToast('success', `✅ Đã quét thành công ${okCount}/${files.length} ảnh vào danh sách tra cứu (${MaterialMgmtState.batchCodes.length} mã)!`);
          }
          renderMaterialManagementView();
        } else {
          const msg = '⚠️ Không đọc được mã QR/Barcode trong ảnh đã chọn. Vui lòng chọn ảnh rõ nét hơn hoặc nhập trực tiếp Mã 1C!';
          if (window.showToast) window.showToast('warning', msg);
          else alert(msg);
        }
      } else {
        const found = await decodeSinglePhotoFile(files[0]);
        if (found) {
          playMatBeep();
          handleMaterialCodeScanned(found);
        } else {
          const msg = '⚠️ Không đọc được mã QR/Barcode trong ảnh. Vui lòng chọn ảnh rõ nét hơn (không bị mờ/lóa) hoặc nhập trực tiếp Mã 1C!';
          if (window.showToast) window.showToast('warning', msg);
          else alert(msg);
        }
      }
    } catch (err) {
      console.warn('[MaterialMgmt] Photo upload decode error:', err);
      const msg = '⚠️ Không thể đọc định dạng ảnh này trên thiết bị. Vui lòng thử chụp ảnh trực tiếp hoặc chọn ảnh JPG/PNG!';
      if (window.showToast) window.showToast('error', msg);
      else alert(msg);
    } finally {
      try { inputEl.value = ''; } catch (e) {}
    }
  }

  // ========================================================================
  // XỬ LÝ TRA CỨU NGUYÊN VẬT LIỆU (ĐƠN LẺ & HÀNG LOẠT NHIỀU MÃ)
  // ========================================================================
  function addScannedToBatch(rawText, skipRender = false) {
    const match = extractMaterialFromScan(rawText);
    if (!match) return null;
    if (!MaterialMgmtState.batchCodes.includes(match.normCode)) {
      MaterialMgmtState.batchCodes.unshift(match.normCode);
    }
    MaterialMgmtState.selectedCode = match.normCode;
    MaterialMgmtState.rawScannedText = String(rawText || '').trim();
    MaterialMgmtState.batchLastBanner = `✅ Đã thêm ${match.code9} — ${match.nomenclature} (Tổng ${MaterialMgmtState.batchCodes.length} mã)`;
    saveRecentScan(match.code9, match.nomenclature);
    if (!skipRender) {
      renderMaterialManagementView();
    }
    return match;
  }

  function updateBatchLiveSummaryStrip() {
    const el = document.getElementById('matLiveBatchCount');
    if (el) el.textContent = String(MaterialMgmtState.batchCodes.length);
  }

  function handleMaterialCodeScanned(rawText) {
    const raw = String(rawText || '').trim();
    if (!raw) return;

    // Kiểm tra xem người dùng có dán / nhập nhiều mã cùng lúc (cách nhau bằng xuống dòng, dấu phẩy, chấm phẩy hoặc khoảng trắng)
    const parts = raw.split(/[\r\n,;\t]+/).map(x => x.trim()).filter(Boolean);
    const spaceParts = parts.length === 1 ? raw.split(/\s+/).map(x => x.trim()).filter(Boolean) : parts;
    const candidateTokens = parts.length > 1 ? parts : (spaceParts.length > 1 && spaceParts.every(t => /^\d{4,10}$/.test(t)) ? spaceParts : [raw]);

    if (candidateTokens.length > 1) {
      MaterialMgmtState.batchMode = true;
      let addedCount = 0;
      candidateTokens.forEach(tok => {
        if (addScannedToBatch(tok, true)) addedCount++;
      });
      MaterialMgmtState.query = '';
      if (window.showToast) {
        window.showToast(addedCount > 0 ? 'success' : 'warning',
          addedCount > 0
            ? `✅ Đã tra cứu hàng loạt ${addedCount} mã NVL (Tổng ${MaterialMgmtState.batchCodes.length} mã)`
            : `🔍 Không tìm thấy mã 1C hợp lệ trong chuỗi vừa nhập.`);
      }
      renderMaterialManagementView();
      return;
    }

    if (MaterialMgmtState.batchMode) {
      const added = addScannedToBatch(raw, true);
      if (added) {
        MaterialMgmtState.query = '';
        if (window.showToast) {
          window.showToast('success', `✅ Đã thêm vào danh sách Batch: ${added.code9} (${MaterialMgmtState.batchCodes.length} mã)`);
        }
        renderMaterialManagementView();
        return;
      }
    }

    MaterialMgmtState.rawScannedText = raw;
    MaterialMgmtState.query = raw;
    MaterialMgmtState.stageFilter = 'ALL';
    MaterialMgmtState.modelSearch = '';
    MaterialMgmtState.showChildBom = false;

    const match = extractMaterialFromScan(raw);
    if (match) {
      MaterialMgmtState.selectedCode = match.normCode;
      saveRecentScan(match.code9, match.nomenclature);
      if (window.showToast) {
        window.showToast('success', `✅ Đã nhận diện NVL: ${match.code9} — ${match.nomenclature}`);
      }
    } else {
      MaterialMgmtState.selectedCode = '';
      // Nếu người dùng nhập 1 phần tên NVL -> nếu chỉ có đúng 1 gợi ý thì chọn luôn
      const sugs = searchMaterialSuggestions(raw, 5);
      if (sugs.length === 1) {
        const only = ensureMaterialIndex().get(sugs[0].normCode);
        if (only) {
          MaterialMgmtState.selectedCode = only.normCode;
          saveRecentScan(only.code9, only.nomenclature);
        }
      } else if (window.showToast) {
        window.showToast('warning', `🔍 Không khớp chính xác mã "${raw}" — xem danh sách gợi ý bên dưới.`);
      }
    }
    renderMaterialManagementView();
  }

  function selectMaterialByCode(rawCode) {
    const matMap = ensureMaterialIndex();
    const norm = normalize1CCode(rawCode);
    const entry = matMap.get(norm);
    if (!entry) return;
    MaterialMgmtState.selectedCode = entry.normCode;
    MaterialMgmtState.query = entry.code9;
    MaterialMgmtState.rawScannedText = entry.code9;
    MaterialMgmtState.stageFilter = 'ALL';
    MaterialMgmtState.modelSearch = '';
    MaterialMgmtState.showChildBom = false;
    saveRecentScan(entry.code9, entry.nomenclature);
    renderMaterialManagementView();
  }

  function copyMaterialText(text, label) {
    const val = String(text || '');
    if (!val) return;
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(val).then(() => {
        if (window.showToast) window.showToast('success', `📋 Đã sao chép ${label || ''}: ${val}`);
      }).catch(() => {});
    }
  }

  // ========================================================================
  // RENDER GIAO DIỆN QUẢN LÝ NGUYÊN VẬT LIỆU
  // ========================================================================
  function renderMaterialManagementView(containerId = 'materialManagementContainer') {
    const container = document.getElementById(containerId);
    if (!container) return;

    const matMap = ensureMaterialIndex();
    const total1CMaterials = matMap.size;
    const totalBomModels = Object.keys(window.BOM_MASTER_DATA || {}).length;

    const activeSub = MaterialMgmtState.activeSubFunc || 'lookup';
    const isLookup = activeSub === 'lookup';
    const isPlanEval = activeSub === 'plan_eval';
    const isBomLookup = activeSub === 'bom_lookup';
    const isVisualCatalog = activeSub === 'visual_catalog';
    const isWarehouseStock = activeSub === 'warehouse_stock';
    const isInternalOrder = activeSub === 'internal_order';
    const isPartialBoxes = activeSub === 'partial_boxes';
    const isWipControl = activeSub === 'wip_control';
    const activeSubBtnStyle = 'background: linear-gradient(135deg, #0284c7, #2563eb); color: #fff; border: 1px solid #38bdf8; box-shadow: 0 4px 12px rgba(2, 132, 199, 0.35);';
    const inactiveSubBtnStyle = 'background: rgba(30, 41, 59, 0.85); color: #cbd5e1; border: 1px solid rgba(100, 116, 139, 0.45);';
    const pendingVisualCnt = (window.MatVisualCatalog && typeof window.MatVisualCatalog.getPendingCount === 'function')
      ? window.MatVisualCatalog.getPendingCount()
      : 0;
    const isAdminForBadge = Boolean(window.UserAuth && typeof window.UserAuth.isAdmin === 'function' && window.UserAuth.isAdmin());
    const subTabBarHtml = `
      <!-- THANH SUB-TAB CHỨC NĂNG QUẢN LÝ NGUYÊN VẬT LIỆU -->
      <div class="mat-subtab-bar" style="display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 0.75rem; background: linear-gradient(135deg, rgba(15, 23, 42, 0.95), rgba(30, 41, 59, 0.9)); border: 1px solid rgba(56, 189, 248, 0.3); border-radius: 14px; padding: 0.85rem 1.15rem; margin-bottom: 1rem;">
        <div class="mat-subtab-grid" style="display: flex; flex-wrap: wrap; align-items: center; gap: 0.55rem;">
          <button type="button" class="mat-subtab-btn" onclick="window.setMatSubFunc('lookup')" style="display: inline-flex; align-items: center; gap: 0.45rem; padding: 0.52rem 1rem; border-radius: 10px; font-size: 0.86rem; font-weight: 800; cursor: pointer; ${isLookup ? activeSubBtnStyle : inactiveSubBtnStyle}">
            <span>🔍</span> 1. Tra cứu Nguyên Vật Liệu
          </button>
          <button type="button" class="mat-subtab-btn" onclick="window.setMatSubFunc('plan_eval')" style="display: inline-flex; align-items: center; gap: 0.45rem; padding: 0.52rem 1rem; border-radius: 10px; font-size: 0.86rem; font-weight: 800; cursor: pointer; ${isPlanEval ? activeSubBtnStyle : inactiveSubBtnStyle}">
            <span>📊</span> 2. Đánh Giá Kế Hoạch Sản Xuất
          </button>
          <button type="button" class="mat-subtab-btn" onclick="window.setMatSubFunc('bom_lookup')" style="display: inline-flex; align-items: center; gap: 0.45rem; padding: 0.52rem 1rem; border-radius: 10px; font-size: 0.86rem; font-weight: 800; cursor: pointer; ${isBomLookup ? activeSubBtnStyle : inactiveSubBtnStyle}">
            <span>📋</span> 3. Tra cứu BOM
          </button>
          <button type="button" class="mat-subtab-btn" onclick="window.setMatSubFunc('visual_catalog')" style="display: inline-flex; align-items: center; gap: 0.45rem; padding: 0.52rem 1rem; border-radius: 10px; font-size: 0.86rem; font-weight: 800; cursor: pointer; ${isVisualCatalog ? activeSubBtnStyle : inactiveSubBtnStyle}">
            <span>📸</span> 4. Tra cứu SFG/Material thực tế
            ${isAdminForBadge && pendingVisualCnt > 0 ? `<span style="background: #f59e0b; color: #0f172a; padding: 0.08rem 0.42rem; border-radius: 999px; font-size: 0.7rem; font-weight: 900;">${pendingVisualCnt}</span>` : ''}
          </button>
          <button type="button" class="mat-subtab-btn" onclick="window.setMatSubFunc('warehouse_stock')" style="display: inline-flex; align-items: center; gap: 0.45rem; padding: 0.52rem 1rem; border-radius: 10px; font-size: 0.86rem; font-weight: 800; cursor: pointer; ${isWarehouseStock ? activeSubBtnStyle : inactiveSubBtnStyle}">
            <span>🏬</span> 5. Tra cứu tồn kho
          </button>
          <button type="button" class="mat-subtab-btn" onclick="window.setMatSubFunc('internal_order')" style="display: inline-flex; align-items: center; gap: 0.45rem; padding: 0.52rem 1rem; border-radius: 10px; font-size: 0.86rem; font-weight: 800; cursor: pointer; ${isInternalOrder ? activeSubBtnStyle : inactiveSubBtnStyle}">
            <span>🧾</span> 6. Quản lý Internal Order
          </button>
          <button type="button" class="mat-subtab-btn" onclick="window.setMatSubFunc('partial_boxes')" style="display: inline-flex; align-items: center; gap: 0.45rem; padding: 0.52rem 1rem; border-radius: 10px; font-size: 0.86rem; font-weight: 800; cursor: pointer; ${isPartialBoxes ? activeSubBtnStyle : inactiveSubBtnStyle}">
            <span>📦</span> 7. Quản lý NVL lẻ
          </button>
          <button type="button" class="mat-subtab-btn" onclick="window.setMatSubFunc('wip_control')" style="display: inline-flex; align-items: center; gap: 0.45rem; padding: 0.52rem 1rem; border-radius: 10px; font-size: 0.86rem; font-weight: 800; cursor: pointer; ${isWipControl ? activeSubBtnStyle : inactiveSubBtnStyle}">
            <span>🏭</span> 8. Kiểm Soát Tồn Kho 1C (WIP)
          </button>
        </div>
        <div class="mat-subtab-badges" style="display: flex; flex-wrap: wrap; align-items: center; gap: 0.55rem; font-size: 0.76rem; color: #94a3b8;">
          <span style="background: rgba(16,185,129,0.14); color: #34d399; border: 1px solid rgba(16,185,129,0.35); padding: 0.25rem 0.6rem; border-radius: 999px; font-weight: 700;">
            📦 ${formatNumber(total1CMaterials)} mã 1C
          </span>
          <span style="background: rgba(59,130,246,0.14); color: #60a5fa; border: 1px solid rgba(59,130,246,0.35); padding: 0.25rem 0.6rem; border-radius: 999px; font-weight: 700;">
            📋 ${formatNumber(totalBomModels)} BOM-Plan
          </span>
        </div>
      </div>
    `;

    if (isPlanEval && typeof window.renderMaterialPlanEvalSection === 'function') {
      container.innerHTML = window.renderMaterialPlanEvalSection(subTabBarHtml);
      return;
    }
    if (isBomLookup && typeof window.renderMaterialBomLookupSection === 'function') {
      container.innerHTML = window.renderMaterialBomLookupSection(subTabBarHtml);
      return;
    }
    if (isVisualCatalog && typeof window.renderMaterialVisualCatalogSection === 'function') {
      container.innerHTML = window.renderMaterialVisualCatalogSection(subTabBarHtml);
      return;
    }
    if (isWarehouseStock && typeof window.renderMaterialWarehouseStockSection === 'function') {
      container.innerHTML = window.renderMaterialWarehouseStockSection(subTabBarHtml);
      return;
    }
    if (isInternalOrder && typeof window.renderMaterialInternalOrderSection === 'function') {
      container.innerHTML = window.renderMaterialInternalOrderSection(subTabBarHtml);
      return;
    }
    if (isPartialBoxes && typeof window.renderMaterialPartialBoxesSection === 'function') {
      container.innerHTML = window.renderMaterialPartialBoxesSection(subTabBarHtml);
      return;
    }
    if (isWipControl) {
      container.innerHTML = `${subTabBarHtml}<div id="wipContainer"></div>`;
      if (typeof window.renderWipControlView === 'function') {
        window.renderWipControlView('wipContainer');
      }
      return;
    }

    const selectedEntry = MaterialMgmtState.selectedCode ? matMap.get(MaterialMgmtState.selectedCode) : null;

    // Gợi ý tìm kiếm khi đang nhập mà chưa khớp chính xác (hoặc người dùng gõ tên)
    const showSuggestions = !selectedEntry && MaterialMgmtState.query.trim().length >= 2;
    const suggestions = showSuggestions ? searchMaterialSuggestions(MaterialMgmtState.query, 15) : [];

    // Xây dựng bảng KẾT QUẢ TRA CỨU HÀNG LOẠT (nhiều mã) nếu có >= 1 mã trong batchCodes
    const batchEntries = (MaterialMgmtState.batchCodes || [])
      .map(code => matMap.get(code))
      .filter(Boolean);

    let batchTableHtml = '';
    if (batchEntries.length > 0) {
      batchTableHtml = `
        <div id="matBatchResultsPanel" style="background: linear-gradient(135deg, rgba(15, 23, 42, 0.96), rgba(30, 41, 59, 0.92)); border: 1.5px solid rgba(245, 158, 11, 0.55); border-radius: 14px; padding: 1rem 1.15rem; margin-bottom: 1rem; box-shadow: 0 8px 24px rgba(0,0,0,0.28);">
          <div style="display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 0.65rem; margin-bottom: 0.75rem;">
            <div>
              <div style="font-size: 0.95rem; font-weight: 800; color: #fbbf24;">
                📦 KẾT QUẢ TRA CỨU HÀNG LOẠT (${batchEntries.length} MÃ NGUYÊN VẬT LIỆU)
              </div>
              <div style="font-size: 0.74rem; color: #94a3b8; margin-top: 0.12rem;">
                Bấm vào bất kỳ dòng nào để xem chi tiết danh sách đầy đủ Model &amp; Kho 1C bên dưới.
              </div>
            </div>
            <div style="display: flex; flex-wrap: wrap; gap: 0.45rem;">
              <button type="button" onclick="window.copyMatBatchTable()" style="padding: 0.38rem 0.75rem; border-radius: 8px; font-size: 0.76rem; font-weight: 800; cursor: pointer; background: rgba(16,185,129,0.18); color: #34d399; border: 1px solid rgba(16,185,129,0.45);">
                📋 Copy Bảng (Excel / Sheet)
              </button>
              <button type="button" onclick="window.clearMatBatchList()" style="padding: 0.38rem 0.75rem; border-radius: 8px; font-size: 0.76rem; font-weight: 700; cursor: pointer; background: rgba(239,68,68,0.16); color: #f87171; border: 1px solid rgba(239,68,68,0.4);">
                🗑️ Xóa danh sách (${batchEntries.length})
              </button>
            </div>
          </div>

          <div style="overflow-x: auto; max-height: 400px; border: 1px solid rgba(71, 85, 105, 0.65); border-radius: 10px;">
            <table style="width: 100%; border-collapse: collapse; font-size: 0.8rem;">
              <thead>
                <tr style="background: rgba(30, 41, 59, 0.98); position: sticky; top: 0; z-index: 2;">
                  <th style="padding: 0.55rem 0.5rem; text-align: center; color: #94a3b8; border-bottom: 1px solid rgba(71,85,105,0.6); width: 42px;">STT</th>
                  <th style="padding: 0.55rem 0.65rem; text-align: left; color: #38bdf8; border-bottom: 1px solid rgba(71,85,105,0.6); width: 115px;">Mã 1C Code</th>
                  <th style="padding: 0.55rem 0.7rem; text-align: left; color: #f8fafc; border-bottom: 1px solid rgba(71,85,105,0.6); min-width: 210px;">Tên Nguyên Liệu (Nomenclature)</th>
                  <th style="padding: 0.55rem 0.6rem; text-align: left; color: #fbbf24; border-bottom: 1px solid rgba(71,85,105,0.6); min-width: 120px;">Công Đoạn</th>
                  <th style="padding: 0.55rem 0.65rem; text-align: right; color: #fde047; border-bottom: 1px solid rgba(71,85,105,0.6); min-width: 155px; background: rgba(245, 158, 11, 0.14);">⭐ Tồn Kho Công Đoạn</th>
                  <th style="padding: 0.55rem 0.6rem; text-align: right; color: #34d399; border-bottom: 1px solid rgba(71,85,105,0.6); width: 110px;">Tổng Tồn 1C</th>
                  <th style="padding: 0.55rem 0.65rem; text-align: left; color: #93c5fd; border-bottom: 1px solid rgba(71,85,105,0.6); min-width: 190px;">Model Sử Dụng</th>
                  <th style="padding: 0.55rem 0.45rem; text-align: center; color: #94a3b8; border-bottom: 1px solid rgba(71,85,105,0.6); width: 48px;">Xóa</th>
                </tr>
              </thead>
              <tbody>
                ${batchEntries.map((ent, idx) => {
                  const whInfo = getStageWarehouseBreakdown(ent, 'ALL');
                  const isSel = MaterialMgmtState.selectedCode === ent.normCode;
                  const topModels = ent.usages.slice(0, 2).map(u => u.modelName).join('; ');
                  const stageWhBrief = whInfo.stageWhs.slice(0, 2).map(w => `${w.name}: ${formatNumber(w.qty)}`).join(' • ');
                  return `
                    <tr onclick="window.selectMaterialByCode('${escapeHtml(ent.normCode)}')" style="cursor: pointer; border-bottom: 1px solid rgba(51,65,85,0.45); background: ${isSel ? 'rgba(56, 189, 248, 0.16)' : (idx % 2 === 0 ? 'rgba(15,23,42,0.55)' : 'rgba(30,41,59,0.35)')};">
                      <td style="padding: 0.52rem 0.5rem; text-align: center; color: #94a3b8;">${idx + 1}</td>
                      <td style="padding: 0.52rem 0.65rem; font-family: 'JetBrains Mono', monospace; font-weight: 800; white-space: nowrap;">
                        <span style="padding: 0.15rem 0.45rem; border-radius: 5px; ${ent.isSfg ? 'background: #facc15; color: #0f172a;' : 'background: rgba(59,130,246,0.2); color: #60a5fa;'}">${escapeHtml(ent.code9)}</span>
                      </td>
                      <td style="padding: 0.52rem 0.7rem; color: #f8fafc; font-weight: 600;">${escapeHtml(ent.nomenclature || '(Chưa có tên)')}</td>
                      <td style="padding: 0.52rem 0.6rem;">
                        <div style="display: flex; flex-wrap: wrap; gap: 0.25rem;">
                          ${whInfo.targetStages.length > 0
                            ? whInfo.targetStages.map(st => `<span style="padding: 0.12rem 0.42rem; border-radius: 5px; font-size: 0.7rem; font-weight: 800; ${getStageBadgeStyle(st)}">${escapeHtml(st)}</span>`).join('')
                            : '<span style="color:#64748b;">—</span>'}
                        </div>
                      </td>
                      <td style="padding: 0.52rem 0.65rem; text-align: right; background: rgba(245, 158, 11, 0.08);" title="${escapeHtml(stageWhBrief)}">
                        <div style="font-family: 'JetBrains Mono', monospace; font-weight: 900; font-size: 0.88rem; color: ${whInfo.stageStockTotal > 0 ? '#fde047' : '#f87171'};">
                          ${formatNumber(whInfo.stageStockTotal)}
                        </div>
                        ${whInfo.stageWhs.length > 0 ? `<div style="font-size: 0.66rem; color: #cbd5e1; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 185px; margin-left: auto;">${escapeHtml(stageWhBrief)}</div>` : '<div style="font-size:0.66rem;color:#64748b;">Chưa có tồn kho CĐ</div>'}
                      </td>
                      <td style="padding: 0.52rem 0.6rem; text-align: right; font-family: 'JetBrains Mono', monospace; font-weight: 800; color: #34d399;">
                        ${formatNumber(whInfo.totalStock)}
                      </td>
                      <td style="padding: 0.52rem 0.65rem; color: #cbd5e1; font-size: 0.74rem;">
                        <strong style="color: #60a5fa;">${ent.usages.length} Model</strong>
                        ${topModels ? `<div style="color: #94a3b8; font-size: 0.7rem; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 220px;">${escapeHtml(topModels)}</div>` : ''}
                      </td>
                      <td style="padding: 0.52rem 0.45rem; text-align: center;" onclick="event.stopPropagation()">
                        <button type="button" onclick="window.removeMatFromBatch('${escapeHtml(ent.normCode)}')" title="Xóa mã này khỏi danh sách" style="background: rgba(239,68,68,0.16); color: #f87171; border: 1px solid rgba(239,68,68,0.35); border-radius: 5px; padding: 0.18rem 0.45rem; cursor: pointer; font-size: 0.72rem; font-weight: 700;">✕</button>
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

    // Xây dựng phần kết quả tra cứu chi tiết nếu đã chọn được NVL
    let resultHtml = '';
    if (selectedEntry) {
      const whInfo = getStageWarehouseBreakdown(selectedEntry, MaterialMgmtState.stageFilter);
      const totalStock = whInfo.totalStock;
      const whEntries = whInfo.orderedWhs;
      const stageWhs = whInfo.stageWhs;
      const stageStockTotal = whInfo.stageStockTotal;
      const stageLabelShort = whInfo.targetStages.slice(0, 2).join(' / ') || 'Công Đoạn';

      // Đếm số Model theo từng Công Đoạn
      const stageCounts = {};
      selectedEntry.usages.forEach(u => {
        stageCounts[u.stage] = (stageCounts[u.stage] || 0) + 1;
      });
      const stageList = Object.entries(stageCounts).sort((a, b) => b[1] - a[1]);

      // Lọc danh sách Model sử dụng
      const mQuery = MaterialMgmtState.modelSearch.trim().toLowerCase();
      const filteredUsages = selectedEntry.usages.filter(u => {
        if (MaterialMgmtState.stageFilter !== 'ALL' && u.stage !== MaterialMgmtState.stageFilter) return false;
        if (MaterialMgmtState.onlyActivePlanModels && !u.inActivePlan) return false;
        if (mQuery) {
          const hay = `${u.modelSpecCode} ${u.modelCode9} ${u.modelName} ${u.stage} ${u.groupModel}`.toLowerCase();
          if (!hay.includes(mQuery)) return false;
        }
        return true;
      });

      const activePlanCount = selectedEntry.usages.filter(u => u.inActivePlan).length;

      const badgeHeaderStyle = selectedEntry.isSfg
        ? 'background: #facc15; color: #0f172a; border: 1px solid #eab308;'
        : 'background: rgba(59, 130, 246, 0.2); color: #60a5fa; border: 1px solid rgba(59, 130, 246, 0.45);';

      resultHtml = `
        <!-- CARD THÔNG TIN NGUYÊN VẬT LIỆU (1C CODE - NOMENCLATURE) -->
        <div style="background: linear-gradient(135deg, rgba(15, 23, 42, 0.96), rgba(30, 41, 59, 0.92)); border: 1px solid ${selectedEntry.isSfg ? 'rgba(250, 204, 21, 0.55)' : 'rgba(56, 189, 248, 0.45)'}; border-radius: 14px; padding: 1.15rem 1.25rem; margin-bottom: 1rem; box-shadow: 0 8px 24px rgba(0,0,0,0.28);">
          <div style="display: flex; flex-wrap: wrap; align-items: flex-start; justify-content: space-between; gap: 1rem;">
            <div style="flex: 1; min-width: 260px;">
              <div style="display: flex; flex-wrap: wrap; align-items: center; gap: 0.5rem; margin-bottom: 0.5rem;">
                <span style="font-size: 0.72rem; font-weight: 800; letter-spacing: 0.04em; text-transform: uppercase; color: #94a3b8;">MÃ 1C CODE</span>
                <span style="display: inline-flex; align-items: center; gap: 0.4rem; padding: 0.25rem 0.65rem; border-radius: 7px; font-family: 'JetBrains Mono', monospace; font-size: 1.05rem; font-weight: 800; ${badgeHeaderStyle}">
                  ${escapeHtml(selectedEntry.code9)}
                </span>
                <button type="button" onclick="window.copyMaterialText('${escapeHtml(selectedEntry.code9)}', 'Mã 1C')" title="Sao chép Mã 1C" style="background: rgba(148,163,184,0.14); border: 1px solid rgba(148,163,184,0.3); color: #cbd5e1; border-radius: 6px; padding: 0.22rem 0.55rem; font-size: 0.75rem; cursor: pointer;">📋 Copy Mã</button>
                <span style="padding: 0.2rem 0.55rem; border-radius: 999px; font-size: 0.72rem; font-weight: 700; ${selectedEntry.isSfg ? 'background: rgba(250,204,21,0.18); color: #fde047; border: 1px solid rgba(250,204,21,0.45);' : 'background: rgba(16,185,129,0.16); color: #34d399; border: 1px solid rgba(16,185,129,0.4);'}">
                  ${selectedEntry.isSfg ? '🟡 Bán Thành Phẩm (SFG)' : '🧱 Nguyên Vật Liệu (Material)'}
                </span>
              </div>

              <div style="font-size: 0.72rem; font-weight: 700; text-transform: uppercase; color: #94a3b8; margin-bottom: 0.2rem;">TÊN NGUYÊN VẬT LIỆU (NOMENCLATURE 1C)</div>
              <div style="font-size: 1.2rem; font-weight: 800; color: #f8fafc; line-height: 1.35; word-break: break-word;">
                ${escapeHtml(selectedEntry.nomenclature || '(Chưa có tên trong dữ liệu 1C)')}
              </div>

              ${MaterialMgmtState.rawScannedText && MaterialMgmtState.rawScannedText !== selectedEntry.code9 ? `
                <div style="margin-top: 0.45rem; font-size: 0.75rem; color: #94a3b8;">
                  Chuỗi QR gốc đã quét: <code style="background: rgba(15,23,42,0.7); padding: 0.12rem 0.4rem; border-radius: 4px; color: #38bdf8;">${escapeHtml(MaterialMgmtState.rawScannedText)}</code>
                </div>
              ` : ''}
            </div>

            <!-- KPI TỒN KHO CÔNG ĐOẠN (NỔI BẬT) + TỔNG TỒN KHO 1C & SỐ MODEL -->
            <div style="display: flex; flex-wrap: wrap; gap: 0.75rem;">
              <div data-stage-stock-kpi="1" style="background: linear-gradient(135deg, rgba(245, 158, 11, 0.22), rgba(16, 185, 129, 0.14)); border: 1.5px solid rgba(251, 191, 36, 0.75); border-radius: 10px; padding: 0.65rem 0.95rem; min-width: 165px; box-shadow: 0 0 14px rgba(245, 158, 11, 0.2);">
                <div style="font-size: 0.7rem; font-weight: 800; color: #fde047; text-transform: uppercase;">⭐ Tồn Kho ${escapeHtml(stageLabelShort)}</div>
                <div style="font-size: 1.4rem; font-weight: 900; color: ${stageStockTotal > 0 ? '#fde047' : '#f87171'}; margin-top: 0.15rem;">${formatNumber(stageStockTotal)}</div>
                <div style="font-size: 0.7rem; color: #fef08a;">${stageWhs.length} kho công đoạn có tồn</div>
              </div>
              <div style="background: rgba(16, 185, 129, 0.1); border: 1px solid rgba(16, 185, 129, 0.35); border-radius: 10px; padding: 0.65rem 0.95rem; min-width: 145px;">
                <div style="font-size: 0.7rem; font-weight: 700; color: #6ee7b7; text-transform: uppercase;">📦 Tổng Tồn 1C</div>
                <div style="font-size: 1.35rem; font-weight: 800; color: #34d399; margin-top: 0.15rem;">${formatNumber(totalStock)}</div>
                <div style="font-size: 0.7rem; color: #94a3b8;">${whEntries.length} kho đang có tồn</div>
              </div>
              <div style="background: rgba(59, 130, 246, 0.1); border: 1px solid rgba(59, 130, 246, 0.35); border-radius: 10px; padding: 0.65rem 0.95rem; min-width: 145px;">
                <div style="font-size: 0.7rem; font-weight: 700; color: #93c5fd; text-transform: uppercase;">🧩 Model Sử Dụng</div>
                <div style="font-size: 1.35rem; font-weight: 800; color: #60a5fa; margin-top: 0.15rem;">${selectedEntry.usages.length}</div>
                <div style="font-size: 0.7rem; color: #94a3b8;">${stageList.length} công đoạn • ${activePlanCount} trong KH</div>
              </div>
            </div>
          </div>

          <!-- CHI TIẾT TỒN KHO THEO TỪNG KHO 1C (ƯU TIÊN KHO CÔNG ĐOẠN LÊN ĐẦU & LÀM NỔI BẬT) -->
          ${whEntries.length > 0 ? `
            <div style="margin-top: 0.9rem; padding-top: 0.8rem; border-top: 1px dashed rgba(148, 163, 184, 0.25);">
              <div style="display: flex; align-items: center; justify-content: space-between; margin-bottom: 0.5rem;">
                <span style="font-size: 0.76rem; font-weight: 700; color: #cbd5e1;">
                  🏭 Phân bố tồn kho 1C theo kho (${whEntries.length} kho)${stageWhs.length > 0 ? ` • <span style="color: #fde047;">⭐ Ưu tiên ${stageWhs.length} kho công đoạn ${escapeHtml(stageLabelShort)} lên đầu</span>` : ''}:
                </span>
                <button type="button" onclick="window.toggleMatWarehouses()" style="background: transparent; border: none; color: #38bdf8; font-size: 0.75rem; font-weight: 700; cursor: pointer;">
                  ${MaterialMgmtState.showWarehousesExpanded ? '▲ Thu gọn' : '▼ Xem chi tiết'}
                </button>
              </div>
              ${MaterialMgmtState.showWarehousesExpanded ? `
                <div style="display: flex; flex-wrap: wrap; gap: 0.48rem;">
                  ${whEntries.map(w => w.isStageWh ? `
                    <div data-stage-wh="1" style="background: linear-gradient(135deg, rgba(245, 158, 11, 0.26), rgba(16, 185, 129, 0.18)); border: 1.5px solid #fbbf24; border-radius: 9px; padding: 0.38rem 0.78rem; font-size: 0.8rem; display: inline-flex; align-items: center; gap: 0.48rem; box-shadow: 0 0 12px rgba(251, 191, 36, 0.24);">
                      <span style="font-size: 0.82rem;">⭐</span>
                      <span style="color: #fef08a; font-weight: 800;">${escapeHtml(w.name)}</span>
                      <strong style="color: #fde047; background: rgba(15,23,42,0.75); padding: 0.08rem 0.42rem; border-radius: 5px; font-family: 'JetBrains Mono', monospace; font-size: 0.86rem;">${formatNumber(w.qty)}</strong>
                    </div>
                  ` : `
                    <div data-stage-wh="0" style="background: rgba(15, 23, 42, 0.75); border: 1px solid rgba(148, 163, 184, 0.22); border-radius: 8px; padding: 0.32rem 0.65rem; font-size: 0.76rem; display: inline-flex; align-items: center; gap: 0.45rem;">
                      <span style="color: #cbd5e1;">${escapeHtml(w.name)}</span>
                      <strong style="color: ${w.qty > 0 ? '#34d399' : '#f87171'}; font-family: 'JetBrains Mono', monospace;">${formatNumber(w.qty)}</strong>
                    </div>
                  `).join('')}
                </div>
              ` : ''}
            </div>
          ` : `
            <div style="margin-top: 0.75rem; padding-top: 0.65rem; border-top: 1px dashed rgba(148, 163, 184, 0.2); font-size: 0.78rem; color: #f59e0b;">
              ⚠️ Mã 1C này hiện có tổng tồn = 0 (hoặc chưa có phát sinh tồn kho trong dữ liệu Tồn Kho 1C hiện tại).
            </div>
          `}
        </div>

        <!-- BẢNG DÙNG CHO MODEL NÀO? CÔNG ĐOẠN NÀO? (TỪ BOM-PLAN & KIỂM SOÁT TỒN KHO 1C) -->
        <div style="background: rgba(15, 23, 42, 0.92); border: 1px solid rgba(51, 65, 85, 0.85); border-radius: 14px; padding: 1.05rem 1.15rem; margin-bottom: 1rem;">
          <div style="display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 0.75rem; margin-bottom: 0.8rem;">
            <div>
              <div style="font-size: 0.95rem; font-weight: 800; color: #f8fafc;">
                🎯 DÙNG CHO MODEL NÀO? CÔNG ĐOẠN NÀO? <span style="color: #38bdf8;">(${filteredUsages.length}/${selectedEntry.usages.length} Model)</span>
              </div>
              <div style="font-size: 0.75rem; color: #94a3b8; margin-top: 0.15rem;">
                Nguồn dữ liệu đồng bộ trực tiếp từ <strong>Sheet BOM-Plan</strong> &amp; <strong>Kiểm Soát Tồn Kho 1C</strong>.
              </div>
            </div>

            <div style="display: flex; flex-wrap: wrap; align-items: center; gap: 0.5rem;">
              <input
                type="text"
                id="matModelSearchInput"
                value="${escapeHtml(MaterialMgmtState.modelSearch)}"
                oninput="window.handleMatModelSearchInput(this.value)"
                placeholder="🔍 Lọc nhanh tên Model / Mã 1C..."
                style="background: rgba(30, 41, 59, 0.9); border: 1px solid rgba(100, 116, 139, 0.45); border-radius: 8px; padding: 0.42rem 0.75rem; color: #f8fafc; font-size: 0.8rem; min-width: 220px;"
              />
              ${activePlanCount > 0 ? `
                <button type="button" onclick="window.toggleMatOnlyActivePlan()" style="padding: 0.42rem 0.75rem; border-radius: 8px; font-size: 0.78rem; font-weight: 700; cursor: pointer; ${MaterialMgmtState.onlyActivePlanModels ? 'background: rgba(16,185,129,0.22); color: #34d399; border: 1px solid rgba(16,185,129,0.55);' : 'background: rgba(30,41,59,0.85); color: #cbd5e1; border: 1px solid rgba(100,116,139,0.4);'}">
                  📌 Đang có trong KH SX (${activePlanCount})
                </button>
              ` : ''}
            </div>
          </div>

          <!-- BỘ LỌC NHANH THEO CÔNG ĐOẠN -->
          ${stageList.length > 0 ? `
            <div style="display: flex; flex-wrap: wrap; align-items: center; gap: 0.45rem; margin-bottom: 0.85rem;">
              <span style="font-size: 0.74rem; font-weight: 700; color: #94a3b8;">Công đoạn:</span>
              <button type="button" onclick="window.setMatStageFilter('ALL')" style="padding: 0.3rem 0.7rem; border-radius: 999px; font-size: 0.76rem; font-weight: 700; cursor: pointer; ${MaterialMgmtState.stageFilter === 'ALL' ? 'background: #0284c7; color: #fff; border: 1px solid #38bdf8;' : 'background: rgba(30,41,59,0.8); color: #cbd5e1; border: 1px solid rgba(100,116,139,0.35);'}">
                Tất cả (${selectedEntry.usages.length})
              </button>
              ${stageList.map(([stg, cnt]) => `
                <button type="button" onclick="window.setMatStageFilter('${escapeHtml(stg)}')" style="padding: 0.3rem 0.7rem; border-radius: 999px; font-size: 0.76rem; font-weight: 700; cursor: pointer; ${MaterialMgmtState.stageFilter === stg ? 'background: #0284c7; color: #fff; border: 1px solid #38bdf8;' : getStageBadgeStyle(stg)}">
                  ${escapeHtml(stg)} (${cnt})
                </button>
              `).join('')}
            </div>
          ` : ''}

          ${filteredUsages.length > 0 ? `
            <div style="overflow-x: auto; max-height: 520px; border: 1px solid rgba(51, 65, 85, 0.7); border-radius: 10px;">
              <table style="width: 100%; border-collapse: collapse; font-size: 0.82rem;">
                <thead>
                  <tr style="background: rgba(30, 41, 59, 0.96); position: sticky; top: 0; z-index: 2;">
                    <th style="padding: 0.62rem 0.6rem; text-align: center; color: #94a3b8; border-bottom: 1px solid rgba(71,85,105,0.6); width: 48px;">STT</th>
                    <th style="padding: 0.62rem 0.7rem; text-align: left; color: #fbbf24; border-bottom: 1px solid rgba(71,85,105,0.6); width: 130px;">Công Đoạn</th>
                    <th style="padding: 0.62rem 0.7rem; text-align: left; color: #38bdf8; border-bottom: 1px solid rgba(71,85,105,0.6); width: 120px;">Mã 1C Model</th>
                    <th style="padding: 0.62rem 0.75rem; text-align: left; color: #f8fafc; border-bottom: 1px solid rgba(71,85,105,0.6);">Tên Model Sản Phẩm (1C)</th>
                    <th style="padding: 0.62rem 0.65rem; text-align: right; color: #34d399; border-bottom: 1px solid rgba(71,85,105,0.6); width: 105px;">Định Mức / SP</th>
                    <th style="padding: 0.62rem 0.65rem; text-align: center; color: #cbd5e1; border-bottom: 1px solid rgba(71,85,105,0.6); width: 125px;">Kế Hoạch SX</th>
                  </tr>
                </thead>
                <tbody>
                  ${filteredUsages.map((u, idx) => `
                    <tr style="border-bottom: 1px solid rgba(51, 65, 85, 0.45); background: ${idx % 2 === 0 ? 'rgba(15, 23, 42, 0.5)' : 'rgba(30, 41, 59, 0.35)'};">
                      <td style="padding: 0.55rem 0.6rem; text-align: center; color: #94a3b8;">${idx + 1}</td>
                      <td style="padding: 0.55rem 0.7rem;">
                        <span style="display: inline-block; padding: 0.18rem 0.55rem; border-radius: 6px; font-size: 0.74rem; font-weight: 800; ${getStageBadgeStyle(u.stage)}">
                          ${escapeHtml(u.stage)}
                        </span>
                      </td>
                      <td style="padding: 0.55rem 0.7rem; font-family: 'JetBrains Mono', monospace; font-weight: 700; color: #60a5fa; white-space: nowrap;">
                        <span onclick="window.selectMaterialByCode('${escapeHtml(u.modelSpecCode)}')" title="Bấm để xem cấu trúc BOM của Model này" style="cursor: pointer; text-decoration: underline dotted;">
                          ${escapeHtml(u.modelSpecCode)}
                        </span>
                      </td>
                      <td style="padding: 0.55rem 0.75rem; color: #f1f5f9; font-weight: 600;">
                        ${escapeHtml(u.modelName)}
                      </td>
                      <td style="padding: 0.55rem 0.65rem; text-align: right; font-family: 'JetBrains Mono', monospace; font-weight: 700; color: #34d399;">
                        ${formatNumber(u.quantity)}
                      </td>
                      <td style="padding: 0.55rem 0.65rem; text-align: center;">
                        ${u.inActivePlan ? `
                          <span style="display: inline-block; padding: 0.16rem 0.5rem; border-radius: 6px; font-size: 0.72rem; font-weight: 700; background: rgba(16,185,129,0.18); color: #34d399; border: 1px solid rgba(16,185,129,0.4);">
                            ✅ ${escapeHtml(u.workcells.join('/') || 'Đang chạy')}
                          </span>
                        ` : '<span style="color: #64748b; font-size: 0.74rem;">—</span>'}
                      </td>
                    </tr>
                  `).join('')}
                </tbody>
              </table>
            </div>
          ` : `
            <div style="padding: 1.5rem; text-align: center; color: #94a3b8; background: rgba(30,41,59,0.35); border-radius: 10px;">
              ${selectedEntry.usages.length === 0
                ? '⚠️ Mã 1C này không nằm trong danh sách linh kiện con của Model nào trên Sheet BOM-Plan (có thể là thành phẩm cuối cùng, vật tư tiêu hao hoặc mã chưa gắn BOM).'
                : 'Không có Model nào khớp bộ lọc hiện tại.'}
            </div>
          `}
        </div>

        <!-- NẾU MÃ NÀY ĐỒNG THỜI LÀ MODEL / SFG CÓ CẤU TRÚC BOM CON -->
        ${selectedEntry.parentBom && selectedEntry.parentBom.materials.length > 0 ? `
          <div style="background: rgba(15, 23, 42, 0.9); border: 1px solid rgba(250, 204, 21, 0.35); border-radius: 14px; padding: 0.95rem 1.15rem;">
            <div style="display: flex; align-items: center; justify-content: space-between; cursor: pointer;" onclick="window.toggleMatChildBom()">
              <div style="font-size: 0.88rem; font-weight: 800; color: #fde047;">
                📋 Mã này đồng thời là Bán Thành Phẩm / Model (${escapeHtml(selectedEntry.parentBom.stage)}) — Gồm ${selectedEntry.parentBom.materials.length} linh kiện trong BOM
              </div>
              <span style="color: #fde047; font-size: 0.8rem; font-weight: 700;">${MaterialMgmtState.showChildBom ? '▲ Thu gọn' : '▼ Xem danh sách NVL con'}</span>
            </div>
            ${MaterialMgmtState.showChildBom ? `
              <div style="overflow-x: auto; margin-top: 0.75rem; max-height: 360px; border: 1px solid rgba(51,65,85,0.65); border-radius: 8px;">
                <table style="width: 100%; border-collapse: collapse; font-size: 0.8rem;">
                  <thead>
                    <tr style="background: rgba(30,41,59,0.95); position: sticky; top: 0;">
                      <th style="padding: 0.5rem 0.6rem; text-align: left; color: #fbbf24;">Material_Code</th>
                      <th style="padding: 0.5rem 0.7rem; text-align: left; color: #fbbf24;">Nomenclature</th>
                      <th style="padding: 0.5rem 0.6rem; text-align: right; color: #34d399;">Định mức</th>
                    </tr>
                  </thead>
                  <tbody>
                    ${selectedEntry.parentBom.materials.map(cm => {
                      const cmCode = pad1CCode9(cm.materialCode || '');
                      const cmNomen = String(cm.nomenclature || cm.spec || '').trim();
                      const cmIsSfg = cmNomen.toLowerCase().startsWith('ajax');
                      return `
                        <tr onclick="window.selectMaterialByCode('${escapeHtml(cmCode)}')" style="cursor: pointer; border-bottom: 1px solid rgba(51,65,85,0.45); ${cmIsSfg ? 'background: #facc15; color: #0f172a; font-weight: 700;' : ''}">
                          <td style="padding: 0.48rem 0.6rem; font-family: 'JetBrains Mono', monospace; font-weight: 700; color: ${cmIsSfg ? '#0f172a' : '#60a5fa'};">${escapeHtml(cmCode)}</td>
                          <td style="padding: 0.48rem 0.7rem; color: ${cmIsSfg ? '#0f172a' : '#e2e8f0'};">${escapeHtml(cmNomen)}</td>
                          <td style="padding: 0.48rem 0.6rem; text-align: right; font-family: 'JetBrains Mono', monospace; color: ${cmIsSfg ? '#0f172a' : '#34d399'};">${formatNumber(cm.quantity || 1)}</td>
                        </tr>
                      `;
                    }).join('')}
                  </tbody>
                </table>
              </div>
            ` : ''}
          </div>
        ` : ''}
      `;
    } else if (showSuggestions) {
      resultHtml = `
        <div style="background: rgba(15, 23, 42, 0.92); border: 1px solid rgba(56, 189, 248, 0.35); border-radius: 14px; padding: 1rem 1.15rem;">
          <div style="font-size: 0.85rem; font-weight: 800; color: #38bdf8; margin-bottom: 0.65rem;">
            🔍 Gợi ý Nguyên Vật Liệu phù hợp với "${escapeHtml(MaterialMgmtState.query)}" (${suggestions.length} kết quả):
          </div>
          ${suggestions.length > 0 ? `
            <div style="display: flex; flex-direction: column; gap: 0.4rem;">
              ${suggestions.map(s => `
                <div onclick="window.selectMaterialByCode('${escapeHtml(s.normCode)}')" style="display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 0.5rem; padding: 0.6rem 0.8rem; border-radius: 9px; cursor: pointer; background: ${s.isSfg ? 'rgba(250, 204, 21, 0.14)' : 'rgba(30, 41, 59, 0.75)'}; border: 1px solid ${s.isSfg ? 'rgba(250, 204, 21, 0.4)' : 'rgba(71, 85, 105, 0.5)'};">
                  <div style="display: flex; align-items: center; gap: 0.65rem; min-width: 0; flex: 1;">
                    <span style="font-family: 'JetBrains Mono', monospace; font-weight: 800; font-size: 0.86rem; padding: 0.16rem 0.48rem; border-radius: 5px; ${s.isSfg ? 'background: #facc15; color: #0f172a;' : 'background: rgba(59,130,246,0.2); color: #60a5fa;'}">${escapeHtml(s.code9)}</span>
                    <span style="color: #f8fafc; font-weight: 600; font-size: 0.85rem; word-break: break-word;">${escapeHtml(s.nomenclature || '(Chưa có tên)')}</span>
                  </div>
                  <div style="display: flex; align-items: center; gap: 0.5rem; font-size: 0.75rem;">
                    <span style="color: #60a5fa; font-weight: 700;">${s.usageCount} Model</span>
                    <span style="color: #34d399; font-weight: 700;">Tồn: ${formatNumber(s.totalStock)}</span>
                  </div>
                </div>
              `).join('')}
            </div>
          ` : `
            <div style="padding: 1.2rem; text-align: center; color: #94a3b8; font-size: 0.84rem;">
              Không tìm thấy mã 1C hoặc tên nguyên vật liệu nào khớp với "${escapeHtml(MaterialMgmtState.query)}".
            </div>
          `}
        </div>
      `;
    } else {
      resultHtml = `
        <div style="background: rgba(15, 23, 42, 0.72); border: 1px dashed rgba(100, 116, 139, 0.45); border-radius: 14px; padding: 2rem 1.2rem; text-align: center;">
          <div style="font-size: 2.2rem; margin-bottom: 0.5rem;">📷📦</div>
          <div style="font-size: 1rem; font-weight: 800; color: #f1f5f9; margin-bottom: 0.35rem;">
            Sẵn sàng quét mã QR / Barcode Nguyên Vật Liệu
          </div>
          <div style="font-size: 0.82rem; color: #94a3b8; max-width: 560px; margin: 0 auto; line-height: 1.5;">
            Bấm <strong>"📷 Mở Camera Quét QR"</strong> trên điện thoại hoặc nhập trực tiếp <strong>Mã 1C Code</strong> (VD: <code style="color:#60a5fa; cursor:pointer;" onclick="window.selectMaterialByCode('000003659')">000003659</code>, <code style="color:#60a5fa; cursor:pointer;" onclick="window.selectMaterialByCode('000005279')">000005279</code>, <code style="color:#fde047; cursor:pointer;" onclick="window.selectMaterialByCode('000121416')">000121416</code>) hoặc <strong>Tên nguyên liệu</strong> để xem ngay dùng cho <strong>Model nào &amp; Công đoạn nào</strong>.
          </div>
        </div>
      `;
    }

    container.innerHTML = `
      <div style="width: 100%; max-width: 100%; margin: 0; padding: 0.25rem 0 2rem 0;">
        ${subTabBarHtml}

        <!-- KHỐI SCAN QR BẰNG ĐIỆN THOẠI + NHẬP MÃ TRA CỨU -->
        <div style="background: linear-gradient(135deg, rgba(15, 23, 42, 0.96), rgba(30, 41, 59, 0.9)); border: 1px solid rgba(71, 85, 105, 0.75); border-radius: 14px; padding: 1.05rem 1.15rem; margin-bottom: 1rem;">
          <!-- KHUNG CAMERA LIVE ĐẨY LÊN ĐẦU KHI ĐANG BẬT (TỐI ƯU SMARTPHONE) -->
          ${MaterialMgmtState.isCameraScanning ? `
            <div id="matQrCameraLiveBox" style="margin-bottom: 0.9rem; background: #020617; border: 2px solid ${MaterialMgmtState.batchMode ? '#f59e0b' : '#10b981'}; border-radius: 12px; overflow: hidden; max-width: 520px; margin-left: auto; margin-right: auto;">
              <div style="position: relative; width: 100%; aspect-ratio: 4/3; overflow: hidden; background: #000;">
                <video id="matQrVideo" playsinline muted autoplay style="width: 100%; height: 100%; object-fit: cover; transition: transform 0.2s;"></video>
                <div style="position: absolute; inset: 18%; border: 2.5px solid ${MaterialMgmtState.batchMode ? '#fbbf24' : '#34d399'}; border-radius: 12px; box-shadow: 0 0 0 9999px rgba(2, 6, 23, 0.45); pointer-events: none;"></div>
                ${MaterialMgmtState.batchMode ? `
                  <div id="matCameraBatchBanner" style="position: absolute; left: 8px; right: 8px; bottom: 8px; background: rgba(15, 23, 42, 0.9); border: 1px solid #fbbf24; color: #fde047; font-size: 0.76rem; font-weight: 800; padding: 0.35rem 0.6rem; border-radius: 8px; text-align: center;">
                    ${escapeHtml(MaterialMgmtState.batchLastBanner || `📦 Chế độ Quét Nhiều Mã đang bật (${MaterialMgmtState.batchCodes.length} mã) — Đưa lần lượt từng mã QR vào khung`)}
                  </div>
                ` : ''}
              </div>
              <div style="padding: 0.6rem 0.8rem; display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 0.5rem; background: rgba(15, 23, 42, 0.95);">
                <div id="matCameraStatusText" style="font-size: 0.75rem; color: #34d399; font-weight: 600;">📷 Đang khởi động camera...</div>
                <div style="display: flex; flex-wrap: wrap; align-items: center; gap: 0.35rem;">
                  ${[1, 1.5, 2, 3].map(z => `
                    <button type="button" class="mat-zoom-btn" data-zoom="${z}" onclick="window.applyMatCameraZoom(${z})" style="padding: 0.2rem 0.5rem; border-radius: 6px; font-size: 0.72rem; font-weight: 700; cursor: pointer; background: ${MaterialMgmtState.cameraZoom === z ? '#0284c7' : 'rgba(15,23,42,0.75)'}; color: ${MaterialMgmtState.cameraZoom === z ? '#fff' : '#cbd5e1'}; border: 1px solid ${MaterialMgmtState.cameraZoom === z ? '#38bdf8' : 'rgba(148,163,184,0.35)'};">${z}x</button>
                  `).join('')}
                  <button type="button" onclick="window.switchMaterialCamera()" style="padding: 0.2rem 0.55rem; border-radius: 6px; font-size: 0.72rem; font-weight: 700; cursor: pointer; background: rgba(59,130,246,0.2); color: #60a5fa; border: 1px solid rgba(59,130,246,0.4);">🔄 Đổi Cam</button>
                  <button type="button" onclick="window.stopMaterialCamera(false)" style="padding: 0.2rem 0.6rem; border-radius: 6px; font-size: 0.72rem; font-weight: 800; cursor: pointer; background: #dc2626; color: #fff; border: 1px solid #f87171;">⏹️ Tắt Cam</button>
                  ${MaterialMgmtState.batchMode ? `
                    <button type="button" onclick="window.stopMaterialCamera(false)" style="padding: 0.2rem 0.6rem; border-radius: 6px; font-size: 0.72rem; font-weight: 800; cursor: pointer; background: #10b981; color: #0f172a; border: none;">✅ Xong (${MaterialMgmtState.batchCodes.length})</button>
                  ` : ''}
                </div>
              </div>
            </div>
          ` : ''}

          <div style="display: flex; flex-wrap: wrap; align-items: center; gap: 0.65rem; margin-bottom: 0.8rem;">
            <button type="button" id="matScanCameraBtn" onclick="window.startMaterialCamera()" style="display: inline-flex; align-items: center; justify-content: center; gap: 0.5rem; padding: 0.68rem 1.15rem; border-radius: 10px; font-size: 0.88rem; font-weight: 800; cursor: pointer; ${MaterialMgmtState.isCameraScanning ? 'background: linear-gradient(135deg, #dc2626, #b91c1c); color: #fff; border: 1px solid #f87171;' : 'background: linear-gradient(135deg, #10b981, #059669); color: #fff; border: 1px solid #34d399; box-shadow: 0 4px 14px rgba(16,185,129,0.3);'}">
              ${MaterialMgmtState.isCameraScanning ? '⏹️ Tắt Camera Quét' : '📷 Mở Camera Quét Mã QR'}
            </button>

            <button type="button" id="matBarcodeReaderToggleBtn" onclick="window.toggleMatBarcodeReader()" style="display: inline-flex; align-items: center; justify-content: center; gap: 0.45rem; padding: 0.68rem 1rem; border-radius: 10px; font-size: 0.85rem; font-weight: 800; cursor: pointer; ${MaterialMgmtState.isBarcodeReaderActive ? 'background: linear-gradient(135deg, #14b8a6, #0d9488); color: #022c22; border: 1.5px solid #5eead4; box-shadow: 0 4px 14px rgba(20, 184, 166, 0.4);' : 'background: rgba(20, 184, 166, 0.16); color: #5eead4; border: 1px solid rgba(45, 212, 191, 0.5);'}" title="Bật chế độ nhận mã QR/Barcode trực tiếp từ súng quét cầm tay USB / Bluetooth">
              🔫 ${MaterialMgmtState.isBarcodeReaderActive ? 'Barcode Reader: ĐANG BẬT' : 'Quét Bằng Barcode Reader'}
            </button>

            <button type="button" id="matBatchModeBtn" onclick="window.toggleMatBatchMode()" style="display: inline-flex; align-items: center; justify-content: center; gap: 0.45rem; padding: 0.68rem 0.95rem; border-radius: 10px; font-size: 0.84rem; font-weight: 800; cursor: pointer; ${MaterialMgmtState.batchMode ? 'background: linear-gradient(135deg, #d97706, #f59e0b); color: #0f172a; border: 1.5px solid #fde047; box-shadow: 0 4px 14px rgba(245,158,11,0.35);' : 'background: rgba(245, 158, 11, 0.14); color: #fbbf24; border: 1px solid rgba(245, 158, 11, 0.45);'}" title="Bật để quét liên tiếp nhiều mã QR (camera tự giữ mở) hoặc dán nhiều mã 1C cùng lúc">
              📦 Quét Nhiều Mã: ${MaterialMgmtState.batchMode ? `ĐANG BẬT (<span id="matLiveBatchCount">${MaterialMgmtState.batchCodes.length}</span>)` : 'TẮT'}
            </button>

            <button type="button" id="matMultiInputToggleBtn" onclick="window.toggleMatMultiInputBox()" style="display: inline-flex; align-items: center; justify-content: center; gap: 0.45rem; padding: 0.68rem 0.95rem; border-radius: 10px; font-size: 0.84rem; font-weight: 800; cursor: pointer; ${MaterialMgmtState.showMultiInputBox ? 'background: linear-gradient(135deg, #0284c7, #2563eb); color: #fff; border: 1.5px solid #38bdf8;' : 'background: rgba(6, 182, 212, 0.15); color: #22d3ee; border: 1px solid rgba(6, 182, 212, 0.45);'}" title="Mở ô dán nhiều mã 1C cùng lúc (copy nguyên cột từ Excel / Google Sheet)">
              📋 Nhập Nhiều Mã
            </button>

            <label style="display: inline-flex; align-items: center; justify-content: center; gap: 0.45rem; padding: 0.68rem 0.95rem; border-radius: 10px; font-size: 0.84rem; font-weight: 700; cursor: pointer; background: rgba(59, 130, 246, 0.16); color: #60a5fa; border: 1px solid rgba(59, 130, 246, 0.45);">
              📸 Chụp Ảnh QR
              <input type="file" accept="image/*" capture="environment" onchange="window.handleMaterialPhotoUpload(this)" style="display: none;" />
            </label>

            <label style="display: inline-flex; align-items: center; justify-content: center; gap: 0.45rem; padding: 0.68rem 0.95rem; border-radius: 10px; font-size: 0.84rem; font-weight: 700; cursor: pointer; background: rgba(168, 85, 247, 0.16); color: #c084fc; border: 1px solid rgba(168, 85, 247, 0.45);">
              🖼️ Chọn Ảnh Từ Thư Viện
              <input type="file" accept="image/*" multiple onchange="window.handleMaterialPhotoUpload(this)" style="display: none;" />
            </label>

            <div style="flex: 1; min-width: 240px; display: flex; gap: 0.45rem;">
              <input
                type="text"
                id="matSearchInput"
                value="${escapeHtml(MaterialMgmtState.query)}"
                oninput="window.handleMatQueryInput(this.value)"
                onkeydown="if(event.key==='Enter'){ event.preventDefault(); window.handleMaterialCodeScanned(this.value); }"
                placeholder="Nhập 1 hoặc nhiều Mã 1C (cách nhau dấu phẩy/khoảng trắng) / Tên NVL..."
                style="flex: 1; background: rgba(15, 23, 42, 0.92); border: 1px solid rgba(56, 189, 248, 0.45); border-radius: 10px; padding: 0.64rem 0.9rem; color: #f8fafc; font-size: 0.88rem; font-weight: 600;"
              />
              <button type="button" onclick="window.handleMaterialCodeScanned(document.getElementById('matSearchInput')?.value || '')" style="padding: 0.64rem 1rem; border-radius: 10px; font-size: 0.85rem; font-weight: 800; cursor: pointer; background: #0284c7; color: #fff; border: 1px solid #38bdf8; white-space: nowrap;">
                🔎 Tra cứu
              </button>
              ${MaterialMgmtState.query || MaterialMgmtState.selectedCode ? `
                <button type="button" onclick="window.clearMaterialLookup()" title="Xóa kết quả" style="padding: 0.64rem 0.78rem; border-radius: 10px; font-size: 0.84rem; font-weight: 700; cursor: pointer; background: rgba(239,68,68,0.15); color: #f87171; border: 1px solid rgba(239,68,68,0.35);">
                  ✕
                </button>
              ` : ''}
            </div>
          </div>

          <!-- KHUNG SÚNG QUÉT BARCODE / 2D QR READER (USB / BLUETOOTH HID) -->
          ${MaterialMgmtState.isBarcodeReaderActive ? `
            <div id="matBarcodeReaderPanel" onclick="if(event.target.tagName !== 'BUTTON' && event.target.tagName !== 'INPUT') { var el = document.getElementById('matBarcodeReaderInput'); if(el) el.focus(); }" style="margin-bottom: 0.85rem; background: linear-gradient(135deg, rgba(6, 78, 59, 0.34), rgba(15, 23, 42, 0.96)); border: 1.5px solid #2dd4bf; border-radius: 12px; padding: 0.85rem 1rem; box-shadow: 0 6px 20px rgba(20, 184, 166, 0.16);">
              <div style="display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 0.5rem; margin-bottom: 0.55rem;">
                <div style="display: flex; align-items: center; gap: 0.5rem; flex-wrap: wrap;">
                  <span class="pulse-dot" style="display: inline-block; width: 9px; height: 9px; border-radius: 50%; background: #34d399; box-shadow: 0 0 8px #34d399;"></span>
                  <span style="font-size: 0.84rem; font-weight: 900; color: #5eead4;">
                    🔫 BARCODE READER ĐANG SẴN SÀNG (${MaterialMgmtState.batchMode ? 'QUÉT NHIỀU MÃ LIÊN TỤC' : 'QUÉT 1 MÃ TRA CỨU NGAY'})
                  </span>
                  <span id="matBarcodeReaderFocusBadge" style="font-size: 0.7rem; font-weight: 800; padding: 0.14rem 0.48rem; border-radius: 999px; background: rgba(16, 185, 129, 0.25); color: #6ee7b7; border: 1px solid rgba(52, 211, 153, 0.5);">
                    🟢 Chống gõ dấu VN • Sẵn sàng
                  </span>
                  <span style="font-size: 0.72rem; font-weight: 800; padding: 0.14rem 0.5rem; border-radius: 999px; background: rgba(56, 189, 248, 0.18); color: #7dd3fc; border: 1px solid rgba(56, 189, 248, 0.4);">
                    Đã bắn: ${MaterialMgmtState.barcodeReaderCount || 0} mã
                  </span>
                </div>
                <div style="display: flex; align-items: center; gap: 0.4rem; flex-wrap: wrap;">
                  <button type="button" onclick="window.toggleMatBatchMode()" style="padding: 0.24rem 0.6rem; border-radius: 6px; font-size: 0.73rem; font-weight: 800; cursor: pointer; ${MaterialMgmtState.batchMode ? 'background: rgba(245, 158, 11, 0.26); color: #fde047; border: 1px solid #f59e0b;' : 'background: rgba(30, 41, 59, 0.9); color: #cbd5e1; border: 1px solid rgba(100, 116, 139, 0.5);'}">
                    ${MaterialMgmtState.batchMode ? '📦 Đang gộp Nhiều Mã (Bấm để đổi 1 mã)' : '📦 Bật Quét Nhiều Mã (Cộng dồn)'}
                  </button>
                  <button type="button" onclick="window.toggleMatBarcodeReader(false)" style="padding: 0.24rem 0.6rem; border-radius: 6px; font-size: 0.73rem; font-weight: 800; cursor: pointer; background: rgba(239, 68, 68, 0.2); color: #fca5a5; border: 1px solid rgba(239, 68, 68, 0.45);">
                    ✕ Tắt Barcode Reader
                  </button>
                </div>
              </div>
              <div style="display: flex; gap: 0.45rem; margin-bottom: 0.45rem;">
                <input
                  type="text"
                  id="matBarcodeReaderInput"
                  class="font-mono"
                  autocomplete="off"
                  autocorrect="off"
                  autocapitalize="off"
                  spellcheck="false"
                  placeholder="Bắn tia súng Barcode / 2D QR Reader vào tem linh kiện / NVL (hỗ trợ cả có/không Enter & chống Telex Mac)..."
                  onkeydown="window.handleMatBarcodeReaderKeyDown(event, this)"
                  oninput="window.handleMatBarcodeReaderTyping(this.value)"
                  onfocus="var b=document.getElementById('matBarcodeReaderFocusBadge'); if(b){ b.textContent='🟢 Focus OK • Chống gõ dấu VN'; b.style.color='#6ee7b7'; }"
                  onblur="var b=document.getElementById('matBarcodeReaderFocusBadge'); if(b){ b.textContent='🟡 Chế độ nghe toàn trang (Click ô để focus)'; b.style.color='#fde047'; }"
                  style="flex: 1; background: #020617; border: 2px solid #2dd4bf; border-radius: 9px; padding: 0.62rem 0.85rem; color: #5eead4; font-size: 0.92rem; font-weight: 800; outline: none; box-sizing: border-box;"
                />
                <button type="button" onclick="window.handleMatBarcodeReaderSubmit(document.getElementById('matBarcodeReaderInput')?.value || '')" style="flex-shrink: 0; padding: 0 1rem; border-radius: 9px; font-size: 0.83rem; font-weight: 900; cursor: pointer; background: #10b981; color: #022c22; border: none; white-space: nowrap;">
                  ⚡ Tra Cứu
                </button>
              </div>
              <div style="display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 0.45rem; font-size: 0.73rem; color: #94a3b8;">
                <span>💡 Hỗ trợ súng USB &amp; Bluetooth HID trên MacBook/Windows (tự chống Telex/Unikey). <span id="matBarcodeReaderLiveEcho" class="font-mono" style="color:#fde047; font-weight:800;"></span></span>
                ${MaterialMgmtState.barcodeReaderLastBanner ? `
                  <span id="matBarcodeReaderStatus" style="color: #6ee7b7; font-weight: 800;">
                    ${escapeHtml(MaterialMgmtState.barcodeReaderLastBanner)}
                  </span>
                ` : ''}
              </div>
            </div>
          ` : ''}

          <!-- Ô DÁN / NHẬP NHIỀU MÃ NVL CÙNG LÚC (COPY TỪ EXCEL / GOOGLE SHEET) -->
          ${MaterialMgmtState.showMultiInputBox ? `
            <div id="matMultiInputPanel" style="margin-bottom: 0.85rem; background: rgba(15, 23, 42, 0.9); border: 1.5px solid rgba(6, 182, 212, 0.5); border-radius: 12px; padding: 0.85rem 1rem;">
              <div style="display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 0.5rem; margin-bottom: 0.5rem;">
                <span style="font-size: 0.8rem; font-weight: 800; color: #22d3ee;">
                  📋 Nhập / Dán nhiều Mã 1C NVL cùng lúc (mỗi mã 1 dòng, hoặc cách nhau bằng dấu phẩy / dấu chấm phẩy / khoảng trắng):
                </span>
                <button type="button" onclick="window.toggleMatMultiInputBox()" style="background: transparent; border: none; color: #94a3b8; font-size: 0.76rem; cursor: pointer;">✕ Đóng</button>
              </div>
              <textarea
                id="matMultiTextarea"
                rows="4"
                oninput="window.MaterialMgmtState.multiInputText = this.value"
                placeholder="Ví dụ dán trực tiếp 1 cột mã từ Excel:&#10;000129738&#10;000003659&#10;000005279&#10;000034547"
                style="width: 100%; box-sizing: border-box; background: rgba(2, 6, 23, 0.85); border: 1px solid rgba(56, 189, 248, 0.45); border-radius: 8px; padding: 0.65rem 0.8rem; color: #f8fafc; font-family: 'JetBrains Mono', monospace; font-size: 0.84rem; resize: vertical; margin-bottom: 0.6rem;"
              >${escapeHtml(MaterialMgmtState.multiInputText)}</textarea>
              <div style="display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 0.5rem;">
                <div style="display: flex; flex-wrap: wrap; gap: 0.45rem;">
                  <button type="button" onclick="window.handleMatMultiInputSubmit(false)" style="padding: 0.5rem 1rem; border-radius: 8px; font-size: 0.82rem; font-weight: 800; cursor: pointer; background: linear-gradient(135deg, #0284c7, #2563eb); color: #fff; border: 1px solid #38bdf8;">
                    🔎 Tra Cứu Tất Cả Mã Vừa Nhập
                  </button>
                  <button type="button" onclick="window.handleMatMultiInputSubmit(true)" style="padding: 0.5rem 0.9rem; border-radius: 8px; font-size: 0.8rem; font-weight: 700; cursor: pointer; background: rgba(16, 185, 129, 0.16); color: #34d399; border: 1px solid rgba(16, 185, 129, 0.45);">
                    ➕ Thêm Vào Danh Sách Hiện Tại
                  </button>
                  <button type="button" onclick="window.clearMatMultiTextarea()" style="padding: 0.5rem 0.75rem; border-radius: 8px; font-size: 0.78rem; font-weight: 700; cursor: pointer; background: rgba(148,163,184,0.14); color: #cbd5e1; border: 1px solid rgba(148,163,184,0.3);">
                    Xóa ô nhập
                  </button>
                </div>
                ${MaterialMgmtState.multiNotFoundCodes && MaterialMgmtState.multiNotFoundCodes.length > 0 ? `
                  <div style="font-size: 0.74rem; color: #fca5a5;">
                    ⚠️ Không tìm thấy ${MaterialMgmtState.multiNotFoundCodes.length} mã: <code>${escapeHtml(MaterialMgmtState.multiNotFoundCodes.slice(0, 8).join(', '))}${MaterialMgmtState.multiNotFoundCodes.length > 8 ? '...' : ''}</code>
                  </div>
                ` : ''}
              </div>
            </div>
          ` : ''}

          <!-- LỊCH SỬ TRA CỨU GẦN ĐÂY -->
          ${MaterialMgmtState.recentScans.length > 0 ? `
            <div style="display: flex; flex-wrap: wrap; align-items: center; gap: 0.4rem;">
              <span style="font-size: 0.72rem; font-weight: 700; color: #94a3b8;">🕒 Quét gần đây:</span>
              ${MaterialMgmtState.recentScans.slice(0, 8).map(rc => `
                <button type="button" onclick="window.selectMaterialByCode('${escapeHtml(rc.code9)}')" title="${escapeHtml(rc.nomenclature)}" style="display: inline-flex; align-items: center; gap: 0.35rem; padding: 0.22rem 0.58rem; border-radius: 999px; font-size: 0.74rem; cursor: pointer; background: rgba(30, 41, 59, 0.85); color: #e2e8f0; border: 1px solid rgba(100, 116, 139, 0.4);">
                  <strong style="color: #60a5fa; font-family: 'JetBrains Mono', monospace;">${escapeHtml(rc.code9)}</strong>
                  <span style="max-width: 160px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: #cbd5e1;">${escapeHtml(rc.nomenclature)}</span>
                </button>
              `).join('')}
            </div>
          ` : ''}
        </div>

        <!-- BẢNG KẾT QUẢ HÀNG LOẠT (NHIỀU MÃ) -->
        ${batchTableHtml}

        <!-- KẾT QUẢ TRA CỨU CHI TIẾT -->
        ${resultHtml}
      </div>
    `;
  }

  // Handlers gắn lên window
  window.ensureMaterialIndex = ensureMaterialIndex;
  window.renderMaterialManagementView = renderMaterialManagementView;
  window.startMaterialCamera = startMaterialCamera;
  window.stopMaterialCamera = stopMaterialCamera;
  window.switchMaterialCamera = switchMaterialCamera;
  window.applyMatCameraZoom = applyMatCameraZoom;
  window.handleMaterialPhotoUpload = handleMaterialPhotoUpload;
  window.handleMaterialCodeScanned = handleMaterialCodeScanned;
  window.selectMaterialByCode = selectMaterialByCode;
  window.copyMaterialText = copyMaterialText;

  window.setMatSubFunc = function (subFunc) {
    const next = VALID_SUBFUNCS.includes(subFunc) ? subFunc : 'lookup';
    if (next !== 'lookup' && MaterialMgmtState.isCameraScanning) {
      stopMaterialCamera(false);
    }
    if (next !== 'visual_catalog' && typeof window.stopMatVisualCameras === 'function') {
      window.stopMatVisualCameras();
    }
    MaterialMgmtState.activeSubFunc = next;
    try {
      localStorage.setItem(SUBFUNC_STORAGE_KEY, next);
    } catch (e) {}
    renderMaterialManagementView();
  };

  window.handleMatQueryInput = function (val) {
    MaterialMgmtState.query = val;
    if (!val.trim()) {
      MaterialMgmtState.selectedCode = '';
      MaterialMgmtState.rawScannedText = '';
    } else {
      const exact = extractMaterialFromScan(val);
      if (exact && (normalize1CCode(val) === exact.normCode || pad1CCode9(val) === exact.code9)) {
        MaterialMgmtState.selectedCode = exact.normCode;
        MaterialMgmtState.rawScannedText = val.trim();
        MaterialMgmtState.stageFilter = 'ALL';
      } else {
        MaterialMgmtState.selectedCode = '';
      }
    }
    renderMaterialManagementView();
    const inp = document.getElementById('matSearchInput');
    if (inp) {
      inp.focus();
      try { inp.setSelectionRange(inp.value.length, inp.value.length); } catch (e) {}
    }
  };

  window.clearMaterialLookup = function () {
    MaterialMgmtState.query = '';
    MaterialMgmtState.rawScannedText = '';
    MaterialMgmtState.selectedCode = '';
    MaterialMgmtState.stageFilter = 'ALL';
    MaterialMgmtState.modelSearch = '';
    MaterialMgmtState.onlyActivePlanModels = false;
    MaterialMgmtState.showChildBom = false;
    renderMaterialManagementView();
  };

  window.setMatStageFilter = function (stg) {
    MaterialMgmtState.stageFilter = stg;
    renderMaterialManagementView();
  };

  window.handleMatModelSearchInput = function (val) {
    MaterialMgmtState.modelSearch = val;
    renderMaterialManagementView();
    const inp = document.getElementById('matModelSearchInput');
    if (inp) {
      inp.focus();
      try { inp.setSelectionRange(inp.value.length, inp.value.length); } catch (e) {}
    }
  };

  window.toggleMatOnlyActivePlan = function () {
    MaterialMgmtState.onlyActivePlanModels = !MaterialMgmtState.onlyActivePlanModels;
    renderMaterialManagementView();
  };

  window.toggleMatWarehouses = function () {
    MaterialMgmtState.showWarehousesExpanded = !MaterialMgmtState.showWarehousesExpanded;
    renderMaterialManagementView();
  };

  window.toggleMatChildBom = function () {
    MaterialMgmtState.showChildBom = !MaterialMgmtState.showChildBom;
    renderMaterialManagementView();
  };

  // ==========================================
  // HARDWARE BARCODE / 2D QR READER (USB / BLUETOOTH HID — MACOS / WIN)
  // ==========================================
  let _matBrController = null;

  function focusMatBarcodeReaderInput() {
    setTimeout(() => {
      if (!MaterialMgmtState.isBarcodeReaderActive || MaterialMgmtState.activeSubFunc !== 'lookup') return;
      const inp = document.getElementById('matBarcodeReaderInput');
      if (inp) {
        try {
          inp.focus({ preventScroll: true });
        } catch (e) {
          try { inp.focus(); } catch (e2) {}
        }
      }
    }, 35);
  }

  function processMatBarcodeCode(cleaned) {
    if (!cleaned) {
      focusMatBarcodeReaderInput();
      return;
    }

    ensureMaterialIndex();
    playMatBeep();

    const timeStr = new Date().toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
    MaterialMgmtState.barcodeReaderCount = (MaterialMgmtState.barcodeReaderCount || 0) + 1;
    MaterialMgmtState.barcodeReaderLastCode = cleaned;
    MaterialMgmtState.barcodeReaderLastTime = timeStr;

    if (MaterialMgmtState.batchMode) {
      const added = addScannedToBatch(cleaned, true);
      if (added) {
        MaterialMgmtState.barcodeReaderLastBanner = `✅ ${added.code9} — ${added.nomenclature} (Tổng ${MaterialMgmtState.batchCodes.length} mã • ${timeStr})`;
        if (window.showToast) {
          window.showToast('success', `🔫 +1 NVL [${added.code9}] ➔ Tổng danh sách: ${MaterialMgmtState.batchCodes.length} mã`);
        }
      } else {
        MaterialMgmtState.barcodeReaderLastBanner = `⚠️ Không tìm thấy mã 1C cho: ${cleaned} (${timeStr})`;
        if (window.showToast) {
          window.showToast('warning', `⚠️ Không tìm thấy mã 1C cho chuỗi vừa quét: ${cleaned}`);
        }
      }
      renderMaterialManagementView();
    } else {
      handleMaterialCodeScanned(cleaned);
      const selItem = MaterialMgmtState.selectedCode && MaterialMgmtState._materialMap
        ? MaterialMgmtState._materialMap.get(MaterialMgmtState.selectedCode)
        : null;
      MaterialMgmtState.barcodeReaderLastBanner = selItem
        ? `✅ Đã tra cứu ${selItem.code9} — ${selItem.nomenclature} (${timeStr})`
        : `🔎 Đã bắn: ${cleaned} (${timeStr})`;
      renderMaterialManagementView();
    }
    focusMatBarcodeReaderInput();
  }

  function getMatBrController() {
    if (!_matBrController && window.AjaxBarcodeReaderHelper && typeof window.AjaxBarcodeReaderHelper.createController === 'function') {
      _matBrController = window.AjaxBarcodeReaderHelper.createController({
        isActive: () => {
          if (!MaterialMgmtState.isBarcodeReaderActive || MaterialMgmtState.activeSubFunc !== 'lookup') return false;
          const tabEl = document.getElementById('tab-material-mgmt');
          return !!(tabEl && tabEl.classList.contains('active'));
        },
        getInputEl: () => document.getElementById('matBarcodeReaderInput'),
        onLiveEcho: (txt) => {
          const el = document.getElementById('matBarcodeReaderLiveEcho');
          if (el) el.textContent = txt ? `Đang nhận: "${txt}"` : '';
        },
        onSubmit: (cleaned) => processMatBarcodeCode(cleaned)
      });
    }
    return _matBrController;
  }

  window.toggleMatBarcodeReader = function (forceState) {
    const next = typeof forceState === 'boolean' ? forceState : !MaterialMgmtState.isBarcodeReaderActive;
    if (next && MaterialMgmtState.isCameraScanning) {
      stopMaterialCamera(true);
    }
    MaterialMgmtState.isBarcodeReaderActive = next;
    const ctrl = getMatBrController();
    if (ctrl) ctrl.clearTimers();
    renderMaterialManagementView();
    if (next) {
      focusMatBarcodeReaderInput();
      if (window.showToast) {
        window.showToast('success', '🔫 Đã bật chế độ Barcode Reader (Chống gõ dấu Mac/Win) — Sẵn sàng bắn mã NVL!');
      }
    }
  };

  window.handleMatBarcodeReaderKeyDown = function (e, inputEl) {
    const ctrl = getMatBrController();
    if (ctrl) {
      ctrl.handleInputKeyDown(e, inputEl);
    } else if (e && (e.key === 'Enter' || e.code === 'NumpadEnter' || e.key === 'Tab')) {
      e.preventDefault();
      window.handleMatBarcodeReaderSubmit(inputEl ? inputEl.value : '');
    }
  };

  window.handleMatBarcodeReaderTyping = function (val) {
    const ctrl = getMatBrController();
    if (ctrl) ctrl.handleInputTyping(val);
  };

  window.handleMatBarcodeReaderSubmit = function (rawVal) {
    const ctrl = getMatBrController();
    if (ctrl) {
      ctrl.submitNow(rawVal);
      return;
    }
    const cleaned = String(rawVal || '').replace(/[\r\n\t]+/g, '').trim();
    const inp = document.getElementById('matBarcodeReaderInput');
    if (inp) inp.value = '';
    processMatBarcodeCode(cleaned);
  };

  // Global HID Keyboard Wedge listener cho Tab Quản Lý NVL
  if (typeof document !== 'undefined' && !window.__matBarcodeWedgeBound) {
    window.__matBarcodeWedgeBound = true;
    document.addEventListener('keydown', (e) => {
      const ctrl = getMatBrController();
      if (ctrl) ctrl.handleGlobalKeyDown(e);
    }, true);
  }

  window.toggleMatBatchMode = function () {
    MaterialMgmtState.batchMode = !MaterialMgmtState.batchMode;
    MaterialMgmtState.batchLastBanner = '';
    if (MaterialMgmtState.batchMode && MaterialMgmtState.selectedCode && !MaterialMgmtState.batchCodes.includes(MaterialMgmtState.selectedCode)) {
      MaterialMgmtState.batchCodes.unshift(MaterialMgmtState.selectedCode);
    }
    if (window.showToast) {
      window.showToast('info', MaterialMgmtState.batchMode
        ? '📦 Đã bật chế độ Quét Nhiều Mã (Batch) — Camera / Barcode Reader sẽ cộng dồn liên tiếp nhiều mã!'
        : 'Đã tắt chế độ Quét Nhiều Mã.');
    }
    renderMaterialManagementView();
    if (MaterialMgmtState.isBarcodeReaderActive) {
      focusMatBarcodeReaderInput();
    }
  };

  window.removeMatFromBatch = function (normCode) {
    const target = normalize1CCode(normCode);
    MaterialMgmtState.batchCodes = (MaterialMgmtState.batchCodes || []).filter(c => c !== target);
    if (MaterialMgmtState.selectedCode === target) {
      MaterialMgmtState.selectedCode = MaterialMgmtState.batchCodes[0] || '';
    }
    renderMaterialManagementView();
  };

  window.clearMatBatchList = function () {
    MaterialMgmtState.batchCodes = [];
    MaterialMgmtState.batchLastBanner = '';
    MaterialMgmtState.multiNotFoundCodes = [];
    renderMaterialManagementView();
  };

  window.toggleMatMultiInputBox = function () {
    MaterialMgmtState.showMultiInputBox = !MaterialMgmtState.showMultiInputBox;
    renderMaterialManagementView();
    if (MaterialMgmtState.showMultiInputBox) {
      const ta = document.getElementById('matMultiTextarea');
      if (ta) ta.focus();
    }
  };

  window.clearMatMultiTextarea = function () {
    MaterialMgmtState.multiInputText = '';
    MaterialMgmtState.multiNotFoundCodes = [];
    renderMaterialManagementView();
    const ta = document.getElementById('matMultiTextarea');
    if (ta) ta.focus();
  };

  window.handleMatMultiInputSubmit = function (appendMode = false) {
    const ta = document.getElementById('matMultiTextarea');
    const raw = String((ta ? ta.value : MaterialMgmtState.multiInputText) || '').trim();
    MaterialMgmtState.multiInputText = raw;
    if (!raw) {
      if (window.showToast) window.showToast('warning', '⚠️ Vui lòng nhập hoặc dán ít nhất 1 mã 1C NVL!');
      return;
    }

    const tokens = raw
      .split(/[\r\n,;\t\s]+/)
      .map(x => x.trim())
      .filter(Boolean);

    if (!appendMode) {
      MaterialMgmtState.batchCodes = [];
    }
    MaterialMgmtState.batchMode = true;

    const foundList = [];
    const notFound = [];
    const seenNotFound = new Set();

    tokens.forEach(tok => {
      const match = extractMaterialFromScan(tok);
      if (match) {
        if (!MaterialMgmtState.batchCodes.includes(match.normCode)) {
          MaterialMgmtState.batchCodes.push(match.normCode);
        }
        foundList.push(match);
        saveRecentScan(match.code9, match.nomenclature);
      } else {
        const key = tok.toLowerCase();
        if (!seenNotFound.has(key)) {
          seenNotFound.add(key);
          notFound.push(tok);
        }
      }
    });

    MaterialMgmtState.multiNotFoundCodes = notFound;
    if (foundList.length > 0) {
      MaterialMgmtState.selectedCode = foundList[0].normCode;
      MaterialMgmtState.rawScannedText = foundList[0].code9;
      if (window.showToast) {
        window.showToast('success', `✅ Đã tra cứu ${foundList.length} mã NVL${notFound.length > 0 ? ` (${notFound.length} mã không khớp)` : ''}!`);
      }
    } else if (window.showToast) {
      window.showToast('warning', `🔍 Không tìm thấy mã 1C hợp lệ nào trong ${tokens.length} mục đã nhập.`);
    }

    renderMaterialManagementView();
  };

  window.copyMatBatchTable = function () {
    const matMap = ensureMaterialIndex();
    const entries = (MaterialMgmtState.batchCodes || []).map(c => matMap.get(c)).filter(Boolean);
    if (entries.length === 0) return;
    const header = ['STT', 'Mã 1C Code', 'Tên Nguyên Liệu (Nomenclature)', 'Công Đoạn', 'Tồn Kho Công Đoạn', 'Chi Tiết Kho Công Đoạn', 'Tổng Tồn 1C', 'Số Model Sử Dụng'].join('\t');
    const rows = entries.map((ent, idx) => {
      const whInfo = getStageWarehouseBreakdown(ent, 'ALL');
      const whDetail = whInfo.stageWhs.map(w => `${w.name}: ${w.qty}`).join('; ');
      return [
        idx + 1,
        ent.code9,
        ent.nomenclature || '',
        whInfo.targetStages.join(', '),
        whInfo.stageStockTotal,
        whDetail,
        whInfo.totalStock,
        ent.usages.length
      ].join('\t');
    });
    const tsv = [header, ...rows].join('\n');
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(tsv).then(() => {
        if (window.showToast) window.showToast('success', `📋 Đã copy bảng ${entries.length} mã NVL (dán trực tiếp vào Excel / Google Sheet)!`);
      }).catch(() => {});
    }
  };

  // Export helpers for automated verification
  window._MaterialMgmtHelpers = {
    ensureMaterialIndex,
    extractMaterialFromScan,
    searchMaterialSuggestions,
    getStageWarehouseBreakdown,
    normalize1CCode,
    pad1CCode9
  };
})();
