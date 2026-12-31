import { FilesetResolver, PoseLandmarker } from '@mediapipe/tasks-vision';

/**
 * Local Offline MediaPipe Pose Landmarker Engine (33 keypoints) with
 * Two-Stage Multi-Scale ROI Auto-Tracking & Tap-to-Lock Rider Re-Detection.
 *
 * Key architecture upgrade for real-world ski/snowboard videos:
 *  1) Never draws fake fallback stick-figures on dark trees or snow shadows!
 *  2) Crops pixel-square undistorted HD patches directly from full-res video frames
 *     so even tiny 12%-height distant riders fill ~50% of MediaPipe's 256x256 input!
 *  3) Supports frame-to-frame predictive ROI tracking + bidirectional tap-to-lock.
 */

export const POSE_IDX = {
  NOSE: 0,
  LEFT_EAR: 7,
  RIGHT_EAR: 8,
  LEFT_SHOULDER: 11,
  RIGHT_SHOULDER: 12,
  LEFT_ELBOW: 13,
  RIGHT_ELBOW: 14,
  LEFT_WRIST: 15,
  RIGHT_WRIST: 16,
  LEFT_HIP: 23,
  RIGHT_HIP: 24,
  LEFT_KNEE: 25,
  RIGHT_KNEE: 26,
  LEFT_ANKLE: 27,
  RIGHT_ANKLE: 28,
  LEFT_HEEL: 29,
  RIGHT_HEEL: 30,
  LEFT_FOOT: 31,
  RIGHT_FOOT: 32
};

export const BOARD_SKELETON_EDGES = [
  // Torso & shoulders
  [POSE_IDX.LEFT_SHOULDER, POSE_IDX.RIGHT_SHOULDER],
  [POSE_IDX.LEFT_SHOULDER, POSE_IDX.LEFT_HIP],
  [POSE_IDX.RIGHT_SHOULDER, POSE_IDX.RIGHT_HIP],
  [POSE_IDX.LEFT_HIP, POSE_IDX.RIGHT_HIP],
  // Arms & balance line
  [POSE_IDX.LEFT_SHOULDER, POSE_IDX.LEFT_ELBOW],
  [POSE_IDX.LEFT_ELBOW, POSE_IDX.LEFT_WRIST],
  [POSE_IDX.RIGHT_SHOULDER, POSE_IDX.RIGHT_ELBOW],
  [POSE_IDX.RIGHT_ELBOW, POSE_IDX.RIGHT_WRIST],
  // Lower body (leg press, hip push, knee flexion)
  [POSE_IDX.LEFT_HIP, POSE_IDX.LEFT_KNEE],
  [POSE_IDX.LEFT_KNEE, POSE_IDX.LEFT_ANKLE],
  [POSE_IDX.RIGHT_HIP, POSE_IDX.RIGHT_KNEE],
  [POSE_IDX.RIGHT_KNEE, POSE_IDX.RIGHT_ANKLE],
  // Boots / board contact base
  [POSE_IDX.LEFT_ANKLE, POSE_IDX.LEFT_HEEL],
  [POSE_IDX.LEFT_ANKLE, POSE_IDX.LEFT_FOOT],
  [POSE_IDX.RIGHT_ANKLE, POSE_IDX.RIGHT_HEEL],
  [POSE_IDX.RIGHT_ANKLE, POSE_IDX.RIGHT_FOOT]
];

export const KEY_BOARD_JOINTS = [
  { idx: POSE_IDX.NOSE, name: '头部' },
  { idx: POSE_IDX.LEFT_SHOULDER, name: '左肩' },
  { idx: POSE_IDX.RIGHT_SHOULDER, name: '右肩' },
  { idx: POSE_IDX.LEFT_ELBOW, name: '左肘' },
  { idx: POSE_IDX.RIGHT_ELBOW, name: '右肘' },
  { idx: POSE_IDX.LEFT_WRIST, name: '左腕' },
  { idx: POSE_IDX.RIGHT_WRIST, name: '右腕' },
  { idx: POSE_IDX.LEFT_HIP, name: '左髋' },
  { idx: POSE_IDX.RIGHT_HIP, name: '右髋' },
  { idx: POSE_IDX.LEFT_KNEE, name: '左膝' },
  { idx: POSE_IDX.RIGHT_KNEE, name: '右膝' },
  { idx: POSE_IDX.LEFT_ANKLE, name: '左踝' },
  { idx: POSE_IDX.RIGHT_ANKLE, name: '右踝' }
];

