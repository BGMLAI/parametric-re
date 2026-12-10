// All coordinates and the grid phase are millimetres. Each physical cut piece
// has one ID even if the display mesh needs several triangles to draw it.
const EPS = 1e-7;
const cross = (a,b,c) => (b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0]);
const dist = (a,b) => Math.hypot(a[0]-b[0],a[1]-b[1]);
const area = p => p.slice(1,-1).reduce((sum,b,i) => sum + cross(p[0],b,p[i+2])/2, 0);

function clean(points) {
  const p = points.filter((a,i) => dist(a,points[(i+points.length-1)%points.length]) > EPS);
  return p.filter((b,i) => {
    const a=p[(i+p.length-1)%p.length], c=p[(i+1)%p.length];
    return Math.abs(cross(a,c,b)) > EPS*dist(a,c);
  });
}

function convex(points) {
  if (!Array.isArray(points) || points.some(p => p.length!==2 || !p.every(Number.isFinite))) {
    throw Error('Obrys musi zawierać punkty w milimetrach.');
  }
  const poly = clean(points);
  if (poly.length<3 || Math.abs(area(poly))<EPS*EPS) throw Error('Obrys ma zerowe pole.');
  if (area(poly)<0) poly.reverse();
  if (poly.some((a,i) => cross(a,poly[(i+1)%poly.length],poly[(i+2)%poly.length])<0)) {
    throw Error('Obrys płata i każdy z otworów muszą być wypukłe.');
  }
  return poly;
}

// Sutherland–Hodgman, with both half-planes using the same projected cut point.
function halfPlane(poly, a, b, side) {
  if (!poly.length) return [];
  const tolerance=EPS*dist(a,b);
  const distance=p=>{
    const value=side*cross(a,b,p);
    return Math.abs(value)<=tolerance ? 0 : value;
  };
  let prev=poly.at(-1), dp=distance(prev);
  const result=[];
  for (const point of poly) {
    const d=distance(point);
    if (dp*d<0) {
      const t=dp/(dp-d);
      result.push([prev[0]+t*(point[0]-prev[0]),prev[1]+t*(point[1]-prev[1])]);
    }
    if (d>=0) result.push(point);
    prev=point; dp=d;
  }
  return result.length<3 ? [] : clean(result);
}

function intersection(poly, boundary) {
  for (let i=0; i<boundary.length && poly.length; i++) {
    poly=halfPlane(poly,boundary[i],boundary[(i+1)%boundary.length],1);
  }
  return poly;
}

function subtract(poly, hole) {
  if (!intersection(poly,hole).length) return [poly];
  const result=[];
  for (let i=0; i<hole.length && poly.length; i++) {
    const a=hole[i], b=hole[(i+1)%hole.length];
    const outside=halfPlane(poly,a,b,-1);
    if (outside.length>=3) result.push(outside);
    poly=halfPlane(poly,a,b,1);
  }
  return result;
}

// Positive-length edge contact makes one cut piece. Touching only at a corner
// cannot connect two pieces of sheet material.
function joined(a,b) {
  return a.some((p,i)=>{
    const q=a[(i+1)%a.length], length=dist(p,q);
    const axis=Math.abs(q[0]-p[0])>=Math.abs(q[1]-p[1])?0:1;
    return b.some((r,j)=>{
      const s=b[(j+1)%b.length];
      if (Math.abs(cross(p,q,r))>EPS*length || Math.abs(cross(p,q,s))>EPS*length) return false;
      return Math.min(Math.max(p[axis],q[axis]),Math.max(r[axis],s[axis]))
        -Math.max(Math.min(p[axis],q[axis]),Math.min(r[axis],s[axis]))>EPS;
    });
  });
}

function components(parts) {
  const pending=new Set(parts), groups=[];
  while (pending.size) {
    const group=[pending.values().next().value];
    pending.delete(group[0]);
    for (const current of group) {
      for (const p of pending) {
        if (joined(current,p)) {group.push(p);pending.delete(p);}
      }
    }
    groups.push(group);
  }
  return groups;
}

