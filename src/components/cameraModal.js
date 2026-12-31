import { detectEnvironment } from '../core/env.js';
import { rhythmAudio } from '../core/rhythmAudio.js';
import { ICONS } from './icons.js';

function getSkiGuideSvg(angle = 'front') {
  if (angle === 'side') {
    return `
      <svg class="camera-guide-svg" viewBox="0 0 360 450" fill="none" xmlns="http://www.w3.org/2000/svg">
        <path d="M22 46V22H46M314 22H338V46M22 404V428H46M314 428H338V404" stroke="#38BDF8" stroke-width="2.5" stroke-linecap="round"/>
        <!-- Slope ground line -->
        <line x1="28" y1="364" x2="332" y2="392" stroke="rgba(255,255,255,0.58)" stroke-width="1.6" stroke-dasharray="6 5"/>
        <!-- Parallel shin & spine reference lines -->
        <line x1="158" y1="364" x2="182" y2="292" stroke="#FF5A1F" stroke-width="2.4" stroke-dasharray="5 4"/>
        <line x1="152" y1="244" x2="186" y2="160" stroke="#38BDF8" stroke-width="2.4" stroke-dasharray="5 4"/>
        <!-- COM vertical plumb -->
        <line x1="176" y1="184" x2="176" y2="376" stroke="rgba(56,189,248,0.52)" stroke-width="1.5" stroke-dasharray="4 4"/>
        <!-- Head target -->
        <circle cx="196" cy="134" r="21" stroke="#38BDF8" stroke-width="2" stroke-dasharray="5 4"/>
        <text x="180" y="40" text-anchor="middle" fill="#FFFFFF" font-size="13" font-weight="800">侧面横拍 (Side) · 查坐后座与小腿顶鞋舌</text>
        <text x="180" y="414" text-anchor="middle" fill="rgba(255,255,255,0.82)" font-size="11">雪友站雪道旁 5~8 米横移跟拍 · 头盔到雪鞋完整入镜</text>
      </svg>
    `;
  }
  if (angle === 'back') {
    return `
      <svg class="camera-guide-svg" viewBox="0 0 360 450" fill="none" xmlns="http://www.w3.org/2000/svg">
        <path d="M22 46V22H46M314 22H338V46M22 404V428H46M314 428H338V404" stroke="#38BDF8" stroke-width="2.5" stroke-linecap="round"/>
        <!-- Fall line center corridor -->
        <line x1="180" y1="74" x2="180" y2="386" stroke="rgba(56,189,248,0.45)" stroke-width="1.5" stroke-dasharray="6 5"/>
        <!-- Parallel ski rails hint -->
        <line x1="152" y1="305" x2="136" y2="382" stroke="#FF5A1F" stroke-width="2.2" stroke-dasharray="5 4"/>
        <line x1="208" y1="305" x2="192" y2="382" stroke="#FF5A1F" stroke-width="2.2" stroke-dasharray="5 4"/>
        <!-- Level shoulder bar -->
        <line x1="136" y1="186" x2="224" y2="186" stroke="#38BDF8" stroke-width="2.2" stroke-dasharray="5 4"/>
        <circle cx="180" cy="144" r="20" stroke="#38BDF8" stroke-width="2" stroke-dasharray="5 4"/>
        <text x="180" y="40" text-anchor="middle" fill="#FFFFFF" font-size="13" font-weight="800">背面跟拍 (Back) · 查换刃重心与双腿平行</text>
        <text x="180" y="414" text-anchor="middle" fill="rgba(255,255,255,0.82)" font-size="11">距雪友正后方约 6~8 米跟滑拍摄 · 录 1~2 个完整左右弯</text>
      </svg>
    `;
  }
  return `
    <svg class="camera-guide-svg" viewBox="0 0 360 450" fill="none" xmlns="http://www.w3.org/2000/svg">
      <path d="M22 46V22H46M314 22H338V46M22 404V428H46M314 428H338V404" stroke="#38BDF8" stroke-width="2.5" stroke-linecap="round"/>
      <!-- C-shape angulation guide -->
      <path d="M192 146 L176 240 L214 368" stroke="#FF5A1F" stroke-width="2.4" stroke-dasharray="5 4" stroke-linecap="round"/>
      <!-- Shoulder level line -->
      <line x1="138" y1="176" x2="230" y2="176" stroke="#38BDF8" stroke-width="2" stroke-dasharray="5 4"/>
      <!-- Head target -->
      <circle cx="184" cy="134" r="20" stroke="#38BDF8" stroke-width="2" stroke-dasharray="5 4"/>
      <!-- Ground line -->
      <line x1="42" y1="376" x2="318" y2="376" stroke="rgba(255,255,255,0.52)" stroke-width="1.5" stroke-dasharray="6 5"/>
      <text x="180" y="40" text-anchor="middle" fill="#FFFFFF" font-size="13" font-weight="800">正面迎拍 (Front) · 查顶胯反弓与外脚施压</text>
      <text x="180" y="414" text-anchor="middle" fill="rgba(255,255,255,0.82)" font-size="11">停在弯下安全处迎面拍摄 · 清晰收入 1~2 个完整转弯</text>
    </svg>
  `;
}

