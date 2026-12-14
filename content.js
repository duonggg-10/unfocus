/**
 * FocusShield — content.js (ISOLATED World)
 * Chỉ dùng để đồng bộ trạng thái & báo cáo thống kê cho background.
 * Việc inject bảo vệ chính đã chuyển sang chrome.scripting.registerContentScripts (MAIN world).
 */
(async function () {
  'use strict';

  const LOCKED_DOMAINS = ['olm.vn', 'lms.vnedu.vn'];
  const currentHost = (window.location.hostname || '').toLowerCase();

  const isExamLocked = LOCKED_DOMAINS.some(d => currentHost === d || currentHost.endsWith('.' + d));
  if (isExamLocked) {
    return;
  }

  const result = await chrome.storage.local.get(['enabled', 'whitelist']);
  const enabled = result.enabled !== false;
  const whitelist = result.whitelist || [];

  const isWhitelisted = whitelist.some(domain => {
    const clean = domain.replace(/^\*\./, '').trim().toLowerCase();
    return currentHost === clean || currentHost.endsWith('.' + clean);
  });

  if (!enabled || isWhitelisted) {
    return;
  }

  // Chỉ báo 1 lần ở top frame để thống kê chính xác
  if (window === window.top) {
    chrome.runtime.sendMessage({
      action: 'pageProtected',
      host: currentHost,
      timestamp: Date.now()
    }).catch(() => {});
  }
})();
