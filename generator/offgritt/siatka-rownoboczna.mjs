// Build a connected equilateral net on the actual source surface.
// Coverage, face orientation and shared edges are checked independently.
import {surfaceTriangleCandidate} from './siatka-powierzchniowa.mjs';
import {settleSheet} from './dlugosci-plastra.mjs';
import {extrudedFromFaces} from './plaster-wyciagany.mjs';
import {projectedSheetChart} from './rzut-plastra.mjs';
import {crosswiseExtrusion} from './plaster-poprzeczny.mjs';
const add=(a,b)=>[a[0]+b[0],a[1]+b[1],a[2]+b[2]];
const sub=(a,b)=>[a[0]-b[0],a[1]-b[1],a[2]-b[2]];
const scale=(a,s)=>[a[0]*s,a[1]*s,a[2]*s];
const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const length=a=>Math.hypot(...a);
const unit=a=>scale(a,1/length(a));
const avg=(a,b,c)=>scale(add(add(a,b),c),1/3);
const middle=(a,b)=>scale(add(a,b),.5);
const sq=a=>dot(a,a);
const maxWork=60000;
const MAX_SAMPLES=3200;

function readSurface(surface){
  if(!surface?.vertices?.length || !surface.faces?.length) throw Error('Ta bryła nie ma powierzchni do podziału.');
  const vertices=Array.from(surface.vertices,p=>{
    if(p?.length!==3 || !Array.from(p).every(Number.isFinite)) throw Error('Powierzchnia zawiera nieprawidłowe współrzędne.');
    return Array.from(p);
  });
  const faces=[];
  let area=0;
  for(const ids of surface.faces){
    if(ids?.length!==3 || !Array.from(ids).every(i=>Number.isInteger(i)&&i>=0&&i<vertices.length)) throw Error('Nie można odczytać pól źródłowej powierzchni.');
    const [a,b,c]=Array.from(ids,i=>vertices[i]);
    const n=cross(sub(b,a),sub(c,a)), mag=length(n);
    if(mag<1e-10)continue;
    area+=mag*.5;faces.push(Array.from(ids));
  }
  if(!faces.length) throw Error('Powierzchnia ma zerowe pole.');
  return {vertices,faces,area};
}

function weld(source){
  const map=new Map(),vertices=[];
  const ids=source.vertices.map(p=>{
    const key=p.join(',');
    if(!map.has(key)){map.set(key,vertices.length);vertices.push(p);}
    return map.get(key);
  });
  return {vertices,faces:source.faces.map(f=>f.map(i=>ids[i]))};
}

function topology(mesh,side){
  const groups=mesh.faces.map((_,i)=>i),edges=new Map();
  function root(i){while(groups[i]!==i){groups[i]=groups[groups[i]];i=groups[i];}return i;}
  let maxEdgeErrorMM=0;
  mesh.faces.forEach((face,f)=>{
    for(let k=0;k<3;k++){
      const a=face[k],b=face[(k+1)%3],key=a<b?a+','+b:b+','+a;
      const record=edges.get(key);
      if(record){record.count++;groups[root(f)]=root(record.face);}
      else{
        edges.set(key,{face:f,count:1,a,b});
        maxEdgeErrorMM=Math.max(maxEdgeErrorMM,Math.abs(length(sub(mesh.vertices[a],mesh.vertices[b]))-side));
      }
    }
  });
  let sharedEdges=0,nonManifoldEdges=0,boundaryLoops=0;
  const boundarySegments=[],neighbors=new Map();
  for(const {count,a,b} of edges.values()){
    if(count===1){
      boundarySegments.push([a,b]);
      for(const [i,j] of [[a,b],[b,a]]){
        if(!neighbors.has(i))neighbors.set(i,[]);
        neighbors.get(i).push(j);
      }
    }else if(count===2)sharedEdges++;else nonManifoldEdges++;
  }
  const seen=new Set(),validBoundary=[...neighbors.values()].every(list=>list.length===2);
  for(const start of neighbors.keys()){
    if(seen.has(start))continue;
    boundaryLoops++;
    const pending=[start];seen.add(start);
    while(pending.length){
      for(const i of neighbors.get(pending.pop()))if(!seen.has(i)){seen.add(i);pending.push(i);}
    }
  }
  const used=new Set(mesh.faces.flat());
  return {edgeCount:edges.size,sharedEdges,boundaryEdges:boundarySegments.length,boundarySegments,boundaryLoops,validBoundary,
    euler:used.size-edges.size+mesh.faces.length,nonManifoldEdges,maxEdgeErrorMM,componentCount:new Set(groups.map((_,i)=>root(i))).size};
}

