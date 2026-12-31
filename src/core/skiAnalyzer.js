import {
  CHECKPOINT_META,
  TURN_PHASES,
  getAngleColor,
  getAngleShort,
  getLevelById
} from './skiConstants.js';
import { generateBoardCoaching, getCheckpointStatus } from './skiCoach.js';
import {
  BOARD_SKELETON_EDGES,
  KEY_BOARD_JOINTS,
  POSE_IDX,
  computeMotionCandidate,
  detectRiderAtTapPoint,
  discoverRiderInFrame,
  ensurePoseLandmarker,
  smoothTrackAndCameraBoxes,
  trackRiderOnFrame
} from './poseEngine.js';

const SAMPLE_FRAME_COUNT = 24;
const THUMB_W = 360;
const HERO_W = 480;

export function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

function midPt(a, b) {
  if (!a && !b) return { x: 0.5, y: 0.5, v: 0 };
  if (!a) return { ...b };
  if (!b) return { ...a };
  return {
    x: (a.x + b.x) * 0.5,
    y: (a.y + b.y) * 0.5,
    v: Math.min(a.v ?? 0.5, b.v ?? 0.5)
  };
}

function angleDegAtB(a, b, c, fallback = 144) {
  if (!a || !b || !c) return fallback;
  const v1x = a.x - b.x;
  const v1y = a.y - b.y;
  const v2x = c.x - b.x;
  const v2y = c.y - b.y;
  const dot = v1x * v2x + v1y * v2y;
  const mag = Math.max(1e-6, Math.hypot(v1x, v1y) * Math.hypot(v2x, v2y));
  return (Math.acos(clamp(dot / mag, -1, 1)) * 180) / Math.PI;
}

function getHeadCenter(lm) {
  if (!lm) return { x: 0.5, y: 0.25, v: 0 };
  const nose = lm[POSE_IDX.NOSE];
  const le = lm[POSE_IDX.LEFT_EAR];
  const re = lm[POSE_IDX.RIGHT_EAR];
  if (le && re && (le.v ?? 0) > 0.28 && (re.v ?? 0) > 0.28) {
    const earMid = midPt(le, re);
    if (nose && (nose.v ?? 0) > 0.35) {
      return {
        x: earMid.x * 0.55 + nose.x * 0.45,
        y: earMid.y * 0.55 + nose.y * 0.45,
        v: Math.max(nose.v, earMid.v)
      };
    }
    return earMid;
  }
  return nose || midPt(lm[POSE_IDX.LEFT_SHOULDER], lm[POSE_IDX.RIGHT_SHOULDER]);
}

/**
 * Classify a single frame's viewing angle ('side' | 'front' | 'back') from
 * MediaPipe's anatomical 3D-trained shoulder & hip projections.
 */
export function classifyFrameAngle(lm, bodyH = 0.3) {
  if (!lm) return 'unknown';
  const ls = lm[POSE_IDX.LEFT_SHOULDER];
  const rs = lm[POSE_IDX.RIGHT_SHOULDER];
  const lh = lm[POSE_IDX.LEFT_HIP];
  const rh = lm[POSE_IDX.RIGHT_HIP];
  const nose = lm[POSE_IDX.NOSE];
  if (!ls || !rs) return 'side';

  const bh = Math.max(0.08, bodyH);
  const shSigned = (ls.x - rs.x) / bh;
  const shSpan = Math.abs(shSigned);
  const hipSpan = lh && rh ? Math.abs(lh.x - rh.x) / bh : shSpan;
  const noseVis = nose?.v ?? 0.5;

  // True narrow profile -> Side view
  if (shSpan < 0.115 && hipSpan < 0.115) return 'side';
  // Facing away (anatomical LEFT_SHOULDER is to screen-LEFT of RIGHT_SHOULDER) -> Back view
  if (shSigned < -0.055) {
    if (noseVis < 0.65 || shSpan >= 0.13) return 'back';
    return 'side';
  }
  // Facing camera (anatomical LEFT_SHOULDER is to screen-RIGHT of RIGHT_SHOULDER) -> Front view
  if (shSigned > 0.055) {
    if (noseVis < 0.32 && shSpan < 0.16) return 'side';
    return 'front';
  }
  return 'side';
}

/**
 * Assign smoothed per-frame angle tags across the clip so perspective color bar
 * reads cleanly without 1-frame flicker.
 */
export function annotatePerFrameAngles(frames) {
  const raw = frames.map((f) => (f.detected && f.lm ? classifyFrameAngle(f.lm, f.bodyHeight) : 'unknown'));
  const n = frames.length;
  for (let i = 0; i < n; i++) {
    if (raw[i] === 'unknown') {
      frames[i].frameAngle = 'unknown';
      continue;
    }
    const votes = { side: 0, front: 0, back: 0 };
    for (let k = -1; k <= 1; k++) {
      const idx = clamp(i + k, 0, n - 1);
      const a = raw[idx];
      if (a in votes) votes[a] += k === 0 ? 1.4 : 0.85;
    }
    let best = raw[i];
    let bestV = -1;
    for (const [k, v] of Object.entries(votes)) {
      if (v > bestV) {
        bestV = v;
        best = k;
      }
    }
    frames[i].frameAngle = best;
  }
  return frames;
}

/**
 * Compute per-frame snowboard skeletal kinematics with occlusion-aware primary leg selection.
 */
export function computeFrameKinematics(lm, facingDir = 1) {
  if (!lm) return null;

  const ls = lm[POSE_IDX.LEFT_SHOULDER];
  const rs = lm[POSE_IDX.RIGHT_SHOULDER];
  const lh = lm[POSE_IDX.LEFT_HIP];
  const rh = lm[POSE_IDX.RIGHT_HIP];
  const lk = lm[POSE_IDX.LEFT_KNEE];
  const rk = lm[POSE_IDX.RIGHT_KNEE];
  const la = lm[POSE_IDX.LEFT_ANKLE];
  const ra = lm[POSE_IDX.RIGHT_ANKLE];
  const lw = lm[POSE_IDX.LEFT_WRIST];
  const rw = lm[POSE_IDX.RIGHT_WRIST];

  const head = getHeadCenter(lm);
  const shMid = midPt(ls, rs);
  const hipMid = midPt(lh, rh);
  const kneeMid = midPt(lk, rk);
  const ankleMid = midPt(la, ra);
  const wristMid = midPt(lw, rw);
  const bodyH = Math.max(0.06, ankleMid.y - head.y);

  // Anatomical Center of Mass
  const com = {
    x: hipMid.x * 0.42 + shMid.x * 0.38 + kneeMid.x * 0.20,
    y: hipMid.y * 0.42 + shMid.y * 0.38 + kneeMid.y * 0.20,
    v: Math.min(hipMid.v ?? 0.5, shMid.v ?? 0.5)
  };

  // Joint flexion angles (180 = straight)
  const lKneeDeg = angleDegAtB(lh, lk, la, 140);
  const rKneeDeg = angleDegAtB(rh, rk, ra, 140);
  const lHipDeg = angleDegAtB(ls, lh, lk, 138);
  const rHipDeg = angleDegAtB(rs, rh, rk, 138);

  // Visibility & plausibility filtering prevents far-leg occlusion glitches!
  const lLegVis = ((lh?.v ?? 0.35) + (lk?.v ?? 0.35) + (la?.v ?? 0.35)) / 3;
  const rLegVis = ((rh?.v ?? 0.35) + (rk?.v ?? 0.35) + (ra?.v ?? 0.35)) / 3;
  const lKOk = lKneeDeg >= 72 && lKneeDeg <= 178;
  const rKOk = rKneeDeg >= 72 && rKneeDeg <= 178;
  let primaryKneeDeg = (lKneeDeg + rKneeDeg) * 0.5;
  if (lKOk && !rKOk) primaryKneeDeg = lKneeDeg;
  else if (rKOk && !lKOk) primaryKneeDeg = rKneeDeg;
  else if (Math.abs(lLegVis - rLegVis) > 0.1) primaryKneeDeg = lLegVis >= rLegVis ? lKneeDeg : rKneeDeg;
  else primaryKneeDeg = (lKneeDeg * lLegVis + rKneeDeg * rLegVis) / Math.max(0.05, lLegVis + rLegVis);

  const lHOk = lHipDeg >= 76 && lHipDeg <= 178;
  const rHOk = rHipDeg >= 76 && rHipDeg <= 178;
  let primaryHipDeg = (lHipDeg + rHipDeg) * 0.5;
  if (lHOk && !rHOk) primaryHipDeg = lHipDeg;
  else if (rHOk && !lHOk) primaryHipDeg = rHipDeg;
  else if (Math.abs(lLegVis - rLegVis) > 0.1) primaryHipDeg = lLegVis >= rLegVis ? lHipDeg : rHipDeg;
  else primaryHipDeg = (lHipDeg * lLegVis + rHipDeg * rLegVis) / Math.max(0.05, lLegVis + rLegVis);

  // Leg axis & Torso axis angles from vertical
  const legAxisDeg = (Math.atan2(hipMid.x - ankleMid.x, Math.max(0.015, ankleMid.y - hipMid.y)) * 180) / Math.PI;
  const torsoLeanDeg = (Math.atan2(shMid.x - hipMid.x, Math.max(0.015, hipMid.y - shMid.y)) * 180) / Math.PI;

  // Lateral Hip Angulation (顶胯反弓) in Front/Back views
  let hipAngulationDeg = 0;
  if (Math.abs(legAxisDeg) >= 3.5) {
    const leanSign = Math.sign(legAxisDeg);
    hipAngulationDeg = leanSign * (legAxisDeg - torsoLeanDeg);
  } else {
    hipAngulationDeg = Math.abs(legAxisDeg - torsoLeanDeg) * 0.5;
  }

  // Shoulder horizontal tilt (0 = level; large = tipping or counter-rotating)
  const shDx = Math.abs((ls?.x ?? 0.55) - (rs?.x ?? 0.45));
  const shDy = Math.abs((ls?.y ?? 0.35) - (rs?.y ?? 0.35));
  const shoulderTiltDeg = shDx > bodyH * 0.04 ? (Math.atan2(shDy, shDx) * 180) / Math.PI : 0;

  // Knee-to-Ankle stance spacing ratio
  const kneeW = Math.abs((lk?.x ?? 0.54) - (rk?.x ?? 0.46));
  const ankleW = Math.abs((la?.x ?? 0.55) - (ra?.x ?? 0.45));
  const stanceWidthPct = (ankleW / bodyH) * 100;
  const kneeAnkleRatio = ankleW > bodyH * 0.06 ? clamp(kneeW / ankleW, 0.42, 1.45) : 0.94;

  // Fore-aft COM offset along facing/travel direction (positive = centered/front-foot, negative = leaning back)
  const foreAftBalancePct = (((com.x - ankleMid.x) * facingDir) / bodyH) * 100;
  const torsoForwardDeg = Math.abs(torsoLeanDeg);
  const verticalCompressRatio = clamp((ankleMid.y - hipMid.y) / bodyH, 0.25, 0.85);

  // Hands calm score: penalize flailing wrists high above shoulders or dragging near ankles
  let handsCalm = 90;
  if (lw || rw) {
    const wy = ((lw?.y ?? hipMid.y) + (rw?.y ?? hipMid.y)) * 0.5;
    const normBand = (wy - shMid.y) / Math.max(0.03, hipMid.y - shMid.y);
    const highPen = normBand < 0.15 ? (0.15 - normBand) * 48 : 0;
    const lowPen = normBand > 1.4 ? (normBand - 1.4) * 40 : 0;
    const wideSpan = lw && rw ? (Math.abs(lw.x - rw.x) / bodyH) * 100 : 30;
    const windmillPen = Math.max(0, wideSpan - 68) * 0.9;
    const asymPen = lw && rw ? Math.max(0, (Math.abs(lw.y - rw.y) / bodyH) * 100 - 18) * 1.3 : 0;
    handsCalm = clamp(94 - highPen - lowPen - windmillPen - asymPen, 48, 97);
  }

  return {
    head,
    shMid,
    hipMid,
    kneeMid,
    ankleMid,
    wristMid,
    com,
    bodyH,
    lKneeDeg,
    rKneeDeg,
    primaryKneeDeg,
    lHipDeg,
    rHipDeg,
    primaryHipDeg,
    legAxisDeg,
    torsoLeanDeg,
    torsoForwardDeg,
    hipAngulationDeg,
    shoulderTiltDeg,
    stanceWidthPct,
    kneeAnkleRatio,
    foreAftBalancePct,
    verticalCompressRatio,
    handsCalm
  };
}

