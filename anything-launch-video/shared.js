export const clamp = (v, min = 0, max = 1) => Math.max(min, Math.min(max, v));
export const lerp = (a, b, t) => a + (b - a) * t;
export const invLerp = (a, b, v) => clamp((v - a) / (b - a));

export const easeOutCubic = (t) => {
  const x = clamp(t);
  return 1 - Math.pow(1 - x, 3);
};

export const easeOutExpo = (t) => {
  const x = clamp(t);
  return x === 1 ? 1 : 1 - Math.pow(2, -10 * x);
};

export const easeInOutCubic = (t) => {
  const x = clamp(t);
  return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
};

export const easeOutBack = (t, s = 1.70158) => {
  const x = clamp(t);
  return 1 + (s + 1) * Math.pow(x - 1, 3) + s * Math.pow(x - 1, 2);
};

/**
 * Deterministic damped spring returning ~0 -> 1.
 * omega: natural frequency (rad/s), zeta: damping ratio (<1 underdamped).
 */
export const spring = (t, omega = 16, zeta = 0.68) => {
  if (t <= 0) return 0;
  if (t > 2.5) return 1;
  if (zeta < 1) {
    const wd = omega * Math.sqrt(1 - zeta * zeta);
    const decay = Math.exp(-zeta * omega * t);
    return 1 - decay * (Math.cos(wd * t) + (zeta / Math.sqrt(1 - zeta * zeta)) * Math.sin(wd * t));
  }
  const decay = Math.exp(-omega * t);
  return 1 - decay * (1 + omega * t);
};

export const segment = (t, start, dur) => clamp((t - start) / dur);

export const typeSlice = (str, progress) => {
  const n = Math.floor(clamp(progress) * str.length);
  return str.slice(0, n);
};

export const preloadAssets = (urls = []) =>
  Promise.all(
    urls.map(
      (src) =>
        new Promise((resolve) => {
          const img = new Image();
          img.onload = () => resolve();
          img.onerror = () => resolve();
          img.src = src;
        })
    )
  );
