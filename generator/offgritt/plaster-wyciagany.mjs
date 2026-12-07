// Recover an open, translational strip from triangle soup. No UVs or ordering are required.
const minus = (a,b) => a.map((x,i) => x-b[i]);
const plus = (a,b) => a.map((x,i) => x+b[i]);
const times = (p,t) => p.map(x => x*t);
const dot = (a,b) => a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
const norm = p => Math.hypot(...p);
const direction = p => times(p,1/norm(p));
const cross = (a,b) => [a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];

function openPatch({vertices,faces}) {
  if (!vertices?.length || !faces?.length) return;
  // Exact duplicates are common in non-indexed renderer geometries. Nearby
  // but distinct vertices retain their identity, in particular at thin seams.
  const points=[], ids=new Map(), triangles=[], edges=new Map();
  function point(i) {
    const p=vertices[i], key=p.join(',');
    if (!ids.has(key)) {ids.set(key,points.length); points.push(p);}
    return ids.get(key);
  }
  const normals=[];
  for (const face of faces) {
    const tri=face.map(point);
    if (new Set(tri).size!==3) return;
    triangles.push(tri);
    const [a,b,c]=tri.map(i=>points[i]);
    const n=cross(minus(b,a),minus(c,a));
    if (!norm(n)) return;
    normals.push(n);
    for (let i=0;i<3;i++) {
      const a=tri[i], b=tri[(i+1)%3], key=Math.min(a,b)+','+Math.max(a,b);
      const edge=edges.get(key);
      if (edge) {if (++edge.count>2) return;}
      else edges.set(key,{a,b,count:1});
    }
  }
  if (points.length-edges.size+triangles.length!==1) return;
  const neighbors=new Map();
  function connect(a,b) {
    if (!neighbors.has(a)) neighbors.set(a,[]);
    neighbors.get(a).push(b);
  }
  for (const {a,b,count} of edges.values()) if (count===1) {connect(a,b);connect(b,a);}
  if (!neighbors.size || [...neighbors.values()].some(row=>row.length!==2)) return;
  const first=neighbors.keys().next().value, loop=[];
  let previous=-1,current=first;
  do {
    loop.push(current);
    const [a,b]=neighbors.get(current);
    const next=a===previous?b:a;
    previous=current; current=next;
  } while (current!==first && loop.length<=neighbors.size);
  if (loop.length!==neighbors.size || current!==first) return;
  return {points,triangles,loop,normals};
}

// A straight boundary rail runs the whole length of the strip. Chord endpoints
// yield a more accurate direction than one short Float32 display edge.
function possibleAxes({points,loop,normals}) {
  const n=loop.length, dirs=loop.map((k,i)=>direction(minus(points[loop[(i+1)%n]],points[k])));
  const corners=loop.map((_,i)=>i).filter(i=>dot(dirs[(i+n-1)%n],dirs[i])<1-1e-9);
  if (corners.length<3) return [];
  const areaVector=normals.reduce((a,b)=>dot(a,a)>dot(b,b)?a:b);
  const first=direction(areaVector);
  const other=normals.reduce((a,b)=>norm(cross(first,a))>norm(cross(first,b))?a:b);
  const second=direction(other);
  const runs=corners.map((i,k)=>minus(points[loop[corners[(k+1)%corners.length]]],points[loop[i]]))
    .sort((a,b)=>norm(b)-norm(a));
  const axes=[];
  for (const run of runs) {
    const axis=direction(run);
    if (Math.abs(dot(axis,first))>1e-4 || Math.abs(dot(axis,second))>1e-4) continue;
    if (!axes.some(a=>Math.abs(dot(a,axis))>1-1e-9)) axes.push(axis);
    // A planar rectangular sheet has two choices. On a curved extrusion,
    // intersecting face planes determine a single direction.
    if (axes.length===4) break;
  }
  return axes;
}

