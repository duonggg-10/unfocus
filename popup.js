/**
 * FocusShield — popup.js
 */
'use strict';

// ── DOM refs ──────────────────────────────────────────────────────────────
const mainToggle = document.getElementById('mainToggle');
const statusCard = document.getElementById('statusCard');
const statusDot = document.getElementById('statusDot');
const statusText = document.getElementById('statusText');
const statusValue = document.getElementById('statusValue');
const siteStatus = document.getElementById('siteStatus');
const currentHostEl = document.getElementById('currentHost');
const btnWhitelist = document.getElementById('btnWhitelist');
const btnManage = document.getElementById('btnManage');
const btnClosePanel = document.getElementById('btnClosePanel');
const whitelistPanel = document.getElementById('whitelistPanel');
const whitelistList = document.getElementById('whitelistList');
const statTotal = document.getElementById('statTotal');
const statSites = document.getElementById('statSites');
const statWhite = document.getElementById('statWhite');
const footerNote = document.getElementById('footerNote');
const btnClear = document.getElementById('btnClear');

let currentHost = '';
let whitelist = [];
let enabled = true;

// ── Init ──────────────────────────────────────────────────────────────────
async function init() {
  // Lấy tab hiện tại
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (tab && tab.url) {
    try {
      currentHost = new URL(tab.url).hostname;
    } catch (e) {
      currentHost = tab.url;
    }
    currentHostEl.textContent = currentHost || '(trang đặc biệt)';
  }

  // Lấy settings
  const result = await chrome.storage.local.get(['enabled', 'whitelist', 'stats']);
  enabled = result.enabled !== false;
  whitelist = result.whitelist || [];

  mainToggle.checked = enabled;
  updateUI();
  updateWhitelistButton();
  renderStats(result.stats || {});
}

function updateUI() {
  const isWhitelisted = isInWhitelist(currentHost);
  const isActive = enabled && !isWhitelisted;

  if (isActive) {
    statusCard.className = 'status-card active';
    statusDot.className = 'status-dot';
    statusText.textContent = 'Đang bảo vệ';
    statusValue.className = 'status-value';
    siteStatus.textContent = 'Tab focus tracking: BLOCKED';
    siteStatus.style.color = 'var(--accent)';
  } else if (!enabled) {
    statusCard.className = 'status-card';
    statusDot.className = 'status-dot inactive';
    statusText.textContent = 'Đã tắt';
    statusValue.className = 'status-value inactive';
    siteStatus.textContent = 'Tab focus tracking: ALLOWED';
    siteStatus.style.color = 'var(--red)';
  } else {
    // Whitelisted
    statusCard.className = 'status-card';
    statusDot.className = 'status-dot inactive';
    statusText.textContent = 'Trang ngoại lệ';
    statusValue.className = 'status-value inactive';
    siteStatus.textContent = 'Tab focus tracking: ALLOWED (ngoại lệ)';
    siteStatus.style.color = 'var(--yellow)';
  }
}

function updateWhitelistButton() {
  const isWhitelisted = isInWhitelist(currentHost);
  if (isWhitelisted) {
    btnWhitelist.textContent = 'Xóa ngoại lệ';
    btnWhitelist.className = 'btn-site whitelist-active';
  } else {
    btnWhitelist.textContent = 'Ngoại lệ';
    btnWhitelist.className = 'btn-site';
  }
}

function isInWhitelist(host) {
  if (!host) return false;
  return whitelist.some(d => {
    if (d.startsWith('*.')) return host.endsWith(d.slice(1));
    return host === d || host.endsWith('.' + d);
  });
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
      const idx = parseInt(btn.dataset.index);
      whitelist.splice(idx, 1);
      await chrome.storage.local.set({ whitelist });
      renderWhitelistPanel();
      updateWhitelistButton();
      updateUI();
      statWhite.textContent = whitelist.length;
    });
  });
}

function escapeHtml(str) {
  return str.replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
}

// ── Events ────────────────────────────────────────────────────────────────

mainToggle.addEventListener('change', async () => {
  enabled = mainToggle.checked;
  await chrome.storage.local.set({ enabled });
  updateUI();
  
  // Reload tab hiện tại để áp dụng
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (tab) {
    chrome.tabs.reload(tab.id);
  }
});

btnWhitelist.addEventListener('click', async () => {
  if (!currentHost) return;
  
  const idx = whitelist.indexOf(currentHost);
  if (idx >= 0) {
    whitelist.splice(idx, 1);
  } else {
    whitelist.push(currentHost);
  }
  
  await chrome.storage.local.set({ whitelist });
  updateWhitelistButton();
  updateUI();
  statWhite.textContent = whitelist.length;
  renderWhitelistPanel();

  // Reload tab
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (tab) {
    chrome.tabs.reload(tab.id);
  }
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
  await chrome.storage.local.set({
    stats: { blocked: 0, sites: {}, startDate: Date.now() },
    log: []
  });
  renderStats({ blocked: 0, sites: {}, startDate: Date.now() });
});

// ── Start ─────────────────────────────────────────────────────────────────
init();
