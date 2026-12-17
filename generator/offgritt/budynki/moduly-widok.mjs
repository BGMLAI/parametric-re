import {comparisonFrame, meshView} from '../podglad-siatki.mjs?v=powloki-3';

const number = new Intl.NumberFormat('pl-PL', {maximumFractionDigits: 2});
const signed = new Intl.NumberFormat('pl-PL', {maximumFractionDigits: 2, signDisplay: 'exceptZero'});
const cm = value => number.format(value / 10) + ' cm';
const deltaCm = value => Math.abs(value) < 0.00001 ? '0 cm' :
  Math.abs(value) < .05 ? (value > 0 ? '+<0,01 cm' : '−<0,01 cm') : signed.format(value / 10) + ' cm';

function el(tag, text, className) {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  if (className) node.className = className;
  return node;
}

function button(text, onClick) {
  const node = el('button', text);
  node.type = 'button';
  node.addEventListener('click', onClick);
  return node;
}

function groupLabel(node, text) {
  node.setAttribute('role', 'group');
  node.setAttribute('aria-label', text);
  return node;
}

function addStyle() {
  if (document.querySelector('link[data-module-plan-style]')) return;
  const style = el('link');
  style.rel = 'stylesheet';
  style.href = new URL('./moduly-widok.css?v=powloki-3', import.meta.url).href;
  style.dataset.modulePlanStyle = '';
  document.head.append(style);
}

function dimensions(changes) {
  const section = el('section', undefined, 'mod-dimensions');
  section.append(el('h3', 'Gdzie zmienia się bryła'));
  const table = el('table');
  table.setAttribute('aria-label', 'Zmiany wymiarów bryły');
  const head = table.createTHead().insertRow();
  for (const text of ['Miejsce / wymiar', 'Przed', 'Po', 'Zmiana']) {
    const th = el('th', text);
    th.scope = 'col';
    head.append(th);
  }
  const body = table.createTBody();
  for (const change of changes) {
    const row = body.insertRow();
    const name = el('th', change.label);
    name.scope = 'row';
    if (change.point?.length === 3) {
      const [x, y, z] = change.point;
      const location = 'Od środka rzutu: X ' + cm(x) + ', Y ' + cm(y);
      const height = change.originalPoint?.length === 3 ? ' · Z ' + cm(change.originalPoint[2]) + ' → ' + cm(z) : '';
      name.append(el('small', location + height, 'mod-location'));
    }
    const difference = change.after - change.before;
    row.append(name, el('td', cm(change.before)), el('td', cm(change.after)), el('td', deltaCm(difference)));
    if (Math.abs(difference) > .00001) row.dataset.modified = '';
  }
  section.append(table);
  return section;
}

