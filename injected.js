/**
 * FocusShield — injected.js
 * Chạy trong page context để override trực tiếp các API gốc.
 * Chặn: Page Visibility API, document.hasFocus(), window focus/blur events,
 *        visibilitychange events, Beacon API khi mất focus, và hơn thế nữa.
 */
(function () {
  'use strict';

  // ─── Kiểm tra trạng thái bật/tắt ──────────────────────────────────────────
  const STORAGE_KEY = '__focusShieldEnabled__';
  
  function isEnabled() {
    try {
      return window.__focusShieldEnabled__ !== false;
    } catch(e) {
      return true;
    }
  }

  // ─── 1. Page Visibility API ────────────────────────────────────────────────
  // Luôn báo trang đang "visible" và "focused"
  
  const visibilityDescriptor = {
    get: function () {
      if (!isEnabled()) return document._realVisibilityState || 'visible';
      return 'visible';
    },
    enumerable: true,
    configurable: true
  };

  const hiddenDescriptor = {
    get: function () {
      if (!isEnabled()) return document._realHidden || false;
      return false;
    },
    enumerable: true,
    configurable: true
  };

  try {
    Object.defineProperty(document, 'visibilityState', visibilityDescriptor);
    Object.defineProperty(document, 'hidden', hiddenDescriptor);
    // Webkit prefix
    Object.defineProperty(document, 'webkitVisibilityState', visibilityDescriptor);
    Object.defineProperty(document, 'webkitHidden', hiddenDescriptor);
    // Mozilla prefix (legacy)
    Object.defineProperty(document, 'mozVisibilityState', visibilityDescriptor);
    Object.defineProperty(document, 'mozHidden', hiddenDescriptor);
    // MS prefix (legacy IE)
    Object.defineProperty(document, 'msVisibilityState', visibilityDescriptor);
    Object.defineProperty(document, 'msHidden', hiddenDescriptor);
  } catch (e) {
    console.warn('[FocusShield] Could not override visibility properties:', e);
  }

  // ─── 2. document.hasFocus() ────────────────────────────────────────────────
  try {
    const _realHasFocus = document.hasFocus.bind(document);
    Object.defineProperty(document, 'hasFocus', {
      value: function () {
        if (!isEnabled()) return _realHasFocus();
        return true;
      },
      writable: true,
      configurable: true
    });
  } catch (e) {}

  // ─── 3. Chặn visibilitychange events ──────────────────────────────────────
  // Intercept addEventListener để nuốt các listener visibilitychange

  const _realAddEventListener = EventTarget.prototype.addEventListener;
  const _realRemoveEventListener = EventTarget.prototype.removeEventListener;
  
  const blockedDocumentEvents = new Set([
    'visibilitychange',
    'webkitvisibilitychange',
    'mozvisibilitychange',
    'msvisibilitychange'
  ]);

  const blockedWindowEvents = new Set([
    'blur',
    'focus',
    'focusin',
    'focusout',
    'pagehide',
    'pageshow'
  ]);

  // Lưu các listener bị chặn để có thể gỡ bỏ đúng cách
  const blockedListeners = new WeakMap();

  EventTarget.prototype.addEventListener = function (type, listener, options) {
    if (!isEnabled()) {
      return _realAddEventListener.call(this, type, listener, options);
    }

    const lowerType = typeof type === 'string' ? type.toLowerCase() : type;

    // Chặn visibilitychange trên document
    if (this === document && blockedDocumentEvents.has(lowerType)) {
      _storeBlocked(this, type, listener);
      return; // Nuốt event listener
    }

    // Chặn blur/focus trên window
    if (this === window && blockedWindowEvents.has(lowerType)) {
      _storeBlocked(this, type, listener);
      return; // Nuốt event listener
    }

    return _realAddEventListener.call(this, type, listener, options);
  };

  EventTarget.prototype.removeEventListener = function (type, listener, options) {
    // Thực hiện remove bình thường (không có gì để remove vì đã bị chặn)
    return _realRemoveEventListener.call(this, type, listener, options);
  };

  function _storeBlocked(target, type, listener) {
    if (!blockedListeners.has(target)) {
      blockedListeners.set(target, []);
    }
    blockedListeners.get(target).push({ type, listener });
  }

  // ─── 4. Chặn document.onvisibilitychange property setters ─────────────────
  const visChangeProps = [
    'onvisibilitychange', 'onwebkitvisibilitychange',
    'onmozvisibilitychange', 'onmsvisibilitychange'
  ];

  visChangeProps.forEach(prop => {
    try {
      Object.defineProperty(document, prop, {
        get: function () { return null; },
        set: function (fn) {
          if (!isEnabled()) {
            document['__real_' + prop] = fn;
          }
          // Nuốt setter khi enabled
        },
        configurable: true,
        enumerable: true
      });
    } catch (e) {}
  });

  // ─── 5. Chặn window.onblur / window.onfocus ────────────────────────────────
  const focusProps = ['onblur', 'onfocus', 'onfocusin', 'onfocusout', 'onpagehide', 'onpageshow'];
  
  focusProps.forEach(prop => {
    try {
      Object.defineProperty(window, prop, {
        get: function () { return null; },
        set: function (fn) {
          if (!isEnabled()) {
            window['__real_' + prop] = fn;
          }
          // Nuốt setter khi enabled
        },
        configurable: true,
        enumerable: true
      });
    } catch (e) {}
  });

  // ─── 6. Intercept dispatchEvent ────────────────────────────────────────────
  const _realDispatch = EventTarget.prototype.dispatchEvent;
  
  EventTarget.prototype.dispatchEvent = function (event) {
    if (!isEnabled()) return _realDispatch.call(this, event);

    const type = event.type ? event.type.toLowerCase() : '';
    
    if (this === document && blockedDocumentEvents.has(type)) {
      return false; // Chặn dispatch
    }
    if (this === window && blockedWindowEvents.has(type)) {
      return false; // Chặn dispatch
    }

    return _realDispatch.call(this, event);
  };

  // ─── 7. Beacon API — chặn gửi data khi rời trang ──────────────────────────
  // Một số trang dùng sendBeacon trong visibilitychange/pagehide để track
  const _realSendBeacon = navigator.sendBeacon ? navigator.sendBeacon.bind(navigator) : null;
  
  if (_realSendBeacon) {
    let _beaconEnabled = false; // Mặc định chặn beacon khi mất focus
    
    // Cho phép beacon bình thường, nhưng theo dõi context
    Object.defineProperty(navigator, 'sendBeacon', {
      value: function (url, data) {
        if (!isEnabled()) return _realSendBeacon(url, data);
        
        // Phân tích URL để phát hiện các tracking beacon phổ biến
        const trackingPatterns = [
          /analytics/i, /tracking/i, /telemetry/i, /beacon/i,
          /ping/i, /collect/i, /stats/i, /log/i, /event/i,
          /google-analytics/i, /ga\.js/i, /gtag/i, /mixpanel/i,
          /amplitude/i, /segment\.io/i, /hotjar/i
        ];
        
        const isTracking = trackingPatterns.some(p => p.test(url));
        if (isTracking) {
          console.debug('[FocusShield] Blocked tracking beacon to:', url);
          return true; // Fake success
        }
        
        return _realSendBeacon(url, data);
      },
      writable: true,
      configurable: true
    });
  }

  // ─── 8. Intersection Observer — ngăn chặn visibility tracking ─────────────
  // Một số trang dùng IntersectionObserver để biết element có visible không
  // (liên quan gián tiếp đến focus tracking)
  const _realIntersectionObserver = window.IntersectionObserver;
  
  if (_realIntersectionObserver) {
    // Không override hoàn toàn nhưng đảm bảo entries luôn báo "visible"
    // vì đây cũng được dùng cho layout hợp lệ
    // Chỉ ghi log để debug, không chặn vì có thể ảnh hưởng layout
  }

  // ─── 9. requestAnimationFrame & Performance API spoofing ──────────────────
  // Một số tracker dùng rAF để phát hiện tab bị ẩn (rAF dừng khi tab ẩn)
  // Chúng ta không override rAF vì sẽ ảnh hưởng animation
  // Nhưng override performance.now() để ổn định

  // ─── 10. document.timeline (AnimationTimeline) ────────────────────────────
  // Một số trang check timeline.currentTime để phát hiện tab switch

  // ─── 11. Battery API — ngăn fingerprinting gián tiếp ─────────────────────
  // Battery status thay đổi nhanh khi tab bị ẩn do throttling
  
  // ─── 12. History & Popstate ───────────────────────────────────────────────
  // Không chặn vì cần thiết cho navigation

  // ─── 13. Network Information API ─────────────────────────────────────────
  // Không liên quan trực tiếp

  // ─── Expose toggle API cho extension ──────────────────────────────────────
  window.__focusShieldEnabled__ = true;
  
  Object.defineProperty(window, '__focusShieldToggle__', {
    set: function(val) {
      window.__focusShieldEnabled__ = val;
    },
    get: function() {
      return window.__focusShieldEnabled__;
    },
    configurable: true
  });

  console.debug(
    '%c[FocusShield] %cActive — Tab focus tracking blocked',
    'color: #00ff88; font-weight: bold',
    'color: #aaa'
  );

})();
