import {addVisibleStroke,installStrokeInteraction} from "./linie-gest.mjs?v=rada-20261210";

function makeGuides(mesh,state,matrix,lattice,surfaceGeometry,scene,curves,shell,handleMaterial) {
  const cuts=(state.planeCuts||[]).filter(c=>c.enabled), m=matrix.elements;
  const groups=new Map(['left','leftMid','ridge','rightMid','right','start','end'].map(key=>[key,{positions:[],seen:new Set()}]));
  const pos=mesh.positions, uv=mesh.uv;
  function clip(a,b){
    let first=0,last=1;
    for(const cut of cuts){
      const distance=p=>cut.normal.reduce((sum,n,k)=>sum+n*(m[k]*p[0]+m[4+k]*p[1]+m[8+k]*p[2]+m[12+k]-cut.origin[k]),0)*(cut.keep===-1?-1:1);
      const da=distance(a),db=distance(b);
      if(da<0&&db<0)return null;
      if((da<0)!==(db<0)){const t=da/(da-db);if(da<0)first=Math.max(first,t);else last=Math.min(last,t);}
    }
    if(last<=first)return null;
    return [first,last].map(t=>a.map((value,k)=>value+(b[k]-value)*t));
  }
  for(let f=0;f<pos.length/9;f++){
    const k=f*6,p=f*9;
    const area=(uv[k+2]-uv[k])*(uv[k+5]-uv[k+1])-(uv[k+4]-uv[k])*(uv[k+3]-uv[k+1]);
    if(Math.abs(area)<1e-12||(!state.formaZwijana&&area<0))continue;
    for(let i=0;i<3;i++){
      const j=(i+1)%3;
      const u1=uv[k+i*2],u2=uv[k+j*2],v1=uv[k+i*2+1],v2=uv[k+j*2+1];
      let name, a, b;
      if(v1===v2 && Number.isInteger(v1*4)){
        name=['left','leftMid','ridge','rightMid','right'][v1*4]; a=u1; b=u2;
      }else if(u1===u2 && (u1===0 || u1===1)){
        name=u1===0?'start':'end'; a=v1; b=v2;
      }else continue;
      const group=groups.get(name);
      const key=(area>0?'+':'-')+Math.min(a,b)+','+Math.max(a,b);
      if(group.seen.has(key))continue; group.seen.add(key);
      const t1=[0,1,2].map(n=>pos[p+3+n]-pos[p+n]),t2=[0,1,2].map(n=>pos[p+6+n]-pos[p+n]);
      const normal=[t1[1]*t2[2]-t1[2]*t2[1],t1[2]*t2[0]-t1[0]*t2[2],t1[0]*t2[1]-t1[1]*t2[0]];
      const norm=Math.hypot(...normal)||1;
      const point=i=>[0,1,2].map(n=>pos[p+i*3+n]+.035*normal[n]/norm);
      const part=clip(point(i),point(j));if(!part)continue;
      for(const xyz of part)group.positions.push(...xyz);
    }
  }
  for(const [name,g] of groups){
    if(!g.positions.length)continue;
    const line=lattice.clone(false);
    line.geometry=new surfaceGeometry.constructor();
    line.geometry.setAttribute('position',new surfaceGeometry.attributes.position.constructor(new Float32Array(g.positions),3));
    line.visible=true;line.userData={role:'surfaceGuide',guideName:name,guideV:{left:-1,leftMid:-.5,ridge:0,rightMid:.5,right:1}[name]};
    scene.add(line);curves.push(line);
  }
  for(const line of curves) addVisibleStroke(line,lattice,shell,handleMaterial);
}

function pick(ray,handles,curves,shell,camera,canvas,event,sourceShell,linesOnly=false){
  const rect=canvas.getBoundingClientRect(),margin=event.pointerType==='touch'?22:10;
  const saved=ray.ray.clone();
  const pointMode=canvas.dataset.ribbonGrip==='points';
  const visible=point=>{
    const projected=point.clone().project(camera);
    ray.setFromCamera(projected,camera);
    const front=ray.intersectObject(shell)[0];
    const depth=point.clone().sub(ray.ray.origin).dot(ray.ray.direction);
    ray.ray.copy(saved);
    return !front || depth<=front.distance+.12;
  };
  const handleHit=ray.intersectObjects(handles.filter(h=>h.visible)).find(h=>visible(h.point));
  if(handleHit || pointMode)return {handleHit,curveHit:null};
  const nearest=shell.geometry.boundingSphere;
  if(!nearest)shell.geometry.computeBoundingSphere();
  const bound=shell.geometry.boundingSphere;
  const length=camera.position.distanceTo(bound.center)+bound.radius;
  ray.params.Line.threshold=margin*2*Math.tan(camera.fov*Math.PI/360)*length/rect.height;
  const candidates=[];
  for(const h of ray.intersectObjects(curves,false)){
    const p=h.point.clone().project(camera);
    const dist=Math.hypot(rect.left+(1+p.x)*rect.width/2-event.clientX,rect.top+(1-p.y)*rect.height/2-event.clientY);
    if(dist<=margin)candidates.push({h,dist});
  }
  candidates.sort((a,b)=>a.dist-b.dist||a.h.distance-b.h.distance);
  for(const {h} of candidates){
    if(!visible(h.point))continue;
    const name=h.object.userData.guideName;
    if(name)h.grip={name};
    return {handleHit:null,curveHit:h};
  }
  if(linesOnly)return {};
  // Recover the surface coordinates from the uncut mesh. A cut or aperture must
  // not grant a grip on a surface hidden behind the visible one.
  const front=ray.intersectObject(shell)[0];
  const source=sourceShell?.userData.scan || sourceShell;
  if(!front || !source || !shell.visible)return {};
  const hit=ray.intersectObject(source).find(h=>{
    if(!h.uv || h.point.distanceTo(front.point)>.15)return false;
    const attr=source.geometry.attributes.uv, {a,b,c}=h.face;
    if(!attr)return false;
    const area=(attr.getX(b)-attr.getX(a))*(attr.getY(c)-attr.getY(a))-
      (attr.getX(c)-attr.getX(a))*(attr.getY(b)-attr.getY(a));
    return Math.abs(area)>1e-10;
  });
  if(!hit)return {};
  hit.grip={name:hit.uv.y<.5?'leftField':'rightField'};
  return {curveHit:hit};
}

