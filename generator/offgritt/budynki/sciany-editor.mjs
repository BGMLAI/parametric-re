import {buildTubeWall,layoutTubeWall} from './sciana-tuby.mjs';

const scale=100, wallColor='#b56d35';
const names={x1:'Początek X',y1:'Początek Y',x2:'Koniec X',y2:'Koniec Y',height:'Wysokość',diameter:'Średnica tuby',baseZ:'Poziom podstawy'};
const clone=o=>structuredClone(o);
function el(tag,text) {
  const n=document.createElement(tag);if(text)n.textContent=text;return n;
}
function button(text){const b=el('button',text);b.type='button';return b;}

function trianglePositions(mesh) {
  const values=new Float32Array(mesh.indices.length*3);
  for(let i=0;i<mesh.indices.length;i++){
    const j=3*mesh.indices[i];
    for(let k=0;k<3;k++)values[3*i+k]=mesh.positions[j+k]/scale;
  }
  return values;
}

// Native ribbon and sphere previews have their own Three scene. Add independent
// project objects in world units so dragging the roof never moves a partition.
function nativeView(dialog) {
  const preview=dialog.ribbonPreview||dialog.spherePreview;
  if(!preview)return null;
  const shell=preview.shell;
  let root=shell;while(root.parent)root=root.parent;
  let renderer=preview.renderer,objects=[];
  const before=shell.onBeforeRender;
  if(!renderer)shell.onBeforeRender=function(r,...args){renderer=r;return before.call(this,r,...args);};
  function remove(){
    for(const mesh of objects){root.remove(mesh);mesh.geometry.dispose();mesh.material.dispose();}
    objects=[];
  }
  dialog.addEventListener('close',()=>{remove();shell.onBeforeRender=before;},{once:true});
  return function(walls,inspect){
    remove();
    for(const wall of walls){
      const g=globalThis.offgrittPlaneTools.geometry(trianglePositions(buildTubeWall(wall)));
      g.computeVertexNormals();
      const mat=shell.material.clone();mat.color.set(wallColor);mat.vertexColors=false;
      mat.wireframe=false;mat.opacity=1;mat.transparent=false;mat.depthWrite=true;mat.depthTest=!inspect;
      const mesh=new shell.constructor(g,mat);mesh.renderOrder=inspect?20:0;root.add(mesh);objects.push(mesh);
    }
    if(renderer)renderer.render(root,preview.camera);
    else if(objects.length && dialog.parametricRotation)dialog.setParametricRotation(dialog.parametricRotation());
  };
}

