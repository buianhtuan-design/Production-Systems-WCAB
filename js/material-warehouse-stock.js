/* ==========================================================================
 * QUẢN LÝ NGUYÊN VẬT LIỆU — MỤC 5: TRA CỨU TỒN KHO THEO WORKCELL
 * - Tổng hợp toàn bộ tồn kho 1C sau mỗi lần dữ liệu Inventory 1C được cập nhật
 * - Chia tách rõ ràng từng Kho theo từng Workcell:
 *     WCA | WCB | UEA | Fire | Video | Kho Tổng & Transit | Kho Lỗi / Kiểm Kê
 * - Hỗ trợ bấm vào từng Kho hoặc từng Workcell để xem chi tiết danh sách mã 1C,
 *   lọc SFG / Material, tìm kiếm, sắp xếp, Copy Google Sheet & Mở rộng toàn màn hình.
 * ========================================================================== */

(function () {
  'use strict';

  const WORKCELL_GROUPS = [
    { key: 'WCA',   label: 'Workcell A (WCA)',       short: 'WCA',          icon: '🏢', color: '#38bdf8', bg: 'rgba(14,165,233,0.16)',  border: 'rgba(14,165,233,0.45)' },
    { key: 'WCB',   label: 'Workcell B (WCB)',       short: 'WCB',          icon: '🏭', color: '#c084fc', bg: 'rgba(168,85,247,0.16)',  border: 'rgba(168,85,247,0.45)' },
    { key: 'UEA',   label: 'Workcell UEA (SMT/THT)', short: 'UEA',          icon: '⚡', color: '#fbbf24', bg: 'rgba(245,158,11,0.16)',  border: 'rgba(245,158,11,0.45)' },
    { key: 'FIRE',  label: 'Workcell Fire',          short: 'Fire',         icon: '🔥', color: '#fb923c', bg: 'rgba(249,115,22,0.16)',  border: 'rgba(249,115,22,0.45)' },
    { key: 'VIDEO', label: 'Workcell Video',         short: 'Video',        icon: '📹', color: '#34d399', bg: 'rgba(16,185,129,0.16)',  border: 'rgba(16,185,129,0.45)' },
    { key: 'WH',    label: 'Kho Tổng & Transit',     short: 'Kho Tổng',     icon: '📦', color: '#60a5fa', bg: 'rgba(59,130,246,0.16)',  border: 'rgba(59,130,246,0.45)' },
    { key: 'OTHER', label: 'Kho Lỗi / Hủy / Kiểm Kê', short: 'Lỗi/Kiểm Kê', icon: '⚠️', color: '#f87171', bg: 'rgba(239,68,68,0.14)',   border: 'rgba(239,68,68,0.42)' }
  ];

  const WhStockState = {
    selectedWorkcell: 'ALL', // 'ALL' | 'WCA' | 'WCB' | 'UEA' | 'FIRE' | 'VIDEO' | 'WH' | 'OTHER'
    selectedWarehouse: '',   // exact warehouse name or '__WC__:WCA' for whole workcell drilldown
    detailCategory: 'ALL',   // 'ALL' | 'SFG' | 'MATERIAL'
    detailQuery: '',
    detailSort: 'QTY_DESC',  // 'QTY_DESC' | 'QTY_ASC' | 'CODE_ASC'
    detailLimit: 100,
    warehouseSearch: '',
    _cacheStamp: '',
    _cachedSummary: null
  };

  window.MatWhStockState = WhStockState;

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
    return num.toLocaleString('vi-VN', { maximumFractionDigits: 2 });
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

  function classifyWarehouseToWorkcell(whName) {
    const w = String(whName || '').trim();
    const low = w.toLowerCase();
    if (!low) return 'OTHER';
    if (low.startsWith('a workcell') || /\bwca\b/i.test(low)) return 'WCA';
    if (low.startsWith('b workcell') || /\bwcb\b/i.test(low)) return 'WCB';
    if (low.startsWith('uea workcell') || /\buea\b/i.test(low)) return 'UEA';
    if (low.startsWith('fire workcell')) return 'FIRE';
    if (low.startsWith('video workcell')) return 'VIDEO';
    if (/defect|disposal|rtv|blocking|shortage|surplus|lack|clarification/i.test(low)) return 'OTHER';
    return 'WH';
  }

  function getGroupMeta(key) {
    return WORKCELL_GROUPS.find(g => g.key === key) || WORKCELL_GROUPS[WORKCELL_GROUPS.length - 1];
  }

  function buildWarehouseStockSummary(forceRebuild = false) {
    const master = window.INVENTORY_1C_MASTER_DATA || {};
    const meta = window.INVENTORY_1C_META || {};
    const masterKeyCount = Object.keys(master).length;
    const stamp = `${meta.lastSyncedAt || ''}|${meta.updateDate || ''}|${masterKeyCount}`;

    if (!forceRebuild && WhStockState._cachedSummary && WhStockState._cacheStamp === stamp && masterKeyCount > 0) {
      return WhStockState._cachedSummary;
    }

    // Chống đếm trùng do INVENTORY_1C_MASTER_DATA có thể chứa cả key nomen lẫn key code
    const seenRecs = new Set();
    const whMap = new Map(); // whName -> { name, wcKey, sfgSkus, matSkus, sfgQty, matQty, totalSkus, totalQty, items: [] }
    const wcSkuSets = {}; // wcKey -> { all: Set, sfg: Set, mat: Set }
    WORKCELL_GROUPS.forEach(g => {
      wcSkuSets[g.key] = { all: new Set(), sfg: new Set(), mat: new Set() };
    });

    let totalUniqueSkus = 0;
    let totalUniqueSfg = 0;
    let totalUniqueMat = 0;
    let grandTotalQty = 0;

    Object.keys(master).forEach(k => {
      const rec = master[k];
      if (!rec || typeof rec !== 'object' || !rec.warehouses) return;
      const nomen = String(rec.nomen || rec.nomenclature || k || '').trim();
      const rawCode = String(rec.code || '').trim();
      const normCode = normalize1C(rawCode);
      const dedupKey = `${nomen.toLowerCase()}|${normCode}`;
      if (seenRecs.has(dedupKey)) return;
      seenRecs.add(dedupKey);

      const code9 = normCode ? padCode9(normCode) : '';
      const isSfg = /^ajax\b/i.test(nomen);
      const total1C = Number(rec.total) || 0;

      let hasAnyPositive = false;
      Object.entries(rec.warehouses).forEach(([whName, rawQty]) => {
        const qty = Number(rawQty) || 0;
        if (qty === 0) return;
        hasAnyPositive = true;
        const wcKey = classifyWarehouseToWorkcell(whName);

        let whObj = whMap.get(whName);
        if (!whObj) {
          whObj = {
            name: whName,
            wcKey,
            sfgSkus: 0,
            matSkus: 0,
            sfgQty: 0,
            matQty: 0,
            totalSkus: 0,
            totalQty: 0,
            items: []
          };
          whMap.set(whName, whObj);
        }

        whObj.totalSkus += 1;
        whObj.totalQty += qty;
        if (isSfg) {
          whObj.sfgSkus += 1;
          whObj.sfgQty += qty;
          wcSkuSets[wcKey].sfg.add(dedupKey);
        } else {
          whObj.matSkus += 1;
          whObj.matQty += qty;
          wcSkuSets[wcKey].mat.add(dedupKey);
        }
        wcSkuSets[wcKey].all.add(dedupKey);

        whObj.items.push({
          normCode: normCode || dedupKey,
          code9: code9 || '—',
          nomenclature: nomen,
          isSfg,
          qty,
          total1C,
          whName
        });

        grandTotalQty += qty;
      });

      if (hasAnyPositive) {
        totalUniqueSkus += 1;
        if (isSfg) totalUniqueSfg += 1;
        else totalUniqueMat += 1;
      }
    });

    // Nhóm các kho theo Workcell
    const groups = WORKCELL_GROUPS.map(g => {
      const warehouses = Array.from(whMap.values())
        .filter(w => w.wcKey === g.key)
        .sort((a, b) => b.totalQty - a.totalQty);

      const totalQty = warehouses.reduce((acc, w) => acc + w.totalQty, 0);
      const sfgQty = warehouses.reduce((acc, w) => acc + w.sfgQty, 0);
      const matQty = warehouses.reduce((acc, w) => acc + w.matQty, 0);

      return {
        ...g,
        warehouses,
        whCount: warehouses.length,
        uniqueSkus: wcSkuSets[g.key].all.size,
        uniqueSfgSkus: wcSkuSets[g.key].sfg.size,
        uniqueMatSkus: wcSkuSets[g.key].mat.size,
        sfgQty,
        matQty,
        totalQty
      };
    });

    const summary = {
      groups,
      whMap,
      totalWarehouses: whMap.size,
      totalUniqueSkus,
      totalUniqueSfg,
      totalUniqueMat,
      grandTotalQty,
      updateDisplay: meta.displayText || meta.updateDate || 'Chưa đồng bộ',
      lastSyncedAt: meta.lastSyncedAt || ''
    };

    WhStockState._cachedSummary = summary;
    WhStockState._cacheStamp = stamp;
    return summary;
  }

  function getSelectedDrilldownData(summary) {
    const sel = WhStockState.selectedWarehouse;
    if (!sel) return null;

    if (sel.startsWith('__WC__:')) {
      const wcKey = sel.slice(7);
      const grp = summary.groups.find(g => g.key === wcKey);
      if (!grp) return null;
      // Gộp tồn kho của cùng 1 mã trên tất cả các kho thuộc Workcell này
      const mergedMap = new Map();
      grp.warehouses.forEach(w => {
        w.items.forEach(it => {
          const key = `${it.nomenclature.toLowerCase()}|${it.normCode}`;
          let ex = mergedMap.get(key);
          if (!ex) {
            ex = { ...it, qty: 0, whBreakdown: [] };
            mergedMap.set(key, ex);
          }
          ex.qty += it.qty;
          ex.whBreakdown.push(`${w.name}: ${formatNumber(it.qty)}`);
        });
      });
      return {
        title: `${grp.icon} Tổng Tồn Toàn Bộ ${grp.label} (${grp.whCount} kho)`,
        subtitle: grp.warehouses.map(w => w.name).join(' • '),
        totalQty: grp.totalQty,
        items: Array.from(mergedMap.values()),
        isWorkcellAgg: true
      };
    }

    const whObj = summary.whMap.get(sel);
    if (!whObj) return null;
    const grp = getGroupMeta(whObj.wcKey);
    return {
      title: `${grp.icon} Chi Tiết Tồn Kho: ${whObj.name}`,
      subtitle: `Thuộc nhóm ${grp.label} • ${formatNumber(whObj.totalSkus)} mã 1C (${formatNumber(whObj.sfgSkus)} SFG, ${formatNumber(whObj.matSkus)} Material)`,
      totalQty: whObj.totalQty,
      items: whObj.items,
      isWorkcellAgg: false
    };
  }

  function renderMaterialWarehouseStockSection(subTabBarHtml) {
    const summary = buildWarehouseStockSummary(false);
    const activeWc = WhStockState.selectedWorkcell || 'ALL';
    const whSearchLow = WhStockState.warehouseSearch.trim().toLowerCase();

    const visibleGroups = summary.groups.filter(g => {
      if (activeWc !== 'ALL' && g.key !== activeWc) return false;
      if (g.whCount === 0) return false;
      if (whSearchLow) {
        return g.label.toLowerCase().includes(whSearchLow) ||
          g.warehouses.some(w => w.name.toLowerCase().includes(whSearchLow));
      }
      return true;
    });

    // Tính tổng sản xuất (WCA + WCB + UEA + Fire + Video) nổi bật
    const prodWcKeys = new Set(['WCA', 'WCB', 'UEA', 'FIRE', 'VIDEO']);
    const prodTotalQty = summary.groups.filter(g => prodWcKeys.has(g.key)).reduce((a, g) => a + g.totalQty, 0);
    const prodWhCount = summary.groups.filter(g => prodWcKeys.has(g.key)).reduce((a, g) => a + g.whCount, 0);

    // Drilldown panel nếu đang chọn 1 kho hoặc 1 Workcell
    const drill = getSelectedDrilldownData(summary);
    let drillHtml = '';
    if (drill) {
      const fCat = WhStockState.detailCategory;
      const fQ = WhStockState.detailQuery.trim().toLowerCase();
      let filtered = drill.items.filter(it => {
        if (fCat === 'SFG' && !it.isSfg) return false;
        if (fCat === 'MATERIAL' && it.isSfg) return false;
        if (fQ) {
          const hay = `${it.code9} ${it.normCode} ${it.nomenclature}`.toLowerCase();
          if (!hay.includes(fQ)) return false;
        }
        return true;
      });

      if (WhStockState.detailSort === 'QTY_ASC') {
        filtered.sort((a, b) => a.qty - b.qty);
      } else if (WhStockState.detailSort === 'CODE_ASC') {
        filtered.sort((a, b) => a.code9.localeCompare(b.code9));
      } else {
        filtered.sort((a, b) => b.qty - a.qty);
      }

      const shown = filtered.slice(0, WhStockState.detailLimit);
      const filteredQtySum = filtered.reduce((acc, it) => acc + it.qty, 0);
      const sfgCnt = drill.items.filter(it => it.isSfg).length;
      const matCnt = drill.items.length - sfgCnt;

      const catBtn = (key, label, cnt) => {
        const active = fCat === key;
        return `<button type="button" onclick="window.setMatWhDetailCategory('${key}')" style="padding: 0.34rem 0.68rem; border-radius: 8px; font-size: 0.75rem; font-weight: 800; cursor: pointer; ${active ? 'background: #0284c7; color: #fff; border: 1px solid #38bdf8;' : 'background: rgba(30,41,59,0.85); color: #cbd5e1; border: 1px solid rgba(100,116,139,0.4);'}">${label} (${formatNumber(cnt)})</button>`;
      };

      drillHtml = `
        <div id="matWhDetailPanel" data-fs-section="${escapeHtml(drill.title)}" style="margin-top: 1rem; background: linear-gradient(135deg, rgba(15, 23, 42, 0.98), rgba(30, 41, 59, 0.94)); border: 1.5px solid rgba(56, 189, 248, 0.5); border-radius: 14px; padding: 1rem 1.15rem; box-shadow: 0 12px 30px rgba(0,0,0,0.35);">
          <div style="display: flex; flex-wrap: wrap; align-items: flex-start; justify-content: space-between; gap: 0.65rem; padding-bottom: 0.75rem; margin-bottom: 0.8rem; border-bottom: 1px solid rgba(71,85,105,0.55);">
            <div>
              <div style="font-size: 0.98rem; font-weight: 900; color: #38bdf8;">${escapeHtml(drill.title)}</div>
              <div style="font-size: 0.75rem; color: #94a3b8; margin-top: 0.15rem;">${escapeHtml(drill.subtitle)}</div>
            </div>
            <div style="display: flex; flex-wrap: wrap; gap: 0.45rem;">
              <button type="button" onclick="window.copyMatWhDetailTable()" style="padding: 0.4rem 0.8rem; border-radius: 8px; font-size: 0.77rem; font-weight: 800; cursor: pointer; background: rgba(16,185,129,0.18); color: #34d399; border: 1px solid rgba(16,185,129,0.48);">
                📋 Copy Chi Tiết (${formatNumber(filtered.length)} dòng)
              </button>
              <button type="button" onclick="window.toggleGlobalSectionFullscreen('matWhDetailPanel', '${escapeHtml(drill.title)}')" style="padding: 0.4rem 0.8rem; border-radius: 8px; font-size: 0.77rem; font-weight: 800; cursor: pointer; background: rgba(245,158,11,0.16); color: #fbbf24; border: 1px solid rgba(245,158,11,0.48);">
                ⛶ Toàn màn hình
              </button>
              <button type="button" onclick="window.closeMatWhDetailPanel()" style="padding: 0.4rem 0.75rem; border-radius: 8px; font-size: 0.77rem; font-weight: 800; cursor: pointer; background: rgba(100,116,139,0.22); color: #cbd5e1; border: 1px solid rgba(100,116,139,0.45);">
                ✕ Đóng chi tiết
              </button>
            </div>
          </div>

          <div style="display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 0.55rem; margin-bottom: 0.75rem;">
            <div style="display: flex; flex-wrap: wrap; gap: 0.38rem;">
              ${catBtn('ALL', 'Tất cả', drill.items.length)}
              ${catBtn('SFG', '⭐ SFG', sfgCnt)}
              ${catBtn('MATERIAL', '🧱 Material', matCnt)}
            </div>
            <div style="display: flex; flex-wrap: wrap; gap: 0.45rem; align-items: center;">
              <select onchange="window.setMatWhDetailSort(this.value)" style="background: rgba(15,23,42,0.95); border: 1px solid rgba(100,116,139,0.5); border-radius: 8px; padding: 0.36rem 0.6rem; color: #f8fafc; font-size: 0.78rem; font-weight: 700;">
                <option value="QTY_DESC" ${WhStockState.detailSort === 'QTY_DESC' ? 'selected' : ''}>Tồn nhiều ➔ ít</option>
                <option value="QTY_ASC" ${WhStockState.detailSort === 'QTY_ASC' ? 'selected' : ''}>Tồn ít ➔ nhiều</option>
                <option value="CODE_ASC" ${WhStockState.detailSort === 'CODE_ASC' ? 'selected' : ''}>Mã 1C A ➔ Z</option>
              </select>
              <input
                type="text"
                id="matWhDetailSearchInput"
                value="${escapeHtml(WhStockState.detailQuery)}"
                oninput="window.handleMatWhDetailSearch(this.value)"
                placeholder="🔍 Tìm mã 1C hoặc tên NVL trong kho..."
                style="background: rgba(15,23,42,0.95); border: 1px solid rgba(56,189,248,0.45); border-radius: 8px; padding: 0.38rem 0.72rem; color: #f8fafc; font-size: 0.79rem; min-width: 220px;"
              />
            </div>
          </div>

          <div style="font-size: 0.76rem; color: #94a3b8; margin-bottom: 0.5rem;">
            Đang hiển thị <strong style="color:#f8fafc;">${formatNumber(shown.length)} / ${formatNumber(filtered.length)}</strong> mã • Tổng tồn theo bộ lọc: <strong style="color:#34d399; font-family:monospace;">${formatNumber(filteredQtySum)} pcs</strong>
          </div>

          <div style="max-height: 58vh; overflow: auto; -webkit-overflow-scrolling: touch; border: 1px solid rgba(51,65,85,0.8); border-radius: 10px;">
            <table id="matWhDetailTable" style="width: 100%; border-collapse: separate; border-spacing: 0; font-size: 0.8rem;">
              <thead>
                <tr style="background: #1e293b;">
                  <th style="position: sticky; top: 0; z-index: 8; background: #1e293b; padding: 0.56rem 0.5rem; text-align: center; color: #94a3b8; border-bottom: 1.5px solid rgba(56,189,248,0.4); width: 44px;">STT</th>
                  <th style="position: sticky; top: 0; z-index: 8; background: #1e293b; padding: 0.56rem 0.55rem; text-align: center; color: #f8fafc; border-bottom: 1.5px solid rgba(56,189,248,0.4); width: 82px;">Loại</th>
                  <th style="position: sticky; top: 0; z-index: 8; background: #1e293b; padding: 0.56rem 0.6rem; text-align: left; color: #38bdf8; border-bottom: 1.5px solid rgba(56,189,248,0.4); width: 115px;">Mã 1C Code</th>
                  <th style="position: sticky; top: 0; z-index: 8; background: #1e293b; padding: 0.56rem 0.65rem; text-align: left; color: #f8fafc; border-bottom: 1.5px solid rgba(56,189,248,0.4); min-width: 250px;">Tên Nguyên Vật Liệu / SFG (Nomenclature)</th>
                  <th style="position: sticky; top: 0; z-index: 8; background: #1e293b; padding: 0.56rem 0.65rem; text-align: right; color: #34d399; border-bottom: 1.5px solid rgba(56,189,248,0.4); width: 130px;">Tồn Kho Chọn</th>
                  <th style="position: sticky; top: 0; z-index: 8; background: #1e293b; padding: 0.56rem 0.65rem; text-align: right; color: #93c5fd; border-bottom: 1.5px solid rgba(56,189,248,0.4); width: 125px;">Tổng Tồn 1C</th>
                  <th style="position: sticky; top: 0; z-index: 8; background: #1e293b; padding: 0.56rem 0.55rem; text-align: center; color: #94a3b8; border-bottom: 1.5px solid rgba(56,189,248,0.4); width: 125px;">Tra cứu nhanh</th>
                </tr>
              </thead>
              <tbody>
                ${shown.length === 0 ? `
                  <tr><td colspan="7" style="padding: 1.5rem; text-align: center; color: #94a3b8;">Không tìm thấy mã nào khớp bộ lọc.</td></tr>
                ` : shown.map((it, idx) => `
                  <tr style="border-bottom: 1px solid rgba(51,65,85,0.45); background: ${it.isSfg ? 'rgba(245,158,11,0.07)' : (idx % 2 === 0 ? 'rgba(15,23,42,0.52)' : 'rgba(30,41,59,0.3)')};">
                    <td style="padding: 0.48rem 0.5rem; text-align: center; color: #94a3b8;">${idx + 1}</td>
                    <td style="padding: 0.48rem 0.55rem; text-align: center;">
                      <span style="padding: 0.14rem 0.46rem; border-radius: 6px; font-size: 0.7rem; font-weight: 800; ${it.isSfg ? 'background: rgba(245,158,11,0.2); color: #fbbf24; border: 1px solid rgba(245,158,11,0.48);' : 'background: rgba(59,130,246,0.16); color: #60a5fa; border: 1px solid rgba(59,130,246,0.35);'}">${it.isSfg ? '⭐ SFG' : 'Material'}</span>
                    </td>
                    <td style="padding: 0.48rem 0.6rem; font-family: monospace; font-weight: 800; color: #38bdf8;">${escapeHtml(it.code9)}</td>
                    <td style="padding: 0.48rem 0.65rem; color: ${it.isSfg ? '#fef3c7' : '#e2e8f0'}; font-weight: ${it.isSfg ? '700' : '500'};">
                      ${escapeHtml(it.nomenclature)}
                      ${it.whBreakdown && it.whBreakdown.length > 1 ? `<div style="font-size: 0.7rem; color: #94a3b8; margin-top: 0.15rem;">${escapeHtml(it.whBreakdown.join(' | '))}</div>` : ''}
                    </td>
                    <td style="padding: 0.48rem 0.65rem; text-align: right; font-family: monospace; font-weight: 900; color: #34d399;">${formatNumber(it.qty)}</td>
                    <td style="padding: 0.48rem 0.65rem; text-align: right; font-family: monospace; font-weight: 700; color: #93c5fd;">${formatNumber(it.total1C)}</td>
                    <td style="padding: 0.48rem 0.55rem; text-align: center; white-space: nowrap;">
                      <button type="button" onclick="window.jumpFromBomToMatLookup('${escapeHtml(it.normCode)}')" style="padding: 0.22rem 0.46rem; border-radius: 6px; font-size: 0.7rem; font-weight: 700; cursor: pointer; background: rgba(56,189,248,0.16); color: #38bdf8; border: 1px solid rgba(56,189,248,0.4); margin-right: 0.22rem;">🔍 NVL</button>
                      <button type="button" onclick="window.jumpFromBomToVisualCatalog('${escapeHtml(it.normCode)}')" style="padding: 0.22rem 0.46rem; border-radius: 6px; font-size: 0.7rem; font-weight: 700; cursor: pointer; background: rgba(16,185,129,0.16); color: #34d399; border: 1px solid rgba(16,185,129,0.4);">📸 Ảnh</button>
                    </td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>

          ${filtered.length > shown.length ? `
            <div style="margin-top: 0.7rem; text-align: center;">
              <button type="button" onclick="window.loadMoreMatWhDetailRows()" style="padding: 0.45rem 1.15rem; border-radius: 9px; font-size: 0.8rem; font-weight: 800; cursor: pointer; background: rgba(56,189,248,0.18); color: #38bdf8; border: 1px solid rgba(56,189,248,0.45);">
                ▼ Xem thêm (${formatNumber(filtered.length - shown.length)} mã còn lại)
              </button>
            </div>
          ` : ''}
        </div>
      `;
    }

    return `
      <div style="width: 100%; max-width: 100%; margin: 0; padding: 0.2rem 0 2.2rem 0;">
        ${subTabBarHtml}

        <!-- BANNER TỔNG QUAN TỒN KHO 1C THEO WORKCELL -->
        <div id="matWhOverviewCard" data-fs-section="Tra cứu tồn kho 1C theo Workcell" style="background: linear-gradient(135deg, rgba(15, 23, 42, 0.96), rgba(30, 41, 59, 0.92)); border: 1px solid rgba(56, 189, 248, 0.35); border-radius: 14px; padding: 1.05rem 1.15rem;">
          <div style="display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 0.7rem; margin-bottom: 0.9rem;">
            <div>
              <div style="display: flex; flex-wrap: wrap; align-items: center; gap: 0.5rem;">
                <span style="font-size: 1.02rem; font-weight: 900; color: #38bdf8;">🏬 TRA CỨU TỔNG TỒN KHO 1C THEO WORKCELL</span>
                <span style="background: rgba(16,185,129,0.16); color: #34d399; border: 1px solid rgba(16,185,129,0.45); padding: 0.2rem 0.65rem; border-radius: 999px; font-size: 0.74rem; font-weight: 800;">
                  🕒 Update 1C: ${escapeHtml(summary.updateDisplay)}${summary.lastSyncedAt ? ` (Sync: ${escapeHtml(summary.lastSyncedAt)})` : ''}
                </span>
              </div>
              <div style="font-size: 0.76rem; color: #94a3b8; margin-top: 0.18rem;">
                Tổng hợp chuẩn xác từ Sheet <strong>Inventory 1C</strong> (đã chống đếm trùng mã): <strong>${formatNumber(summary.totalWarehouses)} kho</strong> • <strong>${formatNumber(summary.totalUniqueSkus)} mã 1C</strong> (${formatNumber(summary.totalUniqueSfg)} SFG, ${formatNumber(summary.totalUniqueMat)} Material) • Tổng tồn các Workcell SX (${prodWhCount} kho): <strong style="color:#fbbf24;">${formatNumber(prodTotalQty)} pcs</strong>.
              </div>
            </div>
            <div style="display: flex; flex-wrap: wrap; gap: 0.45rem;">
              <button type="button" onclick="window.copyMatWhSummaryTable()" style="padding: 0.42rem 0.82rem; border-radius: 8px; font-size: 0.78rem; font-weight: 800; cursor: pointer; background: rgba(16,185,129,0.18); color: #34d399; border: 1px solid rgba(16,185,129,0.48);">
                📋 Copy Tổng Hợp (Sheet)
              </button>
              <button type="button" onclick="window.toggleGlobalSectionFullscreen('matWhOverviewCard', 'Tra cứu tồn kho 1C theo Workcell')" style="padding: 0.42rem 0.82rem; border-radius: 8px; font-size: 0.78rem; font-weight: 800; cursor: pointer; background: rgba(245,158,11,0.16); color: #fbbf24; border: 1px solid rgba(245,158,11,0.48);">
                ⛶ Mở rộng toàn màn hình
              </button>
            </div>
          </div>

          <!-- THẺ TỔNG HỢP THEO TỪNG WORKCELL (BẤM LỌC NHANH) -->
          <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 170px), 1fr)); gap: 0.6rem; margin-bottom: 0.95rem;">
            <button type="button" onclick="window.setMatWhWorkcellFilter('ALL')" style="text-align: left; cursor: pointer; padding: 0.68rem 0.8rem; border-radius: 11px; background: ${activeWc === 'ALL' ? 'linear-gradient(135deg, rgba(2,132,199,0.35), rgba(37,99,235,0.28))' : 'rgba(15,23,42,0.78)'}; border: 1.5px solid ${activeWc === 'ALL' ? '#38bdf8' : 'rgba(71,85,105,0.5)'};">
              <div style="font-size: 0.72rem; font-weight: 800; color: #38bdf8;">🌐 TẤT CẢ CÁC KHO</div>
              <div style="font-size: 1.02rem; font-weight: 900; color: #f8fafc; font-family: monospace; margin-top: 0.2rem;">${formatNumber(summary.grandTotalQty)}</div>
              <div style="font-size: 0.7rem; color: #94a3b8; margin-top: 0.12rem;">${summary.totalWarehouses} kho • ${formatNumber(summary.totalUniqueSkus)} mã</div>
            </button>
            ${summary.groups.map(g => {
              const isAct = activeWc === g.key;
              return `
                <button type="button" onclick="window.setMatWhWorkcellFilter('${g.key}')" style="text-align: left; cursor: pointer; padding: 0.68rem 0.8rem; border-radius: 11px; background: ${isAct ? g.bg : 'rgba(15,23,42,0.78)'}; border: 1.5px solid ${isAct ? g.color : 'rgba(71,85,105,0.5)'};">
                  <div style="font-size: 0.72rem; font-weight: 800; color: ${g.color};">${g.icon} ${escapeHtml(g.short)}</div>
                  <div style="font-size: 1.02rem; font-weight: 900; color: #f8fafc; font-family: monospace; margin-top: 0.2rem;">${formatNumber(g.totalQty)}</div>
                  <div style="font-size: 0.7rem; color: #94a3b8; margin-top: 0.12rem;">${g.whCount} kho • ${formatNumber(g.uniqueSkus)} mã</div>
                </button>
              `;
            }).join('')}
          </div>

          <!-- Ô TÌM NHANH TÊN KHO -->
          <div style="display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 0.55rem; margin-bottom: 0.7rem;">
            <div style="font-size: 0.82rem; font-weight: 800; color: #e2e8f0;">
              📊 BẢNG TỔNG TỒN KHO CHIA TÁCH THEO WORKCELL (Bấm vào từng kho để xem chi tiết mã 1C)
            </div>
            <input
              type="text"
              id="matWhSearchInput"
              value="${escapeHtml(WhStockState.warehouseSearch)}"
              oninput="window.handleMatWhSearch(this.value)"
              placeholder="🔍 Lọc nhanh theo tên kho (VD: ASSEMBLY, PKG, SMT)..."
              style="background: rgba(15,23,42,0.95); border: 1px solid rgba(100,116,139,0.5); border-radius: 8px; padding: 0.4rem 0.75rem; color: #f8fafc; font-size: 0.8rem; min-width: 240px; flex: 0 1 320px;"
            />
          </div>

          <!-- BẢNG TỔNG HỢP KHO THEO WORKCELL (ĐÓNG BĂNG TIÊU ĐỀ CỘT & KHUNG WORKCELL PHÍA TRÊN) -->
          <div style="max-height: 52vh; overflow: auto; -webkit-overflow-scrolling: touch; border: 1px solid rgba(51,65,85,0.8); border-radius: 10px;">
            <table id="matWhSummaryTable" style="width: 100%; border-collapse: separate; border-spacing: 0; font-size: 0.81rem;">
              <thead>
                <tr style="background: #1e293b;">
                  <th style="position: sticky; top: 0; z-index: 8; background: #1e293b; padding: 0.58rem 0.65rem; text-align: left; color: #f8fafc; border-bottom: 1.5px solid rgba(56,189,248,0.4); min-width: 150px;">Workcell / Nhóm</th>
                  <th style="position: sticky; top: 0; z-index: 8; background: #1e293b; padding: 0.58rem 0.7rem; text-align: left; color: #38bdf8; border-bottom: 1.5px solid rgba(56,189,248,0.4); min-width: 255px;">Tên Kho 1C</th>
                  <th style="position: sticky; top: 0; z-index: 8; background: #1e293b; padding: 0.58rem 0.6rem; text-align: right; color: #fbbf24; border-bottom: 1.5px solid rgba(56,189,248,0.4); width: 95px;">Mã SFG</th>
                  <th style="position: sticky; top: 0; z-index: 8; background: #1e293b; padding: 0.58rem 0.6rem; text-align: right; color: #fde68a; border-bottom: 1.5px solid rgba(56,189,248,0.4); width: 120px;">SL Tồn SFG</th>
                  <th style="position: sticky; top: 0; z-index: 8; background: #1e293b; padding: 0.58rem 0.6rem; text-align: right; color: #60a5fa; border-bottom: 1.5px solid rgba(56,189,248,0.4); width: 100px;">Mã Material</th>
                  <th style="position: sticky; top: 0; z-index: 8; background: #1e293b; padding: 0.58rem 0.6rem; text-align: right; color: #93c5fd; border-bottom: 1.5px solid rgba(56,189,248,0.4); width: 135px;">SL Tồn Material</th>
                  <th style="position: sticky; top: 0; z-index: 8; background: #1e293b; padding: 0.58rem 0.6rem; text-align: right; color: #cbd5e1; border-bottom: 1.5px solid rgba(56,189,248,0.4); width: 98px;">Tổng Mã</th>
                  <th style="position: sticky; top: 0; z-index: 8; background: #1e293b; padding: 0.58rem 0.65rem; text-align: right; color: #34d399; border-bottom: 1.5px solid rgba(56,189,248,0.4); width: 145px;">Tổng Tồn Kho</th>
                  <th style="position: sticky; top: 0; z-index: 8; background: #1e293b; padding: 0.58rem 0.55rem; text-align: center; color: #94a3b8; border-bottom: 1.5px solid rgba(56,189,248,0.4); width: 96px;">Chi tiết</th>
                </tr>
              </thead>
              <tbody>
                ${visibleGroups.map(g => {
                  const whs = whSearchLow
                    ? g.warehouses.filter(w => w.name.toLowerCase().includes(whSearchLow) || g.label.toLowerCase().includes(whSearchLow))
                    : g.warehouses;
                  if (whs.length === 0) return '';
                  const isGrpSelected = WhStockState.selectedWarehouse === `__WC__:${g.key}`;
                  return `
                    <!-- DÒNG TỔNG NHÓM WORKCELL -->
                    <tr onclick="window.selectMatWhDetail('__WC__:${g.key}')" style="cursor: pointer; background: ${isGrpSelected ? g.bg : 'rgba(30,41,59,0.75)'}; border-top: 1.5px solid ${g.border}; border-bottom: 1px solid rgba(71,85,105,0.5);">
                      <td colspan="2" style="padding: 0.56rem 0.7rem; font-weight: 900; color: ${g.color};">
                        ${g.icon} TỔNG ${escapeHtml(g.label.toUpperCase())} (${whs.length} kho)
                      </td>
                      <td style="padding: 0.56rem 0.6rem; text-align: right; font-family: monospace; font-weight: 800; color: #fbbf24;">${formatNumber(g.uniqueSfgSkus)}</td>
                      <td style="padding: 0.56rem 0.6rem; text-align: right; font-family: monospace; font-weight: 800; color: #fde68a;">${formatNumber(g.sfgQty)}</td>
                      <td style="padding: 0.56rem 0.6rem; text-align: right; font-family: monospace; font-weight: 800; color: #60a5fa;">${formatNumber(g.uniqueMatSkus)}</td>
                      <td style="padding: 0.56rem 0.6rem; text-align: right; font-family: monospace; font-weight: 800; color: #93c5fd;">${formatNumber(g.matQty)}</td>
                      <td style="padding: 0.56rem 0.6rem; text-align: right; font-family: monospace; font-weight: 900; color: #f8fafc;">${formatNumber(g.uniqueSkus)}</td>
                      <td style="padding: 0.56rem 0.65rem; text-align: right; font-family: monospace; font-weight: 900; color: #34d399; font-size: 0.86rem;">${formatNumber(g.totalQty)}</td>
                      <td style="padding: 0.56rem 0.55rem; text-align: center;">
                        <button type="button" onclick="event.stopPropagation(); window.selectMatWhDetail('__WC__:${g.key}')" style="padding: 0.24rem 0.52rem; border-radius: 6px; font-size: 0.71rem; font-weight: 800; cursor: pointer; background: ${g.bg}; color: ${g.color}; border: 1px solid ${g.border};">
                          👁️ Tổng
                        </button>
                      </td>
                    </tr>
                    ${whs.map((w, idx) => {
                      const isSel = WhStockState.selectedWarehouse === w.name;
                      return `
                        <tr onclick="window.selectMatWhDetail('${escapeHtml(w.name.replace(/'/g, "\\'"))}')" style="cursor: pointer; border-bottom: 1px solid rgba(51,65,85,0.42); background: ${isSel ? 'rgba(56,189,248,0.16)' : (idx % 2 === 0 ? 'rgba(15,23,42,0.52)' : 'rgba(30,41,59,0.28)')};">
                          <td style="padding: 0.48rem 0.65rem; color: #94a3b8; font-size: 0.76rem; padding-left: 1.35rem;">↳ ${escapeHtml(g.short)}</td>
                          <td style="padding: 0.48rem 0.7rem; font-weight: 700; color: ${isSel ? '#38bdf8' : '#f8fafc'};">${escapeHtml(w.name)}</td>
                          <td style="padding: 0.48rem 0.6rem; text-align: right; font-family: monospace; color: #fbbf24;">${formatNumber(w.sfgSkus)}</td>
                          <td style="padding: 0.48rem 0.6rem; text-align: right; font-family: monospace; color: #fde68a;">${formatNumber(w.sfgQty)}</td>
                          <td style="padding: 0.48rem 0.6rem; text-align: right; font-family: monospace; color: #60a5fa;">${formatNumber(w.matSkus)}</td>
                          <td style="padding: 0.48rem 0.6rem; text-align: right; font-family: monospace; color: #93c5fd;">${formatNumber(w.matQty)}</td>
                          <td style="padding: 0.48rem 0.6rem; text-align: right; font-family: monospace; font-weight: 700; color: #e2e8f0;">${formatNumber(w.totalSkus)}</td>
                          <td style="padding: 0.48rem 0.65rem; text-align: right; font-family: monospace; font-weight: 900; color: #34d399;">${formatNumber(w.totalQty)}</td>
                          <td style="padding: 0.48rem 0.55rem; text-align: center;">
                            <button type="button" onclick="event.stopPropagation(); window.selectMatWhDetail('${escapeHtml(w.name.replace(/'/g, "\\'"))}')" style="padding: 0.22rem 0.5rem; border-radius: 6px; font-size: 0.71rem; font-weight: 700; cursor: pointer; background: ${isSel ? '#0284c7' : 'rgba(56,189,248,0.14)'}; color: ${isSel ? '#fff' : '#38bdf8'}; border: 1px solid rgba(56,189,248,0.4);">
                              ${isSel ? '✓ Đang xem' : '👁️ Xem'}
                            </button>
                          </td>
                        </tr>
                      `;
                    }).join('')}
                  `;
                }).join('')}
              </tbody>
            </table>
          </div>
        </div>

        ${drillHtml}
      </div>
    `;
  }

  function rerender() {
    if (typeof window.renderMaterialManagementView === 'function') {
      window.renderMaterialManagementView();
    }
  }

  window.renderMaterialWarehouseStockSection = renderMaterialWarehouseStockSection;

  window.setMatWhWorkcellFilter = function (wcKey) {
    WhStockState.selectedWorkcell = wcKey || 'ALL';
    rerender();
  };

  window.handleMatWhSearch = function (val) {
    WhStockState.warehouseSearch = val || '';
    rerender();
    const inp = document.getElementById('matWhSearchInput');
    if (inp) {
      inp.focus();
      try { inp.setSelectionRange(inp.value.length, inp.value.length); } catch (e) {}
    }
  };

  window.selectMatWhDetail = function (targetKey) {
    WhStockState.selectedWarehouse = targetKey || '';
    WhStockState.detailCategory = 'ALL';
    WhStockState.detailQuery = '';
    WhStockState.detailLimit = 100;
    rerender();
    setTimeout(() => {
      const panel = document.getElementById('matWhDetailPanel');
      if (panel && typeof panel.scrollIntoView === 'function') {
        panel.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    }, 50);
  };

  window.closeMatWhDetailPanel = function () {
    WhStockState.selectedWarehouse = '';
    rerender();
  };

  window.setMatWhDetailCategory = function (cat) {
    WhStockState.detailCategory = cat || 'ALL';
    WhStockState.detailLimit = 100;
    rerender();
  };

  window.setMatWhDetailSort = function (sortKey) {
    WhStockState.detailSort = sortKey || 'QTY_DESC';
    rerender();
  };

  window.handleMatWhDetailSearch = function (val) {
    WhStockState.detailQuery = val || '';
    WhStockState.detailLimit = 100;
    rerender();
    const inp = document.getElementById('matWhDetailSearchInput');
    if (inp) {
      inp.focus();
      try { inp.setSelectionRange(inp.value.length, inp.value.length); } catch (e) {}
    }
  };

  window.loadMoreMatWhDetailRows = function () {
    WhStockState.detailLimit = (WhStockState.detailLimit || 100) + 200;
    rerender();
  };

  window.copyMatWhSummaryTable = function () {
    const summary = buildWarehouseStockSummary(false);
    const lines = [['Workcell', 'Tên Kho 1C', 'Mã SFG', 'SL Tồn SFG', 'Mã Material', 'SL Tồn Material', 'Tổng Mã', 'Tổng Tồn Kho'].join('\t')];
    summary.groups.forEach(g => {
      if (WhStockState.selectedWorkcell !== 'ALL' && g.key !== WhStockState.selectedWorkcell) return;
      g.warehouses.forEach(w => {
        lines.push([g.label, w.name, w.sfgSkus, w.sfgQty, w.matSkus, w.matQty, w.totalSkus, w.totalQty].join('\t'));
      });
    });
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(lines.join('\n')).then(() => {
        if (window.showToast) window.showToast('success', '✅ Đã copy bảng tổng tồn kho theo Workcell vào Clipboard!');
      }).catch(() => {});
    }
  };

  window.copyMatWhDetailTable = function () {
    const summary = buildWarehouseStockSummary(false);
    const drill = getSelectedDrilldownData(summary);
    if (!drill) return;
    const fCat = WhStockState.detailCategory;
    const fQ = WhStockState.detailQuery.trim().toLowerCase();
    const rows = drill.items.filter(it => {
      if (fCat === 'SFG' && !it.isSfg) return false;
      if (fCat === 'MATERIAL' && it.isSfg) return false;
      if (fQ && !`${it.code9} ${it.normCode} ${it.nomenclature}`.toLowerCase().includes(fQ)) return false;
      return true;
    }).sort((a, b) => b.qty - a.qty);

    const lines = [['STT', 'Loại', 'Mã 1C Code', 'Tên NVL / SFG', 'Tồn Kho Chọn', 'Tổng Tồn 1C'].join('\t')];
    rows.forEach((it, idx) => {
      lines.push([idx + 1, it.isSfg ? 'SFG' : 'Material', it.code9, it.nomenclature, it.qty, it.total1C].join('\t'));
    });
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(lines.join('\n')).then(() => {
        if (window.showToast) window.showToast('success', `✅ Đã copy ${rows.length} dòng tồn kho chi tiết vào Clipboard!`);
      }).catch(() => {});
    }
  };
})();
