import {formyZwijane, parametryZwijane, probkujZwijana} from '../formy-zwijane.mjs';

const samples=new WeakMap(), caches=new WeakMap(), dragOrigins=new WeakMap();
function sampler(descriptor) {
  let value=samples.get(descriptor);
  if (!value) {value=probkujZwijana(descriptor.kind,descriptor.values);samples.set(descriptor,value);}
  return value;
}
function setBase(state,kind,raw) {
  if (!kind) {delete state.formaZwijana;return;}
  const values=parametryZwijane(kind,raw??(state.formaZwijana?.kind===kind?state.formaZwijana.values:null));
  state.formaZwijana={kind,values};
  state.length=values.length*10;
}
function begin(state) {if (state.formaZwijana) caches.set(state,new Map());}
function sample(descriptor,u,v) {return sampler(descriptor).at(u,v);}
function layer(state,u,v,p,top,ribbonSurface) {
  if (!state.formaZwijana) {if (top) p[2]+=state.thickness;return p;}
  const base=sampler(state.formaZwijana);
  let n;
  if (state.railOffsets || state.points?.length || state.lines?.some(l=>l.path?.length>=2)) {
    if (!caches.has(state)) begin(state);
    const cache=caches.get(state),key=u+','+v;
    n=cache.get(key);
    if (!n) {
      const e=0.0001;
      const a=ribbonSurface(state,Math.max(0,u-e),v),b=ribbonSurface(state,Math.min(1,u+e),v);
      const c=ribbonSurface(state,u,Math.max(-1,v-e)),d=ribbonSurface(state,u,Math.min(1,v+e));
      const dx=b[0]-a[0],dy=b[1]-a[1],dz=b[2]-a[2];
      const ex=d[0]-c[0],ey=d[1]-c[1],ez=d[2]-c[2];
      n=[dy*ez-dz*ey,dz*ex-dx*ez,dx*ey-dy*ex];
      const length=Math.hypot(...n);n=length?n.map(x=>x/length):base.normal(u,v);cache.set(key,n);
    }
  } else n=base.normal(u,v);
  const distance=(top?0.5:-0.5)*state.thickness;
  for (let k=0;k<3;++k) p[k]+=distance*n[k];
  return p;
}
function drag(state,gesture,index,v,delta) {
  const descriptor=state.formaZwijana;
  if (!descriptor) return false;
  const key=(v<0?'lewy':v>0?'prawy':'nerw')+'-'+index;
  let origin=dragOrigins.get(gesture);
  if (!origin) {origin=descriptor.values.controlPoints?.[key]?.slice()??[0,0,0];dragOrigins.set(gesture,origin);}
  const shift=Array.isArray(delta)?delta:[delta.x,delta.y,delta.z];
  const offset=origin.map((n,k)=>n+shift[k]/10);
  state.formaZwijana={kind:descriptor.kind,values:{...descriptor.values,
    controlPoints:{...descriptor.values.controlPoints,[key]:offset}}};
  return true;
}
export const nazwyFormZwijanych=Object.fromEntries(Object.entries(formyZwijane).map(([kind,spec])=>[kind,{title:spec.name}]));
globalThis.offgrittRolledForms={setBase,begin,sample,layer,drag,names:nazwyFormZwijanych,
  label:kind=>nazwyFormZwijanych[kind]?.title};