function moduleLookup(plan, choose, reveal) {
  const box = el('details', undefined, 'mod-lookup');
  box.dataset.moduleLookup = '';
  box.append(el('summary', 'Sąsiedzi jednego trójkąta'));
  const search = el('div', undefined, 'mod-nav');
  const label = el('label', 'Numer pola (1–' + plan.faces.length + ')');
  const input = el('input');
  input.type = 'number';
  input.min = '1';
  input.max = String(plan.faces.length);
  input.step = '1';
  input.inputMode = 'numeric';
  input.required = true;
  input.dataset.moduleNumber = '';
  label.append(input);
  function submit() {
    if (input.reportValidity()) choose(input.valueAsNumber - 1);
  }
  input.addEventListener('keydown', event => {
    if (event.key === 'Enter') { event.preventDefault(); submit(); }
  });
  search.append(label, button('Pokaż pole', submit));
  const description = el('p');
  description.setAttribute('aria-live', 'polite');
  const heading = el('strong');
  heading.dataset.moduleSelected = '';
  description.append(heading);
  const nodes = el('ul', undefined, 'mod-node-list');
  nodes.setAttribute('aria-label', 'Węzły pola i ich współrzędne w modelu');
  const links = groupLabel(el('div', undefined, 'mod-neighbors'), 'Sąsiedzi wzdłuż kolejnych boków');
  const controls = ['AB', 'BC', 'CA'].map(side => {
    const row = el('div');
    const neighbor = button('', () => choose(Number(neighbor.dataset.face)));
    neighbor.dataset.moduleEdge = side;
    row.append(el('span', 'Bok ' + side), neighbor);
    links.append(row);
    return neighbor;
  });
  box.append(search, description, button('Zobacz pole na bryle', reveal), el('p', 'Węzły · współrzędne X, Y, Z w cm'), nodes, links,
    el('p', 'Kąt zgięcia liczymy od ułożenia na płasko (0°). Obrys wskazuje wybrane pole także wtedy, gdy zasłania je ściana.', 'mod-hint'));
  const steps = new Map(plan.steps.map((step, index) => [step.group, (index + 1) + '. ' + step.label]));
  function update(index) {
    input.value = String(index + 1);
    heading.textContent = 'Pole ' + (index + 1) + ' · Widok ' + steps.get(plan.groups[index]);
    nodes.replaceChildren(...plan.faces[index].map((vertex, corner) => {
      const position = plan.vertices[vertex].map(value => number.format(value / 10)).join(' / ');
      const node = el('li');
      node.append(el('strong', 'ABC'[corner] + ' · W' + (vertex + 1)), el('span', position));
      return node;
    }));
    controls.forEach((neighbor, edge) => {
      const target = plan.neighbors[index][edge];
      neighbor.disabled = target < 0;
      neighbor.textContent = plan.extraTriangles ? 'Krawędź przy fragmencie pola, szwie lub otworze' : 'Wolny brzeg';
      if (target >= 0) {
        const face = plan.faces[index];
        const farId = plan.faces[target].find(vertex => !face.includes(vertex));
        const first = plan.vertices[face[(edge + 2) % 3]], second = plan.vertices[farId];
        // The two opposite tips are both one triangle altitude from the hinge.
        const span = Math.hypot(...first.map((value,k) => value-second[k]));
        const ratio = span / (Math.sqrt(3) * plan.side);
        const fold = ratio >= 1-1e-12 ? 0 : 2 * Math.acos(ratio) * 180/Math.PI;
        neighbor.textContent = 'Pole ' + (target + 1) + ' · ' + number.format(fold) + '°';
      }
      neighbor.dataset.face = String(target);
    });
  }
  return {box, update};
}

// Both this layer and meshView fit the same union of source and proposal.
function projector(width, height, frame, angles) {
  const cy = Math.cos(angles.yaw), sy = Math.sin(angles.yaw);
  const cp = Math.cos(angles.pitch), sp = Math.sin(angles.pitch);
  const p = frame.positions;
  let left = Infinity, right = -Infinity, top = -Infinity, bottom = Infinity;
  for (let i = 0; i < p.length; i += 3) {
    const u = p[i] * cy + p[i + 1] * sy;
    const v = p[i + 2] * cp - (-p[i] * sy + p[i + 1] * cy) * sp;
    left = Math.min(left, u); right = Math.max(right, u);
    bottom = Math.min(bottom, v); top = Math.max(top, v);
  }
  const scale = .9 * Math.min(width / Math.max(1e-9, right - left), height / Math.max(1e-9, top - bottom));
  return vertex => {
    const [x, y, z] = vertex.map((n, i) => (n - frame.centre[i]) * frame.scale);
    const depth = -x * sy + y * cy;
    return [width / 2 + (x * cy + y * sy - (left + right) / 2) * scale,
      height / 2 - (z * cp - depth * sp - (top + bottom) / 2) * scale, depth * cp + z * sp];
  };
}