function distanceToSegment(p,x,y){
  const dir=sub(y,x),v=sub(p,x),d=sq(dir);
  const t=d?Math.max(0,Math.min(1,dot(v,dir)/d)):0;
  return sq(sub(v,scale(dir,t)));
}

function distanceToFace(p,a,b,c){
  const ab=sub(b,a),ac=sub(c,a),ap=sub(p,a),normal=cross(ab,ac);
  const n2=sq(normal);
  if(n2){
    const u=dot(cross(ap,ac),normal)/n2,v=dot(cross(ab,ap),normal)/n2;
    if(u>=0&&v>=0&&u+v<=1){const h=dot(ap,normal);return h*h/n2;}
  }
  return Math.min(distanceToSegment(p,a,b),distanceToSegment(p,b,c),distanceToSegment(p,c,a));
}

function distanceIndex(mesh,segments){
  const primitives=(segments||mesh.faces).map(face=>{
    const pts=face.map(i=>mesh.vertices[i]);
    return segments?{pts,mid:middle(...pts),tangent:unit(sub(pts[1],pts[0]))}:
      {pts,mid:avg(...pts),normal:unit(cross(sub(pts[1],pts[0]),sub(pts[2],pts[0])))};
  });
  function build(rows){
    const lo=[Infinity,Infinity,Infinity],hi=[-Infinity,-Infinity,-Infinity];
    for(const tri of rows)for(const p of tri.pts)for(let i=0;i<3;i++){
      lo[i]=Math.min(lo[i],p[i]);hi[i]=Math.max(hi[i],p[i]);
    }
    if(rows.length<=10)return {lo,hi,rows};
    const spans=sub(hi,lo),axis=spans.indexOf(Math.max(...spans));
    rows.sort((a,b)=>a.mid[axis]-b.mid[axis]);
    const half=rows.length>>1;
    return {lo,hi,left:build(rows.slice(0,half)),right:build(rows.slice(half))};
  }
  const root=build(primitives);
  function box(node,p){
    let d=0;
    for(let i=0;i<3;i++){const gap=Math.max(node.lo[i]-p[i],0,p[i]-node.hi[i]);d+=gap*gap;}
    return d;
  }
  return (p,detail)=>{
    let best=Infinity,nearest;
    function visit(node){
      if(node.rows){
        for(const t of node.rows){
          const d=segments?distanceToSegment(p,...t.pts):distanceToFace(p,...t.pts);
          if(d<best){
            best=d;
            if(detail)nearest=t;
          }
        }
        return;
      }
      const l=box(node.left,p),r=box(node.right,p);
      if(l<r){if(l<best)visit(node.left);if(r<best)visit(node.right);}
      else {if(r<best)visit(node.right);if(l<best)visit(node.left);}
    }
    visit(root);
    if(detail==='normal')return nearest.normal;
    if(detail==='tangent')return nearest.tangent;
    if(detail==='offset')return Math.abs(dot(sub(p,nearest.pts[0]),nearest.normal));
    return Math.sqrt(best);
  };
}

function maxSampleDistance(source,distance,boundary){
  let max=0;
  const stride=Math.max(1,Math.ceil(source.faces.length/(MAX_SAMPLES/7)));
  for(let i=0;i<source.faces.length;i+=stride){
    const [a,b,c]=source.faces[i].map(j=>source.vertices[j]);
    for(const p of [a,b,c,middle(a,b),middle(b,c),middle(c,a),avg(a,b,c)])max=Math.max(max,distance(p));
  }
  const edgeStride=Math.max(1,Math.ceil(boundary.length/(MAX_SAMPLES/3)));
  for(let i=0;i<boundary.length;i+=edgeStride){
    const [a,b]=boundary[i].map(j=>source.vertices[j]);
    for(const p of [a,b,middle(a,b)])max=Math.max(max,distance(p));
  }
  return max;
}

