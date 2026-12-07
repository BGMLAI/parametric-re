import {buildStraws, DEFAULTS, LIMITS, normalizeSettings} from './slomki-geometria.mjs';
import {createStrawView} from './slomki-widok.mjs';

const draftKey = 'parametric.straws.v1.draft';
const fields = {
  twist: ['Skręt słomek', '°'], z: ['Wysokość Z', 'cm'], x: ['Przesunięcie X', 'cm'], y: ['Przesunięcie Y', 'cm'],
  yaw: ['Obrót wokół Z', '°'], tiltX: ['Pochylenie wokół X', '°'], tiltY: ['Pochylenie wokół Y', '°'],
  ringRadius: ['Promień pierścienia', 'cm'], ringAspect: ['Proporcja osi pierścienia', '%'],
  baseRadius: ['Promień podstawy', 'cm'], baseAspect: ['Proporcja osi podstawy', '%'],
  count: ['Liczba słomek', 'szt.'], diameter: ['Grubość słomki', 'mm'],
  overhang: ['Wysunięcie za pierścień', 'cm'], stockLength: ['Długość słomki', 'cm'],
};
const pl = new Intl.NumberFormat('pl-PL', {maximumFractionDigits: 1});

function slider(key) {
  const [label, unit] = fields[key];
  const divisor = unit === 'cm' ? 10 : unit === '%' ? 0.01 : 1;
  const [min, max] = LIMITS[key].map(n => Math.round(n / divisor));
  return `<div class="straw-control" data-field="${key}">
    <div class="straw-control-line"><label for="straw-${key}">${label}</label>
      <span class="straw-number"><input type="number" aria-label="${label} — wartość" data-number="${key}" min="${min}" max="${max}" step="1"><span>${unit}</span></span></div>
    <input id="straw-${key}" type="range" data-range="${key}" min="${min}" max="${max}" step="1">
  </div>`;
}

function choice(key, label, options) {
  return `<fieldset class="straw-choice"><legend>${label}</legend><div>${options.map(([value, text]) =>
    `<label><input type="radio" name="${key}" value="${value}"><span>${text}</span></label>`).join('')}</div></fieldset>`;
}
const shapes = [['circle', 'Koło'], ['oval', 'Owal']];
const tabs = [['ring', 'Pierścień'], ['base', 'Podstawa'], ['rods', 'Słomki']];