function markFace(overlay, canvas, frame, vertices, angles) {
  const {width, height} = canvas.getBoundingClientRect();
  if (!width || !height) return;
  const points = vertices.map(projector(width, height, frame, angles));
  overlay.setAttribute('viewBox', '0 0 ' + width + ' ' + height);
  overlay.style.height = height + 'px';
  overlay.firstElementChild.setAttribute('points', points.map(([x, y]) => x + ',' + y).join(' '));
  const ring = overlay.lastElementChild;
  ring.setAttribute('cx', points.reduce((sum, p) => sum + p[0], 0) / 3);
  ring.setAttribute('cy', points.reduce((sum, p) => sum + p[1], 0) / 3);
}

// Pick the frontmost visible module. Face indices always refer to the full plan,
// including when the canvas displays just one group or an assembly stage.
function pickFace(x, y, rect, frame, angles, vertices, faces, indices) {
  const points = vertices.map(projector(rect.width, rect.height, frame, angles));
  let best = -1, bestDepth = -Infinity;
  for (const face of faces) {
    const [a, b, c] = face.map(i => points[i]);
    const abx = b[0] - a[0], aby = b[1] - a[1], acx = c[0] - a[0], acy = c[1] - a[1];
    const det = abx * acy - aby * acx;
    if (Math.abs(det) < 1e-8) continue;
    const v = ((x - a[0]) * acy - (y - a[1]) * acx) / det;
    const w = (abx * (y - a[1]) - aby * (x - a[0])) / det;
    if (v < 0 || w < 0 || v + w > 1) continue;
    const depth = (1 - v - w) * a[2] + v * b[2] + w * c[2];
    if (depth > bestDepth) { bestDepth = depth; best = indices.get(face); }
  }
  return best;
}

