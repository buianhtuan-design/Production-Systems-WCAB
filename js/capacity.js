/**
 * AJAX PROPLAN MES - CAPACITY PLANNING & CYCLE TIME MODULE
 * Quản trị Năng lực sản xuất theo Công đoạn (Assembly, Hard Test, Optics ASM, Focus).
 * Tính toán Cycle time tiêu chuẩn (Norm) -> Plan tiêu chuẩn / Ca (12h/8h/24h)
 * Cycle time thực tế = Norm / Line Performance (theo từng Group Model và từng Line).
 */

(function() {
  'use strict';

  // Helper render Workcell Badge
  window.renderWorkcellBadge = function(cell) {
    const c = (cell || 'WCB').toUpperCase();
    if (c === 'WCA') {
      return `<span class="badge" style="background: rgba(56, 189, 248, 0.16); color: #38bdf8; border: 1px solid rgba(56, 189, 248, 0.45); font-weight: 800; font-size: 0.725rem; padding: 0.15rem 0.45rem; border-radius: 4px;" title="Xưởng WCA (Từ 27/11/2026)">🏢 WCA</span>`;
    } else if (c === 'WCB') {
      return `<span class="badge" style="background: rgba(245, 158, 11, 0.16); color: #fbbf24; border: 1px solid rgba(245, 158, 11, 0.45); font-weight: 800; font-size: 0.725rem; padding: 0.15rem 0.45rem; border-radius: 4px;" title="Xưởng WCB">🏭 WCB</span>`;
    } else if (c === 'WCAB' || c === 'ALL') {
      return `<span class="badge" style="background: rgba(168, 85, 247, 0.16); color: #c084fc; border: 1px solid rgba(168, 85, 247, 0.45); font-weight: 800; font-size: 0.725rem; padding: 0.15rem 0.45rem; border-radius: 4px;" title="Chung cả 2 xưởng (WCA & WCB)">⭐ WCA &amp; WCB</span>`;
    }
    return `<span class="badge" style="background: rgba(148, 163, 184, 0.15); color: #cbd5e1; font-weight: 700; font-size: 0.725rem; padding: 0.15rem 0.4rem; border-radius: 4px;">${c}</span>`;
  };

  // State local cache for search input
  let searchDebounceTimer = null;

  window.renderCapacityView = function(targetContainerId = 'capacityContainer') {
    const container = document.getElementById(targetContainerId);
    if (!container) return;

    // 0. Lưu vị trí cuộn và trạng thái tương tác để chống giật / nhảy trang khi re-render
    const prevWinY = window.scrollY || window.pageYOffset || document.documentElement.scrollTop || 0;
    const prevWinX = window.scrollX || window.pageXOffset || document.documentElement.scrollLeft || 0;
    const simWrapper = document.getElementById('simTableScrollWrapper');
    const prevSimScrollTop = simWrapper ? simWrapper.scrollTop : null;
    const prevSimScrollLeft = simWrapper ? simWrapper.scrollLeft : null;
    const htSimWrapper = document.getElementById('hardtestSimTableScrollWrapper');
    const prevHtScrollTop = htSimWrapper ? htSimWrapper.scrollTop : null;
    const prevHtScrollLeft = htSimWrapper ? htSimWrapper.scrollLeft : null;
    const prevActiveEl = document.activeElement;
    const prevActiveRowKey = prevActiveEl ? prevActiveEl.getAttribute('data-row-key') : null;
    const prevActiveShift = prevActiveEl ? prevActiveEl.getAttribute('data-shift') : null;
    const prevActiveId = prevActiveEl ? prevActiveEl.id : null;

    if (!window.AppStore) {
      container.innerHTML = '<div class="alert alert-warning">Đang khởi tạo AppStore...</div>';
      return;
    }

    const data = window.AppStore.getAssemblyCapacityData();
    const currentStage = window.AppStore.selectedCapacityStage || 'ASSEMBLY';
    const shiftHours = parseFloat(window.AppStore.capacityShiftHours || 21.41);
    const urlParams = new URLSearchParams(window.location.search);
    const urlCapMode = (urlParams.get('capMode') || urlParams.get('mode') || '').toUpperCase();
    if (urlCapMode === 'SIMULATOR') window.AppStore.capacityViewMode = 'SIMULATOR';
    const viewMode = window.AppStore.capacityViewMode || 'MATRIX';
    const searchVal = (document.getElementById('capacitySearchInput')?.value || '').trim();
    const _defWeek = (window.AppStore && window.AppStore.getFactoryWeekRange) ? window.AppStore.getFactoryWeekRange() : null;
    const simFromDate = window.AppStore.simFromDate || window.AppStore.fromDate || (_defWeek ? _defWeek.fromDate : '2026-11-05');
    const simToDate = window.AppStore.simToDate || window.AppStore.toDate || (_defWeek ? _defWeek.toDate : '2026-11-05');

    // 1. Dữ liệu Assembly (Lắp Ráp)
    const asmData = window.AppStore.getAssemblyCapacityData();
    const currentGroup = window.AppStore.selectedCapacityGroup || 'ALL';
    const currentLine = window.AppStore.selectedCapacityLine || 'ALL';
    const asmItems = window.AppStore.getFilteredCapacityItems({
      groupFilter: currentGroup,
      lineFilter: currentLine,
      search: searchVal,
      shiftHours
    });
    const allGroups = (asmData.groups || []);
    const KIP_LINE_ORDER = ['1A', '2A', '3A', '1B', '2B', '3B', '1C', '2C', '3C', '1D', '2D', '3D', 'Support 1', 'Support 2', 'Support 3'];
    const allLines = [...(asmData.lines || [])].sort((a, b) => {
      const ia = KIP_LINE_ORDER.indexOf(a.id);
      const ib = KIP_LINE_ORDER.indexOf(b.id);
      return (ia === -1 ? 999 : ia) - (ib === -1 ? 999 : ib);
    });
    const prodLines12 = allLines.filter(l => /^[1-3][A-D]$/.test(l.id));
    const activeProdLines = prodLines12.filter(l => (l.supportedBoardsCount || 0) > 0);
    const top3Lines = [...activeProdLines]
      .sort((a, b) => (b.avgPerfPct || 0) - (a.avgPerfPct || 0))
      .slice(0, 3);

    const totalBoards = asmItems.length;
    const uniqueGroups = new Set(asmItems.map(i => i.group)).size;
    const validNorms = asmItems.filter(i => i.norm > 0).map(i => i.norm);
    const avgNorm = validNorms.length > 0 ? (validNorms.reduce((a, b) => a + b, 0) / validNorms.length).toFixed(1) : '0';
    const minNorm = validNorms.length > 0 ? Math.min(...validNorms) : 0;
    const maxNorm = validNorms.length > 0 ? Math.max(...validNorms) : 0;

    // 2. Dữ liệu Total Hardtest (Hard Test / Optics ASM / Focus)
    const htData = window.AppStore.getHardtestCapacityData();
    const currentHtSubStage = window.AppStore.selectedHardtestSubStage || 'ALL';
    const currentHtGroup = window.AppStore.selectedHardtestGroup || 'ALL';
    const currentHtMetricMode = window.AppStore.selectedHardtestMetricMode || 'ACTUAL';
    const htItems = window.AppStore.getFilteredHardtestCapacityItems({
      groupFilter: currentHtGroup,
      stageFilter: currentHtSubStage,
      search: searchVal,
      shiftHours,
      capMode: currentHtMetricMode
    });

    const htTotalBoards = htItems.length;
    const htUniqueGroups = new Set(htItems.map(i => i.group)).size;
    const htTotalTbQty = htItems.reduce((acc, i) => acc + (i.tbQty || 0), 0);
    const htValidNorms = htItems.filter(i => i.ctNorm > 0).map(i => i.ctNorm);
    const htAvgNorm = htValidNorms.length > 0 ? (htValidNorms.reduce((a, b) => a + b, 0) / htValidNorms.length).toFixed(1) : '0';
    const htMinNorm = htValidNorms.length > 0 ? Math.min(...htValidNorms) : 0;
    const htMaxNorm = htValidNorms.length > 0 ? Math.max(...htValidNorms) : 0;
    const htValidFtts = htItems.filter(i => i.ftt > 0).map(i => i.fttPct);
    const htAvgFtt = htValidFtts.length > 0 ? (htValidFtts.reduce((a, b) => a + b, 0) / htValidFtts.length).toFixed(1) : '0';
    const htValidDts = htItems.filter(i => i.dtTotalPct > 0).map(i => i.dtTotalPct);
    const htAvgDt = htValidDts.length > 0 ? (htValidDts.reduce((a, b) => a + b, 0) / htValidDts.length).toFixed(1) : '2.5';
    const htAvgUphStd = htAvgNorm > 0 ? Math.round(3600 / htAvgNorm) : 0;

    let html = `
      <div class="capacity-view-wrapper" style="padding: 0.25rem 0;">
        <!-- 1. TOP BANNER & STAGE SWITCHER -->
        <div class="capacity-card-banner" style="padding: 0.35rem 0.85rem; margin-bottom: 0.35rem;">
          <div>
            <div style="display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 0.5rem; margin-bottom: 0.2rem;">
              <div style="display: flex; align-items: center; gap: 0.5rem; flex-wrap: wrap;">
                <span style="font-size: 1.25rem;">⚡</span>
                <h2 style="margin: 0; font-size: 1.15rem; font-weight: 900; color: #f8fafc; letter-spacing: -0.01em;">
                  BẢNG QUẢN TRỊ NĂNG LỰC SẢN XUẤT (CAPACITY PLANNING)
                </h2>
                <span class="badge badge-purple" style="font-weight: 800; font-size: 0.75rem;">
                  ${currentStage === 'TOTAL_HARDTEST' ? 'ĐỊNH MỨC TEST BLOCK &amp; UPH' : 'ĐỊNH MỨC IE &amp; PERFORMANCE LINE'}
                </span>

                <!-- 📅 VÙNG CHỌN NGÀY NẰM BÊN CẠNH CHỮ "ĐỊNH MỨC IE & PERFORMANCE LINE" -->
                <div style="display: inline-flex; align-items: center; gap: 0.3rem; background: rgba(15, 23, 42, 0.75); padding: 0.15rem 0.55rem; border-radius: 16px; border: 1px solid rgba(56, 189, 248, 0.35); margin-left: 0.25rem;">
                  <span style="font-size: 0.775rem; font-weight: 800; color: #38bdf8; display: inline-flex; align-items: center; gap: 0.2rem;">
                    📅 Ngày:
                  </span>
                  <span style="font-size: 0.725rem; color: #cbd5e1; font-weight: 600;">Từ</span>
                  <input type="date" 
                    id="simFromDateInput"
                    class="font-mono select-filter" 
                    style="padding: 0.15rem 0.45rem; font-size: 0.75rem; color: #f8fafc; background: rgba(0, 0, 0, 0.5); border: 1px solid rgba(56, 189, 248, 0.4); border-radius: 12px; outline: none; cursor: pointer;" 
                    value="${simFromDate}" 
                    onchange="handleSimFromDateChange(this.value)">
                  <span style="font-size: 0.725rem; color: #cbd5e1; font-weight: 600;">Đến</span>
                  <input type="date" 
                    id="simToDateInput"
                    class="font-mono select-filter" 
                    style="padding: 0.15rem 0.45rem; font-size: 0.75rem; color: #f8fafc; background: rgba(0, 0, 0, 0.5); border: 1px solid rgba(56, 189, 248, 0.4); border-radius: 12px; outline: none; cursor: pointer;" 
                    value="${simToDate}" 
                    onchange="handleSimToDateChange(this.value)">
                </div>
              </div>
            </div>
          </div>

          <!-- Controls Bar: View Mode Switcher + Stage Selection Tabs (Tối ưu sát lên trên) -->
          <div class="capacity-stage-nav" style="margin-top: 0.35rem; border-top: 1px solid rgba(255,255,255,0.08); padding-top: 0.35rem; display: flex; align-items: center; justify-content: flex-start; flex-wrap: wrap; gap: 0.65rem;">
            <!-- View Mode Switcher (Đẩy về bên trái) -->
            <div class="btn-group" id="capacityViewModeGroup" style="display: inline-flex; align-items: center;">
              <button type="button" class="btn-mode ${viewMode === 'MATRIX' ? 'active' : ''}" onclick="handleCapacityModeChange('MATRIX')" title="Ma trận năng lực chi tiết">
                📊 ${currentStage === 'TOTAL_HARDTEST' ? 'Ma Trận Hardtest' : 'Ma Trận Line'}
              </button>
              <button type="button" class="btn-mode ${viewMode === 'SIMULATOR' ? 'active' : ''}" onclick="handleCapacityModeChange('SIMULATOR')" title="Lập kế hoạch sản xuất theo Line">
                📋 Lập Kế Hoạch Sản Xuất
              </button>
            </div>

            <!-- Stage Selection Buttons -->
            <div style="display: inline-flex; align-items: center; gap: 0.4rem; border-left: 1px solid rgba(255,255,255,0.12); padding-left: 0.85rem;">
              <span style="font-size: 0.775rem; font-weight: 800; color: #a78bfa; margin-right: 0.25rem;">
                🏭 CÔNG ĐOẠN:
              </span>
              <button type="button" class="btn-capacity-stage ${currentStage === 'ASSEMBLY' ? 'active' : ''}" onclick="handleCapacityStageChange('ASSEMBLY')">
                ASSEMBLY
              </button>
              <button type="button" class="btn-capacity-stage ${currentStage === 'TOTAL_HARDTEST' ? 'active' : ''}" onclick="handleCapacityStageChange('TOTAL_HARDTEST')" title="Toàn bộ Năng Lực Cụm Hard Test, Optics ASM &amp; Focus (119 Mã)">
                TOTAL HARDTEST
              </button>
            </div>

            <!-- Factory Filter (V01 ONLY) -->
            ${window.createFactoryFilterHtml ? window.createFactoryFilterHtml('margin-left: 0.35rem;') : ''}

            <!-- Live Synced Plan Status Pill (Visible in both MATRIX & SIMULATOR) -->
            <div id="capacitySyncStatusBar" style="margin-left: auto; display: inline-flex; align-items: center; gap: 0.45rem; flex-wrap: wrap;">
              ${(() => {
                const meta = window.AppStore._lastSyncedPlanMeta;
                if (meta && meta.id) {
                  return `
                    <span class="badge" style="background: rgba(16, 185, 129, 0.14); color: #34d399; border: 1px solid rgba(16, 185, 129, 0.35); font-size: 0.725rem; font-weight: 700; padding: 0.25rem 0.6rem; display: inline-flex; align-items: center; gap: 0.35rem;">
                      <span>🟢 KH mới nhất:</span>
                      <strong style="color: #f8fafc;">${meta.planner || 'Thành viên'}</strong>
                      <span style="color: #a7f3d0;">(${meta.dateStr || ''} ${meta.timeStr || ''})</span>
                    </span>
                    ${viewMode !== 'SIMULATOR' ? `
                      <button type="button" class="btn btn-primary" onclick="handleCapacityModeChange('SIMULATOR')" style="padding: 0.22rem 0.6rem; font-size: 0.725rem; font-weight: 800; background: linear-gradient(135deg, #059669, #10b981); border-color: #10b981; border-radius: 6px; color: #fff;">
                        📋 Xem Kế Hoạch
                      </button>
                    ` : ''}
                  `;
                }
                return `
                  <button type="button" class="btn btn-secondary" onclick="handleForceSyncLatestPlan()" style="padding: 0.22rem 0.6rem; font-size: 0.725rem; font-weight: 700; color: #34d399; border-color: rgba(52, 211, 153, 0.4); border-radius: 6px; background: rgba(52, 211, 153, 0.08);" title="Kiểm tra và đồng bộ bản kế hoạch mới nhất">
                    🔄 Đồng Bộ KH Mới Nhất
                  </button>
                `;
              })()}
            </div>
          </div>
        </div>
    `;

    // 4. MAIN CONTENT ACCORDING TO STAGE AND VIEW MODE
    if (currentStage === 'TOTAL_HARDTEST') {
      if (viewMode === 'MATRIX') {
        html += `
          <!-- 2. KPI SUMMARY CARDS (TOTAL HARDTEST) -->
          <div class="capacity-kpi-grid">
            <div class="capacity-kpi-card" style="--kpi-accent: linear-gradient(90deg, #06b6d4, #22d3ee);">
              <div class="capacity-kpi-label">
                <span>📦 Quy Mô Total Hardtest</span>
              </div>
              <div class="capacity-kpi-val" style="color: #22d3ee;">
                ${htUniqueGroups} <span style="font-size: 0.85rem; font-weight: 600; color: #94a3b8;">Nhóm</span> / ${htTotalBoards} <span style="font-size: 0.85rem; font-weight: 600; color: #94a3b8;">Mã</span>
              </div>
              <div class="capacity-kpi-sub">
                Bóc tách từ Sheet <strong>Hardtest Data</strong> (Hard Test, Optics, Focus)
              </div>
            </div>

            <div class="capacity-kpi-card" style="--kpi-accent: linear-gradient(90deg, #0284c7, #38bdf8);">
              <div class="capacity-kpi-label">
                <span>🧪 Thiết Bị Test Block (TB Q'ty)</span>
              </div>
              <div class="capacity-kpi-val" style="color: #38bdf8;">
                ${htTotalTbQty} <span style="font-size: 0.85rem; font-weight: 600; color: #94a3b8;">Khối TB</span>
              </div>
              <div class="capacity-kpi-sub">
                Đã kế thừa chuẩn ô trộn cho các mã dùng chung
              </div>
            </div>

            <div class="capacity-kpi-card" style="--kpi-accent: linear-gradient(90deg, #f59e0b, #fbbf24);">
              <div class="capacity-kpi-label">
                <span>⏱️ Cycle Time Tiêu Chuẩn (Norm)</span>
              </div>
              <div class="capacity-kpi-val" style="color: #fbbf24;">
                TB ${htAvgNorm}s <span style="font-size: 0.8rem; font-weight: 600; color: #94a3b8;">(${htMinNorm}s → ${htMaxNorm}s)</span>
              </div>
              <div class="capacity-kpi-sub">
                UPH tiêu chuẩn TB: <strong>${htAvgUphStd} pcs/h/khối</strong>
              </div>
            </div>

            <div class="capacity-kpi-card" style="--kpi-accent: linear-gradient(90deg, #10b981, #34d399);">
              <div class="capacity-kpi-label">
                <span>🎯 Tỉ Lệ Pass FTT &amp; Downtime</span>
              </div>
              <div class="capacity-kpi-val" style="color: #34d399;">
                FTT ${htAvgFtt}% <span style="font-size: 0.8rem; font-weight: 600; color: #94a3b8;">• DT ${htAvgDt}%</span>
              </div>
              <div class="capacity-kpi-sub">
                Downtime Máy: <strong>1.5%</strong> • Downtime Vật tư: <strong>1.0%</strong>
              </div>
            </div>

            <div class="capacity-kpi-card" style="--kpi-accent: linear-gradient(90deg, #8b5cf6, #c084fc);">
              <div class="capacity-kpi-label">
                <span>💡 Quy Chuẩn Tính Toán (IE &amp; MES)</span>
              </div>
              <div class="capacity-kpi-val" style="font-size: 1.05rem; color: #c084fc; font-weight: 800;">
                UPH = (3600 × TB) ÷ CT
              </div>
              <div class="capacity-kpi-sub">
                Ca Ngày (10.83h) • Ca Đêm (10.58h) • Cả Ngày (21.41h)
              </div>
            </div>
          </div>

          <!-- 3. FILTER & TOOLBAR (TOTAL HARDTEST) -->
          <div class="card" style="margin-bottom: 1.25rem; padding: 0.85rem 1.15rem; background: rgba(15, 23, 42, 0.7); border: 1px solid var(--border-glass);">
            <div style="display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 0.75rem;">
              <div style="display: flex; align-items: center; gap: 0.65rem; flex-wrap: wrap; flex: 1;">
                <!-- Sub-Stage Select (Công đoạn) -->
                <div style="display: flex; align-items: center; gap: 0.35rem;">
                  <span style="font-size: 0.75rem; font-weight: 700; color: #22d3ee;">🔬 Công Đoạn:</span>
                  <select id="capacityHardtestSubStageSelect" class="select-filter font-mono" style="font-size: 0.775rem; min-width: 170px;" onchange="handleHardtestSubStageChange(this.value)">
                    ${(htData.subStages || []).map(st => `<option value="${st.id}" ${currentHtSubStage === st.id ? 'selected' : ''}>${st.name} (${st.count})</option>`).join('')}
                  </select>
                </div>

                <!-- Group Model Select -->
                <div style="display: flex; align-items: center; gap: 0.35rem;">
                  <span style="font-size: 0.75rem; font-weight: 700; color: #60a5fa;">🏷️ Group Model:</span>
                  <select id="capacityHardtestGroupSelect" class="select-filter font-mono" style="font-size: 0.775rem; min-width: 175px;" onchange="handleHardtestGroupChange(this.value)">
                    <option value="ALL" ${currentHtGroup === 'ALL' ? 'selected' : ''}>Tất cả Group Model (${(htData.groups || []).length})</option>
                    ${(htData.groups || []).map(g => `<option value="${g.group}" ${currentHtGroup === g.group ? 'selected' : ''}>${g.group} (${g.boardsCount} bo - ${g.tbQty} TB)</option>`).join('')}
                  </select>
                </div>

                <!-- Metric Mode Select (Thực tế vs Tiêu chuẩn vs Cả hai) -->
                <div style="display: flex; align-items: center; gap: 0.35rem;">
                  <span style="font-size: 0.75rem; font-weight: 700; color: #a78bfa;">📊 Hiển Thị:</span>
                  <select id="capacityHardtestMetricModeSelect" class="select-filter font-mono" style="font-size: 0.775rem; min-width: 195px;" onchange="handleHardtestMetricModeChange(this.value)">
                    <option value="ACTUAL" ${currentHtMetricMode === 'ACTUAL' ? 'selected' : ''}>⚡ Năng Lực Thực Tế (sau FTT &amp; DT)</option>
                    <option value="STANDARD" ${currentHtMetricMode === 'STANDARD' ? 'selected' : ''}>⏱️ Năng Lực Tiêu Chuẩn (Norm)</option>
                    <option value="BOTH" ${currentHtMetricMode === 'BOTH' ? 'selected' : ''}>📊 Song Song (Tiêu Chuẩn / Thực Tế)</option>
                  </select>
                </div>

                <!-- Quick Search Input -->
                <div class="search-box" style="min-width: 200px; flex: 1;">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>
                  <input id="capacitySearchInput" type="text" class="search-input" placeholder="Tìm theo Model, Bo mạch, Ghi chú..." value="${searchVal}" oninput="handleCapacitySearch(this.value)">
                </div>

                <!-- Reset Button -->
                <button type="button" class="btn btn-secondary" onclick="handleResetHardtestFilters()" style="padding: 0.35rem 0.65rem; font-size: 0.75rem; display: inline-flex; align-items: center; gap: 0.3rem;" title="Đặt lại bộ lọc về mặc định">
                  <span>↺ Đặt lại</span>
                </button>
              </div>

              <!-- Export Buttons for Hardtest Table -->
              <div style="display: flex; align-items: center; gap: 0.5rem;">
                <button type="button" class="sim-btn-export-sheet" onclick="handleExportHardtestCapacityCSV()" title="Xuất toàn bộ bảng Hardtest ra file CSV">
                  <span>📥 Xuất Sheet CSV</span>
                </button>
                <button type="button" class="sim-btn-copy-sheet" onclick="handleCopyHardtestCapacityClipboard()" title="Sao chép bảng Hardtest vào Clipboard để dán vào Google Sheets">
                  <span>📋 Sao Chép Google Sheets</span>
                </button>
              </div>
            </div>
          </div>
        `;
        html += renderMasterHardtestCapacityMatrix(htItems, shiftHours, currentHtMetricMode);
      } else if (viewMode === 'SIMULATOR') {
        html += renderHardtestCapacitySimulator(htData, htItems, shiftHours);
      }
    } else {
      // ASSEMBLY STAGE (GIỮ NGUYÊN 100% CẤU TRÚC VÀ LOGIC HIỆN TẠI)
      if (viewMode === 'MATRIX') {
        html += `
          <!-- 2. TỔNG HỢP CẢNH BÁO HIỆU SUẤT THEO TỪNG KÍP A - B - C - D -->
          ${renderAssemblyKipSummaryCards(asmItems, allLines)}

          ${renderAssemblyKipAndPlanAlertPanel(asmItems, allLines, asmData, simFromDate, simToDate)}

          <!-- 3. FILTER & TOOLBAR (MATRIX MODE) -->
          <div class="card" style="margin-bottom: 1.25rem; padding: 0.85rem 1.15rem; background: rgba(15, 23, 42, 0.7); border: 1px solid var(--border-glass);">
            <div style="display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 0.75rem;">
              <div style="display: flex; align-items: center; gap: 0.65rem; flex-wrap: wrap; flex: 1;">
                <!-- Group Model Select -->
                <div style="display: flex; align-items: center; gap: 0.35rem;">
                  <span style="font-size: 0.75rem; font-weight: 700; color: #60a5fa;">🏷️ Group Model:</span>
                  <select id="capacityGroupSelect" class="select-filter font-mono" style="font-size: 0.775rem; min-width: 175px;" onchange="handleCapacityGroupChange(this.value)">
                    <option value="ALL" ${currentGroup === 'ALL' ? 'selected' : ''}>Tất cả Group Model (${allGroups.length})</option>
                    ${allGroups.map(g => `<option value="${g.group}" ${currentGroup === g.group ? 'selected' : ''}>${g.group} (${g.boardsCount} bo)</option>`).join('')}
                  </select>
                </div>

                <!-- Line Select -->
                <div style="display: flex; align-items: center; gap: 0.35rem;">
                  <span style="font-size: 0.75rem; font-weight: 700; color: #a78bfa;">🏭 Line:</span>
                  <select id="capacityLineSelect" class="select-filter font-mono" style="font-size: 0.775rem; min-width: 145px;" onchange="handleCapacityLineChange(this.value)">
                    <option value="ALL" ${currentLine === 'ALL' ? 'selected' : ''}>Tất cả Line (${allLines.filter(l => l.supportedBoardsCount > 0).length})</option>
                    ${allLines.filter(l => l.supportedBoardsCount > 0).map(l => `<option value="${l.id}" ${currentLine === l.id ? 'selected' : ''}>${l.name} (${l.supportedBoardsCount} bo - TB ${l.avgPerfPct}%)</option>`).join('')}
                  </select>
                </div>

                <!-- Working Time Select -->
                <div style="display: flex; align-items: center; gap: 0.35rem;">
                  <span style="font-size: 0.75rem; font-weight: 700; color: #fbbf24;">⏱️ Thời Gian:</span>
                  <select id="capacityShiftHoursSelect" class="select-filter font-mono" style="font-size: 0.775rem; min-width: 170px;" onchange="handleCapacityShiftHoursChange(this.value)">
                    <option value="21.41" ${shiftHours === 21.41 ? 'selected' : ''}>Cả Ngày (21.41h: Ngày 10.83 + Đêm 10.58)</option>
                    <option value="10.83" ${shiftHours === 10.83 ? 'selected' : ''}>Ca Ngày (10.83 Giờ)</option>
                    <option value="10.58" ${shiftHours === 10.58 ? 'selected' : ''}>Ca Đêm (10.58 Giờ)</option>
                    <option value="12.0" ${shiftHours === 12.0 ? 'selected' : ''}>Ca 12 Giờ</option>
                  </select>
                </div>

                <!-- Quick Search Input -->
                <div class="search-box" style="min-width: 200px; flex: 1;">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>
                  <input id="capacitySearchInput" type="text" class="search-input" placeholder="Tìm theo Product Name 1C, Model hoặc Bo mạch..." value="${searchVal}" oninput="handleCapacitySearch(this.value)">
                </div>

                <!-- Reset Button -->
                <button type="button" class="btn btn-secondary" onclick="handleResetCapacityFilters()" style="padding: 0.35rem 0.65rem; font-size: 0.75rem; display: inline-flex; align-items: center; gap: 0.3rem;" title="Đặt lại bộ lọc về mặc định">
                  <span>↺ Đặt lại</span>
                </button>
              </div>
            </div>
          </div>
        `;
        html += renderMasterCapacityMatrix(asmItems, allLines, shiftHours);
      } else if (viewMode === 'SIMULATOR') {
        html += renderCapacitySimulator(allGroups, asmItems, shiftHours, allLines);
      }
    }

    html += `</div>`;
    container.innerHTML = html;
    updateSimulatorStickyOffsets();

    // Khôi phục vị trí cuộn mượt mà & chính xác tuyệt đối (giữ nguyên vị trí dòng và cột người dùng đang thao tác)
    const restoreCapacityScrolls = () => {
      if (prevWinY > 0 || prevWinX > 0) {
        window.scrollTo(prevWinX, prevWinY);
      }
      const newSim = document.getElementById('simTableScrollWrapper');
      if (newSim && prevSimScrollTop !== null) {
        newSim.scrollTop = prevSimScrollTop;
        newSim.scrollLeft = prevSimScrollLeft;
      }
      const newHt = document.getElementById('hardtestSimTableScrollWrapper');
      if (newHt && prevHtScrollTop !== null) {
        newHt.scrollTop = prevHtScrollTop;
        newHt.scrollLeft = prevHtScrollLeft;
      }
      if (prevActiveRowKey && prevActiveShift) {
        try {
          const matchingEl = container.querySelector(`[data-row-key="${CSS.escape(prevActiveRowKey)}"][data-shift="${prevActiveShift}"]`);
          if (matchingEl && document.activeElement !== matchingEl) {
            try { matchingEl.focus({ preventScroll: true }); } catch (e) { matchingEl.focus(); }
          }
        } catch (e) {}
      } else if (prevActiveId) {
        const matchingId = document.getElementById(prevActiveId);
        if (matchingId && document.activeElement !== matchingId) {
          try { matchingId.focus({ preventScroll: true }); } catch (e) { matchingId.focus(); }
        }
      }
    };

    restoreCapacityScrolls();
    if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(restoreCapacityScrolls);
    }
    setTimeout(restoreCapacityScrolls, 25);
    setTimeout(restoreCapacityScrolls, 80);
  };

  /**
   * Dynamically adjust simulator table sticky top offsets to ensure pixel-perfect freezing
   */
  function updateSimulatorStickyOffsets() {
    if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(() => {
        const tbl = document.querySelector('.sim-table');
        if (!tbl) return;
        const r1 = tbl.querySelector('.sim-header-titles');
        const r2 = tbl.querySelector('.sim-sticky-totals-row');
        if (r1) {
          const h1 = r1.getBoundingClientRect().height || r1.offsetHeight;
          if (h1 > 0) tbl.style.setProperty('--sim-header-h', Math.round(h1) + 'px');
        }
        if (r2) {
          const h2 = r2.getBoundingClientRect().height || r2.offsetHeight;
          if (h2 > 0) tbl.style.setProperty('--sim-totals-h', Math.round(h2) + 'px');
        }
      });
    }
  }

  if (typeof window !== 'undefined' && !window._simResizeListenerAdded) {
    window.addEventListener('resize', updateSimulatorStickyOffsets);
    window._simResizeListenerAdded = true;
  }

  // ============================================================================
  // CẢNH BÁO HIỆU SUẤT (< 85%) THEO KÍP A - B - C - D & ĐỐI CHIẾU KẾ HOẠCH SẢN XUẤT
  // ============================================================================
  window._asmAlertPanelCollapsed = false;
  window._asmPlanAlertScope = 'NEXT14'; // 'RANGE' | 'NEXT14' | 'ALL'
  window._asmKipAlertSelected = 'ALL';  // 'ALL' | 'A' | 'B' | 'C' | 'D'

  window.handleToggleAsmAlertPanel = function() {
    window._asmAlertPanelCollapsed = !window._asmAlertPanelCollapsed;
    if (typeof window.renderCapacityView === 'function') window.renderCapacityView();
  };

  window.handleAsmPlanAlertScopeChange = function(scopeVal) {
    window._asmPlanAlertScope = scopeVal || 'NEXT14';
    if (typeof window.renderCapacityView === 'function') window.renderCapacityView();
  };

  window.handleAsmKipAlertSelect = function(kipCode) {
    window._asmKipAlertSelected = (window._asmKipAlertSelected === kipCode) ? 'ALL' : kipCode;
    if (typeof window.renderCapacityView === 'function') window.renderCapacityView();
  };

  function _asmDmKeyToIso(dmKey) {
    const parts = String(dmKey || '').trim().split('/');
    if (parts.length !== 3) return '';
    const m = parts[0].padStart(2, '0');
    const d = parts[1].padStart(2, '0');
    const y = parts[2].length === 2 ? ('20' + parts[2]) : parts[2];
    return `${y}-${m}-${d}`;
  }

  function _asmIsoToVnDay(iso) {
    if (!iso || iso.length < 10) return iso || '';
    const [y, m, d] = iso.split('-').map(Number);
    const dt = new Date(y, m - 1, d);
    const dowMap = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'];
    return `${String(d).padStart(2, '0')}/${String(m).padStart(2, '0')}/${y} (${dowMap[dt.getDay()]})`;
  }

  function renderAssemblyKipSummaryCards(asmItems, allLines) {
    const KIPS = [
      { code: 'A', label: 'KÍP A', lines: ['1A', '2A', '3A'], grad: 'linear-gradient(90deg, #3b82f6, #60a5fa)' },
      { code: 'B', label: 'KÍP B', lines: ['1B', '2B', '3B'], grad: 'linear-gradient(90deg, #10b981, #34d399)' },
      { code: 'C', label: 'KÍP C', lines: ['1C', '2C', '3C'], grad: 'linear-gradient(90deg, #f59e0b, #fbbf24)' },
      { code: 'D', label: 'KÍP D', lines: ['1D', '2D', '3D'], grad: 'linear-gradient(90deg, #8b5cf6, #a855f7)' }
    ];
    const lineMetaById = {};
    (allLines || []).forEach(l => { lineMetaById[l.id] = l; });

    // Gom nhóm theo Model (Group + shortCode)
    const uniqueModelsMap = new Map();
    (asmItems || []).forEach(it => {
      const mKey = `${it.group || ''}||${it.shortCode || ''}`;
      if (!uniqueModelsMap.has(mKey)) {
        uniqueModelsMap.set(mKey, {
          group: it.group || '',
          shortCode: it.shortCode || '',
          lines: it.lines || {}
        });
      }
    });
    const uniqueModels = Array.from(uniqueModelsMap.values());
    const totalModels = uniqueModels.length;

    return `
      <div class="capacity-kpi-grid" id="asmKipSummaryCardsGrid">
        ${KIPS.map(k => {
          const gld = (lineMetaById[k.lines[0]] || {}).gld || '';
          const buckets = { none: [], p45: [], p65_70: [], p85: [], p100: [] };
          uniqueModels.forEach(m => {
            const perfs = k.lines
              .map(lid => (m.lines && m.lines[lid] ? Number(m.lines[lid].perfPct || 0) : 0))
              .filter(p => p > 0);
            const maxP = perfs.length > 0 ? Math.max(...perfs) : 0;
            const label = m.shortCode ? `${m.group} (${m.shortCode})` : m.group;
            if (maxP <= 0) buckets.none.push(label);
            else if (maxP <= 45) buckets.p45.push(label);
            else if (maxP < 85) buckets.p65_70.push(label);
            else if (maxP < 100) buckets.p85.push(label);
            else buckets.p100.push(label);
          });
          const under85Count = buckets.none.length + buckets.p45.length + buckets.p65_70.length;
          return `
            <div class="capacity-kpi-card" style="--kpi-accent: ${k.grad}; padding: 0.75rem 0.85rem;">
              <div class="capacity-kpi-label" style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 0.45rem;">
                <span style="font-weight: 800;">🏭 ${k.label}${gld ? ` — ${gld}` : ''}</span>
                <span class="font-mono" style="font-size: 0.7rem; color: #38bdf8; font-weight: 700;">${k.lines.join(' · ')}</span>
              </div>
              <div style="display: flex; flex-direction: column; gap: 0.28rem; font-size: 0.76rem;">
                <div style="display: flex; justify-content: space-between; align-items: center;" title="${buckets.none.join(', ') || 'Không có'}">
                  <span style="color: #f87171; font-weight: 700;">🔴 Chưa có Line nào (0%):</span>
                  <strong class="font-mono" style="color: #f87171;">${buckets.none.length} Model</strong>
                </div>
                <div style="display: flex; justify-content: space-between; align-items: center;" title="${buckets.p45.join(', ') || 'Không có'}">
                  <span style="color: #f87171; font-weight: 700;">🔴 Mức 45%:</span>
                  <strong class="font-mono" style="color: #f87171;">${buckets.p45.length} Model</strong>
                </div>
                <div style="display: flex; justify-content: space-between; align-items: center;" title="${buckets.p65_70.join(', ') || 'Không có'}">
                  <span style="color: #fbbf24; font-weight: 700;">⚠️ Mức 65% – 70%:</span>
                  <strong class="font-mono" style="color: #fbbf24;">${buckets.p65_70.length} Model</strong>
                </div>
                <div style="display: flex; justify-content: space-between; align-items: center;" title="${buckets.p85.join(', ') || 'Không có'}">
                  <span style="color: #e2e8f0; font-weight: 600;">⚡ Mức 85%:</span>
                  <strong class="font-mono" style="color: #e2e8f0;">${buckets.p85.length} Model</strong>
                </div>
                <div style="display: flex; justify-content: space-between; align-items: center;" title="${buckets.p100.join(', ') || 'Không có'}">
                  <span style="color: #34d399; font-weight: 700;">✅ Mức 100%:</span>
                  <strong class="font-mono" style="color: #34d399;">${buckets.p100.length} Model</strong>
                </div>
              </div>
              <div class="capacity-kpi-sub" style="margin-top: 0.45rem; padding-top: 0.35rem; border-top: 1px solid var(--border-glass); display: flex; justify-content: space-between; font-size: 0.72rem;">
                <span>Tổng: <strong>${totalModels} Model</strong></span>
                <span style="color: ${under85Count > 0 ? '#f87171' : '#34d399'}; font-weight: 800;">
                  ${under85Count > 0 ? `⚠️ ${under85Count} Model < 85%` : '✅ Đạt chuẩn 100%'}
                </span>
              </div>
            </div>
          `;
        }).join('')}
      </div>
    `;
  }

  function renderAssemblyKipAndPlanAlertPanel(asmItems, allLines, asmData, simFromDate, simToDate) {
    const KIPS = [
      { code: 'A', label: 'KÍP A', lines: ['1A', '2A', '3A'], accent: '#3b82f6' },
      { code: 'B', label: 'KÍP B', lines: ['1B', '2B', '3B'], accent: '#10b981' },
      { code: 'C', label: 'KÍP C', lines: ['1C', '2C', '3C'], accent: '#f59e0b' },
      { code: 'D', label: 'KÍP D', lines: ['1D', '2D', '3D'], accent: '#a855f7' }
    ];

    const lineMetaById = {};
    (allLines || []).forEach(l => { lineMetaById[l.id] = l; });

    // 1. Gom nhóm theo Model (Group + shortCode) để đánh giá gọn, không lặp nhiều bo cùng nhóm
    const uniqueModelsMap = new Map();
    (asmItems || []).forEach(it => {
      const mKey = `${it.group || ''}||${it.shortCode || ''}`;
      if (!uniqueModelsMap.has(mKey)) {
        uniqueModelsMap.set(mKey, {
          key: mKey,
          group: it.group || '',
          shortCode: it.shortCode || '',
          workcell: it.workcell || '',
          norm: it.norm || 0,
          lines: it.lines || {}
        });
      }
    });
    const uniqueModels = Array.from(uniqueModelsMap.values());

    // 2. Phân tích Cảnh Báo Hiệu Suất < 85% cho từng Kíp (A, B, C, D)
    const kipStats = KIPS.map(k => {
      const firstMeta = lineMetaById[k.lines[0]] || {};
      const gldName = firstMeta.gld || '';
      const updatedDate = k.lines.map(id => (lineMetaById[id] || {}).updatedDate).find(Boolean) || '';
      const noLine85Models = [];   // Tất cả line trong Kíp đều < 85% (hoặc chưa làm được)
      const hasLowLineModels = []; // Có ít nhất 1 line trong Kíp đang < 85% (nhưng Kíp vẫn có line >= 85%)

      uniqueModels.forEach(m => {
        const linePerfsInKip = k.lines.map(lid => {
          const info = m.lines && m.lines[lid];
          return { lid, pct: info ? Number(info.perfPct || 0) : 0 };
        });
        const activeInKip = linePerfsInKip.filter(x => x.pct > 0);
        const maxInKip = activeInKip.length > 0 ? Math.max(...activeInKip.map(x => x.pct)) : 0;
        const lowLines = activeInKip.filter(x => x.pct < 85);
        const okLines = activeInKip.filter(x => x.pct >= 85);

        if (maxInKip < 85) {
          noLine85Models.push({
            model: m,
            maxInKip,
            lowLines,
            hasAnyLine: activeInKip.length > 0
          });
        } else if (lowLines.length > 0) {
          hasLowLineModels.push({
            model: m,
            maxInKip,
            lowLines,
            okLines
          });
        }
      });

      return {
        ...k,
        gldName,
        updatedDate,
        noLine85Models,
        hasLowLineModels,
        totalWarnModels: noLine85Models.length + hasLowLineModels.length
      };
    });

    // 3. Đối chiếu Kế Hoạch Sản Xuất (Data_Mass) — Cảnh báo Ngày có KH nhưng KHÔNG có Line nào hiệu suất > 85%
    const dm = (window.AppStore && window.AppStore.dataMass) || window.DATAMASS_DATA_V01 || window.DATAMASS_DATA_V00 || null;
    const dmItems = (dm && Array.isArray(dm.items)) ? dm.items : [];
    const dmDates = (dm && Array.isArray(dm.dates)) ? dm.dates : [];
    const asmDmItems = dmItems.filter(it => String(it.stage || '').toUpperCase().includes('ASSEMBLY'));

    const activeWcFilter = (window.AppStore && window.AppStore.selectedWorkcell) || 'ALL';
    const scope = window._asmPlanAlertScope || 'NEXT14';
    const baseFromIso = simFromDate || new Date().toISOString().slice(0, 10);
    const next14Date = (() => {
      const [y, m, d] = baseFromIso.split('-').map(Number);
      const dt = new Date(y, (m || 1) - 1, (d || 1) + 14);
      return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
    })();

    const candidateDateKeys = dmDates.filter(dk => {
      const iso = _asmDmKeyToIso(dk);
      if (!iso) return false;
      if (scope === 'RANGE') return iso >= baseFromIso && iso <= (simToDate || baseFromIso);
      if (scope === 'NEXT14') return iso >= baseFromIso && iso <= next14Date;
      return iso >= baseFromIso; // 'ALL' = từ ngày bắt đầu bộ lọc trở đi
    });

    // Gom nhóm KH theo (dateIso + capGroup + shortCode)
    const planAlertRows = [];
    const prod12Ids = ['1A', '2A', '3A', '1B', '2B', '3B', '1C', '2C', '3C', '1D', '2D', '3D'];
    const kipLinesMap = { A: ['1A', '2A', '3A'], B: ['1B', '2B', '3B'], C: ['1C', '2C', '3C'], D: ['1D', '2D', '3D'] };

    candidateDateKeys.forEach(dk => {
      const iso = _asmDmKeyToIso(dk);
      const rot = (typeof window.getShiftRotation === 'function') ? window.getShiftRotation(dk) : { day: 'A', night: 'B' };
      const dayKip = (rot && rot.day) ? String(rot.day).toUpperCase() : '';
      const nightKip = (rot && rot.night) ? String(rot.night).toUpperCase() : '';
      const workingKips = [dayKip, nightKip].filter(k => kipLinesMap[k]);
      const workingLines = workingKips.flatMap(k => kipLinesMap[k]);

      const aggByModel = new Map();
      asmDmItems.forEach(dmIt => {
        const pTotal = Number((dmIt.plan && dmIt.plan[dk]) || 0);
        const pDay = Number((dmIt.planDay && dmIt.planDay[dk]) || 0);
        const pNight = Number((dmIt.planNight && dmIt.planNight[dk]) || 0);
        const qty = pTotal > 0 ? pTotal : (pDay + pNight);
        if (qty <= 0) return;

        const capResolved = resolveModelLineCapacity(dmIt, asmData);
        const capMatch = capResolved && capResolved.capMatch ? capResolved.capMatch : null;
        const mGroup = capMatch ? capMatch.group : (dmIt.model || dmIt.productName1C || 'Chưa xác định');
        const mShort = capMatch ? (capMatch.shortCode || '') : '';
        const mWc = (capMatch && capMatch.workcell) || (dmIt.wca ? 'WCA' : (dmIt.wcb ? 'WCB' : ''));
        if (activeWcFilter !== 'ALL' && mWc && mWc !== activeWcFilter) return;

        const aggKey = `${mGroup}||${mShort}`;
        if (!aggByModel.has(aggKey)) {
          aggByModel.set(aggKey, {
            dateKey: dk,
            iso,
            dayKip,
            nightKip,
            workingKips,
            workingLines,
            group: mGroup,
            shortCode: mShort,
            workcell: mWc,
            planQty: 0,
            planDayQty: 0,
            planNightQty: 0,
            linesObj: (capMatch && capMatch.lines) ? capMatch.lines : {}
          });
        }
        const entry = aggByModel.get(aggKey);
        entry.planQty += qty;
        entry.planDayQty += pDay;
        entry.planNightQty += pNight;
      });

      aggByModel.forEach(entry => {
        const workingPerfs = entry.workingLines
          .map(lid => ({ lid, pct: (entry.linesObj[lid] ? Number(entry.linesObj[lid].perfPct || 0) : 0) }))
          .filter(x => x.pct > 0);
        const maxWorkingPerf = workingPerfs.length > 0 ? Math.max(...workingPerfs.map(x => x.pct)) : 0;
        const bestWorkingLines = workingPerfs.filter(x => x.pct === maxWorkingPerf).map(x => x.lid);

        const allPlantPerfs = prod12Ids
          .map(lid => ({ lid, pct: (entry.linesObj[lid] ? Number(entry.linesObj[lid].perfPct || 0) : 0) }))
          .filter(x => x.pct > 0);
        const maxPlantPerf = allPlantPerfs.length > 0 ? Math.max(...allPlantPerfs.map(x => x.pct)) : 0;
        const plantOver85Lines = allPlantPerfs.filter(x => x.pct > 85);

        // Điều kiện cảnh báo theo yêu cầu: Ngày có KH nhưng KHÔNG có Line trực nào hiệu suất > 85%
        // (hoặc toàn xưởng không có Line nào > 85%)
        if (maxWorkingPerf <= 85) {
          planAlertRows.push({
            ...entry,
            maxWorkingPerf,
            bestWorkingLines,
            workingPerfs,
            maxPlantPerf,
            plantOver85Lines,
            severity: maxPlantPerf <= 85 ? 'CRITICAL_PLANT' : 'CRITICAL_SHIFT'
          });
        }
      });
    });

    planAlertRows.sort((a, b) => a.iso.localeCompare(b.iso) || b.planQty - a.planQty);

    const totalCriticalPlant = planAlertRows.filter(r => r.severity === 'CRITICAL_PLANT').length;
    const totalCriticalShift = planAlertRows.filter(r => r.severity === 'CRITICAL_SHIFT').length;
    const isCollapsed = Boolean(window._asmAlertPanelCollapsed);
    const selectedKip = window._asmKipAlertSelected || 'ALL';

    return `
      <div class="card" id="asmKipPlanAlertPanel" style="margin-bottom: 1rem; padding: 0.85rem 1.1rem; border: 1px solid rgba(239, 68, 68, 0.45); background: rgba(15, 23, 42, 0.78);">
        <div style="display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 0.6rem; ${isCollapsed ? '' : 'margin-bottom: 0.85rem; padding-bottom: 0.65rem; border-bottom: 1px solid var(--border-glass);'}">
          <div style="display: flex; align-items: center; gap: 0.55rem; flex-wrap: wrap;">
            <span style="font-size: 1.05rem;">🚨</span>
            <span style="font-weight: 800; font-size: 0.9rem; color: #f87171;">CẢNH BÁO HIỆU SUẤT LINE (&lt; 85%) THEO KÍP A–B–C–D &amp; ĐỐI CHIẾU KẾ HOẠCH SẢN XUẤT</span>
            <span class="badge badge-red" style="font-size: 0.72rem; font-weight: 800;">
              ${planAlertRows.length > 0 ? `🔴 ${planAlertRows.length} cảnh báo KH không có Line &gt; 85%` : '✅ Mọi ngày KH đều có Line &gt; 85%'}
            </span>
          </div>
          <div style="display: flex; align-items: center; gap: 0.45rem;">
            <button type="button" class="btn btn-secondary" onclick="handleToggleAsmAlertPanel()" style="font-size: 0.73rem; padding: 0.25rem 0.65rem;">
              ${isCollapsed ? '🔽 Mở rộng cảnh báo' : '🔼 Thu gọn'}
            </button>
          </div>
        </div>

        ${isCollapsed ? '' : `
          <!-- PHẦN A: CẢNH BÁO HIỆU SUẤT < 85% THEO TỪNG KÍP (A - B - C - D) -->
          <div style="margin-bottom: 0.95rem;">
            <div style="display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 0.5rem; margin-bottom: 0.55rem;">
              <div style="font-size: 0.8rem; font-weight: 800; color: #e2e8f0;">
                1️⃣ Cảnh báo Model có hiệu suất Line &lt; 85% theo từng Kíp (Click vào Model để lọc nhanh bảng Ma trận):
              </div>
              <div style="font-size: 0.72rem; color: var(--text-muted);">
                🔴 Chưa có Line ≥ 85% trong Kíp &nbsp;|&nbsp; ⚠️ Có Line phụ &lt; 85%
              </div>
            </div>

            <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(260px, 1fr)); gap: 0.7rem;">
              ${kipStats.map(k => {
                const isActiveKip = selectedKip === k.code;
                return `
                  <div style="border: 1px solid ${k.noLine85Models.length > 0 ? 'rgba(239, 68, 68, 0.4)' : 'var(--border-glass)'}; border-top: 3px solid ${k.accent}; border-radius: 10px; padding: 0.65rem 0.75rem; background: rgba(15, 23, 42, 0.65);">
                    <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 0.4rem;">
                      <div>
                        <span style="font-weight: 800; font-size: 0.86rem; color: #f8fafc;">${k.label}</span>
                        ${k.gldName ? `<span style="font-size: 0.72rem; color: #94a3b8; margin-left: 0.35rem;">(GLD: ${k.gldName})</span>` : ''}
                      </div>
                      <span class="font-mono" style="font-size: 0.7rem; color: #38bdf8; font-weight: 700;">${k.lines.join(' · ')}</span>
                    </div>

                    <div style="display: flex; gap: 0.35rem; flex-wrap: wrap; margin-bottom: 0.45rem;">
                      <span style="font-size: 0.7rem; font-weight: 800; padding: 0.14rem 0.45rem; border-radius: 6px; background: rgba(239, 68, 68, 0.16); color: #f87171; border: 1px solid rgba(239, 68, 68, 0.35);">
                        🔴 ${k.noLine85Models.length} Model chưa đạt ≥85%
                      </span>
                      <span style="font-size: 0.7rem; font-weight: 700; padding: 0.14rem 0.45rem; border-radius: 6px; background: rgba(245, 158, 11, 0.14); color: #fbbf24; border: 1px solid rgba(245, 158, 11, 0.3);">
                        ⚠️ ${k.hasLowLineModels.length} Model có Line &lt;85%
                      </span>
                    </div>

                    <div style="max-height: ${isActiveKip ? '340px' : '155px'}; overflow-y: auto; display: flex; flex-direction: column; gap: 0.3rem; padding-right: 0.2rem;">
                      ${k.noLine85Models.map(item => {
                        const detailTxt = item.hasAnyLine
                          ? item.lowLines.map(x => `${x.lid}: ${x.pct}%`).join(', ')
                          : 'Chưa có Line nào';
                        const labelModel = item.model.shortCode ? `${item.model.group} (${item.model.shortCode})` : item.model.group;
                        return `
                          <div onclick="handleCapacityGroupChange('${item.model.group.replace(/'/g, "\\'")}')" style="cursor: pointer; display: flex; justify-content: space-between; align-items: center; gap: 0.4rem; padding: 0.24rem 0.45rem; border-radius: 6px; background: rgba(239, 68, 68, 0.1); border: 1px solid rgba(239, 68, 68, 0.25); font-size: 0.72rem;" title="Click để lọc bảng Ma trận theo ${item.model.group}">
                            <span style="font-weight: 700; color: #f8fafc; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;">🔴 ${labelModel}</span>
                            <span class="font-mono" style="font-weight: 800; color: #f87171; white-space: nowrap;">${detailTxt}</span>
                          </div>
                        `;
                      }).join('')}
                      ${k.hasLowLineModels.map(item => {
                        const lowTxt = item.lowLines.map(x => `${x.lid}: ${x.pct}%`).join(', ');
                        const labelModel = item.model.shortCode ? `${item.model.group} (${item.model.shortCode})` : item.model.group;
                        return `
                          <div onclick="handleCapacityGroupChange('${item.model.group.replace(/'/g, "\\'")}')" style="cursor: pointer; display: flex; justify-content: space-between; align-items: center; gap: 0.4rem; padding: 0.22rem 0.45rem; border-radius: 6px; background: rgba(245, 158, 11, 0.08); border: 1px solid rgba(245, 158, 11, 0.22); font-size: 0.71rem;" title="Kíp vẫn có Line đạt ≥85%: ${item.okLines.map(x => x.lid + ' (' + x.pct + '%)').join(', ')}">
                            <span style="font-weight: 600; color: #e2e8f0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;">⚠️ ${labelModel}</span>
                            <span class="font-mono" style="font-weight: 700; color: #fbbf24; white-space: nowrap;">${lowTxt}</span>
                          </div>
                        `;
                      }).join('')}
                      ${k.totalWarnModels === 0 ? `<div style="font-size: 0.74rem; color: #34d399; padding: 0.35rem 0;">✅ Toàn bộ các Line trong ${k.label} đều đạt ≥ 85%!</div>` : ''}
                    </div>
                  </div>
                `;
              }).join('')}
            </div>
          </div>

          <!-- PHẦN B: ĐỐI CHIẾU KẾ HOẠCH SẢN XUẤT (DATA_MASS) — CẢNH BÁO NGÀY CÓ KH NHƯNG KHÔNG CÓ LINE > 85% -->
          <div style="border-top: 1px solid var(--border-glass); padding-top: 0.75rem;">
            <div style="display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 0.55rem; margin-bottom: 0.55rem;">
              <div style="display: flex; align-items: center; gap: 0.5rem; flex-wrap: wrap;">
                <span style="font-size: 0.82rem; font-weight: 800; color: #f87171;">
                  2️⃣ Đối chiếu Kế Hoạch Sản Xuất (Data_Mass): Ngày có KH nhưng KHÔNG có Line trực nào hiệu suất &gt; 85%
                </span>
                ${totalCriticalPlant > 0 ? `<span style="font-size: 0.7rem; font-weight: 800; padding: 0.14rem 0.45rem; border-radius: 6px; background: rgba(220, 38, 38, 0.22); color: #f87171; border: 1px solid rgba(239, 68, 68, 0.5);">🚨 ${totalCriticalPlant} dòng Toàn xưởng không có Line &gt;85%</span>` : ''}
                ${totalCriticalShift > 0 ? `<span style="font-size: 0.7rem; font-weight: 800; padding: 0.14rem 0.45rem; border-radius: 6px; background: rgba(245, 158, 11, 0.18); color: #fbbf24; border: 1px solid rgba(245, 158, 11, 0.4);">⚠️ ${totalCriticalShift} dòng Kíp trực không có Line &gt;85%</span>` : ''}
              </div>
              <div style="display: flex; align-items: center; gap: 0.35rem; flex-wrap: wrap;">
                <span style="font-size: 0.72rem; color: var(--text-muted); font-weight: 700;">Phạm vi đối chiếu KH:</span>
                <button type="button" class="btn ${scope === 'NEXT14' ? 'btn-primary active' : 'btn-secondary'}" onclick="handleAsmPlanAlertScopeChange('NEXT14')" style="font-size: 0.7rem; padding: 0.2rem 0.5rem;">📅 14 ngày tới</button>
                <button type="button" class="btn ${scope === 'RANGE' ? 'btn-primary active' : 'btn-secondary'}" onclick="handleAsmPlanAlertScopeChange('RANGE')" style="font-size: 0.7rem; padding: 0.2rem 0.5rem;">🎯 Theo ngày lọc (${baseFromIso.slice(5)}→${(simToDate || baseFromIso).slice(5)})</button>
                <button type="button" class="btn ${scope === 'ALL' ? 'btn-primary active' : 'btn-secondary'}" onclick="handleAsmPlanAlertScopeChange('ALL')" style="font-size: 0.7rem; padding: 0.2rem 0.5rem;">📆 Toàn bộ KH sắp tới</button>
              </div>
            </div>

            ${planAlertRows.length === 0 ? `
              <div style="padding: 0.65rem 0.9rem; border-radius: 8px; background: rgba(16, 185, 129, 0.1); border: 1px solid rgba(16, 185, 129, 0.3); font-size: 0.78rem; color: #34d399; font-weight: 700;">
                ✅ Trong phạm vi đang đối chiếu (${candidateDateKeys.length} ngày), tất cả các Model có Kế Hoạch Sản Xuất đều có ít nhất 1 Line trong Kíp trực đạt hiệu suất &gt; 85%!
              </div>
            ` : `
              <div style="overflow-x: auto; max-height: 290px; border: 1px solid var(--border-glass); border-radius: 8px;">
                <table style="width: 100%; border-collapse: collapse; font-size: 0.76rem;">
                  <thead style="position: sticky; top: 0; z-index: 3;">
                    <tr style="background: rgba(15, 23, 42, 0.96);">
                      <th style="padding: 0.45rem 0.6rem; text-align: left; border-bottom: 1px solid var(--border-glass);">NGÀY KH</th>
                      <th style="padding: 0.45rem 0.6rem; text-align: left; border-bottom: 1px solid var(--border-glass);">KÍP TRỰC (NGÀY / ĐÊM)</th>
                      <th style="padding: 0.45rem 0.6rem; text-align: left; border-bottom: 1px solid var(--border-glass);">MODEL (WORKCELL)</th>
                      <th style="padding: 0.45rem 0.6rem; text-align: right; border-bottom: 1px solid var(--border-glass);">SL KẾ HOẠCH</th>
                      <th style="padding: 0.45rem 0.6rem; text-align: left; border-bottom: 1px solid var(--border-glass);">HIỆU SUẤT CAO NHẤT KÍP TRỰC</th>
                      <th style="padding: 0.45rem 0.6rem; text-align: left; border-bottom: 1px solid var(--border-glass);">ĐỀ XUẤT ĐIỀU CHỈNH / BÁO CÁO CẤP TRÊN</th>
                    </tr>
                  </thead>
                  <tbody>
                    ${planAlertRows.map(r => {
                      const labelModel = r.shortCode ? `${r.group} (${r.shortCode})` : r.group;
                      const bestWorkingText = r.maxWorkingPerf > 0
                        ? `🔴 ${r.maxWorkingPerf}% (${r.bestWorkingLines.join(', ')})`
                        : `🔴 0% (Kíp trực chưa làm được)`;
                      const suggestionHtml = r.severity === 'CRITICAL_PLANT'
                        ? `<span style="color: #f87171; font-weight: 800;">🚨 Toàn xưởng không có Line &gt; 85% (Max: ${r.maxPlantPerf}%) → BẮT BUỘC điều chỉnh KH &amp; Báo cáo Cấp trên</span>`
                        : `<span style="color: #fbbf24; font-weight: 700;">📢 Kíp trực không đạt &gt;85% → Chuyển KH sang ngày có Line đạt &gt;85% (${r.plantOver85Lines.map(x => `${x.lid}: ${x.pct}%`).join(', ')}) hoặc Báo cáo Cấp trên</span>`;
                      return `
                        <tr style="border-bottom: 1px solid rgba(148, 163, 184, 0.14);">
                          <td class="font-mono" style="padding: 0.42rem 0.6rem; font-weight: 800; white-space: nowrap;">${_asmIsoToVnDay(r.iso)}</td>
                          <td style="padding: 0.42rem 0.6rem; white-space: nowrap;">
                            <span style="font-weight: 700; color: #38bdf8;">☀️ Kíp ${r.dayKip || '--'}</span>
                            <span style="color: #64748b;"> / </span>
                            <span style="font-weight: 700; color: #c084fc;">🌙 Kíp ${r.nightKip || '--'}</span>
                          </td>
                          <td style="padding: 0.42rem 0.6rem; font-weight: 800;">
                            <span onclick="handleCapacityGroupChange('${r.group.replace(/'/g, "\\'")}')" style="cursor: pointer; text-decoration: underline;" title="Click để xem Model này trong Ma trận Line">${labelModel}</span>
                            ${r.workcell ? `<span class="badge ${r.workcell === 'WCA' ? 'badge-blue' : 'badge-purple'}" style="font-size: 0.65rem; margin-left: 0.3rem;">${r.workcell}</span>` : ''}
                          </td>
                          <td class="font-mono" style="padding: 0.42rem 0.6rem; text-align: right; font-weight: 800; color: #38bdf8; white-space: nowrap;">${Math.round(r.planQty).toLocaleString('vi-VN')} pcs</td>
                          <td class="font-mono" style="padding: 0.42rem 0.6rem; font-weight: 800; color: #f87171; white-space: nowrap;">${bestWorkingText}</td>
                          <td style="padding: 0.42rem 0.6rem; line-height: 1.35;">${suggestionHtml}</td>
                        </tr>
                      `;
                    }).join('')}
                  </tbody>
                </table>
              </div>
            `}
          </div>
        `}
      </div>
    `;
  }

  /**
   * RENDER MASTER CAPACITY MATRIX TABLE (FACTORY LINES: KÍP A -> B -> C -> D)
   */
  function renderMasterCapacityMatrix(items, allLines, shiftHours) {
    if (!items || items.length === 0) {
      return `
        <div class="card" style="padding: 3rem; text-align: center; color: var(--text-muted);">
          <div style="font-size: 2rem; margin-bottom: 0.5rem;">🔍</div>
          <div style="font-size: 1rem; font-weight: 700; color: #f8fafc;">Không tìm thấy bo mạch nào phù hợp với bộ lọc</div>
          <p style="font-size: 0.8rem; margin-top: 0.35rem;">Vui lòng thử chọn lại Group Model hoặc xóa từ khóa tìm kiếm.</p>
        </div>
      `;
    }

    let rowsHtml = items.map((it, idx) => {
      const uphStdText = it.uphStandard.toLocaleString('vi-VN');
      const planDayStd = it.dayCapacityStandard || it.shiftCapacityStandard || 0;
      const dayShiftStd = it.dayShiftCapacityStandard || Math.round(planDayStd * (10.83 / 21.41));
      const nightShiftStd = it.nightShiftCapacityStandard || Math.round(planDayStd * (10.58 / 21.41));

      let lineCellsHtml = allLines.map(line => {
        const isKipStart = ['1A', '1B', '1C', '1D', 'Support 1'].includes(line.id);
        const kipBorderStyle = isKipStart ? 'border-left: 2px solid rgba(56, 189, 248, 0.35);' : '';
        const lineInfo = it.lines && it.lines[line.id];
        if (!lineInfo) {
          return `<td class="perf-cell-empty" style="${kipBorderStyle}">--</td>`;
        }

        const pct = lineInfo.perfPct;
        const pillClass = pct >= 100 ? 'perf-pill-100' :
                          pct >= 85 ? 'perf-pill-85' :
                          pct >= 65 ? 'perf-pill-70' : 'perf-pill-45';

        const dayCap = lineInfo.actualDayCapacity || lineInfo.actualShiftCapacity || 0;
        const dayShiftCap = lineInfo.actualDayShiftCapacity || Math.round(dayCap * (10.83 / 21.41));
        const nightShiftCap = lineInfo.actualNightShiftCapacity || Math.round(dayCap * (10.58 / 21.41));

        const tooltipText = `Line ${line.id} • Hiệu suất: ${pct}%\n⏱️ Cycle time thực tế: ${lineInfo.actualCycleTime}s (Norm: ${it.norm}s)\n📦 Plan Thực Tế / Ngày (21.41h): ${dayCap.toLocaleString('vi-VN')} pcs\n  ☀️ Ca Ngày (10.83h): ${dayShiftCap.toLocaleString('vi-VN')} pcs\n  🌙 Ca Đêm (10.58h): ${nightShiftCap.toLocaleString('vi-VN')} pcs`;

        return `
          <td style="${kipBorderStyle}" title="${tooltipText.replace(/"/g, '&quot;')}">
            <div class="perf-cell-content">
              <span class="perf-pill ${pillClass}">${pct}%</span>
              <div class="perf-stat-stack">
                <span class="perf-stat-ct font-mono" title="Cycle time thực tế">⏱️ ${lineInfo.actualCycleTime}s</span>
                <span class="perf-stat-cap font-mono" title="Plan thực tế / Ngày (21.41h)">📦 ${dayCap.toLocaleString('vi-VN')}<span class="perf-stat-cap-unit">/ng</span></span>
              </div>
            </div>
          </td>
        `;
      }).join('');

      return `
        <tr class="hover-row">
          <td class="sticky-cap-stt" style="color: var(--text-muted); font-size: 0.75rem;">${idx + 1}</td>
          <td style="text-align: center; white-space: nowrap;">
            <span class="badge badge-purple" style="font-weight: 800; font-size: 0.75rem;">ASSEMBLY</span>
          </td>
          <td style="text-align: center; white-space: nowrap;">
            ${renderWorkcellBadge(it.workcell || it.factory)}
          </td>
          <td class="sticky-cap-group">
            <span style="font-weight: 800; color: #f8fafc; font-size: 0.825rem;">${it.group}</span>
          </td>
          <td class="sticky-cap-product1c" title="${it.productName1C || ''}">
            <span class="product-1c-badge">${it.productName1C || '--'}</span>
          </td>
          <td class="sticky-cap-board">
            <span class="font-mono" style="font-size: 0.775rem; color: #cbd5e1;" title="${it.board}">${it.board}</span>
          </td>
          <td class="sticky-cap-norm">
            <span class="badge badge-amber font-mono" style="font-weight: 800; font-size: 0.8rem;">
              ${it.norm}s
            </span>
          </td>
          <td style="text-align: right; font-weight: 700; color: #60a5fa;" class="font-mono">
            ${uphStdText}
          </td>
          <td style="text-align: right; font-weight: 800; color: #34d399;" class="font-mono" title="Plan Tiêu Chuẩn / Ngày (21.41h): ${planDayStd.toLocaleString('vi-VN')} pcs\n  ☀️ Ca Ngày (10.83h): ${dayShiftStd.toLocaleString('vi-VN')} pcs\n  🌙 Ca Đêm (10.58h): ${nightShiftStd.toLocaleString('vi-VN')} pcs">
            ${planDayStd.toLocaleString('vi-VN')}
          </td>
          ${lineCellsHtml}
        </tr>
      `;
    }).join('');

    return `
      <div class="capacity-table-wrap">
        <div style="padding: 0.65rem 1rem; background: rgba(11, 19, 41, 0.9); border-bottom: 1px solid var(--border-glass); display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 0.5rem;">
          <div style="display: flex; align-items: center; gap: 0.5rem; flex-wrap: wrap;">
            <span style="font-weight: 800; color: #38bdf8; font-size: 0.875rem;">📋 MA TRẬN ĐỊNH MỨC CYCLE TIME &amp; TẢI LINE (ASSEMBLY)</span>
            <span class="badge badge-blue" style="font-size: 0.72rem;">Đang hiển thị: ${items.length} Bo Mạch</span>
            ${(window.ASSEMBLY_CAPACITY_DATA && window.ASSEMBLY_CAPACITY_DATA.matrixLatestUpdate) ? `<span class="badge badge-green" style="font-size: 0.72rem;" title="Nguồn: Sheet Assembly Data từ dòng 86+ (vùng bôi vàng)">📅 Ma trận Row 86+ • Cập nhật: ${window.ASSEMBLY_CAPACITY_DATA.matrixLatestUpdate}</span>` : ''}
          </div>
          <div style="font-size: 0.75rem; color: var(--text-muted); display: flex; align-items: center; gap: 0.75rem;">
            <span>Chú thích ô Line: <span class="perf-pill perf-pill-100" style="font-size: 0.68rem; padding: 0.1rem 0.35rem;">Hiệu suất %</span> ➜ <span class="perf-stat-ct" style="font-size: 0.7rem;">⏱️ CT Thực tế</span> ➜ <span class="perf-stat-cap" style="font-size: 0.7rem;">📦 Plan / Ngày</span></span>
          </div>
        </div>

        <div style="overflow-x: auto; max-height: calc(100vh - 350px);">
          <table class="capacity-matrix-table">
            <thead>
              <tr>
                <th class="sticky-cap-stt">STT</th>
                <th style="min-width: 95px; text-align: center;">CÔNG ĐOẠN</th>
                <th style="min-width: 80px; text-align: center;">WORKCELL</th>
                <th class="sticky-cap-group" style="text-align: left;">GROUP MODEL</th>
                <th class="sticky-cap-product1c" style="text-align: left;">PRODUCT NAME 1C</th>
                <th class="sticky-cap-board" style="text-align: left;">MÃ BO MẠCH (BOARD)</th>
                <th class="sticky-cap-norm" title="Cycle time tiêu chuẩn từ sheet Assembly Data">NORM (s)</th>
                <th style="min-width: 80px; color: #60a5fa;" title="Units Per Hour Tiêu Chuẩn (3600 / Norm)">UPH STD</th>
                <th style="min-width: 120px; color: #34d399;" title="Plan Tiêu Chuẩn / Ngày khi đạt 100% hiệu suất (Ca Ngày 10.83h + Ca Đêm 10.58h = 21.41h = 77.076s)">
                  <div>PLAN STD / NGÀY</div>
                  <div style="font-size: 0.65rem; font-weight: normal; color: #94a3b8;">(21.41h / Ngày)</div>
                </th>
                ${allLines.map(l => {
                  const kipMatch = String(l.id || '').match(/^[1-3]([A-D])$/);
                  const kipTag = kipMatch ? `Kíp ${kipMatch[1]}` : (String(l.id || '').startsWith('Support') ? 'Support' : '');
                  const isKipStart = ['1A', '1B', '1C', '1D', 'Support 1'].includes(l.id);
                  const kipBorder = isKipStart ? 'border-left: 2px solid rgba(56, 189, 248, 0.45);' : '';
                  return `
                    <th style="min-width: 88px; ${kipBorder}" title="Line ${l.name}${l.leader ? ' - ' + l.leader : ''}${l.gld ? ' (GLD: ' + l.gld + ')' : ''}${l.updatedDate ? ' • Update: ' + l.updatedDate : ''} | Hỗ trợ ${l.supportedBoardsCount} bo mạch • Hiệu suất TB ${l.avgPerfPct}%">
                      ${kipTag ? `<div style="font-size: 0.62rem; font-weight: 800; color: #94a3b8; letter-spacing: 0.03em; text-transform: uppercase;">${kipTag}</div>` : ''}
                      <div style="font-size: 0.85rem; font-weight: 800; color: #38bdf8;">${l.name}</div>
                      ${l.leader ? `<div style="font-size: 0.66rem; font-weight: 600; color: #cbd5e1; white-space: nowrap;">${l.leader}</div>` : ''}
                      <div style="font-size: 0.68rem; font-weight: normal; color: #94a3b8;">${l.avgPerfPct > 0 ? l.avgPerfPct + '%' : '--'}</div>
                    </th>
                  `;
                }).join('')}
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

  /**
   * RENDER MASTER CAPACITY MATRIX TABLE FOR TOTAL HARDTEST (Hard Test / Optics ASM / Focus)
   */
  function renderMasterHardtestCapacityMatrix(items, shiftHours, metricMode) {
    if (!items || items.length === 0) {
      return `
        <div class="card" style="padding: 3rem; text-align: center; color: var(--text-muted);">
          <div style="font-size: 2rem; margin-bottom: 0.5rem;">🔍</div>
          <div style="font-size: 1rem; font-weight: 700; color: #f8fafc;">Không tìm thấy mã bo mạch / công đoạn nào phù hợp với bộ lọc</div>
          <p style="font-size: 0.8rem; margin-top: 0.35rem;">Vui lòng thử chọn lại Công đoạn, Group Model hoặc xóa từ khóa tìm kiếm.</p>
        </div>
      `;
    }

    // Calculations for totals
    let totalTbQty = 0;
    let totalDayShiftStd = 0;
    let totalDayShiftAct = 0;
    let totalNightShiftStd = 0;
    let totalNightShiftAct = 0;
    let totalFullDayStd = 0;
    let totalFullDayAct = 0;

    let rowsHtml = items.map((it, idx) => {
      const tbQty = it.tbQty || 0;
      totalTbQty += tbQty;

      const ctNormText = it.ctNorm > 0 ? `${it.ctNorm}s` : '--';
      const ctActualText = it.ctActual > 0 ? `${it.ctActual}s` : '--';
      const fttText = it.fttPct > 0 ? `${it.fttPct.toFixed(1)}%` : '--';
      const dtText = it.dtTotalPct > 0 ? `${it.dtTotalPct.toFixed(1)}%` : '2.5%';

      const uphStd = it.uphStandard || 0;
      const uphAct = it.uphActual || 0;
      const dayShiftStd = it.dayShiftCapacityStandard || 0;
      const dayShiftAct = it.dayShiftCapacityActual || 0;
      const nightShiftStd = it.nightShiftCapacityStandard || 0;
      const nightShiftAct = it.nightShiftCapacityActual || 0;
      const fullDayStd = it.totalDayCapacityStandard || (dayShiftStd + nightShiftStd);
      const fullDayAct = it.totalDayCapacityActual || (dayShiftAct + nightShiftAct);

      totalDayShiftStd += dayShiftStd;
      totalDayShiftAct += dayShiftAct;
      totalNightShiftStd += nightShiftStd;
      totalNightShiftAct += nightShiftAct;
      totalFullDayStd += fullDayStd;
      totalFullDayAct += fullDayAct;

      // Stage Badge
      let stageBadgeClass = 'badge-stage-hardtest';
      if (it.stage === 'OPTICS ASM') stageBadgeClass = 'badge-stage-optics';
      else if (it.stage === 'FOCUS') stageBadgeClass = 'badge-stage-focus';

      // Shared Note Badge
      const isShared = it.isShared || (it.note && it.note.toLowerCase().includes('dùng chung'));
      const noteBadgeHtml = isShared
        ? `<span class="badge badge-ht-shared" title="Dùng chung thiết bị Test Block cho nhóm bo mạch">🔗 Dùng Chung</span>`
        : `<span style="color: var(--text-muted); font-size: 0.75rem;">--</span>`;

      // FTT Badge Style
      let fttBadgeClass = 'badge-blue';
      if (it.fttPct >= 95) fttBadgeClass = 'badge-green';
      else if (it.fttPct < 90) fttBadgeClass = 'badge-amber';

      // UPH Cell HTML based on metricMode
      let uphCellHtml = '';
      if (metricMode === 'STANDARD') {
        uphCellHtml = `<td style="text-align: right; font-weight: 800; color: #60a5fa;" class="font-mono" title="UPH Tiêu Chuẩn = (3600 × ${tbQty} TB) ÷ ${it.ctNorm}s">${uphStd.toLocaleString('vi-VN')}</td>`;
      } else if (metricMode === 'BOTH') {
        uphCellHtml = `<td style="text-align: right;" class="font-mono" title="Tiêu chuẩn: ${uphStd} | Thực tế: ${uphAct}"><span style="color: #60a5fa; font-weight: 700;">${uphStd.toLocaleString('vi-VN')}</span> <span style="color: #64748b;">/</span> <span style="color: #22d3ee; font-weight: 800;">${uphAct.toLocaleString('vi-VN')}</span></td>`;
      } else {
        uphCellHtml = `<td style="text-align: right; font-weight: 800; color: #22d3ee;" class="font-mono" title="UPH Thực Tế = (3600 × ${tbQty} TB) ÷ ${it.ctActual}s">${uphAct.toLocaleString('vi-VN')}</td>`;
      }

      // Day Shift Cell HTML (10.83h)
      let dayShiftCellHtml = '';
      if (it.ctNorm > 0) {
        if (metricMode === 'STANDARD') {
          dayShiftCellHtml = `<td style="text-align: right; font-weight: 800; color: #fbbf24;" class="font-mono" title="Ca Ngày Tiêu Chuẩn (10.83h = 38,988s) = (38,988 × ${tbQty}) ÷ ${it.ctNorm}s">${dayShiftStd.toLocaleString('vi-VN')}</td>`;
        } else if (metricMode === 'BOTH') {
          dayShiftCellHtml = `<td style="text-align: right;" class="font-mono" title="Ca Ngày: Tiêu chuẩn ${dayShiftStd} | Thực tế ${dayShiftAct}"><span style="color: #94a3b8;">${dayShiftStd.toLocaleString('vi-VN')}</span> <span style="color: #64748b;">/</span> <span style="color: #fbbf24; font-weight: 800;">${dayShiftAct.toLocaleString('vi-VN')}</span></td>`;
        } else {
          dayShiftCellHtml = `<td style="text-align: right; font-weight: 800; color: #fbbf24;" class="font-mono" title="Ca Ngày Thực Tế (10.83h = 38,988s) = (38,988 × ${tbQty}) ÷ ${it.ctActual}s">${dayShiftAct.toLocaleString('vi-VN')}</td>`;
        }
      } else {
        dayShiftCellHtml = `<td style="text-align: right; color: var(--text-muted); font-size: 0.75rem;">--</td>`;
      }

      // Night Shift Cell HTML (10.58h)
      let nightShiftCellHtml = '';
      if (it.ctNorm > 0) {
        if (metricMode === 'STANDARD') {
          nightShiftCellHtml = `<td style="text-align: right; font-weight: 800; color: #818cf8;" class="font-mono" title="Ca Đêm Tiêu Chuẩn (10.58h = 38,088s) = (38,088 × ${tbQty}) ÷ ${it.ctNorm}s">${nightShiftStd.toLocaleString('vi-VN')}</td>`;
        } else if (metricMode === 'BOTH') {
          nightShiftCellHtml = `<td style="text-align: right;" class="font-mono" title="Ca Đêm: Tiêu chuẩn ${nightShiftStd} | Thực tế ${nightShiftAct}"><span style="color: #94a3b8;">${nightShiftStd.toLocaleString('vi-VN')}</span> <span style="color: #64748b;">/</span> <span style="color: #818cf8; font-weight: 800;">${nightShiftAct.toLocaleString('vi-VN')}</span></td>`;
        } else {
          nightShiftCellHtml = `<td style="text-align: right; font-weight: 800; color: #818cf8;" class="font-mono" title="Ca Đêm Thực Tế (10.58h = 38,088s) = (38,088 × ${tbQty}) ÷ ${it.ctActual}s">${nightShiftAct.toLocaleString('vi-VN')}</td>`;
        }
      } else {
        nightShiftCellHtml = `<td style="text-align: right; color: var(--text-muted); font-size: 0.75rem;">--</td>`;
      }

      // Full Day Cell HTML (21.41h)
      let fullDayCellHtml = '';
      if (it.ctNorm > 0) {
        if (metricMode === 'STANDARD') {
          fullDayCellHtml = `<td style="text-align: right; font-weight: 900; color: #34d399;" class="font-mono" title="Cả Ngày Tiêu Chuẩn (21.41h = 77,076s) = Ca Ngày (${dayShiftStd}) + Ca Đêm (${nightShiftStd})">${fullDayStd.toLocaleString('vi-VN')}</td>`;
        } else if (metricMode === 'BOTH') {
          fullDayCellHtml = `<td style="text-align: right;" class="font-mono" title="Cả Ngày: Tiêu chuẩn ${fullDayStd} | Thực tế ${fullDayAct}"><span style="color: #94a3b8;">${fullDayStd.toLocaleString('vi-VN')}</span> <span style="color: #64748b;">/</span> <span style="color: #34d399; font-weight: 900;">${fullDayAct.toLocaleString('vi-VN')}</span></td>`;
        } else {
          fullDayCellHtml = `<td style="text-align: right; font-weight: 900; color: #34d399;" class="font-mono" title="Cả Ngày Thực Tế (21.41h = 77,076s) = Ca Ngày (${dayShiftAct}) + Ca Đêm (${nightShiftAct})">${fullDayAct.toLocaleString('vi-VN')}</td>`;
        }
      } else {
        fullDayCellHtml = `<td style="text-align: right; color: var(--text-muted); font-size: 0.75rem;">--</td>`;
      }

      return `
        <tr class="hover-row">
          <td class="sticky-cap-stt" style="color: var(--text-muted); font-size: 0.75rem;">${idx + 1}</td>
          <td style="text-align: center; white-space: nowrap;">
            <span class="badge ${stageBadgeClass}">${it.stage}</span>
          </td>
          <td style="text-align: center; white-space: nowrap;">
            ${renderWorkcellBadge(it.workcell || it.factory)}
          </td>
          <td class="sticky-ht-group">
            <span style="font-weight: 800; color: #f8fafc; font-size: 0.825rem;">${it.group}</span>
          </td>
          <td class="sticky-ht-board">
            <span class="font-mono" style="font-size: 0.775rem; color: #cbd5e1;" title="${it.board}">${it.board}</span>
          </td>
          <td style="text-align: center; white-space: nowrap;">
            ${noteBadgeHtml}
          </td>
          <td style="text-align: center; white-space: nowrap;">
            <span class="badge badge-ht-tb font-mono" title="Số lượng khối thiết bị Test Block tương ứng: ${tbQty} TB">${tbQty} TB</span>
          </td>
          <td class="sticky-cap-norm" style="text-align: right;">
            ${it.ctNorm > 0 ? `<span class="badge badge-amber font-mono" style="font-weight: 800; font-size: 0.8rem;" title="Cycle Time on NOR 1 Test Block: ${it.ctNorm}s">${ctNormText}</span>` : `<span style="color: var(--text-muted); font-size: 0.75rem;">--</span>`}
          </td>
          <td style="text-align: center;">
            ${it.fttPct > 0 ? `<span class="badge ${fttBadgeClass} font-mono" style="font-weight: 800;" title="First Time Through (% Pass): ${it.fttPct.toFixed(2)}%">${fttText}</span>` : `<span style="color: var(--text-muted); font-size: 0.75rem;">--</span>`}
          </td>
          <td style="text-align: center;">
            <span class="font-mono" style="font-size: 0.775rem; color: #f87171;" title="Downtime tổng hợp: Máy 1.5% + Vật tư 1.0% = ${dtText}">${dtText}</span>
          </td>
          <td style="text-align: right;" class="font-mono">
            ${it.ctActual > 0 ? `<span style="font-weight: 800; color: #38bdf8; font-size: 0.8rem;" title="Cycle Time Thực Tế = CT_nor × (1 + (1 - FTT) + DT) = ${it.ctActual}s">${ctActualText}</span>` : `<span style="color: var(--text-muted); font-size: 0.75rem;">--</span>`}
          </td>
          ${uphCellHtml}
          ${dayShiftCellHtml}
          ${nightShiftCellHtml}
          ${fullDayCellHtml}
        </tr>
      `;
    }).join('');

    // Summary totals for footer
    const displayDayShiftTotal = metricMode === 'STANDARD' ? totalDayShiftStd.toLocaleString('vi-VN') : (metricMode === 'BOTH' ? `${totalDayShiftStd.toLocaleString('vi-VN')} / ${totalDayShiftAct.toLocaleString('vi-VN')}` : totalDayShiftAct.toLocaleString('vi-VN'));
    const displayNightShiftTotal = metricMode === 'STANDARD' ? totalNightShiftStd.toLocaleString('vi-VN') : (metricMode === 'BOTH' ? `${totalNightShiftStd.toLocaleString('vi-VN')} / ${totalNightShiftAct.toLocaleString('vi-VN')}` : totalNightShiftAct.toLocaleString('vi-VN'));
    const displayFullDayTotal = metricMode === 'STANDARD' ? totalFullDayStd.toLocaleString('vi-VN') : (metricMode === 'BOTH' ? `${totalFullDayStd.toLocaleString('vi-VN')} / ${totalFullDayAct.toLocaleString('vi-VN')}` : totalFullDayAct.toLocaleString('vi-VN'));

    return `
      <div class="capacity-table-wrap">
        <div style="padding: 0.65rem 1rem; background: rgba(11, 19, 41, 0.9); border-bottom: 1px solid var(--border-glass); display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 0.5rem;">
          <div style="display: flex; align-items: center; gap: 0.5rem;">
            <span style="font-weight: 800; color: #22d3ee; font-size: 0.875rem;">🔬 BẢNG ĐỊNH MỨC NĂNG LỰC TOTAL HARDTEST (TEST BLOCK &amp; UPH)</span>
            <span class="badge badge-blue" style="font-size: 0.72rem;">Đang hiển thị: ${items.length} Mã</span>
          </div>
          <div style="font-size: 0.75rem; color: var(--text-muted); display: flex; align-items: center; gap: 0.75rem;">
            <span>CT Thực Tế = CT_NOR × (1 + (1 - FTT) + DT) ➜ <span style="color: #22d3ee; font-weight: 700;">UPH = (3600 × TB) ÷ CT</span></span>
          </div>
        </div>

        <div style="overflow-x: auto; max-height: calc(100vh - 350px);">
          <table class="capacity-matrix-table">
            <thead>
              <tr>
                <th class="sticky-cap-stt">STT</th>
                <th style="min-width: 100px; text-align: center;">CÔNG ĐOẠN</th>
                <th style="min-width: 80px; text-align: center;">WORKCELL</th>
                <th class="sticky-ht-group" style="text-align: left;">NORMING GROUP</th>
                <th class="sticky-ht-board" style="text-align: left;">BOARD OR OPERATION</th>
                <th style="min-width: 95px; text-align: center;">GHI CHÚ</th>
                <th style="min-width: 95px; text-align: center; color: #38bdf8;" title="Số lượng thiết bị Test Block tương ứng với mã (đã chuẩn hóa các mã dùng chung)">SỐ LƯỢNG TB</th>
                <th class="sticky-cap-norm" style="min-width: 90px; text-align: right;" title="Thời gian tiêu chuẩn 1 Test Block (Cycle Time on NOR 1 Test Block)">CT NOR (s)</th>
                <th style="min-width: 85px; text-align: center; color: #34d399;" title="Tỉ lệ pass kiểm tra lần đầu (First Time Through)">FTT (% PASS)</th>
                <th style="min-width: 80px; text-align: center; color: #f87171;" title="Downtime: Máy 1.5% + Vật tư 1.0% = 2.5%">DOWNTIME</th>
                <th style="min-width: 95px; text-align: right; color: #38bdf8;" title="Cycle Time Thực Tế sau bù hao phí FTT &amp; Downtime">CT THỰC TẾ</th>
                <th style="min-width: 105px; text-align: right; color: #22d3ee;" title="Units Per Hour = (3600 × TB Q'ty) ÷ CT">
                  <div>UPH (PCS/H)</div>
                  <div style="font-size: 0.65rem; font-weight: normal; color: #94a3b8;">${metricMode === 'STANDARD' ? '(Tiêu chuẩn)' : (metricMode === 'BOTH' ? '(STD / Thực tế)' : '(Thực tế)')}</div>
                </th>
                <th style="min-width: 125px; text-align: right; color: #fbbf24;" title="Năng lực Ca Ngày (10.83 giờ = 38,988s) = (38,988 × TB Q'ty) ÷ CT">
                  <div>CAPA CA NGÀY</div>
                  <div style="font-size: 0.65rem; font-weight: normal; color: #94a3b8;">(10.83 Giờ / Ca)</div>
                </th>
                <th style="min-width: 125px; text-align: right; color: #818cf8;" title="Năng lực Ca Đêm (10.58 giờ = 38,088s) = (38,088 × TB Q'ty) ÷ CT">
                  <div>CAPA CA ĐÊM</div>
                  <div style="font-size: 0.65rem; font-weight: normal; color: #94a3b8;">(10.58 Giờ / Ca)</div>
                </th>
                <th style="min-width: 135px; text-align: right; color: #34d399;" title="Tổng năng lực Cả Ngày (Ca Ngày 10.83h + Ca Đêm 10.58h = 21.41h = 77,076s)">
                  <div>CAPA CẢ NGÀY</div>
                  <div style="font-size: 0.65rem; font-weight: normal; color: #94a3b8;">(21.41 Giờ / Ngày)</div>
                </th>
              </tr>
            </thead>
            <tbody>
              ${rowsHtml}
            </tbody>
            <tfoot>
              <tr style="background: rgba(15, 23, 42, 0.95); font-weight: 800; border-top: 2px solid var(--border-glass);">
                <td colspan="6" style="text-align: right; padding: 0.75rem 1rem; color: #f8fafc; font-size: 0.85rem;">
                  TỔNG CỘNG (${items.length} MÃ):
                </td>
                <td style="text-align: center; color: #38bdf8; font-family: var(--font-mono); font-size: 0.85rem;">
                  ${totalTbQty} TB
                </td>
                <td colspan="4" style="text-align: center; color: var(--text-muted); font-size: 0.75rem;">--</td>
                <td style="text-align: right; color: #22d3ee; font-family: var(--font-mono); font-size: 0.8rem;">--</td>
                <td style="text-align: right; color: #fbbf24; font-family: var(--font-mono); font-size: 0.85rem;">
                  ${displayDayShiftTotal}
                </td>
                <td style="text-align: right; color: #818cf8; font-family: var(--font-mono); font-size: 0.85rem;">
                  ${displayNightShiftTotal}
                </td>
                <td style="text-align: right; color: #34d399; font-family: var(--font-mono); font-size: 0.9rem; font-weight: 900;">
                  ${displayFullDayTotal}
                </td>
              </tr>
            </tfoot>
          </table>
        </div>
      </div>
    `;
  }

  /**
   * KIỂM TRA MODEL THUỘC DÒNG DOORPROTECT (DoorProtect, DoorProtect U, Plus, Plus U)
   * Line Support chỉ chuyên trách & chạy ưu tiên cho các dòng Model này.
   */
  function isDoorProtectModel(it) {
    if (!it) return false;
    let text = '';
    if (typeof it === 'string') {
      text = it;
    } else {
      text = `${it.model || ''} ${it.group || ''} ${it.productName1C || ''} ${it.board || ''}`;
    }
    return text.toLowerCase().includes('doorprotect');
  }
  window.isDoorProtectModel = isDoorProtectModel;

  /**
   * RESOLVE CAPACITY AND CAPABLE LINES FOR A SCHEDULE ITEM
   */
  function resolveModelLineCapacity(it, capData) {
    const rawCapItems = (capData && capData.items) ? capData.items : [];
    const INVALID_GROUPS = new Set(['item', 'updated by:', 'uph design', 'line place', 'tổng', 'max capa', 'group model', 'model']);
    const capItems = rawCapItems.filter(c => {
      if (!c || !(c.norm > 0)) return false;
      const grp = String(c.group || '').trim().toLowerCase();
      const brd = String(c.board || '').trim();
      return Boolean(grp && brd && !INVALID_GROUPS.has(grp));
    });

    const p1c = (it.productName1C || '').trim().toLowerCase();
    const model = (it.model || '').trim();
    const modelLow = model.toLowerCase();
    const normKeyLow = (it.normKey || '').trim().toLowerCase();
    const cleanModel = modelLow
      .replace(/\(.*?\)/g, ' ')
      .replace(/\[.*?\]/g, ' ')
      .replace(/\b(white|black|eu|8eu|9au|9na|8in|8ma|9sa|upc|wl|ueu|ula|8ch|16ch|jeweller|prosegur|verux)\b/gi, ' ')
      .replace(/\s+/g, ' ')
      .trim();

    const regStr = `${p1c} ${modelLow} ${normKeyLow}`;
    const is9xx = /9xx|9au|9na|9sa|ula/.test(regStr);
    const is8xx = /8xx|8eu|8in|8ma|ueu|868/.test(regStr);

    // Chấm điểm khớp chính xác theo: productName1C -> board trong normKey -> group dài/khớp nhất + băng tần 8xx/9xx
    let match = null;
    let bestScore = 0;
    capItems.forEach(c => {
      const cp1c = String(c.productName1C || '').trim().toLowerCase();
      const brd = String(c.board || '').trim().toLowerCase();
      const grp = String(c.group || '').trim().toLowerCase();

      let score = 0;
      if (p1c && cp1c && cp1c === p1c) {
        score = 10000;
      } else if (normKeyLow && brd && normKeyLow.includes(brd)) {
        score = 8000 + brd.length * 10;
      } else if (p1c && brd && p1c.includes(brd)) {
        score = 7500 + brd.length * 10;
      } else if (grp) {
        if (cleanModel && grp === cleanModel) {
          score = 5000 + grp.length * 20;
        } else if (modelLow === grp || modelLow.startsWith(grp + ' ') || (cleanModel && cleanModel.startsWith(grp + ' '))) {
          score = 3000 + grp.length * 20;
        } else if ((cleanModel && (cleanModel.includes(grp) || grp.includes(cleanModel))) || modelLow.includes(grp)) {
          score = 1000 + grp.length * 10;
        }
      }
      if (score <= 0) return;

      const c9 = /9xx|9au|9na|9sa|ula/.test(brd);
      const c8 = /8xx|8eu|868|ueu/.test(brd);
      if (is9xx && c9) score += 50;
      if (is8xx && c8) score += 50;
      if ((is9xx && c8) || (is8xx && c9)) score -= 20;
      if (/\b1\/2\b/.test(modelLow) && brd.includes('1/2')) score += 40;
      if (/\b3\/4\b/.test(modelLow) && brd.includes('3/4')) score += 40;

      if (score > bestScore) {
        bestScore = score;
        match = c;
      }
    });

    // Standard Norm (Cycle Time TC)
    const norm = match && match.norm > 0 ? match.norm : (typeof it.norm === 'number' && it.norm > 0 ? it.norm : 15);
    const asFormLine = (match && match.asFormLine) ? match.asFormLine.trim() : '';

    // Collect capable lines
    let capableLines = [];
    if (match && match.lines && Object.keys(match.lines).length > 0) {
      capableLines = Object.entries(match.lines).map(([lid, linfo]) => ({
        lineId: lid,
        lineName: 'Line ' + lid,
        perfPct: linfo.perfPct || 100,
        actualCt: linfo.actualCycleTime || parseFloat((norm / ((linfo.perfPct || 100) / 100)).toFixed(2)),
        isAsForm: asFormLine === lid
      }));
    } else if (window.PRODUCTIVITY_MATRIX) {
      const cleanGrp = cleanModel || model.replace(/\(.*?\)/g, '').replace(/white|black/gi, '').trim();
      let lineMap = window.PRODUCTIVITY_MATRIX[cleanGrp];
      if (!lineMap) {
        const sortedKeys = Object.keys(window.PRODUCTIVITY_MATRIX).sort((a, b) => b.length - a.length);
        const foundKey = sortedKeys.find(k => {
          const kl = k.toLowerCase();
          return kl === cleanGrp.toLowerCase() || modelLow.startsWith(kl + ' ') || cleanGrp.toLowerCase().includes(kl) || kl.includes(cleanGrp.toLowerCase());
        });
        if (foundKey) lineMap = window.PRODUCTIVITY_MATRIX[foundKey];
      }
      if (lineMap) {
        capableLines = Object.entries(lineMap).map(([lid, perf]) => ({
          lineId: lid,
          lineName: 'Line ' + lid,
          perfPct: perf,
          actualCt: parseFloat((norm / (perf / 100)).toFixed(2)),
          isAsForm: asFormLine === lid
        }));
      }
    }

    // Fallback if no specific lines mapped
    if (capableLines.length === 0) {
      const defaultLines = ['1A', '2A', '1B', '2B', '1C', '2C', '1D', '2D'];
      capableLines = defaultLines.map(lid => ({
        lineId: lid,
        lineName: 'Line ' + lid,
        perfPct: 100,
        actualCt: norm,
        isAsForm: asFormLine === lid
      }));
    }

    // Line Support chỉ có thể chạy ưu tiên DoorProtect và DoorProtect U / DoorProtect Plus / DoorProtect Plus U
    const isDoorProtect = isDoorProtectModel(it);
    if (!isDoorProtect) {
      capableLines = capableLines.filter(cl => !cl.lineId.startsWith('Support') && cl.lineId !== 'Support');
    }

    // Sort capable lines: highest perf first, then isAsForm first, then lineId
    capableLines.sort((a, b) => {
      if (b.perfPct !== a.perfPct) return b.perfPct - a.perfPct;
      if (b.isAsForm !== a.isAsForm) return (b.isAsForm ? 1 : 0) - (a.isAsForm ? 1 : 0);
      return a.lineId.localeCompare(b.lineId);
    });

    // Best line: the first one
    const optimalLine = capableLines[0];

    return {
      norm,
      asFormLine,
      capableLines,
      optimalLine,
      capMatch: match || null
    };
  }

  function getTodayPlanReference(preferredDate) {
    const pad = n => String(n).padStart(2, '0');
    let target = preferredDate || (window.AppStore && (window.AppStore.simTargetDate || window.AppStore.simToDate || window.AppStore.toDate));
    if (target) {
      const d = (window.AppStore && window.AppStore.parseDate) ? window.AppStore.parseDate(target) : new Date(target);
      if (d && !isNaN(d.getTime())) {
        return {
          todayIso: `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`,
          todayDisplay: `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()}`,
          sheetKey: `${d.getMonth() + 1}/${d.getDate()}/${d.getFullYear()}`
        };
      }
    }
    const now = new Date();
    return {
      todayIso: `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`,
      todayDisplay: `${pad(now.getDate())}/${pad(now.getMonth() + 1)}/${now.getFullYear()}`,
      sheetKey: `${now.getMonth() + 1}/${now.getDate()}/${now.getFullYear()}`
    };
  }

  /**
   * Xác định thông tin 2 cột "Date Plan" & "Shift Plan" cạnh cột Chênh Lệch:
   * 1. Kiểm tra ngày hiện tại/mục tiêu (todayIso): nếu có Plan (>0) -> hiển thị ngày đó và ca tương ứng ("Ngày", "Đêm", hoặc "Ngày + Đêm").
   * 2. Nếu ngày hiện tại không có Plan, tìm ngày kế tiếp gần nhất có kế hoạch (upcoming plan date >= todayIso) để hiển thị ngày và ca đó.
   * 3. Chỉ khi model hoàn toàn không có kế hoạch ở bất kỳ ngày nào từ hiện tại trở đi mà gapQty < 0 (thiếu hụt tồn đọng quá khứ) mới gán "Âm luỹ kế".
   */
  function resolvePlanDateAndShiftMeta(it, gapQty, todayRef, shiftFilter = 'ALL') {
    const { todayIso, todayDisplay } = todayRef || getTodayPlanReference();
    const toIsoHelper = (str) => {
      if (!str) return '';
      if (window.AppStore && window.AppStore.toISODate) return window.AppStore.toISODate(str);
      if (typeof str === 'string') {
        const trimmed = str.trim();
        if (trimmed.includes('-')) {
          const parts = trimmed.split('-');
          if (parts.length === 3 && parts[0].length === 4) return trimmed;
        }
        if (trimmed.includes('/')) {
          const parts = trimmed.split('/');
          if (parts.length === 3 && parts[2].length === 4) {
            const pad = n => String(n).padStart(2, '0');
            const y = parts[2];
            const p0 = parseInt(parts[0], 10);
            const p1 = parseInt(parts[1], 10);
            let m, d;
            if (p0 > 12 && p1 <= 12) { d = p0; m = p1; } else { m = p0; d = p1; }
            return `${y}-${pad(m)}-${pad(d)}`;
          }
        }
      }
      const dt = new Date(str);
      if (isNaN(dt.getTime())) return str;
      const pad = n => String(n).padStart(2, '0');
      return `${dt.getFullYear()}-${pad(dt.getMonth() + 1)}-${pad(dt.getDate())}`;
    };

    const formatVnDate = (isoStr, fallbackStr) => {
      if (isoStr && typeof isoStr === 'string' && isoStr.includes('-')) {
        const parts = isoStr.split('-');
        if (parts.length === 3 && parts[0].length === 4) {
          return `${parts[2]}/${parts[1]}/${parts[0]}`;
        }
      }
      return fallbackStr || isoStr || '--';
    };

    const dailyList = (it && Array.isArray(it.daily)) ? it.daily : [];

    // 1. Kiểm tra ngày hiện tại / mục tiêu (todayIso)
    const todayEntry = dailyList.find(d => {
      if (!d) return false;
      return toIsoHelper(d.date) === todayIso;
    });

    const plannedShiftsToday = [];
    if (todayEntry) {
      let dayPlan = Number(todayEntry.planDay) || 0;
      let nightPlan = Number(todayEntry.planNight) || 0;
      const totPlan = Number(todayEntry.plan) || 0;
      if (totPlan > 0 && dayPlan === 0 && nightPlan === 0) {
        dayPlan = Math.round(totPlan * 0.6);
        nightPlan = totPlan - dayPlan;
      }

      if (shiftFilter !== 'NIGHT' && dayPlan > 0) {
        plannedShiftsToday.push('Ngày');
      }
      if (shiftFilter !== 'DAY' && nightPlan > 0) {
        plannedShiftsToday.push('Đêm');
      }
    }

    if (plannedShiftsToday.length > 0) {
      return {
        datePlanLabel: todayDisplay,
        shiftPlanLabel: plannedShiftsToday.join(' + '),
        isCumNegative: false,
        isToday: true,
        isUpcoming: false,
        planDateIso: todayIso,
        pendingShifts: plannedShiftsToday
      };
    }

    // 2. Nếu ngày hôm nay không có Plan, tìm ngày kế tiếp gần nhất có kế hoạch (>= todayIso)
    let upcomingDateIso = null;
    let upcomingDisplay = '';
    let upcomingShifts = [];

    // 2a. Tìm trong dailyList
    const futureDaily = dailyList
      .map(d => {
        const dIso = toIsoHelper(d.date);
        let dp = Number(d.planDay) || 0;
        let np = Number(d.planNight) || 0;
        const tot = Number(d.plan) || 0;
        if (tot > 0 && dp === 0 && np === 0) {
          dp = Math.round(tot * 0.6);
          np = tot - dp;
        }
        return {
          rawDate: d.date,
          dIso,
          plan: tot,
          planDay: dp,
          planNight: np
        };
      })
      .filter(d => d.dIso && d.dIso >= todayIso && (
        (shiftFilter === 'ALL' && (d.plan > 0 || d.planDay > 0 || d.planNight > 0)) ||
        (shiftFilter === 'DAY' && (d.planDay > 0 || (d.plan > 0 && d.planNight === 0))) ||
        (shiftFilter === 'NIGHT' && (d.planNight > 0 || (d.plan > 0 && d.planDay === 0)))
      ))
      .sort((a, b) => a.dIso.localeCompare(b.dIso));

    if (futureDaily.length > 0) {
      const earliest = futureDaily[0];
      upcomingDateIso = earliest.dIso;
      upcomingDisplay = formatVnDate(earliest.dIso, earliest.rawDate);
      if (shiftFilter !== 'NIGHT' && earliest.planDay > 0) upcomingShifts.push('Ngày');
      if (shiftFilter !== 'DAY' && earliest.planNight > 0) upcomingShifts.push('Đêm');
      if (upcomingShifts.length === 0 && earliest.plan > 0) upcomingShifts.push('Ngày');
    }

    // 2b. Nếu chưa thấy trong dailyList, tìm trong it.plan / it.planDay / it.planNight gốc
    if (!upcomingDateIso && it) {
      const planSrc = it.plan || (it.wca && it.wca.plan) || (it.wcb && it.wcb.plan) || {};
      const planDaySrc = it.planDay || (it.wca && it.wca.planDay) || (it.wcb && it.wcb.planDay) || {};
      const planNightSrc = it.planNight || (it.wca && it.wca.planNight) || (it.wcb && it.wcb.planNight) || {};

      const allPlanDates = new Set([
        ...Object.keys(planSrc),
        ...Object.keys(planDaySrc),
        ...Object.keys(planNightSrc)
      ]);

      const upcomingCandidates = [];
      allPlanDates.forEach(rawDate => {
        const dIso = toIsoHelper(rawDate);
        if (dIso && dIso >= todayIso) {
          let p = Number(planSrc[rawDate]) || 0;
          let pd = Number(planDaySrc[rawDate]) || 0;
          let pn = Number(planNightSrc[rawDate]) || 0;
          if (p > 0 && pd === 0 && pn === 0) {
            pd = Math.round(p * 0.6);
            pn = p - pd;
          }
          const matchFilter = (shiftFilter === 'ALL' && (p > 0 || pd > 0 || pn > 0)) ||
                              (shiftFilter === 'DAY' && (pd > 0 || (p > 0 && pn === 0))) ||
                              (shiftFilter === 'NIGHT' && (pn > 0 || (p > 0 && pd === 0)));
          if (matchFilter) {
            upcomingCandidates.push({
              rawDate,
              dIso,
              plan: p,
              planDay: pd,
              planNight: pn
            });
          }
        }
      });

      upcomingCandidates.sort((a, b) => a.dIso.localeCompare(b.dIso));
      if (upcomingCandidates.length > 0) {
        const earliest = upcomingCandidates[0];
        upcomingDateIso = earliest.dIso;
        upcomingDisplay = formatVnDate(earliest.dIso, earliest.rawDate);
        if (shiftFilter !== 'NIGHT' && earliest.planDay > 0) upcomingShifts.push('Ngày');
        if (shiftFilter !== 'DAY' && earliest.planNight > 0) upcomingShifts.push('Đêm');
        if (upcomingShifts.length === 0 && earliest.plan > 0) upcomingShifts.push('Ngày');
      }
    }

    // 2c. Nếu tìm thấy ngày kế hoạch tương lai
    if (upcomingDateIso && upcomingShifts.length > 0) {
      return {
        datePlanLabel: upcomingDisplay,
        shiftPlanLabel: upcomingShifts.join(' + '),
        isCumNegative: false,
        isToday: false,
        isUpcoming: true,
        planDateIso: upcomingDateIso,
        pendingShifts: upcomingShifts
      };
    }

    // 3. Nếu không có bất kỳ kế hoạch nào từ hôm nay trở đi và gapQty < 0:
    // Model thuần túy mang tính chất thiếu hụt backlog từ quá khứ
    if (gapQty < 0) {
      return {
        datePlanLabel: 'Âm luỹ kế',
        shiftPlanLabel: '--',
        isCumNegative: true,
        isToday: false,
        isUpcoming: false,
        planDateIso: '9999-99-99',
        pendingShifts: []
      };
    }

    // 4. Mặc định không có kế hoạch
    return {
      datePlanLabel: '--',
      shiftPlanLabel: '--',
      isCumNegative: false,
      isToday: false,
      isUpcoming: false,
      planDateIso: '',
      pendingShifts: []
    };
  }

  function renderPlanDateAndShiftCellsHtml(meta) {
    const m = meta || { datePlanLabel: '--', shiftPlanLabel: '--', isCumNegative: false, pendingShifts: [] };
    const dateBadgeClass = m.isCumNegative ? 'badge-amber' : 'badge-blue';

    let shiftBadgeClass = '';
    if (m.pendingShifts.length === 2 || m.shiftPlanLabel === 'Đủ Plan') {
      shiftBadgeClass = 'badge-green';
    } else if (m.pendingShifts[0] === 'Ngày') {
      shiftBadgeClass = 'badge-blue';
    } else if (m.pendingShifts[0] === 'Đêm') {
      shiftBadgeClass = 'badge-purple';
    }

    const dateHtml = m.datePlanLabel === '--'
      ? `<span style="color: var(--text-muted); font-size: 0.775rem;">--</span>`
      : `<span class="badge ${dateBadgeClass} font-mono" style="font-size: 0.725rem; font-weight: 800; padding: 0.15rem 0.45rem; border-radius: 6px; white-space: nowrap;">${m.datePlanLabel}</span>`;

    const shiftHtml = m.shiftPlanLabel === '--'
      ? `<span style="color: var(--text-muted); font-size: 0.775rem;">--</span>`
      : `<span class="badge ${shiftBadgeClass}" style="font-size: 0.725rem; font-weight: 800; padding: 0.15rem 0.45rem; border-radius: 6px; white-space: nowrap;">${m.shiftPlanLabel}</span>`;

    return `
      <td style="text-align: center; white-space: nowrap; padding: 0.35rem 0.35rem;">${dateHtml}</td>
      <td style="text-align: center; white-space: nowrap; padding: 0.35rem 0.35rem;">${shiftHtml}</td>
    `;
  }

  function formatIsoToVnDate(isoStr) {
    if (!isoStr || typeof isoStr !== 'string') return isoStr || '--';
    const parts = isoStr.split('-');
    if (parts.length === 3 && parts[0].length === 4) {
      return `${parts[2]}/${parts[1]}/${parts[0]}`;
    }
    return isoStr;
  }

  /**
   * Truy xuất nguồn ngày & ca sản xuất bắt đầu bị âm cho các Model "Âm luỹ kế":
   * - Duyệt theo thứ tự thời gian từng ca (Ngày -> Đêm) trong kỳ đang lọc.
   * - Tìm mốc cuối cùng tổng lũy kế (Fact - Plan) chuyển từ >= 0 sang < 0 và giữ âm liên tục tới cuối kỳ.
   */
  function resolveAccumulatedNegativeOrigin(it, shiftFilter = 'ALL') {
    const dailyList = (it && Array.isArray(it.daily)) ? it.daily : [];
    const slots = [];
    let running = 0;

    dailyList.forEach(d => {
      if (!d || d.isSelected === false) return;
      const dIso = (window.AppStore && window.AppStore.toISODate) ? window.AppStore.toISODate(d.date) : d.date;
      const dDisp = formatIsoToVnDate(dIso);

      if (shiftFilter !== 'NIGHT') {
        const pDay = Number(d.planDay) || 0;
        const fDay = Number(d.factDay) || 0;
        running += (fDay - pDay);
        slots.push({ dateIso: dIso, dateDisp: dDisp, shift: 'Ngày', plan: pDay, fact: fDay, running });
      }
      if (shiftFilter !== 'DAY') {
        const pNight = Number(d.planNight) || 0;
        const fNight = Number(d.factNight) || 0;
        running += (fNight - pNight);
        slots.push({ dateIso: dIso, dateDisp: dDisp, shift: 'Đêm', plan: pNight, fact: fNight, running });
      }
    });

    if (slots.length === 0 || running >= 0) {
      return { originDate: '', originShift: '', label: '--', tooltip: '' };
    }

    let streakStartIdx = -1;
    for (let i = slots.length - 1; i >= 0; i--) {
      if (slots[i].running < 0) {
        streakStartIdx = i;
      } else {
        break;
      }
    }
    if (streakStartIdx < 0) {
      return { originDate: '', originShift: '', label: '--', tooltip: '' };
    }

    const startSlot = slots[streakStartIdx];
    const sameDayMissingShifts = [];
    for (let j = streakStartIdx; j < slots.length; j++) {
      if (slots[j].dateIso !== startSlot.dateIso) break;
      if (slots[j].plan > slots[j].fact && !sameDayMissingShifts.includes(slots[j].shift)) {
        sameDayMissingShifts.push(slots[j].shift);
      }
    }
    const originShift = sameDayMissingShifts.length > 0 ? sameDayMissingShifts.join(' + ') : startSlot.shift;
    const timelineNotes = slots
      .filter(s => s.plan > 0 || s.fact > 0)
      .map(s => `${s.dateDisp.slice(0, 5)} ${s.shift}: P=${s.plan} / F=${s.fact} (LK: ${s.running >= 0 ? '+' : ''}${s.running})`);

    return {
      originDate: startSlot.dateDisp,
      originShift,
      label: `${startSlot.dateDisp} • ${originShift}`,
      tooltip: timelineNotes.join(' | ')
    };
  }

  function renderAccumulatedNegativeOriginCellHtml(negMeta) {
    if (!negMeta || !negMeta.originDate) {
      return `<td style="text-align: center; color: var(--text-muted); font-size: 0.775rem; white-space: nowrap; padding: 0.35rem 0.35rem;">--</td>`;
    }
    const shiftBadgeClass = negMeta.originShift === 'Ngày + Đêm'
      ? 'badge-green'
      : negMeta.originShift === 'Ngày'
        ? 'badge-blue'
        : 'badge-purple';
    const titleAttr = (negMeta.tooltip || '').replace(/"/g, '&quot;');
    return `
      <td style="text-align: center; white-space: nowrap; padding: 0.35rem 0.4rem;" title="${titleAttr}">
        <div style="display: inline-flex; align-items: center; justify-content: center; gap: 0.25rem;">
          <span class="badge badge-amber font-mono" style="font-size: 0.725rem; font-weight: 800; padding: 0.15rem 0.4rem; border-radius: 6px;">${negMeta.originDate}</span>
          <span class="badge ${shiftBadgeClass}" style="font-size: 0.725rem; font-weight: 800; padding: 0.15rem 0.4rem; border-radius: 6px;">${negMeta.originShift}</span>
        </div>
      </td>
    `;
  }

  /**
   * Mã hóa/giải mã an toàn rowKey đưa vào inline HTML handler (tránh lỗi SyntaxError khi Data_Mass chứa \n, \r, ')
   */
  function encodeSimRowKey(key) {
    return encodeURIComponent(String(key || '')).replace(/'/g, '%27');
  }

  function sanitizeTsvCell(val) {
    if (typeof val === 'number') return val;
    if (val === undefined || val === null) return '';
    return String(val).replace(/[\t\r\n]+/g, ' ').trim();
  }

  function hasSimRowPlanningNote(rowKey, model1c, modelGroup) {
    const notes = window.AppStore && window.AppStore.simManualNotes;
    if (!notes) return false;
    const rawNote = notes[rowKey] !== undefined
      ? notes[rowKey]
      : ((model1c && notes[model1c] !== undefined)
          ? notes[model1c]
          : (modelGroup && notes[modelGroup] !== undefined ? notes[modelGroup] : ''));
    return String(rawNote || '').trim().length > 0;
  }

  function getPlanningPriorityTier(gapQty, planMeta) {
    if (planMeta && planMeta.isCumNegative) {
      return 0; // Tier 0: Âm luỹ kế tồn đọng quá khứ (cần ưu tiên giải quyết trước)
    }
    if (planMeta && planMeta.isToday) {
      return 1; // Tier 1: Kế hoạch ngày hôm nay
    }
    if (planMeta && planMeta.isUpcoming) {
      return 2; // Tier 2: Kế hoạch các ngày kế tiếp trong kỳ
    }
    if (gapQty < 0) {
      return 3; // Tier 3: Thiếu hụt khác
    }
    return 4; // Tier 4: Các model còn lại
  }

  function comparePlanningEntries(aGap, aPlanMeta, aPlanQty, aTieNum, bGap, bPlanMeta, bPlanQty, bTieNum) {
    const aTier = getPlanningPriorityTier(aGap, aPlanMeta);
    const bTier = getPlanningPriorityTier(bGap, bPlanMeta);
    if (aTier !== bTier) return aTier - bTier;

    // Cùng Tier 2 (Upcoming): Ưu tiên ngày kế hoạch gần nhất lên trước
    if (aTier === 2 && aPlanMeta && bPlanMeta && aPlanMeta.planDateIso && bPlanMeta.planDateIso && aPlanMeta.planDateIso !== bPlanMeta.planDateIso) {
      return aPlanMeta.planDateIso.localeCompare(bPlanMeta.planDateIso);
    }

    if (aGap < 0 && bGap < 0 && aGap !== bGap) {
      return aGap - bGap;
    }
    if (bPlanQty !== aPlanQty) {
      return bPlanQty - aPlanQty;
    }
    return aTieNum - bTieNum;
  }

  function compareAssemblyPriorityRows(a, b) {
    if (window.AppStore && window.AppStore.appVersion === 'V01') {
      const aIt = a.it || a;
      const bIt = b.it || b;
      const aWc = (a.workcell || aIt.workcell || aIt.factory || (window.AppStore.getItemWorkcell ? window.AppStore.getItemWorkcell(aIt) : 'WCB')) === 'WCA' ? 1 : 2;
      const bWc = (b.workcell || bIt.workcell || bIt.factory || (window.AppStore.getItemWorkcell ? window.AppStore.getItemWorkcell(bIt) : 'WCB')) === 'WCA' ? 1 : 2;
      if (aWc !== bWc) return aWc - bWc;
    }
    const aGap = a.cumGapQty !== undefined ? Number(a.cumGapQty || 0) : Number((a.it && a.it.cumGapQty) || 0);
    const bGap = b.cumGapQty !== undefined ? Number(b.cumGapQty || 0) : Number((b.it && b.it.cumGapQty) || 0);
    const aMeta = a._prePlanMeta || a.planMeta;
    const bMeta = b._prePlanMeta || b.planMeta;
    const aPlan = a.cumPlanQty !== undefined ? Number(a.cumPlanQty || 0) : Number((a.it && a.it.cumPlanQty) || 0);
    const bPlan = b.cumPlanQty !== undefined ? Number(b.cumPlanQty || 0) : Number((b.it && b.it.cumPlanQty) || 0);
    const aTie = a._preSortIdx !== undefined ? a._preSortIdx : (a.idx || 0);
    const bTie = b._preSortIdx !== undefined ? b._preSortIdx : (b.idx || 0);
    return comparePlanningEntries(aGap, aMeta, aPlan, aTie, bGap, bMeta, bPlan, bTie);
  }

  function compareHardtestPriorityRows(a, b) {
    if (window.AppStore && window.AppStore.appVersion === 'V01') {
      const aWc = (a.workcell || (a.it && (a.it.workcell || a.it.factory)) || (window.AppStore.getItemWorkcell ? window.AppStore.getItemWorkcell(a.it || a) : 'WCB')) === 'WCA' ? 1 : 2;
      const bWc = (b.workcell || (b.it && (b.it.workcell || b.it.factory)) || (window.AppStore.getItemWorkcell ? window.AppStore.getItemWorkcell(b.it || b) : 'WCB')) === 'WCA' ? 1 : 2;
      if (aWc !== bWc) return aWc - bWc;
    }
    const cmp = comparePlanningEntries(
      Number(a.gapQty || 0),
      a.planMeta,
      Number(a.planQty || 0),
      a.idx || 0,
      Number(b.gapQty || 0),
      b.planMeta,
      Number(b.planQty || 0),
      b.idx || 0
    );
    if (cmp !== 0) return cmp;
    return (a.group || '').localeCompare(b.group || '');
  }

  /**
   * Sắp xếp hiển thị gom theo dòng Group Model (giữ nguyên tầng ưu tiên Âm luỹ kế -> Ngày hiện tại -> Khác)
   * Mục đích: Gom các model cùng Group Model nằm liền nhau để dễ sắp xếp kế hoạch sản xuất chung chuyền/TB.
   */
  function compareGroupModelDisplayRows(
    aGroup, aGap, aPlanMeta, aPlanQty, aModel1c, aTieNum,
    bGroup, bGap, bPlanMeta, bPlanQty, bModel1c, bTieNum
  ) {
    const aTier = getPlanningPriorityTier(aGap, aPlanMeta);
    const bTier = getPlanningPriorityTier(bGap, bPlanMeta);
    if (aTier !== bTier) return aTier - bTier;

    if (aTier === 2 && aPlanMeta && bPlanMeta && aPlanMeta.planDateIso && bPlanMeta.planDateIso && aPlanMeta.planDateIso !== bPlanMeta.planDateIso) {
      return aPlanMeta.planDateIso.localeCompare(bPlanMeta.planDateIso);
    }

    const gA = String(aGroup || '').trim();
    const gB = String(bGroup || '').trim();
    const gCmp = gA.localeCompare(gB, 'vi', { sensitivity: 'base', numeric: true });
    if (gCmp !== 0) return gCmp;

    if (aGap < 0 && bGap < 0 && aGap !== bGap) {
      return aGap - bGap;
    }
    if (bPlanQty !== aPlanQty) {
      return bPlanQty - aPlanQty;
    }
    const mCmp = String(aModel1c || '').trim().localeCompare(String(bModel1c || '').trim(), 'vi', { sensitivity: 'base', numeric: true });
    if (mCmp !== 0) return mCmp;
    return aTieNum - bTieNum;
  }

  function compareAssemblyDisplayByGroupModel(a, b) {
    const aIt = a.it || a;
    const bIt = b.it || b;
    if (window.AppStore && window.AppStore.appVersion === 'V01') {
      const aWc = (a.workcell || aIt.workcell || aIt.factory || (window.AppStore.getItemWorkcell ? window.AppStore.getItemWorkcell(aIt) : 'WCB')) === 'WCA' ? 1 : 2;
      const bWc = (b.workcell || bIt.workcell || bIt.factory || (window.AppStore.getItemWorkcell ? window.AppStore.getItemWorkcell(bIt) : 'WCB')) === 'WCA' ? 1 : 2;
      if (aWc !== bWc) return aWc - bWc;
    }
    return compareGroupModelDisplayRows(
      aIt.model || '',
      Number(aIt.cumGapQty || 0),
      a.planMeta || a._prePlanMeta,
      Number(aIt.cumPlanQty || 0),
      aIt.productName1C || '',
      a.idx || 0,
      bIt.model || '',
      Number(bIt.cumGapQty || 0),
      b.planMeta || b._prePlanMeta,
      Number(bIt.cumPlanQty || 0),
      bIt.productName1C || '',
      b.idx || 0
    );
  }

  function compareHardtestDisplayByGroupModel(a, b) {
    if (window.AppStore && window.AppStore.appVersion === 'V01') {
      const aWc = (a.workcell || (a.it && (a.it.workcell || a.it.factory)) || (window.AppStore.getItemWorkcell ? window.AppStore.getItemWorkcell(a.it || a) : 'WCB')) === 'WCA' ? 1 : 2;
      const bWc = (b.workcell || (b.it && (b.it.workcell || b.it.factory)) || (window.AppStore.getItemWorkcell ? window.AppStore.getItemWorkcell(b.it || b) : 'WCB')) === 'WCA' ? 1 : 2;
      if (aWc !== bWc) return aWc - bWc;
    }
    return compareGroupModelDisplayRows(
      a.normGroup || a.group || '',
      Number(a.gapQty || 0),
      a.planMeta,
      Number(a.planQty || 0),
      a.model1c || '',
      a.idx || 0,
      b.normGroup || b.group || '',
      Number(b.gapQty || 0),
      b.planMeta,
      Number(b.planQty || 0),
      b.model1c || '',
      b.idx || 0
    );
  }

  function hasLiveManualPlanOverride(rowKey, moduleType) {
    if (!window.AppStore) return false;
    if (moduleType === 'TOTAL_HARDTEST') {
      const pDay = window.AppStore.hardtestManualPlanDay && window.AppStore.hardtestManualPlanDay[rowKey];
      const pNight = window.AppStore.hardtestManualPlanNight && window.AppStore.hardtestManualPlanNight[rowKey];
      return (Number(pDay) || 0) > 0 || (Number(pNight) || 0) > 0;
    }
    const pDay = window.AppStore.simManualPlanDay && window.AppStore.simManualPlanDay[rowKey];
    const pNight = window.AppStore.simManualPlanNight && window.AppStore.simManualPlanNight[rowKey];
    return (Number(pDay) || 0) > 0 || (Number(pNight) || 0) > 0;
  }

  /**
   * Kiểm tra toàn bộ Model Âm luỹ kế đã được lập kế hoạch (>0) HOẶC có lý do ở cột Ghi Chú chưa.
   * Nếu còn bất kỳ Model Âm luỹ kế nào chưa xử lý -> khóa nhập kế hoạch cho các Model ngày hiện tại.
   */
  function evaluateCumNegativeGate(moduleType, visibleEntries, snapshotKey, isUnfiltered, extraFullCumNegItems) {
    if (!window.AppStore) {
      return { moduleType, totalCumNeg: 0, resolvedCumNeg: 0, pendingRows: [], pendingCount: 0, isBlocked: false, cumNegKeySet: new Set() };
    }
    if (!window.AppStore._cumNegSnapshots) window.AppStore._cumNegSnapshots = {};
    if (!window.AppStore._cumNegSnapshots[moduleType]) window.AppStore._cumNegSnapshots[moduleType] = {};
    if (!window.AppStore._cumNegGateState) window.AppStore._cumNegGateState = {};

    const storeSnapMap = window.AppStore._cumNegSnapshots[moduleType];
    const visibleByKey = new Map();
    const visibleCumNeg = [];

    (visibleEntries || []).forEach(entry => {
      visibleByKey.set(entry.rowKey, entry);
      if (entry.isCumNeg && entry.gapQty < 0) {
        visibleCumNeg.push(entry);
      }
    });

    if (isUnfiltered) {
      storeSnapMap[snapshotKey] = visibleCumNeg.map(e => ({
        rowKey: e.rowKey,
        modelName: e.modelName,
        group: e.group,
        gapQty: e.gapQty,
        isCumNeg: true,
        plannedOutput: e.plannedOutput || 0
      }));
    }

    const prevSnapList = storeSnapMap[snapshotKey] || [];
    const prevSnapByKey = new Map(prevSnapList.map(s => [s.rowKey, s]));
    const effectiveCumNegMap = new Map();

    if (isUnfiltered) {
      visibleCumNeg.forEach(e => effectiveCumNegMap.set(e.rowKey, e));
    } else if (Array.isArray(extraFullCumNegItems) && extraFullCumNegItems.length > 0) {
      extraFullCumNegItems.forEach(item => {
        const vis = visibleByKey.get(item.rowKey);
        if (vis) {
          effectiveCumNegMap.set(item.rowKey, vis);
        } else {
          const prevSnap = prevSnapByKey.get(item.rowKey);
          const manualOut = hasLiveManualPlanOverride(item.rowKey, moduleType) ? 1 : 0;
          effectiveCumNegMap.set(item.rowKey, {
            rowKey: item.rowKey,
            modelName: item.modelName,
            group: item.group,
            gapQty: item.gapQty,
            isCumNeg: true,
            plannedOutput: Math.max(manualOut, prevSnap ? (prevSnap.plannedOutput || 0) : 0),
            hasNote: hasSimRowPlanningNote(item.rowKey, item.modelName, item.group)
          });
        }
      });
    } else {
      prevSnapList.forEach(s => {
        const vis = visibleByKey.get(s.rowKey);
        if (vis) {
          effectiveCumNegMap.set(s.rowKey, vis);
        } else {
          const manualOut = hasLiveManualPlanOverride(s.rowKey, moduleType) ? 1 : 0;
          effectiveCumNegMap.set(s.rowKey, {
            rowKey: s.rowKey,
            modelName: s.modelName,
            group: s.group,
            gapQty: s.gapQty,
            isCumNeg: true,
            plannedOutput: Math.max(manualOut, s.plannedOutput || 0),
            hasNote: hasSimRowPlanningNote(s.rowKey, s.modelName, s.group)
          });
        }
      });
      visibleCumNeg.forEach(e => {
        if (!effectiveCumNegMap.has(e.rowKey)) {
          effectiveCumNegMap.set(e.rowKey, e);
        }
      });
    }

    const allCumNegRows = Array.from(effectiveCumNegMap.values());
    const cumNegKeySet = new Set(allCumNegRows.map(r => r.rowKey));
    const pendingRows = [];

    allCumNegRows.forEach(r => {
      const hasPlan = (Number(r.plannedOutput) || 0) > 0;
      const hasReason = !!r.hasNote;
      if (!hasPlan && !hasReason) {
        pendingRows.push(r);
      }
    });

    pendingRows.sort((a, b) => (a.gapQty || 0) - (b.gapQty || 0));

    const gateState = {
      moduleType,
      totalCumNeg: allCumNegRows.length,
      resolvedCumNeg: allCumNegRows.length - pendingRows.length,
      pendingRows,
      pendingCount: pendingRows.length,
      isBlocked: pendingRows.length > 0,
      cumNegKeySet
    };
    window.AppStore._cumNegGateState[moduleType] = gateState;
    return gateState;
  }

  function renderCumNegPriorityBannerHtml(gateState, moduleType) {
    if (!gateState || gateState.totalCumNeg === 0) return '';

    if (gateState.isBlocked) {
      const samplePills = gateState.pendingRows.slice(0, 4).map(r => {
        const shortName = String(r.modelName || r.group || '--').replace(/[\r\n]+/g, ' ');
        return `<span class="sim-cumneg-pending-pill">${shortName} (${Number(r.gapQty || 0).toLocaleString('vi-VN')})</span>`;
      }).join('');
      const moreCount = gateState.pendingCount - 4;

      return `
        <div class="sim-cumneg-gate-banner is-blocked" data-gate-module="${moduleType}">
          <div style="display: flex; align-items: flex-start; gap: 0.65rem; flex: 1; min-width: 280px;">
            <span style="font-size: 1.25rem; line-height: 1.1;">🔒</span>
            <div>
              <div style="font-weight: 800; font-size: 0.82rem; display: flex; align-items: center; gap: 0.45rem; flex-wrap: wrap;">
                <span>ƯU TIÊN ÂM LUỸ KẾ: Đang khóa lập kế hoạch ngày hiện tại</span>
                <span class="badge badge-amber font-mono" style="font-size: 0.7rem; font-weight: 800;">Đã xử lý ${gateState.resolvedCumNeg}/${gateState.totalCumNeg} • Còn ${gateState.pendingCount} mã</span>
              </div>
              <div style="font-size: 0.74rem; opacity: 0.92; margin-top: 0.2rem;">
                Phải nhập <strong>Plan (&gt; 0)</strong> hoặc nhập <strong>Lý do ở cột Ghi Chú</strong> cho tất cả Model <strong>Âm luỹ kế</strong> trước khi lập kế hoạch cho ngày hiện tại.
              </div>
              <div style="display: flex; flex-wrap: wrap; gap: 0.3rem; margin-top: 0.35rem; align-items: center;">
                ${samplePills}
                ${moreCount > 0 ? `<span style="font-size: 0.7rem; font-weight: 700; opacity: 0.9;">+${moreCount} mã khác</span>` : ''}
              </div>
            </div>
          </div>
          <div style="display: flex; align-items: center; gap: 0.4rem;">
            <button type="button" class="btn btn-secondary" onclick="handleFocusCumNegRows('${moduleType}')" style="padding: 0.25rem 0.6rem; font-size: 0.725rem; font-weight: 800; color: #fbbf24; border-color: rgba(251, 191, 36, 0.55); background: rgba(15, 23, 42, 0.75); border-radius: 6px; cursor: pointer;">
              🎯 Hiện tất cả Âm luỹ kế
            </button>
          </div>
        </div>
      `;
    }

    return `
      <div class="sim-cumneg-gate-banner is-unlocked" data-gate-module="${moduleType}">
        <div style="display: flex; align-items: center; gap: 0.5rem; font-weight: 700; font-size: 0.76rem;">
          <span>✅</span>
          <span>Đã xử lý xong <strong>${gateState.totalCumNeg}/${gateState.totalCumNeg} Model Âm luỹ kế</strong> (đều đã có Kế hoạch hoặc Lý do ở cột Ghi Chú) — Đã mở khóa lập kế hoạch ngày hiện tại.</span>
        </div>
      </div>
    `;
  }

  function assertCumNegPriorityUnlocked(rowKey, moduleType) {
    if (window.UserAuth && !window.UserAuth.canEdit()) {
      if (window.showToast) {
        window.showToast('warning', '⚠️ Bạn đang ở chế độ Chỉ Xem (Viewer). Không có quyền chỉnh sửa kế hoạch!');
      }
      return false;
    }
    const baseKey = (rowKey || '').split('___sub_')[0];
    const stateMap = window.AppStore && window.AppStore._cumNegGateState;
    const gate = stateMap && stateMap[moduleType];
    if (!gate || !gate.isBlocked) return true;
    if (gate.cumNegKeySet && (gate.cumNegKeySet.has(rowKey) || gate.cumNegKeySet.has(baseKey))) return true;

    const sampleNames = (gate.pendingRows || [])
      .slice(0, 2)
      .map(p => String(p.modelName || p.group || '').replace(/[\r\n]+/g, ' '))
      .filter(Boolean)
      .join(', ');
    const extra = gate.pendingCount > 2 ? ` (+${gate.pendingCount - 2} mã khác)` : '';
    if (window.showToast) {
      window.showToast(
        'warning',
        `🔒 Chưa thể lập kế hoạch ngày hiện tại! Còn ${gate.pendingCount} Model Âm luỹ kế (${sampleNames}${extra}) chưa có Plan (>0) hoặc Lý do ở cột Ghi Chú.`
      );
    }
    renderCapacityViewPreservingScroll();
    return false;
  }

  function renderCapacityViewPreservingScroll() {
    if (!window.renderCapacityView) return;
    const hasDom = typeof document !== 'undefined' && typeof document.getElementById === 'function';
    const asmWrap = hasDom ? document.getElementById('simTableScrollWrapper') : null;
    const htWrap = hasDom ? document.getElementById('hardtestSimTableScrollWrapper') : null;
    const asmScroll = asmWrap ? { top: asmWrap.scrollTop || 0, left: asmWrap.scrollLeft || 0 } : null;
    const htScroll = htWrap ? { top: htWrap.scrollTop || 0, left: htWrap.scrollLeft || 0 } : null;
    const winScrollY = (typeof window !== 'undefined' && typeof window.scrollY === 'number') ? window.scrollY : null;

    window.renderCapacityView();

    if (hasDom) {
      const asmAfter = document.getElementById('simTableScrollWrapper');
      if (asmAfter && asmScroll) {
        asmAfter.scrollTop = asmScroll.top;
        asmAfter.scrollLeft = asmScroll.left;
      }
      const htAfter = document.getElementById('hardtestSimTableScrollWrapper');
      if (htAfter && htScroll) {
        htAfter.scrollTop = htScroll.top;
        htAfter.scrollLeft = htScroll.left;
      }
    }
    if (winScrollY !== null && typeof window.scrollTo === 'function') {
      try {
        window.scrollTo(window.scrollX || 0, winScrollY);
      } catch (e) {}
    }
  }

  window.handleFocusCumNegRows = function(moduleType) {
    if (!window.AppStore) return;
    if (moduleType === 'TOTAL_HARDTEST') {
      window.AppStore.hardtestSimStatusFilter = 'GAP_NEGATIVE';
      window.AppStore.hardtestSimStageFilter = 'ALL';
      window.AppStore.hardtestSimGroupFilter = 'ALL';
      window.AppStore.hardtestSimSearchVal = '';
    } else {
      window.AppStore.simPlanStatusFilter = 'GAP_NEGATIVE';
      window.AppStore.simGroupFilter = 'ALL';
      window.AppStore.simSearchVal = '';
      window.AppStore.simPageIndex = 0;
    }
    if (window.renderCapacityView) window.renderCapacityView();
  };

  /**
   * Chuyển từ bảng Capacity Planning sang Tab Quản Lý Nguyên Vật Liệu -> Mục 8 (Kiểm Soát Tồn Kho 1C - WIP Control)
   * và lọc đúng Model + Công đoạn + Khoảng ngày tương ứng
   */
  window.handleCheckModelWip = function(stageEnc, modelGroupEnc, product1CEnc, gapQty, fromDateStr, toDateStr) {
    const rawStage = decodeURIComponent(stageEnc || 'ASSEMBLY').trim() || 'ASSEMBLY';
    const stage = (rawStage.toUpperCase() === 'TOTAL_HARDTEST' || rawStage.toUpperCase() === 'HARDTEST') ? 'HARD TEST' : rawStage;
    const modelGroup = decodeURIComponent(modelGroupEnc || '').trim();
    const product1C = decodeURIComponent(product1CEnc || '').trim();
    const wipSearchText = product1C || modelGroup;

    if (!window.WipStore) window.WipStore = {};
    window.WipStore.activeSubView = 'PLAN_WIP';
    window.WipStore.stageFilter = stage;
    window.WipStore.modelFilter = 'ALL';
    window.WipStore.lastStepFilter = 'ALL';
    window.WipStore.statusFilter = 'ALL';
    window.WipStore.gapFilter = 'ALL';
    window.WipStore.sortBy = 'GAP_ASC';
    window.WipStore.warehouseFilter = 'ALL';
    window.WipStore.search = wipSearchText;
    window.WipStore.specCodeSearch = '';
    window.WipStore.pageIndex = 0;

    if (fromDateStr) window.WipStore.fromDate = fromDateStr;
    if (toDateStr) {
      window.WipStore.toDate = toDateStr;
      window.WipStore.date = toDateStr;
    }
    try {
      localStorage.setItem('AJAX_WIP_STORE_STATE', JSON.stringify(window.WipStore));
    } catch (e) {}

    // Đặt sub-tab Mục 8 (wip_control) trước khi mở Tab Quản Lý Nguyên Vật Liệu
    try {
      localStorage.setItem('AJAX_MAT_ACTIVE_SUBFUNC_V1', 'wip_control');
    } catch (e) {}
    if (window.MaterialMgmtState) {
      window.MaterialMgmtState.activeSubFunc = 'wip_control';
    }

    const matNavLink = document.querySelector('.nav-link[data-tab="material-mgmt"]');
    if (matNavLink && typeof matNavLink.click === 'function') {
      matNavLink.click();
    } else {
      document.querySelectorAll('.nav-link').forEach(l => l.classList.remove('active'));
      document.querySelectorAll('.tab-content').forEach(t => t.classList.remove('active'));
      const tabMat = document.getElementById('tab-material-mgmt');
      if (tabMat) tabMat.classList.add('active');
    }

    // Đảm bảo Mục 8 Kiểm Soát Tồn Kho 1C (WIP) được kích hoạt và render lại với bộ lọc Model mới nhất
    setTimeout(() => {
      if (typeof window.setMatSubFunc === 'function') {
        window.setMatSubFunc('wip_control');
      } else if (typeof window.renderWipControlView === 'function') {
        window.renderWipControlView('wipContainer');
      }
      try {
        window.scrollTo({ top: 0, behavior: 'smooth' });
      } catch (e) {}
    }, 35);

    if (typeof window.showToast === 'function') {
      window.showToast('info', `📦 Đang mở Mục 8 Kiểm Soát Tồn Kho 1C (WIP) [${stage}]: ${wipSearchText}`);
    }
  };

  function getLoggedInSimUserMeta() {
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

  function getSimShiftMetaFromDate(dateObj) {
    const d = dateObj instanceof Date && !isNaN(dateObj.getTime()) ? dateObj : new Date();
    const h = d.getHours();
    const isDay = (h >= 8 && h < 20);
    const pad = n => String(n).padStart(2, '0');
    const dateStr = `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()}`;
    const timeStr = `${pad(h)}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
    // Ngày sản xuất cho Ca Đêm sau 00:00 - 07:59 thuộc ca đêm ngày hôm trước
    const prodDateObj = (!isDay && h < 8) ? new Date(d.getFullYear(), d.getMonth(), d.getDate() - 1) : d;
    const prodIso = `${prodDateObj.getFullYear()}-${pad(prodDateObj.getMonth() + 1)}-${pad(prodDateObj.getDate())}`;
    const rot = (typeof window.getShiftRotation === 'function') ? window.getShiftRotation(prodIso) : { day: 'A', night: 'B' };
    const activeKip = isDay ? rot.day : rot.night;
    const shiftStr = isDay ? `☀️ Ca Ngày (Kíp ${activeKip})` : `🌙 Ca Đêm (Kíp ${activeKip})`;
    return { dateStr, timeStr, shiftStr, isDay, prodIso, activeKip, rot };
  }

  function getSimLatestPlanTimeInfo() {
    // Luôn hiển thị thời gian thực tế hiện tại (Ngày / Giờ / Ca / Kíp) khi truy cập
    return Object.assign(getSimShiftMetaFromDate(new Date()), { isLiveClock: true });
  }

  function startSimLiveClock() {
    if (window._simPlanLiveClockTimer) return;
    window._simPlanLiveClockTimer = setInterval(() => {
      const badge = document.getElementById('simPlanDateTimeShiftBadge');
      if (!badge) return;
      const t = getSimShiftMetaFromDate(new Date());
      const dateEl = badge.querySelector('.sim-live-date');
      const timeEl = badge.querySelector('.sim-live-time');
      const shiftEl = badge.querySelector('.sim-live-shift');
      if (dateEl) dateEl.textContent = t.dateStr;
      if (timeEl) timeEl.textContent = t.timeStr;
      if (shiftEl) shiftEl.textContent = t.shiftStr;
    }, 1000);
  }
  startSimLiveClock();

  function getSimAutoScheduleForDate(dateKeyStr) {
    const pad = n => String(n).padStart(2, '0');
    let targetIso = '';
    if (dateKeyStr && /^\d{4}-\d{2}-\d{2}/.test(String(dateKeyStr))) {
      targetIso = String(dateKeyStr).slice(0, 10);
    } else {
      const now = new Date();
      targetIso = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
    }
    const rot = (typeof window.getShiftRotation === 'function') ? window.getShiftRotation(targetIso) : { day: 'A', night: 'B' };
    const dayKip = rot.day || 'A';
    const nightKip = rot.night || 'B';
    return {
      targetIso,
      dayKip,
      nightKip,
      dayLines: [`1${dayKip}`, `2${dayKip}`, `3${dayKip}`],
      nightLines: [`1${nightKip}`, `2${nightKip}`, `3${nightKip}`]
    };
  }

  function getSimPlannerName() {
    if (window.AppStore && window.AppStore._simManualPlannerOverride) {
      return window.AppStore._simManualPlannerOverride;
    }
    const u = getLoggedInSimUserMeta();
    if (u && u.fullName) return u.fullName;
    if (!window.AppStore) return 'Bùi Anh Tuấn';
    return (window.AppStore.simPlannerName !== undefined && window.AppStore.simPlannerName !== null)
      ? window.AppStore.simPlannerName
      : (localStorage.getItem('AJAX_SIM_PLANNER_NAME') || 'Bùi Anh Tuấn');
  }

  function getSimPlanHistoryList() {
    const map = new Map();
    if (window.AppStore && Array.isArray(window.AppStore._simPlanHistoryCache)) {
      window.AppStore._simPlanHistoryCache.forEach(item => {
        if (item && item.id) map.set(item.id, item);
      });
    }
    try {
      const hList = JSON.parse(localStorage.getItem('AJAX_SIM_PLAN_HISTORY') || '[]');
      if (Array.isArray(hList)) {
        hList.forEach(item => {
          if (item && item.id && !map.has(item.id)) map.set(item.id, item);
        });
      }
    } catch (e) {}
    // Luôn bảo đảm bản kế hoạch mới nhất đang đồng bộ có mặt trong danh sách lịch sử
    const latestCandidates = [
      window.AppStore && window.AppStore._pendingRemotePlan,
      window.AppStore && window.AppStore._lastCompletedPlanObj
    ];
    latestCandidates.forEach(item => {
      if (item && item.id && !map.has(item.id)) map.set(item.id, item);
    });
    const list = Array.from(map.values())
      .sort((a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0))
      .slice(0, 50);
    if (window.AppStore) window.AppStore._simPlanHistoryCache = list;
    return list;
  }

  function persistSimPlanHistorySafe(historyList) {
    const cleanList = (Array.isArray(historyList) ? historyList : [])
      .filter(item => item && item.id)
      .sort((a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0))
      .slice(0, 50);
    if (window.AppStore) window.AppStore._simPlanHistoryCache = cleanList;

    const histBadge = document.getElementById('simHistoryBadge');
    if (histBadge) histBadge.textContent = String(cleanList.length);

    // Lưu vào localStorage có cơ chế tự thu gọn khi vượt giới hạn 5MB (tránh QuotaExceededError làm mất bản mới nhất!)
    const tryCounts = [cleanList.length, 20, 12, 8, 5, 3];
    for (let i = 0; i < tryCounts.length; i++) {
      const cap = tryCounts[i];
      if (i > 0 && cap >= tryCounts[i - 1]) continue;
      try {
        localStorage.setItem('AJAX_SIM_PLAN_HISTORY', JSON.stringify(cleanList.slice(0, cap)));
        return cleanList;
      } catch (e) {}
    }
    // Fallback cuối cùng: giữ snapshot đầy đủ cho 3 bản mới nhất, các bản cũ chỉ lưu metadata
    try {
      const compactList = cleanList.map((item, idx) => {
        if (idx < 3) return item;
        const { snapshot, ...meta } = item;
        return meta;
      });
      localStorage.setItem('AJAX_SIM_PLAN_HISTORY', JSON.stringify(compactList));
    } catch (e) {}
    return cleanList;
  }

  function getSimHistoryCount() {
    return getSimPlanHistoryList().length;
  }

  function buildHardtestDraftState() {
    if (!window.AppStore) return {};
    return {
      hardtestSimFromDate: window.AppStore.hardtestSimFromDate || window.AppStore.simFromDate || window.AppStore.fromDate || '2026-11-05',
      hardtestSimToDate: window.AppStore.hardtestSimToDate || window.AppStore.simToDate || window.AppStore.toDate || '2026-11-05',
      hardtestSimShiftType: window.AppStore.hardtestSimShiftType || 'FULL_DAY',
      hardtestSimStageFilter: window.AppStore.hardtestSimStageFilter || 'ALL',
      hardtestSimGroupFilter: window.AppStore.hardtestSimGroupFilter || 'ALL',
      hardtestSimStatusFilter: window.AppStore.hardtestSimStatusFilter || 'GAP_NEGATIVE',
      hardtestSimSearchVal: window.AppStore.hardtestSimSearchVal || '',
      hardtestWorkingKipsDay: getHardtestSelectedKips('DAY'),
      hardtestWorkingKipsNight: getHardtestSelectedKips('NIGHT'),
      _htKipsManualConfigured: Boolean(window.AppStore._htKipsManualConfigured),
      hardtestManpowerOverrideDay: window.AppStore.hardtestManpowerOverrideDay ?? null,
      hardtestManpowerOverrideNight: window.AppStore.hardtestManpowerOverrideNight ?? null,
      hardtestPlanOverrides: { ...(window.AppStore.hardtestPlanOverrides || {}) },
      hardtestManualTbDay: { ...(window.AppStore.hardtestManualTbDay || {}) },
      hardtestManualManDay: { ...(window.AppStore.hardtestManualManDay || {}) },
      hardtestManualPlanDay: { ...(window.AppStore.hardtestManualPlanDay || {}) },
      hardtestManualTbNight: { ...(window.AppStore.hardtestManualTbNight || {}) },
      hardtestManualManNight: { ...(window.AppStore.hardtestManualManNight || {}) },
      hardtestManualPlanNight: { ...(window.AppStore.hardtestManualPlanNight || {}) },
      hardtestManualTb: { ...(window.AppStore.hardtestManualTb || {}) },
      hardtestManualMan: { ...(window.AppStore.hardtestManualMan || {}) },
      hardtestManualSeqsDay: { ...(window.AppStore.hardtestManualSeqsDay || {}) },
      hardtestManualSeqsNight: { ...(window.AppStore.hardtestManualSeqsNight || {}) }
    };
  }

  function applyHardtestDraftFields(hs, forceOverwrite = false) {
    if (!window.AppStore || !hs || typeof hs !== 'object') return;
    if (hs.hardtestSimFromDate && (forceOverwrite || !window.AppStore.hardtestSimFromDate)) window.AppStore.hardtestSimFromDate = hs.hardtestSimFromDate;
    if (hs.hardtestSimToDate && (forceOverwrite || !window.AppStore.hardtestSimToDate)) window.AppStore.hardtestSimToDate = hs.hardtestSimToDate;
    if (hs.hardtestSimShiftType && (forceOverwrite || !window.AppStore.hardtestSimShiftType)) window.AppStore.hardtestSimShiftType = hs.hardtestSimShiftType;
    if (hs.hardtestSimStageFilter && (forceOverwrite || !window.AppStore.hardtestSimStageFilter)) window.AppStore.hardtestSimStageFilter = hs.hardtestSimStageFilter;
    if (hs.hardtestSimGroupFilter && (forceOverwrite || !window.AppStore.hardtestSimGroupFilter)) window.AppStore.hardtestSimGroupFilter = hs.hardtestSimGroupFilter;
    if (hs.hardtestSimStatusFilter && (forceOverwrite || !window.AppStore.hardtestSimStatusFilter)) window.AppStore.hardtestSimStatusFilter = hs.hardtestSimStatusFilter;
    if (hs.hardtestSimSearchVal !== undefined && (forceOverwrite || !window.AppStore.hardtestSimSearchVal)) window.AppStore.hardtestSimSearchVal = hs.hardtestSimSearchVal;
    if (Array.isArray(hs.hardtestWorkingKipsDay) && (forceOverwrite || !window.AppStore._htKipsManualConfigured)) {
      window.AppStore.hardtestWorkingKipsDay = [...hs.hardtestWorkingKipsDay];
    }
    if (Array.isArray(hs.hardtestWorkingKipsNight) && (forceOverwrite || !window.AppStore._htKipsManualConfigured)) {
      window.AppStore.hardtestWorkingKipsNight = [...hs.hardtestWorkingKipsNight];
    }
    if (hs._htKipsManualConfigured && (forceOverwrite || !window.AppStore._htKipsManualConfigured)) {
      window.AppStore._htKipsManualConfigured = true;
    }
    if (hs.hardtestManpowerOverrideDay !== undefined && (forceOverwrite || window.AppStore.hardtestManpowerOverrideDay === undefined)) {
      window.AppStore.hardtestManpowerOverrideDay = hs.hardtestManpowerOverrideDay;
    }
    if (hs.hardtestManpowerOverrideNight !== undefined && (forceOverwrite || window.AppStore.hardtestManpowerOverrideNight === undefined)) {
      window.AppStore.hardtestManpowerOverrideNight = hs.hardtestManpowerOverrideNight;
    }

    const dictKeys = [
      'hardtestPlanOverrides',
      'hardtestManualTbDay',
      'hardtestManualManDay',
      'hardtestManualPlanDay',
      'hardtestManualTbNight',
      'hardtestManualManNight',
      'hardtestManualPlanNight',
      'hardtestManualTb',
      'hardtestManualMan',
      'hardtestManualSeqsDay',
      'hardtestManualSeqsNight'
    ];
    dictKeys.forEach(k => {
      if (hs[k] && (forceOverwrite || !window.AppStore[k] || Object.keys(window.AppStore[k]).length === 0)) {
        window.AppStore[k] = { ...hs[k] };
      }
    });
  }

  const HARDTEST_KIP_OPTIONS = ['HT A', 'HT B', 'HT C', 'HT D'];
  const DEFAULT_HT_KIP_HEADCOUNT = { A: 24, B: 23, C: 25, D: 24 };

  function getHardtestKipCode(kipLabel) {
    return String(kipLabel || '').replace(/^HT\s+/i, '').trim().toUpperCase();
  }

  function getHardtestKipHeadcount(kipLabelOrCode) {
    const code = getHardtestKipCode(kipLabelOrCode);
    const mp = window.MANPOWER_MASTER_DATA || {};
    const liveMp = (window.AppStore && window.AppStore.dataMass && window.AppStore.dataMass.manpowerSheet)
      ? window.AppStore.dataMass.manpowerSheet : {};
    const entry = mp[code] || liveMp[code];
    if (entry && typeof entry.htDirect === 'number') return entry.htDirect;
    if (liveMp[code] && typeof liveMp[code].htDirect === 'number') return liveMp[code].htDirect;
    return DEFAULT_HT_KIP_HEADCOUNT[code] !== undefined ? DEFAULT_HT_KIP_HEADCOUNT[code] : 0;
  }

  function getHardtestSelectedKips(shift) {
    if (!window.AppStore) return shift === 'DAY' ? ['HT A'] : ['HT B'];
    if (!window.AppStore._htKipsManualConfigured) {
      if (!Array.isArray(window.AppStore.hardtestWorkingKipsDay)) {
        window.AppStore.hardtestWorkingKipsDay = ['HT A'];
      }
      if (!Array.isArray(window.AppStore.hardtestWorkingKipsNight)) {
        window.AppStore.hardtestWorkingKipsNight = ['HT B'];
      }
    }
    const raw = shift === 'DAY'
      ? (window.AppStore.hardtestWorkingKipsDay || [])
      : (window.AppStore.hardtestWorkingKipsNight || []);
    const allowed = new Set(HARDTEST_KIP_OPTIONS);
    return HARDTEST_KIP_OPTIONS.filter(k => raw.includes(k) && allowed.has(k));
  }

  function sumHardtestKipsHeadcount(kips) {
    return (kips || []).reduce((sum, k) => sum + getHardtestKipHeadcount(k), 0);
  }

  function getHardtestTodaySheetKey() {
    const ref = getTodayPlanReference();
    if (ref && ref.sheetKey) return ref.sheetKey;
    const now = new Date();
    return `${now.getMonth() + 1}/${now.getDate()}/${now.getFullYear()}`;
  }

  function isSameCalendarDateKey(dateA, dateB) {
    if (!dateA || !dateB) return false;
    if (String(dateA).trim() === String(dateB).trim()) return true;
    if (window.AppStore && typeof window.AppStore.toISODate === 'function') {
      return window.AppStore.toISODate(dateA) === window.AppStore.toISODate(dateB);
    }
    return false;
  }

  function syncHardtestKipsToManpowerTab1(changedShift) {
    if (!window.AppStore || typeof window.AppStore.saveActualAttendance !== 'function') return;
    const todayKey = getHardtestTodaySheetKey();
    const dayKips = getHardtestSelectedKips('DAY');
    const nightKips = getHardtestSelectedKips('NIGHT');
    const dayPeople = sumHardtestKipsHeadcount(dayKips);
    const nightPeople = sumHardtestKipsHeadcount(nightKips);

    window.AppStore._syncingHtKipManpower = true;
    try {
      if (!window.AppStore.actualAttendance) window.AppStore.actualAttendance = {};
      // Seed opposite shift so internal _ALL calculation inside saveActualAttendance remains exact
      const oppShiftKey = changedShift === 'DAY' ? 'Night' : 'Day';
      const oppStorageKey = `${todayKey}_${oppShiftKey}`;
      const oppPeople = changedShift === 'DAY' ? nightPeople : dayPeople;
      if (!window.AppStore.actualAttendance[oppStorageKey] || window.AppStore.actualAttendance[oppStorageKey].hardtest_total === undefined) {
        window.AppStore.actualAttendance[oppStorageKey] = Object.assign({}, window.AppStore.actualAttendance[oppStorageKey] || {}, {
          hardtest_total: oppPeople
        });
      }

      const targetShiftKey = changedShift === 'DAY' ? 'Day' : 'Night';
      const targetKips = changedShift === 'DAY' ? dayKips : nightKips;
      const targetPeople = changedShift === 'DAY' ? dayPeople : nightPeople;
      const kipText = targetKips.length > 0 ? targetKips.join(' + ') : 'Nghỉ / Không chọn Kíp';
      const note = `Đồng bộ từ Total Hardtest (${changedShift === 'DAY' ? 'Ca Ngày' : 'Ca Đêm'}: ${kipText} = ${targetPeople} ng)`;
      window.AppStore.saveActualAttendance(todayKey, targetShiftKey, 'HARDTEST_TOTAL', targetPeople, note);
    } finally {
      window.AppStore._syncingHtKipManpower = false;
    }

    if (typeof window.renderDataMassView === 'function') {
      window.renderDataMassView();
    }
    if (typeof window.updateAttendanceHistoryBadge === 'function') {
      window.updateAttendanceHistoryBadge();
    }
  }

  function matchHardtestKipsByHeadcount(targetNum) {
    if (targetNum === 0) return [];
    const singles = HARDTEST_KIP_OPTIONS.filter(k => getHardtestKipHeadcount(k) === targetNum);
    if (singles.length > 0) return [singles[0]];
    for (let i = 0; i < HARDTEST_KIP_OPTIONS.length; i++) {
      for (let j = i + 1; j < HARDTEST_KIP_OPTIONS.length; j++) {
        const pair = [HARDTEST_KIP_OPTIONS[i], HARDTEST_KIP_OPTIONS[j]];
        if (sumHardtestKipsHeadcount(pair) === targetNum) return pair;
      }
    }
    for (let i = 0; i < HARDTEST_KIP_OPTIONS.length; i++) {
      for (let j = i + 1; j < HARDTEST_KIP_OPTIONS.length; j++) {
        for (let m = j + 1; m < HARDTEST_KIP_OPTIONS.length; m++) {
          const tri = [HARDTEST_KIP_OPTIONS[i], HARDTEST_KIP_OPTIONS[j], HARDTEST_KIP_OPTIONS[m]];
          if (sumHardtestKipsHeadcount(tri) === targetNum) return tri;
        }
      }
    }
    if (sumHardtestKipsHeadcount(HARDTEST_KIP_OPTIONS) === targetNum) return [...HARDTEST_KIP_OPTIONS];
    return null;
  }

  window.syncManpowerTab1ToHardtestKips = function(dateStr, shift, stage, value) {
    if (!window.AppStore || window.AppStore._syncingHtKipManpower) return;
    const normStage = typeof window.AppStore._normalizeStageKey === 'function'
      ? window.AppStore._normalizeStageKey(stage)
      : String(stage || '').toLowerCase();
    if (normStage !== 'hardtest_total') return;

    const todayKey = getHardtestTodaySheetKey();
    if (!isSameCalendarDateKey(dateStr, todayKey)) return;

    const num = Math.max(0, Math.round((parseFloat(value) || 0) * 10) / 10);
    const applyShiftValue = (sKey, val) => {
      const curKips = getHardtestSelectedKips(sKey);
      const curSum = sumHardtestKipsHeadcount(curKips);
      if (val === curSum) {
        if (sKey === 'DAY') window.AppStore.hardtestManpowerOverrideDay = null;
        else window.AppStore.hardtestManpowerOverrideNight = null;
      } else {
        const matched = matchHardtestKipsByHeadcount(val);
        if (matched !== null) {
          if (sKey === 'DAY') {
            window.AppStore.hardtestWorkingKipsDay = matched;
            window.AppStore.hardtestManpowerOverrideDay = null;
          } else {
            window.AppStore.hardtestWorkingKipsNight = matched;
            window.AppStore.hardtestManpowerOverrideNight = null;
          }
          window.AppStore._htKipsManualConfigured = true;
        } else {
          if (sKey === 'DAY') window.AppStore.hardtestManpowerOverrideDay = val;
          else window.AppStore.hardtestManpowerOverrideNight = val;
        }
      }
    };

    if (shift === 'Day' || shift === 'DAY') {
      applyShiftValue('DAY', num);
    } else if (shift === 'Night' || shift === 'NIGHT') {
      applyShiftValue('NIGHT', num);
    } else if (shift === 'ALL') {
      const recDay = window.AppStore.actualAttendance && window.AppStore.actualAttendance[`${dateStr}_Day`];
      const recNight = window.AppStore.actualAttendance && window.AppStore.actualAttendance[`${dateStr}_Night`];
      if (recDay && recDay.hardtest_total !== undefined) applyShiftValue('DAY', recDay.hardtest_total);
      if (recNight && recNight.hardtest_total !== undefined) applyShiftValue('NIGHT', recNight.hardtest_total);
    }

    if (window.handleSaveSimPlanDraft) window.handleSaveSimPlanDraft(true);
    if (window.AppStore.selectedCapacityStage === 'TOTAL_HARDTEST' && window.AppStore.capacityViewMode === 'SIMULATOR' && window.renderCapacityView) {
      window.renderCapacityView();
    }
  };

  window.syncHardtestKipsOnMasterConfigChange = function() {
    if (!window.AppStore) return;
    if (window.AppStore._htKipsManualConfigured) {
      syncHardtestKipsToManpowerTab1('DAY');
      syncHardtestKipsToManpowerTab1('NIGHT');
    }
    if (window.AppStore.selectedCapacityStage === 'TOTAL_HARDTEST' && window.AppStore.capacityViewMode === 'SIMULATOR' && window.renderCapacityView) {
      window.renderCapacityView();
    }
  };

  window.handleToggleHardtestWorkingKip = function(shift, kipLabel) {
    if (!window.AppStore) return;
    if (window.UserAuth && !window.UserAuth.canEdit()) {
      window.showToast('warning', '⚠️ Tài khoản Viewer (Chỉ xem). Không thể thay đổi Kíp trực Total Hardtest!');
      return;
    }
    const isDay = (shift === 'DAY');
    const cur = getHardtestSelectedKips(shift);
    const set = new Set(cur);
    if (set.has(kipLabel)) set.delete(kipLabel);
    else set.add(kipLabel);
    const updated = HARDTEST_KIP_OPTIONS.filter(k => set.has(k));

    if (isDay) {
      window.AppStore.hardtestWorkingKipsDay = updated;
      window.AppStore.hardtestManpowerOverrideDay = null;
    } else {
      window.AppStore.hardtestWorkingKipsNight = updated;
      window.AppStore.hardtestManpowerOverrideNight = null;
    }
    window.AppStore._htKipsManualConfigured = true;

    syncHardtestKipsToManpowerTab1(shift);
    if (window.handleSaveSimPlanDraft) window.handleSaveSimPlanDraft(true);
    window.renderCapacityView();

    const totalPeople = sumHardtestKipsHeadcount(updated);
    const shiftTitle = isDay ? 'Ca Ngày (10.83h)' : 'Ca Đêm (10.58h)';
    if (window.showToast) {
      const todayKey = getHardtestTodaySheetKey();
      const kipDesc = updated.length > 0 ? updated.join(' + ') : 'Không chọn Kíp';
      window.showToast('success', `✅ ${shiftTitle}: ${kipDesc} (${totalPeople} ng) ➜ Đã đồng bộ Phần 1 Nhân Lực (${todayKey})`);
    }
  };

  function ensureSimPlanDraftRestored() {
    if (!window.AppStore || window.AppStore._simDraftRestored) return;
    try {
      const savedDraftStr = localStorage.getItem('AJAX_SIM_PLAN_DRAFT');
      if (savedDraftStr) {
        const draft = JSON.parse(savedDraftStr);
        if (draft && typeof draft === 'object') {
          if (draft.plannerName && !window.AppStore.simPlannerName) window.AppStore.simPlannerName = draft.plannerName;
          if (draft.stageFilter && !window.AppStore.simStageFilter) window.AppStore.simStageFilter = draft.stageFilter;
          if (draft.simFromDate && !window.AppStore.simFromDate) {
            window.AppStore.simFromDate = draft.simFromDate;
            window.AppStore.fromDate = draft.simFromDate;
          }
          if (draft.simToDate && !window.AppStore.simToDate) {
            window.AppStore.simToDate = draft.simToDate;
            window.AppStore.toDate = draft.simToDate;
          }
          if (draft.simTargetDate && !window.AppStore.simTargetDate) window.AppStore.simTargetDate = draft.simTargetDate;
          if (draft.simScope && !window.AppStore.simScope) window.AppStore.simScope = draft.simScope;
          if (draft.simPlanStatusFilter && !window.AppStore.simPlanStatusFilter) window.AppStore.simPlanStatusFilter = draft.simPlanStatusFilter;
          if (draft.simGroupFilter && !window.AppStore.simGroupFilter) window.AppStore.simGroupFilter = draft.simGroupFilter;
          if (draft.simSearchVal !== undefined && !window.AppStore.simSearchVal) window.AppStore.simSearchVal = draft.simSearchVal;
          if (Array.isArray(draft.simWorkingLinesDay) && draft.simWorkingLinesDay.length > 0 && (!window.AppStore.simWorkingLinesDay || window.AppStore.simWorkingLinesDay.length === 0)) {
            window.AppStore.simWorkingLinesDay = [...draft.simWorkingLinesDay];
            window.AppStore._simLinesManualConfigured = true;
          }
          if (Array.isArray(draft.simWorkingLinesNight) && draft.simWorkingLinesNight.length > 0 && (!window.AppStore.simWorkingLinesNight || window.AppStore.simWorkingLinesNight.length === 0)) {
            window.AppStore.simWorkingLinesNight = [...draft.simWorkingLinesNight];
            window.AppStore._simLinesManualConfigured = true;
          }
          const asmDicts = [
            'simManualLinesDay', 'simManualLinesNight', 'simLineOverridesDay', 'simLineOverridesNight',
            'simLineOverrides', 'simManualSeqsDay', 'simManualSeqsNight', 'simManualPfDay', 'simManualPfNight',
            'simManualPlanDay', 'simManualPlanNight', 'simManualShifts', 'simManualNotes',
            'simManualFactDay', 'simManualFactNight', 'simSubLines'
          ];
          asmDicts.forEach(k => {
            if (draft[k] && (!window.AppStore[k] || Object.keys(window.AppStore[k]).length === 0)) {
              window.AppStore[k] = { ...draft[k] };
            }
          });
          if (draft.hardtestState) applyHardtestDraftFields(draft.hardtestState, false);
        }
      }
    } catch (e) {
      console.warn('Error restoring sim draft:', e);
    }
    window.AppStore._simDraftRestored = true;
    if (window.initPlanSyncWatcher) window.initPlanSyncWatcher();
    if (!window.AppStore._checkedServerLatestOnOpen && window.handleAutoCheckLatestCompletedPlanOnLoad) {
      window.AppStore._checkedServerLatestOnOpen = true;
      window.handleAutoCheckLatestCompletedPlanOnLoad();
    }
  }

  function renderSimPlanActionButtonsHtml(plannerName, simHistoryCount) {
    const canEdit = window.UserAuth ? window.UserAuth.canEdit() : true;
    const effectivePlanner = getSimPlannerName() || plannerName;
    const tInfo = getSimLatestPlanTimeInfo();
    const timePillHtml = `
      <div id="simPlanDateTimeShiftBadge" class="sim-plan-datetime-badge" style="padding: 0.2rem 0.65rem; font-size: 0.725rem; font-weight: 700; color: #38bdf8; border: 1px solid rgba(56, 189, 248, 0.4); display: inline-flex; align-items: center; gap: 0.35rem; border-radius: 6px; background: rgba(15, 23, 42, 0.75); white-space: nowrap;" title="Thời gian thực tế hiện tại (Ngày / Giờ / Ca / Kíp sản xuất tự động cập nhật)">
        <span>📅 <strong class="sim-live-date">${tInfo.dateStr}</strong></span>
        <span style="opacity: 0.6;">•</span>
        <span>⏰ <strong class="sim-live-time">${tInfo.timeStr}</strong></span>
        <span style="opacity: 0.6;">•</span>
        <span><strong class="sim-live-shift">${tInfo.shiftStr}</strong></span>
      </div>
    `;
    if (!canEdit) {
      return `
        <div class="btn btn-secondary sim-btn-planner" style="padding: 0.2rem 0.65rem; font-size: 0.725rem; font-weight: 700; color: #94a3b8; border-color: rgba(148, 163, 184, 0.35); display: inline-flex; align-items: center; gap: 0.35rem; border-radius: 6px; background: rgba(15, 23, 42, 0.8); cursor: default;" title="Người lập Kế hoạch (Tự động theo User đăng nhập)">
          <span>👤 Người lập Plan: <strong id="simPlannerBadgeName" style="color: #fbbf24;">${effectivePlanner}</strong></span>
        </div>
        ${timePillHtml}
        <span class="badge" style="background: rgba(148, 163, 184, 0.15); color: #94a3b8; font-size: 0.725rem; padding: 0.25rem 0.55rem; border: 1px solid rgba(148, 163, 184, 0.25); border-radius: 6px; font-weight: 700; display: inline-flex; align-items: center; gap: 0.25rem;">👁️ Chế độ Viewer (Chỉ xem)</span>
        <button type="button" class="btn btn-secondary sim-btn-history" onclick="handleOpenSimPlanHistoryModal()" style="padding: 0.2rem 0.6rem; font-size: 0.725rem; font-weight: 700; color: #fbbf24; border-color: rgba(251, 191, 36, 0.45); display: inline-flex; align-items: center; gap: 0.3rem; border-radius: 6px; background: rgba(251, 191, 36, 0.1);" title="Xem lại lịch sử các lần lập kế hoạch">
          <span>📜 Lịch Sử Plan</span>
          <span id="simHistoryBadge" style="background: rgba(251, 191, 36, 0.3); color: #fbbf24; padding: 0.05rem 0.35rem; border-radius: 9999px; font-size: 0.65rem; font-weight: 800;">${simHistoryCount}</span>
        </button>
        <button type="button" class="btn btn-secondary sim-btn-cloud-sync" onclick="handleForceSyncLatestPlan()" style="padding: 0.2rem 0.65rem; font-size: 0.725rem; font-weight: 700; color: #34d399; border-color: rgba(52, 211, 153, 0.45); display: inline-flex; align-items: center; gap: 0.35rem; border-radius: 6px; background: rgba(52, 211, 153, 0.1); cursor: pointer;" title="Nạp ngay lập tức bản kế hoạch sản xuất mới nhất từ máy chủ / Cloud">
          <span>🔄 Đồng Bộ Plan</span>
        </button>
      `;
    }
    return `
      <button type="button" class="btn btn-secondary sim-btn-planner" onclick="handleEditPlannerName()" style="padding: 0.2rem 0.65rem; font-size: 0.725rem; font-weight: 700; color: #38bdf8; border-color: rgba(56, 189, 248, 0.45); display: inline-flex; align-items: center; gap: 0.35rem; border-radius: 6px; background: rgba(15, 23, 42, 0.8); cursor: pointer;" title="Tự động lấy theo User đăng nhập — Bấm để sửa tay nếu cần">
        <span>👤 Người lập Plan: <strong id="simPlannerBadgeName" style="color: #fbbf24;">${effectivePlanner}</strong></span>
        <span style="font-size: 0.65rem; opacity: 0.8;">✏️</span>
      </button>
      ${timePillHtml}
      <button type="button" class="btn btn-secondary sim-btn-draft" onclick="handleSaveSimPlanDraft()" style="padding: 0.2rem 0.6rem; font-size: 0.725rem; font-weight: 700; color: #38bdf8; border-color: rgba(56, 189, 248, 0.45); display: inline-flex; align-items: center; gap: 0.3rem; border-radius: 6px; background: rgba(56, 189, 248, 0.12);" title="Lưu tạm tiến độ lập kế hoạch để không bị mất dữ liệu khi refresh">
        <span>💾 Lưu Tạm</span>
      </button>
      <button type="button" class="btn btn-secondary sim-btn-reset" onclick="handleResetSimPlan()" style="padding: 0.2rem 0.6rem; font-size: 0.725rem; font-weight: 700; color: #f87171; border-color: rgba(248, 113, 113, 0.45); display: inline-flex; align-items: center; gap: 0.3rem; border-radius: 6px; background: rgba(248, 113, 113, 0.12); cursor: pointer;" title="Đặt lại (Reset) toàn bộ kế hoạch và phân bổ về mặc định">
        <span>🔄 Reset</span>
      </button>
      <button type="button" class="btn btn-primary sim-btn-complete" onclick="handleCompleteSimPlan()" style="padding: 0.2rem 0.65rem; font-size: 0.725rem; font-weight: 700; color: #fff; background: linear-gradient(135deg, #059669 0%, #10b981 100%); border-color: #10b981; display: inline-flex; align-items: center; gap: 0.3rem; border-radius: 6px; box-shadow: 0 2px 8px rgba(16, 185, 129, 0.3);" title="Hoàn thành kế hoạch và lưu vào Lịch sử">
        <span>✅ Hoàn Thành</span>
      </button>
      <button type="button" class="btn btn-secondary sim-btn-history" onclick="handleOpenSimPlanHistoryModal()" style="padding: 0.2rem 0.6rem; font-size: 0.725rem; font-weight: 700; color: #fbbf24; border-color: rgba(251, 191, 36, 0.45); display: inline-flex; align-items: center; gap: 0.3rem; border-radius: 6px; background: rgba(251, 191, 36, 0.1);" title="Xem lại lịch sử các lần lập kế hoạch và khôi phục khi cần">
        <span>📜 Lịch Sử Plan</span>
        <span id="simHistoryBadge" style="background: rgba(251, 191, 36, 0.3); color: #fbbf24; padding: 0.05rem 0.35rem; border-radius: 9999px; font-size: 0.65rem; font-weight: 800;">${simHistoryCount}</span>
      </button>
      <button type="button" class="btn btn-secondary sim-btn-cloud-sync" onclick="handleForceSyncLatestPlan()" style="padding: 0.2rem 0.65rem; font-size: 0.725rem; font-weight: 700; color: #34d399; border-color: rgba(52, 211, 153, 0.45); display: inline-flex; align-items: center; gap: 0.35rem; border-radius: 6px; background: rgba(52, 211, 153, 0.1); cursor: pointer;" title="Nạp ngay lập tức bản kế hoạch sản xuất mới nhất từ máy chủ / Cloud">
        <span>🔄 Đồng Bộ Plan</span>
      </button>
      <button type="button" class="btn btn-secondary sim-btn-cloud-setup" onclick="handleOpenCloudSyncModal()" style="padding: 0.2rem 0.6rem; font-size: 0.725rem; font-weight: 700; color: #38bdf8; border-color: rgba(56, 189, 248, 0.45); display: inline-flex; align-items: center; gap: 0.3rem; border-radius: 6px; background: rgba(56, 189, 248, 0.1); cursor: pointer;" title="Cấu hình đồng bộ Cloud (GitHub Pages / Google Apps Script), xem link LAN và Xuất/Nhập file Plan (.json)">
        <span>☁️ Cloud / File</span>
      </button>
    `;
  }

  function renderSimNewPlanBannerHtml() {
    return `
      <div id="simNewPlanBanner" class="sim-new-plan-banner" style="margin: 0.6rem 0.75rem 0 0.75rem; display: ${window.AppStore._hasPendingRemotePlan ? 'flex' : 'none'};">
        <div class="banner-info">
          <span style="font-size: 1.35rem;">🔔</span>
          <div>
            <div style="font-weight: 800; color: #ffffff; font-size: 0.85rem; display: flex; align-items: center; gap: 0.4rem;">
              <span>Có Kế Hoạch Sản Xuất Mới Vừa Hoàn Thành!</span>
              <span class="badge" style="background: rgba(255,255,255,0.25); color: #fff; font-size: 0.65rem; padding: 0.1rem 0.35rem; border-radius: 4px;">Live Update</span>
            </div>
            <div id="simBannerDesc" style="color: #d1fae5; font-size: 0.75rem; margin-top: 0.15rem;">
              ${window.AppStore._pendingRemotePlanDesc || 'Đã có bản kế hoạch sản xuất mới từ thành viên khác.'}
            </div>
          </div>
        </div>
        <div class="banner-actions">
          <button type="button" class="sim-btn-apply-plan" onclick="handleApplyLatestCompletedPlan()">
            <span>⚡ Cập Nhật &amp; Xem Ngay</span>
          </button>
          <button type="button" class="btn btn-secondary" onclick="handleDismissNewPlanAlert()" style="padding: 0.25rem 0.55rem; font-size: 0.725rem; color: #d1fae5; border-color: rgba(209, 250, 229, 0.4); background: rgba(0,0,0,0.2); cursor: pointer;" title="Tạm ẩn thông báo này">
            <span>✕ Đóng</span>
          </button>
        </div>
      </div>
    `;
  }

  /**
   * RENDER INTERACTIVE CAPACITY SIMULATOR (GIẢ LẬP TẢI CHUYỀN THEO BẢNG 2)
   */
  function renderCapacitySimulator(allGroups, items, shiftHours, allLines) {
    if (!window.AppStore) return '';

    ensureSimPlanDraftRestored();

    const capData = window.AppStore.getAssemblyCapacityData();
    const _defCapWeek = (window.AppStore && window.AppStore.getFactoryWeekRange) ? window.AppStore.getFactoryWeekRange() : null;
    const simFromDate = window.AppStore.simFromDate || window.AppStore.fromDate || (_defCapWeek ? _defCapWeek.fromDate : '2026-11-05');
    const simToDate = window.AppStore.simToDate || window.AppStore.toDate || (_defCapWeek ? _defCapWeek.toDate : '2026-11-05');
    const fromDate = simFromDate;
    const toDate = simToDate;
    const shiftFilter = window.AppStore.currentShiftFilter || window.AppStore.datamassShiftFilter || 'ALL';
    const stageFilter = window.AppStore.simStageFilter || 'ASSEMBLY';
    const planStatusFilter = window.AppStore.simPlanStatusFilter || 'GAP_NEGATIVE';
    const groupFilter = window.AppStore.simGroupFilter || 'ALL';
    const searchVal = (window.AppStore.simSearchVal || '').trim();

    // Target simulation date & Scope state ('CUMULATIVE' | 'SINGLE')
    let simTargetDate = window.AppStore.simTargetDate || toDate || '2026-11-25';
    if (simFromDate && simToDate) {
      const fromIso = (window.AppStore && window.AppStore.toISODate) ? window.AppStore.toISODate(simFromDate) : simFromDate;
      const toIso = (window.AppStore && window.AppStore.toISODate) ? window.AppStore.toISODate(simToDate) : simToDate;
      const targetIso = (window.AppStore && window.AppStore.toISODate) ? window.AppStore.toISODate(simTargetDate) : simTargetDate;
      if (targetIso < fromIso || targetIso > toIso) {
        simTargetDate = toDate;
        window.AppStore.simTargetDate = simTargetDate;
      }
    }
    if (!window.AppStore.simTargetDate) {
      window.AppStore.simTargetDate = simTargetDate;
    }
    const simScope = window.AppStore.simScope || 'CUMULATIVE';

    const queryFromDate = (simScope === 'SINGLE') ? simTargetDate : simFromDate;
    const queryToDate = (simScope === 'SINGLE') ? simTargetDate : simToDate;

    // Query Master Schedule from Bảng 2 data source
    const schedule = window.AppStore.getDetailedSchedule({
      fromDate: queryFromDate,
      toDate: queryToDate,
      shiftFilter,
      stageFilter: stageFilter === 'ALL' ? 'ALL' : stageFilter,
      modelFilter: groupFilter === 'ALL' ? 'ALL' : groupFilter,
      planStatusFilter,
      search1C: searchVal,
      selectedDates: window.AppStore.getActiveSelectedDates ? window.AppStore.getActiveSelectedDates(queryFromDate, queryToDate) : null
    });

    // Deduplicate items by stage + productName1C (+ workcell in V01) to prevent duplicate planning rows for same physical product
    const uniqueScheduleMap = new Map();
    (schedule.items || []).forEach(it => {
      const p1cKey = (it.productName1C || it.model || '').trim().toLowerCase();
      const stageKey = (it.stage || '').trim().toUpperCase();
      const wcKey = (window.AppStore && window.AppStore.appVersion === 'V01') ? (it.workcell || it.factory || 'WCB') : '';
      const uKey = `${stageKey}___${p1cKey}${wcKey ? '___' + wcKey : ''}`;
      if (!uniqueScheduleMap.has(uKey)) {
        uniqueScheduleMap.set(uKey, it);
      } else {
        const existing = uniqueScheduleMap.get(uKey);
        if ((it.model || '').length > (existing.model || '').length) {
          existing.model = it.model;
        }
        if (Array.isArray(it.daily) && it.daily.length > 0) {
          if (!Array.isArray(existing.daily) || existing.daily.length === 0) {
            existing.daily = JSON.parse(JSON.stringify(it.daily));
          } else {
            it.daily.forEach(dEntry => {
              const match = existing.daily.find(ed => ed.date === dEntry.date);
              if (match) {
                match.plan = (match.plan || 0) + (dEntry.plan || 0);
                match.fact = (match.fact || 0) + (dEntry.fact || 0);
                match.gap = match.fact - match.plan;
                match.planDay = (match.planDay || 0) + (dEntry.planDay || 0);
                match.planNight = (match.planNight || 0) + (dEntry.planNight || 0);
                match.factDay = (match.factDay || 0) + (dEntry.factDay || 0);
                match.factNight = (match.factNight || 0) + (dEntry.factNight || 0);
              } else {
                existing.daily.push(JSON.parse(JSON.stringify(dEntry)));
              }
            });
          }
        }
      }
    });
    const scheduleItems = Array.from(uniqueScheduleMap.values());
    const todayPlanRefPreSort = getTodayPlanReference(simTargetDate);
    scheduleItems.forEach((it, idx) => {
      const gapQty = Number(it.cumGapQty || 0);
      it._preSortIdx = idx;
      it._prePlanMeta = resolvePlanDateAndShiftMeta(it, gapQty, todayPlanRefPreSort, shiftFilter);
    });
    scheduleItems.sort(compareAssemblyPriorityRows);
    const selCount = schedule.kpis.selectedDaysCount || 5;
    const totCount = schedule.kpis.totalDaysCount || 5;

    // Lấy danh sách Line theo "Cấu Hình Line & Định Mức Nhân Lực" (window.MANPOWER_MASTER_DATA)
    const getMasterAssemblyLines = () => {
      const masterLines = [];
      const src = window.MANPOWER_MASTER_DATA || (typeof window.getStandardManpowerDefaults === 'function' ? window.getStandardManpowerDefaults() : null);
      if (src) {
        ['A', 'B', 'C', 'D'].forEach(kCode => {
          const k = src[kCode];
          if (k && k.assyLinesDirect) {
            Object.keys(k.assyLinesDirect).forEach(lid => {
              if (!masterLines.includes(lid)) masterLines.push(lid);
            });
          }
        });
      }
      if (masterLines.length === 0) {
        masterLines.push('1A', '2A', '3A', '1B', '2B', '3B', '1C', '2C', '3C', '1D', '2D', '3D');
      }
      return masterLines;
    };

    const baseConfiguredLines = getMasterAssemblyLines();
    const availableFactoryLines = [...baseConfiguredLines, 'Support 1', 'Support 2', 'Support 3'];
    const activeAssemblyLines = [...availableFactoryLines];

    // Auto-migrate legacy 'Support' to 'Support 1' (Line 3B giữ nguyên không bị map sang 3C)
    if (window.AppStore.simWorkingLinesDay) {
      window.AppStore.simWorkingLinesDay = window.AppStore.simWorkingLinesDay.map(l => l === 'Support' ? 'Support 1' : l);
    }
    if (window.AppStore.simWorkingLinesNight) {
      window.AppStore.simWorkingLinesNight = window.AppStore.simWorkingLinesNight.map(l => l === 'Support' ? 'Support 1' : l);
    }
    if (window.AppStore.simLineOverridesDay) {
      Object.keys(window.AppStore.simLineOverridesDay).forEach(k => {
        if (window.AppStore.simLineOverridesDay[k] === 'Support') window.AppStore.simLineOverridesDay[k] = 'Support 1';
      });
    }
    if (window.AppStore.simLineOverridesNight) {
      Object.keys(window.AppStore.simLineOverridesNight).forEach(k => {
        if (window.AppStore.simLineOverridesNight[k] === 'Support') window.AppStore.simLineOverridesNight[k] = 'Support 1';
      });
    }
    if (window.AppStore.simLineOverrides) {
      Object.keys(window.AppStore.simLineOverrides).forEach(k => {
        if (window.AppStore.simLineOverrides[k] === 'Support') window.AppStore.simLineOverrides[k] = 'Support 1';
      });
    }

    // Tự động xác định Ca/Kíp làm việc theo lịch nhà máy cho ngày kế hoạch hiện tại:
    // Khi xem Lũy kế (CUMULATIVE), ngày chạy hiện tại là simToDate (VD: 29/12 -> Kíp A / Kíp B), không lấy nhầm simTargetDate cũ!
    const effectiveScheduleDateIso = (simScope === 'SINGLE')
      ? (window.AppStore.simTargetDate || window.AppStore.simToDate || getSimShiftMetaFromDate(new Date()).prodIso)
      : (window.AppStore.simToDate || window.AppStore.simTargetDate || getSimShiftMetaFromDate(new Date()).prodIso);
    const activeAutoSchedule = getSimAutoScheduleForDate(effectiveScheduleDateIso);
    const hasConfiguredLines = (Array.isArray(window.AppStore.simWorkingLinesDay) && window.AppStore.simWorkingLinesDay.length > 0)
      || (Array.isArray(window.AppStore.simWorkingLinesNight) && window.AppStore.simWorkingLinesNight.length > 0);
    if (!hasConfiguredLines || (window.AppStore._simLinesManualDateKey && window.AppStore._simLinesManualDateKey !== activeAutoSchedule.targetIso && !window.AppStore._simLinesFromSyncedPlan)) {
      window.AppStore.simWorkingLinesDay = [...activeAutoSchedule.dayLines];
      window.AppStore.simWorkingLinesNight = [...activeAutoSchedule.nightLines];
      window.AppStore._simLinesManualConfigured = true;
      window.AppStore._simLinesManualDateKey = activeAutoSchedule.targetIso;
    } else if (!window.AppStore._simLinesManualDateKey) {
      window.AppStore._simLinesManualDateKey = activeAutoSchedule.targetIso;
    }

    const workingLinesDaySet = new Set(window.AppStore.simWorkingLinesDay || []);
    const workingLinesNightSet = new Set(window.AppStore.simWorkingLinesNight || []);
    const allWorkingLinesSet = new Set([...workingLinesDaySet, ...workingLinesNightSet]);

    const getShiftSupportCount = (linesArr) => {
      const set = new Set(linesArr || []);
      let cnt = 0;
      if (set.has('Support 1') || set.has('Support')) cnt++;
      if (set.has('Support 2')) cnt++;
      if (set.has('Support 3')) cnt++;
      return cnt;
    };
    const daySupportCount = getShiftSupportCount(window.AppStore.simWorkingLinesDay);
    const nightSupportCount = getShiftSupportCount(window.AppStore.simWorkingLinesNight);

    // Line workload accumulator
    // Line workload accumulator with strict per-shift tracking
    const lineWorkloads = {};
    const lineDayHoursUsed = {};
    const lineNightHoursUsed = {};
    const lineDaySeqCount = {};
    const lineNightSeqCount = {};
    const linesList = allLines && allLines.length > 0 ? allLines : (capData.lines || []);
    linesList.forEach(l => {
      const lid = l.name || l.id;
      lineDayHoursUsed[lid] = 0;
      lineNightHoursUsed[lid] = 0;
      lineDaySeqCount[lid] = 0;
      lineNightSeqCount[lid] = 0;
      lineWorkloads[lid] = { 
        id: lid, 
        leader: l.leader || '', 
        dayHours: 0, 
        nightHours: 0, 
        hours: 0, 
        models: 0, 
        qty: 0,
        dayQty: 0,
        nightQty: 0
      };
    });

    // Process all items for capacity & line calculations
    let grandPlan = 0;
    let grandFact = 0;
    let grandGap = 0;
    let totalReqHours = 0;
    let shortageCount = 0;
    let totalShortageQty = 0;

    let grandDayOutput = 0;
    let grandNightOutput = 0;
    let grandTotalOutput = 0;
    let grandRemainingNegative = 0;
    let grandDayHours = 0;
    let grandNightHours = 0;
    let grandStdHours = 0;
    let grandActualHours = 0;
    let grandActualHoursDay = 0;
    let grandDayAvailHours = 0;
    let grandPlanDay = 0;
    let grandFactDay = 0;
    let grandNightShortage = 0;
    let grandActualHoursNight = 0;
    let grandNightAvailHours = 0;
    let grandPlanNight = 0;
    let grandFactNight = 0;
    let grandFinalShortage = 0;
    const plannerName = (window.AppStore.simPlannerName !== undefined && window.AppStore.simPlannerName !== null)
      ? window.AppStore.simPlannerName
      : (localStorage.getItem('AJAX_SIM_PLANNER_NAME') || 'Bùi Anh Tuấn');

    if (!window.AppStore.simLineOverridesDay) window.AppStore.simLineOverridesDay = {};
    if (!window.AppStore.simLineOverridesNight) window.AppStore.simLineOverridesNight = {};
    if (!window.AppStore.simManualLinesDay) window.AppStore.simManualLinesDay = {};
    if (!window.AppStore.simManualLinesNight) window.AppStore.simManualLinesNight = {};
    if (!window.AppStore.simManualSeqsDay) window.AppStore.simManualSeqsDay = {};
    if (!window.AppStore.simManualSeqsNight) window.AppStore.simManualSeqsNight = {};
    if (!window.AppStore.simManualPfDay) window.AppStore.simManualPfDay = {};
    if (!window.AppStore.simManualPfNight) window.AppStore.simManualPfNight = {};
    if (!window.AppStore.simManualPlanDay) window.AppStore.simManualPlanDay = {};
    if (!window.AppStore.simManualPlanNight) window.AppStore.simManualPlanNight = {};
    if (!window.AppStore.simManualFactDay) window.AppStore.simManualFactDay = {};
    if (!window.AppStore.simManualFactNight) window.AppStore.simManualFactNight = {};

    const todayPlanRef = getTodayPlanReference(simTargetDate);

    const processedRows = scheduleItems.map((it, idx) => {
      grandPlan += (it.cumPlanQty || 0);
      grandFact += (it.cumFactQty || 0);
      grandGap += (it.cumGapQty || 0);

      const capInfo = resolveModelLineCapacity(it, capData);
      const itWc = it.workcell || it.factory || (window.AppStore && window.AppStore.getItemWorkcell ? window.AppStore.getItemWorkcell(it) : 'WCB');
      const wcSuffix = (window.AppStore && window.AppStore.appVersion === 'V01') ? `___${itWc}` : '';
      const rowKey = `${it.stage}___${it.model}___${it.productName1C}${wcSuffix}`.replace(/"/g, '&quot;');
      const shortage = it.cumGapQty < 0 ? Math.abs(it.cumGapQty) : 0;

      if (it.cumGapQty < 0) {
        shortageCount++;
        totalShortageQty += shortage;
      }

      // 1. Day Shift Allocation
      const capableDayLines = capInfo.capableLines.filter(cl => workingLinesDaySet.has(cl.lineId));
      const defaultDayLine = capableDayLines[0] || capInfo.optimalLine;
      const manualDayOverride = (window.AppStore.simManualLinesDay && window.AppStore.simManualLinesDay[rowKey]);
      const selectedDayLineId = manualDayOverride ||
                                (window.AppStore.simLineOverridesDay && window.AppStore.simLineOverridesDay[rowKey]) || 
                                (window.AppStore.simLineOverrides && window.AppStore.simLineOverrides[rowKey]) || 
                                defaultDayLine.lineId;
      let chosenDayLine = capInfo.capableLines.find(l => l.lineId.toLowerCase() === (selectedDayLineId || '').toLowerCase());
      if (!chosenDayLine && selectedDayLineId && selectedDayLineId !== 'NONE') {
        chosenDayLine = { lineId: selectedDayLineId, lineName: 'Line ' + selectedDayLineId, perfPct: 100, actualCt: capInfo.norm, isAsForm: false };
      }
      if (!chosenDayLine) chosenDayLine = defaultDayLine;
      const isDayLineWorking = workingLinesDaySet.has(chosenDayLine.lineId);

      // 2. Night Shift Allocation
      const capableNightLines = capInfo.capableLines.filter(cl => workingLinesNightSet.has(cl.lineId));
      const defaultNightLine = capableNightLines[0] || (workingLinesNightSet.has(chosenDayLine.lineId) ? chosenDayLine : null);
      const manualNightOverride = (window.AppStore.simManualLinesNight && window.AppStore.simManualLinesNight[rowKey]);
      const selectedNightLineId = manualNightOverride !== undefined ? manualNightOverride : (
                                  window.AppStore.simLineOverridesNight && window.AppStore.simLineOverridesNight[rowKey] !== undefined
                                  ? window.AppStore.simLineOverridesNight[rowKey]
                                  : (defaultNightLine ? defaultNightLine.lineId : 'NONE')
                                );
      let chosenNightLine = selectedNightLineId !== 'NONE' ? capInfo.capableLines.find(l => l.lineId.toLowerCase() === (selectedNightLineId || '').toLowerCase()) : null;
      if (!chosenNightLine && selectedNightLineId && selectedNightLineId !== 'NONE') {
        chosenNightLine = { lineId: selectedNightLineId, lineName: 'Line ' + selectedNightLineId, perfPct: 100, actualCt: capInfo.norm, isAsForm: false };
      }
      if (!chosenNightLine && selectedNightLineId !== 'NONE') chosenNightLine = defaultNightLine;
      const isNightLineWorking = chosenNightLine ? workingLinesNightSet.has(chosenNightLine.lineId) : false;

      let reqHours = 0;
      let dayHours = 0;
      let dayOutput = 0;
      let nightHours = 0;
      let nightOutput = 0;
      let totalOutput = 0;
      let remainingNegative = 0;
      let cumDayLineHours = 0;
      let cumNightLineHours = 0;
      let daySeq = 0;
      let startDayLineHours = 0;
      let endDayLineHours = 0;
      let nightSeq = 0;
      let startNightLineHours = 0;
      let endNightLineHours = 0;

      if (shortage > 0) {
        const primaryCT = chosenDayLine.actualCt;
        reqHours = (shortage * primaryCT) / 3600;
        totalReqHours += reqHours;

        // 1. Day Shift capacity: Remaining quota of chosenDayLine in Day shift (Strict Max 10.83h total per line)
        if (isDayLineWorking) {
          const usedDaySoFar = lineDayHoursUsed[chosenDayLine.lineId] || 0;
          const remDayQuota = Math.max(0, 10.83 - usedDaySoFar);
          dayHours = Math.min(reqHours, remDayQuota);
          dayOutput = Math.min(shortage, Math.floor((dayHours * 3600) / primaryCT));
          startDayLineHours = usedDaySoFar;
          lineDayHoursUsed[chosenDayLine.lineId] = usedDaySoFar + dayHours;
          endDayLineHours = lineDayHoursUsed[chosenDayLine.lineId];
          cumDayLineHours = endDayLineHours;
          if (dayHours > 0) {
            lineDaySeqCount[chosenDayLine.lineId] = (lineDaySeqCount[chosenDayLine.lineId] || 0) + 1;
            daySeq = lineDaySeqCount[chosenDayLine.lineId];
          }
        }

        const remShortageAfterDay = shortage - dayOutput;

        // 2. Night Shift capacity: Remaining quota of chosenNightLine in Night shift (Strict Max 10.58h total per line)
        if (remShortageAfterDay > 0 && chosenNightLine && isNightLineWorking) {
          const usedNightSoFar = lineNightHoursUsed[chosenNightLine.lineId] || 0;
          const remNightQuota = Math.max(0, 10.58 - usedNightSoFar);
          const nightNeeded = (remShortageAfterDay * chosenNightLine.actualCt) / 3600;
          nightHours = Math.min(nightNeeded, remNightQuota);
          nightOutput = Math.min(remShortageAfterDay, Math.floor((nightHours * 3600) / chosenNightLine.actualCt));
          startNightLineHours = usedNightSoFar;
          lineNightHoursUsed[chosenNightLine.lineId] = usedNightSoFar + nightHours;
          endNightLineHours = lineNightHoursUsed[chosenNightLine.lineId];
          cumNightLineHours = endNightLineHours;
          if (nightHours > 0) {
            lineNightSeqCount[chosenNightLine.lineId] = (lineNightSeqCount[chosenNightLine.lineId] || 0) + 1;
            nightSeq = lineNightSeqCount[chosenNightLine.lineId];
          }
        }

        totalOutput = dayOutput + nightOutput;
        remainingNegative = shortage - totalOutput;

        grandDayHours += dayHours;
        grandNightHours += nightHours;
        grandDayOutput += dayOutput;
        grandNightOutput += nightOutput;
        grandTotalOutput += totalOutput;
        grandRemainingNegative += remainingNegative;

        // Accumulate workloads for each Line
        if (dayHours > 0 && lineWorkloads[chosenDayLine.lineId]) {
          lineWorkloads[chosenDayLine.lineId].dayHours += dayHours;
          lineWorkloads[chosenDayLine.lineId].hours += dayHours;
          lineWorkloads[chosenDayLine.lineId].models += 1;
          lineWorkloads[chosenDayLine.lineId].qty += dayOutput;
          lineWorkloads[chosenDayLine.lineId].dayQty += dayOutput;
        }
        if (nightHours > 0 && chosenNightLine && lineWorkloads[chosenNightLine.lineId]) {
          lineWorkloads[chosenNightLine.lineId].nightHours += nightHours;
          lineWorkloads[chosenNightLine.lineId].hours += nightHours;
          if (chosenNightLine.lineId !== chosenDayLine.lineId || dayHours === 0) {
            lineWorkloads[chosenNightLine.lineId].models += 1;
          }
          lineWorkloads[chosenNightLine.lineId].qty += nightOutput;
          lineWorkloads[chosenNightLine.lineId].nightQty += nightOutput;
        }
      }

      const norm = capInfo.norm || (typeof it.norm === 'number' && it.norm > 0 ? it.norm : 15);
      const stdHours = shortage > 0 ? (shortage * norm) / 3600 : 0;
      grandStdHours += stdHours;

      // Thông tin Chuyền và Thứ tự cho bảng 25 cột
      const manualDayLine = (window.AppStore.simManualLinesDay && window.AppStore.simManualLinesDay[rowKey]) ||
                            (window.AppStore.simLineOverridesDay && window.AppStore.simLineOverridesDay[rowKey]) ||
                            (window.AppStore.simLineOverrides && window.AppStore.simLineOverrides[rowKey]);
      let assignedDayLineId = '';
      if (manualDayLine && manualDayLine !== 'NONE') {
        assignedDayLineId = manualDayLine;
      }
      const seqDay = (window.AppStore.simManualSeqsDay && window.AppStore.simManualSeqsDay[rowKey]) || '';
      const mSeqDay = (seqDay || '').match(/\d+/);
      const seqDayNum = mSeqDay ? parseInt(mSeqDay[0], 10) : Infinity;

      let perfPctDay = null;
      let actualCtDay = norm;
      const manualPfDay = window.AppStore.simManualPfDay && window.AppStore.simManualPfDay[rowKey];
      if (manualPfDay !== undefined && !isNaN(manualPfDay) && manualPfDay > 0) {
        perfPctDay = manualPfDay;
        actualCtDay = norm / (perfPctDay / 100);
      } else if (assignedDayLineId) {
        const clDay = capInfo.capableLines.find(c => c.lineId.toLowerCase() === assignedDayLineId.toLowerCase());
        if (clDay) {
          perfPctDay = clDay.perfPct;
          actualCtDay = clDay.actualCt || (norm / (clDay.perfPct / 100));
        } else {
          perfPctDay = 100;
          actualCtDay = norm;
        }
      }
      const actualHoursDay = (shortage > 0 && (assignedDayLineId || manualPfDay !== undefined))
        ? (shortage * actualCtDay) / 3600
        : null;

      const manualPlanDay = window.AppStore.simManualPlanDay && window.AppStore.simManualPlanDay[rowKey];

      // Ca Đêm
      const manualNightLine = (window.AppStore.simManualLinesNight && window.AppStore.simManualLinesNight[rowKey]) ||
                              (window.AppStore.simLineOverridesNight && window.AppStore.simLineOverridesNight[rowKey]);
      let assignedNightLineId = '';
      if (manualNightLine && manualNightLine !== 'NONE') {
        assignedNightLineId = manualNightLine;
      }
      const seqNight = (window.AppStore.simManualSeqsNight && window.AppStore.simManualSeqsNight[rowKey]) || '';
      const mSeqNight = (seqNight || '').match(/\d+/);
      const seqNightNum = mSeqNight ? parseInt(mSeqNight[0], 10) : Infinity;

      let perfPctNight = null;
      let actualCtNight = norm;
      const manualPfNight = window.AppStore.simManualPfNight && window.AppStore.simManualPfNight[rowKey];
      if (manualPfNight !== undefined && !isNaN(manualPfNight) && manualPfNight > 0) {
        perfPctNight = manualPfNight;
        actualCtNight = norm / (perfPctNight / 100);
      } else if (assignedNightLineId) {
        const clNight = capInfo.capableLines.find(c => c.lineId.toLowerCase() === assignedNightLineId.toLowerCase());
        if (clNight) {
          perfPctNight = clNight.perfPct;
          actualCtNight = clNight.actualCt || (norm / (clNight.perfPct / 100));
        } else {
          perfPctNight = 100;
          actualCtNight = norm;
        }
      }

      const manualPlanNight = window.AppStore.simManualPlanNight && window.AppStore.simManualPlanNight[rowKey];

      // Fact Ca Ngày & Ca Đêm (Cố định lấy từ Sheet Data Mass theo ĐÚNG ngày kế hoạch hiện tại: simToDate cho Lũy kế, simTargetDate cho 1 ngày)
      let factDayFromData = null;
      let factNightFromData = null;
      const toIsoFn = (d) => (window.AppStore && window.AppStore.toISODate) ? window.AppStore.toISODate(d) : d;
      const targetDateIso = toIsoFn(simTargetDate);
      const toDateIso = toIsoFn(simToDate);
      const todayIso = (todayPlanRef && todayPlanRef.todayIso) || toDateIso || targetDateIso;
      const primaryFactDateIso = (simScope === 'SINGLE')
        ? (targetDateIso || toDateIso || todayIso)
        : (toDateIso || todayIso || targetDateIso);

      if (Array.isArray(it.daily) && it.daily.length > 0) {
        const findDailyByIso = (iso) => iso ? it.daily.find(d => toIsoFn(d.date) === iso) : null;
        const matchEntry = findDailyByIso(primaryFactDateIso)
          || findDailyByIso(todayIso)
          || findDailyByIso(targetDateIso)
          || (simScope === 'SINGLE' ? it.daily[0] : it.daily[it.daily.length - 1]);

        if (matchEntry) {
          if (matchEntry.factDay !== undefined && matchEntry.factDay !== null) factDayFromData = Number(matchEntry.factDay);
          if (matchEntry.factNight !== undefined && matchEntry.factNight !== null) factNightFromData = Number(matchEntry.factNight);
        }
      }

      if (factDayFromData === null && it.factDay && typeof it.factDay === 'object') {
        const keys = Object.keys(it.factDay);
        const dKey = keys.find(k => toIsoFn(k) === primaryFactDateIso)
          || keys.find(k => toIsoFn(k) === todayIso)
          || keys.find(k => toIsoFn(k) === targetDateIso);
        if (dKey && it.factDay[dKey] !== undefined) factDayFromData = Number(it.factDay[dKey]);
      }
      if (factNightFromData === null && it.factNight && typeof it.factNight === 'object') {
        const keys = Object.keys(it.factNight);
        const dKey = keys.find(k => toIsoFn(k) === primaryFactDateIso)
          || keys.find(k => toIsoFn(k) === todayIso)
          || keys.find(k => toIsoFn(k) === targetDateIso);
        if (dKey && it.factNight[dKey] !== undefined) factNightFromData = Number(it.factNight[dKey]);
      }

      // Fact cố định lấy theo Sheet Data Mass
      const factDay = (factDayFromData !== null && !isNaN(factDayFromData)) ? factDayFromData : null;
      const factNight = (factNightFromData !== null && !isNaN(factNightFromData)) ? factNightFromData : null;
      const manualFactDay = null;
      const manualFactNight = null;

      const planMeta = resolvePlanDateAndShiftMeta(it, it.cumGapQty || 0, todayPlanRef, shiftFilter);
      const cumNegOriginMeta = planMeta.isCumNegative
        ? resolveAccumulatedNegativeOrigin(it, shiftFilter)
        : { originDate: '', originShift: '', label: '--', tooltip: '' };

      return {
        it,
        idx,
        capInfo,
        rowKey,
        shortage,
        planMeta,
        datePlanLabel: planMeta.datePlanLabel,
        shiftPlanLabel: planMeta.shiftPlanLabel,
        cumNegOriginMeta,
        cumNegOriginLabel: cumNegOriginMeta.label,
        norm,
        stdHours,
        assignedDayLineId,
        seqDay,
        seqDayNum,
        perfPctDay,
        actualCtDay,
        actualHoursDay,
        manualPlanDay,
        dayAvailHours: null,
        planDay: 0,
        factDay,
        manualFactDay,
        nightShortage: 0,
        assignedNightLineId,
        seqNight,
        seqNightNum,
        perfPctNight,
        actualCtNight,
        actualHoursNight: null,
        manualPlanNight,
        nightAvailHours: null,
        planNight: 0,
        factNight,
        manualFactNight,
        finalShortage: 0,
        workcell: itWc,
        shiftTextDay: (shortage > 0 || assignedDayLineId) ? 'Ca Ngày' : '',
        shiftTextNight: (shortage > 0 || assignedNightLineId) ? 'Ca Đêm' : '',
        // Legacy compatibility properties for other modules
        assignedLineId: assignedDayLineId,
        perfPct: perfPctDay,
        actualCt: actualCtDay,
        actualHours: actualHoursDay,
        shiftCode: 'DAY',
        shiftText: (shortage > 0 || assignedDayLineId) ? 'Ca Ngày' : '',
        chosenDayLine,
        isDayLineWorking,
        chosenNightLine,
        isNightLineWorking,
        reqHours,
        dayHours,
        dayOutput,
        cumDayLineHours,
        daySeq,
        startDayLineHours,
        endDayLineHours,
        nightHours,
        nightOutput,
        cumNightLineHours,
        nightSeq,
        startNightLineHours,
        endNightLineHours,
        totalOutput,
        remainingNegative
      };
    });

    // -----------------------------------------------------------------------------------------
    // QUY ĐỊNH THỜI GIAN LÀM VIỆC:
    // Line ca ngày: Tối đa 10.83h làm việc.
    // Line ca đêm: Tối đa 10.58h làm việc.
    // Khi xếp Line sản xuất -> Nếu quá thời gian tối đa -> Tự động cho thời gian về với số còn lại của Chuyền.
    // -----------------------------------------------------------------------------------------

    // 1. Phân bổ năng lực Ca Ngày theo từng Chuyền (Tối đa 10.83h)
    const lineDayGroups = {};
    processedRows.forEach(r => {
      if (r.assignedDayLineId) {
        const groupKey = (window.AppStore && window.AppStore.appVersion === 'V01') ? `${r.assignedDayLineId}___${r.workcell || 'WCB'}` : r.assignedDayLineId;
        if (!lineDayGroups[groupKey]) lineDayGroups[groupKey] = [];
        lineDayGroups[groupKey].push(r);
      }
    });

    Object.keys(lineDayGroups).forEach(lid => {
      const items = lineDayGroups[lid];
      // Sắp xếp thứ tự ưu tiên trên Chuyền: Thứ Tự SX (1, 2, 3...) nếu có -> theo thứ tự dòng idx
      items.sort((a, b) => {
        if (a.seqDayNum !== b.seqDayNum) return a.seqDayNum - b.seqDayNum;
        return a.idx - b.idx;
      });

      let remDayQuota = 10.83;
      items.forEach(r => {
        if (r.manualPlanDay !== undefined && !isNaN(r.manualPlanDay) && r.manualPlanDay >= 0) {
          r.planDay = r.manualPlanDay;
          r.dayAvailHours = (r.planDay * r.actualCtDay) / 3600;
          remDayQuota = Math.max(0, Math.round((remDayQuota - r.dayAvailHours) * 1000) / 1000);
        } else if (r.shortage > 0) {
          if (r.actualHoursDay > remDayQuota) {
            // Quá thời gian tối đa -> Tự động cho thời gian về với số còn lại của Chuyền
            r.dayAvailHours = remDayQuota;
            r.planDay = Math.min(r.shortage, Math.floor((r.dayAvailHours * 3600) / r.actualCtDay));
            remDayQuota = 0;
          } else {
            r.dayAvailHours = r.actualHoursDay;
            r.planDay = r.shortage;
            remDayQuota = Math.max(0, Math.round((remDayQuota - r.dayAvailHours) * 1000) / 1000);
          }
        } else {
          r.dayAvailHours = 0;
          r.planDay = 0;
        }
      });
    });

    // Các dòng không gán Chuyền Ca Ngày & Tính Kế hoạch còn thiếu Ca Đêm
    processedRows.forEach(r => {
      if (!r.assignedDayLineId) {
        if (r.manualPlanDay !== undefined && !isNaN(r.manualPlanDay) && r.manualPlanDay >= 0) {
          r.planDay = r.manualPlanDay;
          r.dayAvailHours = (r.planDay * r.actualCtDay) / 3600;
        } else {
          r.planDay = 0;
          r.dayAvailHours = null;
        }
      }
      // Cột Kế hoạch Còn Thiếu Ca Đêm mặc định bằng cột Chênh Lệch - Plan Ca ngày
      r.nightShortage = Math.max(0, r.shortage - r.planDay);
      if (r.nightShortage > 0) {
        r.actualHoursNight = (r.nightShortage * r.actualCtNight) / 3600;
      }
    });

    // 2. Phân bổ năng lực Ca Đêm theo từng Chuyền (Tối đa 10.58h)
    const lineNightGroups = {};
    processedRows.forEach(r => {
      if (r.assignedNightLineId) {
        const groupKey = (window.AppStore && window.AppStore.appVersion === 'V01') ? `${r.assignedNightLineId}___${r.workcell || 'WCB'}` : r.assignedNightLineId;
        if (!lineNightGroups[groupKey]) lineNightGroups[groupKey] = [];
        lineNightGroups[groupKey].push(r);
      }
    });

    Object.keys(lineNightGroups).forEach(lid => {
      const items = lineNightGroups[lid];
      // Sắp xếp thứ tự ưu tiên trên Chuyền ca đêm: Thứ Tự SX (1, 2, 3...) nếu có -> theo thứ tự dòng idx
      items.sort((a, b) => {
        if (a.seqNightNum !== b.seqNightNum) return a.seqNightNum - b.seqNightNum;
        return a.idx - b.idx;
      });

      let remNightQuota = 10.58;
      items.forEach(r => {
        if (r.manualPlanNight !== undefined && !isNaN(r.manualPlanNight) && r.manualPlanNight >= 0) {
          r.planNight = r.manualPlanNight;
          r.nightAvailHours = (r.planNight * r.actualCtNight) / 3600;
          remNightQuota = Math.max(0, Math.round((remNightQuota - r.nightAvailHours) * 1000) / 1000);
        } else if (r.nightShortage > 0) {
          if (r.actualHoursNight > remNightQuota) {
            // Quá thời gian tối đa -> Tự động cho thời gian về với số còn lại của Chuyền
            r.nightAvailHours = remNightQuota;
            r.planNight = Math.min(r.nightShortage, Math.floor((r.nightAvailHours * 3600) / r.actualCtNight));
            remNightQuota = 0;
          } else {
            r.nightAvailHours = r.actualHoursNight;
            r.planNight = r.nightShortage;
            remNightQuota = Math.max(0, Math.round((remNightQuota - r.nightAvailHours) * 1000) / 1000);
          }
        } else {
          r.nightAvailHours = 0;
          r.planNight = 0;
        }
      });
    });

    // Các dòng không gán Chuyền Ca Đêm & Tính Kế hoạch còn thiếu Tổng & Cộng dồn Grand Totals
    processedRows.forEach(r => {
      if (!r.assignedNightLineId) {
        if (r.manualPlanNight !== undefined && !isNaN(r.manualPlanNight) && r.manualPlanNight >= 0) {
          r.planNight = r.manualPlanNight;
          r.nightAvailHours = (r.planNight * r.actualCtNight) / 3600;
        } else {
          r.planNight = 0;
          r.nightAvailHours = null;
        }
      }
      // Cột Kế hoạch Còn Thiếu Tổng mặc định bằng Kế hoạch Còn thiếu ca đêm - Plan ca đêm
      r.finalShortage = Math.max(0, r.nightShortage - r.planNight);
      r.shiftTextDay = (r.shortage > 0 || r.assignedDayLineId) ? 'Ca Ngày' : '';
      r.shiftTextNight = (r.shortage > 0 || r.assignedNightLineId) ? 'Ca Đêm' : '';
      r.shiftCode = r.nightShortage > 0 ? 'BOTH' : 'DAY';
      r.shiftText = r.shiftTextDay;

      // Cộng dồn Grand Totals cho hàng 0 cố định
      if (r.actualHoursDay) {
        grandActualHoursDay += r.actualHoursDay;
        grandActualHours += r.actualHoursDay;
      }
      if (r.dayAvailHours) grandDayAvailHours += r.dayAvailHours;
      if (r.planDay) grandPlanDay += r.planDay;
      if (r.factDay !== null && !isNaN(r.factDay) && r.factDay > 0) grandFactDay += r.factDay;
      if (r.nightShortage) grandNightShortage += r.nightShortage;
      if (r.actualHoursNight) grandActualHoursNight += r.actualHoursNight;
      if (r.nightAvailHours) grandNightAvailHours += r.nightAvailHours;
      if (r.planNight) grandPlanNight += r.planNight;
      if (r.factNight !== null && !isNaN(r.factNight) && r.factNight > 0) grandFactNight += r.factNight;
      if (r.finalShortage) grandFinalShortage += r.finalShortage;
    });

    // -----------------------------------------------------------------------------------------
    // BƯỚC BỔ SUNG: XỬ LÝ DÒNG PHỤ "➕ THÊM CHUYỀN" (SUB-ROW MULTI-LINE)
    // Cho phép chạy song song nhiều Line (>2 Line) để bù hết lượng thiếu hụt lớn của Model
    // -----------------------------------------------------------------------------------------
    // 1. Tính toán hạn ngạch giờ còn lại của từng Line sau lượt Main Rows
    const remDayQuotaByLine = {};
    activeAssemblyLines.forEach(lid => {
      let usedDay = 0;
      processedRows.forEach(r => {
        if (r.assignedDayLineId === lid) {
          usedDay += (r.dayAvailHours || 0);
        }
      });
      remDayQuotaByLine[lid] = Math.max(0, Math.round((10.83 - usedDay) * 1000) / 1000);
    });

    const remNightQuotaByLine = {};
    activeAssemblyLines.forEach(lid => {
      let usedNight = 0;
      processedRows.forEach(r => {
        if (r.assignedNightLineId === lid) {
          usedNight += (r.nightAvailHours || 0);
        }
      });
      remNightQuotaByLine[lid] = Math.max(0, Math.round((10.58 - usedNight) * 1000) / 1000);
    });

    // 2. Tạo và phân bổ năng lực cho Sub-Rows
    processedRows.forEach(r => {
      r.subRows = [];
      const subCount = (window.AppStore.simSubLines && window.AppStore.simSubLines[r.rowKey]) || 0;
      if (subCount <= 0) return;

      let prevShortage = r.finalShortage;
      for (let sIdx = 1; sIdx <= subCount; sIdx++) {
        const subRowKey = `${r.rowKey}___sub_${sIdx}`;
        const manualDayLine = (window.AppStore.simManualLinesDay && window.AppStore.simManualLinesDay[subRowKey]) ||
                              (window.AppStore.simLineOverridesDay && window.AppStore.simLineOverridesDay[subRowKey]) ||
                              (window.AppStore.simLineOverrides && window.AppStore.simLineOverrides[subRowKey]);
        let assignedDayLineId = '';
        if (manualDayLine && manualDayLine !== 'NONE') {
          assignedDayLineId = manualDayLine;
        }
        const seqDay = (window.AppStore.simManualSeqsDay && window.AppStore.simManualSeqsDay[subRowKey]) || '';
        const mSeqDay = (seqDay || '').match(/\d+/);
        const seqDayNum = mSeqDay ? parseInt(mSeqDay[0], 10) : Infinity;

        let perfPctDay = null;
        let actualCtDay = r.norm;
        const manualPfDay = window.AppStore.simManualPfDay && window.AppStore.simManualPfDay[subRowKey];
        if (manualPfDay !== undefined && !isNaN(manualPfDay) && manualPfDay > 0) {
          perfPctDay = manualPfDay;
          actualCtDay = r.norm / (perfPctDay / 100);
        } else if (assignedDayLineId) {
          const clDay = r.capInfo.capableLines.find(c => c.lineId.toLowerCase() === assignedDayLineId.toLowerCase());
          if (clDay) {
            perfPctDay = clDay.perfPct;
            actualCtDay = clDay.actualCt || (r.norm / (clDay.perfPct / 100));
          } else {
            perfPctDay = 100;
            actualCtDay = r.norm;
          }
        }

        const subShortage = prevShortage;
        const actualHoursDay = (subShortage > 0 && (assignedDayLineId || manualPfDay !== undefined))
          ? (subShortage * actualCtDay) / 3600
          : null;

        const manualPlanDay = window.AppStore.simManualPlanDay && window.AppStore.simManualPlanDay[subRowKey];
        let dayAvailHours = null;
        let planDay = 0;

        if (assignedDayLineId) {
          const remDay = remDayQuotaByLine[assignedDayLineId] !== undefined ? remDayQuotaByLine[assignedDayLineId] : 10.83;
          if (manualPlanDay !== undefined && !isNaN(manualPlanDay) && manualPlanDay >= 0) {
            planDay = manualPlanDay;
            dayAvailHours = (planDay * actualCtDay) / 3600;
            remDayQuotaByLine[assignedDayLineId] = Math.max(0, Math.round((remDay - dayAvailHours) * 1000) / 1000);
          } else if (subShortage > 0) {
            if (actualHoursDay > remDay) {
              dayAvailHours = remDay;
              planDay = Math.min(subShortage, Math.floor((dayAvailHours * 3600) / actualCtDay));
              remDayQuotaByLine[assignedDayLineId] = 0;
            } else {
              dayAvailHours = actualHoursDay;
              planDay = subShortage;
              remDayQuotaByLine[assignedDayLineId] = Math.max(0, Math.round((remDay - dayAvailHours) * 1000) / 1000);
            }
          } else {
            dayAvailHours = 0;
            planDay = 0;
          }
        } else {
          if (manualPlanDay !== undefined && !isNaN(manualPlanDay) && manualPlanDay >= 0) {
            planDay = manualPlanDay;
            dayAvailHours = (planDay * actualCtDay) / 3600;
          } else {
            planDay = 0;
            dayAvailHours = null;
          }
        }

        // Ca Đêm của Sub-Row
        const subNightShortage = Math.max(0, subShortage - planDay);

        const manualNightLine = (window.AppStore.simManualLinesNight && window.AppStore.simManualLinesNight[subRowKey]) ||
                                (window.AppStore.simLineOverridesNight && window.AppStore.simLineOverridesNight[subRowKey]);
        let assignedNightLineId = '';
        if (manualNightLine && manualNightLine !== 'NONE') {
          assignedNightLineId = manualNightLine;
        }
        const seqNight = (window.AppStore.simManualSeqsNight && window.AppStore.simManualSeqsNight[subRowKey]) || '';
        const mSeqNight = (seqNight || '').match(/\d+/);
        const seqNightNum = mSeqNight ? parseInt(mSeqNight[0], 10) : Infinity;

        let perfPctNight = null;
        let actualCtNight = r.norm;
        const manualPfNight = window.AppStore.simManualPfNight && window.AppStore.simManualPfNight[subRowKey];
        if (manualPfNight !== undefined && !isNaN(manualPfNight) && manualPfNight > 0) {
          perfPctNight = manualPfNight;
          actualCtNight = r.norm / (perfPctNight / 100);
        } else if (assignedNightLineId) {
          const clNight = r.capInfo.capableLines.find(c => c.lineId.toLowerCase() === assignedNightLineId.toLowerCase());
          if (clNight) {
            perfPctNight = clNight.perfPct;
            actualCtNight = clNight.actualCt || (r.norm / (clNight.perfPct / 100));
          } else {
            perfPctNight = 100;
            actualCtNight = r.norm;
          }
        }

        const actualHoursNight = (subNightShortage > 0 && (assignedNightLineId || manualPfNight !== undefined))
          ? (subNightShortage * actualCtNight) / 3600
          : null;

        const manualPlanNight = window.AppStore.simManualPlanNight && window.AppStore.simManualPlanNight[subRowKey];
        let nightAvailHours = null;
        let planNight = 0;

        if (assignedNightLineId) {
          const remNight = remNightQuotaByLine[assignedNightLineId] !== undefined ? remNightQuotaByLine[assignedNightLineId] : 10.58;
          if (manualPlanNight !== undefined && !isNaN(manualPlanNight) && manualPlanNight >= 0) {
            planNight = manualPlanNight;
            nightAvailHours = (planNight * actualCtNight) / 3600;
            remNightQuotaByLine[assignedNightLineId] = Math.max(0, Math.round((remNight - nightAvailHours) * 1000) / 1000);
          } else if (subNightShortage > 0) {
            if (actualHoursNight > remNight) {
              nightAvailHours = remNight;
              planNight = Math.min(subNightShortage, Math.floor((nightAvailHours * 3600) / actualCtNight));
              remNightQuotaByLine[assignedNightLineId] = 0;
            } else {
              nightAvailHours = actualHoursNight;
              planNight = subNightShortage;
              remNightQuotaByLine[assignedNightLineId] = Math.max(0, Math.round((remNight - nightAvailHours) * 1000) / 1000);
            }
          } else {
            nightAvailHours = 0;
            planNight = 0;
          }
        } else {
          if (manualPlanNight !== undefined && !isNaN(manualPlanNight) && manualPlanNight >= 0) {
            planNight = manualPlanNight;
            nightAvailHours = (planNight * actualCtNight) / 3600;
          } else {
            planNight = 0;
            nightAvailHours = null;
          }
        }

        const subFinalShortage = Math.max(0, subNightShortage - planNight);
        prevShortage = subFinalShortage;

        // Sub-Row là nhánh phụ chia tải chạy song song, Fact từ Sheet Data Mass được ghi nhận cho dòng Model chính
        const factDay = null;
        const factNight = null;
        const manualFactDay = null;
        const manualFactNight = null;

        const subRowObj = {
          it: r.it,
          idx: r.idx,
          subIdx: sIdx,
          isSubRow: true,
          parentRowKey: r.rowKey,
          rowKey: subRowKey,
          capInfo: r.capInfo,
          shortage: subShortage,
          planMeta: r.planMeta,
          datePlanLabel: r.datePlanLabel,
          shiftPlanLabel: r.shiftPlanLabel,
          cumNegOriginMeta: r.cumNegOriginMeta,
          cumNegOriginLabel: r.cumNegOriginLabel,
          norm: r.norm,
          stdHours: subShortage > 0 ? (subShortage * r.norm) / 3600 : 0,
          assignedDayLineId,
          seqDay,
          seqDayNum,
          perfPctDay,
          actualCtDay,
          actualHoursDay,
          manualPlanDay,
          dayAvailHours,
          planDay,
          factDay,
          manualFactDay,
          nightShortage: subNightShortage,
          assignedNightLineId,
          seqNight,
          seqNightNum,
          perfPctNight,
          actualCtNight,
          actualHoursNight,
          manualPlanNight,
          nightAvailHours,
          planNight,
          factNight,
          manualFactNight,
          finalShortage: subFinalShortage,
          workcell: r.workcell,
          shiftTextDay: (subShortage > 0 || assignedDayLineId) ? 'Ca Ngày' : '',
          shiftTextNight: (subShortage > 0 || assignedNightLineId) ? 'Ca Đêm' : '',
          assignedLineId: assignedDayLineId,
          perfPct: perfPctDay,
          actualCt: actualCtDay,
          actualHours: actualHoursDay,
          shiftCode: subNightShortage > 0 ? 'BOTH' : 'DAY',
          shiftText: (subShortage > 0 || assignedDayLineId) ? 'Ca Ngày' : ''
        };

        r.subRows.push(subRowObj);

        // Cộng dồn Grand Totals từ Sub-Row
        if (actualHoursDay) {
          grandActualHoursDay += actualHoursDay;
          grandActualHours += actualHoursDay;
        }
        if (dayAvailHours) grandDayAvailHours += dayAvailHours;
        if (planDay) grandPlanDay += planDay;
        if (factDay !== null && !isNaN(factDay) && factDay > 0) grandFactDay += factDay;

        if (actualHoursNight) grandActualHoursNight += actualHoursNight;
        if (nightAvailHours) grandNightAvailHours += nightAvailHours;
        if (planNight) grandPlanNight += planNight;
        if (factNight !== null && !isNaN(factNight) && factNight > 0) grandFactNight += factNight;

        // Cộng workload cho Chuyền gán Sub-Row
        if (dayAvailHours > 0 && assignedDayLineId && lineWorkloads[assignedDayLineId]) {
          lineWorkloads[assignedDayLineId].dayHours += dayAvailHours;
          lineWorkloads[assignedDayLineId].hours += dayAvailHours;
          lineWorkloads[assignedDayLineId].qty += planDay;
          lineWorkloads[assignedDayLineId].dayQty += planDay;
        }
        if (nightAvailHours > 0 && assignedNightLineId && lineWorkloads[assignedNightLineId]) {
          lineWorkloads[assignedNightLineId].nightHours += nightAvailHours;
          lineWorkloads[assignedNightLineId].hours += nightAvailHours;
          lineWorkloads[assignedNightLineId].qty += planNight;
          lineWorkloads[assignedNightLineId].nightQty += planNight;
        }
      }
    });

    // 3. Tính lại Grand Final Shortage chính xác: Lấy mắt xích cuối cùng của mỗi model
    grandFinalShortage = 0;
    processedRows.forEach(r => {
      if (r.subRows && r.subRows.length > 0) {
        grandFinalShortage += r.subRows[r.subRows.length - 1].finalShortage;
      } else {
        grandFinalShortage += (r.finalShortage || 0);
      }
    });

    // Sắp xếp hiển thị gom các model cùng Group Model liền nhau (giữ nguyên ưu tiên Âm luỹ kế & bảo toàn 100% số liệu đã tính)
    processedRows.sort(compareAssemblyDisplayByGroupModel);

    // Xây dựng danh sách dòng đầy đủ (gồm Main row và các Sub-row liền sau)
    const allProcessedDisplayRows = [];
    processedRows.forEach((r, newIdx) => {
      r.idx = newIdx;
      r.sttDisplay = `${newIdx + 1}`;
      r.isSubRow = false;
      allProcessedDisplayRows.push(r);
      if (r.subRows && r.subRows.length > 0) {
        r.subRows.forEach((sub, sIdx) => {
          sub.sttDisplay = `${newIdx + 1}.${sIdx + 1}`;
          sub.isSubRow = true;
          sub.subIdx = sIdx + 1;
          sub.parentRowKey = r.rowKey;
          allProcessedDisplayRows.push(sub);
        });
      }
    });

    // Cache processed rows for Google Sheets export and Sequence modal
    window.AppStore.lastProcessedSimRows = allProcessedDisplayRows;

    // Evaluate Âm luỹ kế priority gatekeeper across current Assembly scope (even if filtered)
    const isUnfilteredAsmStage = groupFilter === 'ALL' && !searchVal && (planStatusFilter === 'GAP_NEGATIVE' || planStatusFilter === 'ALL');
    let extraFullAsmCumNegItems = null;
    if (!isUnfilteredAsmStage && window.AppStore.getDetailedSchedule) {
      const fullSched = window.AppStore.getDetailedSchedule({
        fromDate: queryFromDate,
        toDate: queryToDate,
        shiftFilter: 'ALL',
        stageFilter: stageFilter === 'ALL' ? 'ALL' : stageFilter,
        modelFilter: 'ALL',
        planStatusFilter: 'GAP_NEGATIVE',
        search1C: '',
        selectedDates: window.AppStore.getActiveSelectedDates ? window.AppStore.getActiveSelectedDates(queryFromDate, queryToDate) : null
      });
      const fullUnique = new Map();
      (fullSched.items || []).forEach(it => {
        const uKey = `${(it.stage || '').trim().toUpperCase()}___${(it.productName1C || it.model || '').trim().toLowerCase()}`;
        if (!fullUnique.has(uKey)) fullUnique.set(uKey, it);
      });
      extraFullAsmCumNegItems = [];
      fullUnique.forEach(it => {
        const gap = Number(it.cumGapQty || 0);
        const mName = it.productName1C || it.model || '';
        const pm = resolvePlanDateAndShiftMeta(it, gap, todayPlanRef, 'ALL');
        if (pm.isCumNegative && gap < 0) {
          extraFullAsmCumNegItems.push({
            rowKey: `${it.stage}___${it.model}___${it.productName1C}`.replace(/"/g, '&quot;'),
            modelName: mName,
            group: it.model || '',
            gapQty: gap
          });
        }
      });
    }
    const asmGate = evaluateCumNegativeGate(
      'ASSEMBLY',
      processedRows.map(r => ({
        rowKey: r.rowKey,
        modelName: (r.it && (r.it.productName1C || r.it.model)) || '',
        group: (r.it && r.it.model) || '',
        gapQty: Number((r.it && r.it.cumGapQty) || 0),
        isCumNeg: !!(r.planMeta && r.planMeta.isCumNegative && r.it && r.it.cumGapQty < 0),
        plannedOutput: (r.planDay || 0) + (r.planNight || 0),
        hasNote: hasSimRowPlanningNote(r.rowKey, r.it && r.it.productName1C, r.it && r.it.model)
      })),
      `${stageFilter}_${queryFromDate}_${queryToDate}_${simScope}`,
      isUnfilteredAsmStage,
      extraFullAsmCumNegItems
    );

    // Mini summary table per line for Day and Night shifts (matching Image 2)
    const dayLineHoursMap = {};
    activeAssemblyLines.forEach(lid => { dayLineHoursMap[lid] = 0; });
    const nightLineHoursMap = {};
    activeAssemblyLines.forEach(lid => { nightLineHoursMap[lid] = 0; });

    allProcessedDisplayRows.forEach(r => {
      if (r.assignedDayLineId && dayLineHoursMap[r.assignedDayLineId] !== undefined) {
        dayLineHoursMap[r.assignedDayLineId] = Math.round((dayLineHoursMap[r.assignedDayLineId] + (r.dayAvailHours || 0)) * 100) / 100;
      }
      if (r.assignedNightLineId && nightLineHoursMap[r.assignedNightLineId] !== undefined) {
        nightLineHoursMap[r.assignedNightLineId] = Math.round((nightLineHoursMap[r.assignedNightLineId] + (r.nightAvailHours || 0)) * 100) / 100;
      }
    });

    const activeDayLines = activeAssemblyLines.filter(lid => workingLinesDaySet.has(lid));
    const activeNightLines = activeAssemblyLines.filter(lid => workingLinesNightSet.has(lid));

    // Render Bảng Tổng Hợp Kế Hoạch (Chênh Lệch / Plan Ca Ngày / Plan Ca Đêm / KH còn Thiếu Tổng) - Theo yêu cầu ảnh 2
    const totalShortageQtyAbs = Math.abs(grandGap) || 1;
    const dayCoverPct = grandPlanDay > 0 ? ((grandPlanDay / totalShortageQtyAbs) * 100).toFixed(1) : '0.0';
    const nightCoverPct = grandPlanNight > 0 ? ((grandPlanNight / totalShortageQtyAbs) * 100).toFixed(1) : '0.0';
    const remainShortagePct = grandFinalShortage > 0 ? ((grandFinalShortage / totalShortageQtyAbs) * 100).toFixed(1) : '0.0';

    const miniSummaryPlanTotalsHtml = `
      <div class="sim-mini-kpi-card sim-mini-plan-summary">
        <table class="sim-mini-kpi-table">
          <thead>
            <tr>
              <th class="mini-kpi-th-title" style="color: #38bdf8; font-weight: 800; padding: 0.2rem 0.5rem;" title="Bảng tổng hợp tiến độ bù thiếu và phân bổ kế hoạch">
                📊 Tổng Hợp KH
              </th>
              <th class="mini-kpi-th-line" style="color: #f87171; min-width: 80px; text-align: center;" title="Tổng sản lượng chênh lệch cần bù">Chênh Lệch</th>
              <th class="mini-kpi-th-line" style="color: #38bdf8; min-width: 82px; text-align: center;" title="Tổng sản lượng phân bổ Ca Ngày">Plan Ca Ngày</th>
              <th class="mini-kpi-th-line" style="color: #c084fc; min-width: 82px; text-align: center;" title="Tổng sản lượng phân bổ Ca Đêm">Plan Ca Đêm</th>
              <th class="mini-kpi-th-line" style="color: #f87171; min-width: 95px; text-align: center;" title="Tổng số lượng còn thiếu sau 2 ca">KH còn Thiếu Tổng</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td class="mini-kpi-label">Sản Lượng (pcs)</td>
              <td class="mini-kpi-val font-mono" style="color: #f87171; font-weight: 800;">
                ${grandGap !== 0 ? (grandGap > 0 ? '+' : '') + grandGap.toLocaleString('vi-VN') : '0'}
              </td>
              <td class="mini-kpi-val font-mono" style="color: #38bdf8; font-weight: 800;">
                ${grandPlanDay > 0 ? '+' + grandPlanDay.toLocaleString('vi-VN') : '0'}
              </td>
              <td class="mini-kpi-val font-mono" style="color: #c084fc; font-weight: 800;">
                ${grandPlanNight > 0 ? '+' + grandPlanNight.toLocaleString('vi-VN') : '0'}
              </td>
              <td class="mini-kpi-val font-mono" style="color: #f87171; font-weight: 800;">
                ${grandFinalShortage > 0 ? '-' + grandFinalShortage.toLocaleString('vi-VN') : '0'}
              </td>
            </tr>
            <tr>
              <td class="mini-kpi-label">Tổng TG Máy (h)</td>
              <td class="mini-kpi-val font-mono" style="color: #fbbf24; font-weight: 700;">
                ${grandStdHours > 0 ? grandStdHours.toFixed(1) + 'h' : '0.0h'}
              </td>
              <td class="mini-kpi-val font-mono" style="color: #38bdf8; font-weight: 700;">
                ${grandActualHoursDay > 0 ? grandActualHoursDay.toFixed(1) + 'h' : '0.0h'}
              </td>
              <td class="mini-kpi-val font-mono" style="color: #c084fc; font-weight: 700;">
                ${grandActualHoursNight > 0 ? grandActualHoursNight.toFixed(1) + 'h' : '0.0h'}
              </td>
              <td class="mini-kpi-val font-mono" style="color: #94a3b8;">
                ${(grandPlanDay + grandPlanNight) > 0 ? (((grandPlanDay + grandPlanNight) / totalShortageQtyAbs) * 100).toFixed(1) + '%' : '0%'}
              </td>
            </tr>
            <tr>
              <td class="mini-kpi-label">Hiệu Quả Bù</td>
              <td class="mini-kpi-val font-mono" style="color: #94a3b8;">100%</td>
              <td class="mini-kpi-val font-mono" style="color: #38bdf8; font-weight: 800;">
                ${dayCoverPct}%
              </td>
              <td class="mini-kpi-val font-mono" style="color: #c084fc; font-weight: 800;">
                ${nightCoverPct}%
              </td>
              <td class="mini-kpi-val font-mono" style="${grandFinalShortage === 0 ? 'color: #34d399; font-weight: 800;' : 'color: #f87171; font-weight: 800;'}">
                ${grandFinalShortage === 0 ? '✅ Hết thiếu' : '⚠️ Thiếu ' + remainShortagePct + '%'}
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    `;

    // Render Ca Ngày Mini Table (Image 2 - Table 1)
    let miniSummaryDayHtml = '';
    if (activeDayLines.length === 0) {
      miniSummaryDayHtml = `
        <div class="sim-mini-kpi-card sim-mini-day">
          <table class="sim-mini-kpi-table">
            <thead>
              <tr>
                <th class="mini-kpi-th-title">Ca ngày</th>
                <th style="color: #64748b; font-size: 0.68rem; font-weight: normal; padding: 0.18rem 0.45rem;">(Chưa chọn Line)</th>
              </tr>
            </thead>
            <tbody>
              <tr><td class="mini-kpi-label">Tổng TG có</td><td class="mini-kpi-val">-</td></tr>
              <tr><td class="mini-kpi-label">Tổng TG có KH</td><td class="mini-kpi-val">-</td></tr>
              <tr><td class="mini-kpi-label">Hiệu Suất</td><td class="mini-kpi-val">-</td></tr>
            </tbody>
          </table>
        </div>
      `;
    } else {
      miniSummaryDayHtml = `
        <div class="sim-mini-kpi-card sim-mini-day">
          <table class="sim-mini-kpi-table">
            <thead>
              <tr>
                <th class="mini-kpi-th-title">Ca ngày</th>
                ${activeDayLines.map(lid => `<th class="mini-kpi-th-line">${lid}</th>`).join('')}
              </tr>
            </thead>
            <tbody>
              <tr>
                <td class="mini-kpi-label">Tổng TG có</td>
                ${activeDayLines.map(() => `<td class="mini-kpi-val font-mono">10.83</td>`).join('')}
              </tr>
              <tr>
                <td class="mini-kpi-label">Tổng TG có KH</td>
                ${activeDayLines.map(lid => {
                  const h = dayLineHoursMap[lid] || 0;
                  return `<td class="mini-kpi-val font-mono" style="${h > 0 ? 'color: #38bdf8; font-weight: 700;' : 'color: #64748b;'}">${h > 0 ? h.toFixed(2) : ''}</td>`;
                }).join('')}
              </tr>
              <tr>
                <td class="mini-kpi-label">Hiệu Suất</td>
                ${activeDayLines.map(lid => {
                  const h = dayLineHoursMap[lid] || 0;
                  const pct = h > 0 ? ((h / 10.83) * 100).toFixed(2) : null;
                  return `<td class="mini-kpi-val font-mono" style="${pct ? 'color: #34d399; font-weight: 800;' : 'color: #64748b;'}">${pct ? pct + '%' : ''}</td>`;
                }).join('')}
              </tr>
            </tbody>
          </table>
        </div>
      `;
    }

    // Render Ca Đêm Mini Table (Image 2 - Table 2)
    let miniSummaryNightHtml = '';
    if (activeNightLines.length === 0) {
      miniSummaryNightHtml = `
        <div class="sim-mini-kpi-card sim-mini-night">
          <table class="sim-mini-kpi-table">
            <thead>
              <tr>
                <th class="mini-kpi-th-title">Ca đêm</th>
                <th style="color: #64748b; font-size: 0.68rem; font-weight: normal; padding: 0.18rem 0.45rem;">(Chưa chọn Line)</th>
              </tr>
            </thead>
            <tbody>
              <tr><td class="mini-kpi-label">Tổng TG có</td><td class="mini-kpi-val">-</td></tr>
              <tr><td class="mini-kpi-label">Tổng TG có KH</td><td class="mini-kpi-val">-</td></tr>
              <tr><td class="mini-kpi-label">Hiệu Suất</td><td class="mini-kpi-val">-</td></tr>
            </tbody>
          </table>
        </div>
      `;
    } else {
      miniSummaryNightHtml = `
        <div class="sim-mini-kpi-card sim-mini-night">
          <table class="sim-mini-kpi-table">
            <thead>
              <tr>
                <th class="mini-kpi-th-title">Ca đêm</th>
                ${activeNightLines.map(lid => `<th class="mini-kpi-th-line">${lid}</th>`).join('')}
              </tr>
            </thead>
            <tbody>
              <tr>
                <td class="mini-kpi-label">Tổng TG có</td>
                ${activeNightLines.map(() => `<td class="mini-kpi-val font-mono">10.58</td>`).join('')}
              </tr>
              <tr>
                <td class="mini-kpi-label">Tổng TG có KH</td>
                ${activeNightLines.map(lid => {
                  const h = nightLineHoursMap[lid] || 0;
                  return `<td class="mini-kpi-val font-mono" style="${h > 0 ? 'color: #c084fc; font-weight: 700;' : 'color: #64748b;'}">${h > 0 ? h.toFixed(2) : ''}</td>`;
                }).join('')}
              </tr>
              <tr>
                <td class="mini-kpi-label">Hiệu Suất</td>
                ${activeNightLines.map(lid => {
                  const h = nightLineHoursMap[lid] || 0;
                  const pct = h > 0 ? ((h / 10.58) * 100).toFixed(2) : null;
                  return `<td class="mini-kpi-val font-mono" style="${pct ? 'color: #34d399; font-weight: 800;' : 'color: #64748b;'}">${pct ? pct + '%' : ''}</td>`;
                }).join('')}
              </tr>
            </tbody>
          </table>
        </div>
      `;
    }

    // Read history count (ưu tiên bộ nhớ in-memory đã gộp từ Cloud/Server, không bị giới hạn 5MB localStorage)
    const simHistoryCount = getSimHistoryCount();

    // Feasibility & Summary Calculations
    const dayHoursCap = workingLinesDaySet.size * 10.83;
    const nightHoursCap = workingLinesNightSet.size * 10.58;
    const totalDailyCapHours = dayHoursCap + nightHoursCap;

    const totalScheduledHours = Object.values(lineWorkloads).reduce((sum, w) => sum + w.hours, 0);
    const linesRunningCount = Object.values(lineWorkloads).filter(w => w.hours > 0).length;

    // Time difference (Available - Required)
    const timeDiff = totalDailyCapHours - totalReqHours;
    const isDeficit = timeDiff < 0;
    const deficitHours = Math.abs(timeDiff);

    // Number of additional lines needed
    const addLinesFullDay = isDeficit ? Math.ceil(deficitHours / 21.41) : 0;
    const addLinesNight = isDeficit ? Math.ceil(deficitHours / 10.58) : 0;
    const addLinesDay = isDeficit ? Math.ceil(deficitHours / 10.83) : 0;
    const daysNeeded = totalDailyCapHours > 0 ? (totalReqHours / totalDailyCapHours).toFixed(1) : '∞';

    let unsupportedModelsCount = 0;
    const missingLinesNeeded = new Set();
    const lineNeedCounts = {};

    processedRows.forEach(r => {
      if (r.it.cumGapQty < 0) {
        const hasWorkingLine = r.capInfo.capableLines.some(cl => allWorkingLinesSet.has(cl.lineId));
        if (!hasWorkingLine) {
          unsupportedModelsCount++;
          missingLinesNeeded.add(r.capInfo.optimalLine.lineId);
        }
        r.capInfo.capableLines.forEach(cl => {
          lineNeedCounts[cl.lineId] = (lineNeedCounts[cl.lineId] || 0) + 1;
        });
      }
    });

    // Targeted inactive lines prioritized by how many shortage models they support
    const candidateLinesToOpen = activeAssemblyLines
      .filter(l => !workingLinesDaySet.has(l) || !workingLinesNightSet.has(l))
      .sort((a, b) => (lineNeedCounts[b] || 0) - (lineNeedCounts[a] || 0));

    let recTitle = '';
    let recBody = '';
    let recBadge = '';

    // Executive GAP -> Output -> Còn Âm Triple Block
    const gapOutputTripleBlockHtml = `
      <div class="sim-gap-output-row">
        <div class="sim-gap-box gap-neg">
          <span class="sim-kpi-sublabel">📉 TỔNG GAP THIẾU HỤT</span>
          <span class="sim-kpi-mainval font-mono" style="color: #f87171;">-${totalShortageQty.toLocaleString('vi-VN')} pcs</span>
          <span class="sim-kpi-desc">Tổng giờ máy cần: <strong>${totalReqHours.toFixed(1)}h</strong></span>
        </div>
        <div class="sim-gap-arrow">➔</div>
        <div class="sim-gap-box gap-out">
          <span class="sim-kpi-sublabel">🏭 TỔNG OUTPUT CÁC LINE ĐỀ XUẤT</span>
          <span class="sim-kpi-mainval font-mono" style="color: #34d399;">+${grandTotalOutput.toLocaleString('vi-VN')} pcs</span>
          <span class="sim-kpi-desc">Ca Ngày: <strong>+${grandDayOutput.toLocaleString('vi-VN')}</strong> • Ca Đêm: <strong>+${grandNightOutput.toLocaleString('vi-VN')}</strong></span>
        </div>
        <div class="sim-gap-arrow">➔</div>
        <div class="sim-gap-box gap-remain">
          <span class="sim-kpi-sublabel">⚠️ TỔNG CÒN ÂM (CHƯA BỔ SUNG LINE)</span>
          <span class="sim-kpi-mainval font-mono" style="color: ${grandRemainingNegative > 0 ? '#f87171' : '#34d399'};">
            ${grandRemainingNegative > 0 ? '-' + grandRemainingNegative.toLocaleString('vi-VN') + ' pcs' : '✅ 0 pcs (ĐÃ BÙ ĐỦ 100%)'}
          </span>
          <span class="sim-kpi-desc">${grandRemainingNegative > 0 ? `Thiếu ${deficitHours.toFixed(1)}h máy ➔ Cần mở thêm Line` : 'Đã đủ công suất hoàn thành 100% trong ngày'}</span>
        </div>
      </div>
    `;

    const allDayLinesUnderLimit = Array.from(workingLinesDaySet).every(lid => {
      const w = lineWorkloads[lid] || { dayHours: 0 };
      return (w.dayHours || 0) <= 10.83 + 0.05;
    });
    const allNightLinesUnderLimit = Array.from(workingLinesNightSet).every(lid => {
      const w = lineWorkloads[lid] || { nightHours: 0 };
      return (w.nightHours || 0) <= 10.58 + 0.05;
    });

    const dayQuotaPillsHtml = Array.from(workingLinesDaySet).map(lid => {
      const w = lineWorkloads[lid] || { dayHours: 0 };
      const h = w.dayHours || 0;
      const isOk = h <= 10.83 + 0.05;
      return `
        <div class="sim-shift-quota-pill ${isOk ? 'is-valid' : 'is-over'}" title="Line ${lid} ca ngày: ${h.toFixed(1)}h / 10.83h định mức">
          <span class="quota-line-name">Line ${lid}</span>
          <span class="quota-line-hours font-mono">${h.toFixed(1)}h / 10.83h</span>
          <span class="quota-line-badge">${isOk ? '✅ ≤ 10.83h' : '❌ Vượt ca'}</span>
        </div>
      `;
    }).join('') || '<span style="font-size:0.7rem; color:#64748b;">(Chưa chọn Line ngày)</span>';

    const nightQuotaPillsHtml = Array.from(workingLinesNightSet).map(lid => {
      const w = lineWorkloads[lid] || { nightHours: 0 };
      const h = w.nightHours || 0;
      const isOk = h <= 10.58 + 0.05;
      return `
        <div class="sim-shift-quota-pill ${isOk ? 'is-valid' : 'is-over'}" title="Line ${lid} ca đêm: ${h.toFixed(1)}h / 10.58h định mức">
          <span class="quota-line-name" style="color: #e2e8f0;">Line ${lid}</span>
          <span class="quota-line-hours font-mono" style="color: #c084fc;">${h.toFixed(1)}h / 10.58h</span>
          <span class="quota-line-badge">${isOk ? '✅ ≤ 10.58h' : '❌ Vượt ca'}</span>
        </div>
      `;
    }).join('') || '<span style="font-size:0.7rem; color:#64748b;">(Chưa chọn Line đêm)</span>';

    const quotaMonitorWidgetHtml = `
      <div class="sim-quota-monitor-container">
        <div class="sim-quota-monitor-header">
          <div style="display: flex; align-items: center; gap: 0.45rem;">
            <span>🛡️ BẢNG GIÁM SÁT ĐỊNH MỨC CA (CA NGÀY ≤ 10.83H • CA ĐÊM ≤ 10.58H)</span>
          </div>
          <span style="font-size: 0.72rem; color: ${allDayLinesUnderLimit && allNightLinesUnderLimit ? '#34d399' : '#f87171'}; font-weight: 800;">
            ${allDayLinesUnderLimit && allNightLinesUnderLimit ? '✅ 100% Chuyền đi làm đều đạt chuẩn (Không vượt định mức ca)' : '⚠️ Cảnh báo có Chuyền vượt quá định mức ca'}
          </span>
        </div>
        <div style="display: flex; flex-direction: column; gap: 0.35rem;">
          <div style="display: flex; align-items: center; gap: 0.5rem; flex-wrap: wrap;">
            <span style="font-size: 0.72rem; font-weight: 800; color: #fbbf24; min-width: 120px;">☀️ Ca Ngày (≤10.83h):</span>
            <div class="sim-quota-pills-row">
              ${dayQuotaPillsHtml}
            </div>
          </div>
          <div style="display: flex; align-items: center; gap: 0.5rem; flex-wrap: wrap;">
            <span style="font-size: 0.72rem; font-weight: 800; color: #c084fc; min-width: 120px;">🌙 Ca Đêm (≤10.58h):</span>
            <div class="sim-quota-pills-row">
              ${nightQuotaPillsHtml}
            </div>
          </div>
        </div>
      </div>
    `;

    const scheduledSummaryHtml = `
      <div style="margin-top: 0.45rem; padding-top: 0.4rem; border-top: 1px dashed rgba(255,255,255,0.1); font-size: 0.775rem; color: #cbd5e1;">
        📊 <strong>Sau khi sắp xếp:</strong> Toàn bộ <strong>${linesRunningCount} Line</strong> chạy hết tổng cộng <strong style="color: #fbbf24; font-family: var(--font-mono);">${totalScheduledHours.toFixed(1)} giờ máy</strong> (Ca Ngày: <strong style="color: #fbbf24;">${grandDayHours.toFixed(1)}h</strong> / ${dayHoursCap.toFixed(1)}h | Ca Đêm: <strong style="color: #c084fc;">${grandNightHours.toFixed(1)}h</strong> / ${nightHoursCap.toFixed(1)}h).
        <div style="margin-top: 0.25rem; font-weight: 700; color: ${allDayLinesUnderLimit && allNightLinesUnderLimit ? '#34d399' : '#f87171'};">
          ${allDayLinesUnderLimit && allNightLinesUnderLimit 
            ? '🛡️ Kiểm soát định mức: 100% Chuyền Ca Ngày đều làm việc ≤ 10.83h và Ca Đêm ≤ 10.58h (Đạt chuẩn công suất định mức).' 
            : '⚠️ Có Chuyền đang chạy vượt quá định mức ca!'}
        </div>
      </div>
    `;

    if (totalDailyCapHours === 0) {
      recBadge = `<span class="badge badge-red" style="font-weight: 800; font-size: 0.75rem;">⚠️ CHƯA CHỌN LINE ĐI LÀM</span>`;
      recTitle = `Vui lòng kích hoạt Line sản xuất đi làm`;
      recBody = `Hiện tại chưa có Chuyền nào được chọn đi làm vào ca Ngày hoặc ca Đêm. Vui lòng bấm chọn các Line bên trên để hệ thống tự động tính toán năng lực và số Chuyền cần bổ sung.`;
    } else if (!isDeficit) {
      const loadPct = Math.round((totalReqHours / totalDailyCapHours) * 100);
      recBadge = `<span class="badge badge-green" style="font-weight: 800; font-size: 0.75rem;">✅ ĐỦ CÔNG SUẤT TRONG NGÀY (DƯ +${timeDiff.toFixed(1)}H MÁY • ${loadPct}% TẢI)</span>`;
      recTitle = `Khả thi hoàn thành 100% trong ngày ${simTargetDate}`;
      recBody = `Tổng năng lực của <strong>${workingLinesDaySet.size} Line Ngày</strong> (${dayHoursCap.toFixed(1)}h) và <strong>${workingLinesNightSet.size} Line Đêm</strong> (${nightHoursCap.toFixed(1)}h) đạt <strong>${totalDailyCapHours.toFixed(1)} giờ máy/ngày</strong>, thặng dư <strong>+${timeDiff.toFixed(1)}h</strong> so với nhu cầu <strong>${totalReqHours.toFixed(1)}h</strong> (bù ${totalShortageQty.toLocaleString('vi-VN')} pcs). <br>👉 <strong>Đề xuất:</strong> <em>Không cần mở thêm Line</em>. Duy trì các Line đang chạy và bấm <em>"⚡ Đề Xuất Line Tối Ưu"</em> để tự động gán Model theo đúng Line đi làm tốt nhất.${scheduledSummaryHtml}`;
    } else {
      recBadge = `<span class="badge badge-red" style="font-weight: 800; font-size: 0.75rem;">⚠️ THIẾU ${deficitHours.toFixed(1)}H MÁY ➔ ĐỀ XUẤT THÊM +${addLinesFullDay} LINE (CẢ NGÀY) HOẶC +${addLinesNight} LINE (CA ĐÊM)</span>`;
      recTitle = `Nhu cầu sản xuất (${totalReqHours.toFixed(1)}h) vượt quá công suất hiện có (${totalDailyCapHours.toFixed(1)}h)`;
      recBody = `Tổng giờ máy cần để bù thiếu (<strong>${totalShortageQty.toLocaleString('vi-VN')} pcs</strong>) là <strong>${totalReqHours.toFixed(1)}h</strong> (~${(totalReqHours/10.83).toFixed(1)} ca), trong khi công suất hiện tại là <strong>${totalDailyCapHours.toFixed(1)}h</strong> ➔ <strong>Thiếu hụt ${deficitHours.toFixed(1)} giờ máy</strong>. <br>
      👉 <strong>Đề xuất số Line cần bổ sung để làm đủ kế hoạch ngay trong ngày:</strong>${scheduledSummaryHtml}`;
    }

    let targetedLineAdvice = '';
    if (isDeficit && candidateLinesToOpen.length > 0) {
      const topSuggestedLines = candidateLinesToOpen.slice(0, 3).map(lid => {
        const isCritical = missingLinesNeeded.has(lid);
        return `<strong style="color: ${isCritical ? '#f87171' : '#38bdf8'}; font-size: 0.8rem;">Line ${lid}</strong> (${lineNeedCounts[lid] || 0} Model${isCritical ? ' - <span style="color:#f87171;">Bắt buộc có</span>' : ''})`;
      }).join(', ');
      targetedLineAdvice = `
        <div style="margin-top: 0.5rem; padding-top: 0.45rem; border-top: 1px dashed rgba(255,255,255,0.1); font-size: 0.775rem; color: #cbd5e1;">
          🎯 <strong>Gợi ý Chuyền ưu tiên mở thêm:</strong> ${topSuggestedLines}.
        </div>
      `;
    }

    if (unsupportedModelsCount > 0) {
      targetedLineAdvice += `
        <div style="margin-top: 0.4rem; padding-top: 0.35rem; border-top: 1px dashed rgba(239,68,68,0.4); color: #f87171; font-weight: 700; font-size: 0.75rem;">
          ⚠️ Lưu ý: Phát hiện <strong>${unsupportedModelsCount} Model</strong> thiếu hụt chưa có Line đi làm phù hợp hôm nay (Model cần: ${Array.from(missingLinesNeeded).map(l => 'Line ' + l).join(', ')}). Khuyến nghị mở thêm các Chuyền này!
        </div>
      `;
    }

    // Hiển thị tất cả model theo yêu cầu người dùng (không phân trang, gồm Main rows và Sub-rows song song)
    const pagedRows = allProcessedDisplayRows;

    // Active lines with assigned shortage models
    const activeLinesCount = Object.values(lineWorkloads).filter(w => w.models > 0).length;

    // Render Table Rows (Theo format 25 cột chuẩn Bảng 2 theo ảnh)
    const tableRowsHtml = pagedRows.map((r) => {
      const {
        it,
        idx,
        capInfo,
        rowKey,
        shortage,
        planMeta,
        cumNegOriginMeta,
        norm,
        stdHours,
        assignedDayLineId,
        seqDay,
        perfPctDay,
        actualHoursDay,
        dayAvailHours,
        planDay,
        factDay,
        nightShortage,
        assignedNightLineId,
        seqNight,
        perfPctNight,
        actualHoursNight,
        nightAvailHours,
        planNight,
        factNight,
        finalShortage
      } = r;

      const isSubRow = !!r.isSubRow;
      const subIdx = r.subIdx || 1;
      const parentRowKey = r.parentRowKey || '';
      const sttDisplay = r.sttDisplay || (idx + 1);

      const gapColor = it.cumGapQty < 0 ? 'color: var(--danger);' : it.cumGapQty > 0 ? 'color: var(--success);' : 'color: var(--text-muted);';
      const encodedRowKey = encodeSimRowKey(rowKey);
      const isAsmRowCumNeg = !!(planMeta && planMeta.isCumNegative && (it.cumGapQty || 0) < 0);
      const canEditSim = window.UserAuth ? window.UserAuth.canEdit() : true;
      const isViewerLocked = !canEditSim;
      const isAsmRowLocked = isViewerLocked || !!(asmGate && asmGate.isBlocked && !isAsmRowCumNeg);
      const asmLockAttr = isAsmRowLocked ? 'disabled readonly' : '';
      const asmLockClass = isAsmRowLocked ? ' sim-input-locked' : '';
      const asmLockTitleSuffix = isViewerLocked
        ? ' (Chế độ Viewer - Chỉ xem)'
        : (isAsmRowLocked ? ' [Đang khóa: Cần nhập Kế hoạch (>0) hoặc Lý do ở cột Ghi Chú cho các Model Âm luỹ kế trước]' : '');

      // Dropdown options for Line SX (chỉ để tên Line)
      const allSelectableLines = [
        ...capInfo.capableLines.map(cl => cl.lineId),
        ...activeAssemblyLines.filter(lid => !capInfo.capableLines.some(cl => cl.lineId === lid))
      ];
      const uniqueLineOptions = Array.from(new Set(allSelectableLines));

      // Line dropdown for Day Shift
      const lineSelectDayHtml = `
        <select class="sim-table-line-select${asmLockClass} font-mono" ${asmLockAttr} data-row-key="${encodedRowKey}" data-shift="day" onchange="handleTableLineDayChange(decodeURIComponent('${encodedRowKey}'), this.value)" style="padding: 0.15rem 0.25rem; font-size: 0.775rem; font-weight: 800; color: ${assignedDayLineId ? '#38bdf8' : '#64748b'}; background: rgba(15, 23, 42, 0.9); border: 1px solid ${assignedDayLineId ? 'rgba(56, 189, 248, 0.5)' : 'rgba(255, 255, 255, 0.15)'}; border-radius: 6px; outline: none; cursor: ${isViewerLocked ? 'default' : 'pointer'}; text-align: center; min-width: 58px; ${isViewerLocked ? 'pointer-events: none; opacity: 0.75;' : ''}" title="${isAsmRowLocked ? '🔒' + asmLockTitleSuffix : 'Chọn Line SX Ca Ngày'}">
          <option value="" ${!assignedDayLineId ? 'selected' : ''}>--</option>
          ${uniqueLineOptions.map(lid => {
            return `<option value="${lid}" ${assignedDayLineId === lid ? 'selected' : ''}>${lid}</option>`;
          }).join('')}
        </select>
      `;

      // Line dropdown for Night Shift
      const lineSelectNightHtml = `
        <select class="sim-table-line-select${asmLockClass} font-mono" ${asmLockAttr} data-row-key="${encodedRowKey}" data-shift="night" onchange="handleTableLineNightChange(decodeURIComponent('${encodedRowKey}'), this.value)" style="padding: 0.15rem 0.25rem; font-size: 0.775rem; font-weight: 800; color: ${assignedNightLineId ? '#c084fc' : '#64748b'}; background: rgba(15, 23, 42, 0.9); border: 1px solid ${assignedNightLineId ? 'rgba(192, 132, 252, 0.5)' : 'rgba(255, 255, 255, 0.15)'}; border-radius: 6px; outline: none; cursor: ${isViewerLocked ? 'default' : 'pointer'}; text-align: center; min-width: 58px; ${isViewerLocked ? 'pointer-events: none; opacity: 0.75;' : ''}" title="${isAsmRowLocked ? '🔒' + asmLockTitleSuffix : 'Chọn Line SX Ca Đêm'}">
          <option value="" ${!assignedNightLineId ? 'selected' : ''}>--</option>
          ${uniqueLineOptions.map(lid => {
            return `<option value="${lid}" ${assignedNightLineId === lid ? 'selected' : ''}>${lid}</option>`;
          }).join('')}
        </select>
      `;

      const shiftDayText = (shortage > 0 || assignedDayLineId) ? 'Ca Ngày' : '';
      const shiftNightText = 'Ca Đêm';

      return `
        <tr class="hover-row${isSubRow ? ' sim-subline-row' : ''}${isAsmRowCumNeg ? ' sim-row-cumneg-priority' : ''}${isAsmRowLocked ? ' sim-row-locked-current-day' : ''}" data-row-key="${encodedRowKey}" data-is-cumneg="${isAsmRowCumNeg ? '1' : '0'}" data-row-locked="${isAsmRowLocked ? '1' : '0'}" data-is-subline="${isSubRow ? '1' : '0'}">
          <td class="sticky-sim-stt" style="color: ${isSubRow ? '#38bdf8' : 'var(--text-muted)'}; font-size: 0.8rem; text-align: center; font-weight: ${isSubRow ? '800' : 'normal'};">
            ${sttDisplay}
          </td>
          <td class="sticky-sim-stage" style="text-align: center; white-space: nowrap; font-size: 0.8rem; font-weight: 700; color: #f8fafc;">
            ${isSubRow ? '<span style="opacity: 0.45; font-size: 0.85rem;" title="Chuyền phụ kế thừa công đoạn ASSEMBLY">↳</span>' : (it.stage || 'ASSEMBLY')}
          </td>
          <td class="sticky-sim-workcell" style="text-align: center; white-space: nowrap;">
            ${isSubRow ? '<span style="opacity: 0.45; font-size: 0.85rem;" title="Chuyền phụ kế thừa Workcell">↳</span>' : renderWorkcellBadge(it.workcell || it.factory)}
          </td>
          <td class="sticky-sim-group" style="white-space: nowrap; font-size: 0.825rem; font-weight: 700; color: #f8fafc;">
            ${isSubRow ? '<span style="opacity: 0.45; font-size: 0.85rem;" title="Chuyền phụ kế thừa Group Model">↳</span>' : (it.model || '--')}
          </td>
          <td class="sticky-sim-model">
            ${isSubRow ? `
              <div style="display: flex; align-items: center; justify-content: space-between; gap: 0.45rem; padding: 0.1rem 0;">
                <span class="sim-subline-badge font-mono" style="font-size: 0.75rem; font-weight: 800; color: #38bdf8; background: rgba(56, 189, 248, 0.15); border: 1px solid rgba(56, 189, 248, 0.45); border-radius: 5px; padding: 0.15rem 0.45rem; white-space: nowrap; display: inline-flex; align-items: center; gap: 0.25rem;">
                  <span>↳ Chuyền ${subIdx + 1} (Song song)</span>
                </span>
                ${canEditSim ? `
                  <button type="button" class="btn btn-xs btn-remove-subline" onclick="handleRemoveSubLine(decodeURIComponent('${encodeSimRowKey(parentRowKey)}'), ${subIdx})" style="padding: 0.12rem 0.45rem; font-size: 0.7rem; font-weight: 700; color: #f87171; background: rgba(239, 68, 68, 0.12); border: 1px solid rgba(239, 68, 68, 0.4); border-radius: 4px; cursor: pointer; white-space: nowrap;" title="Hủy Chuyền song song này">
                    ❌ Hủy
                  </button>
                ` : ''}
              </div>
            ` : `
              <div style="font-family: Arial, sans-serif; font-size: 0.825rem; font-weight: 600; color: #f1f5f9; word-break: break-word; line-height: 1.35;">
                ${it.productName1C}
              </div>
              ${canEditSim ? `
                <div style="margin-top: 0.25rem;">
                  <button type="button" class="btn btn-xs btn-add-subline" onclick="handleAddSubLine(decodeURIComponent('${encodedRowKey}'))" style="padding: 0.12rem 0.45rem; font-size: 0.7rem; font-weight: 700; color: #38bdf8; background: rgba(56, 189, 248, 0.1); border: 1px dashed rgba(56, 189, 248, 0.55); border-radius: 4px; cursor: pointer; display: inline-flex; align-items: center; gap: 0.25rem;" title="Bố trí thêm Chuyền sản xuất song song cho Model này">
                    <span>➕ Thêm Chuyền</span>
                  </button>
                </div>
              ` : ''}
            `}
          </td>
          <td class="font-mono" style="text-align: right; font-weight: 700; color: #60a5fa; font-size: 0.825rem; padding: 0.35rem 0.45rem;">
            ${isSubRow ? '<span style="color: var(--text-muted); opacity: 0.5;">--</span>' : (it.cumPlanQty || 0).toLocaleString('vi-VN')}
          </td>
          <td class="font-mono" style="text-align: right; font-weight: 700; color: #34d399; font-size: 0.825rem; padding: 0.35rem 0.45rem;">
            ${isSubRow ? '<span style="color: var(--text-muted); opacity: 0.5;">--</span>' : (it.cumFactQty || 0).toLocaleString('vi-VN')}
          </td>
          <td class="font-mono" style="text-align: right; font-weight: 800; font-size: 0.825rem; padding: 0.35rem 0.45rem; ${isSubRow ? (shortage > 0 ? 'color: var(--danger);' : 'color: var(--text-muted);') : gapColor}">
            ${isSubRow 
              ? (shortage > 0 ? '-' + shortage.toLocaleString('vi-VN') : '0') 
              : (it.cumGapQty !== 0 ? (it.cumGapQty > 0 ? '+' : '') + it.cumGapQty.toLocaleString('vi-VN') : '0')
            }
          </td>
          ${renderPlanDateAndShiftCellsHtml(planMeta || resolvePlanDateAndShiftMeta(it, it.cumGapQty || 0, todayPlanRef, shiftFilter))}
          <td class="font-mono" style="text-align: center; font-weight: 600; color: #cbd5e1; font-size: 0.825rem; padding: 0.35rem 0.35rem;">
            ${norm}
          </td>
          <td class="font-mono" style="text-align: right; font-weight: 700; color: #fbbf24; font-size: 0.825rem; padding: 0.35rem 0.45rem;">
            ${stdHours > 0 ? stdHours.toFixed(2) : (shortage > 0 ? '0.00' : '')}
          </td>
          <!-- CỤM CA NGÀY -->
          <td style="text-align: center; font-size: 0.8rem; font-weight: 600; color: #cbd5e1; white-space: nowrap; padding: 0.35rem 0.25rem;">
            ${shiftDayText}
          </td>
          <td style="text-align: center; white-space: nowrap; padding: 0.25rem 0.25rem;">
            ${lineSelectDayHtml}
          </td>
          <td style="text-align: center; white-space: nowrap; padding: 0.25rem 0.25rem;">
            <input type="text" class="sim-table-seq-input${asmLockClass} font-mono" ${asmLockAttr} value="${seqDay || ''}" placeholder="--" onchange="handleTableSeqDayChange(decodeURIComponent('${encodedRowKey}'), this.value)" style="width: 44px; padding: 0.15rem 0.2rem; font-size: 0.775rem; font-weight: 800; color: #38bdf8; background: rgba(15, 23, 42, 0.9); border: 1px solid rgba(56, 189, 248, 0.35); border-radius: 6px; outline: none; text-align: center;" title="Nhập thứ tự sản xuất trên Line ca Ngày${asmLockTitleSuffix}">
          </td>
          <td class="font-mono" style="text-align: center; white-space: nowrap; padding: 0.25rem 0.25rem;">
            <div style="display: inline-flex; align-items: center; justify-content: center; gap: 2px;">
              <input type="text" class="sim-table-pf-input${asmLockClass} font-mono" ${asmLockAttr} value="${perfPctDay !== null && perfPctDay !== undefined && (assignedDayLineId || (window.AppStore.simManualPfDay && window.AppStore.simManualPfDay[rowKey])) ? perfPctDay : ''}" placeholder="${assignedDayLineId ? '100' : '--'}" onchange="handleTablePfDayChange(decodeURIComponent('${encodedRowKey}'), this.value)" onkeydown="if(event.key==='Enter') this.blur();" style="width: 44px; padding: 0.15rem 0.15rem; font-size: 0.775rem; font-weight: 800; color: #38bdf8; background: rgba(15, 23, 42, 0.9); border: 1px solid rgba(56, 189, 248, 0.35); border-radius: 6px; outline: none; text-align: center;" title="Nhập PF% Ca Ngày (mặc định 100%)${asmLockTitleSuffix}">%
            </div>
          </td>
          <td class="font-mono" style="text-align: right; font-weight: 700; color: #38bdf8; font-size: 0.825rem; padding: 0.35rem 0.45rem;">
            ${actualHoursDay !== null && actualHoursDay > 0 ? actualHoursDay.toFixed(3) : ''}
          </td>
          <td class="font-mono" style="text-align: right; font-weight: 700; color: #fbbf24; font-size: 0.825rem; padding: 0.35rem 0.45rem;">
            ${dayAvailHours !== null && dayAvailHours > 0 ? dayAvailHours.toFixed(2) : (assignedDayLineId && shortage > 0 ? '0.00' : '')}
          </td>
          <td class="font-mono" style="text-align: right; white-space: nowrap; padding: 0.25rem 0.25rem;">
            <input type="text" class="sim-table-plan-input${asmLockClass} font-mono" ${asmLockAttr} value="${planDay > 0 ? planDay.toLocaleString('vi-VN') : (shortage > 0 && assignedDayLineId ? '0' : '')}" placeholder="0" onchange="handleTablePlanDayChange(decodeURIComponent('${encodedRowKey}'), this.value)" onkeydown="if(event.key==='Enter') this.blur();" style="width: 68px; padding: 0.15rem 0.3rem; font-size: 0.8rem; font-weight: 800; color: #38bdf8; background: rgba(15, 23, 42, 0.9); border: 1px solid rgba(56, 189, 248, 0.35); border-radius: 6px; outline: none; text-align: right;" title="Nhập Plan sản xuất Ca Ngày${asmLockTitleSuffix}">
          </td>
          <td class="font-mono" style="text-align: right; font-weight: 800; color: #34d399; font-size: 0.825rem; padding: 0.35rem 0.45rem;" title="${factDay !== null && planDay > 0 ? `Fact Thực Tế Ca Ngày (Từ Sheet Data Mass) - Chênh lệch: ${(factDay - planDay) > 0 ? '+' : ''}${(factDay - planDay).toLocaleString('vi-VN')}` : 'Fact Thực Tế Ca Ngày (Cố định từ Sheet Data Mass)'}">
            ${isSubRow ? '<span style="color: var(--text-muted); opacity: 0.45;">--</span>' : ((factDay !== null && !isNaN(factDay)) ? (factDay > 0 ? factDay.toLocaleString('vi-VN') : '0') : '<span style="color: var(--text-muted); opacity: 0.45;">--</span>')}
          </td>
          <td class="font-mono" style="text-align: right; font-weight: 800; color: #f87171; font-size: 0.825rem; padding: 0.35rem 0.45rem;">
            ${nightShortage > 0 ? '-' + nightShortage.toLocaleString('vi-VN') : ''}
          </td>
          <!-- CỤM CA ĐÊM -->
          <td style="text-align: center; font-size: 0.8rem; font-weight: 600; color: #c084fc; white-space: nowrap; padding: 0.35rem 0.25rem;">
            ${shiftNightText}
          </td>
          <td style="text-align: center; white-space: nowrap; padding: 0.25rem 0.25rem;">
            ${lineSelectNightHtml}
          </td>
          <td style="text-align: center; white-space: nowrap; padding: 0.25rem 0.25rem;">
            <input type="text" class="sim-table-seq-input${asmLockClass} font-mono" ${asmLockAttr} value="${seqNight || ''}" placeholder="--" onchange="handleTableSeqNightChange(decodeURIComponent('${encodedRowKey}'), this.value)" style="width: 44px; padding: 0.15rem 0.2rem; font-size: 0.775rem; font-weight: 800; color: #c084fc; background: rgba(15, 23, 42, 0.9); border: 1px solid rgba(192, 132, 252, 0.35); border-radius: 6px; outline: none; text-align: center;" title="Nhập thứ tự sản xuất trên Line ca Đêm${asmLockTitleSuffix}">
          </td>
          <td class="font-mono" style="text-align: center; white-space: nowrap; padding: 0.25rem 0.25rem;">
            <div style="display: inline-flex; align-items: center; justify-content: center; gap: 2px;">
              <input type="text" class="sim-table-pf-input${asmLockClass} font-mono" ${asmLockAttr} value="${perfPctNight !== null && perfPctNight !== undefined && (assignedNightLineId || (window.AppStore.simManualPfNight && window.AppStore.simManualPfNight[rowKey])) ? perfPctNight : ''}" placeholder="${assignedNightLineId ? '100' : '--'}" onchange="handleTablePfNightChange(decodeURIComponent('${encodedRowKey}'), this.value)" onkeydown="if(event.key==='Enter') this.blur();" style="width: 44px; padding: 0.15rem 0.15rem; font-size: 0.775rem; font-weight: 800; color: #c084fc; background: rgba(15, 23, 42, 0.9); border: 1px solid rgba(192, 132, 252, 0.35); border-radius: 6px; outline: none; text-align: center;" title="Nhập PF% Ca Đêm (mặc định 100%)${asmLockTitleSuffix}">%
            </div>
          </td>
          <td class="font-mono" style="text-align: right; font-weight: 700; color: #c084fc; font-size: 0.825rem; padding: 0.35rem 0.45rem;">
            ${actualHoursNight !== null && actualHoursNight > 0 ? actualHoursNight.toFixed(3) : ''}
          </td>
          <td class="font-mono" style="text-align: right; font-weight: 700; color: #fbbf24; font-size: 0.825rem; padding: 0.35rem 0.45rem;">
            ${nightAvailHours !== null && nightAvailHours > 0 ? nightAvailHours.toFixed(2) : (assignedNightLineId && nightShortage > 0 ? '0.00' : '')}
          </td>
          <td class="font-mono" style="text-align: right; white-space: nowrap; padding: 0.25rem 0.25rem;">
            <input type="text" class="sim-table-plan-input${asmLockClass} font-mono" ${asmLockAttr} value="${planNight > 0 ? planNight.toLocaleString('vi-VN') : (nightShortage > 0 && assignedNightLineId ? '0' : '')}" placeholder="0" onchange="handleTablePlanNightChange(decodeURIComponent('${encodedRowKey}'), this.value)" onkeydown="if(event.key==='Enter') this.blur();" style="width: 68px; padding: 0.15rem 0.3rem; font-size: 0.8rem; font-weight: 800; color: #c084fc; background: rgba(15, 23, 42, 0.9); border: 1px solid rgba(192, 132, 252, 0.35); border-radius: 6px; outline: none; text-align: right;" title="Nhập Plan sản xuất Ca Đêm${asmLockTitleSuffix}">
          </td>
          <td class="font-mono" style="text-align: right; font-weight: 800; color: #34d399; font-size: 0.825rem; padding: 0.35rem 0.45rem;" title="${factNight !== null && planNight > 0 ? `Fact Thực Tế Ca Đêm (Từ Sheet Data Mass) - Chênh lệch: ${(factNight - planNight) > 0 ? '+' : ''}${(factNight - planNight).toLocaleString('vi-VN')}` : 'Fact Thực Tế Ca Đêm (Cố định từ Sheet Data Mass)'}">
            ${isSubRow ? '<span style="color: var(--text-muted); opacity: 0.45;">--</span>' : ((factNight !== null && !isNaN(factNight)) ? (factNight > 0 ? factNight.toLocaleString('vi-VN') : '0') : '<span style="color: var(--text-muted); opacity: 0.45;">--</span>')}
          </td>
          <td class="font-mono" style="text-align: right; font-weight: 800; color: #f87171; font-size: 0.825rem; padding: 0.35rem 0.45rem;">
            ${finalShortage > 0 ? '-' + finalShortage.toLocaleString('vi-VN') : ''}
          </td>
          <td style="text-align: left; padding: 0.2rem 0.35rem; min-width: 140px;">
            <input type="text" class="sim-table-note-input" ${isViewerLocked ? 'disabled readonly style="pointer-events: none; opacity: 0.75;"' : ''} data-row-key="${encodedRowKey}" value="${(window.AppStore.simManualNotes && window.AppStore.simManualNotes[rowKey]) ? String(window.AppStore.simManualNotes[rowKey]).replace(/"/g, '&quot;') : ''}" placeholder="${isViewerLocked ? 'Chỉ xem' : (isAsmRowCumNeg ? 'Nhập lý do / ghi chú...' : 'Nhập ghi chú...')}" onchange="handleTableNoteChange(decodeURIComponent('${encodedRowKey}'), this.value)" onkeydown="if(event.key==='Enter') this.blur();" title="Ghi chú cho Model ${(it.productName1C || it.model || '').replace(/"/g, '&quot;').replace(/[\r\n]+/g, ' ')}${isViewerLocked ? ' (Chế độ Viewer - Chỉ xem)' : ''}">
          </td>
          ${renderAccumulatedNegativeOriginCellHtml(cumNegOriginMeta)}
          <td style="text-align: center; white-space: nowrap; padding: 0.25rem 0.35rem;">
            <button type="button"
              class="btn btn-xs"
              onclick="handleCheckModelWip('${encodeSimRowKey(it.stage || 'ASSEMBLY')}', '${encodeSimRowKey(it.model || '')}', '${encodeSimRowKey(it.productName1C || it.model || '')}', ${Number(it.cumGapQty || 0)}, '${queryFromDate}', '${queryToDate}')"
              style="padding: 0.2rem 0.55rem; font-size: 0.725rem; font-weight: 800; color: #34d399; background: rgba(16, 185, 129, 0.12); border: 1px solid rgba(16, 185, 129, 0.4); border-radius: 6px; cursor: pointer; display: inline-flex; align-items: center; gap: 0.25rem;"
              title="Mở WIP Control và lọc đúng Model ${(it.productName1C || it.model || '').replace(/"/g, '&quot;').replace(/[\r\n]+/g, ' ')} (${it.stage || 'ASSEMBLY'})">
              <span>📦 Check WIP</span>
            </button>
          </td>
        </tr>
      `;
    }).join('');

    // Bỏ nội dung thanh phân trang theo ảnh số 2, hiển thị tất cả các dòng
    const paginationHtml = '';

    const workloadViewMode = window.AppStore.simWorkloadViewMode || 'TABLE';
    if (window.AppStore.simWorkloadCollapsed === undefined) {
      try {
        window.AppStore.simWorkloadCollapsed = (localStorage.getItem('AJAX_SIM_WORKLOAD_COLLAPSED') === 'true');
      } catch (e) {
        window.AppStore.simWorkloadCollapsed = false;
      }
    }
    const isWorkloadCollapsed = !!window.AppStore.simWorkloadCollapsed;

    // 1. Line Workload Summary Table Rows HTML
    const workloadTableRowsHtml = linesList.map(l => {
      const lid = l.name || l.id;
      const w = lineWorkloads[lid] || { hours: 0, models: 0, qty: 0, dayHours: 0, nightHours: 0 };
      const hours = w.hours;
      const dayH = w.dayHours || 0;
      const nightH = w.nightHours || 0;
      const isLidDay = workingLinesDaySet.has(lid);
      const isLidNight = workingLinesNightSet.has(lid);
      const isLidWorking = isLidDay || isLidNight;
      
      const capHours = (isLidDay ? 10.83 : 0) + (isLidNight ? 10.58 : 0);
      const utilPct = capHours > 0 ? Math.round((hours / capHours) * 100) : (hours > 0 ? 999 : 0);
      const diffHours = parseFloat((capHours - hours).toFixed(1));

      const isOverloaded = (capHours === 0 && hours > 0) || (capHours > 0 && hours > capHours + 0.5) || (isLidDay && dayH > 10.83 + 0.05) || (isLidNight && nightH > 10.58 + 0.05);
      const isBusy = capHours > 0 && hours >= capHours * 0.85 && !isOverloaded;
      const isOk = capHours > 0 && hours > 0 && hours < capHours * 0.85 && !isOverloaded;
      const isEmpty = hours === 0;

      const shiftText = isLidWorking
        ? (isLidDay && isLidNight ? '<span style="color:#38bdf8; font-weight:800;">☀️🌙 Cả ngày</span>' : isLidDay ? '<span style="color:#fbbf24; font-weight:800;">☀️ Ca ngày</span>' : '<span style="color:#c084fc; font-weight:800;">🌙 Ca đêm</span>')
        : '<span style="color:#64748b;">⏸️ Nghỉ</span>';

      const progClass = isOverloaded ? 'prog-over' : isBusy ? 'prog-busy' : 'prog-ok';
      const progWidth = Math.min(100, Math.max(0, utilPct));

      let quotaAuditBadge = '';
      if (!isLidWorking && hours > 0) {
        quotaAuditBadge = '<span class="badge badge-red" style="font-size:0.7rem; font-weight:800;">⚠️ Line nghỉ có việc</span>';
      } else if (!isLidWorking) {
        quotaAuditBadge = '<span class="badge" style="background:rgba(255,255,255,0.05); color:#64748b; font-size:0.7rem;">⏸️ Nghỉ (0h)</span>';
      } else if (isEmpty) {
        quotaAuditBadge = '<span class="badge" style="background:rgba(255,255,255,0.06); color:#94a3b8; font-size:0.7rem;">⚪ Trống chuyền</span>';
      } else if (isOverloaded) {
        quotaAuditBadge = `<span class="badge badge-red" style="font-size:0.7rem; font-weight:800;">🔴 Vượt định mức ca</span>`;
      } else {
        quotaAuditBadge = `<span class="badge badge-green" style="font-size:0.7rem; font-weight:800;">✅ ≤ Định mức ca</span>`;
      }

      return `
        <tr>
          <td style="font-weight: 900; color: #f8fafc; font-size: 0.85rem;">
            Line ${lid}
          </td>
          <td style="color: #94a3b8; font-size: 0.75rem;">
            ${l.leader ? 'Tổ: ' + l.leader : 'Assembly'}
          </td>
          <td>
            ${shiftText}
          </td>
          <td class="font-mono" style="text-align: right; font-weight: 700; color: #38bdf8;">
            ${capHours > 0 ? capHours.toFixed(2) + 'h' : '0.00h'}
          </td>
          <td class="font-mono" style="text-align: right; font-weight: 800; color: ${dayH > 10.83 + 0.05 ? '#f87171' : dayH > 0 ? '#fbbf24' : '#64748b'};">
            ${isLidDay ? `${dayH.toFixed(1)}h <span style="font-size:0.68rem; color:#94a3b8;">/ 10.83h</span>` : '<span style="color:#64748b;">--</span>'}
          </td>
          <td class="font-mono" style="text-align: right; font-weight: 800; color: ${nightH > 10.58 + 0.05 ? '#f87171' : nightH > 0 ? '#c084fc' : '#64748b'};">
            ${isLidNight ? `${nightH.toFixed(1)}h <span style="font-size:0.68rem; color:#94a3b8;">/ 10.58h</span>` : '<span style="color:#64748b;">--</span>'}
          </td>
          <td class="font-mono" style="text-align: right; font-weight: 900; font-size: 0.9rem; color: ${hours > 0 ? (isOverloaded ? '#f87171' : '#34d399') : '#64748b'};">
            ${hours.toFixed(1)}h
          </td>
          <td>
            <div style="display: flex; align-items: center; gap: 0.5rem;">
              <div class="sim-prog-bar-container">
                <div class="sim-prog-bar-fill ${progClass}" style="width: ${progWidth}%;"></div>
              </div>
              <span class="font-mono" style="font-size: 0.75rem; font-weight: 800; color: ${isOverloaded ? '#f87171' : isBusy ? '#34d399' : '#cbd5e1'}; min-width: 38px;">
                ${capHours > 0 ? utilPct + '%' : (hours > 0 ? '>100%' : '0%')}
              </span>
            </div>
          </td>
          <td class="font-mono" style="text-align: center; color: #cbd5e1;">
            ${w.models}
          </td>
          <td class="font-mono" style="text-align: right; color: #94a3b8;">
            ${w.qty.toLocaleString('vi-VN')}
          </td>
          <td class="font-mono" style="text-align: right; font-weight: 800; color: ${capHours === 0 && hours === 0 ? '#64748b' : diffHours > 0 ? '#34d399' : diffHours < 0 ? '#f87171' : '#cbd5e1'};">
            ${capHours === 0 && hours === 0 ? '0.0h' : diffHours > 0 ? '+' + diffHours.toFixed(1) + 'h' : diffHours.toFixed(1) + 'h'}
          </td>
          <td style="text-align: center;">
            ${quotaAuditBadge}
          </td>
        </tr>
      `;
    }).join('');

    // 2. Line Workload Cards HTML
    const workloadCardsHtml = linesList.map(l => {
      const lid = l.name || l.id;
      const w = lineWorkloads[lid] || { hours: 0, models: 0, qty: 0, dayHours: 0, nightHours: 0 };
      const hours = w.hours;
      const dayH = w.dayHours || 0;
      const nightH = w.nightHours || 0;
      const isLidDay = workingLinesDaySet.has(lid);
      const isLidNight = workingLinesNightSet.has(lid);
      const isLidWorking = isLidDay || isLidNight;
      
      const capHours = (isLidDay ? 10.83 : 0) + (isLidNight ? 10.58 : 0);
      const utilPct = capHours > 0 ? Math.round((hours / capHours) * 100) : (hours > 0 ? 999 : 0);
      const diffHours = parseFloat((capHours - hours).toFixed(1));

      const isOverloaded = (capHours === 0 && hours > 0) || (capHours > 0 && hours > capHours + 0.5) || (isLidDay && dayH > 10.83 + 0.05) || (isLidNight && nightH > 10.58 + 0.05);
      const isBusy = capHours > 0 && hours >= capHours * 0.85 && !isOverloaded;
      const isOk = capHours > 0 && hours > 0 && hours < capHours * 0.85 && !isOverloaded;
      const isEmpty = hours === 0;

      const cardClass = isOverloaded ? 'is-overloaded' : isBusy ? 'is-busy' : isOk ? 'is-ok' : '';
      const statusText = !isLidWorking && hours > 0 ? '🔴 Vượt ca' : isOverloaded ? '🔴 Vượt ca' : isBusy ? '🎯 Tối ưu' : isOk ? '🟢 Cân bằng' : !isLidWorking ? '⏸️ Nghỉ' : '⚪ Trống';
      const statusColor = isOverloaded ? '#f87171' : isBusy ? '#34d399' : isOk ? '#38bdf8' : '#64748b';

      const shiftWorkingBadge = isLidWorking
        ? `<span style="font-size: 0.65rem; color: #38bdf8;">${isLidDay && isLidNight ? '☀️🌙 21.41h' : isLidDay ? '☀️ 10.83h' : '🌙 10.58h'}</span>`
        : '<span style="font-size: 0.65rem; color: #64748b;">⏸️ Nghỉ</span>';

      const progClass = isOverloaded ? 'prog-over' : isBusy ? 'prog-busy' : 'prog-ok';
      const progWidth = Math.min(100, Math.max(0, utilPct));

      return `
        <div class="sim-workload-card ${cardClass}" style="${!isLidWorking ? 'opacity: 0.7;' : ''}">
          <div style="display: flex; justify-content: space-between; align-items: flex-start; margin-bottom: 0.35rem;">
            <div>
              <div style="font-weight: 900; font-size: 0.95rem; color: #f8fafc; display: flex; align-items: center; gap: 0.35rem;">
                <span>Line ${lid}</span>
                ${shiftWorkingBadge}
              </div>
              <div style="font-size: 0.68rem; color: #94a3b8;">${l.leader ? 'Tổ: ' + l.leader : 'Assembly'}</div>
            </div>
            <span style="font-size: 0.65rem; font-weight: 800; color: ${statusColor};">
              ${statusText}
            </span>
          </div>

          <div style="margin: 0.4rem 0;">
            <div style="display: flex; justify-content: space-between; align-items: baseline;">
              <span style="font-size: 1.25rem; font-weight: 900; color: ${hours > 0 ? (isOverloaded ? '#f87171' : '#fbbf24') : '#64748b'}; font-family: var(--font-mono);">
                ${hours.toFixed(1)}h
              </span>
              <span style="font-size: 0.72rem; color: #94a3b8; font-family: var(--font-mono);">
                / ${capHours.toFixed(1)}h
              </span>
            </div>

            <div style="display: flex; align-items: center; gap: 0.4rem; margin-top: 0.25rem;">
              <div class="sim-prog-bar-container" style="height: 6px;">
                <div class="sim-prog-bar-fill ${progClass}" style="width: ${progWidth}%;"></div>
              </div>
              <span class="font-mono" style="font-size: 0.68rem; font-weight: 800; color: ${isOverloaded ? '#f87171' : '#cbd5e1'};">
                ${capHours > 0 ? utilPct + '%' : (hours > 0 ? '>100%' : '0%')}
              </span>
            </div>

            <div style="font-size: 0.68rem; color: #cbd5e1; margin-top: 0.35rem; display: flex; justify-content: space-between; background: rgba(0,0,0,0.25); padding: 0.2rem 0.4rem; border-radius: 4px;">
              <span>☀️ Ngày: <strong style="color: ${dayH > 10.83 + 0.05 ? '#f87171' : '#fbbf24'};">${dayH.toFixed(1)}h</strong>/10.83h</span>
              <span>🌙 Đêm: <strong style="color: ${nightH > 10.58 + 0.05 ? '#f87171' : '#c084fc'};">${nightH.toFixed(1)}h</strong>/10.58h</span>
            </div>

            <div style="font-size: 0.7rem; color: #cbd5e1; margin-top: 0.25rem; display: flex; justify-content: space-between;">
              <span style="color: #94a3b8;">Dư/thiếu:</span>
              <strong style="color: ${diffHours > 0 ? '#34d399' : diffHours < 0 ? '#f87171' : '#cbd5e1'}; font-family: var(--font-mono);">
                ${capHours === 0 && hours === 0 ? '0.0h' : diffHours > 0 ? '+' + diffHours.toFixed(1) + 'h' : diffHours.toFixed(1) + 'h'}
              </strong>
            </div>
          </div>

          <div style="font-size: 0.68rem; color: #94a3b8; border-top: 1px solid rgba(255,255,255,0.06); padding-top: 0.35rem; display: flex; justify-content: space-between;">
            <span>SL: <strong>${w.qty.toLocaleString('vi-VN')}</strong> pcs</span>
            <span><strong>${w.models}</strong> models</span>
          </div>
        </div>
      `;
    }).join('');

    return `
      <div class="sim-container" style="padding-top: 0.05rem;">
        <!-- 2. STREAMLINED SHIFT & LINE WORKING FILTER (Tối ưu lên sát phía trên) -->
        <div class="sim-dispatch-card" style="padding: 0.35rem 0.65rem; margin-bottom: 0.35rem; display: flex; flex-direction: row; justify-content: space-between; align-items: center; gap: 0.75rem; flex-wrap: nowrap; overflow-x: auto;">
          <!-- Left Column: Shift selection and Line support controls -->
          <div style="display: flex; flex-direction: column; gap: 0.3rem; flex: 0 0 auto;">
            <!-- Ca Ngày (Day Shift) -->
            <div class="sim-shift-row" style="margin-bottom: 0; padding: 0.25rem 0.6rem; border: 1px solid rgba(255, 255, 255, 0.08); background: rgba(0, 0, 0, 0.25); flex-wrap: nowrap;">
              <span class="sim-shift-badge-day" style="font-weight: 800; min-width: 155px; justify-content: center; padding: 0.2rem 0.5rem; font-size: 0.75rem;" title="Tự động theo lịch Ca/Kíp ngày ${activeAutoSchedule.targetIso}: Ca Ngày là Kíp ${activeAutoSchedule.dayKip}">
                <span>☀️</span>
                <span>CA NGÀY (10.83h) • Kíp ${activeAutoSchedule.dayKip}</span>
              </span>

              <div class="sim-line-toggle-chips" style="display: inline-flex; align-items: center; gap: 0.35rem; flex-wrap: nowrap;">
                ${activeAssemblyLines.filter(lid => !lid.startsWith('Support')).map(lid => {
                  const isActive = workingLinesDaySet.has(lid);
                  return `
                    <span class="sim-line-toggle-chip ${isActive ? 'is-day-active' : ''}" onclick="handleToggleSimWorkingLine('DAY', '${lid}')" title="Bấm để bật/tắt Line ${lid} ca Ngày">
                      ${isActive ? '✓ ' : ''}${lid}
                    </span>
                  `;
                }).join('')}
              </div>

              <div style="width: 1px; height: 18px; background: rgba(255, 255, 255, 0.15); margin: 0 0.35rem;"></div>

              <!-- Line Support Selector for Day Shift (Độc lập chọn 1 hoặc nhiều line support) -->
              <div class="sim-support-selector" style="display: inline-flex; align-items: center; gap: 0.3rem; background: rgba(56, 189, 248, 0.08); padding: 0.12rem 0.45rem; border-radius: 6px; border: 1px solid rgba(56, 189, 248, 0.3); white-space: nowrap;">
                <span style="font-size: 0.725rem; font-weight: 800; color: #38bdf8; display: flex; align-items: center; gap: 0.2rem; margin-right: 0.1rem;">
                  🛠️ Line Support:
                </span>
                ${['Support 1', 'Support 2', 'Support 3'].map(spId => {
                  const isSpActive = workingLinesDaySet.has(spId);
                  return `
                    <span class="sim-line-toggle-chip ${isSpActive ? 'is-day-active' : ''}" 
                          onclick="handleToggleSimWorkingLine('DAY', '${spId}')" 
                          title="Bấm để bật/tắt ${spId} ca Ngày"
                          style="padding: 0.15rem 0.45rem; font-size: 0.72rem; font-weight: 800; cursor: pointer;">
                      ${isSpActive ? '✓ ' : ''}${spId}
                    </span>
                  `;
                }).join('')}
              </div>
            </div>

            <!-- Ca Đêm (Night Shift) -->
            <div class="sim-shift-row" style="margin-bottom: 0; padding: 0.25rem 0.6rem; border: 1px solid rgba(255, 255, 255, 0.08); background: rgba(0, 0, 0, 0.25); flex-wrap: nowrap;">
              <span class="sim-shift-badge-night" style="font-weight: 800; min-width: 155px; justify-content: center; padding: 0.2rem 0.5rem; font-size: 0.75rem;" title="Tự động theo lịch Ca/Kíp ngày ${activeAutoSchedule.targetIso}: Ca Đêm là Kíp ${activeAutoSchedule.nightKip}">
                <span>🌙</span>
                <span>CA ĐÊM (10.58h) • Kíp ${activeAutoSchedule.nightKip}</span>
              </span>

              <div class="sim-line-toggle-chips" style="display: inline-flex; align-items: center; gap: 0.35rem; flex-wrap: nowrap;">
                ${activeAssemblyLines.filter(lid => !lid.startsWith('Support')).map(lid => {
                  const isActive = workingLinesNightSet.has(lid);
                  return `
                    <span class="sim-line-toggle-chip ${isActive ? 'is-night-active' : ''}" onclick="handleToggleSimWorkingLine('NIGHT', '${lid}')" title="Bấm để bật/tắt Line ${lid} ca Đêm">
                      ${isActive ? '✓ ' : ''}${lid}
                    </span>
                  `;
                }).join('')}
              </div>

              <div style="width: 1px; height: 18px; background: rgba(255, 255, 255, 0.15); margin: 0 0.35rem;"></div>

              <!-- Line Support Selector for Night Shift (Độc lập chọn 1 hoặc nhiều line support) -->
              <div class="sim-support-selector" style="display: inline-flex; align-items: center; gap: 0.3rem; background: rgba(192, 132, 252, 0.08); padding: 0.12rem 0.45rem; border-radius: 6px; border: 1px solid rgba(192, 132, 252, 0.3); white-space: nowrap;">
                <span style="font-size: 0.725rem; font-weight: 800; color: #c084fc; display: flex; align-items: center; gap: 0.2rem; margin-right: 0.1rem;">
                  🛠️ Line Support:
                </span>
                ${['Support 1', 'Support 2', 'Support 3'].map(spId => {
                  const isSpActive = workingLinesNightSet.has(spId);
                  return `
                    <span class="sim-line-toggle-chip ${isSpActive ? 'is-night-active' : ''}" 
                          onclick="handleToggleSimWorkingLine('NIGHT', '${spId}')" 
                          title="Bấm để bật/tắt ${spId} ca Đêm"
                          style="padding: 0.15rem 0.45rem; font-size: 0.72rem; font-weight: 800; cursor: pointer;">
                      ${isSpActive ? '✓ ' : ''}${spId}
                    </span>
                  `;
                }).join('')}
              </div>
            </div>
          </div>

          <!-- Right Column: Bảng Tổng Hợp Kế Hoạch & Ngắn Gọn Theo Chuyền (Ảnh 2) -->
          <div class="sim-mini-kpis-wrapper" style="display: flex; gap: 0.5rem; align-items: stretch; justify-content: flex-end; flex-shrink: 0; margin-left: auto; flex-wrap: wrap;">
            ${miniSummaryPlanTotalsHtml}
            ${miniSummaryDayHtml}
            ${miniSummaryNightHtml}
          </div>
        </div>

        <!-- 4. SIMULATOR FILTER TOOLBAR (Tối ưu sát lên trên) -->
        <div class="card" style="padding: 0.35rem 0.75rem; margin-bottom: 0.35rem; background: rgba(15, 23, 42, 0.7); border: 1px solid var(--border-glass);">
          <div style="display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 0.5rem;">
            <div style="display: flex; align-items: center; gap: 0.5rem; flex-wrap: wrap; flex: 1;">
              <!-- Stage selector -->
              <div style="display: flex; align-items: center; gap: 0.3rem;">
                <span style="font-size: 0.75rem; font-weight: 700; color: #a78bfa;">🏭 Công Đoạn:</span>
                <select class="select-filter font-mono" style="font-size: 0.775rem; min-width: 130px; padding: 0.2rem 0.45rem;" onchange="handleSimulatorStageFilterChange(this.value)">
                  <option value="ASSEMBLY" ${stageFilter === 'ASSEMBLY' ? 'selected' : ''}>ASSEMBLY</option>
                  <option value="HARD TEST" ${stageFilter === 'HARD TEST' ? 'selected' : ''}>HARD TEST</option>
                  <option value="LONG TEST" ${stageFilter === 'LONG TEST' ? 'selected' : ''}>LONG TEST</option>
                  <option value="TEST ROOM" ${stageFilter === 'TEST ROOM' ? 'selected' : ''}>TEST ROOM</option>
                  <option value="QC" ${stageFilter === 'QC' ? 'selected' : ''}>QC</option>
                  <option value="PKG" ${stageFilter === 'PKG' ? 'selected' : ''}>PKG</option>
                  <option value="COM PKG" ${stageFilter === 'COM PKG' ? 'selected' : ''}>COM PKG</option>
                  <option value="COM PKG AUTO" ${stageFilter === 'COM PKG AUTO' ? 'selected' : ''}>COM PKG AUTO</option>
                  <option value="MB" ${stageFilter === 'MB' ? 'selected' : ''}>MB</option>
                  <option value="ALL" ${stageFilter === 'ALL' ? 'selected' : ''}>Tất Cả Công Đoạn</option>
                </select>
              </div>

              <!-- Plan status selector -->
              <div style="display: flex; align-items: center; gap: 0.3rem;">
                <span style="font-size: 0.75rem; font-weight: 700; color: #f87171;">📊 Kế Hoạch:</span>
                <select class="select-filter font-mono" style="font-size: 0.775rem; min-width: 165px; padding: 0.2rem 0.45rem;" onchange="handleSimulatorPlanStatusFilterChange(this.value)">
                  <option value="GAP_NEGATIVE" ${planStatusFilter === 'GAP_NEGATIVE' ? 'selected' : ''}>Đang Thiếu Hụt (Gap &lt; 0)</option>
                  <option value="ALL" ${planStatusFilter === 'ALL' ? 'selected' : ''}>Tất Cả Model</option>
                </select>
              </div>

              <!-- Group Model selector -->
              <div style="display: flex; align-items: center; gap: 0.3rem;">
                <span style="font-size: 0.75rem; font-weight: 700; color: #60a5fa;">🏷️ Group Model:</span>
                <select class="select-filter font-mono" style="font-size: 0.775rem; min-width: 160px; padding: 0.2rem 0.45rem;" onchange="handleSimulatorGroupFilterChange(this.value)">
                  <option value="ALL" ${groupFilter === 'ALL' ? 'selected' : ''}>Tất cả Group Model (${allGroups.length})</option>
                  ${allGroups.map(g => `<option value="${g.group}" ${groupFilter === g.group ? 'selected' : ''}>${g.group}</option>`).join('')}
                </select>
              </div>

              <!-- Quick Search Input -->
              <div class="search-box" style="min-width: 170px; flex: 1;">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>
                <input id="simTableSearchInput" type="text" class="search-input" placeholder="Tìm theo Model hoặc Mã 1C..." value="${searchVal}" oninput="handleSimulatorSearch(this.value)" style="padding: 0.2rem 0.5rem 0.2rem 1.8rem; font-size: 0.775rem;">
              </div>
            </div>

            <div style="display: flex; align-items: center; gap: 0.45rem;">
              <button type="button" class="btn btn-secondary" onclick="handleResetSimulatorOptimalLines()" style="padding: 0.25rem 0.65rem; font-size: 0.725rem; display: inline-flex; align-items: center; gap: 0.3rem; color: #34d399; border-color: rgba(16, 185, 129, 0.4);" title="Khôi phục lại toàn bộ Line đề xuất tối ưu nhất của hệ thống">
                <span>↺ Đặt lại tất cả Line tối ưu</span>
              </button>
            </div>
          </div>
        </div>

        <!-- 5. MAIN SCHEDULE & SIMULATION TABLE (THEO FORMAT 13 CỘT CHUẨN BẢNG 2) -->
        <div class="sim-table-wrap">
          <div class="sim-table-header" style="padding: 0.4rem 0.75rem;">
            <div style="display: flex; align-items: center; gap: 0.5rem; flex-wrap: wrap;">
              <span style="font-weight: 800; color: #38bdf8; font-size: 0.85rem;">
                📋 TIẾN ĐỘ SẢN LƯỢNG &amp; ĐỀ XUẤT LINE TẢI CHUYỀN (THEO BẢNG 2)
              </span>
              ${renderSimPlanActionButtonsHtml(plannerName, simHistoryCount)}
            </div>
            <div style="display: flex; align-items: center; gap: 0.45rem; flex-wrap: wrap;">
              <button type="button" class="sim-btn-export-sheet" onclick="handleExportCapacityScheduleGoogleSheet()" title="Xuất file CSV chuẩn UTF-8 tương thích Google Sheets &amp; Excel theo định dạng 29 cột kèm Date Plan, Shift Plan, Ghi Chú &amp; Âm Từ Ngày / Ca">
                <span>📥 Xuất Google Sheets (CSV)</span>
              </button>
              <button type="button" class="sim-btn-copy-sheet" onclick="handleCopyCapacityScheduleClipboard()" title="Sao chép toàn bộ bảng điều độ 29 cột kèm Date Plan, Shift Plan, Ghi Chú &amp; Âm Từ Ngày / Ca để dán ngay (Ctrl+V) vào Google Sheets">
                <span>📋 Copy Cho Google Sheet</span>
              </button>
              <button type="button" class="btn btn-secondary" onclick="handleOpenLineSequenceModal()" style="padding: 0.25rem 0.55rem; font-size: 0.725rem; color: #fbbf24; border-color: rgba(251, 191, 36, 0.4); display: inline-flex; align-items: center; gap: 0.3rem;" title="Xem bảng phân bổ thứ tự sản xuất chi tiết gom theo từng Chuyền">
                <span>📑 Thứ Tự Theo Chuyền</span>
              </button>
              <span style="font-size: 0.725rem; color: var(--text-muted); margin-left: 0.2rem;">
                Đang hiển thị <strong>${scheduleItems.length}</strong> Model
              </span>
            </div>
          </div>

          <!-- BANNER THÔNG BÁO KẾ HOẠCH MỚI VỪA HOÀN THÀNH TỪ USER KHÁC (REAL-TIME SYNC) -->
          ${renderSimNewPlanBannerHtml()}
          ${renderCumNegPriorityBannerHtml(asmGate, 'ASSEMBLY')}

          <div id="simTableScrollWrapper" style="overflow-x: auto; max-height: calc(100vh - 270px);">
            <table class="sim-table" style="width: 100%; border-collapse: separate; border-spacing: 0;">
              <thead>
                <!-- HÀNG 0: TỔNG CHI TIẾT THEO TỪNG CỘT (STICKY TOP: 0) -->
                <tr class="sim-sticky-totals-row">
                  <th class="sticky-sim-stt"></th>
                  <th class="sticky-sim-stage"></th>
                  <th class="sticky-sim-workcell"></th>
                  <th class="sticky-sim-group" style="text-align: center; color: #fbbf24; font-size: 0.725rem; font-weight: 700; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; padding: 0.35rem 0.25rem;" title="Người lập Plan: ${plannerName}">
                    👤 ${plannerName}
                  </th>
                  <th class="sticky-sim-model" style="text-align: right; color: #f8fafc; font-size: 0.85rem; font-weight: 800; padding: 0.35rem 0.65rem;">
                    Tổng Cộng :
                  </th>
                  <th class="font-mono" style="text-align: right; color: #60a5fa; font-size: 0.85rem; font-weight: 800; padding: 0.35rem 0.45rem;">
                    ${grandPlan.toLocaleString('vi-VN')}
                  </th>
                  <th class="font-mono" style="text-align: right; color: #34d399; font-size: 0.85rem; font-weight: 800; padding: 0.35rem 0.45rem;">
                    ${grandFact.toLocaleString('vi-VN')}
                  </th>
                  <th class="font-mono" style="text-align: right; font-size: 0.85rem; font-weight: 800; padding: 0.35rem 0.45rem; ${grandGap < 0 ? 'color: var(--danger);' : grandGap > 0 ? 'color: var(--success);' : 'color: var(--text-muted);'}">
                    ${grandGap !== 0 ? (grandGap > 0 ? '+' : '') + grandGap.toLocaleString('vi-VN') : '0'}
                  </th>
                  <th style="padding: 0.35rem 0.35rem;"></th>
                  <th style="padding: 0.35rem 0.35rem;"></th>
                  <th style="padding: 0.35rem 0.35rem;"></th>
                  <th class="font-mono" style="text-align: right; color: #fbbf24; font-size: 0.85rem; font-weight: 800; padding: 0.35rem 0.45rem;">
                    ${grandStdHours.toFixed(1)}
                  </th>
                  <!-- Cụm Ca Ngày -->
                  <th style="padding: 0.35rem 0.25rem;"></th>
                  <th style="padding: 0.35rem 0.25rem;"></th>
                  <th style="padding: 0.35rem 0.25rem;"></th>
                  <th style="padding: 0.35rem 0.25rem;"></th>
                  <th class="font-mono" style="text-align: right; color: #38bdf8; font-size: 0.85rem; font-weight: 800; padding: 0.35rem 0.45rem;">
                    ${grandActualHoursDay > 0 ? grandActualHoursDay.toFixed(1) : ''}
                  </th>
                  <th class="font-mono" style="text-align: right; color: #fbbf24; font-size: 0.85rem; font-weight: 800; padding: 0.35rem 0.45rem;">
                    ${grandDayAvailHours > 0 ? grandDayAvailHours.toFixed(2) : ''}
                  </th>
                  <th class="font-mono" style="text-align: right; color: #38bdf8; font-size: 0.85rem; font-weight: 800; padding: 0.35rem 0.45rem;">
                    ${grandPlanDay > 0 ? grandPlanDay.toLocaleString('vi-VN') : ''}
                  </th>
                  <th class="font-mono" style="text-align: right; color: #34d399; font-size: 0.85rem; font-weight: 800; padding: 0.35rem 0.45rem;" title="Tổng Fact Thực Tế Ca Ngày">
                    ${grandFactDay > 0 ? grandFactDay.toLocaleString('vi-VN') : (grandPlanDay > 0 ? '0' : '')}
                  </th>
                  <th class="font-mono" style="text-align: right; color: #f87171; font-size: 0.85rem; font-weight: 800; padding: 0.35rem 0.45rem;">
                    ${grandNightShortage > 0 ? '-' + grandNightShortage.toLocaleString('vi-VN') : ''}
                  </th>
                  <!-- Cụm Ca Đêm -->
                  <th style="padding: 0.35rem 0.25rem;"></th>
                  <th style="padding: 0.35rem 0.25rem;"></th>
                  <th style="padding: 0.35rem 0.25rem;"></th>
                  <th style="padding: 0.35rem 0.25rem;"></th>
                  <th class="font-mono" style="text-align: right; color: #c084fc; font-size: 0.85rem; font-weight: 800; padding: 0.35rem 0.45rem;">
                    ${grandActualHoursNight > 0 ? grandActualHoursNight.toFixed(1) : ''}
                  </th>
                  <th class="font-mono" style="text-align: right; color: #fbbf24; font-size: 0.85rem; font-weight: 800; padding: 0.35rem 0.45rem;">
                    ${grandNightAvailHours > 0 ? grandNightAvailHours.toFixed(2) : ''}
                  </th>
                  <th class="font-mono" style="text-align: right; color: #c084fc; font-size: 0.85rem; font-weight: 800; padding: 0.35rem 0.45rem;">
                    ${grandPlanNight > 0 ? grandPlanNight.toLocaleString('vi-VN') : ''}
                  </th>
                  <th class="font-mono" style="text-align: right; color: #34d399; font-size: 0.85rem; font-weight: 800; padding: 0.35rem 0.45rem;" title="Tổng Fact Thực Tế Ca Đêm">
                    ${grandFactNight > 0 ? grandFactNight.toLocaleString('vi-VN') : (grandPlanNight > 0 ? '0' : '')}
                  </th>
                  <th class="font-mono" style="text-align: right; color: #f87171; font-size: 0.85rem; font-weight: 800; padding: 0.35rem 0.45rem;">
                    ${grandFinalShortage > 0 ? '-' + grandFinalShortage.toLocaleString('vi-VN') : ''}
                  </th>
                  <th style="padding: 0.35rem 0.25rem;"></th>
                  <th style="padding: 0.35rem 0.25rem;"></th>
                  <th style="padding: 0.35rem 0.25rem;"></th>
                </tr>

                <!-- HÀNG 1: TIÊU ĐỀ 32 CỘT (STICKY TOP: 36px) VỚI TEXT WRAPPING GỌN GÀNG -->
                <tr class="sim-header-titles">
                  <th class="sticky-sim-stt" style="text-align: center; width: 45px;">STT</th>
                  <th class="sticky-sim-stage" style="text-align: center; width: 95px;">Công Đoạn</th>
                  <th class="sticky-sim-workcell" style="text-align: center; width: 80px;">Workcell</th>
                  <th class="sticky-sim-group" style="text-align: left; width: 140px;">Group Model</th>
                  <th class="sticky-sim-model" style="text-align: left; min-width: 300px;">Mã Model (1C)</th>
                  <th style="text-align: right; min-width: 65px; color: #60a5fa; padding: 0.35rem 0.35rem;">Kế Hoạch</th>
                  <th style="text-align: right; min-width: 65px; color: #34d399; padding: 0.35rem 0.35rem;">Thực Tế</th>
                  <th style="text-align: right; min-width: 65px; padding: 0.35rem 0.35rem;">Chênh Lệch</th>
                  <th style="text-align: center; min-width: 90px; color: #38bdf8; padding: 0.35rem 0.35rem;" title="Ngày kế hoạch hiện tại; nếu hôm nay không có Plan hoặc đã chạy đủ Plan (âm do ngày cũ) mặc định là Âm luỹ kế">Date Plan</th>
                  <th style="text-align: center; min-width: 78px; color: #a78bfa; padding: 0.35rem 0.35rem;" title="Ca sản xuất trong ngày hiện tại mà Thực tế chưa chạy đủ Plan (Ngày / Đêm)">Shift Plan</th>
                  <th style="text-align: center; min-width: 65px; padding: 0.35rem 0.25rem;">Cycle Time<br>TC</th>
                  <th style="text-align: right; min-width: 75px; color: #fbbf24; padding: 0.35rem 0.25rem;">Tổng TG<br>Tiêu Chuẩn</th>
                  <!-- Cụm Ca Ngày -->
                  <th style="text-align: center; min-width: 60px; color: #cbd5e1; padding: 0.35rem 0.25rem;">Ca Làm<br>Việc</th>
                  <th style="text-align: center; min-width: 65px; color: #38bdf8; padding: 0.35rem 0.25rem;">Line SX</th>
                  <th style="text-align: center; min-width: 50px; color: #38bdf8; padding: 0.35rem 0.25rem;">Thứ Tự<br>SX</th>
                  <th style="text-align: center; min-width: 58px; padding: 0.35rem 0.25rem;">PF %</th>
                  <th style="text-align: right; min-width: 80px; color: #38bdf8; padding: 0.35rem 0.25rem;">Tổng TG Cần<br>Thực Tế 1</th>
                  <th style="text-align: right; min-width: 75px; color: #fbbf24; padding: 0.35rem 0.25rem;">Tổng TG Có<br>Ca Ngày</th>
                  <th style="text-align: right; min-width: 78px; color: #38bdf8; padding: 0.35rem 0.25rem;">Plan<br>Ca Ngày</th>
                  <th style="text-align: right; min-width: 78px; color: #34d399; padding: 0.35rem 0.25rem;">Fact<br>Ca Ngày</th>
                  <th style="text-align: right; min-width: 85px; color: #f87171; padding: 0.35rem 0.25rem;">Kế hoạch Còn<br>Thiếu Ca Đêm</th>
                  <!-- Cụm Ca Đêm -->
                  <th style="text-align: center; min-width: 60px; color: #c084fc; padding: 0.35rem 0.25rem;">Ca Làm<br>Việc</th>
                  <th style="text-align: center; min-width: 65px; color: #c084fc; padding: 0.35rem 0.25rem;">Line SX</th>
                  <th style="text-align: center; min-width: 50px; color: #c084fc; padding: 0.35rem 0.25rem;">Thứ Tự<br>SX</th>
                  <th style="text-align: center; min-width: 58px; padding: 0.35rem 0.25rem;">PF %</th>
                  <th style="text-align: right; min-width: 80px; color: #c084fc; padding: 0.35rem 0.25rem;">Tổng TG Cần<br>Thực Tế 2</th>
                  <th style="text-align: right; min-width: 75px; color: #fbbf24; padding: 0.35rem 0.25rem;">Tổng TG Có<br>Ca Đêm</th>
                  <th style="text-align: right; min-width: 78px; color: #c084fc; padding: 0.35rem 0.25rem;">Plan<br>Ca Đêm</th>
                  <th style="text-align: right; min-width: 78px; color: #34d399; padding: 0.35rem 0.25rem;">Fact<br>Ca Đêm</th>
                  <th style="text-align: right; min-width: 85px; color: #f87171; padding: 0.35rem 0.25rem;">Kế hoạch Còn<br>Thiếu Tổng</th>
                  <th style="text-align: left; min-width: 140px; color: #e2e8f0; padding: 0.35rem 0.35rem;">Ghi Chú</th>
                  <th style="text-align: center; min-width: 132px; color: #fbbf24; padding: 0.35rem 0.35rem;" title="Truy xuất ngày và ca sản xuất (Ngày / Đêm) bắt đầu bị âm cho các Model Âm luỹ kế">Âm Từ<br>Ngày / Ca</th>
                  <th style="text-align: center; min-width: 102px; color: #34d399; padding: 0.35rem 0.35rem;" title="Bấm để mở ngay tab WIP Control và lọc đúng Model này theo công đoạn">Check WIP</th>
                </tr>
              </thead>
              <tbody>
                ${tableRowsHtml.length > 0 ? tableRowsHtml : `
                  <tr>
                    <td colspan="33" style="text-align: center; padding: 3rem; color: var(--text-muted);">
                      <div style="font-size: 1.5rem; margin-bottom: 0.5rem;">🔍</div>
                      <div style="font-weight: 700; color: #f8fafc;">Không tìm thấy Model nào theo tiêu chí lọc hiện tại</div>
                    </td>
                  </tr>
                `}
              </tbody>
            </table>
          </div>
        </div>
      </div>


      </div>
      <!-- Datalist for Assembly Line input autocomplete -->
      <datalist id="assemblyLinesList">
        <option value="1A">Line 1A</option>
        <option value="2A">Line 2A</option>
        <option value="1B">Line 1B</option>
        <option value="2B">Line 2B</option>
        <option value="1C">Line 1C</option>
        <option value="2C">Line 2C</option>
        <option value="1D">Line 1D</option>
        <option value="2D">Line 2D</option>
        <option value="3A">Line 3A</option>
        <option value="3B">Line 3B</option>
        <option value="3C">Line 3C</option>
        <option value="3D">Line 3D</option>
        <option value="Support 1">Line Support 1</option>
        <option value="Support 2">Line Support 2</option>
        <option value="Support 3">Line Support 3</option>
        <option value="NONE">Hủy xếp Line (NONE)</option>
      </datalist>
    `;
  }

  /**
   * RESOLVE HARDTEST ITEM CAPACITY & NORMS (ĐỒNG BỘ CHUẨN ASSEMBLY)
   * Ánh xạ chính xác từng mã 1C trong Bảng 2 sang bảng định mức Test Block & Cycle Time
   */
  function resolveHardtestItemCapacity(it, htData) {
    const htItems = (htData && htData.items) ? htData.items : [];
    const p1c = (it.productName1C || '').toLowerCase().trim();
    const model = (it.model || '').toLowerCase().trim();
    const stage = (it.stage || '').toUpperCase().trim();
    const cleanModel = model.replace(/\(.*?\)/g, '').replace(/white|black/gi, '').replace(/\s+/g, ' ').trim();
    const regionStr = p1c + ' ' + model;
    const is9xx = /\b9xx\b|9au|9sa|915|_9xx|9na|ula\b/.test(regionStr);
    const is8xx = /\b8xx\b|8eu|868|_8xx|ueu\b/.test(regionStr);
    const mv = model.match(/\bv(\d+)\b/i);

    function bandBonus(c) {
      const cb = (c.board || '').toLowerCase();
      const cHas9 = /9xx|9[a-z]{2}|ula/.test(cb);
      const cHas8 = /8xx|8[хx]{2}|868|ueu/.test(cb);
      if (is9xx && cHas9) return 20;
      if (is8xx && cHas8) return 20;
      if (is9xx && cHas8) return -5;
      if (is8xx && cHas9) return -5;
      return 0;
    }

    let match = null;
    let bestScore = -Infinity;

    for (const c of htItems) {
      const cStage = (c.stage || '').toUpperCase().trim();
      const stageScore = (cStage === stage) ? 10000 : 0;
      const bCode = (c.board || '').toLowerCase().trim();
      const bNoBr = bCode.replace(/\[.*?\]/g, '').replace(/\(.*?\)/g, '').trim();
      const bCore = bNoBr.replace(/_*dip\d*$/i, '').replace(/_+$/, '').trim();
      let matchScore = 0;

      // 1. Ưu tiên khớp chính xác theo Công Đoạn + Mã Bo Mạch
      if (p1c && bCode && p1c.includes(bCode)) {
        matchScore = 5000 + bCode.length;
      } else if (p1c && bNoBr.length > 5 && p1c.includes(bNoBr)) {
        matchScore = 4500 + bNoBr.length;
      } else if (p1c && bCore.length >= 8 && p1c.includes(bCore)) {
        matchScore = 4000 + bCore.length;
      } else if (cleanModel) {
        // 2. Khớp theo Group / AltGroup ưu tiên đúng tuyệt đối hoặc tên dài cụ thể hơn (vd DoorProtect Plus > DoorProtect)
        const grps = [c.group, c.altGroup].map(x => (x || '').toLowerCase().trim()).filter(Boolean);
        for (const cg of grps) {
          if (cg === cleanModel) {
            matchScore = Math.max(matchScore, 3000 + cg.length * 10);
          } else if (cleanModel.startsWith(cg + ' ') || cleanModel === cg) {
            matchScore = Math.max(matchScore, 2200 + cg.length * 10);
          } else if (cg.startsWith(cleanModel + ' ')) {
            matchScore = Math.max(matchScore, 1800 + cleanModel.length * 10);
          } else if (cleanModel.includes(cg) || cg.includes(cleanModel)) {
            matchScore = Math.max(matchScore, 1000 + Math.min(cg.length, cleanModel.length) * 10);
          }
        }
        if (mv && bCode.includes('v' + mv[1])) matchScore += 30;
      }

      if (matchScore <= 0) continue;
      const totalScore = stageScore + matchScore + bandBonus(c);
      if (totalScore > bestScore) {
        bestScore = totalScore;
        match = c;
      }
    }

    const ctNorm = (match && match.ctNorm > 0) ? match.ctNorm : 60;
    const ctActual = (match && match.ctActual > 0) ? match.ctActual : ctNorm;
    const tbQty = (match && match.tbQty > 0) ? match.tbQty : 2;
    const board = (match && match.board) ? match.board : (it.productName1C || it.model);
    const normGroup = (match && match.group) ? match.group : it.model;
    const fttPct = (match && match.fttPct != null) ? match.fttPct : 95.0;
    const dtTotalPct = (match && match.dtTotalPct != null) ? match.dtTotalPct : 5.0;
    const isShared = Boolean(match && match.isShared);
    const note = (match && match.note) ? match.note : (isShared ? 'Dùng Chung' : 'Riêng');
    const poolId = match
      ? (match.poolId || `ht_pool_solo_${match.id || match.rowIdx || board}`)
      : `ht_pool_fallback_${stage}_${(normGroup || board).toLowerCase().trim()}`;

    return {
      ctNorm,
      ctActual,
      availTb: tbQty,
      board,
      normGroup,
      fttPct,
      dtTotalPct,
      isShared,
      note,
      poolId,
      match
    };
  }

  /**
   * PHÂN BỔ TEST BLOCK & CÔNG SUẤT THEO CA (10.83h NGÀY / 10.58h ĐÊM) CÓ KHỐNG CHẾ NHÓM "DÙNG CHUNG"
   * Đảm bảo tổng Số Test Block Dùng trong 1 ca của các Model cùng pool <= TB Sẵn Có.
   */
  function allocateHardtestShiftPool(priorityRows, shiftCfg) {
    const {
      shiftSide,
      shiftHours,
      shiftSeconds,
      manualTbMap,
      legacyManualTbMap,
      manualManMap,
      legacyManualManMap,
      manualPlanMap,
      getTargetQty
    } = shiftCfg;

    const poolUsage = {};
    const metaByRow = new Map();

    priorityRows.forEach(r => {
      const targetQty = getTargetQty(r);
      const capa1TB = (r.ctMachineWithFttDt > 0 && shiftSeconds > 0) ? (shiftSeconds / r.ctMachineWithFttDt) : 0;
      const tbOverrideRaw = manualTbMap[r.rowId] !== undefined
        ? manualTbMap[r.rowId]
        : (legacyManualTbMap ? legacyManualTbMap[r.rowId] : undefined);
      const hasTbOverride = tbOverrideRaw !== undefined;
      const planOverrideRaw = manualPlanMap ? manualPlanMap[r.rowId] : undefined;
      const hasPlanOverride = planOverrideRaw !== undefined && !isNaN(planOverrideRaw) && Number(planOverrideRaw) >= 0;
      const manOverrideRaw = manualManMap[r.rowId] !== undefined
        ? manualManMap[r.rowId]
        : (legacyManualManMap ? legacyManualManMap[r.rowId] : undefined);
      const hasManOverride = manOverrideRaw !== undefined;

      if (!poolUsage[r.poolId]) {
        poolUsage[r.poolId] = { usedTb: 0, availTb: r.availTb, peerCount: 0 };
      }
      if (targetQty > 0 || hasTbOverride || hasPlanOverride) {
        poolUsage[r.poolId].peerCount += 1;
      }

      metaByRow.set(r.rowId, {
        targetQty,
        capa1TB,
        tbOverrideRaw,
        hasTbOverride,
        planOverrideRaw,
        hasPlanOverride,
        manOverrideRaw,
        hasManOverride,
        tbUsed: 0
      });
    });

    // Pass 1: Ưu tiên giữ các dòng đã nhập tay Số TB hoặc Output Plan
    priorityRows.forEach(r => {
      const m = metaByRow.get(r.rowId);
      const pool = poolUsage[r.poolId];
      if (m.hasTbOverride) {
        m.tbUsed = Math.max(0, parseInt(m.tbOverrideRaw, 10) || 0);
        pool.usedTb += m.tbUsed;
      } else if (m.hasPlanOverride) {
        const planVal = Math.max(0, Number(m.planOverrideRaw) || 0);
        const remPool = Math.max(0, r.availTb - pool.usedTb);
        const reqForPlan = (planVal > 0 && m.capa1TB > 0) ? Math.ceil(planVal / m.capa1TB) : 0;
        m.tbUsed = Math.min(remPool, reqForPlan);
        pool.usedTb += m.tbUsed;
      }
    });

    // Pass 2: Tự động chia phần TB còn lại của pool cho các Model theo thứ tự ưu tiên (Thứ tự SX 1, 2, 3... nếu có)
    const pass2Rows = [...priorityRows].sort((a, b) => {
      const seqA = shiftSide === 'DAY' ? (a.seqDayNum ?? Infinity) : (a.seqNightNum ?? Infinity);
      const seqB = shiftSide === 'DAY' ? (b.seqDayNum ?? Infinity) : (b.seqNightNum ?? Infinity);
      if (seqA !== seqB) return seqA - seqB;
      return 0;
    });
    pass2Rows.forEach(r => {
      const m = metaByRow.get(r.rowId);
      if (m.hasTbOverride || m.hasPlanOverride) return;
      const pool = poolUsage[r.poolId];
      const remPool = Math.max(0, r.availTb - pool.usedTb);
      const idealTb = (m.targetQty > 0 && m.capa1TB > 0) ? Math.ceil(m.targetQty / m.capa1TB) : 0;
      m.tbUsed = Math.min(remPool, idealTb);
      pool.usedTb += m.tbUsed;
    });

    priorityRows.forEach(r => {
      const m = metaByRow.get(r.rowId);
      const pool = poolUsage[r.poolId];
      const output = m.hasPlanOverride
        ? Math.max(0, Number(m.planOverrideRaw) || 0)
        : ((m.targetQty > 0 && m.tbUsed > 0 && m.capa1TB > 0)
            ? Math.min(m.targetQty, Math.floor(m.tbUsed * m.capa1TB))
            : 0);
      const actualHours = (output > 0 && r.ctMachineWithFttDt > 0)
        ? (output * r.ctMachineWithFttDt) / 3600
        : 0;
      const manUsed = m.hasManOverride
        ? Math.max(0, parseInt(m.manOverrideRaw, 10) || 0)
        : (m.tbUsed > 0 ? Math.ceil(m.tbUsed / 2.0) : 0);
      const maxOutputAtTb = (m.tbUsed > 0 && m.capa1TB > 0) ? Math.floor(m.tbUsed * m.capa1TB) : 0;
      const isShiftCapOver = m.hasPlanOverride && (
        actualHours > (m.tbUsed * shiftHours) + 0.02 ||
        (m.tbUsed === 0 && output > 0) ||
        output > maxOutputAtTb
      );
      const isPoolTbOver = pool.usedTb > r.availTb;
      const isRowTbOver = (m.tbUsed > r.availTb) || (m.tbUsed > 0 && isPoolTbOver);

      if (shiftSide === 'DAY') {
        r.manualTbDay = m.tbUsed;
        r.manualManDay = manUsed;
        r.hasDayTbOverride = m.hasTbOverride;
        r.hasDayManOverride = m.hasManOverride;
        r.hasDayPlanOverride = m.hasPlanOverride;
        r.dayOutput = output;
        r.dayActualHours = actualHours;
        r.nightShortage = Math.max(0, m.targetQty - output);
        r.poolDayUsedTb = pool.usedTb;
        r.poolDayPeerCount = pool.peerCount;
        r.isPoolDayTbOver = isPoolTbOver;
        r.isDayTbOver = isRowTbOver;
        r.isDayShiftCapOver = isShiftCapOver;
        r.uphDay = (r.ctMachineWithFttDt > 0 && m.tbUsed > 0) ? ((3600.0 * m.tbUsed) / r.ctMachineWithFttDt) : 0;
      } else {
        r.manualTbNight = m.tbUsed;
        r.manualManNight = manUsed;
        r.hasNightTbOverride = m.hasTbOverride;
        r.hasNightManOverride = m.hasManOverride;
        r.hasNightPlanOverride = m.hasPlanOverride;
        r.nightOutput = output;
        r.nightActualHours = actualHours;
        r.finalShortage = Math.max(0, m.targetQty - output);
        r.poolNightUsedTb = pool.usedTb;
        r.poolNightPeerCount = pool.peerCount;
        r.isPoolNightTbOver = isPoolTbOver;
        r.isNightTbOver = isRowTbOver;
        r.isNightShiftCapOver = isShiftCapOver;
        r.uphNight = (r.ctMachineWithFttDt > 0 && m.tbUsed > 0) ? ((3600.0 * m.tbUsed) / r.ctMachineWithFttDt) : 0;
      }
    });
  }

  /**
   * RENDER HARDTEST CAPACITY SIMULATOR (GIẢ LẬP TẢI TEST BLOCK & NHÂN LỰC TOÀN CỤM TOTAL HARDTEST)
   * Đồng bộ 100% kiến trúc với công đoạn Assembly: Lấy dữ liệu thực tế từng mã 1C từ Bảng 2
   */
  function renderHardtestCapacitySimulator(htData, items, shiftHours) {
    if (!window.AppStore) return '';

    ensureSimPlanDraftRestored();

    const _defHtWeek = (window.AppStore && window.AppStore.getFactoryWeekRange) ? window.AppStore.getFactoryWeekRange() : null;
    const simFromDate = window.AppStore.hardtestSimFromDate || window.AppStore.simFromDate || window.AppStore.fromDate || (_defHtWeek ? _defHtWeek.fromDate : '2026-11-05');
    const simToDate = window.AppStore.hardtestSimToDate || window.AppStore.simToDate || window.AppStore.toDate || (_defHtWeek ? _defHtWeek.toDate : '2026-11-05');
    const simShiftType = 'FULL_DAY'; // Mặc định Ca Ngày (10.83h) + Ca Đêm (10.58h) song song
    const statusFilter = window.AppStore.hardtestSimStatusFilter || 'GAP_NEGATIVE'; // 'GAP_NEGATIVE' | 'GAP_POSITIVE' | 'HAS_PLAN' | 'ALL' | 'SHORTAGE'
    const groupFilter = window.AppStore.hardtestSimGroupFilter || 'ALL';
    const stageSubFilter = window.AppStore.hardtestSimStageFilter || 'ALL';
    const searchVal = (window.AppStore.hardtestSimSearchVal || '').trim().toLowerCase();

    const plannerName = getSimPlannerName();
    const simHistoryCount = getSimHistoryCount();
    let simTargetDate = window.AppStore.hardtestSimTargetDate || window.AppStore.simTargetDate || simToDate;
    if (simFromDate && simToDate) {
      const fromIso = (window.AppStore && window.AppStore.toISODate) ? window.AppStore.toISODate(simFromDate) : simFromDate;
      const toIso = (window.AppStore && window.AppStore.toISODate) ? window.AppStore.toISODate(simToDate) : simToDate;
      const targetIso = (window.AppStore && window.AppStore.toISODate) ? window.AppStore.toISODate(simTargetDate) : simTargetDate;
      if (targetIso < fromIso || targetIso > toIso) {
        simTargetDate = simToDate;
        window.AppStore.hardtestSimTargetDate = simTargetDate;
      }
    }
    const todayPlanRef = getTodayPlanReference(simTargetDate);

    // 2. Query Master Schedule from Bảng 2 data source (Total Hardtest cluster)
    const targetStageFilter = (stageSubFilter === 'ALL') ? 'TOTAL_HARDTEST' : stageSubFilter;
    const schedule = window.AppStore.getDetailedSchedule({
      fromDate: simFromDate,
      toDate: simToDate,
      shiftFilter: 'ALL',
      stageFilter: targetStageFilter,
      modelFilter: groupFilter === 'ALL' ? 'ALL' : groupFilter,
      planStatusFilter: 'ALL', // Query tất cả để áp dụng override và filter
      search1C: searchVal,
      selectedDates: window.AppStore.getActiveSelectedDates ? window.AppStore.getActiveSelectedDates(simFromDate, simToDate) : null
    });
    const scheduleItems = schedule.items || [];

    // 3. Determine shift duration & seconds (Tổng thể cho Đề xuất TB Cần + tách Ca Ngày / Ca Đêm song song)
    let daysCount = 5;
    if (window.AppStore.getDatesInRange) {
      const dArr = window.AppStore.getDatesInRange(simFromDate, simToDate);
      if (dArr && dArr.length > 0) daysCount = dArr.length;
    }

    let shiftDurationHours = 21.41;
    let shiftDurationSeconds = 77076;
    if (simShiftType === 'DAY') {
      shiftDurationHours = 10.83;
      shiftDurationSeconds = 38988;
    } else if (simShiftType === 'NIGHT') {
      shiftDurationHours = 10.58;
      shiftDurationSeconds = 38088;
    } else if (simShiftType === 'RANGE') {
      shiftDurationHours = 21.41 * daysCount;
      shiftDurationSeconds = 77076 * daysCount;
    }

    const daysMultiplier = (simShiftType === 'RANGE') ? daysCount : 1;
    const dayShiftHours = (simShiftType === 'NIGHT') ? 0 : (10.83 * daysMultiplier);
    const dayShiftSeconds = (simShiftType === 'NIGHT') ? 0 : (38988 * daysMultiplier);
    const nightShiftHours = (simShiftType === 'DAY') ? 0 : (10.58 * daysMultiplier);
    const nightShiftSeconds = (simShiftType === 'DAY') ? 0 : (38088 * daysMultiplier);

    if (!window.AppStore.hardtestPlanOverrides) window.AppStore.hardtestPlanOverrides = {};
    if (!window.AppStore.hardtestManualTbDay) window.AppStore.hardtestManualTbDay = {};
    if (!window.AppStore.hardtestManualManDay) window.AppStore.hardtestManualManDay = {};
    if (!window.AppStore.hardtestManualPlanDay) window.AppStore.hardtestManualPlanDay = {};
    if (!window.AppStore.hardtestManualTbNight) window.AppStore.hardtestManualTbNight = {};
    if (!window.AppStore.hardtestManualManNight) window.AppStore.hardtestManualManNight = {};
    if (!window.AppStore.hardtestManualPlanNight) window.AppStore.hardtestManualPlanNight = {};
    if (!window.AppStore.hardtestManualTb) window.AppStore.hardtestManualTb = {};
    if (!window.AppStore.hardtestManualMan) window.AppStore.hardtestManualMan = {};
    if (!window.AppStore.hardtestManualSeqsDay) window.AppStore.hardtestManualSeqsDay = {};
    if (!window.AppStore.hardtestManualSeqsNight) window.AppStore.hardtestManualSeqsNight = {};

    let grandAvailTb = 0;

    // 4. Map each 1C schedule item from Bảng 2 to its capacity norm & shared TB pool metadata
    let processedRows = scheduleItems.map((it, idx) => {
      const itWc = it.workcell || it.factory || (window.AppStore && window.AppStore.getItemWorkcell ? window.AppStore.getItemWorkcell(it) : 'WCB');
      const wcSuffix = (window.AppStore && window.AppStore.appVersion === 'V01') ? `___${itWc}` : '';
      const rowId = it.id ? `${it.id}${wcSuffix}` : `${it.stage}___${it.model}___${it.productName1C}${wcSuffix}`;
      const stage = it.stage;
      const group = it.model;
      const model1c = it.productName1C || '';

      const cap = resolveHardtestItemCapacity(it, htData);
      const board = cap.board;
      const normGroup = cap.normGroup;
      const ctNorm = cap.ctNorm;
      const ctActual = cap.ctActual;
      const fttPct = (cap.fttPct != null) ? cap.fttPct : 100.0;
      const dtTotalPct = (cap.dtTotalPct != null) ? cap.dtTotalPct : 0.0;
      const availTb = cap.availTb;
      grandAvailTb += availTb;

      const defaultPlan = it.cumPlanQty || 0;
      const defaultFact = it.cumFactQty || 0;
      const defaultGap = it.cumGapQty || 0;

      // Kế Hoạch (Plan) giữ số mặc định, không cho phép sửa trực tiếp
      const hasPlanOverride = false;
      const planQty = defaultPlan;
      const factQty = defaultFact;
      const gapQty = defaultGap;

      const seqDay = (window.AppStore.hardtestManualSeqsDay && window.AppStore.hardtestManualSeqsDay[rowId]) || '';
      const mSeqDay = (seqDay || '').match(/\d+/);
      const seqDayNum = mSeqDay ? parseInt(mSeqDay[0], 10) : Infinity;

      const seqNight = (window.AppStore.hardtestManualSeqsNight && window.AppStore.hardtestManualSeqsNight[rowId]) || '';
      const mSeqNight = (seqNight || '').match(/\d+/);
      const seqNightNum = mSeqNight ? parseInt(mSeqNight[0], 10) : Infinity;

      const planMeta = resolvePlanDateAndShiftMeta(it, gapQty, todayPlanRef, 'ALL');
      const cumNegOriginMeta = planMeta.isCumNegative
        ? resolveAccumulatedNegativeOrigin(it, 'ALL')
        : { originDate: '', originShift: '', label: '--', tooltip: '' };

      // Khối lượng cần giải quyết: nếu thiếu hụt thì tính theo lượng thiếu, ngược lại tính theo plan
      const targetQty = (gapQty < 0) ? Math.abs(gapQty) : planQty;

      // Giờ máy cần tiêu chuẩn: KHÔNG tính FTT & Downtime, lấy trực tiếp theo CT Norm gốc trên sheet
      const baseCtNorm = ctNorm > 0 ? ctNorm : ctActual;
      const stdHours = (targetQty > 0 && baseCtNorm > 0) ? (targetQty * baseCtNorm) / 3600 : 0;

      // Cycle Time máy thực tế (có FTT & Downtime) dùng cho Giờ máy cần thực tế & công suất 10.83h / 10.58h:
      // ctMachineWithFttDt = CT_Norm * (1 + (1 - FTT) + TotalDownTime)
      const fttRatio = Math.max(0, Math.min(1, fttPct / 100));
      const dtRatio = Math.max(0, dtTotalPct / 100);
      const ctMachineWithFttDt = baseCtNorm > 0 ? baseCtNorm * (1 + (1 - fttRatio) + dtRatio) : ctActual;

      // Đề xuất số Test Block Cần tổng thể trong cấu hình thời gian ca đã chọn
      const capaPer1TB = (ctMachineWithFttDt > 0 && shiftDurationSeconds > 0) ? (shiftDurationSeconds / ctMachineWithFttDt) : 0;
      const reqTb = (targetQty > 0 && capaPer1TB > 0) ? Math.ceil(targetQty / capaPer1TB) : 0;
      const reqMan = reqTb > 0 ? Math.ceil(reqTb / 2.0) : 0;

      return {
        it,
        idx,
        displayIdx: idx + 1,
        rowId,
        workcell: itWc,
        stage,
        group,
        normGroup,
        model1c,
        board,
        availTb,
        poolId: cap.poolId,
        isSharedPool: cap.isShared,
        poolNote: cap.note,
        ctNorm: baseCtNorm,
        ctActual,
        ctMachineWithFttDt,
        fttPct,
        dtTotalPct,
        planQty,
        factQty,
        gapQty,
        planMeta,
        datePlanLabel: planMeta.datePlanLabel,
        shiftPlanLabel: planMeta.shiftPlanLabel,
        cumNegOriginMeta,
        cumNegOriginLabel: cumNegOriginMeta.label,
        targetQty,
        stdHours,
        hasPlanOverride,
        capaPer1TB,
        reqTb,
        reqMan,
        seqDay,
        seqDayNum,
        seqNight,
        seqNightNum,
        manualTbDay: 0,
        manualManDay: 0,
        hasDayTbOverride: false,
        hasDayManOverride: false,
        hasDayPlanOverride: false,
        dayOutput: 0,
        dayActualHours: 0,
        nightShortage: targetQty,
        poolDayUsedTb: 0,
        poolDayPeerCount: 0,
        isPoolDayTbOver: false,
        isDayTbOver: false,
        isDayShiftCapOver: false,
        uphDay: 0,
        manualTbNight: 0,
        manualManNight: 0,
        hasNightTbOverride: false,
        hasNightManOverride: false,
        hasNightPlanOverride: false,
        nightOutput: 0,
        nightActualHours: 0,
        finalShortage: targetQty,
        poolNightUsedTb: 0,
        poolNightPeerCount: 0,
        isPoolNightTbOver: false,
        isNightTbOver: false,
        isNightShiftCapOver: false,
        uphNight: 0,
        hoursNeeded: stdHours
      };
    });

    // 4b. Phân bổ Test Block theo Ca Ngày (10.83h) & Ca Đêm (10.58h) có khống chế nhóm "Dùng Chung"
    const priorityRows = processedRows
      .filter(r => {
        if (statusFilter === 'GAP_NEGATIVE') return r.gapQty < 0;
        if (statusFilter === 'GAP_POSITIVE') return r.gapQty >= 0 && (r.planQty > 0 || r.factQty > 0);
        return r.gapQty < 0 || r.planQty > 0;
      })
      .sort(compareHardtestPriorityRows);

    allocateHardtestShiftPool(priorityRows, {
      shiftSide: 'DAY',
      shiftHours: dayShiftHours,
      shiftSeconds: dayShiftSeconds,
      manualTbMap: window.AppStore.hardtestManualTbDay,
      legacyManualTbMap: window.AppStore.hardtestManualTb,
      manualManMap: window.AppStore.hardtestManualManDay,
      legacyManualManMap: window.AppStore.hardtestManualMan,
      manualPlanMap: window.AppStore.hardtestManualPlanDay,
      getTargetQty: r => r.targetQty
    });

    allocateHardtestShiftPool(priorityRows, {
      shiftSide: 'NIGHT',
      shiftHours: nightShiftHours,
      shiftSeconds: nightShiftSeconds,
      manualTbMap: window.AppStore.hardtestManualTbNight,
      legacyManualTbMap: null,
      manualManMap: window.AppStore.hardtestManualManNight,
      legacyManualManMap: null,
      manualPlanMap: window.AppStore.hardtestManualPlanNight,
      getTargetQty: r => r.nightShortage
    });

    processedRows.forEach(r => {
      r.manualTb = r.manualTbDay + r.manualTbNight;
      r.manualMan = r.manualManDay + r.manualManNight;
      r.hasTbOverride = r.hasDayTbOverride || r.hasNightTbOverride;
      r.hasManOverride = r.hasDayManOverride || r.hasNightManOverride;
      r.effectiveTb = r.manualTb;
      r.effectiveMan = r.manualMan;
      r.effectiveUph = Math.round(((r.uphDay || 0) + (r.uphNight || 0)) * 10) / 10;
      r.shiftOutput = (r.dayOutput || 0) + (r.nightOutput || 0);
      r.remainingShortage = r.finalShortage;
    });

    const isUnfilteredHardtestStage = stageSubFilter === 'ALL' && groupFilter === 'ALL' && !searchVal && (statusFilter === 'GAP_NEGATIVE' || statusFilter === 'ALL' || statusFilter === 'SHORTAGE');
    const htGate = evaluateCumNegativeGate(
      'TOTAL_HARDTEST',
      processedRows.map(r => ({
        rowKey: r.rowId,
        modelName: r.model1c || r.group || '',
        group: r.normGroup || r.group || '',
        gapQty: r.gapQty,
        isCumNeg: !!(r.planMeta && r.planMeta.isCumNegative && r.gapQty < 0),
        plannedOutput: (r.dayOutput || 0) + (r.nightOutput || 0),
        hasNote: hasSimRowPlanningNote(r.rowId, r.model1c, r.group)
      })),
      `${simFromDate}_${simToDate}`,
      isUnfilteredHardtestStage
    );

    // 5. Filtering logic
    let filteredRows = processedRows;
    if (stageSubFilter !== 'ALL') {
      filteredRows = filteredRows.filter(r => r.stage === stageSubFilter);
    }
    if (groupFilter !== 'ALL') {
      filteredRows = filteredRows.filter(r => r.group === groupFilter || r.normGroup === groupFilter);
    }
    if (statusFilter === 'GAP_NEGATIVE') {
      filteredRows = filteredRows.filter(r => r.gapQty < 0);
    } else if (statusFilter === 'GAP_POSITIVE') {
      filteredRows = filteredRows.filter(r => r.gapQty >= 0 && (r.planQty > 0 || r.factQty > 0));
    } else if (statusFilter === 'HAS_PLAN') {
      filteredRows = filteredRows.filter(r => r.planQty > 0);
    } else if (statusFilter === 'SHORTAGE') {
      filteredRows = filteredRows.filter(r => r.remainingShortage > 0 || r.reqTb > r.availTb || r.gapQty < 0);
    } else if (statusFilter === 'ALL') {
      // Khi chọn ALL, nếu không có search thì hiển thị các mã có phát sinh Kế hoạch hoặc Thực tế
      if (!searchVal) {
        filteredRows = filteredRows.filter(r => r.planQty > 0 || r.factQty > 0);
      }
    }
    if (searchVal) {
      filteredRows = filteredRows.filter(r =>
        (r.group || '').toLowerCase().includes(searchVal) ||
        (r.normGroup || '').toLowerCase().includes(searchVal) ||
        (r.model1c || '').toLowerCase().includes(searchVal) ||
        (r.board || '').toLowerCase().includes(searchVal) ||
        (r.stage || '').toLowerCase().includes(searchVal)
      );
    }

    // 6. Sorting: Ưu tiên Model Âm luỹ kế lên đầu, gom nhóm theo Group Model (cùng dòng xếp liền nhau) để dễ lập kế hoạch sản xuất
    filteredRows.sort(compareHardtestDisplayByGroupModel);

    // 7. Re-index STT & accumulate grand totals for filtered rows
    let grandPlan = 0;
    let grandFact = 0;
    let grandGap = 0;
    let shortageCount = 0;
    let grandReqTb = 0;
    let grandReqMan = 0;
    let grandStdHours = 0;
    let grandDayTb = 0;
    let grandDayMan = 0;
    let grandDayOutput = 0;
    let grandDayActualHours = 0;
    let grandNightShortage = 0;
    let grandNightTb = 0;
    let grandNightMan = 0;
    let grandNightOutput = 0;
    let grandNightActualHours = 0;
    let grandFinalShortage = 0;
    let grandDayTbHours = 0;
    let grandNightTbHours = 0;
    let grandDayManHours = 0;
    let grandNightManHours = 0;

    filteredRows.forEach((r, idx) => {
      r.displayIdx = idx + 1;
      grandPlan += r.planQty;
      grandFact += r.factQty;
      grandGap += r.gapQty;
      grandReqTb += r.reqTb;
      grandReqMan += r.reqMan;
      grandStdHours += r.stdHours;
      grandDayTb += r.manualTbDay;
      grandDayMan += r.manualManDay;
      grandDayOutput += r.dayOutput;
      grandDayActualHours += (r.dayActualHours || 0);
      grandNightShortage += r.nightShortage;
      grandNightTb += r.manualTbNight;
      grandNightMan += r.manualManNight;
      grandNightOutput += r.nightOutput;
      grandNightActualHours += (r.nightActualHours || 0);
      grandFinalShortage += r.finalShortage;

      const rowDayTbH = r.dayActualHours || 0;
      const rowNightTbH = r.nightActualHours || 0;
      const rowDayManH = (r.manualTbDay > 0 && r.manualManDay > 0) ? (rowDayTbH / r.manualTbDay) * r.manualManDay : 0;
      const rowNightManH = (r.manualTbNight > 0 && r.manualManNight > 0) ? (rowNightTbH / r.manualTbNight) * r.manualManNight : 0;
      grandDayTbHours += rowDayTbH;
      grandNightTbHours += rowNightTbH;
      grandDayManHours += rowDayManH;
      grandNightManHours += rowNightManH;

      if (r.gapQty < 0) shortageCount++;
    });

    window.AppStore.lastProcessedHardtestSimRows = filteredRows;

    // 8. Build Table Rows HTML (30 columns: Concept + FTT/Downtime + Giờ máy tiêu chuẩn/thực tế + Editable Output Plan + Pool Dùng Chung)
    const rowsHtml = filteredRows.map(r => {
      const isTbOverloaded = r.reqTb > r.availTb;
      const isDayTbOver = r.isDayTbOver || r.manualTbDay > r.availTb || r.isPoolDayTbOver;
      const isNightTbOver = r.isNightTbOver || r.manualTbNight > r.availTb || r.isPoolNightTbOver;
      const isDayManOver = r.manualTbDay > 0 && r.manualManDay * 2 < r.manualTbDay;
      const isNightManOver = r.manualTbNight > 0 && r.manualManNight * 2 < r.manualTbNight;
      const encodedRowId = encodeSimRowKey(r.rowId);
      const isHtRowCumNeg = !!(r.planMeta && r.planMeta.isCumNegative && r.gapQty < 0);
      const canEditSimHt = window.UserAuth ? window.UserAuth.canEdit() : true;
      const isHtViewerLocked = !canEditSimHt;
      const isHtRowLocked = isHtViewerLocked || !!(htGate && htGate.isBlocked && !isHtRowCumNeg);
      const htLockAttr = isHtRowLocked ? 'disabled readonly' : '';
      const htLockClass = isHtRowLocked ? ' sim-input-locked' : '';
      const htLockTitleSuffix = isHtViewerLocked
        ? ' (Chế độ Viewer - Chỉ xem)'
        : (isHtRowLocked ? ' [Đang khóa: Cần nhập Kế hoạch (>0) hoặc Lý do ở cột Ghi Chú cho các Model Âm luỹ kế trước]' : '');
      const gapColor = r.gapQty < 0 ? '#f87171' : r.gapQty > 0 ? '#34d399' : 'var(--text-muted)';
      const showPoolHint = r.isSharedPool || r.poolDayPeerCount > 1 || r.poolNightPeerCount > 1;
      const dayTbTitle = r.isPoolDayTbOver
        ? `⚠️ Nhóm ${r.poolNote || 'Dùng Chung'} đang dùng ${r.poolDayUsedTb}/${r.availTb} TB (vượt TB sẵn có!)`
        : (r.manualTbDay > r.availTb
            ? `⚠️ Đang dùng ${r.manualTbDay} TB vượt TB sẵn có (${r.availTb} TB)`
            : `Số Test Block Ca Ngày (Nhóm đang dùng ${r.poolDayUsedTb}/${r.availTb} TB • Tối đa 10.83h/TB)`);
      const nightTbTitle = r.isPoolNightTbOver
        ? `⚠️ Nhóm ${r.poolNote || 'Dùng Chung'} Ca Đêm đang dùng ${r.poolNightUsedTb}/${r.availTb} TB (vượt TB sẵn có!)`
        : (r.manualTbNight > r.availTb
            ? `⚠️ Đang dùng ${r.manualTbNight} TB vượt TB sẵn có (${r.availTb} TB)`
            : `Số Test Block Ca Đêm (Nhóm đang dùng ${r.poolNightUsedTb}/${r.availTb} TB • Tối đa 10.58h/TB)`);

      return `
        <tr class="hover-row${isHtRowCumNeg ? ' sim-row-cumneg-priority' : ''}${isHtRowLocked ? ' sim-row-locked-current-day' : ''}" data-row-key="${encodedRowId}" data-is-cumneg="${isHtRowCumNeg ? '1' : '0'}" data-row-locked="${isHtRowLocked ? '1' : '0'}">
          <td class="sticky-sim-stt" style="text-align: center; color: var(--text-muted); font-size: 0.78rem;">${r.displayIdx}</td>
          <td class="sticky-sim-stage" style="text-align: center; white-space: nowrap;">
            <span class="badge ${r.stage === 'HARD TEST' ? 'badge-stage-hardtest' : r.stage === 'OPTICS ASM' ? 'badge-stage-optics' : 'badge-stage-focus'}">${r.stage}</span>
          </td>
          <td class="sticky-sim-workcell" style="text-align: center; white-space: nowrap;">
            ${renderWorkcellBadge(r.workcell || (r.it && (r.it.workcell || r.it.factory)))}
          </td>
          <td class="sticky-sim-group" style="white-space: nowrap; overflow: hidden; text-overflow: ellipsis; font-size: 0.825rem; font-weight: 700; color: var(--text-primary);" title="${r.normGroup || r.group || '--'}">
            ${r.normGroup || r.group || '--'}
          </td>
          <td class="sticky-sim-model">
            <div style="display: flex; flex-direction: column; gap: 0.12rem;">
              <span class="font-mono" style="font-size: 0.8rem; font-weight: 700; color: var(--text-primary); word-break: break-word; line-height: 1.35;" title="${r.model1c}">${r.model1c}</span>
              ${r.board && r.board !== r.model1c ? `<span class="font-mono" style="font-size: 0.67rem; color: var(--text-muted);" title="Định mức Test Block theo bo mạch: ${r.board}">⚙️ ${r.board}</span>` : ''}
            </div>
          </td>
          <!-- Kế Hoạch (Plan): Số mặc định không chỉnh sửa -->
          <td class="font-mono" style="text-align: right; font-weight: 700; color: #60a5fa; font-size: 0.825rem; padding: 0.35rem 0.45rem;" title="Kế hoạch sản lượng (Pcs) mặc định theo dữ liệu Bảng 2">
            ${r.planQty.toLocaleString('vi-VN')}
          </td>
          <!-- Thực Tế (Fact) -->
          <td class="font-mono" style="text-align: right; font-size: 0.825rem; font-weight: 700; color: #34d399; padding: 0.35rem 0.45rem;" title="Sản lượng thực tế đã sản xuất trong giai đoạn">
            ${r.factQty.toLocaleString('vi-VN')}
          </td>
          <!-- Chênh Lệch (Gap) -->
          <td class="font-mono" style="text-align: right; font-size: 0.825rem; font-weight: 800; padding: 0.35rem 0.45rem; color: ${gapColor};" title="Chênh lệch Thực tế - Kế hoạch (Âm là thiếu hụt)">
            ${r.gapQty !== 0 ? (r.gapQty > 0 ? '+' : '') + r.gapQty.toLocaleString('vi-VN') : '0'}
          </td>
          <!-- Date Plan & Shift Plan -->
          ${renderPlanDateAndShiftCellsHtml(r.planMeta)}
          <!-- Cycle Time Norm (CT Norm gốc trên sheet Hardtest Data, chưa gồm FTT/Downtime) -->
          <td style="text-align: right; padding: 0.35rem 0.45rem;" class="font-mono" title="Cycle Time Norm gốc trên sheet: ${r.ctNorm}s (CT Thực tế FTT+DT: ${r.ctMachineWithFttDt.toFixed(2)}s)">
            <span style="font-weight: 700; color: var(--text-primary); font-size: 0.825rem;">${r.ctNorm}</span>
          </td>
          <!-- FTT % (từ sheet Hardtest Data cột FTT %) -->
          <td style="text-align: right; padding: 0.35rem 0.45rem;" class="font-mono" title="Tỉ lệ Pass FTT % từ sheet Hardtest Data: ${r.fttPct}%">
            <span style="font-weight: 700; color: #34d399; font-size: 0.8rem;">${r.fttPct}%</span>
          </td>
          <!-- Downtime % (từ sheet Hardtest Data cột Total DownTime) -->
          <td style="text-align: right; padding: 0.35rem 0.45rem;" class="font-mono" title="Tổng Downtime (Total DownTime) từ sheet Hardtest Data: ${r.dtTotalPct}%">
            <span style="font-weight: 700; color: #f59e0b; font-size: 0.8rem;">${r.dtTotalPct}%</span>
          </td>
          <!-- TB Sẵn Có (Test Block) + Nhóm Dùng Chung -->
          <td style="text-align: center; padding: 0.3rem 0.35rem;" class="font-mono" title="Số lượng Test Block hiện có sẵn trong xưởng (${r.poolNote || 'Riêng'} • Ngày dùng ${r.poolDayUsedTb}/${r.availTb} • Đêm dùng ${r.poolNightUsedTb}/${r.availTb})">
            <span class="badge badge-ht-tb font-mono" style="font-weight: 800; ${r.isPoolDayTbOver || r.isPoolNightTbOver ? 'border-color: #f87171; color: #f87171;' : ''}">${r.availTb}</span>
            ${showPoolHint ? `<div style="font-size: 0.62rem; margin-top: 2px; font-weight: 700; color: ${r.isPoolDayTbOver || r.isPoolNightTbOver ? '#f87171' : '#38bdf8'}; white-space: nowrap;">Chung ${r.poolDayUsedTb}/${r.availTb}N</div>` : ''}
          </td>
          <!-- Số Test Block Cần -->
          <td style="text-align: center; padding: 0.35rem 0.35rem;" class="font-mono" title="Đề xuất Số Test Block cần = Math.ceil(${r.targetQty} ÷ ${Math.round(r.capaPer1TB)}) = ${r.reqTb} TB">
            ${r.reqTb > 0 ? `
              <span class="badge ${!isTbOverloaded ? 'badge-green' : 'badge-red'} font-mono" style="font-weight: 800;">${r.reqTb}</span>
            ` : `<span style="color: var(--text-muted); font-size: 0.78rem;">0</span>`}
          </td>
          <!-- Giờ máy cần tiêu chuẩn (KHÔNG tính FTT & Downtime): |Chênh Lệch| * CT_Norm / 3600 -->
          <td style="text-align: right; color: #fbbf24; font-weight: 800; font-size: 0.825rem; padding: 0.35rem 0.45rem;" class="font-mono" title="Giờ máy cần tiêu chuẩn (chưa tính FTT &amp; Downtime) = ${r.targetQty.toLocaleString('vi-VN')} × ${r.ctNorm}s ÷ 3600 = ${r.stdHours.toFixed(2)}h">
            ${r.stdHours > 0 ? r.stdHours.toFixed(1) : '0.0'}
          </td>

          <!-- CỤM CA NGÀY (10.83h) -->
          <td style="text-align: center; font-size: 0.8rem; font-weight: 600; color: ${dayShiftHours > 0 ? 'var(--text-secondary)' : '#64748b'}; white-space: nowrap; padding: 0.35rem 0.35rem;">
            Ca Ngày
          </td>
          <td style="text-align: center; white-space: nowrap; padding: 0.25rem 0.25rem;">
            <input type="text" class="sim-table-seq-input${htLockClass} font-mono" ${htLockAttr} value="${r.seqDay || ''}" placeholder="--" onchange="handleHardtestTableSeqDayChange(decodeURIComponent('${encodedRowId}'), this.value)" style="width: 44px; padding: 0.15rem 0.2rem; font-size: 0.775rem; font-weight: 800; color: #38bdf8; background: rgba(15, 23, 42, 0.9); border: 1px solid rgba(56, 189, 248, 0.35); border-radius: 6px; outline: none; text-align: center;" title="Nhập thứ tự sản xuất trên Test Block ca Ngày${htLockTitleSuffix}">
          </td>
          <td style="text-align: center; padding: 0.25rem 0.3rem;">
            <input type="number" min="0" max="50" class="sim-manual-input${htLockClass} font-mono" ${htLockAttr} style="width: 58px; ${isDayTbOver ? 'border-color: #f87171; color: #f87171;' : ''}" value="${r.manualTbDay}" onchange="handleHardtestManualTbDayChange('${encodedRowId}', this.value)" title="${dayTbTitle}${htLockTitleSuffix}">
          </td>
          <td style="text-align: center; padding: 0.25rem 0.3rem;">
            <input type="number" min="0" max="50" class="sim-manual-input sim-manual-input-man${htLockClass} font-mono" ${htLockAttr} style="width: 58px; ${isDayManOver ? 'border-color: #fbbf24;' : ''}" value="${r.manualManDay}" onchange="handleHardtestManualManDayChange('${encodedRowId}', this.value)" title="${isDayManOver ? `⚠️ Quá tải: ${r.manualManDay} người vận hành ${r.manualTbDay} TB (chuẩn 1 người / 2 TB)` : 'Số người sử dụng Ca Ngày (Chuẩn 1 người / 2 TB)'}${htLockTitleSuffix}">
          </td>
          <td class="font-mono" style="text-align: right; white-space: nowrap; padding: 0.25rem 0.25rem;">
            <input type="text" class="sim-table-plan-input${htLockClass} font-mono" ${htLockAttr} value="${r.dayOutput > 0 ? r.dayOutput.toLocaleString('vi-VN') : (r.targetQty > 0 ? '0' : '')}" placeholder="0" onchange="handleHardtestManualPlanDayChange('${encodedRowId}', this.value)" onkeydown="if(event.key==='Enter') this.blur();" style="width: 72px; padding: 0.16rem 0.32rem; font-size: 0.8rem; font-weight: 800; color: #38bdf8; background: rgba(15, 23, 42, 0.9); border: 1px solid ${r.isDayShiftCapOver ? '#f87171' : (r.hasDayPlanOverride ? '#22d3ee' : 'rgba(56, 189, 248, 0.35)')}; border-radius: 6px; outline: none; text-align: right;" title="${r.isDayShiftCapOver ? `⚠️ Output ${r.dayOutput.toLocaleString('vi-VN')} cần ${r.dayActualHours.toFixed(1)}h vượt công suất ${r.manualTbDay} TB × 10.83h (${(r.manualTbDay * dayShiftHours).toFixed(1)}h)` : `Sửa OUTPUT PLAN DAY (Tối đa ${dayShiftHours.toFixed(2)}h/TB × ${r.manualTbDay} TB • Để trống để tự động tính)`}${htLockTitleSuffix}">
          </td>
          <td class="font-mono" style="text-align: right; font-weight: 800; color: ${r.isDayShiftCapOver ? '#f87171' : '#38bdf8'}; font-size: 0.825rem; padding: 0.35rem 0.45rem;" title="Giờ máy cần thực tế Ca Ngày (đã tính FTT ${r.fttPct}% &amp; Downtime ${r.dtTotalPct}%) = ${r.dayOutput.toLocaleString('vi-VN')} × ${r.ctMachineWithFttDt.toFixed(2)}s ÷ 3600 = ${r.dayActualHours.toFixed(2)}h${r.manualTbDay > 0 ? ` (${(r.dayActualHours / r.manualTbDay).toFixed(2)}h/TB)` : ''}">
            ${r.dayActualHours > 0 ? r.dayActualHours.toFixed(1) : '0.0'}
          </td>
          <td class="font-mono" style="text-align: right; font-weight: 800; font-size: 0.825rem; padding: 0.35rem 0.45rem; color: ${r.nightShortage > 0 ? '#f87171' : '#34d399'};" title="Số lượng còn thiếu sau Ca Ngày (chuyển tiếp sang Ca Đêm)">
            ${r.nightShortage > 0 ? '-' + r.nightShortage.toLocaleString('vi-VN') : '0'}
          </td>

          <!-- CỤM CA ĐÊM (10.58h) -->
          <td style="text-align: center; font-size: 0.8rem; font-weight: 600; color: ${nightShiftHours > 0 ? '#c084fc' : '#64748b'}; white-space: nowrap; padding: 0.35rem 0.35rem;">
            Ca Đêm
          </td>
          <td style="text-align: center; white-space: nowrap; padding: 0.25rem 0.25rem;">
            <input type="text" class="sim-table-seq-input${htLockClass} font-mono" ${htLockAttr} value="${r.seqNight || ''}" placeholder="--" onchange="handleHardtestTableSeqNightChange(decodeURIComponent('${encodedRowId}'), this.value)" style="width: 44px; padding: 0.15rem 0.2rem; font-size: 0.775rem; font-weight: 800; color: #c084fc; background: rgba(15, 23, 42, 0.9); border: 1px solid rgba(192, 132, 252, 0.35); border-radius: 6px; outline: none; text-align: center;" title="Nhập thứ tự sản xuất trên Test Block ca Đêm${htLockTitleSuffix}">
          </td>
          <td style="text-align: center; padding: 0.25rem 0.3rem;">
            <input type="number" min="0" max="50" class="sim-manual-input sim-manual-input-night${htLockClass} font-mono" ${htLockAttr} style="width: 58px; ${isNightTbOver ? 'border-color: #f87171; color: #f87171;' : ''}" value="${r.manualTbNight}" onchange="handleHardtestManualTbNightChange('${encodedRowId}', this.value)" title="${nightTbTitle}${htLockTitleSuffix}">
          </td>
          <td style="text-align: center; padding: 0.25rem 0.3rem;">
            <input type="number" min="0" max="50" class="sim-manual-input sim-manual-input-man${htLockClass} font-mono" ${htLockAttr} style="width: 58px; ${isNightManOver ? 'border-color: #fbbf24;' : ''}" value="${r.manualManNight}" onchange="handleHardtestManualManNightChange('${encodedRowId}', this.value)" title="${isNightManOver ? `⚠️ Quá tải: ${r.manualManNight} người vận hành ${r.manualTbNight} TB (chuẩn 1 người / 2 TB)` : 'Số người sử dụng Ca Đêm (Chuẩn 1 người / 2 TB)'}${htLockTitleSuffix}">
          </td>
          <td class="font-mono" style="text-align: right; white-space: nowrap; padding: 0.25rem 0.25rem;">
            <input type="text" class="sim-table-plan-input${htLockClass} font-mono" ${htLockAttr} value="${r.nightOutput > 0 ? r.nightOutput.toLocaleString('vi-VN') : (r.nightShortage > 0 ? '0' : '')}" placeholder="0" onchange="handleHardtestManualPlanNightChange('${encodedRowId}', this.value)" onkeydown="if(event.key==='Enter') this.blur();" style="width: 72px; padding: 0.16rem 0.32rem; font-size: 0.8rem; font-weight: 800; color: #c084fc; background: rgba(15, 23, 42, 0.9); border: 1px solid ${r.isNightShiftCapOver ? '#f87171' : (r.hasNightPlanOverride ? '#e879f9' : 'rgba(192, 132, 252, 0.35)')}; border-radius: 6px; outline: none; text-align: right;" title="${r.isNightShiftCapOver ? `⚠️ Output ${r.nightOutput.toLocaleString('vi-VN')} cần ${r.nightActualHours.toFixed(1)}h vượt công suất ${r.manualTbNight} TB × 10.58h (${(r.manualTbNight * nightShiftHours).toFixed(1)}h)` : `Output Plan Ca Đêm (${nightShiftHours.toFixed(2)}h/TB × ${r.manualTbNight} TB • Có thể nhập tay hoặc để trống để tự động tính)`}${htLockTitleSuffix}">
          </td>
          <td class="font-mono" style="text-align: right; font-weight: 800; color: ${r.isNightShiftCapOver ? '#f87171' : '#c084fc'}; font-size: 0.825rem; padding: 0.35rem 0.45rem;" title="Giờ máy cần thực tế Ca Đêm (đã tính FTT ${r.fttPct}% &amp; Downtime ${r.dtTotalPct}%) = ${r.nightOutput.toLocaleString('vi-VN')} × ${r.ctMachineWithFttDt.toFixed(2)}s ÷ 3600 = ${r.nightActualHours.toFixed(2)}h${r.manualTbNight > 0 ? ` (${(r.nightActualHours / r.manualTbNight).toFixed(2)}h/TB)` : ''}">
            ${r.nightActualHours > 0 ? r.nightActualHours.toFixed(1) : '0.0'}
          </td>
          <td class="font-mono" style="text-align: right; font-weight: 800; font-size: 0.825rem; padding: 0.35rem 0.45rem; color: ${r.finalShortage > 0 ? '#f87171' : '#34d399'};" title="Số lượng còn thiếu tổng sau cả Ca Ngày & Ca Đêm">
            ${r.finalShortage > 0 ? '-' + r.finalShortage.toLocaleString('vi-VN') : '0'}
          </td>
          <!-- Ghi Chú -->
          <td style="text-align: left; padding: 0.2rem 0.35rem; min-width: 140px;">
            <input type="text" class="sim-table-note-input" ${isHtViewerLocked ? 'disabled readonly style="pointer-events: none; opacity: 0.75;"' : ''} data-row-key="${encodedRowId}" value="${(window.AppStore.simManualNotes && window.AppStore.simManualNotes[r.rowId]) ? String(window.AppStore.simManualNotes[r.rowId]).replace(/"/g, '&quot;') : ''}" placeholder="${isHtViewerLocked ? 'Chỉ xem' : (isHtRowCumNeg ? 'Nhập lý do / ghi chú...' : 'Nhập ghi chú...')}" onchange="handleTableNoteChange(decodeURIComponent('${encodedRowId}'), this.value)" onkeydown="if(event.key==='Enter') this.blur();" title="Ghi chú cho Model ${(r.model1c || r.group || '').replace(/"/g, '&quot;').replace(/[\r\n]+/g, ' ')}${isHtViewerLocked ? ' (Chế độ Viewer - Chỉ xem)' : ''}">
          </td>
          <!-- Âm Từ Ngày / Ca -->
          ${renderAccumulatedNegativeOriginCellHtml(r.cumNegOriginMeta)}
          <!-- Check WIP -->
          <td style="text-align: center; white-space: nowrap; padding: 0.25rem 0.35rem;">
            <button type="button"
              class="btn btn-xs"
              onclick="handleCheckModelWip('${encodeSimRowKey(r.stage || 'HARD TEST')}', '${encodeSimRowKey(r.group || '')}', '${encodeSimRowKey(r.model1c || r.group || '')}', ${Number(r.gapQty || 0)}, '${simFromDate}', '${simToDate}')"
              style="padding: 0.2rem 0.55rem; font-size: 0.725rem; font-weight: 800; color: #34d399; background: rgba(16, 185, 129, 0.12); border: 1px solid rgba(16, 185, 129, 0.4); border-radius: 6px; cursor: pointer; display: inline-flex; align-items: center; gap: 0.25rem;"
              title="Mở WIP Control và lọc đúng Model ${(r.model1c || r.group || '').replace(/"/g, '&quot;')} (${r.stage || 'HARD TEST'})">
              <span>📦 Check WIP</span>
            </button>
          </td>
        </tr>
      `;
    }).join('');

    // 8b. Compute Kíp Selection & Mini Summary Tables (Ảnh số 2 & Ảnh số 3 — đồng bộ 2 chiều Phần 1 Nhân Lực)
    const activeDayKips = getHardtestSelectedKips('DAY');
    const activeNightKips = getHardtestSelectedKips('NIGHT');
    const rawDayPeople = sumHardtestKipsHeadcount(activeDayKips);
    const rawNightPeople = sumHardtestKipsHeadcount(activeNightKips);
    const hasCustomDayPeople = window.AppStore.hardtestManpowerOverrideDay !== undefined && window.AppStore.hardtestManpowerOverrideDay !== null;
    const hasCustomNightPeople = window.AppStore.hardtestManpowerOverrideNight !== undefined && window.AppStore.hardtestManpowerOverrideNight !== null;
    const effectiveDayPeople = hasCustomDayPeople ? window.AppStore.hardtestManpowerOverrideDay : rawDayPeople;
    const effectiveNightPeople = hasCustomNightPeople ? window.AppStore.hardtestManpowerOverrideNight : rawNightPeople;
    const todaySheetKey = getHardtestTodaySheetKey();

    const totalShortageQtyAbs = Math.abs(grandGap) || 1;
    const dayCoverPct = grandDayOutput > 0 ? ((grandDayOutput / totalShortageQtyAbs) * 100).toFixed(1) : '0.0';
    const nightCoverPct = grandNightOutput > 0 ? ((grandNightOutput / totalShortageQtyAbs) * 100).toFixed(1) : '0.0';
    const remainShortagePct = grandFinalShortage > 0 ? ((grandFinalShortage / totalShortageQtyAbs) * 100).toFixed(1) : '0.0';
    const totalCoverPct = (grandDayOutput + grandNightOutput) > 0
      ? (((grandDayOutput + grandNightOutput) / totalShortageQtyAbs) * 100).toFixed(1)
      : '0.0';

    const htMiniSummaryPlanHtml = `
      <div class="sim-mini-kpi-card sim-mini-plan-summary">
        <table class="sim-mini-kpi-table">
          <thead>
            <tr>
              <th class="mini-kpi-th-title" style="color: #38bdf8; font-weight: 800; padding: 0.2rem 0.4rem;" title="Bảng tổng hợp tiến độ bù thiếu và phân bổ kế hoạch Total Hardtest">
                📊 Tổng Hợp KH
              </th>
              <th class="mini-kpi-th-line" style="color: #f87171; min-width: 66px; text-align: center;" title="Tổng sản lượng chênh lệch cần bù">Chênh Lệch</th>
              <th class="mini-kpi-th-line" style="color: #38bdf8; min-width: 68px; text-align: center;" title="Tổng Output Plan Ca Ngày">Plan Ca Ngày</th>
              <th class="mini-kpi-th-line" style="color: #c084fc; min-width: 68px; text-align: center;" title="Tổng Output Plan Ca Đêm">Plan Ca Đêm</th>
              <th class="mini-kpi-th-line" style="color: #f87171; min-width: 78px; text-align: center;" title="Tổng số lượng còn thiếu sau 2 ca">KH còn Thiếu</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td class="mini-kpi-label">Sản Lượng (pcs)</td>
              <td class="mini-kpi-val font-mono" style="color: #f87171; font-weight: 800;">
                ${grandGap !== 0 ? (grandGap > 0 ? '+' : '') + grandGap.toLocaleString('vi-VN') : '0'}
              </td>
              <td class="mini-kpi-val font-mono" style="color: #38bdf8; font-weight: 800;">
                ${grandDayOutput > 0 ? '+' + grandDayOutput.toLocaleString('vi-VN') : '0'}
              </td>
              <td class="mini-kpi-val font-mono" style="color: #c084fc; font-weight: 800;">
                ${grandNightOutput > 0 ? '+' + grandNightOutput.toLocaleString('vi-VN') : '0'}
              </td>
              <td class="mini-kpi-val font-mono" style="color: #f87171; font-weight: 800;">
                ${grandFinalShortage > 0 ? '-' + grandFinalShortage.toLocaleString('vi-VN') : '0'}
              </td>
            </tr>
            <tr>
              <td class="mini-kpi-label">Tổng TG Máy (h)</td>
              <td class="mini-kpi-val font-mono" style="color: #d97706; font-weight: 800;">
                ${grandStdHours > 0 ? grandStdHours.toFixed(1) + 'h' : '0.0h'}
              </td>
              <td class="mini-kpi-val font-mono" style="color: #38bdf8; font-weight: 700;">
                ${grandDayTbHours > 0 ? grandDayTbHours.toFixed(1) + 'h' : '0.0h'}
              </td>
              <td class="mini-kpi-val font-mono" style="color: #c084fc; font-weight: 700;">
                ${grandNightTbHours > 0 ? grandNightTbHours.toFixed(1) + 'h' : '0.0h'}
              </td>
              <td class="mini-kpi-val font-mono" style="color: var(--text-muted);">
                ${(grandDayOutput + grandNightOutput) > 0 ? totalCoverPct + '%' : '0%'}
              </td>
            </tr>
            <tr>
              <td class="mini-kpi-label">Hiệu Quả Bù</td>
              <td class="mini-kpi-val font-mono" style="color: var(--text-muted);">100%</td>
              <td class="mini-kpi-val font-mono" style="color: #38bdf8; font-weight: 800;">
                ${dayCoverPct}%
              </td>
              <td class="mini-kpi-val font-mono" style="color: #c084fc; font-weight: 800;">
                ${nightCoverPct}%
              </td>
              <td class="mini-kpi-val font-mono" style="${grandFinalShortage === 0 ? 'color: #10b981; font-weight: 800;' : 'color: #f87171; font-weight: 800;'}">
                ${grandFinalShortage === 0 ? '✅ Hết thiếu' : '⚠️ Thiếu ' + remainShortagePct + '%'}
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    `;

    // Tổng TG có KH / Hiệu Suất tính theo đơn vị ca chuẩn (10.83h ngày / 10.58h đêm)
    const dayAvgShiftHours = (effectiveDayPeople > 0 && grandDayManHours > 0)
      ? Math.round((grandDayManHours / effectiveDayPeople) * 100) / 100
      : 0;
    const nightAvgShiftHours = (effectiveNightPeople > 0 && grandNightManHours > 0)
      ? Math.round((grandNightManHours / effectiveNightPeople) * 100) / 100
      : 0;

    let htMiniSummaryDayHtml = '';
    if (activeDayKips.length === 0) {
      htMiniSummaryDayHtml = `
        <div class="sim-mini-kpi-card sim-mini-day">
          <table class="sim-mini-kpi-table">
            <thead>
              <tr>
                <th class="mini-kpi-th-title">Ca ngày</th>
                <th style="color: #64748b; font-size: 0.68rem; font-weight: normal; padding: 0.18rem 0.45rem;">(Chưa chọn Kíp)</th>
              </tr>
            </thead>
            <tbody>
              <tr><td class="mini-kpi-label">Tổng TG có</td><td class="mini-kpi-val">-</td></tr>
              <tr><td class="mini-kpi-label">Tổng TG có KH</td><td class="mini-kpi-val">-</td></tr>
              <tr><td class="mini-kpi-label">Hiệu Suất</td><td class="mini-kpi-val">-</td></tr>
            </tbody>
          </table>
        </div>
      `;
    } else {
      const dayEffPct = dayAvgShiftHours > 0 ? ((dayAvgShiftHours / 10.83) * 100).toFixed(2) : null;
      const dayEffNum = dayEffPct ? parseFloat(dayEffPct) : 0;
      htMiniSummaryDayHtml = `
        <div class="sim-mini-kpi-card sim-mini-day">
          <table class="sim-mini-kpi-table">
            <thead>
              <tr>
                <th class="mini-kpi-th-title">Ca ngày</th>
                ${activeDayKips.map(kip => {
                  const hc = getHardtestKipHeadcount(kip);
                  return `<th class="mini-kpi-th-line">${kip} <span style="display: inline-block; margin-left: 0.2rem; padding: 0.05rem 0.3rem; font-size: 0.64rem; border-radius: 4px; background: rgba(245, 158, 11, 0.18); border: 1px solid rgba(245, 158, 11, 0.45); font-weight: 800;">${hc} ng</span></th>`;
                }).join('')}
              </tr>
            </thead>
            <tbody>
              <tr>
                <td class="mini-kpi-label">Tổng TG có</td>
                ${activeDayKips.map(() => `<td class="mini-kpi-val font-mono">10.83</td>`).join('')}
              </tr>
              <tr>
                <td class="mini-kpi-label">Tổng TG có KH</td>
                ${activeDayKips.map(() => `<td class="mini-kpi-val font-mono" style="${dayAvgShiftHours > 0 ? 'color: #38bdf8; font-weight: 700;' : 'color: #64748b;'}" title="Tổng giờ công nhân lực Ca Ngày: ${grandDayManHours.toFixed(1)}h ÷ ${effectiveDayPeople} người">${dayAvgShiftHours > 0 ? dayAvgShiftHours.toFixed(2) : ''}</td>`).join('')}
              </tr>
              <tr>
                <td class="mini-kpi-label">Hiệu Suất</td>
                ${activeDayKips.map(() => `<td class="mini-kpi-val font-mono" style="${dayEffPct ? (dayEffNum > 100 ? 'color: #f87171; font-weight: 800;' : 'color: #34d399; font-weight: 800;') : 'color: #64748b;'}">${dayEffPct ? dayEffPct + '%' : ''}</td>`).join('')}
              </tr>
            </tbody>
          </table>
        </div>
      `;
    }

    let htMiniSummaryNightHtml = '';
    if (activeNightKips.length === 0) {
      htMiniSummaryNightHtml = `
        <div class="sim-mini-kpi-card sim-mini-night">
          <table class="sim-mini-kpi-table">
            <thead>
              <tr>
                <th class="mini-kpi-th-title">Ca đêm</th>
                <th style="color: #64748b; font-size: 0.68rem; font-weight: normal; padding: 0.18rem 0.45rem;">(Chưa chọn Kíp)</th>
              </tr>
            </thead>
            <tbody>
              <tr><td class="mini-kpi-label">Tổng TG có</td><td class="mini-kpi-val">-</td></tr>
              <tr><td class="mini-kpi-label">Tổng TG có KH</td><td class="mini-kpi-val">-</td></tr>
              <tr><td class="mini-kpi-label">Hiệu Suất</td><td class="mini-kpi-val">-</td></tr>
            </tbody>
          </table>
        </div>
      `;
    } else {
      const nightEffPct = nightAvgShiftHours > 0 ? ((nightAvgShiftHours / 10.58) * 100).toFixed(2) : null;
      const nightEffNum = nightEffPct ? parseFloat(nightEffPct) : 0;
      htMiniSummaryNightHtml = `
        <div class="sim-mini-kpi-card sim-mini-night">
          <table class="sim-mini-kpi-table">
            <thead>
              <tr>
                <th class="mini-kpi-th-title">Ca đêm</th>
                ${activeNightKips.map(kip => {
                  const hc = getHardtestKipHeadcount(kip);
                  return `<th class="mini-kpi-th-line">${kip} <span style="display: inline-block; margin-left: 0.2rem; padding: 0.05rem 0.3rem; font-size: 0.64rem; border-radius: 4px; background: rgba(192, 132, 252, 0.18); border: 1px solid rgba(192, 132, 252, 0.45); font-weight: 800;">${hc} ng</span></th>`;
                }).join('')}
              </tr>
            </thead>
            <tbody>
              <tr>
                <td class="mini-kpi-label">Tổng TG có</td>
                ${activeNightKips.map(() => `<td class="mini-kpi-val font-mono">10.58</td>`).join('')}
              </tr>
              <tr>
                <td class="mini-kpi-label">Tổng TG có KH</td>
                ${activeNightKips.map(() => `<td class="mini-kpi-val font-mono" style="${nightAvgShiftHours > 0 ? 'color: #c084fc; font-weight: 700;' : 'color: #64748b;'}" title="Tổng giờ công nhân lực Ca Đêm: ${grandNightManHours.toFixed(1)}h ÷ ${effectiveNightPeople} người">${nightAvgShiftHours > 0 ? nightAvgShiftHours.toFixed(2) : ''}</td>`).join('')}
              </tr>
              <tr>
                <td class="mini-kpi-label">Hiệu Suất</td>
                ${activeNightKips.map(() => `<td class="mini-kpi-val font-mono" style="${nightEffPct ? (nightEffNum > 100 ? 'color: #f87171; font-weight: 800;' : 'color: #34d399; font-weight: 800;') : 'color: #64748b;'}">${nightEffPct ? nightEffPct + '%' : ''}</td>`).join('')}
              </tr>
            </tbody>
          </table>
        </div>
      `;
    }

    const activeDayKipSet = new Set(activeDayKips);
    const activeNightKipSet = new Set(activeNightKips);

    return `
      <!-- 1. CHỌN KÍP HARDTEST CA NGÀY / CA ĐÊM (ẢNH SỐ 2) & TỔNG HỢP KH (ẢNH SỐ 3) -->
      <div class="sim-dispatch-card" id="hardtestDispatchPanel" style="padding: 0.45rem 0.65rem; margin-bottom: 0.55rem; display: flex; flex-direction: row; justify-content: space-between; align-items: center; gap: 0.55rem; flex-wrap: wrap;">
        <div style="display: flex; flex-direction: column; gap: 0.35rem; flex: 0 0 auto;">
          <!-- Ca Ngày (10.83h) -->
          <div class="sim-shift-row" style="margin-bottom: 0; padding: 0.25rem 0.5rem; flex-wrap: nowrap; gap: 0.4rem;">
            <span class="sim-shift-badge-day" style="font-weight: 800; min-width: 118px; justify-content: center; padding: 0.2rem 0.4rem; font-size: 0.72rem;">
              <span>☀️</span>
              <span>CA NGÀY (10.83h)</span>
            </span>
            <div class="sim-line-toggle-chips" style="display: inline-flex; align-items: center; gap: 0.35rem; flex-wrap: nowrap;">
              ${HARDTEST_KIP_OPTIONS.map(kip => {
                const isActive = activeDayKipSet.has(kip);
                const hc = getHardtestKipHeadcount(kip);
                return `
                  <span class="sim-line-toggle-chip ${isActive ? 'is-day-active' : ''}" data-ht-shift="DAY" data-ht-kip="${kip}" onclick="handleToggleHardtestWorkingKip('DAY', '${kip}')" title="Bấm để bật/tắt ${kip} (${hc} người) Ca Ngày • Tự đồng bộ Phần 1 (${todaySheetKey})">
                    ${isActive ? '✓ ' : ''}${kip}
                  </span>
                `;
              }).join('')}
            </div>
            ${hasCustomDayPeople ? `<span class="badge" style="margin-left: 0.25rem; font-size: 0.7rem; font-weight: 800; background: rgba(245, 158, 11, 0.14); color: #d97706; border: 1px solid rgba(245, 158, 11, 0.35); padding: 0.18rem 0.45rem;" title="Nhân lực nhập trực tiếp tại Phần 1 (${todaySheetKey})">👥 ${effectiveDayPeople} ng (Tab 1)</span>` : ''}
          </div>

          <!-- Ca Đêm (10.58h) -->
          <div class="sim-shift-row" style="margin-bottom: 0; padding: 0.25rem 0.5rem; flex-wrap: nowrap; gap: 0.4rem;">
            <span class="sim-shift-badge-night" style="font-weight: 800; min-width: 118px; justify-content: center; padding: 0.2rem 0.4rem; font-size: 0.72rem;">
              <span>🌙</span>
              <span>CA ĐÊM (10.58h)</span>
            </span>
            <div class="sim-line-toggle-chips" style="display: inline-flex; align-items: center; gap: 0.35rem; flex-wrap: nowrap;">
              ${HARDTEST_KIP_OPTIONS.map(kip => {
                const isActive = activeNightKipSet.has(kip);
                const hc = getHardtestKipHeadcount(kip);
                return `
                  <span class="sim-line-toggle-chip ${isActive ? 'is-night-active' : ''}" data-ht-shift="NIGHT" data-ht-kip="${kip}" onclick="handleToggleHardtestWorkingKip('NIGHT', '${kip}')" title="Bấm để bật/tắt ${kip} (${hc} người) Ca Đêm • Tự đồng bộ Phần 1 (${todaySheetKey})">
                    ${isActive ? '✓ ' : ''}${kip}
                  </span>
                `;
              }).join('')}
            </div>
            ${hasCustomNightPeople ? `<span class="badge" style="margin-left: 0.25rem; font-size: 0.7rem; font-weight: 800; background: rgba(168, 85, 247, 0.14); color: #9333ea; border: 1px solid rgba(168, 85, 247, 0.35); padding: 0.18rem 0.45rem;" title="Nhân lực nhập trực tiếp tại Phần 1 (${todaySheetKey})">👥 ${effectiveNightPeople} ng (Tab 1)</span>` : ''}
          </div>
        </div>

        <div class="sim-mini-kpis-wrapper" style="display: flex; gap: 0.4rem; align-items: stretch; justify-content: flex-end; flex-shrink: 0; margin-left: auto; flex-wrap: wrap;">
          ${htMiniSummaryPlanHtml}
          ${htMiniSummaryDayHtml}
          ${htMiniSummaryNightHtml}
        </div>
      </div>

      <!-- 2. HARDTEST SIMULATOR FILTER TOOLBAR -->
      <div class="card" style="margin-bottom: 0.65rem; padding: 0.65rem 0.9rem; border: 1px solid var(--border-glass);">
        <div style="display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 0.75rem; margin-bottom: 0.5rem;">
          <h3 style="margin: 0; font-size: 1rem; font-weight: 800; color: #22d3ee; display: flex; align-items: center; gap: 0.5rem;">
            <span>🧮</span> BẢNG GIẢ LẬP TẢI TEST BLOCK &amp; NHÂN LỰC (TOTAL HARDTEST)
          </h3>

          <!-- Date Range Picker (Từ Ngày Đến Ngày) -->
          <div style="display: flex; align-items: center; gap: 0.5rem; flex-wrap: wrap;">
            <span style="font-size: 0.775rem; font-weight: 700; color: #38bdf8;">📅 Giai đoạn kế hoạch:</span>
            <div style="display: inline-flex; align-items: center; gap: 0.35rem; padding: 0.25rem 0.5rem; border-radius: 6px; border: 1px solid rgba(56,189,248,0.35);">
              <span style="font-size: 0.72rem; color: var(--text-muted);">Từ:</span>
              <input type="date" id="hardtest-sim-from-date" class="font-mono select-filter" style="padding: 0.2rem 0.4rem; font-size: 0.775rem; color: var(--text-primary); background: var(--bg-input); border: 1px solid rgba(56,189,248,0.4); border-radius: 4px;" value="${simFromDate}" onchange="handleHardtestSimFromDateChange(this.value)">
              <span style="font-size: 0.72rem; color: var(--text-muted);">Đến:</span>
              <input type="date" id="hardtest-sim-to-date" class="font-mono select-filter" style="padding: 0.2rem 0.4rem; font-size: 0.775rem; color: var(--text-primary); background: var(--bg-input); border: 1px solid rgba(56,189,248,0.4); border-radius: 4px;" value="${simToDate}" onchange="handleHardtestSimToDateChange(this.value)">
            </div>
          </div>
        </div>

        <!-- Toolbar & Filters -->
        <div style="display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 0.65rem; padding-top: 0.5rem; border-top: 1px solid var(--border-glass);">
          <div style="display: flex; align-items: center; gap: 0.6rem; flex-wrap: wrap;">
            <!-- Sub Stage Filter -->
            <div style="display: flex; align-items: center; gap: 0.3rem;">
              <span style="font-size: 0.75rem; font-weight: 700; color: #22d3ee;">🔬 Công Đoạn:</span>
              <select class="select-filter font-mono" style="font-size: 0.775rem; min-width: 140px;" onchange="handleHardtestSimStageFilterChange(this.value)">
                <option value="ALL" ${stageSubFilter === 'ALL' ? 'selected' : ''}>Tất cả Total Hardtest</option>
                <option value="HARD TEST" ${stageSubFilter === 'HARD TEST' ? 'selected' : ''}>Hard Test</option>
                <option value="OPTICS ASM" ${stageSubFilter === 'OPTICS ASM' ? 'selected' : ''}>Optics ASM</option>
                <option value="FOCUS" ${stageSubFilter === 'FOCUS' ? 'selected' : ''}>Focus</option>
              </select>
            </div>

            <!-- Group Model Filter -->
            <div style="display: flex; align-items: center; gap: 0.3rem;">
              <span style="font-size: 0.75rem; font-weight: 700; color: #60a5fa;">🏷️ Group:</span>
              <select class="select-filter font-mono" style="font-size: 0.775rem; min-width: 155px;" onchange="handleHardtestSimGroupFilterChange(this.value)">
                <option value="ALL" ${groupFilter === 'ALL' ? 'selected' : ''}>Tất cả Group Model</option>
                ${(htData.groups || []).map(g => `<option value="${g.group}" ${groupFilter === g.group ? 'selected' : ''}>${g.group}</option>`).join('')}
              </select>
            </div>

            <!-- Plan Status Filter -->
            <div style="display: flex; align-items: center; gap: 0.3rem;">
              <span style="font-size: 0.75rem; font-weight: 700; color: #f87171;">📊 Lọc Kế Hoạch:</span>
              <select id="hardtest-sim-status-filter" class="select-filter font-mono" style="font-size: 0.775rem; min-width: 175px;" onchange="handleHardtestSimStatusFilterChange(this.value)">
                <option value="GAP_NEGATIVE" ${statusFilter === 'GAP_NEGATIVE' ? 'selected' : ''}>⚠️ Đang Thiếu Hụt (Gap &lt; 0)</option>
                <option value="GAP_POSITIVE" ${statusFilter === 'GAP_POSITIVE' ? 'selected' : ''}>✅ Đang Thặng Dư (Gap ≥ 0)</option>
                <option value="HAS_PLAN" ${statusFilter === 'HAS_PLAN' ? 'selected' : ''}>📦 Có Kế Hoạch (Plan &gt; 0)</option>
                <option value="ALL" ${statusFilter === 'ALL' ? 'selected' : ''}>Tất Cả Mã Phát Sinh</option>
              </select>
            </div>

            <!-- Search Box -->
            <div class="search-box" style="min-width: 170px;">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>
              <input type="text" class="search-input" placeholder="Tìm Model, mã 1C..." value="${searchVal}" oninput="handleHardtestSimSearch(this.value)">
            </div>
          </div>

          <!-- Quick Action Buttons -->
          <div style="display: flex; align-items: center; gap: 0.45rem;">
            <button type="button" class="btn btn-secondary" onclick="handleResetAllHardtestManual()" style="padding: 0.3rem 0.6rem; font-size: 0.725rem; color: #34d399; border-color: rgba(16, 185, 129, 0.4);" title="Đặt lại tất cả số TB &amp; Người về đề xuất chuẩn">
              <span>↺ Đặt lại đề xuất</span>
            </button>
          </div>
        </div>
      </div>

      <!-- 3. MAIN HARDTEST PLAN & SIMULATION TABLE (THEO CONCEPT ẢNH SỐ 2 + CA NGÀY / CA ĐÊM SONG SONG) -->
      <div class="sim-table-wrap">
        <div class="sim-table-header" style="padding: 0.4rem 0.75rem;">
          <div style="display: flex; align-items: center; gap: 0.5rem; flex-wrap: wrap;">
            ${renderSimPlanActionButtonsHtml(plannerName, simHistoryCount)}
          </div>
          <div style="display: flex; align-items: center; gap: 0.45rem; flex-wrap: wrap;">
            <button type="button" class="sim-btn-export-sheet" onclick="handleExportHardtestSimCSV()" title="Xuất toàn bộ bảng điều độ Total Hardtest ra file CSV (29 cột kèm FTT, Downtime, Giờ máy tiêu chuẩn/thực tế, Ghi Chú &amp; Âm Từ Ngày / Ca)">
              <span>📥 Xuất Sheet CSV</span>
            </button>
            <button type="button" class="sim-btn-copy-sheet" onclick="handleCopyHardtestSimClipboard()" title="Sao chép bảng điều độ Total Hardtest (29 cột) vào Clipboard để dán vào Google Sheets">
              <span>📋 Copy Cho Google Sheet</span>
            </button>
            <button type="button" class="btn btn-secondary" onclick="handleOpenHardtestShiftSequenceModal()" style="padding: 0.25rem 0.55rem; font-size: 0.725rem; color: #fbbf24; border-color: rgba(251, 191, 36, 0.4); display: inline-flex; align-items: center; gap: 0.3rem;" title="Xem bảng phân bổ thứ tự sản xuất chi tiết gom theo từng Ca">
              <span>📑 Thứ Tự Theo Ca</span>
            </button>
            <span style="font-size: 0.725rem; color: var(--text-muted); margin-left: 0.2rem;">
              Đang hiển thị: <strong>${filteredRows.length}</strong> Mã
            </span>
          </div>
        </div>

        <!-- BANNER THÔNG BÁO KẾ HOẠCH MỚI VỪA HOÀN THÀNH TỪ USER KHÁC -->
        ${renderSimNewPlanBannerHtml()}
        ${renderCumNegPriorityBannerHtml(htGate, 'TOTAL_HARDTEST')}

        <div id="hardtestSimTableScrollWrapper" style="overflow-x: auto; max-height: calc(100vh - 290px);">
          <table class="sim-table" id="hardtest-sim-table" style="width: 100%; border-collapse: separate; border-spacing: 0;">
            <thead>
              <!-- HÀNG 0: TỔNG CHI TIẾT THEO TỪNG CỘT (STICKY TOP: 0) -->
              <tr class="sim-sticky-totals-row">
                <th class="sticky-sim-stt"></th>
                <th class="sticky-sim-stage"></th>
                <th class="sticky-sim-workcell"></th>
                <th class="sticky-sim-group" style="text-align: center; color: #fbbf24; font-size: 0.725rem; font-weight: 700; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; padding: 0.35rem 0.25rem;" title="Người lập Plan: ${plannerName}">
                  👤 ${plannerName}
                </th>
                <th class="sticky-sim-model" style="text-align: right; color: var(--text-primary); font-size: 0.85rem; font-weight: 800; padding: 0.35rem 0.65rem;">
                  Tổng Cộng :
                </th>
                <th class="font-mono" style="text-align: right; color: #60a5fa; font-size: 0.85rem; font-weight: 800; padding: 0.35rem 0.45rem;">
                  ${grandPlan.toLocaleString('vi-VN')}
                </th>
                <th class="font-mono" style="text-align: right; color: #34d399; font-size: 0.85rem; font-weight: 800; padding: 0.35rem 0.45rem;">
                  ${grandFact.toLocaleString('vi-VN')}
                </th>
                <th class="font-mono" style="text-align: right; font-size: 0.85rem; font-weight: 800; padding: 0.35rem 0.45rem; ${grandGap < 0 ? 'color: #f87171;' : grandGap > 0 ? 'color: #34d399;' : 'color: var(--text-muted);'}">
                  ${grandGap !== 0 ? (grandGap > 0 ? '+' : '') + grandGap.toLocaleString('vi-VN') : '0'}
                </th>
                <th style="padding: 0.35rem 0.35rem;"></th>
                <th style="padding: 0.35rem 0.35rem;"></th>
                <th style="padding: 0.35rem 0.35rem;"></th>
                <th style="padding: 0.35rem 0.35rem;"></th>
                <th style="padding: 0.35rem 0.35rem;"></th>
                <th style="padding: 0.35rem 0.35rem;"></th>
                <th style="padding: 0.35rem 0.35rem;"></th>
                <th class="font-mono" style="text-align: right; color: #fbbf24; font-size: 0.85rem; font-weight: 800; padding: 0.35rem 0.45rem;" title="Tổng Giờ máy cần tiêu chuẩn (chưa tính FTT &amp; Downtime)">
                  ${grandStdHours.toFixed(1)}
                </th>
                <!-- Cụm Ca Ngày -->
                <th style="padding: 0.35rem 0.25rem;"></th>
                <th style="padding: 0.35rem 0.25rem;"></th>
                <th class="font-mono" style="text-align: center; color: #38bdf8; font-size: 0.85rem; font-weight: 800; padding: 0.35rem 0.3rem;">
                  ${grandDayTb > 0 ? grandDayTb.toLocaleString('vi-VN') : ''}
                </th>
                <th class="font-mono" style="text-align: center; color: #c084fc; font-size: 0.85rem; font-weight: 800; padding: 0.35rem 0.3rem;">
                  ${grandDayMan > 0 ? grandDayMan.toLocaleString('vi-VN') : ''}
                </th>
                <th class="font-mono" style="text-align: right; color: #38bdf8; font-size: 0.85rem; font-weight: 800; padding: 0.35rem 0.45rem;">
                  ${grandDayOutput > 0 ? grandDayOutput.toLocaleString('vi-VN') : ''}
                </th>
                <th class="font-mono" style="text-align: right; color: #38bdf8; font-size: 0.85rem; font-weight: 800; padding: 0.35rem 0.45rem;" title="Tổng Giờ máy cần thực tế Ca Ngày (đã tính FTT &amp; Downtime)">
                  ${grandDayActualHours > 0 ? grandDayActualHours.toFixed(1) : ''}
                </th>
                <th class="font-mono" style="text-align: right; color: #f87171; font-size: 0.85rem; font-weight: 800; padding: 0.35rem 0.45rem;">
                  ${grandNightShortage > 0 ? '-' + grandNightShortage.toLocaleString('vi-VN') : ''}
                </th>
                <!-- Cụm Ca Đêm -->
                <th style="padding: 0.35rem 0.25rem;"></th>
                <th style="padding: 0.35rem 0.25rem;"></th>
                <th class="font-mono" style="text-align: center; color: #c084fc; font-size: 0.85rem; font-weight: 800; padding: 0.35rem 0.3rem;">
                  ${grandNightTb > 0 ? grandNightTb.toLocaleString('vi-VN') : ''}
                </th>
                <th class="font-mono" style="text-align: center; color: #c084fc; font-size: 0.85rem; font-weight: 800; padding: 0.35rem 0.3rem;">
                  ${grandNightMan > 0 ? grandNightMan.toLocaleString('vi-VN') : ''}
                </th>
                <th class="font-mono" style="text-align: right; color: #c084fc; font-size: 0.85rem; font-weight: 800; padding: 0.35rem 0.45rem;">
                  ${grandNightOutput > 0 ? grandNightOutput.toLocaleString('vi-VN') : ''}
                </th>
                <th class="font-mono" style="text-align: right; color: #c084fc; font-size: 0.85rem; font-weight: 800; padding: 0.35rem 0.45rem;" title="Tổng Giờ máy cần thực tế Ca Đêm (đã tính FTT &amp; Downtime)">
                  ${grandNightActualHours > 0 ? grandNightActualHours.toFixed(1) : ''}
                </th>
                <th class="font-mono" style="text-align: right; color: #f87171; font-size: 0.85rem; font-weight: 800; padding: 0.35rem 0.45rem;">
                  ${grandFinalShortage > 0 ? '-' + grandFinalShortage.toLocaleString('vi-VN') : ''}
                </th>
                <th style="padding: 0.35rem 0.25rem;"></th>
                <th style="padding: 0.35rem 0.25rem;"></th>
                <th style="padding: 0.35rem 0.25rem;"></th>
              </tr>

              <!-- HÀNG 1: TIÊU ĐỀ 30 CỘT CHUẨN CONCEPT + FTT/DOWNTIME + GIỜ MÁY TIÊU CHUẨN/THỰC TẾ + CA NGÀY / CA ĐÊM + GHI CHÚ / ÂM TỪ NGÀY CA / CHECK WIP -->
              <tr class="sim-header-titles">
                <th class="sticky-sim-stt" style="text-align: center;">STT</th>
                <th class="sticky-sim-stage" style="text-align: center;">Công Đoạn</th>
                <th class="sticky-sim-workcell" style="text-align: center; width: 80px;">Workcell</th>
                <th class="sticky-sim-group" style="text-align: left;">Group Model</th>
                <th class="sticky-sim-model" style="text-align: left;">Mã 1C</th>
                <th style="text-align: right; min-width: 88px; color: #60a5fa; padding: 0.35rem 0.35rem;">Kế Hoạch<br>(Plan)</th>
                <th style="text-align: right; min-width: 80px; color: #34d399; padding: 0.35rem 0.35rem;">Thực Tế<br>(Fact)</th>
                <th style="text-align: right; min-width: 82px; color: #f87171; padding: 0.35rem 0.35rem;">Chênh Lệch<br>(Gap)</th>
                <th style="text-align: center; min-width: 90px; color: #38bdf8; padding: 0.35rem 0.35rem;">Date Plan</th>
                <th style="text-align: center; min-width: 78px; color: #a78bfa; padding: 0.35rem 0.35rem;">Shift Plan</th>
                <th style="text-align: right; min-width: 78px; color: #38bdf8; padding: 0.35rem 0.35rem;" title="Cycle Time Norm gốc trên sheet Hardtest Data (chưa gồm FTT &amp; Downtime)">Cycle Time<br>Norm</th>
                <th style="text-align: right; min-width: 68px; color: #34d399; padding: 0.35rem 0.35rem;" title="Tỉ lệ Pass FTT % lấy từ sheet Hardtest Data (cột FTT %)">FTT</th>
                <th style="text-align: right; min-width: 78px; color: #f59e0b; padding: 0.35rem 0.35rem;" title="Tổng Downtime lấy từ sheet Hardtest Data (cột Total DownTime)">Downtime</th>
                <th style="text-align: center; min-width: 96px; color: #38bdf8; padding: 0.35rem 0.3rem;" title="Số Test Block sẵn có trên sheet Hardtest Data (nhóm Dùng Chung giới hạn tổng TB/ca)">TB Sẵn Có<br>(Test Block)</th>
                <th style="text-align: center; min-width: 90px; color: #10b981; padding: 0.35rem 0.3rem;">Số Test Block<br>Cần</th>
                <th style="text-align: right; min-width: 96px; color: #fbbf24; padding: 0.35rem 0.35rem;" title="Giờ máy cần tiêu chuẩn (KHÔNG tính FTT &amp; Downtime) = |Chênh lệch| × CT Norm ÷ 3600">Giờ máy cần<br>tiêu chuẩn</th>
                <!-- Cụm Ca Ngày -->
                <th style="text-align: center; min-width: 72px; color: #cbd5e1; padding: 0.35rem 0.25rem;">Ca Làm<br>Việc</th>
                <th style="text-align: center; min-width: 50px; color: #38bdf8; padding: 0.35rem 0.25rem;" title="Nhập thứ tự sản xuất ưu tiên trên Test Block ca Ngày (#1, #2, #3...)">Thứ Tự<br>SX</th>
                <th style="text-align: center; min-width: 82px; color: #38bdf8; padding: 0.35rem 0.25rem;">Số Test Block<br>Dùng</th>
                <th style="text-align: center; min-width: 82px; color: #c084fc; padding: 0.35rem 0.25rem;">Số Người<br>Sử Dụng</th>
                <th style="text-align: right; min-width: 92px; color: #38bdf8; padding: 0.35rem 0.35rem;" title="Output Plan Ca Ngày (có thể chỉnh sửa trực tiếp, tự tính lại thiếu ca đêm &amp; giờ máy thực tế)">OUTPUT PLAN<br>DAY</th>
                <th style="text-align: right; min-width: 96px; color: #38bdf8; padding: 0.35rem 0.35rem;" title="Giờ máy cần thực tế Ca Ngày (ĐÃ tính FTT &amp; Downtime) = OUTPUT PLAN DAY × CT_Thực_Tế ÷ 3600">Giờ máy cần<br>thực tế</th>
                <th style="text-align: right; min-width: 98px; color: #f87171; padding: 0.35rem 0.35rem;">Số lượng còn<br>thiếu ca đêm</th>
                <!-- Cụm Ca Đêm -->
                <th style="text-align: center; min-width: 72px; color: #c084fc; padding: 0.35rem 0.25rem;">Ca Làm<br>Việc</th>
                <th style="text-align: center; min-width: 50px; color: #c084fc; padding: 0.35rem 0.25rem;" title="Nhập thứ tự sản xuất ưu tiên trên Test Block ca Đêm (#1, #2, #3...)">Thứ Tự<br>SX</th>
                <th style="text-align: center; min-width: 82px; color: #c084fc; padding: 0.35rem 0.25rem;">Số Test Block<br>Dùng</th>
                <th style="text-align: center; min-width: 82px; color: #c084fc; padding: 0.35rem 0.25rem;">Số Người<br>Sử Dụng</th>
                <th style="text-align: right; min-width: 92px; color: #c084fc; padding: 0.35rem 0.35rem;" title="Output Plan Ca Đêm (tự động theo TB Ca Đêm hoặc chỉnh sửa trực tiếp)">Output Plan<br>ca đêm</th>
                <th style="text-align: right; min-width: 96px; color: #c084fc; padding: 0.35rem 0.35rem;" title="Giờ máy cần thực tế Ca Đêm (ĐÃ tính FTT &amp; Downtime) = Output Plan ca đêm × CT_Thực_Tế ÷ 3600">Giờ máy cần<br>thực tế</th>
                <th style="text-align: right; min-width: 98px; color: #f87171; padding: 0.35rem 0.35rem;">Số lượng còn<br>thiếu tổng</th>
                <!-- Cụm Trailing tương tự Assembly -->
                <th style="text-align: left; min-width: 140px; color: #e2e8f0; padding: 0.35rem 0.35rem;">Ghi Chú</th>
                <th style="text-align: center; min-width: 132px; color: #fbbf24; padding: 0.35rem 0.35rem;" title="Truy xuất ngày và ca sản xuất (Ngày / Đêm) bắt đầu bị âm cho các Model Âm luỹ kế">Âm Từ<br>Ngày / Ca</th>
                <th style="text-align: center; min-width: 102px; color: #34d399; padding: 0.35rem 0.35rem;" title="Bấm để mở ngay tab WIP Control và lọc đúng Model này theo công đoạn">Check WIP</th>
              </tr>
            </thead>
            <tbody>
              ${rowsHtml.length > 0 ? rowsHtml : `
                <tr>
                  <td colspan="33" style="text-align: center; padding: 3rem; color: var(--text-muted);">
                    <div style="font-size: 1.5rem; margin-bottom: 0.5rem;">🔍</div>
                    <div style="font-weight: 700; color: #f8fafc;">Không tìm thấy mã nào phù hợp với bộ lọc</div>
                  </td>
                </tr>
              `}
            </tbody>
          </table>
        </div>
      </div>
    `;
  }

  // ==========================================
  // EVENT HANDLERS
  // ==========================================
  window.handleCapacityStageChange = function(stage) {
    if (stage !== 'ASSEMBLY' && stage !== 'TOTAL_HARDTEST') {
      window.showToast('info', 'Công đoạn ' + stage + ' đang chuẩn hóa dữ liệu định mức!');
      return;
    }
    window.AppStore.selectedCapacityStage = stage;
    window.renderCapacityView();
    window.showToast('success', stage === 'TOTAL_HARDTEST' ? 'Đã chuyển sang công đoạn Total Hardtest (Hard Test / Optics / Focus)' : 'Đã chuyển sang công đoạn Assembly (Lắp ráp)');
  };

  // ==========================================
  // HARDTEST SPECIFIC EVENT HANDLERS
  // ==========================================
  window.handleHardtestSubStageChange = function(subStage) {
    window.AppStore.selectedHardtestSubStage = subStage;
    window.renderCapacityView();
    window.showToast('info', subStage === 'ALL' ? 'Tất cả công đoạn Hardtest' : `Đã lọc: ${subStage}`);
  };

  window.handleHardtestGroupChange = function(grp) {
    window.AppStore.selectedHardtestGroup = grp;
    window.renderCapacityView();
    window.showToast('info', grp === 'ALL' ? 'Tất cả Group Model' : `Đã lọc: ${grp}`);
  };

  window.handleHardtestMetricModeChange = function(mode) {
    window.AppStore.selectedHardtestMetricMode = mode;
    window.renderCapacityView();
  };

  window.handleResetHardtestFilters = function() {
    window.AppStore.selectedHardtestSubStage = 'ALL';
    window.AppStore.selectedHardtestGroup = 'ALL';
    window.AppStore.selectedHardtestMetricMode = 'ACTUAL';
    const sInput = document.getElementById('capacitySearchInput');
    if (sInput) sInput.value = '';
    window.renderCapacityView();
    window.showToast('success', 'Đã đặt lại bộ lọc Total Hardtest về mặc định!');
  };

  window.handleExportHardtestCapacityCSV = function() {
    const sInput = document.getElementById('capacitySearchInput');
    const searchVal = sInput ? sInput.value : '';
    const items = window.AppStore.getFilteredHardtestCapacityItems({
      groupFilter: window.AppStore.selectedHardtestGroup || 'ALL',
      stageFilter: window.AppStore.selectedHardtestSubStage || 'ALL',
      search: searchVal
    });

    const headers = [
      'STT', 'Công Đoạn', 'Norming Group', 'Board or Operation', 'Ghi Chú',
      'Số Lượng TB (Test Block)', 'CT NOR 1 TB (s)', 'FTT (% Pass)', 'Downtime (%)',
      'CT Thực Tế (s)', 'UPH STD (pcs/h)', 'UPH Thực Tế (pcs/h)',
      'Capa Ca Ngày STD (10.83h)', 'Capa Ca Ngày Thực Tế (10.83h)',
      'Capa Ca Đêm STD (10.58h)', 'Capa Ca Đêm Thực Tế (10.58h)',
      'Capa Cả Ngày STD (21.41h)', 'Capa Cả Ngày Thực Tế (21.41h)'
    ];

    let csvContent = '\uFEFF' + headers.join(',') + '\n';
    items.forEach((it, idx) => {
      const row = [
        idx + 1,
        `"${it.stage}"`,
        `"${(it.group || '').replace(/"/g, '""')}"`,
        `"${(it.board || '').replace(/"/g, '""')}"`,
        `"${(it.note || '').replace(/"/g, '""')}"`,
        it.tbQty,
        it.ctNorm,
        it.fttPct,
        it.dtTotalPct,
        it.ctActual,
        it.uphStandard,
        it.uphActual,
        it.dayShiftCapacityStandard,
        it.dayShiftCapacityActual,
        it.nightShiftCapacityStandard,
        it.nightShiftCapacityActual,
        it.totalDayCapacityStandard,
        it.totalDayCapacityActual
      ];
      csvContent += row.join(',') + '\n';
    });

    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `Total_Hardtest_Capacity_Planning_${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    window.showToast('success', `Đã xuất ${items.length} dòng Total Hardtest ra file CSV!`);
  };

  window.handleCopyHardtestCapacityClipboard = function() {
    const sInput = document.getElementById('capacitySearchInput');
    const searchVal = sInput ? sInput.value : '';
    const items = window.AppStore.getFilteredHardtestCapacityItems({
      groupFilter: window.AppStore.selectedHardtestGroup || 'ALL',
      stageFilter: window.AppStore.selectedHardtestSubStage || 'ALL',
      search: searchVal
    });

    const headers = [
      'STT', 'Công Đoạn', 'Norming Group', 'Board or Operation', 'Ghi Chú',
      'Số Lượng TB (Test Block)', 'CT NOR 1 TB (s)', 'FTT (%)', 'Downtime (%)',
      'CT Thực Tế (s)', 'UPH STD (pcs/h)', 'UPH Thực Tế (pcs/h)',
      'Capa Ca Ngày STD (10.83h)', 'Capa Ca Ngày Thực Tế (10.83h)',
      'Capa Ca Đêm STD (10.58h)', 'Capa Ca Đêm Thực Tế (10.58h)',
      'Capa Cả Ngày STD (21.41h)', 'Capa Cả Ngày Thực Tế (21.41h)'
    ];

    let tsvContent = headers.join('\t') + '\n';
    items.forEach((it, idx) => {
      const row = [
        idx + 1,
        it.stage,
        it.group,
        it.board,
        it.note || '',
        it.tbQty,
        it.ctNorm,
        it.fttPct,
        it.dtTotalPct,
        it.ctActual,
        it.uphStandard,
        it.uphActual,
        it.dayShiftCapacityStandard,
        it.dayShiftCapacityActual,
        it.nightShiftCapacityStandard,
        it.nightShiftCapacityActual,
        it.totalDayCapacityStandard,
        it.totalDayCapacityActual
      ];
      tsvContent += row.join('\t') + '\n';
    });

    navigator.clipboard.writeText(tsvContent).then(() => {
      window.showToast('success', `📋 Đã sao chép ${items.length} dòng! Dán (Ctrl+V) vào Google Sheets.`);
    }).catch(() => {
      window.showToast('error', 'Không thể sao chép vào Clipboard.');
    });
  };

  window.handleHardtestSimBoardChange = function(boardId) {
    window.AppStore.selectedHardtestSimBoardId = boardId;
    window.renderCapacityView();
  };

  window.handleHardtestSimPlanQtyChange = function(qty) {
    window.AppStore.hardtestSimPlanQty = Math.max(1, parseInt(qty) || 1);
    window.renderCapacityView();
  };

  window.handleHardtestSimShiftTypeChange = function(shiftType) {
    window.AppStore.hardtestSimShiftType = shiftType;
    window.renderCapacityView();
  };

  window.handleHardtestSimFromDateChange = function(val) {
    if (!val) return;
    window.AppStore.hardtestSimFromDate = val;
    // Nếu ngày bắt đầu là Thứ 5, tự động tính ngày kết thúc là hết Thứ 4 tuần tiếp theo (+6 ngày)
    const d = (window.AppStore && window.AppStore.parseDate) ? window.AppStore.parseDate(val) : new Date(val);
    if (d && !isNaN(d.getTime()) && d.getDay() === 4) {
      const endWed = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 6);
      const pad = n => String(n).padStart(2, '0');
      const toVal = `${endWed.getFullYear()}-${pad(endWed.getMonth() + 1)}-${pad(endWed.getDate())}`;
      window.AppStore.hardtestSimToDate = toVal;
      const toInp = document.getElementById('hardtest-sim-to-date');
      if (toInp) toInp.value = toVal;
    }
    window.renderCapacityView();
    window.showToast('info', `Total Hardtest: Đã chuyển kỳ ${window.AppStore.hardtestSimFromDate} ➜ ${window.AppStore.hardtestSimToDate || val}`);
  };

  window.handleHardtestSimToDateChange = function(val) {
    if (!val) return;
    window.AppStore.hardtestSimToDate = val;
    window.renderCapacityView();
    window.showToast('info', `Total Hardtest: Đã chuyển ngày kết thúc ${val}`);
  };

  window.handleHardtestSimDatePreset = function(fromD, toD) {
    window.AppStore.hardtestSimFromDate = fromD;
    window.AppStore.hardtestSimToDate = toD;
    window.renderCapacityView();
    window.showToast('success', `Total Hardtest: Đã chọn giai đoạn ${fromD} ➜ ${toD}`);
  };

  window.handleHardtestSimStageFilterChange = function(stage) {
    window.AppStore.hardtestSimStageFilter = stage;
    window.renderCapacityView();
  };

  window.handleHardtestSimGroupFilterChange = function(grp) {
    window.AppStore.hardtestSimGroupFilter = grp;
    window.renderCapacityView();
  };

  window.handleHardtestSimStatusFilterChange = function(status) {
    window.AppStore.hardtestSimStatusFilter = status;
    window.renderCapacityView();
  };

  window.handleHardtestSimSearch = function(val) {
    window.AppStore.hardtestSimSearchVal = val;
    clearTimeout(searchDebounceTimer);
    searchDebounceTimer = setTimeout(() => {
      window.renderCapacityView();
    }, 250);
  };

  window.handleHardtestPlanQtyChange = function(rawRowId, val) {
    if (window.UserAuth && !window.UserAuth.canEdit()) {
      window.showToast('warning', '⚠️ Tài khoản của bạn là Viewer (Chỉ xem). Hãy đăng nhập để sửa Kế hoạch!');
      return;
    }
    const rowId = decodeURIComponent(rawRowId);
    const num = Math.max(0, parseInt(val, 10) || 0);
    if (!window.AppStore.hardtestPlanOverrides) window.AppStore.hardtestPlanOverrides = {};
    window.AppStore.hardtestPlanOverrides[rowId] = num;
    if (window.handleSaveSimPlanDraft) window.handleSaveSimPlanDraft(true);
    window.renderCapacityView();
    window.showToast('info', `Đã cập nhật Kế hoạch: ${num.toLocaleString('vi-VN')} pcs`);
  };

  function updateHardtestShiftManualTb(rawRowId, val, shiftSide) {
    if (window.UserAuth && !window.UserAuth.canEdit()) {
      window.showToast('warning', '⚠️ Tài khoản của bạn là Viewer (Chỉ xem). Hãy đăng nhập để sửa Test Block!');
      return;
    }
    const rowId = decodeURIComponent(rawRowId);
    if (!assertCumNegPriorityUnlocked(rowId, 'TOTAL_HARDTEST')) return;
    const num = Math.max(0, parseInt(val, 10) || 0);
    const tbKey = shiftSide === 'NIGHT' ? 'hardtestManualTbNight' : 'hardtestManualTbDay';
    const manKey = shiftSide === 'NIGHT' ? 'hardtestManualManNight' : 'hardtestManualManDay';
    const planKey = shiftSide === 'NIGHT' ? 'hardtestManualPlanNight' : 'hardtestManualPlanDay';
    if (!window.AppStore[tbKey]) window.AppStore[tbKey] = {};
    if (!window.AppStore[manKey]) window.AppStore[manKey] = {};
    window.AppStore[tbKey][rowId] = num;
    // Khi sửa tay số TB, xóa override Output Plan ca tương ứng để tính lại theo số TB mới
    if (window.AppStore[planKey]) delete window.AppStore[planKey][rowId];
    if (window.AppStore[manKey][rowId] === undefined) {
      window.AppStore[manKey][rowId] = Math.ceil(num / 2.0);
    }
    if (shiftSide === 'DAY') {
      if (!window.AppStore.hardtestManualTb) window.AppStore.hardtestManualTb = {};
      window.AppStore.hardtestManualTb[rowId] = num;
    }
    if (window.handleSaveSimPlanDraft) window.handleSaveSimPlanDraft(true);
    window.renderCapacityView();
    window.showToast('info', `Đã bố trí ${shiftSide === 'NIGHT' ? 'Ca Đêm' : 'Ca Ngày'}: ${num} Test Block`);
  }

  function updateHardtestShiftManualMan(rawRowId, val, shiftSide) {
    if (window.UserAuth && !window.UserAuth.canEdit()) {
      window.showToast('warning', '⚠️ Tài khoản của bạn là Viewer (Chỉ xem). Hãy đăng nhập để sửa Nhân lực!');
      return;
    }
    const rowId = decodeURIComponent(rawRowId);
    if (!assertCumNegPriorityUnlocked(rowId, 'TOTAL_HARDTEST')) return;
    const num = Math.max(0, parseInt(val, 10) || 0);
    const manKey = shiftSide === 'NIGHT' ? 'hardtestManualManNight' : 'hardtestManualManDay';
    if (!window.AppStore[manKey]) window.AppStore[manKey] = {};
    window.AppStore[manKey][rowId] = num;
    if (shiftSide === 'DAY') {
      if (!window.AppStore.hardtestManualMan) window.AppStore.hardtestManualMan = {};
      window.AppStore.hardtestManualMan[rowId] = num;
    }
    if (window.handleSaveSimPlanDraft) window.handleSaveSimPlanDraft(true);
    window.renderCapacityView();
    window.showToast('info', `Đã bố trí ${shiftSide === 'NIGHT' ? 'Ca Đêm' : 'Ca Ngày'}: ${num} Người sử dụng`);
  }

  function updateHardtestShiftManualPlan(rawRowId, val, shiftSide) {
    if (window.UserAuth && !window.UserAuth.canEdit()) {
      window.showToast('warning', '⚠️ Tài khoản của bạn là Viewer (Chỉ xem). Hãy đăng nhập để sửa Output Plan!');
      return;
    }
    const rowId = decodeURIComponent(rawRowId);
    if (!assertCumNegPriorityUnlocked(rowId, 'TOTAL_HARDTEST')) return;
    const planKey = shiftSide === 'NIGHT' ? 'hardtestManualPlanNight' : 'hardtestManualPlanDay';
    if (!window.AppStore[planKey]) window.AppStore[planKey] = {};
    const raw = (val || '').toString().replace(/\./g, '').replace(/,/g, '').trim();
    const num = parseInt(raw, 10);
    if (isNaN(num) || num < 0 || raw === '') {
      delete window.AppStore[planKey][rowId];
    } else {
      window.AppStore[planKey][rowId] = num;
    }
    if (window.handleSaveSimPlanDraft) window.handleSaveSimPlanDraft(true);
    window.renderCapacityView();
    if (window.showToast) {
      const label = shiftSide === 'NIGHT' ? 'Output Plan ca đêm' : 'OUTPUT PLAN DAY';
      window.showToast('info', !isNaN(num) && num >= 0 && raw !== '' ? `Đã cập nhật ${label}: ${num.toLocaleString('vi-VN')}` : `Đã khôi phục ${label} tự động`);
    }
  }

  window.handleHardtestManualTbDayChange = function(rawRowId, val) {
    updateHardtestShiftManualTb(rawRowId, val, 'DAY');
  };

  window.handleHardtestManualManDayChange = function(rawRowId, val) {
    updateHardtestShiftManualMan(rawRowId, val, 'DAY');
  };

  window.handleHardtestManualPlanDayChange = function(rawRowId, val) {
    updateHardtestShiftManualPlan(rawRowId, val, 'DAY');
  };

  window.handleHardtestManualTbNightChange = function(rawRowId, val) {
    updateHardtestShiftManualTb(rawRowId, val, 'NIGHT');
  };

  window.handleHardtestManualManNightChange = function(rawRowId, val) {
    updateHardtestShiftManualMan(rawRowId, val, 'NIGHT');
  };

  window.handleHardtestManualPlanNightChange = function(rawRowId, val) {
    updateHardtestShiftManualPlan(rawRowId, val, 'NIGHT');
  };

  window.handleHardtestManualTbChange = function(rawRowId, val) {
    updateHardtestShiftManualTb(rawRowId, val, 'DAY');
  };

  window.handleHardtestManualManChange = function(rawRowId, val) {
    updateHardtestShiftManualMan(rawRowId, val, 'DAY');
  };

  window.handleResetHardtestRowManual = function(rawRowId) {
    if (window.UserAuth && !window.UserAuth.canEdit()) {
      window.showToast('warning', '⚠️ Tài khoản Viewer không có quyền đặt lại!');
      return;
    }
    const rowId = decodeURIComponent(rawRowId);
    if (!assertCumNegPriorityUnlocked(rowId, 'TOTAL_HARDTEST')) return;
    [
      'hardtestManualTbDay', 'hardtestManualManDay', 'hardtestManualPlanDay',
      'hardtestManualTbNight', 'hardtestManualManNight', 'hardtestManualPlanNight',
      'hardtestManualTb', 'hardtestManualMan', 'hardtestPlanOverrides'
    ].forEach(k => {
      if (window.AppStore[k]) delete window.AppStore[k][rowId];
    });
    if (window.handleSaveSimPlanDraft) window.handleSaveSimPlanDraft(true);
    window.renderCapacityView();
    window.showToast('success', 'Đã đặt lại mã này về đề xuất chuẩn');
  };

  window.handleResetAllHardtestManual = function() {
    if (window.UserAuth && !window.UserAuth.canEdit()) {
      window.showToast('warning', '⚠️ Tài khoản Viewer không có quyền đặt lại!');
      return;
    }
    window.AppStore.hardtestManualTbDay = {};
    window.AppStore.hardtestManualManDay = {};
    window.AppStore.hardtestManualPlanDay = {};
    window.AppStore.hardtestManualTbNight = {};
    window.AppStore.hardtestManualManNight = {};
    window.AppStore.hardtestManualPlanNight = {};
    window.AppStore.hardtestManualTb = {};
    window.AppStore.hardtestManualMan = {};
    window.AppStore.hardtestManualSeqsDay = {};
    window.AppStore.hardtestManualSeqsNight = {};
    window.AppStore.hardtestPlanOverrides = {};
    if (window.handleSaveSimPlanDraft) window.handleSaveSimPlanDraft(true);
    window.renderCapacityView();
    window.showToast('success', 'Đã đặt lại toàn bộ TB, Output Plan &amp; Nhân lực về đề xuất chuẩn!');
  };

  function getHardtestExportSpec(rows) {
    const headers = [
      'STT', 'Công Đoạn', 'Workcell', 'Group Model', 'Mã 1C',
      'Kế Hoạch (Plan)', 'Thực Tế (Fact)', 'Chênh Lệch (Gap)',
      'Date Plan', 'Shift Plan', 'Cycle Time Norm', 'FTT (%)', 'Downtime (%)', 'TB Sẵn Có (Test Block)',
      'Số Test Block Cần', 'Giờ máy cần tiêu chuẩn',
      'Ca Làm Việc (Ngày)', 'Thứ Tự SX (Ngày)', 'Số Test Block Dùng (Ngày)', 'Số Người Sử Dụng (Ngày)', 'OUTPUT PLAN DAY', 'Giờ máy cần thực tế (Ngày)', 'Số lượng còn thiếu ca đêm',
      'Ca Làm Việc (Đêm)', 'Thứ Tự SX (Đêm)', 'Số Test Block Dùng (Đêm)', 'Số Người Sử Dụng (Đêm)', 'Output Plan ca đêm', 'Giờ máy cần thực tế (Đêm)', 'Số lượng còn thiếu tổng',
      'Ghi Chú', 'Âm Từ Ngày / Ca'
    ];
    const mapped = rows.map((r, idx) => ([
      r.displayIdx || (idx + 1),
      r.stage || '',
      r.workcell || (r.it && (r.it.workcell || r.it.factory)) || 'WCB',
      r.normGroup || r.group || '',
      r.model1c || '',
      r.planQty != null ? r.planQty : 0,
      r.factQty != null ? r.factQty : 0,
      r.gapQty != null ? r.gapQty : 0,
      r.datePlanLabel || '--',
      r.shiftPlanLabel || '--',
      r.ctNorm != null ? r.ctNorm : (r.ctActual || 0),
      r.fttPct != null ? r.fttPct : 0,
      r.dtTotalPct != null ? r.dtTotalPct : 0,
      r.availTb || 0,
      r.reqTb || 0,
      Number((r.stdHours || 0).toFixed(1)),
      'Ca Ngày',
      r.seqDay || '',
      r.manualTbDay || 0,
      r.manualManDay || 0,
      r.dayOutput || 0,
      Number((r.dayActualHours || 0).toFixed(1)),
      r.nightShortage > 0 ? -r.nightShortage : 0,
      'Ca Đêm',
      r.seqNight || '',
      r.manualTbNight || 0,
      r.manualManNight || 0,
      r.nightOutput || 0,
      Number((r.nightActualHours || 0).toFixed(1)),
      r.finalShortage > 0 ? -r.finalShortage : 0,
      (window.AppStore && window.AppStore.simManualNotes && window.AppStore.simManualNotes[r.rowId]) ? window.AppStore.simManualNotes[r.rowId] : '',
      r.cumNegOriginLabel || '--'
    ]));
    return { headers, rows: mapped };
  }

  window.handleExportHardtestSimCSV = function() {
    const rows = window.AppStore.lastProcessedHardtestSimRows || [];
    if (rows.length === 0) {
      window.showToast('warning', 'Không có dữ liệu giả lập Total Hardtest để xuất!');
      return;
    }

    const _defExpWeek = (window.AppStore && window.AppStore.getFactoryWeekRange) ? window.AppStore.getFactoryWeekRange() : null;
    const fromDate = window.AppStore.hardtestSimFromDate || window.AppStore.simFromDate || window.AppStore.fromDate || (_defExpWeek ? _defExpWeek.fromDate : '2026-11-05');
    const toDate = window.AppStore.hardtestSimToDate || window.AppStore.simToDate || window.AppStore.toDate || (_defExpWeek ? _defExpWeek.toDate : '2026-11-05');
    const now = new Date();
    const dateStr = `${now.getFullYear()}${String(now.getMonth()+1).padStart(2,'0')}${String(now.getDate()).padStart(2,'0')}_${String(now.getHours()).padStart(2,'0')}${String(now.getMinutes()).padStart(2,'0')}`;

    const spec = getHardtestExportSpec(rows);
    let csv = '\uFEFF';
    csv += `# AJAX PROPLAN MES - GIẢ LẬP ĐIỀU ĐỘ TOTAL HARDTEST & TEST BLOCK & NHÂN LỰC (29 CỘT)\n`;
    csv += `# Giai đoạn: ${fromDate} ➜ ${toDate} | Người lập: ${getSimPlannerName()} | Xuất ngày: ${now.toLocaleString('vi-VN')}\n`;
    csv += `# Quy chuẩn: 1 Người phụ trách 2 Test Block | Ca Ngày 10.83h | Ca Đêm 10.58h\n\n`;
    csv += spec.headers.map(h => `"${h}"`).join(',') + '\n';

    spec.rows.forEach(vals => {
      csv += vals.map(v => typeof v === 'number' ? v : `"${String(v).replace(/"/g, '""')}"`).join(',') + '\n';
    });

    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `Gia_Lap_Tai_Total_Hardtest_${fromDate}_den_${toDate}_${dateStr}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    window.showToast('success', `📥 Đã xuất file CSV Giả lập Total Hardtest (${rows.length} dòng)!`);
  };

  window.handleCopyHardtestSimClipboard = function() {
    const rows = window.AppStore.lastProcessedHardtestSimRows || [];
    if (rows.length === 0) {
      window.showToast('warning', 'Không có dữ liệu giả lập Total Hardtest để sao chép!');
      return;
    }

    const spec = getHardtestExportSpec(rows);
    let tsv = spec.headers.map(sanitizeTsvCell).join('\t') + '\n';
    spec.rows.forEach(vals => {
      tsv += vals.map(sanitizeTsvCell).join('\t') + '\n';
    });

    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(tsv).then(() => {
        window.showToast('success', `📋 Đã sao chép ${rows.length} dòng! Mở Google Sheets và bấm Ctrl+V để dán.`);
      }).catch(() => {
        fallbackCopyText(tsv);
      });
    } else {
      fallbackCopyText(tsv);
    }

    function fallbackCopyText(text) {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      try {
        document.execCommand('copy');
        window.showToast('success', `📋 Đã sao chép ${rows.length} dòng! Mở Google Sheets và bấm Ctrl+V để dán.`);
      } catch (e) {
        window.showToast('error', 'Không thể sao chép tự động. Vui lòng bấm nút Xuất Sheet CSV!');
      }
      document.body.removeChild(ta);
    }
  };

  window.handleCapacityGroupChange = function(grp) {
    window.AppStore.selectedCapacityGroup = grp;
    window.renderCapacityView();
    window.showToast('info', grp === 'ALL' ? 'Hiển thị tất cả Group Model' : `Đã lọc: ${grp}`);
  };

  window.handleCapacityLineChange = function(lineId) {
    window.AppStore.selectedCapacityLine = lineId;
    window.renderCapacityView();
    window.showToast('info', lineId === 'ALL' ? 'Hiển thị tất cả Line' : `Đã lọc: Line ${lineId}`);
  };

  window.handleCapacityShiftHoursChange = function(val) {
    window.AppStore.capacityShiftHours = parseFloat(val);
    window.renderCapacityView();
    window.showToast('success', `Đã cập nhật quy chuẩn thời gian ca: ${val} giờ`);
  };

  window.handleCapacityModeChange = function(mode) {
    window.AppStore.capacityViewMode = mode;
    window.renderCapacityView();
    if (mode === 'SIMULATOR' && typeof window.handleCheckAndSyncCompletedPlan === 'function') {
      window.handleCheckAndSyncCompletedPlan(false);
    }
  };

  window.handleCapacitySearch = function(val) {
    clearTimeout(searchDebounceTimer);
    searchDebounceTimer = setTimeout(() => {
      window.renderCapacityView();
    }, 250);
  };

  window.handleResetCapacityFilters = function() {
    window.AppStore.selectedCapacityGroup = 'ALL';
    window.AppStore.selectedCapacityLine = 'ALL';
    window.AppStore.capacityShiftHours = 21.41;
    const sInput = document.getElementById('capacitySearchInput');
    if (sInput) sInput.value = '';
    window.renderCapacityView();
    window.showToast('success', 'Đã đặt lại bộ lọc Capacity về mặc định!');
  };

  window.handleSimulatorGroupChange = function(grp) {
    window.AppStore.selectedSimulatorGroup = grp;
    const data = window.AppStore.getAssemblyCapacityData();
    const firstBoard = (data.items || []).find(it => it.group === grp);
    if (firstBoard) {
      window.AppStore.selectedSimulatorBoard = firstBoard.board;
    }
    window.renderCapacityView();
  };

  window.handleSimulatorBoardChange = function(board) {
    window.AppStore.selectedSimulatorBoard = board;
    window.renderCapacityView();
  };

  window.handleSimulatorRowLineChange = function(rowKey, newLineId) {
    if (!window.AppStore.simLineOverrides) {
      window.AppStore.simLineOverrides = {};
    }
    window.AppStore.simLineOverrides[rowKey] = newLineId;
    if (!window.AppStore.simLineOverridesDay) {
      window.AppStore.simLineOverridesDay = {};
    }
    window.AppStore.simLineOverridesDay[rowKey] = newLineId;
    window.renderCapacityView();
    window.showToast('info', `Đã chuyển sang Line ${newLineId} cho Model này.`);
  };

  window.handleSimulatorDayLineChange = function(rowKey, newLineId) {
    if (window.UserAuth && !window.UserAuth.canEdit()) {
      window.showToast('warning', '⚠️ Tài khoản của bạn là Viewer (Chỉ xem). Hãy đăng nhập quyền Chỉnh sửa hoặc Admin để thay đổi Line!');
      return;
    }
    if (newLineId && (newLineId.startsWith('Support') || newLineId === 'Support')) {
      if (!isDoorProtectModel(rowKey)) {
        window.showToast('warning', 'Line Support chỉ chuyên trách chạy các Model dòng DoorProtect (DoorProtect, DoorProtect U, Plus, Plus U)!');
        window.renderCapacityView();
        return;
      }
    }
    if (!window.AppStore.simLineOverridesDay) {
      window.AppStore.simLineOverridesDay = {};
    }
    window.AppStore.simLineOverridesDay[rowKey] = newLineId;
    window.renderCapacityView();
    window.showToast('info', newLineId === 'NONE' ? 'Đã hủy xếp Ca Ngày cho Model này.' : `Đã gán Line ${newLineId} [Ca Ngày].`);
  };

  window.handleSimulatorNightLineChange = function(rowKey, newLineId) {
    if (window.UserAuth && !window.UserAuth.canEdit()) {
      window.showToast('warning', '⚠️ Tài khoản của bạn là Viewer (Chỉ xem). Hãy đăng nhập quyền Chỉnh sửa hoặc Admin để thay đổi Line!');
      return;
    }
    if (newLineId && (newLineId.startsWith('Support') || newLineId === 'Support')) {
      if (!isDoorProtectModel(rowKey)) {
        window.showToast('warning', 'Line Support chỉ chuyên trách chạy các Model dòng DoorProtect (DoorProtect, DoorProtect U, Plus, Plus U)!');
        window.renderCapacityView();
        return;
      }
    }
    if (!window.AppStore.simLineOverridesNight) {
      window.AppStore.simLineOverridesNight = {};
    }
    window.AppStore.simLineOverridesNight[rowKey] = newLineId;
    window.renderCapacityView();
    window.showToast('info', newLineId === 'NONE' ? 'Đã hủy xếp Ca Đêm cho Model này.' : `Đã gán Line ${newLineId} [Ca Đêm].`);
  };

  window.handleResetSimulatorOptimalLines = function() {
    if (window.UserAuth && !window.UserAuth.canEdit()) {
      window.showToast('warning', '⚠️ Tài khoản của bạn là Viewer (Chỉ xem). Không thể đặt lại Line sản xuất!');
      return;
    }
    window.AppStore.simLineOverrides = {};
    window.AppStore.simLineOverridesDay = {};
    window.AppStore.simLineOverridesNight = {};
    window.AppStore.simManualLinesDay = {};
    window.AppStore.simManualLinesNight = {};
    window.AppStore.simManualSeqsDay = {};
    window.AppStore.simManualSeqsNight = {};
    window.AppStore.simManualPfDay = {};
    window.AppStore.simManualPfNight = {};
    window.AppStore.simManualPlanDay = {};
    window.AppStore.simManualPlanNight = {};
    window.renderCapacityView();
    window.showToast('success', 'Đã đặt lại toàn bộ Line sản xuất Ca Ngày & Ca Đêm về đề xuất tối ưu nhất!');
  };

  window.handleSimulatorStageFilterChange = function(stage) {
    window.AppStore.simStageFilter = stage;
    window.AppStore.simPageIndex = 0;
    window.renderCapacityView();
  };

  window.handleSimulatorPlanStatusFilterChange = function(status) {
    window.AppStore.simPlanStatusFilter = status;
    window.AppStore.simPageIndex = 0;
    window.renderCapacityView();
  };

  window.handleSimulatorGroupFilterChange = function(grp) {
    window.AppStore.simGroupFilter = grp;
    window.AppStore.simPageIndex = 0;
    window.renderCapacityView();
  };

  window.handleSimulatorSearch = function(val) {
    window.AppStore.simSearchVal = val;
    window.AppStore.simPageIndex = 0;
    clearTimeout(searchDebounceTimer);
    searchDebounceTimer = setTimeout(() => {
      window.renderCapacityView();
    }, 250);
  };

  window.handleSimulatorPageChange = function(pageIdx) {
    window.AppStore.simPageIndex = pageIdx;
    window.renderCapacityView();
  };

  window.handleSimulatorPageSizeChange = function(val) {
    window.AppStore.simPageSize = parseInt(val, 10);
    window.AppStore.simPageIndex = 0;
    window.renderCapacityView();
  };

  // Assembly Simulator Date Range Handlers
  window.handleSimFromDateChange = function(val) {
    if (!val) return;
    window.AppStore.simFromDate = val;
    window.AppStore.fromDate = val;
    // Nếu ngày bắt đầu là Thứ 5, tự động tính ngày kết thúc là hết Thứ 4 tuần tiếp theo (+6 ngày)
    const d = (window.AppStore && window.AppStore.parseDate) ? window.AppStore.parseDate(val) : new Date(val);
    if (d && !isNaN(d.getTime()) && d.getDay() === 4) {
      const endWed = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 6);
      const pad = n => String(n).padStart(2, '0');
      const toVal = `${endWed.getFullYear()}-${pad(endWed.getMonth() + 1)}-${pad(endWed.getDate())}`;
      window.AppStore.simToDate = toVal;
      window.AppStore.toDate = toVal;
      const toInp = document.getElementById('simToDateInput');
      if (toInp) toInp.value = toVal;
    }
    window.AppStore.simPageIndex = 0;
    window.renderCapacityView();
    window.showToast('info', `Assembly: Đã cập nhật kỳ ${window.AppStore.simFromDate} ➜ ${window.AppStore.simToDate || val}`);
  };

  window.handleSimToDateChange = function(val) {
    if (!val) return;
    window.AppStore.simToDate = val;
    window.AppStore.toDate = val;
    window.AppStore.simPageIndex = 0;
    window.renderCapacityView();
    window.showToast('info', `Assembly: Đã cập nhật ngày kết thúc ${val}`);
  };

  window.handleSimDateRangePreset = function(fromD, toD) {
    window.AppStore.simFromDate = fromD;
    window.AppStore.simToDate = toD;
    window.AppStore.fromDate = fromD;
    window.AppStore.toDate = toD;
    window.AppStore.simPageIndex = 0;
    window.renderCapacityView();
    window.showToast('success', `Assembly: Đã chọn giai đoạn ${fromD} ➜ ${toD}`);
  };

  // Assembly 21-Column Table Line Assignment Handlers
  window.handleTableLineDayChange = function(rowKey, lineId) {
    if (!assertCumNegPriorityUnlocked(rowKey, 'ASSEMBLY')) return;
    if (!window.AppStore.simManualLinesDay) window.AppStore.simManualLinesDay = {};
    if (!window.AppStore.simLineOverridesDay) window.AppStore.simLineOverridesDay = {};
    if (!window.AppStore.simLineOverrides) window.AppStore.simLineOverrides = {};

    const cleanVal = (lineId || '').trim();
    if (!cleanVal || cleanVal === 'NONE') {
      window.AppStore.simManualLinesDay[rowKey] = 'NONE';
      window.AppStore.simLineOverridesDay[rowKey] = 'NONE';
      window.AppStore.simLineOverrides[rowKey] = 'NONE';
    } else {
      window.AppStore.simManualLinesDay[rowKey] = cleanVal;
      window.AppStore.simLineOverridesDay[rowKey] = cleanVal;
      window.AppStore.simLineOverrides[rowKey] = cleanVal;
    }
    if (window.handleSaveSimPlanDraft) window.handleSaveSimPlanDraft(true);
    window.renderCapacityView();
    if (window.showToast) {
      window.showToast('info', cleanVal ? `Ca Ngày: Đã gán sang Chuyền ${cleanVal}` : 'Ca Ngày: Đã xóa gán Chuyền');
    }
  };

  window.handleTableLineNightChange = function(rowKey, lineId) {
    if (!assertCumNegPriorityUnlocked(rowKey, 'ASSEMBLY')) return;
    if (!window.AppStore.simManualLinesNight) window.AppStore.simManualLinesNight = {};
    if (!window.AppStore.simLineOverridesNight) window.AppStore.simLineOverridesNight = {};

    const cleanVal = (lineId || '').trim();
    if (!cleanVal || cleanVal === 'NONE') {
      window.AppStore.simManualLinesNight[rowKey] = 'NONE';
      window.AppStore.simLineOverridesNight[rowKey] = 'NONE';
    } else {
      window.AppStore.simManualLinesNight[rowKey] = cleanVal;
      window.AppStore.simLineOverridesNight[rowKey] = cleanVal;
    }
    if (window.handleSaveSimPlanDraft) window.handleSaveSimPlanDraft(true);
    window.renderCapacityView();
    if (window.showToast) {
      window.showToast('info', cleanVal ? `Ca Đêm: Đã gán sang Chuyền ${cleanVal}` : 'Ca Đêm: Đã xóa gán Chuyền');
    }
  };

  window.handleTableSeqDayChange = function(rowKey, val) {
    if (!assertCumNegPriorityUnlocked(rowKey, 'ASSEMBLY')) return;
    if (!window.AppStore.simManualSeqsDay) window.AppStore.simManualSeqsDay = {};
    const cleanVal = (val || '').trim();
    if (!cleanVal) {
      delete window.AppStore.simManualSeqsDay[rowKey];
    } else {
      window.AppStore.simManualSeqsDay[rowKey] = cleanVal;
    }
    if (window.AppStore.lastProcessedSimRows) {
      const target = window.AppStore.lastProcessedSimRows.find(r => r.rowKey === rowKey);
      if (target) target.seqDay = cleanVal;
    }
    if (window.handleSaveSimPlanDraft) window.handleSaveSimPlanDraft(true);
  };

  window.handleTableSeqNightChange = function(rowKey, val) {
    if (!assertCumNegPriorityUnlocked(rowKey, 'ASSEMBLY')) return;
    if (!window.AppStore.simManualSeqsNight) window.AppStore.simManualSeqsNight = {};
    const cleanVal = (val || '').trim();
    if (!cleanVal) {
      delete window.AppStore.simManualSeqsNight[rowKey];
    } else {
      window.AppStore.simManualSeqsNight[rowKey] = cleanVal;
    }
    if (window.AppStore.lastProcessedSimRows) {
      const target = window.AppStore.lastProcessedSimRows.find(r => r.rowKey === rowKey);
      if (target) target.seqNight = cleanVal;
    }
    if (window.handleSaveSimPlanDraft) window.handleSaveSimPlanDraft(true);
  };

  window.handleHardtestTableSeqDayChange = function(rowId, val) {
    if (!assertCumNegPriorityUnlocked(rowId, 'TOTAL_HARDTEST')) return;
    if (!window.AppStore.hardtestManualSeqsDay) window.AppStore.hardtestManualSeqsDay = {};
    const cleanVal = (val || '').trim();
    if (!cleanVal) {
      delete window.AppStore.hardtestManualSeqsDay[rowId];
    } else {
      window.AppStore.hardtestManualSeqsDay[rowId] = cleanVal;
    }
    if (window.AppStore.lastProcessedHardtestSimRows) {
      const target = window.AppStore.lastProcessedHardtestSimRows.find(r => r.rowId === rowId);
      if (target) {
        target.seqDay = cleanVal;
        const m = cleanVal.match(/\d+/);
        target.seqDayNum = m ? parseInt(m[0], 10) : Infinity;
      }
    }
    if (window.handleSaveSimPlanDraft) window.handleSaveSimPlanDraft(true);
  };

  window.handleHardtestTableSeqNightChange = function(rowId, val) {
    if (!assertCumNegPriorityUnlocked(rowId, 'TOTAL_HARDTEST')) return;
    if (!window.AppStore.hardtestManualSeqsNight) window.AppStore.hardtestManualSeqsNight = {};
    const cleanVal = (val || '').trim();
    if (!cleanVal) {
      delete window.AppStore.hardtestManualSeqsNight[rowId];
    } else {
      window.AppStore.hardtestManualSeqsNight[rowId] = cleanVal;
    }
    if (window.AppStore.lastProcessedHardtestSimRows) {
      const target = window.AppStore.lastProcessedHardtestSimRows.find(r => r.rowId === rowId);
      if (target) {
        target.seqNight = cleanVal;
        const m = cleanVal.match(/\d+/);
        target.seqNightNum = m ? parseInt(m[0], 10) : Infinity;
      }
    }
    if (window.handleSaveSimPlanDraft) window.handleSaveSimPlanDraft(true);
  };

  window.handleTablePfDayChange = function(rowKey, val) {
    if (!assertCumNegPriorityUnlocked(rowKey, 'ASSEMBLY')) return;
    if (!window.AppStore.simManualPfDay) window.AppStore.simManualPfDay = {};
    const raw = (val || '').toString().replace(/%/g, '').replace(/,/g, '.').trim();
    const num = parseFloat(raw);
    if (isNaN(num) || num <= 0 || raw === '') {
      delete window.AppStore.simManualPfDay[rowKey];
    } else {
      window.AppStore.simManualPfDay[rowKey] = Math.round(num);
    }
    if (window.handleSaveSimPlanDraft) window.handleSaveSimPlanDraft(true);
    window.renderCapacityView();
    if (window.showToast) {
      window.showToast('info', !isNaN(num) && num > 0 ? `Đã cập nhật PF% Ca Ngày: ${Math.round(num)}%` : 'Đã khôi phục PF% Ca Ngày mặc định');
    }
  };

  window.handleTablePfNightChange = function(rowKey, val) {
    if (!assertCumNegPriorityUnlocked(rowKey, 'ASSEMBLY')) return;
    if (!window.AppStore.simManualPfNight) window.AppStore.simManualPfNight = {};
    const raw = (val || '').toString().replace(/%/g, '').replace(/,/g, '.').trim();
    const num = parseFloat(raw);
    if (isNaN(num) || num <= 0 || raw === '') {
      delete window.AppStore.simManualPfNight[rowKey];
    } else {
      window.AppStore.simManualPfNight[rowKey] = Math.round(num);
    }
    if (window.handleSaveSimPlanDraft) window.handleSaveSimPlanDraft(true);
    window.renderCapacityView();
    if (window.showToast) {
      window.showToast('info', !isNaN(num) && num > 0 ? `Đã cập nhật PF% Ca Đêm: ${Math.round(num)}%` : 'Đã khôi phục PF% Ca Đêm mặc định');
    }
  };

  window.handleTablePlanDayChange = function(rowKey, val) {
    if (!assertCumNegPriorityUnlocked(rowKey, 'ASSEMBLY')) return;
    if (!window.AppStore.simManualPlanDay) window.AppStore.simManualPlanDay = {};
    const raw = (val || '').toString().replace(/\./g, '').replace(/,/g, '').trim();
    const num = parseInt(raw, 10);
    if (isNaN(num) || num < 0 || raw === '') {
      delete window.AppStore.simManualPlanDay[rowKey];
    } else {
      window.AppStore.simManualPlanDay[rowKey] = num;
    }
    if (window.handleSaveSimPlanDraft) window.handleSaveSimPlanDraft(true);
    window.renderCapacityView();
    if (window.showToast) {
      window.showToast('info', !isNaN(num) && num >= 0 ? `Đã cập nhật Plan Ca Ngày: ${num.toLocaleString('vi-VN')}` : 'Đã khôi phục Plan Ca Ngày mặc định');
    }
  };

  window.handleTablePlanNightChange = function(rowKey, val) {
    if (!assertCumNegPriorityUnlocked(rowKey, 'ASSEMBLY')) return;
    if (!window.AppStore.simManualPlanNight) window.AppStore.simManualPlanNight = {};
    const raw = (val || '').toString().replace(/\./g, '').replace(/,/g, '').trim();
    const num = parseInt(raw, 10);
    if (isNaN(num) || num < 0 || raw === '') {
      delete window.AppStore.simManualPlanNight[rowKey];
    } else {
      window.AppStore.simManualPlanNight[rowKey] = num;
    }
    if (window.handleSaveSimPlanDraft) window.handleSaveSimPlanDraft(true);
    window.renderCapacityView();
    if (window.showToast) {
      window.showToast('info', !isNaN(num) && num >= 0 ? `Đã cập nhật Plan Ca Đêm: ${num.toLocaleString('vi-VN')}` : 'Đã khôi phục Plan Ca Đêm mặc định');
    }
  };

  window.handleTableFactDayChange = function(rowKey, val) {
    if (!assertCumNegPriorityUnlocked(rowKey, 'ASSEMBLY')) return;
    if (!window.AppStore.simManualFactDay) window.AppStore.simManualFactDay = {};
    const raw = (val || '').toString().replace(/\./g, '').replace(/,/g, '').trim();
    const num = parseInt(raw, 10);
    if (isNaN(num) || num < 0 || raw === '') {
      delete window.AppStore.simManualFactDay[rowKey];
    } else {
      window.AppStore.simManualFactDay[rowKey] = num;
    }
    if (window.handleSaveSimPlanDraft) window.handleSaveSimPlanDraft(true);
    window.renderCapacityView();
    if (window.showToast) {
      window.showToast('info', !isNaN(num) && num >= 0 ? `Đã cập nhật Fact Ca Ngày: ${num.toLocaleString('vi-VN')}` : 'Đã khôi phục Fact Ca Ngày mặc định');
    }
  };

  window.handleTableFactNightChange = function(rowKey, val) {
    if (!assertCumNegPriorityUnlocked(rowKey, 'ASSEMBLY')) return;
    if (!window.AppStore.simManualFactNight) window.AppStore.simManualFactNight = {};
    const raw = (val || '').toString().replace(/\./g, '').replace(/,/g, '').trim();
    const num = parseInt(raw, 10);
    if (isNaN(num) || num < 0 || raw === '') {
      delete window.AppStore.simManualFactNight[rowKey];
    } else {
      window.AppStore.simManualFactNight[rowKey] = num;
    }
    if (window.handleSaveSimPlanDraft) window.handleSaveSimPlanDraft(true);
    window.renderCapacityView();
    if (window.showToast) {
      window.showToast('info', !isNaN(num) && num >= 0 ? `Đã cập nhật Fact Ca Đêm: ${num.toLocaleString('vi-VN')}` : 'Đã khôi phục Fact Ca Đêm mặc định');
    }
  };

  window.handleEditPlannerName = function() {
    if (window.UserAuth && !window.UserAuth.canEdit()) {
      if (window.showToast) window.showToast('warning', '⚠️ Bạn đang ở chế độ Chỉ Xem (Viewer). Không có quyền đổi tên người lập Plan!');
      return;
    }
    const currentName = getSimPlannerName();

    const newName = window.prompt('Nhập họ tên Người lập Plan:', currentName);
    if (newName !== null) {
      const trimmed = newName.trim();
      const finalName = trimmed || getLoggedInSimUserMeta().fullName || 'Bùi Anh Tuấn';
      window.AppStore.simPlannerName = finalName;
      window.AppStore._simManualPlannerOverride = finalName;
      try {
        localStorage.setItem('AJAX_SIM_PLANNER_NAME', finalName);
      } catch (e) {
        console.warn('Cannot write to localStorage:', e);
      }
      if (window.handleSaveSimPlanDraft) window.handleSaveSimPlanDraft(true);
      window.renderCapacityView();
      if (window.showToast) {
        window.showToast('success', `👤 Đã cập nhật Người lập Plan: ${finalName}`);
      }
    }
  };

  // Backward compatibility alias
  window.handleTableLineChange = window.handleTableLineDayChange;

  // Assembly Sub-Row Multi-Line Handlers (Thêm / Hủy Chuyền sản xuất song song)
  window.handleAddSubLine = function(rowKey) {
    if (!assertCumNegPriorityUnlocked(rowKey, 'ASSEMBLY')) return;
    if (!window.AppStore.simSubLines) window.AppStore.simSubLines = {};
    const cur = window.AppStore.simSubLines[rowKey] || 0;
    window.AppStore.simSubLines[rowKey] = cur + 1;
    if (window.handleSaveSimPlanDraft) window.handleSaveSimPlanDraft(true);
    renderCapacityViewPreservingScroll();
    if (window.showToast) {
      window.showToast('success', `➕ Đã thêm Chuyền phụ ${cur + 1} (Song song)! Bạn có thể chọn Chuyền Ca Ngày / Ca Đêm để cùng sản xuất.`);
    }
  };

  window.handleRemoveSubLine = function(rowKey, subIdx) {
    if (!window.AppStore.simSubLines) return;
    const subRowKey = `${rowKey}___sub_${subIdx}`;
    // Xóa toàn bộ manual inputs của Chuyền phụ này
    const dicts = [
      'simManualLinesDay', 'simManualLinesNight', 'simLineOverridesDay', 'simLineOverridesNight',
      'simLineOverrides', 'simManualSeqsDay', 'simManualSeqsNight', 'simManualPfDay', 'simManualPfNight',
      'simManualPlanDay', 'simManualPlanNight', 'simManualFactDay', 'simManualFactNight', 'simManualNotes'
    ];
    dicts.forEach(d => {
      if (window.AppStore[d] && window.AppStore[d][subRowKey] !== undefined) {
        delete window.AppStore[d][subRowKey];
      }
    });

    const cur = window.AppStore.simSubLines[rowKey] || 0;
    if (cur <= 1) {
      delete window.AppStore.simSubLines[rowKey];
    } else {
      window.AppStore.simSubLines[rowKey] = cur - 1;
    }
    if (window.handleSaveSimPlanDraft) window.handleSaveSimPlanDraft(true);
    renderCapacityViewPreservingScroll();
    if (window.showToast) {
      window.showToast('info', `🗑️ Đã hủy Chuyền phụ ${subIdx}.`);
    }
  };

  window.handleTableShiftChange = function(rowKey, shift) {
    if (!assertCumNegPriorityUnlocked(rowKey, 'ASSEMBLY')) return;
    if (!window.AppStore.simManualShifts) window.AppStore.simManualShifts = {};
    window.AppStore.simManualShifts[rowKey] = shift;
    window.renderCapacityView();
    if (window.showToast) {
      const sName = shift === 'NIGHT' ? 'Ca Đêm' : shift === 'BOTH' ? 'Cả 2 Ca' : 'Ca Ngày';
      window.showToast('info', `Đã cập nhật ca làm việc: ${sName}`);
    }
  };

  // Assembly Simulator Manual Line Assignment Handlers
  window.handleManualDayLineInput = function(rowKey, val) {
    if (window.UserAuth && !window.UserAuth.canEdit()) {
      window.showToast('warning', '⚠️ Tài khoản của bạn là Viewer (Chỉ xem). Hãy đăng nhập để sắp xếp thủ công Line!');
      return;
    }
    if (!assertCumNegPriorityUnlocked(rowKey, 'ASSEMBLY')) return;
    const cleanVal = (val || '').trim();
    if (!window.AppStore.simManualLinesDay) window.AppStore.simManualLinesDay = {};
    if (!window.AppStore.simLineOverridesDay) window.AppStore.simLineOverridesDay = {};
    if (!window.AppStore.simLineOverrides) window.AppStore.simLineOverrides = {};

    if (!cleanVal) {
      delete window.AppStore.simManualLinesDay[rowKey];
      delete window.AppStore.simLineOverridesDay[rowKey];
      delete window.AppStore.simLineOverrides[rowKey];
    } else {
      let formattedVal = cleanVal.toUpperCase();
      if (formattedVal.startsWith('SUPPORT')) {
        const num = formattedVal.replace('SUPPORT', '').trim();
        formattedVal = num ? `Support ${num}` : 'Support 1';
      }
      window.AppStore.simManualLinesDay[rowKey] = formattedVal;
      window.AppStore.simLineOverridesDay[rowKey] = formattedVal;
      window.AppStore.simLineOverrides[rowKey] = formattedVal;
    }
    window.renderCapacityView();
    window.showToast('info', cleanVal ? `Đã gán thủ công [Ca Ngày]: Line ${window.AppStore.simManualLinesDay[rowKey]}` : 'Đã xóa gán thủ công [Ca Ngày]');
  };

  window.handleManualNightLineInput = function(rowKey, val) {
    if (window.UserAuth && !window.UserAuth.canEdit()) {
      window.showToast('warning', '⚠️ Tài khoản của bạn là Viewer (Chỉ xem). Hãy đăng nhập để sắp xếp thủ công Line!');
      return;
    }
    if (!assertCumNegPriorityUnlocked(rowKey, 'ASSEMBLY')) return;
    const cleanVal = (val || '').trim();
    if (!window.AppStore.simManualLinesNight) window.AppStore.simManualLinesNight = {};
    if (!window.AppStore.simLineOverridesNight) window.AppStore.simLineOverridesNight = {};

    if (!cleanVal) {
      delete window.AppStore.simManualLinesNight[rowKey];
      delete window.AppStore.simLineOverridesNight[rowKey];
    } else {
      let formattedVal = cleanVal.toUpperCase();
      if (formattedVal.startsWith('SUPPORT')) {
        const num = formattedVal.replace('SUPPORT', '').trim();
        formattedVal = num ? `Support ${num}` : 'Support 1';
      }
      window.AppStore.simManualLinesNight[rowKey] = formattedVal;
      window.AppStore.simLineOverridesNight[rowKey] = formattedVal;
    }
    window.renderCapacityView();
    window.showToast('info', cleanVal ? `Đã gán thủ công [Ca Đêm]: Line ${window.AppStore.simManualLinesNight[rowKey]}` : 'Đã xóa gán thủ công [Ca Đêm]');
  };

  window.handleResetRowManualLine = function(rowKey) {
    if (window.UserAuth && !window.UserAuth.canEdit()) {
      window.showToast('warning', '⚠️ Tài khoản của bạn là Viewer (Chỉ xem). Không thể đặt lại dữ liệu!');
      return;
    }
    if (!assertCumNegPriorityUnlocked(rowKey, 'ASSEMBLY')) return;
    if (window.AppStore.simManualLinesDay) delete window.AppStore.simManualLinesDay[rowKey];
    if (window.AppStore.simManualLinesNight) delete window.AppStore.simManualLinesNight[rowKey];
    if (window.AppStore.simLineOverridesDay) delete window.AppStore.simLineOverridesDay[rowKey];
    if (window.AppStore.simLineOverridesNight) delete window.AppStore.simLineOverridesNight[rowKey];
    if (window.AppStore.simLineOverrides) delete window.AppStore.simLineOverrides[rowKey];
    if (window.AppStore.simManualSeqsDay) delete window.AppStore.simManualSeqsDay[rowKey];
    if (window.AppStore.simManualSeqsNight) delete window.AppStore.simManualSeqsNight[rowKey];
    if (window.AppStore.simManualPfDay) delete window.AppStore.simManualPfDay[rowKey];
    if (window.AppStore.simManualPfNight) delete window.AppStore.simManualPfNight[rowKey];
    if (window.AppStore.simManualPlanDay) delete window.AppStore.simManualPlanDay[rowKey];
    if (window.AppStore.simManualPlanNight) delete window.AppStore.simManualPlanNight[rowKey];
    window.renderCapacityView();
    window.showToast('success', 'Đã khôi phục Model về giá trị mặc định');
  };

  // Workday & Line Dispatch Handlers
  window.handleSimTargetDateChange = function(dateStr) {
    window.AppStore.simTargetDate = dateStr;
    window.renderCapacityView();
    window.showToast('info', 'Đã chuyển ngày sản xuất giả lập sang ' + dateStr);
  };

  window.handleSimScopeChange = function(scope) {
    window.AppStore.simScope = scope;
    window.renderCapacityView();
    window.showToast('info', scope === 'SINGLE' 
      ? `Đã chuyển sang: Chỉ tính thiếu hụt ngày ${window.AppStore.simTargetDate || '2026-10-26'}` 
      : `Đã chuyển sang: Thiếu hụt lũy kế chu kỳ (${window.AppStore.fromDate || '2026-10-22'} ➜ ${window.AppStore.toDate || '2026-10-26'})`);
  };

  window.handleToggleSimWorkingLine = function(shift, lineId) {
    if (window.UserAuth && !window.UserAuth.canEdit()) {
      window.showToast('warning', '⚠️ Tài khoản của bạn là Viewer (Chỉ xem). Không thể thay đổi danh sách Line đi làm!');
      return;
    }
    if (shift === 'DAY') {
      const arr = window.AppStore.simWorkingLinesDay || [];
      const set = new Set(arr);
      if (set.has(lineId)) set.delete(lineId);
      else set.add(lineId);
      window.AppStore.simWorkingLinesDay = Array.from(set);
    } else {
      const arr = window.AppStore.simWorkingLinesNight || [];
      const set = new Set(arr);
      if (set.has(lineId)) set.delete(lineId);
      else set.add(lineId);
      window.AppStore.simWorkingLinesNight = Array.from(set);
    }
    window.AppStore._simLinesManualConfigured = true;
    if (window.handleSaveSimPlanDraft) window.handleSaveSimPlanDraft(true);
    window.renderCapacityView();
  };

  function parseSimLinesFromText(txt) {
    const raw = (txt || '').split(/[,;\s]+/).map(s => s.trim().toUpperCase()).filter(Boolean);
    const lines = [];
    for (let i = 0; i < raw.length; i++) {
      const token = raw[i];
      if (token === 'LINE' && raw[i + 1] === 'SUPPORT') {
        if (i + 2 < raw.length && ['1', '2', '3'].includes(raw[i + 2])) {
          lines.push('Support ' + raw[i + 2]);
          i += 2;
        } else {
          lines.push('Support 1');
          i++;
        }
      } else if (token === 'SUPPORT' || token === 'LINESUPPORT') {
        if (i + 1 < raw.length && ['1', '2', '3'].includes(raw[i + 1])) {
          lines.push('Support ' + raw[i + 1]);
          i++;
        } else {
          lines.push('Support 1');
        }
      } else if (token === 'SUPPORT1' || token === 'LINESUPPORT1' || token === 'SUPPORT-1') {
        lines.push('Support 1');
      } else if (token === 'SUPPORT2' || token === 'LINESUPPORT2' || token === 'SUPPORT-2') {
        lines.push('Support 2');
      } else if (token === 'SUPPORT3' || token === 'LINESUPPORT3' || token === 'SUPPORT-3') {
        lines.push('Support 3');
      } else {
        lines.push(token);
      }
    }
    return Array.from(new Set(lines));
  }

  window.handleSimDayLinesTextChange = function(txt) {
    if (window.UserAuth && !window.UserAuth.canEdit()) {
      window.showToast('warning', '⚠️ Tài khoản của bạn là Viewer (Chỉ xem). Không thể thay đổi danh sách Line đi làm!');
      window.renderCapacityView();
      return;
    }
    window.AppStore.simWorkingLinesDay = parseSimLinesFromText(txt);
    window.AppStore._simLinesManualConfigured = true;
    if (window.handleSaveSimPlanDraft) window.handleSaveSimPlanDraft(true);
    window.renderCapacityView();
  };

  window.handleSimNightLinesTextChange = function(txt) {
    if (window.UserAuth && !window.UserAuth.canEdit()) {
      window.showToast('warning', '⚠️ Tài khoản của bạn là Viewer (Chỉ xem). Không thể thay đổi danh sách Line đi làm!');
      window.renderCapacityView();
      return;
    }
    window.AppStore.simWorkingLinesNight = parseSimLinesFromText(txt);
    window.AppStore._simLinesManualConfigured = true;
    if (window.handleSaveSimPlanDraft) window.handleSaveSimPlanDraft(true);
    window.renderCapacityView();
  };

  window.handleSetSimSupportLineCount = function(shift, count) {
    const isDay = shift === 'DAY';
    let lines = isDay ? [...(window.AppStore.simWorkingLinesDay || [])] : [...(window.AppStore.simWorkingLinesNight || [])];
    lines = lines.filter(l => l !== 'Support' && l !== 'Support 1' && l !== 'Support 2' && l !== 'Support 3');
    if (count >= 1) lines.push('Support 1');
    if (count >= 2) lines.push('Support 2');
    if (count >= 3) lines.push('Support 3');

    if (isDay) {
      window.AppStore.simWorkingLinesDay = lines;
    } else {
      window.AppStore.simWorkingLinesNight = lines;
    }

    window.AppStore._simLinesManualConfigured = true;
    if (window.handleSaveSimPlanDraft) window.handleSaveSimPlanDraft(true);
    window.renderCapacityView();
    const shiftLabel = isDay ? 'Ca Ngày (10.83h)' : 'Ca Đêm (10.58h)';
    if (count === 0) {
      window.showToast('info', `${shiftLabel}: Đã tắt toàn bộ Line Support.`);
    } else {
      const supLines = ['Support 1', 'Support 2', 'Support 3'].slice(0, count).join(', ');
      const totalH = (count * (isDay ? 10.83 : 10.58)).toFixed(1);
      window.showToast('success', `${shiftLabel}: Đã huy động ${count} Line Support (${supLines} • ${totalH}h)!`);
    }
  };

  window.handleSetAllSimWorkingLines = function(shift, action) {
    if (window.UserAuth && !window.UserAuth.canEdit()) {
      window.showToast('warning', '⚠️ Tài khoản của bạn là Viewer (Chỉ xem). Không thể thay đổi danh sách Line đi làm!');
      return;
    }
    const standardLines = ['1A', '2A', '3A', '1B', '2B', '3B', '1C', '2C', '3C', '1D', '2D', '3D'];
    if (shift === 'DAY') {
      if (action === 'ALL') window.AppStore.simWorkingLinesDay = [...standardLines, 'Support 1'];
      else if (action === 'NONE') window.AppStore.simWorkingLinesDay = [];
    } else {
      if (action === 'ALL') window.AppStore.simWorkingLinesNight = [...standardLines, 'Support 1'];
      else if (action === 'DEFAULT') window.AppStore.simWorkingLinesNight = ['1A', '2A', '1B', '2B', '1C'];
      else if (action === 'NONE') window.AppStore.simWorkingLinesNight = [];
    }
    window.renderCapacityView();
  };

  window.handleSimulatorWorkloadViewModeChange = function(mode) {
    window.AppStore.simWorkloadViewMode = mode;
    window.renderCapacityView();
  };

  window.handleToggleSimulatorWorkloadCollapse = function() {
    if (!window.AppStore) return;
    const isCollapsed = !window.AppStore.simWorkloadCollapsed;
    window.AppStore.simWorkloadCollapsed = isCollapsed;
    try {
      localStorage.setItem('AJAX_SIM_WORKLOAD_COLLAPSED', isCollapsed ? 'true' : 'false');
    } catch (e) {}
    if (window.renderCapacityView) {
      window.renderCapacityView();
    }
    if (window.showToast) {
      window.showToast(isCollapsed ? 'info' : 'success', isCollapsed ? '🔼 Đã thu hẹp phần Tổng hợp công suất các Line' : '🔽 Đã mở rộng phần Tổng hợp công suất các Line');
    }
  };

  window.handleAutoAllocateWorkingLines = function() {
    const capData = window.AppStore.getAssemblyCapacityData();
    const dayLines = new Set(window.AppStore.simWorkingLinesDay || []);
    const nightLines = new Set(window.AppStore.simWorkingLinesNight || []);

    if (!window.AppStore.simLineOverridesDay) window.AppStore.simLineOverridesDay = {};
    if (!window.AppStore.simLineOverridesNight) window.AppStore.simLineOverridesNight = {};
    if (!window.AppStore.simLineOverrides) window.AppStore.simLineOverrides = {};

    window.AppStore.simLineOverridesDay = {};
    window.AppStore.simLineOverridesNight = {};
    window.AppStore.simLineOverrides = {};
    window.AppStore.simManualLinesDay = {};
    window.AppStore.simManualLinesNight = {};
    window.AppStore.simManualShifts = {};

    const simScope = window.AppStore.simScope || 'CUMULATIVE';
    const _defSimWeek = (window.AppStore && window.AppStore.getFactoryWeekRange) ? window.AppStore.getFactoryWeekRange() : null;
    const fromDate = window.AppStore.simFromDate || window.AppStore.fromDate || window.AppStore.datamassFromDate || (_defSimWeek ? _defSimWeek.fromDate : '2026-11-05');
    const toDate = window.AppStore.simToDate || window.AppStore.toDate || window.AppStore.datamassToDate || (_defSimWeek ? _defSimWeek.toDate : '2026-11-05');
    const shiftFilter = window.AppStore.currentShiftFilter || window.AppStore.datamassShiftFilter || 'ALL';
    const simTargetDate = window.AppStore.simTargetDate || toDate || '2026-10-26';
    const queryFromDate = (simScope === 'SINGLE') ? simTargetDate : fromDate;
    const queryToDate = (simScope === 'SINGLE') ? simTargetDate : toDate;
    const stageFilter = window.AppStore.simStageFilter || 'ASSEMBLY';
    const planStatusFilter = window.AppStore.simPlanStatusFilter || 'GAP_NEGATIVE';
    const groupFilter = window.AppStore.simGroupFilter || 'ALL';
    const searchVal = (window.AppStore.simSearchVal || '').trim();

    const schedule = window.AppStore.getDetailedSchedule({
      fromDate: queryFromDate,
      toDate: queryToDate,
      shiftFilter,
      stageFilter: stageFilter === 'ALL' ? 'ALL' : stageFilter,
      modelFilter: groupFilter === 'ALL' ? 'ALL' : groupFilter,
      planStatusFilter,
      search1C: searchVal,
      selectedDates: window.AppStore.getActiveSelectedDates ? window.AppStore.getActiveSelectedDates(queryFromDate, queryToDate) : null
    });

    const scheduleItems = schedule.items || [];
    let allocatedCount = 0;
    let unsupportedCount = 0;

    const assignedDayHours = {};
    const assignedNightHours = {};
    const allLineIds = ['1A', '2A', '1B', '2B', '1C', '2C', '1D', '2D', '3A', '3B', '3C', '3D', 'Support 1', 'Support 2', 'Support 3', 'Support'];
    allLineIds.forEach(lid => {
      assignedDayHours[lid] = 0;
      assignedNightHours[lid] = 0;
    });

    const todayPlanRefAuto = getTodayPlanReference();
    const shortageItems = [];
    scheduleItems.forEach(it => {
      if (it.cumGapQty < 0) {
        const capInfo = resolveModelLineCapacity(it, capData);
        const rowKey = `${it.stage}___${it.model}___${it.productName1C}`.replace(/"/g, '&quot;');
        const shortage = Math.abs(it.cumGapQty);
        const estHours = (shortage * capInfo.optimalLine.actualCt) / 3600;
        const meta = resolvePlanDateAndShiftMeta(it, Number(it.cumGapQty || 0), todayPlanRefAuto, shiftFilter || 'ALL');
        shortageItems.push({ it, capInfo, rowKey, shortage, estHours, isCumNeg: !!(meta && meta.isCumNegative) });
      }
    });

    // Prioritize Âm luỹ kế first, then DoorProtect jobs for Line Support, then heavy jobs for packing
    shortageItems.sort((a, b) => {
      if (a.isCumNeg !== b.isCumNeg) return a.isCumNeg ? -1 : 1;
      const aIsDp = isDoorProtectModel(a.it);
      const bIsDp = isDoorProtectModel(b.it);
      if (aIsDp !== bIsDp) return aIsDp ? -1 : 1;
      return b.estHours - a.estHours;
    });

    shortageItems.forEach(({ it, capInfo, rowKey, shortage }) => {
      const isDp = isDoorProtectModel(it);
      const capableDay = capInfo.capableLines.filter(cl => dayLines.has(cl.lineId));
      const capableNight = capInfo.capableLines.filter(cl => nightLines.has(cl.lineId));

      let chosenDay = null;
      let dayHoursUsed = 0;
      let dayOutputProduced = 0;

      // 1. Allocate to Day Shift (Strict Limit 10.83h)
      if (capableDay.length > 0) {
        const availDay = capableDay.filter(cl => (assignedDayHours[cl.lineId] || 0) < 10.83);
        if (availDay.length > 0) {
          availDay.sort((a, b) => {
            const aIsSup = a.lineId.startsWith('Support') || a.lineId === 'Support';
            const bIsSup = b.lineId.startsWith('Support') || b.lineId === 'Support';
            // Line Support priority for DoorProtect variants:
            if (isDp && aIsSup !== bIsSup) {
              return aIsSup ? -1 : 1;
            }
            if (b.perfPct !== a.perfPct) return b.perfPct - a.perfPct;
            return (assignedDayHours[a.lineId] || 0) - (assignedDayHours[b.lineId] || 0);
          });
          chosenDay = availDay[0];
          const maxHoursForDay = Math.max(0, 10.83 - (assignedDayHours[chosenDay.lineId] || 0));
          const reqH = (shortage * chosenDay.actualCt) / 3600;
          dayHoursUsed = Math.min(reqH, maxHoursForDay);
          dayOutputProduced = Math.min(shortage, Math.floor((dayHoursUsed * 3600) / chosenDay.actualCt));
          assignedDayHours[chosenDay.lineId] = (assignedDayHours[chosenDay.lineId] || 0) + dayHoursUsed;
        } else {
          capableDay.sort((a, b) => {
            const aIsSup = a.lineId.startsWith('Support') || a.lineId === 'Support';
            const bIsSup = b.lineId.startsWith('Support') || b.lineId === 'Support';
            if (isDp && aIsSup !== bIsSup) return aIsSup ? -1 : 1;
            return (assignedDayHours[a.lineId] || 0) - (assignedDayHours[b.lineId] || 0);
          });
          chosenDay = capableDay[0];
          dayHoursUsed = 0;
          dayOutputProduced = 0;
        }

        window.AppStore.simLineOverridesDay[rowKey] = chosenDay.lineId;
        window.AppStore.simLineOverrides[rowKey] = chosenDay.lineId;
      } else {
        window.AppStore.simLineOverridesDay[rowKey] = capInfo.optimalLine.lineId;
        window.AppStore.simLineOverrides[rowKey] = capInfo.optimalLine.lineId;
      }

      // 2. Allocate remaining shortage to Night Shift (Strict Limit 10.58h)
      const remShortage = shortage - dayOutputProduced;
      if (remShortage > 0 && capableNight.length > 0) {
        let chosenNight = null;
        if (chosenDay && nightLines.has(chosenDay.lineId) && (assignedNightHours[chosenDay.lineId] || 0) < 10.58) {
          chosenNight = capInfo.capableLines.find(cl => cl.lineId === chosenDay.lineId) || null;
        }

        if (!chosenNight) {
          const availNight = capableNight.filter(cl => (assignedNightHours[cl.lineId] || 0) < 10.58);
          if (availNight.length > 0) {
            availNight.sort((a, b) => {
              const aIsSup = a.lineId.startsWith('Support') || a.lineId === 'Support';
              const bIsSup = b.lineId.startsWith('Support') || b.lineId === 'Support';
              // Line Support priority for DoorProtect variants:
              if (isDp && aIsSup !== bIsSup) {
                return aIsSup ? -1 : 1;
              }
              if (b.perfPct !== a.perfPct) return b.perfPct - a.perfPct;
              return (assignedNightHours[a.lineId] || 0) - (assignedNightHours[b.lineId] || 0);
            });
            chosenNight = availNight[0];
          } else {
            capableNight.sort((a, b) => {
              const aIsSup = a.lineId.startsWith('Support') || a.lineId === 'Support';
              const bIsSup = b.lineId.startsWith('Support') || b.lineId === 'Support';
              if (isDp && aIsSup !== bIsSup) return aIsSup ? -1 : 1;
              return (assignedNightHours[a.lineId] || 0) - (assignedNightHours[b.lineId] || 0);
            });
            chosenNight = capableNight[0];
          }
        }

        if (chosenNight) {
          window.AppStore.simLineOverridesNight[rowKey] = chosenNight.lineId;
          const maxHoursForNight = Math.max(0, 10.58 - (assignedNightHours[chosenNight.lineId] || 0));
          if (maxHoursForNight > 0) {
            const reqHN = (remShortage * chosenNight.actualCt) / 3600;
            const nightHoursUsed = Math.min(reqHN, maxHoursForNight);
            assignedNightHours[chosenNight.lineId] = (assignedNightHours[chosenNight.lineId] || 0) + nightHoursUsed;
          }
        } else {
          window.AppStore.simLineOverridesNight[rowKey] = 'NONE';
        }
      } else {
        window.AppStore.simLineOverridesNight[rowKey] = 'NONE';
      }

      if (capableDay.length > 0 || capableNight.length > 0) {
        allocatedCount++;
      } else {
        unsupportedCount++;
      }
    });

    window.renderCapacityView();
    if (unsupportedCount > 0) {
      window.showToast('warning', `Đã tự động phân bổ ${allocatedCount} Model vào Ca Ngày (10.83h) & Ca Đêm (10.58h). Có ${unsupportedCount} Model chưa có Line đi làm phù hợp!`);
    } else {
      window.showToast('success', `Đã tự động phân bổ ${allocatedCount} Model tối ưu vào Ca Ngày (10.83h) & Ca Đêm (10.58h)!`);
    }
  };

  // ==========================================
  // GOOGLE SHEETS EXPORT & LINE SEQUENCE ORDER
  // ==========================================

  function resolveSimRowNote(r) {
    if (!r || !window.AppStore || !window.AppStore.simManualNotes) return '';
    const notes = window.AppStore.simManualNotes;
    const it = r.it || {};
    const hasOwn = (k) => k && Object.prototype.hasOwnProperty.call(notes, k);
    const exactKey = r.rowKey || '';
    const unescapedExact = exactKey ? exactKey.replace(/&quot;/g, '"') : '';
    const baseKey = `${it.stage || ''}___${it.model || ''}___${it.productName1C || ''}`.replace(/"/g, '&quot;');
    const unescapedBase = baseKey.replace(/&quot;/g, '"');

    let val = '';
    if (hasOwn(exactKey)) val = notes[exactKey];
    else if (hasOwn(unescapedExact)) val = notes[unescapedExact];
    else if (hasOwn(baseKey)) val = notes[baseKey];
    else if (hasOwn(unescapedBase)) val = notes[unescapedBase];
    else if (hasOwn(it.productName1C)) val = notes[it.productName1C];
    else if (hasOwn(it.model)) val = notes[it.model];
    return String(val || '').trim();
  }

  function getUnscheduledWarningModels() {
    const rows = window.AppStore.lastProcessedSimRows || [];
    const list = [];

    rows.forEach((r, i) => {
      const hasDay = !!(r.assignedDayLineId && r.assignedDayLineId !== 'NONE' && String(r.assignedDayLineId).trim() !== '');
      const hasNight = !!(r.assignedNightLineId && r.assignedNightLineId !== 'NONE' && String(r.assignedNightLineId).trim() !== '');
      const it = r.it || {};
      const gapQty = it.cumGapQty !== undefined ? it.cumGapQty : (r.shortage ? -r.shortage : 0);
      const shortage = r.shortage !== undefined ? r.shortage : (gapQty < 0 ? Math.abs(gapQty) : 0);

      // Các Model đang thiếu sản lượng nhưng CHƯA được nhập Line SX vào Ca Ngày hoặc Ca Đêm
      if (!hasDay && !hasNight && (shortage > 0 || gapQty < 0)) {
        const itWc = (r.it && (r.it.workcell || r.it.factory)) || r.workcell || (window.AppStore && window.AppStore.getItemWorkcell ? window.AppStore.getItemWorkcell(r.it) : 'WCB');
        const wcSuffix = (window.AppStore && window.AppStore.appVersion === 'V01') ? `___${itWc}` : '';
        const rowKey = r.rowKey || `${it.stage || 'ASSEMBLY'}___${it.model || ''}___${it.productName1C || ''}${wcSuffix}`.replace(/"/g, '&quot;');
        list.push({
          idx: r.idx !== undefined ? r.idx : i,
          rowKey,
          workcell: itWc,
          stage: it.stage || 'ASSEMBLY',
          modelGroup: it.model || '',
          productName1C: it.productName1C || '',
          planQty: it.cumPlanQty || 0,
          factQty: it.cumFactQty || 0,
          gapQty,
          shortage,
          norm: r.norm || 0,
          stdHours: Math.round(((r.stdHours || 0)) * 100) / 100,
          note: resolveSimRowNote(r)
        });
      }
    });

    return list;
  }
  window.getUnscheduledWarningModels = getUnscheduledWarningModels;

  function getScheduledLineJobs() {
    const rows = window.AppStore.lastProcessedSimRows || [];
    const jobs = [];

    rows.forEach(r => {
      const itWc = r.workcell || (r.it && (r.it.workcell || r.it.factory)) || (window.AppStore && window.AppStore.getItemWorkcell ? window.AppStore.getItemWorkcell(r.it) : 'WCB');

      // 1. Day Shift scheduled job - CHỈ lấy các Model thực sự đã được sắp xếp/gán Line SX sau khi lưu
      const dayLineId = (r.assignedDayLineId && r.assignedDayLineId !== 'NONE' && String(r.assignedDayLineId).trim() !== '')
        ? String(r.assignedDayLineId).trim()
        : null;
      if (dayLineId) {
        const dayQty = (r.planDay !== undefined && r.planDay !== null && r.planDay > 0) ? r.planDay : 0;
        const dayH = (r.dayAvailHours !== undefined && r.dayAvailHours !== null && r.dayAvailHours > 0) ? r.dayAvailHours : 0;
        const dayCt = r.actualCtDay || r.norm || 0;
        const daySeq = (r.seqDay && !isNaN(parseInt(r.seqDay))) ? parseInt(r.seqDay) : ((r.seqDayNum && isFinite(r.seqDayNum)) ? r.seqDayNum : 99);
        const dayPerf = (r.perfPctDay !== undefined && r.perfPctDay !== null && r.perfPctDay !== '') ? r.perfPctDay : 100;

        jobs.push({
          lineId: dayLineId,
          workcell: itWc,
          shiftName: 'Ca Ngày',
          shiftCode: 'DAY',
          seq: daySeq,
          idx: r.idx !== undefined ? r.idx : 0,
          stage: r.it.stage || 'ASSEMBLY',
          modelGroup: r.it.model || '',
          productName1C: r.it.productName1C || '',
          planQty: r.it.cumPlanQty || 0,
          factQty: r.it.cumFactQty || 0,
          gapQty: r.it.cumGapQty !== undefined ? r.it.cumGapQty : (r.shortage ? -r.shortage : 0),
          allocatedQty: dayQty,
          actualCt: dayCt,
          perfPct: dayPerf,
          hours: Math.round(dayH * 100) / 100,
          quotaHours: 10.83,
          isZeroQuota: (dayQty === 0 && dayH === 0)
        });
      }

      // 2. Night Shift scheduled job - CHỈ lấy các Model thực sự đã được sắp xếp/gán Line SX sau khi lưu
      const nightLineId = (r.assignedNightLineId && r.assignedNightLineId !== 'NONE' && String(r.assignedNightLineId).trim() !== '')
        ? String(r.assignedNightLineId).trim()
        : null;
      if (nightLineId) {
        const nightQty = (r.planNight !== undefined && r.planNight !== null && r.planNight > 0) ? r.planNight : 0;
        const nightH = (r.nightAvailHours !== undefined && r.nightAvailHours !== null && r.nightAvailHours > 0) ? r.nightAvailHours : 0;
        const nightCt = r.actualCtNight || r.norm || 0;
        const nightSeq = (r.seqNight && !isNaN(parseInt(r.seqNight))) ? parseInt(r.seqNight) : ((r.seqNightNum && isFinite(r.seqNightNum)) ? r.seqNightNum : 99);
        const nightPerf = (r.perfPctNight !== undefined && r.perfPctNight !== null && r.perfPctNight !== '') ? r.perfPctNight : 100;

        jobs.push({
          lineId: nightLineId,
          workcell: itWc,
          shiftName: 'Ca Đêm',
          shiftCode: 'NIGHT',
          seq: nightSeq,
          idx: r.idx !== undefined ? r.idx : 0,
          stage: r.it.stage || 'ASSEMBLY',
          modelGroup: r.it.model || '',
          productName1C: r.it.productName1C || '',
          planQty: r.it.cumPlanQty || 0,
          factQty: r.it.cumFactQty || 0,
          gapQty: r.nightShortage ? -r.nightShortage : (r.it.cumGapQty || 0),
          allocatedQty: nightQty,
          actualCt: nightCt,
          perfPct: nightPerf,
          hours: Math.round(nightH * 100) / 100,
          quotaHours: 10.58,
          isZeroQuota: (nightQty === 0 && nightH === 0)
        });
      }
    });

    // Group jobs by lineId and shiftCode (and workcell in V01) to calculate sequential cumulative hours
    const lineShiftGroups = {};
    jobs.forEach(j => {
      const k = (window.AppStore && window.AppStore.appVersion === 'V01') ? `${j.workcell || 'WCB'}___${j.lineId}___${j.shiftCode}` : `${j.lineId}___${j.shiftCode}`;
      if (!lineShiftGroups[k]) lineShiftGroups[k] = [];
      lineShiftGroups[k].push(j);
    });

    Object.values(lineShiftGroups).forEach(groupJobs => {
      // Sort within the line by sequence ascending, then by original row index
      groupJobs.sort((a, b) => {
        const seqA = (a.seq !== undefined && isFinite(a.seq)) ? a.seq : 999;
        const seqB = (b.seq !== undefined && isFinite(b.seq)) ? b.seq : 999;
        if (seqA !== seqB) return seqA - seqB;
        return a.idx - b.idx;
      });

      let curH = 0;
      groupJobs.forEach((j, groupIdx) => {
        if (!isFinite(j.seq) || j.seq >= 99 || j.seq <= 0) {
          j.seq = groupIdx + 1;
        }
        j.startHours = Math.round(curH * 10) / 10;
        j.endHours = Math.round((curH + j.hours) * 10) / 10;
        curH = j.endHours;
        j.isFullQuota = j.endHours >= (j.quotaHours - 0.05);
      });
    });

    // Custom sorting: Shift (ALL DAY FIRST, then ALL NIGHT) -> Workcell (WCA first, then WCB in V01) -> Line ID -> Sequence ascending
    const lineOrder = { '1A': 1, '1B': 2, '1C': 3, '1D': 4, '2A': 5, '2B': 6, '2C': 7, '2D': 8, '3A': 9, '3B': 10, '3C': 11, '3D': 12, 'Support 1': 13, 'Support 2': 14, 'Support 3': 15, 'Support': 13 };
    jobs.sort((a, b) => {
      if (a.shiftCode !== b.shiftCode) return a.shiftCode === 'DAY' ? -1 : 1;
      if (window.AppStore && window.AppStore.appVersion === 'V01') {
        const rA = (a.workcell || 'WCB') === 'WCA' ? 1 : 2;
        const rB = (b.workcell || 'WCB') === 'WCA' ? 1 : 2;
        if (rA !== rB) return rA - rB;
      }
      const orderA = lineOrder[a.lineId] || 99;
      const orderB = lineOrder[b.lineId] || 99;
      if (orderA !== orderB) return orderA - orderB;
      if (a.seq !== b.seq) return a.seq - b.seq;
      return a.idx - b.idx;
    });

    return jobs;
  }
  window.getScheduledLineJobs = getScheduledLineJobs;

  window.handleExportCapacityScheduleGoogleSheet = function() {
    const rows = window.AppStore.lastProcessedSimRows || [];
    if (rows.length === 0) {
      window.showToast('warning', 'Chưa có Model nào trong bảng để xuất file!');
      return;
    }

    const _defSimExpWeek = (window.AppStore && window.AppStore.getFactoryWeekRange) ? window.AppStore.getFactoryWeekRange() : null;
    const fromDate = window.AppStore.simFromDate || window.AppStore.fromDate || window.AppStore.datamassFromDate || (_defSimExpWeek ? _defSimExpWeek.fromDate : '2026-11-05');
    const toDate = window.AppStore.simToDate || window.AppStore.toDate || window.AppStore.datamassToDate || (_defSimExpWeek ? _defSimExpWeek.toDate : '2026-11-05');
    const now = new Date();
    const dateStr = `${now.getFullYear()}${String(now.getMonth()+1).padStart(2,'0')}${String(now.getDate()).padStart(2,'0')}_${String(now.getHours()).padStart(2,'0')}${String(now.getMinutes()).padStart(2,'0')}`;

    let grandPlan = 0;
    let grandFact = 0;
    let grandGap = 0;
    let grandStdHours = 0;
    let grandActualHoursDay = 0;
    let grandDayAvailHours = 0;
    let grandPlanDay = 0;
    let grandFactDay = 0;
    let grandNightShortage = 0;
    let grandActualHoursNight = 0;
    let grandNightAvailHours = 0;
    let grandPlanNight = 0;
    let grandFactNight = 0;
    let grandFinalShortage = 0;

    rows.forEach(r => {
      grandPlan += (r.it.cumPlanQty || 0);
      grandFact += (r.it.cumFactQty || 0);
      grandGap += (r.it.cumGapQty || 0);
      grandStdHours += (r.stdHours || 0);
      grandActualHoursDay += (r.actualHoursDay || 0);
      grandDayAvailHours += (r.dayAvailHours || 0);
      grandPlanDay += (r.planDay || 0);
      if (r.factDay !== null && !isNaN(r.factDay) && r.factDay > 0) grandFactDay += r.factDay;
      grandNightShortage += (r.nightShortage || 0);
      grandActualHoursNight += (r.actualHoursNight || 0);
      grandNightAvailHours += (r.nightAvailHours || 0);
      grandPlanNight += (r.planNight || 0);
      if (r.factNight !== null && !isNaN(r.factNight) && r.factNight > 0) grandFactNight += r.factNight;
      grandFinalShortage += (r.finalShortage || 0);
    });

    const plannerName = (window.AppStore.simPlannerName !== undefined && window.AppStore.simPlannerName !== null)
      ? window.AppStore.simPlannerName
      : (localStorage.getItem('AJAX_SIM_PLANNER_NAME') || 'Bùi Anh Tuấn');

    let csv = '\uFEFF'; // UTF-8 BOM
    // Row 0: Tổng Cộng
    const totalRow = [
      '',
      '',
      '',
      `Người lập: ${plannerName}`,
      'Tổng Cộng :',
      grandPlan,
      grandFact,
      grandGap,
      '',
      '',
      '',
      grandStdHours.toFixed(1),
      '',
      '',
      '',
      '',
      grandActualHoursDay > 0 ? grandActualHoursDay.toFixed(1) : '',
      grandDayAvailHours > 0 ? grandDayAvailHours.toFixed(2) : '',
      grandPlanDay > 0 ? grandPlanDay : '',
      grandFactDay > 0 ? grandFactDay : '',
      grandNightShortage > 0 ? `-${grandNightShortage}` : '',
      '',
      '',
      '',
      '',
      grandActualHoursNight > 0 ? grandActualHoursNight.toFixed(1) : '',
      grandNightAvailHours > 0 ? grandNightAvailHours.toFixed(2) : '',
      grandPlanNight > 0 ? grandPlanNight : '',
      grandFactNight > 0 ? grandFactNight : '',
      grandFinalShortage > 0 ? `-${grandFinalShortage}` : '',
      '',
      ''
    ];
    csv += totalRow.map(v => typeof v === 'number' ? v : `"${v}"`).join(',') + '\n';

    // Row 1: Headers 31 cột
    const headers = [
      'STT',
      'Công Đoạn',
      'Workcell',
      'Group Model',
      'Mã Model (1C)',
      'Kế Hoạch',
      'Thực Tế',
      'Chênh Lệch',
      'Date Plan',
      'Shift Plan',
      'Cycle Time TC',
      'Tổng TG Tiêu Chuẩn',
      'Ca Làm Việc',
      'Line SX',
      'Thứ Tự SX',
      'PF %',
      'Tổng TG Cần Thực Tế 1',
      'Tổng TG Có Ca Ngày',
      'Plan Ca Ngày',
      'Fact Ca Ngày',
      'Kế hoạch Còn Thiếu Ca Đêm',
      'Ca Làm Việc',
      'Line SX',
      'Thứ Tự SX',
      'PF %',
      'Tổng TG Cần Thực Tế 2',
      'Tổng TG Có Ca Đêm',
      'Plan Ca Đêm',
      'Fact Ca Đêm',
      'Kế hoạch Còn Thiếu Tổng',
      'Ghi Chú',
      'Âm Từ Ngày / Ca'
    ];
    csv += headers.map(h => `"${h}"`).join(',') + '\n';

    // Rows 2+: Data
    rows.forEach((r, idx) => {
      const cleanModel = (r.it.productName1C || '').replace(/"/g, '""');
      const cleanGroup = (r.it.model || '').replace(/"/g, '""');
      const stdHStr = r.stdHours > 0 ? r.stdHours.toFixed(2) : '';
      const actHDayStr = r.actualHoursDay > 0 ? r.actualHoursDay.toFixed(3) : '';
      const dayAvailHStr = r.dayAvailHours > 0 ? r.dayAvailHours.toFixed(2) : '';
      const nightShortageStr = r.nightShortage > 0 ? `-${r.nightShortage}` : '';
      const perfDayStr = r.perfPctDay !== null && r.perfPctDay !== undefined && r.assignedDayLineId ? `${r.perfPctDay}%` : '';

      const actHNightStr = r.actualHoursNight > 0 ? r.actualHoursNight.toFixed(3) : '';
      const nightAvailHStr = r.nightAvailHours > 0 ? r.nightAvailHours.toFixed(2) : '';
      const finalShortageStr = r.finalShortage > 0 ? `-${r.finalShortage}` : '';
      const perfNightStr = r.perfPctNight !== null && r.perfPctNight !== undefined && r.assignedNightLineId ? `${r.perfPctNight}%` : '';

      const noteVal = resolveSimRowNote(r);
      const cleanNote = String(noteVal).replace(/"/g, '""');

      const row = [
        idx + 1,
        r.it.stage || 'ASSEMBLY',
        r.workcell || (r.it && (r.it.workcell || r.it.factory)) || 'WCB',
        cleanGroup,
        cleanModel,
        r.it.cumPlanQty || 0,
        r.it.cumFactQty || 0,
        r.it.cumGapQty || 0,
        r.datePlanLabel || '--',
        r.shiftPlanLabel || '--',
        r.norm || '',
        stdHStr,
        r.shiftTextDay || (r.shortage > 0 ? 'Ca Ngày' : ''),
        r.assignedDayLineId || '',
        r.seqDay || '',
        perfDayStr,
        actHDayStr,
        dayAvailHStr,
        r.planDay > 0 ? r.planDay : '',
        (r.factDay !== null && !isNaN(r.factDay) && r.factDay > 0) ? r.factDay : '',
        nightShortageStr,
        r.shiftTextNight || 'Ca Đêm',
        r.assignedNightLineId || '',
        r.seqNight || '',
        perfNightStr,
        actHNightStr,
        nightAvailHStr,
        r.planNight > 0 ? r.planNight : '',
        (r.factNight !== null && !isNaN(r.factNight) && r.factNight > 0) ? r.factNight : '',
        finalShortageStr,
        cleanNote,
        r.cumNegOriginLabel || '--'
      ];
      csv += row.map(v => typeof v === 'number' ? v : `"${v}"`).join(',') + '\n';
    });

    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `Tien_Do_San_Luong_Va_De_Xuat_Line_${dateStr}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);

    window.showToast('success', `📥 Đã xuất file CSV chuẩn 29 cột (${rows.length} Model kèm Date Plan, Shift Plan, Ghi Chú & Âm Từ Ngày / Ca)!`);
  };

  window.handleCopyCapacityScheduleClipboard = function() {
    const rows = window.AppStore.lastProcessedSimRows || [];
    if (rows.length === 0) {
      window.showToast('warning', 'Chưa có Model nào trong bảng để sao chép!');
      return;
    }

    const plannerName = (window.AppStore.simPlannerName !== undefined && window.AppStore.simPlannerName !== null)
      ? window.AppStore.simPlannerName
      : (localStorage.getItem('AJAX_SIM_PLANNER_NAME') || 'Bùi Anh Tuấn');

    let grandPlan = 0;
    let grandFact = 0;
    let grandGap = 0;
    let grandStdHours = 0;
    let grandActualHoursDay = 0;
    let grandDayAvailHours = 0;
    let grandPlanDay = 0;
    let grandFactDay = 0;
    let grandNightShortage = 0;
    let grandActualHoursNight = 0;
    let grandNightAvailHours = 0;
    let grandPlanNight = 0;
    let grandFactNight = 0;
    let grandFinalShortage = 0;

    rows.forEach(r => {
      grandPlan += (r.it.cumPlanQty || 0);
      grandFact += (r.it.cumFactQty || 0);
      grandGap += (r.it.cumGapQty || 0);
      grandStdHours += (r.stdHours || 0);
      grandActualHoursDay += (r.actualHoursDay || 0);
      grandDayAvailHours += (r.dayAvailHours || 0);
      grandPlanDay += (r.planDay || 0);
      if (r.factDay !== null && !isNaN(r.factDay) && r.factDay > 0) grandFactDay += r.factDay;
      grandNightShortage += (r.nightShortage || 0);
      grandActualHoursNight += (r.actualHoursNight || 0);
      grandNightAvailHours += (r.nightAvailHours || 0);
      grandPlanNight += (r.planNight || 0);
      if (r.factNight !== null && !isNaN(r.factNight) && r.factNight > 0) grandFactNight += r.factNight;
      grandFinalShortage += (r.finalShortage || 0);
    });

    const headers = [
      'STT',
      'Công Đoạn',
      'Group Model',
      'Mã Model (1C)',
      'Kế Hoạch',
      'Thực Tế',
      'Chênh Lệch',
      'Date Plan',
      'Shift Plan',
      'Cycle Time TC',
      'Tổng TG Tiêu Chuẩn',
      'Ca Làm Việc',
      'Line SX',
      'Thứ Tự SX',
      'PF %',
      'Tổng TG Cần Thực Tế 1',
      'Tổng TG Có Ca Ngày',
      'Plan Ca Ngày',
      'Fact Ca Ngày',
      'Kế hoạch Còn Thiếu Ca Đêm',
      'Ca Làm Việc',
      'Line SX',
      'Thứ Tự SX',
      'PF %',
      'Tổng TG Cần Thực Tế 2',
      'Tổng TG Có Ca Đêm',
      'Plan Ca Đêm',
      'Fact Ca Đêm',
      'Kế hoạch Còn Thiếu Tổng',
      'Ghi Chú',
      'Âm Từ Ngày / Ca'
    ];

    let tsv = '';
    // Row 0: Tổng Cộng
    const totalRow = [
      '',
      '',
      '',
      `Người lập: ${plannerName}`,
      'Tổng Cộng :',
      grandPlan,
      grandFact,
      grandGap,
      '',
      '',
      '',
      grandStdHours.toFixed(1),
      '',
      '',
      '',
      '',
      grandActualHoursDay > 0 ? grandActualHoursDay.toFixed(1) : '',
      grandDayAvailHours > 0 ? grandDayAvailHours.toFixed(2) : '',
      grandPlanDay > 0 ? grandPlanDay : '',
      grandFactDay > 0 ? grandFactDay : '',
      grandNightShortage > 0 ? `-${grandNightShortage}` : '',
      '',
      '',
      '',
      '',
      grandActualHoursNight > 0 ? grandActualHoursNight.toFixed(1) : '',
      grandNightAvailHours > 0 ? grandNightAvailHours.toFixed(2) : '',
      grandPlanNight > 0 ? grandPlanNight : '',
      grandFactNight > 0 ? grandFactNight : '',
      grandFinalShortage > 0 ? `-${grandFinalShortage}` : '',
      '',
      ''
    ];
    tsv += totalRow.join('\t') + '\n';

    // Row 1: Headers
    tsv += headers.join('\t') + '\n';

    // Rows 2+: Data
    rows.forEach((r, idx) => {
      const stdHStr = r.stdHours > 0 ? r.stdHours.toFixed(2) : '';
      const actHDayStr = r.actualHoursDay > 0 ? r.actualHoursDay.toFixed(3) : '';
      const dayAvailHStr = r.dayAvailHours > 0 ? r.dayAvailHours.toFixed(2) : '';
      const nightShortageStr = r.nightShortage > 0 ? `-${r.nightShortage}` : '';
      const perfDayStr = r.perfPctDay !== null && r.perfPctDay !== undefined && r.assignedDayLineId ? `${r.perfPctDay}%` : '';

      const actHNightStr = r.actualHoursNight > 0 ? r.actualHoursNight.toFixed(3) : '';
      const nightAvailHStr = r.nightAvailHours > 0 ? r.nightAvailHours.toFixed(2) : '';
      const finalShortageStr = r.finalShortage > 0 ? `-${r.finalShortage}` : '';
      const perfNightStr = r.perfPctNight !== null && r.perfPctNight !== undefined && r.assignedNightLineId ? `${r.perfPctNight}%` : '';

      const noteVal = resolveSimRowNote(r);
      const cleanNote = String(noteVal).replace(/[\t\r\n]/g, ' ');

      const row = [
        idx + 1,
        r.it.stage || 'ASSEMBLY',
        r.it.model || '',
        r.it.productName1C || '',
        r.it.cumPlanQty || 0,
        r.it.cumFactQty || 0,
        r.it.cumGapQty || 0,
        r.datePlanLabel || '--',
        r.shiftPlanLabel || '--',
        r.norm || '',
        stdHStr,
        r.shiftTextDay || (r.shortage > 0 ? 'Ca Ngày' : ''),
        r.assignedDayLineId || '',
        r.seqDay || '',
        perfDayStr,
        actHDayStr,
        dayAvailHStr,
        r.planDay > 0 ? r.planDay : '',
        (r.factDay !== null && !isNaN(r.factDay) && r.factDay > 0) ? r.factDay : '',
        nightShortageStr,
        r.shiftTextNight || 'Ca Đêm',
        r.assignedNightLineId || '',
        r.seqNight || '',
        perfNightStr,
        actHNightStr,
        nightAvailHStr,
        r.planNight > 0 ? r.planNight : '',
        (r.factNight !== null && !isNaN(r.factNight) && r.factNight > 0) ? r.factNight : '',
        finalShortageStr,
        cleanNote,
        r.cumNegOriginLabel || '--'
      ];
      tsv += row.map(sanitizeTsvCell).join('\t') + '\n';
    });

    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(tsv).then(() => {
        window.showToast('success', `📋 Đã sao chép bảng 29 cột (${rows.length} Model kèm Date Plan, Shift Plan, Ghi Chú & Âm Từ Ngày / Ca)! Mở Google Sheets và bấm Ctrl+V để dán ngay.`);
      }).catch(err => {
        fallbackCopyText(tsv);
      });
    } else {
      fallbackCopyText(tsv);
    }

    function fallbackCopyText(text) {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      try {
        document.execCommand('copy');
        window.showToast('success', `📋 Đã sao chép bảng 29 cột! Mở Google Sheets và bấm Ctrl+V để dán.`);
      } catch (e) {
        window.showToast('error', 'Không thể sao chép tự động. Vui lòng thử nút Xuất Google Sheets (CSV)!');
      }
      document.body.removeChild(ta);
    }
  };

  function populateLineSeqFilterOptions(allJobs) {
    const select = document.getElementById('lineSeqFilterSelect');
    if (!select) return [];
    const lineOrder = { '1A': 1, '1B': 2, '1C': 3, '1D': 4, '2A': 5, '2B': 6, '2C': 7, '2D': 8, '3A': 9, '3B': 10, '3C': 11, '3D': 12, 'Support 1': 13, 'Support 2': 14, 'Support 3': 15, 'Support': 13 };
    const scheduledLines = Array.from(new Set((allJobs || []).map(j => j.lineId).filter(Boolean))).sort((a, b) => {
      const oa = lineOrder[a] || 99;
      const ob = lineOrder[b] || 99;
      if (oa !== ob) return oa - ob;
      return String(a).localeCompare(String(b));
    });
    const currentVal = window.AppStore.lineSeqFilterLine || 'ALL';
    select.innerHTML = `<option value="ALL">-- Tất cả các Chuyền (${scheduledLines.length}) --</option>` +
      scheduledLines.map(lid => `<option value="${lid}">Line ${lid}</option>`).join('');
    if (currentVal !== 'ALL' && scheduledLines.includes(currentVal)) {
      select.value = currentVal;
    } else {
      window.AppStore.lineSeqFilterLine = 'ALL';
      select.value = 'ALL';
    }
    return scheduledLines;
  }

  window.handleLineSeqWarningNoteChange = function(inputEl, shouldSyncDraft = false) {
    if (!inputEl) return;
    const rawEnc = inputEl.getAttribute('data-row-key') || '';
    let rowKey = '';
    try { rowKey = decodeURIComponent(rawEnc); } catch (e) { rowKey = rawEnc; }
    if (!rowKey) return;

    const val = (inputEl.value || '').trim();
    const hasNote = val.length > 0;

    if (!window.AppStore.simManualNotes) window.AppStore.simManualNotes = {};
    if (!hasNote) {
      delete window.AppStore.simManualNotes[rowKey];
    } else {
      window.AppStore.simManualNotes[rowKey] = val;
    }

    inputEl.style.background = hasNote ? 'rgba(16, 185, 129, 0.12)' : 'rgba(239, 68, 68, 0.14)';
    inputEl.style.borderColor = hasNote ? 'rgba(16, 185, 129, 0.6)' : 'rgba(248, 113, 113, 0.75)';

    const tr = inputEl.closest('tr');
    if (tr) {
      const pill = tr.querySelector('.line-seq-warning-status-pill');
      if (pill) {
        pill.className = `line-seq-warning-status-pill badge ${hasNote ? 'badge-green' : 'badge-red'}`;
        pill.textContent = hasNote ? '✅ Đã ghi chú' : '⚠️ Chưa có KH';
      }
    }

    // Đồng bộ giá trị ghi chú ngược lại bảng Simulator chính mà không làm mất focus ô đang nhập
    document.querySelectorAll('.sim-table-note-input').forEach(simInp => {
      if (simInp.getAttribute('data-row-key') === rawEnc) {
        simInp.value = val;
      }
    });

    // Cập nhật bộ đếm số model còn thiếu ghi chú trong modal
    const unscheduled = getUnscheduledWarningModels();
    const missingCount = unscheduled.filter(m => !m.note).length;
    const missingBadge = document.getElementById('lineSeqWarningMissingBadge');
    if (missingBadge) {
      if (missingCount > 0) {
        missingBadge.className = 'badge badge-red';
        missingBadge.innerHTML = `⚠️ Còn ${missingCount}/${unscheduled.length} Model chưa nhập Ghi Chú`;
      } else {
        missingBadge.className = 'badge badge-green';
        missingBadge.innerHTML = `✅ Đã nhập đủ Ghi Chú (${unscheduled.length}/${unscheduled.length})`;
      }
    }
    const footerWarnSpan = document.getElementById('lineSeqFooterWarnSpan');
    if (footerWarnSpan) {
      footerWarnSpan.innerHTML = unscheduled.length > 0
        ? `⚠️ ${unscheduled.length} Model chưa gán Line (${missingCount} thiếu ghi chú)`
        : '';
    }

    if (shouldSyncDraft && window.handleSaveSimPlanDraft) {
      window.handleSaveSimPlanDraft(true);
    }
  };

  window.handleExportUnscheduledWarningCSV = function() {
    const list = getUnscheduledWarningModels();
    if (list.length === 0) {
      if (window.showToast) window.showToast('info', 'Không có Model cảnh báo nào chưa có kế hoạch!');
      return;
    }
    const now = new Date();
    const dateStr = `${now.getFullYear()}${String(now.getMonth()+1).padStart(2,'0')}${String(now.getDate()).padStart(2,'0')}_${String(now.getHours()).padStart(2,'0')}${String(now.getMinutes()).padStart(2,'0')}`;
    let csv = '\uFEFF';
    csv += `"DANH SÁCH MODEL CẢNH BÁO CHƯA CÓ KẾ HOẠCH (CHƯA INPUT LINE) - TỔNG: ${list.length} MODEL"\n`;
    const headers = ['STT', 'Công Đoạn', 'Group Model', 'Mã Model (1C)', 'Kế Hoạch', 'Thực Tế', 'Bù Thiếu', 'TG Tiêu Chuẩn (h)', 'Trạng Thái', 'Ghi Chú'];
    csv += headers.map(h => `"${h}"`).join(',') + '\n';
    list.forEach((m, idx) => {
      const row = [
        idx + 1,
        m.stage,
        m.modelGroup,
        m.productName1C,
        m.planQty,
        m.factQty,
        m.gapQty,
        m.stdHours.toFixed(2),
        'Chưa nhập Line',
        m.note || '(Chưa nhập ghi chú)'
      ];
      csv += row.map(v => typeof v === 'number' ? v : `"${String(v).replace(/"/g, '""')}"`).join(',') + '\n';
    });
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.setAttribute('download', `Canh_Bao_Model_Chua_Co_Ke_Hoach_${dateStr}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    if (window.showToast) window.showToast('success', `📥 Đã xuất CSV danh sách ${list.length} Model chưa có kế hoạch!`);
  };

  window.handleCopyUnscheduledWarningClipboard = function() {
    const list = getUnscheduledWarningModels();
    if (list.length === 0) {
      if (window.showToast) window.showToast('info', 'Không có Model cảnh báo nào chưa có kế hoạch!');
      return;
    }
    let tsv = `DANH SÁCH MODEL CẢNH BÁO CHƯA CÓ KẾ HOẠCH (CHƯA INPUT LINE)\tTổng: ${list.length} Model\n`;
    tsv += ['STT', 'Công Đoạn', 'Group Model', 'Mã Model (1C)', 'Kế Hoạch', 'Thực Tế', 'Bù Thiếu', 'TG Tiêu Chuẩn (h)', 'Trạng Thái', 'Ghi Chú'].join('\t') + '\n';
    list.forEach((m, idx) => {
      tsv += [
        idx + 1,
        m.stage,
        m.modelGroup,
        m.productName1C,
        m.planQty,
        m.factQty,
        m.gapQty,
        m.stdHours.toFixed(2),
        'Chưa nhập Line',
        String(m.note || '(Chưa nhập ghi chú)').replace(/[\t\r\n]/g, ' ')
      ].join('\t') + '\n';
    });
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(tsv).then(() => {
        if (window.showToast) window.showToast('success', `📋 Đã sao chép ${list.length} Model cảnh báo chưa có kế hoạch!`);
      }).catch(() => {});
    }
  };

  function buildUnscheduledWarningSectionHtml(unscheduledModels) {
    if (!unscheduledModels || unscheduledModels.length === 0) return '';
    const missingCount = unscheduledModels.filter(m => !m.note).length;

    const rowsHtml = unscheduledModels.map((m, idx) => {
      const hasNote = !!(m.note && m.note.trim() !== '');
      const encKey = encodeURIComponent(m.rowKey);
      const safeNoteAttr = String(m.note || '').replace(/"/g, '&quot;');
      return `
        <tr data-warning-row-key="${encKey}">
          <td style="text-align: center; color: var(--text-muted); font-size: 0.75rem;">${idx + 1}</td>
          <td style="text-align: center;">
            <span class="badge badge-blue" style="font-size: 0.68rem; font-weight: 700;">${m.stage}</span>
          </td>
          <td style="text-align: center;">
            ${renderWorkcellBadge(m.workcell)}
          </td>
          <td style="font-weight: 800; color: #f8fafc; font-size: 0.78rem;">${m.modelGroup || '--'}</td>
          <td style="font-family: var(--font-mono); font-size: 0.72rem; color: #93c5fd; max-width: 210px; word-break: break-word;">${m.productName1C}</td>
          <td class="font-mono" style="text-align: right; color: #60a5fa; font-weight: 700;">${(m.planQty || 0).toLocaleString('vi-VN')}</td>
          <td class="font-mono" style="text-align: right; color: #34d399; font-weight: 700;">${(m.factQty || 0).toLocaleString('vi-VN')}</td>
          <td class="font-mono" style="text-align: right; color: #f87171; font-weight: 800;">${(m.gapQty || 0).toLocaleString('vi-VN')}</td>
          <td class="font-mono" style="text-align: right; color: #fbbf24; font-weight: 700;">${m.stdHours.toFixed(2)}h</td>
          <td style="text-align: center; white-space: nowrap;">
            <span class="line-seq-warning-status-pill badge ${hasNote ? 'badge-green' : 'badge-red'}" style="font-size: 0.68rem; font-weight: 800;">
              ${hasNote ? '✅ Đã ghi chú' : '⚠️ Chưa có KH'}
            </span>
          </td>
          <td style="min-width: 185px; padding: 0.25rem 0.4rem;">
            <input
              type="text"
              class="line-seq-warning-note-input"
              data-row-key="${encKey}"
              value="${safeNoteAttr}"
              placeholder="⚠️ Bắt buộc nhập ghi chú..."
              required
              oninput="handleLineSeqWarningNoteChange(this, false)"
              onchange="handleLineSeqWarningNoteChange(this, true)"
              onkeydown="if(event.key==='Enter') this.blur();"
              style="width: 100%; padding: 0.3rem 0.5rem; font-size: 0.76rem; color: #f8fafc; background: ${hasNote ? 'rgba(16, 185, 129, 0.12)' : 'rgba(239, 68, 68, 0.14)'}; border: 1px solid ${hasNote ? 'rgba(16, 185, 129, 0.6)' : 'rgba(248, 113, 113, 0.75)'}; border-radius: 6px; outline: none; box-sizing: border-box;"
              title="Yêu cầu nhập ghi chú cho Model chưa được input Line"
            >
          </td>
        </tr>
      `;
    }).join('');

    return `
      <div id="lineSeqUnscheduledSection" style="margin-top: 1.5rem; border: 1px solid rgba(248, 113, 113, 0.45); border-radius: 10px; background: rgba(127, 29, 29, 0.14); overflow: hidden;">
        <div style="padding: 0.75rem 1rem; background: rgba(239, 68, 68, 0.12); border-bottom: 1px solid rgba(248, 113, 113, 0.3); display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 0.65rem;">
          <div>
            <div style="display: flex; align-items: center; gap: 0.5rem; flex-wrap: wrap;">
              <span style="font-size: 1.15rem;">⚠️</span>
              <span style="font-weight: 900; font-size: 0.9rem; color: #fca5a5;">
                DANH SÁCH MODEL CẢNH BÁO CHƯA CÓ KẾ HOẠCH (${unscheduledModels.length} Model chưa input Line)
              </span>
              <span id="lineSeqWarningMissingBadge" class="badge ${missingCount > 0 ? 'badge-red' : 'badge-green'}" style="font-size: 0.72rem; font-weight: 800;">
                ${missingCount > 0 ? `⚠️ Còn ${missingCount}/${unscheduledModels.length} Model chưa nhập Ghi Chú` : `✅ Đã nhập đủ Ghi Chú (${unscheduledModels.length}/${unscheduledModels.length})`}
              </span>
            </div>
            <div style="font-size: 0.75rem; color: #fecaca; margin-top: 0.25rem;">
              Các Model thiếu sản lượng dưới đây chưa được nhập vào Line SX nào nên không xuất trong kế hoạch theo Line. Vui lòng nhập <strong>Ghi Chú</strong> lý do / hướng xử lý.
            </div>
          </div>
          <div style="display: flex; align-items: center; gap: 0.45rem;">
            <button type="button" class="btn btn-secondary" onclick="handleExportUnscheduledWarningCSV()" style="padding: 0.25rem 0.6rem; font-size: 0.72rem; font-weight: 700; color: #fca5a5; border-color: rgba(248, 113, 113, 0.5); background: rgba(15, 23, 42, 0.75);">
              <span>📥 Xuất CSV Cảnh Báo</span>
            </button>
            <button type="button" class="btn btn-secondary" onclick="handleCopyUnscheduledWarningClipboard()" style="padding: 0.25rem 0.6rem; font-size: 0.72rem; font-weight: 700; color: #fde68a; border-color: rgba(251, 191, 36, 0.45); background: rgba(15, 23, 42, 0.75);">
              <span>📋 Copy Cảnh Báo</span>
            </button>
          </div>
        </div>
        <div style="overflow-x: auto; max-height: 360px;">
          <table class="sim-seq-table" style="width: 100%;">
            <thead style="position: sticky; top: 0; z-index: 4; background: rgba(15, 23, 42, 0.98);">
              <tr>
                <th style="width: 38px; text-align: center;">STT</th>
                <th style="width: 78px; text-align: center;">CÔNG ĐOẠN</th>
                <th style="width: 75px; text-align: center;">WORKCELL</th>
                <th style="min-width: 105px;">GROUP MODEL</th>
                <th style="min-width: 185px;">MÃ MODEL (1C)</th>
                <th style="text-align: right; min-width: 68px; color: #60a5fa;">KẾ HOẠCH</th>
                <th style="text-align: right; min-width: 65px; color: #34d399;">THỰC TẾ</th>
                <th style="text-align: right; min-width: 72px; color: #f87171;">BÙ THIẾU</th>
                <th style="text-align: right; min-width: 65px; color: #fbbf24;">TG TC</th>
                <th style="text-align: center; min-width: 92px;">CẢNH BÁO</th>
                <th style="min-width: 185px; color: #fca5a5;">GHI CHÚ (YÊU CẦU NHẬP) *</th>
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

  window.handleOpenLineSequenceModal = function() {
    const modal = document.getElementById('lineSequenceModal');
    if (!modal) return;

    window.AppStore.lineSeqFilterLine = 'ALL';
    window.AppStore.lineSeqFilterShift = 'ALL';
    if (!window.AppStore.lineSeqViewMode) window.AppStore.lineSeqViewMode = 'CARDS';

    const isV01 = (window.AppStore && window.AppStore.appVersion === 'V01');
    const wcWrap = document.getElementById('lineSeqWorkcellFilterWrap');
    if (wcWrap) wcWrap.style.display = isV01 ? 'flex' : 'none';
    const wcSelect = document.getElementById('lineSeqWorkcellFilterSelect');
    if (wcSelect) {
      wcSelect.value = window.AppStore.lineSeqFilterWorkcell || window.AppStore.factoryFilter || 'ALL';
      window.AppStore.lineSeqFilterWorkcell = wcSelect.value;
    }

    // Chỉ populate các Line thực sự đã được sắp xếp kế hoạch sau khi lưu
    const allJobs = getScheduledLineJobs();
    const filterWorkcell = window.AppStore.lineSeqFilterWorkcell || 'ALL';
    const jobsForFilter = (filterWorkcell === 'ALL') ? allJobs : allJobs.filter(j => (j.workcell || 'WCB') === filterWorkcell);
    populateLineSeqFilterOptions(jobsForFilter);

    const shiftSelect = document.getElementById('lineSeqShiftFilterSelect');
    if (shiftSelect) shiftSelect.value = 'ALL';

    const viewSelect = document.getElementById('lineSeqViewModeSelect');
    if (viewSelect) viewSelect.value = window.AppStore.lineSeqViewMode;

    window.renderLineSequenceModalContent();
    modal.style.display = 'flex';
  };

  window.closeLineSequenceModal = function() {
    const modal = document.getElementById('lineSequenceModal');
    if (modal) modal.style.display = 'none';
  };
  window.handleCloseLineSequenceModal = window.closeLineSequenceModal;

  window.handleLineSeqWorkcellFilterChange = function(wc) {
    window.AppStore.lineSeqFilterWorkcell = wc;
    const select = document.getElementById('lineSeqWorkcellFilterSelect');
    if (select && select.value !== wc) select.value = wc;
    window.renderLineSequenceModalContent();
  };

  window.handleLineSeqFilterChange = function(lineId) {
    window.AppStore.lineSeqFilterLine = lineId;
    const select = document.getElementById('lineSeqFilterSelect');
    if (select && select.value !== lineId) select.value = lineId;
    window.renderLineSequenceModalContent();
  };

  window.handleLineSeqShiftFilterChange = function(shift) {
    window.AppStore.lineSeqFilterShift = shift;
    const select = document.getElementById('lineSeqShiftFilterSelect');
    if (select && select.value !== shift) select.value = shift;
    window.renderLineSequenceModalContent();
  };

  window.handleLineSeqViewModeChange = function(mode) {
    window.AppStore.lineSeqViewMode = mode;
    const select = document.getElementById('lineSeqViewModeSelect');
    if (select && select.value !== mode) select.value = mode;
    window.renderLineSequenceModalContent();
  };

  window.renderLineSequenceModalContent = function() {
    const container = document.getElementById('lineSeqModalBody');
    const badge = document.getElementById('lineSeqModalCountBadge');
    const summaryInfo = document.getElementById('lineSeqModalSummaryInfo');
    if (!container) return;

    const allJobs = getScheduledLineJobs();
    const filterWorkcell = window.AppStore.lineSeqFilterWorkcell || 'ALL';
    const filterLine = window.AppStore.lineSeqFilterLine || 'ALL';
    const filterShift = window.AppStore.lineSeqFilterShift || 'ALL';
    const viewMode = window.AppStore.lineSeqViewMode || 'CARDS';

    const jobsForFilter = (filterWorkcell === 'ALL') ? allJobs : allJobs.filter(j => (j.workcell || 'WCB') === filterWorkcell);
    populateLineSeqFilterOptions(jobsForFilter);

    const unscheduledModels = getUnscheduledWarningModels();
    const filteredUnscheduledModels = unscheduledModels.filter(m => {
      if (filterWorkcell !== 'ALL' && (m.workcell || 'WCB') !== filterWorkcell) return false;
      return true;
    });
    const unscheduledWarningHtml = buildUnscheduledWarningSectionHtml(filteredUnscheduledModels);
    const missingNotesCount = filteredUnscheduledModels.filter(m => !m.note).length;

    const filteredJobs = allJobs.filter(j => {
      if (filterWorkcell !== 'ALL' && (j.workcell || 'WCB') !== filterWorkcell) return false;
      if (filterLine !== 'ALL' && j.lineId !== filterLine) return false;
      if (filterShift !== 'ALL' && j.shiftCode !== filterShift) return false;
      return true;
    });

    // Group jobs by Line + Shift (+ Workcell in V01)
    const groups = {};
    filteredJobs.forEach(j => {
      const groupKey = (window.AppStore && window.AppStore.appVersion === 'V01') ? `${j.workcell || 'WCB'}___${j.lineId}___${j.shiftCode}` : `${j.lineId}___${j.shiftCode}`;
      if (!groups[groupKey]) {
        groups[groupKey] = {
          workcell: j.workcell || 'WCB',
          lineId: j.lineId,
          shiftCode: j.shiftCode,
          shiftName: j.shiftName,
          quotaHours: j.quotaHours,
          totalHours: 0,
          totalQty: 0,
          jobs: []
        };
      }
      groups[groupKey].jobs.push(j);
      groups[groupKey].totalHours += j.hours;
      groups[groupKey].totalQty += j.allocatedQty;
    });

    const lineOrder = { '1A': 1, '1B': 2, '1C': 3, '1D': 4, '2A': 5, '2B': 6, '2C': 7, '2D': 8, '3A': 9, '3B': 10, '3C': 11, '3D': 12, 'Support 1': 13, 'Support 2': 14, 'Support 3': 15, 'Support': 13 };
    const groupKeys = Object.keys(groups).sort((keyA, keyB) => {
      const grpA = groups[keyA];
      const grpB = groups[keyB];
      if (grpA.shiftCode !== grpB.shiftCode) {
        return grpA.shiftCode === 'DAY' ? -1 : 1;
      }
      if (window.AppStore && window.AppStore.appVersion === 'V01') {
        const rA = grpA.workcell === 'WCA' ? 1 : 2;
        const rB = grpB.workcell === 'WCA' ? 1 : 2;
        if (rA !== rB) return rA - rB;
      }
      const orderA = lineOrder[grpA.lineId] || 99;
      const orderB = lineOrder[grpB.lineId] || 99;
      return orderA - orderB;
    });

    if (badge) {
      badge.innerText = `${groupKeys.length} Chuyền/Ca (${filteredJobs.length} Model)` +
        (filteredUnscheduledModels.length > 0 ? ` • ⚠️ ${filteredUnscheduledModels.length} Chưa có KH` : '');
    }
    if (summaryInfo) {
      const totalH = filteredJobs.reduce((s, j) => s + j.hours, 0);
      const totalQ = filteredJobs.reduce((s, j) => s + j.allocatedQty, 0);
      const warnSuffix = filteredUnscheduledModels.length > 0
        ? ` • <span id="lineSeqFooterWarnSpan" style="color:#f87171; font-weight:700;">⚠️ ${filteredUnscheduledModels.length} Model chưa gán Line (${missingNotesCount} thiếu ghi chú)</span>`
        : '<span id="lineSeqFooterWarnSpan"></span>';
      summaryInfo.innerHTML = `Tổng cộng: <strong>${filteredJobs.length} lượt chạy</strong> • <strong>${totalH.toFixed(1)} giờ máy</strong> • <strong>${totalQ.toLocaleString('vi-VN')} pcs</strong> hoàn thành${warnSuffix}.`;
    }

    if (groupKeys.length === 0) {
      container.innerHTML = `
        <div style="text-align: center; padding: 1.75rem 1rem; color: #94a3b8; border: 1px dashed rgba(255,255,255,0.12); border-radius: 10px; background: rgba(15, 23, 42, 0.45);">
          <div style="font-size: 2rem; margin-bottom: 0.5rem;">📋</div>
          <div style="font-weight: 700; font-size: 0.95rem; color: #cbd5e1;">Chưa có Model nào được gán Line sản xuất sau khi lưu!</div>
          <div style="font-size: 0.8rem; margin-top: 0.35rem;">Chỉ những Model đã nhập <strong>Line SX</strong> mới xuất hiện trong kế hoạch theo Chuyền. Các Model chưa nhập Line nằm ở danh sách cảnh báo bên dưới.</div>
        </div>
        ${unscheduledWarningHtml}
      `;
      return;
    }

    // CHẾ ĐỘ 1: XEM DẠNG 1 BẢNG TỔNG HỢP DUY NHẤT THEO THỨ TỰ LINE (Đáp ứng yêu cầu tổng hợp thành 1 bảng đúng plan)
    if (viewMode === 'TABLE') {
      const tableRowsHtml = filteredJobs.map((j, idx) => {
        const isDay = j.shiftCode === 'DAY';
        const shiftColor = isDay ? '#fbbf24' : '#c084fc';
        return `
          <tr>
            <td style="text-align: center; color: var(--text-muted); font-size: 0.75rem;">${idx + 1}</td>
            <td style="text-align: center; font-weight: 800; color: ${shiftColor}; font-size: 0.775rem;">
              ${j.shiftName}
            </td>
            <td style="text-align: center; font-weight: 900; color: #f8fafc; font-size: 0.8rem;">
              Line ${j.lineId}
            </td>
            <td style="text-align: center; font-weight: 900;">
              <span class="sim-seq-badge ${isDay ? 'day-seq' : 'night-seq'}">#${j.seq}</span>
            </td>
            <td style="text-align: center;">
              <span class="badge badge-blue" style="font-size: 0.68rem; font-weight: 700;">${j.stage}</span>
            </td>
            <td style="text-align: center;">
              ${renderWorkcellBadge(j.workcell)}
            </td>
            <td style="font-weight: 800; color: #f8fafc; font-size: 0.8rem;">
              ${j.modelGroup}
            </td>
            <td style="font-family: var(--font-mono); font-size: 0.75rem; color: #93c5fd; max-width: 300px; word-break: break-all;">
              ${j.productName1C}
            </td>
            <td class="font-mono" style="text-align: right; color: #f87171; font-weight: 700; font-size: 0.8rem;">
              ${j.gapQty.toLocaleString('vi-VN')}
            </td>
            <td class="font-mono" style="text-align: right; color: #34d399; font-weight: 800; font-size: 0.825rem;">
              +${j.allocatedQty.toLocaleString('vi-VN')}
            </td>
            <td class="font-mono" style="text-align: right; color: #cbd5e1; font-size: 0.775rem;">
              ${Math.round((Number(j.actualCt) || 0) * 10) / 10}s
            </td>
            <td class="font-mono" style="text-align: right; font-weight: 800; color: ${shiftColor}; font-size: 0.825rem;">
              ${j.hours.toFixed(1)}h
            </td>
            <td class="font-mono" style="text-align: center; color: #94a3b8; font-size: 0.75rem;">
              ${j.startHours.toFixed(1)}h ➔ ${j.endHours.toFixed(1)}h
            </td>
            <td style="text-align: center;">
              <span class="badge ${j.isZeroQuota ? 'badge-red' : 'badge-green'}" style="font-size: 0.68rem; font-weight: 800;">
                ${j.isZeroQuota ? '⚠️ Chờ quota (0h)' : (j.isFullQuota ? '✅ Đầy ca' : '✅ Trong ca')}
              </span>
            </td>
          </tr>
        `;
      }).join('');

      container.innerHTML = `
        <div class="sim-seq-group-card" style="padding: 0; overflow: hidden; border: 1px solid rgba(255,255,255,0.15);">
          <div style="overflow-x: auto; max-height: 520px;">
            <table class="sim-seq-table" style="width: 100%;">
              <thead style="position: sticky; top: 0; z-index: 5; background: rgba(15, 23, 42, 0.98);">
                <tr>
                  <th style="width: 45px; text-align: center;">STT</th>
                  <th style="width: 85px; text-align: center;">CA</th>
                  <th style="width: 80px; text-align: center;">LINE</th>
                  <th style="width: 65px; text-align: center;">THỨ TỰ</th>
                  <th style="width: 85px; text-align: center;">CÔNG ĐOẠN</th>
                  <th style="width: 75px; text-align: center;">WORKCELL</th>
                  <th style="min-width: 130px;">GROUP MODEL</th>
                  <th style="min-width: 260px;">MÃ MODEL (1C)</th>
                  <th style="text-align: right; min-width: 90px;">BÙ THIẾU</th>
                  <th style="text-align: right; min-width: 95px; color: #34d399;">SẢN LƯỢNG</th>
                  <th style="text-align: right; min-width: 55px;">CT</th>
                  <th style="text-align: right; min-width: 75px;">GIỜ CHẠY</th>
                  <th style="text-align: center; min-width: 115px;">LŨY KẾ GIỜ</th>
                  <th style="text-align: center; min-width: 95px;">ĐÁNH GIÁ</th>
                </tr>
              </thead>
              <tbody>
                ${tableRowsHtml}
              </tbody>
              <tfoot>
                <tr style="background: rgba(15, 23, 42, 0.95); font-weight: 800; border-top: 2px solid var(--border-glass);">
                  <td colspan="8" style="text-align: right; color: #fbbf24; font-size: 0.8rem; padding: 0.5rem 0.75rem;">
                    TỔNG CỘNG (${filteredJobs.length} Model):
                  </td>
                  <td class="font-mono" style="text-align: right; color: #f87171; font-weight: 800; padding: 0.5rem 0.5rem;">
                    ${filteredJobs.reduce((s, j) => s + (j.gapQty || 0), 0).toLocaleString('vi-VN')}
                  </td>
                  <td class="font-mono" style="text-align: right; color: #34d399; font-weight: 800; font-size: 0.85rem; padding: 0.5rem 0.5rem;">
                    +${filteredJobs.reduce((s, j) => s + (j.allocatedQty || 0), 0).toLocaleString('vi-VN')}
                  </td>
                  <td></td>
                  <td class="font-mono" style="text-align: right; color: #fbbf24; font-weight: 800; font-size: 0.85rem; padding: 0.5rem 0.5rem;">
                    ${filteredJobs.reduce((s, j) => s + (j.hours || 0), 0).toFixed(1)}h
                  </td>
                  <td colspan="2" style="text-align: center; color: #94a3b8; font-size: 0.75rem; padding: 0.5rem;">
                    Toàn bộ Chuyền &amp; Ca
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        </div>
        ${unscheduledWarningHtml}
      `;
      return;
    }

    // CHẾ ĐỘ 2: GOM THEO TỪNG CHUYỀN (CARD VIEW NHƯ ẢNH ĐÍNH KÈM)
    let lastSectionKey = null;
    const html = groupKeys.map(key => {
      const grp = groups[key];
      const isDay = grp.shiftCode === 'DAY';
      const shiftIcon = isDay ? '☀️' : '🌙';
      const shiftColor = isDay ? '#fbbf24' : '#c084fc';
      const isUnder = grp.totalHours <= grp.quotaHours + 0.05;

      let sectionHeaderHtml = '';
      const sectionKey = (window.AppStore && window.AppStore.appVersion === 'V01') ? `${grp.shiftCode}___${grp.workcell}` : grp.shiftCode;
      if (sectionKey !== lastSectionKey) {
        lastSectionKey = sectionKey;
        const wcText = (window.AppStore && window.AppStore.appVersion === 'V01') ? ` - XƯỞNG ${grp.workcell}` : '';
        sectionHeaderHtml = `
          <div style="margin: ${isDay ? '0.25rem' : '1.75rem'} 0 0.85rem 0; padding: 0.6rem 1rem; background: ${isDay ? 'rgba(251, 191, 36, 0.08)' : 'rgba(192, 132, 252, 0.08)'}; border: 1px solid ${isDay ? 'rgba(251, 191, 36, 0.25)' : 'rgba(192, 132, 252, 0.25)'}; border-left: 5px solid ${shiftColor}; border-radius: 6px; display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 0.5rem;">
            <div style="display: flex; align-items: center; gap: 0.5rem;">
              <span style="font-size: 1.15rem;">${shiftIcon}</span>
              <span style="font-weight: 900; font-size: 0.875rem; color: ${shiftColor}; text-transform: uppercase; letter-spacing: 0.03em;">
                ${isDay ? `CÁC CHUYỀN SẢN XUẤT CA NGÀY${wcText} (QUY CHUẨN ≤ 10.83H / LINE)` : `CÁC CHUYỀN SẢN XUẤT CA ĐÊM${wcText} (QUY CHUẨN ≤ 10.58H / LINE)`}
              </span>
            </div>
            <span style="font-size: 0.75rem; color: #94a3b8; font-weight: 600;">
              ${isDay ? '☀️ Ưu tiên chạy trước đầu tiên trong ngày' : '🌙 Tiếp quản và chạy tiếp ca đêm'}
            </span>
          </div>
        `;
      }

      const rowsHtml = grp.jobs.map(j => {
        return `
          <tr>
            <td style="text-align: center; font-weight: 900;">
              <span class="sim-seq-badge ${isDay ? 'day-seq' : 'night-seq'}">#${j.seq}</span>
            </td>
            <td style="text-align: center;">
              <span class="badge badge-blue" style="font-size: 0.68rem; font-weight: 700;">${j.stage}</span>
            </td>
            <td style="font-weight: 800; color: #f8fafc;">
              ${j.modelGroup}
            </td>
            <td style="font-family: var(--font-mono); font-size: 0.72rem; color: #93c5fd; max-width: 280px; word-break: break-all;">
              ${j.productName1C}
            </td>
            <td class="font-mono" style="text-align: right; color: #f87171; font-weight: 700;">
              ${j.gapQty.toLocaleString('vi-VN')}
            </td>
            <td class="font-mono" style="text-align: right; color: #34d399; font-weight: 800;">
              +${j.allocatedQty.toLocaleString('vi-VN')}
            </td>
            <td class="font-mono" style="text-align: right; color: #cbd5e1;">
              ${Math.round((Number(j.actualCt) || 0) * 10) / 10}s
            </td>
            <td class="font-mono" style="text-align: right; font-weight: 800; color: ${shiftColor}; font-size: 0.825rem;">
              ${j.hours.toFixed(1)}h
            </td>
            <td class="font-mono" style="text-align: center; color: #94a3b8; font-size: 0.72rem;">
              ${j.startHours.toFixed(1)}h ➔ ${j.endHours.toFixed(1)}h
            </td>
            <td style="text-align: center;">
              <span class="badge ${j.isZeroQuota ? 'badge-red' : 'badge-green'}" style="font-size: 0.68rem; font-weight: 800;">
                ${j.isZeroQuota ? '⚠️ Chờ quota (0h)' : (j.isFullQuota ? '✅ Đầy ca' : '✅ Trong ca')}
              </span>
            </td>
          </tr>
        `;
      }).join('');

      return `
        ${sectionHeaderHtml}
        <div class="sim-seq-group-card">
          <div class="sim-seq-group-header">
            <div style="display: flex; align-items: center; gap: 0.5rem; flex-wrap: wrap;">
              <span style="font-weight: 900; font-size: 0.95rem; color: #f8fafc;">Line ${grp.lineId}</span>
              ${(window.AppStore && window.AppStore.appVersion === 'V01') ? renderWorkcellBadge(grp.workcell) : ''}
              <span style="font-size: 0.8rem; font-weight: 800; color: ${shiftColor}; display: inline-flex; align-items: center; gap: 0.25rem;">
                <span>${shiftIcon}</span> <span>${grp.shiftName}</span>
              </span>
              <span class="font-mono" style="font-size: 0.8rem; color: #94a3b8;">
                (Tổng: <strong style="color: ${shiftColor};">${grp.totalHours.toFixed(1)}h</strong> / ${grp.quotaHours}h định mức)
              </span>
            </div>
            <div style="display: flex; align-items: center; gap: 0.5rem;">
              <span style="font-size: 0.75rem; color: #cbd5e1;">
                Sản lượng: <strong style="color: #34d399; font-family: var(--font-mono);">+${grp.totalQty.toLocaleString('vi-VN')} pcs</strong>
              </span>
              <span class="badge ${isUnder ? 'badge-green' : 'badge-red'}" style="font-size: 0.7rem; font-weight: 800;">
                ${isUnder ? `✅ ≤ ${grp.quotaHours}h (Đạt chuẩn)` : '❌ Vượt ca'}
              </span>
            </div>
          </div>
          <div style="overflow-x: auto;">
            <table class="sim-seq-table">
              <thead>
                <tr>
                  <th style="width: 55px; text-align: center;">THỨ TỰ</th>
                  <th style="width: 85px; text-align: center;">CÔNG ĐOẠN</th>
                  <th style="min-width: 120px;">GROUP MODEL</th>
                  <th style="min-width: 250px;">MÃ MODEL (1C)</th>
                  <th style="text-align: right; min-width: 90px;">BÙ THIẾU</th>
                  <th style="text-align: right; min-width: 95px; color: #34d399;">SẢN LƯỢNG</th>
                  <th style="text-align: right; min-width: 60px;">CT</th>
                  <th style="text-align: right; min-width: 80px; color: ${shiftColor};">GIỜ CHẠY</th>
                  <th style="text-align: center; min-width: 110px;">LŨY KẾ GIỜ</th>
                  <th style="text-align: center; min-width: 95px;">ĐÁNH GIÁ</th>
                </tr>
              </thead>
              <tbody>
                ${rowsHtml}
              </tbody>
            </table>
          </div>
        </div>
      `;
    }).join('');

    container.innerHTML = html + unscheduledWarningHtml;
  };

  /* ======================================================== */
  /* XUẤT CSV VÀ COPY GOOGLE SHEETS THEO THỨ TỰ LINE         */
  /* ======================================================== */
  window.handleExportLineSequenceGoogleSheet = function() {
    const allJobs = getScheduledLineJobs();
    const filterWorkcell = window.AppStore.lineSeqFilterWorkcell || 'ALL';
    const filterLine = window.AppStore.lineSeqFilterLine || 'ALL';
    const filterShift = window.AppStore.lineSeqFilterShift || 'ALL';

    const filteredJobs = allJobs.filter(j => {
      if (filterWorkcell !== 'ALL' && (j.workcell || 'WCB') !== filterWorkcell) return false;
      if (filterLine !== 'ALL' && j.lineId !== filterLine) return false;
      if (filterShift !== 'ALL' && j.shiftCode !== filterShift) return false;
      return true;
    });

    if (filteredJobs.length === 0) {
      if (window.showToast) window.showToast('warning', 'Chưa có Model nào được phân bổ vào các Chuyền đi làm để xuất file!');
      return;
    }

    const plannerName = (window.AppStore.simPlannerName !== undefined && window.AppStore.simPlannerName !== null)
      ? window.AppStore.simPlannerName
      : (localStorage.getItem('AJAX_SIM_PLANNER_NAME') || 'Bùi Anh Tuấn');

    const now = new Date();
    const dateStr = `${now.getFullYear()}${String(now.getMonth()+1).padStart(2,'0')}${String(now.getDate()).padStart(2,'0')}_${String(now.getHours()).padStart(2,'0')}${String(now.getMinutes()).padStart(2,'0')}`;
    const dateDisplay = now.toLocaleDateString('vi-VN');

    const totalHours = filteredJobs.reduce((s, j) => s + (j.hours || 0), 0);
    const totalQty = filteredJobs.reduce((s, j) => s + (j.allocatedQty || 0), 0);
    const totalGap = filteredJobs.reduce((s, j) => s + (j.gapQty || 0), 0);

    let csv = '\uFEFF'; // UTF-8 BOM
    // Row 0: Metadata / Summary
    csv += `"KẾ HOẠCH & THỨ TỰ SẢN XUẤT CHI TIẾT THEO TỪNG LINE - NGƯỜI LẬP: ${plannerName} (${dateDisplay}) - TỔNG: ${filteredJobs.length} LƯỢT CHẠY • ${totalHours.toFixed(1)}H MÁY • ${totalQty.toLocaleString('vi-VN')} PCS"\n`;

    // Row 1: Headers
    const headers = [
      'STT',
      'Ca Làm Việc',
      'Line SX',
      'Thứ Tự SX',
      'Công Đoạn',
      'Workcell',
      'Group Model',
      'Mã Model (1C)',
      'Bù Thiếu',
      'Sản Lượng Plan',
      'Cycle Time (s)',
      'Giờ Chạy (h)',
      'Lũy Kế Giờ',
      'Định Mức Ca',
      'Đánh Giá'
    ];
    csv += headers.map(h => `"${h}"`).join(',') + '\n';

    // Rows: Data
    filteredJobs.forEach((j, idx) => {
      const row = [
        idx + 1,
        j.shiftName,
        `Line ${j.lineId}`,
        `#${j.seq}`,
        j.stage,
        j.workcell || 'WCB',
        j.modelGroup,
        j.productName1C,
        j.gapQty,
        j.allocatedQty,
        `${j.actualCt}s`,
        j.hours.toFixed(1),
        `${j.startHours.toFixed(1)}h ➔ ${j.endHours.toFixed(1)}h`,
        `${j.quotaHours}h`,
        j.isFullQuota ? 'Đầy ca' : 'Trong ca'
      ];
      csv += row.map(v => typeof v === 'number' ? v : `"${String(v).replace(/"/g, '""')}"`).join(',') + '\n';
    });

    // Total Row
    const totalRow = [
      'Tổng Cộng',
      '',
      '',
      '',
      '',
      '',
      '',
      `${filteredJobs.length} Model`,
      totalGap,
      totalQty,
      '',
      totalHours.toFixed(1),
      '',
      '',
      ''
    ];
    csv += totalRow.map(v => typeof v === 'number' ? v : `"${String(v).replace(/"/g, '""')}"`).join(',') + '\n';
    window.__lastExportedLineSeqCsv = csv;

    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.setAttribute('download', `Ke_Hoach_Thu_Tu_San_Xuat_Theo_Line_${dateStr}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);

    if (window.showToast) {
      const missingCount = getUnscheduledWarningModels().filter(m => !m.note).length;
      const warnMsg = missingCount > 0 ? ` ⚠️ Còn ${missingCount} Model chưa có kế hoạch đang thiếu Ghi Chú!` : '';
      window.showToast(missingCount > 0 ? 'warning' : 'success', `📥 Đã xuất file CSV kế hoạch thứ tự Line (${filteredJobs.length} lượt chạy) thành công!${warnMsg}`);
    }
  };

  window.handleCopyLineSequenceClipboard = function() {
    const allJobs = getScheduledLineJobs();
    const filterWorkcell = window.AppStore.lineSeqFilterWorkcell || 'ALL';
    const filterLine = window.AppStore.lineSeqFilterLine || 'ALL';
    const filterShift = window.AppStore.lineSeqFilterShift || 'ALL';

    const filteredJobs = allJobs.filter(j => {
      if (filterWorkcell !== 'ALL' && (j.workcell || 'WCB') !== filterWorkcell) return false;
      if (filterLine !== 'ALL' && j.lineId !== filterLine) return false;
      if (filterShift !== 'ALL' && j.shiftCode !== filterShift) return false;
      return true;
    });

    if (filteredJobs.length === 0) {
      if (window.showToast) window.showToast('warning', 'Chưa có Model nào được phân bổ vào các Chuyền đi làm để sao chép!');
      return;
    }

    const plannerName = (window.AppStore.simPlannerName !== undefined && window.AppStore.simPlannerName !== null)
      ? window.AppStore.simPlannerName
      : (localStorage.getItem('AJAX_SIM_PLANNER_NAME') || 'Bùi Anh Tuấn');

    const now = new Date();
    const dateDisplay = now.toLocaleDateString('vi-VN');
    const totalHours = filteredJobs.reduce((s, j) => s + (j.hours || 0), 0);
    const totalQty = filteredJobs.reduce((s, j) => s + (j.allocatedQty || 0), 0);
    const totalGap = filteredJobs.reduce((s, j) => s + (j.gapQty || 0), 0);

    const headers = [
      'STT',
      'Ca Làm Việc',
      'Line SX',
      'Thứ Tự SX',
      'Công Đoạn',
      'Workcell',
      'Group Model',
      'Mã Model (1C)',
      'Bù Thiếu',
      'Sản Lượng Plan',
      'Cycle Time (s)',
      'Giờ Chạy (h)',
      'Lũy Kế Giờ',
      'Định Mức Ca',
      'Đánh Giá'
    ];

    let tsv = '';
    // Row 0: Summary
    tsv += `KẾ HOẠCH & THỨ TỰ SẢN XUẤT CHI TIẾT THEO TỪNG LINE\tNgười lập: ${plannerName}\tNgày: ${dateDisplay}\tTổng: ${filteredJobs.length} lượt chạy\t${totalHours.toFixed(1)} giờ máy\t${totalQty.toLocaleString('vi-VN')} pcs\n`;
    
    // Row 1: Headers
    tsv += headers.join('\t') + '\n';

    // Rows: Data
    filteredJobs.forEach((j, idx) => {
      const row = [
        idx + 1,
        j.shiftName,
        `Line ${j.lineId}`,
        `#${j.seq}`,
        j.stage,
        j.workcell || 'WCB',
        j.modelGroup,
        j.productName1C,
        j.gapQty,
        j.allocatedQty,
        `${j.actualCt}s`,
        j.hours.toFixed(1),
        `${j.startHours.toFixed(1)}h ➔ ${j.endHours.toFixed(1)}h`,
        `${j.quotaHours}h`,
        j.isFullQuota ? 'Đầy ca' : 'Trong ca'
      ];
      tsv += row.join('\t') + '\n';
    });

    // Total Row
    const totalRow = [
      'Tổng Cộng',
      '',
      '',
      '',
      '',
      '',
      `${filteredJobs.length} Model`,
      totalGap,
      totalQty,
      '',
      totalHours.toFixed(1),
      '',
      '',
      ''
    ];
    tsv += totalRow.join('\t') + '\n';
    window.__lastCopiedLineSeqTsv = tsv;

    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(tsv).then(() => {
        if (window.showToast) {
          const missingCount = getUnscheduledWarningModels().filter(m => !m.note).length;
          const warnMsg = missingCount > 0 ? ` ⚠️ Còn ${missingCount} Model chưa có kế hoạch đang thiếu Ghi Chú!` : '';
          window.showToast(missingCount > 0 ? 'warning' : 'success', `📋 Đã sao chép Kế hoạch thứ tự Line (${filteredJobs.length} lượt chạy) vào Clipboard! Dán ngay (Ctrl+V) vào Google Sheets.${warnMsg}`);
        }
      }).catch(err => {
        fallbackCopyText(tsv);
      });
    } else {
      fallbackCopyText(tsv);
    }

    function fallbackCopyText(text) {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      try {
        document.execCommand('copy');
        if (window.showToast) {
          window.showToast('success', `📋 Đã sao chép Kế hoạch thứ tự Line! Mở Google Sheets và bấm Ctrl+V để dán.`);
        }
      } catch (e) {
        if (window.showToast) {
          window.showToast('error', 'Không thể sao chép tự động. Vui lòng thử nút Xuất Google Sheets (CSV)!');
        }
      }
      document.body.removeChild(ta);
    }
  };

  // ========================================================
  // HARDTEST SHIFT SEQUENCE MODAL & SCHEDULING (THỨ TỰ THEO CA)
  // ========================================================
  function getUnscheduledHardtestWarningModels() {
    const rows = window.AppStore.lastProcessedHardtestSimRows || [];
    const list = [];
    rows.forEach((r, i) => {
      const hasDay = (r.manualTbDay > 0 || r.dayOutput > 0);
      const hasNight = (r.manualTbNight > 0 || r.nightOutput > 0);
      const gapQty = r.gapQty || 0;
      if (!hasDay && !hasNight && gapQty < 0) {
        list.push({
          idx: r.idx !== undefined ? r.idx : i,
          rowId: r.rowId,
          workcell: r.workcell || (r.it && (r.it.workcell || r.it.factory)) || 'WCB',
          stage: r.stage || 'HARD TEST',
          modelGroup: r.normGroup || r.group || '',
          productName1C: r.model1c || '',
          board: r.board || '',
          planQty: r.planQty || 0,
          factQty: r.factQty || 0,
          gapQty: gapQty,
          shortage: Math.abs(gapQty),
          availTb: r.availTb || 0,
          reqTb: r.reqTb || 0,
          stdHours: Math.round((r.stdHours || 0) * 100) / 100,
          note: (window.AppStore && window.AppStore.simManualNotes && window.AppStore.simManualNotes[r.rowId]) ? window.AppStore.simManualNotes[r.rowId] : ''
        });
      }
    });
    return list;
  }
  window.getUnscheduledHardtestWarningModels = getUnscheduledHardtestWarningModels;

  function getScheduledHardtestShiftJobs() {
    const rows = window.AppStore.lastProcessedHardtestSimRows || [];
    const jobs = [];

    rows.forEach(r => {
      const itWc = r.workcell || (r.it && (r.it.workcell || r.it.factory)) || (window.AppStore && window.AppStore.getItemWorkcell ? window.AppStore.getItemWorkcell(r.it) : 'WCB');

      // 1. Ca Ngày
      const hasDayJob = (r.manualTbDay > 0 || r.dayOutput > 0 || (r.seqDay && r.seqDay.trim() !== ''));
      if (hasDayJob) {
        const dayQty = (r.dayOutput !== undefined && r.dayOutput !== null && r.dayOutput > 0) ? r.dayOutput : 0;
        const dayH = (r.dayActualHours !== undefined && r.dayActualHours !== null && r.dayActualHours > 0) ? r.dayActualHours : 0;
        const dayCt = r.ctMachineWithFttDt || r.ctNorm || 0;
        const daySeq = (r.seqDay && !isNaN(parseInt(r.seqDay))) ? parseInt(r.seqDay) : ((r.seqDayNum && isFinite(r.seqDayNum)) ? r.seqDayNum : 99);

        jobs.push({
          shiftName: 'Ca Ngày',
          shiftCode: 'DAY',
          workcell: itWc,
          seq: daySeq,
          idx: r.idx !== undefined ? r.idx : 0,
          stage: r.stage || 'HARD TEST',
          modelGroup: r.normGroup || r.group || '',
          productName1C: r.model1c || '',
          board: r.board || '',
          poolId: r.poolId || '',
          isSharedPool: r.isSharedPool,
          poolNote: r.poolNote || '',
          planQty: r.planQty || 0,
          factQty: r.factQty || 0,
          gapQty: r.gapQty || 0,
          allocatedQty: dayQty,
          tbUsed: r.manualTbDay || 0,
          manUsed: r.manualManDay || 0,
          availTb: r.availTb || 0,
          ctNorm: r.ctNorm || 0,
          actualCt: dayCt,
          fttPct: r.fttPct != null ? r.fttPct : 100,
          dtTotalPct: r.dtTotalPct != null ? r.dtTotalPct : 0,
          hours: Math.round(dayH * 100) / 100,
          quotaHours: 10.83,
          isZeroQuota: (dayQty === 0 && dayH === 0)
        });
      }

      // 2. Ca Đêm
      const hasNightJob = (r.manualTbNight > 0 || r.nightOutput > 0 || (r.seqNight && r.seqNight.trim() !== ''));
      if (hasNightJob) {
        const nightQty = (r.nightOutput !== undefined && r.nightOutput !== null && r.nightOutput > 0) ? r.nightOutput : 0;
        const nightH = (r.nightActualHours !== undefined && r.nightActualHours !== null && r.nightActualHours > 0) ? r.nightActualHours : 0;
        const nightCt = r.ctMachineWithFttDt || r.ctNorm || 0;
        const nightSeq = (r.seqNight && !isNaN(parseInt(r.seqNight))) ? parseInt(r.seqNight) : ((r.seqNightNum && isFinite(r.seqNightNum)) ? r.seqNightNum : 99);

        jobs.push({
          shiftName: 'Ca Đêm',
          shiftCode: 'NIGHT',
          workcell: itWc,
          seq: nightSeq,
          idx: r.idx !== undefined ? r.idx : 0,
          stage: r.stage || 'HARD TEST',
          modelGroup: r.normGroup || r.group || '',
          productName1C: r.model1c || '',
          board: r.board || '',
          poolId: r.poolId || '',
          isSharedPool: r.isSharedPool,
          poolNote: r.poolNote || '',
          planQty: r.planQty || 0,
          factQty: r.factQty || 0,
          gapQty: r.nightShortage ? -r.nightShortage : (r.gapQty || 0),
          allocatedQty: nightQty,
          tbUsed: r.manualTbNight || 0,
          manUsed: r.manualManNight || 0,
          availTb: r.availTb || 0,
          ctNorm: r.ctNorm || 0,
          actualCt: nightCt,
          fttPct: r.fttPct != null ? r.fttPct : 100,
          dtTotalPct: r.dtTotalPct != null ? r.dtTotalPct : 0,
          hours: Math.round(nightH * 100) / 100,
          quotaHours: 10.58,
          isZeroQuota: (nightQty === 0 && nightH === 0)
        });
      }
    });

    // Group jobs by shiftCode (+ workcell in V01)
    const shiftGroups = {};
    jobs.forEach(j => {
      const k = (window.AppStore && window.AppStore.appVersion === 'V01') ? `${j.shiftCode}___${j.workcell || 'WCB'}` : j.shiftCode;
      if (!shiftGroups[k]) shiftGroups[k] = [];
      shiftGroups[k].push(j);
    });

    Object.values(shiftGroups).forEach(groupJobs => {
      groupJobs.sort((a, b) => {
        const seqA = (a.seq !== undefined && isFinite(a.seq) && a.seq > 0) ? a.seq : 999;
        const seqB = (b.seq !== undefined && isFinite(b.seq) && b.seq > 0) ? b.seq : 999;
        if (seqA !== seqB) return seqA - seqB;
        return a.idx - b.idx;
      });

      let curH = 0;
      groupJobs.forEach((j, groupIdx) => {
        if (!isFinite(j.seq) || j.seq >= 99 || j.seq <= 0) {
          j.seq = groupIdx + 1;
        }
        j.startHours = Math.round(curH * 10) / 10;
        j.endHours = Math.round((curH + j.hours) * 10) / 10;
        curH = j.endHours;
        j.isFullQuota = j.endHours >= (j.quotaHours - 0.05);
      });
    });

    jobs.sort((a, b) => {
      if (a.shiftCode !== b.shiftCode) return a.shiftCode === 'DAY' ? -1 : 1;
      if (window.AppStore && window.AppStore.appVersion === 'V01') {
        const rA = (a.workcell || 'WCB') === 'WCA' ? 1 : 2;
        const rB = (b.workcell || 'WCB') === 'WCA' ? 1 : 2;
        if (rA !== rB) return rA - rB;
      }
      if (a.seq !== b.seq) return a.seq - b.seq;
      return a.idx - b.idx;
    });

    return jobs;
  }
  window.getScheduledHardtestShiftJobs = getScheduledHardtestShiftJobs;

  window.handleOpenHardtestShiftSequenceModal = function() {
    const modal = document.getElementById('hardtestShiftSequenceModal');
    if (!modal) return;

    window.AppStore.hardtestSeqFilterShift = 'ALL';
    window.AppStore.hardtestSeqFilterStage = 'ALL';
    if (!window.AppStore.hardtestSeqViewMode) window.AppStore.hardtestSeqViewMode = 'CARDS';

    const isV01 = (window.AppStore && window.AppStore.appVersion === 'V01');
    const wcWrap = document.getElementById('hardtestSeqWorkcellFilterWrap');
    if (wcWrap) wcWrap.style.display = isV01 ? 'flex' : 'none';
    const wcSelect = document.getElementById('hardtestSeqWorkcellFilterSelect');
    if (wcSelect) {
      wcSelect.value = window.AppStore.hardtestSeqFilterWorkcell || window.AppStore.factoryFilter || 'ALL';
      window.AppStore.hardtestSeqFilterWorkcell = wcSelect.value;
    }

    const shiftSelect = document.getElementById('hardtestSeqShiftFilterSelect');
    if (shiftSelect) shiftSelect.value = 'ALL';

    const stageSelect = document.getElementById('hardtestSeqStageFilterSelect');
    if (stageSelect) stageSelect.value = 'ALL';

    const viewSelect = document.getElementById('hardtestSeqViewModeSelect');
    if (viewSelect) viewSelect.value = window.AppStore.hardtestSeqViewMode;

    window.renderHardtestShiftSequenceModalContent();
    modal.style.display = 'flex';
  };

  window.closeHardtestShiftSequenceModal = function() {
    const modal = document.getElementById('hardtestShiftSequenceModal');
    if (modal) modal.style.display = 'none';
  };
  window.handleCloseHardtestShiftSequenceModal = window.closeHardtestShiftSequenceModal;

  window.handleHardtestSeqWorkcellFilterChange = function(wc) {
    window.AppStore.hardtestSeqFilterWorkcell = wc;
    const select = document.getElementById('hardtestSeqWorkcellFilterSelect');
    if (select && select.value !== wc) select.value = wc;
    window.renderHardtestShiftSequenceModalContent();
  };

  window.handleHardtestSeqShiftFilterChange = function(shift) {
    window.AppStore.hardtestSeqFilterShift = shift;
    const select = document.getElementById('hardtestSeqShiftFilterSelect');
    if (select && select.value !== shift) select.value = shift;
    window.renderHardtestShiftSequenceModalContent();
  };

  window.handleHardtestSeqStageFilterChange = function(stage) {
    window.AppStore.hardtestSeqFilterStage = stage;
    const select = document.getElementById('hardtestSeqStageFilterSelect');
    if (select && select.value !== stage) select.value = stage;
    window.renderHardtestShiftSequenceModalContent();
  };

  window.handleHardtestSeqViewModeChange = function(mode) {
    window.AppStore.hardtestSeqViewMode = mode;
    const select = document.getElementById('hardtestSeqViewModeSelect');
    if (select && select.value !== mode) select.value = mode;
    window.renderHardtestShiftSequenceModalContent();
  };

  window.renderHardtestShiftSequenceModalContent = function() {
    const container = document.getElementById('hardtestSeqModalBody');
    const badge = document.getElementById('hardtestSeqModalCountBadge');
    const summaryInfo = document.getElementById('hardtestSeqModalSummaryInfo');
    if (!container) return;

    const allJobs = getScheduledHardtestShiftJobs();
    const unscheduledModels = getUnscheduledHardtestWarningModels();

    const filterWorkcell = window.AppStore.hardtestSeqFilterWorkcell || 'ALL';
    const filterShift = window.AppStore.hardtestSeqFilterShift || 'ALL';
    const filterStage = window.AppStore.hardtestSeqFilterStage || 'ALL';
    const viewMode = window.AppStore.hardtestSeqViewMode || 'CARDS';

    const filteredJobs = allJobs.filter(j => {
      if (filterWorkcell !== 'ALL' && (j.workcell || 'WCB') !== filterWorkcell) return false;
      if (filterShift !== 'ALL' && j.shiftCode !== filterShift) return false;
      if (filterStage !== 'ALL' && j.stage !== filterStage) return false;
      return true;
    });

    const filteredUnscheduledModels = unscheduledModels.filter(m => {
      if (filterWorkcell !== 'ALL' && (m.workcell || 'WCB') !== filterWorkcell) return false;
      return true;
    });

    const isV01 = (window.AppStore && window.AppStore.appVersion === 'V01');
    const cardGroupSpecs = [];
    if (isV01) {
      const shifts = (filterShift === 'ALL') ? ['DAY', 'NIGHT'] : [filterShift];
      const workcells = (filterWorkcell === 'ALL') ? ['WCA', 'WCB'] : [filterWorkcell];
      shifts.forEach(sc => {
        workcells.forEach(wc => {
          if (filteredJobs.some(j => j.shiftCode === sc && (j.workcell || 'WCB') === wc)) {
            cardGroupSpecs.push({ shiftCode: sc, workcell: wc, key: `${sc}___${wc}` });
          }
        });
      });
    } else {
      const shifts = (filterShift === 'ALL') ? ['DAY', 'NIGHT'] : [filterShift];
      shifts.forEach(sc => {
        if (filteredJobs.some(j => j.shiftCode === sc)) {
          cardGroupSpecs.push({ shiftCode: sc, workcell: '', key: sc });
        }
      });
    }

    if (badge) {
      badge.innerText = `${cardGroupSpecs.length} Ca (${filteredJobs.length} Model)` +
        (filteredUnscheduledModels.length > 0 ? ` • ⚠️ ${filteredUnscheduledModels.length} Chưa có KH` : '');
    }

    const totalH = filteredJobs.reduce((s, j) => s + j.hours, 0);
    const totalQ = filteredJobs.reduce((s, j) => s + j.allocatedQty, 0);
    const totalTb = filteredJobs.reduce((s, j) => s + j.tbUsed, 0);
    const totalMan = filteredJobs.reduce((s, j) => s + j.manUsed, 0);

    if (summaryInfo) {
      const warnSuffix = filteredUnscheduledModels.length > 0
        ? ` • <span style="color:#f87171; font-weight:700;">⚠️ ${filteredUnscheduledModels.length} Model thiếu hụt chưa có KH</span>`
        : '';
      summaryInfo.innerHTML = `Tổng cộng: <strong>${filteredJobs.length} lượt chạy</strong> • <strong>${totalH.toFixed(1)} giờ máy</strong> • <strong>${totalQ.toLocaleString('vi-VN')} pcs</strong> • <strong>${totalTb} TB</strong> • <strong>${totalMan} Người</strong>${warnSuffix}.`;
    }

    // Warning HTML for unscheduled models
    let unscheduledWarningHtml = '';
    if (filteredUnscheduledModels.length > 0) {
      const unRows = filteredUnscheduledModels.map((m, idx) => `
        <tr>
          <td style="text-align: center; color: var(--text-muted); font-size: 0.75rem;">${idx + 1}</td>
          <td style="text-align: center;"><span class="badge badge-amber" style="font-size: 0.68rem; font-weight: 700;">${m.stage}</span></td>
          <td style="text-align: center;">${renderWorkcellBadge(m.workcell)}</td>
          <td style="font-weight: 700; color: #f8fafc; font-size: 0.78rem;">${m.modelGroup}</td>
          <td style="font-family: var(--font-mono); font-size: 0.75rem; color: #93c5fd; max-width: 280px; word-break: break-all;">${m.productName1C}</td>
          <td style="font-family: var(--font-mono); font-size: 0.72rem; color: #cbd5e1;">${m.board || '--'}</td>
          <td class="font-mono" style="text-align: right; color: #f87171; font-weight: 800; font-size: 0.8rem;">-${m.shortage.toLocaleString('vi-VN')}</td>
          <td class="font-mono" style="text-align: center; color: #38bdf8; font-weight: 700; font-size: 0.78rem;">${m.availTb} TB</td>
          <td class="font-mono" style="text-align: right; color: #fbbf24; font-weight: 700; font-size: 0.78rem;">${m.stdHours.toFixed(1)}h</td>
          <td style="color: #94a3b8; font-size: 0.75rem;">${m.note || '<span style="color:#f87171; font-style:italic;">Chưa có ghi chú</span>'}</td>
        </tr>
      `).join('');

      unscheduledWarningHtml = `
        <div style="margin-top: 1.25rem; border: 1px solid rgba(239, 68, 68, 0.4); border-radius: 10px; background: rgba(239, 68, 68, 0.06); padding: 0.85rem 1rem;">
          <div style="display: flex; align-items: center; justify-content: space-between; margin-bottom: 0.5rem; flex-wrap: wrap; gap: 0.4rem;">
            <div style="display: flex; align-items: center; gap: 0.5rem;">
              <span style="font-size: 1.1rem;">⚠️</span>
              <span style="font-weight: 800; color: #f87171; font-size: 0.85rem; text-transform: uppercase;">
                CẢNH BÁO: PHÁT HIỆN ${filteredUnscheduledModels.length} MODEL THIẾU HỤT CHƯA CÓ KẾ HOẠCH TRONG CA
              </span>
            </div>
            <span style="font-size: 0.75rem; color: #cbd5e1;">
              Cần nhập số Test Block hoặc Output Plan để đưa vào điều độ
            </span>
          </div>
          <div style="overflow-x: auto; max-height: 220px;">
            <table class="sim-seq-table" style="width: 100%;">
              <thead>
                <tr>
                  <th style="width: 40px; text-align: center;">STT</th>
                  <th style="width: 80px; text-align: center;">CÔNG ĐOẠN</th>
                  <th style="width: 75px; text-align: center;">WORKCELL</th>
                  <th style="min-width: 120px;">GROUP MODEL</th>
                  <th style="min-width: 240px;">MÃ MODEL (1C)</th>
                  <th style="min-width: 130px;">BO MẠCH</th>
                  <th style="text-align: right; min-width: 85px;">THIẾU HỤT</th>
                  <th style="text-align: center; min-width: 75px;">TB SẴN CÓ</th>
                  <th style="text-align: right; min-width: 75px;">TG MÁY CẦN</th>
                  <th style="min-width: 160px;">GHI CHÚ</th>
                </tr>
              </thead>
              <tbody>
                ${unRows}
              </tbody>
            </table>
          </div>
        </div>
      `;
    }

    if (filteredJobs.length === 0) {
      container.innerHTML = `
        <div style="text-align: center; padding: 2rem 1rem; color: #94a3b8; border: 1px dashed rgba(255,255,255,0.12); border-radius: 10px; background: rgba(15, 23, 42, 0.45);">
          <div style="font-size: 2rem; margin-bottom: 0.5rem;">📋</div>
          <div style="font-weight: 700; font-size: 0.95rem; color: #cbd5e1;">Chưa có Model nào được phân bổ kế hoạch trong Ca!</div>
          <div style="font-size: 0.8rem; margin-top: 0.35rem;">Chỉ những Model đã có số Test Block hoặc Output Plan (>0) mới xuất hiện trong bảng thứ tự sản xuất theo Ca.</div>
        </div>
        ${unscheduledWarningHtml}
      `;
      return;
    }

    // CHẾ ĐỘ 1: XEM DẠNG 1 BẢNG TỔNG HỢP DUY NHẤT
    if (viewMode === 'TABLE') {
      const tableRowsHtml = filteredJobs.map((j, idx) => {
        const isDay = j.shiftCode === 'DAY';
        const shiftColor = isDay ? '#fbbf24' : '#c084fc';
        return `
          <tr>
            <td style="text-align: center; color: var(--text-muted); font-size: 0.75rem;">${idx + 1}</td>
            <td style="text-align: center; font-weight: 800; color: ${shiftColor}; font-size: 0.775rem;">
              ${j.shiftName}
            </td>
            <td style="text-align: center; font-weight: 900;">
              <span class="sim-seq-badge ${isDay ? 'day-seq' : 'night-seq'}">#${j.seq}</span>
            </td>
            <td style="text-align: center;">
              <span class="badge badge-blue" style="font-size: 0.68rem; font-weight: 700;">${j.stage}</span>
            </td>
            <td style="text-align: center;">
              ${renderWorkcellBadge(j.workcell)}
            </td>
            <td style="font-weight: 800; color: #f8fafc; font-size: 0.8rem;">
              ${j.modelGroup}
            </td>
            <td style="font-family: var(--font-mono); font-size: 0.75rem; color: #93c5fd; max-width: 280px; word-break: break-all;">
              ${j.productName1C}
            </td>
            <td style="font-family: var(--font-mono); font-size: 0.72rem; color: #cbd5e1;">
              ${j.board || '--'}
            </td>
            <td class="font-mono" style="text-align: right; color: #f87171; font-weight: 700; font-size: 0.8rem;">
              ${j.gapQty !== 0 ? (j.gapQty > 0 ? '+' : '') + j.gapQty.toLocaleString('vi-VN') : '0'}
            </td>
            <td class="font-mono" style="text-align: right; color: #34d399; font-weight: 800; font-size: 0.825rem;">
              +${j.allocatedQty.toLocaleString('vi-VN')}
            </td>
            <td class="font-mono" style="text-align: center; font-weight: 800; color: #38bdf8; font-size: 0.8rem;">
              ${j.tbUsed} TB
            </td>
            <td class="font-mono" style="text-align: center; font-weight: 700; color: #c084fc; font-size: 0.8rem;">
              ${j.manUsed}
            </td>
            <td class="font-mono" style="text-align: right; color: #cbd5e1; font-size: 0.775rem;">
              ${Math.round((Number(j.actualCt) || 0) * 10) / 10}s
            </td>
            <td class="font-mono" style="text-align: right; font-weight: 800; color: ${shiftColor}; font-size: 0.825rem;">
              ${j.hours.toFixed(1)}h
            </td>
            <td class="font-mono" style="text-align: center; color: #94a3b8; font-size: 0.75rem;">
              ${j.startHours.toFixed(1)}h ➔ ${j.endHours.toFixed(1)}h
            </td>
            <td style="text-align: center;">
              <span class="badge ${j.isZeroQuota ? 'badge-red' : 'badge-green'}" style="font-size: 0.68rem; font-weight: 800;">
                ${j.isZeroQuota ? '⚠️ Chờ quota (0h)' : (j.isFullQuota ? '✅ Đầy ca' : '✅ Trong ca')}
              </span>
            </td>
          </tr>
        `;
      }).join('');

      container.innerHTML = `
        <div class="sim-seq-group-card" style="padding: 0; overflow: hidden; border: 1px solid rgba(255,255,255,0.15);">
          <div style="overflow-x: auto; max-height: 520px;">
            <table class="sim-seq-table" style="width: 100%;">
              <thead style="position: sticky; top: 0; z-index: 5; background: rgba(15, 23, 42, 0.98);">
                <tr>
                  <th style="width: 45px; text-align: center;">STT</th>
                  <th style="width: 80px; text-align: center;">CA</th>
                  <th style="width: 65px; text-align: center;">THỨ TỰ</th>
                  <th style="width: 85px; text-align: center;">CÔNG ĐOẠN</th>
                  <th style="width: 75px; text-align: center;">WORKCELL</th>
                  <th style="min-width: 120px;">GROUP MODEL</th>
                  <th style="min-width: 250px;">MÃ MODEL (1C)</th>
                  <th style="min-width: 120px;">BO MẠCH</th>
                  <th style="text-align: right; min-width: 85px;">BÙ THIẾU</th>
                  <th style="text-align: right; min-width: 90px; color: #34d399;">SẢN LƯỢNG</th>
                  <th style="text-align: center; min-width: 65px; color: #38bdf8;">TB DÙNG</th>
                  <th style="text-align: center; min-width: 60px; color: #c084fc;">NGƯỜI</th>
                  <th style="text-align: right; min-width: 55px;">CT</th>
                  <th style="text-align: right; min-width: 75px;">GIỜ MÁY</th>
                  <th style="text-align: center; min-width: 110px;">LŨY KẾ GIỜ</th>
                  <th style="text-align: center; min-width: 95px;">ĐÁNH GIÁ</th>
                </tr>
              </thead>
              <tbody>
                ${tableRowsHtml}
              </tbody>
              <tfoot>
                <tr style="background: rgba(15, 23, 42, 0.95); font-weight: 800; border-top: 2px solid var(--border-glass);">
                  <td colspan="8" style="text-align: right; color: #fbbf24; font-size: 0.8rem; padding: 0.5rem 0.75rem;">
                    TỔNG CỘNG (${filteredJobs.length} Model):
                  </td>
                  <td class="font-mono" style="text-align: right; color: #f87171; font-weight: 800; padding: 0.5rem 0.5rem;">
                    ${filteredJobs.reduce((s, j) => s + (j.gapQty || 0), 0).toLocaleString('vi-VN')}
                  </td>
                  <td class="font-mono" style="text-align: right; color: #34d399; font-weight: 800; font-size: 0.85rem; padding: 0.5rem 0.5rem;">
                    +${totalQ.toLocaleString('vi-VN')}
                  </td>
                  <td class="font-mono" style="text-align: center; color: #38bdf8; font-weight: 800; padding: 0.5rem 0.3rem;">
                    ${totalTb} TB
                  </td>
                  <td class="font-mono" style="text-align: center; color: #c084fc; font-weight: 800; padding: 0.5rem 0.3rem;">
                    ${totalMan}
                  </td>
                  <td></td>
                  <td class="font-mono" style="text-align: right; color: #fbbf24; font-weight: 800; font-size: 0.85rem; padding: 0.5rem 0.5rem;">
                    ${totalH.toFixed(1)}h
                  </td>
                  <td colspan="2" style="text-align: center; color: #94a3b8; font-size: 0.75rem; padding: 0.5rem;">
                    Toàn bộ Ca làm việc
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        </div>
        ${unscheduledWarningHtml}
      `;
      return;
    }

    // CHẾ ĐỘ 2: GOM THEO TỪNG CA (CARD VIEW TƯƠNG TỰ ASSEMBLY, TÁCH THEO WCA / WCB Ở V01)
    const cardsHtml = cardGroupSpecs.map(grp => {
      const shiftCode = grp.shiftCode;
      const isDay = shiftCode === 'DAY';
      const shiftIcon = isDay ? '☀️' : '🌙';
      const shiftName = isDay ? 'Ca Ngày' : 'Ca Đêm';
      const shiftColor = isDay ? '#fbbf24' : '#c084fc';
      const quotaHours = isDay ? 10.83 : 10.58;

      const jobsInGroup = filteredJobs.filter(j => j.shiftCode === shiftCode && (!grp.workcell || (j.workcell || 'WCB') === grp.workcell));
      const shiftTotalH = jobsInGroup.reduce((s, j) => s + j.hours, 0);
      const shiftTotalQ = jobsInGroup.reduce((s, j) => s + j.allocatedQty, 0);
      const shiftTotalTb = jobsInGroup.reduce((s, j) => s + j.tbUsed, 0);
      const shiftTotalMan = jobsInGroup.reduce((s, j) => s + j.manUsed, 0);
      const isUnder = shiftTotalH <= quotaHours + 0.05;

      const wcTitleText = grp.workcell ? ` - Xưởng ${grp.workcell}` : '';

      const rowsHtml = jobsInGroup.map((j, idx) => `
        <tr>
          <td style="text-align: center; color: var(--text-muted); font-size: 0.75rem;">${idx + 1}</td>
          <td style="text-align: center; font-weight: 900;">
            <span class="sim-seq-badge ${isDay ? 'day-seq' : 'night-seq'}">#${j.seq}</span>
          </td>
          <td style="text-align: center;">
            <span class="badge badge-blue" style="font-size: 0.68rem; font-weight: 700;">${j.stage}</span>
          </td>
          <td style="font-weight: 800; color: #f8fafc; font-size: 0.8rem;">
            ${j.modelGroup}
          </td>
          <td style="font-family: var(--font-mono); font-size: 0.75rem; color: #93c5fd; max-width: 270px; word-break: break-all;">
            ${j.productName1C}
          </td>
          <td style="font-family: var(--font-mono); font-size: 0.72rem; color: #cbd5e1;">
            ${j.board || '--'}
          </td>
          <td class="font-mono" style="text-align: right; color: #f87171; font-weight: 700;">
            ${j.gapQty !== 0 ? (j.gapQty > 0 ? '+' : '') + j.gapQty.toLocaleString('vi-VN') : '0'}
          </td>
          <td class="font-mono" style="text-align: right; color: #34d399; font-weight: 800;">
            +${j.allocatedQty.toLocaleString('vi-VN')}
          </td>
          <td class="font-mono" style="text-align: center; font-weight: 800; color: #38bdf8;">
            ${j.tbUsed} TB
          </td>
          <td class="font-mono" style="text-align: center; font-weight: 700; color: #c084fc;">
            ${j.manUsed}
          </td>
          <td class="font-mono" style="text-align: right; color: #cbd5e1;">
            ${Math.round((Number(j.actualCt) || 0) * 10) / 10}s
          </td>
          <td class="font-mono" style="text-align: right; font-weight: 800; color: ${shiftColor}; font-size: 0.825rem;">
            ${j.hours.toFixed(1)}h
          </td>
          <td class="font-mono" style="text-align: center; color: #94a3b8; font-size: 0.72rem;">
            ${j.startHours.toFixed(1)}h ➔ ${j.endHours.toFixed(1)}h
          </td>
          <td style="text-align: center;">
            <span class="badge ${j.isZeroQuota ? 'badge-red' : 'badge-green'}" style="font-size: 0.68rem; font-weight: 800;">
              ${j.isZeroQuota ? '⚠️ Chờ quota (0h)' : (j.isFullQuota ? '✅ Đầy ca' : '✅ Trong ca')}
            </span>
          </td>
        </tr>
      `).join('');

      return `
        <div class="sim-seq-group-card">
          <div class="sim-seq-group-header">
            <div style="display: flex; align-items: center; gap: 0.5rem; flex-wrap: wrap;">
              <span style="font-size: 1.15rem;">${shiftIcon}</span>
              <span style="font-weight: 900; font-size: 0.95rem; color: ${shiftColor}; text-transform: uppercase;">
                ${shiftName}${wcTitleText} (Định mức ≤ ${quotaHours}h)
              </span>
              ${grp.workcell ? renderWorkcellBadge(grp.workcell) : ''}
              <span class="font-mono" style="font-size: 0.8rem; color: #94a3b8;">
                (Tổng: <strong style="color: ${shiftColor};">${shiftTotalH.toFixed(1)}h</strong> / ${quotaHours}h)
              </span>
            </div>
            <div style="display: flex; align-items: center; gap: 0.5rem; flex-wrap: wrap;">
              <span style="font-size: 0.75rem; color: #cbd5e1;">
                Sản lượng: <strong style="color: #34d399; font-family: var(--font-mono);">+${shiftTotalQ.toLocaleString('vi-VN')} pcs</strong>
              </span>
              <span style="font-size: 0.75rem; color: #38bdf8; font-weight: 700;">
                ${shiftTotalTb} TB • ${shiftTotalMan} Người
              </span>
              <span class="badge ${isUnder ? 'badge-green' : 'badge-red'}" style="font-size: 0.7rem; font-weight: 800;">
                ${isUnder ? `✅ ≤ ${quotaHours}h (Đạt chuẩn)` : '❌ Vượt ca'}
              </span>
            </div>
          </div>
          <div style="overflow-x: auto;">
            <table class="sim-seq-table">
              <thead>
                <tr>
                  <th style="width: 45px; text-align: center;">STT</th>
                  <th style="width: 55px; text-align: center;">THỨ TỰ</th>
                  <th style="width: 85px; text-align: center;">CÔNG ĐOẠN</th>
                  <th style="min-width: 120px;">GROUP MODEL</th>
                  <th style="min-width: 250px;">MÃ MODEL (1C)</th>
                  <th style="min-width: 120px;">BO MẠCH</th>
                  <th style="text-align: right; min-width: 85px;">BÙ THIẾU</th>
                  <th style="text-align: right; min-width: 90px; color: #34d399;">SẢN LƯỢNG</th>
                  <th style="text-align: center; min-width: 65px; color: #38bdf8;">TB DÙNG</th>
                  <th style="text-align: center; min-width: 60px; color: #c084fc;">NGƯỜI</th>
                  <th style="text-align: right; min-width: 55px;">CT</th>
                  <th style="text-align: right; min-width: 75px; color: ${shiftColor};">GIỜ MÁY</th>
                  <th style="text-align: center; min-width: 110px;">LŨY KẾ GIỜ</th>
                  <th style="text-align: center; min-width: 95px;">ĐÁNH GIÁ</th>
                </tr>
              </thead>
              <tbody>
                ${rowsHtml}
              </tbody>
            </table>
          </div>
        </div>
      `;
    }).join('');

    container.innerHTML = `
      ${cardsHtml}
      ${unscheduledWarningHtml}
    `;
  };

  window.handleExportHardtestSeqGoogleSheet = function() {
    const allJobs = getScheduledHardtestShiftJobs();
    const filterWorkcell = window.AppStore.hardtestSeqFilterWorkcell || 'ALL';
    const filterShift = window.AppStore.hardtestSeqFilterShift || 'ALL';
    const filterStage = window.AppStore.hardtestSeqFilterStage || 'ALL';

    const filteredJobs = allJobs.filter(j => {
      if (filterWorkcell !== 'ALL' && (j.workcell || 'WCB') !== filterWorkcell) return false;
      if (filterShift !== 'ALL' && j.shiftCode !== filterShift) return false;
      if (filterStage !== 'ALL' && j.stage !== filterStage) return false;
      return true;
    });

    if (filteredJobs.length === 0) {
      if (window.showToast) window.showToast('warning', 'Chưa có Model nào trong kế hoạch để xuất file!');
      return;
    }

    const plannerName = getSimPlannerName();
    const now = new Date();
    const dateStr = `${now.getFullYear()}${String(now.getMonth()+1).padStart(2,'0')}${String(now.getDate()).padStart(2,'0')}_${String(now.getHours()).padStart(2,'0')}${String(now.getMinutes()).padStart(2,'0')}`;
    const dateDisplay = now.toLocaleDateString('vi-VN');
    const totalHours = filteredJobs.reduce((s, j) => s + (j.hours || 0), 0);
    const totalQty = filteredJobs.reduce((s, j) => s + (j.allocatedQty || 0), 0);
    const totalTb = filteredJobs.reduce((s, j) => s + (j.tbUsed || 0), 0);
    const totalMan = filteredJobs.reduce((s, j) => s + (j.manUsed || 0), 0);
    const totalGap = filteredJobs.reduce((s, j) => s + (j.gapQty || 0), 0);

    const headers = [
      'STT',
      'Ca Làm Việc',
      'Thứ Tự SX',
      'Công Đoạn',
      'Workcell',
      'Group Model',
      'Mã Model (1C)',
      'Bo Mạch (Board)',
      'Bù Thiếu',
      'Sản Lượng Plan',
      'Số TB Dùng',
      'Số Người Sử Dụng',
      'Cycle Time (s)',
      'Giờ Máy Chạy (h)',
      'Lũy Kế Giờ',
      'Định Mức Ca',
      'Đánh Giá'
    ];

    let csv = '﻿';
    csv += `"${'# KẾ HOẠCH & THỨ TỰ SẢN XUẤT CHI TIẾT THEO TỪNG CA (TOTAL HARDTEST)'}","${'Người lập: ' + plannerName}","${'Ngày: ' + dateDisplay}","${'Tổng: ' + filteredJobs.length + ' lượt chạy'}","${totalHours.toFixed(1) + ' giờ máy'}","${totalQty.toLocaleString('vi-VN') + ' pcs'}"

`;
    csv += headers.map(h => `"${h}"`).join(',') + '\n';

    filteredJobs.forEach((j, idx) => {
      const row = [
        idx + 1,
        j.shiftName,
        `#${j.seq}`,
        j.stage,
        j.workcell || 'WCB',
        j.modelGroup,
        j.productName1C,
        j.board || '',
        j.gapQty,
        j.allocatedQty,
        j.tbUsed,
        j.manUsed,
        j.actualCt,
        j.hours.toFixed(1),
        `${j.startHours.toFixed(1)}h ➔ ${j.endHours.toFixed(1)}h`,
        `${j.quotaHours}h`,
        j.isFullQuota ? 'Đầy ca' : 'Trong ca'
      ];
      csv += row.map(v => typeof v === 'number' ? v : `"${String(v).replace(/"/g, '""')}"`).join(',') + '\n';
    });

    const totalRow = [
      'Tổng Cộng',
      '',
      '',
      '',
      '',
      '',
      `${filteredJobs.length} Model`,
      '',
      totalGap,
      totalQty,
      totalTb,
      totalMan,
      '',
      totalHours.toFixed(1),
      '',
      '',
      ''
    ];
    csv += totalRow.map(v => typeof v === 'number' ? v : `"${String(v).replace(/"/g, '""')}"`).join(',') + '\n';

    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.setAttribute('download', `Ke_Hoach_Thu_Tu_San_Xuat_Total_Hardtest_${dateStr}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);

    if (window.showToast) {
      window.showToast('success', `📥 Đã xuất file CSV thứ tự sản xuất Total Hardtest (${filteredJobs.length} lượt chạy)!`);
    }
  };

  window.handleCopyHardtestSeqClipboard = function() {
    const allJobs = getScheduledHardtestShiftJobs();
    const filterWorkcell = window.AppStore.hardtestSeqFilterWorkcell || 'ALL';
    const filterShift = window.AppStore.hardtestSeqFilterShift || 'ALL';
    const filterStage = window.AppStore.hardtestSeqFilterStage || 'ALL';

    const filteredJobs = allJobs.filter(j => {
      if (filterWorkcell !== 'ALL' && (j.workcell || 'WCB') !== filterWorkcell) return false;
      if (filterShift !== 'ALL' && j.shiftCode !== filterShift) return false;
      if (filterStage !== 'ALL' && j.stage !== filterStage) return false;
      return true;
    });

    if (filteredJobs.length === 0) {
      if (window.showToast) window.showToast('warning', 'Chưa có Model nào trong kế hoạch để sao chép!');
      return;
    }

    const plannerName = getSimPlannerName();
    const now = new Date();
    const dateDisplay = now.toLocaleDateString('vi-VN');
    const totalHours = filteredJobs.reduce((s, j) => s + (j.hours || 0), 0);
    const totalQty = filteredJobs.reduce((s, j) => s + (j.allocatedQty || 0), 0);
    const totalTb = filteredJobs.reduce((s, j) => s + (j.tbUsed || 0), 0);
    const totalMan = filteredJobs.reduce((s, j) => s + (j.manUsed || 0), 0);
    const totalGap = filteredJobs.reduce((s, j) => s + (j.gapQty || 0), 0);

    const headers = [
      'STT',
      'Ca Làm Việc',
      'Thứ Tự SX',
      'Công Đoạn',
      'Workcell',
      'Group Model',
      'Mã Model (1C)',
      'Bo Mạch (Board)',
      'Bù Thiếu',
      'Sản Lượng Plan',
      'Số TB Dùng',
      'Số Người Sử Dụng',
      'Cycle Time (s)',
      'Giờ Máy Chạy (h)',
      'Lũy Kế Giờ',
      'Định Mức Ca',
      'Đánh Giá'
    ];

    let tsv = '';
    tsv += `KẾ HOẠCH & THỨ TỰ SẢN XUẤT CHI TIẾT THEO TỪNG CA (TOTAL HARDTEST)	Người lập: ${plannerName}	Ngày: ${dateDisplay}	Tổng: ${filteredJobs.length} lượt chạy	${totalHours.toFixed(1)} giờ máy	${totalQty.toLocaleString('vi-VN')} pcs
`;
    tsv += headers.join('\t') + '\n';

    filteredJobs.forEach((j, idx) => {
      const row = [
        idx + 1,
        j.shiftName,
        `#${j.seq}`,
        j.stage,
        j.workcell || 'WCB',
        j.modelGroup,
        j.productName1C,
        j.board || '',
        j.gapQty,
        j.allocatedQty,
        j.tbUsed,
        j.manUsed,
        `${j.actualCt}s`,
        j.hours.toFixed(1),
        `${j.startHours.toFixed(1)}h ➔ ${j.endHours.toFixed(1)}h`,
        `${j.quotaHours}h`,
        j.isFullQuota ? 'Đầy ca' : 'Trong ca'
      ];
      tsv += row.join('\t') + '\n';
    });

    const totalRow = [
      'Tổng Cộng',
      '',
      '',
      '',
      '',
      '',
      `${filteredJobs.length} Model`,
      '',
      totalGap,
      totalQty,
      totalTb,
      totalMan,
      '',
      totalHours.toFixed(1),
      '',
      '',
      ''
    ];
    tsv += totalRow.join('\t') + '\n';

    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(tsv).then(() => {
        if (window.showToast) {
          window.showToast('success', `📋 Đã sao chép Kế hoạch thứ tự Ca Total Hardtest (${filteredJobs.length} lượt chạy) vào Clipboard! Dán ngay (Ctrl+V) vào Google Sheets.`);
        }
      }).catch(() => {
        fallbackCopyText(tsv);
      });
    } else {
      fallbackCopyText(tsv);
    }

    function fallbackCopyText(text) {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      try {
        document.execCommand('copy');
        if (window.showToast) {
          window.showToast('success', `📋 Đã sao chép Kế hoạch thứ tự Ca! Mở Google Sheets và bấm Ctrl+V để dán.`);
        }
      } catch (e) {
        if (window.showToast) {
          window.showToast('error', 'Không thể sao chép tự động. Vui lòng thử nút Xuất Google Sheets (CSV)!');
        }
      }
      document.body.removeChild(ta);
    }
  };

    /* ======================================================== */
  /* SIMULATOR PLAN DRAFT & HISTORY MANAGEMENT               */
  /* ======================================================== */
  window.handleTableNoteChange = function(rowKey, val) {
    if (window.UserAuth && !window.UserAuth.canEdit()) {
      if (window.showToast) window.showToast('warning', '⚠️ Bạn đang ở chế độ Chỉ Xem (Viewer). Không có quyền sửa ghi chú!');
      return;
    }
    if (!window.AppStore) return;
    if (!window.AppStore.simManualNotes) window.AppStore.simManualNotes = {};
    if (val === undefined || val === null || val.trim() === '') {
      delete window.AppStore.simManualNotes[rowKey];
    } else {
      window.AppStore.simManualNotes[rowKey] = val.trim();
    }
    if (window.handleSaveSimPlanDraft) window.handleSaveSimPlanDraft(true);
    renderCapacityViewPreservingScroll();
  };

  window.handleSaveSimPlanDraft = function(isSilent = false) {
    if (window.UserAuth && !window.UserAuth.canEdit()) {
      if (!isSilent && window.showToast) window.showToast('warning', '⚠️ Bạn đang ở chế độ Chỉ Xem (Viewer). Không có quyền lưu kế hoạch!');
      return;
    }
    if (!window.AppStore) return;
    try {
      const plannerName = (window.AppStore.simPlannerName !== undefined && window.AppStore.simPlannerName !== null)
        ? window.AppStore.simPlannerName
        : (localStorage.getItem('AJAX_SIM_PLANNER_NAME') || 'Bùi Anh Tuấn');

      const draft = {
        savedAt: new Date().toISOString(),
        displayTime: new Date().toLocaleString('vi-VN'),
        plannerName,
        stageFilter: window.AppStore.simStageFilter || 'ASSEMBLY',
        simFromDate: window.AppStore.simFromDate || window.AppStore.fromDate || '2026-11-05',
        simToDate: window.AppStore.simToDate || window.AppStore.toDate || '2026-11-05',
        simTargetDate: window.AppStore.simTargetDate || window.AppStore.simToDate || window.AppStore.toDate || '2026-10-26',
        simScope: window.AppStore.simScope || 'CUMULATIVE',
        simPlanStatusFilter: window.AppStore.simPlanStatusFilter || 'GAP_NEGATIVE',
        simGroupFilter: window.AppStore.simGroupFilter || 'ALL',
        simSearchVal: window.AppStore.simSearchVal || '',
        appliedPlanId: window.AppStore._currentAppliedPlanId || '',
        simWorkingLinesDay: window.AppStore.simWorkingLinesDay ? [...window.AppStore.simWorkingLinesDay] : [],
        simWorkingLinesNight: window.AppStore.simWorkingLinesNight ? [...window.AppStore.simWorkingLinesNight] : [],
        _simLinesManualConfigured: window.AppStore._simLinesManualConfigured,
        simManualLinesDay: { ...(window.AppStore.simManualLinesDay || {}) },
        simManualLinesNight: { ...(window.AppStore.simManualLinesNight || {}) },
        simLineOverridesDay: { ...(window.AppStore.simLineOverridesDay || {}) },
        simLineOverridesNight: { ...(window.AppStore.simLineOverridesNight || {}) },
        simLineOverrides: { ...(window.AppStore.simLineOverrides || {}) },
        simManualSeqsDay: { ...(window.AppStore.simManualSeqsDay || {}) },
        simManualSeqsNight: { ...(window.AppStore.simManualSeqsNight || {}) },
        simManualPfDay: { ...(window.AppStore.simManualPfDay || {}) },
        simManualPfNight: { ...(window.AppStore.simManualPfNight || {}) },
        simManualPlanDay: { ...(window.AppStore.simManualPlanDay || {}) },
        simManualPlanNight: { ...(window.AppStore.simManualPlanNight || {}) },
        simManualFactDay: { ...(window.AppStore.simManualFactDay || {}) },
        simManualFactNight: { ...(window.AppStore.simManualFactNight || {}) },
        simSubLines: { ...(window.AppStore.simSubLines || {}) },
        simManualShifts: { ...(window.AppStore.simManualShifts || {}) },
        simManualNotes: { ...(window.AppStore.simManualNotes || {}) },
        hardtestState: buildHardtestDraftState()
      };

      localStorage.setItem('AJAX_SIM_PLAN_DRAFT', JSON.stringify(draft));

      if (!isSilent && window.showToast) {
        window.showToast('success', `💾 Đã lưu tạm kế hoạch (${draft.displayTime})! Dữ liệu sẽ được bảo toàn khi refresh.`);
      }
    } catch (e) {
      console.warn('Cannot save sim draft:', e);
      if (!isSilent && window.showToast) {
        window.showToast('danger', 'Lỗi khi lưu tạm kế hoạch!');
      }
    }
  };

  window.handleResetSimPlan = function() {
    if (window.UserAuth && !window.UserAuth.canEdit()) {
      if (window.showToast) window.showToast('warning', '⚠️ Bạn đang ở chế độ Chỉ Xem (Viewer). Không có quyền đặt lại kế hoạch!');
      return;
    }
    if (!window.AppStore) return;
    if (window.AppStore.selectedCapacityStage === 'TOTAL_HARDTEST') {
      const confirmHtMsg = 'BẠN CÓ CHẮC CHẮN MUỐN ĐẶT LẠI (RESET) KẾ HOẠCH TOTAL HARDTEST?\n\n' +
        '• Toàn bộ Kíp trực (về HT A Ngày / HT B Đêm), Số Test Block dùng và Số Người sử dụng Ca Ngày/Ca Đêm của Total Hardtest sẽ được đặt lại về đề xuất chuẩn.\n\n' +
        'Bấm OK để xác nhận Reset.';
      if (!window.confirm(confirmHtMsg)) return;
      window.AppStore.hardtestManualTbDay = {};
      window.AppStore.hardtestManualManDay = {};
      window.AppStore.hardtestManualTbNight = {};
      window.AppStore.hardtestManualManNight = {};
      window.AppStore.hardtestManualTb = {};
      window.AppStore.hardtestManualMan = {};
      window.AppStore.hardtestPlanOverrides = {};
      window.AppStore.hardtestWorkingKipsDay = ['HT A'];
      window.AppStore.hardtestWorkingKipsNight = ['HT B'];
      window.AppStore._htKipsManualConfigured = false;
      window.AppStore.hardtestManpowerOverrideDay = null;
      window.AppStore.hardtestManpowerOverrideNight = null;
      if (window.handleSaveSimPlanDraft) window.handleSaveSimPlanDraft(true);
      if (window.renderCapacityView) window.renderCapacityView();
      if (window.showToast) {
        window.showToast('info', '🔄 Đã đặt lại (Reset) kế hoạch Total Hardtest về đề xuất chuẩn!');
      }
      return;
    }

    const confirmMsg = 'BẠN CÓ CHẮC CHẮN MUỐN ĐẶT LẠI (RESET) KẾ HOẠCH SẢN XUẤT?\n\n' +
      '• Toàn bộ Line phân bổ thủ công, số lượng Plan Ca Ngày/Ca Đêm, Thứ tự sản xuất và Ghi chú sẽ được xóa bỏ để tính toán lại.\n' +
      '• Bản lưu tạm (Draft) hiện tại cũng sẽ được làm mới về ban đầu.\n\n' +
      'Bấm OK để xác nhận Reset.';
    if (!window.confirm(confirmMsg)) return;

    window.AppStore.simLineOverrides = {};
    window.AppStore.simLineOverridesDay = {};
    window.AppStore.simLineOverridesNight = {};
    window.AppStore.simManualLinesDay = {};
    window.AppStore.simManualLinesNight = {};
    window.AppStore.simManualSeqsDay = {};
    window.AppStore.simManualSeqsNight = {};
    window.AppStore.simManualPfDay = {};
    window.AppStore.simManualPfNight = {};
    window.AppStore.simManualPlanDay = {};
    window.AppStore.simManualPlanNight = {};
    window.AppStore.simManualFactDay = {};
    window.AppStore.simManualFactNight = {};
    window.AppStore.simSubLines = {};
    window.AppStore.simManualShifts = {};
    window.AppStore.simManualNotes = {};

    try {
      localStorage.removeItem('AJAX_SIM_PLAN_DRAFT');
    } catch (e) {}

    if (window.renderCapacityView) window.renderCapacityView();
    if (window.showToast) {
      window.showToast('info', '🔄 Đã đặt lại (Reset) toàn bộ kế hoạch sản xuất về trạng thái ban đầu!');
    }
  };

  /* Multi-User Broadcast Channel & Watcher */
  function initAppliedPlanIdOnce() {
    if (!window.AppStore || window.AppStore._appliedPlanIdInitialized) return;
    window.AppStore._appliedPlanIdInitialized = true;
    if (window.AppStore._currentAppliedPlanId === undefined) {
      let seededId = '';
      try {
        const draftStr = localStorage.getItem('AJAX_SIM_PLAN_DRAFT');
        if (draftStr) {
          const parsedDraft = JSON.parse(draftStr);
          seededId = (parsedDraft && parsedDraft.appliedPlanId) || localStorage.getItem('AJAX_CURRENT_APPLIED_PLAN_ID') || '';
        }
      } catch (e) {
        seededId = '';
      }
      window.AppStore._currentAppliedPlanId = seededId;
    }
  }

  function getCurrentTabAppliedPlanId() {
    initAppliedPlanIdOnce();
    return (window.AppStore && window.AppStore._currentAppliedPlanId) ? window.AppStore._currentAppliedPlanId : '';
  }

  function mergeServerHistoryIntoLocal(historyList, latestPlan) {
    try {
      const map = new Map();
      getSimPlanHistoryList().forEach(item => { if (item && item.id) map.set(item.id, item); });
      if (Array.isArray(historyList)) {
        historyList.forEach(item => { if (item && item.id) map.set(item.id, item); });
      }
      if (latestPlan && latestPlan.id) {
        map.set(latestPlan.id, latestPlan);
      }
      return persistSimPlanHistorySafe(Array.from(map.values()));
    } catch (e) {
      return [];
    }
  }

  const RAW_GITHUB_BASE = 'https://raw.githubusercontent.com/buianhtuan-design/Production-Systems-WCAB/main/';
  const CLOUD_URL_STORAGE_KEY = 'AJAX_CLOUD_PLAN_SYNC_URL';

  function getStoredCloudPlanSyncUrl() {
    try {
      if (typeof window !== 'undefined' && window.location && window.location.search && typeof URLSearchParams === 'function') {
        const sp = new URLSearchParams(window.location.search);
        const paramUrl = (sp.get('planSyncUrl') || '').trim();
        if (paramUrl && (paramUrl.startsWith('https://') || paramUrl.startsWith('http://'))) {
          try { localStorage.setItem(CLOUD_URL_STORAGE_KEY, paramUrl); } catch (e) {}
          if (window.AppStore) window.AppStore.cloudPlanSyncUrl = paramUrl;
          return paramUrl;
        }
      }
      if (window.AppStore && window.AppStore.cloudPlanSyncUrl) {
        return String(window.AppStore.cloudPlanSyncUrl).trim();
      }
      return (localStorage.getItem(CLOUD_URL_STORAGE_KEY) || '').trim();
    } catch (e) {
      return '';
    }
  }

  async function resolveCloudSyncConfigAsync() {
    const existing = getStoredCloudPlanSyncUrl();
    const now = Date.now();
    if (window.AppStore && window.AppStore._cloudCfgFetchedAt && (now - window.AppStore._cloudCfgFetchedAt) < 15000) {
      return existing || (window.AppStore.cloudPlanSyncUrl || '');
    }
    if (window.AppStore) window.AppStore._cloudCfgFetchedAt = now;

    const urlsToTry = [];
    const isGh = typeof window !== 'undefined' && window.location && /\.github\.io$/i.test(window.location.hostname || '');
    if (!isGh) urlsToTry.push('/api/cloud-sync-config?t=' + now);
    urlsToTry.push('./cloud_sync_config.json?t=' + now);
    if (isGh) urlsToTry.push(RAW_GITHUB_BASE + 'cloud_sync_config.json?t=' + now);

    for (const u of urlsToTry) {
      try {
        const res = await fetch(u, { cache: 'no-store' });
        if (res && res.ok) {
          const cfg = await res.json();
          if (cfg && typeof cfg === 'object') {
            if (cfg.lanUrl && window.AppStore) window.AppStore._detectedLanUrl = cfg.lanUrl;
            if (cfg.cloudPlanSyncUrl && String(cfg.cloudPlanSyncUrl).trim()) {
              const cleanUrl = String(cfg.cloudPlanSyncUrl).trim();
              if (window.AppStore) window.AppStore.cloudPlanSyncUrl = cleanUrl;
              if (!existing) {
                try { localStorage.setItem(CLOUD_URL_STORAGE_KEY, cleanUrl); } catch (e) {}
              }
              return existing || cleanUrl;
            }
          }
        }
      } catch (e) {}
    }
    return existing;
  }

  function pickNewestPlan(candidates) {
    let best = null;
    let bestMs = -1;
    (candidates || []).forEach(p => {
      if (!p || !p.id) return;
      const ms = p.createdAt ? Date.parse(p.createdAt) : 0;
      const validMs = isNaN(ms) ? 0 : ms;
      if (!best || validMs > bestMs) {
        best = p;
        bestMs = validMs;
      }
    });
    return best;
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

  async function fetchStaticCompletedPlanFallback() {
    const bust = Date.now();
    const isGh = typeof window !== 'undefined' && window.location && /\.github\.io$/i.test(window.location.hostname || '');
    const ghFreshLatest = (typeof window.githubFetchJsonFileFresh === 'function')
      ? window.githubFetchJsonFileFresh('assembly_completed_plan_latest.json')
      : Promise.resolve(null);
    const ghFreshHist = (typeof window.githubFetchJsonFileFresh === 'function')
      ? window.githubFetchJsonFileFresh('assembly_plan_history.json')
      : Promise.resolve(null);
    const calls = [
      ghFreshLatest,
      ghFreshHist,
      safeFetchJson('./assembly_completed_plan_latest.json?t=' + bust),
      safeFetchJson('./assembly_plan_history.json?t=' + bust)
    ];
    if (isGh) {
      calls.push(safeFetchJson(RAW_GITHUB_BASE + 'assembly_completed_plan_latest.json?t=' + bust));
      calls.push(safeFetchJson(RAW_GITHUB_BASE + 'assembly_plan_history.json?t=' + bust));
    }

    const results = await Promise.all(calls);
    const apiLatest = results[0] && results[0].id ? results[0] : null;
    const apiHist = Array.isArray(results[1]) ? results[1] : [];
    const localLatest = results[2] && results[2].id ? results[2] : null;
    const localHist = Array.isArray(results[3]) ? results[3] : [];
    const rawLatest = results[4] && results[4].id ? results[4] : null;
    const rawHist = Array.isArray(results[5]) ? results[5] : [];

    const histMap = new Map();
    [...localHist, ...rawHist, ...apiHist].forEach(item => { if (item && item.id) histMap.set(item.id, item); });
    const mergedHist = Array.from(histMap.values()).sort((a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0));

    const latestPlan = pickNewestPlan([apiLatest, localLatest, rawLatest, mergedHist[0]]);
    return {
      success: true,
      hasPlan: !!(latestPlan && latestPlan.id),
      latestPlan: (latestPlan && latestPlan.id) ? latestPlan : null,
      history: mergedHist,
      source: apiLatest ? 'github_api' : 'static'
    };
  }

  let _lastGithubPlanCheckAt = 0;

  async function fetchCompletedPlanBundle(forceFresh = false) {
    const isGitHubPages = typeof window !== 'undefined' && window.location && /\.github\.io$/i.test(window.location.hostname || '');
    const cloudUrl = await resolveCloudSyncConfigAsync();

    const apiPromise = !isGitHubPages
      ? safeFetchJson('/api/completed-plan?t=' + Date.now())
      : Promise.resolve(null);

    const cloudPromise = cloudUrl
      ? safeFetchJson(cloudUrl + (cloudUrl.includes('?') ? '&' : '?') + 'action=get&t=' + Date.now())
      : Promise.resolve(null);

    // Luôn kiểm tra thêm GitHub Cloud (dùng ETag If-None-Match 304 = 0 quota) cho CẢ Web Local lẫn GitHub Pages / Smartphone
    // để đảm bảo kế hoạch mới nhất lập từ bất kỳ thiết bị nào cũng đồng bộ ngay lập tức!
    const nowTs = Date.now();
    const shouldCheckGithub = isGitHubPages || forceFresh || (nowTs - _lastGithubPlanCheckAt >= 8000);
    if (shouldCheckGithub) _lastGithubPlanCheckAt = nowTs;
    const ghPromise = shouldCheckGithub
      ? fetchStaticCompletedPlanFallback()
      : Promise.resolve(null);

    const [apiData, cloudData, ghData] = await Promise.all([apiPromise, cloudPromise, ghPromise]);

    let staticData = ghData;
    const hasApi = !!(apiData && apiData.success);
    if (hasApi && apiData.lanUrl && window.AppStore) {
      window.AppStore._detectedLanUrl = apiData.lanUrl;
    }
    if (!hasApi && !staticData) {
      staticData = await fetchStaticCompletedPlanFallback();
    }

    const candidates = [];
    const histMap = new Map();
    [apiData, staticData, cloudData].forEach(src => {
      if (!src || !src.success) return;
      if (src.latestPlan && src.latestPlan.id) candidates.push(src.latestPlan);
      if (Array.isArray(src.history)) {
        src.history.forEach(item => {
          if (item && item.id) histMap.set(item.id, item);
        });
      }
    });

    const newestPlan = pickNewestPlan(candidates);
    const mergedHistory = Array.from(histMap.values()).sort((a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0));

    // Nếu Web Local nhận được bản Cloud/GitHub mới hơn bản Local -> tự đồng bộ ngược xuống /api/completed-plan
    const remoteCandidate = pickNewestPlan([
      cloudData && cloudData.latestPlan ? cloudData.latestPlan : null,
      staticData && staticData.latestPlan ? staticData.latestPlan : null
    ]);
    if (!isGitHubPages && hasApi && remoteCandidate && remoteCandidate.id) {
      const apiMs = (apiData.latestPlan && apiData.latestPlan.createdAt) ? Date.parse(apiData.latestPlan.createdAt) : 0;
      const remoteMs = remoteCandidate.createdAt ? Date.parse(remoteCandidate.createdAt) : 0;
      if (!isNaN(remoteMs) && (isNaN(apiMs) || remoteMs > apiMs)) {
        try {
          fetch('/api/completed-plan', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(remoteCandidate)
          }).catch(() => {});
        } catch (e) {}
      }
    }

    return {
      success: true,
      hasPlan: !!(newestPlan && newestPlan.id),
      latestPlan: newestPlan || null,
      history: mergedHistory,
      lanUrl: (apiData && apiData.lanUrl) || (window.AppStore && window.AppStore._detectedLanUrl) || '',
      cloudUrl: cloudUrl || '',
      source: (staticData && staticData.latestPlan === newestPlan) ? 'github' : (cloudData && cloudData.latestPlan === newestPlan ? 'cloud' : (hasApi ? 'api' : 'static'))
    };
  }

  function handleIncomingCompletedPlan(remotePlan, isManualClick = false) {
    if (!window.AppStore || !remotePlan || !remotePlan.id) return false;
    const currentId = getCurrentTabAppliedPlanId();
    if (remotePlan.id === currentId) {
      // Vẫn cập nhật metadata nếu chưa có trên giao diện
      if (!window.AppStore._lastSyncedPlanMeta) {
        window.AppStore._lastSyncedPlanMeta = {
          id: remotePlan.id,
          planner: remotePlan.planner,
          dateStr: remotePlan.dateStr,
          timeStr: remotePlan.timeStr,
          modelsCount: remotePlan.modelsCount,
          grandPlan: remotePlan.grandPlan,
          grandPlanDay: remotePlan.grandPlanDay,
          grandPlanNight: remotePlan.grandPlanNight
        };
      }
      return false;
    }

    // Ngăn polling cũ/cache CDN ghi đè ngược bản mới hơn (ví dụ đã nhận qua BroadcastChannel nhưng server/CDN chưa cập nhật kịp)
    if (!isManualClick && currentId && currentId === window.AppStore._currentAppliedPlanMetaId &&
        window.AppStore._currentAppliedPlanCreatedAt && remotePlan.createdAt) {
      const remoteMs = Date.parse(remotePlan.createdAt);
      const curMs = Date.parse(window.AppStore._currentAppliedPlanCreatedAt);
      if (!isNaN(remoteMs) && !isNaN(curMs) && remoteMs <= curMs) {
        return false;
      }
    }

    const remoteShiftTxt = remotePlan.shiftStr || (remotePlan.timeStr ? ((parseInt(String(remotePlan.timeStr).split(':')[0], 10) >= 8 && parseInt(String(remotePlan.timeStr).split(':')[0], 10) < 20) ? '☀️ Ca Ngày' : '🌙 Ca Đêm') : '');
    window.AppStore._pendingRemotePlan = remotePlan;
    window.AppStore._hasPendingRemotePlan = true;
    window.AppStore._pendingRemotePlanDesc = `Người lập: <strong>${remotePlan.planner || 'Thành viên'}</strong> • Hoàn thành lúc: <strong>${remotePlan.dateStr || ''} • ${remotePlan.timeStr || ''}${remoteShiftTxt ? ` • ${remoteShiftTxt}` : ''}</strong> • ${remotePlan.modelsCount || 0} Model (${(remotePlan.grandPlan || 0).toLocaleString('vi-VN')} pcs)`;

    // Tự động lưu bản ghi vào Lịch Sử Plan của user đang mở web (không bị giới hạn 5MB localStorage)
    mergeServerHistoryIntoLocal(null, remotePlan);

    // Tự động cập nhật ngay lập tức cho TẤT CẢ các User đang hoạt động (trừ khi cố ý tắt _autoSyncRemotePlan)
    const currentRole = window.UserAuth && typeof window.UserAuth.getCurrentRole === 'function' ? window.UserAuth.getCurrentRole() : 'admin';
    const isAdmin = currentRole === 'admin';
    if (isAdmin || window.AppStore._autoSyncRemotePlan !== false) {
      console.log('⚡ [Auto Sync] Tự động cập nhật kế hoạch mới từ:', remotePlan.planner);
      window.handleApplyLatestCompletedPlan(true, true);
      if (window.showToast) {
        window.showToast('info', `🔔 Đã tự động đồng bộ Kế Hoạch SX mới nhất từ [${remotePlan.planner || 'Thành viên'}] (${remotePlan.dateStr || ''} • ${remotePlan.timeStr || ''}${remoteShiftTxt ? ` • ${remoteShiftTxt}` : ''})!`);
      }
    } else {
      const banner = document.getElementById('simNewPlanBanner');
      const desc = document.getElementById('simBannerDesc');
      if (banner) {
        banner.style.display = 'flex';
        if (desc) desc.innerHTML = window.AppStore._pendingRemotePlanDesc;
      }
      const syncBtn = document.querySelector('.sim-btn-cloud-sync');
      if (syncBtn) syncBtn.classList.add('has-update');

      if (isManualClick && window.showToast) {
        window.showToast('info', `🔔 Phát hiện kế hoạch mới từ [${remotePlan.planner || 'Thành viên'}]! Bấm "Cập Nhật & Xem Ngay" trên banner.`);
      }
    }
    return true;
  }

  let simPlanSyncChannel = null;
  try {
    simPlanSyncChannel = new BroadcastChannel('AJAX_PROPLAN_PLAN_SYNC');
    simPlanSyncChannel.onmessage = function(ev) {
      if (ev && ev.data && ev.data.type === 'NEW_COMPLETED_PLAN') {
        handleIncomingCompletedPlan(ev.data.plan, false);
      }
    };
  } catch (e) {
    console.warn('BroadcastChannel not supported:', e);
  }

  // Fallback cross-tab sync qua localStorage storage event cho cùng trình duyệt / origin
  if (!window._simStorageSyncBound) {
    window._simStorageSyncBound = true;
    window.addEventListener('storage', (ev) => {
      if (ev && ev.key === 'AJAX_LATEST_COMPLETED_PLAN_EVENT' && ev.newValue) {
        try {
          const payload = JSON.parse(ev.newValue);
          if (payload && payload.plan) {
            handleIncomingCompletedPlan(payload.plan, false);
          }
        } catch (e) {}
      }
    });
  }

  window.initPlanSyncWatcher = function() {
    initAppliedPlanIdOnce();
    if (window._simPlanSyncWatcherInitialized) return;
    window._simPlanSyncWatcherInitialized = true;

    // Kiểm tra ngay sau khi khởi tạo
    setTimeout(() => {
      if (window.handleCheckAndSyncCompletedPlan) {
        window.handleCheckAndSyncCompletedPlan(false);
      }
    }, 300);

    // Tự động kiểm tra ngay khi người dùng quay lại cửa sổ trình duyệt hoặc chuyển sang tab Capacity
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden && window.handleCheckAndSyncCompletedPlan) {
        window.handleCheckAndSyncCompletedPlan(false);
      }
    });
    window.addEventListener('focus', () => {
      if (window.handleCheckAndSyncCompletedPlan) {
        window.handleCheckAndSyncCompletedPlan(false);
      }
    });

    // Polling ngầm liên tục mỗi 8 giây khi tab đang mở (ETag 304 = 0 quota)
    setInterval(() => {
      if (document.visibilityState === 'hidden') return;
      if (window.handleCheckAndSyncCompletedPlan) {
        window.handleCheckAndSyncCompletedPlan(false);
      }
    }, 8000);
  };

  window.handleAutoCheckLatestCompletedPlanOnLoad = function() {
    if (!window.AppStore) return;
    initAppliedPlanIdOnce();
    fetchCompletedPlanBundle(true)
      .then(data => {
        if (!data || !data.success) return;
        if (Array.isArray(data.history) || data.latestPlan) {
          mergeServerHistoryIntoLocal(data.history, data.latestPlan);
        }
        if (!data.latestPlan) return;
        const remotePlan = data.latestPlan;
        const currentAppliedId = getCurrentTabAppliedPlanId();
        const hasRemoteEntries = Boolean(
          remotePlan.snapshot && (
            Object.keys(remotePlan.snapshot.simManualPlanDay || {}).length > 0 ||
            Object.keys(remotePlan.snapshot.simManualPlanNight || {}).length > 0
          )
        );
        const hasLocalEntries = Boolean(
          Object.keys(window.AppStore.simManualPlanDay || {}).length > 0 ||
          Object.keys(window.AppStore.simManualPlanNight || {}).length > 0
        );

        // Luôn đồng bộ bản kế hoạch mới nhất nếu khác ID hoặc bộ nhớ hiện tại đang rỗng/chưa nạp đủ dữ liệu plan
        if (remotePlan.id && (remotePlan.id !== currentAppliedId || (hasRemoteEntries && !hasLocalEntries))) {
          console.log('⚡ [Auto Load] Phát hiện kế hoạch mới nhất từ máy chủ/Cloud, tự động áp dụng:', remotePlan.planner);
          window.AppStore._pendingRemotePlan = remotePlan;
          window.handleApplyLatestCompletedPlan(true, true);
        } else if (remotePlan.id) {
          window.AppStore._lastSyncedPlanMeta = {
            id: remotePlan.id,
            planner: remotePlan.planner,
            dateStr: remotePlan.dateStr,
            timeStr: remotePlan.timeStr,
            modelsCount: remotePlan.modelsCount,
            grandPlan: remotePlan.grandPlan,
            grandPlanDay: remotePlan.grandPlanDay,
            grandPlanNight: remotePlan.grandPlanNight
          };
        }
      })
      .catch(e => console.warn('Cannot auto check latest plan on load:', e));
  };

  window.handleForceSyncLatestPlan = function() {
    if (!window.AppStore) return;
    if (window.showToast) window.showToast('info', '🔄 Đang kiểm tra và nạp bản kế hoạch mới nhất từ máy chủ & Cloud...');
    fetchCompletedPlanBundle(true)
      .then(data => {
        if (!data || !data.success || !data.latestPlan) {
          if (window.showToast) window.showToast('warning', 'Chưa có bản kế hoạch nào được hoàn thành trên máy chủ.');
          return;
        }
        mergeServerHistoryIntoLocal(data.history, data.latestPlan);
        const plan = data.latestPlan;
        window.AppStore._pendingRemotePlan = plan;
        window.handleApplyLatestCompletedPlan(false, false);
      })
      .catch(err => {
        if (window.showToast) window.showToast('danger', 'Lỗi kết nối máy chủ: ' + err.message);
      });
  };

  window.handleCheckAndSyncCompletedPlan = function(isManualClick = false) {
    if (!window.AppStore) return;
    fetchCompletedPlanBundle(Boolean(isManualClick))
      .then(data => {
        if (!data || !data.success) return;
        if (Array.isArray(data.history) || data.latestPlan) {
          mergeServerHistoryIntoLocal(data.history, data.latestPlan);
        }
        if (data.latestPlan) {
          const applied = handleIncomingCompletedPlan(data.latestPlan, isManualClick);
          if (!applied && isManualClick && window.showToast) {
            window.showToast('info', '✅ Kế hoạch hiện tại đã là phiên bản mới nhất từ máy chủ!');
          }
        } else {
          if (isManualClick && window.showToast) {
            window.showToast('info', 'Chưa có bản kế hoạch nào được hoàn thành trên hệ thống.');
          }
        }
      })
      .catch(err => {
        if (isManualClick && window.showToast) {
          window.showToast('warning', 'Không thể kết nối đến máy chủ để kiểm tra kế hoạch mới.');
        }
      });
  };

  window.handleApplyLatestCompletedPlan = function(isSilent = false, isAuto = false) {
    if (!window.AppStore) return;
    const plan = window.AppStore._pendingRemotePlan;
    if (!plan || !plan.snapshot) {
      fetchCompletedPlanBundle()
        .then(data => {
          if (data && data.latestPlan && data.latestPlan.snapshot) {
            mergeServerHistoryIntoLocal(data.history, data.latestPlan);
            window.AppStore._pendingRemotePlan = data.latestPlan;
            window.handleApplyLatestCompletedPlan(isSilent, isAuto);
          } else if (window.showToast && !isSilent) {
            window.showToast('warning', 'Không tìm thấy dữ liệu kế hoạch mới trên máy chủ!');
          }
        });
      return;
    }

    const s = plan.snapshot;
    if (s.plannerName) {
      window.AppStore.simPlannerName = s.plannerName;
      try { localStorage.setItem('AJAX_SIM_PLANNER_NAME', s.plannerName); } catch (e) {}
    }
    if (s.stageFilter) window.AppStore.simStageFilter = s.stageFilter;
    if (s.simFromDate) {
      window.AppStore.simFromDate = s.simFromDate;
      window.AppStore.fromDate = s.simFromDate;
    }
    if (s.simToDate) {
      window.AppStore.simToDate = s.simToDate;
      window.AppStore.toDate = s.simToDate;
    }
    if (s.simScope) window.AppStore.simScope = s.simScope;
    if (s.simScope === 'SINGLE' && s.simTargetDate) {
      window.AppStore.simTargetDate = s.simTargetDate;
    } else if (s.simToDate) {
      window.AppStore.simTargetDate = s.simToDate;
    } else if (s.simTargetDate) {
      window.AppStore.simTargetDate = s.simTargetDate;
    }
    if (s.simPlanStatusFilter) window.AppStore.simPlanStatusFilter = s.simPlanStatusFilter;
    if (s.simGroupFilter) window.AppStore.simGroupFilter = s.simGroupFilter;
    if (s.simSearchVal !== undefined) window.AppStore.simSearchVal = s.simSearchVal;
    if (s.simWorkingLinesDay) window.AppStore.simWorkingLinesDay = [...s.simWorkingLinesDay];
    if (s.simWorkingLinesNight) window.AppStore.simWorkingLinesNight = [...s.simWorkingLinesNight];
    window.AppStore._simLinesManualConfigured = true;
    window.AppStore._simLinesFromSyncedPlan = true;
    window.AppStore._simLinesManualDateKey = (window.AppStore.toISODate ? window.AppStore.toISODate(window.AppStore.simToDate || window.AppStore.simTargetDate) : (window.AppStore.simToDate || window.AppStore.simTargetDate)) || '';
    window.AppStore.simManualLinesDay = { ...(s.simManualLinesDay || {}) };
    window.AppStore.simManualLinesNight = { ...(s.simManualLinesNight || {}) };
    window.AppStore.simLineOverridesDay = { ...(s.simLineOverridesDay || {}) };
    window.AppStore.simLineOverridesNight = { ...(s.simLineOverridesNight || {}) };
    window.AppStore.simLineOverrides = { ...(s.simLineOverrides || {}) };
    window.AppStore.simManualSeqsDay = { ...(s.simManualSeqsDay || {}) };
    window.AppStore.simManualSeqsNight = { ...(s.simManualSeqsNight || {}) };
    window.AppStore.simManualPfDay = { ...(s.simManualPfDay || {}) };
    window.AppStore.simManualPfNight = { ...(s.simManualPfNight || {}) };
    window.AppStore.simManualPlanDay = { ...(s.simManualPlanDay || {}) };
    window.AppStore.simManualPlanNight = { ...(s.simManualPlanNight || {}) };
    window.AppStore.simManualFactDay = { ...(s.simManualFactDay || {}) };
    window.AppStore.simManualFactNight = { ...(s.simManualFactNight || {}) };
    window.AppStore.simSubLines = { ...(s.simSubLines || {}) };
    if (s.simManualShifts) window.AppStore.simManualShifts = { ...(s.simManualShifts || {}) };
    if (s.simManualNotes) window.AppStore.simManualNotes = { ...(s.simManualNotes || {}) };
    if (s.hardtestState) {
      applyHardtestDraftFields(s.hardtestState, true);
    }

    window.AppStore._appliedPlanIdInitialized = true;
    window.AppStore._currentAppliedPlanId = plan.id;
    window.AppStore._currentAppliedPlanMetaId = plan.id;
    window.AppStore._currentAppliedPlanCreatedAt = plan.createdAt || new Date().toISOString();
    window.AppStore._lastSyncedPlanMeta = {
      id: plan.id,
      planner: plan.planner,
      dateStr: plan.dateStr,
      timeStr: plan.timeStr,
      modelsCount: plan.modelsCount,
      grandPlan: plan.grandPlan,
      grandPlanDay: plan.grandPlanDay,
      grandPlanNight: plan.grandPlanNight
    };
    try { localStorage.setItem('AJAX_CURRENT_APPLIED_PLAN_ID', plan.id); } catch (e) {}
    window.AppStore._hasPendingRemotePlan = false;

    mergeServerHistoryIntoLocal(null, plan);

    // Lưu vào draft để nếu F5 reload vẫn giữ đúng kế hoạch vừa nạp
    window.handleSaveSimPlanDraft(true);

    // Cập nhật giao diện Capacity nếu đang ở tab Capacity (cả Matrix status bar lẫn Simulator)
    const activeTab = document.querySelector('.nav-link.active')?.getAttribute('data-tab');
    if (activeTab === 'capacity' && window.renderCapacityView) {
      window.renderCapacityView();
    }

    // Cập nhật modal Thứ Tự Theo Chuyền nếu đang mở
    const lineSeqModal = document.getElementById('lineSequenceModal');
    if (lineSeqModal && lineSeqModal.style.display === 'flex' && typeof window.renderLineSequenceModalContent === 'function') {
      window.renderLineSequenceModalContent();
    }

    // Ẩn banner hoặc cập nhật trạng thái
    const banner = document.getElementById('simNewPlanBanner');
    if (banner) banner.style.display = 'none';
    const syncBtn = document.querySelector('.sim-btn-cloud-sync');
    if (syncBtn) syncBtn.classList.remove('has-update');

    if (window.showToast) {
      if (isAuto) {
        window.showToast('success', `⚡ TỰ ĐỘNG CẬP NHẬT KẾ HOẠCH MỚI NHẤT từ [${plan.planner || 'Thành viên'}] (${plan.dateStr} ${plan.timeStr})!`);
      } else if (!isSilent) {
        window.showToast('success', `⚡ ĐÃ ĐỒNG BỘ THÀNH CÔNG: Kế hoạch mới nhất của [${plan.planner || 'Hệ thống'}] (${plan.dateStr} ${plan.timeStr} - ${plan.modelsCount} Model)!`);
      }
    }
  };

  window.handleDismissNewPlanAlert = function() {
    if (window.AppStore) window.AppStore._hasPendingRemotePlan = false;
    const banner = document.getElementById('simNewPlanBanner');
    if (banner) banner.style.display = 'none';
    const syncBtn = document.querySelector('.sim-btn-cloud-sync');
    if (syncBtn) syncBtn.classList.remove('has-update');
  };

  window.handleCompleteSimPlan = function() {
    if (window.UserAuth && !window.UserAuth.canEdit()) {
      if (window.showToast) window.showToast('warning', '⚠️ Bạn đang ở chế độ Chỉ Xem (Viewer). Không có quyền hoàn thành kế hoạch!');
      return;
    }
    if (!window.AppStore) return;
    const plannerName = getSimPlannerName();
    const isHardtestStage = window.AppStore.selectedCapacityStage === 'TOTAL_HARDTEST';

    const processedRows = isHardtestStage
      ? (window.AppStore.lastProcessedHardtestSimRows || [])
      : (window.AppStore.lastProcessedSimRows || []);
    const modelsCount = processedRows.length;
    let grandPlan = 0;
    let grandFact = 0;
    let grandPlanDay = 0;
    let grandPlanNight = 0;
    if (isHardtestStage) {
      processedRows.forEach(r => {
        grandPlan += (r.planQty || 0);
        grandFact += (r.factQty || 0);
        grandPlanDay += (r.dayOutput || 0);
        grandPlanNight += (r.nightOutput || 0);
      });
    } else {
      processedRows.forEach(r => {
        grandPlan += (r.it.cumPlanQty || 0);
        grandFact += (r.it.cumFactQty || 0);
        grandPlanDay += (r.planDay || 0);
        grandPlanNight += (r.planNight || 0);
      });
    }

    const now = new Date();
    const shiftMeta = getSimShiftMetaFromDate(now);
    const dateStr = shiftMeta.dateStr;
    const timeStr = shiftMeta.timeStr;
    const shiftStr = shiftMeta.shiftStr;
    const loggedUser = getLoggedInSimUserMeta();
    const finalPlannerName = getSimPlannerName() || plannerName;
    const stageDisplay = isHardtestStage ? 'TOTAL HARDTEST' : (window.AppStore.simStageFilter || 'ASSEMBLY');

    const confirmMsg = `XÁC NHẬN HOÀN THÀNH KẾ HOẠCH SẢN XUẤT:\n\n` +
      `• Người lập Plan: ${finalPlannerName}${loggedUser.username ? ` (@${loggedUser.username})` : ''}\n` +
      `• Ngày / Giờ / Ca lập: ${dateStr} • ${timeStr} • ${shiftStr}\n` +
      `• Công đoạn: ${stageDisplay}\n` +
      `• Tổng số Model: ${modelsCount} ${isHardtestStage ? 'Mã' : 'Model'}\n` +
      `• Tổng sản lượng Kế hoạch: ${grandPlan.toLocaleString('vi-VN')} pcs\n` +
      `• Đã xếp Ca Ngày: ${grandPlanDay.toLocaleString('vi-VN')} pcs | Ca Đêm: ${grandPlanNight.toLocaleString('vi-VN')} pcs\n\n` +
      `Kế hoạch sẽ được lưu đầy đủ vào mục LỊCH SỬ và tự động đồng bộ ngay cho TẤT CẢ các User đang hoạt động!`;

    if (!window.confirm(confirmMsg)) return;

    // Snapshot object
    const historyItem = {
      id: 'PLAN_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6),
      createdAt: now.toISOString(),
      dateStr: dateStr,
      timeStr: timeStr,
      shiftStr: shiftStr,
      planner: finalPlannerName,
      plannerUsername: loggedUser.username || '',
      plannerRole: loggedUser.role || '',
      stage: isHardtestStage ? 'TOTAL_HARDTEST' : (window.AppStore.simStageFilter || 'ASSEMBLY'),
      modelsCount,
      grandPlan,
      grandFact,
      grandPlanDay,
      grandPlanNight,
      workingLinesDay: [...(window.AppStore.simWorkingLinesDay || [])],
      workingLinesNight: [...(window.AppStore.simWorkingLinesNight || [])],
      snapshot: {
        plannerName: finalPlannerName,
        selectedCapacityStage: isHardtestStage ? 'TOTAL_HARDTEST' : 'ASSEMBLY',
        stageFilter: window.AppStore.simStageFilter || 'ASSEMBLY',
        simFromDate: window.AppStore.simFromDate || window.AppStore.fromDate,
        simToDate: window.AppStore.simToDate || window.AppStore.toDate,
        simTargetDate: window.AppStore.simTargetDate || window.AppStore.simToDate || window.AppStore.toDate,
        simScope: window.AppStore.simScope || 'CUMULATIVE',
        simPlanStatusFilter: window.AppStore.simPlanStatusFilter || 'GAP_NEGATIVE',
        simGroupFilter: window.AppStore.simGroupFilter || 'ALL',
        simSearchVal: window.AppStore.simSearchVal || '',
        simWorkingLinesDay: [...(window.AppStore.simWorkingLinesDay || [])],
        simWorkingLinesNight: [...(window.AppStore.simWorkingLinesNight || [])],
        simManualLinesDay: { ...(window.AppStore.simManualLinesDay || {}) },
        simManualLinesNight: { ...(window.AppStore.simManualLinesNight || {}) },
        simLineOverridesDay: { ...(window.AppStore.simLineOverridesDay || {}) },
        simLineOverridesNight: { ...(window.AppStore.simLineOverridesNight || {}) },
        simLineOverrides: { ...(window.AppStore.simLineOverrides || {}) },
        simManualSeqsDay: { ...(window.AppStore.simManualSeqsDay || {}) },
        simManualSeqsNight: { ...(window.AppStore.simManualSeqsNight || {}) },
        simManualPfDay: { ...(window.AppStore.simManualPfDay || {}) },
        simManualPfNight: { ...(window.AppStore.simManualPfNight || {}) },
        simManualPlanDay: { ...(window.AppStore.simManualPlanDay || {}) },
        simManualPlanNight: { ...(window.AppStore.simManualPlanNight || {}) },
        simManualFactDay: { ...(window.AppStore.simManualFactDay || {}) },
        simManualFactNight: { ...(window.AppStore.simManualFactNight || {}) },
        simSubLines: { ...(window.AppStore.simSubLines || {}) },
        simManualShifts: { ...(window.AppStore.simManualShifts || {}) },
        simManualNotes: { ...(window.AppStore.simManualNotes || {}) },
        hardtestState: buildHardtestDraftState()
      }
    };

    // Đánh dấu bản hiện tại là do mình vừa hoàn thành trước khi lưu draft
    window.AppStore._appliedPlanIdInitialized = true;
    window.AppStore._currentAppliedPlanId = historyItem.id;
    window.AppStore._currentAppliedPlanMetaId = historyItem.id;
    window.AppStore._currentAppliedPlanCreatedAt = historyItem.createdAt;
    window.AppStore._lastSyncedPlanMeta = {
      id: historyItem.id,
      planner: historyItem.planner,
      plannerUsername: historyItem.plannerUsername,
      plannerRole: historyItem.plannerRole,
      dateStr: historyItem.dateStr,
      timeStr: historyItem.timeStr,
      shiftStr: historyItem.shiftStr,
      modelsCount: historyItem.modelsCount,
      grandPlan: historyItem.grandPlan,
      grandPlanDay: historyItem.grandPlanDay,
      grandPlanNight: historyItem.grandPlanNight
    };
    window.AppStore._hasPendingRemotePlan = false;

    mergeServerHistoryIntoLocal(null, historyItem);
    try {
      window.handleSaveSimPlanDraft(true);
      localStorage.setItem('AJAX_CURRENT_APPLIED_PLAN_ID', historyItem.id);
      localStorage.setItem('AJAX_LATEST_COMPLETED_PLAN_EVENT', JSON.stringify({ id: historyItem.id, at: Date.now(), plan: historyItem }));
    } catch (e) {
      console.warn('LocalStorage error:', e);
    }

    // Phát broadcast real-time cho các tab/cửa sổ cùng trình duyệt
    if (simPlanSyncChannel) {
      try {
        simPlanSyncChannel.postMessage({ type: 'NEW_COMPLETED_PLAN', plan: historyItem });
      } catch (e) {}
    }

    window.renderCapacityView();
    if (window.showToast) {
      window.showToast('info', `💾 Đã lưu kế hoạch (${dateStr} ${timeStr}), đang đồng bộ lên máy chủ / Cloud cho các User khác...`);
    }

    const isGitHubPages = typeof window !== 'undefined' && window.location && /\.github\.io$/i.test(window.location.hostname || '');
    resolveCloudSyncConfigAsync().then(async (cloudUrl) => {
      let localSynced = false;
      let cloudSynced = false;

      if (!isGitHubPages) {
        try {
          const res = await fetch('/api/completed-plan', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(historyItem)
          });
          if (res && res.ok) {
            const resp = await res.json();
            if (resp && resp.success) localSynced = true;
          }
        } catch (err) {
          console.warn('⚠️ Lỗi gửi đồng bộ lên server nội bộ:', err);
        }
      }

      if (cloudUrl) {
        try {
          // Dùng text/plain để Google Apps Script nhận trực tiếp qua CORS mà không bị block preflight
          const cRes = await fetch(cloudUrl, {
            method: 'POST',
            headers: { 'Content-Type': 'text/plain;charset=utf-8' },
            body: JSON.stringify(historyItem)
          });
          if (cRes && cRes.ok) {
            const cResp = await cRes.json().catch(() => ({ success: true }));
            if (!cResp || cResp.success !== false) cloudSynced = true;
          }
        } catch (cerr) {
          console.warn('⚠️ Lỗi gửi đồng bộ lên Cloud Apps Script:', cerr);
        }
      }

      // Đồng bộ trực tiếp lên GitHub Cloud (GitHub Pages / Smartphone) để mọi User tự động nhận bản mới nhất
      let githubSynced = false;
      if (!localSynced && typeof window.githubUpdateJsonAnyWithRetry === 'function') {
        try {
          const [ghLatest, ghHist] = await Promise.all([
            window.githubUpdateJsonAnyWithRetry(
              'assembly_completed_plan_latest.json',
              `Completed Production Plan by ${plannerName} (${dateStr} ${timeStr})`,
              () => historyItem,
              {}
            ),
            window.githubUpdateJsonAnyWithRetry(
              'assembly_plan_history.json',
              `Production Plan History update (${dateStr} ${timeStr})`,
              (remoteHist) => {
                const list = Array.isArray(remoteHist) ? remoteHist.slice() : [];
                const filtered = list.filter(h => h && h.id !== historyItem.id);
                filtered.unshift(historyItem);
                return filtered.slice(0, 50);
              },
              []
            )
          ]);
          if (ghLatest && ghLatest.ok && ghHist && ghHist.ok) githubSynced = true;
        } catch (ghErr) {
          console.warn('⚠️ Lỗi đồng bộ Kế hoạch SX lên GitHub Cloud:', ghErr);
        }
      }

      window.AppStore._lastCompletedPlanObj = historyItem;

      if (localSynced || cloudSynced || githubSynced) {
        const targets = [];
        if (localSynced) targets.push('Web Server & GitHub');
        if (githubSynced) targets.push('GitHub Cloud');
        if (cloudSynced) targets.push('Google Cloud Sync');
        if (window.showToast) {
          window.showToast('success', `🎉 ĐÃ HOÀN THÀNH & ĐỒNG BỘ (${targets.join(' + ')})! Các User khác sẽ tự động thấy bản mới nhất (${dateStr} ${timeStr} - ${plannerName}).`);
        }
      } else {
        if (window.showToast) {
          window.showToast('warning', `⚠️ Đã lưu cục bộ trên máy này, NHƯNG chưa kết nối được Web Server nội bộ (/api/completed-plan) hoặc Cloud Sync nên User khác chưa tự thấy được!`);
        }
        if (isGitHubPages && typeof window.handleOpenCloudSyncModal === 'function') {
          window.handleOpenCloudSyncModal(true);
        }
      }
    });
  };

  window.handleExportPlanJsonFile = function() {
    if (!window.AppStore) return;
    let plan = window.AppStore._lastCompletedPlanObj || null;
    if (!plan) {
      try {
        const hist = JSON.parse(localStorage.getItem('AJAX_SIM_PLAN_HISTORY') || '[]');
        if (Array.isArray(hist) && hist.length > 0) plan = hist[0];
      } catch (e) {}
    }
    if (!plan) {
      if (window.showToast) window.showToast('warning', 'Hãy bấm "✅ Hoàn Thành" trước khi xuất file chia sẻ (.json)!');
      return;
    }
    const blob = new Blob([JSON.stringify(plan, null, 2)], { type: 'application/json;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    const safePlanner = String(plan.planner || 'Planner').replace(/[^a-zA-Z0-9_-]/g, '_');
    a.download = `AJAX_Completed_Plan_${safePlanner}_${plan.id || Date.now()}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    if (window.showToast) {
      window.showToast('success', '📤 Đã tải xuống file Kế hoạch (.json). Gửi file này cho User khác hoặc máy chủ nạp trực tiếp!');
    }
  };

  window.handleImportPlanJsonFile = function(inputEl) {
    if (window.UserAuth && !window.UserAuth.canEdit()) {
      if (window.showToast) window.showToast('warning', '⚠️ Bạn đang ở chế độ Chỉ Xem (Viewer). Không có quyền nạp file kế hoạch!');
      return;
    }
    const file = inputEl && inputEl.files && inputEl.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = function(ev) {
      try {
        const parsed = JSON.parse(String(ev.target.result || '{}'));
        const plan = parsed.plan || parsed.latestPlan || parsed;
        if (!plan || !plan.id || !plan.snapshot) {
          throw new Error('File không đúng định dạng kế hoạch AJAX ProPlan (.json)');
        }
        window.AppStore._pendingRemotePlan = plan;
        window.handleApplyLatestCompletedPlan(false, false);

        const isGh = typeof window !== 'undefined' && window.location && /\.github\.io$/i.test(window.location.hostname || '');
        if (!isGh) {
          fetch('/api/completed-plan', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(plan)
          }).catch(() => {});
        }
        const modal = document.getElementById('planCloudSyncModal');
        if (modal) modal.style.display = 'none';
      } catch (err) {
        if (window.showToast) window.showToast('danger', 'Lỗi đọc file Plan: ' + err.message);
      }
      inputEl.value = '';
    };
    reader.readAsText(file, 'utf-8');
  };

  window.handleSaveCloudPlanSyncUrl = async function() {
    if (window.UserAuth && !window.UserAuth.canEdit()) {
      if (window.showToast) window.showToast('warning', '⚠️ Bạn đang ở chế độ Chỉ Xem (Viewer). Không có quyền cấu hình Cloud URL!');
      return;
    }
    const inp = document.getElementById('cloudPlanSyncUrlInput');
    if (!inp) return;
    const val = (inp.value || '').trim();
    if (val && !val.startsWith('https://') && !val.startsWith('http://')) {
      if (window.showToast) window.showToast('warning', 'Link Cloud phải bắt đầu bằng https:// hoặc http://');
      return;
    }
    try {
      if (val) localStorage.setItem(CLOUD_URL_STORAGE_KEY, val);
      else localStorage.removeItem(CLOUD_URL_STORAGE_KEY);
    } catch (e) {}
    if (window.AppStore) {
      window.AppStore.cloudPlanSyncUrl = val;
      window.AppStore._cloudCfgFetchedAt = 0;
    }

    const isGh = typeof window !== 'undefined' && window.location && /\.github\.io$/i.test(window.location.hostname || '');
    if (!isGh) {
      try {
        const res = await fetch('/api/cloud-sync-config', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ cloudPlanSyncUrl: val })
        });
        if (res && res.ok) {
          if (window.showToast) window.showToast('success', '✅ Đã lưu cấu hình Cloud Sync lên Server & tự đẩy lên GitHub cho tất cả User!');
          if (window.handleCheckAndSyncCompletedPlan) window.handleCheckAndSyncCompletedPlan(true);
          return;
        }
      } catch (e) {}
    }
    if (window.showToast) window.showToast('success', '✅ Đã lưu Link Cloud Sync trên trình duyệt này!');
    if (window.handleCheckAndSyncCompletedPlan) window.handleCheckAndSyncCompletedPlan(true);
  };

  window.handleCopyLanUrl = function(lanUrl) {
    if (!lanUrl || !navigator.clipboard) return;
    navigator.clipboard.writeText(lanUrl).then(() => {
      if (window.showToast) window.showToast('success', `📋 Đã sao chép link Web LAN: ${lanUrl}`);
    }).catch(() => {});
  };

  window.handleOpenCloudSyncModal = async function(isNotSyncedWarning = false) {
    if (typeof document === 'undefined' || !document.body || typeof document.createElement !== 'function') return;
    const currentCloudUrl = await resolveCloudSyncConfigAsync();
    const isGh = typeof window !== 'undefined' && window.location && /\.github\.io$/i.test(window.location.hostname || '');
    const lanUrl = (window.AppStore && window.AppStore._detectedLanUrl) || (!isGh ? window.location.origin : 'http://10.84.165.2:8088');

    let modal = document.getElementById('planCloudSyncModal');
    if (!modal) {
      modal = document.createElement('div');
      modal.id = 'planCloudSyncModal';
      modal.style.cssText = 'position:fixed;inset:0;background:rgba(2,6,23,0.78);backdrop-filter:blur(4px);z-index:10050;display:none;align-items:center;justify-content:center;padding:1rem;';
      document.body.appendChild(modal);
    }

    modal.innerHTML = `
      <div style="background:#0f172a;border:1px solid rgba(56,189,248,0.35);border-radius:14px;max-width:660px;width:100%;padding:1.25rem;box-shadow:0 20px 50px rgba(0,0,0,0.65);color:#e2e8f0;">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:0.85rem;">
          <h3 style="margin:0;font-size:1rem;font-weight:900;color:#38bdf8;">☁️ ĐỒNG BỘ KẾ HOẠCH ĐA NGƯỜI DÙNG (WEB LOCAL • LAN • GITHUB PAGES)</h3>
          <button type="button" onclick="document.getElementById('planCloudSyncModal').style.display='none'" style="background:none;border:none;color:#94a3b8;font-size:1.2rem;cursor:pointer;">✕</button>
        </div>
        ${isNotSyncedWarning ? `
          <div style="padding:0.65rem 0.85rem;margin-bottom:0.85rem;border-radius:8px;background:rgba(239,68,68,0.14);border:1px solid rgba(248,113,113,0.55);color:#fecaca;font-size:0.8rem;line-height:1.45;">
            <strong>⚠️ Lưu ý:</strong> Bạn đang bấm Hoàn Thành trên <strong>GitHub Pages (web tĩnh)</strong> và chưa kết nối <strong>Cloud Sync URL</strong> nên kế hoạch hiện chỉ lưu trên máy bạn. Chọn 1 trong 3 cách dưới đây để gửi/đồng bộ cho cả nhóm:
          </div>
        ` : ''}
        <div style="display:flex;flex-direction:column;gap:0.75rem;font-size:0.8rem;">
          <div style="padding:0.7rem 0.85rem;border-radius:8px;background:rgba(16,185,129,0.08);border:1px solid rgba(52,211,153,0.3);">
            <div style="font-weight:800;color:#34d399;margin-bottom:0.25rem;">1️⃣ Cách nhanh nhất trong công ty (Cùng Wi-Fi / Mạng LAN):</div>
            <div style="color:#cbd5e1;margin-bottom:0.4rem;">Các User khác truy cập đúng địa chỉ LAN của máy chủ thay vì GitHub Pages để đồng bộ tức thì 2 chiều:</div>
            <div style="display:flex;align-items:center;gap:0.5rem;flex-wrap:wrap;">
              <code style="background:#020617;color:#38bdf8;padding:0.3rem 0.6rem;border-radius:6px;font-weight:800;">${lanUrl}</code>
              <button type="button" class="btn btn-secondary" onclick="handleCopyLanUrl('${lanUrl}')" style="padding:0.25rem 0.6rem;font-size:0.75rem;">📋 Copy Link LAN</button>
            </div>
          </div>

          <div style="padding:0.7rem 0.85rem;border-radius:8px;background:rgba(56,189,248,0.08);border:1px solid rgba(56,189,248,0.3);">
            <div style="font-weight:800;color:#38bdf8;margin-bottom:0.25rem;">2️⃣ Đồng bộ qua Internet / GitHub Pages (Google Apps Script gắn Sheet nguồn):</div>
            <div style="color:#cbd5e1;margin-bottom:0.4rem;">Gắn script trong file <code>google_apps_script_plan_sync.gs</code> vào Google Sheet nguồn (Deploy Web App → Anyone) rồi dán URL vào đây 1 lần:</div>
            <div style="display:flex;gap:0.45rem;flex-wrap:wrap;">
              <input id="cloudPlanSyncUrlInput" type="text" value="${String(currentCloudUrl || '').replace(/"/g, '&quot;')}" placeholder="https://script.google.com/macros/s/.../exec" style="flex:1;min-width:240px;padding:0.35rem 0.6rem;border-radius:6px;border:1px solid rgba(56,189,248,0.45);background:#020617;color:#f8fafc;font-size:0.78rem;">
              <button type="button" class="btn btn-primary" onclick="handleSaveCloudPlanSyncUrl()" style="padding:0.35rem 0.75rem;font-size:0.78rem;font-weight:800;">💾 Lưu Cloud URL</button>
            </div>
          </div>

          <div style="padding:0.7rem 0.85rem;border-radius:8px;background:rgba(251,191,36,0.08);border:1px solid rgba(251,191,36,0.3);display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:0.5rem;">
            <div>
              <div style="font-weight:800;color:#fbbf24;">3️⃣ Gửi / Nạp nhanh qua File Kế Hoạch (.json):</div>
              <div style="color:#cbd5e1;font-size:0.75rem;">Xuất file từ máy người lập và nạp trực tiếp trên máy chủ để cả hệ thống đồng bộ theo.</div>
            </div>
            <div style="display:flex;gap:0.45rem;align-items:center;">
              <button type="button" class="btn btn-secondary" onclick="handleExportPlanJsonFile()" style="padding:0.3rem 0.65rem;font-size:0.75rem;font-weight:700;color:#fbbf24;border-color:rgba(251,191,36,0.45);">📤 Xuất File Plan</button>
              <label style="padding:0.3rem 0.65rem;font-size:0.75rem;font-weight:700;color:#34d399;border:1px solid rgba(52,211,153,0.45);border-radius:6px;background:rgba(52,211,153,0.12);cursor:pointer;">
                📥 Nạp File Plan
                <input type="file" accept=".json,application/json" onchange="handleImportPlanJsonFile(this)" style="display:none;">
              </label>
            </div>
          </div>
        </div>
      </div>
    `;
    modal.style.display = 'flex';
  };

  window.handleOpenSimPlanHistoryModal = function() {
    const modal = document.getElementById('simPlanHistoryModal');
    if (!modal) return;
    window.AppStore.simHistorySearchQuery = '';
    const searchInput = document.getElementById('simHistorySearchInput');
    if (searchInput) searchInput.value = '';
    window.renderSimPlanHistoryContent();
    const clearBtn = document.querySelector('button[onclick="handleClearAllSimPlanHistory()"]');
    if (clearBtn) {
      clearBtn.style.display = (window.UserAuth && !window.UserAuth.canEdit()) ? 'none' : 'inline-flex';
    }
    modal.style.display = 'flex';

    // Đồng bộ thêm các bản ghi lịch sử mới nhất từ server & GitHub Cloud
    fetchCompletedPlanBundle(true)
      .then(data => {
        if (data && data.success && (Array.isArray(data.history) || data.latestPlan)) {
          mergeServerHistoryIntoLocal(data.history, data.latestPlan);
          window.renderSimPlanHistoryContent();
        }
      })
      .catch(e => console.warn('Could not sync history from server:', e));
  };

  window.handleCloseSimPlanHistoryModal = function() {
    const modal = document.getElementById('simPlanHistoryModal');
    if (modal) modal.style.display = 'none';
  };

  window.handleSearchSimPlanHistory = function(query) {
    window.AppStore.simHistorySearchQuery = (query || '').toLowerCase().trim();
    window.renderSimPlanHistoryContent();
  };

  window.handleClearAllSimPlanHistory = function() {
    if (window.UserAuth && !window.UserAuth.canEdit()) {
      if (window.showToast) window.showToast('warning', '⚠️ Bạn đang ở chế độ Chỉ Xem (Viewer). Không có quyền xóa lịch sử kế hoạch!');
      return;
    }
    if (!window.confirm('⚠️ Bạn có chắc chắn muốn XÓA TOÀN BỘ LỊCH SỬ KẾ HOẠCH? Hành động này không thể hoàn tác!')) return;
    try {
      localStorage.removeItem('AJAX_SIM_PLAN_HISTORY');
    } catch (e) {}
    if (window.AppStore) window.AppStore._simPlanHistoryCache = [];
    window.renderSimPlanHistoryContent();
    window.renderCapacityView();
    if (window.showToast) {
      window.showToast('info', 'Đã xóa toàn bộ lịch sử kế hoạch.');
    }
  };

  window.handleRestoreSimPlanHistory = function(historyId) {
    if (window.UserAuth && !window.UserAuth.canEdit()) {
      if (window.showToast) window.showToast('warning', '⚠️ Bạn đang ở chế độ Chỉ Xem (Viewer). Không có quyền khôi phục kế hoạch!');
      return;
    }
    const history = getSimPlanHistoryList();

    const item = history.find(h => h.id === historyId);
    if (!item || !item.snapshot) {
      window.alert('Không tìm thấy dữ liệu bản ghi lịch sử này!');
      return;
    }

    const confirmMsg = `Bạn có chắc muốn KHÔI PHỤC kế hoạch của [${item.planner}] ngày [${item.dateStr} ${item.timeStr}]?\nToàn bộ phân bổ chuyền, sản lượng, ghi chú và thông số hiện tại sẽ được cập nhật theo bản ghi này.`;
    if (!window.confirm(confirmMsg)) return;

    const s = item.snapshot;
    if (s.plannerName) {
      window.AppStore.simPlannerName = s.plannerName;
      try { localStorage.setItem('AJAX_SIM_PLANNER_NAME', s.plannerName); } catch (e) {}
    }
    if (s.stageFilter) window.AppStore.simStageFilter = s.stageFilter;
    if (s.simFromDate) {
      window.AppStore.simFromDate = s.simFromDate;
      window.AppStore.fromDate = s.simFromDate;
    }
    if (s.simToDate) {
      window.AppStore.simToDate = s.simToDate;
      window.AppStore.toDate = s.simToDate;
    }
    if (s.simScope) window.AppStore.simScope = s.simScope;
    if (s.simScope === 'SINGLE' && s.simTargetDate) {
      window.AppStore.simTargetDate = s.simTargetDate;
    } else if (s.simToDate) {
      window.AppStore.simTargetDate = s.simToDate;
    } else if (s.simTargetDate) {
      window.AppStore.simTargetDate = s.simTargetDate;
    }
    if (s.simPlanStatusFilter) window.AppStore.simPlanStatusFilter = s.simPlanStatusFilter;
    if (s.simGroupFilter) window.AppStore.simGroupFilter = s.simGroupFilter;
    if (s.simSearchVal !== undefined) window.AppStore.simSearchVal = s.simSearchVal;
    if (s.simWorkingLinesDay) window.AppStore.simWorkingLinesDay = [...s.simWorkingLinesDay];
    if (s.simWorkingLinesNight) window.AppStore.simWorkingLinesNight = [...s.simWorkingLinesNight];
    window.AppStore._simLinesManualConfigured = true;
    window.AppStore._simLinesFromSyncedPlan = true;
    window.AppStore._simLinesManualDateKey = (window.AppStore.toISODate ? window.AppStore.toISODate(window.AppStore.simToDate || window.AppStore.simTargetDate) : (window.AppStore.simToDate || window.AppStore.simTargetDate)) || '';
    window.AppStore.simManualLinesDay = { ...(s.simManualLinesDay || {}) };
    window.AppStore.simManualLinesNight = { ...(s.simManualLinesNight || {}) };
    window.AppStore.simLineOverridesDay = { ...(s.simLineOverridesDay || {}) };
    window.AppStore.simLineOverridesNight = { ...(s.simLineOverridesNight || {}) };
    window.AppStore.simLineOverrides = { ...(s.simLineOverrides || {}) };
    window.AppStore.simManualSeqsDay = { ...(s.simManualSeqsDay || {}) };
    window.AppStore.simManualSeqsNight = { ...(s.simManualSeqsNight || {}) };
    window.AppStore.simManualPfDay = { ...(s.simManualPfDay || {}) };
    window.AppStore.simManualPfNight = { ...(s.simManualPfNight || {}) };
    window.AppStore.simManualPlanDay = { ...(s.simManualPlanDay || {}) };
    window.AppStore.simManualPlanNight = { ...(s.simManualPlanNight || {}) };
    window.AppStore.simManualFactDay = { ...(s.simManualFactDay || {}) };
    window.AppStore.simManualFactNight = { ...(s.simManualFactNight || {}) };
    window.AppStore.simSubLines = { ...(s.simSubLines || {}) };
    if (s.simManualShifts) window.AppStore.simManualShifts = { ...(s.simManualShifts || {}) };
    if (s.simManualNotes) window.AppStore.simManualNotes = { ...(s.simManualNotes || {}) };
    if (s.hardtestState) {
      applyHardtestDraftFields(s.hardtestState, true);
    }
    if (s.selectedCapacityStage === 'TOTAL_HARDTEST' || item.stage === 'TOTAL_HARDTEST') {
      window.AppStore.selectedCapacityStage = 'TOTAL_HARDTEST';
    } else if (s.selectedCapacityStage === 'ASSEMBLY' || item.stage === 'ASSEMBLY') {
      window.AppStore.selectedCapacityStage = 'ASSEMBLY';
    }

    window.AppStore._appliedPlanIdInitialized = true;
    window.AppStore._currentAppliedPlanId = item.id;
    window.AppStore._currentAppliedPlanMetaId = item.id;
    window.AppStore._currentAppliedPlanCreatedAt = item.createdAt || new Date().toISOString();
    window.AppStore._lastSyncedPlanMeta = {
      id: item.id,
      planner: item.planner,
      dateStr: item.dateStr,
      timeStr: item.timeStr,
      modelsCount: item.modelsCount,
      grandPlan: item.grandPlan,
      grandPlanDay: item.grandPlanDay,
      grandPlanNight: item.grandPlanNight
    };
    try { localStorage.setItem('AJAX_CURRENT_APPLIED_PLAN_ID', item.id); } catch (e) {}

    // Update draft to restored version
    window.handleSaveSimPlanDraft(true);
    window.handleCloseSimPlanHistoryModal();
    window.renderCapacityView();
    if (window.showToast) {
      window.showToast('success', `↺ Đã khôi phục thành công kế hoạch ngày ${item.dateStr} của ${item.planner}!`);
    }
  };

  window.handleDeleteSimPlanHistory = function(historyId) {
    if (window.UserAuth && !window.UserAuth.canEdit()) {
      if (window.showToast) window.showToast('warning', '⚠️ Bạn đang ở chế độ Chỉ Xem (Viewer). Không có quyền xóa lịch sử kế hoạch!');
      return;
    }
    if (!window.confirm('Xóa bản ghi kế hoạch này khỏi Lịch Sử?')) return;
    let history = getSimPlanHistoryList().filter(h => h.id !== historyId);
    persistSimPlanHistorySafe(history);

    window.renderSimPlanHistoryContent();
    // Update badge in main simulator
    const badge = document.getElementById('simHistoryBadge');
    if (badge) badge.innerText = history.length;
    if (window.showToast) {
      window.showToast('info', 'Đã xóa bản ghi lịch sử.');
    }
  };

  window.renderSimPlanHistoryContent = function() {
    const container = document.getElementById('simHistoryModalBody');
    const badge = document.getElementById('simHistoryModalBadge');
    const summaryInfo = document.getElementById('simHistoryModalSummaryInfo');
    if (!container) return;

    const history = getSimPlanHistoryList();

    const q = (window.AppStore.simHistorySearchQuery || '').toLowerCase();
    const filtered = q
      ? history.filter(h =>
          (h.planner || '').toLowerCase().includes(q) ||
          (h.dateStr || '').toLowerCase().includes(q) ||
          (h.timeStr || '').toLowerCase().includes(q) ||
          (h.stage || '').toLowerCase().includes(q)
        )
      : history;

    if (badge) badge.innerText = `${filtered.length} Bản ghi`;
    if (summaryInfo) {
      summaryInfo.innerText = `Tổng cộng ${history.length} bản kế hoạch đã được lưu lại trong lịch sử.`;
    }

    if (filtered.length === 0) {
      container.innerHTML = `
        <div style="text-align: center; padding: 3rem 1rem; color: #94a3b8;">
          <div style="font-size: 2.5rem; margin-bottom: 0.5rem; opacity: 0.7;">📜</div>
          <div style="font-size: 0.95rem; font-weight: 700; color: #e2e8f0; margin-bottom: 0.25rem;">
            ${q ? 'Không tìm thấy bản ghi phù hợp với từ khóa' : 'Chưa có kế hoạch nào được hoàn thành trong Lịch Sử'}
          </div>
          <div style="font-size: 0.8rem; color: #64748b; max-width: 480px; margin: 0 auto;">
            Khi bạn ấn nút <strong style="color: #10b981;">✅ Hoàn Thành</strong> cạnh Người lập Plan, hệ thống sẽ tự động lưu một bản ghi lịch sử đầy đủ để bạn tra cứu và khôi phục lại bất cứ lúc nào.
          </div>
        </div>
      `;
      return;
    }

    const rowsHtml = filtered.map((h, idx) => {
      const dayLinesStr = (h.workingLinesDay && h.workingLinesDay.length > 0) ? h.workingLinesDay.join(', ') : 'Chưa chọn';
      const nightLinesStr = (h.workingLinesNight && h.workingLinesNight.length > 0) ? h.workingLinesNight.join(', ') : 'Chưa chọn';
      let shiftBadge = h.shiftStr || '';
      if (!shiftBadge && h.timeStr) {
        const hh = parseInt(String(h.timeStr).split(':')[0], 10);
        if (!isNaN(hh)) shiftBadge = (hh >= 8 && hh < 20) ? '☀️ Ca Ngày' : '🌙 Ca Đêm';
      }

      return `
        <tr>
          <td style="text-align: center; font-weight: 800; color: #94a3b8; font-family: monospace;">${idx + 1}</td>
          <td>
            <div style="font-weight: 700; color: #f8fafc; font-size: 0.825rem;">📅 ${h.dateStr}</div>
            <div style="font-size: 0.725rem; color: #94a3b8; font-family: monospace;">⏰ ${h.timeStr || ''}</div>
            ${shiftBadge ? `<div style="font-size: 0.7rem; font-weight: 800; color: #38bdf8; margin-top: 2px;">${shiftBadge}</div>` : ''}
          </td>
          <td>
            <div style="font-weight: 800; color: #38bdf8; display: inline-flex; align-items: center; gap: 0.25rem;">
              <span>👤</span> <span>${h.planner || 'Chưa đặt tên'}</span>
            </div>
            ${(h.plannerUsername || h.plannerRole) ? `<div style="font-size: 0.7rem; color: #94a3b8; margin-top: 2px;">${h.plannerUsername ? `@${h.plannerUsername}` : ''}${h.plannerUsername && h.plannerRole ? ' • ' : ''}${h.plannerRole || ''}</div>` : ''}
          </td>
          <td style="text-align: center;">
            <span class="badge" style="background: rgba(168, 85, 247, 0.2); color: #c084fc; border: 1px solid rgba(168, 85, 247, 0.4); font-size: 0.725rem; font-weight: 700;">
              ${h.stage || 'ASSEMBLY'}
            </span>
          </td>
          <td style="text-align: center; font-weight: 800; color: #fbbf24; font-family: monospace;">
            ${h.modelsCount} Model
          </td>
          <td style="text-align: right; font-family: monospace; font-weight: 700;">
            <div style="color: #60a5fa;">KH: ${(h.grandPlan || 0).toLocaleString('vi-VN')}</div>
            <div style="color: #34d399; font-size: 0.725rem;">TT: ${(h.grandFact || 0).toLocaleString('vi-VN')}</div>
          </td>
          <td style="text-align: right; font-family: monospace; font-size: 0.75rem;">
            <div style="color: #f59e0b;">☀️ Ngày: <strong>${(h.grandPlanDay || 0).toLocaleString('vi-VN')}</strong></div>
            <div style="color: #c084fc;">🌙 Đêm: <strong>${(h.grandPlanNight || 0).toLocaleString('vi-VN')}</strong></div>
          </td>
          <td style="font-size: 0.725rem; color: #cbd5e1;">
            <div>☀️ Day: <span style="color: #f59e0b; font-weight: 700;">${dayLinesStr}</span></div>
            <div>🌙 Night: <span style="color: #c084fc; font-weight: 700;">${nightLinesStr}</span></div>
          </td>
          <td style="text-align: center; white-space: nowrap;">
            ${(window.UserAuth && !window.UserAuth.canEdit()) ? `
              <span style="color: #64748b; font-size: 0.75rem; font-style: italic;">Chỉ xem</span>
            ` : `
              <button type="button" class="btn btn-primary" onclick="handleRestoreSimPlanHistory('${h.id}')" style="padding: 0.2rem 0.55rem; font-size: 0.725rem; font-weight: 700; display: inline-flex; align-items: center; gap: 0.25rem; margin-right: 0.35rem;" title="Khôi phục lại toàn bộ dữ liệu của kế hoạch này vào bảng">
                <span>↺ Nạp lại Plan</span>
              </button>
              <button type="button" class="btn btn-secondary" onclick="handleDeleteSimPlanHistory('${h.id}')" style="padding: 0.2rem 0.45rem; font-size: 0.725rem; color: #ef4444; border-color: rgba(239, 68, 68, 0.35);" title="Xóa bản ghi này">
                <span>🗑️</span>
              </button>
            `}
          </td>
        </tr>
      `;
    }).join('');

    container.innerHTML = `
      <table class="sim-history-table">
        <thead>
          <tr>
            <th style="width: 45px; text-align: center;">STT</th>
            <th style="min-width: 125px;">NGÀY / GIỜ LẬP</th>
            <th style="min-width: 140px;">NGƯỜI LẬP PLAN</th>
            <th style="width: 95px; text-align: center;">CÔNG ĐOẠN</th>
            <th style="width: 85px; text-align: center;">SỐ MODEL</th>
            <th style="text-align: right; min-width: 105px;">TỔNG KH / TT</th>
            <th style="text-align: right; min-width: 120px;">XẾP CA NGÀY / ĐÊM</th>
            <th style="min-width: 150px;">CHUYỀN HOẠT ĐỘNG</th>
            <th style="width: 140px; text-align: center;">THAO TÁC</th>
          </tr>
        </thead>
        <tbody>
          ${rowsHtml}
        </tbody>
      </table>
    `;
  };

  // Start plan sync watcher
  if (window.initPlanSyncWatcher) {
    window.initPlanSyncWatcher();
  }

})();

