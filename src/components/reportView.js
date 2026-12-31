import {
  BOARD_STANCES,
  SKI_LEVELS,
  getAngleColor,
  getAngleLabel,
  getAngleShort,
  getLevelById,
  getStanceById
} from '../core/skiConstants.js';
import {
  autoSelectBestTrimRange,
  reanalyzeSkiRecord,
  relockRiderFromTap,
  renderSkiStage,
  stageNormToVideoNorm
} from '../core/skiAnalyzer.js';
import { rhythmAudio } from '../core/rhythmAudio.js';
import { ICONS, escapeHtml, formatDateTime } from './icons.js';
import { openShareModal } from './shareModal.js';

const RUN_FEEL_TAGS = ['走刃丝滑', '前刃顶胯稳', '有点压后脚', '后刃坐马桶', '换刃略反拧', '有点搓雪'];

function findBracketingFrames(frames, sec) {
  if (!frames?.length) return { idx: 0, nextIdx: 0, alpha: 0 };
  if (sec <= frames[0].time) return { idx: 0, nextIdx: 0, alpha: 0 };
  const last = frames.length - 1;
  if (sec >= frames[last].time) return { idx: last, nextIdx: last, alpha: 0 };

  for (let i = 0; i < last; i++) {
    const t0 = frames[i].time;
    const t1 = frames[i + 1].time;
    if (sec >= t0 && sec <= t1) {
      const span = Math.max(0.001, t1 - t0);
      const alpha = Math.max(0, Math.min(1, (sec - t0) / span));
      return { idx: i, nextIdx: i + 1, alpha };
    }
  }
  return { idx: 0, nextIdx: 0, alpha: 0 };
}

function statusPillClass(statusId) {
  if (statusId === 'good') return 'pill-good';
  if (statusId === 'warn') return 'pill-warn';
  return 'pill-bad';
}

function statusColorOf(statusId) {
  if (statusId === 'good') return 'var(--good)';
  if (statusId === 'warn') return 'var(--warn)';
  return 'var(--bad)';
}

