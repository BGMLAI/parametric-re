const add=(a,b)=>a.map((n,i)=>n+b[i]);
const sub=(a,b)=>a.map((n,i)=>n-b[i]);
const mul=(a,t)=>a.map(n=>n*t);
const dot=(a,b)=>a.reduce((s,n,i)=>s+n*b[i],0);
const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const norm=a=>Math.hypot(...a);
const unit=a=>mul(a,1/(norm(a)||1));
const dist=(a,b)=>norm(sub(a,b));
const avg=(a,b)=>mul(add(a,b),.5);
const key=(a,b)=>Math.min(a,b)+','+Math.max(a,b);
const xyz=(pts,w)=>pts[0].map((_,j)=>w.reduce((sum,n,i)=>sum+n*pts[i][j],0));
const standard=[[1,0,0],[0,1,0],[0,0,1]];
const dataCache=new WeakMap();

function database(mesh){
  let db=dataCache.get(mesh);if(db)return db;
  const owners=new Map(),neighbors=mesh.faces.map(()=>[]),byGroup=new Map();
  const info=mesh.faces.map((f,i)=>{
    const pts=f.map(v=>mesh.vertices[v]),n=unit(cross(sub(pts[1],pts[0]),sub(pts[2],pts[0])));
    const g=mesh.faceMeta?.[i]?.group??'';
    if(!byGroup.has(g))byGroup.set(g,[]);byGroup.get(g).push(i);
    for(let j=0;j<3;j++){
      const a=f[j],b=f[(j+1)%3],k=key(a,b);
      if(owners.has(k)){
        const other=owners.get(k),mid=avg(mesh.vertices[a],mesh.vertices[b]);
        neighbors[i].push([other,mid]);neighbors[other].push([i,mid]);
      }else owners.set(k,i);
    }
    return {pts,n,g,c:xyz(pts,[1/3,1/3,1/3])};
  });
  const lo=[Infinity,Infinity,Infinity],hi=lo.map(()=>-Infinity);
  for(const v of mesh.vertices)for(let j=0;j<3;j++){lo[j]=Math.min(lo[j],v[j]);hi[j]=Math.max(hi[j],v[j]);}
  const signature=[mesh.faces.length,mesh.vertices.length,...['width','length','height','opening'].map(k=>mesh.state?.[k]??0)].join('/');
  db={info,neighbors,byGroup,lo,hi,signature};dataCache.set(mesh,db);return db;
}
function nearest(pts,p){
  const [a,b,c]=pts,u=sub(b,a),v=sub(c,a),w=sub(p,a),uu=dot(u,u),uv=dot(u,v),vv=dot(v,v);
  const det=uu*vv-uv*uv;
  if(det>0){const s=(dot(u,w)*vv-dot(v,w)*uv)/det,t=(dot(v,w)*uu-dot(u,w)*uv)/det;
    if(s>=0&&t>=0&&s+t<=1)return [1-s-t,s,t];}
  let result,minimum=Infinity;
  for(let i=0;i<3;i++){const j=(i+1)%3,d=sub(pts[j],pts[i]);
    const t=Math.max(0,Math.min(1,dot(sub(p,pts[i]),d)/(dot(d,d)||1))),weights=[0,0,0];
    weights[i]=1-t;weights[j]=t;const distance=dist(xyz(pts,weights),p);
    if(distance<minimum){minimum=distance;result=weights;}}
  return result;
}
function makeAnchor(db,hit){
  const i=hit.faceIndex,w=hit.barycentric,info=db.info[i];if(!info||w?.length!==3)return null;
  const p=xyz(info.pts,w);
  return {faceIndex:i,barycentric:w.slice(),group:info.g,s:db.signature,
    normalized:p.map((n,j)=>(n-db.lo[j])/(db.hi[j]-db.lo[j]||1))};
}
function anchor(db,a){
  if(!a)return null;
  let i=a.faceIndex,w=a.barycentric;
  if(a.s!==db.signature||!db.info[i]||db.info[i].g!==a.group){
    const p=a.normalized.map((n,j)=>db.lo[j]+n*(db.hi[j]-db.lo[j]));
    let least=Infinity;i=-1;
    for(const j of db.byGroup.get(a.group)||[]){const q=db.info[j],ws=nearest(q.pts,p),d=dist(xyz(q.pts,ws),p);
      if(d<least){least=d;i=j;w=ws;}}
  }
  return i>=0?{faceIndex:i,barycentric:w,point:xyz(db.info[i].pts,w),normal:db.info[i].n}:null;
}

