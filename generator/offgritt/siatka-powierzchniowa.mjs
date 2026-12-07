// Fit one triangular net in the source UV domain. Chord errors are measured
// in 3D. Staggered rows follow material coordinates even on overlapping lips.
const cross2=(a,b,c)=>(b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0]);
const vector=(a,b)=>[a[0]-b[0],a[1]-b[1],a[2]-b[2]];
const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
const distance=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1],a[2]-b[2]);
const lerp=(a,b,t)=>a+(b-a)*t;
const eps=1e-10;

function chartFor(surface){
  const {uv,vertices,faces}=surface;
  if(!uv || uv.length!==vertices.length || !faces.length)return null;
  const bins=Math.max(8,Math.min(96,Math.round(Math.sqrt(faces.length/3))));
  const buckets=new Map(),borderBuckets=new Map(),counts=new Map(),tris=[];
  const cell=x=>Math.max(0,Math.min(bins-1,Math.floor(x*bins)));
  function visitBox(pts,fn){
    const xs=pts.map(p=>p[0]),ys=pts.map(p=>p[1]);
    for(let i=cell(Math.min(...xs));i<=cell(Math.max(...xs));i++)
      for(let j=cell(Math.min(...ys));j<=cell(Math.max(...ys));j++)fn(i*bins+j);
  }
  function put(table,key,entry){
    if(!table.has(key))table.set(key,[]);
    table.get(key).push(entry);
  }
  const min=[Infinity,Infinity],max=[-Infinity,-Infinity];
  for(const face of faces){
    const q=face.map(i=>uv[i]);
    if(q.some(v=>v?.length!==2||!v.every(Number.isFinite)||v.some(t=>t<-1e-6||t>1+1e-6)))return null;
    const det=cross2(...q);
    if(Math.abs(det)<1e-14)continue;
    // A UV fold would make the input chart multi-valued, e.g. a sphere seam.
    if(det<0)return null;
    const xyz=face.map(i=>vertices[i]),a=vector(xyz[1],xyz[0]),b=vector(xyz[2],xyz[0]);
    const u=a.map((n,k)=>(n*(q[2][1]-q[0][1])-b[k]*(q[1][1]-q[0][1]))/det);
    const v=b.map((n,k)=>(n*(q[1][0]-q[0][0])-a[k]*(q[2][0]-q[0][0]))/det);
    const tri={q,xyz,det,u,v};tris.push(tri);
    visitBox(q,k=>put(buckets,k,tri));
    for(let i=0;i<3;i++){
      for(let k=0;k<2;k++){min[k]=Math.min(min[k],q[i][k]);max[k]=Math.max(max[k],q[i][k]);}
      const m=face[i],n=face[(i+1)%3],key=m<n?m+','+n:n+','+m;
      const old=counts.get(key);
      if(old)old.count++;else counts.set(key,{count:1,a:q[i],b:q[(i+1)%3]});
    }
  }
  if(!tris.length)return null;
  let rectangle=true;
  for(const edge of counts.values())if(edge.count===1){
    visitBox([edge.a,edge.b],k=>put(borderBuckets,k,edge));
    const exterior=[0,1].some(k=>[min[k],max[k]].some(v=>Math.abs(edge.a[k]-v)<1e-7&&Math.abs(edge.b[k]-v)<1e-7));
    if(!exterior)rectangle=false;
  }
  function hit(x,y){
    if(x<min[0]-eps||x>max[0]+eps||y<min[1]-eps||y>max[1]+eps)return null;
    for(const t of buckets.get(cell(x)*bins+cell(y))||[]){
      const [a,b,c]=t.q;
      const f=((x-a[0])*(c[1]-a[1])-(y-a[1])*(c[0]-a[0]))/t.det;
      const g=((b[0]-a[0])*(y-a[1])-(b[1]-a[1])*(x-a[0]))/t.det;
      if(f<-eps||g<-eps||f+g>1+eps)continue;
      const p=t.xyz[0].map((n,k)=>n+f*(t.xyz[1][k]-n)+g*(t.xyz[2][k]-n));
      return {p,t};
    }
    return null;
  }
  // A tiny aperture may fit inside a single candidate triangle. Testing just
  // triangle vertices, midpoints or centroids would bridge that aperture.
  function inside(tri){
    if(cross2(...tri)<=eps)return false;
    const centre=tri[0].map((n,k)=>(n+tri[1][k]+tri[2][k])/3);
    if(!hit(...centre))return false;
    const visited=new Set();
    let good=true;
    visitBox(tri,k=>{
      if(!good)return;
      for(const edge of borderBuckets.get(k)||[]){
        if(visited.has(edge))continue;
        visited.add(edge);
        // Clip the source boundary segment against the open triangle.
        // A segment along a triangle side is allowed.
        let lo=0,hi=1;
        for(let j=0;j<3;j++){
          const a=tri[j],b=tri[(j+1)%3],s=cross2(a,b,edge.a)-eps,e=cross2(a,b,edge.b)-eps;
          if(s<=0&&e<=0){lo=1;hi=0;break;}
          if(s<=0)lo=Math.max(lo,s/(s-e));
          if(e<=0)hi=Math.min(hi,s/(s-e));
        }
        if(hi-lo>1e-8){good=false;break;}
      }
    });
    return good;
  }
  return {min,max,inside,hit,rectangle};
}

