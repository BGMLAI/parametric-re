import {DEFAULTS, LIMITS, normalizeAssembly, nestedRing, besideRing, photoAssembly, openingPairAssembly, wallAssembly, setTubeRows, checkedAssembly, moveRingParameter, moveRingTranslation} from './slomki-geometria.mjs';
import {createStrawView} from './slomki-widok.mjs';

const draftKey = 'parametric.straws.v2.draft';
const oldDraftKey = 'parametric.straws.v1.draft';
const backupKey = 'parametric.straws.v2.before-example';
function wallExample() {
  const ring=setTubeRows(wallAssembly().rings[0],3);
  const shaped=checkedAssembly({...ring,twist:20,tiltY:15});
  return shaped.valid && shaped.settings.rings[0].twist===20 && shaped.settings.rings[0].tiltY===15 ?
    shaped.settings : normalizeAssembly(ring);
}
const linkedExamples={
  '#wejscie':{make:openingPairAssembly,key:'parametric.straws.v2.opening.draft',label:'Otwórz przykład z wejściem'},
  '#sciana':{make:wallExample,key:'parametric.straws.v2.wall.draft',label:'Otwórz przykład ściany'},
};
const fields = {
  originX: ['Kolumna · X', 'cm'], originY: ['Kolumna · Y', 'cm'],
  twist: ['Skręt', '°'], z: ['Wysokość pierścienia', 'cm'], x: ['Górny pierścień · X', 'cm'], y: ['Górny pierścień · Y', 'cm'],
  yaw: ['Obrót wokół Z', '°'], tiltX: ['Pochylenie w drugiej osi', '°'], tiltY: ['Pochylenie', '°'],
  ringRadius: ['Promień pierścienia', 'cm'], ringAspect: ['Proporcja osi pierścienia', '%'],
  baseRadius: ['Promień podstawy', 'cm'], baseAspect: ['Proporcja osi podstawy', '%'],
  arcStart: ['Początek wachlarza', '°'], arcSpan: ['Rozpiętość wachlarza', '°'],
  count: ['Liczba słomek', 'szt.'], diameter: ['Średnica tuby', 'mm'],
  openingHeight: ['Wysokość wejścia', 'cm'], openingAngle: ['Położenie wejścia', '°'],
  overhang: ['Wysunięcie za pierścień', 'cm'], stockLength: ['Długość słomki', 'cm'],
};
const shapes = [['circle', 'Koło'], ['oval', 'Owal']];
const tabs = [['ring', 'Górny pierścień'], ['base', 'Podstawa'], ['rods', 'Słomki i ściana']];
const pl = new Intl.NumberFormat('pl-PL', {maximumFractionDigits: 1});
const units = {'cm': 10, '%': .01, '°': 1, 'mm': 1, 'szt.': 1};
const ringName = i => 'Kolumna ' + (i+1);
const guidedKeys = new Set(['x','y','z','yaw','tiltX','tiltY','twist','openingHeight']);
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
  let linkedExample=linkedExamples[location.hash], offerLinked=Boolean(linkedExample && restored);
  let preview=null, returnSettings=null;
  let priorExample = read(backupKey);
  let state = normalizeAssembly(restored || (linkedExample?linkedExample.make():DEFAULTS));
  let candidate, displayed, moveMode=false, openingMode=false, suggestedOpeningAngle=null, originRangeFor=-1, gesture=null;
  const history=[];
  const abort = new AbortController();
  main.innerHTML = `<section class="straw-editor" aria-labelledby="straw-title">
    <header class="straw-title"><h1 id="straw-title">Generator słomkowy</h1>
      <button type="button" data-linked-example hidden></button></header>
    <p class="straw-help">Model koncepcyjny kolumn i ścian. Podane średnice dotyczą tub, a szerokości dotyczą listew. Podgląd i eksport pokazują geometrię bez weryfikacji montażu.</p>
    <div class="straw-layout"><div class="straw-stage">
      <div class="straw-scene"><canvas tabindex="0" aria-label="Model 3D. Złap krawędź lub wnętrze górnej obręczy, aby ją przesunąć. Złap ścianę, aby przesunąć kolumnę. Przeciągnij tło, aby obrócić widok.">Podgląd bryły ze słomek</canvas></div>
      <div class="straw-primary-actions"><button type="button" data-walk style="background:#193f36;color:white">Wejdź w 3D</button>
        <button type="button" data-add-column>Dodaj kolumnę</button><button type="button" data-move-column aria-pressed="false">Przesuń kolumnę</button><button type="button" data-opening-edit aria-pressed="false">Ukształtuj wejście</button><button type="button" data-undo disabled>Cofnij</button>
      </div>
      <p class="straw-help" data-placement-message role="status">Przeciągnij obręcz za brzeg lub środek. Ściana przesuwa całą kolumnę, tło obraca widok.</p>
      <p class="straw-warning" data-feedback data-errors role="status" hidden></p>
    </div><section class="straw-inspector" aria-label="Ustawienia modelu">
      <section class="straw-rings" aria-labelledby="rings-title"><div class="straw-rings-heading"><h2 id="rings-title" data-current-column>Kolumna 1</h2></div>
        <div class="straw-ring-buttons" role="group" aria-label="Wybierz kolumnę do edycji"></div>
      </section>
      <div class="straw-primary"><div data-shape-fields>${['z','twist','tiltY'].map(slider).join('')}</div>
        <div data-opening-fields hidden>${slider('openingHeight')}${slider('openingAngle')}</div>
        <div data-wall-shortcuts hidden></div>
      </div>
      <details class="straw-advanced" data-advanced><summary>Więcej ustawień</summary>
        <div class="straw-examples" role="group" aria-label="Przykłady do edycji"><span>Przykłady</span><button type="button" data-example="single">Jeden pierścień</button>
          <button type="button" data-example="photo">Pawilon ze zdjęć</button><button type="button" data-example="wall">Ściana z tub</button>
          <button type="button" data-example="opening">Dwie kolumny z wejściem</button>
          <button type="button" data-undo-example hidden>Wróć do swojego układu</button>
        </div>
        <div class="straw-additions"><button type="button" data-beside>Powiel wybraną obok</button><button type="button" data-add>Dodaj wewnętrzny pierścień</button><button type="button" data-remove>Usuń kolumnę</button></div>
        <details class="straw-origins" data-position><summary>Położenie całej kolumny</summary>
          ${slider('originX')}${slider('originY')}</details>
        <div data-advanced-rows><div data-rows-control>
          ${choice('wallRows','Rzędy tub',[['1','1 rząd'],['2','2 rzędy'],['3','3 rzędy'],['4','4 rzędy']])}
          <p class="straw-help" data-row-help></p>
        </div></div>
      <div class="straw-tabs" role="tablist" aria-label="Ustawienia wybranego pierścienia">${tabs.map(([id,name]) =>
        `<button type="button" role="tab" id="tab-${id}" aria-controls="panel-${id}" data-tab="${id}">${name}</button>`).join('')}</div>
      <section class="straw-pane" id="panel-ring" role="tabpanel" aria-labelledby="tab-ring">
        ${['x','y'].map(slider).join('')}
        <details><summary>Obrót i pochylenie</summary>${['yaw','tiltX'].map(slider).join('')}</details>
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
        <div class="straw-view-options"><button type="button" data-top>Widok z góry</button><button type="button" data-detail>Zbliż mocowanie</button><button type="button" data-camera>Dopasuj widok</button></div>
        <div class="straw-readout"><span data-stats></span><label class="straw-connections"><input type="checkbox" data-connections checked>Wyróżnij mocowania</label>
          <span class="straw-legend"><i></i><span data-selection></span></span></div>
      </details></section></div><p class="straw-storage" hidden role="status">Brak miejsca na zapis ustawień w przeglądarce.</p>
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
  on(window,'hashchange',()=>{
    const next=linkedExamples[location.hash];
    if(linkedExample===next)return;
    if(preview)returnToProject();
    linkedExample=next;
    offerLinked=Boolean(next && (read(draftKey)||read(oldDraftKey)));
    if(next && !offerLinked){
      setOpeningMode(false);setMoveMode(false);
      apply(next.make(),{track:false,save:false,fit:true});
    } else renderPanel();
  });
  const feedback=root.querySelector('[data-feedback]');
  function message(text='') {
    feedback.hidden=!text;
    if(feedback.textContent!==text)feedback.textContent=text;
  }
  function remember(before, previousExample=priorExample) {
    if(!before || gesture?.recorded)return;
    history.push({settings:before,priorExample:previousExample,preview});
    if(history.length>24)history.shift();
    if(gesture)gesture.recorded=true;
    root.querySelector('[data-undo]').disabled=false;
  }
  function startGesture(key) {
    if(gesture?.key!==key)gesture={key,recorded:false};
  }
  function limitMessage(key,result) {
    if(!result.limited)return '';
    const [label,unit]=fields[key],actual=result.model.settings.rings[state.selected][key];
    return label+' · '+pl.format(actual/units[unit])+(unit==='°'?'':' ')+unit+'. '+result.reason;
  }
  function write(key, value) {
    try {
      if (value === null) localStorage.removeItem(key);
      else localStorage.setItem(key,JSON.stringify(value));
    } catch {
      root.querySelector('.straw-storage').hidden=false;
    }
  }
  function saveExampleBackup() {
    write(preview?preview.key+'.before-example':backupKey,priorExample);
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
    ringButtons.hidden=state.rings.length<=1;
    root.querySelector('[data-current-column]').textContent=ringName(state.selected);
    const linkedButton=root.querySelector('[data-linked-example]');
    linkedButton.hidden=!preview && !offerLinked;
    linkedButton.textContent=preview?'Wróć do swojego projektu':linkedExample?.label||'';
    root.querySelector('[data-remove]').disabled=state.rings.length<=1;
    for(const add of root.querySelectorAll('[data-add-column],[data-beside],[data-add]'))add.disabled=state.rings.length>=6;
    root.querySelector('[data-undo-example]').hidden=!priorExample;
    for (const [key,{el,range,number}] of controls) {
      const actual=key==='openingAngle' && suggestedOpeningAngle!==null ? suggestedOpeningAngle : ring[key];
      const value=Number((actual/units[fields[key][1]]).toFixed(3));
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
      if(ring.uprightWall && ['ringAspect','ringRadius','overhang','stockLength'].includes(key)) el.hidden=true;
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
    root.querySelector('[data-opening-fields]').hidden=!openingMode;
    root.querySelector('[data-shape-fields]').hidden=openingMode;
    root.querySelector('[data-opening-edit]').hidden=!!ring.wallMode;
    const rowBox=root.querySelector('[data-rows-control]'), wallTools=root.querySelector('[data-wall-shortcuts]');
    const rowParent=ring.wallMode?wallTools:root.querySelector('[data-advanced-rows]');
    if(rowBox.parentElement!==rowParent)rowParent.append(rowBox);
    wallTools.hidden=!ring.wallMode;
    root.querySelector('[data-row-help]').textContent=ring.wallMode ?
      'Skręt i pochylenie zmieniają wszystkie rzędy tej ściany razem.' :
      'Dwa lub więcej rzędów tworzy ścianę z tub.';
    root.querySelector('[data-choice=profile]').hidden=ring.wallMode;
    const info=root.querySelector('[data-wall-summary]');
    info.hidden=!ring.wallMode;
    if(ring.wallMode) {
      const layer=candidate.layers[state.selected], coverage=layer?.wallCoverage;
      let note='Liczba tub zależy od obwodu ściany i średnicy tuby.';
      if(coverage?.extraRowSpacingMM>0.05)
        note+=' Dodatkowy rozstaw między rzędami przy tym ustawieniu wynosi '+pl.format(coverage.extraRowSpacingMM)+' mm.';
      if(coverage?.solidBarrier) {
        note+=' W modelu tuby sąsiednich rzędów stykają się od podstawy do obręczy. Szczelność wymaga próby.';
      } else if (coverage && Number.isFinite(coverage.maxGapMM)) {
        const where=coverage.sampled?' w '+coverage.sections+' sprawdzonych przekrojach':' od podstawy do obręczy';
        note+=coverage.continuous?' Patrząc od środka, tuby zasłaniają obwód'+where+'.'
          :' Największy prześwit w kierunku od środka'+where+' wynosi '+pl.format(coverage.maxGapMM)+' mm.';
      }
      info.textContent=note;
    }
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
  function apply(next, {track=true, fit=false, save=true, editing=null, note='', previousExample=priorExample}={}) {
    const model=next.layers ? next : checkedAssembly(next);
    if(!model.valid) {
      message(model.issues?.[0] || 'Ta zmiana przekracza dostępny zakres.');
      if(displayed)renderPanel();
      return false;
    }
    const before=displayed?.settings;
    const changed=!before || JSON.stringify(before)!==JSON.stringify(model.settings);
    if(changed && track)remember(before,previousExample);
    state=model.settings;
    candidate=displayed=model;
    view.update(model);
    if(fit)view.resetView();
    if(save && changed)write(preview?preview.key:draftKey,state);
    message(note);
    renderPanel(editing);
    return true;
  }
  function withRing(changes) {
    return {...state,rings:state.rings.map((r,i)=>i===state.selected?{...r,...changes}:r)};
  }
  function selectColumn(index) {
    if(!state.rings[index] || index===state.selected)return;
    gesture=null;
    if(openingMode)setOpeningMode(false);
    apply({...state,selected:index},{track:false});
  }
  view.setSelectColumn(selectColumn);
  let directHint='';
  view.setDirectEdit((index,position)=>{
    startGesture('direct');
    const result=moveRingTranslation(displayed,index,position);
    if(result.model!==displayed||result.reason)apply(result.model,{note:result.reason});
  },(kind,index)=>{
    const actions={rail:'Krawędź · przesuń górną obręcz',face:'Płaszczyzna · przesuń górną obręcz',wall:'Ściana · przesuń całą kolumnę po podłożu'};
    directHint=kind?ringName(index)+' · '+actions[kind]:'';
    refreshHint();
  });
  function refreshHint() {
    const status=root.querySelector('[data-placement-message]');
    status.textContent=moveMode?'Przeciągnij kolumnę po podłożu. Możesz też użyć strzałek.':
      openingMode?'Złap dolną linię i przeciągnij w górę.':
      directHint||'Przeciągnij obręcz za brzeg lub środek. Ściana przesuwa całą kolumnę, tło obraca widok.';
  }
  function setOpeningMode(on) {
    if(openingMode===on)return;
    if(on)setMoveMode(false);
    openingMode=on;
    suggestedOpeningAngle=null;
    const ring=state.rings[state.selected];
    const spanOffset=((ring.openingAngle-ring.arcStart)%360+360)%360;
    if(on && !ring.openingHeight && ring.arcSpan<360 && spanOffset>ring.arcSpan) {
      suggestedOpeningAngle=((ring.arcStart+ring.arcSpan/2+540)%360)-180;
    }
    const button=root.querySelector('[data-opening-edit]');
    button.setAttribute('aria-pressed',String(on));
    button.textContent=on?'Zakończ edycję wejścia':'Ukształtuj wejście';
    canvas.setAttribute('aria-label',on?'Przeciągnij dolną linię w górę. Strzałki w górę i w dół zmieniają wysokość wejścia. Strzałki w lewo i w prawo zmieniają jego położenie.':orbitLabel);
    root.querySelector('[data-opening-fields]').hidden=!on;
    view.setOpeningEdit(on?(angle,height)=>{
      startGesture('opening');
      suggestedOpeningAngle=null;
      let next=Math.abs(state.rings[state.selected].openingAngle-angle)<1e-6 ? displayed :
        checkedAssembly(withRing({openingAngle:angle}));
      if(!next.valid)next=checkedAssembly(withRing({openingAngle:angle,openingHeight:0}));
      if(!next.valid){apply(next);return;}
      const result=moveRingParameter(next,'openingHeight',height);
      apply(result.model,{note:limitMessage('openingHeight',result)});
    }:null);
    renderPanel();
    refreshHint();
  }
  function setMoveMode(on) {
    if(moveMode===on)return;
    if(on)setOpeningMode(false);
    moveMode=on;
    const move=root.querySelector('[data-move-column]');
    move.setAttribute('aria-pressed',String(on));
    move.textContent=on?'Zakończ przesuwanie':'Przesuń kolumnę';
    canvas.setAttribute('aria-label',on?'Przesuwanie wybranej kolumny po podłożu. Przeciągnij lub użyj strzałek. Shift i strzałka przesuwa o 10 cm.':orbitLabel);
    view.setColumnMove(on?(x,y)=>{
      startGesture('move');
      apply(withRing({originX:Math.round(x),originY:Math.round(y)}));
    }:null);
    if(!on)view.resetView();
    refreshHint();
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
    if(commit && gesture?.key==='field:'+key && gesture.echo===el.value)return;
    if(!key || !Number.isFinite(el.valueAsNumber) || !el.validity.valid) {
      if (commit) renderPanel();
      return;
    }
    const value=el.valueAsNumber*units[fields[key][1]];
    if(key==='openingAngle')suggestedOpeningAngle=null;
    if(Number((state.rings[state.selected][key]/units[fields[key][1]]).toFixed(3))===el.valueAsNumber)return;
    if(moveMode && key!=='originX' && key!=='originY')setMoveMode(false);
    startGesture('field:'+key);
    const editing=!commit && el.type==='number' ? el : null;
    if(guidedKeys.has(key)) {
      const start=key==='openingHeight' && suggestedOpeningAngle!==null ?
        checkedAssembly(withRing({openingAngle:suggestedOpeningAngle})) : displayed;
      if(!start.valid){apply(start);return;}
      if(key==='openingHeight')suggestedOpeningAngle=null;
      const result=moveRingParameter(start,key,value);
      apply(result.model,{editing:result.limited?null:editing,note:limitMessage(key,result)});
    } else {
      apply(withRing({[key]:key==='stockLength'?Math.max(10,value):value}),{editing});
    }
    if(!commit)gesture.echo=el.value;
  }
  on(root,'pointerdown',()=>{gesture=null;});
  on(root,'focusin',e=>{if(e.target!==canvas)gesture=null;});
  on(root,'keyup',e=>{if(e.target===canvas || e.target.matches('[type=range]'))gesture=null;});
  on(root,'input',e=>{
    if(e.target.matches('[type=range],[type=number]')) updateInput(e.target,false);
  });
  on(root,'change',e=>{
    const el=e.target;
    if(el.hasAttribute('data-connections')) {view.setShowConnections(el.checked);return;}
    if(el.matches('[type=range],[type=number]')) {updateInput(el,true);gesture=null;return;}
    if(!el.matches('[type=radio]'))return;
    gesture=null;
    let changes;
    if(el.name==='lengthMode'){
      const longest=candidate.layers[state.selected]?.straws.reduce((max,r)=>Math.max(max,r.length),10) ?? 10;
      changes={stockLength:el.value==='auto'?0:10*Math.ceil(longest/10)};
    }else if(el.name==='wallRows') {
      changeRows(Number(el.value));return;
    }
    else changes={[el.name]:el.value};
    apply(withRing(changes));
  });
  function changeRows(rows) {
    if(rows>1)setOpeningMode(false);
    const next=setTubeRows(state.rings[state.selected],rows);
    apply({...state,rings:state.rings.map((r,i)=>i===state.selected?next:r)});
  }
  function returnToProject() {
    setOpeningMode(false);setMoveMode(false);
    preview=null;priorExample=read(backupKey);
    history.length=0;
    apply(returnSettings,{track:false,fit:true,save:false});
    root.querySelector('[data-undo]').disabled=true;
  }
  on(root,'click',e=>{
    const b=e.target.closest('button');
    if(!b)return;
    gesture=null;
    if(b.hasAttribute('data-walk')){
      if(!displayed?.valid){message('Sprawdź parametry układu.');return;}
      b.disabled=true;
      import('/spacer/scene.mjs').then(({visit})=>visit(view.visitParts(),.001,'Projekt słomkowy'))
        .catch(e=>message('Błąd podglądu 3D. '+e.message)).finally(()=>b.disabled=false);
      return;
    }
    if(b.hasAttribute('data-move-column')){setMoveMode(!moveMode);return;}
    if(b.hasAttribute('data-opening-edit')){setOpeningMode(!openingMode);return;}
    if(b.matches('[data-top],[data-detail],[data-camera],[data-example],[data-linked-example],[data-undo-example],[data-undo],[data-add-column],.straw-additions button')){
      setOpeningMode(false);setMoveMode(false);
    }
    if(b.hasAttribute('data-linked-example')) {
      if(!preview) {
        returnSettings=state;
        remember(state);
        preview=linkedExample;
        priorExample=read(preview.key+'.before-example');
        const edited=read(preview.key);
        const next=edited && checkedAssembly(edited).valid?edited:preview.make();
        apply(normalizeAssembly(next),{track:false,fit:true,save:false});
      } else {
        returnToProject();
      }
      return;
    }
    if(b.hasAttribute('data-undo')){
      const last=history.pop();
      if(last){
        preview=last.preview;
        priorExample=last.priorExample; saveExampleBackup();
        const countChanged=last.settings.rings.length!==state.rings.length;
        apply(last.settings,{track:false,fit:countChanged});
        b.disabled=!history.length;
      }
      return;
    }
    if(b.hasAttribute('data-top')) {view.topView();return;}
    if(b.hasAttribute('data-detail')) {view.focusConnection();return;}
    if(b.hasAttribute('data-camera')) {view.resetView();return;}
    if(b.dataset.tab){activate(b.dataset.tab);return;}
    if(b.hasAttribute('data-ring')) {selectColumn(Number(b.dataset.ring));return;}
    if(b.matches('[data-add-column],[data-beside],[data-add]')){
      if(state.rings.length>=6)return;
      const inner=b.hasAttribute('data-add');
      const newRing=inner?nestedRing(state.rings,state.selected):besideRing(state,{fullCircle:b.hasAttribute('data-add-column')});
      if(!newRing){
        message('Brak miejsca na kolejną kolumnę. Przesuń jedną z kolumn.');return;
      }
      apply({rings:[...state.rings,newRing],selected:state.rings.length},{fit:true});
      return;
    }
    if(b.hasAttribute('data-remove') && state.rings.length>1) {
      const rings=state.rings.filter((_,i)=>i!==state.selected);
      apply({rings,selected:Math.min(state.selected,rings.length-1)},{fit:true});return;
    }
    if(b.dataset.example) {
      originRangeFor=-1;
      const previousExample=priorExample;
      if(!priorExample){priorExample=displayed?.settings || state;saveExampleBackup();}
      const start= b.dataset.example==='photo'?photoAssembly():b.dataset.example==='wall'?wallExample():
        b.dataset.example==='opening'?openingPairAssembly():DEFAULTS;
      activate(b.dataset.example==='wall'?'rods':'ring');
      apply(normalizeAssembly(start),{fit:true,previousExample});return;
    }
    if(b.hasAttribute('data-undo-example') && priorExample){
      const previousExample=priorExample;
      priorExample=null;saveExampleBackup();
      apply(normalizeAssembly(previousExample),{fit:true,previousExample});
    }
  });
  on(root.querySelector('.straw-tabs'),'keydown',e=>{
    const i=tabs.findIndex(([id])=>id===e.target.dataset.tab);
    if(i<0)return;
    const next={ArrowLeft:(i+tabs.length-1)%tabs.length,ArrowRight:(i+1)%tabs.length,Home:0,End:tabs.length-1}[e.key];
    if(next!==undefined){e.preventDefault();activate(tabs[next][0],true);}
  });
  activate('ring');
  if(!apply(state,{track:false,save:false,fit:true})) {
    apply(normalizeAssembly(DEFAULTS),{track:false,save:false,fit:true,note:'Zapisany układ zawiera kolizję. Otworzono pojedynczą kolumnę.'});
  }
  return ()=>{abort.abort();view.dispose();};
}
