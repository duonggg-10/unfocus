/**
 * FocusShield — background.js
 * Service worker xử lý events, cập nhật icon, và quản lý state.
 */

'use strict';

// ── Khởi tạo default settings ─────────────────────────────────────────────
chrome.runtime.onInstalled.addListener(async () => {
  const existing = await chrome.storage.local.get(['enabled', 'whitelist', 'stats', 'log']);
  
  if (existing.enabled === undefined) {
    await chrome.storage.local.set({
      enabled: true,
      whitelist: [],
      stats: { blocked: 0, sites: {}, startDate: Date.now() },
      log: []
    });
  }

  console.log('[FocusShield] Extension installed/updated');
});

// ── Lắng nghe messages từ content scripts & popup ─────────────────────────
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg.action === 'pageProtected') {
    updateBadge(sender.tab?.id, true);
    logEvent(msg.host, sender.tab?.id);
    sendResponse({ ok: true });
  }
  
  if (msg.action === 'getStats') {
    chrome.storage.local.get(['stats', 'log']).then(result => {
      sendResponse(result);
    });
    return true; // async
  }

  if (msg.action === 'clearStats') {
    chrome.storage.local.set({
      stats: { blocked: 0, sites: {}, startDate: Date.now() },
      log: []
    }).then(() => sendResponse({ ok: true }));
    return true;
  }
});

// ── Cập nhật badge ────────────────────────────────────────────────────────
function updateBadge(tabId, active) {
  if (!tabId) return;
  
  chrome.action.setBadgeText({
    tabId,
    text: active ? 'ON' : ''
  });
  
  chrome.action.setBadgeBackgroundColor({
    tabId,
    color: active ? '#00cc66' : '#666666'
  });
}

// ── Log events ────────────────────────────────────────────────────────────
async function logEvent(host, tabId) {
  const result = await chrome.storage.local.get(['log', 'stats']);
  const log = result.log || [];
  const stats = result.stats || { blocked: 0, sites: {} };
  
  // Thêm vào log (giữ tối đa 100 entries)
  log.unshift({
    host,
    tabId,
    time: Date.now()
  });
  
  if (log.length > 100) log.length = 100;
  
  // Cập nhật stats
  stats.blocked = (stats.blocked || 0) + 1;
  if (!stats.sites) stats.sites = {};
  if (!stats.sites[host]) stats.sites[host] = { visits: 0, protected: 0 };
  stats.sites[host].protected = (stats.sites[host].protected || 0) + 1;
  
  await chrome.storage.local.set({ log, stats });
}

// ── Xử lý khi tab thay đổi ────────────────────────────────────────────────
chrome.tabs.onUpdated.addListener(async (tabId, changeInfo, tab) => {
  if (changeInfo.status === 'loading') {
    const result = await chrome.storage.local.get('enabled');
    if (result.enabled !== false) {
      chrome.action.setBadgeText({ tabId, text: '...' });
      chrome.action.setBadgeBackgroundColor({ tabId, color: '#ffaa00' });
    }
  }
});
