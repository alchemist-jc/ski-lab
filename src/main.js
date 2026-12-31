import './styles/main.css';
import { ICONS } from './components/icons.js';
import { detectEnvironment } from './core/env.js';
import {
  DEFAULT_SETTINGS,
  clearAllRuns,
  deleteRun,
  loadRuns,
  loadSettings,
  requestPersistentStorage,
  saveRun,
  saveSettings
} from './core/storage.js';
import { renderCaptureView } from './views/captureView.js';
import { renderDrillsView } from './views/drillsView.js';
import { renderHistoryView } from './views/historyView.js';
import { renderSettingsView } from './views/settingsView.js';

const TABS = [
  { id: 'capture', label: '测滑行', icon: ICONS.video },
  { id: 'drills', label: '动作与节奏', icon: ICONS.compass },
  { id: 'history', label: '记录对比', icon: ICONS.layers },
  { id: 'settings', label: '安装设置', icon: ICONS.settings }
];

const state = {
  activeTab: 'capture',
  settings: { ...DEFAULT_SETTINGS },
  runs: []
};

const pwaInstallPrompt = { current: null };
let cleanupCurrentView = null;
let toastTimer = null;

window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  pwaInstallPrompt.current = e;
  updateInstallHeaderBtn();
});

function showToast(message) {
  const existing = document.querySelector('.toast');
  if (existing) existing.remove();
  if (toastTimer) clearTimeout(toastTimer);
  const el = document.createElement('div');
  el.className = 'toast';
  el.role = 'status';
  el.textContent = message;
  document.body.appendChild(el);
  toastTimer = setTimeout(() => el.remove(), 3200);
}

function updateInstallHeaderBtn() {
  const btn = document.querySelector('#btn-header-install');
  if (!btn) return;
  const env = detectEnvironment();
  if (env.isStandalonePWA) {
    btn.style.display = 'none';
    return;
  }
  btn.innerHTML = `<span style="width:15px;height:15px;display:inline-flex;">${ICONS.phone}</span><span>${pwaInstallPrompt.current ? '一键装桌面' : '装到桌面'}</span>`;
}

function openInstallGuideModal() {
  if (pwaInstallPrompt.current) {
    const ev = pwaInstallPrompt.current;
    pwaInstallPrompt.current = null;
    updateInstallHeaderBtn();
    try {
      const p = ev.prompt();
      Promise.resolve(p)
        .then(() => ev.userChoice)
        .then((res) => {
          if (res?.outcome === 'accepted') {
            showToast('正在安装 SkiLab 桌面应用！');
          }
        })
        .catch(() => {
          renderInstallGuideSheet();
        });
      return;
    } catch {}
  }
  renderInstallGuideSheet();
}

function renderInstallGuideSheet() {
  document.querySelector('#pwa-install-modal')?.remove();
  const backdrop = document.createElement('div');
  backdrop.className = 'modal-backdrop';
  backdrop.id = 'pwa-install-modal';
  backdrop.innerHTML = `
    <div class="modal-panel stack-md" style="max-width:460px;">
      <div class="row-between">
        <div style="display:flex;align-items:center;gap:10px;">
          <img src="./icons/icon-192.png" alt="SkiLab" style="width:40px;height:40px;border-radius:10px;" />
          <div>
            <strong style="font-size:17px;">把 SkiLab 装到手机桌面</strong>
            <div style="font-size:12px;color:var(--ink-muted);">离线 PWA · 雪场没网也能跑 33 关节骨骼分析</div>
          </div>
        </div>
        <button type="button" class="btn btn-secondary btn-sm" id="pwa-modal-close">关闭</button>
      </div>

      <div class="stack-sm" style="font-size:13.5px;line-height:1.65;color:var(--ink-secondary);">
        <div class="card" style="padding:12px 14px;background:var(--bg-canvas);">
          <strong style="color:var(--ink-primary);">📱 iPhone (Safari 浏览器)</strong>
          <div style="margin-top:4px;">1. 点底部工具栏中间的 <strong>「分享 ↑」</strong> 按钮<br/>2. 往下滑动选择 <strong>「添加到主屏幕」</strong><br/>3. 点右上角 <strong>「添加」</strong>，桌面立刻出现 SkiLab 图标</div>
        </div>

        <div class="card" style="padding:12px 14px;background:var(--bg-canvas);">
          <strong style="color:var(--ink-primary);">🤖 安卓手机 (Chrome / Edge / 自带浏览器)</strong>
          <div style="margin-top:4px;">1. 点右上角菜单 <strong>「⋮」</strong>（若在微信里，先点「在浏览器中打开」）<br/>2. 点击 <strong>「安装应用」</strong> 或 <strong>「添加到主屏幕」</strong></div>
        </div>

        <div class="card" style="padding:12px 14px;background:var(--bg-canvas);">
          <strong style="color:var(--ink-primary);">💻 电脑 Chrome / Edge</strong>
          <div style="margin-top:4px;">点击地址栏右侧的 <strong>「安装图标 ⊕」</strong>，即可独立窗口离线运行</div>
        </div>
      </div>

      <button type="button" class="btn btn-primary btn-block" id="pwa-modal-ok">我知道了</button>
    </div>
  `;
  const close = () => backdrop.remove();
  backdrop.addEventListener('click', (e) => {
    if (e.target === backdrop) close();
  });
  backdrop.querySelector('#pwa-modal-close')?.addEventListener('click', close);
  backdrop.querySelector('#pwa-modal-ok')?.addEventListener('click', close);
  document.body.appendChild(backdrop);
}

