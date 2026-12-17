import {comparisonFrame,meshView} from "./podglad-siatki.mjs";

import {showModulePlan} from './budynki/moduly-widok.mjs?v=powloki-3';

const method="fixed-equilateral-v1";
const legacyModules="building-modules-v1";
const oldFit="building-fit-v2";
const fittedModules="building-skin-v3";
const isFitted=plan=>[fittedModules,oldFit].includes(plan?.method);
const isModulePlan=plan=>[legacyModules,oldFit,fittedModules].includes(plan?.method);
const num=new Intl.NumberFormat("pl-PL",{maximumFractionDigits:3});
const mm=v=>num.format(v)+" mm";
const mmError=v=>v>0 && v<.001?"poniżej 0,001 mm":mm(v);
const element=(tag,text)=>{const e=document.createElement(tag);if(text)e.textContent=text;return e;};
const button=(label,fn)=>{const b=element("button",label);b.type="button";b.onclick=fn;return b;};
const runningJobs=new Set();
function reportMeshBusy(){
  window.parent.postMessage({type:"parametric:mesh-busy",busy:runningJobs.size>0},location.origin);
}
function saveProject(){
  window.parent.postMessage({type:"parametric:save-from-mesh"},location.origin);
}
const css=document.createElement("style");
css.textContent=`
.ptri-controls{display:flex;align-items:end;gap:8px 12px;flex-wrap:wrap;margin:8px 0;color:#213f43;font:15px/1.4 system-ui}
.ptri-controls label{display:grid;gap:2px;font-weight:600}
.ptri-controls input{box-sizing:border-box;width:10em;max-width:100%;min-height:36px;padding:5px 8px;border:1px solid #66817b;border-radius:4px;background:white;color:#173f3b;font:inherit}
.ptri-controls button,.ptri-view button{min-height:40px;padding:6px 12px;color:#173e3c;background:#fff;border:1px solid #66817b;border-radius:5px;font:600 14px system-ui;cursor:pointer}
.ptri-controls button[data-mesh-generate]{background:#155b53;border-color:#155b53;color:#fff}
.ptri-presets{display:flex;gap:4px}.ptri-presets button[aria-pressed=true]{background:#d5e9e3;border-color:#155b53}
.ptri-controls p{margin:0;flex-basis:100%}.ptri-controls p:empty{display:none}
dialog[data-mesh-view="result"]> :not(.ptri-view,style){display:none!important}
.ptri-view{display:flex;flex:1 1 auto;min-height:0;width:100%;flex-direction:column;gap:10px;box-sizing:border-box;padding:clamp(10px,2vw,20px);overflow:auto;color:#173f3b;background:#f5f8f6;font:15px/1.45 system-ui}
.ptri-view[hidden]{display:none}.ptri-view h2,.ptri-view p{margin:0}.ptri-view h2{font:600 clamp(20px,3vw,26px) system-ui}
.ptri-heading,.ptri-actions{display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap}
.ptri-toggle{display:inline-flex;gap:4px;flex-wrap:wrap}.ptri-toggle button[aria-pressed=true]{background:#155b53;color:white}
.ptri-actions label{display:inline-flex;align-items:center;gap:6px;cursor:pointer}.ptri-actions input[type=checkbox]{width:1.1em;height:1.1em;accent-color:#155b53}
.ptri-actions{justify-content:start}.ptri-view canvas{flex:none;width:100%;height:clamp(180px,45dvh,500px);background:#ebf3ef;touch-action:none;cursor:grab;border-radius:5px}
.ptri-view canvas:active{cursor:grabbing}.ptri-view canvas:focus-visible,.ptri-controls :focus-visible,.ptri-view button:focus-visible{outline:3px solid #227a98!important;outline-offset:2px}
.ptri-view dl{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:3px 1em;max-width:49em;margin:0}.ptri-view dt,.ptri-view dd{margin:0}.ptri-view dd{text-align:right;font-variant-numeric:tabular-nums}
.ptri-warnings{padding:8px 12px;border-left:3px solid #a56519;background:#fff4d9}.ptri-view details summary{cursor:pointer;font-weight:600}
.ptri-stage{display:grid;grid-template-columns:minmax(0,1fr);gap:8px}.ptri-stage[data-pair]{grid-template-columns:repeat(2,minmax(0,1fr))}
.ptri-stage figure{position:relative;min-width:0;margin:0}.ptri-stage figcaption{position:absolute;top:8px;left:8px;padding:3px 8px;background:#fffffff0;border-radius:4px;font-weight:600;font-size:13px;pointer-events:none}
.ptri-summary{display:flex;align-items:baseline;flex-wrap:wrap;gap:4px 16px}
.ptri-distance{font-weight:700}.ptri-stage canvas{display:block}
@media(max-width:525px){.ptri-controls{gap:6px;font-size:14px}.ptri-view{font-size:14px}.ptri-view canvas{height:35dvh;min-height:170px}.ptri-view dl{font-size:13px}}
@media(max-width:525px){.ptri-stage[data-pair]{grid-template-columns:1fr}.ptri-stage[data-pair] canvas{height:24dvh;min-height:130px}}
`;
document.head.append(css);

