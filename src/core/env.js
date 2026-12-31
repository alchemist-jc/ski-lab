/**
 * Runtime environment detector tailored for iOS Safari, Android Chrome/WeChat,
 * installed Standalone PWA, HTTPS secure context, and embedded iframe previews.
 */
export function detectEnvironment() {
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent || '' : '';
  const isIframe = (() => {
    try {
      return window.self !== window.top;
    } catch {
      return true;
    }
  })();

  const isSecureContext = Boolean(typeof window !== 'undefined' && window.isSecureContext);
  const isWeChat = /MicroMessenger/i.test(ua);
  const isIOS = /iPhone|iPad|iPod/i.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const isAndroid = /Android/i.test(ua);
  const isMobile = isIOS || isAndroid || /Mobile/i.test(ua);
  const isStandalonePWA =
    Boolean(window.matchMedia?.('(display-mode: standalone)').matches) ||
    Boolean(window.navigator?.standalone);

  const hasGetUserMedia = Boolean(
    isSecureContext && navigator.mediaDevices && typeof navigator.mediaDevices.getUserMedia === 'function'
  );
  const hasMediaRecorder = typeof window !== 'undefined' && typeof window.MediaRecorder === 'function';
  const hasIndexedDB = typeof window !== 'undefined' && 'indexedDB' in window;
  const hasWebAudio = typeof window !== 'undefined' && Boolean(window.AudioContext || window.webkitAudioContext);
  const hasWebGL = (() => {
    try {
      const c = document.createElement('canvas');
      return Boolean(c.getContext('webgl2') || c.getContext('webgl'));
    } catch {
      return false;
    }
  })();

  let envName = '桌面浏览器';
  if (isIframe) envName = '内嵌预览窗口';
  else if (isWeChat) envName = '微信内置浏览器';
  else if (isStandalonePWA) envName = isIOS ? 'iPhone 独立 PWA' : '安卓独立 PWA';
  else if (isAndroid) envName = '安卓手机浏览器';
  else if (isIOS) envName = 'iPhone Safari';

  const warnings = [];
  if (isWeChat) {
    warnings.push({
      level: 'warn',
      title: '当前在微信内置浏览器中打开',
      detail: '可以直接上传相册滑雪视频分析，但无法安装到手机桌面。点右上角「···」→「在默认浏览器中打开」，即可一键装到主屏幕在雪场离线使用！'
    });
  } else if (!isSecureContext && !isIframe) {
    warnings.push({
      level: 'warn',
      title: '当前为普通 HTTP 链接',
      detail: '实时对位录像需要 HTTPS 安全环境；您仍可直接从手机相册选视频分析，或访问 GitHub Pages HTTPS 网址开启完整 PWA 体验。'
    });
  }

  return {
    envName,
    isIframe,
    isSecureContext,
    isWeChat,
    isIOS,
    isAndroid,
    isMobile,
    isStandalonePWA,
    hasGetUserMedia,
    hasMediaRecorder,
    hasIndexedDB,
    hasWebAudio,
    hasWebGL,
    warnings
  };
}