function inferTravelDirX(frames, startIdx, endIdx) {
  let dx = 0;
  let prevX = null;
  for (let i = startIdx; i <= endIdx; i++) {
    const fr = frames[i];
    if (!fr?.detected || !fr?.bbox) continue;
    if (prevX !== null) dx += fr.bbox.cx - prevX;
    prevX = fr.bbox.cx;
  }
  if (Math.abs(dx) > 0.04) return Math.sign(dx);
  // Fallback from nose-vs-ear orientation
  let faceVote = 0;
  for (let i = startIdx; i <= endIdx; i++) {
    const lm = frames[i]?.lm;
    if (!lm) continue;
    const nose = lm[POSE_IDX.NOSE];
    const earMid = midPt(lm[POSE_IDX.LEFT_EAR], lm[POSE_IDX.RIGHT_EAR]);
    if (nose && earMid) faceVote += Math.sign(nose.x - earMid.x);
  }
  return faceVote >= 0 ? 1 : -1;
}

/**
 * Automatically selects the cleanest, highest-confidence contiguous detected segment
 * inside the clip (ignores empty intro/outro frames when rider hasn't entered yet).
 */
export function autoSelectBestTrimRange(frames) {
  const n = frames.length;
  if (n <= 4) return { start: 0, end: Math.max(0, n - 1) };

  const detectedIdx = [];
  for (let i = 0; i < n; i++) {
    if (frames[i].detected && frames[i].lm) detectedIdx.push(i);
  }
  if (detectedIdx.length === 0) return { start: 0, end: n - 1 };

  const first = detectedIdx[0];
  const last = detectedIdx[detectedIdx.length - 1];
  return { start: first, end: Math.max(first, last) };
}

/**
 * Evaluate full snowboard biomechanics strictly inside `trimRange` using ONLY real detected frames.
 */
