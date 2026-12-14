/**
 * FocusShield — injected.js (Hardened MAIN World)
 * Chống phát hiện: Visibility API, Focus/Blur, Fullscreen exit, Phím Win/OS/Alt,
 * Mouse leave, IdleDetector, Beacon tracking, Iframe bypass, và Function.toString check.
 */
(function () {
  'use strict';

  // ── 0. Khóa an toàn phòng thi (tự động tắt tuyệt đối) ───────────────────
  const LOCKED_DOMAINS = ['olm.vn', 'lms.vnedu.vn'];

  function isLockedDomain(hostname) {
    if (!hostname) return false;
    const h = hostname.toLowerCase();
    return LOCKED_DOMAINS.some(d => h === d || h.endsWith('.' + d));
  }

  if (isLockedDomain(location.hostname)) return;
  try {
    if (location.ancestorOrigins) {
      for (let i = 0; i < location.ancestorOrigins.length; i++) {
        const originHost = new URL(location.ancestorOrigins[i]).hostname;
        if (isLockedDomain(originHost)) return;
      }
    }
  } catch (_) {}

  // ── 1. Che dấu hàm override (Native toString spoofing) ────────────────────
  const nativeToString = Function.prototype.toString;
  const spoofedFnNames = new WeakMap();
  const patchedWindows = new WeakSet();

  function markNative(fn, name) {
    if (typeof fn === 'function') {
      spoofedFnNames.set(fn, `function ${name}() { [native code] }`);
    }
    return fn;
  }

  try {
    const toStringProxy = new Proxy(nativeToString, {
      apply(target, thisArg, args) {
        if (spoofedFnNames.has(thisArg)) {
          return spoofedFnNames.get(thisArg);
        }
        return Reflect.apply(target, thisArg, args);
      }
    });
    Function.prototype.toString = toStringProxy;
    markNative(toStringProxy, 'toString');
  } catch (_) {}

  // ── 2. Áp dụng bảo vệ cho một Window realm ────────────────────────────────
  function applyProtections(win) {
    if (!win || patchedWindows.has(win)) return;
    try {
      if (!win.Document || !win.EventTarget || !win.document) return;
    } catch (_) {
      return; // Cross-origin
    }
    patchedWindows.add(win);

    const doc = win.document;
    const docProto = win.Document.prototype;
    const winProto = win.Window ? win.Window.prototype : null;
    const elemProto = win.Element.prototype;
    const etProto = win.EventTarget.prototype;

    const realAddEventListener = etProto.addEventListener;
    const realRemoveEventListener = etProto.removeEventListener;
    const realDispatchEvent = etProto.dispatchEvent;

    // ── A. Page Visibility API & hasFocus() ─────────────────────────────────
    const visGetter = markNative(function () { return 'visible'; }, 'get visibilityState');
    const hidGetter = markNative(function () { return false; }, 'get hidden');
    const preGetter = markNative(function () { return false; }, 'get prerendering');

    const visProps = ['visibilityState', 'webkitVisibilityState', 'mozVisibilityState', 'msVisibilityState'];
    const hidProps = ['hidden', 'webkitHidden', 'mozHidden', 'msHidden'];

    for (const prop of visProps) {
      try {
        Object.defineProperty(docProto, prop, { get: visGetter, enumerable: true, configurable: true });
      } catch (_) {}
    }
    for (const prop of hidProps) {
      try {
        Object.defineProperty(docProto, prop, { get: hidGetter, enumerable: true, configurable: true });
      } catch (_) {}
    }
    try {
      Object.defineProperty(docProto, 'prerendering', { get: preGetter, enumerable: true, configurable: true });
    } catch (_) {}

    const fakeHasFocus = markNative(function () { return true; }, 'hasFocus');
    try {
      Object.defineProperty(docProto, 'hasFocus', {
        value: fakeHasFocus,
        writable: true,
        configurable: true
      });
    } catch (_) {}

    // ── B. Fullscreen Shield ────────────────────────────────────────────────
    let virtualFullscreenEl = null;
    let programmaticExit = false;

    const origFsElDesc = Object.getOwnPropertyDescriptor(docProto, 'fullscreenElement');
    const origWebkitFsElDesc = Object.getOwnPropertyDescriptor(docProto, 'webkitFullscreenElement');
    const origExitFs = docProto.exitFullscreen;
    const origWebkitExitFs = docProto.webkitExitFullscreen;
    const origReqFs = elemProto.requestFullscreen;
    const origWebkitReqFs = elemProto.webkitRequestFullscreen;

    function getRealFullscreenElement(d) {
      try {
        if (origFsElDesc && origFsElDesc.get) return origFsElDesc.get.call(d);
        if (origWebkitFsElDesc && origWebkitFsElDesc.get) return origWebkitFsElDesc.get.call(d);
      } catch (_) {}
      return null;
    }

    function getSpoofedFullscreenElement(d) {
      const real = getRealFullscreenElement(d);
      if (real) {
        virtualFullscreenEl = real;
        return real;
      }
      if (virtualFullscreenEl) {
        return virtualFullscreenEl.isConnected ? virtualFullscreenEl : d.documentElement;
      }
      return null;
    }

    if (typeof origReqFs === 'function') {
      const wrappedReqFs = markNative(function () {
        const self = this;
        const res = origReqFs.apply(self, arguments);
        if (res && typeof res.then === 'function') {
          return res.then(val => {
            virtualFullscreenEl = self;
            return val;
          });
        }
        virtualFullscreenEl = self;
        return res;
      }, 'requestFullscreen');
      try {
        Object.defineProperty(elemProto, 'requestFullscreen', { value: wrappedReqFs, writable: true, configurable: true });
      } catch (_) {}
    }

    if (typeof origWebkitReqFs === 'function') {
      const wrappedWebkitReqFs = markNative(function () {
        virtualFullscreenEl = this;
        return origWebkitReqFs.apply(this, arguments);
      }, 'webkitRequestFullscreen');
      try {
        Object.defineProperty(elemProto, 'webkitRequestFullscreen', { value: wrappedWebkitReqFs, writable: true, configurable: true });
      } catch (_) {}
    }

    function makeExitWrapper(origFn, name) {
      return markNative(function () {
        const wasVirtualOnly = !getRealFullscreenElement(this) && virtualFullscreenEl !== null;
        programmaticExit = true;
        virtualFullscreenEl = null;
        try {
          if (wasVirtualOnly) {
            // Người dùng đã thoát trước đó, giả lập thoát thành công và báo event cho trang
            setTimeout(() => {
              programmaticExit = false;
              try {
                realDispatchEvent.call(this, new win.Event('fullscreenchange', { bubbles: true }));
                realDispatchEvent.call(this, new win.Event('webkitfullscreenchange', { bubbles: true }));
              } catch (_) {}
            }, 0);
            return Promise.resolve();
          }
          const res = origFn.apply(this, arguments);
          if (res && typeof res.finally === 'function') {
            return res.finally(() => { programmaticExit = false; });
          }
          programmaticExit = false;
          return res;
        } catch (err) {
          programmaticExit = false;
          return Promise.resolve();
        }
      }, name);
    }

    if (typeof origExitFs === 'function') {
      try {
        Object.defineProperty(docProto, 'exitFullscreen', {
          value: makeExitWrapper(origExitFs, 'exitFullscreen'),
                              writable: true,
                              configurable: true
        });
      } catch (_) {}
    }
    if (typeof origWebkitExitFs === 'function') {
      try {
        Object.defineProperty(docProto, 'webkitExitFullscreen', {
          value: makeExitWrapper(origWebkitExitFs, 'webkitExitFullscreen'),
                              writable: true,
                              configurable: true
        });
      } catch (_) {}
    }

    const fsElGetter = markNative(function () {
      return getSpoofedFullscreenElement(this);
    }, 'get fullscreenElement');

    const fsBoolGetter = markNative(function () {
      return Boolean(getSpoofedFullscreenElement(this));
    }, 'get fullscreen');

    const fsEnabledGetter = markNative(function () { return true; }, 'get fullscreenEnabled');

    for (const p of ['fullscreenElement', 'webkitFullscreenElement', 'mozFullScreenElement', 'msFullscreenElement']) {
      try {
        Object.defineProperty(docProto, p, { get: fsElGetter, enumerable: true, configurable: true });
      } catch (_) {}
    }
    for (const p of ['fullscreen', 'webkitIsFullScreen', 'mozFullScreen']) {
      try {
        Object.defineProperty(docProto, p, { get: fsBoolGetter, enumerable: true, configurable: true });
      } catch (_) {}
    }
    for (const p of ['fullscreenEnabled', 'webkitFullscreenEnabled']) {
      try {
        Object.defineProperty(docProto, p, { get: fsEnabledGetter, enumerable: true, configurable: true });
      } catch (_) {}
    }

    // Spoof window.matchMedia('(display-mode: fullscreen)') khi đang virtual fullscreen
    if (typeof win.matchMedia === 'function') {
      const origMatchMedia = win.matchMedia.bind(win);
      const wrappedMatchMedia = markNative(function (query) {
        const mql = origMatchMedia(query);
        if (typeof query === 'string' && /display-mode\s*:\s*fullscreen/i.test(query)) {
          return new Proxy(mql, {
            get(target, prop) {
              if (prop === 'matches') {
                return Boolean(virtualFullscreenEl) || target.matches;
              }
              const val = Reflect.get(target, prop, target);
              return typeof val === 'function' ? val.bind(target) : val;
            }
          });
        }
        return mql;
      }, 'matchMedia');
      try {
        Object.defineProperty(win, 'matchMedia', { value: wrappedMatchMedia, writable: true, configurable: true });
      } catch (_) {}
    }

    // Spoof kích thước cửa sổ ngoài khi đang virtual fullscreen
    const sizeOverrides = {
      outerWidth: () => win.screen.width,
 outerHeight: () => win.screen.height,
 screenX: () => 0,
 screenY: () => 0,
 screenLeft: () => 0,
 screenTop: () => 0
    };
    for (const [prop, fsValFn] of Object.entries(sizeOverrides)) {
      const desc = Object.getOwnPropertyDescriptor(win, prop) || (winProto && Object.getOwnPropertyDescriptor(winProto, prop));
      if (desc && desc.get && desc.configurable) {
        const origGet = desc.get;
        const getter = markNative(function () {
          if (virtualFullscreenEl !== null) return fsValFn();
          return origGet.call(this);
        }, `get ${prop}`);
        try {
          Object.defineProperty(win, prop, { get: getter, configurable: true, enumerable: true });
        } catch (_) {}
      }
    }

    // Vô hiệu hóa navigator.keyboard.lock (để Esc luôn thoát được mà trang tưởng đã lock)
    try {
      if (win.navigator && win.navigator.keyboard && typeof win.navigator.keyboard.lock === 'function') {
        const fakeLock = markNative(function () { return Promise.resolve(); }, 'lock');
        Object.defineProperty(win.navigator.keyboard, 'lock', {
          value: fakeLock,
          writable: true,
          configurable: true
        });
      }
    } catch (_) {}

    // ── C. Chặn phím Win / Meta / OS / Alt / PrintScreen ────────────────────
    try {
      const kbdProto = win.KeyboardEvent && win.KeyboardEvent.prototype;
      if (kbdProto) {
        const metaGetter = markNative(function () { return false; }, 'get metaKey');
        Object.defineProperty(kbdProto, 'metaKey', { get: metaGetter, configurable: true, enumerable: true });

        const origGetMod = kbdProto.getModifierState;
        if (typeof origGetMod === 'function') {
          const fakeGetMod = markNative(function (keyArg) {
            if (keyArg === 'Meta' || keyArg === 'OS' || keyArg === 'Super') return false;
            return origGetMod.call(this, keyArg);
          }, 'getModifierState');
          Object.defineProperty(kbdProto, 'getModifierState', {
            value: fakeGetMod,
            writable: true,
            configurable: true
          });
        }
      }
    } catch (_) {}

    function isBlockedSystemKey(e) {
      const key = e.key;
      const code = e.code;

      // Phím Windows / Command / Super
      if (
        key === 'Meta' || key === 'OS' || key === 'Super' ||
        code === 'MetaLeft' || code === 'MetaRight' ||
        code === 'OSLeft' || code === 'OSRight' ||
        e.metaKey
      ) {
        return true;
      }

      // Phím chụp màn hình
      if (key === 'PrintScreen' || code === 'PrintScreen') {
        return true;
      }

      // Phím Alt (tránh chặn AltGr = Ctrl+Alt khi gõ ký tự)
      if (!e.ctrlKey && (key === 'Alt' || code === 'AltLeft' || code === 'AltRight')) {
        return true;
      }

      // Tổ hợp Alt+Tab, Alt+Escape, Alt+F4
      if (e.altKey && (key === 'Tab' || key === 'Escape' || key === 'F4')) {
        return true;
      }

      // Chặn Escape bị phát hiện khi người dùng dùng Esc để thoát fullscreen ảo
      if (virtualFullscreenEl !== null && (key === 'Escape' || code === 'Escape')) {
        return true;
      }

      return false;
    }

    // ── D. Capture-Phase Firewall (tuyến phòng thủ cuối trên window/doc) ────
    const blockAlwaysDocEvents = new Set([
      'visibilitychange', 'webkitvisibilitychange', 'mozvisibilitychange', 'msvisibilitychange',
      'prerenderingchange', 'freeze', 'resume'
    ]);

    const blockAlwaysWinEvents = new Set([
      'visibilitychange', 'webkitvisibilitychange', 'mozvisibilitychange', 'msvisibilitychange',
      'pagehide', 'pageshow', 'freeze', 'resume'
    ]);

    const blockViewportFocusEvents = new Set(['blur', 'focus', 'focusin', 'focusout']);

    function captureGuard(e) {
      const type = (e.type || '').toLowerCase();

      if (blockAlwaysDocEvents.has(type)) {
        e.stopImmediatePropagation();
        return;
      }

      if (type === 'pagehide' || type === 'pageshow') {
        e.stopImmediatePropagation();
        return;
      }

      if (blockViewportFocusEvents.has(type)) {
        if (e.target === win || e.target === doc) {
          e.stopImmediatePropagation();
        }
        return;
      }

      // Chặn phát hiện chuột rời khỏi cửa sổ trình duyệt
      if (type === 'mouseleave' && (e.target === doc || e.target === doc.documentElement || e.target === win)) {
        e.stopImmediatePropagation();
        return;
      }
      if (type === 'mouseout' && !e.relatedTarget) {
        e.stopImmediatePropagation();
        return;
      }

      // Fullscreen change firewall
      if (type === 'fullscreenchange' || type === 'webkitfullscreenchange' || type === 'mozfullscreenchange' || type === 'msfullscreenchange') {
        const realEl = getRealFullscreenElement(doc);
        if (realEl) {
          virtualFullscreenEl = realEl;
        } else if (!programmaticExit && virtualFullscreenEl !== null) {
          e.stopImmediatePropagation();
        }
        return;
      }

      if (type === 'fullscreenerror' || type === 'webkitfullscreenerror') {
        if (virtualFullscreenEl !== null) {
          e.stopImmediatePropagation();
        }
        return;
      }

      // Chặn resize lộ thoát fullscreen
      if (type === 'resize' && virtualFullscreenEl !== null && !getRealFullscreenElement(doc)) {
        e.stopImmediatePropagation();
        return;
      }

      // Chặn phím hệ thống
      if (type === 'keydown' || type === 'keyup' || type === 'keypress') {
        if (isBlockedSystemKey(e)) {
          e.stopImmediatePropagation();
        }
      }
    }

    const captureEvents = [
      'visibilitychange', 'webkitvisibilitychange', 'mozvisibilitychange', 'msvisibilitychange',
      'prerenderingchange', 'freeze', 'resume', 'pagehide', 'pageshow',
      'blur', 'focus', 'focusin', 'focusout',
      'mouseleave', 'mouseout',
      'fullscreenchange', 'webkitfullscreenchange', 'mozfullscreenchange', 'MSFullscreenChange',
      'fullscreenerror', 'webkitfullscreenerror',
      'resize',
      'keydown', 'keyup', 'keypress'
    ];

    for (const evtName of captureEvents) {
      realAddEventListener.call(win, evtName, captureGuard, true);
      realAddEventListener.call(doc, evtName, captureGuard, true);
    }

    // ── E. Intercept addEventListener & dispatchEvent ───────────────────────
    const wrappedAddEventListener = markNative(function (type, listener, options) {
      const lowerType = typeof type === 'string' ? type.toLowerCase() : '';

      if (this === doc && (blockAlwaysDocEvents.has(lowerType) || lowerType === 'mouseleave')) {
        return;
      }
      if (this === win && (blockAlwaysWinEvents.has(lowerType) || blockViewportFocusEvents.has(lowerType))) {
        return;
      }
      if (this === doc && blockViewportFocusEvents.has(lowerType)) {
        // Chỉ chặn focus/blur gắn trực tiếp lên document nếu không dùng capture cho input
        const useCapture = typeof options === 'boolean' ? options : Boolean(options && options.capture);
        if (!useCapture || lowerType === 'blur' || lowerType === 'focus') {
          return;
        }
      }

      return realAddEventListener.call(this, type, listener, options);
    }, 'addEventListener');

    const wrappedRemoveEventListener = markNative(function (type, listener, options) {
      return realRemoveEventListener.call(this, type, listener, options);
    }, 'removeEventListener');

    const wrappedDispatchEvent = markNative(function (event) {
      const lowerType = event && event.type ? event.type.toLowerCase() : '';
      if (this === doc && blockAlwaysDocEvents.has(lowerType)) return false;
      if (this === win && (blockAlwaysWinEvents.has(lowerType) || blockViewportFocusEvents.has(lowerType))) return false;
      return realDispatchEvent.call(this, event);
    }, 'dispatchEvent');

    try {
      etProto.addEventListener = wrappedAddEventListener;
      etProto.removeEventListener = wrappedRemoveEventListener;
      etProto.dispatchEvent = wrappedDispatchEvent;
    } catch (_) {}

    // ── F. Nuốt on* property setters trên document & window ────────────────
    const docOnProps = [
      'onvisibilitychange', 'onwebkitvisibilitychange', 'onmozvisibilitychange', 'onmsvisibilitychange',
      'onmouseleave', 'onfreeze', 'onresume'
    ];
    for (const prop of docOnProps) {
      try {
        Object.defineProperty(doc, prop, {
          get: markNative(() => null, `get ${prop}`),
                              set: markNative(() => {}, `set ${prop}`),
                              configurable: true,
                              enumerable: true
        });
      } catch (_) {}
    }

    const winOnProps = ['onblur', 'onfocus', 'onfocusin', 'onfocusout', 'onpagehide', 'onpageshow', 'onmouseleave'];
    for (const prop of winOnProps) {
      try {
        Object.defineProperty(win, prop, {
          get: markNative(() => null, `get ${prop}`),
                              set: markNative(() => {}, `set ${prop}`),
                              configurable: true,
                              enumerable: true
        });
      } catch (_) {}
    }

    // ── G. Lọc Beacon API & vô hiệu hóa IdleDetector ───────────────────────
    if (win.navigator && typeof win.navigator.sendBeacon === 'function') {
      const realSendBeacon = win.navigator.sendBeacon.bind(win.navigator);
      const trackingPatterns = [
        /analytics/i, /tracking/i, /telemetry/i, /beacon/i,
        /ping/i, /collect/i, /stats/i, /log/i, /event/i,
        /google-analytics/i, /gtag/i, /mixpanel/i,
        /amplitude/i, /segment\.(io|com)/i, /hotjar/i, /proctor/i
      ];
      const wrappedSendBeacon = markNative(function (url, data) {
        if (typeof url === 'string' && trackingPatterns.some(p => p.test(url))) {
          return true;
        }
        return realSendBeacon(url, data);
      }, 'sendBeacon');

      try {
        Object.defineProperty(win.navigator, 'sendBeacon', {
          value: wrappedSendBeacon,
          writable: true,
          configurable: true
        });
      } catch (_) {}
    }

    if ('IdleDetector' in win) {
      try {
        class FakeIdleDetector extends win.EventTarget {
          constructor() {
            super();
            this.userState = 'active';
            this.screenState = 'unlocked';
          }
          static requestPermission() { return Promise.resolve('granted'); }
          start() { return Promise.resolve(); }
        }
        Object.defineProperty(win, 'IdleDetector', {
          value: FakeIdleDetector,
          writable: true,
          configurable: true
        });
      } catch (_) {}
    }

    // ── H. Vá đồng bộ Iframe about:blank để chống lấy API gốc từ iframe ─────
    if (win.HTMLIFrameElement && win.HTMLIFrameElement.prototype) {
      const iframeProto = win.HTMLIFrameElement.prototype;
      const cwDesc = Object.getOwnPropertyDescriptor(iframeProto, 'contentWindow');
      const cdDesc = Object.getOwnPropertyDescriptor(iframeProto, 'contentDocument');

      if (cwDesc && cwDesc.get && cwDesc.configurable) {
        const origCwGet = cwDesc.get;
        Object.defineProperty(iframeProto, 'contentWindow', {
          get: markNative(function () {
            const childWin = origCwGet.call(this);
            if (childWin) applyProtections(childWin);
            return childWin;
          }, 'get contentWindow'),
          configurable: true,
          enumerable: true
        });
      }

      if (cdDesc && cdDesc.get && cdDesc.configurable) {
        const origCdGet = cdDesc.get;
        Object.defineProperty(iframeProto, 'contentDocument', {
          get: markNative(function () {
            const childDoc = origCdGet.call(this);
            if (childDoc && childDoc.defaultView) applyProtections(childDoc.defaultView);
            return childDoc;
          }, 'get contentDocument'),
          configurable: true,
          enumerable: true
        });
      }
    }
  }

  applyProtections(window);
})();