let landmarkerInstance = null;
let initPromise = null;
let engineMode = 'idle'; // 'idle' | 'loading' | 'mediapipe-gpu' | 'mediapipe-cpu' | 'unavailable'
let engineError = null;
let sharedCropCanvas = null;

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

function getCropCanvas(size = 320) {
  if (!sharedCropCanvas) {
    sharedCropCanvas = document.createElement('canvas');
  }
  if (sharedCropCanvas.width !== size || sharedCropCanvas.height !== size) {
    sharedCropCanvas.width = size;
    sharedCropCanvas.height = size;
  }
  return sharedCropCanvas;
}

export function getPoseEngineStatus() {
  return {
    mode: engineMode,
    ready: engineMode === 'mediapipe-gpu' || engineMode === 'mediapipe-cpu',
    error: engineError
  };
}

function resolveLocalAsset(relativePath) {
  return new URL(relativePath, window.location.href).toString();
}

function withTimeout(promise, ms, label) {
  let timer = null;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(label || 'timeout')), ms);
  });
  return Promise.race([promise, timeout]).finally(() => {
    if (timer) clearTimeout(timer);
  });
}

function isIOSOrSafariWebKit() {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  const isIOS = /iPhone|iPad|iPod/i.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const isSafari = /Safari/i.test(ua) && !/Chrome|CriOS|Android/i.test(ua);
  return isIOS || isSafari;
}

export async function ensurePoseLandmarker() {
  if (landmarkerInstance) return { landmarker: landmarkerInstance, mode: engineMode };
  if (initPromise) return initPromise;

  engineMode = 'loading';
  initPromise = (async () => {
    const wasmRoot = resolveLocalAsset('./mediapipe/wasm');
    const modelUrl = resolveLocalAsset('./mediapipe/pose_landmarker_lite.task');
    const delegates = isIOSOrSafariWebKit() ? ['CPU'] : ['GPU', 'CPU'];

    try {
      const vision = await withTimeout(
        FilesetResolver.forVisionTasks(wasmRoot),
        14000,
        'MediaPipe WASM load timeout'
      );

      for (const delegate of delegates) {
        try {
          const inst = await withTimeout(
            PoseLandmarker.createFromOptions(vision, {
              baseOptions: {
                modelAssetPath: modelUrl,
                delegate
              },
              runningMode: 'IMAGE',
              numPoses: 1,
              minPoseDetectionConfidence: 0.28,
              minPosePresenceConfidence: 0.28,
              minTrackingConfidence: 0.28
            }),
            15000,
            `PoseLandmarker ${delegate} timeout`
          );
          landmarkerInstance = inst;
          engineMode = delegate === 'GPU' ? 'mediapipe-gpu' : 'mediapipe-cpu';
          engineError = null;
          return { landmarker: inst, mode: engineMode };
        } catch (err) {
          engineError = err?.message || String(err);
        }
      }
    } catch (err) {
      engineError = err?.message || String(err);
    }

    initPromise = null;
    engineMode = 'unavailable';
    return { landmarker: null, mode: engineMode };
  })();

  return initPromise;
}

/**
 * Convert raw MediaPipe ROI landmarks (0..1 within cropRect) into full-frame normalized
 * video coordinates (0..1), keeping the 19 snowboard-critical keypoints.
 */
