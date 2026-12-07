// A single-valued projection provides material coordinates for open shells
// from CAD files that carry no UVs. Keep their actual 3D vertices and holes.
const dot = (a, b) => a[0]*b[0] + a[1]*b[1] + a[2]*b[2];
const delta = (a, b) => a.map((x, i) => x - b[i]);
const cross = (a, b) => [a[1]*b[2]-a[2]*b[1], a[2]*b[0]-a[0]*b[2], a[0]*b[1]-a[1]*b[0]];
const orient = (a, b, c) => (b[0]-a[0])*(c[1]-a[1]) - (b[1]-a[1])*(c[0]-a[0]);
const unit = v => { const length = Math.hypot(...v); return v.map(x => x / length); };

function simpleBoundary(edges, uv) {
  const next = new Map(), ends = new Set();
  for (const [a, b] of edges) {
    if (next.has(a) || ends.has(b)) return false;
    next.set(a,b); ends.add(b);
  }
  const seen = new Set();
  let outer = 0;
  for (const start of next.keys()) {
    if (seen.has(start)) continue;
    let a = start, twiceArea = 0;
    while (!seen.has(a)) {
      const b = next.get(a);
      if (b === undefined) return false;
      seen.add(a);
      twiceArea += uv[a][0]*uv[b][1] - uv[b][0]*uv[a][1];
      a = b;
    }
    if (a !== start || Math.abs(twiceArea) < 1e-12) return false;
    if (twiceArea > 0) outer++;
  }
  if (outer !== 1) return false;

  // Positive triangle orientation and a simple outer boundary give a
  // single-valued chart. Reject touching or intersecting loops in projection.
  const grid = new Map(), bins = Math.min(128, Math.max(4, Math.ceil(Math.sqrt(edges.length))));
  const cell = x => Math.min(bins-1, Math.max(0,Math.floor(x*bins)));
  const eps = 1e-11;
  for (const [a, b] of edges) {
    const p = uv[a], q = uv[b];
    const lo = p.map((x,i) => Math.min(x,q[i])-eps), hi = p.map((x,i) => Math.max(x,q[i])+eps);
    const visited = new Set(), edge = [a,b];
    for (let x = cell(lo[0]); x <= cell(hi[0]); x++) {
      for (let y = cell(lo[1]); y <= cell(hi[1]); y++) {
        const key = x*bins + y;
        if (!grid.has(key)) grid.set(key, []);
        const bucket = grid.get(key);
        for (const other of bucket) {
          if (visited.has(other)) continue;
          visited.add(other);
          const [c,d] = other;
          if (a===c || a===d || b===c || b===d) continue;
          const r = uv[c], s = uv[d];
          if (r.some((v,i) => Math.max(v,s[i])<lo[i] || Math.min(v,s[i])>hi[i])) continue;
          const signs = (x,y,u,v) => {
            const m = orient(x,y,u), n = orient(x,y,v);
            return (m<=eps && n>=-eps) || (n<=eps && m>=-eps);
          };
          if (signs(p,q,r,s) && signs(r,s,p,q)) return false;
        }
        bucket.push(edge);
      }
    }
  }
  return true;
}

export function projectedSheetChart(source) {
  const vertices = [], unique = new Map();
  const ids = source.vertices.map(p => {
    const key = p.join(',');
    if (!unique.has(key)) { unique.set(key, vertices.length); vertices.push(p); }
    return unique.get(key);
  });
  const edges = new Map(), totalNormal = [0,0,0], faces = [];
  let area = 0;
  for (const input of source.faces) {
    const f = Array.from(input,i=>ids[i]), [a,b,c] = f.map(i=>vertices[i]);
    const normal = cross(delta(b,a),delta(c,a)), magnitude = Math.hypot(...normal);
    if (!magnitude) continue;
    area += magnitude; faces.push(f);
    for (let k=0;k<3;k++) {
      totalNormal[k] += normal[k];
      const i = f[k], j = f[(k+1)%3], key = i<j ? i+','+j : j+','+i;
      const previous = edges.get(key);
      if (previous === null) return null; // More than two faces share an edge.
      if (previous && previous[0] === i) return null;
      edges.set(key, previous ? null : [i,j]);
    }
  }
  const boundary = [...edges.values()].filter(Boolean);
  if (boundary.length < 3 || Math.hypot(...totalNormal) <= area*1e-7) return null;
  const n = unit(totalNormal);
  // Use a real boundary segment for the material direction; an arbitrary
  // world axis can cut an otherwise straight roof edge into a sawtooth.
  let longest = 0, tangent;
  for (const [a,b] of boundary) {
    const line = delta(vertices[b],vertices[a]), height = dot(line,n);
    const flat = line.map((x,i)=>x-height*n[i]), size = dot(flat,flat);
    if (size > longest) { longest = size; tangent = flat; }
  }
  if (!longest) return null;
  const u = unit(tangent), v = cross(n,u), origin = vertices[boundary[0][0]];
  const low = [Infinity,Infinity], high = [-Infinity,-Infinity];
  const uv = vertices.map(p => {
    const offset = delta(p,origin), q = [dot(offset,u),dot(offset,v)];
    for (let i=0;i<2;i++) { low[i]=Math.min(low[i],q[i]); high[i]=Math.max(high[i],q[i]); }
    return q;
  });
  if (high.some((x,i)=>x<=low[i])) return null;
  for (const p of uv) for (let i=0;i<2;i++) p[i]=(p[i]-low[i])/(high[i]-low[i]);
  if (faces.some(f=>orient(uv[f[0]],uv[f[1]],uv[f[2]])<=1e-14)) return null;
  return simpleBoundary(boundary,uv) ? {vertices,faces,uv} : null;
}
