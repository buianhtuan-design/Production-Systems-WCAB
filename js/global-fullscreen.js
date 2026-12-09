/* ==========================================================================
 * AJAX PROPLAN MES - GLOBAL & PER-SECTION FULLSCREEN VIEWER
 * 1. toggleAppGlobalFullscreen(): Mở rộng toàn màn hình cho toàn bộ Tab đang xem
 * 2. toggleSectionFullscreen(target): Mở rộng tối đa toàn màn hình RIÊNG cho
 *    1 khối/bảng cụ thể (Tình trạng nhân lực, Biểu đồ Loading, Overtime,
 *    Kế hoạch SX tổng, Tiến độ theo Model, Report Issue...) — miễn nhiễm CSS zoom!
 * ========================================================================== */

(function () {
  'use strict';

  const STYLE_ID = 'ajaxGlobalFullscreenCss';
  const FLOAT_BAR_ID = 'ajaxGlobalFullscreenExitBar';

  let activeSectionTarget = null;
  let activeSectionSelector = '';
  let savedScrollY = 0;
  let sectionObserver = null;

  const PERSISTENT_CONTAINER_IDS = [
    'datamassManpowerChartContainer',
    'datamassAssemblyAdjustmentPlanContainer'
  ];

  function resolvePersistentSectionTarget(el) {
    if (!el || el.nodeType !== 1) return el;
    for (let i = 0; i < PERSISTENT_CONTAINER_IDS.length; i++) {
      const cid = PERSISTENT_CONTAINER_IDS[i];
      const host = document.getElementById(cid);
      if (host && (el === host || host.contains(el))) {
        return host;
      }
    }
    return el;
  }

  function disconnectSectionObserver() {
    if (sectionObserver) {
      try { sectionObserver.disconnect(); } catch (e) {}
      sectionObserver = null;
    }
  }

  function syncActiveSectionButtons(target) {
    if (!target) return;
    target.querySelectorAll('.btn-section-fs').forEach(btn => {
      if (!btn.classList.contains('is-active')) btn.classList.add('is-active');
      if (btn.textContent.trim() !== '✕ Thu về khung thường') {
        btn.innerHTML = '✕ Thu về khung thường';
      }
    });
  }

  function startSectionObserver(target) {
    disconnectSectionObserver();
    if (!target || typeof MutationObserver !== 'function') return;
    sectionObserver = new MutationObserver(() => {
      if (!document.body || !document.body.classList.contains('app-section-fullscreen')) {
        disconnectSectionObserver();
        return;
      }
      // Nếu node mục tiêu bị thay thế hoàn toàn bởi innerHTML của cấp cha -> tự động gắn lại class
      if (!document.body.contains(activeSectionTarget) && activeSectionSelector) {
        const refreshed = resolvePersistentSectionTarget(document.querySelector(activeSectionSelector));
        if (refreshed) {
          applySectionTargetClasses(refreshed);
          return;
        }
      }
      syncActiveSectionButtons(activeSectionTarget);
    });
    try {
      sectionObserver.observe(target, { childList: true, subtree: true });
    } catch (e) {}
  }

  function applySectionTargetClasses(target) {
    document.querySelectorAll('.ajax-fs-target').forEach(el => el.classList.remove('ajax-fs-target'));
    document.querySelectorAll('.ajax-fs-ancestor').forEach(el => el.classList.remove('ajax-fs-ancestor'));
    target.classList.add('ajax-fs-target');
    let parent = target.parentElement;
    while (parent && parent !== document.documentElement) {
      parent.classList.add('ajax-fs-ancestor');
      parent = parent.parentElement;
    }
    activeSectionTarget = target;
    syncActiveSectionButtons(target);
  }

  function ensureStyles() {
    if (typeof document === 'undefined' || document.getElementById(STYLE_ID)) return;
    const style = document.createElement('style');
    style.id = STYLE_ID;
    style.textContent = `
      .btn-section-fs {
        display: inline-flex;
        align-items: center;
        gap: 0.35rem;
        padding: 0.28rem 0.72rem;
        border-radius: 8px;
        font-size: 0.75rem;
        font-weight: 800;
        cursor: pointer;
        background: rgba(245, 158, 11, 0.16);
        color: #fde047;
        border: 1px solid rgba(245, 158, 11, 0.55);
        white-space: nowrap;
        transition: all 0.15s ease;
      }
      .btn-section-fs:hover {
        background: rgba(245, 158, 11, 0.28);
        border-color: #fbbf24;
      }
      .btn-section-fs.is-active {
        background: rgba(239, 68, 68, 0.22);
        color: #fca5a5;
        border-color: rgba(239, 68, 68, 0.6);
      }

      /* Global Tab Fullscreen & Per-Section Fullscreen shared layout reset */
      body.app-global-fullscreen #appSidebar,
      body.app-global-fullscreen .sidebar,
      body.app-global-fullscreen header.top-nav,
      body.app-global-fullscreen .top-nav,
      body.app-global-fullscreen #mobileBottomNav,
      body.app-section-fullscreen #appSidebar,
      body.app-section-fullscreen .sidebar,
      body.app-section-fullscreen header.top-nav,
      body.app-section-fullscreen .top-nav,
      body.app-section-fullscreen #mobileBottomNav {
        display: none !important;
      }

      body.app-global-fullscreen .app-layout,
      body.app-section-fullscreen .app-layout {
        display: block !important;
        width: 100% !important;
        max-width: 100% !important;
      }

      body.app-global-fullscreen #mainContentWrapper,
      body.app-global-fullscreen .content-wrapper,
      body.app-section-fullscreen #mainContentWrapper,
      body.app-section-fullscreen .content-wrapper {
        margin-left: 0 !important;
        width: 100% !important;
        max-width: 100% !important;
      }

      body.app-global-fullscreen .page-view,
      body.app-section-fullscreen .page-view {
        width: 100% !important;
        max-width: 100% !important;
        padding: 0.45rem 0.7rem 1.25rem 0.7rem !important;
        min-height: 100vh !important;
      }

      body.app-global-fullscreen .tab-content.active,
      body.app-global-fullscreen #materialManagementContainer > div,
      body.app-section-fullscreen .tab-content.active {
        width: 100% !important;
        max-width: 100% !important;
      }

      body.app-global-fullscreen .table-container {
        max-height: calc(100vh - 130px) !important;
      }

      /* Per-Section Focus Isolation (ẩn toàn bộ khối khác, mở rộng 100% khối mục tiêu) */
      body.app-section-fullscreen .ajax-fs-ancestor > :not(.ajax-fs-target):not(.ajax-fs-ancestor):not(#${FLOAT_BAR_ID}) {
        display: none !important;
      }
      body.app-section-fullscreen .ajax-fs-target {
        width: 100% !important;
        max-width: 100% !important;
        margin: 0 !important;
        min-height: calc(100vh - 24px);
      }
      body.app-section-fullscreen .ajax-fs-target .table-container {
        max-height: calc(100vh - 140px) !important;
      }

      /* Floating Exit Pill */
      #${FLOAT_BAR_ID} {
        position: fixed;
        top: 8px;
        right: 12px;
        z-index: 99999;
        display: none;
        align-items: center;
        gap: 0.45rem;
        background: rgba(15, 23, 42, 0.94);
        border: 1.5px solid rgba(56, 189, 248, 0.55);
        border-radius: 999px;
        padding: 0.3rem 0.42rem 0.3rem 0.75rem;
        box-shadow: 0 10px 28px rgba(0, 0, 0, 0.65);
        backdrop-filter: blur(10px);
      }
      body.app-global-fullscreen #${FLOAT_BAR_ID},
      body.app-section-fullscreen #${FLOAT_BAR_ID} {
        display: inline-flex;
      }
    `;
    document.head.appendChild(style);
  }

  function ensureFloatBar() {
    if (typeof document === 'undefined' || !document.body) return null;
    let bar = document.getElementById(FLOAT_BAR_ID);
    if (!bar) {
      bar = document.createElement('div');
      bar.id = FLOAT_BAR_ID;
      bar.innerHTML = `
        <span style="font-size: 0.74rem; font-weight: 800; color: #7dd3fc; display: inline-flex; align-items: center; gap: 0.3rem;">
          <span>⛶</span>
          <span id="ajaxFsFloatLabel">Toàn màn hình</span>
        </span>
        <button type="button" onclick="window.exitAllAppFullscreen()" style="padding: 0.28rem 0.72rem; border-radius: 999px; font-size: 0.74rem; font-weight: 800; cursor: pointer; background: linear-gradient(135deg, #dc2626, #b91c1c); color: #fff; border: 1px solid rgba(248, 113, 113, 0.75); white-space: nowrap;">
          ✕ Thu về khung thường (Esc)
        </button>
      `;
      document.body.appendChild(bar);
    }
    return bar;
  }

  function clearSectionClasses() {
    disconnectSectionObserver();
    if (typeof document === 'undefined') return;
    document.body.classList.remove('app-section-fullscreen');
    document.querySelectorAll('.ajax-fs-target').forEach(el => el.classList.remove('ajax-fs-target'));
    document.querySelectorAll('.ajax-fs-ancestor').forEach(el => el.classList.remove('ajax-fs-ancestor'));
    document.querySelectorAll('.btn-section-fs').forEach(btn => {
      btn.classList.remove('is-active');
      btn.innerHTML = '⛶ Mở rộng toàn màn hình';
    });
    activeSectionTarget = null;
    activeSectionSelector = '';
  }

  function syncGlobalButtons(isFs) {
    if (typeof document === 'undefined') return;
    const headerBtn = document.getElementById('btnGlobalFullscreen');
    if (headerBtn) {
      headerBtn.innerHTML = isFs
        ? '<span>✕</span><span>Thu nhỏ</span>'
        : '<span>⛶</span><span>Toàn Màn Hình</span>';
    }
    const evalBtn = document.getElementById('btnMatEvalFullscreenToggle');
    if (evalBtn) {
      evalBtn.textContent = isFs ? '✕ Thu về khung thường' : '⛶ Mở rộng toàn màn hình';
    }
  }

  window.isAppGlobalFullscreen = function () {
    return typeof document !== 'undefined' && document.body && (
      document.body.classList.contains('app-global-fullscreen') ||
      document.body.classList.contains('app-section-fullscreen')
    );
  };

  window.exitAllAppFullscreen = function () {
    if (typeof document === 'undefined' || !document.body) return;
    const wasSection = document.body.classList.contains('app-section-fullscreen');
    document.body.classList.remove('app-global-fullscreen');
    clearSectionClasses();
    if (window.MatPlanEvalState) window.MatPlanEvalState.isFullscreen = false;
    syncGlobalButtons(false);
    if (wasSection && savedScrollY > 0) {
      try { window.scrollTo(0, savedScrollY); } catch (e) {}
    }
  };

  window.toggleAppGlobalFullscreen = function (forceState) {
    if (typeof document === 'undefined' || !document.body) return false;
    ensureStyles();
    ensureFloatBar();

    const currentlyFs = document.body.classList.contains('app-global-fullscreen');
    const nextFs = typeof forceState === 'boolean' ? forceState : !currentlyFs;

    if (nextFs) {
      clearSectionClasses();
      document.body.classList.add('app-global-fullscreen');
      const lbl = document.getElementById('ajaxFsFloatLabel');
      if (lbl) lbl.textContent = 'Toàn màn hình';
    } else {
      document.body.classList.remove('app-global-fullscreen');
      clearSectionClasses();
    }

    if (window.MatPlanEvalState) window.MatPlanEvalState.isFullscreen = nextFs;
    syncGlobalButtons(nextFs);
    return nextFs;
  };

  /**
   * Mở rộng toàn màn hình RIÊNG cho 1 khối nội dung / card cụ thể
   * @param {string|HTMLElement} targetOrBtn - CSS selector (VD: '#datamassManpowerSectionCard') hoặc phần tử nút bấm
   * @param {string} [label] - Tên hiển thị gọn trên thanh nổi
   */
  window.toggleSectionFullscreen = function (targetOrBtn, label) {
    if (typeof document === 'undefined' || !document.body) return false;
    ensureStyles();
    ensureFloatBar();

    let target = null;
    if (typeof targetOrBtn === 'string') {
      target = document.querySelector(targetOrBtn);
    } else if (targetOrBtn && targetOrBtn.nodeType === 1) {
      target = targetOrBtn.closest('.section-card, .manpower-chart-card, [data-fs-section]') || targetOrBtn;
    }
    target = resolvePersistentSectionTarget(target);
    if (!target) return false;

    // Nếu đang mở toàn màn hình đúng khối này -> thoát về khung thường
    if (document.body.classList.contains('app-section-fullscreen') && target.classList.contains('ajax-fs-target')) {
      window.exitAllAppFullscreen();
      return false;
    }

    // Lưu vị trí cuộn trước khi vào chế độ toàn màn hình
    savedScrollY = window.scrollY || window.pageYOffset || 0;

    document.body.classList.remove('app-global-fullscreen');
    clearSectionClasses();

    activeSectionSelector = typeof targetOrBtn === 'string' ? targetOrBtn : (target.id ? `#${target.id}` : '');
    applySectionTargetClasses(target);
    document.body.classList.add('app-section-fullscreen');
    startSectionObserver(target);

    const lbl = document.getElementById('ajaxFsFloatLabel');
    if (lbl) lbl.textContent = label || 'Đang mở rộng toàn màn hình';

    try { window.scrollTo(0, 0); } catch (e) {}
    return true;
  };

  if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
    document.addEventListener('keydown', (e) => {
      if (e && e.key === 'Escape' && window.isAppGlobalFullscreen()) {
        window.exitAllAppFullscreen();
      }
    });
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', () => {
        ensureStyles();
        ensureFloatBar();
      });
    } else {
      ensureStyles();
      ensureFloatBar();
    }
  }
})();