function projectCropLandmarks(rawLandmarks, cropRect) {
  if (!Array.isArray(rawLandmarks) || rawLandmarks.length < 29) return null;
  const keep = [0, 7, 8, 11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32];
  const out = {};
  for (const idx of keep) {
    const p = rawLandmarks[idx];
    if (!p) continue;
    const fx = cropRect.x0 + p.x * cropRect.w;
    const fy = cropRect.y0 + p.y * cropRect.h;
    out[idx] = {
      x: Number(clamp(fx, 0.002, 0.998).toFixed(4)),
      y: Number(clamp(fy, 0.002, 0.998).toFixed(4)),
      z: Number((p.z || 0).toFixed(4)),
      v: Number((p.visibility ?? 0.5).toFixed(3))
    };
  }
  return out;
}

/**
 * Compute bounding box, confidence, and human plausibility check on full-frame landmarks.
 * Rejects false-positive tree/pole detections strictly!
 */
export function evaluateFrameConfidence(lm) {
  if (!lm) {
    return {
      detected: false,
      confidence: 0,
      upperVis: 0,
      lowerVis: 0,
      fullBodyInFrame: false,
      bodyHeight: 0,
      bbox: null
    };
  }

  const visOf = (idx) => lm[idx]?.v ?? 0;
  const upperIds = [
    POSE_IDX.NOSE,
    POSE_IDX.LEFT_SHOULDER,
    POSE_IDX.RIGHT_SHOULDER,
    POSE_IDX.LEFT_ELBOW,
    POSE_IDX.RIGHT_ELBOW,
    POSE_IDX.LEFT_WRIST,
    POSE_IDX.RIGHT_WRIST
  ];
  const lowerIds = [
    POSE_IDX.LEFT_HIP,
    POSE_IDX.RIGHT_HIP,
    POSE_IDX.LEFT_KNEE,
    POSE_IDX.RIGHT_KNEE,
    POSE_IDX.LEFT_ANKLE,
    POSE_IDX.RIGHT_ANKLE
  ];
  const coreIds = [
    POSE_IDX.LEFT_SHOULDER,
    POSE_IDX.RIGHT_SHOULDER,
    POSE_IDX.LEFT_HIP,
    POSE_IDX.RIGHT_HIP,
    POSE_IDX.LEFT_KNEE,
    POSE_IDX.RIGHT_KNEE,
    POSE_IDX.LEFT_ANKLE,
    POSE_IDX.RIGHT_ANKLE
  ];

  const upperVis = upperIds.reduce((s, id) => s + visOf(id), 0) / upperIds.length;
  const lowerVis = lowerIds.reduce((s, id) => s + visOf(id), 0) / lowerIds.length;
  const coreVis = coreIds.reduce((s, id) => s + visOf(id), 0) / coreIds.length;
  const confidence = Number((lowerVis * 0.56 + upperVis * 0.44).toFixed(3));

  const headY = lm[POSE_IDX.NOSE]?.y ?? Math.min(lm[POSE_IDX.LEFT_SHOULDER]?.y ?? 0.3, lm[POSE_IDX.RIGHT_SHOULDER]?.y ?? 0.3) - 0.05;
  const shY = ((lm[POSE_IDX.LEFT_SHOULDER]?.y ?? 0.35) + (lm[POSE_IDX.RIGHT_SHOULDER]?.y ?? 0.35)) * 0.5;
  const hipY = ((lm[POSE_IDX.LEFT_HIP]?.y ?? 0.55) + (lm[POSE_IDX.RIGHT_HIP]?.y ?? 0.55)) * 0.5;
  const ankleY = ((lm[POSE_IDX.LEFT_ANKLE]?.y ?? 0.85) + (lm[POSE_IDX.RIGHT_ANKLE]?.y ?? 0.85)) * 0.5;
  const bodyHeight = Math.max(0.02, ankleY - headY);

  // Bounding box across visible key joints
  let minX = 1;
  let maxX = 0;
  let minY = 1;
  let maxY = 0;
  for (const id of [...upperIds, ...lowerIds, POSE_IDX.LEFT_FOOT, POSE_IDX.RIGHT_FOOT]) {
    const pt = lm[id];
    if (!pt || (pt.v ?? 0) < 0.12) continue;
    if (pt.x < minX) minX = pt.x;
    if (pt.x > maxX) maxX = pt.x;
    if (pt.y < minY) minY = pt.y;
    if (pt.y > maxY) maxY = pt.y;
  }
  if (minX >= maxX || minY >= maxY) {
    minX = 0.4;
    maxX = 0.6;
    minY = headY;
    maxY = ankleY;
  }

  const bboxW = Math.max(0.02, maxX - minX);
  const bboxH = Math.max(0.04, maxY - minY);
  const bbox = {
    x0: Number(minX.toFixed(4)),
    y0: Number(minY.toFixed(4)),
    w: Number(bboxW.toFixed(4)),
    h: Number(bboxH.toFixed(4)),
    cx: Number(((minX + maxX) * 0.5).toFixed(4)),
    cy: Number(((minY + maxY) * 0.5).toFixed(4))
  };

  // Anatomical plausibility gate (eliminates tree/shadow/pole hallucinations)
  const uprightOrder = shY < hipY + 0.03 && hipY < ankleY + 0.03 && headY < hipY;
  const plausibleSize = bodyHeight >= 0.055 && bodyHeight <= 0.96 && bboxW / Math.max(0.04, bboxH) <= 2.3;
  const visibleLowerCount = lowerIds.filter((id) => visOf(id) >= 0.2).length;
  const detected = uprightOrder && plausibleSize && coreVis >= 0.34 && visibleLowerCount >= 3;

  const fullBodyInFrame =
    detected &&
    minY > 0.01 &&
    maxY < 0.99 &&
    Math.max(visOf(POSE_IDX.LEFT_ANKLE), visOf(POSE_IDX.RIGHT_ANKLE)) >= 0.22;

  return {
    detected,
    confidence,
    upperVis: Number(upperVis.toFixed(3)),
    lowerVis: Number(lowerVis.toFixed(3)),
    fullBodyInFrame,
    bodyHeight: Number(bodyHeight.toFixed(4)),
    bbox
  };
}