// Parameter-to-length table along one iso-parametric polyline. Gaps are
// bridged only for assigning material coordinates, never for emitting faces.
function arcTable(min,max,fn,steps=80){
  const pts=Array.from({length:steps+1},(_,i)=>fn(lerp(min,max,i/steps)));
  const valid=[];for(let i=0;i<=steps;i++)if(pts[i])valid.push(i);
  if(valid.length<2)return null;
  const first=valid[0],last=valid.at(-1),s=[0];
  for(let k=1;k<valid.length;k++){
    const a=valid[k-1],b=valid[k];
    const increment=distance(pts[a],pts[b])/(b-a);
    for(let i=a+1;i<=b;i++)s.push(s.at(-1)+increment);
  }
  function value(t){
    const f=Math.max(0,Math.min(last-first,(t-min)/(max-min)*steps-first));
    const j=Math.min(last-first-1,Math.floor(f));return lerp(s[j],s[j+1],f-j);
  }
  function inverse(dist){
    let low=0,high=s.length-1;
    while(high-low>1){const m=(low+high)>>1;if(s[m]<=dist)low=m;else high=m;}
    const fraction=(dist-s[low])/(s[high]-s[low]||1);
    return lerp(min,max,(first+low+fraction)/steps);
  }
  return {length:s.at(-1),value,inverse};
}

function grid(chart,side,balanceEdges){
  const [umin,vmin]=chart.min,[umax,vmax]=chart.max;
  let spine;
  for(const f of [.5,.25,.75,.125,.875]){
    const v=lerp(vmin,vmax,f);
    const axis=arcTable(umin,umax,u=>chart.hit(u,v)?.p);
    if(axis && (!spine||axis.length>spine.length))spine=axis;
  }
  if(!spine)return null;
  const height=Math.sqrt(3)/2*side;
  const n=balanceEdges?Math.round(spine.length/height):Math.floor(spine.length/height+1e-8);
  if(n<1||n>2000)return null;
  // Share the sub-row remainder across the sheet so both outer rows start
  // on the drawn boundary. The constraint solve still enforces exact bars.
  const pitch=balanceEdges?spine.length/n:height;
  const offset=balanceEdges?0:(spine.length-n*height)/2,points=[],faces=[];
  let prev=new Map();
  function face(a,b,c){
    if(a===undefined||b===undefined||c===undefined)return;
    if(chart.inside([points[a].uv,points[b].uv,points[c].uv]))faces.push([a,b,c]);
  }
  for(let i=0;i<=n;i++){
    const u=spine.inverse(offset+i*pitch),row=new Map();
    const table=arcTable(vmin,vmax,v=>chart.hit(u,v)?.p);
    if(!table){prev=row;continue;}
    const centre=table.value((vmin+vmax)/2),stagger=i%2/2;
    const low=Math.ceil(-centre/side-stagger-1e-9),high=Math.floor((table.length-centre)/side-stagger+1e-9);
    if(high-low>2400||points.length+high-low>18000)return null;
    for(let j=low;j<=high;j++){
      const v=table.inverse(centre+(j+stagger)*side),sample=chart.hit(u,v);
      if(sample){row.set(j,points.length);points.push({uv:[u,v],p:sample.p,t:sample.t});}
    }
    if(i%2){
      for(const [j,b] of row){face(prev.get(j),b,prev.get(j+1));face(b,row.get(j+1),prev.get(j+1));}
    }else{
      for(const [j,b] of row){face(prev.get(j),b,row.get(j+1));face(prev.get(j),row.get(j+1),prev.get(j+1));}
    }
    prev=row;
  }
  return {points,faces};
}

