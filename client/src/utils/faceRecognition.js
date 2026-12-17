export const FACE_MATCH_THRESHOLD = 0.54;

let faceApiModulePromise = null;
let modelsLoadedPromise = null;

/**
 * Dynamically load @vladmandic/face-api only when Face Lock is enabled and opened,
 * so normal pages and slow connections download zero extra ML bundle upfront.
 */
export const loadFaceApi = async () => {
  if (!faceApiModulePromise) {
    faceApiModulePromise = import('@vladmandic/face-api');
  }
  return faceApiModulePromise;
};

/**
 * Load lightweight quantized tiny detector + 68-point tiny landmarks + face recognition net
 * from /face-models (cached by Service Worker after first visit).
 */
export const ensureFaceModelsLoaded = async () => {
  const faceapi = await loadFaceApi();
  if (!modelsLoadedPromise) {
    const modelBase = '/face-models';
    modelsLoadedPromise = Promise.all([
      faceapi.nets.tinyFaceDetector.loadFromUri(modelBase),
      faceapi.nets.faceLandmark68TinyNet.loadFromUri(modelBase),
      faceapi.nets.faceRecognitionNet.loadFromUri(modelBase),
    ]).catch((err) => {
      modelsLoadedPromise = null;
      throw err;
    });
  }
  await modelsLoadedPromise;
  return faceapi;
};

const ptDist = (a, b) => Math.hypot((a?.x || 0) - (b?.x || 0), (a?.y || 0) - (b?.y || 0));

/**
 * Compute Eye Aspect Ratio (EAR) from 6 landmark points of an eye.
 * Typical open eye EAR ~ 0.27-0.36; closed/blinking eye dips below ~0.22.
 */
const singleEyeAspectRatio = (pts) => {
  if (!pts || pts.length < 6) return 0.3;
  const v1 = ptDist(pts[1], pts[5]);
  const v2 = ptDist(pts[2], pts[4]);
  const h = ptDist(pts[0], pts[3]);
  if (h < 1e-4) return 0.3;
  return (v1 + v2) / (2 * h);
};

export const computeAverageEyeAspectRatio = (landmarks) => {
  const positions = landmarks?.positions;
  if (!positions || positions.length < 48) return null;
  const left = positions.slice(36, 42);
  const right = positions.slice(42, 48);
  return Number(((singleEyeAspectRatio(left) + singleEyeAspectRatio(right)) / 2).toFixed(3));
};

export const computeClientFaceDistance = (a, b) => {
  if (!Array.isArray(a) || !Array.isArray(b) || a.length !== 128 || b.length !== 128) {
    return Infinity;
  }
  let sumSq = 0;
  for (let i = 0; i < 128; i += 1) {
    const diff = Number(a[i]) - Number(b[i]);
    sumSq += diff * diff;
  }
  return Number(Math.sqrt(sumSq).toFixed(4));
};

/**
 * Detect a single face from a live HTMLVideoElement frame and return descriptor + EAR.
 */
export const detectLiveFaceFrame = async (videoEl) => {
  if (!videoEl || videoEl.readyState < 2) {
    return { detected: false };
  }
  const faceapi = await ensureFaceModelsLoaded();
  const options = new faceapi.TinyFaceDetectorOptions({
    inputSize: 224,
    scoreThreshold: 0.48,
  });

  const result = await faceapi
    .detectSingleFace(videoEl, options)
    .withFaceLandmarks(true)
    .withFaceDescriptor();

  if (!result || !result.descriptor) {
    return { detected: false };
  }

  return {
    detected: true,
    descriptor: Array.from(result.descriptor).map((v) => Number(v.toFixed(6))),
    ear: computeAverageEyeAspectRatio(result.landmarks),
    score: Number(result.detection?.score?.toFixed(3) || 0),
  };
};

/**
 * Extract 128-point descriptor + small preview thumbnail from a static Image File in Admin UI.
 */
export const extractFaceFromImageFile = async (file) => {
  const faceapi = await ensureFaceModelsLoaded();
  const dataUrl = await new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Failed to read image file.'));
    reader.readAsDataURL(file);
  });

  const img = await new Promise((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('Invalid image file.'));
    el.src = dataUrl;
  });

  const options = new faceapi.TinyFaceDetectorOptions({
    inputSize: 320,
    scoreThreshold: 0.4,
  });

  const result = await faceapi
    .detectSingleFace(img, options)
    .withFaceLandmarks(true)
    .withFaceDescriptor();

  if (!result || !result.descriptor) {
    throw new Error('No clear front face detected in this photo. Please choose a clear frontal portrait.');
  }

  // Create compact 240px sample thumbnail
  const canvas = document.createElement('canvas');
  const maxDim = 240;
  const scale = Math.min(maxDim / img.width, maxDim / img.height, 1);
  canvas.width = Math.max(1, Math.round(img.width * scale));
  canvas.height = Math.max(1, Math.round(img.height * scale));
  canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);

  return {
    descriptor: Array.from(result.descriptor).map((v) => Number(v.toFixed(6))),
    samplePhoto: canvas.toDataURL('image/jpeg', 0.78),
  };
};