/**
 * Construct an undistorted pixel-square normalized crop rect centered near (cx, cy)
 * with vertical span `cropNormH` (0..1 of image height).
 */
function buildPixelSquareCrop(cx, cy, cropNormH, srcW, srcH) {
  const aspect = srcW / Math.max(1, srcH);
  const sidePx = clamp(cropNormH * srcH, 120, Math.min(srcW, srcH));
  const normW = clamp(sidePx / Math.max(1, srcW), 0.08, 1);
  const normH = clamp(sidePx / Math.max(1, srcH), 0.08, 1);
  const x0 = clamp(cx - normW * 0.5, 0, Math.max(0, 1 - normW));
  const y0 = clamp(cy - normH * 0.5, 0, Math.max(0, 1 - normH));
  return { x0, y0, w: normW, h: normH, aspect };
}

/**
 * Run MediaPipe PoseLandmarker on a single normalized crop rectangle of `sourceEl`.
 * Uses zero aspect-ratio distortion (pixel-square crop drawn onto 320x320 square canvas).
 */
function runMediaPipeOnCrop(landmarker, sourceEl, srcW, srcH, cropRect, canvasSize = 320) {
  if (!landmarker || !sourceEl) return null;
  try {
    const canvas = getCropCanvas(canvasSize);
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.clearRect(0, 0, canvasSize, canvasSize);

    const sx = Math.round(cropRect.x0 * srcW);
    const sy = Math.round(cropRect.y0 * srcH);
    const sw = Math.max(16, Math.round(cropRect.w * srcW));
    const sh = Math.max(16, Math.round(cropRect.h * srcH));

    // Preserve exact pixel aspect ratio via letterbox padding inside square canvas if crop isn't square
    const scale = Math.min(canvasSize / sw, canvasSize / sh);
    const dw = sw * scale;
    const dh = sh * scale;
    const dx = (canvasSize - dw) * 0.5;
    const dy = (canvasSize - dh) * 0.5;

    ctx.fillStyle = '#E8EEF5';
    ctx.fillRect(0, 0, canvasSize, canvasSize);
    ctx.drawImage(sourceEl, sx, sy, sw, sh, dx, dy, dw, dh);

    const res = landmarker.detect(canvas);
    const raw = res?.landmarks?.[0];
    if (!raw || raw.length < 29) return null;

    // Undo letterbox padding back to crop-local 0..1 before projecting to full-frame 0..1
    const unpadded = raw.map((p) => ({
      x: (p.x * canvasSize - dx) / Math.max(1, dw),
      y: (p.y * canvasSize - dy) / Math.max(1, dh),
      z: p.z || 0,
      visibility: p.visibility ?? 0.5
    }));

    const lm = projectCropLandmarks(unpadded, cropRect);
    const meta = evaluateFrameConfidence(lm);
    if (!meta.detected) return null;

    // Penalize detections clipped heavily against crop borders when searching tiles
    const inCropMinX = Math.min(...Object.values(lm).map((p) => (p.x - cropRect.x0) / Math.max(0.01, cropRect.w)));
    const inCropMaxX = Math.max(...Object.values(lm).map((p) => (p.x - cropRect.x0) / Math.max(0.01, cropRect.w)));
    const inCropMinY = Math.min(...Object.values(lm).map((p) => (p.y - cropRect.y0) / Math.max(0.01, cropRect.h)));
    const inCropMaxY = Math.max(...Object.values(lm).map((p) => (p.y - cropRect.y0) / Math.max(0.01, cropRect.h)));
    const borderPenalty =
      (inCropMinX < 0.02 ? 0.08 : 0) +
      (inCropMaxX > 0.98 ? 0.08 : 0) +
      (inCropMinY < 0.02 ? 0.08 : 0) +
      (inCropMaxY > 0.98 ? 0.08 : 0);

    return {
      lm,
      source: engineMode,
      cropRect,
      score: meta.confidence - borderPenalty,
      ...meta
    };
  } catch (err) {
    console.warn('MediaPipe crop inference error:', err);
    return null;
  }
}

