import {DEFAULTS, LIMITS, normalizeAssembly, nestedRing, besideRing, photoAssembly, wallAssembly, setTubeRows, checkedAssembly} from './slomki-geometria.mjs';
import {createStrawView} from './slomki-widok.mjs';

const draftKey = 'parametric.straws.v2.draft';
const oldDraftKey = 'parametric.straws.v1.draft';
const backupKey = 'parametric.straws.v2.before-example';
const fields = {
  originX: ['Kolumna · X', 'cm'], originY: ['Kolumna · Y', 'cm'],
  twist: ['Skręt słomek', '°'], z: ['Wysokość pierścienia Z', 'cm'], x: ['Górny pierścień · X', 'cm'], y: ['Górny pierścień · Y', 'cm'],
  yaw: ['Obrót wokół Z', '°'], tiltX: ['Pochylenie wokół X', '°'], tiltY: ['Pochylenie wokół Y', '°'],
  ringRadius: ['Promień pierścienia', 'cm'], ringAspect: ['Proporcja osi pierścienia', '%'],
  baseRadius: ['Promień podstawy', 'cm'], baseAspect: ['Proporcja osi podstawy', '%'],
  arcStart: ['Początek wachlarza', '°'], arcSpan: ['Rozpiętość wachlarza', '°'],
  count: ['Liczba słomek', 'szt.'], diameter: ['Średnica tuby', 'mm'],
  overhang: ['Wysunięcie za pierścień', 'cm'], stockLength: ['Długość słomki', 'cm'],
};
const shapes = [['circle', 'Koło'], ['oval', 'Owal']];
const tabs = [['ring', 'Górny pierścień'], ['base', 'Podstawa'], ['rods', 'Słomki i ściana']];
const pl = new Intl.NumberFormat('pl-PL', {maximumFractionDigits: 1});
const units = {'cm': 10, '%': .01, '°': 1, 'mm': 1, 'szt.': 1};
const ringName = i => 'Kolumna ' + (i+1);
function slider(key) {
  const [label, unit] = fields[key];
  const [min, max] = LIMITS[key].map(n => Math.round(n / units[unit]));
  const step = unit === 'cm' ? .1 : 1;
  return `<div class="straw-control" data-field="${key}">
    <div class="straw-control-line"><label for="straw-${key}">${label}</label>
      <span class="straw-number"><input type="number" aria-label="${label} — wartość" data-number="${key}" min="${min}" max="${max}" step="${unit==='szt.'?1:'any'}"><span>${unit}</span></span></div>
    <input id="straw-${key}" type="range" data-range="${key}" min="${min}" max="${max}" step="${step}">
  </div>`;
}
function choice(key, label, options) {
  return `<fieldset class="straw-choice" data-choice="${key}"><legend>${label}</legend><div>${options.map(([value,text]) =>
    `<label><input type="radio" name="${key}" value="${value}"><span>${text}</span></label>`).join('')}</div></fieldset>`;
}
function read(key) {
  try { return JSON.parse(localStorage.getItem(key)); } catch { return null; }
}

