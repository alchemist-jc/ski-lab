import { getAngleLabel, getLevelById, getStanceById } from '../core/skiConstants.js';
import { renderSkiStage } from '../core/skiAnalyzer.js';
import { ICONS, formatShortDate } from './icons.js';

function drawRoundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function loadImg(src) {
  return new Promise((resolve, reject) => {
    const im = new Image();
    im.crossOrigin = 'anonymous';
    im.onload = () => resolve(im);
    im.onerror = reject;
    im.src = src;
  });
}

function wrapText(ctx, text, maxWidth, maxLines = 2) {
  const chars = Array.from(String(text || ''));
  const lines = [];
  let cur = '';
  for (const ch of chars) {
    const next = cur + ch;
    if (ctx.measureText(next).width > maxWidth && cur.length > 0) {
      lines.push(cur);
      cur = ch;
      if (lines.length >= maxLines) break;
    } else {
      cur = next;
    }
  }
  if (cur && lines.length < maxLines) lines.push(cur);
  return lines;
}

function formatPosterDate(ts) {
  const d = new Date(ts);
  return `${d.getFullYear()}.${String(d.getMonth() + 1).padStart(2, '0')}.${String(d.getDate()).padStart(2, '0')}`;
}

export function buildShareCaption(record) {
  const level = getLevelById(record.level);
  const stance = getStanceById(record.stance);
  const cps = record.coaching?.checkpoints || record.checkpoints || [];
  const cpLines = cps
    .map((c) => `${c.circle} ${c.label} ${c.score}分 (${c.statusLabel} · ${c.measuredText || ''})`)
    .join('\n');
  return [
    `🏂 SkiLab 单板 AI 骨骼评测 · ${record.metrics?.total || 0}分 (${record.coaching?.grade || 'A'} ${record.coaching?.gradeLabel || ''})`,
    `📐 ${getAngleLabel(record.angle)} · ${level.name} · ${stance.shortName}`,
    '',
    cpLines,
    '',
    `🎯 下一趟只改这 1 件事：${record.coaching?.primaryFocus?.cue || ''}`,
    `#单板滑雪 #滑雪教学 #单板进阶 #SkiLab`
  ].join('\n');
}

/**
 * Generates an athletic 750x1080 single-run snowboard telemetry poster
 * using Smart Follow-Zoom so even distant resort clips export as crisp rider close-ups!
 */