function edgesOf(faces){
  const lookup=new Map();
  for(const f of faces)for(let i=0;i<3;i++){
    const a=f[i],b=f[(i+1)%3],lo=Math.min(a,b),hi=Math.max(a,b);
    const key=lo+','+hi;if(!lookup.has(key))lookup.set(key,[lo,hi]);
  }
  return [...lookup.values()];
}
function tangentStep(t,delta){
  const uu=dot(t.u,t.u),uv=dot(t.u,t.v),vv=dot(t.v,t.v),det=uu*vv-uv*uv;
  if(det<=1e-18*uu*vv)return [0,0];
  const du=dot(delta,t.u),dv=dot(delta,t.v);
  return [(vv*du-uv*dv)/det,(uu*dv-uv*du)/det];
}

// Sparse damped Gauss–Newton. Each residual is a real 3D chord length;
// all incident triangles use exactly the same unknown at a common corner.
function relax(points,faces,side,smoothFit){
  const edges=edgesOf(faces),count=points.length*3;
  const ends=Int32Array.from(edges.flat(),id=>3*id), units=new Float64Array(edges.length*3);
  const x=Float64Array.from(points.flatMap(n=>n.p));
  const anchor=smoothFit?x.slice():null;
  // Four corners of two adjacent fields: the opposite pair relative to the
  // shared edge records local curvature. Penalise changes during fitting,
  // then release this guide and finish with edge-length constraints alone.
  const pairs=[],rest=[];
  if(smoothFit){
    const adjacent=new Map();
    for(const face of faces)for(let j=0;j<3;j++){
      const a=face[j],b=face[(j+1)%3],c=face[(j+2)%3];
      const key=Math.min(a,b)+','+Math.max(a,b);
      if(!adjacent.has(key)){adjacent.set(key,c);continue;}
      const d=adjacent.get(key);
      pairs.push(3*a,3*b,3*c,3*d);
      for(let k=0;k<3;k++)rest.push(x[3*c+k]+x[3*d+k]-x[3*a+k]-x[3*b+k]);
    }
  }
  const hinges=Int32Array.from(pairs),restBend=Float64Array.from(rest);
  let bendWeight=0;
  const rhs=new Float64Array(count), diag=new Float64Array(count), residual=new Float64Array(count);
  const step=new Float64Array(count), direction=new Float64Array(count), product=new Float64Array(count);
  const trial=new Float64Array(count);
  function objective(q,update,lambda=0){
    let energy=0,max=0;
    if(update){rhs.fill(0);diag.fill(lambda);}
    if(bendWeight)for(let i=0;i<count;i++){
      const d=q[i]-anchor[i],weight=bendWeight*.5;
      energy+=weight*d*d;
      if(update){rhs[i]-=weight*d;diag[i]+=weight;}
    }
    for(let k=0;k<edges.length;k++){
      const a=ends[2*k],b=ends[2*k+1],dx=q[a]-q[b],dy=q[a+1]-q[b+1],dz=q[a+2]-q[b+2];
      const len=Math.sqrt(dx*dx+dy*dy+dz*dz),r=len-side;energy+=r*r;max=Math.max(max,Math.abs(r));
      if(!update||len===0)continue;
      units[3*k]=dx/len;units[3*k+1]=dy/len;units[3*k+2]=dz/len;
      for(let j=0;j<3;j++){const n=units[3*k+j];rhs[a+j]-=r*n;rhs[b+j]+=r*n;diag[a+j]+=n*n;diag[b+j]+=n*n;}
    }
    if(bendWeight)for(let h=0;h<hinges.length;h+=4){
      const a=hinges[h],b=hinges[h+1],c=hinges[h+2],d=hinges[h+3];
      for(let j=0;j<3;j++){
        const r=q[c+j]+q[d+j]-q[a+j]-q[b+j]-restBend[h/4*3+j];
        const f=bendWeight*r;
        energy+=r*f;
        if(update){
          rhs[a+j]+=f;rhs[b+j]+=f;rhs[c+j]-=f;rhs[d+j]-=f;
          diag[a+j]+=bendWeight;diag[b+j]+=bendWeight;diag[c+j]+=bendWeight;diag[d+j]+=bendWeight;
        }
      }
    }
    return {energy,max};
  }
  function multiply(v,lambda){
    for(let i=0;i<count;i++)product[i]=(lambda+bendWeight*.5)*v[i];
    for(let k=0;k<edges.length;k++){
      const a=ends[2*k],b=ends[2*k+1],idx=3*k;
      const t=units[idx]*(v[a]-v[b])+units[idx+1]*(v[a+1]-v[b+1])+units[idx+2]*(v[a+2]-v[b+2]);
      for(let j=0;j<3;j++){const c=t*units[idx+j];product[a+j]+=c;product[b+j]-=c;}
    }
    if(bendWeight)for(let h=0;h<hinges.length;h+=4){
      const a=hinges[h],b=hinges[h+1],c=hinges[h+2],d=hinges[h+3];
      for(let j=0;j<3;j++){
        const f=bendWeight*(v[c+j]+v[d+j]-v[a+j]-v[b+j]);
        product[a+j]-=f;product[b+j]-=f;product[c+j]+=f;product[d+j]+=f;
      }
    }
  }
  // Fixed work ceiling also bounds the cost for interactive meshes.
  const passes=Math.max(6,Math.min(160,Math.floor(750000/edges.length)));
  let damping=.002;
  for(let pass=0;pass<passes;pass++){
    bendWeight=(smoothFit && pass<Math.min(passes/2,34)) ? .15*Math.pow(.84,pass) : 0;
    const {energy,max}=objective(x,true,damping);if(max<Math.max(side*1e-10,1e-8))break;
    step.fill(0);residual.set(rhs);let prev=0;
    for(let i=0;i<count;i++){direction[i]=rhs[i]/diag[i];prev+=rhs[i]*direction[i];}
    const limit=prev*1e-11;
    for(let inner=0;inner<128&&prev>limit;inner++){
      multiply(direction,damping);
      let denominator=0;for(let i=0;i<count;i++)denominator+=direction[i]*product[i];
      if(denominator<1e-22)break;
      const alpha=prev/denominator;let next=0;
      for(let i=0;i<count;i++){step[i]+=alpha*direction[i];residual[i]-=alpha*product[i];next+=residual[i]*residual[i]/diag[i];}
      const beta=next/prev;
      for(let i=0;i<count;i++)direction[i]=residual[i]/diag[i]+beta*direction[i];
      prev=next;
    }
    let maxStep=0;for(let i=0;i<count;i+=3)maxStep=Math.max(maxStep,Math.hypot(step[i],step[i+1],step[i+2]));
    let fraction=Math.min(1,side*.6/(maxStep||1)),accepted=false;
    for(let cut=0;cut<10;cut++,fraction*=.5){
      for(let i=0;i<count;i++)trial[i]=x[i]+fraction*step[i];
      if(objective(trial,false).energy<energy){x.set(trial);accepted=true;break;}
    }
    damping=accepted?Math.max(1e-7,damping*.65):Math.min(1,damping*6);
  }
  for(let i=0;i<points.length;i++)points[i].p=[x[3*i],x[3*i+1],x[3*i+2]];
}

