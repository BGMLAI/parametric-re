import * as T from '../spacer/engine.js';

// Local P9 exports contain a single indexed mesh in metres. Only keep the
// matrices referenced by the detail views, never instantiate the whole roof.
function readDetail(buffer){
 const view=new DataView(buffer);
 const word=i=>view.getUint32(i,true);
 if(word(0)!==0x46546c67||word(4)!==2||word(16)!==0x4e4f534a)throw Error('GLB P9');
 const n=word(12),start=28+n;
 if(word(24+n)!==0x004e4942)throw Error('BIN P9');
 const d=JSON.parse(new TextDecoder().decode(new Uint8Array(buffer,20,n)));
 const primitive=d.meshes[0].primitives[0];
 function read(id,type){
  const a=d.accessors[id],b=d.bufferViews[a.bufferView];
  const Type={5126:Float32Array,5125:Uint32Array,5123:Uint16Array,5121:Uint8Array}[a.componentType];
  const length=a.count*(type==='VEC3'?3:1);
  if(!Type||a.type!==type||b.buffer||a.sparse||b.byteStride||
     (type==='VEC3')!==(Type===Float32Array)||
     (a.byteOffset||0)+length*Type.BYTES_PER_ELEMENT>b.byteLength)throw Error('Dane siatki P9');
  return new Type(buffer,start+(b.byteOffset||0)+(a.byteOffset||0),length);
 }
 const joints=d.extras.joints.map(({nodes,angle})=>{
  if(![5,6].includes(nodes.length)||new Set(nodes).size!==nodes.length||!Number.isFinite(angle))throw Error('Węzeł P9');
  const matrices=nodes.map(i=>{
   const node=d.nodes[i];
   if(node.mesh!==0||node.matrix?.length!==16||!node.matrix.every(Number.isFinite))throw Error('Położenie P9');
   return new T.Matrix4().fromArray(node.matrix);
  });
  return {matrices,angle};
 });
 if(!joints.length||(primitive.mode??4)!==4)throw Error('Brak węzłów P9');
 const geometry=new T.BufferGeometry();
 geometry.setAttribute('position',new T.Float32BufferAttribute(read(primitive.attributes.POSITION,'VEC3'),3));
 geometry.setIndex(Array.from(read(primitive.indices,'SCALAR')));
 if(primitive.attributes.NORMAL!=null)geometry.setAttribute('normal',new T.Float32BufferAttribute(read(primitive.attributes.NORMAL,'VEC3'),3));
 else geometry.computeVertexNormals();
 geometry.computeBoundingBox();
 const scene=new T.Scene();
 scene.background=new T.Color(0xe4e5d7);
 scene.add(new T.HemisphereLight(0xfffcf6,0xc0caca,1.65));
 const key=new T.DirectionalLight(0xfff0d7,2.4);
 key.position.set(-2,4,3);
 scene.add(key);
 // A small colour contrast distinguishes adjacent copies without adding edges.
 const pieces=[0xb97949,0xe2c69a,0x569687,0xd3985f,0xe2c69a,0x569687].map(color=>{
  const m=new T.Mesh(geometry,new T.MeshStandardMaterial({color,roughness:.82,side:T.DoubleSide}));
  m.matrixAutoUpdate=false;
  scene.add(m);
  return m;
 });
 return {scene,joints,pieces,geometry};
}

// Derive a face-on direction from the transformed centres, including at a ridge.
// Node order in the file need not be cyclic.
function direction(points){
 const axis=new T.Vector3(),a=new T.Vector3(),b=new T.Vector3();
 let best=0;
 for(let i=1;i<points.length;i++)for(let j=i+1;j<points.length;j++){
  a.subVectors(points[i],points[0]);b.subVectors(points[j],points[0]);a.cross(b);
  if(a.lengthSq()>best){best=a.lengthSq();axis.copy(a);}
 }
 if(!best)axis.set(0,1,0);
 if(axis.y<0)axis.negate();
 axis.normalize();
 const tilt=new T.Vector3(.4,0,1);
 tilt.addScaledVector(axis,-tilt.dot(axis));
 return axis.addScaledVector(tilt,.47).normalize();
}