// Propagate integer coordinates on a flat triangular tiling. A loop must
// return to precisely the same site; distinct vertices cannot occupy one site.
function unfold(mesh,side){
  const neighbours=new Map(), keys=mesh.faces.map(([a,b,c])=>[[a,b],[b,c],[c,a]].map(([a,b])=>a<b?a+','+b:b+','+a));
  keys.forEach((list,i)=>list.forEach(key=>{
    if(!neighbours.has(key))neighbours.set(key,[]);
    neighbours.get(key).push(i);
  }));
  const plane=new Array(mesh.vertices.length),occupied=new Map();
  function put(id,x,y){
    if(plane[id])return plane[id][0]===x&&plane[id][1]===y;
    const key=x+','+y;
    if(occupied.has(key))return false;
    plane[id]=[x,y];occupied.set(key,id);return true;
  }
  const [a,b,c]=mesh.faces[0];put(a,0,0);put(b,1,0);put(c,0,1);
  const queue=[0],seen=new Set(queue);
  for(let index=0;index<queue.length;index++){
    const t=queue[index],f=mesh.faces[t];
    for(let k=0;k<3;k++){
      const across=neighbours.get(keys[t][k]);if(across.length>2)return;
      const other=across.find(i=>i!==t);
      if(other===undefined)continue;
      const a=f[k],b=f[(k+1)%3],c=f[(k+2)%3],d=mesh.faces[other].find(i=>i!==a&&i!==b);
      if(d===undefined||!put(d,plane[a][0]+plane[b][0]-plane[c][0],plane[a][1]+plane[b][1]-plane[c][1]))return;
      if(!seen.has(other)){seen.add(other);queue.push(other);}
    }
  }
  if(seen.size!==mesh.faces.length||occupied.size!==mesh.vertices.length)return;
  return plane.map(([q,r])=>[(q+r/2)*side,r*side*Math.sqrt(3)/2,0]);
}

// On a sheet extruded along one axis, neighbouring straight rows may hinge by
// any amount. Choosing chords (not arc lengths) keeps all three sides exact.
function extrudedSheet(source,side,centered=false){
  const {vertices,faces}=source;
  const cols=faces[0][1]-faces[0][0];
  if(cols<2||vertices.length%cols!==0)return;
  const rows=vertices.length/cols;
  if(rows<2||faces.length!==2*(rows-1)*(cols-1))return;
  const delta=sub(vertices[(rows-1)*cols],vertices[0]),span=length(delta);
  if(span<side)return;
  const axis=unit(delta),profile=vertices.slice(0,cols),tol=1e-7;
  for(let i=0;i<rows;i++)for(let j=0;j<cols;j++){
    const k=i*cols+j,p=vertices[k];
    if(length(sub(sub(p,profile[j]),scale(delta,i/(rows-1))))>tol||Math.abs(dot(sub(profile[j],profile[0]),axis))>tol)return;
    if(i<rows-1&&j<cols-1){
      const idx=2*(i*(cols-1)+j),f=faces[idx],g=faces[idx+1];
      if(f[0]!==k||f[1]!==k+cols||f[2]!==k+cols+1||g[0]!==k||g[1]!==k+cols+1||g[2]!==k+1)return;
    }
  }
  const rowSpacing=side*Math.sqrt(3)/2,arc=[0];
  for(let k=1;k<cols;k++)arc.push(arc[k-1]+length(sub(profile[k],profile[k-1])));
  function follow(startDistance){
    let k=0;
    while(k<cols-2&&arc[k+1]<=startDistance)k++;
    const segmentLength=arc[k+1]-arc[k];
    if(!(segmentLength>0))return;
    const fraction=(startDistance-arc[k])/segmentLength;
    let cursor=add(profile[k],scale(sub(profile[k+1],profile[k]),fraction)),last=cursor;
    const centres=[cursor],stations=[(k+fraction)/(cols-1)];
    let filled=startDistance;
    while(k<cols-1){
      const next=profile[k+1];
      if(length(sub(next,last))<rowSpacing){cursor=next;k++;continue;}
      const direction=sub(next,cursor),a=sq(direction),d=sub(cursor,last);
      if(a<1e-16){cursor=next;k++;continue;}
      const b=dot(d,direction);
      const t=(-b+Math.sqrt(Math.max(0,b*b-a*(sq(d)-rowSpacing*rowSpacing))))/a;
      if(t<0||t>1+1e-9)return;
      cursor=add(cursor,scale(direction,Math.min(t,1)));centres.push(cursor);last=cursor;
      const segment=sub(next,profile[k]),f=dot(sub(cursor,profile[k]),segment)/sq(segment);
      stations.push((k+f)/(cols-1));filled=arc[k]+f*(arc[k+1]-arc[k]);
      if(t>1-1e-10){cursor=next;k++;}
    }
    return {centres,stations,remainder:arc.at(-1)-filled};
  }
  let rowsOnGuide=follow(0);
  if(!rowsOnGuide)return;
  if(centered&&rowsOnGuide.remainder>tol)rowsOnGuide=follow(rowsOnGuide.remainder/2);
  if(!rowsOnGuide)return;
  const {centres,stations}=rowsOnGuide;
  if(centres.length<2)return;
  const out={vertices:[],faces:[],chart:[],unresolvedCrossings:0};
  const steps=centered?Math.round(span/side):Math.floor(span/side+1e-10),extra=(span-steps*side)/2;
  let previous=[];
  for(const [r,centre] of centres.entries()){
    const odd=r%2,count=steps+1-(centered?0:odd),current=[];
    for(let j=0;j<count;j++){
      current.push(out.vertices.length);
      const position=extra+side*(j+odd/2-(centered ? .25 : 0));
      out.vertices.push(add(centre,scale(axis,position)));
      out.chart.push([position/span,stations[r]]);
    }
    if(r){
      const long=odd?previous:current,short=odd?current:previous;
      for(let j=0;j<short.length&&j+1<long.length;j++){
        out.faces.push(odd?[long[j],long[j+1],short[j]]:[long[j+1],long[j],short[j]]);
        if(j+1<short.length)out.faces.push(odd?[short[j],long[j+1],short[j+1]]:[short[j+1],long[j+1],short[j]]);
      }
    }
    previous=current;
  }
  return out;
}

