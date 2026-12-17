import * as T from '../spacer/engine.js';

// Positions in the downloaded assembly are metres. Displacements in the
// checked sequences are millimetres. Keep all fitted vertices unmodified.
const vec=a=>new T.Vector3().fromArray(a).multiplyScalar(.001);
function check(ok){if(!ok)throw Error('Niezgodne dane układania pokrycia P9');}
function meshOf(position,index,material){
 const g=new T.BufferGeometry();
 g.setAttribute('position',position);
 if(index)g.setIndex(index);
 const mesh=new T.Mesh(g,material);
 mesh.frustumCulled=false;
 return mesh;
}
function paint(color){
 return new T.MeshStandardMaterial({color,roughness:.84,flatShading:true,side:T.DoubleSide});
}
export function makeLayingScene(assembly,cfg,spec){
 const {d,read}=assembly.coverSource;
 const count=assembly.count,hen=cfg.id==='kurnik',cut=hen?328:count;
 check(cfg.assembly.endsWith(spec.assembly.slice(0,10))&&spec.order.length===count&&spec.entry_y_mm===5200);
 const scene=new T.Scene(),upper=new T.Group();
 scene.background=assembly.scene.background;
 scene.add(upper);
 for(const light of assembly.scene.children)if(light.isLight)scene.add(light.clone());
 const steps=[],panels=[],seen=new Set(),positions=[],indices=[],tones=[];
 const raw=id=>{
  const node=d.nodes[id],p=d.meshes[node.mesh].primitives[0];
  const xyz=read(p.attributes.POSITION,'VEC3');
  const ids=p.indices==null?null:read(p.indices,'SCALAR');
  return {xyz,ids,node};
 };
 const coreMat=paint(0xceac7a),stock=paint(0x875b3b);
 const base=raw(0),master=new T.BufferGeometry();
 master.setAttribute('position',new T.Float32BufferAttribute(base.xyz,3));
 master.setIndex(Array.from(base.ids));
 // Replace the simplified cores in the current joint with the original GLB mesh.
 const focus=Array.from({length:6},()=>{
  const m=new T.Mesh(master,coreMat);scene.add(m);return m;
 });
 const batches=assembly.coreBatches.map(({geometry:g,ids})=>{
  const each=g.index.count/ids.length,segments=[];
  check(Number.isInteger(each)&&ids.every((id,i)=>id===ids[0]+i));
  return (selected,max)=>{
   let used=0,first=ids[0],end=Math.min(max,first+ids.length);
   for(const last of [...selected,end]){
    if(last<first||last>end)continue;
    if(last>first){
     if(!segments[used]){
      const m=meshOf(g.attributes.position,g.index,coreMat);
      scene.add(m);segments.push(m);
     }
     const m=segments[used++];
     m.visible=true;m.geometry.setDrawRange((first-ids[0])*each,(last-first)*each);
    }
    first=last+1;
   }
   for(let j=used;j<segments.length;j++)segments[j].visible=false;
  };
 });
 let wedges;
 for(const i of d.scenes[0].nodes){
  if(i<count)continue;
  const {node,xyz,ids}=raw(i);
  check(!node.matrix&&!node.translation&&!node.scale&&!node.rotation);
  if(node.name==='Kliny 9–1 mm')wedges={xyz,ids};
  else if(node.extras?.block)panels.push({xyz,ids,node});
  else if(!cfg.rooflights?.labels[node.name]){
   const m=meshOf(new T.Float32BufferAttribute(xyz,3),ids&&Array.from(ids),stock);
   (hen&&node.name.startsWith('Latarnia')?upper:scene).add(m);
  }
 }
 check(wedges.ids.length===count*3*24&&wedges.xyz.length===count*3*18);
 const add=(start,points,seat,offset,meta)=>{
  check(offset[1]>seat[1]&&seat[1]>0&&points.length);
  const box=new T.Box3().setFromArray(points);
  steps.push({...meta,box,start,length:indices.length-start,seat:vec(seat),offset:vec(offset)});
 };
 for(let stage=0;stage<=(hen?1:0);stage++){
  for(const g of spec.groups){
   if(g.stage_0!==stage)continue;
   const start=indices.length,old=positions.length,cores=[];
   for(const k of g.wedge_0){
    const c=Math.floor(k/3);
    check(k>=0&&k<count*3&&!seen.has(k)&&stage===+(c>=cut));
    seen.add(k);cores.push(c);
    const base=positions.length/3;
    positions.push(...wedges.xyz.subarray(18*k,18*k+18));
    const tone=[1,.51,.84,.64,.92,.4][cores.length-1];
    for(let i=0;i<6;i++)tones.push(.8+.2*tone,tone,tone);
    for(const j of wedges.ids.subarray(k*24,k*24+24)){
     check(j>=k*6&&j<k*6+6);
     indices.push(base+j-6*k);
    }
   }
   check(cores.length<=6&&new Set(cores).size===cores.length);
   add(start,positions.slice(old),g.seat_mm,g.offset_mm,{stage,cores,vertex:g.vertex_0,kind:'pads'});
  }
  for(const [rank,{node,xyz,ids}] of panels.entries()){
   const block=node.extras.block;
   if(+(block>cut)!==stage)continue;
   check(block===spec.order[rank]&&node.extras.order===rank+1);
   const start=indices.length,base=positions.length/3;
   let y=Infinity;
   for(let k=1;k<xyz.length;k+=3)y=Math.min(y,xyz[k]*1000);
   const tone=[1,.75,.9][rank%3];
   for(let p=0;p<xyz.length;p+=3){
    positions.push(xyz[p],xyz[p+1],xyz[p+2]);tones.push(tone,tone,tone);
   }
   for(const j of ids)indices.push(j+base);
   const pair=spec.turns[block], [x,z]=pair||[0,0];
   add(start,xyz,[x,pair?2:20,z],[x,spec.entry_y_mm-y,z],
    {stage,cores:[block-1],kind:'sheet',block,rank:rank+1,diagonal:!!pair});
  }
 }
 check(seen.size===count*3&&steps.length===count+spec.groups.length);
 const placed=meshOf(new T.Float32BufferAttribute(positions,3),indices,paint(0x427e70));
 const moving=meshOf(placed.geometry.attributes.position,placed.geometry.index,paint(0xf8882e));
 const tint=new T.Float32BufferAttribute(tones,3);
 for(const m of [moving,placed]){
  m.geometry.setAttribute('color',tint);m.material.vertexColors=true;
 }
 scene.add(placed,moving);
 let active=-1;
 function show(i,percent){
  const step=steps[i];
  if(i!==active){
   upper.visible=step.stage===1;
   const selected=[...step.cores].sort((a,b)=>a-b);
   for(const draw of batches)draw(selected,upper.visible?count:cut);
   focus.forEach((m,j)=>{
    m.visible=j<selected.length;
    if(m.visible){
     m.matrixAutoUpdate=false;
     m.matrix.fromArray(d.nodes[selected[j]].matrix);
     m.matrixWorldNeedsUpdate=true;
    }
   });
   placed.geometry.setDrawRange(0,step.start);
   moving.geometry.setDrawRange(step.start,step.length);
   active=i;
  }
  if(percent<=55)moving.position.lerpVectors(step.offset,step.seat,percent/55);
  else moving.position.copy(step.seat).multiplyScalar((100-percent)/45);
  return step;
 }
 return {scene,placed,moving,steps,show};
}

