import { BEGINNER_FAULT_GUIDES, RHYTHM_PRESETS } from '../core/skiConstants.js';
import { rhythmAudio } from '../core/rhythmAudio.js';
import { ICONS, escapeHtml } from '../components/icons.js';

export function renderDrillsView(container) {
  let activePresetId = RHYTHM_PRESETS[0].id;
  let running = false;
  let currentPhase = 'idle'; // 'idle' | 'ready' | 'left_press' | 'transition' | 'right_press'
  let turnCounter = 0;

  const getPreset = () => RHYTHM_PRESETS.find((p) => p.id === activePresetId) || RHYTHM_PRESETS[0];

  const updatePhaseVisuals = () => {
    const nL = container.querySelector('#node-left');
    const nS = container.querySelector('#node-switch');
    const nR = container.querySelector('#node-right');
    const cnt = container.querySelector('#rhythm-turn-count');

    if (nL) nL.className = `rhythm-node ${currentPhase === 'left_press' ? 'lit-left' : ''}`;
    if (nS) nS.className = `rhythm-node ${currentPhase === 'transition' ? 'lit-switch' : ''}`;
    if (nR) nR.className = `rhythm-node ${currentPhase === 'right_press' ? 'lit-right' : ''}`;
    if (cnt) cnt.textContent = running ? `已完成 ${turnCounter} 弯` : '戴上耳机 · 闭眼也能跟出流畅换刃节奏';
  };

  const stopLoop = () => {
    rhythmAudio.stop();
    running = false;
    currentPhase = 'idle';
    const btn = container.querySelector('#btn-rhythm-toggle');
    if (btn) {
      btn.className = 'btn btn-signal';
      btn.innerHTML = `<span style="width:16px;height:16px;display:inline-flex;">${ICONS.play}</span> 启动换刃节拍器`;
    }
    updatePhaseVisuals();
  };

  const startLoop = () => {
    const preset = getPreset();
    running = true;
    turnCounter = 0;
    const btn = container.querySelector('#btn-rhythm-toggle');
    if (btn) {
      btn.className = 'btn btn-outline';
      btn.innerHTML = `<span style="width:16px;height:16px;display:inline-flex;">${ICONS.pause}</span> 停止节拍器`;
    }
    rhythmAudio.startTurnLoop(preset, {
      onPhase: (ph) => {
        currentPhase = ph;
        updatePhaseVisuals();
      },
      onTurn: (count) => {
        turnCounter = count;
        updatePhaseVisuals();
      }
    });
  };

  const render = () => {
    const preset = getPreset();
    container.innerHTML = `
      <div class="stack-lg" id="drills-root">
        <div>
          <h1 class="section-heading">初中级动作库与换刃节奏</h1>
          <p class="section-sub">坐缆车 1 分钟看懂 6 大常见痛点，配合离线节拍器上雪直接练</p>
        </div>

        <!-- 1. Turn Cadence Metronome -->
        <section class="rhythm-stage">
          <div class="row-between" style="flex-wrap:wrap;justify-content:center;gap:8px;">
            <span class="pill" style="background:rgba(56,189,248,0.16);color:var(--glacier-bright);">
              Web Audio 离线合成 · 雪道节奏陪练
            </span>
            <span class="tabular" style="font-size:13px;color:var(--ink-on-alpine-muted);font-weight:700;">
              ${escapeHtml(preset.cadenceLabel)}
            </span>
          </div>

          <h2 style="margin:10px 0 4px;font-size:21px;font-weight:900;">${escapeHtml(preset.name)}</h2>
          <p style="margin:0;font-size:13px;color:var(--ink-on-alpine-muted);">${escapeHtml(preset.desc)}</p>

          <div class="rhythm-nodes">
            <div class="rhythm-node" id="node-left">
              <div style="font-size:11px;font-weight:800;opacity:0.75;">LEFT TURN</div>
              <div style="font-size:16px;font-weight:900;margin-top:4px;">左弯踩右脚</div>
              <div style="font-size:11px;opacity:0.8;margin-top:2px;">顶胯施压</div>
            </div>
            <div class="rhythm-node" id="node-switch">
              <div style="font-size:11px;font-weight:800;opacity:0.75;">TRANSITION</div>
              <div style="font-size:16px;font-weight:900;margin-top:4px;">引申换刃</div>
              <div style="font-size:11px;opacity:0.8;margin-top:2px;">重心过板心</div>
            </div>
            <div class="rhythm-node" id="node-right">
              <div style="font-size:11px;font-weight:800;opacity:0.75;">RIGHT TURN</div>
              <div style="font-size:16px;font-weight:900;margin-top:4px;">右弯踩左脚</div>
              <div style="font-size:11px;opacity:0.8;margin-top:2px;">顶胯施压</div>
            </div>
          </div>

          <div style="display:flex;flex-direction:column;align-items:center;gap:12px;">
            <button type="button" class="btn btn-signal" id="btn-rhythm-toggle" style="min-width:210px;">
              <span style="width:16px;height:16px;display:inline-flex;">${ICONS.play}</span>
              启动换刃节拍器
            </button>
            <span id="rhythm-turn-count" style="font-size:12.5px;color:var(--ink-on-alpine-muted);">
              戴上耳机 · 闭眼也能跟出流畅换刃节奏
            </span>
          </div>

          <div class="chip-row" style="justify-content:center;margin-top:16px;" id="rhythm-preset-row">
            ${RHYTHM_PRESETS.map(
              (p) => `
              <button type="button" class="choice-chip ${p.id === activePresetId ? 'selected' : ''}" data-preset="${p.id}" style="padding:6px 13px;font-size:12px;${p.id === activePresetId ? 'background:#38BDF8;color:#071526;border-color:#38BDF8;' : 'background:rgba(255,255,255,0.08);color:#fff;border-color:rgba(255,255,255,0.14);'}">
                ${escapeHtml(p.name)}
              </button>
            `
            ).join('')}
          </div>
        </section>

        <!-- 2. 6 Beginner-to-Intermediate Common Ski Faults & Drills -->
        <section class="stack-sm">
          <div>
            <h2 class="section-heading" style="font-size:18px;">初中级 6 大高频痛点速查 & 雪道 Drill</h2>
            <p class="section-sub">对应 SkiLab AI 报告中的 ①~⑥ 标号，哪里标红就练哪一张</p>
          </div>

          <div class="drill-grid">
            ${BEGINNER_FAULT_GUIDES.map(
              (item) => `
              <article class="card stack-xs">
                <div class="row-between">
                  <span class="pill pill-signal">${escapeHtml(item.tag)}</span>
                  <span style="font-size:11.5px;font-weight:700;color:var(--ink-muted);">建议：${escapeHtml(item.angleHint)}</span>
                </div>
                <h3 style="margin:4px 0 0;font-size:16.5px;font-weight:800;color:var(--ink-primary);">
                  ${escapeHtml(item.title)}
                </h3>
                <p style="margin:0;font-size:13px;color:var(--ink-secondary);line-height:1.55;">
                  <strong>典型表现：</strong>${escapeHtml(item.symptom)}
                </p>
                <div style="background:var(--bg-alpine-soft);border-left:3px solid var(--glacier);border-radius:0 10px 10px 0;padding:8px 11px;font-size:13px;font-weight:700;color:var(--bg-alpine);">
                  口令：${escapeHtml(item.cue)}
                </div>
                <p style="margin:2px 0 0;font-size:12.5px;color:var(--ink-muted);line-height:1.55;">
                  <strong style="color:var(--ink-primary);">雪道练习：</strong>${escapeHtml(item.drill)}
                </p>
              </article>
            `
            ).join('')}
          </div>
        </section>

        <!-- 3. 3-Angle Filming Cheat Sheet -->
        <section class="card stack-sm">
          <h2 class="section-heading" style="font-size:17px;">怎么让雪友拍出 90%+ 识别率的视频？</h2>
          <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:10px;">
            <div class="audit-check-item" style="padding:12px;">
              <strong style="color:var(--glacier);">1. 侧面拍 (Side)</strong>
              <p style="margin:4px 0 0;color:var(--ink-secondary);line-height:1.5;">
                雪友站雪道一侧安全处，距离 5~8 米横移跟拍你滑过 1~2 个弯，重点看前后重心是否坐后座、小腿是否顶住鞋舌。
              </p>
            </div>
            <div class="audit-check-item" style="padding:12px;">
              <strong style="color:var(--glacier);">2. 正面拍 (Front)</strong>
              <p style="margin:4px 0 0;color:var(--ink-secondary);line-height:1.5;">
                雪友停在下坡宽处迎面拍你滑过来，最清晰捕捉顶胯 C 型反弓、外侧腿施压与内八字 (A-Frame)。
              </p>
            </div>
            <div class="audit-check-item" style="padding:12px;">
              <strong style="color:var(--glacier);">3. 背面拍 (Back)</strong>
              <p style="margin:4px 0 0;color:var(--ink-secondary);line-height:1.5;">
                雪友保持 6~8 米距离在你正后方匀速跟滑，完美展示连续换刃重心转移、双小腿平行轨道和肩部稳不稳。
              </p>
            </div>
          </div>
        </section>
      </div>
    `;

    container.querySelector('#btn-rhythm-toggle')?.addEventListener('click', () => {
      if (running) stopLoop();
      else startLoop();
    });

    container.querySelectorAll('#rhythm-preset-row [data-preset]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const wasRunning = running;
        if (wasRunning) stopLoop();
        activePresetId = btn.dataset.preset;
        render();
        if (wasRunning) startLoop();
      });
    });
  };

  render();
  return () => {
    rhythmAudio.stop();
  };
}