/**
 * Lightweight frame-diff motion finder on a tiny 96x54 grayscale thumbnail.
 * Helps localize small moving snowboarders on bright snow slopes while ignoring static dark tree lines!
 */
export function computeMotionCandidate(sourceEl, prevGray = null) {
  const w = 96;
  const h = 54;
  const tmp = document.createElement('canvas');
  tmp.width = w;
  tmp.height = h;
  const ctx = tmp.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(sourceEl, 0, 0, w, h);
  const data = ctx.getImageData(0, 0, w, h).data;
  const gray = new Float32Array(w * h);

  let sumX = 0;
  let sumY = 0;
  let sumW = 0;

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const p = y * w + x;
      const idx = p * 4;
      const lum = 0.299 * data[idx] + 0.587 * data[idx + 1] + 0.114 * data[idx + 2];
      gray[p] = lum;
      if (prevGray && y >= h * 0.14 && y <= h * 0.94 && x >= w * 0.05 && x <= w * 0.95) {
        const diff = Math.abs(lum - prevGray[p]);
        // Weight moving pixels sitting on/near bright snow higher than uniform dark canopy flicker
        if (diff > 18) {
          const wt = diff * (lum < 165 ? 1.35 : 0.75);
          sumX += (x / w) * wt;
          sumY += (y / h) * wt;
          sumW += wt;
        }
      }
    }
  }

  const candidate =
    sumW > 950
      ? { x: clamp(sumX / sumW, 0.08, 0.92), y: clamp(sumY / sumW, 0.18, 0.88), strength: sumW }
      : null;
  return { gray, candidate };
}

