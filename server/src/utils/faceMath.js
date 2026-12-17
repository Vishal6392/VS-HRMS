export const FACE_DESCRIPTOR_LENGTH = 128;
export const FACE_MATCH_THRESHOLD = 0.54;

/**
 * Validate a 128-dimension face descriptor vector produced by on-device face recognition.
 */
export const isValidFaceDescriptor = (descriptor) => {
  if (!Array.isArray(descriptor) || descriptor.length !== FACE_DESCRIPTOR_LENGTH) {
    return false;
  }
  let sumSq = 0;
  for (let i = 0; i < FACE_DESCRIPTOR_LENGTH; i += 1) {
    const val = Number(descriptor[i]);
    if (!Number.isFinite(val) || Math.abs(val) > 10) {
      return false;
    }
    sumSq += val * val;
  }
  return sumSq > 0.01;
};

/**
 * Normalize numeric values into a clean Float-array copy.
 */
export const normalizeFaceDescriptor = (descriptor) =>
  Array.isArray(descriptor) ? descriptor.map((v) => Number(v)) : [];

/**
 * Compute Euclidean distance between two 128-dimension face embeddings.
 * O(128) pure arithmetic (~0.01ms, zero ML runtime overhead on server).
 */
export const computeFaceDistance = (enrolledDescriptor, liveDescriptor) => {
  if (!isValidFaceDescriptor(enrolledDescriptor) || !isValidFaceDescriptor(liveDescriptor)) {
    return Infinity;
  }
  let sumSq = 0;
  for (let i = 0; i < FACE_DESCRIPTOR_LENGTH; i += 1) {
    const diff = Number(enrolledDescriptor[i]) - Number(liveDescriptor[i]);
    sumSq += diff * diff;
  }
  return Number(Math.sqrt(sumSq).toFixed(4));
};
