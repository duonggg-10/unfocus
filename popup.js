/**
 * FocusShield — popup.js
 */
'use strict';

const LOCKED_EXAM_DOMAINS = ['olm.vn', 'lms.vnedu.vn'];

const mainToggle = document.getElementById('mainToggle');
const statusCard = document.getElementById('statusCard');
const statusDot = document.getElementById('statusDot');
const statusText = document.getElementById('statusText');
const statusValue = document.getElementById('statusValue');
const siteStatus = document.getElementById('siteStatus');
const examBanner = document.getElementById('examBanner');
const currentHostEl = document.getElementById('currentHost');
const btnWhitelist = document.getElementById('btnWhitelist');
const btnManage = document.getElementById('btnManage');
const btnClosePanel = document.getElementById('btnClosePanel');
const whitelistPanel = document.getElementById('whitelistPanel');
const whitelistList = document.getElementById('whitelistList');
const protectionGrid = document.getElementById('protectionGrid');
const statTotal = document.getElementById('statTotal');
const statSites = document.getElementById('statSites');
const statWhite = document.getElementById('statWhite');
const footerNote = document.getElementById('footerNote');
const btnClear = document.getElementById('btnClear');

let currentHost = '';
let isSpecialPage = false;
let whitelist = [];
let enabled = true;

function isLockedExamSite(host) {
  if (!host) return false;
  const h = host.toLowerCase();
  return LOCKED_EXAM_DOMAINS.some(d => h === d || h.endsWith('.' + d));
}

function isInWhitelist(host) {
  if (!host) return false;
  const h = host.toLowerCase();
  return whitelist.some(d => {
    const clean = d.replace(/^\*\./, '').trim().toLowerCase();
    return h === clean || h.endsWith('.' + clean);
  });
}

async function init() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (tab && tab.url) {
    try {
      const parsed = new URL(tab.url);
      if (parsed.protocol === 'http:' || parsed.protocol === 'https:' || parsed.protocol === 'file:') {
        currentHost = parsed.hostname.toLowerCase();
      } else {
        isSpecialPage = true;
        currentHost = '';
      }
    } catch (_) {
      isSpecialPage = true;
      currentHost = '';
    }
    currentHostEl.textContent = currentHost || '(trang đặc biệt)';
  }

  const result = await chrome.storage.local.get(['enabled', 'whitelist', 'stats']);
  enabled = result.enabled !== false;
  whitelist = result.whitelist || [];

  mainToggle.checked = enabled;
  updateUI();
  updateWhitelistButton();
  renderStats(result.stats || {});
}

function setProtectionGridActive(active) {
  protectionGrid.querySelectorAll('.protect-item').forEach(item => {
    item.classList.toggle('active', active);
    item.classList.toggle('disabled', !active);
    const st = item.querySelector('.protect-status');
    if (st) {
      st.textContent = active ? '● ACTIVE' : '○ DISABLED';
      st.classList.toggle('off', !active);
    }
  });
}

function updateUI() {
  const isExamLocked = isLockedExamSite(currentHost);
  const isWhitelisted = isInWhitelist(currentHost);
  const isActive = enabled && !isWhitelisted && !isExamLocked && !isSpecialPage;

  examBanner.classList.toggle('visible', isExamLocked);

  if (isExamLocked) {
    statusCard.className = 'status-card exam';
    statusDot.className = 'status-dot exam';
    statusText.textContent = 'An toàn phòng thi';
    statusValue.className = 'status-value exam';
    siteStatus.textContent = 'Tracking Blocker: TỰ ĐỘNG TẮT';
    siteStatus.style.color = '#60a5fa';
    setProtectionGridActive(false);
  } else if (!enabled) {
    statusCard.className = 'status-card';
    statusDot.className = 'status-dot inactive';
    statusText.textContent = 'Đã tắt';
    statusValue.className = 'status-value inactive';
    siteStatus.textContent = 'Tab focus tracking: ALLOWED';
    siteStatus.style.color = 'var(--red)';
    setProtectionGridActive(false);
  } else if (isWhitelisted) {
    statusCard.className = 'status-card';
    statusDot.className = 'status-dot inactive';
    statusText.textContent = 'Trang ngoại lệ';
    statusValue.className = 'status-value inactive';
    siteStatus.textContent = 'Tab focus tracking: ALLOWED (ngoại lệ)';
    siteStatus.style.color = 'var(--yellow)';
    setProtectionGridActive(false);
  } else {
    statusCard.className = 'status-card active';
    statusDot.className = 'status-dot';
    statusText.textContent = 'Đang bảo vệ';
    statusValue.className = 'status-value';
    siteStatus.textContent = isSpecialPage ? 'Hệ thống sẵn sàng' : 'Focus / Fullscreen / Key: BLOCKED';
    siteStatus.style.color = 'var(--accent)';
    setProtectionGridActive(!isSpecialPage);
  }
}

