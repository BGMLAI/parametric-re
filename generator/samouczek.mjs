const guide = document.querySelector('#przewodnik');
const frame = document.querySelector('.cad-workshop iframe');
const line = guide.querySelector('p');
const back = guide.querySelector('[data-back]');
const forward = guide.querySelector('[data-forward]');
const toggle = guide.querySelector('[data-toggle]');
const steps = [
  'Przeciągnij niebieską linię, żeby wygiąć wstęgę.',
  'W menu „Chwyt” wybierz „Punkty” i przeciągnij jeden z nich. Przesuń palcem lub myszą po pustym tle, żeby obrócić widok.',
  'Wybierz „Zapisz i wejdź w 3D”, a potem „Wejdź do środka”, żeby rozejrzeć się we wnętrzu.'
];
let step = 0;
let expanded = true;
let observer;
let highlighted;
function paint() {
  const grip = frame.contentDocument?.querySelector('dialog[open] [aria-label="Chwyt wstęgi"]');
  guide.hidden = !grip;
  const target = !grip || !expanded ? null : step === 1 ? grip : step === 2 ? document.querySelector('#walk') : null;
  if (highlighted !== target) {
    highlighted?.classList.remove('cad-highlight');
    target?.classList.add('cad-highlight');
    highlighted = target;
  }
  guide.querySelector('[data-count]').textContent = 'Krok '+(step+1)+' z 3';
  guide.querySelector('[data-tip]').textContent = steps[step];
  line.hidden = !expanded;
  back.hidden = !expanded || !step;
  forward.hidden = !expanded;
  forward.textContent = step === steps.length-1 ? 'Gotowe' : 'Dalej';
  toggle.setAttribute('aria-expanded',String(expanded));
  toggle.textContent = expanded ? 'Zwiń' : 'Samouczek wstęgi';
}
toggle.addEventListener('click',()=>{ expanded = !expanded; paint(); });
back.addEventListener('click',()=>{
  step--;
  paint();
  if (back.hidden) forward.focus({preventScroll:true});
});
forward.addEventListener('click',()=>{
  if (step < steps.length-1) step++;
  else { step=0; expanded=false; }
  paint();
  if (!expanded) toggle.focus({preventScroll:true});
});
function linkGuide(){
  observer?.disconnect();
  const doc = frame.contentDocument;
  if (!doc?.body) return;
  const style = doc.createElement('style');
  style.textContent = '.cad-highlight{outline:3px solid #ba572a!important;outline-offset:3px}';
  doc.head.append(style);
  observer = new MutationObserver(changes=>{
    if (changes.some(c=>c.type==='attributes' || [...c.addedNodes,...c.removedNodes].some(n=>
      n.nodeType===1 && (n.matches('dialog,[aria-label="Chwyt wstęgi"]') || n.querySelector('[aria-label="Chwyt wstęgi"]'))))) paint();
  });
  observer.observe(doc.body,{subtree:true,childList:true,attributes:true,attributeFilter:['open']});
  paint();
}
frame.addEventListener('load',linkGuide);
if(frame.contentDocument?.readyState==='complete') linkGuide();
