/**
 * FocusShield — background.js
 * Service worker quản lý dynamic MAIN-world script, stats và khóa an toàn phòng thi.
 */
'use strict';

const MAIN_SCRIPT_ID = 'focusshield-main-world';

// Tên miền bắt buộc vô hiệu hóa (an toàn phòng thi)
const LOCKED_EXCLUDED_DOMAINS = ['olm.vn', 'lms.vnedu.vn'];
const LOCKED_EXCLUDE_MATCHES = [
  '*://olm.vn/*',
'*://*.olm.vn/*',
'*://lms.vnedu.vn/*',
'*://*.lms.vnedu.vn/*'
];

let syncQueue = Promise.resolve();

function isLockedExamHost(host) {
  if (!host) return false;
  const h = host.toLowerCase();
  return LOCKED_EXCLUDED_DOMAINS.some(d => h === d || h.endsWith('.' + d));
}

function isIpAddress(host) {
  return /^\d{1,3}(\.\d{1,3}){3}$/.test(host) || host.includes(':');
}

function domainToMatchPatterns(entry) {
  if (!entry || typeof entry !== 'string') return [];
  const clean = entry.replace(/^\*\./, '').trim().toLowerCase();
  if (!clean || !/^[a-z0-9.-]+$/.test(clean)) return [];
  if (isIpAddress(clean)) {
    return [`*://${clean}/*`];
  }
  return [`*://${clean}/*`, `*://*.${clean}/*`];
}

function buildExcludeMatches(whitelist = []) {
  const set = new Set(LOCKED_EXCLUDE_MATCHES);
  for (const item of whitelist) {
    for (const pat of domainToMatchPatterns(item)) {
      set.add(pat);
    }
  }
  return Array.from(set);
}

async function syncMainContentScript() {
  const { enabled, whitelist } = await chrome.storage.local.get(['enabled', 'whitelist']);
  const isEnabled = enabled !== false;

  try {
    const existing = await chrome.scripting.getRegisteredContentScripts({ ids: [MAIN_SCRIPT_ID] });
    if (existing.length > 0) {
      await chrome.scripting.unregisterContentScripts({ ids: [MAIN_SCRIPT_ID] });
    }
  } catch (_) {}

  if (!isEnabled) {
    return;
  }

  const excludeMatches = buildExcludeMatches(whitelist || []);
  const scriptConfig = {
    id: MAIN_SCRIPT_ID,
    js: ['injected.js'],
    matches: ['<all_urls>'],
    excludeMatches,
    runAt: 'document_start',
    allFrames: true,
    world: 'MAIN',
    persistAcrossSessions: true
  };

  try {
    await chrome.scripting.registerContentScripts([
      { ...scriptConfig, matchOriginAsFallback: true }
    ]);
  } catch (_) {
    // Fallback cho trình duyệt cũ chưa hỗ trợ matchOriginAsFallback trên <all_urls>
    await chrome.scripting.registerContentScripts([scriptConfig]);
  }
}

function enqueueSync() {
  syncQueue = syncQueue.then(() => syncMainContentScript()).catch(err => {
    console.warn('[FocusShield] Sync script error:', err);
  });
  return syncQueue;
}

// ── Lifecycle ─────────────────────────────────────────────────────────────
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
  await enqueueSync();
});

chrome.runtime.onStartup.addListener(async () => {
  await enqueueSync();
});

chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'local' && (changes.enabled || changes.whitelist)) {
    enqueueSync();
  }
});

// ── Messaging ─────────────────────────────────────────────────────────────
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg.action === 'pageProtected') {
    if (isLockedExamHost(msg.host)) {
      updateBadge(sender.tab?.id, 'exam');
      sendResponse({ ok: false, reason: 'exam_locked' });
      return;
    }
    updateBadge(sender.tab?.id, 'on');
    logEvent(msg.host, sender.tab?.id);
    sendResponse({ ok: true });
    return;
  }

  if (msg.action === 'syncConfig') {
    enqueueSync().then(() => sendResponse({ ok: true }));
    return true;
  }

  if (msg.action === 'getStats') {
    chrome.storage.local.get(['stats', 'log']).then(sendResponse);
    return true;
  }

  if (msg.action === 'clearStats') {
    chrome.storage.local.set({
      stats: { blocked: 0, sites: {}, startDate: Date.now() },
                             log: []
    }).then(() => sendResponse({ ok: true }));
    return true;
  }
});

// ── Badge & Stats ─────────────────────────────────────────────────────────
function updateBadge(tabId, state) {
  if (!tabId) return;

  if (state === 'exam') {
    chrome.action.setBadgeText({ tabId, text: 'EXAM' });
    chrome.action.setBadgeBackgroundColor({ tabId, color: '#3b82f6' });
  } else if (state === 'on') {
    chrome.action.setBadgeText({ tabId, text: 'ON' });
    chrome.action.setBadgeBackgroundColor({ tabId, color: '#00cc66' });
  } else if (state === 'off') {
    chrome.action.setBadgeText({ tabId, text: 'OFF' });
    chrome.action.setBadgeBackgroundColor({ tabId, color: '#666666' });
  } else {
    chrome.action.setBadgeText({ tabId, text: '' });
  }
}

let logQueue = Promise.resolve();
function logEvent(host, tabId) {
  if (!host || isLockedExamHost(host)) return;

  logQueue = logQueue.then(async () => {
    const result = await chrome.storage.local.get(['log', 'stats']);
    const log = result.log || [];
    const stats = result.stats || { blocked: 0, sites: {}, startDate: Date.now() };

    log.unshift({ host, tabId, time: Date.now() });
    if (log.length > 100) log.length = 100;

    stats.blocked = (stats.blocked || 0) + 1;
    if (!stats.sites) stats.sites = {};
    if (!stats.sites[host]) stats.sites[host] = { visits: 0, protected: 0 };
    stats.sites[host].visits++;
    stats.sites[host].protected++;

    await chrome.storage.local.set({ log, stats });
  }).catch(() => {});
}

chrome.tabs.onUpdated.addListener(async (tabId, changeInfo, tab) => {
  if (!tab?.url) return;
  let host = '';
  try {
    host = new URL(tab.url).hostname;
  } catch (_) {
    return;
  }

  if (isLockedExamHost(host)) {
    updateBadge(tabId, 'exam');
    return;
  }

  if (changeInfo.status === 'loading') {
    const { enabled, whitelist } = await chrome.storage.local.get(['enabled', 'whitelist']);
    if (enabled === false) {
      updateBadge(tabId, 'off');
      return;
    }
    const wl = whitelist || [];
    const isWl = wl.some(d => {
      const clean = d.replace(/^\*\./, '').toLowerCase();
      return host === clean || host.endsWith('.' + clean);
    });
    updateBadge(tabId, isWl ? 'off' : 'on');
  }
});