/**
 * Stage 1: Automatic Multi-Scale Rider Discovery on a frame when no active track exists.
 * 1) Fast full-frame pass (handles close/medium riders immediately) + tight crop refinement
 * 2) Motion-centroid pixel-square ROI crops (catches tiny 12%-25% moving riders fast!)
 * 3) Overlapping multi-scale snow-slope tile grid (catches tiny riders even on panning/still shots!)
 */
export function discoverRiderInFrame(landmarker, sourceEl, srcW, srcH, motionHint = null) {
  if (!landmarker) return null;

  // Pass 1: Full-frame letterboxed check
  const fullRect = { x0: 0, y0: 0, w: 1, h: 1 };
  const fullHit = runMediaPipeOnCrop(landmarker, sourceEl, srcW, srcH, fullRect, 360);
  if (fullHit && fullHit.confidence >= 0.54) {
    // If rider is relatively small in full frame (<46% height), do 1 zoomed refinement crop for sharp joint accuracy!
    if (fullHit.bodyHeight < 0.46 && fullHit.bbox) {
      const refCrop = buildPixelSquareCrop(
        fullHit.bbox.cx,
        fullHit.bbox.cy,
        clamp(fullHit.bodyHeight * 2.35, 0.26, 0.82),
        srcW,
        srcH
      );
      const refined = runMediaPipeOnCrop(landmarker, sourceEl, srcW, srcH, refCrop, 320);
      if (refined && refined.confidence >= fullHit.confidence - 0.04) {
        return refined;
      }
    }
    return fullHit;
  }

  let best = fullHit;

  // Pass 2: Motion-guided tight crops (super fast when rider is tiny & moving)
  if (motionHint) {
    for (const scaleH of [0.42, 0.28]) {
      const crop = buildPixelSquareCrop(motionHint.x, motionHint.y, scaleH, srcW, srcH);
      const hit = runMediaPipeOnCrop(landmarker, sourceEl, srcW, srcH, crop, 320);
      if (hit && (!best || hit.score > best.score)) {
        best = hit;
      }
      if (best && best.confidence >= 0.72) return best;
    }
  }

  // Pass 3: Multi-scale overlapping snow-slope tiles (catches 12%..32% riders anywhere across 16:9 wide frame!)
  const tileSpecs = [
    // Medium tiles (48% height) across slope
    { cx: 0.24, cy: 0.56, h: 0.48 },
    { cx: 0.42, cy: 0.56, h: 0.48 },
    { cx: 0.58, cy: 0.56, h: 0.48 },
    { cx: 0.76, cy: 0.56, h: 0.48 },
    // Tighter tiles (34% height) for small distant riders (~12%..18% tall)
    { cx: 0.28, cy: 0.58, h: 0.34 },
    { cx: 0.50, cy: 0.58, h: 0.34 },
    { cx: 0.72, cy: 0.58, h: 0.34 }
  ];

  for (const t of tileSpecs) {
    const crop = buildPixelSquareCrop(t.cx, t.cy, t.h, srcW, srcH);
    const hit = runMediaPipeOnCrop(landmarker, sourceEl, srcW, srcH, crop, 320);
    if (hit && (!best || hit.score > best.score)) {
      best = hit;
    }
    if (best && best.confidence >= 0.74) break;
  }

  // Refine best candidate once centered tightly on the found rider!
  if (best && best.bbox && best.bodyHeight < 0.48) {
    const tight = buildPixelSquareCrop(
      best.bbox.cx,
      best.bbox.cy,
      clamp(best.bodyHeight * 2.35, 0.24, 0.8),
      srcW,
      srcH
    );
    const refined = runMediaPipeOnCrop(landmarker, sourceEl, srcW, srcH, tight, 320);
    if (refined && refined.confidence >= best.confidence - 0.05) {
      return refined;
    }
  }

  return best;
}

/**
 * Stage 2: Fast predictive frame-to-frame cropped ROI tracker.
 * Runs 1 single zoomed MediaPipe call centered around the predicted rider position!
 */