export function evaluateBoardBiomechanics(frames, options = {}) {
  const n = frames.length;
  const levelId = options.level || 'intermediate';
  const stanceId = options.stance || 'regular';
  const level = getLevelById(levelId);

  const autoRange = autoSelectBestTrimRange(frames);
  const startIdx = clamp(options.trimRange?.start ?? autoRange.start, 0, Math.max(0, n - 1));
  const endIdx = clamp(options.trimRange?.end ?? autoRange.end, startIdx, Math.max(0, n - 1));
  const trimRange = { start: startIdx, end: endIdx };

  const sliceIndices = [];
  const detectedInSlice = [];
  for (let i = startIdx; i <= endIdx; i++) {
    sliceIndices.push(i);
    if (frames[i]?.detected && frames[i]?.lm) detectedInSlice.push(i);
  }

  // Count per-frame angle distribution inside active trim window
  const angleCounts = { side: 0, front: 0, back: 0 };
  for (const idx of detectedInSlice) {
    const a = frames[idx].frameAngle;
    if (a in angleCounts) angleCounts[a]++;
  }
  const dominantAutoAngle =
    angleCounts.side >= angleCounts.front && angleCounts.side >= angleCounts.back
      ? 'side'
      : angleCounts.back > angleCounts.front
      ? 'back'
      : 'front';

  const resolvedAngle = options.angle && options.angle !== 'auto' ? options.angle : dominantAutoAngle;
  const angleSource = options.angle && options.angle !== 'auto' ? 'manual' : 'auto';
  const isSide = resolvedAngle === 'side';

  const angleMixParts = Object.entries(angleCounts)
    .filter(([, c]) => c > 0)
    .sort((a, b) => b[1] - a[1])
    .map(([k, c]) => `${getAngleShort(k)} ${c}帧`);
  const angleMixText = angleMixParts.length ? angleMixParts.join(' · ') : '尚未检测到有效视角';

  const facingDir = inferTravelDirX(frames, startIdx, endIdx);
  const kinsAll = frames.map((f) => (f.detected && f.lm ? computeFrameKinematics(f.lm, facingDir) : null));

  // If ZERO frames locked onto a real human, return honest un-locked report prompting Tap-to-Lock!
  if (detectedInSlice.length === 0) {
    const fallbackIdx = {
      T1: startIdx,
      T2: clamp(Math.round(startIdx + (endIdx - startIdx) * 0.25), startIdx, endIdx),
      T3: clamp(Math.round((startIdx + endIdx) * 0.5), startIdx, endIdx),
      T4: clamp(Math.round(startIdx + (endIdx - startIdx) * 0.75), startIdx, endIdx),
      T5: endIdx
    };
    const zeroRaw = {
      turnDurationSec: Number(Math.max(0.5, (frames[endIdx]?.time ?? 2) - (frames[startIdx]?.time ?? 0)).toFixed(2)),
      foreAftBalancePct: 0,
      comLateralSpanPct: 0,
      apexPrimaryKneeDeg: 140,
      apexLeftKneeDeg: 140,
      apexRightKneeDeg: 140,
      verticalPumpPct: 0,
      hipFoldDeg: 140,
      hipAngulationDeg: 0,
      torsoForwardDeg: 15,
      shoulderTiltDeg: 0,
      upperSwayDeg: 0,
      stanceWidthPct: 20,
      kneeAnkleRatio: 0.9,
      handsCalmScore: 70,
      headStabilityScore: 70
    };
    const checkpoints = CHECKPOINT_META.map((m) => ({
      num: m.num,
      circle: m.circle,
      key: m.key,
      label: m.label,
      en: m.en,
      score: 60,
      statusId: 'warn',
      statusLabel: '待锁定',
      statusColor: '#F59E0B',
      phaseId: m.defaultPhase,
      phaseIndex: fallbackIdx[m.defaultPhase] ?? fallbackIdx.T3,
      phaseLabel: TURN_PHASES.find((p) => p.id === m.defaultPhase)?.name || '弯中施压',
      time: Number((frames[fallbackIdx[m.defaultPhase]]?.time ?? 0).toFixed(2)),
      anchor: { x: 0.5, y: 0.5 }
    }));
    const quality = {
      engineMode: 'mediapipe-roi',
      avgConfidence: 0,
      lockedFrames: 0,
      totalFrames: sliceIndices.length,
      hasClearTurnCycle: false,
      resolvedAngle,
      angleSource,
      angleMixText
    };
    const metrics = {
      total: 0,
      comTransfer: 60,
      legPressure: 60,
      hipPush: 60,
      antiCounter: 60,
      stanceKnees: 60,
      handsGaze: 60
    };
    const coaching = generateBoardCoaching({
      levelId,
      stanceId,
      angle: resolvedAngle,
      metrics,
      rawStats: zeroRaw,
      checkpoints,
      quality
    });
    const keyframes = TURN_PHASES.map((ph) => {
      const idx = fallbackIdx[ph.id];
      const fr = frames[idx];
      return {
        id: ph.id,
        code: ph.code,
        name: ph.name,
        en: ph.en,
        frameIndex: idx,
        time: Number((fr?.time ?? 0).toFixed(2)),
        confidence: 0,
        thumb: fr?.thumb || '',
        lm: null,
        badgeCircle: null,
        badgeNum: null,
        badgeStatus: null
      };
    });
    return {
      level: levelId,
      stance: stanceId,
      angle: resolvedAngle,
      angleSource,
      trimRange,
      metrics,
      rawStats: zeroRaw,
      checkpoints,
      quality,
      geometry: { angle: resolvedAngle, angleSource, facingDir, phaseIndices: fallbackIdx, comPath: [] },
      keyframes,
      coaching
    };
  }

  // ---- Segment T1..T5 strictly inside detected frames of active trimRange ----
  const loadOf = (idx) => {
    const k = kinsAll[idx];
    if (!k) return 0;
    const conf = frames[idx].confidence ?? 0.5;
    if (isSide) {
      const kneeDepth = clamp((172 - k.primaryKneeDeg) / 56, 0, 1.4);
      const crouch = clamp((0.68 - k.verticalCompressRatio) / 0.24, 0, 1.2);
      return (kneeDepth * 0.58 + crouch * 0.42) * (0.65 + conf * 0.35);
    }
    const edgeTilt = clamp(Math.abs(k.legAxisDeg) / 30, 0, 1.5);
    const kneeDepth = clamp((172 - k.primaryKneeDeg) / 56, 0, 1.2);
    return (edgeTilt * 0.58 + kneeDepth * 0.42) * (0.65 + conf * 0.35);
  };

  // Pick T3 (Apex Load) within middle 65% of detectedInSlice
  const dLen = detectedInSlice.length;
  const midLo = Math.floor(dLen * 0.18);
  const midHi = Math.max(midLo, Math.floor(dLen * 0.84));
  let bestT3 = detectedInSlice[Math.floor(dLen * 0.5)];
  let bestT3Score = -Infinity;
  for (let p = midLo; p <= midHi; p++) {
    const idx = detectedInSlice[p];
    const sc = loadOf(idx);
    if (sc > bestT3Score) {
      bestT3Score = sc;
      bestT3 = idx;
    }
  }
  const idxT3 =
    options.phaseOverrides?.T3 != null
      ? clamp(options.phaseOverrides.T3, startIdx, endIdx)
      : bestT3;

  // Pick T1 (before T3) & T5 (after T3)
  const beforeT3 = detectedInSlice.filter((i) => i < idxT3);
  const afterT3 = detectedInSlice.filter((i) => i > idxT3);

  let bestT1 = beforeT3.length ? beforeT3[0] : detectedInSlice[0];
  if (beforeT3.length >= 2) {
    let minL = Infinity;
    for (const i of beforeT3) {
      const l = loadOf(i);
      if (l < minL) {
        minL = l;
        bestT1 = i;
      }
    }
  }
  const idxT1 =
    options.phaseOverrides?.T1 != null
      ? clamp(options.phaseOverrides.T1, startIdx, Math.max(startIdx, idxT3))
      : bestT1;

  let bestT5 = afterT3.length ? afterT3[afterT3.length - 1] : detectedInSlice[dLen - 1];
  if (afterT3.length >= 2) {
    let minL = Infinity;
    for (const i of afterT3) {
      const l = loadOf(i);
      if (l < minL) {
        minL = l;
        bestT5 = i;
      }
    }
  }
  const idxT5 =
    options.phaseOverrides?.T5 != null
      ? clamp(options.phaseOverrides.T5, Math.min(endIdx, idxT3), endIdx)
      : bestT5;

  const nearestDetected = (target) => {
    let best = detectedInSlice[0];
    let bestD = Infinity;
    for (const idx of detectedInSlice) {
      const d = Math.abs(idx - target);
      if (d < bestD) {
        bestD = d;
        best = idx;
      }
    }
    return best;
  };

  const idxT2 = nearestDetected(Math.round((idxT1 + idxT3) * 0.5));
  const idxT4 = nearestDetected(Math.round((idxT3 + idxT5) * 0.5));
  const indices = { T1: idxT1, T2: idxT2, T3: idxT3, T4: idxT4, T5: idxT5 };

  // Helper stats over detected frames in slice & apex window
  const detKins = detectedInSlice.map((i) => kinsAll[i]).filter(Boolean);
  const apexIdxSet = Array.from(new Set([idxT2, idxT3, idxT4].filter((i) => kinsAll[i])));
  const apexKins = apexIdxSet.length ? apexIdxSet.map((i) => kinsAll[i]) : detKins;

  const avgOf = (arr, fn) => arr.reduce((s, x) => s + fn(x), 0) / Math.max(1, arr.length);
  const medianOf = (arr, fn) => {
    const vals = arr.map(fn).filter((v) => Number.isFinite(v)).sort((a, b) => a - b);
    if (!vals.length) return 140;
    const m = Math.floor(vals.length / 2);
    return vals.length % 2 === 1 ? vals[m] : (vals[m - 1] + vals[m]) * 0.5;
  };

  // ---- ① WEIGHT TRANSFER / FORE-AFT & LATERAL SHIFT ----
  const foreAftBalancePct = medianOf(apexKins, (k) => k.foreAftBalancePct);
  const comLatRelative = detKins.map((k) => ((k.hipMid.x - k.ankleMid.x) / k.bodyH) * 100);
  const comLateralSpanPct = clamp(Math.max(...comLatRelative) - Math.min(...comLatRelative), 2, 72);

  let comScore = 84;
  if (isSide) {
    const backPen = foreAftBalancePct < -6 ? (-6 - foreAftBalancePct) * 2.8 : 0;
    const fwdPen = foreAftBalancePct > 18 ? (foreAftBalancePct - 18) * 1.8 : 0;
    comScore = Math.round(clamp(93 - backPen - fwdPen, 48, 97));
  } else {
    const targetSpan = levelId === 'beginner' ? 13 : levelId === 'carving' ? 22 : 16;
    const spanDef = Math.max(0, targetSpan - comLateralSpanPct);
    const crossBonus = Math.min(...comLatRelative) < -3 && Math.max(...comLatRelative) > 3 ? 5 : 0;
    comScore = Math.round(clamp(91 + crossBonus - spanDef * 2.2, 48, 97));
  }

  // ---- ② LEG PRESSURE & DYNAMIC FLEXION ----
  const apexPrimaryKneeDeg = medianOf(apexKins, (k) => k.primaryKneeDeg);
  const apexLeftKneeDeg = medianOf(apexKins, (k) => k.lKneeDeg);
  const apexRightKneeDeg = medianOf(apexKins, (k) => k.rKneeDeg);
  const compressRatios = detKins.map((k) => k.verticalCompressRatio);
  const verticalPumpPct = clamp((Math.max(...compressRatios) - Math.min(...compressRatios)) * 100, 1, 36);

  const [minK, maxK] = level.idealKneeDeg;
  const kneeStraightPen = Math.max(0, apexPrimaryKneeDeg - maxK) * 1.9;
  const kneeDeepPen = Math.max(0, minK - apexPrimaryKneeDeg) * 1.2;
  const pumpDef = Math.max(0, 6.5 - verticalPumpPct) * 1.8;
  const legPressureScore = Math.round(clamp(95 - kneeStraightPen - kneeDeepPen - pumpDef, 48, 98));

  // ---- ③ HIP PUSH & ALIGNMENT (顶胯 / 防撅屁股 / 防坐马桶) ----
  const hipFoldDeg = medianOf(apexKins, (k) => k.primaryHipDeg);
  const hipAngulationDeg = avgOf(apexKins, (k) => k.hipAngulationDeg);
  const [minH, maxH] = level.idealHipFoldDeg;
  const [minA] = level.idealAngulationDeg;

  let hipPushScore = 84;
  if (isSide) {
    const hingePen = Math.max(0, minH - hipFoldDeg) * 1.9;
    const stiffHipPen = Math.max(0, hipFoldDeg - maxH) * 1.4;
    hipPushScore = Math.round(clamp(94 - hingePen - stiffHipPen, 46, 98));
  } else {
    const lowAngPen = Math.max(0, minA - hipAngulationDeg) * 2.4;
    const hingePen = Math.max(0, minH - 8 - hipFoldDeg) * 1.3;
    hipPushScore = Math.round(clamp(95 - lowAngPen - hingePen, 46, 98));
  }

  // ---- ④ ANTI-COUNTER-ROTATION & SHOULDER ALIGNMENT ----
  const torsoForwardDeg = medianOf(apexKins, (k) => k.torsoForwardDeg);
  const shoulderTiltDeg = avgOf(apexKins, (k) => k.shoulderTiltDeg);
  const upperSwayDeg = Math.max(...detKins.map((k) => Math.abs(k.torsoLeanDeg))) - Math.min(...detKins.map((k) => Math.abs(k.torsoLeanDeg)));

  let antiCounterScore = 84;
  if (isSide) {
    const leanOverPen = Math.max(0, torsoForwardDeg - 29) * 2.1;
    antiCounterScore = Math.round(clamp(95 - leanOverPen, 48, 97));
  } else {
    const shPen = Math.max(0, shoulderTiltDeg - level.maxShoulderTiltDeg) * 2.6;
    const swayPen = Math.max(0, upperSwayDeg - 28) * 0.85;
    antiCounterScore = Math.round(clamp(95 - shPen - swayPen, 48, 97));
  }

  // ---- ⑤ STANCE & KNEE ALIGNMENT ----
  const stanceWidthPct = medianOf(apexKins, (k) => k.stanceWidthPct);
  const kneeAnkleRatio = medianOf(apexKins, (k) => k.kneeAnkleRatio);
  let stanceKneesScore = 86;
  if (isSide) {
    const narrowPen = Math.max(0, 10 - stanceWidthPct) * 1.6;
    stanceKneesScore = Math.round(clamp(93 - narrowPen, 56, 97));
  } else {
    const knockPen = Math.max(0, 0.80 - kneeAnkleRatio) * 105;
    stanceKneesScore = Math.round(clamp(95 - knockPen, 48, 98));
  }

  // ---- ⑥ HANDS CALMNESS & RELATIVE HEAD STABILITY ----
  const handsCalmScore = Math.round(avgOf(apexKins, (k) => k.handsCalm));
  const headRel = detKins.map((k) => ({
    rx: (k.head.x - k.shMid.x) / k.bodyH,
    ry: (k.shMid.y - k.head.y) / k.bodyH
  }));
  let headJitterSum = 0;
  for (let i = 1; i < headRel.length; i++) {
    headJitterSum += Math.hypot(headRel[i].rx - headRel[i - 1].rx, headRel[i].ry - headRel[i - 1].ry);
  }
  const avgHeadJitterPct = (headJitterSum / Math.max(1, headRel.length - 1)) * 100;
  const headStabilityScore = Math.round(clamp(96 - Math.max(0, avgHeadJitterPct - 3.8) * 3.5, 58, 97));
  const handsGazeScore = Math.round(clamp(handsCalmScore * 0.62 + headStabilityScore * 0.38, 50, 97));

  // Weighted total score
  const weights = isSide
    ? { com: 0.22, leg: 0.22, hip: 0.22, ctr: 0.14, stn: 0.08, hnd: 0.12 }
    : { com: 0.20, leg: 0.19, hip: 0.19, ctr: 0.19, stn: 0.11, hnd: 0.12 };

  const total = Math.round(
    clamp(
      comScore * weights.com +
        legPressureScore * weights.leg +
        hipPushScore * weights.hip +
        antiCounterScore * weights.ctr +
        stanceKneesScore * weights.stn +
        handsGazeScore * weights.hnd,
      46,
      99
    )
  );

  // Build 6 checkpoints anchored to true body landmarks
  const makePin = (meta, score, phaseId, anchorFn) => {
    const phIdx = indices[phaseId];
    const phFrame = frames[phIdx];
    const k = kinsAll[phIdx] || detKins[0];
    const anchor = anchorFn(phFrame?.lm, k);
    const st = getCheckpointStatus(score);
    return {
      num: meta.num,
      circle: meta.circle,
      key: meta.key,
      label: meta.label,
      en: meta.en,
      score,
      statusId: st.id,
      statusLabel: st.label,
      statusColor: st.color,
      phaseId,
      phaseIndex: phIdx,
      phaseLabel: TURN_PHASES.find((p) => p.id === phaseId)?.name || phaseId,
      time: Number((phFrame?.time ?? 0).toFixed(2)),
      anchor: {
        x: Number(clamp(anchor.x, 0.04, 0.96).toFixed(4)),
        y: Number(clamp(anchor.y, 0.04, 0.96).toFixed(4))
      }
    };
  };

  const checkpoints = [
    makePin(CHECKPOINT_META[0], comScore, isSide ? 'T3' : 'T2', (lm, k) => k.com),
    makePin(CHECKPOINT_META[1], legPressureScore, 'T3', (lm, k) => k.kneeMid),
    makePin(CHECKPOINT_META[2], hipPushScore, 'T3', (lm, k) => k.hipMid),
    makePin(CHECKPOINT_META[3], antiCounterScore, 'T3', (lm, k) => k.shMid),
    makePin(CHECKPOINT_META[4], stanceKneesScore, 'T3', (lm, k) => k.ankleMid),
    makePin(CHECKPOINT_META[5], handsGazeScore, 'T4', (lm, k) => k.wristMid)
  ];

  const avgConfidence =
    detectedInSlice.reduce((s, i) => s + (frames[i].confidence || 0), 0) / Math.max(1, detectedInSlice.length);
  const legTiltSpan = Math.max(...detKins.map((k) => k.legAxisDeg)) - Math.min(...detKins.map((k) => k.legAxisDeg));
  const kneeSpan = Math.max(...detKins.map((k) => k.primaryKneeDeg)) - Math.min(...detKins.map((k) => k.primaryKneeDeg));
  const hasClearTurnCycle = isSide ? kneeSpan >= 7 || verticalPumpPct >= 5 : legTiltSpan >= 9 || verticalPumpPct >= 5;

  const quality = {
    engineMode: frames[detectedInSlice[0]]?.source || 'mediapipe-roi',
    avgConfidence: Number(avgConfidence.toFixed(3)),
    lockedFrames: detectedInSlice.length,
    totalFrames: sliceIndices.length,
    hasClearTurnCycle,
    resolvedAngle,
    angleSource,
    angleMixText
  };

  const metrics = {
    total,
    comTransfer: comScore,
    legPressure: legPressureScore,
    hipPush: hipPushScore,
    antiCounter: antiCounterScore,
    stanceKnees: stanceKneesScore,
    handsGaze: handsGazeScore
  };

  const turnDurationSec = Number(Math.max(0.4, (frames[idxT5]?.time ?? 2) - (frames[idxT1]?.time ?? 0)).toFixed(2));
  const rawStats = {
    turnDurationSec,
    foreAftBalancePct: Number(foreAftBalancePct.toFixed(1)),
    comLateralSpanPct: Number(comLateralSpanPct.toFixed(1)),
    apexPrimaryKneeDeg: Number(apexPrimaryKneeDeg.toFixed(1)),
    apexLeftKneeDeg: Number(apexLeftKneeDeg.toFixed(1)),
    apexRightKneeDeg: Number(apexRightKneeDeg.toFixed(1)),
    verticalPumpPct: Number(verticalPumpPct.toFixed(1)),
    hipFoldDeg: Number(hipFoldDeg.toFixed(1)),
    hipAngulationDeg: Number(hipAngulationDeg.toFixed(1)),
    torsoForwardDeg: Number(torsoForwardDeg.toFixed(1)),
    shoulderTiltDeg: Number(shoulderTiltDeg.toFixed(1)),
    upperSwayDeg: Number(upperSwayDeg.toFixed(1)),
    stanceWidthPct: Number(stanceWidthPct.toFixed(1)),
    kneeAnkleRatio: Number(kneeAnkleRatio.toFixed(2)),
    handsCalmScore,
    headStabilityScore
  };

  const coaching = generateBoardCoaching({
    levelId,
    stanceId,
    angle: resolvedAngle,
    metrics,
    rawStats,
    checkpoints,
    quality
  });

  const comPath = detectedInSlice.map((i) => ({
    x: Number(kinsAll[i].com.x.toFixed(4)),
    y: Number(kinsAll[i].com.y.toFixed(4)),
    t: frames[i].time
  }));

  const geometry = {
    angle: resolvedAngle,
    angleSource,
    facingDir,
    phaseIndices: indices,
    comPath
  };

  const keyframes = TURN_PHASES.map((ph) => {
    const idx = indices[ph.id];
    const fr = frames[idx];
    const phaseCps = checkpoints.filter((c) => c.phaseId === ph.id);
    const worstInPhase = phaseCps.length
      ? phaseCps.reduce((w, c) => (c.score < w.score ? c : w), phaseCps[0])
      : null;
    return {
      id: ph.id,
      code: ph.code,
      name: ph.name,
      en: ph.en,
      frameIndex: idx,
      time: Number((fr?.time ?? 0).toFixed(2)),
      confidence: Math.round((fr?.confidence ?? 0) * 100),
      thumb: fr?.thumb || '',
      lm: fr?.lm || null,
      badgeCircle: worstInPhase?.circle || null,
      badgeNum: worstInPhase?.num || null,
      badgeStatus: worstInPhase?.statusId || null
    };
  });

  return {
    level: levelId,
    stance: stanceId,
    angle: resolvedAngle,
    angleSource,
    trimRange,
    metrics,
    rawStats,
    checkpoints,
    quality,
    geometry,
    keyframes,
    coaching
  };
}