// Connect clicks by walking through actual triangles and their common edges.
// No segment can cut across a skylight, doorway, or disconnected wall.
function pathBetween(db,a,b){
  if(a.faceIndex===b.faceIndex)return {points:[a.point,b.point],faces:[a.faceIndex]};
  const start=a.faceIndex,end=b.faceIndex,prev=new Map(),best=new Map([[start,0]]),open=new Set([start]);
  while(open.size){
    let at,score=Infinity;
    for(const id of open){const estimate=best.get(id)+dist(db.info[id].c,db.info[end].c);
      if(estimate<score){at=id;score=estimate;}}
    if(at===end)break;
    open.delete(at);
    for(const [next,mid] of db.neighbors[at]){
      const cost=best.get(at)+dist(db.info[at].c,db.info[next].c);
      if(cost>=(best.get(next)??Infinity))continue;
      best.set(next,cost);prev.set(next,[at,mid]);open.add(next);
    }
  }
  if(!prev.has(end))return null;
  const points=[b.point],faces=[end];let current=end;
  while(current!==start){const [before,mid]=prev.get(current);points.push(mid);faces.push(before);current=before;}
  points.push(a.point);return {points:points.reverse(),faces:faces.reverse()};
}
function feature(db,entry){
  const anchors=entry.anchors.map(a=>anchor(db,a));if(anchors.some(a=>!a)||!anchors.length)return null;
  const points=[anchors[0].point],route=[anchors[0].faceIndex],faces=new Set([anchors[0].faceIndex]);
  for(let i=1;i<anchors.length;i++){const segment=pathBetween(db,anchors[i-1],anchors[i]);if(!segment)return null;
    points.push(...segment.points.slice(1));route.push(...segment.faces);for(const f of segment.faces)faces.add(f);}
  return {entry,anchors,points,faces,route};
}
function pointSegment(p,a,b){
  const d=sub(b,a),t=Math.max(0,Math.min(1,dot(sub(p,a),d)/(dot(d,d)||1)));
  return dist(p,add(a,mul(d,t)));
}
function pathDistance(p,f){
  if(f.points.length===1)return dist(p,f.points[0]);let d=Infinity;
  for(let i=1;i<f.points.length;i++)d=Math.min(d,pointSegment(p,f.points[i-1],f.points[i]));
  return d;
}
function reach(db,f){
  const queue=[...f.faces],found=new Set(queue),visited=new Set(queue),radius=f.entry.radius;
  while(queue.length){const i=queue.pop();
    for(const [j,edge] of db.neighbors[i]){
      if(visited.has(j))continue;
      if(pathDistance(edge,f)>radius+Math.max(...db.info[j].pts.map(p=>dist(p,db.info[j].c))))continue;
      // Cut only the sheet visible at the click. A local indentation can
      // spread across a folded edge, but a circular opening cannot drill a back wall.
      if(f.entry.type==='hole'&&dot(db.info[j].n,f.anchors[0].normal)<.45)continue;
      visited.add(j);found.add(j);queue.push(j);
    }
  }
  return found;
}
function displacement(p,features){
  let offset=[0,0,0];
  for(const f of features){if(f.entry.type==='hole')continue;
    const d=pathDistance(p,f)/f.entry.radius;if(d>=1)continue;
    const w=(1-d*d)**3;offset=add(offset,mul(f.entry.offset,w));}
  return offset;
}
function holeFrame(f){
  const n=f.anchors[0].normal,axis=Math.abs(n[2])<.8?[0,0,1]:[0,1,0],x=unit(cross(axis,n)),y=cross(n,x);
  return Array.from({length:24},(_,i)=>{
    const a=(i+.5)*Math.PI/12;
    return {n:add(mul(x,Math.cos(a)),mul(y,Math.sin(a))),d:f.entry.radius*Math.cos(Math.PI/24)};
  });
}
function clip(poly,distances,positive){
  const out=[];let i=poly.length-1;
  for(let j=0;j<poly.length;i=j++){
    const p=poly[i],q=poly[j],a=positive?distances[i]:-distances[i],b=positive?distances[j]:-distances[j];
    if((a>=0)!==(b>=0)){const t=a/(a-b);out.push(p.map((v,k)=>v+t*(q[k]-v)));}
    if(b>=0)out.push(q);
  }
  return out;
}
function subtractHole(poly,pts,f){
  const signed=(q,plane)=>dot(sub(xyz(pts,q),f.points[0]),plane.n)-plane.d;
  // Fast reject also avoids introducing tessellation lines far from an opening.
  if(f.planes.some(p=>poly.every(q=>signed(q,p)>=-1e-7)))return [poly];
  let inside=poly;const output=[];
  for(const plane of f.planes){
    if(!inside.length)break;
    const ds=inside.map(q=>signed(q,plane));if(ds.every(d=>d<=1e-7))continue;
    const outside=clip(inside,ds,true);if(outside.length>=3)output.push(outside);
    inside=clip(inside,ds,false);
  }
  return output;
}

