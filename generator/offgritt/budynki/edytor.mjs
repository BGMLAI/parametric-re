import {buildingGeometry as originalGeometry,presets as originalPresets} from './budynki.mjs';
import {buildingGeometry as additionalGeometry,presets as additionalPresets} from './Kolejne/budynki-kolejne.mjs';
import {buildingSurface} from './Kolejne/trzy-czesci.mjs';
import {shapePicker,createBuildingPreview} from './wybor-bryly.mjs';
import './chwyt-linii.mjs?v=rada-20261210';
import './poza-bryly.mjs';
import {bindRolledControls,nazwyFormZwijanych as rolledNames} from './wstega-zwijana.mjs';
import {generatorSurfaceMM} from './powierzchnia-mm.mjs';
import {attachTubeWalls} from './sciany-editor.mjs';

const presets={...originalPresets,...additionalPresets};
globalThis.offgrittRolledForms.label=kind=>rolledNames[kind]?.title;
const choices={...presets,...rolledNames};
function openRolled(app,id,source){
  if(source)app.editor.select([source.id]);else app.editor.clearSelection();
  const panel=app.shapes;panel.select.value='offgritt';panel.select.dispatchEvent(new Event('change'));
  panel.grid.querySelector('[data-generator="ribbon"]').click();
  const dialog=document.querySelector('dialog[data-ribbon-dialog][open]');
  if(dialog?.ribbonState?.formaZwijana?.kind!==id)dialog?.setRolledBase(id,source ? source.params?.formaZwijana?.values : undefined);
  return Promise.resolve(dialog);
}
const label={width:'Szerokość',length:'Długość',height:'Wysokość'};
const openingLabel={'hala-kolebkowa':'Szerokość bramy','pawilon-ze-swietlikiem':'Średnica świetlika','wiata-dwufalowa':'Prześwit przy okapie','pawilon-z-dziedzincem':'Szerokość wejścia','hala-pilasta':'Szerokość bramy'};
const sceneScale=100; // 1 unit in the Offgritt viewport represents 100 physical mm.
const generatorSurface=window!==window.parent&&new URLSearchParams(location.search).get('surface')==='generator';
function element(tag,properties={},...children){
  const node=document.createElement(tag);
  Object.assign(node,properties);
  node.append(...children);
  return node;
}

function switchShape(app,dialog,id){
  const rolled=Object.hasOwn(rolledNames,id);
  if((rolled||id==='wstega')&&dialog.setRolledBase){
    dialog.setRolledBase(rolled?id:null,rolled?undefined:undefined);return;
  }
  if(rolled){dialog.close();openRolled(app,id);return;}
  if(Object.hasOwn(presets,id)){
    dialog.close();editBuilding(app,id);return;
  }
  const sphere=dialog.hasAttribute('data-sphere-dialog');
  if(sphere&&(id==='szescian'||id==='kula')){
    dialog.querySelector('[data-sphere-action="'+(id==='szescian'?'cube-start':'reset')+'"]').click();
    return;
  }
  dialog.close();
  const panel=app.shapes;
  app.editor.clearSelection();panel.select.value='offgritt';panel.select.dispatchEvent(new Event('change'));
  panel.grid.querySelector('[data-generator="ribbon"]').click();
  if(id==='wstega')return;
  document.querySelector('dialog[open] [data-ribbon-new-sphere]').click();
  const active=document.querySelector('dialog[data-sphere-dialog][open]');
  if(id==='szescian'||active.sphereState?.startShape==='cube'){
    active.querySelector('[data-sphere-action="'+(id==='szescian'?'cube-start':'reset')+'"]').click();
  }
}

import {angleFields,rotateXYZ} from './poza-bryly.mjs';
import {boundsCenter,cropPositions,cropSurface,worldPoint} from './operacje-budynku.mjs';
import {applyBuildingSurfaceTools,bindBuildingSurfaceTools} from './narzedzia-powierzchni-budynku.mjs?v=historia-1';

// Editable examples used in the two published module comparisons, in physical millimetres.
function moduleExample(id, fallback) {
  if (id === 'pawilon-z-dziedzincem') return {width:4800,length:6600,height:3300,opening:1500};
  if (id !== 'hala-kolebkowa') return fallback;
  return {width:5000,length:7000,height:3200,opening:2300,surfaceEdits:[{
    id:'swietlik-hali',type:'hole',radius:750,offset:[0,0,0],
    anchors:[{faceIndex:303,barycentric:[.5235387134989243,.20399778740199387,.2724634990990818],
      group:'kolebka-prawa',s:'546/301/5000/7000/3200/2300',normalized:[.6665887725259778,.6003331489501662,.9362074892881742]}]
  }]};
}

