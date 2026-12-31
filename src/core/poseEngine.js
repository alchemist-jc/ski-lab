import { FilesetResolver, PoseLandmarker } from '@mediapipe/tasks-vision';

/**
 * Local Offline MediaPipe Pose Landmarker Engine (33 keypoints) for Alpine Skiing.
 * Loads WASM and pose_landmarker_lite.task strictly from ./mediapipe/ so the PWA
 * runs 100% offline on ski mountains and in Mainland China without VPN or external CDN calls.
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

export const SKI_SKELETON_EDGES = [
  // Torso & shoulders
  [POSE_IDX.LEFT_SHOULDER, POSE_IDX.RIGHT_SHOULDER],
  [POSE_IDX.LEFT_SHOULDER, POSE_IDX.LEFT_HIP],
  [POSE_IDX.RIGHT_SHOULDER, POSE_IDX.RIGHT_HIP],
  [POSE_IDX.LEFT_HIP, POSE_IDX.RIGHT_HIP],
  // Arms & poles posture
  [POSE_IDX.LEFT_SHOULDER, POSE_IDX.LEFT_ELBOW],
  [POSE_IDX.LEFT_ELBOW, POSE_IDX.LEFT_WRIST],
  [POSE_IDX.RIGHT_SHOULDER, POSE_IDX.RIGHT_ELBOW],
  [POSE_IDX.RIGHT_ELBOW, POSE_IDX.RIGHT_WRIST],
  // Lower body (critical for leg press, hip angulation, parallel shins)
  [POSE_IDX.LEFT_HIP, POSE_IDX.LEFT_KNEE],
  [POSE_IDX.LEFT_KNEE, POSE_IDX.LEFT_ANKLE],
  [POSE_IDX.RIGHT_HIP, POSE_IDX.RIGHT_KNEE],
  [POSE_IDX.RIGHT_KNEE, POSE_IDX.RIGHT_ANKLE],
  // Ski boot / foot base
  [POSE_IDX.LEFT_ANKLE, POSE_IDX.LEFT_HEEL],
  [POSE_IDX.LEFT_ANKLE, POSE_IDX.LEFT_FOOT],
  [POSE_IDX.LEFT_HEEL, POSE_IDX.LEFT_FOOT],
  [POSE_IDX.RIGHT_ANKLE, POSE_IDX.RIGHT_HEEL],
  [POSE_IDX.RIGHT_ANKLE, POSE_IDX.RIGHT_FOOT],
  [POSE_IDX.RIGHT_HEEL, POSE_IDX.RIGHT_FOOT]
];

export const KEY_SKI_JOINTS = [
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
  { idx: POSE_IDX.RIGHT_ANKLE, name: '右踝' },
  { idx: POSE_IDX.LEFT_FOOT, name: '左足尖' },
  { idx: POSE_IDX.RIGHT_FOOT, name: '右足尖' }
];

let landmarkerInstance = null;
let initPromise = null;
let engineMode = 'idle'; // 'idle' | 'loading' | 'mediapipe-gpu' | 'mediapipe-cpu' | 'fallback-silhouette'
let engineError = null;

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
    // iOS Safari WebGL delegate frequently stalls or throws shader errors; CPU WASM is fast and rock-solid on Apple Silicon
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
              minPoseDetectionConfidence: 0.3,
              minPosePresenceConfidence: 0.3,
              minTrackingConfidence: 0.3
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
    engineMode = 'fallback-silhouette';
    return { landmarker: null, mode: engineMode };
  })();

  return initPromise;
}

export function compactLandmarks(rawLandmarks) {
  if (!Array.isArray(rawLandmarks) || rawLandmarks.length < 29) return null;
  const keep = [0, 7, 8, 11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32];
  const out = {};
  for (const idx of keep) {
    const p = rawLandmarks[idx];
    if (!p) continue;
    out[idx] = {
      x: Number(p.x.toFixed(4)),
      y: Number(p.y.toFixed(4)),
      z: Number((p.z || 0).toFixed(4)),
      v: Number((p.visibility ?? 0.5).toFixed(3))
    };
  }
  return out;
}

/**
 * Compute per-frame ski landmark confidence (0..1) and framing checks.
 * Skiing places higher biomechanical weight on hips, knees, and ankles.
 */
