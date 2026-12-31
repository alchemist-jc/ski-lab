import { SKI_LEVELS, getAngleLabel, getLevelById } from '../core/skiConstants.js';
import { reanalyzeSkiRecord, renderSkiOverlay } from '../core/skiAnalyzer.js';
import { rhythmAudio } from '../core/rhythmAudio.js';
import { ICONS, escapeHtml, formatDateTime } from './icons.js';
import { openShareModal } from './shareModal.js';

const RUN_FEEL_TAGS = ['走刃顺滑', '外脚踩得很实', '有点坐后座', '弯中略内倒', '有点内八字', '换刃略卡顿'];

function findNearestFrameIndex(frames, sec) {
  if (!frames?.length) return 0;
  let best = 0;
  let bestDist = Infinity;
  for (let i = 0; i < frames.length; i++) {
    const d = Math.abs(frames[i].time - sec);
    if (d < bestDist) {
      bestDist = d;
      best = i;
    }
  }
  return best;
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
  let playbackRate = 0.5;
  let activeCheckpointNum = record.coaching?.primaryFocus?.checkpointNum || null;
  let currentFrameIdx = record.geometry?.phaseIndices?.T3 ?? Math.floor((record.frames?.length || 1) * 0.5);
  let recalibrateOpen = false;
  let auditExpanded = false;
  let isPlaying = false;
  let flipbookTimer = null;
  let rafId = null;
  let lastHitTargets = [];
  let deleteArmed = false;
  let deleteTimer = null;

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

  const renderAll = () => {
    stopPlaybackLoops();
    isPlaying = false;

    const level = getLevelById(record.level);
    const { metrics, coaching, rawStats, keyframes, frames = [] } = record;
    const audit = coaching.detectionAudit;
    const checkpoints = coaching.checkpoints || [];
    const skeletalMetrics = coaching.skeletalMetrics || [];
    const radius = 44;
    const circ = 2 * Math.PI * radius;
    const dashOff = circ * (1 - Math.max(0, Math.min(100, metrics.total)) / 100);
    const ringColor = metrics.total >= 82 ? '#10B981' : metrics.total >= 68 ? '#F59E0B' : '#EF4444';

    const vw = record.videoWidth || 640;
    const vh = record.videoHeight || 480;
    const safeIdx = Math.max(0, Math.min(frames.length - 1, currentFrameIdx));
    currentFrameIdx = safeIdx;
    const curFrame = frames[safeIdx];

    const resolveFrameImgSrc = (idx) => {
      const t2Idx = record.geometry?.phaseIndices?.T2;
      const t3Idx = record.geometry?.phaseIndices?.T3;
      if (idx === t3Idx && record.heroApexUrl) return record.heroApexUrl;
      if (idx === t2Idx && record.heroEntryUrl) return record.heroEntryUrl;
      return frames[idx]?.thumb || record.heroApexUrl || '';
    };

    const currentPhaseObj = keyframes.find((k) => k.frameIndex === safeIdx) || null;
    const activeAuditClass = audit.level === 'high' ? 'audit-high' : audit.level === 'mid' ? 'audit-mid' : 'audit-low';
    const auditPillClass = audit.level === 'high' ? 'pill-good' : audit.level === 'mid' ? 'pill-warn' : 'pill-bad';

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
          <!-- LEFT COLUMN: Interactive Video + Numbered Pins & Skeleton Stage -->
          <div class="stack-sm report-left-col">
            <div class="telemetry-stage-card">
              <div class="row-between" style="margin-bottom:10px;flex-wrap:wrap;gap:6px;">
                <div class="segmented segmented-dark" role="tablist" aria-label="画面标线切换">
                  <button type="button" data-ov="coach" class="${overlayMode === 'coach' ? 'active' : ''}">教练标号 ①~⑥</button>
                  <button type="button" data-ov="skeleton" class="${overlayMode === 'skeleton' ? 'active' : ''}">骨骼角度</button>
                  <button type="button" data-ov="clean" class="${overlayMode === 'clean' ? 'active' : ''}">原画面</button>
                </div>
                <span class="tabular" id="stage-frame-meta" style="font-size:12px;color:var(--ink-on-alpine-muted);font-weight:700;">
                  ${currentPhaseObj ? `${currentPhaseObj.code} ${currentPhaseObj.name}` : `第 ${safeIdx + 1}/${frames.length} 帧`} · ${(curFrame?.time ?? 0).toFixed(2)}s
                </span>
              </div>

              <!-- 1:1 Aspect-Matched Video/Still + Canvas Overlay Box -->
              <div style="display:flex;justify-content:center;background:#06101e;border-radius:16px;overflow:hidden;">
                <div id="stage-media-fit" style="position:relative;width:100%;max-height:500px;aspect-ratio:${vw} / ${vh};max-width:calc(500px * ${vw} / ${vh});">
                  ${
                    videoPlaybackUrl
                      ? `<video id="report-video" src="${escapeHtml(videoPlaybackUrl)}" playsinline muted preload="auto" style="width:100%;height:100%;object-fit:fill;display:block;"></video>`
                      : `<img id="report-still-img" src="${resolveFrameImgSrc(safeIdx)}" alt="滑雪关键帧画面" style="width:100%;height:100%;object-fit:fill;display:block;" />`
                  }
                  <canvas id="report-overlay-canvas" class="overlay-canvas" title="点击画面中的编号标记 ①~⑥ 查看该处诊断"></canvas>
                </div>
              </div>

              <!-- Playback + Speed + Keyframe Recalibration -->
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
                <button type="button" class="btn btn-sm" id="btn-toggle-recal" style="background:rgba(255,255,255,0.1);color:#fff;min-height:34px;">
                  <span style="width:14px;height:14px;display:inline-flex;">${ICONS.sliders}</span>
                  ${recalibrateOpen ? '收起微调' : '微调关键帧'}
                </button>
              </div>

              <div class="scrubber-row">
                <span style="font-size:11px;color:var(--ink-on-alpine-muted);" class="tabular">帧</span>
                <input type="range" id="frame-scrubber" class="scrubber-range" min="0" max="${Math.max(0, frames.length - 1)}" step="1" value="${safeIdx}" aria-label="逐帧拖动滑行进度" />
                <span id="scrubber-time-lbl" style="font-size:11.5px;color:var(--glacier-bright);font-weight:700;min-width:44px;text-align:right;" class="tabular">${(curFrame?.time ?? 0).toFixed(2)}s</span>
              </div>

              <!-- Keyframe Recalibrator Drawer -->
              <div id="recal-drawer" style="display:${recalibrateOpen ? 'flex' : 'none'};margin-top:10px;padding:11px;border-radius:12px;background:rgba(255,255,255,0.07);flex-direction:column;gap:8px;">
                <div style="font-size:12px;color:var(--glacier-bright);font-weight:700;">
                  拖动进度条到你想分析的那个弯，一键锁定关键帧并即时重算评分：
                </div>
                <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:6px;">
                  <button type="button" class="btn btn-sm" data-set-phase="T1" style="background:rgba(255,255,255,0.13);color:#fff;">设为换刃 T1</button>
                  <button type="button" class="btn btn-sm" data-set-phase="T3" style="background:rgba(255,255,255,0.13);color:#fff;">设为施压 T3</button>
                  <button type="button" class="btn btn-sm" data-set-phase="T5" style="background:rgba(255,255,255,0.13);color:#fff;">设为释放 T5</button>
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
                <span>💡 点画面上的 <strong>①~⑥</strong> 圆点直接定位该处问题与建议</span>
                <span class="tabular">绿=达标 · 黄=可优化 · 红=优先改</span>
              </div>
            </div>

            <!-- Live 3-Angle & Skill Level Switcher (instant re-score!) -->
            <div class="card stack-xs" style="padding:13px 15px;">
              <div style="font-size:12.5px;font-weight:700;color:var(--ink-secondary);">
                视角与滑行阶段（改选后算法与标线即时重算）
              </div>
              <div class="row-between" style="flex-wrap:wrap;gap:8px;margin-top:4px;">
                <div class="segmented" id="report-angle-seg">
                  <button type="button" data-ang="side" class="${record.angle === 'side' ? 'active' : ''}">侧面</button>
                  <button type="button" data-ang="front" class="${record.angle === 'front' ? 'active' : ''}">正面</button>
                  <button type="button" data-ang="back" class="${record.angle === 'back' ? 'active' : ''}">背面</button>
                </div>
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
            <!-- 1. Transparent AI Skeleton Reliability Audit -->
            <div class="audit-banner ${activeAuditClass}" id="detection-audit-card">
              <div class="row-between" style="flex-wrap:wrap;gap:8px;">
                <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
                  <span class="pill ${auditPillClass}">
                    <span style="width:14px;height:14px;display:inline-flex;">${ICONS.shield}</span>
                    ${escapeHtml(audit.badge)}
                  </span>
                  <span style="font-size:12px;color:var(--ink-muted);">
                    ${record.quality?.engineMode?.startsWith('mediapipe') ? 'MediaPipe 33关节离线骨骼' : '轮廓对比模式'}
                  </span>
                </div>
                <div class="row-wrap">
                  <button type="button" class="btn btn-outline btn-sm" id="btn-inspect-skeleton" style="min-height:30px;padding:0 10px;">
                    ${overlayMode === 'skeleton' ? '返回标号线' : '看实时骨骼角'}
                  </button>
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

            <!-- 2. Score Ring + Ski Grade + Audio Coach -->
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
                    <span class="score-big-num tabular">${metrics.total}</span>
                    <span class="score-sub-label">滑行评分</span>
                  </div>
                </div>

                <div style="flex:1;min-width:190px;" class="stack-xs">
                  <div class="row-wrap">
                    <span class="grade-badge">${escapeHtml(coaching.grade)}</span>
                    <span class="pill pill-good">${escapeHtml(coaching.gradeLabel)}</span>
                    <span class="pill pill-muted">${escapeHtml(getAngleLabel(record.angle))}</span>
                    <span class="pill pill-muted">${escapeHtml(level.name)}</span>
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
                      单弯周期约 ${rawStats.turnDurationSec}s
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
                  定位到画面 ${escapeHtml(coaching.primaryFocus.circle)}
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
                  <p class="section-sub">基于 33 关节点提取的弯中核心骨骼参数（点击切换左侧骨骼视图查看实时标注）</p>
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
                <h2 class="section-heading" style="font-size:17px;">6 处核心动作诊断明细（①~⑥）</h2>
                <p class="section-sub">点击任意一项，左侧视频自动跳转到对应关键帧并高亮标出改进区域</p>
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
                生成高清战报分享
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
    const stillImg = container.querySelector('#report-still-img');
    const overlayCanvas = container.querySelector('#report-overlay-canvas');
    const scrubber = container.querySelector('#frame-scrubber');
    const scrubberLbl = container.querySelector('#scrubber-time-lbl');
    const frameMeta = container.querySelector('#stage-frame-meta');
    const playIcon = container.querySelector('#play-fab-icon');
    const frames = record.frames || [];

    const resolveStillSrc = (idx) => {
      const t2Idx = record.geometry?.phaseIndices?.T2;
      const t3Idx = record.geometry?.phaseIndices?.T3;
      if (idx === t3Idx && record.heroApexUrl) return record.heroApexUrl;
      if (idx === t2Idx && record.heroEntryUrl) return record.heroEntryUrl;
      return frames[idx]?.thumb || record.heroApexUrl || '';
    };

    const drawOverlayForIndex = (idx) => {
      const safeIdx = Math.max(0, Math.min(frames.length - 1, idx));
      currentFrameIdx = safeIdx;
      const fr = frames[safeIdx];
      if (!overlayCanvas || !fr) return;

      const rect = overlayCanvas.getBoundingClientRect();
      const cw = Math.max(260, Math.round(rect.width * (window.devicePixelRatio || 1)));
      const ch = Math.max(200, Math.round(rect.height * (window.devicePixelRatio || 1)));

      lastHitTargets = renderSkiOverlay(overlayCanvas, {
        width: cw,
        height: ch,
        frame: fr,
        record,
        overlayMode,
        activeCheckpointNum
      });

      if (stillImg && !videoPlaybackUrl) {
        const src = resolveStillSrc(safeIdx);
        if (src && stillImg.src !== src) stillImg.src = src;
      }

      if (scrubber) scrubber.value = String(safeIdx);
      if (scrubberLbl) scrubberLbl.textContent = `${fr.time.toFixed(2)}s`;
      const ph = record.keyframes.find((k) => k.frameIndex === safeIdx);
      if (frameMeta) {
        frameMeta.textContent = ph
          ? `${ph.code} ${ph.name} · ${fr.time.toFixed(2)}s`
          : `第 ${safeIdx + 1}/${frames.length} 帧 · ${fr.time.toFixed(2)}s`;
      }

      container.querySelectorAll('#phase-strip .phase-btn').forEach((b) => {
        b.classList.toggle('active', Number(b.dataset.kfIdx) === safeIdx);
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
      if (videoEl && fr) {
        try {
          videoEl.currentTime = fr.time;
        } catch {}
      }
      drawOverlayForIndex(safeIdx);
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
        drawOverlayForIndex(currentFrameIdx);
      }
    };

    const setOverlayMode = (nextMode) => {
      overlayMode = nextMode;
      container.querySelectorAll('[data-ov]').forEach((b) => b.classList.toggle('active', b.dataset.ov === overlayMode));
      const inspBtn = container.querySelector('#btn-inspect-skeleton');
      if (inspBtn) inspBtn.textContent = overlayMode === 'skeleton' ? '返回标号线' : '看实时骨骼角';
      drawOverlayForIndex(currentFrameIdx);
    };

    const startPlaying = () => {
      if (videoEl) {
        videoEl.playbackRate = playbackRate;
        if (videoEl.currentTime >= (record.duration || 4) - 0.12) {
          videoEl.currentTime = 0;
        }
        videoEl
          .play()
          .then(() => {
            isPlaying = true;
            if (playIcon) playIcon.innerHTML = ICONS.pause;
            const tick = () => {
              if (!isPlaying || !videoEl || videoEl.paused) return;
              const idx = findNearestFrameIndex(frames, videoEl.currentTime);
              drawOverlayForIndex(idx);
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
        const stepMs = Math.max(45, Math.round((((record.duration || 4) / frames.length) * 1000) / playbackRate));
        flipbookTimer = setInterval(() => {
          const next = (currentFrameIdx + 1) % frames.length;
          drawOverlayForIndex(next);
        }, stepMs);
      }
    };

    if (videoEl) {
      videoEl.playbackRate = playbackRate;
      videoEl.addEventListener('loadedmetadata', () => {
        const fr = frames[currentFrameIdx];
        if (fr) {
          try {
            videoEl.currentTime = fr.time;
          } catch {}
        }
        drawOverlayForIndex(currentFrameIdx);
      });
      videoEl.addEventListener('ended', stopPlaying);
    }

    requestAnimationFrame(() => drawOverlayForIndex(currentFrameIdx));

    // Tap numbered pins ①~⑥ directly on canvas
    overlayCanvas?.addEventListener('click', (e) => {
      if (overlayMode !== 'coach' || !lastHitTargets.length) return;
      const rect = overlayCanvas.getBoundingClientRect();
      const nx = (e.clientX - rect.left) / Math.max(1, rect.width);
      const ny = (e.clientY - rect.top) / Math.max(1, rect.height);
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

    container.querySelector('#btn-inspect-skeleton')?.addEventListener('click', () => {
      const next = overlayMode === 'skeleton' ? 'coach' : 'skeleton';
      setOverlayMode(next);
      showToast?.(next === 'skeleton' ? '已切换 33 关节骨骼角度视图（绿=精准 黄=中等 虚红=估算）' : '已切回教练标号线 ①~⑥');
    });

    container.querySelector('#btn-open-skeleton-mode')?.addEventListener('click', () => {
      setOverlayMode('skeleton');
      container.querySelector('#stage-media-fit')?.scrollIntoView?.({ behavior: 'smooth', block: 'center' });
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
        btn.innerHTML = `<span style="width:14px;height:14px;display:inline-flex;">${ICONS.sliders}</span> ${recalibrateOpen ? '收起微调' : '微调关键帧'}`;
      }
    });

    container.querySelectorAll('[data-set-phase]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const phaseKey = btn.dataset.setPhase;
        const nextOverrides = { ...(record.phaseOverrides || {}), [phaseKey]: currentFrameIdx };
        record = reanalyzeSkiRecord(record, { phaseOverrides: nextOverrides });
        await onUpdateRecord?.(record);
        showToast?.(`已将第 ${currentFrameIdx + 1} 帧锁定为 ${phaseKey}，三视角评分已重算！`);
        renderAll();
      });
    });

    // Live Angle & Level Switcher
    container.querySelectorAll('#report-angle-seg button').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const angle = btn.dataset.ang;
        if (angle === record.angle) return;
        record = reanalyzeSkiRecord(record, { angle });
        await onUpdateRecord?.(record);
        showToast?.(`已切换为「${getAngleLabel(angle)}」分析模型并重算评分`);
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
      const num = record.coaching?.primaryFocus?.checkpointNum || 1;
      setOverlayMode('coach');
      syncCheckpointHighlight(num);
      container.querySelector('#stage-media-fit')?.scrollIntoView?.({ behavior: 'smooth', block: 'center' });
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
        deleteTimer = setTimeout(() => {
          deleteArmed = false;
          const l2 = container.querySelector('#del-rec-lbl');
          if (l2) l2.textContent = '删除';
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