function editBuilding(app,id,source=null){
  const p=presets[id], drafts=(app.offgrittBuildingDrafts??=new Map()), draftKey=String(app.designId)+'/'+id;
  const savedState=source?.params.offgrittBuilding?.state ?? drafts.get(draftKey);
  const example = !savedState && generatorSurface && new URLSearchParams(location.search).get('przyklad') === id;
  const state=structuredClone(savedState ?? (example ? moduleExample(id,p) : p));
  state.rotation??=[0,0,0];state.planeCuts??=[];state.meshMoves??=[];state.surfaceEdits??=[];
  const modelMatrix=source?.matrix;
  let base,edited,world,visible,center,geometryValid=false;
  const dialog=element('dialog'),form=element('form');
  dialog.dataset.buildingEditor=id;dialog.setAttribute('aria-label',p.title);
  dialog.style.cssText='width:min(600px,94vw);max-height:92dvh;box-sizing:border-box;overflow:auto;padding:20px;border:1px solid #a8ada6;border-radius:10px;background:#f6f6f1;color:#24312f';
  const inputs={};
  const grid=element('div');grid.style.cssText='display:grid;grid-template-columns:1fr 8em;gap:8px 18px;align-items:center';
  for(const key of ['width','length','height','opening']){
    const input=element('input',{id:'offgritt-building-'+key,type:'number',value:state[key],step:'any',required:true});
    input.min=key==='opening'?400:key==='height'?1400:2400;
    input.max=key==='height'?12000:20000;
    input.style.cssText='width:100%;box-sizing:border-box;padding:5px';
    grid.append(element('label',{htmlFor:input.id},(label[key]||openingLabel[id])+' (mm)'),input);
    inputs[key]=input;
  }
  const error=element('p');error.setAttribute('role','alert');error.style.color='#8d381a';
  const apply=element('button',{className:'btn btn-primary',type:'submit'},source?'Zastosuj zmiany':'Wstaw budynek');
  const cancel=element('button',{className:'btn btn-outline',type:'button'},'Anuluj');
  const buttons=element('div',{},apply,cancel);buttons.style.cssText='display:flex;gap:8px';
  const preview=createBuildingPreview(id);
  const generate=Object.hasOwn(additionalPresets,id)?additionalGeometry:originalGeometry;
  const dimensions=()=>Object.fromEntries(Object.entries(inputs).map(([k,v])=>[k,v.valueAsNumber]));
  const rotationHost=element('div'),surfaceHost=element('div');
  const historyButtons=element('div');historyButtons.style.cssText='display:flex;gap:6px;flex-wrap:wrap';
  const undo=element('button',{type:'button'},'Cofnij'),redo=element('button',{type:'button'},'Ponów');
  undo.dataset.buildingAction='undo';redo.dataset.buildingAction='redo';
  undo.setAttribute('aria-keyshortcuts','Control+Z Meta+Z');redo.setAttribute('aria-keyshortcuts','Control+Shift+Z Meta+Shift+Z');
  historyButtons.append(undo,redo);
  const history=[];
  let step=-1,mergeControl=null,surfaceTools;
  function updateButtons(){undo.disabled=step<1;redo.disabled=step>=history.length-1;}
  function remember(control=null){
    // Store the editable parameters only. One drag may redraw hundreds of times.
    const data=JSON.stringify({
      dimensions:Object.fromEntries(Object.entries(inputs).map(([key,input])=>[key,input.value])),
      rotation:state.rotation,planeCuts:state.planeCuts,surfaceEdits:state.surfaceEdits,meshMoves:state.meshMoves
    });
    if(history[step]?.data===data)return;
    history.splice(step+1);
    if(!control||mergeControl!==control||step<1)step++;
    history[step]={data,selected:surfaceTools?.selected()};
    if(history.length>100){history.shift();step--;}
    mergeControl=control;updateButtons();
  }
  function restore(delta){
    const target=history[step+delta];
    if(!target||surfaceTools?.busy())return;
    const {dimensions:values,...properties}=JSON.parse(target.data);
    for(const [key,value] of Object.entries(values))inputs[key].value=value;
    Object.assign(state,properties);step+=delta;mergeControl=null;
    surfaceTools.reset(target.selected);
    update();updateButtons();
  }
  undo.onclick=()=>restore(-1);redo.onclick=()=>restore(1);
  dialog.addEventListener('focusout',event=>{if(mergeControl===event.target)mergeControl=null;});
  dialog.addEventListener('keydown',event=>{
    if(event.defaultPrevented||event.isComposing||event.altKey||!(event.ctrlKey||event.metaKey)||event.key.toLowerCase()!=='z')return;
    if(event.target.isContentEditable||event.target.closest('input,textarea,[role="textbox"]'))return;
    event.preventDefault();event.stopPropagation();restore(event.shiftKey?1:-1);
  });
  function change(control){update();remember(control);}
  dialog.parametricRotation=()=>state.rotation.slice();
  dialog.setParametricRotation=value=>{
    if(!Array.isArray(value)||value.length!==3||!value.every(Number.isFinite))throw Error('Podaj trzy kąty w stopniach.');
    state.rotation=value.slice();
    const field=document.activeElement;
    change(field?.matches('[data-rotation-axis]')?field:null);return state.rotation.slice();
  };
  const syncRotation=angleFields(rotationHost,dialog.parametricRotation,dialog.setParametricRotation);
  const nativeCuts=globalThis.offgrittPlaneTools;
  const planeTools=nativeCuts.toolbar({
    getState:()=>state,
    getWorldBase:()=>nativeCuts.geometry(world.faces.flatMap(f=>f.flatMap(i=>world.vertices[i].map(x=>x/sceneScale)))),
    clipGeometry:(geometry,cuts)=>nativeCuts.geometry(cropPositions(geometry.attributes.position.array,null,cuts).positions),
    onChange:()=>change()
  });
  const planeOptions=element('details',{},element('summary',{},'Zapisane cięcia'),planeTools);
  const addCut=planeTools.querySelector('[data-plane-tool="add"]');addCut.textContent='Tnij płaszczyzną';
  function toWorld(point){return worldPoint(rotateXYZ(point,center,state.rotation),modelMatrix);}
  const baryPoint=(vertices,ids,weights)=>[0,1,2].map(k=>weights.reduce((v,w,j)=>v+w*vertices[ids[j]][k],0));
  const compose=(b,rows)=>[0,1,2].map(k=>b.reduce((sum,w,j)=>sum+w*rows[j][k],0));
  function sampleHit(x,y){
    if(!geometryValid)return null;
    const hit=preview.hit(x,y);if(!hit)return null;
    const index=hit.faceIndex,face=visible.sourceFaces?.[index]??index;
    const bary=visible.weights?compose(hit.barycentric,visible.weights[index]):hit.barycentric;
    const source=edited.surfaceSource?.[face],faceIndex=source?.faceIndex??face;
    const barycentric=source?compose(bary,source.barycentric):bary;
    return {faceIndex,barycentric,point:baryPoint(edited.vertices,edited.faces[face],bary),basePoint:baryPoint(base.vertices,base.faces[faceIndex],barycentric)};
  }
  if (id === 'hala-kolebkowa' || id === 'pawilon-z-dziedzincem') {
    dialog.parametricModuleInput = () => {
      if (!geometryValid) throw Error(error.textContent || 'Sprawdź wymiary budynku.');
      // The construction is computed in the local frame. Both comparison meshes
      // must then undergo exactly the same rigid scene transform.
      const origin=toWorld([0,0,0]);
      const axes=[[1,0,0],[0,1,0],[0,0,1]].map(p=>toWorld(p).map((v,k)=>v-origin[k]));
      for (let i=0;i<3;i++) for (let j=i;j<3;j++) {
        const dot=axes[i].reduce((sum,n,k)=>sum+n*axes[j][k],0);
        if (Math.abs(dot-(i===j?1:0))>1e-6) throw Error('Skala sceny zmienia długości boków pól siatki. Ustaw skalę 1:1 i podaj wymiary w edytorze budynku.');
      }
      return {id,state:{...structuredClone(state),rotation:[0,0,0]}};
    };
    dialog.placeParametricModules = points => points.map(toWorld);
  }
  dialog.parametricSurfaceMM=()=>{
    if(!geometryValid)throw Error(error.textContent||'Brak powierzchni.');
    const {vertices,faces,uv}=visible;return uv?{vertices,faces,uv}:{vertices,faces};
  };
  function update(){
    geometryValid=false;
    try{
      base=generate(id,dimensions());Object.assign(state,base.state);
      edited=applyBuildingSurfaceTools(base,state);center=boundsCenter(base.vertices);
      world={...edited,vertices:edited.vertices.map(toWorld)};
      visible=cropSurface(world,state.planeCuts);
      preview.update(visible);planeTools.refresh();syncRotation();
      if(!visible.faces.length)throw Error('Cięcia usunęły całą powierzchnię. Zmień lub wyłącz cięcie.');
      if(!source)drafts.set(draftKey,structuredClone(state));
      geometryValid=true;error.textContent='';apply.disabled=false;addCut.disabled=false;
    }catch(e){error.textContent=e.message;apply.disabled=true;addCut.disabled=true;}
    dialog.dispatchEvent(new Event('parametric:geometry-changed'));
  }
  if(!source||generatorSurface)form.append(shapePicker(choices,id,next=>switchShape(app,dialog,next)));
  form.append(element('h2',{},p.title),
    element('p',{},'Wariant z panelami pokazuje starszą koncepcję z wypełnieniem 40 mm i tubami Ø80 mm. Wariant dopasowany do siatki zapisuje samą powierzchnię. Oba służą do porównania kształtów.'),
    preview.canvas,historyButtons,rotationHost,addCut,planeOptions,surfaceHost,grid,error,buttons);
  grid.addEventListener('input',event=>change(event.target));update();
  form.onsubmit=e=>{
    e.preventDefault();
    try{
      if(!geometryValid || !form.reportValidity())return;
      const fit=dialog.parametricFittedSurface?.();
      const full=fit ? {positions:fit.faces.flatMap(face=>face.flatMap(i=>fit.vertices[i]))} : buildingSurface(edited);
      const lib=window.dabbleLib.doc;
      const surface=cropPositions(full.positions,full.colors,state.planeCuts,{matrix:modelMatrix,scale:sceneScale,center,rotation:state.rotation});
      const params={offgrittBuilding:{version:2,id,state:{...dimensions(),rotation:state.rotation.slice(),planeCuts:structuredClone(state.planeCuts),surfaceEdits:structuredClone(state.surfaceEdits),meshMoves:structuredClone(state.meshMoves??[])}},mesh:{id:lib.uid('m'),positions:Float32Array.from(surface.positions,x=>x/sceneScale),...(surface.colors ? {colors:Float32Array.from(surface.colors)} : {})}};
      if(source){
        const current=app.editor.node(source.id);
        if(!current||current.locked)throw Error('Odblokuj model, aby zapisać wymiary');
        app.editor.select([source.id]);
        app.editor.patchSelection(n=>n.id===source.id?{params:{...n.params,...params}}:{});
      }else{
        const node=lib.makeShape('mesh',params,p.color,p.title);
        if(generatorSurface)app.editor.addNode(node);else app.editor.addAtViewCenter(node);
      }
      app.inspector.render();dialog.close();app.fit();
    }catch(e){error.textContent=e.message;}
  };
  cancel.onclick=()=>dialog.close();dialog.onclose=()=>dialog.remove();
  dialog.append(form);document.body.append(dialog);dialog.showModal();
  surfaceTools=bindBuildingSurfaceTools(dialog,surfaceHost,{getState:()=>state,change,previewChange:update,commit:remember,
    selectForHistory:id=>{if(history[step])history[step].selected=id;},
    sampleHit,project:p=>center?preview.project(toWorld(p)):null,getBaseSurface:()=>base,getEditedSurface:()=>edited,
    lockFrame:preview.lockFrame,highlightFaces:faces=>preview.highlightFaces(faces?i=>{
      const editedFace=visible.sourceFaces?.[i]??i;
      return faces.has(edited.surfaceSource?.[editedFace]?.faceIndex??editedFace);
    }:null)});
  remember();attachTubeWalls(app,dialog,preview.setWalls);
  return dialog;
}