async function renderSingleRunPoster(record, { overlayStyle = 'coach', phasePick = 'T3', zoomStyle = 'follow' } = {}) {
  const W = 750;
  const H = 1080;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  const sans = '-apple-system, BlinkMacSystemFont, "PingFang SC", "HarmonyOS Sans SC", "Microsoft YaHei", sans-serif';

  const level = getLevelById(record.level);
  const stance = getStanceById(record.stance);
  const grade = record.coaching?.grade || 'A';
  const score = record.metrics?.total || 0;
  const checkpoints = record.coaching?.checkpoints || record.checkpoints || [];

  const bg = ctx.createLinearGradient(0, 0, W, H);
  bg.addColorStop(0, '#0B192C');
  bg.addColorStop(0.55, '#112540');
  bg.addColorStop(1, '#07111F');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

  // Top Brand Bar
  ctx.fillStyle = '#38BDF8';
  ctx.font = `900 22px ${sans}`;
  ctx.fillText('SKILAB · 单板滑雪实验室', 42, 62);

  ctx.fillStyle = 'rgba(244, 248, 252, 0.72)';
  ctx.font = `600 18px ${sans}`;
  const metaStr = `${formatPosterDate(record.createdAt)} · ${level.name} · ${stance.shortName}`;
  ctx.fillText(metaStr, W - 42 - ctx.measureText(metaStr).width, 62);

  // Hero Frame Stage (Smart Follow-Zoom fills viewport cleanly!)
  const boxX = 42;
  const boxY = 88;
  const boxW = W - 84; // 666
  const boxH = 478;

  const targetKf =
    record.keyframes?.find((k) => k.id === phasePick) ||
    record.keyframes?.find((k) => k.id === 'T3') ||
    record.keyframes?.[0];
  const heroSrc =
    phasePick === 'T2' && record.heroEntryUrl
      ? record.heroEntryUrl
      : phasePick === 'T3' && record.heroApexUrl
      ? record.heroApexUrl
      : targetKf?.thumb || record.heroApexUrl;

  ctx.save();
  drawRoundRect(ctx, boxX, boxY, boxW, boxH, 26);
  ctx.fillStyle = '#06101E';
  ctx.fill();
  ctx.clip();

  if (heroSrc) {
    try {
      const im = await loadImg(heroSrc);
      const iw = im.naturalWidth || im.width;
      const ih = im.naturalHeight || im.height;
      const frameObj = (targetKf && record.frames?.[targetKf.frameIndex]) || {
        detected: Boolean(targetKf?.lm),
        lm: targetKf?.lm || null,
        confidence: (targetKf?.confidence || 85) / 100
      };

      const useFollow = zoomStyle === 'follow' && Boolean(frameObj?.camBox);
      if (useFollow) {
        const comp = document.createElement('canvas');
        renderSkiStage(comp, {
          width: boxW,
          height: boxH,
          sourceEl: im,
          sourceW: iw,
          sourceH: ih,
          frame: frameObj,
          record,
          overlayMode: overlayStyle,
          zoomMode: 'follow'
        });
        ctx.drawImage(comp, boxX, boxY, boxW, boxH);
      } else {
        const scale = Math.min(boxW / iw, boxH / ih);
        const dwImg = iw * scale;
        const dhImg = ih * scale;
        const dxImg = boxX + (boxW - dwImg) * 0.5;
        const dyImg = boxY + (boxH - dhImg) * 0.5;

        ctx.save();
        ctx.filter = 'blur(20px) brightness(0.45)';
        ctx.drawImage(im, boxX - 20, boxY - 20, boxW + 40, boxH + 40);
        ctx.restore();

        const comp = document.createElement('canvas');
        renderSkiStage(comp, {
          width: Math.round(dwImg),
          height: Math.round(dhImg),
          sourceEl: im,
          sourceW: iw,
          sourceH: ih,
          frame: frameObj,
          record,
          overlayMode: overlayStyle,
          zoomMode: 'wide'
        });
        ctx.drawImage(comp, dxImg, dyImg, dwImg, dhImg);
      }
    } catch {}
  }

  // Bottom vignette inside hero frame
  const vig = ctx.createLinearGradient(0, boxY + boxH - 160, 0, boxY + boxH);
  vig.addColorStop(0, 'rgba(7, 17, 32, 0)');
  vig.addColorStop(1, 'rgba(7, 17, 32, 0.94)');
  ctx.fillStyle = vig;
  ctx.fillRect(boxX, boxY + boxH - 160, boxW, 160);

  // Grade + Score Telemetry
  ctx.fillStyle = '#FF5A1F';
  drawRoundRect(ctx, boxX + 24, boxY + boxH - 110, 74, 48, 12);
  ctx.fill();
  ctx.fillStyle = '#FFFFFF';
  ctx.font = `900 30px ${sans}`;
  ctx.textAlign = 'center';
  ctx.fillText(grade, boxX + 61, boxY + boxH - 76);

  ctx.textAlign = 'left';
  ctx.fillStyle = '#FFFFFF';
  ctx.font = `900 66px ${sans}`;
  ctx.fillText(`${score}`, boxX + 114, boxY + boxH - 64);
  const sw = ctx.measureText(`${score}`).width;
  ctx.font = `700 22px ${sans}`;
  ctx.fillStyle = 'rgba(244, 248, 252, 0.72)';
  ctx.fillText('/ 100', boxX + 122 + sw, boxY + boxH - 70);

  // Right angle telemetry pill (using V2 snowboard rawStats!)
  const fa = record.rawStats?.foreAftBalancePct ?? 0;
  const knee = Math.round(record.rawStats?.apexPrimaryKneeDeg ?? 138);
  const ang = record.rawStats?.hipAngulationDeg ?? 0;
  const keyMetricTxt =
    record.angle === 'side'
      ? `重心 ${fa >= 0 ? '+' : ''}${fa}% · 主膝 ${knee}°`
      : `反弓 ${ang >= 0 ? '+' : ''}${ang}° · 主膝 ${knee}°`;
  ctx.font = `800 18.5px ${sans}`;
  const tw = Math.min(310, ctx.measureText(keyMetricTxt).width + 30);
  ctx.fillStyle = 'rgba(56, 189, 248, 0.22)';
  drawRoundRect(ctx, boxX + boxW - 22 - tw, boxY + boxH - 104, tw, 42, 21);
  ctx.fill();
  ctx.fillStyle = '#E0F2FE';
  ctx.fillText(keyMetricTxt, boxX + boxW - 22 - tw + 15, boxY + boxH - 76);

  ctx.fillStyle = 'rgba(244, 248, 252, 0.76)';
  ctx.font = `600 16.5px ${sans}`;
  ctx.fillText(
    `${phasePick === 'T2' ? 'T2 入弯压前' : 'T3 弯中施压'} · ${getAngleLabel(record.angle)} · 锁人置信 ${record.coaching?.detectionAudit?.pct ?? 85}%`,
    boxX + 24,
    boxY + boxH - 22
  );
  ctx.restore();

  // 6 Checkpoints Status Grid (2 rows × 3 cols)
  const gridY = boxY + boxH + 22;
  const colW = (W - 84 - 20) / 3;
  const rowH = 92;
  checkpoints.slice(0, 6).forEach((cp, i) => {
    const r = Math.floor(i / 3);
    const c = i % 3;
    const cx = 42 + c * (colW + 10);
    const cy = gridY + r * (rowH + 10);

    ctx.fillStyle = 'rgba(255, 255, 255, 0.065)';
    drawRoundRect(ctx, cx, cy, colW, rowH, 16);
    ctx.fill();

    ctx.beginPath();
    ctx.arc(cx + 24, cy + 28, 12, 0, Math.PI * 2);
    ctx.fillStyle = cp.statusColor || '#10B981';
    ctx.fill();
    ctx.fillStyle = '#071526';
    ctx.font = `900 14px ${sans}`;
    ctx.textAlign = 'center';
    ctx.fillText(String(cp.num), cx + 24, cy + 33);

    ctx.textAlign = 'left';
    ctx.fillStyle = '#FFFFFF';
    ctx.font = `800 17.5px ${sans}`;
    ctx.fillText(cp.label, cx + 42, cy + 34);

    ctx.textAlign = 'right';
    ctx.fillStyle = cp.statusColor || '#10B981';
    ctx.font = `900 23px ${sans}`;
    ctx.fillText(`${cp.score}`, cx + colW - 12, cy + 35);

    ctx.textAlign = 'left';
    ctx.fillStyle = 'rgba(244, 248, 252, 0.74)';
    ctx.font = `600 13.5px ${sans}`;
    const rawSub = `${cp.statusLabel} · ${cp.measuredText || ''}`;
    let subTxt = rawSub;
    const maxSubW = colW - 26;
    while (ctx.measureText(subTxt).width > maxSubW && subTxt.length > 4) {
      subTxt = `${subTxt.slice(0, -2)}…`;
    }
    ctx.fillText(subTxt, cx + 14, cy + 72);
  });

  // #1 Next Run Focus Box
  const cueY = gridY + rowH * 2 + 28;
  ctx.fillStyle = 'rgba(255, 90, 31, 0.13)';
  drawRoundRect(ctx, 42, cueY, W - 84, 152, 20);
  ctx.fill();
  ctx.fillStyle = '#FF5A1F';
  ctx.fillRect(42, cueY + 20, 6, 112);

  ctx.textAlign = 'left';
  ctx.fillStyle = '#FF8A5B';
  ctx.font = `800 18px ${sans}`;
  ctx.fillText('NEXT RUN FOCUS · 下一趟只改这 1 件事', 66, cueY + 42);

  ctx.fillStyle = '#FFFFFF';
  ctx.font = `700 23px ${sans}`;
  const cueText = record.coaching?.primaryFocus?.cue || '「压前脚换刃、前刃顶胯、后刃立背！」';
  const lines = wrapText(ctx, cueText, W - 140, 2);
  lines.forEach((ln, idx) => {
    ctx.fillText(ln, 66, cueY + 86 + idx * 38);
  });

  ctx.fillStyle = 'rgba(244, 248, 252, 0.65)';
  ctx.font = `600 17.5px ${sans}`;
  ctx.fillText('智能追焦放大 · 单板重心 / 施压 / 顶胯 / 防反拧', 42, H - 36);

  ctx.fillStyle = '#38BDF8';
  ctx.font = `800 18px ${sans}`;
  const tagR = 'SkiLab 离线 PWA';
  ctx.fillText(tagR, W - 42 - ctx.measureText(tagR).width, H - 36);

  return canvas;
}

