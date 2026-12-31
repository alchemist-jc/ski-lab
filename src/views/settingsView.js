import { BOARD_STANCES, CAMERA_ANGLES, CHINA_LLM_PRESETS, SKI_LEVELS } from '../core/skiConstants.js';
import { detectEnvironment } from '../core/env.js';
import { getPoseEngineStatus } from '../core/poseEngine.js';
import { exportBackupData, importBackupData, isPersistentStorageGranted } from '../core/storage.js';
import { ICONS, escapeHtml } from '../components/icons.js';

export function renderSettingsView(container, ctx) {
  const {
    state,
    pwaInstallPrompt,
    onUpdateSettings,
    onRefreshRuns,
    onClearAllRuns,
    showToast
  } = ctx;

  let clearArmed = false;
  let clearTimer = null;

  const render = () => {
    const s = state.settings;
    const env = detectEnvironment();
    const poseStatus = getPoseEngineStatus();
    const persisted = isPersistentStorageGranted();
    const canNativeInstall = Boolean(pwaInstallPrompt?.current);

    const swActive = typeof navigator !== 'undefined' && 'serviceWorker' in navigator && Boolean(navigator.serviceWorker.controller);
    const swSupported = typeof navigator !== 'undefined' && 'serviceWorker' in navigator;

    const checkRows = [
      { label: '当前运行环境', value: env.envName, ok: !env.isWeChat },
      { label: '独立 PWA 状态', value: env.isStandalonePWA ? '已安装至主屏幕运行' : '浏览器模式（可一键添加到桌面）', ok: true },
      { label: '离线缓存 (Service Worker)', value: swActive ? '已激活离线缓存，雪场无网秒开' : swSupported ? '已注册，下次打开支持离线运行' : '当前浏览器不支持离线缓存', ok: swSupported },
      { label: '离线 33 关节高清追焦引擎', value: poseStatus.ready ? `MediaPipe ROI 就绪 (${poseStatus.mode})` : '首次分析时从本地离线缓存秒载', ok: true },
      { label: '本地离线存储', value: env.hasIndexedDB ? (persisted ? 'IndexedDB 已锁定永久存储' : 'IndexedDB 本机存储可用') : '不支持', ok: env.hasIndexedDB },
      { label: '三视角对位录像', value: env.hasGetUserMedia && !env.isIframe ? '支持 WebRTC 对位相机' : '支持系统相机录像与相册导入', ok: true }
    ];

    container.innerHTML = `
      <div class="stack-lg" id="settings-root">
        <div>
          <h1 class="section-heading">PWA 桌面安装与单板偏好设置</h1>
          <p class="section-sub">纯静态离线应用 · 无需注册登录、无需打卡 · 视频与数据只留在你手机本机</p>
        </div>

        <!-- 1. Prominent PWA Install Card -->
        <section class="card-alpine stack-sm" id="pwa-install-card">
          <div class="row-between" style="flex-wrap:wrap;">
            <div>
              <span class="pill" style="background:rgba(56,189,248,0.18);color:var(--glacier-bright);">PWA 离线应用 · 雪场没信号也能测</span>
              <h2 style="margin:6px 0 0;font-size:20px;font-weight:900;color:#fff;">把 SkiLab 装到手机桌面</h2>
            </div>
            <img src="./icons/icon-192.png" alt="SkiLab 图标" style="width:48px;height:48px;border-radius:12px;" />
          </div>
          <p style="margin:0;font-size:13.5px;color:var(--ink-on-alpine-muted);line-height:1.6;">
            添加到主屏幕后像原生 App 一样全屏秒开，本地打包 33 关节骨骼模型与智能追焦算法，坐缆车或山顶无信号也能分析相册视频并生成高清战报海报。
          </p>
          ${
            canNativeInstall
              ? `<button type="button" class="btn btn-signal" id="btn-native-pwa-install" style="align-self:flex-start;margin-top:4px;">
                  <span style="width:17px;height:17px;display:inline-flex;">${ICONS.phone}</span>
                  一键安装 SkiLab 到桌面
                </button>`
              : ''
          }
          <div style="background:rgba(255,255,255,0.06);border-radius:14px;padding:12px 14px;font-size:12.5px;line-height:1.7;color:rgba(244,248,252,0.88);margin-top:4px;">
            <div><strong style="color:var(--glacier-bright);">• iPhone (Safari 浏览器)：</strong>点底部「分享 ↑」按钮 → 下滑点「添加到主屏幕」→ 右上角「添加」。</div>
            <div><strong style="color:var(--glacier-bright);">• 安卓手机 (Chrome / Edge / 自带浏览器)：</strong>点右上角菜单「⋮」→「安装应用 / 添加到主屏幕」。</div>
            <div><strong style="color:var(--glacier-bright);">• 微信内打开时：</strong>先点右上角「···」→「在默认浏览器中打开」，再按上述步骤安装。</div>
          </div>
        </section>

        <!-- 2. Snowboarder Defaults -->
        <section class="card">
          <h2 class="section-heading" style="font-size:17.5px;margin-bottom:4px;">默认单板偏好</h2>

          <div class="setting-row" style="flex-wrap:wrap;">
            <div>
              <strong>默认滑行阶段</strong>
              <div style="font-size:12px;color:var(--ink-muted);">不同阶段对应不同的屈膝压刃、顶胯反弓与防反拧标准</div>
            </div>
            <div class="segmented" id="set-level-seg">
              ${SKI_LEVELS.map(
                (lv) => `<button type="button" data-lv="${lv.id}" class="${s.defaultLevel === lv.id ? 'active' : ''}">${lv.name}</button>`
              ).join('')}
            </div>
          </div>

          <div class="setting-row" style="flex-wrap:wrap;">
            <div>
              <strong>常规单板站姿</strong>
              <div style="font-size:12px;color:var(--ink-muted);">用于前脚重心与前刃/后刃口令精准指引（报告页也可随时切换）</div>
            </div>
            <div class="segmented" id="set-stance-seg">
              ${BOARD_STANCES.map(
                (st) => `<button type="button" data-st="${st.id}" class="${(s.defaultStance || 'regular') === st.id ? 'active' : ''}">${st.shortName}</button>`
              ).join('')}
            </div>
          </div>

          <div class="setting-row" style="flex-wrap:wrap;">
            <div>
              <strong>默认拍摄视角</strong>
              <div style="font-size:12px;color:var(--ink-muted);">推荐选「自动」，AI 会逐帧识别侧面 / 正面 / 背面并自动框选最清晰片段</div>
            </div>
            <div class="segmented" id="set-angle-seg">
              ${CAMERA_ANGLES.map(
                (a) => `<button type="button" data-ang="${a.id}" class="${s.defaultAngle === a.id ? 'active' : ''}">${a.shortName}</button>`
              ).join('')}
            </div>
          </div>
        </section>

        <!-- 3. Local Backup & Storage -->
        <section class="card stack-md">
          <div>
            <h2 class="section-heading" style="font-size:17.5px;">本机记录备份（免登录换机不丢）</h2>
            <p class="section-sub">当前本机已保存 <strong>${state.runs.length}</strong> 条滑行分析记录，可随时导出或导入 .json 文件。</p>
          </div>
          <div class="row-wrap">
            <button type="button" class="btn btn-outline btn-sm" id="btn-export-json">
              <span style="width:15px;height:15px;display:inline-flex;">${ICONS.download}</span>
              导出记录备份 (.json)
            </button>
            <label for="input-import-json" class="btn btn-outline btn-sm file-tile-label" style="overflow:hidden;">
              <input type="file" id="input-import-json" accept="application/json,.json" class="file-overlay-input" />
              <span style="width:15px;height:15px;display:inline-flex;">${ICONS.upload}</span>
              导入历史备份
            </label>
            ${
              state.runs.length > 0
                ? `<button type="button" class="btn btn-danger-soft btn-sm" id="btn-clear-all">
                    ${clearArmed ? '再点一次确认清空' : '清空本机记录'}
                  </button>`
                : ''
            }
          </div>
        </section>

        <!-- 4. Optional Mainland China Vision LLM -->
        <section class="card stack-md">
          <div class="row-between">
            <div>
              <h2 class="section-heading" style="font-size:17.5px;">进阶：国内视觉大模型点评增强（可选）</h2>
              <p class="section-sub">默认纯本机离线算法即可完整评分；填 API Key 后可附加通义千问 / 智谱 / 豆包精细润色</p>
            </div>
            <button type="button" class="switch" role="switch" id="sw-ai-enable" aria-checked="${s.aiEnabled}" aria-label="启用国内视觉大模型">
              <span class="switch-knob"></span>
            </button>
          </div>

          <div class="stack-sm" style="${s.aiEnabled ? '' : 'opacity:0.6;'}">
            <div class="chip-row">
              ${CHINA_LLM_PRESETS.map(
                (p) => `
                <button type="button" class="choice-chip ${s.aiPreset === p.id ? 'selected' : ''}" data-llm-preset="${p.id}" style="padding:5px 12px;font-size:12px;">
                  ${p.name}
                </button>
              `
              ).join('')}
            </div>
            <label>
              <span style="font-size:12px;color:var(--ink-muted);display:block;margin-bottom:4px;">接口地址（OpenAI 兼容格式）</span>
              <input type="text" class="field-input" id="in-ai-endpoint" value="${escapeHtml(s.aiEndpoint)}" />
            </label>
            <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;">
              <label>
                <span style="font-size:12px;color:var(--ink-muted);display:block;margin-bottom:4px;">模型名称</span>
                <input type="text" class="field-input" id="in-ai-model" value="${escapeHtml(s.aiModel)}" />
              </label>
              <label>
                <span style="font-size:12px;color:var(--ink-muted);display:block;margin-bottom:4px;">API Key（仅存本机）</span>
                <input type="password" class="field-input" id="in-ai-key" value="${escapeHtml(s.aiApiKey)}" placeholder="本地 Ollama 可留空" />
              </label>
            </div>
            <button type="button" class="btn btn-primary btn-sm" id="btn-save-ai" style="align-self:flex-start;">保存大模型配置</button>
          </div>
        </section>

        <!-- 5. Device & Offline PWA Health Check -->
        <section class="card stack-xs">
          <h2 class="section-heading" style="font-size:17px;">设备与离线能力自检</h2>
          ${checkRows
            .map(
              (row) => `
            <div class="setting-row" style="padding:9px 0;">
              <span style="font-size:13.5px;font-weight:600;">${row.label}</span>
              <span style="font-size:12px;font-weight:700;color:${row.ok ? 'var(--good)' : 'var(--warn)'};text-align:right;">
                ${row.ok ? '✓ ' : '⚠ '}${escapeHtml(row.value)}
              </span>
            </div>
          `
            )
            .join('')}
        </section>
      </div>
    `;

    bindEvents();
  };

  const bindEvents = () => {
    container.querySelector('#btn-native-pwa-install')?.addEventListener('click', async () => {
      const ev = pwaInstallPrompt?.current;
      if (!ev) return;
      ev.prompt();
      const res = await ev.userChoice;
      pwaInstallPrompt.current = null;
      if (res?.outcome === 'accepted') showToast('正在安装 SkiLab 到桌面！');
      render();
    });

    container.querySelectorAll('#set-level-seg button').forEach((btn) => {
      btn.addEventListener('click', async () => {
        await onUpdateSettings({ defaultLevel: btn.dataset.lv });
        showToast('默认滑行阶段已更新');
        render();
      });
    });

    container.querySelectorAll('#set-stance-seg button').forEach((btn) => {
      btn.addEventListener('click', async () => {
        await onUpdateSettings({ defaultStance: btn.dataset.st });
        showToast('默认单板站姿已更新');
        render();
      });
    });

    container.querySelectorAll('#set-angle-seg button').forEach((btn) => {
      btn.addEventListener('click', async () => {
        await onUpdateSettings({ defaultAngle: btn.dataset.ang });
        showToast('默认拍摄视角已更新');
        render();
      });
    });

    container.querySelector('#btn-export-json')?.addEventListener('click', async () => {
      const data = await exportBackupData();
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `SkiLab-备份-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
      showToast(`已导出 ${data.runs.length} 条滑行记录`);
    });

    container.querySelector('#input-import-json')?.addEventListener('change', async (e) => {
      const f = e.target.files?.[0];
      try {
        e.target.value = '';
      } catch {}
      if (!f) return;
      try {
        const json = JSON.parse(await f.text());
        const count = await importBackupData(json);
        await onRefreshRuns();
        showToast(`成功恢复了 ${count} 条滑行记录！`);
        render();
      } catch (err) {
        showToast(err?.message || '导入失败，请检查备份文件');
      }
    });

    container.querySelector('#btn-clear-all')?.addEventListener('click', async () => {
      if (!clearArmed) {
        clearArmed = true;
        render();
        clearTimer = setTimeout(() => {
          clearArmed = false;
          render();
        }, 4000);
        return;
      }
      if (clearTimer) clearTimeout(clearTimer);
      clearArmed = false;
      await onClearAllRuns();
      showToast('已清空本机所有滑行记录');
      render();
    });

    container.querySelector('#sw-ai-enable')?.addEventListener('click', async () => {
      await onUpdateSettings({ aiEnabled: !state.settings.aiEnabled });
      render();
    });

    container.querySelectorAll('[data-llm-preset]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const p = CHINA_LLM_PRESETS.find((x) => x.id === btn.dataset.llmPreset);
        if (!p) return;
        await onUpdateSettings({ aiPreset: p.id, aiEndpoint: p.endpoint, aiModel: p.model });
        showToast(`已填入 ${p.name} 节点`);
        render();
      });
    });

    container.querySelector('#btn-save-ai')?.addEventListener('click', async () => {
      const aiEndpoint = container.querySelector('#in-ai-endpoint').value.trim();
      const aiModel = container.querySelector('#in-ai-model').value.trim();
      const aiApiKey = container.querySelector('#in-ai-key').value.trim();
      await onUpdateSettings({ aiEndpoint, aiModel, aiApiKey, aiEnabled: true });
      showToast('视觉大模型配置已保存在本机');
      render();
    });
  };

  render();
  return () => {
    if (clearTimer) clearTimeout(clearTimer);
  };
}