function chartLookup(source,uv){
  if(!uv||uv.length!==source.vertices.length)return;
  const bins=32,table=Array.from({length:bins*bins},()=>[]);
  const at=n=>Math.max(0,Math.min(bins-1,Math.floor(n*bins)));
  const pairs=new Map(),triangles=[];
  for(const face of source.faces){
    const pts=face.map(i=>uv[i]);
    if(pts.some(p=>!p||!Number.isFinite(p[0])||!Number.isFinite(p[1])))return;
    const [a,b,c]=pts;
    const det=(b[1]-c[1])*(a[0]-c[0])+(c[0]-b[0])*(a[1]-c[1]);
    if(Math.abs(det)<1e-15)continue;
    const t={a,b,c,face,det};triangles.push(t);
    const [lo,hi]=[Math.min,Math.max].map(fn=>[0,1].map(i=>at(fn(...pts.map(p=>p[i])))));
    for(let y=lo[1];y<=hi[1];y++)for(let x=lo[0];x<=hi[0];x++)table[x+y*bins].push(t);
    for(let k=0;k<3;k++){
      const i=face[k],j=face[(k+1)%3],key=i<j?i+','+j:j+','+i;
      if(pairs.has(key))pairs.get(key).count++;else pairs.set(key,{a:uv[i],b:uv[j],count:1});
    }
  }
  if(!triangles.length)return;
  function sample(x,y){
    for(const {a,b,c,face,det} of table[at(x)+bins*at(y)]){
      const u=((b[1]-c[1])*(x-c[0])+(c[0]-b[0])*(y-c[1]))/det;
      const v=((c[1]-a[1])*(x-c[0])+(a[0]-c[0])*(y-c[1]))/det,w=1-u-v;
      if(Math.min(u,v,w)<-1e-8)continue;
      return [0,1,2].map(k=>u*source.vertices[face[0]][k]+v*source.vertices[face[1]][k]+w*source.vertices[face[2]][k]);
    }
  }
  const inner=[...pairs.values()].filter(({a,b,count})=>count===1&&![0,1].some(d=>
    (a[d]<1e-8&&b[d]<1e-8)||(a[d]>1-1e-8&&b[d]>1-1e-8)));
  return {sample,inner};
}

function compactFaces(mesh,keep){
  const ids=new Map(),vertices=[],faces=[];
  for(const face of mesh.faces){
    if(!keep(face))continue;
    faces.push(face.map(i=>{
      if(!ids.has(i)){ids.set(i,vertices.length);vertices.push(mesh.vertices[i]);}
      return ids.get(i);
    }));
  }
  return {vertices,faces,unresolvedCrossings:0};
}

