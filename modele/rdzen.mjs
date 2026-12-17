import * as T from '../spacer/engine.js';

// Joint and assembly exports use the same indexed master mesh in metres.
function parseP9(buffer){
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
 return {d,read,primitive};
}
// The six trial GLBs reference a single full resolution P9. Thin its dense
// roundings only in the overview. The file and the joint use the exact mesh.
function overviewCore(position,index){
 const keys=new Map(),vertices=[],counts=[],faces=[];
 const ids=new Uint32Array(position.length/3);
 for(let i=0;i<position.length;i+=3){
  const key=[0,1,2].map(j=>Math.round(position[i+j]/.014)).join();
  if(!keys.has(key)){
   keys.set(key,counts.length);counts.push(0);vertices.push(0,0,0);
  }
  const k=keys.get(key);ids[i/3]=k;counts[k]++;
  for(let j=0;j<3;j++)vertices[3*k+j]+=position[i+j];
 }
 for(let i=0;i<vertices.length;i++)vertices[i]/=counts[Math.floor(i/3)];
 for(let i=0;i<index.length;i+=3){
  const a=ids[index[i]],b=ids[index[i+1]],c=ids[index[i+2]];
  if(a!==b&&a!==c&&b!==c)faces.push(a,b,c);
 }
 return {vertices,faces};
}
function readAssembly(buffer,cfg){
 const {d,read,primitive}=parseP9(buffer);
 const count=d.extras.count;
 if(!Number.isInteger(count)||!cfg.core.endsWith(d.extras.inputs['P9.glb'].slice(0,10))||
    d.scenes[2].nodes.length!==count)throw Error('Niezgodne złożenie');
 const core=overviewCore(read(primitive.attributes.POSITION,'VEC3'),read(primitive.indices,'SCALAR'));
 const scene=new T.Scene(),body=new T.Group(),sheets=new T.Group(),supports=new T.Group();
 body.add(supports);
 let supportCount=0;
 const groups=cfg.rooflights?.units.map(()=>new T.Group());
 if(groups)scene.add(...groups);
 scene.background=new T.Color(0xe4e5d7);
 scene.add(body,sheets,new T.HemisphereLight(0xfffcf6,0xc0caca,1.45));
 const key=new T.DirectionalLight(0xfff0d7,2.1);
 key.position.set(-2,4,3);scene.add(key);
 const materials=d.materials.map(({pbrMetallicRoughness:m})=>{
  const [r,g,b,a]=m.baseColorFactor;
  return new T.MeshStandardMaterial({color:new T.Color(r,g,b),roughness:.82,
   flatShading:true,side:T.DoubleSide,transparent:a<1,opacity:a});
 });
 // Batch by material, keeping bounded temporary arrays on phones.
 const batches=new Map(),v=new T.Vector3(),matrix=new T.Matrix4(),coreBatches=[];
 function flush(k,{points,indices,parent,ids}){
  if(!points.length)return;
  const g=new T.BufferGeometry();
  g.setAttribute('position',new T.Float32BufferAttribute(points,3));
  g.setIndex(indices);
  parent.add(new T.Mesh(g,materials[k]));
  if(ids?.length)coreBatches.push({geometry:g,ids:ids.splice(0)});
  points.length=indices.length=0;
 }
 for(const i of d.scenes[0].nodes){
  const node=d.nodes[i],p=d.meshes[node.mesh].primitives[0],k=p.material;
  const support=cfg.rooflights&&i>=count&&!node.extras?.block&&!cfg.rooflights.labels[node.name]&&node.name!=='Kliny 9–1 mm';
  if(support)supportCount++;
  const parent=support?supports:node.extras?.block?sheets:body;
  if(!batches.has(k))batches.set(k,{points:[],indices:[],parent});
  const batch=batches.get(k);
  if(batch.parent!==parent)throw Error('Warstwa P9');
  if(cfg.rowMotion){
   if(i<count)(batch.ids??=[]).push(i);
   else if(batch.ids?.length)flush(k,batch);
  }
  const {points,indices}=batch;
  const base=points.length/3;
  const x=i<count?core.vertices:read(p.attributes.POSITION,'VEC3');
  const ix=i<count?core.faces:p.indices==null?null:read(p.indices,'SCALAR');
  const sequence=cfg.rooflights?.labels[node.name];
  if(sequence){
   // The panes and their frames are non-indexed triangles in the assembly.
   // Preserve the GLB coordinates, only regroup them for translation.
   if(ix||sequence.length*9!==x.length)throw Error('Podział świetlików');
   const parts=groups.map(parent=>({parent,points:[],indices:[]}));
   for(let t=0;t<sequence.length;t++){
    const b=parts[sequence[t]-1],start=b.points.length/3;
    b.points.push(...x.subarray(t*9,t*9+9));b.indices.push(start,start+1,start+2);
   }
   for(const b of parts)flush(k,b);
   continue;
  }
  if(i<count)matrix.fromArray(node.matrix);
  for(let j=0;j<x.length;j+=3){
   v.fromArray(x,j);
   if(i<count)v.applyMatrix4(matrix);
   points.push(v.x,v.y,v.z);
  }
  if(ix){for(const j of ix)indices.push(base+j);}
  else for(let j=0;j<x.length/3;j++)indices.push(base+j);
  if(points.length>150000)flush(k,batch);
 }
 for(const [k,batch] of batches)flush(k,batch);
 if(groups?.some(g=>g.children.length!==2))throw Error('Brak szyb lub ramy');
 const coreBox=cfg.rowMotion?new T.Box3().setFromArray(read(primitive.attributes.POSITION,'VEC3')):null;
 const coverSource=cfg.coverMotion?{d,read}:null;
 return {scene,sheets,groups,supports,supportCount,count,box:new T.Box3().setFromObject(scene),coreBox,coreBatches,coverSource,nodes:cfg.rowMotion?d.nodes.slice(0,count):null};
}