/**
 * Helper to create a hidden iOS-Safari-safe decoded <video> element from Blob or URL.
 */
async function openDecodedVideo(videoSource, onProgress = () => {}) {
  let playableUrl = videoSource;
  let ownsBlobUrl = false;
  if (videoSource instanceof Blob) {
    playableUrl = URL.createObjectURL(videoSource);
    ownsBlobUrl = true;
  } else if (typeof videoSource === 'string' && !videoSource.startsWith('blob:') && !videoSource.startsWith('data:')) {
    try {
      onProgress(10, '正在加载单板视频…');
      const resp = await fetch(videoSource);
      if (resp.ok) {
        const blob = await resp.blob();
        playableUrl = URL.createObjectURL(blob);
        ownsBlobUrl = true;
      }
    } catch {}
  }

  const video = document.createElement('video');
  video.muted = true;
  video.defaultMuted = true;
  video.playsInline = true;
  video.setAttribute('muted', '');
  video.setAttribute('playsinline', '');
  video.setAttribute('webkit-playsinline', '');
  video.crossOrigin = 'anonymous';
  video.preload = 'auto';
  video.style.cssText = 'position:fixed;left:0;top:0;width:4px;height:4px;opacity:0.01;pointer-events:none;z-index:-1;';
  document.body.appendChild(video);

  video.src = playableUrl;
  video.load();

  await new Promise((resolve, reject) => {
    let settled = false;
    const done = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve();
    };
    const fail = (msg) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      reject(new Error(msg));
    };
    const timer = setTimeout(() => {
      if (video.readyState >= 1 && (video.videoWidth || 0) > 0) done();
      else fail('视频解码超时，建议选择 3~15 秒的手机 MP4/MOV 视频重试');
    }, 15000);

    const ready = () => {
      if (video.readyState >= 2) done();
    };
    video.addEventListener('loadeddata', ready, { once: true });
    video.addEventListener('canplay', ready, { once: true });
    video.addEventListener('seeked', () => {
      if (video.readyState >= 1) done();
    }, { once: true });
    video.addEventListener(
      'loadedmetadata',
      () => {
        if (video.readyState >= 2) {
          done();
          return;
        }
        const p = video.play?.();
        if (p && typeof p.then === 'function') {
          p.then(() => {
            try {
              video.pause();
            } catch {}
            done();
          }).catch(() => {
            try {
              video.currentTime = Math.min(0.05, (video.duration || 1) * 0.02);
            } catch {}
          });
        } else {
          try {
            video.currentTime = Math.min(0.05, (video.duration || 1) * 0.02);
          } catch {}
        }
      },
      { once: true }
    );
    video.addEventListener(
      'error',
      () => fail('浏览器无法解码此视频格式，建议使用手机系统相机拍摄的 MP4/MOV 视频'),
      { once: true }
    );
  });

  const duration = Number.isFinite(video.duration) && video.duration > 0.35 ? video.duration : 4.0;
  const vw = video.videoWidth || 854;
  const vh = video.videoHeight || 480;

  const seekTo = (t) =>
    new Promise((resolve) => {
      const target = clamp(t, 0.02, Math.max(0.05, duration - 0.04));
      if (Math.abs(video.currentTime - target) < 0.025 && video.readyState >= 2) {
        resolve();
        return;
      }
      let doneFlag = false;
      const finish = () => {
        if (doneFlag) return;
        doneFlag = true;
        clearTimeout(fbTimer);
        video.removeEventListener('seeked', finish);
        resolve();
      };
      const fbTimer = setTimeout(finish, 1800);
      video.addEventListener('seeked', finish, { once: true });
      try {
        video.currentTime = target;
      } catch {
        finish();
      }
    });

  const close = () => {
    video.pause();
    video.removeAttribute('src');
    video.load();
    video.remove();
  };

  return { video, playableUrl, ownsBlobUrl, duration, vw, vh, seekTo, close };
}

/**
 * Full Two-Stage Multi-Scale ROI Video Analyzer:
 * 1) Automatically discovers small riders directly on full-res video via pixel-square crops
 * 2) Tracks predictively forward + backfills missed leading frames backward!
 * 3) Smooths Virtual Gimbal camera boxes & classifies per-frame viewing angle
 */