export function mountStraws(main) {
  let settings = DEFAULTS;
  try { settings = normalizeSettings(JSON.parse(localStorage.getItem(draftKey))); } catch { /* Valid defaults. */ }
  main.innerHTML = `<section class="straw-editor" aria-labelledby="straw-title">
    <header class="straw-title"><h1 id="straw-title">Generator słomkowy</h1>
      <p>Przesuń lub obróć pierścień. Każda słomka biegnie prosto od podstawy przez swój punkt na obręczy.</p></header>
    <div class="straw-layout"><div class="straw-stage">
      <div class="straw-scene"><canvas tabindex="0" aria-label="Model 3D ze słomek. Obrót strzałkami lub przeciągnięciem, zbliżenie klawiszami plus i minus.">Podgląd bryły ze słomek</canvas>
        <button class="straw-fit" type="button" data-camera>Dopasuj widok</button>
      </div>
      <div class="straw-readout"><span data-stats></span><span class="straw-legend"><i></i> Pierścień</span></div>
    </div><section class="straw-inspector" aria-label="Ustawienia modelu">
      <div class="straw-primary">${slider('twist')}</div>
      <div class="straw-tabs" role="tablist" aria-label="Element do edycji">${tabs.map(([id, name]) =>
        `<button type="button" role="tab" id="tab-${id}" aria-controls="panel-${id}" data-tab="${id}">${name}</button>`).join('')}</div>
      <section class="straw-pane" id="panel-ring" role="tabpanel" aria-labelledby="tab-ring">
        ${['z','x','y'].map(slider).join('')}
        <details><summary>Obrót i pochylenie</summary>${['yaw','tiltX','tiltY'].map(slider).join('')}</details>
        <details><summary>Kształt i promień pierścienia</summary>${choice('ringShape','Kształt pierścienia',shapes)}${slider('ringRadius')}${slider('ringAspect')}</details>
      </section>
      <section class="straw-pane" id="panel-base" role="tabpanel" aria-labelledby="tab-base" hidden>
        ${choice('baseShape','Kształt startowy',shapes)}${slider('baseRadius')}${slider('baseAspect')}
      </section>
      <section class="straw-pane" id="panel-rods" role="tabpanel" aria-labelledby="tab-rods" hidden>
        ${choice('profile','Przekrój',[['round','Okrągła słomka'],['slat','Płaska listwa']])}
        ${slider('count')}${slider('diameter')}
        ${choice('lengthMode','Długość elementów',[['auto','Dopasowana'],['fixed','Jednakowa']])}
        ${slider('stockLength')}${slider('overhang')}
      </section>
      <p class="straw-warning" role="status" hidden></p>
    </section></div>
  </section>`;
  const root = main.querySelector('.straw-editor');
  const view = createStrawView(root.querySelector('canvas'));
  const warn = root.querySelector('.straw-warning');
  let model;
  let storageFailed = false;
  function refresh(editing = null) {
    model = buildStraws(settings);
    settings = model.settings;
    view.update(model);
    for (const [key, [,unit]] of Object.entries(fields)) {
      const section = root.querySelector(`[data-field="${key}"]`);
      const value = Math.round(settings[key] * (unit === '%' ? 100 : unit === 'cm' ? 0.1 : 1));
      section.querySelector('[type=range]').value = value;
      const number = section.querySelector('[type=number]');
      if (number !== editing) number.value = value;
      if (key === 'diameter') {
        const label = settings.profile === 'slat' ? 'Szerokość listwy' : 'Średnica słomki';
        section.querySelector('label').textContent = label;
        number.setAttribute('aria-label', label + ' — wartość');
      }
      section.hidden = (key === 'baseAspect' && settings.baseShape === 'circle') ||
        (key === 'ringAspect' && settings.ringShape === 'circle') ||
        (key === 'stockLength' && !settings.stockLength) || (key === 'overhang' && !!settings.stockLength);
    }
    for (const el of root.querySelectorAll('[type=radio]')) {
      const selected = el.name === 'lengthMode' ? (settings.stockLength ? 'fixed' : 'auto') : settings[el.name];
      el.checked = el.value === selected;
    }
    const height = model.bounds.max[2] - model.bounds.min[2];
    root.querySelector('[data-stats]').textContent = `${settings.count} szt. · wysokość bryły ${pl.format(height / 10)} cm`;
    const short = model.straws.filter(rod => rod.axisDefined && !rod.fits).length;
    const coincident = model.straws.filter(rod => !rod.axisDefined).length;
    const below = model.ringLoop.some(p => p[2] < -1e-6);
    const messages = [];
    if (short) messages.push(`Słomki zbyt krótkie, by dosięgnąć pierścienia: ${short} z ${settings.count}.`);
    if (coincident) messages.push('Punkty mocowania pokrywają się. Podnieś lub przesuń pierścień, aby wyznaczyć kierunek słomek.');
    if (below) messages.push('Część pierścienia znajduje się poniżej podstawy.');
    if (storageFailed) messages.push('Przeglądarka nie zapisała ustawień tego szkicu.');
    warn.textContent = messages.join(' ');
    warn.hidden = !messages.length;
  }
  function persist() {
    try { localStorage.setItem(draftKey, JSON.stringify(settings)); }
    catch { if (!storageFailed) { storageFailed = true; refresh(); } }
  }
  function selectTab(id, focus = false) {
    for (const button of root.querySelectorAll('[data-tab]')) {
      const selected = button.dataset.tab === id;
      button.setAttribute('aria-selected', String(selected));
      button.tabIndex = selected ? 0 : -1;
      root.querySelector('#' + button.getAttribute('aria-controls')).hidden = !selected;
      if (focus && selected) button.focus();
    }
  }
  function inputChange(event, editing = null) {
    const el = event.target;
    const key = el.dataset.range || el.dataset.number;
    if (!key || !Number.isFinite(el.valueAsNumber)) return;
    const unit = fields[key][1];
    const value = el.valueAsNumber * (unit === '%' ? 0.01 : unit === 'cm' ? 10 : 1);
    settings = {...settings, [key]: key === 'stockLength' ? Math.max(10, value) : value};
    refresh(editing);
  }
  root.addEventListener('input', e => {
    const el = e.target;
    if (el.matches('[type=range]')) inputChange(e);
    else if (el.matches('[type=number]') && el.value !== '' && el.validity.valid) inputChange(e, el);
  });
  root.addEventListener('change', e => {
    const el = e.target;
    if (el.matches('[type=radio]')) {
      if (el.name === 'lengthMode') {
        const commonLength = 10 * Math.ceil(Math.max(...model.straws.map(rod => rod.length), 10) / 10);
        settings = {...settings, stockLength: el.value === 'fixed' ? commonLength : 0};
      } else settings = {...settings, [el.name]: el.value};
      refresh();
    } else if (el.matches('[type=number]')) {
      if (el.value === '') refresh(); else inputChange(e);
    }
    persist();
  });
  root.addEventListener('click', e => {
    if (e.target.closest('[data-camera]')) view.resetView();
    const tab = e.target.closest('[data-tab]');
    if (tab) selectTab(tab.dataset.tab);
  });
  root.querySelector('.straw-tabs').addEventListener('keydown', e => {
    const i = tabs.findIndex(([id]) => id === e.target.dataset.tab);
    if (i < 0) return;
    const next = {ArrowLeft:(i+2)%3, ArrowRight:(i+1)%3, Home:0, End:2}[e.key];
    if (next !== undefined) { e.preventDefault(); selectTab(tabs[next][0], true); }
  });
  selectTab('ring');
  refresh();
  return () => view.dispose();
}