// The same P9 placements as the complete GLB. Reorder only triangle indices
// for the two moving ranges, sharing the existing overview vertex buffers.
// Group contiguous ranks at the same pose. A delivered core stays in the scene
// when the next one arrives. Positions in the motion file are offsets in mm.
function pathFrames(trip,rank,vector,locations){
 const ids=[...rank.keys()],at=[],frames=[];
 const labels={feed:'Podaj rdzeń',piece:'Dosuń rdzeń',row:'Dosuń rząd',lift:'Unieś połać',
  carry:'Przenieś połać',lower:'Opuść połać',panels:'Zsuń pięć połaci',extend:'Przesuń część dachu',roof:'Połącz części dachu',seat:'Opuść dach na podpory'};
 if(trip.at(-1)?.[0]!=='seat'||trip.filter(([code])=>code==='seat').length!==1)throw Error('Brak osadzenia na podporach');
 let sections=0;
 const valid=v=>v?.length===3&&v.every(Number.isFinite);
 for(const [code,groups] of trip){
  if(!Object.hasOwn(labels,code)||groups.length!==(code==='panels'?5:1))throw Error('Rodzaj ruchu P9');
  const pending=[],staticParts=[];
  const parts=groups.map(([first,end,a,b])=>{
   if(!Number.isInteger(first)||!Number.isInteger(end)||first<0||end>ids.length||first>=end||
      !valid(a)||!valid(b))throw Error('Tor elementu P9');
   const start=vector(a),base=vector(b);
   for(let i=first;i<end;i++){
    if(code==='feed'){
     if(i!==at.length||end!==first+1)throw Error('Kolejność dostawy P9');
    }else if(!at[i]||at[i].distanceTo(start)>1e-8)throw Error('Przerwa w ruchu P9');
    at[i]=null;pending.push([i,base]);
   }
   return {first,end,base,offset:start.sub(base)};
  });
  for(let first=0;first<at.length;){
   const base=at[first];
   if(!base){first++;continue;}
   let end=first+1;
   while(end<at.length&&at[end]&&at[end].equals(base))end++;
   staticParts.push({first,end,base});first=end;
  }
  if(staticParts.length>7)throw Error('Liczba grup P9');
  for(const [i,p] of pending)at[i]=p;
  const title=labels[code]+(['feed','piece'].includes(code)?' '+(ids[parts[0].first]+1):'');
  const location=locations[parts[0].first];
  if(code==='seat'&&(parts[0].first!==0||parts[0].end!==ids.length||
     parts[0].offset.distanceTo(vector([0,420,0]))>1e-8))throw Error('Tor osadzenia P9');
  const where=code==='seat'?'42 cm':location.roof+(['panels','roof','extend'].includes(code)?'':' · połać '+location.panel);
  frames.push({code,parts,staticParts,title,where});
  if(code==='panels')sections++;
 }
 if(at.length!==rank.size||at.some(p=>p.lengthSq()>1e-16)||sections!==3)throw Error('Niepełny dach P9');
 return frames;
}

function rowScene(assembly,cfg,spec){
 const {count,coreBatches,nodes,coreBox}=assembly;
 const {roofs,stroke_mm:stroke}=spec;
 const panels=roofs?.flatMap(roof=>roof.panels);
 const rows=panels?panels.flatMap(panel=>panel.rows):spec.rows;
 if(spec.model!==cfg.id||spec.count!==count||!cfg.core.endsWith(spec.source.glb.slice(0,10))||
    !Number.isFinite(stroke)||stroke<=0||!rows?.length)throw Error('Niezgodne dane ruchu P9');
 const rank=new Map(),corners=[],matrix=new T.Matrix4();
 const check=(v,d)=>Array.isArray(v)&&v.length===3&&v.every(Number.isFinite)&&Math.abs(Math.hypot(...v)-d)<.001;
 const starts=new Set((panels||[{rows}]).map(p=>p.rows[0]));
 for(const row of rows){
  if(!row.ids.length||row.ids.length!==row.piece_mm.length||!check(row.row_mm,starts.has(row)?0:stroke))throw Error('Rząd P9');
  row.first=rank.size;
  row.ids.forEach((id,j)=>{
   if(!Number.isInteger(id)||id<0||id>=count||rank.has(id)||!check(row.piece_mm[j],j?stroke:0))throw Error('Rdzeń P9');
   rank.set(id,rank.size);
   matrix.fromArray(nodes[id].matrix);
   const p=[];
   for(const x of [coreBox.min.x,coreBox.max.x])for(const y of [coreBox.min.y,coreBox.max.y])
    for(const z of [coreBox.min.z,coreBox.max.z])p.push(new T.Vector3(x,y,z).applyMatrix4(matrix));
   corners.push(p);
  });
 }
 if(rank.size!==count||coreBatches.reduce((n,b)=>n+b.ids.length,0)!==count)throw Error('Kolejność P9');
 // Each stage refers to contiguous ranges in the same ranked index buffer.
 const stages=new Map();
 const vector=a=>new T.Vector3().fromArray(a).multiplyScalar(.001);
 const origin=new T.Vector3();
 const add=(id,label,kind,parts,base,section='')=>{
  const length=kind==='panels'?1:parts.length-1;
  if(length>0)stages.set(id,{label,kind,parts,base,section,length});
 };
 const addRow=(row,index,base,section)=>{
  if(row.ids.length>1)add(String(index),'Zbuduj rząd '+row.row+' · '+row.ids.length+' × P9',
   'piece',row.ids,base.clone().add(vector(row.row_mm)),section);
 };
 if(roofs){
  const steps=spec.steps;
  if(roofs.length<2||!Number.isFinite(spec.panel_stroke_mm)||spec.panel_stroke_mm<=0||
     steps.piece!==count-rows.length||steps.row!==rows.length-panels.length||
     steps.panel!==roofs.length||steps.roof!==roofs.length-1)throw Error('Etapy P9');
  add('all',spec.trips?'Ostatnie 420 mm obu części':'Połącz gotowe części dachu','roof',roofs,origin);
  if(spec.trips){
   const locations=roofs.flatMap(r=>r.panels.flatMap(p=>p.rows.flatMap(row=>row.ids.map(()=>({roof:r.name,panel:p.panel})))));
   for(const [id,title] of [['bench','Montaż na stanowisku'],['air','Montaż na wysokości']]){
    const frames=pathFrames(spec.trips[id],rank,vector,locations);
    stages.set('trip:'+id,{kind:'trip',parts:frames,length:frames.length,label:title,section:'Cała droga rdzeni'});
   }
  }
  let index=0;
  roofs.forEach((roof,i)=>{
   if(roof.panels.length!==5||!check(roof.offset_mm,i?stroke:0))throw Error('Część dachu P9');
   roof.first=rows[index].first;
   const roofBase=vector(roof.offset_mm);
   add('panels:'+i,roof.name+' · zsuń pięć połaci','panels',roof.panels,roofBase,roof.name);
   roof.panels.forEach((panel,j)=>{
    if(!panel.rows.length||!check(panel.offset_mm,spec.panel_stroke_mm))throw Error('Połać P9');
    panel.first=rows[index].first;
    const base=roofBase.clone().add(vector(panel.offset_mm)),section=roof.name+' · połać '+(j+1);
    add('rows:'+i+':'+j,'Połącz rzędy połaci '+(j+1),'rows',panel.rows,base,section);
    for(const row of panel.rows)addRow(row,index++,base,section);
    panel.end=rows[index]?.first??count;
   });
   roof.end=rows[index]?.first??count;
  });
 }else{
  if(spec.piece_steps!==count-rows.length||spec.row_steps!==rows.length-1)throw Error('Etapy rzędów P9');
  add('all','Połącz gotowe rzędy','rows',rows,origin);
  rows.forEach((r,i)=>addRow(r,i,origin,''));
 }
 const scene=new T.Scene();
 const stays=Array.from({length:spec.trips?7:1},()=>new T.Group()),fixed=stays[0];
 const movers=Array.from({length:roofs?5:1},()=>new T.Group());
 scene.background=assembly.scene.background;scene.add(...stays,...movers);
 const supports=assembly.supports.clone();
 const feet=[];
 if(spec.trips){
  if(assembly.supportCount!==24||!supports.children.length||!cfg.assembly.endsWith(spec.source.assembly.slice(0,10)))
   throw Error('Niezgodne podpory P9');
  scene.add(supports);
  supports.traverse(mesh=>{
   if(!mesh.isMesh)return;
   const pos=mesh.geometry.attributes.position;
   for(let i=0;i<pos.count;i++)feet.push(new T.Vector3().fromBufferAttribute(pos,i));
  });
 }
 for(const light of assembly.scene.children)if(light.isLight)scene.add(light.clone());
 const mats=[0x398471,0xe68837].map(color=>new T.MeshStandardMaterial({color,roughness:.82,flatShading:true,side:T.DoubleSide}));
 const ranges=coreBatches.map(({geometry,ids})=>{
  const order=ids.map((id,i)=>[rank.get(id),i]).sort((a,b)=>a[0]-b[0]);
  const src=geometry.index,ix=src.clone(),size=src.count/ids.length;
  if(!Number.isInteger(size))throw Error('Siatka rzędu P9');
  const offsets=new Uint32Array(count+1);
  order.forEach(([r,j],i)=>{
   ix.array.set(src.array.subarray(j*size,(j+1)*size),i*size);
   offsets[r+1]=size;
  });
  for(let i=1;i<=count;i++)offsets[i]+=offsets[i-1];
  const draws=[...stays,...movers].map((group,i)=>{
   const geom=new T.BufferGeometry();
   geom.setAttribute('position',geometry.attributes.position);
   geom.setIndex(ix);
   const mesh=new T.Mesh(geom,mats[i<stays.length?0:1]);mesh.frustumCulled=false;group.add(mesh);
   return (start,end)=>{
    mesh.visible=offsets[end]>offsets[start];
    geom.setDrawRange(offsets[start],offsets[end]-offsets[start]);
   };
  });
  return (staticParts,parts)=>{
   stays.forEach((_,i)=>draws[i](staticParts[i]?.first??0,staticParts[i]?.end??0));
   movers.forEach((_,i)=>draws[i+stays.length](parts[i]?.first??0,parts[i]?.end??0));
  };
 });
 return {scene,fixed,stays,moving:movers[0],movers,ranges,corners,rows,stroke,stages,vector,supports,feet};
}

