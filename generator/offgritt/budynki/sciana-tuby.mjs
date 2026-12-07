// Dimensions are full-scale millimetres. The two ends describe the material
// extent along the centre line of the wall in XY. Each tube stands along Z.
export function layoutTubeWall({x1, y1, x2, y2, height, rows = 2, diameter = 76, baseZ = 0} = {}) {
  if (![x1, y1, x2, y2, height, diameter, baseZ].every(Number.isFinite))
    throw new RangeError('Wprowadź liczbowe wymiary i oba końce ściany.');
  if (height <= 0 || diameter <= 0) throw new RangeError('Wysokość i średnica tub muszą być dodatnie.');
  if (![2, 3, 4].includes(rows)) throw new RangeError('Wybierz dwa, trzy albo cztery rzędy tub.');
  const length = Math.hypot(x2 - x1, y2 - y1);
  const run = length - diameter;
  // A pitch greater than sqrt(3) D would make rows 1 and 3 interpenetrate.
  // A pitch less than D would make neighbouring tubes in one row interpenetrate.
  const minIntervals = Math.max(1, Math.ceil(run / (Math.sqrt(3) * diameter) - 1e-10));
  const maxIntervals = Math.floor(run / diameter + 1e-10);
  if (minIntervals > maxIntervals)
    throw new RangeError('Za krótki odcinek na taki układ tub. Wydłuż ścianę lub zmniejsz średnicę.');
  const intervals = Math.min(maxIntervals, Math.max(minIntervals, Math.round(run / (1.3 * diameter))));
  const rowCounts = Array.from({length: rows}, (_, row) => intervals + 1 - row % 2);
  const count = rowCounts.reduce((sum, n) => sum + n, 0);
  if (!Number.isSafeInteger(count) || count > 8192)
    throw new RangeError('Ta ściana przekracza 8192 tuby. Skróć ją lub zwiększ średnicę tub.');
  const pitch = run / intervals;
  // Each staggered centre touches both preceding centres at one diameter.
  const rowSpacing = Math.sqrt(diameter * diameter - (pitch / 2) ** 2);
  const dx = (x2 - x1) / length, dy = (y2 - y1) / length;
  const tubes = [];
  for (let row = 0; row < rows; row++) {
    const offset = (row - (rows - 1) / 2) * rowSpacing;
    for (let i = 0; i < rowCounts[row]; i++) {
      const along = diameter / 2 + (i + (row % 2) / 2) * pitch;
      tubes.push({
        x: x1 + dx * along - dy * offset,
        y: y1 + dy * along + dx * offset,
        z: baseZ, height, diameter, row
      });
    }
  }
  return {tubes, rowCounts, pitch, rowSpacing, length, thickness: diameter + (rows - 1) * rowSpacing};
}

export function buildTubeWall(wall) {
  const layout = layoutTubeWall(wall);
  const {tubes, length, pitch, rowSpacing} = layout;
  const diameter = tubes[0].diameter;
  // Default bore has the 50:80 bore-to-outer ratio of the reference tube.
  const bore = wall.innerDiameter ?? diameter * 50 / 80;
  if (!Number.isFinite(bore) || bore <= 0 || bore >= diameter)
    throw new RangeError('Średnica otworu musi być większa od zera i mniejsza od zewnętrznej średnicy tuby.');
  const dx = (wall.x2 - wall.x1) / length, dy = (wall.y2 - wall.y1) / length;
  const a = Math.atan2(rowSpacing, pitch / 2), tau = 2 * Math.PI;
  // Include the exact tangent generators in the mesh as well as the regular
  // profile vertices. An inscribed polygon alone leaves visible slits.
  const angles = Array.from({length: 16}, (_, i) => i * tau / 16);
  angles.push(a, Math.PI - a, Math.PI + a, tau - a);
  angles.sort((a, b) => a - b);
  const profile = angles.filter((a, i) => !i || a - angles[i - 1] > 1e-12).map(t => {
    const c = Math.cos(t), s = Math.sin(t);
    return [dx * c - dy * s, dy * c + dx * s];
  });
  const n = profile.length, stride = 4 * n;
  const positions = new Float32Array(tubes.length * stride * 3);
  const indices = new Uint32Array(tubes.length * n * 24);
  let pos = 0, idx = 0;
  for (let k = 0; k < tubes.length; k++) {
    const tube = tubes[k];
    for (let section = 0; section < 4; section++) {
      const r = (section < 2 ? diameter : bore) / 2;
      const z = tube.z + (section % 2) * tube.height;
      for (const [px, py] of profile) {
        positions[pos++] = tube.x + r * px;
        positions[pos++] = tube.y + r * py;
        positions[pos++] = z;
      }
    }
    for (let j = 0; j < n; j++) {
      const lo = k * stride + j, next = k * stride + (j + 1) % n;
      const hi = lo + n, hiNext = next + n;
      const inside = lo + 2 * n, inNext = next + 2 * n;
      const inTop = inside + n, inTopNext = inNext + n;
      // Two triangles on each of the outside, inside and two annular ends.
      indices.set([lo, next, hiNext, lo, hiNext, hi,
        inside, inTop, inTopNext, inside, inTopNext, inNext,
        hi, hiNext, inTopNext, hi, inTopNext, inTop,
        lo, inNext, next, lo, inside, inNext], idx);
      idx += 24;
    }
  }
  return {...layout, positions, indices};
}