export function detailView({cfg,camera,orbit,refresh,prepare}){
 const button=document.querySelector('#cores'),note=document.querySelector('#note');
 const link=document.querySelector('.camera a[download]');
 const title=button.textContent, text=note.textContent;
 const download=link.getAttribute('download'),caption=link.textContent;
 const canvas=document.querySelector('#scene canvas'),label=canvas.getAttribute('aria-label');
 const target=new T.Vector3();
 let data,active=false,pending,original,index=0,next;
 function fit(dir){
  // Project the actual P9 vertices. Fitting the untransformed mesh boxes
  // would leave a large empty margin around these short angled segments.
  const up=new T.Vector3(),right=new T.Vector3(dir.z,0,-dir.x).normalize();
  up.crossVectors(dir,right);
  const position=data.geometry.attributes.position,p=new T.Vector3();
  // Keep the entire joint above the caption even on a short phone viewport.
  const w=canvas.clientWidth,h=canvas.clientHeight;
  const bottom=h?Math.min(h*.35,note.offsetHeight+15):0;
  if(w&&h)camera.setViewOffset(w,h,0,bottom/2,w,h);
  const heightFraction=h?1-bottom/h:1;
  const tan=Math.tan(camera.fov*Math.PI/360);
  let distance=0;
  for(const m of data.pieces)if(m.visible){
   for(let i=0;i<position.count;i++){
    p.fromBufferAttribute(position,i).applyMatrix4(m.matrix).sub(target);
    const r=Math.max(Math.abs(p.dot(right))/camera.aspect,Math.abs(p.dot(up))/heightFraction);
    distance=Math.max(distance,p.dot(dir)+1.2*r/tan);
   }
  }
  camera.position.copy(target).addScaledVector(dir,distance);
  orbit.target.copy(target);camera.lookAt(target);orbit.update();refresh();
 }
 function show(i){
  index=i;
  const {matrices,angle}=data.joints[i];
  const points=[],boxCenter=data.geometry.boundingBox.getCenter(new T.Vector3());
  target.set(0,0,0);
  data.pieces.forEach((m,k)=>{
   m.visible=k<matrices.length;
   if(!m.visible)return;
   m.matrix.copy(matrices[k]);m.matrixWorldNeedsUpdate=true;
   const p=boxCenter.clone().applyMatrix4(m.matrix);
   target.add(p);points.push(p);
  });
  target.multiplyScalar(1/points.length);
  const which=data.joints.length>1?(i+1)+'/'+data.joints.length+' · ':'';
  note.textContent=which+points.length+' rdzeni P9 · maks. zgięcie '+angle.toLocaleString('pl-PL',{maximumFractionDigits:2})+'°. Wykres dotyczy pełnego dachu.';
  note.hidden=false;
  canvas.setAttribute('aria-label','Węzeł P9 · '+points.length+' rdzeni · obracaj przeciągając');
  fit(direction(points));
 }
 function close(){
  pending?.abort();pending=null;button.disabled=false;
  button.textContent=title;button.setAttribute('aria-pressed','false');
  if(next)next.hidden=true;
  note.textContent=text;note.hidden=document.querySelector('#roof').getAttribute('aria-pressed')!=='true';
  if(!active)return;
  active=false;
  link.href=cfg.file;link.download=download;link.textContent=caption;
  canvas.setAttribute('aria-label',label);
  camera.near=original.near;camera.fov=original.fov;camera.clearViewOffset();
  camera.position.copy(original.eye);
  Object.assign(orbit,original.controls);orbit.target.copy(original.target);
  orbit.update();refresh();
 }
 button.onclick=async()=>{
  if(active){close();return;}
  prepare();
  const request=new AbortController();
  pending=request;button.disabled=true;button.textContent='Wczytywanie P9…';
  try{
   if(!data){
    const res=await fetch(cfg.core,{signal:request.signal});
    if(!res.ok)throw Error('P9 HTTP '+res.status);
    const buffer=await res.arrayBuffer();
    if(request.signal.aborted)return;
    data=readDetail(buffer);
   }
   original={near:camera.near,fov:camera.fov,eye:camera.position.clone(),target:orbit.target.clone(),
    controls:{minDistance:orbit.minDistance,maxDistance:orbit.maxDistance,maxPolarAngle:orbit.maxPolarAngle}};
   active=true;
   orbit.minDistance=.09;orbit.maxDistance=30;orbit.maxPolarAngle=Math.PI-.001;
   camera.near=.002;camera.fov=32;camera.updateProjectionMatrix();
   button.textContent='Powrót do dachu';button.setAttribute('aria-pressed','true');
   link.href=cfg.core;link.download=cfg.id+'-P9.glb';link.textContent='Pobierz rdzenie całego dachu ↓';
   if(data.joints.length>1){
    if(!next){
     next=document.createElement('button');next.type='button';next.id='next-core';
     next.textContent='Następny węzeł';
     next.onclick=()=>show((index+1)%data.joints.length);button.after(next);
    }
    next.hidden=false;
   }
   show(0);
  }catch(error){
   if(request.signal.aborted)return;
   close();note.hidden=false;note.textContent='Nie udało się otworzyć węzła P9. Spróbuj ponownie.';
   console.warn(error);
  }finally{
   if(pending===request){pending=null;button.disabled=false;}
  }
 };
 return {
  get scene(){return active?data.scene:null;},
  close,
  resize(){fit(camera.position.clone().sub(orbit.target).normalize());},
  plan(){fit(new T.Vector3(0,1,.00087).normalize());}
 };
}