const box=p=>[
  Math.min(...p.map(a=>a[0])),Math.max(...p.map(a=>a[0])),
  Math.min(...p.map(a=>a[1])),Math.max(...p.map(a=>a[1]))
];
const overlap=(a,b)=>a[0]<b[1]-EPS && b[0]<a[1]-EPS && a[2]<b[3]-EPS && b[2]<a[3]-EPS;

export function createPanelMesh(side) {
  if (!(Number.isFinite(side) && side>0)) throw Error('Moduł musi mieć dodatni bok w milimetrach.');
  const vertices=[],faces=[],groups=[],extraTriangles=[],extraGroups=[],extraPieceIds=[];
  const index=new Map(), h=side*Math.sqrt(3)/2;
  let extraPieceCount=0;
  function vertex(p) {
    const key=p.map(n=>Math.round(n/EPS)).join('/');
    if (!index.has(key)) {index.set(key,vertices.length);vertices.push(p);}
    return index.get(key);
  }
  function addPatch({origin,u,v,polygon,group,holes=[],phase=[0,0]}) {
    if (![origin,u,v].every(p=>p?.length===3 && p.every(Number.isFinite))
        || phase?.length!==2 || !phase.every(Number.isFinite)
        || Math.abs(Math.hypot(...u)-1)>EPS || Math.abs(Math.hypot(...v)-1)>EPS
        || Math.abs(u.reduce((s,n,i)=>s+n*v[i],0))>EPS) throw Error('Płat wymaga ortonormalnej bazy i fazy XY.');
    const border=convex(polygon), openings=holes.map(convex).map(poly=>({poly,bounds:box(poly)}));
    const [xmin,xmax,ymin,ymax]=box(border);
    const edges=border.map((a,i)=>{
      const b=border[(i+1)%border.length];
      return {a,b,tolerance:EPS*dist(a,b)};
    });
    const lookup=([x,y])=>vertex(origin.map((n,k)=>n+u[k]*x+v[k]*y));
    function tile(tri) {
      const inside=edges.every(({a,b,tolerance})=>tri.every(p=>cross(a,b,p)>= -tolerance));
      const clipped=inside ? tri : intersection(tri,border);
      if (clipped.length<3) return;
      let parts=[clipped];
      if (openings.length) {
        const bounds=box(clipped);
        for (const hole of openings) {
          if (overlap(bounds,hole.bounds)) parts=parts.flatMap(p=>subtract(p,hole.poly));
        }
      }
      if (!parts.length) return;
      if (parts.length===1 && parts[0]===tri) {
        faces.push(tri.map(lookup));groups.push(group);return;
      }
      for (const component of components(parts)) {
        const id=extraPieceCount++;
        for (const part of component) {
          const ids=part.map(lookup);
          for (let j=1; j+1<ids.length; j++) {
            extraTriangles.push([ids[0],ids[j],ids[j+1]]);
            extraGroups.push(group);extraPieceIds.push(id);
          }
        }
      }
    }
    const top=Math.ceil((ymax-phase[1])/h), bottom=Math.floor((ymin-phase[1])/h);
    for (let row=bottom; row<top; row++) {
      const y=phase[1]+row*h, offset=phase[0]+(row%2)*side/2;
      const left=Math.floor((xmin-offset)/side)-1, right=Math.ceil((xmax-offset)/side);
      for (let col=left; col<right; col++) {
        const x=offset+col*side;
        const a=[x,y], b=[x+side,y], c=[x+side/2,y+h], d=[x+1.5*side,y+h];
        tile([a,b,c]); tile([b,d,c]);
      }
    }
  }
  return {vertices,faces,groups,extraTriangles,extraGroups,extraPieceIds,
    get extraPieceCount(){return extraPieceCount;}, addPatch};
}