function rowControls({assembly,cfg,camera,orbit,canvas,note,cover,refresh,returnToRoof,glazing,laying}){
 const solar=document.querySelector('.view>aside');
 const panel=document.createElement('aside'),toggle=document.createElement('button');
 toggle.id='row-motion';toggle.type='button';toggle.textContent='Składaj rdzenie';
 toggle.setAttribute('aria-pressed','false');toggle.setAttribute('aria-controls','row-controls');
 panel.id='row-controls';panel.hidden=true;panel.setAttribute('aria-label','Składanie rdzeni P9');
 panel.innerHTML=`
 <small>Próba geometryczna · P9</small>
 <label for="row-mode">Wybierz etap</label><select id="row-mode"></select>
 <select id="row-jump" aria-label="Przejdź do ruchu" hidden></select>
 <div class="row-readout"><strong id="row-stage"></strong><span id="row-index"></span></div>
 <div class="row-actions">
  <button type="button" id="row-back" aria-label="Poprzedni krok">←</button>
  <input id="row-step" type="range" min="1" step="1" aria-label="Krok składania">
  <button type="button" id="row-next" aria-label="Następny krok">→</button>
 </div>
 <label for="row-travel"><span id="row-progress">Dosunięcie</span> <output id="row-distance" for="row-travel"></output></label>
 <input id="row-travel" type="range" min="0" step="1">
 <div class="row-actions">
  <button type="button" id="row-play">Odtwórz</button>
  <button type="button" id="row-start">Od początku</button>
 </div>
  <p>Pomarańczowe elementy są w ruchu. Krawędzie są uproszczone. <span id="row-scope"></span></p>`;
 solar.after(panel);cover.after(toggle);
 const el=id=>panel.querySelector('#row-'+id);
 const mode=el('mode'),jump=el('jump'),step=el('step'),travel=el('travel'),play=el('play');
 const v=new T.Vector3();
 let model,request,frame=0,phase,firstOpen=true,preview=false;
 function pause(){
  cancelAnimationFrame(frame);frame=0;preview=false;play.textContent='Odtwórz';
 }
 function fit(dir){
  if(!phase)return;
  const {parts,staticParts}=phase,points=model.corners;
  const extents=new T.Box3();
  function each(fn){
   if(model.supports.visible)for(const p of model.feet)fn(p);
   for(const {first,end,base} of staticParts)
    for(let i=first;i<end;i++)for(const p of points[i])fn(v.copy(p).add(base));
   for(const {first,end,offset,base=phase.base} of parts)for(let i=first;i<end;i++)for(const p of points[i]){
    fn(v.copy(p).add(base));fn(v.add(offset));
   }
  }
  if(Math.hypot(dir.x,dir.z)<1e-6)dir=dir.clone().setZ(.001).normalize();
  const w=canvas.clientWidth,h=canvas.clientHeight,bottom=Math.min(h*.36,note.offsetHeight+17);
  if(w&&h)camera.setViewOffset(w,h,0,bottom/2,w,h);
  const right=new T.Vector3(dir.z,0,-dir.x).normalize(),up=new T.Vector3().crossVectors(dir,right);
  // Frame the visible groups in camera space at both ends of this stroke.
  const projected=new T.Vector3(),center=new T.Vector3();
  each(p=>extents.expandByPoint(projected.set(p.dot(right),p.dot(up),p.dot(dir))));
  extents.getCenter(projected);
  center.addScaledVector(right,projected.x).addScaledVector(up,projected.y).addScaledVector(dir,projected.z);
  let length=0;
  each(p=>{
   const dx=projected.copy(p).sub(center);
   const r=Math.max(Math.abs(dx.dot(right))/camera.aspect,Math.abs(dx.dot(up))*h/Math.max(1,h-bottom));
   length=Math.max(length,dx.dot(dir)+1.08*r/Math.tan(camera.fov*Math.PI/360));
  });
  camera.position.copy(center).addScaledVector(dir,length);
  orbit.target.copy(center);camera.lookAt(center);orbit.update();refresh();
 }
 function slide(){
  const value=+travel.value,max=+travel.max,percent=phase.kind==='panels'||phase.kind==='trip';
  phase.parts.forEach(({offset,base=phase.base},i)=>model.movers[i].position.copy(base).addScaledVector(offset,1-value/max));
  el('distance').textContent=percent?value+'%':value+' / '+max+' mm';
  travel.setAttribute('aria-valuetext',percent?value+'%':value+' mm z '+max+' mm');
  note.textContent=phase.where?phase.where+' · '+phase.title:phase.title+' · '+(value===max?'Po dosunięciu':percent?'Dosunięcie '+value+'%':'Pozostało '+(max-value)+' mm');
  canvas.setAttribute('aria-label',note.textContent+' · Uproszczone krawędzie rdzeni');
  refresh();
 }
 function choose(reset=false){
  const k=+step.value,{kind,parts:list,base}=model.stages.get(mode.value);
  const piece=kind==='piece',r=piece?model.rows[+mode.value]:list[k];
  let title,start,split,parts,staticParts,where;
  model.supports.visible=kind==='trip';
  el('scope').textContent=kind==='trip'?'Dach składamy 42 cm wyżej i opuszczamy na podpory. Próba pomija uchwyty i pokrycie.':'Próba pomija pokrycie, podpory i sposób podtrzymania rzędów.';
  if(kind==='trip'){
   ({title,parts,staticParts,where}=list[k-1]);
   let current=0;
   while(current+1<jump.options.length&&+jump.options[current+1].value<=k)current++;
   jump.selectedIndex=+jump.options[current].value===k?current:0;
  }else if(kind==='panels'){
   title='Pięć połaci jednocześnie';
   start=split=list[0].first;
   parts=list.map(p=>({first:p.first,end:p.end,offset:model.vector(p.offset_mm)}));
  }else if(piece){
   title='Rdzeń P9 nr '+(r.ids[k]+1);
   start=r.first;split=start+k;
   parts=[{first:split,end:split+1,offset:model.vector(r.piece_mm[k])}];
  }else{
   const roof=kind==='roof';
   title=roof?r.name+' · '+(k+1)+' z '+list.length:'Rząd '+(k+1)+' z '+list.length;
   start=list[0].first;split=r.first;
   parts=[{first:split,end:roof?r.end:split+r.ids.length,offset:model.vector(roof?r.offset_mm:r.row_mm)}];
  }
  staticParts??=[{first:start,end:split,base}];
  model.stays.forEach((obj,i)=>{
   obj.visible=i<staticParts.length;
   if(obj.visible)obj.position.copy(staticParts[i].base);
  });
  model.movers.forEach((obj,i)=>{obj.visible=i<parts.length;});
  for(const draw of model.ranges)draw(staticParts,parts);
  phase={staticParts,parts,base,kind,title,where};
  el('stage').textContent=title;
  el('index').textContent=kind==='trip'?k+' / '+list.length:piece?(k+1)+' z '+r.ids.length:parts.reduce((s,p)=>s+p.end-p.first,0)+' × P9';
  step.setAttribute('aria-valuetext','Krok '+k+' z '+step.max+' · '+phase.title);
  el('back').disabled=k===1;el('next').disabled=k===+step.max;
  travel.value=0;slide();
  // Grzbiet turns down at both ends. From above its last single core is hidden.
  let dir=camera.position.clone().sub(orbit.target);
  if(reset){
   dir.set(.05,1,.36);
   if(kind==='roof')dir.set(.4,.6,1);
   if(kind==='trip')dir.set(.49,.54,1);
   if(cfg.id==='grzbiet-basen'){
    if(!piece)dir.set(-.9,.45,1);
    else dir.fromArray(assembly.nodes[r.ids[0]].matrix,8); // Local normal of the row's first P9.
   }
  }
  fit(dir.normalize());
 }
 function select(){
  pause();
  const stage=model.stages.get(mode.value);
  const trip=stage.kind==='trip';
  step.max=stage.length;travel.max=stage.kind==='panels'||trip?100:model.stroke;
  el('progress').textContent=trip?'Przebieg ruchu':'Dosunięcie';
  jump.hidden=!trip;jump.replaceChildren();
  if(trip){
   jump.add(new Option('Przejdź do kroku…',''));jump.options[0].disabled=true;
   stage.parts.forEach(({title,code,where},i)=>{
    if(!i||!['piece','row','feed'].includes(code)||where!==stage.parts[i-1].where)
     jump.add(new Option((i+1)+' · '+title,String(i+1)));
   });
  }
  step.disabled=stage.length===1;
  step.value=1;choose(true);
 }
 function move(k){
  pause();step.value=k;choose();
 }
 mode.onchange=select;
 jump.onchange=()=>move(jump.value);
 step.oninput=()=>move(step.value);
 travel.oninput=()=>{pause();slide();};
 el('back').onclick=()=>move(+step.value-1);
 el('next').onclick=()=>move(+step.value+1);
 el('start').onclick=()=>move(1);
 play.onclick=()=>{
  if(frame){pause();return;}
  if(preview)move(1);
  else if(+travel.value===+travel.max)move(+step.value===+step.max?1:+step.value+1);
  play.textContent='Pauza';
  const duration=phase.kind==='trip'?710:phase.kind==='piece'?940:1450;
  let start=performance.now()-duration*(+travel.value/+travel.max);
  function tick(now){
   if(document.hidden||panel.hidden){pause();return;}
   const u=Math.max(0,Math.min(1,(now-start)/duration));
   travel.value=Math.round(+travel.max*u);slide();
   if(u===1&&+step.value===+step.max){pause();return;}
   if(now-start>=duration+240){step.value=+step.value+1;choose();start=now;}
   frame=requestAnimationFrame(tick);
  }
  frame=requestAnimationFrame(tick);
 };
 function leave(){
  request?.abort();request=null;toggle.disabled=false;
  if(glazing)glazing.disabled=false;
  if(phase){camera.near=.2;camera.updateProjectionMatrix();}
  pause();phase=null;panel.hidden=true;solar.hidden=false;
  toggle.textContent='Składaj rdzenie';toggle.setAttribute('aria-pressed','false');
 }
 toggle.onclick=async()=>{
  if(!panel.hidden){
   leave();cover.hidden=false;if(glazing)glazing.hidden=false;if(laying)laying.hidden=false;
   returnToRoof();return;
  }
  const task=request=new AbortController();
  if(glazing)glazing.disabled=true;
  if(laying)laying.disabled=true;
  toggle.disabled=true;toggle.textContent='Wczytywanie…';
  try{
   if(!model){
    const res=await fetch(cfg.rowMotion,{signal:task.signal});
    if(!res.ok)throw Error('HTTP '+res.status);
    const spec=await res.json();
    if(task.signal.aborted)return;
    model=rowScene(assembly,cfg,spec);
    let section,group;
    for(const [id,stage] of model.stages){
     if(stage.section!==section){
      section=stage.section;group=mode;
      if(section){
       group=document.createElement('optgroup');group.label=section;mode.append(group);
      }
     }
     group.append(new Option(stage.label,id));
    }
    travel.max=model.stroke;
   }
   toggle.textContent='Całe złożenie';toggle.setAttribute('aria-pressed','true');
   cover.hidden=solar.hidden=true;if(glazing)glazing.hidden=true;
   if(laying)laying.hidden=true;
   panel.hidden=false;
   camera.near=.002;camera.updateProjectionMatrix();
   if(firstOpen&&model.stages.has('trip:bench')){
    // Open on a panel in transit with the complete centre already visible.
    firstOpen=false;mode.value='trip:bench';select();
    const steps=model.stages.get(mode.value).parts;
    move(steps.findLastIndex(s=>s.code==='carry')+1);
   }else if(firstOpen&&mode.value==='all'){
    const stage=model.stages.get('all');
    step.max=stage.length;step.value=step.max;step.disabled=stage.length===1;
    firstOpen=false;choose(true);preview=true;play.textContent=stage.kind==='roof'?'Odtwórz':'Odtwórz rzędy';
   }else if(firstOpen){firstOpen=false;select();}
   else choose(true);
   if(canvas.getBoundingClientRect().top<0)canvas.parentElement.scrollIntoView({block:'start'});
  }catch(e){
   if(task.signal.aborted)return;
   leave();cover.hidden=false;if(glazing)glazing.hidden=false;
   returnToRoof();note.textContent='Nie udało się otworzyć etapów. Spróbuj ponownie.';console.warn(e);
  }finally{
   if(laying)laying.disabled=false;
   if(request===task){request=null;toggle.disabled=false;}
  }
 };
 return {toggle,leave,fit,get scene(){return phase?model.scene:null;}};
}

