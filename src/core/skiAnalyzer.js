import { CHECKPOINT_META, TURN_PHASES, getLevelById } from './skiConstants.js';
import { generateSkiCoaching, getCheckpointStatus } from './skiCoach.js';
import {
  KEY_SKI_JOINTS,
  POSE_IDX,
  SKI_SKELETON_EDGES,
  detectPoseOnCanvas,
  ensurePoseLandmarker
} from './poseEngine.js';

const SAMPLE_FRAME_COUNT = 24;
const KEYFRAME_W = 400;
const THUMB_W = 220;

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

function dist2D(a, b) {
  return Math.hypot((a?.x ?? 0) - (b?.x ?? 0), (a?.y ?? 0) - (b?.y ?? 0));
}

function angleDegAtB(a, b, c, fallback = 148) {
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
 * Compute per-frame ski skeletal kinematics cleanly from 33-point landmarks.
 * All angles are physically grounded in 2D image coordinates.
 */
export function computeFrameKinematics(lm, facingDir = 1) {
  if (!lm) {
    return {
      shMid: { x: 0.5, y: 0.35, v: 0 },
      hipMid: { x: 0.5, y: 0.55, v: 0 },
      kneeMid: { x: 0.5, y: 0.70, v: 0 },
      ankleMid: { x: 0.5, y: 0.84, v: 0 },
      com: { x: 0.5, y: 0.52, v: 0 },
      bodyH: 0.5,
      lKneeDeg: 142,
      rKneeDeg: 142,
      lHipDeg: 132,
      rHipDeg: 132,
      legAxisDeg: 0,
      torsoLeanDeg: 0,
      hipAngulationDeg: 10,
      shoulderTiltDeg: 5,
      lShinDeg: 0,
      rShinDeg: 0,
      shinParallelDiffDeg: 4,
      kneeAnkleRatio: 0.92,
      ankleWidthPct: 14,
      shinLeanSideDeg: 18,
      torsoForwardSideDeg: 22,
      comForeAftPct: 4,
      handsForwardPct: 10,
      sideFootSplitPct: 8,
      outsideKneeDeg: 142,
      insideKneeDeg: 136,
      outsideSide: 'right',
      verticalCompressRatio: 0.62
    };
  }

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

  const bodyH = Math.max(0.14, ankleMid.y - head.y);

  // Anatomical Center of Mass approximation (weighted hip + upper torso + thighs)
  const com = {
    x: hipMid.x * 0.42 + shMid.x * 0.38 + kneeMid.x * 0.20,
    y: hipMid.y * 0.42 + shMid.y * 0.38 + kneeMid.y * 0.20,
    v: Math.min(hipMid.v ?? 0.5, shMid.v ?? 0.5)
  };

  // Joint flexion angles (degrees; 180 = fully straight)
  const lKneeDeg = angleDegAtB(lh, lk, la, 142);
  const rKneeDeg = angleDegAtB(rh, rk, ra, 142);
  const lHipDeg = angleDegAtB(ls, lh, lk, 134);
  const rHipDeg = angleDegAtB(rs, rh, rk, 134);

  // Per-leg landmark visibility to prevent occluded far-leg glitches in Side view
  const lLegVis = ((lh?.v ?? 0.4) + (lk?.v ?? 0.4) + (la?.v ?? 0.4)) / 3;
  const rLegVis = ((rh?.v ?? 0.4) + (rk?.v ?? 0.4) + (ra?.v ?? 0.4)) / 3;
  const lKneePlausible = lKneeDeg >= 72 && lKneeDeg <= 178;
  const rKneePlausible = rKneeDeg >= 72 && rKneeDeg <= 178;
  let primarySideKneeDeg = (lKneeDeg + rKneeDeg) * 0.5;
  if (lKneePlausible && !rKneePlausible) primarySideKneeDeg = lKneeDeg;
  else if (rKneePlausible && !lKneePlausible) primarySideKneeDeg = rKneeDeg;
  else if (Math.abs(lLegVis - rLegVis) > 0.1) primarySideKneeDeg = lLegVis >= rLegVis ? lKneeDeg : rKneeDeg;
  else primarySideKneeDeg = (lKneeDeg * lLegVis + rKneeDeg * rLegVis) / Math.max(0.05, lLegVis + rLegVis);

  const lHipPlausible = lHipDeg >= 78 && lHipDeg <= 178;
  const rHipPlausible = rHipDeg >= 78 && rHipDeg <= 178;
  let primarySideHipDeg = (lHipDeg + rHipDeg) * 0.5;
  if (lHipPlausible && !rHipPlausible) primarySideHipDeg = lHipDeg;
  else if (rHipPlausible && !lHipPlausible) primarySideHipDeg = rHipDeg;
  else if (Math.abs(lLegVis - rLegVis) > 0.1) primarySideHipDeg = lLegVis >= rLegVis ? lHipDeg : rHipDeg;
  else primarySideHipDeg = (lHipDeg * lLegVis + rHipDeg * rLegVis) / Math.max(0.05, lLegVis + rLegVis);

  // Leg axis & Torso axis angles from vertical upward (signed: negative = leaning screen-left, positive = screen-right)
  const legAxisDeg = (Math.atan2(hipMid.x - ankleMid.x, Math.max(0.02, ankleMid.y - hipMid.y)) * 180) / Math.PI;
  const torsoLeanDeg = (Math.atan2(shMid.x - hipMid.x, Math.max(0.02, hipMid.y - shMid.y)) * 180) / Math.PI;

  // Front/Back Hip Angulation (顶胯反弓 / C-shape):
  // Positive when hips push FURTHER into the turn than shoulders (counter-angled upright upper body).
  // Negative when upper body banks FURTHER into the turn than hips (Banking / 内倒).
  let hipAngulationDeg = 0;
  if (Math.abs(legAxisDeg) >= 3.5) {
    const leanSign = Math.sign(legAxisDeg);
    hipAngulationDeg = leanSign * (legAxisDeg - torsoLeanDeg);
  } else {
    hipAngulationDeg = Math.abs(legAxisDeg - torsoLeanDeg) * 0.5;
  }

  // Shoulder tilt from horizontal (0 = perfectly level)
  const shDx = Math.abs((ls?.x ?? 0.55) - (rs?.x ?? 0.45));
  const shDy = Math.abs((ls?.y ?? 0.35) - (rs?.y ?? 0.35));
  const shoulderTiltDeg = shDx > 0.015 ? (Math.atan2(shDy, shDx) * 180) / Math.PI : 0;

  // Individual shin angles from vertical (for parallel-legs check in Front/Back)
  const lShinDeg =
    lk && la ? (Math.atan2(lk.x - la.x, Math.max(0.015, la.y - lk.y)) * 180) / Math.PI : legAxisDeg;
  const rShinDeg =
    rk && ra ? (Math.atan2(rk.x - ra.x, Math.max(0.015, ra.y - rk.y)) * 180) / Math.PI : legAxisDeg;
  const shinParallelDiffDeg = Math.abs(lShinDeg - rShinDeg);

  // Knee-to-Ankle width ratio (Anti A-Frame: < 0.78 indicates knees collapsing inward!)
  const kneeW = Math.abs((lk?.x ?? 0.54) - (rk?.x ?? 0.46));
  const ankleW = Math.abs((la?.x ?? 0.55) - (ra?.x ?? 0.45));
  const ankleWidthPct = (ankleW / bodyH) * 100;
  const kneeAnkleRatio = ankleW > bodyH * 0.045 ? clamp(kneeW / ankleW, 0.35, 1.45) : 0.94;

  // Screen-space Outside vs Inside leg assignment (invariant for both Front & Back views!)
  const leftAnkX = la?.x ?? 0.45;
  const rightAnkX = ra?.x ?? 0.55;
  const screenLeftKnee = leftAnkX <= rightAnkX ? lKneeDeg : rKneeDeg;
  const screenRightKnee = leftAnkX <= rightAnkX ? rKneeDeg : lKneeDeg;
  // If legAxisDeg < 0 (hips left of ankles -> turning screen-left), outside leg is screen-RIGHT!
  const outsideKneeDeg = legAxisDeg < 0 ? screenRightKnee : screenLeftKnee;
  const insideKneeDeg = legAxisDeg < 0 ? screenLeftKnee : screenRightKnee;
  const outsideSide = legAxisDeg < 0 ? 'screen_right' : 'screen_left';

  // Side-view specific kinematics (projected along facingDir: +1 right, -1 left)
  const shinLeanSideDeg =
    (Math.atan2((kneeMid.x - ankleMid.x) * facingDir, Math.max(0.02, ankleMid.y - kneeMid.y)) * 180) / Math.PI;
  const torsoForwardSideDeg =
    (Math.atan2((shMid.x - hipMid.x) * facingDir, Math.max(0.02, hipMid.y - shMid.y)) * 180) / Math.PI;
  const comForeAftPct = (((com.x - ankleMid.x) * facingDir) / bodyH) * 100;
  const handsForwardPct = (((wristMid.x - hipMid.x) * facingDir) / bodyH) * 100;
  const sideFootSplitPct = (Math.abs((la?.x ?? 0.5) - (ra?.x ?? 0.5)) / bodyH) * 100;

  // Lower-body compression ratio (hip-to-ankle vertical height normalized by bodyH; smaller = deeper crouch)
  const verticalCompressRatio = clamp((ankleMid.y - hipMid.y) / bodyH, 0.25, 0.85);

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
    lHipDeg,
    rHipDeg,
    primarySideKneeDeg,
    primarySideHipDeg,
    legAxisDeg,
    torsoLeanDeg,
    hipAngulationDeg,
    shoulderTiltDeg,
    lShinDeg,
    rShinDeg,
    shinParallelDiffDeg,
    kneeAnkleRatio,
    ankleWidthPct,
    shinLeanSideDeg,
    torsoForwardSideDeg,
    comForeAftPct,
    handsForwardPct,
    sideFootSplitPct,
    outsideKneeDeg,
    insideKneeDeg,
    outsideSide,
    verticalCompressRatio
  };
}