// Track each moved node from its own starting UV, so overlapping turns never
// compete in a global nearest-point search. Return null on crossing a trim.
function footprint(chart,node,clampExterior){
  let uv=node.uv.slice(),sample=chart.hit(...uv);
  for(let pass=0;pass<9;pass++){
    const d=tangentStep(sample.t,vector(node.p,sample.p));
    if(Math.abs(d[0])+Math.abs(d[1])<1e-7)break;
    const n=Math.max(1,Math.ceil(Math.max(Math.abs(d[0]),Math.abs(d[1]))*150));
    for(let i=0;i<n;i++){
      let u=uv[0]+d[0]/n,v=uv[1]+d[1]/n;
      if(clampExterior){
        u=Math.max(chart.min[0],Math.min(chart.max[0],u));
        v=Math.max(chart.min[1],Math.min(chart.max[1],v));
      }
      if(u===uv[0]&&v===uv[1])return uv;
      uv=[u,v];sample=chart.hit(u,v);if(!sample)return null;
    }
  }
  return uv;
}

// A fringe triangle touching a neighbour at a point has no shared bar.
// Keep the connected panel and reject a candidate split into sizable pieces.
function connectedSheet(faces) {
  const parent=faces.map((_,i)=>i),owner=new Map();
  function root(i){while(parent[i]!==i){parent[i]=parent[parent[i]];i=parent[i];}return i;}
  for(let i=0;i<faces.length;i++)for(let k=0;k<3;k++){
    const a=faces[i][k],b=faces[i][(k+1)%3],key=Math.min(a,b)+','+Math.max(a,b);
    if(owner.has(key))parent[root(i)]=root(owner.get(key));else owner.set(key,i);
  }
  const sizes=new Map();
  for(let i=0;i<faces.length;i++){const id=root(i);sizes.set(id,(sizes.get(id)||0)+1);}
  if(sizes.size===1)return faces;
  const largest=[...sizes].sort((a,b)=>b[1]-a[1])[0];
  if(!largest||largest[1]<faces.length*.99)return null;
  return faces.filter((_,i)=>root(i)===largest[0]);
}

