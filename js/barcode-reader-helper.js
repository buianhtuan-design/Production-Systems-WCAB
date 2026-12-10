/* ==========================================================================
 * AJAX PROPLAN MES — HARDWARE BARCODE / 2D QR READER ENGINE (MACOS / WIN / BT)
 * --------------------------------------------------------------------------
 * - Hỗ trợ đầy đủ súng quét USB HID Keyboard (VD: USBKey Module, Honeywell,
 *   Zebra, Syble, Newland, Sunlux...) và súng Bluetooth HID trên MacBook / PC.
 * - KHÔNG can thiệp/nhân đôi ký tự khi ô input đang focus; hỗ trợ trọn vẹn
 *   Enter / NumpadEnter / Tab và tự động nhận mã sau 260ms nếu súng không gửi
 *   phím Enter cuối chuỗi.
 * - Hỗ trợ Global HID Keyboard Wedge ngay cả khi con trỏ chưa bấm vào ô nhập
 *   (tự động fallback từ KeyboardEvent.code khi bộ gõ macOS trả về 'Process').
 * ========================================================================== */

(function () {
  'use strict';

  const SHIFT_DIGIT_MAP = {
    Digit1: '!', Digit2: '@', Digit3: '#', Digit4: '$', Digit5: '%',
    Digit6: '^', Digit7: '&', Digit8: '*', Digit9: '(', Digit0: ')'
  };

  const PUNCT_MAP = {
    Minus: ['-', '_'],
    Equal: ['=', '+'],
    BracketLeft: ['[', '{'],
    BracketRight: [']', '}'],
    Backslash: ['\\', '|'],
    Semicolon: [';', ':'],
    Quote: ["'", '"'],
    Comma: [',', '<'],
    Period: ['.', '>'],
    Slash: ['/', '?'],
    Backquote: ['`', '~'],
    Space: [' ', ' '],
    NumpadAdd: ['+', '+'],
    NumpadSubtract: ['-', '-'],
    NumpadMultiply: ['*', '*'],
    NumpadDivide: ['/', '/'],
    NumpadDecimal: ['.', '.']
  };

  function isSubmitKey(e) {
    if (!e) return false;
    return (
      e.key === 'Enter' ||
      e.code === 'Enter' ||
      e.code === 'NumpadEnter' ||
      e.keyCode === 13 ||
      e.which === 13 ||
      e.key === 'Tab' ||
      e.code === 'Tab' ||
      e.keyCode === 9
    );
  }

  function decodeKeyEventToAscii(e) {
    if (!e || e.ctrlKey || e.metaKey || e.altKey) return '';
    // Ưu tiên e.key khi là ký tự đơn hợp lệ (giữ đúng Shift/CapsLock/layout thực tế)
    if (e.key && e.key.length === 1 && e.key !== 'Process') {
      return e.key;
    }
    // Fallback khi bộ gõ Tiếng Việt (macOS Telex / EVKey / Unikey) trả về e.key === 'Process'
    const code = e.code || '';
    const shift = !!e.shiftKey;
    const caps = typeof e.getModifierState === 'function' ? !!e.getModifierState('CapsLock') : false;

    if (/^Key[A-Z]$/.test(code)) {
      const ch = code.slice(3);
      return (shift !== caps) ? ch.toUpperCase() : ch.toLowerCase();
    }
    if (/^Digit[0-9]$/.test(code)) {
      return shift ? (SHIFT_DIGIT_MAP[code] || code.slice(5)) : code.slice(5);
    }
    if (/^Numpad[0-9]$/.test(code)) {
      return code.slice(6);
    }
    if (PUNCT_MAP[code]) {
      return shift ? PUNCT_MAP[code][1] : PUNCT_MAP[code][0];
    }
    return '';
  }

  function cleanScannedCode(raw) {
    return String(raw == null ? '' : raw).replace(/[\r\n\t\u0000-\u001F]+/g, '').trim();
  }

  /**
   * Tạo 1 controller độc lập cho mỗi màn hình (Product History / Material Mgmt)
   */
  function createController(config) {
    const state = {
      autoTimer: null,
      lastKeyTs: 0,
      fastCharCount: 0,
      globalBuffer: '',
      globalLastTs: 0,
      globalAutoTimer: null
    };

    function clearTimers() {
      if (state.autoTimer) {
        clearTimeout(state.autoTimer);
        state.autoTimer = null;
      }
      if (state.globalAutoTimer) {
        clearTimeout(state.globalAutoTimer);
        state.globalAutoTimer = null;
      }
    }

    function updateLiveEcho(text) {
      if (typeof config.onLiveEcho === 'function') {
        config.onLiveEcho(text);
      }
    }

    function submitNow(rawVal) {
      clearTimers();
      state.fastCharCount = 0;
      state.globalBuffer = '';
      const cleaned = cleanScannedCode(rawVal);
      const inp = config.getInputEl ? config.getInputEl() : null;
      if (inp) inp.value = '';
      updateLiveEcho('');
      if (cleaned && typeof config.onSubmit === 'function') {
        config.onSubmit(cleaned);
      }
    }

    function scheduleAutoSubmitFromInput() {
      if (state.autoTimer) clearTimeout(state.autoTimer);
      state.autoTimer = setTimeout(() => {
        state.autoTimer = null;
        const inp = config.getInputEl ? config.getInputEl() : null;
        if (!inp) return;
        const cleaned = cleanScannedCode(inp.value);
        if (cleaned.length >= 4 && state.fastCharCount >= 3) {
          submitNow(cleaned);
        }
      }, 260);
    }

    // Khi ô input đang focus: chỉ bắt phím kết thúc (Enter/NumpadEnter/Tab),
    // để trình duyệt tự nhập ký tự chuẩn 100% không bao giờ bị nhân đôi!
    function handleInputKeyDown(e, inputEl) {
      if (!e || !inputEl) return;
      if (isSubmitKey(e)) {
        e.preventDefault();
        e.stopPropagation();
        if (e.isComposing) {
          setTimeout(() => submitNow(inputEl.value), 25);
        } else {
          submitNow(inputEl.value);
        }
      }
    }

    function handleInputTyping(val) {
      const now = Date.now();
      if (now - state.lastKeyTs < 150) {
        state.fastCharCount++;
      } else {
        state.fastCharCount = 1;
      }
      state.lastKeyTs = now;
      updateLiveEcho(val);
      scheduleAutoSubmitFromInput();
    }

    // Global HID Keyboard Wedge: chỉ hoạt động khi KHÔNG focus vào bất kỳ ô nhập liệu nào
    function handleGlobalKeyDown(e) {
      if (typeof config.isActive !== 'function' || !config.isActive()) return;
      const inp = config.getInputEl ? config.getInputEl() : null;
      const active = document.activeElement;
      if (inp && active === inp) return;

      if (active && (
        active.tagName === 'INPUT' ||
        active.tagName === 'TEXTAREA' ||
        active.tagName === 'SELECT' ||
        active.isContentEditable
      )) {
        return;
      }

      const now = Date.now();
      if (isSubmitKey(e)) {
        if (state.globalBuffer.length >= 3 && (now - state.globalLastTs < 450)) {
          e.preventDefault();
          e.stopPropagation();
          const code = state.globalBuffer;
          submitNow(code);
        } else {
          state.globalBuffer = '';
          updateLiveEcho('');
        }
        return;
      }

      const ch = decodeKeyEventToAscii(e);
      if (!ch) return;

      if (now - state.globalLastTs > 350) {
        state.globalBuffer = '';
      }
      state.globalBuffer += ch;
      state.globalLastTs = now;

      if (inp) {
        inp.value = state.globalBuffer;
      }
      updateLiveEcho(state.globalBuffer);

      if (state.globalAutoTimer) clearTimeout(state.globalAutoTimer);
      state.globalAutoTimer = setTimeout(() => {
        state.globalAutoTimer = null;
        const cleaned = cleanScannedCode(state.globalBuffer);
        if (cleaned.length >= 4) {
          submitNow(cleaned);
        }
      }, 300);
    }

    return {
      state,
      handleInputKeyDown,
      handleInputTyping,
      handleGlobalKeyDown,
      submitNow,
      clearTimers
    };
  }

  window.AjaxBarcodeReaderHelper = {
    isSubmitKey,
    decodeKeyEventToAscii,
    cleanScannedCode,
    createController
  };
})();