// A clipping plane can split one side of a neighbour's shared edge or an
// earlier convex fragment. Split the same edge on both sides of the join.
function conformBoundaries(vertices,originalCount,faces,meta,source){
  if(vertices.length===originalCount)return {faces,faceMeta:meta,surfaceSource:source};
  const candidates=Array.from({length:vertices.length-originalCount},(_,i)=>i+originalCount).sort((a,b)=>vertices[a][0]-vertices[b][0]);
  const out=[],tags=[],refs=[],cache=new Map(),tol=.00001;
  function splits(i,j){
    const k=key(i,j);
    if(!cache.has(k)){
      const a=vertices[Math.min(i,j)],b=vertices[Math.max(i,j)],dx=sub(b,a),dd=dot(dx,dx),span=Math.sqrt(dd);
      const xmin=Math.min(a[0],b[0])-tol,xmax=Math.max(a[0],b[0])+tol;
      let lo=0,hi=candidates.length;while(lo<hi){const m=(lo+hi)>>1;if(vertices[candidates[m]][0]<xmin)lo=m+1;else hi=m;}
      const hits=[];
      for(let p=lo;p<candidates.length;p++){
        const id=candidates[p],q=vertices[id];
        if(q[0]>xmax)break;
        if(id===i||id===j)continue;
        const delta=sub(q,a),t=dot(delta,dx)/dd;
        if(t*span<=tol||(1-t)*span<=tol)continue;
        if(Math.hypot(...delta.map((n,d)=>n-dx[d]*t))<tol)hits.push([id,t]);
      }
      cache.set(k,hits.sort((a,b)=>a[1]-b[1]));
    }
    const result=cache.get(k);return i<j?result:result.map(([id,t])=>[id,1-t]).reverse();
  }
  for(let i=0;i<faces.length;i++){
    const f=faces[i],s=source[i],chain=[];
    for(let k=0;k<3;k++){
      const next=(k+1)%3,a=f[k],b=f[next],w=s.barycentric[k],v=s.barycentric[next];
      chain.push([a,w]);
      for(const [id,t] of splits(a,b))chain.push([id,w.map((n,j)=>n+t*(v[j]-n))]);
    }
    if(chain.length===3){out.push(f);tags.push(meta[i]);refs.push(s);continue;}
    const center=vertices.length;vertices.push(xyz(f.map(id=>vertices[id]),[1/3,1/3,1/3]));
    const cw=xyz(s.barycentric,[1/3,1/3,1/3]);
    for(let j=0;j<chain.length;j++){
      const [a,w]=chain[j],[b,v]=chain[(j+1)%chain.length];if(a===b)continue;
      const ids=[a,b,center];out.push(ids);tags.push({...meta[i],half:-1,corners:ids.slice()});
      refs.push({faceIndex:s.faceIndex,barycentric:[w,v,cw]});
    }
  }
  return {faces:out,faceMeta:tags,surfaceSource:refs};
}