function renderShell() {
  const app = document.querySelector('#app');
  app.innerHTML = `
    <div class="app-shell">
      <header class="top-header">
        <div class="top-header-inner">
          <div class="brand" id="brand-home-btn" role="button" tabindex="0">
            <img src="./icons/icon-192.png" alt="SkiLab" class="brand-icon" />
            <div class="brand-text">
              <span class="brand-name">SkiLab</span>
              <span class="brand-sub">滑雪实验室 · 三视角 AI 骨骼教练</span>
            </div>
          </div>

          <nav class="desktop-nav" aria-label="主导航">
            ${TABS.map(
              (t) => `
              <button type="button" class="desktop-nav-btn ${t.id === state.activeTab ? 'active' : ''}" data-tab="${t.id}" id="desk-tab-${t.id}">
                <span style="width:17px;height:17px;display:inline-flex;">${t.icon}</span>
                <span>${t.label}</span>
              </button>
            `
            ).join('')}
          </nav>

          <div class="header-actions">
            <button type="button" class="header-install-btn" id="btn-header-install" title="安装为手机桌面 PWA 应用">
              <span style="width:15px;height:15px;display:inline-flex;">${ICONS.phone}</span>
              <span>装到桌面</span>
            </button>
          </div>
        </div>
      </header>

      <main class="main-content" id="main-view"></main>

      <nav class="bottom-nav" aria-label="底部导航">
        ${TABS.map(
          (t) => `
          <button type="button" class="nav-btn ${t.id === state.activeTab ? 'active' : ''}" data-tab="${t.id}" id="mob-tab-${t.id}">
            ${t.icon}
            <span>${t.label}</span>
          </button>
        `
        ).join('')}
      </nav>
    </div>
  `;

  document.querySelectorAll('[data-tab]').forEach((btn) => {
    btn.addEventListener('click', () => navigate(btn.dataset.tab));
  });
  document.querySelector('#brand-home-btn')?.addEventListener('click', () => navigate('capture'));
  document.querySelector('#btn-header-install')?.addEventListener('click', openInstallGuideModal);
  updateInstallHeaderBtn();
}

function updateNavActive() {
  document.querySelectorAll('[data-tab]').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.tab === state.activeTab);
  });
}

function navigate(tabId) {
  document.querySelector('.toast')?.remove();
  if (toastTimer) {
    clearTimeout(toastTimer);
    toastTimer = null;
  }
  if (cleanupCurrentView) {
    cleanupCurrentView();
    cleanupCurrentView = null;
  }
  state.activeTab = tabId;
  updateNavActive();
  window.scrollTo({ top: 0, behavior: 'instant' });

  const viewHost = document.querySelector('#main-view');
  const sharedCtx = {
    state,
    pwaInstallPrompt,
    showToast,
    onNavigate: navigate,
    onOpenInstallGuide: openInstallGuideModal,
    onSaveRun: async (rec) => {
      await saveRun(rec);
      state.runs = await loadRuns();
    },
    onDeleteRun: async (id) => {
      await deleteRun(id);
      state.runs = await loadRuns();
    },
    onClearAllRuns: async () => {
      await clearAllRuns();
      state.runs = await loadRuns();
    },
    onRefreshRuns: async () => {
      state.runs = await loadRuns();
    },
    onUpdateSettings: async (partial) => {
      state.settings = await saveSettings(partial);
    }
  };

  if (tabId === 'capture') {
    cleanupCurrentView = renderCaptureView(viewHost, sharedCtx);
  } else if (tabId === 'drills') {
    cleanupCurrentView = renderDrillsView(viewHost, sharedCtx);
  } else if (tabId === 'history') {
    cleanupCurrentView = renderHistoryView(viewHost, sharedCtx);
  } else if (tabId === 'settings') {
    cleanupCurrentView = renderSettingsView(viewHost, sharedCtx);
  }
}

async function bootstrap() {
  renderShell();
  const viewHost = document.querySelector('#main-view');
  viewHost.innerHTML = `<div class="card analyzing-card"><p class="section-sub">正在准备 SkiLab 滑雪实验室…</p></div>`;

  requestPersistentStorage().catch(() => {});
  state.settings = await loadSettings();
  state.runs = await loadRuns();

  navigate('capture');

  if ('serviceWorker' in navigator) {
    const hadController = Boolean(navigator.serviceWorker.controller);
    let reloaded = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (hadController && !reloaded) {
        reloaded = true;
        window.location.reload();
      }
    });
    navigator.serviceWorker
      .register('./sw.js', { updateViaCache: 'none' })
      .then((reg) => {
        reg.update().catch(() => {});
        document.addEventListener('visibilitychange', () => {
          if (document.visibilityState === 'visible') reg.update().catch(() => {});
        });
      })
      .catch(() => {});
  }
}

bootstrap();