function hingedChart(source,side,uv){
  const domain=chartLookup(source,uv);
  if(!domain)return;
  const cols=81,rows=15,starts=[],ends=[],pairs=[];
  for(let j=0;j<cols;j++){
    const v=j/(cols-1),a=domain.sample(0,v),b=domain.sample(1,v);
    if(a&&b){starts.push(a);ends.push(b);pairs.push(sub(b,a));}
  }
  if(pairs.length<cols/3)return;
  const mean=list=>scale(list.reduce(add,[0,0,0]),1/list.length);
  const delta=mean(pairs),span=length(delta);
  if(span<side)return;
  const axis=unit(delta),origin=mean(starts),profile=[];
  for(let j=0;j<cols;j++){
    const radial=[];
    for(let i=0;i<rows;i++){
      const p=domain.sample(i/(rows-1),j/(cols-1));
      if(p)radial.push(sub(p,scale(axis,dot(sub(p,origin),axis))));
    }
    if(!radial.length)return;
    profile.push(mean(radial));
  }
  const vertices=[...profile,...profile.map(p=>add(p,delta))],faces=[];
  for(let j=0;j<cols-1;j++)faces.push([j,cols+j,cols+j+1],[j,cols+j+1,j+1]);
  const strip=extrudedSheet({vertices,faces},side);
  if(!strip?.faces.length)return;
  if(!domain.inner.length)return strip;
  const orient=(a,b,c)=>(b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0]);
  function inside(p,f){
    const sign=f.map((a,k)=>orient(a,f[(k+1)%3],p));
    return sign.every(s=>s>1e-10)||sign.every(s=>s< -1e-10);
  }
  return compactFaces(strip,face=>{
    const f=face.map(i=>strip.chart[i]);
    if(!domain.sample(...[0,1].map(d=>(f[0][d]+f[1][d]+f[2][d])/3))||!f.every(p=>domain.sample(...p)))return false;
    return !domain.inner.some(({a,b})=>inside(a,f)||inside(b,f)||f.some((p,k)=>{
      const q=f[(k+1)%3];
      return orient(p,q,a)*orient(p,q,b)<-1e-16 && orient(a,b,p)*orient(a,b,q)<-1e-16;
    }));
  });
}

function outlineStats(mesh,segments,distance){
  const stride=Math.max(1,Math.ceil(segments.length/(MAX_SAMPLES/3)));
  let max=0,sum=0,count=0,angularSum=0,totalLength=0;
  for(let i=0;i<segments.length;i+=stride){
    const [a,b]=segments[i].map(j=>mesh.vertices[j]),mid=middle(a,b),delta=sub(b,a);
    const span=length(delta),unitTangent=scale(delta,1/span);
    const angle=Math.acos(Math.min(1,Math.abs(dot(unitTangent,distance(mid,'tangent')))))*180/Math.PI;
    angularSum+=span*angle*angle;totalLength+=span;
    for(const p of [a,b,mid]){
      const d=distance(p);max=Math.max(max,d);sum+=d*d;count++;
    }
  }
  return {max,rms:Math.sqrt(sum/count),rmsTangentDegrees:Math.sqrt(angularSum/totalLength)};
}

function anglesToGuide(mesh,nearest){
  const toDegrees=c=>Math.acos(Math.max(-1,Math.min(1,c)))*180/Math.PI;
  const faces=mesh.faces.map(face=>{
    const [a,b,c]=face.map(i=>mesh.vertices[i]);
    const normal=unit(cross(sub(b,a),sub(c,a)));
    const guide=nearest(avg(a,b,c),'normal');
    return {normal,guide,degrees:toDegrees(Math.abs(dot(normal,guide)))};
  });
  const owners=new Map();
  let maxExcessBendDegrees=0,angleSum=0;
  for(let f=0;f<faces.length;f++){
    const {normal,guide,degrees}=faces[f];angleSum+=degrees**2;
    for(let k=0;k<3;k++){
      const a=mesh.faces[f][k],b=mesh.faces[f][(k+1)%3],forward=a<b,key=forward?a+','+b:b+','+a;
      const owner=owners.get(key);
      if(!owner){owners.set(key,{f,forward});continue;}
      const neighbor=faces[owner.f],sign=forward===owner.forward?-1:1;
      const bend=toDegrees(sign*dot(normal,neighbor.normal));
      // Source triangles may have either winding. On a smooth guide the angle
      // between their unoriented normal axes remains small across the edge.
      const guideBend=toDegrees(Math.abs(dot(guide,neighbor.guide)));
      maxExcessBendDegrees=Math.max(maxExcessBendDegrees,bend-guideBend);
    }
  }
  return {rmsNormalDegrees:Math.sqrt(angleSum/faces.length),maxExcessBendDegrees};
}