export function applyBuildingSurfaceTools(surface,state){
  const entries=state?.surfaceEdits??[];
  if(!entries.length)return surface;
  const db=database(surface),features=entries.map(e=>feature(db,e)).filter(Boolean);
  if(!features.length)return surface;
  const perFace=surface.faces.map(()=>[]),perVertex=surface.vertices.map(()=>new Set());
  for(const f of features){
    f.reach=reach(db,f);if(f.entry.type==='hole')f.planes=holeFrame(f);
    for(const i of f.reach){perFace[i].push(f);for(const j of surface.faces[i])perVertex[j].add(f);}
  }
  const moved=surface.vertices.map((p,i)=>add(p,displacement(p,perVertex[i])));
  const vertices=moved.slice(),faces=[],faceMeta=[],surfaceSource=[],lookup=new Map();
  const point=(q,fi)=>{
    for(let k=0;k<3;k++)if(q[k]>=1-1e-10)return surface.faces[fi][k];
    const p=xyz(surface.faces[fi].map(i=>moved[i]),q),id=p.map(x=>Math.round(x*1e6)).join(',');
    if(!lookup.has(id)){lookup.set(id,vertices.length);vertices.push(p);}return lookup.get(id);
  };
  for(let fi=0;fi<surface.faces.length;fi++){
    const pts=db.info[fi].pts,meta=surface.faceMeta?.[fi]||{};
    let polys=[standard];
    for(const f of perFace[fi])if(f.entry.type==='hole')polys=polys.flatMap(poly=>subtractHole(poly,pts,f));
    for(const poly of polys)for(let j=1;j+1<poly.length;j++){
      const w=[poly[0],poly[j],poly[j+1]],ids=w.map(q=>point(q,fi));
      if(new Set(ids).size<3||norm(cross(sub(vertices[ids[1]],vertices[ids[0]]),sub(vertices[ids[2]],vertices[ids[0]])))<1e-6)continue;
      faces.push(ids);faceMeta.push(poly===standard?meta:{...meta,half:-1,corners:ids.slice()});
      surfaceSource.push({faceIndex:fi,barycentric:w});
    }
  }
  const net=conformBoundaries(vertices,surface.vertices.length,faces,faceMeta,surfaceSource);
  return {...surface,vertices,...net,toolFeatures:features,
    toolPosition:(f,a)=>xyz(surface.faces[a.faceIndex].map(i=>moved[i]),a.barycentric)};
}

