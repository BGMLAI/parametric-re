import * as T from '../spacer/engine.js';
const $=q=>document.querySelector(q);
const cfg=JSON.parse($('#settings').textContent);
const deg=Math.PI/180;
const stage=$('#scene'), range=$('#time'), output=$('#clock'), sunLabel=$('#position');
const clock=m=>String(Math.floor(m/60)).padStart(2,'0')+':'+String(Math.round(m)%60).padStart(2,'0');
const percent=v=>v.toFixed(1).replace('.',',')+'%';
const data=range ? await fetch(cfg.day).then(r=>r.json()) : null;
let current, scene, camera, renderer, model, light, orbit, target, span, center, factor, raf;
let screenRatio=0,detail;
function draw(){renderer.render(detail?.scene||scene,camera);}
function refresh(){
 if(renderer&&!raf)raf=requestAnimationFrame(()=>{raf=null;draw()});
}
function instant(){
 const [minute,az,el,primary,second]=current.rows[+range.value];
 output.textContent=clock(minute);
 range.setAttribute('aria-valuetext',output.textContent);
 const pos=100*range.value/range.max;
 $('#line').style.left=pos+'%';
 sunLabel.textContent='Azymut '+Math.round(az)+'° · wysokość '+el.toFixed(1).replace('.',',')+'°';
 if(cfg.measure){
  $('#direct').textContent=percent(primary);
  $('#second').textContent=percent(second);
 }
 if(light)illuminate(az,el);
}
function illuminate(az,el){
 const height=el*deg,angle=az*deg;
 const dir=new T.Vector3(Math.sin(angle)*Math.cos(height),Math.sin(height),-Math.cos(angle)*Math.cos(height));
 light.position.copy(center).addScaledVector(dir,span*2.7);
 light.target.position.copy(center);
 light.intensity=1.98+Math.min(1,el/14)*.72;
 light.color.set(el<9?0xffcd86:el<28?0xffe3b1:0xfff0d7);
 refresh();
}
function choose(day){
 const moment=current?current.rows[+range.value][0]:cfg.minute;
 current=data[day];
 range.max=current.rows.length-1;
 range.value=Math.max(0,Math.min(+range.max,Math.round((moment-current.rows[0][0])/5)));
 $('#first').textContent=clock(current.rows[0][0]);
 $('#last').textContent=clock(current.rows.at(-1)[0]);
 if(cfg.measure){
  $('#daily').textContent=percent(current.means[0]);
  $('#other').textContent=percent(current.means[1]);
 }
 const line=k=>current.rows.map((v,i)=>(i?'L':'M')+(1000*i/range.max).toFixed(2)+','+(100-v[k]).toFixed(3)).join(' ');
 if (cfg.measure){
  $('#l2').setAttribute('d',line(4));
  $('#l1').setAttribute('d',line(3));
 }else $('#l1').setAttribute('d',line(2));
 $('#sun-day').value=day;
 instant();
}
if(range){
 $('#sun-day').onchange=e=>choose(+e.target.value);
 range.oninput=instant;
 choose(0);
}