export function attachTubeWalls(app,dialog,buildingView) {
  if(dialog.openTubeWalls)return;
  const body=dialog.querySelector('[data-ribbon-body],[data-sphere-body],form');
  if(!body||!dialog.parametricSurfaceMM)return;
  const tool=button('Ściany z tub');tool.dataset.tubeWallsOpen='';tool.setAttribute('aria-expanded','false');
  const pane=el('section');pane.hidden=true;pane.dataset.tubeWallsPanel='';
  pane.setAttribute('aria-label','Ściany z tub');
  pane.style.cssText='color:#243b35;background:#f7f8f2;border:1px solid #a8b8ae;border-radius:8px;padding:12px;margin:8px 0;font:14px system-ui';
  const list=el('select');list.setAttribute('aria-label','Wybierz ścianę');list.dataset.tubeWallList='';
  const plan=el('canvas');plan.width=680;plan.height=240;
  plan.setAttribute('aria-label','Rzut bryły i rozmieszczenie tub. Współrzędne można też wpisać poniżej.');
  plan.style.cssText='display:block;width:100%;height:auto;max-height:240px;object-fit:fill;background:#eef2ee;touch-action:manipulation;margin:7px 0';
  const place=button('Wyznacz dwa końce na rzucie');
  const note=el('p');note.setAttribute('role','status');note.style.margin='5px 0';
  const rowBox=el('div'),rows=el('select');rows.dataset.tubeWallRows='';for(const n of [2,3,4])rows.add(new Option(n+' rzędy',String(n)));
  const rowsLabel=el('label','Liczba rzędów ');rowsLabel.append(rows);rowBox.append(rowsLabel);
  const inputs={},grid=el('div');grid.style.cssText='display:grid;grid-template-columns:repeat(auto-fit,minmax(130px,1fr));gap:6px;margin:8px 0';
  for(const [key,title] of Object.entries(names)){
    const label=el('label',title+' (mm)'),input=el('input');
    input.type='number';input.step='any';input.dataset.tubeWallField=key;
    input.style.cssText='display:block;box-sizing:border-box;width:100%;padding:4px;border:1px solid #a9b7ac;color:#23392f;background:white';
    label.append(input);grid.append(label);inputs[key]=input;
  }
  const save=button('Wstaw ścianę'),remove=button('Usuń tę ścianę'),back=button('Wróć do bryły');
  save.dataset.tubeWallApply='';remove.dataset.tubeWallRemove='';
  const line=el('div');line.style.cssText='display:flex;flex-wrap:wrap;gap:7px';line.append(save,remove,back);
  const legend=el('p','Rzut ściany z góry. Średnica dotyczy pionowych tub przegrody. Podczas edycji ściany widać przez bryłę w podglądzie 3D.');
  legend.style.cssText='margin:6px 0;color:#4b6258';
  pane.append(list,legend,plan,place,note,rowBox,grid,line);
  body.prepend(tool,pane);
  let current=null,draft,dirty=false,placing=0,project,anchor=null,shape,committed=[],activePreview;
  const ctx=plan.getContext('2d');
  const walls=()=>app.editor.doc.nodes.filter(n=>n.params?.tubeWall&&!n.hidden);
  function draw3D(values,inspect){
    activePreview??=buildingView||nativeView(dialog);
    activePreview?.(values,inspect);
  }
  function footprint(){
    const surf=dialog.parametricSurfaceMM(),limits=[Infinity,Infinity,Infinity,-Infinity,-Infinity,-Infinity];
    for(const p of surf.vertices)for(let k=0;k<3;k++){limits[k]=Math.min(limits[k],p[k]);limits[k+3]=Math.max(limits[k+3],p[k]);}
    if(!limits.every(Number.isFinite))throw Error('Bryła nie ma obrysu do wyznaczenia ściany.');
    const path=new Path2D();
    for(const f of surf.faces){
      const [a,b,c]=f.map(i=>surf.vertices[i]);
      const area=(b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0]);
      if(Math.abs(area)<1e-8)continue;
      path.moveTo(a[0],a[1]);for(const p of area>0?[b,c]:[c,b])path.lineTo(p[0],p[1]);path.closePath();
    }
    return {limits,path};
  }
  function defaultWall(){
    const [xl,yl,zl,xh,yh,zh]=shape.limits;
    const mx=(xl+xh)/2,my=(yl+yh)/2,hx=(xh-xl)*.25,hy=(yh-yl)*.25;
    const alongX=hx>=hy;
    return {x1:Math.round(mx-(alongX?Math.max(120,hx):0)),x2:Math.round(mx+(alongX?Math.max(120,hx):0)),
      y1:Math.round(my-(alongX?0:Math.max(120,hy))),y2:Math.round(my+(alongX?0:Math.max(120,hy))),
      baseZ:Math.round(zl),height:Math.max(1,Math.min(2400,Math.round((zh-zl)*.55))),diameter:76,rows:2};
  }
  function choices(id){
    const nodes=walls();committed=nodes;list.replaceChildren(new Option('Nowa ściana',''));
    for(const [i,n] of nodes.entries())list.add(new Option('Ściana '+(i+1)+' · '+n.params.tubeWall.rows+' rzędy',n.id));
    current=nodes.find(n=>n.id===id)||null;list.value=current?.id||'';
    draft=clone(current?.params.tubeWall||defaultWall());placing=0;dirty=false;anchor=null;
    for(const key in inputs)inputs[key].value=draft[key];
    rows.value=String(draft.rows);remove.hidden=!current;save.textContent=current?'Zastosuj zmiany ściany':'Wstaw ścianę';paint();
  }
  function paint(){
    const fixed=committed.filter(n=>n.id!==current?.id).map(n=>n.params.tubeWall);
    let layout;
    try{layout=layoutTubeWall(draft);save.disabled=!!current?.locked;note.textContent=current?.locked?'Ściana jest zablokowana.':layout.rowCounts.join(' + ')+' tub w kolejnych rzędach';}
    catch(error){save.disabled=true;note.textContent=error.message;}
    const visible=layout?[...fixed,draft]:fixed;
    draw3D(visible,true);remove.disabled=!!current?.locked;
    if(placing)note.textContent=placing===1?'Wskaż początek ściany na rzucie.':'Wskaż koniec ściany na rzucie.';
    const [xl,yl,,xh,yh]=shape.limits,px=[xl,xh],py=[yl,yh];
    for(const w of visible){px.push(w.x1-w.diameter,w.x2+w.diameter);py.push(w.y1-w.diameter,w.y2+w.diameter);}
    const xmin=Math.min(...px),xmax=Math.max(...px),ymin=Math.min(...py),ymax=Math.max(...py);
    const f=Math.min((plan.width-35)/Math.max(1,xmax-xmin),(plan.height-35)/Math.max(1,ymax-ymin));
    const ox=(plan.width-f*(xmin+xmax))/2,oy=(plan.height+f*(ymin+ymax))/2;
    project=(x,y)=>[(x-ox)/f,(oy-y)/f];
    ctx.setTransform(1,0,0,1,0,0);ctx.clearRect(0,0,plan.width,plan.height);
    ctx.setTransform(f,0,0,-f,ox,oy);ctx.fillStyle='#cfddd6';ctx.fill(shape.path);
    for(const w of visible){
      const l=w===draft?layout:layoutTubeWall(w);ctx.fillStyle=w===draft?'#a45723':'#68796d';
      for(const t of l.tubes){ctx.beginPath();ctx.arc(t.x,t.y,t.diameter/2,0,Math.PI*2);ctx.fill();}
    }
    if(anchor){ctx.fillStyle='#122a23';ctx.beginPath();ctx.arc(...anchor,4/f,0,Math.PI*2);ctx.fill();}
  }
  function close(){
    if(dirty){try{store();}catch(error){note.textContent=error.message;return;}}
    pane.hidden=true;dirty=false;placing=0;tool.setAttribute('aria-expanded','false');
    draw3D(walls().map(n=>n.params.tubeWall),false);
  }
  function open(){
    try{shape=footprint();}catch(error){pane.hidden=false;note.textContent=error.message;return;}
    pane.hidden=false;tool.setAttribute('aria-expanded','true');choices(current?.id||walls()[0]?.id);
    pane.scrollIntoView({block:'nearest'});
  }
  function store(){
    if(current?.locked)throw Error('Odblokuj ścianę przed zmianą.');
    const g=buildTubeWall(draft),lib=globalThis.dabbleLib.doc,ed=app.editor;
    const params={tubeWall:{...draft},mesh:{id:lib.uid('m'),positions:trianglePositions(g)}};
    let id;
    if(current){
      const prev=ed.selectedNodes().map(n=>n.id);
      ed.select([current.id]);try{ed.patchSelection(n=>n.id===current.id?{params:{...n.params,...params}}:{});}finally{ed.select(prev);}
      id=current.id;
    }else{
      const node=lib.makeShape('mesh',params,wallColor,'Ściana z tub');ed.addNode(node,{select:false});id=node.id;
    }
    choices(id);return id;
  }
  tool.onclick=()=>pane.hidden?open():close();back.onclick=close;
  list.onchange=()=>choices(list.value);
  rows.onchange=()=>{draft.rows=Number(rows.value);dirty=true;paint();};
  for(const [key,input] of Object.entries(inputs))input.oninput=()=>{draft[key]=input.valueAsNumber;dirty=true;paint();};
  place.onclick=()=>{anchor=null;placing=1;paint();};
  plan.onclick=e=>{
    if(!placing)return;const r=plan.getBoundingClientRect();
    const pt=project((e.clientX-r.left)*plan.width/r.width,(e.clientY-r.top)*plan.height/r.height).map(Math.round);
    if(placing===1){anchor=pt;placing=2;paint();return;}
    [draft.x1,draft.y1]=anchor;[draft.x2,draft.y2]=pt;
    for(const key of ['x1','y1','x2','y2'])inputs[key].value=draft[key];dirty=true;placing=0;anchor=null;paint();
  };
  save.onclick=()=>{try{store();note.textContent='Ściana jest w projekcie. '+note.textContent;}catch(error){note.textContent=error.message;}};
  remove.onclick=()=>{
    if(!current||current.locked)return;
    const ed=app.editor,prev=ed.selectedNodes().map(n=>n.id).filter(id=>id!==current.id);
    ed.select([current.id]);ed.deleteSelection();ed.select(prev);choices('');
  };
  dialog.openTubeWalls=open;
  dialog.commitPendingTubeWall=()=>{if(!pane.hidden&&dirty)store();};
  if(walls().length)draw3D(walls().map(n=>n.params.tubeWall),false);
}