function readDetail(buffer){
 const {d,read,primitive}=parseP9(buffer);
 const joints=d.extras.joints.map(({nodes,angle,vertex})=>{
  if(![5,6].includes(nodes.length)||new Set(nodes).size!==nodes.length||!Number.isFinite(angle))throw Error('Węzeł P9');
  const matrices=nodes.map(i=>{
   const node=d.nodes[i];
   if(node.mesh!==0||node.matrix?.length!==16||!node.matrix.every(Number.isFinite))throw Error('Położenie P9');
   return new T.Matrix4().fromArray(node.matrix);
  });
  return {matrices,angle,vertex,nodes};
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
 return {scene,joints,pieces,geometry,nodes:d.nodes};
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

// A corner insert and one cut pattern, positioned using the exported roof grid.
// GLB coordinates are metres. Layer geometry is relative to the joint in mm.
function skinMesh(prisms,color,wedge=false){
 const vertices=[];
 const triangle=(a,b,c)=>vertices.push(...a,...b,...c);
 const sides=new Map();
 for(const [a,b,c,A,B,C] of prisms){
  if(wedge){
   // Paired edges in the bicycle roof use the same diagonal on both sides.
   triangle(a,b,c);triangle(C,B,A);triangle(a,A,B);triangle(a,B,b);
   triangle(b,B,C);triangle(b,C,c);triangle(c,C,a);triangle(a,C,A);
   continue;
  }
  triangle(a,c,b);triangle(A,B,C);
  for(const [x,y,X,Y] of [[a,b,A,B],[b,c,B,C],[c,a,C,A]]){
   const key=[x.join(),y.join()].sort().join('/');
   if(sides.has(key))sides.delete(key);
   else sides.set(key,[x,y,X,Y]);
  }
 }
 for(const [x,y,X,Y] of sides.values()){
  triangle(x,y,Y);triangle(x,Y,X);
 }
 const g=new T.BufferGeometry();
 g.setAttribute('position',new T.Float32BufferAttribute(vertices.map(v=>v*.001),3));
 g.computeVertexNormals();
 return new T.Mesh(g,new T.MeshStandardMaterial({color,roughness:.82,side:T.DoubleSide}));
}
function localLayers(spec,scene,fitted){
 const colors=[0xd38c46,0x297e6a,0xf1ba65,0x537c92,0xb85c37,0x75a08a];
 const center=new T.Vector3().fromArray(spec.anchor).multiplyScalar(.001);
 const inserts=spec.wedge.map((p,i)=>skinMesh([p],i%2?0xf38130:0xffb54a,fitted));
 const sheets=spec.layer.map((l,i)=>skinMesh(l.prisms,colors[i]));
 for(const part of [...inserts,...sheets]){
  part.position.copy(center);part.visible=false;scene.add(part);
 }
 return {center,inserts,sheets,normal:new T.Vector3().fromArray(spec.normal)};
}

export function detailView({cfg,camera,orbit,refresh,prepare}){
 const button=document.querySelector('#cores'),note=document.querySelector('#note');
 const link=document.querySelector('.camera a[download]');
 const title=button.textContent, text=note.textContent;
 const download=link.getAttribute('download'),caption=link.textContent;
 const canvas=document.querySelector('#scene canvas'),label=canvas.getAttribute('aria-label');
 const target=new T.Vector3();
 let data,active=false,pending,original,index=0,next;
 let assembly,whole=false;
 const full=document.createElement('button'),cover=document.createElement('button');
 full.id='assembly';cover.id='cover';cover.hidden=true;
 full.type=cover.type='button';
 full.textContent='Złożenie P9';full.setAttribute('aria-pressed','false');
 if(cfg.assembly)button.after(full,cover);
 function remember(){
   original={near:camera.near,fov:camera.fov,eye:camera.position.clone(),target:orbit.target.clone(),
    controls:{minDistance:orbit.minDistance,maxDistance:orbit.maxDistance,maxPolarAngle:orbit.maxPolarAngle}};
 }
 let skylight,rowUI,layUI,layRequest;
 const laying=document.createElement('button');
 laying.type='button';laying.id='laying';laying.hidden=true;
 laying.textContent='Ułóż pokrycie';laying.setAttribute('aria-pressed','false');
 if(cfg.coverMotion)cover.after(laying);
 function setLaying(active){
  laying.textContent=active?'Całe złożenie':'Ułóż pokrycie';
  laying.setAttribute('aria-pressed',String(active));
  cover.hidden=active;
  if(rowUI)rowUI.toggle.hidden=active;
  if(skylight)skylight.toggle.hidden=active;
  if(active)layUI.open();
  else{
   layUI?.close();setCover(assembly.sheets.visible);
   fitAssembly(camera.position.clone().sub(orbit.target).normalize());
  }
 }
 laying.onclick=async()=>{
  if(layUI?.scene){setLaying(false);return;}
  const task=layRequest=new AbortController();
  laying.disabled=true;
  if(rowUI)rowUI.toggle.disabled=true;
  if(skylight)skylight.toggle.disabled=true;
  try{
   if(!layUI){
    const [module,data]=await Promise.all([import('./krycie.mjs?v=18a0314686'),fetch(cfg.coverMotion,{signal:task.signal})]);
    if(!data.ok)throw Error('Brak sekwencji pokrycia');
    const spec=await data.json();
    if(task.signal.aborted)return;
    layUI=module.layingControls({assembly,cfg,spec,camera,orbit,canvas,note,refresh});
   }
   setLaying(true);
  }catch(e){
   if(task.signal.aborted)return;
   setLaying(false);note.textContent='Nie udało się otworzyć pokrycia. Spróbuj ponownie.';console.warn(e);
  }finally{
   if(layRequest===task){
    laying.disabled=false;layRequest=null;
    if(rowUI)rowUI.toggle.disabled=false;
    if(skylight)skylight.toggle.disabled=false;
   }
  }
 };
 function fitLight(dir){
  const k=Number(skylight.select.value),unit=cfg.rooflights.units[k];
  const box=skylight.bounds[k].clone();
  box.max.y+=unit.distance/1000;
  box.expandByScalar(.13);
  const corners=[];
  for(const x of [box.min.x,box.max.x])for(const y of [box.min.y,box.max.y])
   for(const z of [box.min.z,box.max.z])corners.push(new T.Vector3(x,y,z));
  const center=box.getCenter(new T.Vector3());
  const w=canvas.clientWidth,h=canvas.clientHeight,bottom=Math.min(h*.35,note.offsetHeight+14);
  if(w&&h)camera.setViewOffset(w,h,0,bottom/2,w,h);
  const right=new T.Vector3(dir.z,0,-dir.x).normalize(),up=new T.Vector3().crossVectors(dir,right);
  let length=0;
  for(const p of corners){
   p.sub(center);
   const r=Math.max(Math.abs(p.dot(right))/camera.aspect,Math.abs(p.dot(up))/(1-bottom/(h||1)));
   length=Math.max(length,p.dot(dir)+r/Math.tan(camera.fov*Math.PI/360));
  }
  camera.position.copy(center).addScaledVector(dir,length);
  orbit.target.copy(center);camera.lookAt(center);orbit.update();refresh();
 }
 function fitAssembly(dir){
  if(layUI?.scene){layUI.fit(dir);return;}
  if(rowUI?.scene){rowUI.fit(dir);return;}
  if(skylight&&!skylight.controls.hidden){fitLight(dir);return;}
  const center=assembly.box.getCenter(new T.Vector3());
  const w=canvas.clientWidth,h=canvas.clientHeight;
  const bottom=Math.min(h*.35,note.offsetHeight+14);
  if(w&&h)camera.setViewOffset(w,h,0,bottom/2,w,h);
  const height=h?1-bottom/h:1;
  const right=new T.Vector3(dir.z,0,-dir.x).normalize();
  const up=new T.Vector3().crossVectors(dir,right);
  let distance=0;
  const v=new T.Vector3(),scale=1.09/Math.tan(camera.fov*Math.PI/360);
  assembly.scene.traverse(obj=>{
   const positions=obj.geometry?.attributes.position;
   if(!positions)return;
   for(let j=0;j<positions.count;j++){
    v.fromBufferAttribute(positions,j).sub(center);
    const r=Math.max(Math.abs(v.dot(right))/camera.aspect,Math.abs(v.dot(up))/height);
    distance=Math.max(distance,v.dot(dir)+scale*r);
   }
  });
  camera.position.copy(center).addScaledVector(dir,distance);
  orbit.target.copy(center);camera.lookAt(center);orbit.update();refresh();
 }
 function setCover(on){
  assembly.sheets.visible=on;
  cover.textContent=on?'Zdejmij pokrycie':'Załóż pokrycie';
  cover.setAttribute('aria-pressed',String(on));
  note.textContent='Próba dopasowania · '+assembly.count+' × P9 · '+(on?'z pokryciem':'bez pokrycia')+' · uproszczone krawędzie';
  canvas.setAttribute('aria-label',note.textContent);
  refresh();
 }
 cover.onclick=()=>setCover(!assembly.sheets.visible);
 function lights(){
  if(!assembly.groups)return;
  if(skylight){skylight.toggle.hidden=false;return;}
  const toggle=document.createElement('button'),controls=document.createElement('div');
  const select=document.createElement('select'),travel=document.createElement('input');
  toggle.type='button';toggle.id='glazing';toggle.textContent='Osadź świetliki';
  toggle.setAttribute('aria-pressed','false');
  select.setAttribute('aria-label','Świetlik z ramą');
  cfg.rooflights.units.forEach((g,k)=>select.add(new Option('Świetlik '+(k+1)+' · '+g.panes+' szyb',String(k))));
  travel.type='range';travel.min=0;travel.step=1;travel.id='glass-travel';
  travel.setAttribute('aria-label','Opuszczenie świetlika w milimetrach');
  controls.id='join-controls';controls.hidden=true;controls.append(select,travel);
  cover.after(toggle,controls);
  const bounds=assembly.groups.map(g=>new T.Box3().setFromObject(g));
  skylight={toggle,controls,select,bounds};
  function lower(){
   const k=Number(select.value),mm=Number(travel.max)-Number(travel.value);
   assembly.groups.forEach((g,i)=>g.position.y=i===k?mm/1000:0);
   travel.setAttribute('aria-valuetext','Opuszczono o '+travel.value+' mm');
   note.textContent='Świetlik '+(k+1)+' · '+(mm?'Do styku '+mm+' mm':'Styk w modelu')+' · '+cfg.rooflights.units[k].rails+' żeber';
   canvas.setAttribute('aria-label',note.textContent);refresh();
  }
  function focus(){
   travel.max=cfg.rooflights.units[Number(select.value)].distance;
   travel.value=0;lower();
   fitLight(new T.Vector3(.32,.68,-1).normalize());
  }
  travel.oninput=lower;select.onchange=focus;
  toggle.onclick=()=>{
   const enter=controls.hidden;
   toggle.textContent=enter?'Cały dach':'Osadź świetliki';
   toggle.setAttribute('aria-pressed',String(enter));
   cover.hidden=enter;controls.hidden=!enter;setCover(true);
   if(rowUI)rowUI.toggle.hidden=enter;
   if(cfg.coverMotion)laying.hidden=enter;
   if(enter)focus();
   else{
    assembly.groups.forEach(g=>g.position.y=0);
    fitAssembly(camera.position.clone().sub(orbit.target).normalize());
   }
  };
 }
 full.onclick=async()=>{
  if(whole){close();return;}
  close();prepare();
  const request=pending=new AbortController();
  full.disabled=true;full.textContent='Wczytywanie…';
  try{
   if(!assembly){
    const res=await fetch(cfg.assembly,{signal:request.signal});
    if(!res.ok)throw Error('GLB HTTP '+res.status);
    const buf=await res.arrayBuffer();
    if(request.signal.aborted)return;
    assembly=readAssembly(buf,cfg);
   }
   remember();whole=true;
   full.textContent='Powrót do budynku';full.setAttribute('aria-pressed','true');
   link.href=cfg.assembly;link.download=cfg.id+'-zlozenie.glb';link.textContent='Pobierz złożenie P9 ↓';
   note.hidden=cover.hidden=false;
   orbit.minDistance=.12;orbit.maxPolarAngle=Math.PI-.001;
   camera.near=.2;camera.fov=30;camera.updateProjectionMatrix();
   lights();setCover(true);
   laying.hidden=!cfg.coverMotion;
   if(cfg.rowMotion){
    rowUI??=rowControls({assembly,cfg,camera,orbit,canvas,note,cover,refresh,glazing:skylight?.toggle,laying:cfg.coverMotion?laying:null,
     returnToRoof:()=>{
      setCover(assembly.sheets.visible);
      fitAssembly(camera.position.clone().sub(orbit.target).normalize());
     }});
    rowUI.toggle.hidden=false;
   }
   const [az,el]=cfg.start.map(a=>a*Math.PI/180);
   fitAssembly(new T.Vector3(Math.sin(az)*Math.cos(el),Math.sin(el),Math.cos(az)*Math.cos(el)));
  }catch(error){
   if(request.signal.aborted)return;
   close();note.hidden=false;note.textContent='Nie udało się otworzyć złożenia. Spróbuj ponownie.';
   console.warn(error);
  }finally{
   if(pending===request){pending=null;full.disabled=false;}
  }
 };
 let layerMode=false,layerStep=0,layerUi,coatRequest;
 // These arrays are the same P9 placements used by the static joint. Only
 // the translation varies. Each separate row is built away from the others.
 const path=cfg.motion;
 let motion,stage;
 function installMotion(){
  if(!path)return;
  if(motion){motion.toggle.hidden=false;return;}
  const toggle=document.createElement('button'),controls=document.createElement('div');
  toggle.type='button';toggle.id='motion';toggle.textContent=path.title;
  toggle.setAttribute('aria-pressed','false');
  const menu=document.createElement('select'),progress=document.createElement('input');
  menu.setAttribute('aria-label','Etap łączenia P9');menu.id='join-step';
  for(const [i,s] of path.steps.entries())menu.add(new Option((i+1)+' · '+s.title,String(i)));
  progress.type='range';progress.min=0;progress.max=100;progress.step=1;
  progress.id='join-travel';progress.setAttribute('aria-label','Dosunięcie rdzeni');
  controls.id='join-controls';controls.hidden=true;
  controls.append(menu,progress);
  (layerUi?.take||next||button).after(toggle,controls);
  const scene=new T.Scene();
  scene.background=data.scene.background;
  for(const light of data.scene.children)if(light.isLight)scene.add(light.clone());
  const colors=[0xb97949,0x297e6a,0xe3b777,0x537c92,0xb85c37].map(color=>
    new T.MeshStandardMaterial({color,roughness:.82,side:T.DoubleSide}));
  const meshes=Array.from({length:Math.max(...path.steps.map(s=>s.ids.length))},()=>{
   const m=new T.Mesh(data.geometry,colors[0]);m.matrixAutoUpdate=false;scene.add(m);return m;
  });
  motion={toggle,controls,menu,progress,meshes,colors,scene};
  toggle.onclick=()=>{
   if(stage){endMotion();show(index);return;}
   exitLayers();
   layerUi.toggle.hidden=true;
   if(next)next.hidden=true;
   menu.value=String(path.start);controls.hidden=false;
   toggle.textContent='Wróć do węzła';toggle.setAttribute('aria-pressed','true');
   chooseStep();
  };
  menu.onchange=chooseStep;progress.oninput=slide;
 }
 function endMotion(){
  if(!motion)return;
  stage=null;motion.controls.hidden=true;
  motion.toggle.textContent=path.title;motion.toggle.setAttribute('aria-pressed','false');
  if(next)next.hidden=false;
  if(layerUi)layerUi.toggle.hidden=false;
 }
 function setupMotionCamera(dir){
  const w=canvas.clientWidth,h=canvas.clientHeight;
  const bottom=Math.min(h*.38,note.offsetHeight+16);
  if(w&&h)camera.setViewOffset(w,h,0,bottom/2,w,h);
  const right=new T.Vector3(dir.z,0,-dir.x).normalize(),up=new T.Vector3().crossVectors(dir,right);
  const half=Math.tan(camera.fov*Math.PI/360);
  const v=new T.Vector3(),p=new T.Vector3();
  const box=data.geometry.boundingBox;
  let distance=0;
  for(const slot of stage.placements){
   // Each coordinate in camera space is affine throughout a step. Both ends
   // of the stroke suffice to fit the whole sweep in the view frustum.
   for(const x of [box.min.x,box.max.x])for(const y of [box.min.y,box.max.y])for(const z of [box.min.z,box.max.z]){
    p.set(x,y,z).applyMatrix4(slot.to).sub(target);
    for(const f of [0,1]){
     v.copy(p).addScaledVector(slot.from,f);
     const r=Math.max(Math.abs(v.dot(right))/camera.aspect,Math.abs(v.dot(up))*h/Math.max(1,h-bottom));
     distance=Math.max(distance,v.dot(dir)+1.04*r/half);
    }
   }
  }
  camera.position.copy(target).addScaledVector(dir,distance);
  orbit.target.copy(target);camera.lookAt(target);orbit.update();refresh();
 }
 function slide(){
  const ratio=Number(motion.progress.value)/100;
  for(const {mesh,to,from} of stage.placements){
   mesh.matrix.copy(to);
   const v=mesh.matrix.elements;
   v[12]+=from.x*(1-ratio);v[13]+=from.y*(1-ratio);v[14]+=from.z*(1-ratio);
   mesh.matrixWorldNeedsUpdate=true;
  }
  const value=motion.progress.value+'% · '+stage.placements.length+' × P9 · '+stage.travel;
  note.textContent=value;
  motion.progress.setAttribute('aria-valuetext',motion.progress.value+'% dosunięcia');
  canvas.setAttribute('aria-label',stage.title+' · '+value);
  refresh();
 }
 function chooseStep(){
  const s=path.steps[Number(motion.menu.value)];
  const boxCenter=data.geometry.boundingBox.getCenter(new T.Vector3());
  const extents=new T.Box3();
  const lengths=new Set();
  motion.meshes.forEach(m=>m.visible=false);
  const placements=s.ids.map((id,j)=>{
   const to=new T.Matrix4().fromArray(data.nodes[id].matrix);
   const from=new T.Vector3().fromArray(s.mm[j]).multiplyScalar(.001);
   const mesh=motion.meshes[j];mesh.visible=true;mesh.material=motion.colors[s.colors[j]];
   const center=boxCenter.clone().applyMatrix4(to);
   extents.expandByPoint(center);extents.expandByPoint(center.clone().add(from));
   if(from.length()>0)lengths.add((1000*from.length()).toLocaleString('pl-PL',{maximumFractionDigits:2}));
   return {mesh,to,from};
  });
  const dir=placements.length>9?new T.Vector3(.08,1,.25).normalize():
   new T.Vector3().setFromMatrixColumn(placements[0].to,2).normalize();
  stage={placements,title:s.title,travel:[...lengths].join(' / ')+' mm'};
  extents.getCenter(target);
  motion.progress.value=0;note.hidden=false;slide();setupMotionCamera(dir);
 }
 function clearLayers(){
  if(!data)return;
  for(const joint of data.joints)if(joint.skin){
   for(const part of [...joint.skin.inserts,...joint.skin.sheets])part.visible=false;
  }
 }
 function layers(direction,reset){
  const joint=data.joints[index],skin=joint.skin??=localLayers(joint.spec,data.scene,cfg.id==="wstega-dwie-krzywizny");
  const n=skin.sheets.length;
  layerStep=Math.min(layerStep,n);
  const ui=layerUi;
  ui.toggle.textContent='Cały węzeł';ui.toggle.setAttribute('aria-pressed','true');
  ui.take.hidden=ui.lay.hidden=false;
  ui.take.disabled=layerStep===0;ui.lay.disabled=layerStep===n;
  ui.lay.textContent=layerStep===n?'Wszystkie płaty':'Nałóż płat '+(layerStep+1)+' z '+n;
  skin.inserts.forEach(m=>m.visible=true);
  skin.sheets.forEach((m,k)=>m.visible=k<layerStep);
  const original=joint.spec.layer[layerStep-1];
  note.textContent=layerStep===0?n+' klinów pod płatami · grubość od 9 do 1 mm':layerStep+'/'+n+' płatów · ostatni na P9 nr '+original.field+' · grubość płata 0,40 mm';
  canvas.setAttribute('aria-label','Zbliżenie naroża. '+note.textContent);
  const w=canvas.clientWidth,h=canvas.clientHeight;
  const bottom=Math.min(h*.36,note.offsetHeight+12);
  if(w&&h)camera.setViewOffset(w,h,0,bottom/2,w,h);
  if(reset){
   target.copy(skin.center);
   orbit.target.copy(target);
   const axis=direction||skin.normal.clone().add(new T.Vector3(.08,0,.24)).normalize();
   const size=Math.max(1,1/camera.aspect,h/Math.max(1,h-bottom));
   const distance=(layerStep===0 ? .077 : .155)*size;
   camera.position.copy(target).addScaledVector(axis,distance);
   camera.lookAt(target);
  }
  orbit.update();refresh();
 }
 function exitLayers(){
  coatRequest?.abort();coatRequest=null;
  layerMode=false;layerStep=0;clearLayers();
  if(layerUi){
   layerUi.toggle.textContent='Kliny i płaty';layerUi.toggle.disabled=false;
   layerUi.toggle.setAttribute('aria-pressed','false');
   layerUi.take.hidden=layerUi.lay.hidden=true;
  }
 }
 function installLayers(){
  if(!cfg.coats)return;
  if(layerUi){layerUi.toggle.hidden=false;return;}
  const controls=document.createDocumentFragment();
  function control(id,text,action){
   const b=document.createElement('button');b.type='button';b.id=id;
   b.textContent=text;b.onclick=action;controls.appendChild(b);return b;
  }
  const toggle=control('layers','Kliny i płaty',async()=>{
   if(layerMode){exitLayers();show(index);return;}
   const req=coatRequest=new AbortController();
   toggle.disabled=true;
   try{
    if(!data.joints[0].spec){
     const result=await fetch(cfg.coats,{signal:req.signal});
     if(!result.ok)throw Error('HTTP '+result.status);
     const model=await result.json();
     if(req.signal.aborted)return;
     if(model.id!==cfg.id||!cfg.core.endsWith(model.glb.slice(0,10))||
        model.views.length!==data.joints.length||
        model.views.some((v,i)=>v.vertex!==data.joints[i].vertex||
         v.indices.join()!==data.joints[i].nodes.join()||
         v.wedge.length!==v.indices.length||v.layer.length!==v.indices.length))throw Error('Niezgodne warstwy');
     model.views.forEach((v,i)=>data.joints[i].spec=v);
    }
    layerMode=true;layerStep=0;show(index);
   }catch(e){
    if(req.signal.aborted)return;
    exitLayers();show(index);note.textContent='Nie udało się otworzyć warstw. Spróbuj ponownie.';
   }finally{
    if(coatRequest===req){coatRequest=null;toggle.disabled=false;}
   }
  });
  toggle.setAttribute('aria-pressed','false');
  const lay=control('lay','Nałóż płat',()=>{layerStep++;layers(null,layerStep===1);});
  const take=control('take','Zdejmij płat',()=>{layerStep--;layers(null,layerStep===0);});
  lay.hidden=take.hidden=true;
  (next||button).after(controls);
  layerUi={toggle,take,lay};
 }
 function fit(dir){
  if(whole){fitAssembly(dir);return;}
  if(stage){setupMotionCamera(dir);return;}
  if(layerMode){layers(dir,true);return;}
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
  clearLayers();index=i;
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
  note.textContent=which+points.length+' rdzeni P9 · maks. zgięcie '+angle.toLocaleString('pl-PL',{maximumFractionDigits:2})+'°.'+(document.querySelector('#time')?' Wykres dotyczy pełnego dachu.':'');
  note.hidden=false;
  canvas.setAttribute('aria-label','Węzeł P9 · '+points.length+' rdzeni · obracaj przeciągając');
  if(layerMode)layers(null,true);
  else fit(direction(points));
 }
 function close(){
  pending?.abort();pending=null;button.disabled=full.disabled=false;
  layRequest?.abort();layRequest=null;layUI?.close();
  laying.hidden=true;laying.disabled=false;
  laying.textContent='Ułóż pokrycie';laying.setAttribute('aria-pressed','false');
  full.textContent='Złożenie P9';full.setAttribute('aria-pressed','false');cover.hidden=true;
  if(rowUI){rowUI.leave();rowUI.toggle.hidden=true;}
  if(skylight){
   assembly.groups.forEach(g=>g.position.y=0);
   skylight.toggle.hidden=skylight.controls.hidden=true;
   skylight.toggle.textContent='Osadź świetliki';skylight.toggle.setAttribute('aria-pressed','false');
  }
  button.textContent=title;button.setAttribute('aria-pressed','false');
  endMotion();if(motion)motion.toggle.hidden=true;
  if(next)next.hidden=true;
  exitLayers();if(layerUi)layerUi.toggle.hidden=true;
  note.textContent=text;note.hidden=document.querySelector('#roof').getAttribute('aria-pressed')!=='true';
  if(!active&&!whole)return;
  active=whole=false;
  link.href=cfg.file;link.download=download;link.textContent=caption;
  canvas.setAttribute('aria-label',label);
  camera.near=original.near;camera.fov=original.fov;camera.clearViewOffset();
  camera.position.copy(original.eye);
  Object.assign(orbit,original.controls);orbit.target.copy(original.target);
  orbit.update();refresh();
 }
 button.onclick=async()=>{
  if(active){close();return;}
  close();prepare();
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
   remember();
   active=true;
   orbit.minDistance=.025;orbit.maxDistance=30;orbit.maxPolarAngle=Math.PI-.001;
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
   installLayers();installMotion();show(0);
  }catch(error){
   if(request.signal.aborted)return;
   close();note.hidden=false;note.textContent='Nie udało się otworzyć węzła P9. Spróbuj ponownie.';
   console.warn(error);
  }finally{
   if(pending===request){pending=null;button.disabled=false;}
  }
 };
 return {
  get scene(){return whole?(layUI?.scene||rowUI?.scene||assembly.scene):stage?motion.scene:active?data.scene:null;},
  close,
  resize(){fit(camera.position.clone().sub(orbit.target).normalize());},
  plan(){fit(new T.Vector3(0,1,.00087).normalize());}
 };
}