function updateWhitelistButton() {
  if (!currentHost || isLockedExamSite(currentHost)) {
    btnWhitelist.disabled = true;
    btnWhitelist.textContent = isLockedExamSite(currentHost) ? 'Đã khóa' : 'Ngoại lệ';
    btnWhitelist.className = 'btn-site';
    return;
  }

  btnWhitelist.disabled = false;
  if (isInWhitelist(currentHost)) {
    btnWhitelist.textContent = 'Xóa ngoại lệ';
    btnWhitelist.className = 'btn-site whitelist-active';
  } else {
    btnWhitelist.textContent = 'Ngoại lệ';
    btnWhitelist.className = 'btn-site';
  }
}

function renderStats(stats) {
  statTotal.textContent = (stats.blocked || 0).toLocaleString();
  statSites.textContent = Object.keys(stats.sites || {}).length;
  statWhite.textContent = whitelist.length;

  if (stats.startDate) {
    const days = Math.floor((Date.now() - stats.startDate) / 86400000);
    footerNote.textContent = days === 0 ? 'Kích hoạt hôm nay' : `Hoạt động ${days} ngày`;
  }
}

function escapeHtml(str) {
  return str.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function renderWhitelistPanel() {
  if (whitelist.length === 0) {
    whitelistList.innerHTML = '<div class="whitelist-empty">Chưa có trang nào trong danh sách ngoại lệ</div>';
    return;
  }

  whitelistList.innerHTML = whitelist.map((domain, i) => `
  <div class="whitelist-entry">
  <span class="wl-domain">${escapeHtml(domain)}</span>
  <button class="btn-remove-wl" data-index="${i}" title="Xóa">×</button>
  </div>
  `).join('');

  whitelistList.querySelectorAll('.btn-remove-wl').forEach(btn => {
    btn.addEventListener('click', async () => {
      const idx = parseInt(btn.dataset.index, 10);
      whitelist.splice(idx, 1);
      await chrome.storage.local.set({ whitelist });
      await chrome.runtime.sendMessage({ action: 'syncConfig' }).catch(() => {});
      renderWhitelistPanel();
      updateWhitelistButton();
      updateUI();
      statWhite.textContent = whitelist.length;
    });
  });
}

async function reloadCurrentTab() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (tab && tab.id) {
    chrome.tabs.reload(tab.id);
  }
}

// ── Events ────────────────────────────────────────────────────────────────
mainToggle.addEventListener('change', async () => {
  enabled = mainToggle.checked;
  await chrome.storage.local.set({ enabled });
  await chrome.runtime.sendMessage({ action: 'syncConfig' }).catch(() => {});
  updateUI();
  await reloadCurrentTab();
});

btnWhitelist.addEventListener('click', async () => {
  if (!currentHost || isLockedExamSite(currentHost)) return;

  const idx = whitelist.indexOf(currentHost);
  if (idx >= 0) {
    whitelist.splice(idx, 1);
  } else {
    whitelist.push(currentHost);
  }

  await chrome.storage.local.set({ whitelist });
  await chrome.runtime.sendMessage({ action: 'syncConfig' }).catch(() => {});
  updateWhitelistButton();
  updateUI();
  statWhite.textContent = whitelist.length;
  renderWhitelistPanel();
  await reloadCurrentTab();
});

btnManage.addEventListener('click', () => {
  const isVisible = whitelistPanel.classList.contains('visible');
  if (isVisible) {
    whitelistPanel.classList.remove('visible');
  } else {
    renderWhitelistPanel();
    whitelistPanel.classList.add('visible');
  }
});

btnClosePanel.addEventListener('click', () => {
  whitelistPanel.classList.remove('visible');
});

btnClear.addEventListener('click', async () => {
  await chrome.runtime.sendMessage({ action: 'clearStats' }).catch(() => {});
  renderStats({ blocked: 0, sites: {}, startDate: Date.now() });
});

init();