export async function analyzeSkiVideo(videoSource, options = {}, onProgress = () => {}) {
  onProgress(6, '正在启动本地离线 33 关节高清追焦引擎…');
  const { landmarker } = await ensurePoseLandmarker();

  const vid = await openDecodedVideo(videoSource, onProgress);
  const { video, playableUrl, ownsBlobUrl, duration, vw, vh, seekTo, close } = vid;

  try {
    const aspect = vw / Math.max(1, vh);
    const thumbW = THUMB_W;
    const thumbH = clamp(Math.round(thumbW / Math.max(0.4, aspect)), 140, 420);
    const thumbCanvas = document.createElement('canvas');
    thumbCanvas.width = thumbW;
    thumbCanvas.height = thumbH;
    const thumbCtx = thumbCanvas.getContext('2d');

    const frames = [];
    let prevGray = null;
    let lastBbox = null;
    let prevBbox = null;
    let missedStreak = 0;

    for (let i = 0; i < SAMPLE_FRAME_COUNT; i++) {
      if (options.signal?.aborted) throw new Error('已取消本次分析');
      const ratio = i / (SAMPLE_FRAME_COUNT - 1);
      const t = clamp(duration * (0.02 + ratio * 0.95), 0.02, Math.max(0.05, duration - 0.04));
      await seekTo(t);

      const { gray, candidate: motionHint } = computeMotionCandidate(video, prevGray);
      prevGray = gray;

      let pose = null;
      if (lastBbox && missedStreak <= 2) {
        const vel = prevBbox
          ? { vx: lastBbox.cx - prevBbox.cx, vy: lastBbox.cy - prevBbox.cy }
          : { vx: 0, vy: 0 };
        pose = trackRiderOnFrame(landmarker, video, vw, vh, lastBbox, vel, missedStreak >= 1);
      } else {
        pose = discoverRiderInFrame(landmarker, video, vw, vh, motionHint);
      }

      if (pose && pose.detected) {
        prevBbox = lastBbox;
        lastBbox = pose.bbox;
        missedStreak = 0;
      } else {
        missedStreak++;
      }

      thumbCtx.drawImage(video, 0, 0, thumbCanvas.width, thumbCanvas.height);
      const thumb = thumbCanvas.toDataURL('image/jpeg', 0.78);

      frames.push({
        index: i,
        time: Number(t.toFixed(2)),
        detected: Boolean(pose?.detected),
        lm: pose?.detected ? pose.lm : null,
        source: pose?.detected ? pose.source : 'undetected',
        confidence: pose?.detected ? pose.confidence : 0,
        upperVis: pose?.detected ? pose.upperVis : 0,
        lowerVis: pose?.detected ? pose.lowerVis : 0,
        fullBodyInFrame: Boolean(pose?.fullBodyInFrame),
        bodyHeight: pose?.detected ? pose.bodyHeight : 0,
        bbox: pose?.detected ? pose.bbox : null,
        frameAngle: 'unknown',
        thumb
      });

      const pct = 14 + Math.round(((i + 1) / SAMPLE_FRAME_COUNT) * 68);
      const stageMsg =
        i < 8
          ? `多尺度局部高清追焦锁定滑手 (${i + 1}/${SAMPLE_FRAME_COUNT})…`
          : i < 16
          ? `追踪重心转移、顶胯折髋与防反拧 (${i + 1}/${SAMPLE_FRAME_COUNT})…`
          : `逐帧识别正/侧/背视角与关节角度 (${i + 1}/${SAMPLE_FRAME_COUNT})…`;
      onProgress(pct, stageMsg);
      await new Promise((r) => setTimeout(r, 0));
    }

    // Bi-directional backfill: if early frames missed before first lock, track backward!
    const firstLockIdx = frames.findIndex((f) => f.detected && f.bbox);
    if (firstLockIdx > 0 && landmarker) {
      onProgress(84, '正在向前回溯补齐远景首段帧…');
      let backBox = frames[firstLockIdx].bbox;
      for (let j = firstLockIdx - 1; j >= 0; j--) {
        if (options.signal?.aborted) break;
        await seekTo(frames[j].time);
        const hit = trackRiderOnFrame(landmarker, video, vw, vh, backBox, { vx: 0, vy: 0 }, false);
        if (hit && hit.detected) {
          frames[j] = {
            ...frames[j],
            detected: true,
            lm: hit.lm,
            source: hit.source,
            confidence: hit.confidence,
            upperVis: hit.upperVis,
            lowerVis: hit.lowerVis,
            fullBodyInFrame: hit.fullBodyInFrame,
            bodyHeight: hit.bodyHeight,
            bbox: hit.bbox
          };
          backBox = hit.bbox;
        }
      }
    }

    smoothTrackAndCameraBoxes(frames);
    annotatePerFrameAngles(frames);

    onProgress(90, '正在生成单板专业诊断与高清追焦封面…');
    const evaluation = evaluateBoardBiomechanics(frames, options);

    // Capture crisp HD stills for T3 (Apex) & T2 (Entry)
    const captureHeroAt = async (sec) => {
      await seekTo(sec);
      const hw = HERO_W;
      const hh = clamp(Math.round(hw / Math.max(0.4, aspect)), 220, 640);
      const hc = document.createElement('canvas');
      hc.width = hw;
      hc.height = hh;
      hc.getContext('2d').drawImage(video, 0, 0, hc.width, hc.height);
      return hc.toDataURL('image/jpeg', 0.86);
    };

    const apexKf = evaluation.keyframes.find((k) => k.id === 'T3') || evaluation.keyframes[2];
    const entryKf = evaluation.keyframes.find((k) => k.id === 'T2') || evaluation.keyframes[1];
    const heroApexUrl = await captureHeroAt(apexKf.time);
    const heroEntryUrl = await captureHeroAt(entryKf.time);

    onProgress(100, '分析完成！');

    return {
      duration: Number(duration.toFixed(2)),
      videoWidth: vw,
      videoHeight: vh,
      aspectRatio: Number(aspect.toFixed(4)),
      playableUrl,
      ownsBlobUrl,
      heroApexUrl,
      heroEntryUrl,
      frames,
      ...evaluation
    };
  } finally {
    close();
  }
}

/**
 * Interactive Tap-to-Lock Rider Re-Tracker!
 * User taps normalized (tapX, tapY) directly on themselves in frame `anchorIdx`.
 * Locks that rider via nested pixel-square crops, propagates BOTH forward & backward
 * across all 24 frames, smooths Virtual Gimbal follow-zoom, and recomputes scoring!
 */
export async function relockRiderFromTap(
  videoPlaybackUrl,
  record,
  anchorIdx,
  tapX,
  tapY,
  onProgress = () => {}
) {
  const { landmarker } = await ensurePoseLandmarker();
  if (!landmarker) {
    throw new Error('本地 AI 骨骼模型尚未就绪，请稍候重试');
  }

  const frames = (record.frames || []).map((f) => ({ ...f }));
  const n = frames.length;
  if (!n) return record;
  const safeAnchor = clamp(anchorIdx, 0, n - 1);

  const loadImageEl = (src) =>
    new Promise((resolve, reject) => {
      const im = new Image();
      im.onload = () => resolve(im);
      im.onerror = reject;
      im.src = src;
    });

  let vid = null;
  if (videoPlaybackUrl) {
    try {
      vid = await openDecodedVideo(videoPlaybackUrl);
    } catch {
      vid = null;
    }
  }

  const getFrameSource = async (idx) => {
    if (vid) {
      await vid.seekTo(frames[idx].time);
      return { el: vid.video, w: vid.vw, h: vid.vh };
    }
    const im = await loadImageEl(frames[idx].thumb);
    return { el: im, w: im.naturalWidth || im.width, h: im.naturalHeight || im.height };
  };

  try {
    onProgress(15, '正在锁定你点击的滑手…');
    const anchorSrc = await getFrameSource(safeAnchor);
    const anchorHit = detectRiderAtTapPoint(landmarker, anchorSrc.el, anchorSrc.w, anchorSrc.h, tapX, tapY);

    if (!anchorHit || !anchorHit.detected) {
      throw new Error('该点击位置未能识别到完整人物，请直接点在滑手躯干正中再试一次');
    }

    const applyHit = (idx, hit) => {
      if (hit && hit.detected) {
        frames[idx] = {
          ...frames[idx],
          detected: true,
          lm: hit.lm,
          source: hit.source,
          confidence: hit.confidence,
          upperVis: hit.upperVis,
          lowerVis: hit.lowerVis,
          fullBodyInFrame: hit.fullBodyInFrame,
          bodyHeight: hit.bodyHeight,
          bbox: hit.bbox
        };
      } else {
        frames[idx] = {
          ...frames[idx],
          detected: false,
          lm: null,
          source: 'undetected',
          confidence: 0,
          bodyHeight: 0,
          bbox: null
        };
      }
    };

    applyHit(safeAnchor, anchorHit);

    // Propagate forward from anchorIdx -> n-1
    let curBox = anchorHit.bbox;
    let prevBox = null;
    for (let i = safeAnchor + 1; i < n; i++) {
      const src = await getFrameSource(i);
      const vel = prevBox ? { vx: curBox.cx - prevBox.cx, vy: curBox.cy - prevBox.cy } : { vx: 0, vy: 0 };
      const hit = trackRiderOnFrame(landmarker, src.el, src.w, src.h, curBox, vel, false);
      applyHit(i, hit);
      if (hit && hit.detected) {
        prevBox = curBox;
        curBox = hit.bbox;
      }
      onProgress(20 + Math.round(((i - safeAnchor) / Math.max(1, n)) * 38), `正在向后追焦重算 (${i + 1}/${n})…`);
      await new Promise((r) => setTimeout(r, 0));
    }

    // Propagate backward from anchorIdx -> 0
    curBox = anchorHit.bbox;
    prevBox = null;
    for (let i = safeAnchor - 1; i >= 0; i--) {
      const src = await getFrameSource(i);
      const vel = prevBox ? { vx: curBox.cx - prevBox.cx, vy: curBox.cy - prevBox.cy } : { vx: 0, vy: 0 };
      const hit = trackRiderOnFrame(landmarker, src.el, src.w, src.h, curBox, vel, false);
      applyHit(i, hit);
      if (hit && hit.detected) {
        prevBox = curBox;
        curBox = hit.bbox;
      }
      onProgress(58 + Math.round(((safeAnchor - i) / Math.max(1, n)) * 35), `正在向前追焦重算 (${safeAnchor - i}/${safeAnchor})…`);
      await new Promise((r) => setTimeout(r, 0));
    }

    smoothTrackAndCameraBoxes(frames);
    annotatePerFrameAngles(frames);

    const nextEval = evaluateBoardBiomechanics(frames, {
      level: record.level,
      stance: record.stance,
      angle: record.angleSource === 'manual' ? record.angle : 'auto',
      trimRange: autoSelectBestTrimRange(frames)
    });

    onProgress(100, '人物重锁完成！');
    return {
      ...record,
      frames,
      ...nextEval,
      phaseOverrides: null
    };
  } finally {
    if (vid) vid.close();
  }
}