export function trackRiderOnFrame(landmarker, sourceEl, srcW, srcH, prevBbox, velocity = { vx: 0, vy: 0 }, allowRediscover = true) {
  if (!landmarker) return null;
  if (!prevBbox) return allowRediscover ? discoverRiderInFrame(landmarker, sourceEl, srcW, srcH) : null;

  const predCx = clamp(prevBbox.cx + velocity.vx * 0.65, 0.05, 0.95);
  const predCy = clamp(prevBbox.cy + velocity.vy * 0.65, 0.08, 0.92);
  const tightH = clamp(prevBbox.h * 2.45, 0.24, 0.84);

  const crop1 = buildPixelSquareCrop(predCx, predCy, tightH, srcW, srcH);
  const hit1 = runMediaPipeOnCrop(landmarker, sourceEl, srcW, srcH, crop1, 320);

  const isTemporallyConsistent = (hit) => {
    if (!hit?.bbox) return false;
    const dist = Math.hypot(hit.bbox.cx - predCx, hit.bbox.cy - predCy);
    const maxJump = Math.max(0.24, prevBbox.h * 1.9);
    const sizeRatio = hit.bbox.h / Math.max(0.05, prevBbox.h);
    return dist <= maxJump && sizeRatio >= 0.42 && sizeRatio <= 2.45;
  };

  if (hit1 && isTemporallyConsistent(hit1) && hit1.confidence >= 0.46) {
    return hit1;
  }

  // Fallback wider crop around predicted spot (handles quick whip turns or fast camera pans)
  const wideH = clamp(tightH * 1.48, 0.38, 0.95);
  const crop2 = buildPixelSquareCrop(predCx, predCy, wideH, srcW, srcH);
  const hit2 = runMediaPipeOnCrop(landmarker, sourceEl, srcW, srcH, crop2, 320);
  if (hit2 && isTemporallyConsistent(hit2)) {
    return hit2;
  }

  // Last resort: re-run discovery only if allowed (and still reject teleports to distant spectators if possible)
  if (allowRediscover) {
    const redisc = discoverRiderInFrame(landmarker, sourceEl, srcW, srcH, { x: predCx, y: predCy });
    if (redisc && (!hit1 || redisc.confidence > hit1.confidence)) {
      return redisc;
    }
  }
  return hit1 && isTemporallyConsistent(hit1) ? hit1 : null;
}

/**
 * Interactive Tap-to-Lock Rider: user tapped normalized (tapX, tapY) directly on themselves.
 * Tries 3 nested pixel-square crops centered at the tap point and picks the closest confident human!
 */
export function detectRiderAtTapPoint(landmarker, sourceEl, srcW, srcH, tapX, tapY) {
  if (!landmarker) return null;
  let best = null;
  let bestRank = -Infinity;

  for (const scaleH of [0.30, 0.46, 0.72]) {
    const crop = buildPixelSquareCrop(tapX, tapY, scaleH, srcW, srcH);
    const hit = runMediaPipeOnCrop(landmarker, sourceEl, srcW, srcH, crop, 320);
    if (!hit?.bbox) continue;
    const dist = Math.hypot(hit.bbox.cx - tapX, hit.bbox.cy - tapY);
    const rank = hit.confidence - dist * 1.35;
    if (rank > bestRank) {
      bestRank = rank;
      best = hit;
    }
  }

  // One tight refinement pass centered directly on the locked rider
  if (best && best.bbox && best.bodyHeight < 0.52) {
    const tight = buildPixelSquareCrop(
      best.bbox.cx,
      best.bbox.cy,
      clamp(best.bodyHeight * 2.35, 0.24, 0.8),
      srcW,
      srcH
    );
    const ref = runMediaPipeOnCrop(landmarker, sourceEl, srcW, srcH, tight, 320);
    if (ref && ref.confidence >= best.confidence - 0.05) {
      return ref;
    }
  }

  return best;
}

