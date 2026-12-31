import {
  CAMERA_ANGLES,
  SAMPLE_RUNS,
  SKI_LEVELS,
  getAngleLabel,
  getLevelById
} from '../core/skiConstants.js';
import { detectEnvironment } from '../core/env.js';
import { enhanceWithChinaVisionAI } from '../core/storage.js';
import { analyzeSkiVideo } from '../core/skiAnalyzer.js';
import { rhythmAudio } from '../core/rhythmAudio.js';
import { openSkiCameraModal } from '../components/cameraModal.js';
import { ICONS, escapeHtml } from '../components/icons.js';
import { mountReportView } from '../components/reportView.js';

export function renderCaptureView(container, ctx) {
  const { state, onSaveRun, onDeleteRun, onOpenInstallGuide, showToast } = ctx;
  const env = detectEnvironment();

  let selectedLevel = state.settings.defaultLevel || 'parallel';
  let selectedAngle = state.settings.defaultAngle || 'auto';
  let activeVideoUrl = null;
  let ownsVideoUrl = false;
  let cleanupReport = null;
  let activeSheet = null;
  let activeAbort = null;

  const closeSheet = () => {
    if (activeSheet) {
      activeSheet.remove();
      activeSheet = null;
    }
  };

  const releaseVideoUrl = () => {
    if (activeVideoUrl && ownsVideoUrl && activeVideoUrl.startsWith('blob:')) {
      try {
        URL.revokeObjectURL(activeVideoUrl);
      } catch {}
    }
    activeVideoUrl = null;
    ownsVideoUrl = false;
  };

  const openRecordSheet = () => {
    closeSheet();
    const sheet = document.createElement('div');
    sheet.className = 'sheet-backdrop';
    sheet.id = 'capture-sheet';

    sheet.innerHTML = `
      <div class="sheet-panel" role="dialog" aria-modal="true" aria-label="选择滑雪录像方式">
        <div class="sheet-handle"></div>
        <div class="row-between" style="margin-bottom:2px;">
          <strong style="font-size:18px;">选择滑雪拍摄 / 导入方式</strong>
          <button type="button" class="btn btn-secondary btn-sm" id="sheet-close">关闭</button>
        </div>

        ${
          env.hasGetUserMedia && !env.isIframe
            ? `
          <button type="button" class="sheet-choice sheet-choice-primary" id="sheet-live-cam">
            <span style="font-size:24px;">🎯</span>
            <div>
              <div style="font-weight:800;font-size:15.5px;">打开三视角对位框线相机（实时录评）</div>
              <div style="font-size:12.5px;opacity:0.8;margin-top:2px;">支持侧面 / 正面 / 背面参考线 + 倒计时，雪友跟拍一拍即出分</div>
            </div>
          </button>`
            : ''
        }

        <label for="sheet-native-cam" class="sheet-choice file-tile-label ${!env.hasGetUserMedia || env.isIframe ? 'sheet-choice-primary' : ''}">
          <input type="file" id="sheet-native-cam" accept="video/*" capture="environment" class="file-overlay-input" />
          <span style="font-size:24px;">📱</span>
          <div>
            <div style="font-weight:800;font-size:15.5px;">调用手机系统相机直接拍摄</div>
            <div style="font-size:12.5px;opacity:0.78;margin-top:2px;">发挥原生防抖与高帧率，雪道拍完自动回传分析</div>
          </div>
        </label>

        <label for="sheet-album-pick" class="sheet-choice file-tile-label">
          <input type="file" id="sheet-album-pick" accept="video/*" class="file-overlay-input" />
          <span style="font-size:24px;">🎞️</span>
          <div>
            <div style="font-weight:800;font-size:15.5px;">从手机相册选一段滑行视频</div>
            <div style="font-size:12.5px;color:var(--ink-muted);margin-top:2px;">支持 MP4 / MOV / 60fps / 120fps，截 3~15 秒含 1~2 个弯最准</div>
          </div>
        </label>

        <button type="button" class="btn btn-secondary btn-block" id="sheet-cancel" style="margin-top:4px;">取消</button>
      </div>
    `;

    document.body.appendChild(sheet);
    activeSheet = sheet;

    sheet.addEventListener('click', (e) => {
      if (e.target === sheet) closeSheet();
    });
    sheet.querySelector('#sheet-close')?.addEventListener('click', closeSheet);
    sheet.querySelector('#sheet-cancel')?.addEventListener('click', closeSheet);

    sheet.querySelector('#sheet-live-cam')?.addEventListener('click', () => {
      closeSheet();
      openSkiCameraModal({
        initialAngle: selectedAngle === 'auto' ? 'front' : selectedAngle,
        onCaptureVideo: (blob, chosenAngle) => {
          runAnalysis(blob, { level: selectedLevel, angle: chosenAngle || selectedAngle });
        },
        onFallbackDemo: () => runSample(SAMPLE_RUNS[0])
      });
    });

    const wireFile = (sel) => {
      const inp = sheet.querySelector(sel);
      if (!inp) return;
      inp.addEventListener('change', (e) => {
        const f = e.target.files?.[0];
        try {
          e.target.value = '';
        } catch {}
        if (!f) return;
        rhythmAudio.unlock();
        closeSheet();
        runAnalysis(f, { level: selectedLevel, angle: selectedAngle });
      });
    };
    wireFile('#sheet-native-cam');
    wireFile('#sheet-album-pick');
  };

  const renderLoading = (title, pct = 10, sub = '正在初始化本地离线 33 关节骨骼检测引擎…') => {
    container.innerHTML = `
      <div class="card analyzing-card stack-md" id="analyzing-panel">
        <div style="width:54px;height:54px;border-radius:16px;background:var(--bg-alpine);color:var(--glacier-bright);margin:0 auto;display:flex;align-items:center;justify-content:center;">
          <span style="width:26px;height:26px;display:inline-flex;">${ICONS.skeleton}</span>
        </div>
        <div class="stack-xs">
          <h2 class="section-heading" id="analyzing-title" style="font-size:20px;">${escapeHtml(title)}</h2>
          <p class="section-sub" id="analyzing-sub">${escapeHtml(sub)}</p>
        </div>
        <div class="progress-track">
          <div class="progress-fill" id="analyzing-fill" style="width:${pct}%;"></div>
        </div>
        <div style="font-size:12px;color:var(--ink-muted);">
          纯本机离线计算 · 视频不上传任何服务器 · 自动标出 ①~⑥ 改进位与骨骼角度
        </div>
        <div>
          <button type="button" class="btn btn-secondary btn-sm" id="btn-cancel-analysis">取消并返回</button>
        </div>
      </div>
    `;

    container.querySelector('#btn-cancel-analysis')?.addEventListener('click', () => {
      activeAbort?.abort();
      activeAbort = null;
      renderHome();
    });
  };

  const updateLoading = (pct, sub) => {
    const fill = container.querySelector('#analyzing-fill');
    const subEl = container.querySelector('#analyzing-sub');
    if (fill) fill.style.width = `${pct}%`;
    if (subEl && sub) subEl.textContent = sub;
  };

  const showReport = (record, videoUrl, ownsUrl) => {
    releaseVideoUrl();
    if (cleanupReport) {
      cleanupReport();
      cleanupReport = null;
    }
    activeVideoUrl = videoUrl;
    ownsVideoUrl = ownsUrl;

    cleanupReport = mountReportView(container, {
      record,
      videoPlaybackUrl: activeVideoUrl,
      fromHistory: false,
      onUpdateRecord: async (updated) => {
        await onSaveRun(updated);
      },
      onDelete: async (id) => {
        await onDeleteRun(id);
        showToast('已删除这条滑行记录');
        renderHome();
      },
      onBack: () => {
        renderHome();
      },
      showToast
    });
  };

  const runAnalysis = async (source, opts = {}) => {
    if (activeAbort) {
      activeAbort.abort();
      activeAbort = null;
    }
    const abortCtrl = new AbortController();
    activeAbort = abortCtrl;

    const level = opts.level || selectedLevel;
    const angle = opts.angle || selectedAngle;

    renderLoading(`正在逐帧分析「${getLevelById(level).name}」滑行…`, 8);

    try {
      const result = await analyzeSkiVideo(
        source,
        { level, angle, signal: abortCtrl.signal },
        (pct, msg) => {
          if (!abortCtrl.signal.aborted) updateLoading(pct, msg);
        }
      );

      if (abortCtrl.signal.aborted) return;

      const record = {
        id: `ski-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        createdAt: Date.now(),
        duration: result.duration,
        videoWidth: result.videoWidth,
        videoHeight: result.videoHeight,
        aspectRatio: result.aspectRatio,
        level: result.level,
        angle: result.angle,
        angleSource: result.angleSource,
        metrics: result.metrics,
        rawStats: result.rawStats,
        checkpoints: result.checkpoints,
        quality: result.quality,
        geometry: result.geometry,
        keyframes: result.keyframes,
        frames: result.frames,
        coaching: result.coaching,
        heroApexUrl: result.heroApexUrl,
        heroEntryUrl: result.heroEntryUrl,
        runFeel: '',
        isDemo: Boolean(opts.isDemo)
      };

      if (state.settings.aiEnabled) {
        updateLoading(96, '正在调用国内视觉大模型润色教练建议…');
        const aiExtra = await enhanceWithChinaVisionAI(
          record,
          state.settings,
          getLevelById(record.level).name,
          getAngleLabel(record.angle)
        );
        if (aiExtra) {
          record.coaching = {
            ...record.coaching,
            verdictHeadline: aiExtra.verdictHeadline || record.coaching.verdictHeadline,
            primaryFocus: {
              ...record.coaching.primaryFocus,
              cue: aiExtra.cue || record.coaching.primaryFocus.cue,
              drillDetail: aiExtra.drillDetail || record.coaching.primaryFocus.drillDetail
            }
          };
        }
      }

      if (abortCtrl.signal.aborted) return;
      activeAbort = null;
      await onSaveRun(record);
      showReport(record, result.playableUrl, result.ownsBlobUrl);
    } catch (err) {
      if (activeAbort === abortCtrl) activeAbort = null;
      if (abortCtrl.signal.aborted) return;
      showToast(err?.message || '视频解析遇到小问题，建议选择 3~15 秒的 MP4/MOV 视频重试');
      renderHome();
    }
  };

  const runSample = (sample) => {
    rhythmAudio.unlock();
    runAnalysis(sample.url, {
      level: sample.level,
      angle: sample.angle,
      isDemo: true
    });
  };

  const renderHome = () => {
    releaseVideoUrl();
    closeSheet();
    if (cleanupReport) {
      cleanupReport();
      cleanupReport = null;
    }

    container.innerHTML = `
      <div class="stack-lg" id="capture-home">
        <!-- Youthful Alpine Hero + 3-Angle Capability Matrix (Zero check-in clutter) -->
        <section class="card-alpine hero-card">
          <div class="stack-xs">
            <h1 class="hero-title">滑完一趟就测，看懂你的重心、施压与顶胯</h1>
            <p class="hero-desc">
              专为年轻初中级雪友打造的离线 AI 骨骼教练：支持<strong>侧面 / 正面 / 背面</strong>三视角实时录像或相册导入，自动标注 <strong>①~⑥ 改进位与 33 关节骨骼角度</strong>，不用打卡，测完就能出战报分享。
            </p>
            ${
              !env.isStandalonePWA
                ? `<div style="margin-top:10px;">
                    <button type="button" class="btn btn-signal btn-sm" id="btn-hero-pwa-install">
                      <span style="width:15px;height:15px;display:inline-flex;">${ICONS.phone}</span>
                      装到手机桌面（雪场无网也能用）
                    </button>
                  </div>`
                : ''
            }
          </div>

          <div class="angle-matrix-box" aria-label="三视角分析重点">
            <div style="font-size:12px;font-weight:800;color:var(--glacier-bright);letter-spacing:0.03em;">
              三视角专属诊断矩阵 · 拍哪面都能精准看懂
            </div>
            <div class="angle-matrix-row">
              <span class="angle-matrix-tag">侧面拍</span>
              <span>查<strong>坐后座 (Backseat)</strong>、小腿顶鞋舌、折髋与双手前架</span>
            </div>
            <div class="angle-matrix-row">
              <span class="angle-matrix-tag">正面拍</span>
              <span>查<strong>顶胯反弓 (C型)</strong>、外侧腿施压、防内八字 (A-Frame) 与双肩水平</span>
            </div>
            <div class="angle-matrix-row">
              <span class="angle-matrix-tag">背面拍</span>
              <span>查<strong>换刃重心过板心</strong>、双小腿平行度、防甩肩与跟拍连贯性</span>
            </div>
          </div>
        </section>

        ${
          env.warnings.length > 0
            ? env.warnings
                .map(
                  (w) => `
                <section class="env-banner env-banner-${w.level}">
                  <strong>${escapeHtml(w.title)}</strong>
                  <span>${escapeHtml(w.detail)}</span>
                </section>`
                )
                .join('')
            : ''
        }

        <!-- Level + Angle Quick Setup & Dual Capture Dropzone -->
        <section class="card stack-md" id="capture-dropzone">
          <div class="row-between" style="flex-wrap:wrap;gap:10px;">
            <div class="row-wrap">
              <span style="font-size:13px;font-weight:700;color:var(--ink-secondary);">当前阶段</span>
              <div class="segmented" id="home-level-seg">
                ${SKI_LEVELS.map(
                  (lv) => `<button type="button" data-lv="${lv.id}" class="${lv.id === selectedLevel ? 'active' : ''}">${lv.name}</button>`
                ).join('')}
              </div>
            </div>
            <div class="row-wrap">
              <span style="font-size:13px;font-weight:700;color:var(--ink-secondary);">拍摄视角</span>
              <div class="segmented" id="home-angle-seg">
                ${CAMERA_ANGLES.map(
                  (a) => `<button type="button" data-ang="${a.id}" class="${a.id === selectedAngle ? 'active' : ''}">${a.shortName}</button>`
                ).join('')}
              </div>
            </div>
          </div>

          <div class="capture-grid">
            <button type="button" class="action-tile action-tile-primary" id="btn-start-record">
              <div class="action-tile-icon">${ICONS.video}</div>
              <div>
                <div class="action-tile-title">实时对位录像</div>
                <div class="action-tile-desc">内置侧面 / 正面 / 背面参考线，雪友帮拍或倒计时自拍</div>
              </div>
            </button>

            <label for="input-gallery-video" class="action-tile file-tile-label" id="btn-pick-gallery">
              <input type="file" id="input-gallery-video" accept="video/*" class="file-overlay-input" />
              <div class="action-tile-icon">${ICONS.upload}</div>
              <div>
                <div class="action-tile-title">从相册选视频分析</div>
                <div class="action-tile-desc">支持手机实拍 MP4 / MOV / 慢动作，电脑可直接拖入视频</div>
              </div>
            </label>
          </div>
        </section>

        <!-- Zero-Friction 3-Angle Real Alpine Demo Runs -->
        <section class="stack-sm">
          <div>
            <h2 class="section-heading" style="font-size:18px;">立刻实测 · 侧面 / 正面 / 背面真实雪道示范</h2>
            <p class="section-sub">点任意视角，直接体验本地离线 MediaPipe 33 关节骨骼检测、①~⑥ 好坏标识与战报生成</p>
          </div>
          <div class="sample-grid">
            ${SAMPLE_RUNS.map(
              (sp) => `
              <button type="button" class="sample-card" data-sample-id="${sp.id}" id="btn-demo-${sp.id}">
                <div class="sample-thumb-wrap">
                  <img src="${sp.poster}" alt="${escapeHtml(sp.title)}" loading="lazy" />
                  <span class="sample-play-dot">${ICONS.play}</span>
                </div>
                <div style="flex:1;min-width:0;">
                  <div class="sample-title">${escapeHtml(sp.title)}</div>
                  <div class="sample-sub">${escapeHtml(sp.subtitle)}</div>
                </div>
              </button>
            `
            ).join('')}
          </div>
        </section>
      </div>
    `;

    bindHomeEvents();
  };

  const bindHomeEvents = () => {
    container.querySelector('#btn-hero-pwa-install')?.addEventListener('click', () => {
      onOpenInstallGuide?.();
    });

    container.querySelectorAll('#home-level-seg button').forEach((btn) => {
      btn.addEventListener('click', () => {
        selectedLevel = btn.dataset.lv;
        container.querySelectorAll('#home-level-seg button').forEach((b) => b.classList.toggle('active', b === btn));
      });
    });

    container.querySelectorAll('#home-angle-seg button').forEach((btn) => {
      btn.addEventListener('click', () => {
        selectedAngle = btn.dataset.ang;
        container.querySelectorAll('#home-angle-seg button').forEach((b) => b.classList.toggle('active', b === btn));
      });
    });

    container.querySelector('#btn-start-record')?.addEventListener('click', () => {
      rhythmAudio.unlock();
      openRecordSheet();
    });

    const galInput = container.querySelector('#input-gallery-video');
    galInput?.addEventListener('change', (e) => {
      const file = e.target.files?.[0];
      try {
        e.target.value = '';
      } catch {}
      if (!file) return;
      rhythmAudio.unlock();
      runAnalysis(file, { level: selectedLevel, angle: selectedAngle });
    });

    // Desktop drag & drop video upload
    const dz = container.querySelector('#capture-dropzone');
    if (dz) {
      ['dragenter', 'dragover'].forEach((ev) => {
        dz.addEventListener(ev, (e) => {
          e.preventDefault();
          dz.classList.add('dropzone-active');
        });
      });
      ['dragleave', 'drop'].forEach((ev) => {
        dz.addEventListener(ev, (e) => {
          e.preventDefault();
          dz.classList.remove('dropzone-active');
        });
      });
      dz.addEventListener('drop', (e) => {
        const file = e.dataTransfer?.files?.[0];
        if (file) runAnalysis(file, { level: selectedLevel, angle: selectedAngle });
      });
    }

    container.querySelectorAll('[data-sample-id]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const sample = SAMPLE_RUNS.find((s) => s.id === btn.dataset.sampleId);
        if (sample) runSample(sample);
      });
    });
  };

  renderHome();

  return () => {
    activeAbort?.abort();
    activeAbort = null;
    closeSheet();
    releaseVideoUrl();
    if (cleanupReport) cleanupReport();
  };
}