// Use one viewer for both the close-up and the whole roof. The camera can
// follow the approach without magnifying the last millimetres of movement.
export function layingControls({assembly,cfg,spec,camera,orbit,canvas,note,refresh}){
 const model=makeLayingScene(assembly,cfg,spec);
 const panel=document.createElement('aside');
 panel.id='lay-controls';panel.hidden=true;
 panel.setAttribute('aria-label','Układanie klinów i płatów P9');
 panel.innerHTML=`
  <small>Próba geometryczna · P9</small>
  <label for="lay-jump">Przejdź do etapu</label>
  <select id="lay-jump"></select>
  <div class="row-readout"><strong id="lay-name"></strong><span id="lay-count"></span></div>
  <div class="row-actions">
   <button id="lay-prev" type="button" aria-label="Poprzedni krok">←</button>
   <input id="lay-step" type="range" min="1" step="1" aria-label="Krok pokrycia">
   <button id="lay-next" type="button" aria-label="Następny krok">→</button>
  </div>
  <label for="lay-progress">Do celu w pionie <output id="lay-left" for="lay-progress"></output></label>
  <input id="lay-progress" type="range" min="0" max="100" step="1">
  <div class="row-actions">
   <button id="lay-play" type="button">Odtwórz</button>
   <button id="lay-wide" type="button">Cały dach</button>
  </div>
  <p id="lay-info"></p>`;
 const solar=document.querySelector('.view>aside');
 solar.after(panel);
 const el=id=>panel.querySelector('#lay-'+id);
 const {steps,moving}=model,jump=el('jump'),step=el('step'),progress=el('progress');
 const play=el('play'),wide=el('wide'),hen=cfg.id==='kurnik';
 step.max=steps.length;
 const places=new Map();
 for(let i=0;i<steps.length;i++){
  const t=steps[i],prev=steps[i-1],kind=t.kind,mark=t.stage?'Daszek · ':hen?'Dach dolny · ':'';
  if(!i||prev.stage!==t.stage||prev.kind!==kind)places.set(i,mark+(kind==='pads'?'Pierwsze kliny':'Pierwszy płat'));
  if(kind==='pads'&&t.cores.length>=5){
   const label=mark+t.cores.length+' klinów w narożu';
   if(![...places.values()].includes(label))places.set(i,label);
  }
  if(t.diagonal)places.set(i,'Skos · płat P9 nr '+t.block);
  if(!steps[i+1]||t.stage!==steps[i+1].stage)places.set(i,mark+'Ostatni płat');
 }
 jump.add(new Option('Wybierz przykład…',''));jump.options[0].disabled=true;
 for(const [i,title] of places)jump.add(new Option((i+1)+' · '+title,String(i+1)));
 const first=steps.findIndex(s=>s.kind==='pads'&&s.cores.length===(hen?5:6));
 let index=Math.max(0,first),full=false,frame=0;
 const target=new T.Vector3(),eye=new T.Vector3();
 function center(){
  const cur=steps[index];
  if(full)return assembly.box.getCenter(target).setY((assembly.box.min.y+5.23)/2);
  return cur.box.getCenter(target).add(moving.position);
 }
 function fit(dir){
  if(panel.hidden)return;
  const cur=steps[index],w=canvas.clientWidth,h=canvas.clientHeight;
  const margin=Math.min(h*.32,note.offsetHeight+15);
  if(w&&h)camera.setViewOffset(w,h,0,margin/2,w,h);
  const c=center();
  const top=1-margin/(h||1);
  let length;
  if(full){
   const box=assembly.box.clone();box.max.y=Math.max(box.max.y,5.62);
   const right=new T.Vector3(dir.z,0,-dir.x).normalize();
   const up=new T.Vector3().crossVectors(dir,right);
   length=0;
   for(const x of [box.min.x,box.max.x])for(const y of [box.min.y,box.max.y])for(const z of [box.min.z,box.max.z]){
    const p=new T.Vector3(x,y,z).sub(c);
    length=Math.max(length,p.dot(dir)+1.08*Math.max(Math.abs(p.dot(right))/camera.aspect,
     Math.abs(p.dot(up))/top)/Math.tan(camera.fov*Math.PI/360));
   }
  }else{
   const r=cur.kind==='pads'?.032:.236;
   length=r/Math.sin(camera.fov*Math.PI/360)/Math.min(top,camera.aspect);
  }
  camera.position.copy(c).addScaledVector(dir,length);
  orbit.target.copy(c);camera.lookAt(c);orbit.update();depth();refresh();
 }
 function direction(){
  if(full)return new T.Vector3(.5,.63,1).normalize();
  const axis=new T.Vector3();
  for(const id of steps[index].cores)axis.add(new T.Vector3().fromArray(assembly.nodes[id].matrix,8));
  axis.normalize();
  // Look from the outer side with a lateral component to show the offset.
  const side=Math.abs(axis.x)<.75?new T.Vector3(1,0,0):new T.Vector3(0,0,1);
  return axis.addScaledVector(side,steps[index].kind==='pads'?1.1:.52).addScaledVector(new T.Vector3(0,1,0),.32).normalize();
 }
 function slide(track=true){
  const pos=+progress.value,cur=model.show(index,pos);
  const mm=(1000*moving.position.y).toLocaleString('pl-PL',{maximumFractionDigits:2});
  const label=cur.kind==='pads'?'Kliny · węzeł '+(cur.vertex+1):'Płat P9 nr '+cur.block;
  el('left').textContent=mm+' mm';
  progress.setAttribute('aria-valuetext',mm+' mm nad położeniem docelowym');
  const phase=pos===100?'Położenie docelowe':pos<55?'Opuszczanie':cur.diagonal?'Dosunięcie pod kątem':'Dosunięcie';
  note.textContent=label+' · '+phase;
  canvas.setAttribute('aria-label',note.textContent);
  if(track&&!full){
   eye.copy(camera.position).sub(orbit.target);
   orbit.target.copy(center());camera.position.copy(orbit.target).add(eye);
   orbit.update();
  }
  refresh();
 }
 function pause(){
  cancelAnimationFrame(frame);frame=0;play.textContent='Odtwórz';
 }
 function choose(i,at=55){
  index=i;step.value=i+1;progress.value=at;
  const cur=steps[i],pads=cur.kind==='pads',n=cur.cores.length;
  const title=pads?(n===1?'1 klin':n+' '+(n>4?'klinów':'kliny')):'Płat P9 nr '+cur.block;
  el('name').textContent=title;el('count').textContent=(i+1)+' / '+steps.length;
  el('prev').disabled=i===0;el('next').disabled=i===steps.length-1;
  step.setAttribute('aria-valuetext','Krok '+(i+1)+' z '+steps.length+' · '+title);
  const off=Math.round(1000*Math.hypot(cur.seat.x,cur.seat.z));
  const about=pads?(n===1?'Ostatnie 20 mm klin pokonuje wzdłuż swojej osi.':'Kliny jednego naroża pokonują ostatnie 20 mm razem, wzdłuż wspólnej osi.'):
   cur.diagonal?'Przez ostatnie 2 mm płat przesuwa się też o '+off+' mm w bok, żeby minąć sąsiada.':'Uformowany płat opada pionowo na wcześniejsze warstwy.';
  el('info').textContent=(hen?(cur.stage?'Daszek. ':'Dach dolny. '):'')+about+' Pomarańczowy kolor wskazuje ruchomy element.';
  jump.value=places.has(i)?String(i+1):'';
  slide(false);fit(direction());
 }
 function go(i){pause();choose(i);}
 jump.onchange=()=>go(+jump.value-1);
 step.oninput=()=>go(+step.value-1);
 el('prev').onclick=()=>go(index-1);el('next').onclick=()=>go(index+1);
 progress.oninput=()=>{pause();slide();};
 wide.onclick=()=>{
  full=!full;wide.textContent=full?'Zbliżenie':'Cały dach';fit(direction());
 };
 play.onclick=()=>{
  if(frame){pause();return;}
  if(+progress.value===100)choose(index,0);
  play.textContent='Pauza';
  const start=performance.now()-3000*+progress.value/100;
  const tick=now=>{
   if(panel.hidden||document.hidden){pause();return;}
   progress.value=Math.min(100,Math.round((now-start)/30));slide();
   if(+progress.value===100){pause();return;}
   frame=requestAnimationFrame(tick);
  };
  frame=requestAnimationFrame(tick);
 };
 // A close near plane at building scale discards depth resolution between
 // the faces of a 0.4 mm sheet. Track zoom without changing any geometry.
 function depth(){
  if(panel.hidden)return;
  const near=Math.max(.001,camera.position.distanceTo(orbit.target)*.12);
  if(Math.abs(camera.near-near)>near*.002){camera.near=near;camera.updateProjectionMatrix();}
 }
 orbit.addEventListener('change',depth);
 function open(){
  solar.hidden=true;panel.hidden=false;
  camera.near=.001;camera.updateProjectionMatrix();choose(index);
  if(canvas.getBoundingClientRect().top<0)canvas.parentElement.scrollIntoView({block:'start'});
 }
 function close(){
  if(panel.hidden)return;
  pause();panel.hidden=true;solar.hidden=false;camera.near=.2;camera.updateProjectionMatrix();
 }
 return {open,close,fit,get scene(){return panel.hidden?null:model.scene;}};
}