// The projection belongs to the editor. Both hit tests and displacements
// therefore keep working after a camera orbit, object rotation, or plane cut.
export function bindBuildingSurfaceTools(dialog,host,{getState,change,sampleHit,project,getBaseSurface,getEditedSurface}){
  const state=getState();state.surfaceEdits??=[];
  const canvas=dialog.querySelector('[data-building-preview]');
  const stage=document.createElement('div');stage.style.position='relative';canvas.before(stage);stage.append(canvas);
  const NS='http://www.w3.org/2000/svg';
  const overlay=document.createElementNS(NS,'svg');overlay.setAttribute('aria-hidden','true');
  overlay.style.cssText='position:absolute;inset:0;width:100%;height:100%;pointer-events:none;overflow:visible';stage.append(overlay);
  const bar=document.createElement('div');bar.style.cssText='display:flex;gap:5px;flex-wrap:wrap';
  const status=document.createElement('p');status.setAttribute('role','status');
  const editor=document.createElement('div');editor.style.cssText='display:flex;flex-wrap:wrap;gap:6px;align-items:center';
  const choose=document.createElement('select');choose.setAttribute('aria-label','Element powierzchni');
  choose.dataset.buildingFeature='';editor.append(choose);
  host.append(bar,status,editor);
  let mode='',draft=[],selected=state.surfaceEdits[0]?.id,grab,markers=[];
  const caption={point:'Punkt',line:'Linia',hole:'Otwór'};
  const button=(id,title,fn)=>{
    const b=document.createElement('button');b.type='button';b.dataset.buildingAction=id;b.textContent=title;b.onclick=fn;bar.append(b);return b;
  };
  const start=(next)=>{
    mode=mode===next?'':next;draft=[];status.textContent=mode==='line'?'Wskaż co najmniej dwa miejsca na powierzchni.':mode?'Kliknij widoczną ścianę lub dach.':'';
    refreshControls();paint();
  };
  const addPoint=button('add-point','Dodaj punkt',()=>start('point'));
  const addLine=button('add-line','Rysuj linię',()=>start('line'));
  const addHole=button('add-hole','Dodaj otwór',()=>start('hole'));
  const finish=button('finish-line','Zakończ linię',()=>{
    if(draft.length<2)return;const g=database(getBaseSurface());
    if(!feature(g,{anchors:draft})){status.textContent='Te punkty leżą na osobnych powierzchniach.';return;}
    append('line',draft.slice());
  });
  const cancel=button('cancel-line','Anuluj linię',()=>start('line'));
  const selectedEntry=()=>state.surfaceEdits.find(e=>e.id===selected);
  const inputs=new Map();
  for(const [attr,title] of [['radius','Promień (mm)'],['x','X (mm)'],['y','Y (mm)'],['z','Z (mm)']]){
    const label=document.createElement('label'),input=document.createElement('input');input.type='number';input.step='any';
    input.style.width='62px';input.dataset.buildingEditControl=attr;if(attr==='radius')input.min='10';
    label.append(title+' ',input);editor.append(label);inputs.set(attr,{input,label});
    input.addEventListener('input',e=>{
      e.stopPropagation();const entry=selectedEntry(),n=input.valueAsNumber;
      if(!entry||!Number.isFinite(n)||(attr==='radius'&&n<10))return;
      if(attr==='radius')entry.radius=n;else entry.offset['xyz'.indexOf(attr)]=n;
      change();paint();
    });
  }
  const remove=document.createElement('button');remove.type='button';remove.textContent='Usuń element';
  remove.onclick=()=>{state.surfaceEdits=state.surfaceEdits.filter(e=>e.id!==selected);selected=state.surfaceEdits.at(-1)?.id;change();refreshControls();paint();};
  editor.append(remove);choose.onchange=()=>{selected=choose.value;refreshControls();paint();};
  function refreshControls(){
    for(const [id,b] of [['point',addPoint],['line',addLine],['hole',addHole]])b.setAttribute('aria-pressed',String(mode===id));
    finish.hidden=cancel.hidden=mode!=='line';finish.disabled=draft.length<2;
    const entry=selectedEntry();editor.style.display=state.surfaceEdits.length?'flex':'none';
    choose.replaceChildren(...state.surfaceEdits.map((e,i)=>new Option(caption[e.type]+' '+(i+1),e.id,false,e.id===selected)));
    for(const [name,{label,input}] of inputs){
      label.hidden=!entry||(name!=='radius'&&entry.type==='hole');
      if(entry)input.value=name==='radius'?entry.radius:entry.offset?.['xyz'.indexOf(name)]??0;
    }
  }
  function append(type,anchors){
    const entry={id:crypto.randomUUID(),type,anchors,radius:type==='hole'?350:1150,offset:[0,0,0]};
    state.surfaceEdits.push(entry);selected=entry.id;mode='';draft=[];
    change();refreshControls();paint();status.textContent=type==='hole'?'Wycięto otwór.':'Przeciągnij uchwyt lub zmień przesunięcie w milimetrach.';
  }
  function drawPath(points,rect,color){
    const projected=points.map(project);if(projected.some(p=>!p)||projected.length<2)return;
    const line=document.createElementNS(NS,'polyline');
    line.setAttribute('points',projected.map(p=>(p.x-rect.x)+','+(p.y-rect.y)).join(' '));
    line.setAttribute('stroke',color);line.setAttribute('stroke-width','2');line.setAttribute('fill','none');overlay.append(line);
  }
  function paint(){
    overlay.replaceChildren();markers=[];
    const base=getBaseSurface(),edited=getEditedSurface();if(!base||!edited)return;
    const db=database(base),rect=stage.getBoundingClientRect();
    const extra=draft.length?feature(db,{anchors:draft,type:'line',offset:[0,0,0]}):null;
    for(const f of [...(edited.toolFeatures||[]),...(extra?[extra]:[])]){
      const color=f.entry.id===selected?'#992f74':'#19685e';
      // Offset intermediate line samples using the same deformed face as hit testing.
      if(f.points.length>1){
        const linePoints=f.points.map((p,i)=>{
          if(!edited.toolPosition)return p;
          const fi=f.route?.[i]??f.anchors[i===0?0:f.anchors.length-1].faceIndex;
          const hit={faceIndex:fi,barycentric:nearest(db.info[fi].pts,p)};
          return edited.toolPosition(f,hit);
        });
        drawPath(linePoints,rect,color);
      }
      for(let i=0;i<f.anchors.length;i++){
        const a=f.anchors[i];
        const p=edited.toolPosition?.(f,a)??a.point,screen=project(p);if(!screen)continue;
        const x=screen.x-rect.x,y=screen.y-rect.y,c=document.createElementNS(NS,'circle');
        c.setAttribute('cx',x);c.setAttribute('cy',y);c.setAttribute('r',f.entry.id===selected?5.5:4.5);
        c.setAttribute('fill',color);c.setAttribute('stroke','white');c.setAttribute('stroke-width','2');overlay.append(c);
        if(f.entry.id)markers.push({screen,p,entry:f.entry,index:i});
      }
    }
  }
  function localPlane(point){
    const p=project(point);if(!p)return null;
    const diffs=standard.map(axis=>project(add(point,mul(axis,100))));
    if(diffs.some(q=>!q))return null;
    const x=diffs.map(v=>(v.x-p.x)/100),y=diffs.map(v=>(v.y-p.y)/100),xx=dot(x,x),yy=dot(y,y),xy=dot(x,y),det=xx*yy-xy*xy;
    return det>1e-18?(dx,dy)=>x.map((n,i)=>(n*(yy*dx-xy*dy)+y[i]*(xx*dy-xy*dx))/det):null;
  }
  canvas.addEventListener('pointerdown',e=>{
    if(e.button!==0)return;
    if(mode){
      e.preventDefault();e.stopImmediatePropagation();const hit=sampleHit(e.clientX,e.clientY);
      if(!hit){status.textContent='Kliknij w materiał. W tym miejscu jest prześwit.';return;}
      const a=makeAnchor(database(getBaseSurface()),hit);
      if(mode==='line'){
        if(draft.length&&!feature(database(getBaseSurface()),{anchors:[draft.at(-1),a]})){status.textContent='Wybierz punkt na połączonej powierzchni.';return;}
        draft.push(a);status.textContent='Punkty linii: '+draft.length;refreshControls();paint();
      }else append(mode,[a]);
      return;
    }
    const nearest=markers.map(m=>({m,d:Math.hypot(e.clientX-m.screen.x,e.clientY-m.screen.y)})).filter(m=>m.d<12).sort((a,b)=>a.d-b.d)[0]?.m;
    if(!nearest)return;
    e.preventDefault();e.stopImmediatePropagation();selected=nearest.entry.id;
    grab={id:e.pointerId,marker:nearest,origin:[e.clientX,e.clientY],base:nearest.entry.offset.slice(),plane:localPlane(nearest.p)};
    canvas.setPointerCapture(e.pointerId);refreshControls();paint();
  },true);
  canvas.addEventListener('pointermove',e=>{
    if(!grab||grab.id!==e.pointerId)return;
    e.preventDefault();e.stopImmediatePropagation();const {marker,origin,base,plane}=grab,entry=marker.entry;
    if(entry.type==='hole'){
      const hit=sampleHit(e.clientX,e.clientY);if(hit)entry.anchors[0]=makeAnchor(database(getBaseSurface()),hit);
    }else if(plane)entry.offset=add(base,plane(e.clientX-origin[0],e.clientY-origin[1]));
    change();refreshControls();paint();
  },true);
  const release=e=>{if(grab?.id===e.pointerId)grab=null;};
  canvas.addEventListener('pointerup',release);canvas.addEventListener('pointercancel',release);
  canvas.addEventListener('lostpointercapture',release);
  canvas.addEventListener('parametric:preview-drawn',paint);
  dialog.addEventListener('parametric:geometry-changed',paint);
  refreshControls();paint();
}