function canonicalStrip({points,triangles,loop}, axis, side) {
  const origin=points[loop[0]], coordinates=points.map(p=>dot(minus(p,origin),axis));
  const sorted=[...coordinates].sort((a,b)=>a-b);
  const lo=sorted[0],hi=sorted.at(-1),span=hi-lo;
  if (span<side-1e-7) return;
  const scale=Math.max(span,...[0,1,2].map(k=>{
    let min=Infinity,max=-Infinity;
    for (const p of points) {min=Math.min(min,p[k]); max=Math.max(max,p[k]);}
    return max-min;
  }));
  const tol=Math.max(1e-7,scale*2e-7);
  const atStart=i=>Math.abs(coordinates[i]-lo)<=tol;
  const start=loop.findIndex((i,j)=>atStart(i)&&!atStart(loop[(j+loop.length-1)%loop.length]));
  if (start===-1) return;
  const endProfile=[];
  for (let j=0;j<loop.length && atStart(loop[(start+j)%loop.length]);j++) endProfile.push(loop[(start+j)%loop.length]);
  if (endProfile.length<2 || endProfile.length!==loop.filter(atStart).length) return;
  const levels=[];
  for (const t of sorted) if (!levels.length || t-levels.at(-1)>tol) levels.push(t);
  const cols=endProfile.length, rows=levels.length;
  // Check complete occupancy before introducing the idealised stations. Missing
  // strips, holes, duplicated sheets and end caps must never be filled implicitly.
  if (rows<2 || points.length!==rows*cols || triangles.length!==2*(rows-1)*(cols-1)) return;
  function project(id) {return minus(points[id],times(axis,coordinates[id]-lo));}
  const profile=endProfile.map(project);
  const bins=new Map(), cell=p=>p.map(x=>Math.floor(x/tol));
  for (let j=0;j<cols;j++) {
    const key=cell(profile[j]).join(',');
    if (!bins.has(key)) bins.set(key,[]);
    bins.get(key).push(j);
  }
  function column(p) {
    const [x,y,z]=cell(p); let found=-1;
    for (let a=x-1;a<=x+1;a++) for (let b=y-1;b<=y+1;b++) for (let c=z-1;c<=z+1;c++) {
      for (const j of bins.get([a,b,c].join(','))||[]) {
        if (norm(minus(profile[j],p))>tol) continue;
        if (found!==-1) return -1;
        found=j;
      }
    }
    return found;
  }
  function row(t) {
    let a=0,b=levels.length;
    while (a<b) {const m=(a+b)>>1; if (levels[m]<=t) a=m+1; else b=m;}
    return a-1;
  }
  const cells=[],used=new Set();
  for (let i=0;i<points.length;i++) {
    const col=column(project(i)), r=row(coordinates[i]), key=r*cols+col;
    if (col<0 || used.has(key)) return;
    used.add(key); cells.push([r,col]);
  }
  const masks=new Uint8Array((rows-1)*(cols-1));
  for (const tri of triangles) {
    const corners=tri.map(i=>cells[i]), rr=corners.map(p=>p[0]), cc=corners.map(p=>p[1]);
    const r=Math.min(...rr),c=Math.min(...cc);
    if (Math.max(...rr)!==r+1 || Math.max(...cc)!==c+1) return;
    const cellIndex=r*(cols-1)+c;
    let included=0;
    for (const [ri,ci] of corners) included|=1<<(2*(ri-r)+ci-c);
    const missing=15^included;
    if (masks[cellIndex]&missing) return;
    masks[cellIndex]|=missing;
  }
  // The two different missing corners must be diagonally opposite. Otherwise
  // the two triangles overlap and leave a gap in this source quadrilateral.
  if (masks.some(m=>m!==9 && m!==6)) return;
  const delta=times(axis,span);
  const vertices=[...profile,...profile.map(p=>plus(p,delta))], faces=[];
  for (let j=0;j<cols-1;j++) faces.push([j,cols+j,cols+j+1],[j,cols+j+1,j+1]);
  return {vertices,faces};
}

export function extrudedFromFaces(source, sideMM, extrudedSheet) {
  const patch=openPatch(source);
  if (!patch) return null;
  for (const axis of possibleAxes(patch)) {
    const canonical=canonicalStrip(patch,axis,sideMM);
    if (!canonical) continue;
    const result=extrudedSheet(canonical,sideMM);
    if (result?.faces?.length) return result;
  }
  return null;
}