export function bindRolledControls(dialog,selector) {
  if (dialog.querySelector('[data-rolled-controls]')) return;
  const controls=document.createElement('div');
  controls.dataset.rolledControls='';
  controls.style.cssText='display:grid;grid-template-columns:repeat(auto-fit,minmax(135px,1fr));gap:6px 15px;padding:8px 0';
  const body=dialog.querySelector('[data-ribbon-body]');
  if (body) body.prepend(controls); else selector.after(controls);
  const note=document.createElement('span');
  note.setAttribute('role','status');note.setAttribute('aria-live','polite');
  note.style.cssText='display:block;font-size:.85em';
  controls.after(note);
  let canvas,active=7;
  function keyName(){
    const section=Math.floor(active/3),side=active%3;
    return {key:['lewy','nerw','prawy'][side]+'-'+section,
      title:['Lewy brzeg','Środek','Prawy brzeg'][side]+', przekrój '+(section+1)+' z 5'};
  }
  function indicate(){
    const handles=dialog.ribbonPreview?.handles;
    if(!handles)return;
    for(let i=0;i<Math.min(15,handles.length);i++)handles[i].scale.setScalar(i===active&&document.activeElement===canvas?1.6:1);
    const preview=dialog.ribbonPreview;
    if(handles[0]?.parent)preview.renderer.render(handles[0].parent,preview.camera);
  }
  function attachCanvas(){
    const next=dialog.ribbonPreview?.canvas;if(!next||canvas===next)return;
    canvas=next;canvas.tabIndex=0;
    const help='Klawisze [ i ] wybierają punkt. Strzałki lewo/prawo zmieniają Y, góra/dół zmieniają Z. Page Up i Page Down zmieniają X. Shift zwiększa krok z 10 do 50 cm. Home zeruje jeden punkt.';
    canvas.setAttribute('aria-label','Podgląd i edycja punktów formy. '+help);
    canvas.addEventListener('focus',()=>{if(dialog.ribbonState?.formaZwijana){note.textContent=keyName().title+'. '+help;indicate();}});
    canvas.addEventListener('blur',()=>{note.textContent='';indicate();});
    canvas.addEventListener('keydown',event=>{
      const current=dialog.ribbonState?.formaZwijana;if(!current)return;
      const delta={ArrowLeft:[1,-1],ArrowRight:[1,1],ArrowUp:[2,1],ArrowDown:[2,-1],PageUp:[0,1],PageDown:[0,-1]};
      if(!Object.hasOwn(delta,event.key)&&!['[',']','Home'].includes(event.key))return;
      event.preventDefault();event.stopPropagation();
      if(event.key==='['||event.key===']'){active=(active+(event.key===']'?1:14))%15;note.textContent=keyName().title;indicate();return;}
      const {key,title}=keyName(), offsets={...current.values.controlPoints};
      const value=offsets[key]?.slice()||[0,0,0];
      if(event.key==='Home')delete offsets[key];
      else {const [axis,direction]=delta[event.key];value[axis]+=(event.shiftKey?.5:.1)*direction;offsets[key]=value;}
      dialog.setRolledBase(current.kind,{...current.values,controlPoints:offsets});
      note.textContent=title+(event.key==='Home'?' · przywrócono punkt.':' · przesunięcie X, Y, Z w metrach: '+value.map(x=>x.toLocaleString('pl-PL',{maximumFractionDigits:2})).join(' / '));
      indicate();
    });
  }
  const fields=new Map();
  let current, currentSource;
  function sync(){
    const value=dialog.ribbonState?.formaZwijana;
    const picker=selector.querySelector('select');
    if (picker) picker.value=value?.kind||'wstega';
    controls.style.display=value?'grid':'none';
    if (!value) {current=null;controls.replaceChildren();fields.clear();note.textContent='';if(canvas)canvas.tabIndex=-1;return;}
    attachCanvas();if(canvas)canvas.tabIndex=0;
    if (current!==value.kind || currentSource!==value.values.sourceId) {
      currentSource=value.values.sourceId;
      current=value.kind;fields.clear();controls.replaceChildren();
      for (const p of formyZwijane[current].parameters) {
        const label=document.createElement('label'), output=document.createElement('output'), input=document.createElement('input');
        input.type='range';input.name=p.key;input.dataset.rolledParam=p.key;
        input.min=p.min;input.max=p.max;input.step=p.step;
        input.style.cssText='width:100%;display:block;accent-color:#287465';
        label.append(p.label+' ',output,input);controls.append(label);fields.set(p.key,{output,input,unit:p.unit});
        input.oninput=()=>{
          const live=dialog.ribbonState.formaZwijana;
          if(live?.kind===current) dialog.setRolledBase(current,{...live.values,[p.key]:input.valueAsNumber});
        };
      }
    }
    for (const [key,f] of fields) {
      f.input.value=value.values[key];f.output.value=Number(value.values[key]).toLocaleString('pl-PL')+' '+f.unit;
    }
  }
  dialog.addEventListener('parametric:geometry-changed',sync);sync();
}