export function mountStraws(main) {
  const restored = read(draftKey) || read(oldDraftKey);
  let priorExample = read(backupKey);
  let state = normalizeAssembly(restored || photoAssembly());
  let candidate, displayed, scheduled = 0, moveMode=false, originRangeFor=-1;
  const abort = new AbortController();
  main.innerHTML = `<section class="straw-editor" aria-labelledby="straw-title">
    <header class="straw-title"><h1 id="straw-title">Generator słomkowy</h1>
      <p>Ustaw kolumny obok siebie lub jedną wewnątrz drugiej. Położeniem górnego pierścienia zmieniasz nachylenie słomek.</p></header>
    <div class="straw-examples" role="group" aria-label="Przykłady do edycji">
      <span>Przykłady</span><button type="button" data-example="single">Jeden pierścień</button>
      <button type="button" data-example="photo">Pawilon ze zdjęć</button><button type="button" data-example="wall">Ściana z tub</button>
      <button type="button" data-undo-example hidden>Wróć do swojego układu</button>
    </div>
    <div class="straw-layout"><div class="straw-stage">
      <div class="straw-scene"><canvas tabindex="0" aria-label="Model 3D ze słomek. Obrót strzałkami lub przeciągnięciem, zbliżenie klawiszami plus i minus.">Podgląd bryły ze słomek</canvas>
        <p class="straw-empty" hidden>Popraw ustawienia, aby wyświetlić bryłę.</p>
        <div class="straw-camera-tools"><button type="button" data-move-column aria-pressed="false">Przesuń kolumnę</button><button type="button" data-top>Widok z góry</button><button type="button" data-detail>Zbliż mocowanie</button>
          <button type="button" data-camera>Dopasuj widok</button></div>
      </div>
      <div class="straw-readout"><span data-stats></span><label class="straw-connections"><input type="checkbox" data-connections checked>Wyróżnij mocowania</label>
        <span class="straw-legend"><i></i><span data-selection></span></span></div>
      <div class="straw-warning" hidden><div role="status" data-errors></div><button type="button" data-restore>Cofnij błędną zmianę</button></div>
    </div><section class="straw-inspector" aria-label="Ustawienia modelu">
      <section class="straw-rings" aria-labelledby="rings-title"><div class="straw-rings-heading"><h2 id="rings-title">Kolumny i pierścienie</h2><button type="button" data-remove>Usuń wybraną</button></div>
        <div class="straw-ring-buttons" role="group" aria-label="Wybierz kolumnę do edycji"></div>
        <div class="straw-additions"><button type="button" data-add-column>Dodaj okrągłą kolumnę obok</button>
          <button type="button" data-beside>Powiel wybraną obok</button><button type="button" data-add>Dodaj wewnętrzny pierścień</button></div>
        <details class="straw-origins" data-position><summary>Położenie całej kolumny</summary>
          ${slider('originX')}${slider('originY')}</details>
        <p class="straw-help" data-placement-message role="status" hidden></p>
      </section>
      <div class="straw-primary">
        ${choice('wallRows','Rzędy na wybranym pierścieniu',[['1','1 rząd'],['2','2 rzędy'],['3','3 rzędy'],['4','4 rzędy']])}
        <p class="straw-help" data-row-help></p>${slider('twist')}
      </div>
      <div class="straw-tabs" role="tablist" aria-label="Ustawienia wybranego pierścienia">${tabs.map(([id,name]) =>
        `<button type="button" role="tab" id="tab-${id}" aria-controls="panel-${id}" data-tab="${id}">${name}</button>`).join('')}</div>
      <section class="straw-pane" id="panel-ring" role="tabpanel" aria-labelledby="tab-ring">
        ${['z','x','y'].map(slider).join('')}
        <details><summary>Obrót i pochylenie</summary>${['yaw','tiltX','tiltY'].map(slider).join('')}</details>
        <details><summary>Kształt i promień pierścienia</summary>${choice('ringShape','Kształt pierścienia',shapes)}${slider('ringRadius')}${slider('ringAspect')}</details>
        <details><summary>Zakres wachlarza</summary>${slider('arcStart')}${slider('arcSpan')}</details>
      </section>
      <section class="straw-pane" id="panel-base" role="tabpanel" aria-labelledby="tab-base" hidden>
        ${choice('baseShape','Kształt podstawy',shapes)}${slider('baseRadius')}${slider('baseAspect')}
      </section>
      <section class="straw-pane" id="panel-rods" role="tabpanel" aria-labelledby="tab-rods" hidden>
        <p class="straw-help" data-wall-summary hidden></p>
        ${choice('profile','Przekrój',[['round','Okrągła tuba'],['slat','Płaska listwa']])}
        ${slider('count')}${slider('diameter')}
        ${choice('lengthMode','Długość elementów',[['auto','Dopasowana'],['fixed','Jednakowa']])}
        ${slider('stockLength')}${slider('overhang')}
      </section>
    </section></div><p class="straw-storage" hidden role="status">Brak miejsca na zapis ustawień w przeglądarce.</p>
  </section>`;
  const root = main.querySelector('.straw-editor');
  const canvas=root.querySelector('canvas'), orbitLabel=canvas.getAttribute('aria-label');
  const view = createStrawView(canvas);
  const ringButtons = root.querySelector('.straw-ring-buttons');
  const controls = new Map(Object.keys(fields).map(key => {
    const el = root.querySelector(`[data-field="${key}"]`);
    return [key, {el, range: el.querySelector('[type=range]'), number: el.querySelector('[type=number]')}];
  }));
  const on = (node, name, fn) => node.addEventListener(name, fn, {signal:abort.signal});
  function write(key, value) {
    try {
      if (value === null) localStorage.removeItem(key);
      else localStorage.setItem(key,JSON.stringify(value));
    } catch {
      root.querySelector('.straw-storage').hidden=false;
    }
  }
  function renderPanel(editing) {
    const ring=state.rings[state.selected];
    if (ringButtons.children.length !== state.rings.length) {
      ringButtons.replaceChildren(...state.rings.map((_,i) => {
        const b=document.createElement('button');
        b.type='button'; b.dataset.ring=i; b.textContent=ringName(i); return b;
      }));
    }
    for (const b of ringButtons.children) b.setAttribute('aria-pressed',String(Number(b.dataset.ring)===state.selected));
    root.querySelector('[data-remove]').disabled=state.rings.length<=1;
    for(const add of root.querySelectorAll('.straw-additions button'))add.disabled=state.rings.length>=6;
    root.querySelector('[data-undo-example]').hidden=!priorExample;
    for (const [key,{el,range,number}] of controls) {
      const value=Number((ring[key]/units[fields[key][1]]).toFixed(3));
      if(key==='originX'||key==='originY'){
        // Keep the slider useful across metre-scale edits. The numeric input
        // supports the entire site, including a new position outside this window.
        if(originRangeFor!==state.selected || value<Number(range.min)||value>Number(range.max)){
          const pad=Math.max(200,Math.ceil(ring.baseRadius/4));
          const coords=state.rings.map(r=>r[key]/10);
          range.min=Math.max(Number(number.min),Math.floor(Math.min(...coords))-pad);
          range.max=Math.min(Number(number.max),Math.ceil(Math.max(...coords))+pad);
        }
      }
      range.value=value;
      if(number!==editing) number.value=value;
      el.hidden=(key==='baseAspect' && ring.baseShape==='circle') || (key==='ringAspect' && ring.ringShape==='circle')
        || (key==='stockLength' && !ring.stockLength) || (key==='overhang' && !!ring.stockLength) || (key==='count' && ring.wallMode);
      if(ring.uprightWall && ['x','y','twist','yaw','tiltX','tiltY','ringAspect','ringRadius','overhang','stockLength'].includes(key)) el.hidden=true;
      if (key==='diameter') {
        const label=ring.profile==='slat' && !ring.wallMode ? 'Szerokość listwy' : 'Średnica tuby';
        el.querySelector('label').textContent=label; number.setAttribute('aria-label',label+' — wartość');
      }
    }
    originRangeFor=state.selected;
    for(const radio of root.querySelectorAll('[type=radio]')) {
      let value=ring[radio.name];
      if(radio.name==='lengthMode') value=ring.stockLength?'fixed':'auto';
      if(radio.name==='wallRows') value=ring.wallMode?ring.wallRows:1;
      radio.checked=radio.value===String(value);
    }
    root.querySelector('[data-choice=lengthMode]').hidden=!!ring.uprightWall;
    root.querySelector('[data-choice=ringShape]').closest('details').hidden=!!ring.uprightWall;
    controls.get('yaw').el.closest('details').hidden=!!ring.uprightWall;
    const rowHelp=root.querySelector('[data-row-help]');
    rowHelp.textContent=ring.wallMode ? 'Rzędy tub są przesunięte względem siebie o pół rozstawu.' :
      'Wybierz 2–4 rzędy, aby postawić pionową ścianę na obrysie tego pierścienia.';
    if(ring.fanBeforeWall)rowHelp.textContent+=' Wybór 1 rzędu przywraca poprzedni wachlarz.';
    root.querySelector('[data-choice=profile]').hidden=ring.wallMode;
    const info=root.querySelector('[data-wall-summary]');
    info.hidden=!ring.wallMode;
    if(ring.wallMode) {
      const layer=candidate.layers[state.selected], coverage=layer?.wallCoverage;
      let note='Generator dobiera liczbę tub do obwodu i średnicy. Kolejne rzędy przesuwa o część rozstawu.';
      if(coverage?.solidBarrier) {
        note+=' Tuby sąsiednich rzędów stykają się na całej wysokości od podstawy do obręczy.';
      } else if (coverage && Number.isFinite(coverage.maxGapMM)) {
        const where=coverage.sampled?' w '+coverage.sections+' sprawdzonych przekrojach':' od podstawy do obręczy';
        note+=coverage.continuous?' Patrząc od środka, tuby zasłaniają obwód'+where+'. Ciągły styk między rzędami pozostaje niepotwierdzony.'
          :' Największy prześwit w kierunku od środka'+where+' wynosi '+pl.format(coverage.maxGapMM)+' mm.';
      }
      info.textContent=note;
    }
    const warn=root.querySelector('.straw-warning');
    warn.hidden=!!candidate?.valid;
    if (!warn.hidden) {
      const reasons=candidate.issues.slice(0,3).join(' ');
      root.querySelector('[data-errors]').textContent=(displayed?'Podgląd pokazuje ostatni poprawny układ. ':'')+reasons;
      root.querySelector('[data-restore]').hidden=!displayed;
    }
    root.querySelector('.straw-empty').hidden=!!displayed;
    root.querySelector('.straw-camera-tools').hidden=!displayed;
    const visible=displayed?.layers[displayed.settings.selected];
    root.querySelector('.straw-connections').hidden=!displayed;
    root.querySelector('.straw-legend').hidden=!displayed;
    if (displayed) {
      const count=displayed.layers.reduce((sum,l)=>sum+l.straws.length,0);
      const highestTip=displayed.layers.reduce((max,layer)=>layer.straws.reduce((z,rod)=>Math.max(z,rod.tip[2]),max),0);
      root.querySelector('[data-stats]').textContent=`${pl.format(count)} szt. · najwyższy koniec ${pl.format(highestTip/10)} cm`;
      root.querySelector('[data-selection]').textContent=ringName(displayed.settings.selected)+
        (visible.settings.wallMode?' · '+visible.settings.wallRows+' rzędy · '+visible.straws.length+' tub':'');
    } else root.querySelector('[data-stats]').textContent='';
  }
  function apply(editing=null,save=true,fit=false) {
    cancelAnimationFrame(scheduled); scheduled=0;
    candidate=checkedAssembly(state);
    state=candidate.settings;
    if(candidate.valid){
      displayed=candidate; view.update(displayed);
      if(fit) view.resetView();
      if(save) write(draftKey,state);
    }
    renderPanel(editing);
  }
  function queue(editing) {
    cancelAnimationFrame(scheduled);
    scheduled=requestAnimationFrame(()=>apply(editing));
  }
  function setRing(changes) {
    state={...state,rings:state.rings.map((r,i)=>i===state.selected?{...r,...changes}:r)};
  }
  function setMoveMode(on) {
    if(moveMode===on)return;
    moveMode=on;
    const move=root.querySelector('[data-move-column]');
    move.setAttribute('aria-pressed',String(on));
    move.textContent=on?'Zakończ przesuwanie':'Przesuń kolumnę';
    canvas.setAttribute('aria-label',on?'Przesuwanie wybranej kolumny po podłożu. Przeciągnij lub użyj strzałek. Shift i strzałka przesuwa o 10 cm.':orbitLabel);
    const status=root.querySelector('[data-placement-message]');
    status.hidden=!on;
    if(on){
      root.querySelector('[data-position]').open=true;
      status.textContent='Przeciągnij kolumnę lub użyj strzałek. Strzałka przesuwa o 1 cm, Shift ze strzałką o 10 cm.';
    }
    view.setColumnMove(on?(x,y)=>{
      setRing({originX:Math.round(x),originY:Math.round(y)});
      queue();
    }:null);
    if(on)canvas.focus({preventScroll:true});
  }
  function activate(id,focus=false) {
    for (const tab of root.querySelectorAll('[data-tab]')) {
      const selected=tab.dataset.tab===id;
      tab.setAttribute('aria-selected',String(selected)); tab.tabIndex=selected?0:-1;
      root.querySelector('#'+tab.getAttribute('aria-controls')).hidden=!selected;
      if(focus && selected) tab.focus();
    }
  }
  function updateInput(el,commit) {
    const key=el.dataset.range || el.dataset.number;
    if(!key || !Number.isFinite(el.valueAsNumber) || !el.validity.valid) {
      if (commit) renderPanel();
      return;
    }
    const value=el.valueAsNumber*units[fields[key][1]];
    setRing({[key]:key==='stockLength'?Math.max(10,value):value});
    if(commit) apply(); else queue(el.matches('[type=number]')?el:null);
  }
  on(root,'input',e=>{
    if(e.target.matches('[type=range],[type=number]')) updateInput(e.target,false);
  });
  on(root,'change',e=>{
    const el=e.target;
    if(el.hasAttribute('data-connections')) {view.setShowConnections(el.checked);return;}
    if(el.matches('[type=range],[type=number]')) {updateInput(el,true);return;}
    if(!el.matches('[type=radio]'))return;
    let changes;
    if(el.name==='lengthMode'){
      const longest=candidate.layers[state.selected]?.straws.reduce((max,r)=>Math.max(max,r.length),10) ?? 10;
      changes={stockLength:el.value==='auto'?0:10*Math.ceil(longest/10)};
    }else if(el.name==='wallRows') {
      const next=setTubeRows(state.rings[state.selected],Number(el.value));
      state={...state,rings:state.rings.map((r,i)=>i===state.selected?next:r)};
      apply();return;
    }
    else changes={[el.name]:el.value};
    setRing(changes); apply();
  });
  on(root,'click',e=>{
    const b=e.target.closest('button');
    if(!b)return;
    if(b.hasAttribute('data-move-column')){setMoveMode(!moveMode);return;}
    if(b.matches('[data-top],[data-detail],[data-camera],[data-example],[data-undo-example],.straw-additions button,[data-remove]')){
      setMoveMode(false);root.querySelector('[data-placement-message]').hidden=true;
    }
    if(b.hasAttribute('data-top')) {view.topView();return;}
    if(b.hasAttribute('data-detail')) {view.focusConnection();return;}
    if(b.hasAttribute('data-camera')) {view.resetView();return;}
    if(b.dataset.tab){activate(b.dataset.tab);return;}
    if(b.hasAttribute('data-ring')) {
      state={...state,selected:Number(b.dataset.ring)}; apply(); return;
    }
    if(b.closest('.straw-additions')){
      if(state.rings.length>=6)return;
      const inner=b.hasAttribute('data-add');
      const newRing=inner?nestedRing(state.rings,state.selected):besideRing(state,{fullCircle:b.hasAttribute('data-add-column')});
      if(!newRing){
        const status=root.querySelector('[data-placement-message]');status.hidden=false;
        status.textContent='Brak wolnego miejsca w tym układzie. Przesuń wybraną kolumnę i spróbuj ponownie.';return;
      }
      state={rings:[...state.rings,newRing],selected:state.rings.length}; apply(null,true,true);
      if(!inner)root.querySelector('[data-position]').open=true;
      ringButtons.children[state.selected]?.focus();return;
    }
    if(b.hasAttribute('data-remove') && state.rings.length>1) {
      const rings=state.rings.filter((_,i)=>i!==state.selected);
      state={rings,selected:Math.min(state.selected,rings.length-1)};apply();ringButtons.children[state.selected]?.focus();return;
    }
    if(b.hasAttribute('data-restore') && displayed){state=displayed.settings;apply();return;}
    if(b.dataset.example) {
      originRangeFor=-1;
      if(!priorExample){priorExample=displayed?.settings || state;write(backupKey,priorExample);}
      const start= b.dataset.example==='photo'?photoAssembly():b.dataset.example==='wall'?setTubeRows(wallAssembly().rings[0],2):DEFAULTS;
      state=normalizeAssembly(start); activate(b.dataset.example==='wall'?'rods':'ring'); apply(null,true,true);return;
    }
    if(b.hasAttribute('data-undo-example') && priorExample){
      state=normalizeAssembly(priorExample);priorExample=null;write(backupKey,null);apply(null,true,true);
    }
  });
  on(root.querySelector('.straw-tabs'),'keydown',e=>{
    const i=tabs.findIndex(([id])=>id===e.target.dataset.tab);
    if(i<0)return;
    const next={ArrowLeft:(i+tabs.length-1)%tabs.length,ArrowRight:(i+1)%tabs.length,Home:0,End:tabs.length-1}[e.key];
    if(next!==undefined){e.preventDefault();activate(tabs[next][0],true);}
  });
  activate('ring');
  apply(null,false,true);
  if(!restored && !candidate.valid){ state=normalizeAssembly(DEFAULTS);apply(null,false,true); }
  return ()=>{abort.abort();cancelAnimationFrame(scheduled);view.dispose();};
}