/**
 * Generates a 750x1080 Dual-Frame Progression Poster (Smart Follow-Zoom!).
 */
async function renderComparePoster(record, compareRecord = null) {
  const W = 750;
  const H = 1080;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  const sans = '-apple-system, BlinkMacSystemFont, "PingFang SC", "HarmonyOS Sans SC", "Microsoft YaHei", sans-serif';

  const bg = ctx.createLinearGradient(0, 0, W, H);
  bg.addColorStop(0, '#0B192C');
  bg.addColorStop(1, '#07111F');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

  ctx.fillStyle = '#38BDF8';
  ctx.font = `900 22px ${sans}`;
  ctx.fillText('SKILAB · 单板关键帧追焦对比', 44, 62);

  const isTwoRuns = Boolean(compareRecord && compareRecord.id !== record.id);
  const titleText = isTwoRuns ? '单板滑行进步前后对比' : `${getAngleLabel(record.angle)} · 换刃 vs 弯中施压`;
  ctx.fillStyle = '#FFFFFF';
  ctx.font = `900 34px ${sans}`;
  ctx.fillText(titleText, 44, 114);

  const drawPanel = async (rec, kfId, y, badgeText, highlight) => {
    const px = 44;
    const pw = W - 88;
    const ph = 352;
    const kf = rec.keyframes?.find((k) => k.id === kfId) || rec.keyframes?.[2] || rec.keyframes?.[0];
    const src = kfId === 'T3' && rec.heroApexUrl ? rec.heroApexUrl : kf?.thumb || rec.heroApexUrl;

    ctx.save();
    drawRoundRect(ctx, px, y, pw, ph, 22);
    ctx.fillStyle = '#06101E';
    ctx.fill();
    ctx.clip();

    if (src) {
      try {
        const im = await loadImg(src);
        const iw = im.naturalWidth || im.width;
        const ih = im.naturalHeight || im.height;
        const frameObj = (kf && rec.frames?.[kf.frameIndex]) || {
          detected: Boolean(kf?.lm),
          lm: kf?.lm || null,
          confidence: 0.85
        };

        const comp = document.createElement('canvas');
        renderSkiStage(comp, {
          width: pw,
          height: ph,
          sourceEl: im,
          sourceW: iw,
          sourceH: ih,
          frame: frameObj,
          record: rec,
          overlayMode: 'coach',
          zoomMode: frameObj?.camBox ? 'follow' : 'wide'
        });
        ctx.drawImage(comp, px, y, pw, ph);
      } catch {}
    }

    ctx.font = `800 17.5px ${sans}`;
    const pillW = Math.min(pw - 32, ctx.measureText(badgeText).width + 34);
    ctx.fillStyle = highlight ? '#FF5A1F' : 'rgba(11, 25, 44, 0.88)';
    drawRoundRect(ctx, px + 16, y + ph - 52, pillW, 38, 19);
    ctx.fill();
    ctx.fillStyle = '#FFFFFF';
    ctx.fillText(badgeText, px + 33, y + ph - 27);

    ctx.restore();
  };

  if (isTwoRuns) {
    await drawPanel(compareRecord, 'T3', 142, `之前 · ${compareRecord.metrics?.total}分 (${formatShortDate(compareRecord.createdAt)})`, false);
    await drawPanel(record, 'T3', 514, `最新 · ${record.metrics?.total}分 (${formatShortDate(record.createdAt)})`, true);
  } else {
    await drawPanel(record, 'T1', 142, 'T1 换刃引申 · 重心过板心', false);
    await drawPanel(record, 'T3', 514, `T3 弯中施压 · 综合 ${record.metrics?.total}分`, true);
  }

  const footY = 892;
  ctx.fillStyle = 'rgba(255, 255, 255, 0.065)';
  drawRoundRect(ctx, 44, footY, W - 88, 124, 18);
  ctx.fill();
  ctx.fillStyle = '#38BDF8';
  ctx.font = `800 17px ${sans}`;
  ctx.fillText('NEXT RUN FOCUS · 核心动作口令', 66, footY + 32);
  ctx.fillStyle = '#FFFFFF';
  ctx.font = `700 19.5px ${sans}`;
  const cueLines = wrapText(ctx, record.coaching?.primaryFocus?.cue || '', W - 140, 2);
  cueLines.forEach((ln, idx) => {
    ctx.fillText(ln, 66, footY + 66 + idx * 32);
  });

  ctx.fillStyle = 'rgba(244, 248, 252, 0.56)';
  ctx.font = `600 17px ${sans}`;
  ctx.fillText('SkiLab 单板滑雪实验室 · 纯静态离线 PWA', 44, H - 24);

  return canvas;
}