export function evaluateFrameConfidence(lm) {
  if (!lm) {
    return {
      confidence: 0,
      upperVis: 0,
      lowerVis: 0,
      fullBodyInFrame: false,
      bodyHeight: 0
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

  const upperVis = upperIds.reduce((s, id) => s + visOf(id), 0) / upperIds.length;
  const lowerVis = lowerIds.reduce((s, id) => s + visOf(id), 0) / lowerIds.length;
  const confidence = Number((lowerVis * 0.56 + upperVis * 0.44).toFixed(3));

  const headY = lm[POSE_IDX.NOSE]?.y ?? 0.2;
  const ankleY = ((lm[POSE_IDX.LEFT_ANKLE]?.y ?? 0.85) + (lm[POSE_IDX.RIGHT_ANKLE]?.y ?? 0.85)) * 0.5;
  const bodyHeight = Math.max(0.05, ankleY - headY);
  const fullBodyInFrame =
    headY > 0.015 &&
    ankleY < 0.985 &&
    bodyHeight >= 0.16 &&
    Math.max(visOf(POSE_IDX.LEFT_ANKLE), visOf(POSE_IDX.RIGHT_ANKLE)) >= 0.22;

  return {
    confidence,
    upperVis: Number(upperVis.toFixed(3)),
    lowerVis: Number(lowerVis.toFixed(3)),
    fullBodyInFrame,
    bodyHeight: Number(bodyHeight.toFixed(4))
  };
}

/**
 * Fallback silhouette/contrast estimator for snowy scenes when WASM MediaPipe is unavailable
 * or a frame is momentarily obscured by heavy snow spray.
 * Transparently marks low confidence so the UI audit banner flags it honestly.
 */
export function estimateFallbackLandmarks(canvas, prevGray = null) {
  const w = 96;
  const h = 128;
  const tmp = document.createElement('canvas');
  tmp.width = w;
  tmp.height = h;
  const ctx = tmp.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(canvas, 0, 0, w, h);
  const data = ctx.getImageData(0, 0, w, h).data;
  const gray = new Float32Array(w * h);

  let darkX = 0;
  let darkY = 0;
  let darkW = 0;
  let motionX = 0;
  let motionY = 0;
  let motionW = 0;

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const p = y * w + x;
      const idx = p * 4;
      const lum = 0.299 * data[idx] + 0.587 * data[idx + 1] + 0.114 * data[idx + 2];
      gray[p] = lum;
      if (x > w * 0.12 && x < w * 0.88 && y > h * 0.12 && y < h * 0.92) {
        // Skier clothing contrasts sharply darker than bright white snow
        const wDark = Math.max(0, 155 - lum);
        if (wDark > 22) {
          darkX += (x / w) * wDark;
          darkY += (y / h) * wDark;
          darkW += wDark;
        }
        if (prevGray) {
          const diff = Math.abs(lum - prevGray[p]);
          if (diff > 14) {
            motionX += (x / w) * diff;
            motionY += (y / h) * diff;
            motionW += diff;
          }
        }
      }
    }
  }

  const cx = darkW > 0 ? darkX / darkW : 0.5;
  const cy = darkW > 0 ? darkY / darkW : 0.52;
  const mx = motionW > 450 ? motionX / motionW : cx;
  const lean = Math.max(-0.08, Math.min(0.08, (mx - cx) * 0.6));
  const v = 0.42;

  const lm = {
    [POSE_IDX.NOSE]: { x: cx + lean * 0.4, y: Math.max(0.14, cy - 0.19), z: 0, v },
    [POSE_IDX.LEFT_EAR]: { x: cx + lean * 0.4 + 0.02, y: Math.max(0.14, cy - 0.19), z: 0, v },
    [POSE_IDX.RIGHT_EAR]: { x: cx + lean * 0.4 - 0.02, y: Math.max(0.14, cy - 0.19), z: 0, v },
    [POSE_IDX.LEFT_SHOULDER]: { x: cx + lean * 0.4 + 0.06, y: cy - 0.11, z: 0, v },
    [POSE_IDX.RIGHT_SHOULDER]: { x: cx + lean * 0.4 - 0.06, y: cy - 0.11, z: 0, v },
    [POSE_IDX.LEFT_ELBOW]: { x: cx + lean * 0.5 + 0.1, y: cy - 0.02, z: 0, v },
    [POSE_IDX.RIGHT_ELBOW]: { x: cx + lean * 0.5 - 0.1, y: cy - 0.02, z: 0, v },
    [POSE_IDX.LEFT_WRIST]: { x: cx + lean * 0.5 + 0.13, y: cy + 0.02, z: 0, v: 0.4 },
    [POSE_IDX.RIGHT_WRIST]: { x: cx + lean * 0.5 - 0.13, y: cy + 0.02, z: 0, v: 0.4 },
    [POSE_IDX.LEFT_HIP]: { x: cx + lean + 0.045, y: cy + 0.03, z: 0, v },
    [POSE_IDX.RIGHT_HIP]: { x: cx + lean - 0.045, y: cy + 0.03, z: 0, v },
    [POSE_IDX.LEFT_KNEE]: { x: cx + lean * 0.6 + 0.05, y: cy + 0.15, z: 0, v },
    [POSE_IDX.RIGHT_KNEE]: { x: cx + lean * 0.6 - 0.05, y: cy + 0.15, z: 0, v },
    [POSE_IDX.LEFT_ANKLE]: { x: cx + 0.05, y: Math.min(0.92, cy + 0.27), z: 0, v },
    [POSE_IDX.RIGHT_ANKLE]: { x: cx - 0.05, y: Math.min(0.92, cy + 0.27), z: 0, v },
    [POSE_IDX.LEFT_HEEL]: { x: cx + 0.05, y: Math.min(0.94, cy + 0.285), z: 0, v: 0.35 },
    [POSE_IDX.RIGHT_HEEL]: { x: cx - 0.05, y: Math.min(0.94, cy + 0.285), z: 0, v: 0.35 },
    [POSE_IDX.LEFT_FOOT]: { x: cx + 0.065, y: Math.min(0.95, cy + 0.29), z: 0, v: 0.35 },
    [POSE_IDX.RIGHT_FOOT]: { x: cx - 0.035, y: Math.min(0.95, cy + 0.29), z: 0, v: 0.35 }
  };

  return { lm, gray };
}

export function detectPoseOnCanvas(landmarker, canvas, prevGray = null) {
  if (landmarker) {
    try {
      const res = landmarker.detect(canvas);
      const raw = res?.landmarks?.[0];
      if (raw && raw.length >= 29) {
        const lm = compactLandmarks(raw);
        const evalMeta = evaluateFrameConfidence(lm);
        return {
          lm,
          source: engineMode,
          ...evalMeta,
          gray: prevGray
        };
      }
    } catch (err) {
      console.warn('MediaPipe frame detect failed, falling back:', err);
    }
  }

  const fb = estimateFallbackLandmarks(canvas, prevGray);
  const evalMeta = evaluateFrameConfidence(fb.lm);
  return {
    lm: fb.lm,
    source: 'fallback-silhouette',
    ...evalMeta,
    gray: fb.gray
  };
}