// Preview limits are expressed in units of the selected module. A boundary
// can fall inside the last whole triangle. A candidate which leaves the
// surface or misses more than one module is not a usable shape approximation.
const previewLimits={coverage:1,normalOffset:.25,rmsNormalDegrees:30,excessBendDegrees:30};

function measure(mesh,source,sourceInfo,sourceDistance,sourceOutline,sideMM,method){
  if(!mesh?.faces.length)return null;
  const {boundarySegments,...topo}=topology(mesh,sideMM);
  const epsilon=Math.max(1e-5,sideMM*1.1e-8);
  if(topo.maxEdgeErrorMM>epsilon||topo.componentCount!==1||topo.nonManifoldEdges||!topo.validBoundary||
     topo.boundaryLoops!==sourceInfo.boundaryLoops||topo.euler!==sourceInfo.euler||mesh.unresolvedCrossings)return null;
  const flatVertices=unfold(mesh,sideMM);
  if(!flatVertices)return null;
  const meshDistance=distanceIndex(mesh);
  const shapeToMeshMM=maxSampleDistance(source,meshDistance,sourceInfo.boundarySegments);
  const meshToShapeMM=maxSampleDistance(mesh,sourceDistance,boundarySegments);
  const targetOutline=distanceIndex(mesh,boundarySegments);
  const meshOutline=outlineStats(mesh,boundarySegments,sourceOutline);
  const shapeOutline=outlineStats(source,sourceInfo.boundarySegments,targetOutline);
  const maxOutlineErrorMM=Math.max(meshOutline.max,shapeOutline.max);
  const rmsOutlineErrorMM=Math.max(meshOutline.rms,shapeOutline.rms);
  const rmsOutlineTangentDegrees=Math.max(meshOutline.rmsTangentDegrees,shapeOutline.rmsTangentDegrees);
  // A free mesh edge may overhang the outline within one module. Measure its
  // normal displacement separately so tangential overhang is not counted as
  // a bulge in the interior of the roof.
  const maxNormalOffsetMM=maxSampleDistance(mesh,p=>sourceDistance(p,'offset'),boundarySegments);
  const {rmsNormalDegrees,maxExcessBendDegrees}=anglesToGuide(mesh,sourceDistance);
  const maxSampleDeviationMM=Math.max(shapeToMeshMM,meshToShapeMM);
  const fitStatus=Math.max(maxSampleDeviationMM,maxOutlineErrorMM)<=epsilon&&rmsNormalDegrees<1e-4?'fit':'approximation';
  const fitScore=fitStatus==='fit'?0:Math.max(Math.max(maxSampleDeviationMM,maxOutlineErrorMM)/(sideMM*previewLimits.coverage),
    maxNormalOffsetMM/(sideMM*previewLimits.normalOffset),rmsNormalDegrees/previewLimits.rmsNormalDegrees,
    maxExcessBendDegrees/previewLimits.excessBendDegrees);
  const {chart,...geometry}=mesh;
  return {...geometry,...topo,flatVertices,sideMM,shapeToMeshMM,meshToShapeMM,maxSampleDeviationMM,
    rmsNormalDegrees,maxExcessBendDegrees,maxNormalOffsetMM,maxOutlineErrorMM,rmsOutlineErrorMM,rmsOutlineTangentDegrees,meshOutlineToShapeMM:meshOutline.max,shapeOutlineToMeshMM:shapeOutline.max,fitScore,fitStatus,method};
}