/**
 * Infer Side / Front / Back camera angle from MediaPipe's anatomical 3D-trained landmarks:
 *  - Small shoulder & hip span (<0.145 bodyH) -> Side view
 *  - Wide shoulder span with anatomical LEFT_SHOULDER on screen-RIGHT (lSh.x > rSh.x) -> Front view (facing camera)
 *  - Wide shoulder span with anatomical LEFT_SHOULDER on screen-LEFT (lSh.x < rSh.x) -> Back view (facing away)
 */
function inferSkiCameraAngle(frames) {
  let sideVotes = 0;
  let frontVotes = 0;
  let backVotes = 0;

  const valid = frames.filter((f) => f?.lm && (f.confidence ?? 0) >= 0.3);
  const pool = valid.length >= 4 ? valid : frames;

  for (const fr of pool) {
    const lm = fr?.lm;
    if (!lm) continue;
    const ls = lm[POSE_IDX.LEFT_SHOULDER];
    const rs = lm[POSE_IDX.RIGHT_SHOULDER];
    const lh = lm[POSE_IDX.LEFT_HIP];
    const rh = lm[POSE_IDX.RIGHT_HIP];
    const nose = lm[POSE_IDX.NOSE];
    const bodyH = Math.max(0.16, fr.bodyHeight || 0.45);
    if (!ls || !rs) continue;

    const shSigned = (ls.x - rs.x) / bodyH;
    const shSpan = Math.abs(shSigned);
    const hipSpan = lh && rh ? Math.abs(lh.x - rh.x) / bodyH : shSpan;
    const noseVis = nose?.v ?? 0.5;

    if (shSpan < 0.145 && hipSpan < 0.13) {
      sideVotes += 1.25;
    } else if (shSigned > 0.05) {
      frontVotes += noseVis >= 0.55 ? 1.2 : 0.9;
    } else if (shSigned < -0.05) {
      backVotes += noseVis < 0.65 ? 1.25 : 0.95;
    } else {
      sideVotes += 0.6;
    }
  }

  if (sideVotes >= frontVotes && sideVotes >= backVotes) return 'side';
  if (backVotes > frontVotes) return 'back';
  return 'front';
}

/**
 * Infer horizontal travel/facing direction (+1 screen-right, -1 screen-left) for Side view.
 */
function inferSideFacingDir(frames) {
  let score = 0;
  for (const fr of frames) {
    const lm = fr?.lm;
    if (!lm) continue;
    const nose = lm[POSE_IDX.NOSE];
    const earMid = midPt(lm[POSE_IDX.LEFT_EAR], lm[POSE_IDX.RIGHT_EAR]);
    const kneeMid = midPt(lm[POSE_IDX.LEFT_KNEE], lm[POSE_IDX.RIGHT_KNEE]);
    const ankleMid = midPt(lm[POSE_IDX.LEFT_ANKLE], lm[POSE_IDX.RIGHT_ANKLE]);
    const footMid = midPt(lm[POSE_IDX.LEFT_FOOT], lm[POSE_IDX.RIGHT_FOOT]);
    const heelMid = midPt(lm[POSE_IDX.LEFT_HEEL], lm[POSE_IDX.RIGHT_HEEL]);

    if (nose && earMid) score += Math.sign(nose.x - earMid.x) * 1.1;
    if (footMid && heelMid) score += Math.sign(footMid.x - heelMid.x) * 1.2;
    if (kneeMid && ankleMid) score += Math.sign(kneeMid.x - ankleMid.x) * 0.8;
  }
  return score >= 0 ? 1 : -1;
}

/**
 * Segment the 5 canonical ski turn phases (T1..T5) across the sampled frames.
 * - Front / Back: locks T3 (Apex Load) onto peak lateral edge tilt & angulation,
 *   T1 onto preceding transition / edge-switch upright frame, T5 onto post-apex release!
 * - Side: locks T3 (Apex Load) onto deepest athletic knee/shin compression peak,
 *   T1 onto tallest preceding transition, T5 onto release!
 */