/**
 * Fill short 1..2 frame occlusions via linear landmark interpolation (explicitly tagged
 * source='interpolated') and compute a silky-smooth Virtual Gimbal follow-zoom box `camBox`
 * for every frame so the rider stays centered at ~62% of stage height!
 */
export function smoothTrackAndCameraBoxes(frames) {
  const n = frames.length;
  if (!n) return frames;

  // 1) Interpolate brief 1..2 frame gaps cleanly between locked detections
  for (let i = 0; i < n; i++) {
    if (frames[i].detected && frames[i].lm) continue;
    let prev = -1;
    let next = -1;
    for (let p = i - 1; p >= Math.max(0, i - 2); p--) {
      if (frames[p].detected && frames[p].lm) {
        prev = p;
        break;
      }
    }
    for (let q = i + 1; q <= Math.min(n - 1, i + 2); q++) {
      if (frames[q].detected && frames[q].lm) {
        next = q;
        break;
      }
    }
    if (prev >= 0 && next >= 0 && next - prev <= 3) {
      const alpha = (i - prev) / (next - prev);
      const lmA = frames[prev].lm;
      const lmB = frames[next].lm;
      const interp = {};
      for (const key of Object.keys(lmA)) {
        const a = lmA[key];
        const b = lmB[key] || a;
        interp[key] = {
          x: Number((a.x + (b.x - a.x) * alpha).toFixed(4)),
          y: Number((a.y + (b.y - a.y) * alpha).toFixed(4)),
          z: Number((a.z + (b.z - a.z) * alpha).toFixed(4)),
          v: Number((Math.min(a.v, b.v) * 0.72).toFixed(3))
        };
      }
      const ev = evaluateFrameConfidence(interp);
      frames[i] = {
        ...frames[i],
        lm: interp,
        source: 'interpolated',
        detected: true,
        confidence: ev.confidence,
        upperVis: ev.upperVis,
        lowerVis: ev.lowerVis,
        fullBodyInFrame: ev.fullBodyInFrame,
        bodyHeight: ev.bodyHeight,
        bbox: ev.bbox
      };
    }
  }

  // 2) Build raw virtual gimbal targets { cx, cy, h } for every frame
  const rawTargets = new Array(n).fill(null);
  let lastValid = null;
  for (let i = 0; i < n; i++) {
    if (frames[i].detected && frames[i].bbox) {
      lastValid = {
        cx: frames[i].bbox.cx,
        cy: frames[i].bbox.cy,
        h: Math.max(0.12, frames[i].bbox.h)
      };
      rawTargets[i] = { ...lastValid };
    } else if (lastValid) {
      rawTargets[i] = { ...lastValid };
    }
  }
  // Backfill leading undetected frames from first valid detection
  const firstValid = rawTargets.find(Boolean) || { cx: 0.5, cy: 0.55, h: 0.45 };
  for (let i = 0; i < n; i++) {
    if (!rawTargets[i]) rawTargets[i] = { ...firstValid };
  }

  // 3) Gaussian temporal smooth for buttery DJI-gimbal follow zoom (no jerky zoom jumps!)
  const kernel = [0.10, 0.22, 0.36, 0.22, 0.10];
  for (let i = 0; i < n; i++) {
    let scx = 0;
    let scy = 0;
    let sh = 0;
    for (let k = -2; k <= 2; k++) {
      const t = rawTargets[clamp(i + k, 0, n - 1)];
      const w = kernel[k + 2];
      scx += t.cx * w;
      scy += t.cy * w;
      sh += t.h * w;
    }
    // Zoom window height = ~1.68x rider height so rider comfortably occupies ~60%..65% of stage height!
    const zoomH = clamp(sh * 1.68, 0.26, 1.0);
    frames[i].camBox = {
      cx: Number(scx.toFixed(4)),
      cy: Number(scy.toFixed(4)),
      zoomH: Number(zoomH.toFixed(4))
    };
  }

  return frames;
}
