/* ==========================================================================
 * QUẢN LÝ NGUYÊN VẬT LIỆU — MỤC 3: TRA CỨU BOM THEO SPECIFICATION CODE
 * - Nhập mã Specification Code (hoặc tìm theo Tên Model 1C / Group Model)
 * - Tự động nạp dữ liệu BOM đầy đủ: Tên Model 1C, Công Đoạn, Workcell (WCA/WCB),
 *   danh sách SFG & Material, định mức Qty và tồn kho 1C thực tế.
 * - Hoàn toàn độc lập, không ảnh hưởng các mục 1 & 2 đã hoàn thiện.
 * ========================================================================== */

(function () {
  'use strict';

  const BOM_RECENT_KEY = 'AJAX_MAT_BOM_RECENT_V1';

  const BomLookupState = {
    query: '',
    selectedKey: '', // key in BOM_MASTER_DATA (normalized specCode)
    categoryFilter: 'ALL', // 'ALL' | 'SFG' | 'MATERIAL' | 'ZERO_STOCK'
    itemFilterQuery: '',
    recentSpecs: [],
    _indexBuilt: false,
    _bomList: [], // [{ bomKey, specCode, specCode9, productName, groupModel, stage, workcells, materials, sfgCount, matCount }]
    _bomByNorm: new Map()
  };

  window.MatBomLookupState = BomLookupState;

  try {
    const saved = JSON.parse(localStorage.getItem(BOM_RECENT_KEY) || '[]');
    if (Array.isArray(saved)) BomLookupState.recentSpecs = saved.slice(0, 10);
  } catch (e) {}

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

  function normalizeSpec(raw) {
    const s = String(raw == null ? '' : raw).trim();
    if (!s) return '';
    if (/^\d+$/.test(s)) return s.replace(/^0+/, '') || '0';
    return s.toUpperCase();
  }

  function padCode9(raw) {
    const norm = normalizeSpec(raw);
    if (!norm) return '';
    return /^\d+$/.test(norm) ? norm.padStart(9, '0') : norm;
  }

  function normalizeStageLabel(rawStage) {
    const s = String(rawStage || '').trim();
    if (!s) return 'KHÁC';
    const up = s.toUpperCase();
    if (up === 'ASSEMBLY') return 'ASSEMBLY';
    if (up === 'HARD TEST' || up === 'HARDTEST') return 'HARD TEST';
    if (up === 'SMD' || up === 'SMT') return 'SMD';
    if (up === 'DIP' || up === 'THT') return 'DIP';
    if (up === 'OPTICS ASM' || up === 'OPTICS') return 'OPTICS ASM';
    if (up === 'FOCUS') return 'FOCUS';
    if (up === 'LONG TEST' || up === 'LONGTEST') return 'LONG TEST';
    if (up === 'PKG' || up === 'PACKAGING') return 'PKG';
    if (up === 'COM PKG' || up === 'COMP PKG') return 'Com PKG';
    return s;
  }

  function getStageBadgeStyle(stage) {
    const up = String(stage || '').toUpperCase();
    if (up === 'ASSEMBLY') return 'background: rgba(59,130,246,0.18); color: #60a5fa; border: 1px solid rgba(59,130,246,0.45);';
    if (up === 'HARD TEST') return 'background: rgba(168,85,247,0.18); color: #c084fc; border: 1px solid rgba(168,85,247,0.45);';
    if (up === 'SMD') return 'background: rgba(245,158,11,0.18); color: #fbbf24; border: 1px solid rgba(245,158,11,0.45);';
    if (up === 'DIP' || up.startsWith('DIP')) return 'background: rgba(249,115,22,0.18); color: #fb923c; border: 1px solid rgba(249,115,22,0.45);';
    if (up === 'PKG' || up === 'COM PKG') return 'background: rgba(16,185,129,0.18); color: #34d399; border: 1px solid rgba(16,185,129,0.45);';
    if (up === 'OPTICS ASM' || up === 'FOCUS') return 'background: rgba(6,182,212,0.18); color: #22d3ee; border: 1px solid rgba(6,182,212,0.45);';
    return 'background: rgba(148,163,184,0.18); color: #cbd5e1; border: 1px solid rgba(148,163,184,0.35);';
  }

  function getWorkcellBadgeStyle(wc) {
    const up = String(wc || '').toUpperCase();
    if (up.includes('WCA')) return 'background: rgba(14,165,233,0.18); color: #38bdf8; border: 1px solid rgba(14,165,233,0.45);';
    if (up.includes('WCB')) return 'background: rgba(168,85,247,0.18); color: #c084fc; border: 1px solid rgba(168,85,247,0.45);';
    return 'background: rgba(100,116,139,0.18); color: #cbd5e1; border: 1px solid rgba(100,116,139,0.4);';
  }

  function buildMetaFromDataMass() {
    const metaBySpec = new Map();
    const metaByName = new Map();

    const sources = (window.DATAMASS_DATA_V01 && Array.isArray(window.DATAMASS_DATA_V01.items) && window.DATAMASS_DATA_V01.items.length > 0)
      ? window.DATAMASS_DATA_V01.items
      : ((window.AppStore && window.AppStore.dataMass && Array.isArray(window.AppStore.dataMass.items))
          ? window.AppStore.dataMass.items
          : ((window.DATAMASS_DATA && Array.isArray(window.DATAMASS_DATA.items)) ? window.DATAMASS_DATA.items : []));

    const getWcFn = (window.AppStore && typeof window.AppStore.getItemWorkcell === 'function')
      ? (it) => window.AppStore.getItemWorkcell(it)
      : null;
    const hasPos = (obj) => obj && Object.values(obj).some(v => parseFloat(v) > 0);

    const addMeta = (map, key, wcs, stg, grp, pName) => {
      if (!key) return;
      let rec = map.get(key);
      if (!rec) {
        rec = { workcells: new Set(), stages: new Set(), groupModel: '', productName1C: '' };
        map.set(key, rec);
      }
      (wcs || []).forEach(wc => {
        if (!wc) return;
        const cleanWc = String(wc).toUpperCase().replace(/\s+/g, '');
        if (cleanWc === 'A' || cleanWc === 'WCA' || cleanWc === 'WORKCELLA') rec.workcells.add('WCA');
        else if (cleanWc === 'B' || cleanWc === 'WCB' || cleanWc === 'WORKCELLB') rec.workcells.add('WCB');
        else if (cleanWc === 'WCAB') { rec.workcells.add('WCA'); rec.workcells.add('WCB'); }
        else if (cleanWc && cleanWc !== 'ALL' && cleanWc !== 'UNKNOWN') rec.workcells.add(String(wc).toUpperCase());
      });
      if (stg && stg !== 'KHÁC') rec.stages.add(stg);
      if (grp && !rec.groupModel) rec.groupModel = grp;
      if (pName && !rec.productName1C) rec.productName1C = pName;
    };

    sources.forEach(item => {
      if (!item || typeof item !== 'object') return;
      const specRaw = item.specCode || item.rawSpecCode || item.specificationCode || item.code1C || '';
      const normSpec = normalizeSpec(specRaw);
      const pName = String(item.productName1C || item.model1C || item.productName || '').trim();
      const nameKey = pName.toLowerCase();

      const wcs = [];
      const hasWca = item.wca && (hasPos(item.wca.plan) || hasPos(item.wca.fact) || hasPos(item.wca.planDay) || hasPos(item.wca.planNight) || hasPos(item.wca.factDay) || hasPos(item.wca.factNight));
      const hasWcb = item.wcb && (hasPos(item.wcb.plan) || hasPos(item.wcb.fact) || hasPos(item.wcb.planDay) || hasPos(item.wcb.planNight) || hasPos(item.wcb.factDay) || hasPos(item.wcb.factNight));
      if (hasWca) wcs.push('WCA');
      if (hasWcb) wcs.push('WCB');
      if (wcs.length === 0) {
        let wc = String(item.workcell || item.wc || item.factory || '').trim();
        if (!wc && getWcFn) {
          try { wc = String(getWcFn(item) || '').trim(); } catch (e) {}
        }
        if (wc) wcs.push(wc);
      }

      const stg = normalizeStageLabel(item.stage || item.process || '');
      const grp = String(item.groupModel || item.group || item.model || '').trim();

      if (normSpec) addMeta(metaBySpec, normSpec, wcs, stg, grp, pName);
      if (nameKey) addMeta(metaByName, nameKey, wcs, stg, grp, pName);
    });

    return { metaBySpec, metaByName };
  }

  function ensureBomIndex(forceRebuild = false) {
    const bomMaster = window.BOM_MASTER_DATA || {};
    const bomCount = Object.keys(bomMaster).length;
    const dmItemsLen = (window.DATAMASS_DATA_V01 && Array.isArray(window.DATAMASS_DATA_V01.items) ? window.DATAMASS_DATA_V01.items.length : 0)
      + (window.AppStore && window.AppStore.dataMass && Array.isArray(window.AppStore.dataMass.items) ? window.AppStore.dataMass.items.length : 0);
    if (BomLookupState._indexBuilt && !forceRebuild && BomLookupState._bomList.length === bomCount && bomCount > 0 && BomLookupState._lastDmLen === dmItemsLen) {
      return BomLookupState._bomList;
    }
    BomLookupState._lastDmLen = dmItemsLen;

    const { metaBySpec, metaByName } = buildMetaFromDataMass();
    const list = [];
    const byNorm = new Map();

    Object.keys(bomMaster).forEach(rawKey => {
      const b = bomMaster[rawKey];
      if (!b || typeof b !== 'object') return;

      const specRaw = b.specCode || b.productCode || rawKey;
      const normSpec = normalizeSpec(specRaw);
      const specCode9 = padCode9(normSpec);
      const productName = String(b.productName || b.nomenclature || rawKey).trim();
      const nameKey = productName.toLowerCase();
      const baseStage = normalizeStageLabel(b.stage || b.process || '');

      const meta = metaBySpec.get(normSpec) || metaByName.get(nameKey) || null;
      const workcells = meta ? Array.from(meta.workcells).sort() : [];
      const planStages = meta ? Array.from(meta.stages) : [];
      const groupModel = (meta && meta.groupModel) || String(b.groupModel || '').trim();

      const rawMats = Array.isArray(b.materials) ? b.materials : [];
      let sfgCount = 0;
      let matCount = 0;
      const materials = rawMats.map((m, idx) => {
        const mCode = String(m.materialCode || m.code || '').trim();
        const mNorm = normalizeSpec(mCode);
        const mCode9 = padCode9(mNorm);
        const mNomen = String(m.nomenclature || m.spec || '').trim();
        const catRaw = String(m.category || '').trim().toUpperCase();
        const isSfg = catRaw === 'SFG' || /^ajax\b/i.test(mNomen);
        if (isSfg) sfgCount++;
        else matCount++;
        return {
          stt: idx + 1,
          normCode: mNorm,
          code9: mCode9,
          nomenclature: mNomen,
          quantity: Number(m.quantity) || 0,
          isSfg,
          category: isSfg ? 'SFG' : 'Material',
          stage: normalizeStageLabel(m.stage || m.process || baseStage)
        };
      });

      const entry = {
        bomKey: rawKey,
        normSpec,
        specCode9,
        productName,
        groupModel,
        stage: baseStage,
        planStages,
        workcells,
        inActivePlan: Boolean(meta),
        materials,
        sfgCount,
        matCount,
        searchHay: `${normSpec} ${specCode9} ${productName} ${groupModel} ${baseStage} ${workcells.join(' ')}`.toLowerCase()
      };

      list.push(entry);
      if (normSpec && !byNorm.has(normSpec)) byNorm.set(normSpec, entry);
      if (rawKey && !byNorm.has(String(rawKey))) byNorm.set(String(rawKey), entry);
    });

    list.sort((a, b) => {
      if (a.inActivePlan !== b.inActivePlan) return a.inActivePlan ? -1 : 1;
      return a.specCode9.localeCompare(b.specCode9);
    });

    BomLookupState._bomList = list;
    BomLookupState._bomByNorm = byNorm;
    BomLookupState._indexBuilt = true;
    return list;
  }

  function lookup1CStock(normCode, targetStage) {
    const invMaster = window.INVENTORY_1C_MASTER_DATA || {};
    const code9 = padCode9(normCode);
    const rec = invMaster[code9] || invMaster[normCode] || null;
    if (!rec) return { total: 0, stageTotal: 0, hasRecord: false, whCount: 0 };

    const total = Number(rec.total) || 0;
    const whs = rec.warehouses && typeof rec.warehouses === 'object' ? Object.entries(rec.warehouses) : [];
    const up = String(targetStage || '').toUpperCase();
    let stageTotal = 0;
    let whCount = 0;
    whs.forEach(([wName, qty]) => {
      const q = Number(qty) || 0;
      if (q === 0) return;
      whCount++;
      if (/defect|disposal|shortage|surplus|rtv|lost|blocking|clarification|transit|samples/i.test(wName)) return;
      let match = false;
      if (up === 'ASSEMBLY' && /assembly/i.test(wName)) match = true;
      else if (up === 'HARD TEST' && /hard\s*test/i.test(wName)) match = true;
      else if (up === 'LONG TEST' && /long\s*test/i.test(wName)) match = true;
      else if (up === 'SMD' && /\bsmt\b|\bsmd\b/i.test(wName)) match = true;
      else if ((up === 'DIP' || up.startsWith('DIP')) && /\btht\b|\bdip\b/i.test(wName)) match = true;
      else if ((up === 'PKG' || up === 'COM PKG') && /\bpkg\b|pack/i.test(wName)) match = true;
      else if ((up === 'OPTICS ASM' || up === 'FOCUS') && /optics|focus|assembly|hard\s*test/i.test(wName)) match = true;
      if (match && q > 0) stageTotal += q;
    });

    return { total, stageTotal, hasRecord: true, whCount };
  }

  function saveRecentSpec(entry) {
    if (!entry || !entry.normSpec) return;
    const list = BomLookupState.recentSpecs.filter(x => x && x.normSpec !== entry.normSpec);
    list.unshift({
      normSpec: entry.normSpec,
      specCode9: entry.specCode9,
      productName: entry.productName,
      stage: entry.stage
    });
    BomLookupState.recentSpecs = list.slice(0, 10);
    try {
      localStorage.setItem(BOM_RECENT_KEY, JSON.stringify(BomLookupState.recentSpecs));
    } catch (e) {}
  }

  function searchBomSuggestions(query, limit = 15) {
    const q = String(query || '').trim();
    if (!q) return [];
    const list = ensureBomIndex();
    const qNorm = normalizeSpec(q);
    const qLow = q.toLowerCase();

    const exact = [];
    const starts = [];
    const contains = [];

    for (let i = 0; i < list.length; i++) {
      const e = list[i];
      if (e.normSpec === qNorm || e.specCode9 === q || e.specCode9 === padCode9(qNorm)) {
        exact.push(e);
      } else if (e.normSpec.startsWith(qNorm) || e.specCode9.includes(qNorm)) {
        starts.push(e);
      } else if (e.searchHay.includes(qLow)) {
        contains.push(e);
      }
      if (exact.length + starts.length + contains.length >= limit * 3) break;
    }

    return [...exact, ...starts, ...contains].slice(0, limit);
  }

  function hasVisualPhoto(normCode) {
    try {
      if (window.MatVisualCatalog && typeof window.MatVisualCatalog.getPhotoCount === 'function') {
        return window.MatVisualCatalog.getPhotoCount(normCode) > 0;
      }
    } catch (e) {}
    return false;
  }

  function renderMaterialBomLookupSection(subTabBarHtml) {
    const bomList = ensureBomIndex();
    const selected = BomLookupState.selectedKey
      ? (BomLookupState._bomByNorm.get(BomLookupState.selectedKey) || BomLookupState._bomByNorm.get(normalizeSpec(BomLookupState.selectedKey)))
      : null;

    const showSuggestions = !selected && BomLookupState.query.trim().length >= 1;
    const suggestions = showSuggestions ? searchBomSuggestions(BomLookupState.query, 15) : [];

    // Bảng BOM chi tiết nếu đã chọn 1 Specification Code
    let detailHtml = '';
    if (selected) {
      const stageBadge = getStageBadgeStyle(selected.stage);
      const wcBadgesHtml = selected.workcells.length > 0
        ? selected.workcells.map(wc => `<span style="${getWorkcellBadgeStyle(wc)} padding: 0.22rem 0.65rem; border-radius: 999px; font-size: 0.78rem; font-weight: 800;">🏭 ${escapeHtml(wc)}</span>`).join(' ')
        : `<span style="background: rgba(100,116,139,0.16); color: #94a3b8; border: 1px dashed rgba(148,163,184,0.4); padding: 0.22rem 0.65rem; border-radius: 999px; font-size: 0.76rem; font-weight: 700;">Chưa gắn Workcell trong KH tuần</span>`;

      const enrichedRows = selected.materials.map(m => {
        const stk = lookup1CStock(m.normCode, selected.stage);
        return { ...m, stockTotal: stk.total, stockStage: stk.stageTotal, hasPhoto: hasVisualPhoto(m.normCode) };
      });

      const zeroStockCount = enrichedRows.filter(r => r.stockTotal <= 0).length;
      const inStockCount = enrichedRows.length - zeroStockCount;

      const fCat = BomLookupState.categoryFilter;
      const fQ = BomLookupState.itemFilterQuery.trim().toLowerCase();
      const filteredRows = enrichedRows.filter(r => {
        if (fCat === 'SFG' && !r.isSfg) return false;
        if (fCat === 'MATERIAL' && r.isSfg) return false;
        if (fCat === 'ZERO_STOCK' && r.stockTotal > 0) return false;
        if (fQ) {
          const hay = `${r.code9} ${r.normCode} ${r.nomenclature} ${r.category}`.toLowerCase();
          if (!hay.includes(fQ)) return false;
        }
        return true;
      });

      const filterBtn = (key, label, count) => {
        const active = fCat === key;
        return `<button type="button" onclick="window.setMatBomCategoryFilter('${key}')" style="padding: 0.34rem 0.7rem; border-radius: 8px; font-size: 0.76rem; font-weight: 800; cursor: pointer; ${active ? 'background: #0284c7; color: #fff; border: 1px solid #38bdf8;' : 'background: rgba(30,41,59,0.85); color: #cbd5e1; border: 1px solid rgba(100,116,139,0.4);'}">${label} (${count})</button>`;
      };

      detailHtml = `
        <div id="matBomResultCard" data-fs-section="Tra cứu BOM — ${escapeHtml(selected.specCode9)}" style="background: linear-gradient(135deg, rgba(15, 23, 42, 0.97), rgba(30, 41, 59, 0.92)); border: 1.5px solid rgba(56, 189, 248, 0.45); border-radius: 14px; padding: 1.1rem 1.2rem; box-shadow: 0 10px 28px rgba(0,0,0,0.3);">
          <!-- HEADER THÔNG TIN SPECIFICATION CODE -->
          <div style="display: flex; flex-wrap: wrap; align-items: flex-start; justify-content: space-between; gap: 0.85rem; padding-bottom: 0.9rem; margin-bottom: 0.9rem; border-bottom: 1px solid rgba(71, 85, 105, 0.55);">
            <div style="flex: 1 1 480px; min-width: 260px;">
              <div style="display: flex; flex-wrap: wrap; align-items: center; gap: 0.5rem; margin-bottom: 0.45rem;">
                <span style="background: rgba(56,189,248,0.18); color: #38bdf8; border: 1px solid rgba(56,189,248,0.5); padding: 0.24rem 0.7rem; border-radius: 8px; font-family: monospace; font-size: 0.92rem; font-weight: 900;">
                  Spec Code: ${escapeHtml(selected.specCode9)}
                </span>
                <span style="${stageBadge} padding: 0.24rem 0.65rem; border-radius: 999px; font-size: 0.78rem; font-weight: 800;">
                  ⚙️ Công Đoạn: ${escapeHtml(selected.stage)}
                </span>
                ${wcBadgesHtml}
                ${selected.groupModel ? `<span style="background: rgba(245,158,11,0.16); color: #fbbf24; border: 1px solid rgba(245,158,11,0.4); padding: 0.22rem 0.65rem; border-radius: 999px; font-size: 0.76rem; font-weight: 800;">📦 Group: ${escapeHtml(selected.groupModel)}</span>` : ''}
              </div>
              <div style="font-size: 1.1rem; font-weight: 900; color: #f8fafc; line-height: 1.35;">
                ${escapeHtml(selected.productName)}
              </div>
              <div style="font-size: 0.76rem; color: #94a3b8; margin-top: 0.25rem;">
                Tên Model 1C chuẩn từ Sheet <strong>BOM-Plan</strong> • Gồm <strong style="color:#fbbf24;">${selected.sfgCount} SFG</strong> &amp; <strong style="color:#38bdf8;">${selected.matCount} Material</strong> (Tổng <strong>${enrichedRows.length}</strong> mã định mức)
              </div>
            </div>

            <div style="display: flex; flex-wrap: wrap; align-items: center; gap: 0.45rem;">
              <button type="button" onclick="window.copyMatBomTable()" style="padding: 0.44rem 0.85rem; border-radius: 9px; font-size: 0.79rem; font-weight: 800; cursor: pointer; background: rgba(16,185,129,0.18); color: #34d399; border: 1px solid rgba(16,185,129,0.48);">
                📋 Copy BOM (Google Sheet)
              </button>
              <button type="button" onclick="window.toggleGlobalSectionFullscreen('matBomResultCard', 'Tra cứu BOM — ${escapeHtml(selected.specCode9)}')" style="padding: 0.44rem 0.85rem; border-radius: 9px; font-size: 0.79rem; font-weight: 800; cursor: pointer; background: rgba(245,158,11,0.16); color: #fbbf24; border: 1px solid rgba(245,158,11,0.48);">
                ⛶ Mở rộng toàn màn hình
              </button>
              <button type="button" onclick="window.clearMatBomSelection()" style="padding: 0.44rem 0.8rem; border-radius: 9px; font-size: 0.79rem; font-weight: 800; cursor: pointer; background: rgba(100,116,139,0.2); color: #cbd5e1; border: 1px solid rgba(100,116,139,0.45);">
                ✕ Tra mã khác
              </button>
            </div>
          </div>

          <!-- THẺ TÓM TẮT NHANH -->
          <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(175px, 1fr)); gap: 0.65rem; margin-bottom: 0.9rem;">
            <div style="background: rgba(15,23,42,0.75); border: 1px solid rgba(56,189,248,0.3); border-radius: 10px; padding: 0.65rem 0.85rem;">
              <div style="font-size: 0.71rem; color: #94a3b8; font-weight: 700; text-transform: uppercase;">Tên Model 1C</div>
              <div style="font-size: 0.85rem; font-weight: 800; color: #f8fafc; margin-top: 0.2rem; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;" title="${escapeHtml(selected.productName)}">${escapeHtml(selected.productName)}</div>
            </div>
            <div style="background: rgba(15,23,42,0.75); border: 1px solid rgba(168,85,247,0.3); border-radius: 10px; padding: 0.65rem 0.85rem;">
              <div style="font-size: 0.71rem; color: #94a3b8; font-weight: 700; text-transform: uppercase;">Công Đoạn / Workcell</div>
              <div style="font-size: 0.88rem; font-weight: 800; color: #c084fc; margin-top: 0.2rem;">${escapeHtml(selected.stage)} • ${selected.workcells.length > 0 ? escapeHtml(selected.workcells.join(' / ')) : 'Chưa gán WC'}</div>
            </div>
            <div style="background: rgba(15,23,42,0.75); border: 1px solid rgba(16,185,129,0.3); border-radius: 10px; padding: 0.65rem 0.85rem;">
              <div style="font-size: 0.71rem; color: #94a3b8; font-weight: 700; text-transform: uppercase;">Mã BOM Có Tồn 1C</div>
              <div style="font-size: 1.05rem; font-weight: 900; color: #34d399; margin-top: 0.15rem;">${inStockCount} / ${enrichedRows.length} mã</div>
            </div>
            <div style="background: rgba(15,23,42,0.75); border: 1px solid rgba(239,68,68,0.35); border-radius: 10px; padding: 0.65rem 0.85rem;">
              <div style="font-size: 0.71rem; color: #94a3b8; font-weight: 700; text-transform: uppercase;">Mã Tồn 1C = 0</div>
              <div style="font-size: 1.05rem; font-weight: 900; color: ${zeroStockCount > 0 ? '#f87171' : '#34d399'}; margin-top: 0.15rem;">${zeroStockCount} mã</div>
            </div>
          </div>

          <!-- BỘ LỌC TRONG BẢNG BOM -->
          <div style="display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 0.6rem; margin-bottom: 0.75rem;">
            <div style="display: flex; flex-wrap: wrap; gap: 0.4rem;">
              ${filterBtn('ALL', 'Tất cả', enrichedRows.length)}
              ${filterBtn('SFG', '⭐ SFG', selected.sfgCount)}
              ${filterBtn('MATERIAL', '🧱 Material', selected.matCount)}
              ${filterBtn('ZERO_STOCK', '⚠️ Tồn 1C = 0', zeroStockCount)}
            </div>
            <input
              type="text"
              id="matBomInnerFilterInput"
              value="${escapeHtml(BomLookupState.itemFilterQuery)}"
              oninput="window.handleMatBomInnerFilter(this.value)"
              placeholder="🔍 Lọc nhanh mã 1C hoặc tên linh kiện trong BOM..."
              style="background: rgba(15,23,42,0.92); border: 1px solid rgba(100,116,139,0.5); border-radius: 8px; padding: 0.38rem 0.75rem; color: #f8fafc; font-size: 0.8rem; min-width: 240px; flex: 0 1 320px;"
            />
          </div>

          <!-- BẢNG CHI TIẾT BOM -->
          <div style="overflow-x: auto; border: 1px solid rgba(51,65,85,0.8); border-radius: 10px;">
            <table id="matBomDetailTable" style="width: 100%; border-collapse: collapse; font-size: 0.81rem;">
              <thead>
                <tr style="background: rgba(30,41,59,0.98);">
                  <th style="padding: 0.58rem 0.55rem; text-align: center; color: #94a3b8; border-bottom: 1px solid rgba(71,85,105,0.6); width: 46px;">STT</th>
                  <th style="padding: 0.58rem 0.6rem; text-align: center; color: #f8fafc; border-bottom: 1px solid rgba(71,85,105,0.6); width: 88px;">Loại</th>
                  <th style="padding: 0.58rem 0.65rem; text-align: left; color: #38bdf8; border-bottom: 1px solid rgba(71,85,105,0.6); width: 122px;">Mã 1C Code</th>
                  <th style="padding: 0.58rem 0.7rem; text-align: left; color: #f8fafc; border-bottom: 1px solid rgba(71,85,105,0.6); min-width: 260px;">Tên Nguyên Vật Liệu / SFG (Nomenclature)</th>
                  <th style="padding: 0.58rem 0.6rem; text-align: center; color: #c084fc; border-bottom: 1px solid rgba(71,85,105,0.6); width: 105px;">Công Đoạn</th>
                  <th style="padding: 0.58rem 0.65rem; text-align: right; color: #fbbf24; border-bottom: 1px solid rgba(71,85,105,0.6); width: 105px;">Định Mức (Qty)</th>
                  <th style="padding: 0.58rem 0.65rem; text-align: right; color: #34d399; border-bottom: 1px solid rgba(71,85,105,0.6); width: 125px;">Tồn Kho CĐ</th>
                  <th style="padding: 0.58rem 0.65rem; text-align: right; color: #93c5fd; border-bottom: 1px solid rgba(71,85,105,0.6); width: 120px;">Tổng Tồn 1C</th>
                  <th style="padding: 0.58rem 0.6rem; text-align: center; color: #94a3b8; border-bottom: 1px solid rgba(71,85,105,0.6); width: 150px;">Tra cứu nhanh</th>
                </tr>
              </thead>
              <tbody>
                ${filteredRows.length === 0 ? `
                  <tr><td colspan="9" style="padding: 1.5rem; text-align: center; color: #94a3b8;">Không có dòng BOM nào khớp bộ lọc.</td></tr>
                ` : filteredRows.map((r, idx) => `
                  <tr style="border-bottom: 1px solid rgba(51,65,85,0.45); background: ${r.isSfg ? 'rgba(245,158,11,0.08)' : (idx % 2 === 0 ? 'rgba(15,23,42,0.52)' : 'rgba(30,41,59,0.3)')};">
                    <td style="padding: 0.52rem 0.55rem; text-align: center; color: #94a3b8;">${r.stt}</td>
                    <td style="padding: 0.52rem 0.6rem; text-align: center;">
                      <span style="padding: 0.16rem 0.5rem; border-radius: 6px; font-size: 0.72rem; font-weight: 800; ${r.isSfg ? 'background: rgba(245,158,11,0.22); color: #fbbf24; border: 1px solid rgba(245,158,11,0.5);' : 'background: rgba(59,130,246,0.16); color: #60a5fa; border: 1px solid rgba(59,130,246,0.35);'}">
                        ${r.isSfg ? '⭐ SFG' : 'Material'}
                      </span>
                    </td>
                    <td style="padding: 0.52rem 0.65rem; font-family: monospace; font-weight: 800; color: #38bdf8;">${escapeHtml(r.code9)}</td>
                    <td style="padding: 0.52rem 0.7rem; color: ${r.isSfg ? '#fef3c7' : '#e2e8f0'}; font-weight: ${r.isSfg ? '700' : '500'};">
                      ${escapeHtml(r.nomenclature)}
                      ${r.hasPhoto ? `<span style="margin-left: 0.35rem; background: rgba(16,185,129,0.18); color: #34d399; border: 1px solid rgba(16,185,129,0.4); padding: 0.08rem 0.4rem; border-radius: 999px; font-size: 0.68rem; font-weight: 800;">📸 Có ảnh</span>` : ''}
                    </td>
                    <td style="padding: 0.52rem 0.6rem; text-align: center;">
                      <span style="${getStageBadgeStyle(r.stage)} padding: 0.14rem 0.48rem; border-radius: 999px; font-size: 0.71rem; font-weight: 700;">${escapeHtml(r.stage)}</span>
                    </td>
                    <td style="padding: 0.52rem 0.65rem; text-align: right; font-weight: 800; color: #fbbf24; font-family: monospace;">${formatNumber(r.quantity)}</td>
                    <td style="padding: 0.52rem 0.65rem; text-align: right; font-weight: 800; color: ${r.stockStage > 0 ? '#34d399' : '#64748b'}; font-family: monospace;">${formatNumber(r.stockStage)}</td>
                    <td style="padding: 0.52rem 0.65rem; text-align: right; font-weight: 800; color: ${r.stockTotal > 0 ? '#93c5fd' : '#f87171'}; font-family: monospace;">${formatNumber(r.stockTotal)}</td>
                    <td style="padding: 0.52rem 0.55rem; text-align: center; white-space: nowrap;">
                      <button type="button" onclick="window.jumpFromBomToMatLookup('${escapeHtml(r.normCode)}')" title="Tra cứu NVL tại Mục 1" style="padding: 0.22rem 0.48rem; border-radius: 6px; font-size: 0.71rem; font-weight: 700; cursor: pointer; background: rgba(56,189,248,0.16); color: #38bdf8; border: 1px solid rgba(56,189,248,0.4); margin-right: 0.25rem;">
                        🔍 NVL
                      </button>
                      <button type="button" onclick="window.jumpFromBomToVisualCatalog('${escapeHtml(r.normCode)}')" title="Xem / Gắn ảnh thực tế tại Mục 4" style="padding: 0.22rem 0.48rem; border-radius: 6px; font-size: 0.71rem; font-weight: 700; cursor: pointer; background: rgba(16,185,129,0.16); color: #34d399; border: 1px solid rgba(16,185,129,0.4);">
                        📸 Ảnh
                      </button>
                    </td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>
        </div>
      `;
    }

    return `
      <div style="width: 100%; max-width: 100%; margin: 0; padding: 0.2rem 0 2.2rem 0;">
        ${subTabBarHtml}

        <!-- KHUNG NHẬP SPECIFICATION CODE TRA CỨU BOM -->
        <div style="background: linear-gradient(135deg, rgba(15, 23, 42, 0.96), rgba(30, 41, 59, 0.92)); border: 1px solid rgba(56, 189, 248, 0.35); border-radius: 14px; padding: 1.05rem 1.2rem; margin-bottom: 1rem;">
          <div style="display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 0.65rem; margin-bottom: 0.8rem;">
            <div>
              <div style="font-size: 1.02rem; font-weight: 900; color: #38bdf8;">
                📋 TRA CỨU BOM THEO SPECIFICATION CODE
              </div>
              <div style="font-size: 0.77rem; color: #94a3b8; margin-top: 0.15rem;">
                Nhập mã <strong>Specification Code</strong> (VD: <code>62000</code>, <code>000062000</code>) hoặc tên Model 1C để tải ngay <strong>BOM đầy đủ</strong>, <strong>Tên Model 1C</strong>, <strong>Công Đoạn</strong> &amp; <strong>Workcell</strong>.
              </div>
            </div>
            <span style="background: rgba(56,189,248,0.14); color: #38bdf8; border: 1px solid rgba(56,189,248,0.35); padding: 0.28rem 0.7rem; border-radius: 999px; font-size: 0.75rem; font-weight: 800;">
              📋 ${formatNumber(bomList.length)} Specification Code khả dụng
            </span>
          </div>

          <div style="display: flex; flex-wrap: wrap; gap: 0.55rem; align-items: center;">
            <input
              type="text"
              id="matBomSpecInput"
              value="${escapeHtml(BomLookupState.query)}"
              oninput="window.handleMatBomQueryInput(this.value)"
              onkeydown="if (event.key === 'Enter') { event.preventDefault(); window.submitMatBomLookup(); }"
              placeholder="🔎 Nhập Specification Code (VD: 62000, 000062000) hoặc Tên Model 1C..."
              style="flex: 1 1 340px; min-width: 240px; background: rgba(15,23,42,0.95); border: 1.5px solid rgba(56,189,248,0.5); border-radius: 10px; padding: 0.62rem 0.9rem; color: #f8fafc; font-size: 0.9rem; font-weight: 700;"
            />
            <button type="button" onclick="window.submitMatBomLookup()" style="padding: 0.62rem 1.2rem; border-radius: 10px; font-size: 0.86rem; font-weight: 800; cursor: pointer; background: linear-gradient(135deg, #0284c7, #2563eb); color: #fff; border: 1px solid #38bdf8;">
              🔍 Tra Cứu BOM
            </button>
            ${BomLookupState.query || selected ? `
              <button type="button" onclick="window.clearMatBomSelection()" style="padding: 0.62rem 0.95rem; border-radius: 10px; font-size: 0.84rem; font-weight: 700; cursor: pointer; background: rgba(51,65,85,0.85); color: #cbd5e1; border: 1px solid rgba(100,116,139,0.5);">
                ↺ Xóa
              </button>
            ` : ''}
          </div>

          <!-- GỢI Ý TÌM KIẾM TỨC THÌ -->
          ${suggestions.length > 0 ? `
            <div style="margin-top: 0.7rem; background: rgba(15,23,42,0.96); border: 1px solid rgba(56,189,248,0.4); border-radius: 10px; overflow: hidden;">
              <div style="padding: 0.42rem 0.75rem; background: rgba(30,41,59,0.9); font-size: 0.73rem; font-weight: 800; color: #94a3b8;">
                Gợi ý khớp (${suggestions.length} kết quả) — Bấm chọn để mở BOM chi tiết:
              </div>
              <div style="max-height: 290px; overflow-y: auto;">
                ${suggestions.map(s => `
                  <button type="button" onclick="window.selectMatBomBySpec('${escapeHtml(s.normSpec)}')" style="width: 100%; text-align: left; display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 0.5rem; padding: 0.55rem 0.8rem; background: transparent; border: none; border-bottom: 1px solid rgba(51,65,85,0.45); color: #f8fafc; cursor: pointer;">
                    <div style="display: flex; flex-wrap: wrap; align-items: center; gap: 0.45rem;">
                      <span style="font-family: monospace; font-weight: 900; color: #38bdf8; background: rgba(56,189,248,0.14); padding: 0.14rem 0.48rem; border-radius: 6px;">${escapeHtml(s.specCode9)}</span>
                      <span style="font-weight: 700; font-size: 0.83rem;">${escapeHtml(s.productName)}</span>
                    </div>
                    <div style="display: flex; flex-wrap: wrap; align-items: center; gap: 0.35rem; font-size: 0.72rem;">
                      <span style="${getStageBadgeStyle(s.stage)} padding: 0.12rem 0.45rem; border-radius: 999px; font-weight: 700;">${escapeHtml(s.stage)}</span>
                      ${s.workcells.map(wc => `<span style="${getWorkcellBadgeStyle(wc)} padding: 0.12rem 0.45rem; border-radius: 999px; font-weight: 800;">${escapeHtml(wc)}</span>`).join('')}
                      <span style="color: #94a3b8;">${s.materials.length} mã BOM</span>
                    </div>
                  </button>
                `).join('')}
              </div>
            </div>
          ` : (showSuggestions ? `
            <div style="margin-top: 0.65rem; padding: 0.7rem 0.9rem; border-radius: 9px; background: rgba(239,68,68,0.12); border: 1px solid rgba(239,68,68,0.35); color: #fca5a5; font-size: 0.8rem;">
              Không tìm thấy Specification Code hoặc Model nào khớp với "<strong>${escapeHtml(BomLookupState.query)}</strong>" trong dữ liệu BOM-Plan.
            </div>
          ` : '')}

          <!-- TRA CỨU GẦN ĐÂY -->
          ${!selected && BomLookupState.recentSpecs.length > 0 ? `
            <div style="margin-top: 0.8rem; display: flex; flex-wrap: wrap; align-items: center; gap: 0.4rem;">
              <span style="font-size: 0.74rem; color: #94a3b8; font-weight: 700;">🕒 Tra gần đây:</span>
              ${BomLookupState.recentSpecs.map(rc => `
                <button type="button" onclick="window.selectMatBomBySpec('${escapeHtml(rc.normSpec)}')" style="padding: 0.24rem 0.6rem; border-radius: 999px; font-size: 0.74rem; font-weight: 700; cursor: pointer; background: rgba(30,41,59,0.9); color: #e2e8f0; border: 1px solid rgba(71,85,105,0.6);">
                  <span style="color:#38bdf8; font-family:monospace;">${escapeHtml(rc.specCode9)}</span> • ${escapeHtml((rc.productName || '').slice(0, 34))}${(rc.productName || '').length > 34 ? '…' : ''}
                </button>
              `).join('')}
            </div>
          ` : ''}
        </div>

        ${detailHtml || `
          <div style="background: rgba(15,23,42,0.72); border: 1px dashed rgba(71,85,105,0.65); border-radius: 14px; padding: 2rem 1.2rem; text-align: center; color: #94a3b8;">
            <div style="font-size: 2rem; margin-bottom: 0.4rem;">📋</div>
            <div style="font-size: 0.94rem; font-weight: 800; color: #e2e8f0; margin-bottom: 0.3rem;">Nhập mã Specification Code ở ô trên để xem BOM đầy đủ</div>
            <div style="font-size: 0.8rem;">Hiển thị đầy đủ <strong>Tên Model 1C</strong>, <strong>Công Đoạn</strong>, <strong>Workcell (WCA / WCB)</strong>, định mức linh kiện SFG/Material và tồn kho 1C thực tế.</div>
          </div>
        `}
      </div>
    `;
  }

  window.renderMaterialBomLookupSection = renderMaterialBomLookupSection;

  window.handleMatBomQueryInput = function (val) {
    BomLookupState.query = val || '';
    if (BomLookupState.selectedKey) {
      const sel = BomLookupState._bomByNorm.get(BomLookupState.selectedKey);
      if (!sel || (normalizeSpec(val) !== sel.normSpec && val.trim() !== sel.specCode9)) {
        BomLookupState.selectedKey = '';
      }
    }
    if (typeof window.renderMaterialManagementView === 'function') {
      window.renderMaterialManagementView();
    }
    const inp = document.getElementById('matBomSpecInput');
    if (inp) {
      inp.focus();
      try { inp.setSelectionRange(inp.value.length, inp.value.length); } catch (e) {}
    }
  };

  window.selectMatBomBySpec = function (normSpec) {
    ensureBomIndex();
    const norm = normalizeSpec(normSpec);
    const entry = BomLookupState._bomByNorm.get(norm) || BomLookupState._bomByNorm.get(String(normSpec));
    if (!entry) return;
    BomLookupState.selectedKey = entry.normSpec;
    BomLookupState.query = entry.specCode9;
    BomLookupState.categoryFilter = 'ALL';
    BomLookupState.itemFilterQuery = '';
    saveRecentSpec(entry);
    if (typeof window.renderMaterialManagementView === 'function') {
      window.renderMaterialManagementView();
    }
  };

  window.submitMatBomLookup = function () {
    const q = BomLookupState.query.trim();
    if (!q) return;
    ensureBomIndex();
    const norm = normalizeSpec(q);
    const exact = BomLookupState._bomByNorm.get(norm) || BomLookupState._bomByNorm.get(q);
    if (exact) {
      window.selectMatBomBySpec(exact.normSpec);
      return;
    }
    const suggestions = searchBomSuggestions(q, 5);
    if (suggestions.length > 0) {
      window.selectMatBomBySpec(suggestions[0].normSpec);
    } else if (window.showToast) {
      window.showToast('warning', `Không tìm thấy Specification Code "${q}" trong BOM-Plan.`);
    }
  };

  window.clearMatBomSelection = function () {
    BomLookupState.query = '';
    BomLookupState.selectedKey = '';
    BomLookupState.categoryFilter = 'ALL';
    BomLookupState.itemFilterQuery = '';
    if (typeof window.renderMaterialManagementView === 'function') {
      window.renderMaterialManagementView();
    }
  };

  window.setMatBomCategoryFilter = function (cat) {
    BomLookupState.categoryFilter = cat || 'ALL';
    if (typeof window.renderMaterialManagementView === 'function') {
      window.renderMaterialManagementView();
    }
  };

  window.handleMatBomInnerFilter = function (val) {
    BomLookupState.itemFilterQuery = val || '';
    if (typeof window.renderMaterialManagementView === 'function') {
      window.renderMaterialManagementView();
    }
    const inp = document.getElementById('matBomInnerFilterInput');
    if (inp) {
      inp.focus();
      try { inp.setSelectionRange(inp.value.length, inp.value.length); } catch (e) {}
    }
  };

  window.copyMatBomTable = function () {
    const sel = BomLookupState.selectedKey ? BomLookupState._bomByNorm.get(BomLookupState.selectedKey) : null;
    if (!sel) return;
    const header = ['Spec Code', 'Tên Model 1C', 'Công Đoạn', 'Workcell', 'STT', 'Loại', 'Mã 1C Code', 'Tên NVL / SFG', 'Định Mức (Qty)', 'Tồn Kho CĐ', 'Tổng Tồn 1C'];
    const wcStr = sel.workcells.join(' / ') || '-';
    const lines = [header.join('\t')];
    sel.materials.forEach(m => {
      const stk = lookup1CStock(m.normCode, sel.stage);
      lines.push([
        sel.specCode9,
        sel.productName,
        sel.stage,
        wcStr,
        m.stt,
        m.category,
        m.code9,
        m.nomenclature,
        m.quantity,
        stk.stageTotal,
        stk.total
      ].join('\t'));
    });
    const text = lines.join('\n');
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(() => {
        if (window.showToast) window.showToast('success', `✅ Đã copy BOM (${sel.materials.length} dòng) vào Clipboard — dán trực tiếp vào Google Sheet!`);
      }).catch(() => {});
    }
  };

  window.jumpFromBomToMatLookup = function (normCode) {
    if (typeof window.setMatSubFunc === 'function') window.setMatSubFunc('lookup');
    if (typeof window.selectMaterialByCode === 'function') window.selectMaterialByCode(normCode);
  };

  window.jumpFromBomToVisualCatalog = function (normCode) {
    if (typeof window.setMatSubFunc === 'function') window.setMatSubFunc('visual_catalog');
    if (window.MatVisualCatalog && typeof window.MatVisualCatalog.openCode === 'function') {
      window.MatVisualCatalog.openCode(normCode);
    }
  };
})();