export function segmentSkiTurnPhases(frames, angle, facingDir = 1, overrides = null) {
  const n = frames.length;
  const kins = frames.map((f) => computeFrameKinematics(f.lm, facingDir));

  if (n < 5) {
    return {
      indices: { T1: 0, T2: 1, T3: Math.min(2, n - 1), T4: Math.min(3, n - 1), T5: Math.max(0, n - 1) },
      hasClearTurnCycle: false,
      kins,
      comTrack: kins.map((k) => k.com)
    };
  }

  // Smooth COM track lightly for clean visual ribbon
  const comTrack = kins.map((k, i) => {
    const p = kins[Math.max(0, i - 1)].com;
    const nx = kins[Math.min(n - 1, i + 1)].com;
    return {
      x: p.x * 0.2 + k.com.x * 0.6 + nx.x * 0.2,
      y: p.y * 0.2 + k.com.y * 0.6 + nx.y * 0.2,
      v: k.com.v
    };
  });

  // Compute load/intensity curve to find T3 (Apex Load)
  const loadCurve = kins.map((k, i) => {
    const conf = frames[i]?.confidence ?? 0.5;
    if (angle === 'side') {
      const kneeDepth = clamp((170 - Math.min(k.lKneeDeg, k.rKneeDeg)) / 60, 0, 1.4);
      const shinFwd = clamp(Math.abs(k.shinLeanSideDeg) / 30, 0, 1.2);
      const crouch = clamp((0.68 - k.verticalCompressRatio) / 0.25, 0, 1.2);
      return (kneeDepth * 0.45 + shinFwd * 0.25 + crouch * 0.30) * (0.65 + conf * 0.35);
    }
    const edgeTilt = clamp(Math.abs(k.legAxisDeg) / 32, 0, 1.6);
    const kneeDepth = clamp((170 - Math.min(k.lKneeDeg, k.rKneeDeg)) / 60, 0, 1.2);
    const angBonus = clamp(k.hipAngulationDeg / 22, -0.2, 0.8);
    return (edgeTilt * 0.58 + kneeDepth * 0.26 + Math.max(0, angBonus) * 0.16) * (0.65 + conf * 0.35);
  });

  // 1) Find T3 (Apex Load) inside [22%..78%]
  const apexLo = Math.max(2, Math.floor(n * 0.22));
  const apexHi = Math.min(n - 3, Math.floor(n * 0.78));
  let bestT3 = Math.floor(n * 0.5);
  let bestT3Score = -Infinity;
  for (let i = apexLo; i <= apexHi; i++) {
    // Mild centering preference so T1/T5 have breathing room
    const centerBias = 1 - Math.abs(i / n - 0.5) * 0.15;
    const sc = loadCurve[i] * centerBias;
    if (sc > bestT3Score) {
      bestT3Score = sc;
      bestT3 = i;
    }
  }
  const idxT3 = overrides?.T3 != null ? clamp(overrides.T3, 2, n - 3) : bestT3;

  // 2) Find T1 (Transition / Edge Release before T3): minimum load / tallest upright frame in [0..idxT3-2]
  let bestT1 = Math.max(0, idxT3 - Math.max(4, Math.round(n * 0.32)));
  let bestT1Score = Infinity;
  const t1Lo = Math.max(0, idxT3 - Math.max(5, Math.round(n * 0.45)));
  for (let i = t1Lo; i <= Math.max(t1Lo, idxT3 - 2); i++) {
    const score = angle === 'side' ? loadCurve[i] : Math.abs(kins[i].legAxisDeg) / 30 + loadCurve[i] * 0.5;
    if (score < bestT1Score) {
      bestT1Score = score;
      bestT1 = i;
    }
  }
  const idxT1 = overrides?.T1 != null ? clamp(overrides.T1, 0, Math.max(0, idxT3 - 2)) : bestT1;

  // 3) Find T5 (Release / Next Transition after T3): lowest load / upright edge-change frame in [idxT3+2..n-1]
  let bestT5 = Math.min(n - 1, idxT3 + Math.max(4, Math.round(n * 0.32)));
  let bestT5Score = Infinity;
  const t5Hi = Math.min(n - 1, idxT3 + Math.max(5, Math.round(n * 0.45)));
  for (let i = Math.min(n - 1, idxT3 + 2); i <= t5Hi; i++) {
    const score = angle === 'side' ? loadCurve[i] : Math.abs(kins[i].legAxisDeg) / 30 + loadCurve[i] * 0.5;
    if (score < bestT5Score) {
      bestT5Score = score;
      bestT5 = i;
    }
  }
  const idxT5 = overrides?.T5 != null ? clamp(overrides.T5, Math.min(n - 1, idxT3 + 2), n - 1) : bestT5;

  // 4) T2 (Initiation) & T4 (Completion) cleanly bisect T1->T3 and T3->T5
  const idxT2 = clamp(Math.round((idxT1 + idxT3) * 0.5), idxT1 + 1, Math.max(idxT1 + 1, idxT3 - 1));
  const idxT4 = clamp(Math.round((idxT3 + idxT5) * 0.5), Math.min(n - 1, idxT3 + 1), Math.max(idxT3 + 1, idxT5 - 1));

  // Verify genuine dynamic ski motion across the clip
  const legTilts = kins.map((k) => k.legAxisDeg);
  const tiltSpan = Math.max(...legTilts) - Math.min(...legTilts);
  const kneeMins = kins.map((k) => Math.min(k.lKneeDeg, k.rKneeDeg));
  const kneeSpan = Math.max(...kneeMins) - Math.min(...kneeMins);
  const hasClearTurnCycle = angle === 'side' ? kneeSpan >= 8 || loadCurve[idxT3] >= 0.45 : tiltSpan >= 10 || Math.abs(kins[idxT3].legAxisDeg) >= 9;

  return {
    indices: { T1: idxT1, T2: idxT2, T3: idxT3, T4: idxT4, T5: idxT5 },
    hasClearTurnCycle,
    kins,
    comTrack
  };
}

/**
 * Evaluate full 3-view alpine ski biomechanics & 6 numbered checkpoints (①..⑥).
 * Pure synchronous computation — enables instant re-scoring when user switches
 * camera angle (侧面 / 正面 / 背面), skill level, or recalibrates T1/T3/T5 keyframes!
 */