// Two end sections with three rails each. A face translates four controls equally,
// so its entire UV interval follows rigidly rather than producing a local bump.
const targets={
  leftMid:[6], rightMid:[7], left:[0,3], ridge:[1,4], right:[2,5], start:[0,1,2], end:[3,4,5],
  leftField:[0,1,3,4], rightField:[1,2,4,5],
};
function deform(state,gesture,delta){
  const indices=targets[gesture.name];
  if(!indices)return false;
  const offsets=(state.railOffsets??=Array.from({length:6},()=>[0,0,0]));
  for(const i of indices)offsets[i]??=[0,0,0];
  gesture.original??=indices.map(i=>offsets[i].slice());
  indices.forEach((i,j)=>{
    for(let k=0;k<3;k++)offsets[i][k]=gesture.original[j][k]+delta.getComponent(k);
  });
  return true;
}
function applyOffsets(state,u,v,position){
  const offsets=state.railOffsets;
  if(!offsets)return;
  const i=v<0?0:1, t=v<0?v+1:v;
  // Smooth interpolation joins neighbouring fields without a kink at a moved rail.
  const across=t*t*(3-2*t), along=u*u*(3-2*u);
  for(let k=0;k<3;k++){
    const start=(1-across)*offsets[i][k]+across*offsets[i+1][k];
    const end=(1-across)*offsets[i+3][k]+across*offsets[i+4][k];
    const offset=offsets[v<0?6:7]?.[k]||0;
    const weight=1-Math.abs(2*t-1);
    position[k]+=(1-along)*start+along*end+offset*weight*weight*(3-2*weight);
  }
}
function showHandle(handle,canvas){
  return canvas.dataset.ribbonGrip==='points' || !!handle.userData.holeId;
}
function install(dialog,canvas,update,status,editor){
  const bar=dialog.querySelector('[data-ribbon-add-line]')?.parentElement;
  if(!bar || canvas.dataset.ribbonGrip)return;
  const label=document.createElement('label'),select=document.createElement('select');
  label.textContent='Chwyt ';
  select.setAttribute('aria-label','Chwyt wstęgi');select.dataset.ribbonGripMode='';
  select.add(new Option('Linie i pola','groups'));
  select.add(new Option('Punkty','points'));label.append(select);bar.prepend(label);
  const setMode=value=>{
    canvas.dataset.ribbonGrip=value;select.value=value;
    status.textContent=value==='points'?'Przeciągnij wybrany punkt. Przeciągnięcie tła obraca widok.':
      'Przeciągnij brzeg, grzbiet lub wnętrze pola. Przeciągnięcie tła obraca widok.';
  };
  setMode('groups');
  select.onchange=()=>{setMode(select.value);update();};
  dialog.querySelector('[data-ribbon-add-point]')?.addEventListener('click',()=>{setMode('points');update();},true);
  if(editor)installStrokeInteraction(dialog,canvas,status,{...editor,commit(path){
    setMode('groups');
    editor.commit(path);
  }});
  canvas.addEventListener('dblclick',()=>{if(dialog.querySelector('[data-ribbon-add-line]')?.getAttribute('aria-pressed')!=='true')setMode('points');},true);
}
const lowerFaces=new WeakMap();
function segments(state,line,mesh,build){
  const upper=build(state,line,mesh);
  if(!state.formaZwijana)return upper;
  let faces=lowerFaces.get(mesh);
  if(!faces){
    faces=[];const uv=mesh.uv;
    for(let k=0;k<uv.length;k+=6){
      const area=(uv[k+2]-uv[k])*(uv[k+5]-uv[k+1])-(uv[k+4]-uv[k])*(uv[k+3]-uv[k+1]);
      if(area<0)faces.push(k/6);
    }
    lowerFaces.set(mesh,faces);
  }
  const lower=build(state,line,{...mesh,topFaces:faces});
  const both=new Float32Array(upper.length+lower.length);
  both.set(upper);both.set(lower,upper.length);return both;
}
function offset(positions,face,k){
  const p=face*9;
  const x=positions[p+3]-positions[p],y=positions[p+4]-positions[p+1],z=positions[p+5]-positions[p+2];
  const a=positions[p+6]-positions[p],b=positions[p+7]-positions[p+1],c=positions[p+8]-positions[p+2];
  const n=[y*c-z*b,z*a-x*c,x*b-y*a];return .05*n[k]/(Math.hypot(...n)||1);
}
globalThis.offgrittLineGrip={makeGuides,pick,deform,applyOffsets,showHandle,install,segments,offset};