function install(app){
  const panel=app.shapes,inspector=app.inspector;
  const render=inspector.render.bind(inspector);
  inspector.render=function(){
    render();
    const nodes=this.editor.selectedNodes(),source=nodes.length===1?nodes[0]:null,id=source?.params?.offgrittBuilding?.id;
    const folded=source?.params?.formaZwijana?.kind;
    if((source?.params?.offgrittRigid||source?.params?.r27)&&!this.host.querySelector('.r27-note')){
      this.host.querySelector('.insp-head')?.after(element('p',{className:'r27-note'},'R27 · Eksport starszej koncepcji zachowuje wymiary tego modelu.'));
    }
    if(Object.hasOwn(rolledNames,folded)&&!source.locked&&!this.host.querySelector('[data-rolled-edit]')){
      const btn=element('button',{type:'button',className:'btn btn-outline'},'Edytuj formę');
      btn.dataset.rolledEdit=folded;btn.onclick=()=>openRolled(app,folded,source);
      this.host.querySelector('.insp-head')?.after(btn);
      return;
    }
    if(!presets[id]||source.locked||this.host.querySelector('[data-building-edit]'))return;
    const btn=element('button',{type:'button',className:'btn btn-outline'},'Edytuj budynek');
    btn.dataset.buildingEdit=id;btn.onclick=()=>editBuilding(app,id,source);
    this.host.querySelector('.insp-head')?.after(btn);
  };
  // Attach a single selector to each native generator. Choosing a building closes
  // the previous draft dialog, so inserting a building immediately reveals its scene.
  const query=new URLSearchParams(location.search);
  let initial=(location.pathname==='/wstega'||(location.pathname==='/generator/edytor/'&&!query.has('revision')))?query.get('shape'):null;
  const attach=dialog=>{
    if(dialog.matches?.('dialog[data-rigid-stage],dialog[data-rigid-saved-report],dialog[data-panel-editor]') && !dialog.querySelector('.r27-note')){
      dialog.querySelector('h2')?.after(element('p',{className:'r27-note'},
        dialog.hasAttribute('data-panel-editor')
          ? 'Panel okładzinowy · Rozstaw, grubość ścianki i wypiętrzenie dotyczą tylko tego panelu.'
          : 'R27 to archiwalna koncepcja. Rozstaw 600 mm, elementy 40 mm i tuby Ø100 mm dotyczą tylko tego wariantu. Montaż pozostaje niesprawdzony.'));
    }
    if(dialog.matches?.('dialog[data-ribbon-mode]'))dialog.parametricSurfaceMM=()=>generatorSurfaceMM(dialog);
    if(dialog.open && dialog.matches?.('dialog[data-ribbon-mode]'))attachTubeWalls(app,dialog);
    if(!dialog.matches?.('dialog[data-ribbon-mode]')||(!generatorSurface&&dialog.dataset.ribbonMode!=='new'&&!dialog.ribbonState?.formaZwijana)||
      !dialog.open||dialog.querySelector('[data-parametric-shape]'))return;
    const sphere=dialog.hasAttribute('data-sphere-dialog');
    const current=sphere?(dialog.sphereState?.startShape==='cube'?'szescian':'kula'):(dialog.ribbonState?.formaZwijana?.kind||'wstega');
    const heading=dialog.querySelector('h2');
    if(!heading)return;
    const chooser=shapePicker(choices,current,id=>switchShape(app,dialog,id));
    heading.after(chooser);
    if(!sphere)bindRolledControls(dialog,chooser);
    if(sphere){
      for(const [action,shape] of [['cube-start','szescian'],['reset','kula']]){
        dialog.querySelector('[data-sphere-action="'+action+'"]')?.addEventListener('click',()=>{chooser.querySelector('select').value=shape;});
      }
    }
    if(initial){
      const next=initial;initial=null;
      if(next!==current&&[...chooser.querySelector('select').options].some(option=>option.value===next))switchShape(app,dialog,next);
    }
  };
  const detect=new MutationObserver(mutations=>{
    for(const mutation of mutations)for(const node of mutation.addedNodes)if(node.nodeType===1)attach(node);
  });
  detect.observe(document.body,{childList:true,subtree:true});
  document.querySelectorAll('dialog[data-ribbon-mode]').forEach(attach);
  app.edytujFormeZwijana=(node)=>openRolled(app,node.params.formaZwijana.kind,node);
  panel.render();inspector.render();
  panel.offgrittBuildingsInstalled=true;
}
function ready(){
  const app=window.dabble;
  if(app?.shapes&&app?.inspector){install(app);return;}
  window.setTimeout(ready,50);
}
ready();