/**
 * Live WebRTC 3-angle ski alignment camera modal (侧面 / 正面 / 背面)
 * with hands-free countdown (0s/3s/5s), auto-stop (8s), and resilient
 * MediaRecorder + native phone camera/album fallback.
 */
export function openSkiCameraModal({
  initialAngle = 'front',
  onCaptureVideo,
  onFallbackDemo
}) {
  const env = detectEnvironment();
  let guideAngle = ['side', 'front', 'back'].includes(initialAngle) ? initialAngle : 'front';
  let facingMode = 'environment';
  let delaySec = 0; // On ski slopes buddies usually film immediately; 3s/5s optional for solo tripod
  let autoStopSec = 8;
  let stream = null;
  let mediaRecorder = null;
  let chunks = [];
  let state = 'idle'; // 'idle' | 'countdown' | 'recording'
  let countdownVal = 0;
  let recSeconds = 0;
  let timerId = null;

  const backdrop = document.createElement('div');
  backdrop.className = 'modal-backdrop';
  backdrop.id = 'ski-camera-modal';

  backdrop.innerHTML = `
    <div class="modal-panel stack-md">
      <div class="row-between">
        <div>
          <strong style="font-size:var(--text-lg);">🎥 三视角对位录像 · 雪道实拍</strong>
          <div style="font-size:12px;color:var(--ink-muted);">切换侧面/正面/背面参考框线，录 1~2 个完整转弯即可</div>
        </div>
        <button type="button" class="btn btn-secondary btn-sm" id="cam-close">关闭</button>
      </div>

      <div class="row-between" id="cam-top-opts" style="flex-wrap:wrap;gap:8px;">
        <div class="segmented" id="cam-angle-seg">
          <button type="button" data-gangle="side" class="${guideAngle === 'side' ? 'active' : ''}">侧面框线</button>
          <button type="button" data-gangle="front" class="${guideAngle === 'front' ? 'active' : ''}">正面框线</button>
          <button type="button" data-gangle="back" class="${guideAngle === 'back' ? 'active' : ''}">背面框线</button>
        </div>
        <div class="row-wrap">
          <div class="segmented" id="cam-delay-seg" title="开录前倒计时">
            <button type="button" data-delay="0" class="${delaySec === 0 ? 'active' : ''}">立即</button>
            <button type="button" data-delay="3" class="${delaySec === 3 ? 'active' : ''}">3秒</button>
            <button type="button" data-delay="5" class="${delaySec === 5 ? 'active' : ''}">5秒</button>
          </div>
          <button type="button" class="btn btn-secondary btn-sm" id="cam-flip-btn" title="切换前后摄像头">
            <span style="width:15px;height:15px;display:inline-flex;">${ICONS.flip}</span>
          </button>
        </div>
      </div>

      <div class="camera-stage" id="cam-stage">
        <video id="cam-video" autoplay playsinline muted></video>
        <div id="cam-guide-layer">${getSkiGuideSvg(guideAngle)}</div>
        <div id="cam-countdown-layer" class="camera-countdown-overlay" style="display:none;"></div>
      </div>

      <p id="cam-status-hint" style="margin:0;font-size:13px;color:var(--ink-secondary);text-align:center;">
        录 4~8 秒完整转弯即可（自动在 ${autoStopSec} 秒结束并开始 AI 33关节骨骼分析）
      </p>

      <div class="stack-sm" id="cam-live-controls">
        <button type="button" class="btn btn-signal btn-block" id="cam-record-btn">
          <span style="width:18px;height:18px;display:inline-flex;">${ICONS.video}</span>
          <span id="cam-record-label">${delaySec > 0 ? `${delaySec} 秒倒计时开录` : '开始录像'}</span>
        </button>
      </div>

      <div class="stack-sm" id="cam-fallback-controls" style="display:none;">
        <label for="cam-fallback-file" class="btn btn-primary btn-block file-tile-label" style="overflow:hidden;">
          <input type="file" id="cam-fallback-file" accept="video/*" class="file-overlay-input" />
          <span>📱 改用手机系统相机录像 / 从相册选视频</span>
        </label>
        <button type="button" class="btn btn-outline btn-block btn-sm" id="cam-fallback-demo">
          先用真实雪道示范测试完整三视角分析
        </button>
      </div>
    </div>
  `;

  document.body.appendChild(backdrop);

  const stageEl = backdrop.querySelector('#cam-stage');
  const topOpts = backdrop.querySelector('#cam-top-opts');
  const videoEl = backdrop.querySelector('#cam-video');
  const guideLayer = backdrop.querySelector('#cam-guide-layer');
  const countdownLayer = backdrop.querySelector('#cam-countdown-layer');
  const hintEl = backdrop.querySelector('#cam-status-hint');
  const liveControls = backdrop.querySelector('#cam-live-controls');
  const fallbackControls = backdrop.querySelector('#cam-fallback-controls');
  const recordBtn = backdrop.querySelector('#cam-record-btn');
  const recordLabel = backdrop.querySelector('#cam-record-label');

  const clearTimers = () => {
    if (timerId) {
      clearInterval(timerId);
      timerId = null;
    }
  };

  const stopStream = () => {
    if (stream) {
      stream.getTracks().forEach((t) => t.stop());
      stream = null;
    }
  };

  const cleanup = () => {
    clearTimers();
    if (mediaRecorder && mediaRecorder.state !== 'inactive') {
      try {
        mediaRecorder.ondataavailable = null;
        mediaRecorder.onstop = null;
        mediaRecorder.stop();
      } catch {}
    }
    stopStream();
    backdrop.remove();
  };

  const showFallback = (msg) => {
    clearTimers();
    state = 'idle';
    if (countdownLayer) countdownLayer.style.display = 'none';
    if (stageEl) stageEl.style.display = 'none';
    if (topOpts) topOpts.style.display = 'none';
    if (liveControls) liveControls.style.display = 'none';
    if (fallbackControls) fallbackControls.style.display = 'flex';
    if (hintEl) hintEl.innerHTML = msg;
  };

  const startCamera = () => {
    stopStream();
    if (recordLabel) recordLabel.textContent = '正在启动摄像头…';
    if (env.isIframe) {
      showFallback('<strong>当前在内嵌预览窗口中</strong>，浏览器限制了预览框的实时摄像头权限。<br/>请直接从相册选视频，或在手机 HTTPS 独立浏览器打开使用实时对位相机！');
      return;
    }
    if (!env.isSecureContext) {
      showFallback('<strong>当前不是 HTTPS 安全链接</strong>，手机浏览器仅允许在 HTTPS 下开启实时相机。<br/>请先改用系统录像/相册选视频，或通过 GitHub Pages HTTPS 打开。');
      return;
    }
    if (!env.hasGetUserMedia) {
      showFallback('当前浏览器暂不支持网页实时录像，请点下方按钮调用系统相机或从相册选视频：');
      return;
    }

    const openStream = () =>
      navigator.mediaDevices
        .getUserMedia({
          video: {
            facingMode: { ideal: facingMode },
            width: { ideal: 960 },
            height: { ideal: 720 },
            frameRate: { ideal: 30 }
          },
          audio: false
        })
        .catch(() =>
          navigator.mediaDevices.getUserMedia({
            video: { facingMode: { ideal: facingMode } },
            audio: false
          })
        );

    openStream()
      .then((s) => {
        stream = s;
        videoEl.srcObject = s;
        videoEl.play?.().catch(() => {});
        if (recordLabel) {
          recordLabel.textContent = delaySec > 0 ? `${delaySec} 秒倒计时开录` : '开始录像';
        }
      })
      .catch((err) => {
        const denied = err?.name === 'NotAllowedError' || err?.name === 'PermissionDeniedError';
        showFallback(
          denied
            ? '未获得相机权限（可在浏览器地址栏左侧重新允许）。您也可以直接从相册选视频分析：'
            : '当前设备未检测到可用摄像头。请直接从相册选视频，或先用内置真实雪道示范体验完整流程：'
        );
      });
  };

  const beginActualRecording = () => {
    if (!stream) {
      if (hintEl) hintEl.textContent = '摄像头仍在启动中，请稍候 1 秒后再试…';
      return;
    }
    if (typeof MediaRecorder === 'undefined') {
      showFallback('当前手机浏览器不支持网页内直接录屏，请点下方按钮调用手机系统录像（拍完自动导入分析）：');
      return;
    }

    chunks = [];
    recSeconds = 0;

    const candidates = ['video/mp4', 'video/webm;codecs=vp8', 'video/webm', ''];
    let created = null;
    for (const mime of candidates) {
      if (mime && typeof MediaRecorder.isTypeSupported === 'function' && !MediaRecorder.isTypeSupported(mime)) {
        continue;
      }
      try {
        created = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
        break;
      } catch {}
    }

    if (!created) {
      showFallback('当前浏览器录像编码受限，请直接点下方按钮调用手机系统相机录像或从相册选视频：');
      return;
    }

    mediaRecorder = created;
    state = 'recording';

    mediaRecorder.ondataavailable = (e) => {
      if (e.data && e.data.size > 0) chunks.push(e.data);
    };
    mediaRecorder.onerror = () => {
      showFallback('网页录像遇到兼容性问题，请改用下方「手机系统相机录像 / 从相册选视频」：');
    };
    mediaRecorder.onstop = () => {
      const blob = new Blob(chunks, { type: mediaRecorder.mimeType || 'video/mp4' });
      const chosenAngle = guideAngle;
      if (!blob || blob.size < 1024) {
        showFallback('刚才未能录到有效视频画面，建议直接点下方按钮调用手机系统录像或从相册选视频：');
        return;
      }
      cleanup();
      onCaptureVideo?.(blob, chosenAngle);
    };

    try {
      mediaRecorder.start(250);
    } catch {
      try {
        mediaRecorder.start();
      } catch {
        showFallback('无法启动网页录像，请改用下方「手机系统相机录像 / 从相册选视频」：');
        return;
      }
    }

    rhythmAudio.playCountdownTick(true);
    recordBtn.className = 'btn btn-danger-soft btn-block';
    recordLabel.textContent = `● 正在录制 0/${autoStopSec}s · 点此提前结束并分析`;

    timerId = setInterval(() => {
      recSeconds++;
      recordLabel.textContent = `● 正在录制 ${recSeconds}/${autoStopSec}s · 点此提前结束并分析`;
      if (recSeconds >= autoStopSec) {
        clearTimers();
        if (mediaRecorder && mediaRecorder.state !== 'inactive') {
          mediaRecorder.stop();
        }
      }
    }, 1000);
  };

  backdrop.querySelector('#cam-close')?.addEventListener('click', cleanup);
  backdrop.addEventListener('click', (e) => {
    if (e.target === backdrop) cleanup();
  });

  backdrop.querySelectorAll('#cam-angle-seg button').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (state !== 'idle') return;
      guideAngle = btn.dataset.gangle;
      backdrop.querySelectorAll('#cam-angle-seg button').forEach((b) => b.classList.toggle('active', b === btn));
      guideLayer.innerHTML = getSkiGuideSvg(guideAngle);
    });
  });

  backdrop.querySelectorAll('#cam-delay-seg button').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (state !== 'idle') return;
      delaySec = Number(btn.dataset.delay);
      backdrop.querySelectorAll('#cam-delay-seg button').forEach((b) => b.classList.toggle('active', b === btn));
      if (stream) {
        recordLabel.textContent = delaySec > 0 ? `${delaySec} 秒倒计时开录` : '开始录像';
      }
    });
  });

  backdrop.querySelector('#cam-flip-btn')?.addEventListener('click', () => {
    if (state !== 'idle') return;
    facingMode = facingMode === 'environment' ? 'user' : 'environment';
    startCamera();
  });

  recordBtn?.addEventListener('click', () => {
    rhythmAudio.unlock();
    if (state === 'recording') {
      clearTimers();
      if (mediaRecorder && mediaRecorder.state !== 'inactive') {
        mediaRecorder.stop();
      }
      return;
    }
    if (state === 'countdown') {
      clearTimers();
      state = 'idle';
      countdownLayer.style.display = 'none';
      recordBtn.className = 'btn btn-signal btn-block';
      recordLabel.textContent = delaySec > 0 ? `${delaySec} 秒倒计时开录` : '开始录像';
      return;
    }
    if (!stream) {
      if (hintEl) hintEl.textContent = '摄像头正在启动中，请允许权限并稍候 1 秒…';
      return;
    }

    if (delaySec === 0) {
      beginActualRecording();
      return;
    }

    state = 'countdown';
    countdownVal = delaySec;
    countdownLayer.style.display = 'flex';
    countdownLayer.textContent = String(countdownVal);
    rhythmAudio.playCountdownTick(false);
    recordBtn.className = 'btn btn-secondary btn-block';
    recordLabel.textContent = `倒计时 ${countdownVal}s… 点此取消`;

    timerId = setInterval(() => {
      countdownVal--;
      if (countdownVal <= 0) {
        clearTimers();
        countdownLayer.style.display = 'none';
        beginActualRecording();
      } else {
        countdownLayer.textContent = String(countdownVal);
        rhythmAudio.playCountdownTick(false);
        recordLabel.textContent = `倒计时 ${countdownVal}s… 点此取消`;
      }
    }, 1000);
  });

  backdrop.querySelector('#cam-fallback-file')?.addEventListener('change', (e) => {
    const file = e.target.files?.[0];
    try {
      e.target.value = '';
    } catch {}
    if (!file) return;
    const chosenAngle = guideAngle;
    cleanup();
    onCaptureVideo?.(file, chosenAngle);
  });

  backdrop.querySelector('#cam-fallback-demo')?.addEventListener('click', () => {
    cleanup();
    onFallbackDemo?.();
  });

  startCamera();
}