export function reanalyzeSkiRecord(record, overrides = {}) {
  if (!record?.frames?.length) return record;
  const nextOpts = {
    level: overrides.level ?? record.level ?? 'intermediate',
    stance: overrides.stance ?? record.stance ?? 'regular',
    angle: overrides.angle ?? (record.angleSource === 'manual' ? record.angle : 'auto'),
    trimRange: overrides.trimRange !== undefined ? overrides.trimRange : record.trimRange ?? null,
    phaseOverrides: overrides.phaseOverrides !== undefined ? overrides.phaseOverrides : record.phaseOverrides ?? null
  };
  const evalRes = evaluateBoardBiomechanics(record.frames, nextOpts);
  return {
    ...record,
    ...evalRes,
    phaseOverrides: nextOpts.phaseOverrides
  };
}

/**
 * Compute exact subpixel viewport crop rectangle for Unified Virtual Gimbal rendering.
 *  - 'follow': centers rider smoothly so rider occupies ~62% of stage height!
 *  - 'wide'  : full source frame letterbox-free fit
 */
export function computeViewportCrop(sourceW, sourceH, stageW, stageH, camBox, zoomMode = 'follow') {
  const srcW = Math.max(1, sourceW);
  const srcH = Math.max(1, sourceH);
  const stageAspect = stageW / Math.max(1, stageH);
  const srcAspect = srcW / srcH;

  if (zoomMode !== 'follow' || !camBox) {
    // Fit entire source frame inside stage canvas cleanly
    let drawW = stageW;
    let drawH = stageH;
    let drawX = 0;
    let drawY = 0;
    if (srcAspect > stageAspect) {
      drawH = stageW / srcAspect;
      drawY = (stageH - drawH) * 0.5;
    } else {
      drawW = stageH * srcAspect;
      drawX = (stageW - drawW) * 0.5;
    }
    return {
      sx: 0,
      sy: 0,
      sw: srcW,
      sh: srcH,
      dx: drawX,
      dy: drawY,
      dw: drawW,
      dh: drawH,
      zoomFactor: 1
    };
  }

  // Smart Follow-Zoom: crop source to aspect-matched viewport around rider
  let sh = clamp(camBox.zoomH * srcH, srcH * 0.24, srcH);
  let sw = sh * stageAspect;
  if (sw > srcW) {
    sw = srcW;
    sh = Math.min(srcH, sw / stageAspect);
  }
  const cxPx = camBox.cx * srcW;
  const cyPx = camBox.cy * srcH;
  const sx = clamp(cxPx - sw * 0.5, 0, Math.max(0, srcW - sw));
  const sy = clamp(cyPx - sh * 0.5, 0, Math.max(0, srcH - sh));

  return {
    sx,
    sy,
    sw,
    sh,
    dx: 0,
    dy: 0,
    dw: stageW,
    dh: stageH,
    zoomFactor: Number((srcH / Math.max(1, sh)).toFixed(2))
  };
}

/**
 * Convert a normalized click (0..1) on the rendered stage canvas back to full-frame video coordinates (0..1).
 */
export function stageNormToVideoNorm(stageNx, stageNy, cropView, sourceW, sourceH, stageW, stageH) {
  if (!cropView) return { x: stageNx, y: stageNy };
  const pxX = stageNx * stageW;
  const pxY = stageNy * stageH;
  const relX = clamp((pxX - cropView.dx) / Math.max(1, cropView.dw), 0, 1);
  const relY = clamp((pxY - cropView.dy) / Math.max(1, cropView.dh), 0, 1);
  return {
    x: clamp((cropView.sx + relX * cropView.sw) / Math.max(1, sourceW), 0.01, 0.99),
    y: clamp((cropView.sy + relY * cropView.sh) / Math.max(1, sourceH), 0.01, 0.99)
  };
}

/**
 * Unified Single-Canvas Virtual Gimbal + Proportional Snowboard Telemetry Renderer!
 * Draws BOTH the cropped/zoomed video frame AND the skeleton/leader-line overlays in
 * ONE frame buffer so video and skeleton NEVER drift by even 0.5px!
 *
 * Returns `{ hitTargets, cropView, zoomFactor }`.
 */