export function mountReportView(container, options) {
  const {
    record: initialRecord,
    videoPlaybackUrl = null,
    fromHistory = false,
    onDelete,
    onBack,
    onUpdateRecord,
    showToast
  } = options;

  let record = initialRecord;
  let overlayMode = 'coach'; // 'coach' | 'skeleton' | 'clean'
  let zoomMode = (record.quality?.lockedFrames || 0) > 0 ? 'follow' : 'wide'; // 'follow' | 'wide'
  let tapLockMode = false;
  let tapLockBusy = false;
  let tapPulsePt = null;
  let playbackRate = 0.5;
  let activeCheckpointNum = record.coaching?.primaryFocus?.checkpointNum || null;
  let currentFrameIdx = record.geometry?.phaseIndices?.T3 ?? Math.floor((record.frames?.length || 1) * 0.5);
  let recalibrateOpen = false;
  let auditExpanded = false;
  let isPlaying = false;
  let flipbookTimer = null;
  let rafId = null;
  let lastHitTargets = [];
  let lastCropView = null;
  let deleteArmed = false;
  let deleteTimer = null;
  const imgCache = new Map();

  const stopPlaybackLoops = () => {
    if (rafId) {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
    if (flipbookTimer) {
      clearInterval(flipbookTimer);
      flipbookTimer = null;
    }
    if (deleteTimer) {
      clearTimeout(deleteTimer);
      deleteTimer = null;
    }
    rhythmAudio.stopSpeech();
  };

  const getCachedImage = (src, onLoadCb) => {
    if (!src) return null;
    const hit = imgCache.get(src);
    if (hit) {
      if (hit.complete && hit.naturalWidth > 0) return hit;
      if (onLoadCb) hit.addEventListener('load', onLoadCb, { once: true });
      return null;
    }
    const im = new Image();
    im.onload = () => onLoadCb?.();
    im.src = src;
    imgCache.set(src, im);
    return im.complete && im.naturalWidth > 0 ? im : null;
  };

  const resolveStillSrc = (idx) => {
    const t2Idx = record.geometry?.phaseIndices?.T2;
    const t3Idx = record.geometry?.phaseIndices?.T3;
    if (idx === t3Idx && record.heroApexUrl) return record.heroApexUrl;
    if (idx === t2Idx && record.heroEntryUrl) return record.heroEntryUrl;
    return record.frames?.[idx]?.thumb || record.heroApexUrl || '';
  };

  const renderAll = () => {
    stopPlaybackLoops();
    isPlaying = false;

    const level = getLevelById(record.level);
    const stance = getStanceById(record.stance);
    const { metrics, coaching, rawStats, keyframes, frames = [] } = record;
    const audit = coaching.detectionAudit;
    const checkpoints = coaching.checkpoints || [];
    const skeletalMetrics = coaching.skeletalMetrics || [];
    const lockedCount = record.quality?.lockedFrames ?? 0;
    const trim = record.trimRange || { start: 0, end: Math.max(0, frames.length - 1) };

    const radius = 44;
    const circ = 2 * Math.PI * radius;
    const displayScore = lockedCount > 0 ? metrics.total : 0;
    const dashOff = circ * (1 - Math.max(0, Math.min(100, displayScore)) / 100);
    const ringColor = lockedCount === 0 ? '#F59E0B' : metrics.total >= 82 ? '#10B981' : metrics.total >= 68 ? '#F59E0B' : '#EF4444';

    const vw = record.videoWidth || 854;
    const vh = record.videoHeight || 480;
    const safeIdx = Math.max(0, Math.min(frames.length - 1, currentFrameIdx));
    currentFrameIdx = safeIdx;
    const curFrame = frames[safeIdx];

    const effectiveFollow = zoomMode === 'follow' && !tapLockMode && Boolean(curFrame?.camBox);
    const stageAspectCss = effectiveFollow ? '4 / 3' : `${vw} / ${vh}`;
    const stageMaxW = effectiveFollow ? '100%' : `min(100%, calc(480px * ${vw} / ${vh}))`;

    const currentPhaseObj = keyframes.find((k) => k.frameIndex === safeIdx) || null;
    const curAngle = curFrame?.frameAngle && curFrame.frameAngle !== 'unknown' ? curFrame.frameAngle : null;
    const activeAuditClass = audit.level === 'high' ? 'audit-high' : audit.level === 'mid' ? 'audit-mid' : 'audit-low';
    const auditPillClass = audit.level === 'high' ? 'pill-good' : audit.level === 'mid' ? 'pill-warn' : 'pill-bad';

    const trimStartSec = frames[trim.start]?.time ?? 0;
    const trimEndSec = frames[trim.end]?.time ?? record.duration ?? 0;
    const isTrimmed = trim.start > 0 || trim.end < Math.max(0, frames.length - 1);

    container.innerHTML = `
      <div class="stack-md" id="report-root">
        <div class="row-between" style="flex-wrap:wrap;">
          <button type="button" class="btn btn-secondary btn-sm" id="btn-report-back">
            ${fromHistory ? '← 返回历史对比' : '← 返回测滑行'}
          </button>
          <div class="row-wrap">
            <button type="button" class="btn btn-signal btn-sm" id="btn-top-share">
              <span style="width:14px;height:14px;display:inline-flex;">${ICONS.share}</span>
              分享战报
            </button>
            <span style="font-size:12px;color:var(--ink-muted);" class="tabular">${formatDateTime(record.createdAt)}</span>
          </div>
        </div>

        <div class="report-layout">
          <!-- LEFT COLUMN: Unified Virtual Gimbal Smart Follow-Zoom Stage + Perspective Ribbon + Trim -->
          <div class="stack-sm report-left-col">
            <div class="telemetry-stage-card">
              <!-- Row 1: Overlay mode + Current frame phase/time -->
              <div class="row-between" style="margin-bottom:8px;flex-wrap:wrap;gap:6px;">
                <div class="segmented segmented-dark" role="tablist" aria-label="画面标线切换">
                  <button type="button" data-ov="coach" class="${overlayMode === 'coach' ? 'active' : ''}">教练标号 ①~⑥</button>
                  <button type="button" data-ov="skeleton" class="${overlayMode === 'skeleton' ? 'active' : ''}">骨骼角度</button>
                  <button type="button" data-ov="clean" class="${overlayMode === 'clean' ? 'active' : ''}">原画面</button>
                </div>
                <span class="tabular" id="stage-frame-meta" style="font-size:12px;color:var(--ink-on-alpine-muted);font-weight:700;">
                  ${currentPhaseObj ? `${currentPhaseObj.code} ${currentPhaseObj.name}` : `第 ${safeIdx + 1}/${frames.length} 帧`} · ${(curFrame?.time ?? 0).toFixed(2)}s${curAngle ? ` · ${getAngleShort(curAngle)}` : ''}
                </span>
              </div>

              <!-- Row 2: Smart Follow-Zoom Toggle + Tap-to-Lock Rider Button -->
              <div class="stage-toolbar-sub">
                <div class="segmented segmented-dark" id="zoom-mode-seg" aria-label="画面视野切换">
                  <button type="button" data-zm="follow" class="${zoomMode === 'follow' && !tapLockMode ? 'active' : ''}">追焦放大</button>
                  <button type="button" data-zm="wide" class="${zoomMode === 'wide' || tapLockMode ? 'active' : ''}">全景视野</button>
                </div>
                <button type="button" class="tap-lock-btn ${tapLockMode ? 'active' : ''}" id="btn-tap-lock" title="若远景没锁准人物，点此再点击画面中的滑手重新追踪">
                  <span>🎯</span>
                  <span>${tapLockMode ? '取消纠偏' : '点人纠偏'}</span>
                </button>
              </div>

              ${
                tapLockMode
                  ? `<div class="tap-lock-banner" id="tap-lock-banner">
                      <strong>点人纠偏已开启：</strong>请直接在下方全景画面中轻点滑手躯干正中，系统会自动裁剪高清块并双向重锁全片 33 关节骨骼。
                    </div>`
                  : ''
              }

              <!-- Unified Single-Canvas Virtual Gimbal Viewport (Zero video/skeleton drift!) -->
              <div class="stage-canvas-shell" id="stage-canvas-shell">
                <div id="stage-media-fit" style="position:relative;width:100%;max-height:480px;aspect-ratio:${stageAspectCss};max-width:${stageMaxW};margin:0 auto;">
                  <canvas
                    id="report-stage-canvas"
                    class="stage-canvas ${tapLockMode ? 'tap-lock-active' : ''}"
                    title="${tapLockMode ? '请直接点击滑手身体正中重新锁定' : '点击两侧编号 ①~⑥ 查看该处诊断'}"
                  ></canvas>
                  <div class="tap-lock-overlay" id="tap-lock-progress" style="display:none;">
                    <div class="tap-lock-progress-box">
                      <div style="font-weight:800;font-size:14px;color:#fff;" id="tap-lock-msg">正在重新锁定滑手…</div>
                      <div class="progress-track" style="margin-top:8px;background:rgba(255,255,255,0.16);">
                        <div class="progress-fill" id="tap-lock-fill" style="width:15%;"></div>
                      </div>
                    </div>
                  </div>
                </div>
                ${
                  videoPlaybackUrl
                    ? `<video id="report-video" src="${escapeHtml(videoPlaybackUrl)}" playsinline muted preload="auto" style="position:fixed;left:0;top:0;width:4px;height:4px;opacity:0.01;pointer-events:none;z-index:-1;"></video>`
                    : ''
                }
              </div>

              <!-- Playback + Speed + Segment Trim / Keyframe Drawer Toggle -->
              <div class="stage-controls-row">
                <div style="display:flex;align-items:center;gap:8px;">
                  <button type="button" class="play-fab" id="btn-stage-play" aria-label="播放或暂停">
                    <span id="play-fab-icon" style="display:inline-flex;">${ICONS.play}</span>
                  </button>
                  <div class="segmented segmented-dark" id="speed-seg">
                    <button type="button" data-spd="0.25" class="${playbackRate === 0.25 ? 'active' : ''}">0.25x</button>
                    <button type="button" data-spd="0.5" class="${playbackRate === 0.5 ? 'active' : ''}">0.5x</button>
                    <button type="button" data-spd="1" class="${playbackRate === 1 ? 'active' : ''}">1.0x</button>
                  </div>
                </div>
                <button type="button" class="btn btn-sm" id="btn-toggle-recal" style="background:rgba(255,255,255,0.11);color:#fff;min-height:34px;">
                  <span style="width:14px;height:14px;display:inline-flex;">${ICONS.sliders}</span>
                  ${recalibrateOpen ? '收起框选' : '✂️ 框选片段'}
                </button>
              </div>

              <div class="scrubber-row">
                <span style="font-size:11px;color:var(--ink-on-alpine-muted);" class="tabular">帧</span>
                <input type="range" id="frame-scrubber" class="scrubber-range" min="0" max="${Math.max(0, frames.length - 1)}" step="1" value="${safeIdx}" aria-label="逐帧拖动滑行进度" />
                <span id="scrubber-time-lbl" style="font-size:11.5px;color:var(--glacier-bright);font-weight:700;min-width:44px;text-align:right;" class="tabular">${(curFrame?.time ?? 0).toFixed(2)}s</span>
              </div>

              <!-- Per-Frame Camera Angle Ribbon (侧面 / 正面 / 背面) + Trim Range Highlight -->
              <div class="angle-ribbon-wrap" aria-label="逐帧视角变化与分析片段">
                <div class="angle-ribbon" id="angle-ribbon">
                  ${frames
                    .map((fr, idx) => {
                      const inTrim = idx >= trim.start && idx <= trim.end;
                      const isCur = idx === safeIdx;
                      const col = fr.detected ? getAngleColor(fr.frameAngle) : '#475569';
                      const lbl = fr.detected ? getAngleShort(fr.frameAngle) : '未锁定';
                      return `<button type="button" class="angle-seg ${inTrim ? 'in-trim' : 'out-trim'} ${isCur ? 'current' : ''}" data-seg-idx="${idx}" style="background:${col};" title="第 ${idx + 1} 帧 (${fr.time}s) · ${lbl}"></button>`;
                    })
                    .join('')}
                </div>
                <div class="angle-legend">
                  <div class="angle-legend-dots">
                    <span><i style="background:#FF5A1F;"></i>侧面</span>
                    <span><i style="background:#38BDF8;"></i>正面</span>
                    <span><i style="background:#10B981;"></i>背面</span>
                    <span><i style="background:#475569;"></i>未锁</span>
                  </div>
                  <span class="tabular" style="color:${isTrimmed ? 'var(--glacier-bright)' : 'var(--ink-on-alpine-muted)'};font-weight:700;">
                    ${isTrimmed ? `已框选 ${trimStartSec.toFixed(1)}s~${trimEndSec.toFixed(1)}s` : `全片 ${trimStartSec.toFixed(1)}s~${trimEndSec.toFixed(1)}s`}
                  </span>
                </div>
              </div>

              <!-- Segment Trimmer + Keyframe Recalibrator Drawer -->
              <div id="recal-drawer" style="display:${recalibrateOpen ? 'flex' : 'none'};margin-top:10px;padding:11px;border-radius:12px;background:rgba(255,255,255,0.07);flex-direction:column;gap:10px;">
                <div class="stack-xs">
                  <div style="font-size:12px;color:var(--glacier-bright);font-weight:700;">
                    ✂️ 框选最清晰的 2~5 秒转弯片段（避开视角切换或遮挡段，即时重算）：
                  </div>
                  <div class="trim-controls-grid">
                    <button type="button" class="btn btn-sm" id="btn-trim-start" style="background:rgba(56,189,248,0.2);color:#E0F2FE;">设为起点 [</button>
                    <button type="button" class="btn btn-sm" id="btn-trim-end" style="background:rgba(56,189,248,0.2);color:#E0F2FE;">设为终点 ]</button>
                    <button type="button" class="btn btn-sm" id="btn-trim-reset" style="background:rgba(255,255,255,0.12);color:#fff;">恢复全片</button>
                  </div>
                </div>
                <div class="stack-xs" style="border-top:1px solid rgba(255,255,255,0.1);padding-top:8px;">
                  <div style="font-size:11.5px;color:var(--ink-on-alpine-muted);font-weight:600;">
                    进阶：手动微调当前弯的关键帧（可选）
                  </div>
                  <div class="trim-controls-grid">
                    <button type="button" class="btn btn-sm" data-set-phase="T1" style="background:rgba(255,255,255,0.12);color:#fff;">设为换刃 T1</button>
                    <button type="button" class="btn btn-sm" data-set-phase="T3" style="background:rgba(255,255,255,0.12);color:#fff;">设为施压 T3</button>
                    <button type="button" class="btn btn-sm" data-set-phase="T5" style="background:rgba(255,255,255,0.12);color:#fff;">设为释放 T5</button>
                  </div>
                </div>
              </div>

              <!-- 5-Phase Turn Strip (T1..T5) -->
              <div class="phase-strip" id="phase-strip">
                ${keyframes
                  .map((kf) => {
                    const isAct = kf.frameIndex === safeIdx;
                    const badgeBg =
                      kf.badgeStatus === 'bad'
                        ? '#EF4444'
                        : kf.badgeStatus === 'warn'
                        ? '#F59E0B'
                        : '#10B981';
                    return `
                      <button type="button" class="phase-btn ${isAct ? 'active' : ''}" data-kf-idx="${kf.frameIndex}" data-kf-id="${kf.id}" id="kf-btn-${kf.id}">
                        <div class="phase-thumb-box">
                          <img src="${kf.thumb}" alt="${kf.name}" />
                          <span class="phase-code-tag">${kf.code}</span>
                          ${
                            kf.badgeNum
                              ? `<span class="phase-pin-badge" style="background:${badgeBg};" title="此帧标号 ${kf.badgeCircle}">${kf.badgeNum}</span>`
                              : ''
                          }
                        </div>
                        <span class="phase-name">${kf.name}</span>
                        <span class="phase-time tabular">${kf.time}s</span>
                      </button>
                    `;
                  })
                  .join('')}
              </div>

              <div style="margin-top:10px;font-size:11.5px;color:var(--ink-on-alpine-muted);display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap;">
                <span>💡 两侧引线标号 <strong>①~⑥</strong> 不挡人物，点圆点即看该处诊断</span>
                <span class="tabular">绿=达标 · 黄=可优化 · 红=优先改</span>
              </div>
            </div>

            <!-- Live 3-Angle, Skill Level & Stance Switcher (instant re-score!) -->
            <div class="card stack-xs" style="padding:13px 15px;">
              <div style="font-size:12.5px;font-weight:700;color:var(--ink-secondary);">
                视角、阶段与单板站姿（切换后评分与建议即时重算）
              </div>
              <div class="row-between" style="flex-wrap:wrap;gap:8px;margin-top:4px;">
                <div class="segmented" id="report-angle-seg">
                  <button type="button" data-ang="auto" class="${record.angleSource !== 'manual' ? 'active' : ''}">自动</button>
                  <button type="button" data-ang="side" class="${record.angleSource === 'manual' && record.angle === 'side' ? 'active' : ''}">侧面</button>
                  <button type="button" data-ang="front" class="${record.angleSource === 'manual' && record.angle === 'front' ? 'active' : ''}">正面</button>
                  <button type="button" data-ang="back" class="${record.angleSource === 'manual' && record.angle === 'back' ? 'active' : ''}">背面</button>
                </div>
                <div class="segmented" id="report-stance-seg">
                  ${BOARD_STANCES.map(
                    (st) => `<button type="button" data-st="${st.id}" class="${st.id === stance.id ? 'active' : ''}">${st.shortName}</button>`
                  ).join('')}
                </div>
              </div>
              <div style="margin-top:2px;">
                <div class="segmented" id="report-level-seg">
                  ${SKI_LEVELS.map(
                    (lv) => `<button type="button" data-lv="${lv.id}" class="${lv.id === record.level ? 'active' : ''}">${lv.name}</button>`
                  ).join('')}
                </div>
              </div>
            </div>
          </div>

          <!-- RIGHT COLUMN: Audit + Score + #1 Fix + Skeletal Angles + 6 Checkpoints -->
          <div class="stack-md">
            <!-- 1. Transparent AI Tracking & Lock Audit -->
            <div class="audit-banner ${activeAuditClass}" id="detection-audit-card">
              <div class="row-between" style="flex-wrap:wrap;gap:8px;">
                <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
                  <span class="pill ${auditPillClass}">
                    <span style="width:14px;height:14px;display:inline-flex;">${ICONS.shield}</span>
                    ${escapeHtml(audit.badge)}
                  </span>
                  <span style="font-size:12px;color:var(--ink-muted);">
                    高清局部 ROI 追焦 · 绝不画假骨骼
                  </span>
                </div>
                <div class="row-wrap">
                  ${
                    lockedCount === 0
                      ? `<button type="button" class="btn btn-signal btn-sm" id="btn-audit-tap-lock" style="min-height:30px;padding:0 11px;">
                          🎯 点人纠偏锁滑手
                        </button>`
                      : `<button type="button" class="btn btn-outline btn-sm" id="btn-inspect-skeleton" style="min-height:30px;padding:0 10px;">
                          ${overlayMode === 'skeleton' ? '返回标号线' : '看实时骨骼角'}
                        </button>`
                  }
                  <button type="button" class="btn btn-secondary btn-sm" id="btn-toggle-audit" style="min-height:30px;padding:0 10px;">
                    ${auditExpanded ? '收起体检' : '识别详情'}
                  </button>
                </div>
              </div>
              <p style="margin:7px 0 0;font-size:12.5px;color:var(--ink-secondary);line-height:1.5;">
                ${escapeHtml(audit.summary)}
              </p>
              <div class="audit-checks-grid" id="audit-checks-grid" style="display:${auditExpanded ? 'grid' : 'none'};">
                ${audit.checks
                  .map(
                    (ck) => `
                  <div class="audit-check-item">
                    <div style="font-weight:700;color:${ck.ok ? 'var(--good)' : 'var(--warn)'};">
                      ${ck.ok ? '✓' : '⚠'} ${escapeHtml(ck.label)}
                    </div>
                    <div style="color:var(--ink-muted);margin-top:2px;">${escapeHtml(ck.detail)}</div>
                  </div>
                `
                  )
                  .join('')}
              </div>
            </div>

            <!-- 2. Score Ring + Snowboard Grade + Audio Coach -->
            <div class="card stack-md">
              <div class="score-hero">
                <div class="score-ring-wrap">
                  <svg viewBox="0 0 104 104" width="104" height="104">
                    <circle cx="52" cy="52" r="${radius}" fill="none" stroke="#E5EDF5" stroke-width="9"/>
                    <circle cx="52" cy="52" r="${radius}" fill="none" stroke="${ringColor}" stroke-width="9"
                      stroke-linecap="round"
                      stroke-dasharray="${circ.toFixed(1)}"
                      stroke-dashoffset="${dashOff.toFixed(1)}"
                      transform="rotate(-90 52 52)"/>
                  </svg>
                  <div class="score-ring-center">
                    <span class="score-big-num tabular">${lockedCount > 0 ? metrics.total : '--'}</span>
                    <span class="score-sub-label">${lockedCount > 0 ? '单板评分' : '待锁人物'}</span>
                  </div>
                </div>

                <div style="flex:1;min-width:190px;" class="stack-xs">
                  <div class="row-wrap">
                    <span class="grade-badge">${lockedCount > 0 ? escapeHtml(coaching.grade) : '—'}</span>
                    <span class="pill ${lockedCount > 0 ? 'pill-good' : 'pill-warn'}">${lockedCount > 0 ? escapeHtml(coaching.gradeLabel) : '请点人纠偏'}</span>
                    <span class="pill pill-muted">${escapeHtml(getAngleLabel(record.angle))}</span>
                    <span class="pill pill-muted">${escapeHtml(level.name)}</span>
                    <span class="pill pill-muted">${escapeHtml(stance.shortName)}</span>
                  </div>
                  <p style="margin:4px 0 0;font-size:15.5px;font-weight:700;color:var(--ink-primary);line-height:1.45;">
                    ${escapeHtml(coaching.verdictHeadline)}
                  </p>
                  <div class="row-wrap" style="margin-top:4px;">
                    <button type="button" class="btn btn-secondary btn-sm" id="btn-speak-coach">
                      <span style="width:15px;height:15px;display:inline-flex;">${ICONS.volume}</span>
                      语音听点评
                    </button>
                    <span style="font-size:12px;color:var(--ink-muted);" class="tabular">
                      片段周期约 ${rawStats.turnDurationSec}s
                    </span>
                  </div>
                </div>
              </div>
            </div>

            <!-- 3. #1 Priority Action ("下一趟只改这 1 件事") -->
            <div class="priority-card" id="priority-focus-card">
              <div class="priority-eyebrow">
                <span>🎯 下一趟雪道只改这 1 件事</span>
                <button type="button" class="btn btn-glacier btn-sm" id="btn-jump-primary" style="min-height:28px;padding:0 11px;font-size:11.5px;">
                  ${lockedCount > 0 ? `定位到画面 ${escapeHtml(coaching.primaryFocus.circle)}` : '🎯 立刻点人纠偏'}
                </button>
              </div>
              <div style="font-size:18px;font-weight:800;line-height:1.35;">
                ${escapeHtml(coaching.primaryFocus.title)}
              </div>
              <div style="font-size:13.5px;color:rgba(244,248,252,0.84);line-height:1.55;">
                <strong style="color:#fff;">雪道影响：</strong>${escapeHtml(coaching.primaryFocus.whyItMatters)}
              </div>
              <div class="priority-cue">
                上雪口令：${escapeHtml(coaching.primaryFocus.cue)}
              </div>
              <div class="priority-drill">
                <strong style="color:var(--glacier-bright);">雪道 3 分钟 Drill · ${escapeHtml(coaching.primaryFocus.drillTitle)}</strong>
                <div style="margin-top:3px;">${escapeHtml(coaching.primaryFocus.drillDetail)}</div>
              </div>
            </div>

            <!-- 4. Major Skeletal Angles Panel (主要骨骼角度分析) -->
            <div class="card stack-sm" id="skeletal-angles-panel">
              <div class="row-between" style="flex-wrap:wrap;">
                <div>
                  <h2 class="section-heading" style="font-size:17px;">主要骨骼角度测算</h2>
                  <p class="section-sub">仅基于已锁定真实滑手帧提取的 33 关节单板核心参数</p>
                </div>
                <button type="button" class="btn btn-outline btn-sm" id="btn-open-skeleton-mode" style="min-height:30px;">
                  <span style="width:14px;height:14px;display:inline-flex;">${ICONS.skeleton}</span>
                  显示骨骼图层
                </button>
              </div>
              <div class="skeletal-grid">
                ${skeletalMetrics
                  .map(
                    (sm) => `
                  <div class="skeletal-tile">
                    <div class="row-between" style="gap:4px;">
                      <span class="skeletal-tile-lbl">${escapeHtml(sm.label)}</span>
                      <span style="width:8px;height:8px;border-radius:50%;background:${statusColorOf(sm.status)};flex-shrink:0;"></span>
                    </div>
                    <div class="skeletal-tile-val tabular" style="color:${statusColorOf(sm.status)};">${escapeHtml(sm.value)}</div>
                    <div class="skeletal-tile-ref tabular">参考 ${escapeHtml(sm.target)}</div>
                    <div style="font-size:11px;color:var(--ink-secondary);line-height:1.35;margin-top:2px;">${escapeHtml(sm.note)}</div>
                  </div>
                `
                  )
                  .join('')}
              </div>
            </div>

            <!-- 5. 6 Numbered Interactive Checkpoints (①..⑥) -->
            <div class="card stack-sm" id="checkpoints-panel">
              <div>
                <h2 class="section-heading" style="font-size:17px;">6 处单板动作诊断明细（①~⑥）</h2>
                <p class="section-sub">点击任意一项，左侧追焦画面自动跳转对应关键帧并高亮引线标出改进位置</p>
              </div>

              <div class="checkpoint-list">
                ${checkpoints
                  .map((cp) => {
                    const isAct = activeCheckpointNum === cp.num;
                    return `
                      <button type="button" class="checkpoint-card ${isAct ? 'active' : ''}" data-cp-num="${cp.num}" id="cp-card-${cp.num}">
                        <div class="row-between" style="gap:10px;">
                          <div style="display:flex;align-items:center;gap:10px;">
                            <span class="cp-num-dot" style="background:${cp.statusColor};">${cp.num}</span>
                            <div>
                              <div style="display:flex;align-items:center;gap:7px;flex-wrap:wrap;">
                                <strong style="font-size:15px;">${escapeHtml(cp.label)}</strong>
                                <span class="pill ${statusPillClass(cp.statusId)}" style="padding:2px 8px;font-size:11px;">
                                  ${cp.statusSymbol} ${cp.statusLabel}
                                </span>
                                <span style="font-size:11.5px;color:var(--ink-muted);">${escapeHtml(cp.phaseId)} ${escapeHtml(cp.phaseLabel)}</span>
                              </div>
                              <div style="font-size:12.5px;color:var(--ink-secondary);margin-top:2px;" class="tabular">
                                实测：<strong>${escapeHtml(cp.measuredText)}</strong> · ${escapeHtml(cp.proRangeText)}
                              </div>
                            </div>
                          </div>
                          <div style="text-align:right;flex-shrink:0;">
                            <strong style="font-size:19px;color:${cp.statusColor};" class="tabular">${cp.score}</strong>
                            <span style="font-size:11px;color:var(--ink-muted);">分</span>
                          </div>
                        </div>

                        <div class="metric-bar-track" style="margin-top:9px;">
                          <div class="metric-bar-fill" style="width:${cp.score}%;background:${cp.statusColor};"></div>
                        </div>

                        <p style="margin:8px 0 0;font-size:13px;color:var(--ink-secondary);line-height:1.55;">
                          ${escapeHtml(cp.shortSummary)}
                        </p>
                        ${
                          cp.statusId !== 'good'
                            ? `<div style="margin-top:7px;padding:7px 10px;border-radius:9px;background:var(--bg-canvas);font-size:12px;color:var(--ink-primary);">
                                <strong>口令：</strong>${escapeHtml(cp.cue)}
                              </div>`
                            : ''
                        }
                      </button>
                    `;
                  })
                  .join('')}
              </div>
            </div>

            <!-- 6. Strengths & Run Feel Tags -->
            <div class="card-tint stack-xs">
              <strong style="font-size:14px;color:var(--bg-alpine);">✨ 这趟做得稳的地方</strong>
              ${coaching.strengths
                .map((s) => `<div style="font-size:13.5px;color:var(--ink-primary);">• ${escapeHtml(s)}</div>`)
                .join('')}
            </div>

            <div class="card stack-sm" style="padding:15px 16px;">
              <div class="row-between">
                <strong style="font-size:14px;">🏷️ 记一下这趟滑行体感（可选）</strong>
                ${record.runFeel ? `<span class="pill pill-alpine">${escapeHtml(record.runFeel)}</span>` : ''}
              </div>
              <div class="chip-row" id="run-feel-row">
                ${RUN_FEEL_TAGS.map(
                  (tag) => `
                  <button type="button" class="choice-chip ${record.runFeel === tag ? 'selected' : ''}" data-feel-tag="${tag}" style="padding:5px 12px;font-size:12.5px;">
                    ${tag}
                  </button>`
                ).join('')}
              </div>
            </div>

            <!-- 7. Bottom Actions -->
            <div style="display:flex;gap:10px;flex-wrap:wrap;">
              <button type="button" class="btn btn-signal" id="btn-open-share" style="flex:1.25;min-width:165px;">
                <span style="width:18px;height:18px;display:inline-flex;">${ICONS.share}</span>
                生成追焦战报分享
              </button>
              <button type="button" class="btn btn-outline" id="btn-next-run" style="flex:1;min-width:125px;">
                ${fromHistory ? '返回列表' : '🎥 再测一趟'}
              </button>
              ${
                onDelete
                  ? `<button type="button" class="btn btn-danger-soft btn-sm" id="btn-delete-rec" style="min-height:46px;padding:0 14px;">
                      <span style="width:16px;height:16px;display:inline-flex;">${ICONS.trash}</span>
                      <span id="del-rec-lbl">${deleteArmed ? '确认删' : '删除'}</span>
                    </button>`
                  : ''
              }
            </div>
          </div>
        </div>
      </div>
    `;

    wireInteractions();
  };

  const wireInteractions = () => {
    const videoEl = container.querySelector('#report-video');
    const stageCanvas = container.querySelector('#report-stage-canvas');
    const stageMediaFit = container.querySelector('#stage-media-fit');
    const scrubber = container.querySelector('#frame-scrubber');
    const scrubberLbl = container.querySelector('#scrubber-time-lbl');
    const frameMeta = container.querySelector('#stage-frame-meta');
    const playIcon = container.querySelector('#play-fab-icon');
    const frames = record.frames || [];
    const vw = record.videoWidth || 854;
    const vh = record.videoHeight || 480;

    const updateStageBoxAspect = () => {
      if (!stageMediaFit) return;
      const fr = frames[currentFrameIdx];
      const useFollow = zoomMode === 'follow' && !tapLockMode && Boolean(fr?.camBox);
      stageMediaFit.style.aspectRatio = useFollow ? '4 / 3' : `${vw} / ${vh}`;
      stageMediaFit.style.maxWidth = useFollow ? '100%' : `min(100%, calc(480px * ${vw} / ${vh}))`;
    };

    const drawStage = (idx, opts = {}) => {
      const safeIdx = Math.max(0, Math.min(frames.length - 1, idx));
      currentFrameIdx = safeIdx;
      const fr = frames[safeIdx];
      if (!stageCanvas || !fr) return;

      const rect = stageCanvas.getBoundingClientRect();
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const cw = Math.max(280, Math.round(rect.width * dpr));
      const ch = Math.max(210, Math.round(rect.height * dpr));

      let sourceEl = null;
      let sourceW = vw;
      let sourceH = vh;

      const videoReady =
        videoEl &&
        videoEl.readyState >= 2 &&
        videoEl.videoWidth > 0 &&
        (opts.fromVideoLoop || Math.abs((videoEl.currentTime || 0) - fr.time) < 0.25);

      if (videoReady) {
        sourceEl = videoEl;
        sourceW = videoEl.videoWidth;
        sourceH = videoEl.videoHeight;
      } else {
        const src = resolveStillSrc(safeIdx);
        const im = getCachedImage(src, () => {
          if (currentFrameIdx === safeIdx && !isPlaying) drawStage(safeIdx);
        });
        if (im) {
          sourceEl = im;
          sourceW = im.naturalWidth || vw;
          sourceH = im.naturalHeight || vh;
        }
      }

      const res = renderSkiStage(stageCanvas, {
        width: cw,
        height: ch,
        sourceEl,
        sourceW,
        sourceH,
        frame: fr,
        nextFrame: opts.nextFrame || null,
        interpAlpha: opts.interpAlpha || 0,
        record,
        overlayMode,
        zoomMode,
        activeCheckpointNum,
        tapLockMode,
        tapPulsePt
      });
      lastHitTargets = res.hitTargets || [];
      lastCropView = res.cropView || null;

      if (scrubber) scrubber.value = String(safeIdx);
      if (scrubberLbl) scrubberLbl.textContent = `${fr.time.toFixed(2)}s`;
      const ph = record.keyframes.find((k) => k.frameIndex === safeIdx);
      const angTxt = fr.frameAngle && fr.frameAngle !== 'unknown' ? ` · ${getAngleShort(fr.frameAngle)}` : '';
      if (frameMeta) {
        frameMeta.textContent = ph
          ? `${ph.code} ${ph.name} · ${fr.time.toFixed(2)}s${angTxt}`
          : `第 ${safeIdx + 1}/${frames.length} 帧 · ${fr.time.toFixed(2)}s${angTxt}`;
      }

      container.querySelectorAll('#phase-strip .phase-btn').forEach((b) => {
        b.classList.toggle('active', Number(b.dataset.kfIdx) === safeIdx);
      });
      container.querySelectorAll('#angle-ribbon .angle-seg').forEach((b) => {
        b.classList.toggle('current', Number(b.dataset.segIdx) === safeIdx);
      });
    };

    const stopPlaying = () => {
      isPlaying = false;
      if (rafId) {
        cancelAnimationFrame(rafId);
        rafId = null;
      }
      if (flipbookTimer) {
        clearInterval(flipbookTimer);
        flipbookTimer = null;
      }
      if (videoEl && !videoEl.paused) {
        try {
          videoEl.pause();
        } catch {}
      }
      if (playIcon) playIcon.innerHTML = ICONS.play;
    };

    const jumpToFrameIndex = (idx, pauseFirst = true) => {
      const safeIdx = Math.max(0, Math.min(frames.length - 1, idx));
      if (pauseFirst) stopPlaying();
      const fr = frames[safeIdx];
      currentFrameIdx = safeIdx;
      updateStageBoxAspect();
      drawStage(safeIdx);
      if (videoEl && fr) {
        try {
          videoEl.currentTime = fr.time;
        } catch {}
      }
    };

    const syncCheckpointHighlight = (num) => {
      activeCheckpointNum = num;
      container.querySelectorAll('.checkpoint-card').forEach((c) => {
        c.classList.toggle('active', Number(c.dataset.cpNum) === num);
      });
      const cp = (record.coaching?.checkpoints || []).find((c) => c.num === num);
      if (cp) {
        jumpToFrameIndex(cp.phaseIndex, true);
      } else {
        drawStage(currentFrameIdx);
      }
    };

    const setOverlayMode = (nextMode) => {
      overlayMode = nextMode;
      container.querySelectorAll('[data-ov]').forEach((b) => b.classList.toggle('active', b.dataset.ov === overlayMode));
      const inspBtn = container.querySelector('#btn-inspect-skeleton');
      if (inspBtn) inspBtn.textContent = overlayMode === 'skeleton' ? '返回标号线' : '看实时骨骼角';
      drawStage(currentFrameIdx);
    };

    const toggleTapLock = (forceState) => {
      if (tapLockBusy) return;
      stopPlaying();
      tapLockMode = typeof forceState === 'boolean' ? forceState : !tapLockMode;
      tapPulsePt = null;
      renderAll();
      if (tapLockMode) {
        container.querySelector('#stage-canvas-shell')?.scrollIntoView?.({ behavior: 'smooth', block: 'center' });
      }
    };

    const startPlaying = () => {
      if (tapLockMode) toggleTapLock(false);
      if (videoEl) {
        videoEl.playbackRate = playbackRate;
        const trim = record.trimRange || { start: 0, end: Math.max(0, frames.length - 1) };
        const endT = frames[trim.end]?.time ?? record.duration ?? 4;
        const startT = frames[trim.start]?.time ?? 0;
        if (videoEl.currentTime >= endT - 0.12 || videoEl.currentTime < startT - 0.2) {
          videoEl.currentTime = startT;
        }
        videoEl
          .play()
          .then(() => {
            isPlaying = true;
            if (playIcon) playIcon.innerHTML = ICONS.pause;
            const tick = () => {
              if (!isPlaying || !videoEl || videoEl.paused) return;
              const t = videoEl.currentTime;
              const { idx, nextIdx, alpha } = findBracketingFrames(frames, t);
              drawStage(idx, {
                fromVideoLoop: true,
                nextFrame: frames[nextIdx],
                interpAlpha: alpha
              });
              if (t >= endT + 0.08 && trim.end < frames.length - 1) {
                videoEl.currentTime = startT;
              }
              rafId = requestAnimationFrame(tick);
            };
            rafId = requestAnimationFrame(tick);
          })
          .catch(() => {
            showToast?.('请再次点击播放键启动慢放');
          });
      } else if (frames.length > 1) {
        isPlaying = true;
        if (playIcon) playIcon.innerHTML = ICONS.pause;
        const trim = record.trimRange || { start: 0, end: frames.length - 1 };
        const stepMs = Math.max(55, Math.round((((record.duration || 4) / frames.length) * 1000) / playbackRate));
        flipbookTimer = setInterval(() => {
          const next = currentFrameIdx + 1 > trim.end ? trim.start : currentFrameIdx + 1;
          drawStage(next);
        }, stepMs);
      }
    };

    if (videoEl) {
      videoEl.playbackRate = playbackRate;
      const syncFromVideo = () => {
        if (!isPlaying) drawStage(currentFrameIdx);
      };
      videoEl.addEventListener('loadedmetadata', () => {
        const fr = frames[currentFrameIdx];
        if (fr) {
          try {
            videoEl.currentTime = fr.time;
          } catch {}
        }
      });
      videoEl.addEventListener('loadeddata', syncFromVideo);
      videoEl.addEventListener('seeked', syncFromVideo);
      videoEl.addEventListener('ended', stopPlaying);
    }

    // Immediate first frame draw (uses cached still instantly, upgrades to video once seeked!)
    requestAnimationFrame(() => drawStage(currentFrameIdx));

    // Canvas click: EITHER Tap-to-Lock Rider OR click numbered flank pins ①~⑥
    stageCanvas?.addEventListener('click', async (e) => {
      const rect = stageCanvas.getBoundingClientRect();
      const nx = (e.clientX - rect.left) / Math.max(1, rect.width);
      const ny = (e.clientY - rect.top) / Math.max(1, rect.height);

      if (tapLockMode) {
        if (tapLockBusy) return;
        const srcW = videoEl?.videoWidth || vw;
        const srcH = videoEl?.videoHeight || vh;
        const pt = stageNormToVideoNorm(nx, ny, lastCropView, srcW, srcH, stageCanvas.width, stageCanvas.height);
        tapPulsePt = pt;
        tapLockBusy = true;
        drawStage(currentFrameIdx);

        const progWrap = container.querySelector('#tap-lock-progress');
        const progMsg = container.querySelector('#tap-lock-msg');
        const progFill = container.querySelector('#tap-lock-fill');
        if (progWrap) progWrap.style.display = 'flex';

        try {
          const updated = await relockRiderFromTap(
            videoPlaybackUrl,
            record,
            currentFrameIdx,
            pt.x,
            pt.y,
            (pct, msg) => {
              if (progFill) progFill.style.width = `${pct}%`;
              if (progMsg && msg) progMsg.textContent = msg;
            }
          );
          record = updated;
          tapLockBusy = false;
          tapLockMode = false;
          tapPulsePt = null;
          zoomMode = (record.quality?.lockedFrames || 0) > 0 ? 'follow' : 'wide';
          currentFrameIdx = record.geometry?.phaseIndices?.T3 ?? currentFrameIdx;
          activeCheckpointNum = record.coaching?.primaryFocus?.checkpointNum || null;
          await onUpdateRecord?.(record);
          showToast?.(`已锁定滑手并双向重算！（有效锁定 ${record.quality?.lockedFrames || 0}/${record.quality?.totalFrames || frames.length} 帧）`);
          renderAll();
        } catch (err) {
          tapLockBusy = false;
          tapPulsePt = null;
          if (progWrap) progWrap.style.display = 'none';
          drawStage(currentFrameIdx);
          showToast?.(err?.message || '请直接点在滑手躯干正中再试一次');
        }
        return;
      }

      if (overlayMode !== 'coach' || !lastHitTargets.length) return;
      let hit = null;
      let minDist = Infinity;
      for (const t of lastHitTargets) {
        const d = Math.hypot(nx - t.x, ny - t.y);
        if (d <= Math.max(0.085, t.r) && d < minDist) {
          minDist = d;
          hit = t;
        }
      }
      if (hit) {
        syncCheckpointHighlight(hit.num);
        container.querySelector(`#cp-card-${hit.num}`)?.scrollIntoView?.({ behavior: 'smooth', block: 'nearest' });
      }
    });

    container.querySelectorAll('[data-ov]').forEach((btn) => {
      btn.addEventListener('click', () => setOverlayMode(btn.dataset.ov));
    });

    container.querySelectorAll('#zoom-mode-seg [data-zm]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const zm = btn.dataset.zm;
        if (tapLockMode) tapLockMode = false;
        if (zm === 'follow' && !(record.quality?.lockedFrames > 0)) {
          showToast?.('当前暂无锁定的滑手，请先点右侧「🎯 点人纠偏」锁定人物');
          return;
        }
        zoomMode = zm;
        container.querySelectorAll('#zoom-mode-seg [data-zm]').forEach((b) => b.classList.toggle('active', b.dataset.zm === zoomMode));
        updateStageBoxAspect();
        requestAnimationFrame(() => drawStage(currentFrameIdx));
      });
    });

    container.querySelector('#btn-tap-lock')?.addEventListener('click', () => toggleTapLock());
    container.querySelector('#btn-audit-tap-lock')?.addEventListener('click', () => toggleTapLock(true));

    container.querySelector('#btn-inspect-skeleton')?.addEventListener('click', () => {
      const next = overlayMode === 'skeleton' ? 'coach' : 'skeleton';
      setOverlayMode(next);
      showToast?.(next === 'skeleton' ? '已切换 33 关节骨骼角度视图（绿=精准 黄=中等 虚红=低置信）' : '已切回教练标号线 ①~⑥');
    });

    container.querySelector('#btn-open-skeleton-mode')?.addEventListener('click', () => {
      setOverlayMode('skeleton');
      container.querySelector('#stage-canvas-shell')?.scrollIntoView?.({ behavior: 'smooth', block: 'center' });
    });

    container.querySelector('#btn-toggle-audit')?.addEventListener('click', () => {
      auditExpanded = !auditExpanded;
      const grid = container.querySelector('#audit-checks-grid');
      if (grid) grid.style.display = auditExpanded ? 'grid' : 'none';
      const btn = container.querySelector('#btn-toggle-audit');
      if (btn) btn.textContent = auditExpanded ? '收起体检' : '识别详情';
    });

    container.querySelector('#btn-stage-play')?.addEventListener('click', () => {
      if (isPlaying) stopPlaying();
      else startPlaying();
    });

    container.querySelectorAll('#speed-seg button').forEach((btn) => {
      btn.addEventListener('click', () => {
        playbackRate = Number(btn.dataset.spd);
        container.querySelectorAll('#speed-seg button').forEach((b) => b.classList.toggle('active', b === btn));
        if (videoEl) videoEl.playbackRate = playbackRate;
        if (isPlaying && !videoEl) {
          stopPlaying();
          startPlaying();
        }
      });
    });

    scrubber?.addEventListener('input', (e) => {
      jumpToFrameIndex(Number(e.target.value), true);
    });

    container.querySelectorAll('#angle-ribbon .angle-seg').forEach((btn) => {
      btn.addEventListener('click', () => {
        jumpToFrameIndex(Number(btn.dataset.segIdx), true);
      });
    });

    container.querySelectorAll('#phase-strip .phase-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        jumpToFrameIndex(Number(btn.dataset.kfIdx), true);
      });
    });

    container.querySelector('#btn-toggle-recal')?.addEventListener('click', () => {
      recalibrateOpen = !recalibrateOpen;
      const drawer = container.querySelector('#recal-drawer');
      if (drawer) drawer.style.display = recalibrateOpen ? 'flex' : 'none';
      const btn = container.querySelector('#btn-toggle-recal');
      if (btn) {
        btn.innerHTML = `<span style="width:14px;height:14px;display:inline-flex;">${ICONS.sliders}</span> ${recalibrateOpen ? '收起框选' : '✂️ 框选片段'}`;
      }
    });

    // Segment Trim Controls
    container.querySelector('#btn-trim-start')?.addEventListener('click', async () => {
      const curEnd = record.trimRange?.end ?? Math.max(0, frames.length - 1);
      const nextStart = Math.min(currentFrameIdx, Math.max(0, frames.length - 1));
      const nextEnd = Math.max(nextStart, curEnd);
      record = reanalyzeSkiRecord(record, { trimRange: { start: nextStart, end: nextEnd }, phaseOverrides: null });
      await onUpdateRecord?.(record);
      showToast?.(`已框选分析片段起点为第 ${nextStart + 1} 帧 (${frames[nextStart]?.time}s)，评分已重算`);
      renderAll();
    });

    container.querySelector('#btn-trim-end')?.addEventListener('click', async () => {
      const curStart = record.trimRange?.start ?? 0;
      const nextEnd = Math.max(0, Math.min(currentFrameIdx, frames.length - 1));
      const nextStart = Math.min(curStart, nextEnd);
      record = reanalyzeSkiRecord(record, { trimRange: { start: nextStart, end: nextEnd }, phaseOverrides: null });
      await onUpdateRecord?.(record);
      showToast?.(`已框选分析片段终点为第 ${nextEnd + 1} 帧 (${frames[nextEnd]?.time}s)，评分已重算`);
      renderAll();
    });

    container.querySelector('#btn-trim-reset')?.addEventListener('click', async () => {
      const best = autoSelectBestTrimRange(frames);
      record = reanalyzeSkiRecord(record, { trimRange: best, phaseOverrides: null });
      await onUpdateRecord?.(record);
      showToast?.('已恢复自动锁定最清晰完整滑行片段');
      renderAll();
    });

    container.querySelectorAll('[data-set-phase]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const phaseKey = btn.dataset.setPhase;
        const nextOverrides = { ...(record.phaseOverrides || {}), [phaseKey]: currentFrameIdx };
        record = reanalyzeSkiRecord(record, { phaseOverrides: nextOverrides });
        await onUpdateRecord?.(record);
        showToast?.(`已将第 ${currentFrameIdx + 1} 帧锁定为 ${phaseKey}，评分已重算！`);
        renderAll();
      });
    });

    // Live Angle, Stance & Level Switcher
    container.querySelectorAll('#report-angle-seg button').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const angle = btn.dataset.ang;
        record = reanalyzeSkiRecord(record, { angle });
        await onUpdateRecord?.(record);
        showToast?.(angle === 'auto' ? `已切回逐帧自动判断（当前主视角：${getAngleShort(record.angle)}）` : `已手动切换为「${getAngleLabel(angle)}」模型并重算`);
        renderAll();
      });
    });

    container.querySelectorAll('#report-stance-seg button').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const st = btn.dataset.st;
        if (st === record.stance) return;
        record = reanalyzeSkiRecord(record, { stance: st });
        await onUpdateRecord?.(record);
        showToast?.(`已切换单板站姿为「${getStanceById(st).name}」`);
        renderAll();
      });
    });

    container.querySelectorAll('#report-level-seg button').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const lv = btn.dataset.lv;
        if (lv === record.level) return;
        record = reanalyzeSkiRecord(record, { level: lv });
        await onUpdateRecord?.(record);
        showToast?.(`已按「${getLevelById(lv).name}」标准重新评分`);
        renderAll();
      });
    });

    container.querySelectorAll('.checkpoint-card').forEach((card) => {
      card.addEventListener('click', () => {
        syncCheckpointHighlight(Number(card.dataset.cpNum));
      });
    });

    container.querySelector('#btn-jump-primary')?.addEventListener('click', () => {
      if ((record.quality?.lockedFrames || 0) === 0) {
        toggleTapLock(true);
        return;
      }
      const num = record.coaching?.primaryFocus?.checkpointNum || 1;
      setOverlayMode('coach');
      syncCheckpointHighlight(num);
      container.querySelector('#stage-canvas-shell')?.scrollIntoView?.({ behavior: 'smooth', block: 'center' });
    });

    container.querySelector('#btn-speak-coach')?.addEventListener('click', () => {
      const ok = rhythmAudio.speak(record.coaching?.speechScript || '');
      if (!ok) showToast?.('当前浏览器未开启中文语音合成引擎');
    });

    container.querySelectorAll('#run-feel-row [data-feel-tag]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const tag = btn.dataset.feelTag;
        record.runFeel = record.runFeel === tag ? '' : tag;
        await onUpdateRecord?.(record);
        showToast?.(record.runFeel ? `已标记体感：${record.runFeel}` : '已取消体感标记');
        renderAll();
      });
    });

    const openShare = () => openShareModal({ record, showToast });
    container.querySelector('#btn-open-share')?.addEventListener('click', openShare);
    container.querySelector('#btn-top-share')?.addEventListener('click', openShare);

    container.querySelector('#btn-report-back')?.addEventListener('click', () => {
      stopPlaybackLoops();
      onBack?.();
    });
    container.querySelector('#btn-next-run')?.addEventListener('click', () => {
      stopPlaybackLoops();
      onBack?.();
    });

    container.querySelector('#btn-delete-rec')?.addEventListener('click', async () => {
      if (!deleteArmed) {
        deleteArmed = true;
        const lbl = container.querySelector('#del-rec-lbl');
        if (lbl) lbl.textContent = '确认删';
        showToast?.('再点一次删除按钮确认移除这条记录');
        deleteTimer = setTimeout(() => {
          deleteArmed = false;
          const l = container.querySelector('#del-rec-lbl');
          if (l) l.textContent = '删除';
        }, 3500);
        return;
      }
      stopPlaybackLoops();
      await onDelete?.(record.id);
    });
  };

  renderAll();
  return () => stopPlaybackLoops();
}
