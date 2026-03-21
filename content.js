/**
 * FocusShield — content.js
 * Content script chạy tại document_start, inject script vào page context
 * để override các API trước khi bất kỳ code nào của trang chạy.
 */

(async function () {
  'use strict';

  // Lấy trạng thái từ storage
  const result = await chrome.storage.local.get(['enabled', 'whitelist', 'stats']);
  const enabled = result.enabled !== false; // Mặc định bật
  const whitelist = result.whitelist || [];
  const stats = result.stats || { blocked: 0, sites: {} };

  // Kiểm tra whitelist
  const currentHost = window.location.hostname;
  const isWhitelisted = whitelist.some(domain => {
    if (domain.startsWith('*.')) {
      return currentHost.endsWith(domain.slice(1));
    }
    return currentHost === domain || currentHost.endsWith('.' + domain);
  });

  if (!enabled || isWhitelisted) {
    // Không inject nếu tắt hoặc trong whitelist
    return;
  }

  // ── Inject injected.js vào page context (WORLD: MAIN) ─────────────────────
  // Dùng script tag để chạy trong page context, không phải isolated context
  function injectScript(src) {
    const script = document.createElement('script');
    script.src = chrome.runtime.getURL(src);
    script.onload = function () {
      script.remove();
    };
    (document.head || document.documentElement).appendChild(script);
  }

  injectScript('injected.js');

  // ── Chặn thêm ở content script level (isolated context) ──────────────────
  
  // Lắng nghe message từ popup để toggle
  chrome.runtime.onMessage.addListener(function (msg, sender, sendResponse) {
    if (msg.action === 'getStatus') {
      sendResponse({
        enabled: enabled,
        host: currentHost,
        whitelisted: isWhitelisted
      });
    }
    if (msg.action === 'toggleSite') {
      // Reload để áp dụng thay đổi
      window.location.reload();
    }
  });

  // ── Track stats ───────────────────────────────────────────────────────────
  if (!stats.sites) stats.sites = {};
  if (!stats.sites[currentHost]) {
    stats.sites[currentHost] = { visits: 0, blocked: 0 };
  }
  stats.sites[currentHost].visits++;
  // Cập nhật blocked count khi có sự kiện bị chặn
  stats.blocked = (stats.blocked || 0) + 1;
  
  await chrome.storage.local.set({ stats });

  // ── Gửi thông báo cho background ─────────────────────────────────────────
  chrome.runtime.sendMessage({
    action: 'pageProtected',
    host: currentHost,
    timestamp: Date.now()
  }).catch(() => {}); // Ignore nếu background chưa sẵn sàng

})();