function surfaceCopy(dialog){
  if(typeof dialog.parametricSurfaceMM!=="function")throw Error("Powierzchnia jest jeszcze przygotowywana. Spróbuj za chwilę.");
  const raw=dialog.parametricSurfaceMM();
  if(!raw?.vertices?.length||!raw?.faces?.length)throw Error("Najpierw utwórz powierzchnię bryły.");
  return {vertices:raw.vertices.map(p=>Array.from(p)),faces:raw.faces.map(f=>Array.from(f)),uv:raw.uv?.map(p=>Array.from(p))};
}
function equalRows(a,b){
  return a?.length===b?.length && a.every((row,i)=>row.length===b[i].length && row.every((n,j)=>n===b[i][j]));
}
function unchanged(dialog,baseline){
  if(!baseline||!dialog.open)return false;
  try{const raw=dialog.parametricSurfaceMM();return equalRows(baseline.vertices,raw.vertices)&&equalRows(baseline.faces,raw.faces);}
  catch{return false;}
}
function hasMesh(result){
  return result?.fitStatus!=="unsupported" && Boolean(result?.vertices?.length && result?.faces?.length);
}

function sourceEdgeRange(surface){
  let shortest=Infinity,longest=0;
  for(const face of surface.faces){
    for(let i=0;i<3;i++){
      const a=surface.vertices[face[i]],b=surface.vertices[face[(i+1)%3]];
      const length=Math.hypot(a[0]-b[0],a[1]-b[1],a[2]-b[2]);
      shortest=Math.min(shortest,length);longest=Math.max(longest,length);
    }
  }
  return num.format(shortest)+"–"+mm(longest);
}