// On an unperforated rectangular material chart a fold may reverse its
// projection locally. Interior triangles still exist in material space.
// Remove only rejected faces reachable from the original outer edge.
function outerTrim(faces,valid) {
  const allowed=new Set(valid),owners=new Map(),queue=[],discard=new Set();
  function key(a,b){return Math.min(a,b)+','+Math.max(a,b);}
  for(const f of faces)for(let i=0;i<3;i++){
    const k=key(f[i],f[(i+1)%3]);
    if(!owners.has(k))owners.set(k,[]);
    owners.get(k).push(f);
  }
  for(const list of owners.values())if(list.length===1&&!allowed.has(list[0]))queue.push(list[0]);
  while(queue.length){
    const f=queue.pop();if(discard.has(f))continue;
    discard.add(f);
    for(let i=0;i<3;i++)for(const n of owners.get(key(f[i],f[(i+1)%3])))
      if(!discard.has(n)&&!allowed.has(n))queue.push(n);
  }
  return faces.filter(f=>!discard.has(f));
}

export function surfaceTriangleCandidate(surface,sideMM,{rowsAlongU=false,balanceEdges=false,smoothFit=false}={}){
  if(!surface?.faces?.length||!Number.isFinite(sideMM)||sideMM<=0)return null;
  // A quarter-turn keeps triangle winding and exposes the other direction
  // of the same material chart. Convert the saved UVs back on output.
  const rotated=rowsAlongU&&surface.uv?.length===surface.vertices?.length;
  const source=rotated?{...surface,uv:surface.uv.map(([u,v])=>[v,1-u])}:surface;
  const chart=chartFor(source);if(!chart)return null;
  const net=grid(chart,sideMM,balanceEdges);if(!net?.faces.length)return null;
  const {points}=net;
  relax(points,net.faces,sideMM,smoothFit);
  // A tiny outward relaxation must not delete an entire exterior row.
  // The true 3-D overhang remains measurable. Keep strict clipping on
  // perforated charts so relaxing an exterior row cannot seal an opening.
  const footprintUV=points.map(p=>footprint(chart,p,balanceEdges&&chart.rectangle));
  const valid=[],vertices=[],uv=[],ids=new Map();
  function remap(i){
    if(!ids.has(i)){
      ids.set(i,vertices.length);vertices.push(points[i].p);
      const [u,v]=points[i].uv;
      uv.push(rotated?[1-v,u]:[u,v]);
    }
    return ids.get(i);
  }
  for(const face of net.faces){
    const mapped=face.map(i=>footprintUV[i]);
    if(mapped.every(Boolean)&&chart.inside(mapped))valid.push(face);
  }
  const admissible=chart.rectangle?outerTrim(net.faces,valid):valid;
  const connected=connectedSheet(admissible);if(!connected?.length)return null;
  const faces=connected.map(f=>f.map(remap));
  let error=0,sum=0,worstEdge;
  const edges=edgesOf(faces);
  for(const pair of edges){const [i,j]=pair,d=Math.abs(distance(vertices[i],vertices[j])-sideMM);
    if(d>error){error=d;worstEdge=pair;}sum+=d*d;}
  return {vertices,faces,uv,unresolvedCrossings:0,method:'surface-uv-relaxation',
    trimmedBoundaryFaces:net.faces.length-admissible.length,detachedBoundaryFaces:admissible.length-faces.length,
    maxLengthResidualMM:error,rmsLengthResidualMM:Math.sqrt(sum/edges.length),worstEdge};
}