export function evaluateSkiBiomechanics(frames, options = {}) {
  const levelId = options.level || 'parallel';
  const level = getLevelById(levelId);

  const autoAngle = inferSkiCameraAngle(frames);
  const resolvedAngle = options.angle && options.angle !== 'auto' ? options.angle : autoAngle;
  const angleSource = options.angle && options.angle !== 'auto' ? 'manual' : 'auto';
  const facingDir = inferSideFacingDir(frames);

  const seg = segmentSkiTurnPhases(frames, resolvedAngle, facingDir, options.phaseOverrides || null);
  const { indices, hasClearTurnCycle, kins, comTrack } = seg;

  const kT1 = kins[indices.T1];
  const kT2 = kins[indices.T2];
  const kT3 = kins[indices.T3];
  const kT4 = kins[indices.T4];
  const kT5 = kins[indices.T5];

  const isSide = resolvedAngle === 'side';
  const apexWindow = [indices.T2, indices.T3, indices.T4].map((i) => kins[i]).filter(Boolean);
  const avgOf = (arr, fn) => arr.reduce((s, x) => s + fn(x), 0) / Math.max(1, arr.length);

  // ---- ① WEIGHT TRANSFER / COM SHIFT (重心转移) ----
  const comForeAftPct = avgOf(apexWindow, (k) => k.comForeAftPct);
  const legTiltsAll = kins.map((k) => k.legAxisDeg);
  const comLatRelative = kins.map((k) => ((k.hipMid.x - k.ankleMid.x) / k.bodyH) * 100);
  const comLateralSpanPct = clamp(Math.max(...comLatRelative) - Math.min(...comLatRelative), 2, 70);
  // Smoothness: low frame-to-frame jitter in COM lateral progression
  let jerkSum = 0;
  for (let i = 2; i < comLatRelative.length; i++) {
    jerkSum += Math.abs(comLatRelative[i] - 2 * comLatRelative[i - 1] + comLatRelative[i - 2]);
  }
  const avgJerk = jerkSum / Math.max(1, comLatRelative.length - 2);
  const transitionSmoothness = Math.round(clamp(96 - Math.max(0, avgJerk - 4) * 3.2, 54, 97));

  let comScore = 84;
  if (isSide) {
    const [loFA, hiFA] = level.idealForeAftPct;
    const backPen = comForeAftPct < loFA ? (loFA - comForeAftPct) * 3.4 : 0;
    const fwdPen = comForeAftPct > hiFA ? (comForeAftPct - hiFA) * 2.1 : 0;
    const shinBonus = kT3.shinLeanSideDeg >= 12 && kT3.shinLeanSideDeg <= 36 ? 4 : -Math.max(0, 12 - kT3.shinLeanSideDeg) * 1.4;
    comScore = Math.round(clamp(92 - backPen - fwdPen + shinBonus, 46, 97));
  } else {
    const targetSpan = levelId === 'wedge' ? 14 : levelId === 'carving' ? 24 : 18;
    const spanDef = Math.max(0, targetSpan - comLateralSpanPct);
    const crossBonus = Math.min(...comLatRelative) < -3 && Math.max(...comLatRelative) > 3 ? 5 : 0;
    comScore = Math.round(clamp(91 + crossBonus - spanDef * 2.2 - Math.max(0, 78 - transitionSmoothness) * 0.4, 48, 97));
  }

  const medianOf = (arr, fn) => {
    const vals = arr.map(fn).filter((v) => Number.isFinite(v)).sort((a, b) => a - b);
    if (!vals.length) return 135;
    const mid = Math.floor(vals.length / 2);
    return vals.length % 2 === 1 ? vals[mid] : (vals[mid - 1] + vals[mid]) * 0.5;
  };

  // ---- ② LEG PRESSURE & FLEXION (腿部施压) ----
  const apexOutsideKneeDeg = isSide
    ? medianOf(apexWindow, (k) => k.primarySideKneeDeg)
    : kT3.outsideKneeDeg;
  const apexInsideKneeDeg = isSide ? medianOf(apexWindow, (k) => Math.min(k.lKneeDeg, k.rKneeDeg)) : kT3.insideKneeDeg;
  const legAsymmetryDeg = apexOutsideKneeDeg - apexInsideKneeDeg;

  const compressRatios = kins.map((k) => k.verticalCompressRatio);
  const verticalPumpPct = clamp((Math.max(...compressRatios) - Math.min(...compressRatios)) * 100, 1, 35);
  const shinLeanDeg = avgOf(apexWindow, (k) => Math.max(0, k.shinLeanSideDeg));

  const [minK, maxK] = level.idealKneeDeg;
  const kneeTooStraightPen = Math.max(0, apexOutsideKneeDeg - maxK) * 1.9;
  const kneeTooDeepPen = Math.max(0, minK - apexOutsideKneeDeg) * 1.3;
  let legPressureScore = 84;
  if (isSide) {
    const shinPen = shinLeanDeg < 12 ? (12 - shinLeanDeg) * 2.1 : Math.max(0, shinLeanDeg - 40) * 1.2;
    const pumpDef = Math.max(0, 7 - verticalPumpPct) * 1.8;
    legPressureScore = Math.round(clamp(94 - kneeTooStraightPen - kneeTooDeepPen - shinPen - pumpDef, 46, 98));
  } else {
    // Outside leg should carry load with healthy flexion while inside leg bends slightly deeper (asym >= 3°)
    const asymPen =
      Math.abs(kT3.legAxisDeg) >= 8 && legAsymmetryDeg < 2
        ? (2 - legAsymmetryDeg) * 1.8
        : 0;
    const pumpDef = Math.max(0, 6 - verticalPumpPct) * 1.5;
    legPressureScore = Math.round(clamp(95 - kneeTooStraightPen - kneeTooDeepPen - asymPen - pumpDef, 48, 98));
  }

  // ---- ③ HIP ANGULATION (顶胯反弓) ----
  const hipFoldDeg = isSide
    ? medianOf(apexWindow, (k) => k.primarySideHipDeg)
    : avgOf(apexWindow, (k) => (k.lHipDeg + k.rHipDeg) * 0.5);
  const peakLegTiltDeg = Math.max(Math.abs(kT3.legAxisDeg), Math.abs(kT2.legAxisDeg), Math.abs(kT4.legAxisDeg));
  const hipAngulationDeg = avgOf([kT3, kT3, kT4], (k) => k.hipAngulationDeg);

  let hipAngulationScore = 84;
  if (isSide) {
    const straightHipPen = Math.max(0, hipFoldDeg - 148) * 1.9;
    const overFoldPen = Math.max(0, 102 - hipFoldDeg) * 1.7;
    hipAngulationScore = Math.round(clamp(94 - straightHipPen - overFoldPen, 48, 97));
  } else {
    const [minA, maxA] = level.idealAngulationDeg;
    const lowAngPen = Math.max(0, minA - hipAngulationDeg) * 2.6;
    const highAngPen = Math.max(0, hipAngulationDeg - (maxA + 8)) * 1.2;
    const bankPen = hipAngulationDeg < 2 && peakLegTiltDeg > 11 ? 8 : 0;
    hipAngulationScore = Math.round(clamp(95 - lowAngPen - highAngPen - bankPen, 46, 98));
  }

  // ---- ④ UPPER-LOWER SEPARATION & POSTURE (上下身分离) ----
  const torsoForwardDeg = avgOf(apexWindow, (k) => Math.max(0, k.torsoForwardSideDeg));
  const shinTorsoDiffDeg = Math.abs(torsoForwardDeg - shinLeanDeg);
  const shoulderTiltDeg = avgOf([kT2, kT3, kT4], (k) => k.shoulderTiltDeg);
  const upperSwayDeg = Math.max(...kins.map((k) => Math.abs(k.torsoLeanDeg))) - Math.min(...kins.map((k) => Math.abs(k.torsoLeanDeg)));

  let separationScore = 84;
  if (isSide) {
    const diffPen = Math.max(0, shinTorsoDiffDeg - level.maxShinTorsoDiffDeg) * 2.3;
    separationScore = Math.round(clamp(95 - diffPen, 48, 97));
  } else {
    const shPen = Math.max(0, shoulderTiltDeg - level.maxShoulderTiltDeg) * 2.8;
    const swayPen = Math.max(0, upperSwayDeg - 26) * 0.9;
    separationScore = Math.round(clamp(95 - shPen - swayPen, 48, 98));
  }

  // ---- ⑤ PARALLEL LEGS / ANTI A-FRAME (双腿平行) ----
  const kneeAnkleRatio = avgOf(apexWindow, (k) => k.kneeAnkleRatio);
  const shinParallelDiffDeg = avgOf(apexWindow, (k) => k.shinParallelDiffDeg);
  const ankleWidthPct = avgOf(apexWindow, (k) => k.ankleWidthPct);
  const sideFootSplitPct = avgOf(apexWindow, (k) => k.sideFootSplitPct);

  let parallelScore = 84;
  if (isSide) {
    const splitPen = Math.max(0, sideFootSplitPct - 18) * 2.2;
    parallelScore = Math.round(clamp(94 - splitPen, 52, 97));
  } else {
    const aFramePen = Math.max(0, level.minParallelRatio - kneeAnkleRatio) * 110;
    const shinDiffPen = Math.max(0, shinParallelDiffDeg - 9) * 2.1;
    const widePen = Math.max(0, ankleWidthPct - 29) * 1.4;
    parallelScore = Math.round(clamp(96 - aFramePen - shinDiffPen - widePen, 46, 98));
  }

  // ---- ⑥ HANDS READY POSITION & HEAD/CORE STABILITY (手位与稳定) ----
  const handsForwardPct = avgOf(apexWindow, (k) => k.handsForwardPct);
  // Front/Back hands frame check: wrists near hip-to-shoulder vertical band & balanced width
  const handsFrameScores = apexWindow.map((k, idx) => {
    const fLm = frames[[indices.T2, indices.T3, indices.T4][idx]]?.lm;
    const lw = fLm?.[POSE_IDX.LEFT_WRIST];
    const rw = fLm?.[POSE_IDX.RIGHT_WRIST];
    if (!lw && !rw) return 76;
    const wy = ((lw?.y ?? k.hipMid.y) + (rw?.y ?? k.hipMid.y)) * 0.5;
    const normBand = (wy - k.shMid.y) / Math.max(0.06, k.hipMid.y - k.shMid.y);
    // Ideal wrist height lies comfortably between chest (0.35) and slightly below hip (1.28)
    const highPen = normBand < 0.2 ? (0.2 - normBand) * 45 : 0;
    const lowPen = normBand > 1.32 ? (normBand - 1.32) * 52 : 0;
    const asymPen = lw && rw ? Math.max(0, (Math.abs(lw.y - rw.y) / k.bodyH) * 100 - 16) * 1.4 : 0;
    return clamp(93 - highPen - lowPen - asymPen, 54, 96);
  });
  const handsFrameScore = Math.round(avgOf(handsFrameScores, (x) => x));

  // Camera-pan & zoom invariant head stability: measure head offset relative to shoulders
  const headRel = kins.map((k) => ({
    rx: (k.head.x - k.shMid.x) / k.bodyH,
    ry: (k.shMid.y - k.head.y) / k.bodyH
  }));
  let headJitterSum = 0;
  for (let i = 1; i < headRel.length; i++) {
    headJitterSum += Math.hypot(headRel[i].rx - headRel[i - 1].rx, headRel[i].ry - headRel[i - 1].ry);
  }
  const avgHeadJitterPct = (headJitterSum / Math.max(1, headRel.length - 1)) * 100;
  const headStabilityScore = Math.round(clamp(96 - Math.max(0, avgHeadJitterPct - 3.5) * 3.8, 58, 97));

  let handsBalanceScore = 84;
  if (isSide) {
    const fwdPen = handsForwardPct < 5 ? (5 - handsForwardPct) * 2.5 : 0;
    handsBalanceScore = Math.round(clamp((94 - fwdPen) * 0.62 + headStabilityScore * 0.38, 50, 97));
  } else {
    handsBalanceScore = Math.round(clamp(handsFrameScore * 0.58 + headStabilityScore * 0.42, 52, 97));
  }

  // Weighted Total Score (0..100) tailored by view strengths
  const weights = isSide
    ? { com: 0.24, leg: 0.22, hip: 0.16, sep: 0.16, par: 0.08, hands: 0.14 }
    : { com: 0.19, leg: 0.20, hip: 0.21, sep: 0.15, par: 0.15, hands: 0.10 };

  const total = Math.round(
    clamp(
      comScore * weights.com +
        legPressureScore * weights.leg +
        hipAngulationScore * weights.hip +
        separationScore * weights.sep +
        parallelScore * weights.par +
        handsBalanceScore * weights.hands,
      46,
      99
    )
  );

  // Build 6 numbered checkpoints with normalized anchor coordinates on their primary phase frame!
  const makePin = (meta, score, phaseId, anchorFn) => {
    const phIdx = indices[phaseId];
    const phFrame = frames[phIdx];
    const k = kins[phIdx];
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
        x: Number(clamp(anchor.x, 0.08, 0.92).toFixed(4)),
        y: Number(clamp(anchor.y, 0.08, 0.92).toFixed(4))
      }
    };
  };

  const checkpoints = [
    makePin(CHECKPOINT_META[0], comScore, isSide ? 'T3' : 'T2', (lm, k) => ({
      x: k.com.x,
      y: k.com.y
    })),
    makePin(CHECKPOINT_META[1], legPressureScore, 'T3', (lm, k) => ({
      x: (k.kneeMid.x + k.ankleMid.x) * 0.5,
      y: (k.kneeMid.y + k.ankleMid.y) * 0.5
    })),
    makePin(CHECKPOINT_META[2], hipAngulationScore, 'T3', (lm, k) => ({
      x: k.hipMid.x,
      y: k.hipMid.y
    })),
    makePin(CHECKPOINT_META[3], separationScore, 'T3', (lm, k) => ({
      x: k.shMid.x,
      y: Math.max(0.09, k.shMid.y - 0.03)
    })),
    makePin(CHECKPOINT_META[4], parallelScore, 'T3', (lm, k) => ({
      x: k.ankleMid.x,
      y: Math.min(0.91, k.ankleMid.y - 0.02)
    })),
    makePin(CHECKPOINT_META[5], handsBalanceScore, 'T4', (lm, k) => ({
      x: k.wristMid.x,
      y: k.wristMid.y
    }))
  ];

  // Overall AI detection quality audit
  const avgConfidence = frames.reduce((s, f) => s + (f.confidence || 0), 0) / Math.max(1, frames.length);
  const fullBodyRatio = frames.filter((f) => f.fullBodyInFrame).length / Math.max(1, frames.length);
  const primaryEngine = frames.some((f) => f.source && f.source.startsWith('mediapipe'))
    ? frames.find((f) => f.source.startsWith('mediapipe')).source
    : 'fallback-silhouette';

  const quality = {
    engineMode: primaryEngine,
    avgConfidence: Number(avgConfidence.toFixed(3)),
    fullBodyRatio: Number(fullBodyRatio.toFixed(3)),
    hasClearTurnCycle,
    resolvedAngle,
    angleSource
  };

  const metrics = {
    total,
    comTransfer: comScore,
    legPressure: legPressureScore,
    hipAngulation: hipAngulationScore,
    separation: separationScore,
    parallelStance: parallelScore,
    handsBalance: handsBalanceScore
  };

  const turnDurationSec = Number(Math.max(0.5, (frames[indices.T5]?.time ?? 2) - (frames[indices.T1]?.time ?? 0)).toFixed(2));

  const rawStats = {
    turnDurationSec,
    comForeAftPct: Number(comForeAftPct.toFixed(1)),
    comLateralSpanPct: Number(comLateralSpanPct.toFixed(1)),
    transitionSmoothness,
    apexOutsideKneeDeg: Number(apexOutsideKneeDeg.toFixed(1)),
    apexInsideKneeDeg: Number(apexInsideKneeDeg.toFixed(1)),
    legAsymmetryDeg: Number(legAsymmetryDeg.toFixed(1)),
    verticalPumpPct: Number(verticalPumpPct.toFixed(1)),
    shinLeanDeg: Number(shinLeanDeg.toFixed(1)),
    torsoForwardDeg: Number(torsoForwardDeg.toFixed(1)),
    shinTorsoDiffDeg: Number(shinTorsoDiffDeg.toFixed(1)),
    hipFoldDeg: Number(hipFoldDeg.toFixed(1)),
    peakLegTiltDeg: Number(peakLegTiltDeg.toFixed(1)),
    hipAngulationDeg: Number(hipAngulationDeg.toFixed(1)),
    shoulderTiltDeg: Number(shoulderTiltDeg.toFixed(1)),
    upperSwayDeg: Number(upperSwayDeg.toFixed(1)),
    kneeAnkleRatio: Number(kneeAnkleRatio.toFixed(2)),
    shinParallelDiffDeg: Number(shinParallelDiffDeg.toFixed(1)),
    ankleWidthPct: Number(ankleWidthPct.toFixed(1)),
    sideFootSplitPct: Number(sideFootSplitPct.toFixed(1)),
    handsForwardPct: Number(handsForwardPct.toFixed(1)),
    handsFrameScore,
    headStabilityScore
  };

  const coaching = generateSkiCoaching({
    levelId,
    angle: resolvedAngle,
    metrics,
    rawStats,
    checkpoints,
    quality
  });

  const geometry = {
    angle: resolvedAngle,
    angleSource,
    facingDir,
    phaseIndices: indices,
    comPath: comTrack.map((pt, i) => ({
      x: Number(pt.x.toFixed(4)),
      y: Number(pt.y.toFixed(4)),
      t: frames[i].time
    }))
  };

  // Build 5 Keyframe Cards (T1..T5)
  const keyframes = TURN_PHASES.map((ph) => {
    const idx = indices[ph.id];
    const fr = frames[idx];
    const phaseCheckpoints = checkpoints.filter((c) => c.phaseId === ph.id);
    const worstInPhase = phaseCheckpoints.length
      ? phaseCheckpoints.reduce((w, c) => (c.score < w.score ? c : w), phaseCheckpoints[0])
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
    angle: resolvedAngle,
    angleSource,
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
 * End-to-end ski video analyzer with battle-tested iOS Safari AVFoundation decoding kickstart,
 * local offline MediaPipe 33-joint inference, and instant 3-view biomechanical scoring.
 */
export async function analyzeSkiVideo(videoSource, options = {}, onProgress = () => {}) {
  onProgress(6, '正在启动本地离线 AI 33关节骨骼引擎（首次约需几秒，后续秒开）…');
  const { landmarker } = await ensurePoseLandmarker();

  let playableUrl = videoSource;
  let ownsBlobUrl = false;
  if (videoSource instanceof Blob) {
    playableUrl = URL.createObjectURL(videoSource);
    ownsBlobUrl = true;
  } else if (typeof videoSource === 'string' && !videoSource.startsWith('blob:') && !videoSource.startsWith('data:')) {
    try {
      onProgress(12, '正在加载滑雪视频…');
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

  try {
    onProgress(16, '正在解码滑雪视频首帧…');
    video.src = playableUrl;
    video.load();

    // iOS Safari AVFoundation decoder kickstart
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
        else fail('视频解码超时，建议拍摄或选择 3~15 秒的手机 MP4/MOV 滑雪视频重试');
      }, 15000);

      const ready = () => {
        if (video.readyState >= 2) done();
      };
      video.addEventListener('loadeddata', ready, { once: true });
      video.addEventListener('canplay', ready, { once: true });
      video.addEventListener(
        'seeked',
        () => {
          if (video.readyState >= 1) done();
        },
        { once: true }
      );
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
    const vw = video.videoWidth || 640;
    const vh = video.videoHeight || 480;
    const aspect = vw / Math.max(1, vh);

    const detH = aspect < 1 ? 340 : Math.round(340 / Math.max(0.5, aspect));
    const detW = Math.round(detH * aspect);
    const detCanvas = document.createElement('canvas');
    detCanvas.width = clamp(detW, 220, 480);
    detCanvas.height = clamp(detH, 200, 480);
    const detCtx = detCanvas.getContext('2d', { willReadFrequently: true });

    const thumbW = THUMB_W;
    const thumbH = Math.round(thumbW / Math.max(0.4, aspect));
    const thumbCanvas = document.createElement('canvas');
    thumbCanvas.width = thumbW;
    thumbCanvas.height = clamp(thumbH, 120, 380);
    const thumbCtx = thumbCanvas.getContext('2d');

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

    const frames = [];
    let prevGray = null;

    for (let i = 0; i < SAMPLE_FRAME_COUNT; i++) {
      if (options.signal?.aborted) {
        throw new Error('已取消本次分析');
      }
      const ratio = i / (SAMPLE_FRAME_COUNT - 1);
      const t = clamp(duration * (0.02 + ratio * 0.95), 0.02, Math.max(0.05, duration - 0.04));
      await seekTo(t);

      detCtx.drawImage(video, 0, 0, detCanvas.width, detCanvas.height);
      const pose = detectPoseOnCanvas(landmarker, detCanvas, prevGray);
      prevGray = pose.gray;

      thumbCtx.drawImage(video, 0, 0, thumbCanvas.width, thumbCanvas.height);
      const thumb = thumbCanvas.toDataURL('image/jpeg', 0.72);

      frames.push({
        index: i,
        time: Number(t.toFixed(2)),
        lm: pose.lm,
        source: pose.source,
        confidence: pose.confidence,
        upperVis: pose.upperVis,
        lowerVis: pose.lowerVis,
        fullBodyInFrame: pose.fullBodyInFrame,
        bodyHeight: pose.bodyHeight,
        thumb
      });

      const pct = 18 + Math.round(((i + 1) / SAMPLE_FRAME_COUNT) * 70);
      const stageMsg =
        i < 8
          ? `正在识别 33 个滑雪骨骼关节点 (${i + 1}/${SAMPLE_FRAME_COUNT})…`
          : i < 16
          ? `正在追踪重心转移、膝踝施压与顶胯反弓 (${i + 1}/${SAMPLE_FRAME_COUNT})…`
          : `正在计算三视角骨骼角度与改进标识 (${i + 1}/${SAMPLE_FRAME_COUNT})…`;
      onProgress(pct, stageMsg);
      await new Promise((r) => setTimeout(r, 0));
    }

    onProgress(92, '正在生成专业雪道诊断与动作处方…');
    const evaluation = evaluateSkiBiomechanics(frames, options);

    const captureHeroAt = async (sec) => {
      await seekTo(sec);
      const hw = KEYFRAME_W;
      const hh = Math.round(hw / Math.max(0.4, aspect));
      const hc = document.createElement('canvas');
      hc.width = hw;
      hc.height = clamp(hh, 220, 640);
      hc.getContext('2d').drawImage(video, 0, 0, hc.width, hc.height);
      return hc.toDataURL('image/jpeg', 0.85);
    };

    const apexKf = evaluation.keyframes.find((k) => k.id === 'T3') || evaluation.keyframes[2];
    const entryKf = evaluation.keyframes.find((k) => k.id === 'T2') || evaluation.keyframes[1];
    const heroApexUrl = await captureHeroAt(apexKf.time);
    const heroEntryUrl = await captureHeroAt(entryKf.time);

    const compactTimeline = frames.map((f) => ({
      index: f.index,
      time: f.time,
      lm: f.lm,
      source: f.source,
      confidence: f.confidence,
      upperVis: f.upperVis,
      lowerVis: f.lowerVis,
      fullBodyInFrame: f.fullBodyInFrame,
      bodyHeight: f.bodyHeight,
      thumb: f.thumb
    }));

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
      frames: compactTimeline,
      ...evaluation
    };
  } finally {
    video.pause();
    video.removeAttribute('src');
    video.load();
    video.remove();
  }
}

export function reanalyzeSkiRecord(record, overrides = {}) {
  if (!record?.frames?.length) return record;
  const nextOpts = {
    level: overrides.level ?? record.level ?? 'parallel',
    angle: overrides.angle ?? (record.angleSource === 'manual' ? record.angle : 'auto'),
    phaseOverrides: overrides.phaseOverrides ?? record.phaseOverrides ?? null
  };
  const evalRes = evaluateSkiBiomechanics(record.frames, nextOpts);
  return {
    ...record,
    ...evalRes,
    phaseOverrides: nextOpts.phaseOverrides
  };
}

/**
 * Alpine Telemetry Visual Overlay Renderer:
 *  - 'coach'    : 3-view biomechanical guide lines (COM Plumb Line, C-Shape Hip Angulation Axis,
 *                 Shoulder Level Reference, Parallel Shin Tracks, COM Ribbon) + Numbered Pins ①~⑥
 *  - 'skeleton' : Full 33-joint AI Skeleton with Confidence Halos + Live Joint Angle Callout Chips!
 *  - 'clean'    : Raw video
 *
 * Returns normalized hit-targets `[{ num, x, y, r }]` for tap-to-inspect pins!
 */
export function renderSkiOverlay(
  canvas,
  {
    width,
    height,
    frame,
    record,
    overlayMode = 'coach',
    activeCheckpointNum = null,
    drawImageSource = null
  }
) {
  if (!canvas) return [];
  const W = Math.max(120, Math.round(width || canvas.width || 640));
  const H = Math.max(120, Math.round(height || canvas.height || 480));
  if (canvas.width !== W) canvas.width = W;
  if (canvas.height !== H) canvas.height = H;

  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, W, H);

  if (drawImageSource) {
    ctx.drawImage(drawImageSource, 0, 0, W, H);
  }

  if (overlayMode === 'clean' || !frame?.lm || !record) {
    return [];
  }

  const lm = frame.lm;
  const geom = record.geometry || {};
  const angle = geom.angle || record.angle || 'front';
  const facingDir = geom.facingDir || 1;
  const isSide = angle === 'side';
  const checkpoints = record.coaching?.checkpoints || record.checkpoints || [];
  const k = computeFrameKinematics(lm, facingDir);
  const px = (pt) => ({ x: (pt?.x ?? 0.5) * W, y: (pt?.y ?? 0.5) * H });
  const scale = Math.min(W, H) / 480;

  ctx.save();
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';

  // ---- MODE 2: FULL SKELETON + LIVE JOINT ANGLE CHIPS + AI CONFIDENCE AUDIT ----
  if (overlayMode === 'skeleton') {
    for (const [aIdx, bIdx] of SKI_SKELETON_EDGES) {
      const a = lm[aIdx];
      const b = lm[bIdx];
      if (!a || !b) continue;
      const minV = Math.min(a.v ?? 0, b.v ?? 0);
      const pa = px(a);
      const pb = px(b);

      ctx.beginPath();
      ctx.moveTo(pa.x, pa.y);
      ctx.lineTo(pb.x, pb.y);
      ctx.strokeStyle = 'rgba(11, 25, 44, 0.65)';
      ctx.lineWidth = 5 * scale;
      ctx.setLineDash([]);
      ctx.stroke();

      ctx.beginPath();
      ctx.moveTo(pa.x, pa.y);
      ctx.lineTo(pb.x, pb.y);
      if (minV >= 0.75) {
        ctx.strokeStyle = '#10B981';
        ctx.setLineDash([]);
      } else if (minV >= 0.48) {
        ctx.strokeStyle = '#F59E0B';
        ctx.setLineDash([6 * scale, 4 * scale]);
      } else {
        ctx.strokeStyle = '#EF4444';
        ctx.setLineDash([4 * scale, 5 * scale]);
      }
      ctx.lineWidth = 2.8 * scale;
      ctx.stroke();
    }

    ctx.setLineDash([]);
    for (const j of KEY_SKI_JOINTS) {
      const pt = lm[j.idx];
      if (!pt) continue;
      const p = px(pt);
      const v = pt.v ?? 0;
      const color = v >= 0.75 ? '#10B981' : v >= 0.48 ? '#F59E0B' : '#EF4444';

      ctx.beginPath();
      ctx.arc(p.x, p.y, 7.2 * scale, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(11, 25, 44, 0.78)';
      ctx.fill();

      ctx.beginPath();
      ctx.arc(p.x, p.y, 4.8 * scale, 0, Math.PI * 2);
      if (v < 0.48) {
        ctx.setLineDash([3 * scale, 3 * scale]);
        ctx.strokeStyle = color;
        ctx.lineWidth = 2.2 * scale;
        ctx.stroke();
        ctx.setLineDash([]);
      } else {
        ctx.fillStyle = color;
        ctx.fill();
        ctx.strokeStyle = '#FFFFFF';
        ctx.lineWidth = 1.5 * scale;
        ctx.stroke();
      }
    }

    // Live Skeletal Joint Angle Tags right beside the skier's major joints!
    const lKneeP = lm[POSE_IDX.LEFT_KNEE] ? px(lm[POSE_IDX.LEFT_KNEE]) : null;
    const rKneeP = lm[POSE_IDX.RIGHT_KNEE] ? px(lm[POSE_IDX.RIGHT_KNEE]) : null;
    const hipP = px(k.hipMid);
    const shP = px(k.shMid);

    if (lKneeP) drawAngleChip(ctx, lKneeP.x + 12 * scale, lKneeP.y - 4 * scale, `左膝 ${Math.round(k.lKneeDeg)}°`, '#38BDF8', scale);
    if (rKneeP && (!lKneeP || Math.hypot(rKneeP.x - lKneeP.x, rKneeP.y - lKneeP.y) > 26 * scale)) {
      drawAngleChip(ctx, rKneeP.x - 76 * scale, rKneeP.y - 4 * scale, `右膝 ${Math.round(k.rKneeDeg)}°`, '#38BDF8', scale);
    }
    if (isSide) {
      drawAngleChip(ctx, hipP.x - 78 * scale, hipP.y - 12 * scale, `折髋 ${Math.round((k.lHipDeg + k.rHipDeg) * 0.5)}°`, '#FF6B2B', scale);
      drawAngleChip(ctx, shP.x + 12 * scale, shP.y - 12 * scale, `躯干 ${Math.round(Math.abs(k.torsoForwardSideDeg))}°`, '#10B981', scale);
    } else {
      drawAngleChip(
        ctx,
        hipP.x + 14 * scale,
        hipP.y - 8 * scale,
        `反弓 ${k.hipAngulationDeg >= 0 ? '+' : ''}${Math.round(k.hipAngulationDeg)}°`,
        '#FF6B2B',
        scale
      );
      drawAngleChip(ctx, shP.x + 14 * scale, shP.y - 16 * scale, `肩倾 ${Math.round(k.shoulderTiltDeg)}°`, '#F59E0B', scale);
    }

    const confPct = Math.round((frame.confidence || 0) * 100);
    const pillText = `33骨骼实时角度 · 置信 ${confPct}% (绿=精准 黄=中等 虚红=估算)`;
    drawOverlayPill(ctx, 12 * scale, 12 * scale, pillText, confPct >= 72 ? '#10B981' : confPct >= 52 ? '#F59E0B' : '#EF4444', scale);
    ctx.restore();
    return [];
  }

  // ---- MODE 1: COACH BIOMECHANICAL DIAGNOSTIC OVERLAY + NUMBERED PINS ①~⑥ ----
  const cpMap = new Map(checkpoints.map((c) => [c.num, c]));
  const bodyHpx = k.bodyH * H;

  // 1) Subtle full skeleton silhouette for clear posture reading
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.36)';
  ctx.lineWidth = 2.0 * scale;
  for (const [aIdx, bIdx] of SKI_SKELETON_EDGES) {
    const a = lm[aIdx];
    const b = lm[bIdx];
    if (!a || !b) continue;
    ctx.beginPath();
    ctx.moveTo(a.x * W, a.y * H);
    ctx.lineTo(b.x * W, b.y * H);
    ctx.stroke();
  }

  // 2) COM Trajectory Ribbon across T1 -> T5 (weight transfer path)
  const path = geom.comPath || [];
  const cp1 = cpMap.get(1);
  if (path.length >= 4) {
    ctx.beginPath();
    path.forEach((pt, idx) => {
      const p = px(pt);
      if (idx === 0) ctx.moveTo(p.x, p.y);
      else ctx.lineTo(p.x, p.y);
    });
    ctx.strokeStyle = activeCheckpointNum === 1 ? '#38BDF8' : 'rgba(56, 189, 248, 0.72)';
    ctx.lineWidth = (activeCheckpointNum === 1 ? 4.0 : 2.6) * scale;
    ctx.setLineDash([6 * scale, 4 * scale]);
    ctx.stroke();
    ctx.setLineDash([]);
  }

  const pAnk = px(k.ankleMid);
  const pHip = px(k.hipMid);
  const pSh = px(k.shMid);
  const pCom = px(k.com);
  const pKnee = px(k.kneeMid);

  if (isSide) {
    // SIDE VIEW OVERLAYS:
    // ① Vertical COM Plumb Line down to snow/boot plane
    const c1 = activeCheckpointNum === 1 ? '#38BDF8' : cp1?.statusColor || '#10B981';
    ctx.beginPath();
    ctx.moveTo(pCom.x, pCom.y);
    ctx.lineTo(pCom.x, Math.min(H - 12 * scale, pAnk.y + 14 * scale));
    ctx.strokeStyle = c1;
    ctx.lineWidth = (activeCheckpointNum === 1 ? 3.8 : 2.6) * scale;
    ctx.setLineDash([6 * scale, 4 * scale]);
    ctx.stroke();
    ctx.setLineDash([]);

    // COM dot + Ankle target marker
    ctx.beginPath();
    ctx.arc(pCom.x, pCom.y, 6 * scale, 0, Math.PI * 2);
    ctx.fillStyle = c1;
    ctx.fill();
    ctx.strokeStyle = '#FFFFFF';
    ctx.lineWidth = 1.8 * scale;
    ctx.stroke();

    // ② & ④ Parallel Shin Vector vs Spine Vector
    const cp2 = cpMap.get(2);
    const cp4 = cpMap.get(4);
    ctx.beginPath();
    ctx.moveTo(pAnk.x, pAnk.y);
    ctx.lineTo(pKnee.x, pKnee.y);
    ctx.strokeStyle = activeCheckpointNum === 2 ? '#38BDF8' : cp2?.statusColor || '#10B981';
    ctx.lineWidth = (activeCheckpointNum === 2 ? 5.0 : 3.6) * scale;
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(pHip.x, pHip.y);
    ctx.lineTo(pSh.x, pSh.y);
    ctx.strokeStyle = activeCheckpointNum === 4 ? '#38BDF8' : cp4?.statusColor || '#10B981';
    ctx.lineWidth = (activeCheckpointNum === 4 ? 5.0 : 3.6) * scale;
    ctx.stroke();

    // ③ Hip Fold Vector (Shoulder -> Hip -> Knee)
    const cp3 = cpMap.get(3);
    ctx.beginPath();
    ctx.moveTo(pHip.x, pHip.y);
    ctx.lineTo(pKnee.x, pKnee.y);
    ctx.strokeStyle = activeCheckpointNum === 3 ? '#38BDF8' : cp3?.statusColor || '#FF6B2B';
    ctx.lineWidth = (activeCheckpointNum === 3 ? 4.4 : 3.0) * scale;
    ctx.stroke();
  } else {
    // FRONT / BACK VIEW OVERLAYS:
    // ③ C-Shape Hip Angulation Spine + Leg Axis (AnkleMid -> HipMid -> ShoulderMid)
    const cp3 = cpMap.get(3);
    const c3 = activeCheckpointNum === 3 ? '#38BDF8' : cp3?.statusColor || '#FF6B2B';
    ctx.beginPath();
    ctx.moveTo(pAnk.x, pAnk.y);
    ctx.lineTo(pHip.x, pHip.y);
    ctx.lineTo(pSh.x, pSh.y);
    ctx.strokeStyle = c3;
    ctx.lineWidth = (activeCheckpointNum === 3 ? 5.0 : 3.6) * scale;
    ctx.stroke();

    // Vertical reference from ankleMid up to show true lean/angulation cleanly
    ctx.beginPath();
    ctx.moveTo(pAnk.x, pAnk.y);
    ctx.lineTo(pAnk.x, Math.max(16 * scale, pSh.y - bodyHpx * 0.12));
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.45)';
    ctx.lineWidth = 1.8 * scale;
    ctx.setLineDash([5 * scale, 5 * scale]);
    ctx.stroke();
    ctx.setLineDash([]);

    // ④ Shoulder Horizontal Reference Line vs Actual Shoulder Line
    const cp4 = cpMap.get(4);
    const ls = lm[POSE_IDX.LEFT_SHOULDER];
    const rs = lm[POSE_IDX.RIGHT_SHOULDER];
    if (ls && rs) {
      const pls = px(ls);
      const prs = px(rs);
      const halfSpan = Math.max(36 * scale, Math.abs(pls.x - prs.x) * 0.72);
      ctx.beginPath();
      ctx.moveTo(pSh.x - halfSpan, pSh.y);
      ctx.lineTo(pSh.x + halfSpan, pSh.y);
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.52)';
      ctx.lineWidth = 1.8 * scale;
      ctx.setLineDash([5 * scale, 4 * scale]);
      ctx.stroke();
      ctx.setLineDash([]);

      ctx.beginPath();
      ctx.moveTo(pls.x, pls.y);
      ctx.lineTo(prs.x, prs.y);
      ctx.strokeStyle = activeCheckpointNum === 4 ? '#38BDF8' : cp4?.statusColor || '#10B981';
      ctx.lineWidth = (activeCheckpointNum === 4 ? 4.8 : 3.4) * scale;
      ctx.stroke();
    }

    // ⑤ Dual Parallel Shins Highlight (Left & Right Knee -> Ankle)
    const cp5 = cpMap.get(5);
    const lk = lm[POSE_IDX.LEFT_KNEE];
    const la = lm[POSE_IDX.LEFT_ANKLE];
    const rk = lm[POSE_IDX.RIGHT_KNEE];
    const ra = lm[POSE_IDX.RIGHT_ANKLE];
    const c5 = activeCheckpointNum === 5 ? '#38BDF8' : cp5?.statusColor || '#10B981';
    if (lk && la) {
      const plk = px(lk);
      const pla = px(la);
      ctx.beginPath();
      ctx.moveTo(plk.x, plk.y);
      ctx.lineTo(pla.x, pla.y);
      ctx.strokeStyle = c5;
      ctx.lineWidth = (activeCheckpointNum === 5 ? 4.8 : 3.4) * scale;
      ctx.stroke();
    }
    if (rk && ra) {
      const prk = px(rk);
      const pra = px(ra);
      ctx.beginPath();
      ctx.moveTo(prk.x, prk.y);
      ctx.lineTo(pra.x, pra.y);
      ctx.strokeStyle = c5;
      ctx.lineWidth = (activeCheckpointNum === 5 ? 4.8 : 3.4) * scale;
      ctx.stroke();
    }

    // ② Outside Leg Pressure Highlight (Hip -> Knee -> Ankle on outside leg)
    const cp2 = cpMap.get(2);
    const c2 = activeCheckpointNum === 2 ? '#38BDF8' : cp2?.statusColor || '#10B981';
    const leftIsScreenLeft = (la?.x ?? 0.45) <= (ra?.x ?? 0.55);
    const pickLeft = (k.outsideSide === 'screen_left' && leftIsScreenLeft) || (k.outsideSide === 'screen_right' && !leftIsScreenLeft);
    const oH = lm[pickLeft ? POSE_IDX.LEFT_HIP : POSE_IDX.RIGHT_HIP];
    const oK = lm[pickLeft ? POSE_IDX.LEFT_KNEE : POSE_IDX.RIGHT_KNEE];
    if (oH && oK) {
      const poH = px(oH);
      const poK = px(oK);
      ctx.beginPath();
      ctx.moveTo(poH.x, poH.y);
      ctx.lineTo(poK.x, poK.y);
      ctx.strokeStyle = c2;
      ctx.lineWidth = (activeCheckpointNum === 2 ? 5.0 : 3.6) * scale;
      ctx.stroke();
    }
  }

  // 3) Draw Interactive Numbered Diagnostic Pins ①~⑥ positioned cleanly on current skier landmarks
  const liveAnchors = {
    1: { x: k.com.x - (isSide ? 0.04 * facingDir : 0.05), y: k.com.y },
    2: { x: k.kneeMid.x + 0.05, y: k.kneeMid.y },
    3: { x: k.hipMid.x + (isSide ? -0.05 * facingDir : 0.06), y: k.hipMid.y },
    4: { x: k.shMid.x, y: Math.max(0.11, k.shMid.y - 0.05) },
    5: { x: k.ankleMid.x - 0.05, y: Math.min(0.90, k.ankleMid.y) },
    6: { x: k.wristMid.x + (isSide ? 0.05 * facingDir : -0.06), y: k.wristMid.y }
  };

  const placedPins = [];
  const pinRadiusPx = 14 * scale;
  const hitTargets = [];

  for (const cp of checkpoints) {
    const rawA = liveAnchors[cp.num] || cp.anchor;
    let x = clamp(rawA.x * W, pinRadiusPx + 10, W - pinRadiusPx - 10);
    let y = clamp(rawA.y * H, pinRadiusPx + 42 * scale, H - pinRadiusPx - 12);

    for (const prev of placedPins) {
      const dx = x - prev.x;
      const dy = y - prev.y;
      const d = Math.hypot(dx, dy);
      const minSep = pinRadiusPx * 2.3;
      if (d < minSep) {
        const ang = d < 1 ? Math.PI * 0.25 : Math.atan2(dy, dx);
        x = clamp(prev.x + Math.cos(ang) * minSep, pinRadiusPx + 10, W - pinRadiusPx - 10);
        y = clamp(prev.y + Math.sin(ang) * minSep, pinRadiusPx + 42 * scale, H - pinRadiusPx - 12);
      }
    }
    placedPins.push({ x, y });

    const isActive = activeCheckpointNum === cp.num;
    const fill = cp.statusColor || '#10B981';

    if (isActive) {
      ctx.beginPath();
      ctx.arc(x, y, pinRadiusPx + 6 * scale, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(56, 189, 248, 0.28)';
      ctx.fill();
      ctx.strokeStyle = '#38BDF8';
      ctx.lineWidth = 2.4 * scale;
      ctx.stroke();
    }

    ctx.beginPath();
    ctx.arc(x, y, pinRadiusPx, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(11, 25, 44, 0.90)';
    ctx.fill();
    ctx.lineWidth = 2.5 * scale;
    ctx.strokeStyle = isActive ? '#38BDF8' : fill;
    ctx.stroke();

    ctx.fillStyle = '#FFFFFF';
    ctx.font = `800 ${Math.round(13.5 * scale)}px "Inter", "PingFang SC", sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(cp.num), x, y + 0.5 * scale);

    // Status dot badge on top-right corner
    const sx = x + pinRadiusPx * 0.72;
    const sy = y - pinRadiusPx * 0.72;
    ctx.beginPath();
    ctx.arc(sx, sy, 5.8 * scale, 0, Math.PI * 2);
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.strokeStyle = '#0B192C';
    ctx.lineWidth = 1.4 * scale;
    ctx.stroke();

    hitTargets.push({
      num: cp.num,
      x: x / W,
      y: y / H,
      r: (pinRadiusPx * 1.6) / Math.min(W, H)
    });
  }

  // Top Diagnostic Callout Pill
  if (activeCheckpointNum) {
    const activeCp = cpMap.get(activeCheckpointNum);
    if (activeCp) {
      const tag = `${activeCp.circle} ${activeCp.label} · ${activeCp.measuredText || `${activeCp.score}分`} (${activeCp.statusLabel})`;
      drawOverlayPill(ctx, 12 * scale, 12 * scale, tag, activeCp.statusColor, scale);
    }
  } else {
    const worst = [...checkpoints].sort((a, b) => a.score - b.score)[0];
    if (worst) {
      const tag =
        worst.score >= 82
          ? `✓ 6项核心滑雪检测全部达标 · 综合 ${record.metrics?.total || 0} 分`
          : `${worst.circle} 优先改进：${worst.label} (${worst.measuredText || `${worst.score}分`})`;
      drawOverlayPill(ctx, 12 * scale, 12 * scale, tag, worst.statusColor, scale);
    }
  }

  ctx.restore();
  return hitTargets;
}

function drawAngleChip(ctx, x, y, text, accent, scale = 1) {
  ctx.save();
  ctx.font = `700 ${Math.round(11.5 * scale)}px "PingFang SC", "HarmonyOS Sans SC", sans-serif`;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  const tw = ctx.measureText(text).width;
  const h = 21 * scale;
  const w = tw + 14 * scale;
  const cx = clamp(x, 6 * scale, ctx.canvas.width - w - 6 * scale);
  const cy = clamp(y, 44 * scale, ctx.canvas.height - h - 6 * scale);

  ctx.fillStyle = 'rgba(11, 25, 44, 0.84)';
  roundRect(ctx, cx, cy, w, h, 7 * scale);
  ctx.fill();
  ctx.strokeStyle = accent;
  ctx.lineWidth = 1.4 * scale;
  ctx.stroke();

  ctx.fillStyle = '#F8FAFC';
  ctx.fillText(text, cx + 7 * scale, cy + h * 0.52);
  ctx.restore();
}

function drawOverlayPill(ctx, x, y, text, accentColor, scale = 1) {
  ctx.save();
  ctx.font = `700 ${Math.round(12.5 * scale)}px "PingFang SC", "HarmonyOS Sans SC", "Microsoft YaHei", sans-serif`;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  const tw = ctx.measureText(text).width;
  const padX = 11 * scale;
  const dotR = 4.2 * scale;
  const h = 27 * scale;
  const w = Math.min(ctx.canvas.width - x * 2, tw + padX * 2 + dotR * 3 + 4 * scale);

  ctx.fillStyle = 'rgba(11, 25, 44, 0.86)';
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
  ctx.fillText(text, x + padX + dotR * 2 + 7 * scale, y + h * 0.52);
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