/** Mount an assembly schematic. Both meshes are in the same model coordinates (mm). */
export function showModulePlan(host, plan, source, onBack) {
  addStyle();
  const section = el('section', undefined, 'mod-plan');
  section.dataset.modulePlan = '';
  const title = el('h2', 'Siatka · bok pola ' + cm(plan.side ?? 300));
  title.tabIndex = -1;
  const heading = el('header', undefined, 'mod-heading');
  heading.append(title, button('Wróć do kształtu', onBack));
  section.append(heading, el('p', 'Siatka pokazuje kształt bryły. Pola nie uwzględniają grubości bloczka 75 mm ani połączeń. Kolejność widoków służy wyłącznie do oglądania modelu.', 'mod-hint'));
  const smooth = Array.isArray(plan.extraTriangles);
  if (smooth) {
    const box = el('div', undefined, 'mod-fit');
    box.dataset.moduleFit = '';
    box.append(el('strong', number.format(plan.faces.length) + ' pełnych trójkątów 30 cm · ' +
      number.format(plan.extraPieceCount) + ' fragmentów przy brzegach'), el('p',plan.fitSummary));
    section.append(box);
  } else if (plan.fit) {
    const fit = plan.fit, box = el('div', undefined, 'mod-fit');
    box.dataset.moduleFit = '';
    const errorSummary = el('strong','Największa zmierzona odchyłka od projektu: ' +
      cm(fit.previousMaxMM) + ' → ' + cm(fit.maxMM));
    const details = el('details');
    details.append(el('summary','Jak wybrano układ'),
      el('p','Liczba porównanych układów: ' + number.format(fit.candidates) +
        '. Wygrywa układ z najmniejszą maksymalną odchyłką. Przy remisie decyduje pierwiastek ze średniej kwadratów odchyłek (RMS).'),
      el('p',fit.metricLabel),
      el('p','RMS odchyłek: ' + cm(fit.previousRmsMM) + ' → ' + cm(fit.rmsMM) + '.'));
    if (fit.openingPolicy) details.append(el('p',fit.openingPolicy));
    const worst = fit.worstFeature || fit.regions?.find(region => Math.abs(region.maxMM-fit.maxMM)<1e-6)?.label;
    const caption = 'Układ początkowy → wybrana siatka 30 cm.';
    box.append(errorSummary,el('p',worst ? caption + ' Miejsce pomiaru: ' + worst + '.' : caption),details);
    section.append(box);
  }

  const stepFaces = new Map(plan.steps.map(step => [step.group, []]));
  const indices = new Map();
  plan.faces.forEach((face, i) => {
    stepFaces.get(plan.groups[i]).push(face);
    indices.set(face, i);
  });

  const trimsByGroup = new Map(plan.steps.map(step => [step.group, []]));
  const trimIds = new Map();
  plan.extraTriangles?.forEach((face, i) => {
    trimsByGroup.get(plan.extraGroups[i]).push(face);
    trimIds.set(face,plan.extraPieceIds[i]);
  });
  const modes = groupLabel(el('div', undefined, 'mod-modes'), 'Widok modelu');
  const single = button('Siatka', () => selectMode(false));
  const paired = button('Porównaj z bryłą', () => selectMode(true));
  single.dataset.moduleMode = 'assembly';
  paired.dataset.moduleMode = 'compare';
  modes.append(single, paired);
  let highlightCuts = false, drawJoints = true;
  if (smooth) {
    const joints = button('Linie podziału', () => {
      drawJoints = !drawJoints;
      joints.setAttribute('aria-pressed',String(drawJoints));
      assemblyView?.setEdges(drawJoints);
    });
    joints.setAttribute('aria-pressed','true');
    modes.append(joints);
    const toggle = button('Wyróżnij fragmenty brzegowe', () => {
      highlightCuts = !highlightCuts;
      toggle.setAttribute('aria-pressed',String(highlightCuts));
      assemblyView?.setHighlightCuts(highlightCuts);
    });
    toggle.setAttribute('aria-pressed','false');
    modes.append(toggle);
  }

  const stage = el('div', undefined, 'mod-stage');
  const before = el('figure');
  const after = el('figure');
  before.append(el('figcaption', 'Bryła wyjściowa'));
  const caption = el('figcaption', 'Siatka koncepcyjna');
  after.append(caption);
  stage.append(before, after);
  const stageBar = el('div', undefined, 'mod-stagebar');
  const instruction = plan.neighbors ? 'Przeciągnij bryłę, aby ją obrócić. Dotknij trójkąta, aby zobaczyć sąsiednie pola.' : 'Przeciągnij bryłę, aby ją obrócić.';
  stageBar.append(modes, el('span', instruction, 'mod-hint'));

  const stages = el('section', undefined, 'mod-steps');
  const select = el('select');
  select.dataset.moduleStep = '';
  select.add(new Option('Cały model', '-1'));
  plan.steps.forEach((step, index) => select.add(new Option((index + 1) + '. ' + step.label, String(index))));
  const menuLabel = el('label', 'Część modelu');
  menuLabel.append(select);
  const prev = button('Poprzedni', () => setStep(stepIndex - 1));
  const next = button('Rozpocznij', () => setStep(stepIndex + 1));
  const nav = el('div', undefined, 'mod-nav');
  nav.append(menuLabel, prev, next);
  const isolate = el('input');
  isolate.type = 'checkbox';
  const isolateLabel = el('label', undefined, 'mod-isolate');
  isolateLabel.append(isolate, document.createTextNode('Pokaż tylko tę część'));
  const counts = el('strong');
  counts.dataset.moduleCount = '';
  const detail = el('p');
  const description = el('div', undefined, 'mod-info');
  description.setAttribute('aria-live', 'polite');
  description.append(counts, detail);
  stages.append(nav, description, isolateLabel);
  const lookup = plan.neighbors ? moduleLookup(plan, showFace, () => {
    const canvas = after.querySelector('canvas');
    canvas?.scrollIntoView({block: 'center', inline: 'nearest'});
    canvas?.focus({preventScroll: true});
  }) : null;
  section.append(stageBar, stage, stages);
  if (lookup) section.append(lookup.box);
  section.append(dimensions(plan.changes));
  if (plan.notes?.length) {
    const notes = el('ul', undefined, 'mod-notes');
    plan.notes.forEach(text => notes.append(el('li', text)));
    section.append(notes);
  }
  const note = el('p', 'To studium podziału powierzchni. Bok pola i prześwity mierzymy między węzłami. Rzeczywiste światło otworów zależy od zastosowanych paneli i połączeń.', 'mod-hint');
  const mechanism = el('a', 'Zobacz bloczek 300 mm i podział boku 150 + 150 mm ↗');
  mechanism.href = new URL('../../../#naroza', import.meta.url).href;
  mechanism.target = '_blank';
  mechanism.rel = 'noopener';
  note.append(' ', mechanism);
  section.append(note);
  host.append(section);

  const frame = comparisonFrame(source, plan);
  let stepIndex = -1;
  let originalView, assemblyView;
  let angles = {yaw: -2.48, pitch: .53};
  let faceIndex = 0;
  let markerFrame = 0;
  const svgNS = 'http://www.w3.org/2000/svg';
  const marker = document.createElementNS(svgNS, 'svg');
  marker.setAttribute('class', 'mod-marker');
  marker.setAttribute('aria-hidden', 'true');
  marker.style.display = 'none';
  marker.append(document.createElementNS(svgNS, 'polygon'), document.createElementNS(svgNS, 'circle'));
  marker.lastElementChild.setAttribute('r', '8');
  const badge = el('span', undefined, 'mod-face-id');
  badge.hidden = true;
  after.append(marker, badge);
  function updateMarker() {
    cancelAnimationFrame(markerFrame);
    marker.style.display = lookup?.box.open ? 'block' : 'none';
    badge.hidden = !lookup?.box.open;
    badge.textContent = 'Pole ' + (faceIndex + 1);
    if (lookup?.box.open) {
      markerFrame = requestAnimationFrame(() => {
        const canvas = after.querySelector('canvas');
        if (canvas) markFace(marker, canvas, frame, plan.faces[faceIndex].map(i => plan.vertices[i]), angles);
      });
    }
  }
  const resize = new ResizeObserver(updateMarker);
  resize.observe(after);
  function showFace(index) {
    faceIndex = index;
    const targetStep = plan.steps.findIndex(step => step.group === plan.groups[index]);
    if (stepIndex >= 0 && (targetStep > stepIndex || (isolate.checked && targetStep !== stepIndex))) setStep(-1);
    lookup.update(index);
    updateMarker();
  }
  lookup?.box.addEventListener('toggle', () => showFace(faceIndex));
  function synchronize(yaw, pitch) {
    angles = {yaw, pitch};
    originalView?.setAngles(yaw, pitch);
    assemblyView?.setAngles(yaw, pitch);
    updateMarker();
  }

  function draw(figure, geometry, original) {
    const canvas = el('canvas');
    canvas.tabIndex = 0;
    canvas.setAttribute('role', 'img');
    canvas.setAttribute('aria-label', (original ? 'Bryła wyjściowa' : caption.textContent) + '. Przeciągnij lub użyj strzałek, aby obrócić.');
    canvas.dataset.moduleCanvas = original ? 'source' : 'assembly';
    figure.querySelector('canvas')?.remove();
    figure.querySelector('[data-render-error]')?.remove();
    figure.append(canvas);
    try {
      const view = meshView(canvas, geometry, {frame, ...angles, source: original, edges: !original && drawJoints, onRotate: synchronize,
        panelFinish: smooth && !original, highlightCuts});
      if (lookup && !original) {
        let start = null;
        canvas.addEventListener('pointerdown', event => {
          start = event.isPrimary && event.button === 0 ? [event.clientX, event.clientY] : null;
        });
        canvas.addEventListener('pointermove', event => {
          if (start && Math.hypot(event.clientX - start[0], event.clientY - start[1]) > 5) start = null;
        });
        canvas.addEventListener('pointercancel', () => { start = null; });
        canvas.addEventListener('pointerup', event => {
          if (!start || !event.isPrimary) return;
          start = null;
          const rect = canvas.getBoundingClientRect();
          const index = pickFace(event.clientX - rect.x, event.clientY - rect.y, rect, frame, angles, plan.vertices, geometry.faces, indices);
          if (index >= 0) { lookup.box.open = true; showFace(index); }
        });
      }
      return view;
    } catch (error) {
      canvas.remove();
      const feedback = el('p', 'Podgląd 3D jest niedostępny. ' + error.message);
      feedback.dataset.renderError = '';
      figure.append(feedback);
    }
  }
  function selectMode(compare) {
    section.dataset.moduleMode = compare ? 'compare' : 'assembly';
    before.hidden = !compare;
    single.setAttribute('aria-pressed', String(!compare));
    paired.setAttribute('aria-pressed', String(compare));
    if (compare && !originalView) originalView = draw(before, source, true);
  }
  function setStep(index) {
    stepIndex = Math.max(-1, Math.min(index, plan.steps.length - 1));
    select.value = String(stepIndex);
    const step = plan.steps[stepIndex];
    section.dataset.moduleStep = step?.group ?? 'all';
    isolateLabel.hidden = !step;
    prev.disabled = stepIndex < 0;
    next.disabled = stepIndex === plan.steps.length - 1;
    next.textContent = step ? 'Następny' : 'Rozpocznij';
    const total = plan.faces.length;
    let displayed = plan.faces;
    let trims = plan.extraTriangles ?? [];
    if (step) {
      const currentFaces = stepFaces.get(step.group);
      const throughStep = plan.steps.slice(0, stepIndex + 1).flatMap(s => stepFaces.get(s.group));
      displayed = isolate.checked ? currentFaces : throughStep;
      counts.textContent = 'Pola w tej części · ' + number.format(currentFaces.length) + ' · Łącznie ' +
        number.format(throughStep.length) + ' z ' + number.format(total) + ' pól';
      if (smooth) {
        trims = isolate.checked ? trimsByGroup.get(step.group) :
          plan.steps.slice(0,stepIndex+1).flatMap(s => trimsByGroup.get(s.group));
        counts.textContent = 'Widoczne pełne pola: ' + number.format(displayed.length) + ' z ' + number.format(total) +
          ' · Fragmenty brzegowe: ' + number.format(new Set(trims.map(face => trimIds.get(face))).size) + ' z ' + number.format(plan.extraPieceCount);
      }
      detail.textContent = step.detail;
      caption.textContent = (isolate.checked ? 'Widok ' : 'Widoki do ') + (stepIndex + 1) + ' · ' + step.label;
    } else {
      counts.textContent = 'Liczba trójkątów równobocznych · ' + number.format(total);
      detail.textContent = '';
      caption.textContent = 'Siatka koncepcyjna';
    }
    after.dataset.visibleFaces = String(displayed.length);
    assemblyView?.destroy();
    const geometry = smooth ? {vertices:plan.vertices, faces:displayed.concat(trims), fullCount:displayed.length,
      trimIds:trims.map(face => trimIds.get(face))} : {vertices:plan.vertices,faces:displayed};
    assemblyView = draw(after, geometry, false);
    if (step && lookup && stepFaces.get(step.group).length) faceIndex = plan.groups.indexOf(step.group);
    lookup?.update(faceIndex);
    updateMarker();
  }
  select.addEventListener('change', () => setStep(Number(select.value)));
  isolate.addEventListener('change', () => setStep(stepIndex));
  selectMode(false);
  setStep(-1);
  title.focus({preventScroll: true});
  return () => {
    originalView?.destroy();
    assemblyView?.destroy();
    resize.disconnect();
    cancelAnimationFrame(markerFrame);
    section.remove();
  };
}