export function generateFixedTriangles(surface,sideMM){
  if(!Number.isFinite(sideMM)||sideMM<=0)throw Error('Wpisz dodatnią długość boku w milimetrach.');
  const source=readSurface(surface);
  const expected=source.area/(Math.sqrt(3)*sideMM*sideMM/4);
  if(expected>maxWork)throw Error('Przy tej długości boku siatka jest za duża do podglądu. Zwiększ długość boku.');
  const unsupported=fitReason=>({fitStatus:'unsupported',fitReason,sideMM,vertices:[],faces:[]});
  const joined=weld(source),sourceInfo=topology(joined,sideMM);
  if(sourceInfo.componentCount!==1||sourceInfo.nonManifoldEdges||!sourceInfo.validBoundary)
    return unsupported('Powierzchnia zawiera rozdzielone fragmenty lub rozgałęzione krawędzie. Wybierz jeden ciągły płat.');
  if(!sourceInfo.boundaryLoops)
    return unsupported('Ta powierzchnia jest zamknięta. Wyznacz linię rozcięcia, aby rozłożyć ją w jeden płaski plaster.');
  const sourceDistance=distanceIndex(source),sourceOutline=distanceIndex(joined,sourceInfo.boundarySegments);
  let best=null;
  function consider(mesh,method){
    const checked=measure(mesh,joined,sourceInfo,sourceDistance,sourceOutline,sideMM,method);
    if(!checked)return;
    const rank=m=>m.fitScore+.15*m.rmsOutlineErrorMM/sideMM+.4*m.rmsOutlineTangentDegrees/90;
    if(!best||(checked.fitScore<=1&&best.fitScore>1)||
      ((checked.fitScore<=1)===(best.fitScore<=1)&&rank(checked)<rank(best)))best=checked;
  }
  if(sourceInfo.maxEdgeErrorMM<=Math.max(1e-7,sideMM*1e-8)){
    consider(joined,'source-equilateral');
    if(best?.fitStatus==='fit')return best;
  }
  let guide=source,extrusion=extrudedSheet(guide,sideMM);
  if(!extrusion){
    guide=extrudedFromFaces(source,sideMM,canonical=>canonical);
    if(guide)extrusion=extrudedSheet(guide,sideMM);
  }
  if(extrusion){
    consider(extrusion,'extruded-profile');
    consider(extrudedSheet(guide,sideMM,true),'extruded-profile');
    consider(crosswiseExtrusion(guide,sideMM),'crosswise-profile');
  }
  const material=surface.uv?surface:!extrusion?projectedSheetChart(source):null;
  if(material&&best?.fitStatus!=='fit'){
    const method=surface.uv?'surface-uv':'projected-chart';
    for(const options of [undefined,{balanceEdges:true},{rowsAlongU:true,balanceEdges:true},{rowsAlongU:true,balanceEdges:true,smoothFit:true}]){
      const initial=surfaceTriangleCandidate(material,sideMM,options);
      if(initial?.faces.length)consider(settleSheet(initial,sideMM),method);
    }
    if(surface.uv&&!extrusion)consider(hingedChart(source,sideMM,surface.uv),'hinged-profile');
  }
  if(best?.fitScore<=1)return best;
  if(best){
    const tests=[
      [best.maxOutlineErrorMM,sideMM*previewLimits.coverage,'Odchylenie obrysu','mm'],
      [best.maxSampleDeviationMM,sideMM*previewLimits.coverage,'Odchylenie od powierzchni na próbkach','mm'],
      [best.maxNormalOffsetMM,sideMM*previewLimits.normalOffset,'Odejście od płaszczyzny powierzchni','mm'],
      [best.rmsNormalDegrees,previewLimits.rmsNormalDegrees,'Średnie odchylenie nachylenia pól (RMS)','°'],
      [best.maxExcessBendDegrees,previewLimits.excessBendDegrees,'Dodatkowe załamanie na wspólnej krawędzi','°']
    ];
    const [value,limit,label,unit]=tests.sort((a,b)=>b[0]/b[1]-a[0]/a[1])[0];
    const format=n=>n.toLocaleString('pl-PL',{maximumFractionDigits:1})+(unit==='°'?'':' ')+unit;
    return unsupported(label+' wynosi '+format(value)+'. Limit tego podglądu wynosi '+format(limit)+'. Spróbuj krótszego boku lub zmień krzywiznę.');
  }
  return unsupported('Dla tej powierzchni i długości boku generator nie znalazł jednego rozwijalnego plastra ze wspólnymi równymi krawędziami.');
}
