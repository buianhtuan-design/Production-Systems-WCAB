/* ====================================================================
   AJAX PROPLAN MES - CLOUD GOOGLE SHEETS LIVE SYNC
   Fetches and parses live data from Google Sheets endpoints
   ==================================================================== */

const DEFAULT_CONFIG = {
  sheetId: '1wtuLHVwH4U4OfJ3bKQjTgC13g8EZfZePOyLnqnWzfl4',
  asGid: '826027730',   // As Form (Assembly Planning)
  htGid: '136756709',   // HT Form (Hoan Thien & Packaging)
  fttGid: '954480354',  // FTT & Quality Testing
  dataMassGid: '1404131818', // Data_Mass WCB Master Production Schedule
  dataMassWcaGid: '251923726', // Data_Mass WCA Master Production Schedule
  manpowerGid: '1491986705', // Man-SFPD Live Manpower
  autoSyncMinutes: 2,   // 2 mins continuous auto-sync
  autoSyncEnabled: true,
  configVersion: 3
};

window.SyncService = {
  config: null,
  syncTimer: null,
  statusTimer: null,
  lastSyncTime: null,
  isSyncing: false,

  init() {
    this.loadConfig();
    const lastSync = localStorage.getItem('AJAX_PROPLAN_LAST_SYNC');
    if (lastSync) {
      try {
        this.lastSyncTime = new Date(lastSync);
        this.updateStatusUI('online', `Đã đồng bộ ${this.formatTime(this.lastSyncTime)}`);
      } catch (e) {
        this.updateStatusUI('online', 'Dữ liệu sẵn sàng');
      }
    } else {
      this.updateStatusUI('online', 'Dữ liệu sẵn sàng');
    }

    if (this.config.autoSyncEnabled && this.config.autoSyncMinutes > 0) {
      this.startAutoSync();
    }
    this.startStatusWatcher();
    this.startInventory1CStampWatcher();
  },

  loadConfig() {
    const saved = localStorage.getItem('AJAX_PROPLAN_CONFIG');
    if (saved) {
      try {
        const parsed = JSON.parse(saved);
        const merged = { ...DEFAULT_CONFIG, ...parsed };
        // Nâng cấp từ cấu hình cũ sang phiên bản mới (đồng bộ 2 phút & giữ GID Data_Mass WCA)
        if (!parsed.configVersion || parsed.configVersion < DEFAULT_CONFIG.configVersion) {
          merged.autoSyncMinutes = DEFAULT_CONFIG.autoSyncMinutes;
          merged.autoSyncEnabled = true;
          merged.dataMassWcaGid = parsed.dataMassWcaGid || DEFAULT_CONFIG.dataMassWcaGid;
          merged.configVersion = DEFAULT_CONFIG.configVersion;
          try {
            localStorage.setItem('AJAX_PROPLAN_CONFIG', JSON.stringify(merged));
          } catch (e) {}
        }
        this.config = merged;
        return;
      } catch(e) {}
    }
    this.config = { ...DEFAULT_CONFIG };
  },

  saveConfig(newConfig) {
    this.config = { ...this.config, ...newConfig, configVersion: DEFAULT_CONFIG.configVersion };
    localStorage.setItem('AJAX_PROPLAN_CONFIG', JSON.stringify(this.config));
    this.restartAutoSync();
    const hint = document.getElementById('cloudAutoSyncHint');
    if (hint) {
      hint.textContent = `Tự động cập nhật: mỗi ${Math.max(1, this.config.autoSyncMinutes || 2)} phút`;
    }
  },

  restartAutoSync() {
    if (this.syncTimer) clearInterval(this.syncTimer);
    if (this.config.autoSyncEnabled && this.config.autoSyncMinutes > 0) {
      this.startAutoSync();
    }
  },

  startAutoSync() {
    if (this.syncTimer) clearInterval(this.syncTimer);
    const ms = Math.max(1, this.config.autoSyncMinutes) * 60 * 1000;
    this.syncTimer = setInterval(() => {
      console.log('Running background auto-sync with Google Sheets...');
      this.fetchLiveData(true);
    }, ms);
  },

  // Parse CSV text accurately
  parseCSV(text) {
    const lines = [];
    let row = [];
    let inQuotes = false;
    let token = '';

    for (let i = 0; i < text.length; i++) {
      const char = text[i];
      const nextChar = text[i + 1];

      if (char === '"') {
        if (inQuotes && nextChar === '"') {
          token += '"';
          i++; // skip escaped quote
        } else {
          inQuotes = !inQuotes;
        }
      } else if (char === ',' && !inQuotes) {
        row.push(token.trim());
        token = '';
      } else if ((char === '\r' || char === '\n') && !inQuotes) {
        if (char === '\r' && nextChar === '\n') i++;
        row.push(token.trim());
        if (row.some(cell => cell.length > 0)) {
          lines.push(row);
        }
        row = [];
        token = '';
      } else {
        token += char;
      }
    }
    if (token.length > 0 || row.length > 0) {
      row.push(token.trim());
      lines.push(row);
    }
    return lines;
  },

  async fetchSheetCSV(gid) {
    const id = this.config.sheetId;
    const bust = Date.now();
    const directUrl = `https://docs.google.com/spreadsheets/d/${id}/export?format=csv&gid=${gid}&_t=${bust}`;
    const gvizUrl = `https://docs.google.com/spreadsheets/d/${id}/gviz/tq?tqx=out:csv&gid=${gid}&t=${bust}`;
    const proxyUrl = `https://api.allorigins.win/raw?url=${encodeURIComponent(directUrl)}`;
    const wcaGid = this.config.dataMassWcaGid || DEFAULT_CONFIG.dataMassWcaGid;
    const isDataMass = String(gid) === String(this.config.dataMassGid) || String(gid) === String(wcaGid);

    const tryFetchCsv = async (url, fetchOpts, rejectShortGviz) => {
      try {
        const res = await fetch(url, fetchOpts);
        if (!res.ok) return null;
        const text = await res.text();
        if (!text || text.trimStart().startsWith('<')) return null;
        // Google gviz silently truncates large Data_Mass sheets (~367 rows) while returning HTTP 200
        if (rejectShortGviz && isDataMass && (text.match(/\n/g) || []).length < 1000) {
          console.warn(`⚠️ Bỏ qua gviz CSV bị cắt xén cho Data_Mass GID ${gid}`);
          return null;
        }
        return text;
      } catch(e) {
        return null;
      }
    };

    const directText = await tryFetchCsv(directUrl, { cache: 'no-store' }, false);
    if (directText) return directText;

    const proxyText = await tryFetchCsv(proxyUrl, { cache: 'no-store' }, false);
    if (proxyText) return proxyText;

    const gvizText = await tryFetchCsv(gvizUrl, { cache: 'no-store' }, true);
    if (gvizText) return gvizText;

    throw new Error(`Không thể kết nối tải sheet GID: ${gid}`);
  },

  reloadScriptFile(basePath, ver = null) {
    return new Promise((resolve) => {
      const ts = ver ? `${ver}_${Date.now()}` : Date.now();
      const oldScript = document.querySelector(`script[src*="${basePath}"]`);
      const newScript = document.createElement('script');
      newScript.src = `${basePath}?t=${ts}`;
      newScript.onload = () => resolve(true);
      newScript.onerror = () => resolve(false);
      if (oldScript && oldScript.parentNode) {
        oldScript.parentNode.replaceChild(newScript, oldScript);
      } else {
        document.body.appendChild(newScript);
      }
    });
  },

  async reloadDatamassScript(ver = null) {
    const results = await Promise.all([
      this.reloadScriptFile('js/datamass-data.js', ver),
      this.reloadScriptFile('js/inventory-1c-data.js', ver),
      this.reloadScriptFile('js/bom-data.js', ver),
      this.reloadScriptFile('js/mass-history-data.js', ver),
      this.reloadScriptFile('js/kpi-data.js', ver),
      this.reloadScriptFile('js/clips-alls-data.js', ver),
      this.reloadScriptFile('js/assembly-capacity-data.js', ver),
      this.reloadScriptFile('js/hardtest-capacity-data.js', ver)
    ]);
    if (window.AppStore && window.ASSEMBLY_CAPACITY_DATA && Array.isArray(window.ASSEMBLY_CAPACITY_DATA.items) && window.ASSEMBLY_CAPACITY_DATA.items.length > 0) {
      window.AppStore.assemblyCapacity = window.ASSEMBLY_CAPACITY_DATA;
    }
    if (window.AppStore && window.HARDTEST_CAPACITY_DATA && Array.isArray(window.HARDTEST_CAPACITY_DATA.items) && window.HARDTEST_CAPACITY_DATA.items.length > 0) {
      window.AppStore.hardtestCapacity = window.HARDTEST_CAPACITY_DATA;
    }
    try {
      const mpRes = await fetch('manpower_data.json?t=' + Date.now(), { cache: 'no-store' });
      if (mpRes && mpRes.ok) {
        const mpJson = await mpRes.json();
        if (mpJson && mpJson.A && Array.isArray(mpJson.A.lines) && mpJson.A.lines.length > 0) {
          window.MANPOWER_MASTER_DATA = mpJson;
        }
      }
    } catch (e) {}
    return results[0];
  },

  getFreshActiveDatamass() {
    const activeVer = (window.AppStore && window.AppStore.appVersion) || 'V00';
    if (activeVer === 'V01' && window.DATAMASS_DATA_V01 && Array.isArray(window.DATAMASS_DATA_V01.items) && window.DATAMASS_DATA_V01.items.length > 0) {
      return window.DATAMASS_DATA_V01;
    }
    if (window.DATAMASS_DATA_V00 && Array.isArray(window.DATAMASS_DATA_V00.items) && window.DATAMASS_DATA_V00.items.length > 0) {
      return window.DATAMASS_DATA_V00;
    }
    return window.DEFAULT_DATAMASS_DATA || null;
  },

  refreshVisibleModulesAfterSync() {
    try {
      const activeEl = document.activeElement;
      const inputType = activeEl && activeEl.tagName === 'INPUT' ? String(activeEl.type || 'text').toLowerCase() : '';
      const isTextInput = activeEl && activeEl.tagName === 'INPUT' && !['date', 'checkbox', 'radio', 'button', 'submit', 'range'].includes(inputType);
      const isUserTypingOrSelecting = activeEl && (
        isTextInput ||
        activeEl.tagName === 'TEXTAREA' ||
        activeEl.isContentEditable
      );
      if (isUserTypingOrSelecting) {
        console.log('User is interacting with form controls, deferring visual module refresh...');
        return;
      }

      const winY = window.scrollY || window.pageYOffset || document.documentElement.scrollTop || 0;
      const winX = window.scrollX || window.pageXOffset || document.documentElement.scrollLeft || 0;

      if (typeof renderAttentionPointsSection === 'function' && window.__LATEST_SCHEDULE__) {
        renderAttentionPointsSection(window.__LATEST_SCHEDULE__);
      }
      if (typeof window.renderCapacityView === 'function') {
        const capTab = document.getElementById('tab-capacity');
        if (capTab && capTab.classList.contains('active')) window.renderCapacityView('capacityContainer');
      }
      if (typeof window.renderWipControlView === 'function') {
        const wipTab = document.getElementById('tab-wip');
        if (wipTab && wipTab.classList.contains('active')) {
          window.renderWipControlView('wipContainer');
        }
      }
      if (typeof window.renderClipsAllPlanView === 'function') {
        const clipsTab = document.getElementById('tab-clips-all-plan');
        if (clipsTab && clipsTab.classList.contains('active')) window.renderClipsAllPlanView('clipsAllPlanContainer');
      }
      if (typeof window.renderKpiResultView === 'function') {
        const kpiTab = document.getElementById('tab-kpi-result');
        if (kpiTab && kpiTab.classList.contains('active')) window.renderKpiResultView('kpiResultContainer');
      }
      if (typeof window.renderProdHistoryView === 'function') {
        const histTab = document.getElementById('tab-prod-history');
        if (histTab && histTab.classList.contains('active')) window.renderProdHistoryView('prodHistoryContainer');
      }
      if (typeof window.renderPlanFactCheckView === 'function') {
        const pfcTab = document.getElementById('tab-plan-fact-check');
        if (pfcTab && pfcTab.classList.contains('active')) window.renderPlanFactCheckView('planFactCheckContainer');
      }
      if (window._MaterialMgmtHelpers && typeof window._MaterialMgmtHelpers.ensureMaterialIndex === 'function') {
        window._MaterialMgmtHelpers.ensureMaterialIndex(true);
      }
      if (typeof window.renderMaterialManagementView === 'function') {
        const matTab = document.getElementById('tab-material-mgmt');
        if (matTab && matTab.classList.contains('active')) {
          window.renderMaterialManagementView('materialManagementContainer');
        }
      }

      if (winY > 0 || winX > 0) {
        window.scrollTo(winX, winY);
        if (typeof requestAnimationFrame === 'function') {
          requestAnimationFrame(() => window.scrollTo(winX, winY));
        }
      }
    } catch (e) {}
  },

  parseInventory1CHeaderCsv(csvText) {
    if (!csvText) return null;
    const rows = this.parseCSV(csvText);
    if (!rows || !rows.length) return null;
    for (let i = 0; i < Math.min(rows.length, 5); i++) {
      const r = rows[i] || [];
      const c0 = String(r[0] || '').trim().toLowerCase();
      if (c0.startsWith('update')) {
        const dateRaw = String(r[1] || '').trim();
        let timeRaw = '';
        for (let j = 0; j < r.length; j++) {
          if (String(r[j] || '').trim().toLowerCase().startsWith('time')) {
            for (let k = j + 1; k < r.length; k++) {
              if (String(r[k] || '').trim()) {
                timeRaw = String(r[k] || '').trim();
                break;
              }
            }
            break;
          }
        }
        if (!timeRaw && r[4]) timeRaw = String(r[4] || '').trim();

        let dateVn = dateRaw;
        if (dateRaw && dateRaw.includes('/')) {
          const parts = dateRaw.split('/').map(p => p.trim());
          if (parts.length === 3 && parts.every(p => /^\d+$/.test(p))) {
            let [p0, p1, p2] = parts.map(Number);
            if (p2 < 100) p2 += 2000;
            const pad2 = n => String(n).padStart(2, '0');
            dateVn = p0 <= 12
              ? `${pad2(p1)}/${pad2(p0)}/${p2}`
              : `${pad2(p0)}/${pad2(p1)}/${p2}`;
          }
        }

        let time24 = timeRaw;
        const m12 = timeRaw.match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(AM|PM)$/i);
        if (m12) {
          let hh = parseInt(m12[1], 10);
          const mm = m12[2];
          const ss = m12[3] || '00';
          const ap = m12[4].toUpperCase();
          if (ap === 'PM' && hh < 12) hh += 12;
          if (ap === 'AM' && hh === 12) hh = 0;
          time24 = `${String(hh).padStart(2, '0')}:${mm}:${ss}`;
        }

        const stamp = [dateRaw, timeRaw].filter(Boolean).join('|');
        let displayText = '';
        if (dateVn && timeRaw) {
          displayText = (time24 && time24 !== timeRaw)
            ? `${dateVn} • ${time24} (${timeRaw})`
            : `${dateVn} • ${timeRaw}`;
        } else {
          displayText = dateVn || timeRaw || '';
        }

        if (!stamp && !displayText) return null;
        return {
          updateDate: dateVn,
          updateDateRaw: dateRaw,
          updateTime: timeRaw,
          updateTime24: time24,
          updateStamp: stamp,
          displayText
        };
      }
    }
    return null;
  },

  updateLiveInventory1CBadgesInDom() {
    try {
      const info = window.getInventory1CUpdateInfo ? window.getInventory1CUpdateInfo() : null;
      if (!info || !info.displayText || typeof document === 'undefined') return;
      const wipBadge = document.getElementById('wipInv1CUpdateText');
      if (wipBadge) wipBadge.textContent = `Update 1C: ${info.displayText}`;
      const matBadge = document.getElementById('matEvalInv1CUpdateText');
      if (matBadge) matBadge.textContent = `Update 1C: ${info.displayText}`;
    } catch (e) {}
  },

  startInventory1CStampWatcher() {
    const checkSheetStamp = async () => {
      try {
        const sid = (this.config && this.config.sheetId) || DEFAULT_CONFIG.sheetId;
        if (!sid || typeof fetch !== 'function') return;
        const url = `https://docs.google.com/spreadsheets/d/${sid}/gviz/tq?tqx=out:csv&sheet=${encodeURIComponent('Inventory 1C')}&range=A1:E1&t=${Date.now()}`;
        const res = await fetch(url, { cache: 'no-store' });
        if (!res || !res.ok) return;
        const txt = await res.text();
        const parsed = this.parseInventory1CHeaderCsv(txt);
        if (!parsed || !parsed.updateStamp) return;

        const curMeta = window.INVENTORY_1C_META || {};
        const prevStamp = curMeta.updateStamp || '';

        if (!prevStamp) {
          window.INVENTORY_1C_META = { ...curMeta, ...parsed };
          this.updateLiveInventory1CBadgesInDom();
          return;
        }

        if (parsed.updateStamp !== prevStamp && this._lastTriggeredInv1CStamp !== parsed.updateStamp) {
          this._lastTriggeredInv1CStamp = parsed.updateStamp;
          const isGitHubPages = typeof window !== 'undefined' && window.location && /\.github\.io$/i.test(window.location.hostname || '');
          console.log(`📦 [Inventory 1C Auto-Upload] Phát hiện thay đổi Ngày/Giờ Update trên Sheet Inventory 1C: ${prevStamp} -> ${parsed.updateStamp}`);
          if (!isGitHubPages && !this.isSyncing) {
            await this.fetchLiveData(true);
            window.INVENTORY_1C_META = { ...(window.INVENTORY_1C_META || {}), ...parsed };
            this.updateLiveInventory1CBadgesInDom();
            this.refreshVisibleModulesAfterSync();
            if (window.showToast) {
              window.showToast('success', `📦 Phát hiện Sheet Inventory 1C cập nhật mới (${parsed.displayText})! Hệ thống đã tự động tải lên dữ liệu Tồn kho 1C mới nhất.`);
            }
          } else {
            window.INVENTORY_1C_META = { ...curMeta, ...parsed };
            this.updateLiveInventory1CBadgesInDom();
          }
        }
      } catch (e) {}
    };

    setTimeout(checkSheetStamp, 1800);
    if (this.inv1CStampTimer) clearInterval(this.inv1CStampTimer);
    this.inv1CStampTimer = setInterval(checkSheetStamp, 30000);
  },

  async fetchSyncStatusMeta() {
    const now = Date.now();
    const isGitHubPages = typeof window !== 'undefined' && window.location && /\.github\.io$/i.test(window.location.hostname || '');
    if (!isGitHubPages) {
      try {
        const res = await fetch('/api/status?t=' + now, { cache: 'no-store' });
        if (res.ok) return await res.json();
      } catch (e) {}
    }
    try {
      const res = await fetch('./sync_status.json?t=' + now, { cache: 'no-store' });
      if (res.ok) return await res.json();
    } catch (e) {}
    return null;
  },

  startStatusWatcher() {
    const checkStatus = async () => {
      try {
        const stat = await this.fetchSyncStatusMeta();
        const currentV = (window.DEFAULT_DATAMASS_DATA && window.DEFAULT_DATAMASS_DATA._v) || 0;
        const isGitHubPages = typeof window !== 'undefined' && window.location && /\.github\.io$/i.test(window.location.hostname || '');

        if (stat && stat.timestamp) {
          const prev = window.LAST_PLAN_CHANGE_INFO || {};
          const curInvStamp = (window.INVENTORY_1C_META && window.INVENTORY_1C_META.updateStamp) || '';
          const incomingInvStamp = stat.inventory_update_stamp || '';
          const invStampChanged = Boolean(incomingInvStamp && incomingInvStamp !== curInvStamp);
          const hadPrevInvStamp = Boolean(curInvStamp);

          if (stat.inventory_update_display && (!window.INVENTORY_1C_META || !window.INVENTORY_1C_META.displayText)) {
            window.INVENTORY_1C_META = {
              ...(window.INVENTORY_1C_META || {}),
              updateDate: stat.inventory_update_date || '',
              updateTime: stat.inventory_update_time || '',
              updateStamp: incomingInvStamp,
              displayText: stat.inventory_update_display
            };
            this.updateLiveInventory1CBadgesInDom();
          }

          const isNewer = (stat.version && stat.version > currentV) || (prev.timestamp && prev.timestamp !== stat.timestamp) || invStampChanged;

          window.LAST_PLAN_CHANGE_INFO = {
            timestamp: stat.timestamp,
            version: stat.version || currentV,
            itemsCount: stat.items_count || 0,
            datesCount: stat.dates_count || 0,
            inventoryUpdateStamp: incomingInvStamp || curInvStamp,
            inventoryUpdateDisplay: stat.inventory_update_display || (window.INVENTORY_1C_META && window.INVENTORY_1C_META.displayText) || '',
            detectedAt: new Date()
          };
          try {
            localStorage.setItem('AJAX_PROPLAN_LAST_PLAN_CHANGE', JSON.stringify(window.LAST_PLAN_CHANGE_INFO));
          } catch(e) {}

          if ((isNewer && stat.version && stat.version > currentV) || invStampChanged) {
            console.log('🔄 Phát hiện bản dữ liệu mới (Data_Mass / Inventory 1C):', stat.version, incomingInvStamp, '-> Đang nạp...');
            await this.reloadDatamassScript(stat.version || Date.now());
            if (stat.inventory_update_display) {
              window.INVENTORY_1C_META = {
                ...(window.INVENTORY_1C_META || {}),
                updateDate: stat.inventory_update_date || '',
                updateTime: stat.inventory_update_time || '',
                updateStamp: incomingInvStamp || (window.INVENTORY_1C_META && window.INVENTORY_1C_META.updateStamp) || '',
                displayText: stat.inventory_update_display
              };
            }
            const freshDm = this.getFreshActiveDatamass();
            if (freshDm) {
              window.AppStore.updateLiveCloudData({ dataMass: freshDm });
              this.lastSyncTime = new Date();
              this.updateStatusUI('online', `Đã đồng bộ ${this.formatTime(this.lastSyncTime)}`);
              if (window.showToast) {
                if (invStampChanged && hadPrevInvStamp) {
                  window.showToast('success', `📦 Phát hiện Sheet Inventory 1C cập nhật mới (${stat.inventory_update_display || incomingInvStamp})! Hệ thống đã tự động nạp tồn kho 1C mới nhất.`);
                } else {
                  window.showToast('warning', `⚡ CẢNH BÁO: Phát hiện cập nhật Kế Hoạch Data_Mass lúc ${stat.timestamp}! Hệ thống đã tự làm mới dữ liệu.`);
                }
              }
              this.updateLiveInventory1CBadgesInDom();
              this.refreshVisibleModulesAfterSync();
            }
          } else if (typeof updateAttentionPlanAlertBox === 'function') {
            updateAttentionPlanAlertBox();
          }

          // Nếu đang mở Web GitHub và bản tĩnh cũ hơn 15 phút (máy chủ Local dừng đồng bộ), mới fallback kéo live Google Sheets
          if (isGitHubPages && !this.isSyncing) {
            const parsedStatMs = Date.parse(String(stat.timestamp).replace(' ', 'T') + '+07:00');
            const isStale = !isNaN(parsedStatMs) && (Date.now() - parsedStatMs > 15 * 60 * 1000);
            const lastFb = this._lastCsvFallbackAt || 0;
            if (isStale && (Date.now() - lastFb > 5 * 60 * 1000)) {
              this._lastCsvFallbackAt = Date.now();
              this.fetchLiveData(true);
            }
          }
        }
      } catch (e) {} finally {
        this._lastStatusCheckAt = Date.now();
      }
    };

    // Kiểm tra ngay khi khởi động
    setTimeout(checkStatus, 1200);
    // Tự động kiểm tra ngầm mỗi 20 giây (Local qua /api/status, GitHub Pages qua sync_status.json + live Google Sheets)
    if (this.statusTimer) clearInterval(this.statusTimer);
    this.statusTimer = setInterval(checkStatus, 20000);

    // Khi quay lại tab trình duyệt sau > 60 giây -> đồng bộ lại ngay
    if (!this._visibilityListenerBound && typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
      this._visibilityListenerBound = true;
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible' && (!this._lastStatusCheckAt || Date.now() - this._lastStatusCheckAt > 60000)) {
          checkStatus();
        }
      });
    }
  },

  async fetchLiveData(silent = false) {
    if (!silent && window.UserAuth && !window.UserAuth.canSync()) {
      if (window.showToast) window.showToast('warning', '⚠️ Tài khoản ở chế độ Chỉ xem (Viewer). Bạn không có quyền kích hoạt Đồng Bộ Cloud!');
      return;
    }
    if (this.isSyncing) return;
    this.isSyncing = true;
    this.updateStatusUI('syncing', 'Đang kết nối...');

    try {
      // 1. Ưu tiên gọi Endpoint máy chủ đồng bộ trực tiếp (/api/sync) nếu chạy Web Local
      const isGitHubPages = typeof window !== 'undefined' && window.location && /\.github\.io$/i.test(window.location.hostname || '');
      let syncedViaServer = false;
      if (!isGitHubPages) {
        try {
          const srvRes = await fetch('/api/sync?t=' + Date.now(), { cache: 'no-store' });
          if (srvRes.ok) {
            const sJson = await srvRes.json();
            if (sJson.success) {
              syncedViaServer = true;
              await this.reloadDatamassScript(sJson.version || null);
              const freshDm = this.getFreshActiveDatamass();
              if (freshDm) {
                window.AppStore.updateLiveCloudData({ dataMass: freshDm });
              }
              this.refreshVisibleModulesAfterSync();
              this.lastSyncTime = new Date();
              localStorage.setItem('AJAX_PROPLAN_LAST_SYNC', this.lastSyncTime.toISOString());
              this.updateStatusUI('online', `Đã đồng bộ ${this.formatTime(this.lastSyncTime)}`);
              if (!silent && window.showToast) {
                window.showToast('success', `Đã đồng bộ Google Sheets thành công (${sJson.items_count} model trong ${sJson.total_seconds}s)!`);
              }
              return;
            }
          }
        } catch (srvErr) {
          // Máy chủ tĩnh hoặc Cloud không có /api/sync -> Chuyển sang fallback
        }
      } else {
        try {
          const stat = await this.fetchSyncStatusMeta();
          const currentV = (window.DEFAULT_DATAMASS_DATA && window.DEFAULT_DATAMASS_DATA._v) || 0;
          const parsedStatMs = (stat && stat.timestamp)
            ? Date.parse(String(stat.timestamp).replace(' ', 'T') + '+07:00')
            : NaN;
          const isStaticFresh = !isNaN(parsedStatMs) && (Date.now() - parsedStatMs <= 15 * 60 * 1000);
          if (stat && stat.version && (stat.version > currentV || !silent)) {
            await this.reloadDatamassScript(stat.version);
            const freshDm = this.getFreshActiveDatamass();
            if (freshDm) {
              window.AppStore.updateLiveCloudData({ dataMass: freshDm });
            }
            this.refreshVisibleModulesAfterSync();
          }
          // Nếu dữ liệu đồng bộ từ máy chủ Local lên GitHub còn mới (<= 15 phút), dùng thẳng bản chuẩn này (tránh proxy CSV lỗi/cắt xén làm lệch số liệu)
          if (isStaticFresh) {
            this.lastSyncTime = new Date();
            localStorage.setItem('AJAX_PROPLAN_LAST_SYNC', this.lastSyncTime.toISOString());
            this.updateStatusUI('online', `Đã đồng bộ ${this.formatTime(this.lastSyncTime)}`);
            if (!silent && window.showToast) {
              window.showToast('success', `Đã nạp dữ liệu chuẩn mới nhất từ hệ thống (${stat.timestamp})!`);
            }
            return;
          }
        } catch (stErr) {}
      }

      // 2. Chế độ Fallback: Tải trực tiếp từ trình duyệt (GitHub Pages / web tĩnh)
      let parsedAsData = null, parsedHtData = null, parsedFttData = null, parsedDataMass = null;
      try {
        const asCSV = await this.fetchSheetCSV(this.config.asGid);
        parsedAsData = this.parseAsFormData(this.parseCSV(asCSV));
      } catch (e) {}
      try {
        const htCSV = await this.fetchSheetCSV(this.config.htGid);
        parsedHtData = this.parseHtFormData(this.parseCSV(htCSV));
      } catch (e) {}
      try {
        const fttCSV = await this.fetchSheetCSV(this.config.fttGid);
        parsedFttData = this.parseFttData(this.parseCSV(fttCSV));
      } catch (e) {}

      // Fetch Data_Mass WCB + WCA (Master Production Schedule - Stages, Daily Fact/Plan, Weekly Cycle)
      let parsedDataMassV01 = null;
      try {
        if (this.config.dataMassGid) {
          const dataMassCSV = await this.fetchSheetCSV(this.config.dataMassGid);
          const dataMassRows = this.parseCSV(dataMassCSV);
          parsedDataMass = this.parseDataMass(dataMassRows);
          if (parsedDataMass) {
            parsedDataMass.version = 'V00';
            const wcaGid = this.config.dataMassWcaGid || DEFAULT_CONFIG.dataMassWcaGid;
            if (wcaGid) {
              try {
                const wcaCsv = await this.fetchSheetCSV(wcaGid);
                const wcaRows = this.parseCSV(wcaCsv);
                parsedDataMassV01 = this.buildDatamassV01FromWca(parsedDataMass, wcaRows);
              } catch (wcaErr) {
                console.warn('Data_Mass WCA sync error:', wcaErr);
              }
            }
          }
        }
      } catch (dmErr) {
        console.warn('Data_Mass sync error:', dmErr);
      }

      // Fetch Man-SFPD Live Manpower (Shift A/B/C/D theo kíp & Hành chính theo Line hành chính)
      let parsedManpower = null;
      try {
        const mpGid = this.config.manpowerGid || DEFAULT_CONFIG.manpowerGid;
        if (mpGid) {
          const mpCSV = await this.fetchSheetCSV(mpGid);
          const mpRows = this.parseCSV(mpCSV);
          parsedManpower = this.parseManpowerSFPD(mpRows);
          if (parsedManpower && parsedManpower.A && Array.isArray(parsedManpower.A.lines) && parsedManpower.A.lines.length > 0) {
            window.MANPOWER_MASTER_DATA = parsedManpower;
          }
        }
      } catch (mpErr) {
        console.warn('Man-SFPD live sync error:', mpErr);
      }

      if (!parsedDataMass && !parsedAsData && !parsedHtData && !parsedFttData && !parsedManpower) {
        throw new Error('Không thể tải dữ liệu trực tiếp từ Google Sheets');
      }

      this.lastSyncTime = new Date();
      localStorage.setItem('AJAX_PROPLAN_LAST_SYNC', this.lastSyncTime.toISOString());

      // Đồng bộ dataset V00 & V01 (WCA + WCB độc lập) trước khi cập nhật AppStore
      let dataMassForStore = parsedDataMass;
      if (parsedDataMass && parsedDataMass.weeks && parsedDataMass.weeks.length > 0) {
        const staticBase = window.DATAMASS_DATA_V01 || window.DEFAULT_DATAMASS_DATA || {};
        ['manpowerSheet', 'assemblyCapacity', 'hardtestCapacity', 'massHistory', 'clipsAlls'].forEach(extKey => {
          if (!parsedDataMass[extKey] && staticBase[extKey]) parsedDataMass[extKey] = staticBase[extKey];
          if (parsedDataMassV01 && !parsedDataMassV01[extKey] && staticBase[extKey]) {
            parsedDataMassV01[extKey] = staticBase[extKey];
          }
        });
        window.DATAMASS_DATA_V00 = parsedDataMass;
        window.DEFAULT_DATAMASS_DATA = parsedDataMass;
        if (parsedDataMassV01 && Array.isArray(parsedDataMassV01.items) && parsedDataMassV01.items.length > 0) {
          window.DATAMASS_DATA_V01 = parsedDataMassV01;
        }
        const activeVer = (window.AppStore && window.AppStore.appVersion) || 'V01';
        dataMassForStore = (activeVer === 'V01' && parsedDataMassV01) ? parsedDataMassV01 : parsedDataMass;
      }

      // Save to store (bảo toàn stock1C, manpowerSheet, capacity...)
      window.AppStore.updateLiveCloudData({
        asPlan: parsedAsData,
        htPlan: parsedHtData,
        fttStats: parsedFttData,
        dataMass: dataMassForStore
      });
      if (parsedManpower && window.AppStore && typeof window.AppStore.notify === 'function') {
        window.AppStore.notify();
      }
      this.refreshVisibleModulesAfterSync();

      this.updateStatusUI('online', `Đã đồng bộ ${this.formatTime(this.lastSyncTime)}`);
      if (!silent && window.showToast) {
        const dmCount = parsedDataMass && Array.isArray(parsedDataMass.items) ? parsedDataMass.items.length : 0;
        const mpNote = parsedManpower ? ' + Man-SFPD' : '';
        window.showToast('success', dmCount > 0 ? `Đồng bộ trực tiếp Google Sheets thành công (${dmCount} models${mpNote})!` : `Đồng bộ Google Sheets${mpNote} thành công!`);
      }
    } catch (err) {
      console.warn('Sync error:', err);
      this.updateStatusUI('offline', 'Dùng dữ liệu lưu tạm');
      if (!silent && window.showToast) {
        window.showToast('warning', 'Không thể kết nối Google Sheets live, đang dùng dữ liệu lưu tạm.');
      }
    } finally {
      this.isSyncing = false;
    }
  },

  // Parse Man-SFPD (Live Manpower by Shift A/B/C/D and Hành Chính HC)
  parseManpowerSFPD(rows) {
    if (!rows || rows.length < 10) return null;
    const parseNum = (v) => {
      if (v === null || v === undefined || v === '') return 0;
      const n = parseFloat(String(v).trim().replace(/,/g, ''));
      return isNaN(n) ? 0 : n;
    };

    const rowsByLabel = {};
    let rowLine = null;
    for (let i = 0; i < rows.length; i++) {
      const r = rows[i] || [];
      for (let c = 0; c < Math.min(5, r.length); c++) {
        const lbl = (r[c] || '').trim();
        if (lbl) {
          if (lbl === 'Line' && !rowLine) rowLine = r;
          if (!rowsByLabel[lbl]) rowsByLabel[lbl] = r;
        }
      }
    }
    if (!rowLine) return null;

    const rowDirect = rowsByLabel['Nhân Lực Trực Tiếp'] || [];
    const rowTotal  = rowsByLabel['TOTAL'] || [];
    const rowLeader = rowsByLabel['SFPD Line Leader'] || [];
    const rowFeeder = rowsByLabel['Line Feeder'] || [];
    const rowCr     = rowsByLabel['Cleanroom Operator'] || [];
    const rowHtOp   = rowsByLabel['Hard Test Operator'] || [];

    const makeShift = (code, name, extra) => Object.assign({
      shift: code,
      name,
      lines: [],
      assyDirect: 0,
      assyTotal: 0,
      assyLinesDirect: {},
      assyLinesTotal: {},
      htDirect: 0,
      htTotal: 0,
      htBreakdown: { cleanroom: 0, operator: 0, feeder: 0, leader: 0 }
    }, extra || {});

    const result = {
      A: makeShift('A', 'Shift A'),
      B: makeShift('B', 'Shift B'),
      C: makeShift('C', 'Shift C'),
      D: makeShift('D', 'Shift D'),
      HC: makeShift('HC', 'Hành Chính', { workShift: 'Day', workingDays: 'Mon-Fri' })
    };

    let currentSection = 'A';
    for (let colIdx = 2; colIdx < rowLine.length; colIdx++) {
      const header = (rowLine[colIdx] || '').trim();
      const headerClean = header.replace(/\s+/g, ' ').toLowerCase();

      if (headerClean.includes('shift a') || headerClean.includes('kíp a')) {
        currentSection = 'B';
        continue;
      } else if (headerClean.includes('shift b') || headerClean.includes('kíp b')) {
        currentSection = 'C';
        continue;
      } else if (headerClean.includes('shift c') || headerClean.includes('kíp c')) {
        currentSection = 'D';
        continue;
      } else if (headerClean.includes('shift d') || headerClean.includes('kíp d')) {
        currentSection = 'HC';
        continue;
      } else if (headerClean.includes('hành chính') || headerClean === 'hc') {
        currentSection = 'HC';
        const dVal = parseNum(rowDirect[colIdx]);
        const tVal = parseNum(rowTotal[colIdx]);
        if (dVal > 0 || tVal > 0) {
          result.HC.assyDirect = dVal;
          result.HC.assyTotal = tVal;
          if (!result.HC.lines.includes('HC')) result.HC.lines.push('HC');
          result.HC.assyLinesDirect.HC = dVal;
          result.HC.assyLinesTotal.HC = tVal;
        }
        continue;
      }

      if (!header) continue;

      const dVal = parseNum(rowDirect[colIdx]);
      const tVal = parseNum(rowTotal[colIdx]);

      if (headerClean.includes('hard test')) {
        if (['A', 'B', 'C', 'D'].includes(currentSection)) {
          result[currentSection].htDirect = dVal;
          result[currentSection].htTotal = tVal;
          result[currentSection].htBreakdown = {
            cleanroom: parseNum(rowCr[colIdx]),
            operator: parseNum(rowHtOp[colIdx]),
            feeder: parseNum(rowFeeder[colIdx]),
            leader: parseNum(rowLeader[colIdx])
          };
        }
        continue;
      }

      if (headerClean.includes('assembly') || headerClean.includes('line')) {
        const parts = header.split(/\s+/);
        const lineId = (parts.length > 0 ? parts[parts.length - 1] : header).toUpperCase();
        let targetShift = currentSection;
        if (currentSection === 'HC' || headerClean.includes('hành chính') || headerClean.includes('hc')) {
          targetShift = 'HC';
        } else if (lineId.endsWith('A') && currentSection === 'A') {
          targetShift = 'A';
        } else if (lineId.endsWith('B') && currentSection === 'B') {
          targetShift = 'B';
        } else if (lineId.endsWith('C') && currentSection === 'C') {
          targetShift = 'C';
        } else if (lineId.endsWith('D') && currentSection === 'D') {
          targetShift = 'D';
        }

        if (result[targetShift]) {
          if (!result[targetShift].lines.includes(lineId)) {
            result[targetShift].lines.push(lineId);
          }
          result[targetShift].assyLinesDirect[lineId] = dVal;
          result[targetShift].assyLinesTotal[lineId] = tVal;
          result[targetShift].assyDirect += dVal;
          result[targetShift].assyTotal += tVal;
        }
      }
    }

    if (!result.A.lines.length) return null;
    return result;
  },

  // Parse Master Schedule (Data_Mass)
  // Cấu trúc sheet Data_mass theo xác nhận của người dùng:
  // - Hàng số 4 đến 40 (0-indexed 3 đến 39): Kế hoạch nhân lực & Giờ công đoạn (Manpower & Hours)
  // - Từ hàng 41 trở xuống (0-indexed 40+): Kế hoạch sản xuất chi tiết theo Model (Model planning)
  parseDataMass(rows) {
    if (!rows || rows.length < 5) return null;
    const r2 = rows[1];
    const r3 = rows[2] || [];
    if (!r2) return null;

    // 1. Detect week cycles and daily dates
    const weeks = [];
    let currentDays = [];
    for (let c = 13; c < r2.length; c++) {
      const val = (r2[c] || '').trim();
      if (!val) continue;
      if (val.includes('deviation')) {
        const label = val.replace('deviation', '').trim();
        if (currentDays.length >= 5) {
          weeks.push({
            label: label,
            summaryCol: c,
            days: currentDays
          });
        }
        currentDays = [];
      } else if (val.includes('/')) {
        const shift = (r3[c] || '').trim();
        currentDays.push({ date: val, col: c, shift: shift });
      }
    }

    // Group remaining dates after last deviation column (10/22 to 12/6) into standard 7-day cycles (14 shifts each)
    if (currentDays.length > 0) {
      const chunkSize = 14;
      for (let i = 0; i < currentDays.length; i += chunkSize) {
        const chunk = currentDays.slice(i, i + chunkSize);
        const dFirstParts = chunk[0].date.split('/');
        const dLastParts = chunk[chunk.length - 1].date.split('/');
        const pad = (n) => String(n).padStart(2, '0');
        const label = `${pad(dFirstParts[1])}/${pad(dFirstParts[0])}-${pad(dLastParts[1])}/${pad(dLastParts[0])}`;
        weeks.push({
          label: label,
          summaryCol: chunk[chunk.length - 1].col,
          days: chunk
        });
      }
    }

    const targetWeeks = weeks;
    const validDates = new Set();
    targetWeeks.forEach(w => w.days.forEach(d => validDates.add(d.date)));

    // 2. Extract Manpower summary rows: Hàng 4 đến 40 (0-indexed 3 đến 39)
    const manpower = [];
    for (let r_idx = 3; r_idx <= 39 && r_idx < rows.length; r_idx++) {
      const r = rows[r_idx];
      const stage = (r[0] || '').trim();
      const metric = (r[1] || '').trim();
      if (!stage) continue;

      const mpItem = { stage, metric: metric || 'People', daily: {} };
      targetWeeks.forEach(tw => {
        tw.days.forEach(d => {
          const raw = r[d.col] ? r[d.col].trim().replace(/,/g, '') : '';
          const num = parseFloat(raw) || 0;
          const rounded = Math.round(num * 10) / 10;
          if (d.shift === 'Day' || d.shift === 'Night') {
            mpItem.daily[`${d.date}_${d.shift}`] = rounded;
            mpItem.daily[d.date] = Math.round(((mpItem.daily[d.date] || 0) + rounded) * 10) / 10;
          } else if (rounded !== 0) {
            mpItem.daily[d.date] = rounded;
            const dVal = Math.round(rounded * 0.6 * 10) / 10;
            mpItem.daily[`${d.date}_Day`] = dVal;
            mpItem.daily[`${d.date}_Night`] = Math.round((rounded - dVal) * 10) / 10;
          }
        });
      });
      manpower.push(mpItem);
    }

    // 3. Extract Model Item rows: Từ hàng 41 trở xuống (0-indexed 40+)
    const itemsDict = {};
    for (let r_idx = 40; r_idx < rows.length; r_idx++) {
      const r = rows[r_idx];
      const meta = this._parseDataMassItemMeta(r);
      if (!meta) continue;

      const key = `${meta.stage}|||${meta.model}|||${meta.productName1C}`;
      if (!itemsDict[key]) {
        itemsDict[key] = {
          stage: meta.stage,
          model: meta.model,
          productName1C: meta.productName1C,
          productNameEnglish: meta.productNameEnglish,
          specCode: meta.specCode,
          fpArticule: meta.fpArticule,
          normKey: meta.normKey,
          normKeyShort: meta.normKeyShort,
          lastStep: meta.lastStep,
          norm: meta.norm,
          normName: meta.normName,
          plan: {},
          fact: {},
          planDay: {},
          planNight: {},
          factDay: {},
          factNight: {}
        };
      } else {
        if (meta.lastStep && !itemsDict[key].lastStep) itemsDict[key].lastStep = meta.lastStep;
        if (meta.normKey && !itemsDict[key].normKey) {
          itemsDict[key].normKey = meta.normKey;
          itemsDict[key].normKeyShort = meta.normKeyShort;
        }
      }

      targetWeeks.forEach(tw => {
        tw.days.forEach(d => {
          this._accumulateShiftItemValue(itemsDict[key], meta.pkey, d.date, d.shift, r[d.col]);
        });
      });
    }

    const items = Object.values(itemsDict).filter(it => 
      Object.keys(it.plan).length > 0 || Object.keys(it.fact).length > 0
    );

    const dtNow = new Date();
    const pad2 = n => String(n).padStart(2, '0');
    const vStamp = Number(`${dtNow.getFullYear()}${pad2(dtNow.getMonth() + 1)}${pad2(dtNow.getDate())}${pad2(dtNow.getHours())}${pad2(dtNow.getMinutes())}`);
    return {
      version: 'V00',
      dates: Array.from(validDates),
      weeks: targetWeeks,
      manpower,
      items,
      _v: vStamp,
      _fromBrowserCsv: true
    };
  },

  // Bóc tách metadata chung 1 dòng Model item trong cả Data_Mass WCB & WCA
  _parseDataMassItemMeta(r) {
    if (!r || r.length < 8) return null;
    let stage, pname, pnameEng, specCode, fpArticule, lastStep, model, pkey, normKey, normName, norm;
    const col8Key = (r[8] || '').trim().toLowerCase();
    if (r.length > 8 && (col8Key === 'plan' || col8Key === 'fact')) {
      stage = (r[0] || '').trim();
      pname = (r[1] || '').trim();
      pnameEng = (r[2] || '').trim();
      specCode = (r[3] || '').trim();
      fpArticule = (r[5] || '').trim();
      lastStep = (r[6] || '').trim();
      model = (r[7] || '').trim();
      pkey = col8Key;
      normKey = (r[9] || '').trim();
      normName = (r[10] || '').trim();
      norm = parseFloat((r[11] || '').trim().replace(/,/g, '')) || 0;
    } else {
      stage = (r[0] || '').trim();
      pname = (r[1] || '').trim();
      pnameEng = (r[2] || '').trim();
      specCode = (r[3] || '').trim();
      fpArticule = (r[4] || '').trim();
      lastStep = (r[5] || '').trim();
      model = (r[6] || '').trim();
      pkey = (r[7] || '').trim().toLowerCase();
      normKey = (r[8] || '').trim();
      normName = (r[9] || '').trim();
      norm = parseFloat((r[10] || '').trim().replace(/,/g, '')) || 0;
    }

    if (!stage || !pname || (pkey !== 'plan' && pkey !== 'fact')) return null;
    if (pname.toLowerCase() === 'people' || pname.toLowerCase() === 'hours') return null;

    const normKeyShort = normKey.includes(' - ') ? normKey.split(' - ').pop().trim() : normKey;
    return {
      stage,
      model,
      productName1C: pname,
      productNameEnglish: pnameEng,
      specCode,
      fpArticule,
      lastStep,
      pkey,
      normKey,
      normKeyShort,
      normName,
      norm
    };
  },

  // Cộng dồn giá trị sản lượng theo ca Day / Night vào item
  _accumulateShiftItemValue(targetObj, pkey, dateStr, shift, rawCell) {
    const raw = rawCell ? String(rawCell).trim().replace(/,/g, '') : '';
    const num = parseFloat(raw) || 0;
    if (num <= 0) return;
    const rounded = Math.round(num);
    if (shift === 'Day') {
      targetObj[`${pkey}Day`][dateStr] = (targetObj[`${pkey}Day`][dateStr] || 0) + rounded;
      targetObj[pkey][dateStr] = (targetObj[pkey][dateStr] || 0) + rounded;
    } else if (shift === 'Night') {
      targetObj[`${pkey}Night`][dateStr] = (targetObj[`${pkey}Night`][dateStr] || 0) + rounded;
      targetObj[pkey][dateStr] = (targetObj[pkey][dateStr] || 0) + rounded;
    } else {
      targetObj[pkey][dateStr] = (targetObj[pkey][dateStr] || 0) + rounded;
      const dVal = Math.round(rounded * 0.6);
      targetObj[`${pkey}Day`][dateStr] = (targetObj[`${pkey}Day`][dateStr] || 0) + dVal;
      targetObj[`${pkey}Night`][dateStr] = (targetObj[`${pkey}Night`][dateStr] || 0) + (rounded - dVal);
    }
  },

  // Tạo Dataset V01 chuẩn xác trên trình duyệt: WCB (Data_Mass WCB) & WCA (Data_Mass WCA) độc lập từ 27/11/2026
  buildDatamassV01FromWca(dataV00, wcaRows) {
    if (!dataV00) return null;
    const emptyBranch = () => ({ plan: {}, fact: {}, planDay: {}, planNight: {}, factDay: {}, factNight: {} });
    const toStdDate = (dStr) => {
      const p = String(dStr || '').split('/');
      if (p.length !== 3) return String(dStr || '');
      return `${String(Number(p[2])).padStart(4, '0')}-${String(Number(p[0])).padStart(2, '0')}-${String(Number(p[1])).padStart(2, '0')}`;
    };
    const normalizeWcaDate = (valStr) => {
      const s = String(valStr || '').trim();
      if (!s || s.toLowerCase().includes('deviation')) return '';
      if (s.includes('.')) {
        const p = s.split('.');
        if (p.length === 3 && /^\d+$/.test(p[0])) return `${Number(p[1])}/${Number(p[0])}/${Number(p[2])}`;
      } else if (s.includes('/')) {
        const p = s.split('/');
        if (p.length === 3 && /^\d+$/.test(p[0])) return `${Number(p[0])}/${Number(p[1])}/${Number(p[2])}`;
      }
      return '';
    };
    const normMpStage = (s) => {
      const clean = String(s || '').trim();
      return clean.toUpperCase() === 'UF PRINT' ? 'UF Print' : clean;
    };

    if (!wcaRows || wcaRows.length < 5) {
      return { ...dataV00, version: 'V01' };
    }

    const r2A = wcaRows[1] || [];
    const r3A = wcaRows[2] || [];
    const wcaDateCols = [];
    const wcaSeenDates = new Set();
    const wcaOrderedDates = [];
    for (let c = 13; c < r2A.length; c++) {
      const dtFmt = normalizeWcaDate(r2A[c]);
      if (!dtFmt) continue;
      const shift = (r3A[c] || '').trim();
      wcaDateCols.push({ date: dtFmt, shift, col: c });
      if (!wcaSeenDates.has(dtFmt)) {
        wcaSeenDates.add(dtFmt);
        wcaOrderedDates.push(dtFmt);
      }
    }

    const validDatesV01 = [...(dataV00.dates || [])];
    const seenV01 = new Set(validDatesV01);
    const extraWcaDays = [];
    wcaOrderedDates.forEach(dtFmt => {
      if (!seenV01.has(dtFmt)) {
        seenV01.add(dtFmt);
        validDatesV01.push(dtFmt);
        extraWcaDays.push({ date: dtFmt, col: -1, shift: '' });
      }
    });
    validDatesV01.sort((a, b) => toStdDate(a).localeCompare(toStdDate(b)));

    const weeksV01 = (dataV00.weeks || []).map(w => ({ ...w, days: (w.days || []).map(d => ({ ...d })) }));
    if (extraWcaDays.length > 0) {
      const pad2 = n => String(n).padStart(2, '0');
      for (let i = 0; i < extraWcaDays.length; i += 7) {
        const chunk = extraWcaDays.slice(i, i + 7);
        const dFirst = chunk[0].date.split('/');
        const dLast = chunk[chunk.length - 1].date.split('/');
        const lbl = `${pad2(dFirst[1])}/${pad2(dFirst[0])}-${pad2(dLast[1])}/${pad2(dLast[0])}`;
        weeksV01.push({ label: lbl, summaryCol: -1, days: chunk });
      }
    }

    const SPLIT_CUTOFF_STD = '2026-11-27';
    const ITEM_SPLIT_CUTOFF_STD = '2026-11-26';

    // Tự động nhận diện hàng Model đầu tiên trong Data_Mass WCA (hiện từ hàng 24)
    let firstWcaItemIdx = wcaRows.length;
    for (let idxScan = 3; idxScan < wcaRows.length; idxScan++) {
      if (this._parseDataMassItemMeta(wcaRows[idxScan])) {
        firstWcaItemIdx = idxScan;
        break;
      }
    }

    // 1. Nhân lực WCA (từ hàng 4 đến ngay trước dòng Model đầu tiên)
    const wcaMpMap = {};
    const wcaSplitDates = [];
    for (let rIdx = 3; rIdx < firstWcaItemIdx; rIdx++) {
      const r = wcaRows[rIdx];
      const stage = normMpStage(r[0]);
      const metric = (r[1] || '').trim() || 'People';
      if (!stage) continue;
      const k = `${stage}|||${metric}`;
      if (!wcaMpMap[k]) wcaMpMap[k] = { stage, metric, daily: {} };
      const daily = wcaMpMap[k].daily;

      wcaDateCols.forEach(({ date: dtFmt, shift, col: colA }) => {
        if (toStdDate(dtFmt) < SPLIT_CUTOFF_STD || colA >= r.length) return;
        const raw = (r[colA] || '').trim().replace(/,/g, '');
        if (!raw) return;
        const num = parseFloat(raw);
        if (!isFinite(num) || num <= 0) return;
        const rounded = Math.round(num * 10) / 10;
        if (shift === 'Day' || shift === 'Night') {
          daily[`${dtFmt}_${shift}`] = rounded;
          daily[dtFmt] = Math.round(((daily[dtFmt] || 0) + rounded) * 10) / 10;
          wcaSplitDates.push({ daily, dtFmt });
        } else {
          daily[dtFmt] = rounded;
          const dVal = Math.round(rounded * 0.6 * 10) / 10;
          daily[`${dtFmt}_Day`] = dVal;
          daily[`${dtFmt}_Night`] = Math.round((rounded - dVal) * 10) / 10;
        }
      });
    }

    // Ghi rõ 0 cho ca còn lại của ngày chỉ chạy 1 ca ở WCA
    wcaSplitDates.forEach(({ daily, dtFmt }) => {
      if (daily[`${dtFmt}_Day`] !== undefined && daily[`${dtFmt}_Night`] === undefined) {
        daily[`${dtFmt}_Night`] = 0;
      }
      if (daily[`${dtFmt}_Night`] !== undefined && daily[`${dtFmt}_Day`] === undefined) {
        daily[`${dtFmt}_Day`] = 0;
      }
    });

    // 2. Toàn bộ Model Items WCA (từ firstWcaItemIdx trở đi)
    const staticV01Ref = window.DATAMASS_DATA_V01 || dataV00;
    const stockLookup = new Map();
    (staticV01Ref.items || []).forEach(sIt => {
      const sPn = sIt.productName1C || '';
      stockLookup.set(`${sIt.stage}|||${sIt.model || ''}|||${sPn}`, sIt);
      stockLookup.set(`${sIt.stage}|||${sPn}`, sIt);
    });

    const wcaItemsDict = {};
    for (let rIdx = firstWcaItemIdx; rIdx < wcaRows.length; rIdx++) {
      const r = wcaRows[rIdx];
      const meta = this._parseDataMassItemMeta(r);
      if (!meta) continue;
      const kFull = `${meta.stage}|||${meta.model}|||${meta.productName1C}`;
      if (!wcaItemsDict[kFull]) {
        const refMatch = stockLookup.get(kFull) || stockLookup.get(`${meta.stage}|||${meta.productName1C}`);
        wcaItemsDict[kFull] = {
          stage: meta.stage,
          model: meta.model,
          productName1C: meta.productName1C,
          productNameEnglish: meta.productNameEnglish,
          specCode: meta.specCode,
          fpArticule: meta.fpArticule,
          normKey: meta.normKey,
          normKeyShort: meta.normKeyShort,
          lastStep: meta.lastStep,
          norm: meta.norm,
          normName: meta.normName,
          stock1C: refMatch ? (refMatch.stock1C || 0) : 0,
          stock1CWarehouses: refMatch && refMatch.stock1CWarehouses ? refMatch.stock1CWarehouses : {},
          ...emptyBranch()
        };
      } else {
        if (meta.lastStep && !wcaItemsDict[kFull].lastStep) wcaItemsDict[kFull].lastStep = meta.lastStep;
        if (meta.normKey && !wcaItemsDict[kFull].normKey) {
          wcaItemsDict[kFull].normKey = meta.normKey;
          wcaItemsDict[kFull].normKeyShort = meta.normKeyShort;
        }
        if (!wcaItemsDict[kFull].norm && meta.norm > 0) wcaItemsDict[kFull].norm = meta.norm;
      }

      wcaDateCols.forEach(({ date: dtFmt, shift, col: colA }) => {
        if (toStdDate(dtFmt) < ITEM_SPLIT_CUTOFF_STD || colA >= r.length) return;
        this._accumulateShiftItemValue(wcaItemsDict[kFull], meta.pkey, dtFmt, shift, r[colA]);
      });
    }

    const isWcbPrioritySharedStage = (stName) => {
      const n = String(stName || '').trim().toUpperCase().replace(/\s+/g, '');
      return n === 'FOCUS' || n === 'OPTICSASM' || n === 'HARDTEST' || n === 'SUMHARDTEST';
    };
    const normSharedStage = (stName) => {
      const n = String(stName || '').trim().toUpperCase().replace(/\s+/g, '');
      return n === 'SUMHARDTEST' ? 'HARDTEST' : n;
    };

    const wcaByFull = {};
    const wcaByPname = {};
    const wcaByNormPname = {};
    Object.entries(wcaItemsDict).forEach(([kWca, objWca]) => {
      if (Object.keys(objWca.plan).length === 0 && Object.keys(objWca.fact).length === 0) return;
      wcaByFull[kWca] = objWca;
      const kp = `${objWca.stage}|||${objWca.productName1C}`;
      if (!wcaByPname[kp]) wcaByPname[kp] = [];
      wcaByPname[kp].push([kWca, objWca]);
      const knp = `${normSharedStage(objWca.stage)}|||${String(objWca.productName1C || '').trim().toLowerCase()}`;
      if (!wcaByNormPname[knp]) wcaByNormPname[knp] = [];
      wcaByNormPname[knp].push([kWca, objWca]);
    });

    const exactWcaKeys = new Set();
    (dataV00.items || []).forEach(it => {
      const kExact = `${it.stage}|||${it.model}|||${it.productName1C}`;
      if (wcaByFull[kExact]) exactWcaKeys.add(kExact);
    });

    // 3. Kết hợp WCB + WCA độc lập cho V01 + giữ toàn bộ Model riêng của WCA
    // Riêng tại FOCUS / OPTICS ASM / HARDTEST: nếu model xuất hiện trên cả 2 sheet Data_Mass WCA và Data_Mass WCB thì lấy theo Plan & Fact của WCB
    const itemsV01 = [];
    const matchedWcaKeys = new Set();
    (dataV00.items || []).forEach(it => {
      const kExact = `${it.stage}|||${it.model}|||${it.productName1C}`;
      let wcaMatch = wcaByFull[kExact] || null;
      if (wcaMatch && !matchedWcaKeys.has(kExact)) {
        matchedWcaKeys.add(kExact);
      } else {
        wcaMatch = null;
        const kpList = wcaByPname[`${it.stage}|||${it.productName1C}`] || [];
        for (const [kc, oc] of kpList) {
          if (!exactWcaKeys.has(kc) && !matchedWcaKeys.has(kc)) {
            matchedWcaKeys.add(kc);
            wcaMatch = oc;
            break;
          }
        }
        if (!wcaMatch) {
          const knpList = wcaByNormPname[`${normSharedStage(it.stage)}|||${String(it.productName1C || '').trim().toLowerCase()}`] || [];
          for (const [kc, oc] of knpList) {
            if (!exactWcaKeys.has(kc) && !matchedWcaKeys.has(kc)) {
              matchedWcaKeys.add(kc);
              wcaMatch = oc;
              break;
            }
          }
        }
      }

      const useWcbOnlyForShared = Boolean(wcaMatch && isWcbPrioritySharedStage(it.stage));

      const wcaBranch = emptyBranch();
      const wcbBranch = emptyBranch();
      const allBranch = emptyBranch();
      const allDates = new Set([
        ...Object.keys(it.plan || {}),
        ...Object.keys(it.fact || {}),
        ...(wcaMatch ? Object.keys(wcaMatch.plan || {}) : []),
        ...(wcaMatch ? Object.keys(wcaMatch.fact || {}) : [])
      ]);

      allDates.forEach(d => {
        const stdD = toStdDate(d);
        const bPd = (it.planDay && it.planDay[d]) || 0;
        const bPn = (it.planNight && it.planNight[d]) || 0;
        const bP = (it.plan && it.plan[d]) || 0;
        const bFd = (it.factDay && it.factDay[d]) || 0;
        const bFn = (it.factNight && it.factNight[d]) || 0;
        const bF = (it.fact && it.fact[d]) || 0;

        if (stdD < ITEM_SPLIT_CUTOFF_STD) {
          if (bPd) { wcbBranch.planDay[d] = bPd; allBranch.planDay[d] = bPd; }
          if (bPn) { wcbBranch.planNight[d] = bPn; allBranch.planNight[d] = bPn; }
          if (bP)  { wcbBranch.plan[d] = bP; allBranch.plan[d] = bP; }
          if (bFd) { wcbBranch.factDay[d] = bFd; allBranch.factDay[d] = bFd; }
          if (bFn) { wcbBranch.factNight[d] = bFn; allBranch.factNight[d] = bFn; }
          if (bF)  { wcbBranch.fact[d] = bF; allBranch.fact[d] = bF; }
        } else {
          const aPd = wcaMatch && wcaMatch.planDay ? (wcaMatch.planDay[d] || 0) : 0;
          const aPn = wcaMatch && wcaMatch.planNight ? (wcaMatch.planNight[d] || 0) : 0;
          const aP  = wcaMatch && wcaMatch.plan ? (wcaMatch.plan[d] || 0) : 0;
          const aFd = wcaMatch && wcaMatch.factDay ? (wcaMatch.factDay[d] || 0) : 0;
          const aFn = wcaMatch && wcaMatch.factNight ? (wcaMatch.factNight[d] || 0) : 0;
          const aF  = wcaMatch && wcaMatch.fact ? (wcaMatch.fact[d] || 0) : 0;

          if (aPd > 0) wcaBranch.planDay[d] = aPd;
          if (aPn > 0) wcaBranch.planNight[d] = aPn;
          if (aP > 0)  wcaBranch.plan[d] = aP;
          if (aFd > 0) wcaBranch.factDay[d] = aFd;
          if (aFn > 0) wcaBranch.factNight[d] = aFn;
          if (aF > 0)  wcaBranch.fact[d] = aF;

          if (bPd > 0) wcbBranch.planDay[d] = bPd;
          if (bPn > 0) wcbBranch.planNight[d] = bPn;
          if (bP > 0)  wcbBranch.plan[d] = bP;
          if (bFd > 0) wcbBranch.factDay[d] = bFd;
          if (bFn > 0) wcbBranch.factNight[d] = bFn;
          if (bF > 0)  wcbBranch.fact[d] = bF;

          if (useWcbOnlyForShared) {
            if (bPd > 0) allBranch.planDay[d] = bPd;
            if (bPn > 0) allBranch.planNight[d] = bPn;
            if (bP > 0)  allBranch.plan[d] = bP;
            if (bFd > 0) allBranch.factDay[d] = bFd;
            if (bFn > 0) allBranch.factNight[d] = bFn;
            if (bF > 0)  allBranch.fact[d] = bF;
          } else {
            const preSplitSharedPlan = (stdD < SPLIT_CUTOFF_STD && bP > 0 && aP > 0);
            if (preSplitSharedPlan) {
              if (bPd > 0) allBranch.planDay[d] = bPd;
              if (bPn > 0) allBranch.planNight[d] = bPn;
              if (bP > 0)  allBranch.plan[d] = bP;
            } else {
              if (bPd + aPd > 0) allBranch.planDay[d] = bPd + aPd;
              if (bPn + aPn > 0) allBranch.planNight[d] = bPn + aPn;
              if (bP + aP > 0)   allBranch.plan[d] = bP + aP;
            }
            if (bFd + aFd > 0) allBranch.factDay[d] = bFd + aFd;
            if (bFn + aFn > 0) allBranch.factNight[d] = bFn + aFn;
            if (bF + aF > 0)   allBranch.fact[d] = bF + aF;
          }
        }
      });

      const refStock = stockLookup.get(kExact) || stockLookup.get(`${it.stage}|||${it.productName1C}`);
      itemsV01.push({
        ...it,
        ...(useWcbOnlyForShared ? { sharedStageUseWcbOnly: true } : {}),
        stock1C: it.stock1C || (refStock ? (refStock.stock1C || 0) : 0),
        stock1CWarehouses: it.stock1CWarehouses || (refStock && refStock.stock1CWarehouses ? refStock.stock1CWarehouses : {}),
        ...allBranch,
        wca: wcaBranch,
        wcb: wcbBranch
      });
    });

    Object.entries(wcaByFull).forEach(([kWca, wcaObj]) => {
      if (matchedWcaKeys.has(kWca)) return;
      itemsV01.push({
        ...wcaObj,
        wca: {
          plan: { ...wcaObj.plan },
          fact: { ...wcaObj.fact },
          planDay: { ...wcaObj.planDay },
          planNight: { ...wcaObj.planNight },
          factDay: { ...wcaObj.factDay },
          factNight: { ...wcaObj.factNight }
        },
        wcb: emptyBranch()
      });
    });

    // 4. Kết hợp Manpower WCB + WCA cho V01
    const wcbMpMap = {};
    const orderedKeys = [];
    (dataV00.manpower || []).forEach(m => {
      const k = `${normMpStage(m.stage)}|||${m.metric}`;
      wcbMpMap[k] = m;
      if (!orderedKeys.includes(k)) orderedKeys.push(k);
    });
    Object.keys(wcaMpMap).forEach(k => {
      if (!orderedKeys.includes(k)) orderedKeys.push(k);
    });

    const manpowerV01 = orderedKeys.map(k => {
      const [stg, met] = k.split('|||');
      const wcbRaw = (wcbMpMap[k] && wcbMpMap[k].daily) || {};
      const wcaRaw = (wcaMpMap[k] && wcaMpMap[k].daily) || {};
      const mV01 = { stage: stg, metric: met, daily: {}, daily_wca: {}, daily_wcb: {} };
      const allDKeys = new Set([...Object.keys(wcbRaw), ...Object.keys(wcaRaw)]);
      allDKeys.forEach(dKey => {
        const baseD = dKey.split('_')[0];
        const wcbV = wcbRaw[dKey];
        if (toStdDate(baseD) < SPLIT_CUTOFF_STD) {
          if (wcbV !== undefined && wcbV !== null) {
            mV01.daily_wcb[dKey] = wcbV;
            mV01.daily[dKey] = wcbV;
          }
        } else {
          const wcaV = wcaRaw[dKey];
          if (wcbV !== undefined && wcbV !== null) mV01.daily_wcb[dKey] = Math.round(Number(wcbV) * 10) / 10;
          if (wcaV !== undefined && wcaV !== null) mV01.daily_wca[dKey] = Math.round(Number(wcaV) * 10) / 10;
          if ((wcbV !== undefined && wcbV !== null) || (wcaV !== undefined && wcaV !== null)) {
            const bNum = wcbV !== undefined && wcbV !== null ? Number(wcbV) : 0;
            const aNum = wcaV !== undefined && wcaV !== null ? Number(wcaV) : 0;
            mV01.daily[dKey] = Math.round((bNum + aNum) * 10) / 10;
          }
        }
      });
      return mV01;
    });

    return {
      ...dataV00,
      version: 'V01',
      dates: validDatesV01,
      weeks: weeksV01,
      items: itemsV01,
      manpower: manpowerV01
    };
  },

  // Parse Assembly Planning Form (As Form)
  parseAsFormData(rows) {
    // Look for row 13/14 where headers are
    let headerIdx = -1;
    for (let i = 0; i < Math.min(20, rows.length); i++) {
      if (rows[i].some(c => c && (c.includes('Plan Qty') || c.includes('product name 1С')))) {
        headerIdx = i;
        break;
      }
    }

    if (headerIdx === -1) headerIdx = 12;

    const items = [];
    for (let i = headerIdx + 2; i < rows.length; i++) {
      const r = rows[i];
      if (!r || r.length < 5) continue;
      // Stop if reached summary / footer
      if (r[0] && r[0].includes('Khoá Hàng')) break;
      if (r[1] && (r[1].includes('#N/A') || r[1].trim() === '')) continue;

      const productName1C = r[1] || '';
      const normingGroup = r[2] || '';
      const modelName = r[3] || '';
      const planQty = parseFloat((r[4] || '0').replace(/,/g, '')) || 0;
      const factQty = parseFloat((r[5] || '0').replace(/,/g, '')) || 0;
      const gapQty = parseFloat((r[6] || '0').replace(/,/g, '')) || (factQty - planQty);
      const ctNorm = parseFloat(r[7]) || 5.0; // cycle time in seconds
      const hoursPlan = parseFloat(r[8]) || (Math.abs(gapQty) * ctNorm / 3600);
      const assignedLine = (r[9] || '').trim();
      const rawProd = r[10] || '';
      let prodPct = parseFloat(rawProd.replace('%', '')) || 0;

      // Auto-query matrix if productivity is missing or line changed
      if (assignedLine && prodPct === 0) {
        prodPct = window.MatrixService ? window.MatrixService.getProductivity(normingGroup, assignedLine) || 100 : 100;
      }

      const hoursActual = prodPct > 0 ? (hoursPlan / (prodPct / 100)) : hoursPlan;
      const totalPlan = parseFloat((r[12] || '0').replace(/,/g, '')) || Math.abs(gapQty);

      items.push({
        id: `AS-${i}`,
        productName1C,
        normingGroup,
        modelName,
        planQty,
        factQty,
        gapQty,
        ctNorm,
        hoursPlan: Math.round(hoursPlan * 100) / 100,
        assignedLine,
        productivity: prodPct,
        hoursActual: Math.round(hoursActual * 100) / 100,
        totalPlan
      });
    }
    return items;
  },

  // Parse Hoan Thien Form (HT Form)
  parseHtFormData(rows) {
    let headerIdx = -1;
    for (let i = 0; i < Math.min(20, rows.length); i++) {
      if (rows[i].some(c => c && (c.includes('Plan Qty') || c.includes('Số Lượng Test Block')))) {
        headerIdx = i;
        break;
      }
    }
    if (headerIdx === -1) headerIdx = 12;

    const items = [];
    for (let i = headerIdx + 2; i < rows.length; i++) {
      const r = rows[i];
      if (!r || r.length < 5) continue;
      if (r[1] && (r[1].includes('#N/A') || r[1].trim() === '')) continue;

      const productName1C = r[1] || '';
      const board = r[2] || '';
      const modelName = r[3] || '';
      const planQty = parseFloat((r[4] || '0').replace(/,/g, '')) || 0;
      const factQty = parseFloat((r[5] || '0').replace(/,/g, '')) || 0;
      const gapQty = parseFloat((r[6] || '0').replace(/,/g, '')) || 0;
      const ctNorm = parseFloat(r[7]) || 0;
      const hoursPlan = parseFloat(r[8]) || 0;
      const ctActual = parseFloat(r[9]) || ctNorm;
      const hoursActual = parseFloat(r[10]) || hoursPlan;
      const peopleRequired = parseFloat(r[11]) || 0;
      const testBlocks = parseFloat(r[12]) || 0;
      const targetOutputDay = parseFloat((r[17] || '0').replace(/,/g, '')) || 0;
      const targetOutputNight = parseFloat((r[22] || r[21] || '0').replace(/,/g, '')) || 0;

      items.push({
        id: `HT-${i}`,
        productName1C,
        board,
        modelName,
        planQty,
        factQty,
        gapQty,
        ctNorm,
        hoursPlan: Math.round(hoursPlan * 100) / 100,
        ctActual,
        hoursActual: Math.round(hoursActual * 100) / 100,
        peopleRequired,
        testBlocks,
        targetOutputDay,
        targetOutputNight
      });
    }
    return items;
  },

  // Parse FTT data
  parseFttData(rows) {
    const list = [];
    for (let i = 1; i < rows.length; i++) {
      const r = rows[i];
      if (!r || r.length < 7) continue;
      // Skip empty separator rows
      if (!r[1] || r[1].trim() === '' || r[1] === 'Product name') continue;

      const productName = r[1] || '';
      const mappedModel = r[2] || '';
      const allDevices = parseFloat((r[3] || '0').replace(/,/g, '')) || 0;
      const ftt = parseFloat((r[4] || '0').replace(/,/g, '')) || 0;
      const fttPct = r[5] || '0%';
      const allTest = parseFloat((r[6] || '0').replace(/,/g, '')) || 0;
      const finOK = parseFloat((r[7] || '0').replace(/,/g, '')) || 0;
      const finNOK = parseFloat((r[8] || '0').replace(/,/g, '')) || 0;
      const retest = parseFloat((r[9] || '0').replace(/,/g, '')) || 0;
      const retestPct = r[10] || '0%';

      list.push({
        productName,
        mappedModel,
        allDevices,
        ftt,
        fttPct,
        allTest,
        finOK,
        finNOK,
        retest,
        retestPct
      });
    }
    return list;
  },

  updateStatusUI(state, text) {
    const dot = document.getElementById('cloudStatusDot');
    const label = document.getElementById('cloudStatusText');
    const hint = document.getElementById('cloudAutoSyncHint');
    const badge = document.getElementById('headerSyncBadge');
    if (dot) {
      dot.className = `status-dot ${state === 'syncing' ? 'syncing' : state === 'offline' ? 'error' : ''}`;
    }
    if (label) label.textContent = text;
    if (hint) {
      const mins = Math.max(1, (this.config && this.config.autoSyncMinutes) || 2);
      hint.textContent = (this.config && this.config.autoSyncEnabled === false)
        ? 'Tự động cập nhật: Đang tắt'
        : `Tự động cập nhật: mỗi ${mins} phút`;
    }
    if (badge) {
      badge.innerHTML = `<span class="status-dot ${state === 'syncing' ? 'syncing' : ''}"></span> ${text}`;
    }
  },

  formatTime(d) {
    if (!d) return '';
    return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}:${String(d.getSeconds()).padStart(2, '0')}`;
  }
};

window.getInventory1CUpdateInfo = function () {
  const m = window.INVENTORY_1C_META || {};
  const lp = window.LAST_PLAN_CHANGE_INFO || {};
  const displayText = m.displayText || lp.inventoryUpdateDisplay || '';
  return {
    updateDate: m.updateDate || '',
    updateDateRaw: m.updateDateRaw || '',
    updateTime: m.updateTime || '',
    updateTime24: m.updateTime24 || '',
    updateStamp: m.updateStamp || lp.inventoryUpdateStamp || '',
    displayText,
    lastSyncedAt: m.lastSyncedAt || lp.timestamp || ''
  };
};