export function installTriangleUI(dialog) {
  if(dialog.parametricMeshSettings || !dialog.open)return;
  const controls=element("div");controls.className="ptri-controls";
  const label=element("label","Bok pola siatki (mm)");
  const side=element("input");side.type="number";side.step="any";side.inputMode="decimal";
  side.dataset.triangleSide="";label.append(side);
  const generate=button("Generuj trójkąty",()=>start());generate.dataset.meshGenerate="";
  const presets=element("div");presets.className="ptri-presets";presets.setAttribute("role","group");presets.setAttribute("aria-label","Szybki wybór długości boku");
  for(const length of [300,600]){
    const preset=button((length/10)+" cm",()=>{
      if(side.valueAsNumber!==length){side.value=String(length);side.dispatchEvent(new Event("input",{bubbles:true}));}
      generate.focus();
    });
    preset.dataset.sideMm=String(length);presets.append(preset);
  }
  function syncPresets(){for(const p of presets.children)p.setAttribute("aria-pressed",String(Number(p.dataset.sideMm)===side.valueAsNumber));}
  const supportsModules=typeof dialog.parametricModuleInput === 'function';
  const moduleSelected=()=>supportsModules && side.valueAsNumber === 300;
  if (supportsModules) side.value='300';
  function nameAction() { generate.textContent=moduleSelected()?'Dopasuj kształt do siatki 30 cm':'Generuj trójkąty'; }
  syncPresets();nameAction();
  const sourceOnly=button("Sprawdź samą powierzchnię",()=>start(false,true));sourceOnly.hidden=true;
  const show=button("Pokaż siatkę",showResult);show.hidden=true;
  const cancel=button("Anuluj obliczenia",()=>invalidate("Przerwano obliczenia."));cancel.hidden=true;
  const status=element("p");status.setAttribute("role","status");status.setAttribute("aria-live","polite");
  controls.append(label,presets,generate,show,cancel,status,sourceOnly);
  const host=dialog.querySelector("[data-ribbon-body],[data-sphere-body]")||dialog.querySelector("form");
  if(!host)return;
  const heading=host.querySelector("h2");
  if(heading)heading.after(controls);else host.prepend(controls);
  const view=element("section");view.className="ptri-view";view.hidden=true;
  view.setAttribute("aria-label","Wynik generowania trójkątów");
  dialog.append(view);
  let worker=null, result=null, baseline=null, previews=[], tick=0, revealWhenReady=false;

  let unmountPlan, localFit=null, fitApplied=false;
  function clearPreviews(){
    if(unmountPlan){unmountPlan();unmountPlan=null;}
    for(const p of previews)p.destroy();previews=[];
  }
  function back(focus=true){
    clearPreviews();view.replaceChildren();view.hidden=true;delete dialog.dataset.meshView;
    if(focus)side.focus({preventScroll:false});
  }
  function stop(){
    if(worker){
      worker.terminate();runningJobs.delete(worker);worker=null;
      if(!runningJobs.size)reportMeshBusy();
    }
    cancel.hidden=true;generate.disabled=false;generate.removeAttribute("aria-busy");
  }
  function invalidate(message){
    stop();result=null;baseline=null;localFit=null;fitApplied=false;revealWhenReady=false;show.hidden=true;sourceOnly.hidden=true;back(false);status.textContent=message;
  }
  function valid(){
    if(result && baseline && result.sideMM===side.valueAsNumber && unchanged(dialog,baseline))return true;
    if(result)invalidate("Bryła lub bok uległy zmianie. Wygeneruj siatkę ponownie.");
    return false;
  }
  dialog.parametricMeshSettings=()=>{
    if(!valid() || !hasMesh(result))return null;
    const settings={method:isModulePlan(result)?result.method:method,sideMM:result.sideMM};
    if(isFitted(result))settings.applied=fitApplied;
    return settings;
  };
  dialog.parametricFittedSurface=()=>fitApplied && valid() ? localFit : null;
  dialog.parametricMeshPending=()=>Boolean(worker);
  dialog.parametricMeshResult=()=>valid()&&hasMesh(result)?result:null;
  dialog.enterParametricTriangles=()=>{
    if(valid()){
      if(view.hidden)showResult();
      else view.querySelector("h2")?.focus({preventScroll:true});
      return;
    }
    revealWhenReady=true;
    controls.scrollIntoView({block:"nearest",inline:"nearest"});
    side.focus({preventScroll:true});
    if(!worker)status.textContent=moduleSelected()?"Wybierz „Dopasuj kształt do siatki 30 cm”, aby porównać bryłę z układem pełnych pól i fragmentów przy brzegach.":"Wybierz 30 cm, 60 cm lub wpisz własną długość boku pola. Wymiar dotyczy tylko siatki.";
  };
  if(supportsModules) dialog.openModuleExample=()=>{side.value='300';syncPresets();nameAction();start();};
  dialog.restoreParametricMesh=settings=>{
    if(!dialog.open||![method,legacyModules,oldFit,fittedModules].includes(settings?.method)||!(Number.isFinite(settings.sideMM)&&settings.sideMM>0))return;
    side.value=String(settings.sideMM);syncPresets();nameAction();
    if(isModulePlan(settings))revealWhenReady=true;
    start(true,settings.method===method,settings);
  };

  function start(restoring=false, fixedSurfaceOnly=false, savedSettings=null){
    localFit=null;fitApplied=false;
    stop();result=null;baseline=null;show.hidden=true;sourceOnly.hidden=true;back(false);
    const sideMM=side.valueAsNumber;
    if(!Number.isFinite(sideMM)||sideMM<=0){
      side.setAttribute("aria-invalid","true");status.textContent="Wpisz dodatnią długość boku w milimetrach.";
      side.focus();return;
    }
    side.removeAttribute("aria-invalid");
    try{
      baseline=surfaceCopy(dialog);
      const building=moduleSelected() && !fixedSurfaceOnly ? dialog.parametricModuleInput() : null;
      if(building){building.fit=savedSettings?.method!==legacyModules;building.method=savedSettings?.method;}
      const job=new Worker(new URL("./oblicz-siatke.worker.mjs?v=powloki-3",import.meta.url),{type:"module"});
      worker=job;runningJobs.add(job);
      if(runningJobs.size===1)reportMeshBusy();
      const failed=message=>{
        if(worker!==job)return;
        invalidate(message||"Nie udało się wygenerować siatki.");
      };
      job.onerror=()=>failed("Nie udało się uruchomić obliczeń siatki.");
      job.onmessageerror=()=>failed("Nie udało się odczytać wyniku obliczeń siatki.");
      job.onmessage=({data})=>{
        if(worker!==job)return;
        if(!dialog.isConnected || !dialog.open){stop();return;}
        if(data.error){failed(data.error);sourceOnly.hidden=!building;return;}
        if(sideMM!==side.valueAsNumber||!unchanged(dialog,baseline)){failed("Bryła lub bok uległy zmianie. Wygeneruj siatkę ponownie.");return;}
        result=data.result;stop();show.hidden=false;
        if(isModulePlan(result)){
          if(isFitted(result)){
            localFit={vertices:result.vertices,faces:result.faces.concat(result.extraTriangles || [])};
            fitApplied=savedSettings ? savedSettings.applied===true : true;
          }
          result.vertices=dialog.placeParametricModules(result.vertices);
          show.textContent="Otwórz podgląd siatki";
          status.textContent=num.format(result.faces.length)+" pełnych trójkątów 30 cm"+(result.extraPieceCount ? " i "+num.format(result.extraPieceCount)+" fragmentów przy brzegach" : "")+".";
          if(!restoring || revealWhenReady){revealWhenReady=false;showResult();}
          return;
        }
        show.textContent=hasMesh(result)?"Pokaż siatkę":"Pokaż podział modelu";
        status.textContent=hasMesh(result)?"Siatka ma "+num.format(result.faces.length)+" trójkątów.":"Brak rozwinięcia dla boku "+mm(result.sideMM)+". Możesz obejrzeć podział modelu lub zapisać bryłę.";
        if(!restoring || revealWhenReady){revealWhenReady=false;showResult();}
      };
      generate.disabled=true;cancel.hidden=false;generate.setAttribute("aria-busy","true");
      status.textContent=restoring?"Odtwarzanie siatki zapisanej wersji…":building?"Układanie trójkątów na połaciach i ścianach…":"Wyznaczanie równobocznych pól…";
      job.postMessage(building?{building,sideMM}:{surface:baseline,sideMM});
    }catch(error){invalidate(error.message);}
  }
  function showResult(){
    if(!valid())return;
    back(false);view.hidden=false;dialog.dataset.meshView="result";
    if(isModulePlan(result)){
      const useOriginal=()=>{
        fitApplied=false;back();
      };
      unmountPlan=showModulePlan(view,result,baseline,useOriginal);
      const heading=view.querySelector(".mod-heading");
      if(isFitted(result)){
        const apply=button("Zastosuj dopasowany kształt",()=>{
          fitApplied=true;
          host.querySelector('button[type="submit"]').click();
        });
        heading.append(apply);
      }else heading.append(button("Dopasuj kształt do siatki 30 cm",()=>start()));
      view.append(button("Zapisz projekt z siatką",()=>{
        fitApplied=isFitted(result);
        saveProject();
      }));
      return;
    }
    const header=element("div");header.className="ptri-heading";
    const available=hasMesh(result);
    const approximate=result.fitStatus==="approximation";
    const title=element("h2",!available?"Podgląd trójkątów modelu":approximate?"Siatka przybliża kształt bryły":"Siatka trójkątów");title.tabIndex=-1;
    const ret=button(available?"Wróć do kształtu":"Edytuj bryłę",()=>{
      back();
      if(!available)host.querySelector('select[aria-label="Kształt początkowy"]')?.focus();
    });header.append(title,ret);
    const stage=element("div"),turn=element("div");stage.className="ptri-stage";turn.className="ptri-actions";
    turn.append(button("Obróć w lewo",()=>previews[0]?.rotate(-.24,0)),button("Obróć w prawo",()=>previews[0]?.rotate(.24,0)));
    if(!available){
      const outcome=element("p","Generator nie znalazł jednego rozwinięcia na płasko z trójkątów o boku "+mm(result.sideMM)+". Zapis zachowa kształt bryły.");
      const measurements=element("p","Liczba trójkątów modelu: "+num.format(baseline.faces.length)+". Długości ich boków: "+sourceEdgeRange(baseline)+".");
      const figure=element("figure"),canvas=element("canvas");
      canvas.setAttribute("role","img");canvas.setAttribute("aria-label","Podział powierzchni modelu na trójkąty. Przeciągnij lub użyj strzałek, aby obrócić widok.");canvas.tabIndex=0;
      figure.append(canvas,element("figcaption","Podział powierzchni modelu"));stage.append(figure);
      const edgeLabel=element("label"),edge=element("input");edge.type="checkbox";edge.checked=true;
      edgeLabel.append(edge,document.createTextNode("Pokaż krawędzie modelu"));
      edge.addEventListener("change",()=>previews[0]?.setEdges(edge.checked));turn.prepend(edgeLabel);
      const change=button("Zmień długość boku",()=>{back();side.select();});
      const actions=element("div");actions.className="ptri-actions";actions.append(button("Zapisz bryłę",saveProject),change);
      view.append(header,outcome,measurements,actions,stage,turn);
      if(result.fitReason||result.reason){
        const explanation=element("details");explanation.append(element("summary","Wynik próby rozwinięcia"),element("p",result.fitReason||result.reason));view.append(explanation);
      }
      try{previews.push(meshView(canvas,baseline,{edges:true}));}
      catch(error){figure.append(element("p",error.message));}
      title.focus({preventScroll:true});
      return;
    }
    const summary=element("div");summary.className="ptri-summary";
    summary.append(element("span",num.format(result.faces.length)+" trójkątów · bok "+mm(result.sideMM)));
    const discrepancy=element("strong","Największe odchylenie od bryły w próbkach: "+mmError(result.maxSampleDeviationMM));
    discrepancy.className="ptri-distance";summary.append(discrepancy);
    const hasSheet=Array.isArray(result.flatVertices)&&result.flatVertices.length===result.vertices.length;
    const tools=element("div");tools.className="ptri-actions";
    const toggle=element("div");toggle.className="ptri-toggle";
    toggle.setAttribute("role","group");toggle.setAttribute("aria-label","Widok geometrii");
    const modes=[["compare","Porównanie"],["source","Bryła wyjściowa"],["mesh","Siatka"]];
    if(hasSheet)modes.push(["flat","Płaski plaster"]);
    for(const [id,label] of modes){
      const b=button(label,()=>drawMode(id));b.dataset.mode=id;toggle.append(b);
    }
    tools.append(toggle);
    const edgeLabel=element("label"),edge=element("input");edge.type="checkbox";
    edgeLabel.append(edge,document.createTextNode("Krawędzie trójkątów"));tools.append(edgeLabel);
    const spanTerm=element("dt"),spanValue=element("dd");
    const frame=comparisonFrame(baseline,result);
    let mode,angles={},meshPreview;
    const seams={mesh:true,flat:true};
    edge.addEventListener("change",()=>{
      seams[mode==="flat"?"flat":"mesh"]=edge.checked;meshPreview?.setEdges(edge.checked);
    });
    function drawMode(next){
      if(next===mode)return;
      if(mode!=="flat" && previews.length)angles=previews[0].viewAngles();
      clearPreviews();meshPreview=null;stage.replaceChildren();
      mode=next;
      const flat=mode==="flat",pair=mode==="compare";
      stage.toggleAttribute("data-pair",pair);
      for(const b of toggle.children)b.setAttribute("aria-pressed",String(b.dataset.mode===mode));
      edge.checked=seams[flat?"flat":"mesh"];
      edgeLabel.hidden=mode==="source";edgeLabel.style.display=edgeLabel.hidden?"none":"";
      turn.hidden=flat;turn.style.display=flat?"none":"";
      const layers=pair?["source","mesh"]:[mode];
      for(const layer of layers){
        const source=layer==="source";
        const object=source?baseline:flat?{vertices:result.flatVertices,faces:result.faces}:result;
        const label=source?"Bryła wyjściowa":flat?"Płaski plaster":approximate?"Przybliżenie z trójkątów":"Siatka równoboczna";
        const pane=element("figure"),canvas=element("canvas");canvas.setAttribute("role","img");
        canvas.setAttribute("aria-label",flat?label:label+". Przeciągnij lub użyj strzałek, aby obrócić widok.");
        if(flat){canvas.style.cursor="default";canvas.style.touchAction="pan-y";}else canvas.tabIndex=0;
        pane.append(canvas);
        if(pair)pane.append(element("figcaption",label));
        stage.append(pane);
        try{
          const current=meshView(canvas,object,{...angles,flat,source,frame:flat?null:frame,edges:!source&&edge.checked,
            onRotate:(yaw,pitch)=>{for(const sibling of previews)if(sibling!==current)sibling.setAngles(yaw,pitch);}});
          previews.push(current);
          if(!source)meshPreview=current;
          spanTerm.textContent=flat?"Rozpiętość płaskiej siatki X × Y":source?"Rozpiętość bryły wyjściowej X × Y × Z":"Rozpiętość siatki X × Y × Z";
          spanValue.textContent=(flat?current.extent.slice(0,2):current.extent).map(n=>num.format(n)).join(" × ")+" mm";
        }catch(error){pane.append(element("p",error.message));}
      }
    }
    view.append(header,summary,element("p","Siatka opisuje powierzchnię bez grubości i złączy. Liczba trójkątów nie określa liczby bloczków potrzebnych do budowy."));
    if(Number.isFinite(result.shapeToMeshMM)&&Number.isFinite(result.meshToShapeMM)){
      view.append(element("p","Od bryły do siatki: "+mmError(result.shapeToMeshMM)+" · Od siatki do bryły: "+mmError(result.meshToShapeMM)));
    }
    const fitMeasures=[];
    if(Number.isFinite(result.maxOutlineErrorMM))fitMeasures.push("Odchylenie obrysu: "+mmError(result.maxOutlineErrorMM));
    if(Number.isFinite(result.maxNormalOffsetMM))fitMeasures.push("Odstęp prostopadle do powierzchni: "+mmError(result.maxNormalOffsetMM));
    if(fitMeasures.length)view.append(element("p",fitMeasures.join(" · ")));
    if(!hasSheet)view.append(element("p","Ta siatka nie ma potwierdzonego rozwinięcia w jeden płaski plaster."));
    view.append(tools,stage,turn);
    drawMode("compare");
    const stats=element("dl");
    const line=(key,value)=>stats.append(element("dt",key),element("dd",value));
    stats.append(spanTerm,spanValue);
    line("Największy błąd długości boku",mmError(result.maxEdgeErrorMM));
    view.append(stats);
    const details=element("details");details.append(element("summary","Krawędzie i sposób pomiaru"),
      element("p",num.format(result.edgeCount)+" krawędzi ogółem, "+num.format(result.sharedEdges)+" wspólnych dla dwóch pól, "+num.format(result.boundaryEdges)+" na brzegu. Krawędzie brzegowe obejmują także obrzeża otworów."),
      element("p","Odchylenie mierzymy w obu kierunkach między próbkami powierzchni bryły i siatki. Wynik opisuje przybliżenie kształtu."));
    view.append(details);
    const notes=[];
    if(result.componentCount>1)notes.push("Siatka składa się z "+num.format(result.componentCount)+" oddzielnych części.");
    if(result.nonManifoldEdges)notes.push("Krawędzie z ponad dwoma polami: "+num.format(result.nonManifoldEdges)+".");
    if(result.unresolvedCrossings)notes.push("Miejsca, w których obliczenie nie rozdzieliło warstw: "+num.format(result.unresolvedCrossings)+".");
    if(notes.length){const alert=element("p",notes.join(" "));alert.className="ptri-warnings";view.append(alert);}
    const next=element("div");next.className="ptri-actions";
    next.append(button("Zapisz projekt",saveProject));
    view.append(next);
    title.focus({preventScroll:true});
  }
  const events=new AbortController();
  function compareAfterEdit(event){
    if(!baseline||controls.contains(event.target)||view.contains(event.target))return;
    if(tick)return;
    tick=requestAnimationFrame(()=>{
      tick=0;
      if(baseline&&!unchanged(dialog,baseline))invalidate("Zmieniono kształt. Wygeneruj siatkę ponownie.");
    });
  }
  for(const event of ["input","change","click","pointerup","keyup","parametric:geometry-changed"])
    dialog.addEventListener(event,compareAfterEdit,{capture:true,signal:events.signal});
  side.addEventListener("input",()=>{
    syncPresets();nameAction();sourceOnly.hidden=true;
    side.removeAttribute("aria-invalid");
    if(baseline)invalidate("Zmieniono długość boku. Wygeneruj siatkę ponownie.");
    else status.textContent="";
  });
  side.addEventListener("keydown",event=>{
    if(event.key==="Enter"){event.preventDefault();event.stopPropagation();start();}
  });
  dialog.addEventListener("close",()=>{
    stop();cancelAnimationFrame(tick);events.abort();clearPreviews();baseline=null;result=null;
  },{once:true});
  if(dialog.parametricMeshToRestore)dialog.restoreParametricMesh(dialog.parametricMeshToRestore);
}