// Only the flat, locally exported GLB triangle meshes in the six studies are accepted.
function unpack(buf){
 const view=new DataView(buf), n=view.getUint32(12,true);
 if(view.getUint32(0,true)!==0x46546c67||view.getUint32(4,true)!==2)throw Error('GLB');
 const d=JSON.parse(new TextDecoder().decode(new Uint8Array(buf,20,n)));
 const part=new T.Group();
 function read(id){
  const a=d.accessors[id], b=d.bufferViews[a.bufferView], len=a.count*(a.type==='VEC3'?3:1);
  if(b.byteStride||b.buffer||![5125,5126,5123].includes(a.componentType))throw Error('buffer');
  return new ({5126:Float32Array,5125:Uint32Array,5123:Uint16Array}[a.componentType])(buf,28+n+(a.byteOffset||0)+(b.byteOffset||0),len);
 }
 for(const i of d.scenes[d.scene||0].nodes){
  const node=d.nodes[i];
  if(node.children||node.translation||node.rotation||node.scale)throw Error('transform');
  for(const p of d.meshes[node.mesh].primitives){
   if((p.mode??4)!==4)throw Error('triangles');
   const g=new T.BufferGeometry();
   g.setAttribute('position',new T.Float32BufferAttribute(read(p.attributes.POSITION),3));
   if(p.indices!==undefined)g.setIndex(Array.from(read(p.indices)));
   if(p.attributes.NORMAL!==undefined)g.setAttribute('normal',new T.Float32BufferAttribute(read(p.attributes.NORMAL),3));
   else g.computeVertexNormals();
   if(node.matrix)g.applyMatrix4(new T.Matrix4().fromArray(node.matrix));
   const m=d.materials[p.material].pbrMetallicRoughness, c=m.baseColorFactor;
   const mat=new T.MeshStandardMaterial({color:new T.Color().setRGB(c[0],c[1],c[2]),metalness:Math.min(.2,m.metallicFactor||0),roughness:m.roughnessFactor??.78,side:T.DoubleSide});
   if(d.materials[p.material].alphaMode==='BLEND'){
    mat.transparent=true;mat.opacity=c[3];mat.depthWrite=false;
   }
   const obj=new T.Mesh(g,mat);obj.name=node.name;obj.castShadow=!mat.transparent;obj.receiveShadow=true;
   obj.userData.roof=node.name.startsWith('Dach')||['Elementy pod powłoką','Powłoka grzbietu','Rant','Styki'].includes(node.name);
   part.add(obj);
  }
 }
 return part;
}
let inside=false,viewAngle=0,tilt=0;
function look(){
 const a=deg*viewAngle,h=tilt*deg;
 camera.position.fromArray(cfg.eye.from);
 camera.lookAt(camera.position.clone().add(new T.Vector3(Math.sin(a)*Math.cos(h),Math.sin(h),Math.cos(a)*Math.cos(h))));
 $('#azymut').value=(Math.round(viewAngle)+3600)%360;
 refresh();
}
function pose(az,el){
 inside=false;orbit.enabled=true;camera.fov=29;camera.updateProjectionMatrix();
 if($('#inside'))$('#inside').setAttribute('aria-pressed','false');
 scene.background.set(0xe4e5d7);
 const a=az*deg,h=el*deg;
 const f=new T.Vector3(Math.sin(a)*Math.cos(h),Math.sin(h),Math.cos(a)*Math.cos(h));
 const right=new T.Vector3(Math.cos(a),0,-Math.sin(a));
 const up=new T.Vector3().crossVectors(f,right);
 const tan=Math.tan(camera.fov*deg*.5);
 let distance=0;
 for(const o of model.children){
  const raw=o.geometry.attributes.position.array;
  for(let i=0;i<raw.length;i+=3){
   const x=raw[i]-target.x,y=raw[i+1]-target.y,z=raw[i+2]-target.z;
   const u=Math.abs(right.x*x+right.z*z)/camera.aspect;
   const v=Math.abs(up.x*x+up.y*y+up.z*z);
   distance=Math.max(distance,(x*f.x+y*f.y+z*f.z)+Math.max(u,v)*factor/tan);
  }
 }
 camera.position.copy(target).addScaledVector(f,distance);
 orbit.target.copy(target);camera.lookAt(target);orbit.update();
 refresh();
}
async function boot(){
 const buffer=await fetch(cfg.file).then(r=>r.arrayBuffer());
 model=unpack(buffer);
 const box=new T.Box3().setFromObject(model),dims=box.getSize(new T.Vector3());
 span=Math.max(dims.x,dims.z);center=box.getCenter(new T.Vector3());
 target=center.clone();target.y=cfg.aim;
 factor=1.115;
 scene=new T.Scene();scene.background=new T.Color(0xe4e5d7);
 camera=new T.PerspectiveCamera(29,1,.04,span*38);
 renderer=new T.WebGLRenderer({antialias:true,preserveDrawingBuffer:true});
 renderer.shadowMap.enabled=true;renderer.shadowMap.type=1;
 renderer.outputColorSpace=T.SRGBColorSpace;
 renderer.setPixelRatio(Math.min(2,window.devicePixelRatio||1));
 const canvas=renderer.domElement;
 canvas.setAttribute('aria-label',cfg.title+' · obracaj przeciągając');canvas.tabIndex=0;
 stage.appendChild(canvas);
 orbit=new T.OrbitControls(camera,canvas);
 orbit.maxDistance=span*10;orbit.minDistance=.5;orbit.maxPolarAngle=Math.PI*.495;orbit.enablePan=true;orbit.enableZoom=false;
 orbit.addEventListener('change',()=>{refresh();$('#azymut').value=(Math.round(orbit.getAzimuthalAngle()/deg)+360)%360});
 scene.add(model);
 const park=['dom-muszla','r27-kasety'].includes(cfg.id);
 const ground=new T.Mesh(new T.PlaneGeometry(span*120,span*120),new T.MeshStandardMaterial({color:park?0x638054:0xd9d8c6,roughness:.98}));
 ground.rotation.x=-Math.PI*.5;ground.position.y=cfg.ground;ground.receiveShadow=true;scene.add(ground);
 scene.add(new T.HemisphereLight(0xfffcf6,0xbecac8,1.72));
 light=new T.DirectionalLight(0xffecd4,2.7);light.castShadow=true;
 const map=innerWidth<580?1024:2048;
 light.shadow.mapSize.set(map,map);
 const r=span*.87;
 Object.assign(light.shadow.camera,{top:r,bottom:-r,left:-r,right:r,near:.1,far:span*6});
 light.shadow.camera.updateProjectionMatrix();light.shadow.bias=-.00013;light.shadow.normalBias=.007;light.shadow.radius=2;
 scene.add(light,light.target);
 const fit=()=>{
   const w=stage.clientWidth,h=stage.clientHeight;
   if(!w||!h||screenRatio===w/h)return;
   screenRatio=w/h;camera.aspect=w/h;camera.updateProjectionMatrix();renderer.setSize(w,h,false);
   if(detail?.scene)detail.resize();else if(inside)look();else pose(...cfg.start);
 };
 fit();new ResizeObserver(fit).observe(stage);
 function turn(a){
  if(inside){viewAngle=a;look();return}
  const delta=camera.position.clone().sub(orbit.target);
  const xz=Math.hypot(delta.x,delta.z);
  delta.x=xz*Math.sin(a*deg);delta.z=xz*Math.cos(a*deg);
  camera.position.copy(orbit.target).add(delta);orbit.update();refresh();
 }
 $('#azymut').oninput=e=>turn(+e.target.value);
 for (const b of document.querySelectorAll('[data-rotate]'))b.onclick=()=>turn((inside?viewAngle:orbit.getAzimuthalAngle()/deg)+Number(b.dataset.rotate));
 for(const b of document.querySelectorAll('[data-zoom]')) b.onclick=()=>{
  if(inside){camera.fov=Math.max(26,Math.min(96,camera.fov*Number(b.dataset.zoom)));camera.updateProjectionMatrix();refresh();return}
  const delta=camera.position.clone().sub(orbit.target).multiplyScalar(+b.dataset.zoom);
  camera.position.copy(orbit.target).add(delta);orbit.update();refresh();
 };
 $('#reset').onclick=()=>{
  detail?.close();
  if($('#roof').getAttribute('aria-pressed')==='true')$('#roof').click();
  if($('#bath')?.getAttribute('aria-pressed')==='true')$('#bath').click();
  if($('#compare')?.getAttribute('aria-pressed')==='true')$('#compare').click();
  pose(...cfg.start);
 };
 if($('#tubes')){
  $('#bath').onclick=()=>{
   const b=$('#bath'),open=b.getAttribute('aria-pressed')!=='true';
   b.setAttribute('aria-pressed',String(open));b.textContent=open?'Zamknij łazienkę':'Otwórz łazienkę';
   for(const o of model.children) if(o.name.startsWith('Drzwi łazienki'))o.position.x=open?-1:0;
   refresh();
  };
  $('#tubes').onclick=()=>{
   if($('#roof').getAttribute('aria-pressed')!=='true')$('#roof').click();
   pose(0,20);
   orbit.target.set(0,1.31,-.95);
   camera.position.set(.65,3.8,4.35);camera.fov=Math.max(36,2*Math.atan(.48/camera.aspect)/deg);camera.updateProjectionMatrix();orbit.update();
   refresh();
  };
 }
 if(cfg.eye){
  $('#inside').onclick=()=>{
   detail?.close();
   if(inside){pose(...cfg.start);return}
   if($('#roof').getAttribute('aria-pressed')==='true')$('#roof').click();
   inside=true;orbit.enabled=false;
   $('#inside').setAttribute('aria-pressed','true');
   scene.background.set(0xc8e1e9);
   camera.fov=70;camera.updateProjectionMatrix();
   const dir=new T.Vector3().fromArray(cfg.eye.to).sub(new T.Vector3().fromArray(cfg.eye.from)).normalize();
   viewAngle=Math.atan2(dir.x,dir.z)/deg;tilt=Math.asin(dir.y)/deg;look();
  };
  let grab;
  canvas.addEventListener('pointerdown',e=>{if(inside){grab=[e.clientX,e.clientY,viewAngle,tilt,e.pointerId];canvas.setPointerCapture(e.pointerId)}});
  canvas.addEventListener('pointermove',e=>{
   if(!inside||!grab||e.pointerId!==grab[4])return;
   viewAngle=grab[2]+(e.clientX-grab[0])*.25;
   tilt=Math.min(84,Math.max(-84,grab[3]+(e.clientY-grab[1])*.25));look();
  });
  canvas.addEventListener('lostpointercapture',()=>grab=null);
 }
 if(cfg.original){
  let first, revised=model;
  const b=$('#compare');
  b.onclick=async()=>{
   detail?.close();
   b.disabled=true;
   try {
    if(!first){
     if(detail)for(const btn of document.querySelectorAll('#cores,#assembly'))btn.disabled=true;
     first=unpack(await fetch(cfg.original).then(r=>r.arrayBuffer()));
     first.visible=false;scene.add(first);
    }
    if($('#roof').getAttribute('aria-pressed')==='true')$('#roof').click();
    const old=model===revised;
    first.visible=old;revised.visible=!old;model=old?first:revised;
    b.setAttribute('aria-pressed',String(old));b.textContent=old?'Przywróć nowy dach':'Pokaż dawny dach';
    const link=$('.camera a');
    link.href=old?cfg.original:cfg.file;link.download=old?'pierwotny.glb':cfg.id+'.glb';
    refresh();
   } finally {b.disabled=false;if(detail)for(const btn of document.querySelectorAll('#cores,#assembly'))btn.disabled=false}
  };
 }
 $('#plan').onclick=()=>detail?.scene?detail.plan():pose(0,89.95);
 $('#roof').onclick=()=>{
  detail?.close();
  const show=$('#roof').getAttribute('aria-pressed')==='true';
  for(const o of model.children) if(o.userData.roof)o.visible=show;
  $('#roof').setAttribute('aria-pressed',String(!show));
  $('#roof').textContent=show?'Ukryj dach':'Pokaż dach';
  $('#note').hidden=show;refresh();
 };
 $('#photo').onclick=()=>{
  draw();
  const stamp=current ? '-'+current.date+'-'+output.textContent.replace(':','') : '';
  const a=document.createElement('a');a.href=canvas.toDataURL();a.download='parametric-'+cfg.id+stamp+'.png';a.click();
 };
 if(!cfg.core&&$('#cores'))$('#cores').hidden=true;
 if(cfg.core&&$('#cores')){
  try{
   const {detailView}=await import('./rdzen.mjs?v=23d73a63d2');
   detail=detailView({cfg,camera,orbit,refresh,prepare:()=>{
    if(inside||$('#compare')?.getAttribute('aria-pressed')==='true'||$('#roof').getAttribute('aria-pressed')==='true')$('#reset').click();
   }});
  }catch(error){$('#cores').hidden=true;console.warn(error);}
 }
 if(range)instant();
 else illuminate(205,55);
 draw();stage.dataset.status='ready';
 $('#poster').hidden=true;$('#busy').hidden=true;
 for(const b of document.querySelectorAll('.camera :disabled'))b.disabled=false;
 if(detail){
  const showCore=()=>{
   const btn=$('#cores');
   if(location.hash==='#p9'&&!btn.disabled&&btn.getAttribute('aria-pressed')!=='true')btn.click();
  };
  window.addEventListener('hashchange',showCore);showCore();
 }
 if(cfg.eye){
  function jump(){
   if(location.hash==='#wnetrze'){
    $('#reset').click();$('#inside').click();
   }else if($('#tubes')&&(location.hash==='#tuby'||location.hash==='#lazienka')){
    $('#reset').click();$('#tubes').click();
    if(location.hash==='#lazienka'){$('#bath').click();$('#plan').click()}
   }
  }
  window.addEventListener('hashchange',jump);jump();
 }
}
boot().catch(e=>{
 console.error(e);
 $('#busy').textContent='Widok 3D wymaga WebGL. Możesz pobrać model'+(range?' lub skorzystać z wykresu.':'.');
});
