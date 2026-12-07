// Millimetres, degrees and [x, y, z] coordinates. The base lies at z = 0.
export const DEFAULTS = Object.freeze({
  baseShape: 'oval', baseRadius: 1250, baseAspect: 0.78,
  ringShape: 'oval', ringRadius: 1090, ringAspect: 0.74,
  x: 120, y: 0, z: 2450, yaw: 12, tiltX: -17, tiltY: 12, twist: 38,
  count: 48, profile: 'round', diameter: 35, overhang: 650, stockLength: 0,
});

export const LIMITS = Object.freeze({
  baseRadius: [100, 4000], baseAspect: [0.25, 1],
  ringRadius: [100, 4000], ringAspect: [0.25, 1],
  x: [-4000, 4000], y: [-4000, 4000], z: [0, 6000],
  yaw: [-180, 180], tiltX: [-85, 85], tiltY: [-85, 85], twist: [-180, 180],
  count: [3, 180], diameter: [3, 150], overhang: [0, 3000], stockLength: [0, 12000],
});

export function normalizeSettings(input = {}) {
  const settings = { ...DEFAULTS };
  for (const [key, choices] of Object.entries({
    baseShape: ['circle', 'oval'], ringShape: ['circle', 'oval'], profile: ['round', 'slat'],
  })) {
    if (choices.includes(input?.[key])) settings[key] = input[key];
  }
  for (const [key, [min, max]] of Object.entries(LIMITS)) {
    const raw = input?.[key];
    if (typeof raw !== 'number' && (typeof raw !== 'string' || !raw.trim())) continue;
    const value = Number(raw);
    if (Number.isFinite(value)) settings[key] = Math.max(min, Math.min(max, value));
  }
  settings.count = Math.round(settings.count);
  return settings;
}

const TAU = Math.PI * 2;
const radians = angle => angle * Math.PI / 180;

function ringAxes(yaw, tiltX, tiltY) {
  const [a, b, c] = [tiltX, tiltY, yaw].map(radians);
  const [ca, cb, cc] = [Math.cos(a), Math.cos(b), Math.cos(c)];
  const [sa, sb, sc] = [Math.sin(a), Math.sin(b), Math.sin(c)];
  // Rotate about X, then Y, then Z. Columns are local X and Y in world coordinates.
  return [[cc * cb, sc * cb, -sb], [cc * sb * sa - sc * ca, sc * sb * sa + cc * ca, cb * sa]];
}

/** Straight rods between two corresponding anchors, optionally extended beyond the guide.
 * With a fixed stockLength, guide is the desired contact and tip is the actual endpoint.
 */
export function buildStraws(input = {}) {
  const settings = normalizeSettings(input);
  const s = settings;
  const baseY = s.baseRadius * (s.baseShape === 'circle' ? 1 : s.baseAspect);
  const ringY = s.ringRadius * (s.ringShape === 'circle' ? 1 : s.ringAspect);
  const center = [s.x, s.y, s.z];
  const [axisX, axisY] = ringAxes(s.yaw, s.tiltX, s.tiltY);
  const phase = radians(s.twist);
  const straws = [], baseLoop = [], ringLoop = [];
  const bounds = { min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity] };
  function include(point) {
    for (let d = 0; d < 3; d++) {
      bounds.min[d] = Math.min(bounds.min[d], point[d]);
      bounds.max[d] = Math.max(bounds.max[d], point[d]);
    }
  }
  // Use a multiple of count so every attachment is exactly a vertex of its displayed loop.
  const stride = Math.ceil(120 / s.count);
  const sections = stride * s.count;
  for (let i = 0; i < sections; i++) {
    const t = TAU * i / sections;
    const base = [s.baseRadius * Math.cos(t), baseY * Math.sin(t), 0];
    const u = s.ringRadius * Math.cos(t + phase), v = ringY * Math.sin(t + phase);
    const guide = center.map((coord, d) => coord + axisX[d] * u + axisY[d] * v);
    baseLoop.push(base);
    ringLoop.push(guide);
    include(base);
    include(guide);
    if (i % stride !== 0) continue;

    const direction = guide.map((coord, d) => coord - base[d]);
    const reach = Math.hypot(...direction);
    const axisDefined = reach > 1e-8;
    const length = axisDefined ? (s.stockLength || reach + s.overhang) : 0;
    const tip = axisDefined ? base.map((coord, d) => coord + direction[d] * length / reach) : [...base];
    include(tip);
    straws.push({ base, guide, tip, length, reach, fits: axisDefined && length + 1e-8 >= reach, axisDefined });
  }
  return { settings, baseLoop, ringLoop, straws, bounds };
}
