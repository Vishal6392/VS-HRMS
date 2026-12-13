export const APK_DOWNLOAD_URL = '/downloads/GridNest-HRMS.apk';

/**
 * Detect whether the app is already running as an installed PWA / TWA APK
 * and identify iOS vs Android browsers cleanly.
 */
export const getDeviceAppEnvironment = () => {
  if (typeof window === 'undefined') {
    return { isStandalone: false, isIos: false, isAndroid: false };
  }

  const isStandalone = Boolean(
    window.matchMedia?.('(display-mode: standalone)')?.matches ||
      window.navigator?.standalone === true ||
      document.referrer?.startsWith('android-app://')
  );

  const ua = navigator.userAgent || '';
  const isIos = /iPad|iPhone|iPod/.test(ua) && !window.MSStream;
  const isAndroid = /Android/i.test(ua);

  return { isStandalone, isIos, isAndroid };
};
