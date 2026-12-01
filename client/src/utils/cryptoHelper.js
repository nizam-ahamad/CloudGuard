// client/src/utils/cryptoHelper.js
export async function computeFileSHA256(file) {
  try {
    if (!file || !file.size || file.size === 0) return null;

    const isConstrainedDevice =
      typeof navigator !== 'undefined' &&
      (/Mobi|Android|iPhone|iPad|iPod/i.test(navigator.userAgent || '') ||
        (typeof navigator.deviceMemory === 'number' && navigator.deviceMemory <= 4));

    const FULL_HASH_LIMIT = isConstrainedDevice
      ? 50 * 1024 * 1024   // 50 MB on mobile / low-RAM devices
      : 250 * 1024 * 1024; // 250 MB on desktop

    const targetBlob =
      file.size <= FULL_HASH_LIMIT
        ? file
        : file.slice(0, 10 * 1024 * 1024);

    const arrayBuffer = await targetBlob.arrayBuffer();
    const hashBuffer = await crypto.subtle.digest('SHA-256', arrayBuffer);
    const hashArray = Array.from(new Uint8Array(hashBuffer));
    return hashArray.map((b) => b.toString(16).padStart(2, '0')).join('');
  } catch (err) {
    console.warn('[CloudGuard Security] Client SHA-256 calculation fallback:', err.message);
    return null;
  }
}

export const computeSHA256 = computeFileSHA256;