export function openShareModal({
  record,
  compareRecord = null,
  showToast
}) {
  let mode = 'single'; // 'single' | 'compare'
  let overlayStyle = 'coach'; // 'coach' | 'skeleton' | 'clean'
  let zoomStyle = (record.quality?.lockedFrames || 0) > 0 ? 'follow' : 'wide';
  let phasePick = 'T3';
  let currentDataUrl = '';
  let currentBlob = null;

  const backdrop = document.createElement('div');
  backdrop.className = 'modal-backdrop';
  backdrop.id = 'share-poster-modal';

  const close = () => backdrop.remove();

  const renderChrome = () => {
    backdrop.innerHTML = `
      <div class="modal-panel stack-md" style="max-width:500px;">
        <div class="row-between">
          <strong style="font-size:var(--text-lg);">📤 生成单板滑雪战报海报</strong>
          <button type="button" class="btn btn-secondary btn-sm" id="share-close">关闭</button>
        </div>

        <div class="segmented" style="width:100%;display:grid;grid-template-columns:1fr 1fr;">
          <button type="button" id="share-tab-single" class="${mode === 'single' ? 'active' : ''}">单趟评测战报</button>
          <button type="button" id="share-tab-compare" class="${mode === 'compare' ? 'active' : ''}">${compareRecord ? '双趟前后对比' : '换刃 vs 施压对比'}</button>
        </div>

        ${
          mode === 'single'
            ? `
          <div class="stack-sm">
            <div class="row-between" style="font-size:13px;flex-wrap:wrap;gap:6px;">
              <span style="color:var(--ink-secondary);font-weight:700;">画面叠加风格</span>
              <div class="segmented" id="share-ov-seg">
                <button type="button" data-sov="coach" class="${overlayStyle === 'coach' ? 'active' : ''}">标号 ①~⑥</button>
                <button type="button" data-sov="skeleton" class="${overlayStyle === 'skeleton' ? 'active' : ''}">骨骼角度</button>
                <button type="button" data-sov="clean" class="${overlayStyle === 'clean' ? 'active' : ''}">纯净原画</button>
              </div>
            </div>
            <div class="row-between" style="font-size:13px;flex-wrap:wrap;gap:6px;">
              <span style="color:var(--ink-secondary);font-weight:700;">取景与瞬间</span>
              <div class="row-wrap" style="gap:6px;">
                <div class="segmented" id="share-zoom-seg">
                  <button type="button" data-szm="follow" class="${zoomStyle === 'follow' ? 'active' : ''}">追焦特写</button>
                  <button type="button" data-szm="wide" class="${zoomStyle === 'wide' ? 'active' : ''}">全景</button>
                </div>
                <div class="segmented">
                  <button type="button" id="share-phase-t3" class="${phasePick === 'T3' ? 'active' : ''}">T3</button>
                  <button type="button" id="share-phase-t2" class="${phasePick === 'T2' ? 'active' : ''}">T2</button>
                </div>
              </div>
            </div>
          </div>`
            : ''
        }

        <div id="share-preview" style="background:var(--bg-canvas);border-radius:16px;padding:10px;display:flex;justify-content:center;min-height:240px;align-items:center;">
          <span style="color:var(--ink-muted);font-size:13px;">正在渲染高清追焦战报…</span>
        </div>

        <div class="stack-xs">
          <button type="button" class="btn btn-signal btn-block" id="btn-share-native">
            <span style="width:18px;height:18px;display:inline-flex;">${ICONS.share}</span>
            一键分享到微信 / 小红书 / 雪友群
          </button>
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;">
            <button type="button" class="btn btn-outline btn-sm" id="btn-share-download">
              <span style="width:15px;height:15px;display:inline-flex;">${ICONS.download}</span>
              保存 PNG 海报
            </button>
            <button type="button" class="btn btn-secondary btn-sm" id="btn-share-copy">
              <span style="width:15px;height:15px;display:inline-flex;">${ICONS.copy}</span>
              复制战报文案
            </button>
          </div>
        </div>
      </div>
    `;
    bindEvents();
    generate();
  };

  const generate = async () => {
    const preview = backdrop.querySelector('#share-preview');
    try {
      const canvas =
        mode === 'single'
          ? await renderSingleRunPoster(record, { overlayStyle, phasePick, zoomStyle })
          : await renderComparePoster(record, compareRecord);
      currentDataUrl = canvas.toDataURL('image/png');
      currentBlob = await new Promise((resolve) => canvas.toBlob((b) => resolve(b), 'image/png'));
      if (preview) {
        preview.innerHTML = `<img id="share-poster-img" src="${currentDataUrl}" alt="SkiLab 单板滑雪战报海报" style="width:100%;max-height:420px;object-fit:contain;border-radius:12px;" />`;
      }
    } catch {
      if (preview) {
        preview.innerHTML = `<span style="color:var(--bad);font-size:13px;">海报生成失败，请重试</span>`;
      }
    }
  };

  const downloadNow = () => {
    if (!currentDataUrl) return;
    const a = document.createElement('a');
    a.href = currentDataUrl;
    a.download = `SkiLab-${mode === 'single' ? '单板战报' : '动作对比'}-${new Date().toISOString().slice(0, 10)}.png`;
    a.click();
    showToast?.('高清 PNG 战报已保存，直接发小红书或雪友群吧！');
  };

  const bindEvents = () => {
    backdrop.querySelector('#share-close')?.addEventListener('click', close);
    backdrop.addEventListener('click', (e) => {
      if (e.target === backdrop) close();
    });

    backdrop.querySelector('#share-tab-single')?.addEventListener('click', () => {
      mode = 'single';
      renderChrome();
    });
    backdrop.querySelector('#share-tab-compare')?.addEventListener('click', () => {
      mode = 'compare';
      renderChrome();
    });
    backdrop.querySelectorAll('#share-ov-seg button').forEach((b) => {
      b.addEventListener('click', () => {
        overlayStyle = b.dataset.sov;
        renderChrome();
      });
    });
    backdrop.querySelectorAll('#share-zoom-seg button').forEach((b) => {
      b.addEventListener('click', () => {
        zoomStyle = b.dataset.szm;
        renderChrome();
      });
    });
    backdrop.querySelector('#share-phase-t3')?.addEventListener('click', () => {
      phasePick = 'T3';
      renderChrome();
    });
    backdrop.querySelector('#share-phase-t2')?.addEventListener('click', () => {
      phasePick = 'T2';
      renderChrome();
    });
    backdrop.querySelector('#btn-share-download')?.addEventListener('click', downloadNow);

    backdrop.querySelector('#btn-share-copy')?.addEventListener('click', async () => {
      const txt = buildShareCaption(record);
      try {
        await navigator.clipboard.writeText(txt);
        showToast?.('已复制单板战报评分与动作口令，可直接粘贴分享！');
      } catch {
        showToast?.('浏览器未开放剪贴板权限，建议直接保存高清海报图');
      }
    });

    backdrop.querySelector('#btn-share-native')?.addEventListener('click', async () => {
      if (!currentBlob) {
        showToast?.('海报还在渲染中，请稍候 1 秒');
        return;
      }
      const file = new File([currentBlob], `skilab-${mode}-${Date.now()}.png`, { type: 'image/png' });
      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        try {
          await navigator.share({
            files: [file],
            title: `SkiLab 单板滑雪评分 ${record.metrics?.total || 0} 分`,
            text: buildShareCaption(record)
          });
          return;
        } catch (err) {
          if (err?.name === 'AbortError') return;
        }
      }
      downloadNow();
    });
  };

  document.body.appendChild(backdrop);
  renderChrome();
}