export function renderSkiStage(
  canvas,
  {
    width,
    height,
    sourceEl = null,
    sourceW = 854,
    sourceH = 480,
    frame,
    nextFrame = null,
    interpAlpha = 0,
    record,
    overlayMode = 'coach', // 'coach' | 'skeleton' | 'clean'
    zoomMode = 'follow',   // 'follow' | 'wide'
    activeCheckpointNum = null,
    tapLockMode = false,
    tapPulsePt = null
  }
) {
  if (!canvas) return { hitTargets: [], cropView: null, zoomFactor: 1 };
  const W = Math.max(160, Math.round(width || canvas.width || 560));
  const H = Math.max(160, Math.round(height || canvas.height || 440));
  if (canvas.width !== W) canvas.width = W;
  if (canvas.height !== H) canvas.height = H;

  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#06101E';
  ctx.fillRect(0, 0, W, H);

  // Smoothly interpolate virtual gimbal camBox between adjacent frames during live playback
  let activeCamBox = frame?.camBox || null;
  if (activeCamBox && nextFrame?.camBox && interpAlpha > 0 && interpAlpha < 1) {
    activeCamBox = {
      cx: activeCamBox.cx + (nextFrame.camBox.cx - activeCamBox.cx) * interpAlpha,
      cy: activeCamBox.cy + (nextFrame.camBox.cy - activeCamBox.cy) * interpAlpha,
      zoomH: activeCamBox.zoomH + (nextFrame.camBox.zoomH - activeCamBox.zoomH) * interpAlpha
    };
  }

  const effectiveZoom = tapLockMode ? 'wide' : zoomMode;
  const cropView = computeViewportCrop(sourceW, sourceH, W, H, activeCamBox, effectiveZoom);

  // 1) Paint cropped/zoomed video or still image onto unified stage canvas
  if (sourceEl) {
    try {
      ctx.drawImage(
        sourceEl,
        cropView.sx,
        cropView.sy,
        cropView.sw,
        cropView.sh,
        cropView.dx,
        cropView.dy,
        cropView.dw,
        cropView.dh
      );
    } catch {}
  }

  const toStage = (pt) => {
    const srcX = (pt?.x ?? 0.5) * sourceW;
    const srcY = (pt?.y ?? 0.5) * sourceH;
    return {
      x: cropView.dx + ((srcX - cropView.sx) / Math.max(1, cropView.sw)) * cropView.dw,
      y: cropView.dy + ((srcY - cropView.sy) / Math.max(1, cropView.sh)) * cropView.dh
    };
  };

  const uiScale = Math.min(W, H) / 460;

  // Tap-to-Lock targeting UI overlay
  if (tapLockMode) {
    ctx.save();
    ctx.fillStyle = 'rgba(7, 17, 32, 0.24)';
    ctx.fillRect(0, 0, W, H);
    drawOverlayPill(ctx, 12 * uiScale, 12 * uiScale, '🎯 请直接点击画面中的滑手，系统将裁剪高清区域重锁骨骼', '#FF5A1F', uiScale);
    if (tapPulsePt) {
      const tp = toStage(tapPulsePt);
      ctx.beginPath();
      ctx.arc(tp.x, tp.y, 22 * uiScale, 0, Math.PI * 2);
      ctx.strokeStyle = '#FF5A1F';
      ctx.lineWidth = 3 * uiScale;
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(tp.x, tp.y, 5 * uiScale, 0, Math.PI * 2);
      ctx.fillStyle = '#38BDF8';
      ctx.fill();
    }
    ctx.restore();
    return { hitTargets: [], cropView, zoomFactor: cropView.zoomFactor };
  }

  if (overlayMode === 'clean' || !record) {
    if (effectiveZoom === 'follow' && cropView.zoomFactor > 1.15) {
      drawZoomBadge(ctx, W, H, `${cropView.zoomFactor.toFixed(1)}× 追焦`, uiScale);
    }
    return { hitTargets: [], cropView, zoomFactor: cropView.zoomFactor };
  }

  // Honest undetected frame indicator (NEVER draw fake skeleton on trees!)
  if (!frame?.detected || !frame?.lm) {
    drawOverlayPill(
      ctx,
      12 * uiScale,
      12 * uiScale,
      '此帧未锁到滑手（已跳过假骨架）· 点上方「点人纠偏」可手动锁人',
      '#F59E0B',
      uiScale
    );
    return { hitTargets: [], cropView, zoomFactor: cropView.zoomFactor };
  }

  const lm = frame.lm;
  const geom = record.geometry || {};
  const frameAngle = frame.frameAngle && frame.frameAngle !== 'unknown' ? frame.frameAngle : geom.angle || record.angle || 'side';
  const evalAngle = geom.angle || record.angle || 'side';
  const isSide = evalAngle === 'side';
  const checkpoints = record.coaching?.checkpoints || record.checkpoints || [];
  const k = computeFrameKinematics(lm, geom.facingDir || 1);

  // Proportional sizing directly linked to the rendered rider's actual pixel height!
  const pHead = toStage(k.head);
  const pAnk = toStage(k.ankleMid);
  const pHip = toStage(k.hipMid);
  const pSh = toStage(k.shMid);
  const pKnee = toStage(k.kneeMid);
  const pCom = toStage(k.com);
  const riderPxH = clamp(Math.abs(pAnk.y - pHead.y), 48, H * 0.85);
  const boneW = clamp(riderPxH / 95, 1.5, 3.6);
  const jointR = clamp(riderPxH / 62, 2.3, 5.2);

  // Compute rendered rider bounding box in stage pixels (so pins & angle tags NEVER cover the body!)
  const bodyPts = KEY_BOARD_JOINTS.map((j) => lm[j.idx]).filter(Boolean).map(toStage);
  const minBX = Math.min(...bodyPts.map((p) => p.x));
  const maxBX = Math.max(...bodyPts.map((p) => p.x));
  const minBY = Math.min(...bodyPts.map((p) => p.y));
  const maxBY = Math.max(...bodyPts.map((p) => p.y));
  const riderCx = (minBX + maxBX) * 0.5;

  ctx.save();
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';

  // ---- MODE 2: PROPORTIONAL 33-JOINT SKELETON + OUTSIDE ANGLE CHIPS ----
  if (overlayMode === 'skeleton') {
    for (const [aIdx, bIdx] of BOARD_SKELETON_EDGES) {
      const a = lm[aIdx];
      const b = lm[bIdx];
      if (!a || !b) continue;
      const minV = Math.min(a.v ?? 0, b.v ?? 0);
      const pa = toStage(a);
      const pb = toStage(b);

      ctx.beginPath();
      ctx.moveTo(pa.x, pa.y);
      ctx.lineTo(pb.x, pb.y);
      ctx.strokeStyle = 'rgba(7, 17, 32, 0.72)';
      ctx.lineWidth = boneW + 2.2;
      ctx.setLineDash([]);
      ctx.stroke();

      ctx.beginPath();
      ctx.moveTo(pa.x, pa.y);
      ctx.lineTo(pb.x, pb.y);
      if (minV >= 0.72) {
        ctx.strokeStyle = '#10B981';
        ctx.setLineDash([]);
      } else if (minV >= 0.45) {
        ctx.strokeStyle = '#F59E0B';
        ctx.setLineDash([5, 4]);
      } else {
        ctx.strokeStyle = '#EF4444';
        ctx.setLineDash([3, 4]);
      }
      ctx.lineWidth = boneW;
      ctx.stroke();
    }

    ctx.setLineDash([]);
    for (const j of KEY_BOARD_JOINTS) {
      const pt = lm[j.idx];
      if (!pt) continue;
      const p = toStage(pt);
      const v = pt.v ?? 0;
      const color = v >= 0.72 ? '#10B981' : v >= 0.45 ? '#F59E0B' : '#EF4444';

      ctx.beginPath();
      ctx.arc(p.x, p.y, jointR + 1.8, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(7, 17, 32, 0.8)';
      ctx.fill();

      ctx.beginPath();
      ctx.arc(p.x, p.y, jointR, 0, Math.PI * 2);
      if (v < 0.45) {
        ctx.setLineDash([2.5, 2.5]);
        ctx.strokeStyle = color;
        ctx.lineWidth = 1.8;
        ctx.stroke();
        ctx.setLineDash([]);
      } else {
        ctx.fillStyle = color;
        ctx.fill();
        ctx.strokeStyle = '#FFFFFF';
        ctx.lineWidth = 1.2;
        ctx.stroke();
      }
    }

    // Place crisp degree callout chips neatly OUTSIDE the rider silhouette with subtle leader lines!
    const chipScale = clamp(uiScale, 0.8, 1.15);
    const leftEdgeX = Math.max(10, minBX - 92 * chipScale);
    const rightEdgeX = Math.min(W - 88 * chipScale, maxBX + 18 * chipScale);

    const tags = isSide
      ? [
          { side: 'right', pt: pSh, text: `脊柱 ${Math.round(k.torsoForwardDeg)}°`, color: '#10B981' },
          { side: 'left', pt: pHip, text: `折髋 ${Math.round(k.primaryHipDeg)}°`, color: '#FF5A1F' },
          { side: 'right', pt: pKnee, text: `主膝 ${Math.round(k.primaryKneeDeg)}°`, color: '#38BDF8' }
        ]
      : [
          { side: 'right', pt: pSh, text: `肩倾 ${Math.round(k.shoulderTiltDeg)}°`, color: '#F59E0B' },
          { side: 'left', pt: pHip, text: `反弓 ${k.hipAngulationDeg >= 0 ? '+' : ''}${Math.round(k.hipAngulationDeg)}°`, color: '#FF5A1F' },
          { side: 'right', pt: pKnee, text: `主膝 ${Math.round(k.primaryKneeDeg)}°`, color: '#38BDF8' }
        ];

    tags.forEach((tg) => {
      const tx = tg.side === 'left' ? leftEdgeX : rightEdgeX;
      const ty = clamp(tg.pt.y - 10 * chipScale, 46 * chipScale, H - 30 * chipScale);
      drawLeaderChip(ctx, tg.pt.x, tg.pt.y, tx, ty, tg.text, tg.color, chipScale);
    });

    const confPct = Math.round((frame.confidence || 0) * 100);
    const srcTag = frame.source === 'interpolated' ? '插值补帧' : `当前视角：${getAngleShort(frameAngle)}`;
    drawOverlayPill(ctx, 12 * uiScale, 12 * uiScale, `33关节骨骼 · 置信 ${confPct}% · ${srcTag}`, confPct >= 70 ? '#10B981' : '#F59E0B', uiScale);
    if (effectiveZoom === 'follow' && cropView.zoomFactor > 1.15) {
      drawZoomBadge(ctx, W, H, `${cropView.zoomFactor.toFixed(1)}× 追焦`, uiScale);
    }
    ctx.restore();
    return { hitTargets: [], cropView, zoomFactor: cropView.zoomFactor };
  }

  // ---- MODE 1: PROPORTIONAL COACH BIOMECHANICAL OVERLAY + NON-CLUTTERING SIDE PINS ①~⑥ ----
  const cpMap = new Map(checkpoints.map((c) => [c.num, c]));

  // 1) Sleek translucent body skeleton proportional to rider height
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.52)';
  ctx.lineWidth = Math.max(1.4, boneW * 0.85);
  for (const [aIdx, bIdx] of BOARD_SKELETON_EDGES) {
    const a = lm[aIdx];
    const b = lm[bIdx];
    if (!a || !b) continue;
    const pa = toStage(a);
    const pb = toStage(b);
    ctx.beginPath();
    ctx.moveTo(pa.x, pa.y);
    ctx.lineTo(pb.x, pb.y);
    ctx.stroke();
  }

  // 2) COM Trajectory Ribbon (especially informative in Wide view or follow view)
  const path = geom.comPath || [];
  if (path.length >= 3) {
    ctx.beginPath();
    path.forEach((pt, idx) => {
      const p = toStage(pt);
      if (idx === 0) ctx.moveTo(p.x, p.y);
      else ctx.lineTo(p.x, p.y);
    });
    ctx.strokeStyle = activeCheckpointNum === 1 ? '#38BDF8' : 'rgba(56, 189, 248, 0.65)';
    ctx.lineWidth = activeCheckpointNum === 1 ? boneW + 1.4 : Math.max(1.5, boneW * 0.85);
    ctx.setLineDash([5, 4]);
    ctx.stroke();
    ctx.setLineDash([]);
  }

  // 3) View-specific biomechanical axis lines (proportional to boneW!)
  const cp1 = cpMap.get(1);
  const cp2 = cpMap.get(2);
  const cp3 = cpMap.get(3);
  const cp4 = cpMap.get(4);

  if (isSide) {
    // ① Vertical COM Plumb Line down to board plane
    const c1 = activeCheckpointNum === 1 ? '#38BDF8' : cp1?.statusColor || '#10B981';
    ctx.beginPath();
    ctx.moveTo(pCom.x, pCom.y);
    ctx.lineTo(pCom.x, Math.min(H - 10, pAnk.y + 10));
    ctx.strokeStyle = c1;
    ctx.lineWidth = activeCheckpointNum === 1 ? boneW + 1.5 : boneW;
    ctx.setLineDash([5, 4]);
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.beginPath();
    ctx.arc(pCom.x, pCom.y, jointR + 1, 0, Math.PI * 2);
    ctx.fillStyle = c1;
    ctx.fill();
    ctx.strokeStyle = '#FFFFFF';
    ctx.lineWidth = 1.4;
    ctx.stroke();

    // ③ & ④ Spine-Hip-Knee kinematic chain
    ctx.beginPath();
    ctx.moveTo(pSh.x, pSh.y);
    ctx.lineTo(pHip.x, pHip.y);
    ctx.strokeStyle = activeCheckpointNum === 4 ? '#38BDF8' : cp4?.statusColor || '#10B981';
    ctx.lineWidth = activeCheckpointNum === 4 ? boneW + 1.8 : boneW + 0.6;
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(pHip.x, pHip.y);
    ctx.lineTo(pKnee.x, pKnee.y);
    ctx.lineTo(pAnk.x, pAnk.y);
    ctx.strokeStyle = activeCheckpointNum === 2 || activeCheckpointNum === 3 ? '#38BDF8' : cp3?.statusColor || '#FF5A1F';
    ctx.lineWidth = activeCheckpointNum === 2 || activeCheckpointNum === 3 ? boneW + 1.8 : boneW + 0.6;
    ctx.stroke();
  } else {
    // Front/Back: C-Shape Hip Angulation Axis (AnkleMid -> HipMid -> ShoulderMid)
    const c3 = activeCheckpointNum === 3 ? '#38BDF8' : cp3?.statusColor || '#FF5A1F';
    ctx.beginPath();
    ctx.moveTo(pAnk.x, pAnk.y);
    ctx.lineTo(pHip.x, pHip.y);
    ctx.lineTo(pSh.x, pSh.y);
    ctx.strokeStyle = c3;
    ctx.lineWidth = activeCheckpointNum === 3 ? boneW + 1.8 : boneW + 0.6;
    ctx.stroke();

    // Shoulder level line (Anti-Counter-Rotation check)
    const ls = lm[POSE_IDX.LEFT_SHOULDER];
    const rs = lm[POSE_IDX.RIGHT_SHOULDER];
    if (ls && rs) {
      const pls = toStage(ls);
      const prs = toStage(rs);
      const span = Math.max(22, Math.abs(pls.x - prs.x) * 0.78);
      ctx.beginPath();
      ctx.moveTo(pSh.x - span, pSh.y);
      ctx.lineTo(pSh.x + span, pSh.y);
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.5)';
      ctx.lineWidth = 1.4;
      ctx.setLineDash([4, 4]);
      ctx.stroke();
      ctx.setLineDash([]);

      ctx.beginPath();
      ctx.moveTo(pls.x, pls.y);
      ctx.lineTo(prs.x, prs.y);
      ctx.strokeStyle = activeCheckpointNum === 4 ? '#38BDF8' : cp4?.statusColor || '#10B981';
      ctx.lineWidth = activeCheckpointNum === 4 ? boneW + 1.8 : boneW + 0.6;
      ctx.stroke();
    }
  }

  // 4) Non-Cluttering Flank Leader-Line Pins ①~⑥ (placed cleanly OUTSIDE the rider's body!)
  const pinR = clamp(11.5 * uiScale, 10, 14.5);
  const sideGap = clamp(Math.max(36 * uiScale, (maxBX - minBX) * 0.36), 30, 74);
  const leftColX = clamp(minBX - sideGap, pinR + 10, Math.max(pinR + 10, riderCx - pinR * 2.4));
  const rightColX = clamp(maxBX + sideGap, Math.min(W - pinR - 10, riderCx + pinR * 2.4), W - pinR - 10);

  const jointTargets = {
    1: { pt: pCom, side: 'left' },
    2: { pt: pKnee, side: 'right' },
    3: { pt: pHip, side: 'right' },
    4: { pt: pSh, side: 'right' },
    5: { pt: pAnk, side: 'left' },
    6: { pt: toStage(k.wristMid), side: 'left' }
  };

  // De-overlap vertically inside left column (1, 6, 5) and right column (4, 3, 2)
  const columns = { left: [], right: [] };
  checkpoints.forEach((cp) => {
    const jt = jointTargets[cp.num] || { pt: pCom, side: 'right' };
    columns[jt.side].push({ cp, jt, y: clamp(jt.pt.y, pinR + 46 * uiScale, H - pinR - 16) });
  });

  const hitTargets = [];
  for (const side of ['left', 'right']) {
    const arr = columns[side].sort((a, b) => a.y - b.y);
    const minSep = pinR * 2.35;
    for (let i = 1; i < arr.length; i++) {
      if (arr[i].y - arr[i - 1].y < minSep) {
        arr[i].y = Math.min(H - pinR - 14, arr[i - 1].y + minSep);
      }
    }
    for (let i = arr.length - 2; i >= 0; i--) {
      if (arr[i + 1].y - arr[i].y < minSep) {
        arr[i].y = Math.max(pinR + 46 * uiScale, arr[i + 1].y - minSep);
      }
    }

    const colX = side === 'left' ? leftColX : rightColX;
    for (const item of arr) {
      const { cp, jt, y } = item;
      const x = colX;
      const isActive = activeCheckpointNum === cp.num;
      const fill = cp.statusColor || '#10B981';

      // Crisp thin leader line from flank badge to exact joint
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(jt.pt.x, jt.pt.y);
      ctx.strokeStyle = isActive ? '#38BDF8' : 'rgba(255, 255, 255, 0.58)';
      ctx.lineWidth = isActive ? 2.0 : 1.25;
      ctx.setLineDash(isActive ? [] : [3, 3]);
      ctx.stroke();
      ctx.setLineDash([]);

      // Tiny anchor dot on the joint
      ctx.beginPath();
      ctx.arc(jt.pt.x, jt.pt.y, Math.max(2.6, jointR * 0.72), 0, Math.PI * 2);
      ctx.fillStyle = isActive ? '#38BDF8' : fill;
      ctx.fill();

      if (isActive) {
        ctx.beginPath();
        ctx.arc(x, y, pinR + 5, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(56, 189, 248, 0.28)';
        ctx.fill();
        ctx.strokeStyle = '#38BDF8';
        ctx.lineWidth = 2.0;
        ctx.stroke();
      }

      ctx.beginPath();
      ctx.arc(x, y, pinR, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(11, 25, 44, 0.90)';
      ctx.fill();
      ctx.lineWidth = 2.2;
      ctx.strokeStyle = isActive ? '#38BDF8' : fill;
      ctx.stroke();

      ctx.fillStyle = '#FFFFFF';
      ctx.font = `800 ${Math.round(pinR * 0.95)}px "Inter", "PingFang SC", sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(String(cp.num), x, y + 0.5);

      const sx = x + pinR * 0.72;
      const sy = y - pinR * 0.72;
      ctx.beginPath();
      ctx.arc(sx, sy, 4.6, 0, Math.PI * 2);
      ctx.fillStyle = fill;
      ctx.fill();
      ctx.strokeStyle = '#0B192C';
      ctx.lineWidth = 1.2;
      ctx.stroke();

      hitTargets.push({
        num: cp.num,
        x: x / W,
        y: y / H,
        r: (pinR * 1.75) / Math.min(W, H)
      });
    }
  }

  // Top Diagnostic Pill
  if (activeCheckpointNum) {
    const activeCp = cpMap.get(activeCheckpointNum);
    if (activeCp) {
      drawOverlayPill(
        ctx,
        12 * uiScale,
        12 * uiScale,
        `${activeCp.circle} ${activeCp.label} · ${activeCp.measuredText || `${activeCp.score}分`} (${activeCp.statusLabel})`,
        activeCp.statusColor,
        uiScale
      );
    }
  } else {
    const worst = [...checkpoints].sort((a, b) => a.score - b.score)[0];
    if (worst) {
      const tag =
        worst.score >= 82
          ? `✓ 6项单板指标全部达标 · 综合 ${record.metrics?.total || 0} 分`
          : `${worst.circle} 优先改：${worst.label} (${worst.measuredText || `${worst.score}分`})`;
      drawOverlayPill(ctx, 12 * uiScale, 12 * uiScale, tag, worst.statusColor, uiScale);
    }
  }

  // Bottom-right subtle zoom & live frame-angle pill
  const zoomText = effectiveZoom === 'follow' && cropView.zoomFactor > 1.1
    ? `${cropView.zoomFactor.toFixed(1)}× 追焦 · ${getAngleShort(frameAngle)}`
    : `全景 · ${getAngleShort(frameAngle)}`;
  drawZoomBadge(ctx, W, H, zoomText, uiScale, getAngleColor(frameAngle));

  ctx.restore();
  return { hitTargets, cropView, zoomFactor: cropView.zoomFactor };
}

// Keep legacy alias for shareModal convenience
export function renderSkiOverlay(canvas, opts) {
  return renderSkiStage(canvas, {
    width: opts.width,
    height: opts.height,
    sourceEl: opts.drawImageSource,
    sourceW: opts.drawImageSource?.naturalWidth || opts.drawImageSource?.width || opts.width,
    sourceH: opts.drawImageSource?.naturalHeight || opts.drawImageSource?.height || opts.height,
    frame: opts.frame,
    record: opts.record,
    overlayMode: opts.overlayMode,
    zoomMode: opts.zoomMode || 'follow',
    activeCheckpointNum: opts.activeCheckpointNum || null
  }).hitTargets;
}

function drawLeaderChip(ctx, jx, jy, cx, cy, text, accent, scale = 1) {
  ctx.save();
  ctx.font = `700 ${Math.round(11.5 * scale)}px "PingFang SC", "HarmonyOS Sans SC", sans-serif`;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  const tw = ctx.measureText(text).width;
  const h = 21 * scale;
  const w = tw + 14 * scale;
  const bx = clamp(cx, 8, ctx.canvas.width - w - 8);
  const by = clamp(cy, 44 * scale, ctx.canvas.height - h - 8);

  const attachX = jx < bx ? bx : bx + w;
  const attachY = by + h * 0.5;
  ctx.beginPath();
  ctx.moveTo(jx, jy);
  ctx.lineTo(attachX, attachY);
  ctx.strokeStyle = accent;
  ctx.lineWidth = 1.25;
  ctx.setLineDash([3, 3]);
  ctx.stroke();
  ctx.setLineDash([]);

  ctx.fillStyle = 'rgba(11, 25, 44, 0.88)';
  roundRect(ctx, bx, by, w, h, 7 * scale);
  ctx.fill();
  ctx.strokeStyle = accent;
  ctx.lineWidth = 1.3;
  ctx.stroke();

  ctx.fillStyle = '#F8FAFC';
  ctx.fillText(text, bx + 7 * scale, by + h * 0.52);
  ctx.restore();
}

function drawZoomBadge(ctx, W, H, text, scale = 1, dotColor = '#38BDF8') {
  ctx.save();
  ctx.font = `700 ${Math.round(11.5 * scale)}px "PingFang SC", "HarmonyOS Sans SC", sans-serif`;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  const tw = ctx.measureText(text).width;
  const h = 23 * scale;
  const w = tw + 26 * scale;
  const x = W - w - 10 * scale;
  const y = H - h - 10 * scale;

  ctx.fillStyle = 'rgba(11, 25, 44, 0.82)';
  roundRect(ctx, x, y, w, h, h * 0.5);
  ctx.fill();
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)';
  ctx.lineWidth = 1;
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(x + 10 * scale, y + h * 0.5, 3.5 * scale, 0, Math.PI * 2);
  ctx.fillStyle = dotColor;
  ctx.fill();

  ctx.fillStyle = '#F8FAFC';
  ctx.fillText(text, x + 18 * scale, y + h * 0.52);
  ctx.restore();
}

function drawOverlayPill(ctx, x, y, text, accentColor, scale = 1) {
  ctx.save();
  ctx.font = `700 ${Math.round(12.2 * scale)}px "PingFang SC", "HarmonyOS Sans SC", "Microsoft YaHei", sans-serif`;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  const tw = ctx.measureText(text).width;
  const padX = 11 * scale;
  const dotR = 4.0 * scale;
  const h = 26 * scale;
  const w = Math.min(ctx.canvas.width - x * 2, tw + padX * 2 + dotR * 2 + 16 * scale);

  ctx.fillStyle = 'rgba(11, 25, 44, 0.88)';
  roundRect(ctx, x, y, w, h, h * 0.5);
  ctx.fill();
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.16)';
  ctx.lineWidth = 1;
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(x + padX + dotR, y + h * 0.5, dotR, 0, Math.PI * 2);
  ctx.fillStyle = accentColor || '#10B981';
  ctx.fill();

  ctx.fillStyle = '#F8FAFC';
  let displayTxt = text;
  const maxTxtW = w - (padX * 2 + dotR * 2 + 10 * scale);
  while (ctx.measureText(displayTxt).width > maxTxtW && displayTxt.length > 6) {
    displayTxt = `${displayTxt.slice(0, -2)}…`;
  }
  ctx.fillText(displayTxt, x + padX + dotR * 2 + 7 * scale, y + h * 0.52);
  ctx.restore();
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}
