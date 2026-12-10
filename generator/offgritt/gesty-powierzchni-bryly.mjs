import {addVisibleStroke,installStrokeInteraction} from "./budynki/linie-gest.mjs?v=rada-20261210";

// The same eight corner controls define six editable faces on the cube and six
// curved patches on the sphere. All positions are in the native parameter space.
const axes = [0, 1, 2];
const signs = [-1, 1];
const corners = Array.from({length: 8}, (_, id) => axes.map(axis => id & (1 << axis) ? 1 : -1));
const edges = [];
for (let start = 0; start < corners.length; start++) {
  for (const axis of axes) {
    if (!(start & (1 << axis))) edges.push([start, start | (1 << axis)]);
  }
}
const faces = axes.map(axis => signs.map(side =>
  corners.map((corner, id) => corner[axis] === side ? id : -1).filter(id => id >= 0)
));
const edgeSamples = edges.map(([a, b]) => Array.from({length: 25}, (_, step) => {
  const pos = corners[a].map((value, k) => value + (corners[b][k] - value) * step / 24);
  const length = Math.hypot(...pos);
  return pos.map(value => value / length);
}));

export function offsetSurface(state, direction, result) {
  const offsets = state.surfaceOffsets;
  if (!offsets) return result;
  const largest = Math.max(...direction.map(Math.abs));
  const units = direction.map(value => (value / largest + 1) / 2);
  for (let id = 0; id < 8; id++) {
    const offset = offsets[id];
    if (!offset) continue;
    const weight = (id & 1 ? units[0] : 1 - units[0]) *
      (id & 2 ? units[1] : 1 - units[1]) * (id & 4 ? units[2] : 1 - units[2]);
    for (const k of axes) result[k] += weight * offset[k];
  }
  return result;
}

export function moveSurface(state, before, target, delta) {
  const next = Object.assign({}, before.surfaceOffsets);
  const selected = new Set(target.corners);
  const mirrorAxis = ["x","y","z"].indexOf(state.symmetry);
  const translated = (id, reflected) => axes.map(k => {
    const start = before.surfaceOffsets?.[id]?.[k] || 0;
    if (k !== mirrorAxis) return start + delta[k];
    if (selected.has(id ^ (1 << k)) && selected.has(id)) return start;
    return start + (reflected ? -delta[k] : delta[k]);
  });
  for (const id of selected) {
    next[id] = translated(id, false);
    if (mirrorAxis >= 0) {
      const other = id ^ (1 << mirrorAxis);
      if (!selected.has(other)) next[other] = translated(other, true);
    }
  }
  state.surfaceOffsets = next;
}

function screenDistance(x, y, a, b) {
  const dx = b.x - a.x, dy = b.y - a.y;
  const t = Math.max(0, Math.min(1, ((x-a.x)*dx + (y-a.y)*dy) / (dx*dx + dy*dy || 1)));
  return Math.hypot(x-a.x-t*dx, y-a.y-t*dy);
}

export const formHint = "Przeciągnij krawędź lub wnętrze pola. Przeciągnięcie tła obraca widok.";
export const pointHint = "Przeciągnij punkt, aby zmienić narożnik lub fragment linii.";

// The owner of a rendered mesh supplies its transform and clipping functions.
// Keep the guide geometry disposable and separate from the exported shell mesh.
export function createSurfaceGuide({scene, camera, canvas, makeLines, getState, position, clip, shell, handleMaterial}) {
  const lines = makeLines();
  scene.add(lines);
  const segments = [];
  let active = true, clearStroke;
  const decorate = line => addVisibleStroke(line,lines,shell,handleMaterial);
  function refresh(visible) {
    active = visible;
    lines.visible = visible;
    if (!visible) return;
    const state = getState(), all = [];
    segments.length = 0;
    for (const samples of edgeSamples) {
      let raw = [], previous = null;
      for (const direction of samples) {
        const world = position(direction);
        if (world && previous) raw.push(...previous.toArray(), ...world.toArray());
        previous = world;
      }
      raw = clip(raw, state);
      segments.push(raw);
      for (const v of raw) all.push(v);
    }
    const coords = lines.geometry.getAttribute("position");
    if (coords && coords.array.length === all.length) {
      coords.array.set(all);
      coords.needsUpdate = true;
    } else {
      lines.geometry.setAttribute("position", lines.userData.makeAttribute(all));
    }
    lines.geometry.computeBoundingSphere();
    clearStroke?.();
    clearStroke=decorate(lines);
  }

  function pick(direction, event) {
    if (!direction || !active) return null;
    const largest = Math.max(...direction.map(Math.abs));
    const axis = direction.findIndex(value => Math.abs(value) === largest);
    const members = faces[axis][direction[axis] > 0 ? 1 : 0];
    const rect = canvas.getBoundingClientRect();
    const x = event.clientX - rect.left, y = event.clientY - rect.top;
    const vector = camera.position.clone();
    const project = (raw, i) => {
      vector.fromArray(raw, i).project(camera);
      return {x:(1+vector.x)*rect.width/2, y:(1-vector.y)*rect.height/2};
    };
    let best = event.pointerType === "touch" ? 22 : 10, nearest = -1;
    for (let e = 0; e < edges.length; e++) {
      if (!edges[e].every(id => members.includes(id))) continue;
      const raw = segments[e];
      for (let i = 0; i < raw.length; i += 6) {
        const distance = screenDistance(x, y, project(raw,i), project(raw,i+3));
        if (distance < best) { best = distance; nearest = e; }
      }
    }
    return nearest >= 0 ? {role:"edge", corners:edges[nearest]} : {role:"face", corners:members};
  }
  function dispose() {
    scene.remove(lines);
    lines.geometry.dispose();
    lines.material.dispose();
  }
  return {refresh, pick, dispose, decorate};
}

export function installRoundedStroke(dialog, status, adapter) {
  const view = dialog.spherePreview;
  const {canvas} = view;
  canvas.parentElement.style.position = 'relative';
  const createAnchor = direction => ({direction, offset:[0,0,0]});
  installStrokeInteraction(dialog, canvas, status, {
    drawing:adapter.drawing,
    action:adapter.action,
    guideHint:()=> 'Chwyć niebieską linię, aby zmienić kształt. Pomarańczowy uchwyt zmienia wymiar.',
    editing:adapter.editing,
    pointMode:adapter.pointMode,
    lines:() => dialog.sphereState?.lines,
    sample:adapter.sample,
    anchor:createAnchor,
    single(event) {
      const direction = adapter.sample(event);
      if (direction) adapter.addPoint(createAnchor(direction));
    },
    commit:adapter.commit,
    render:adapter.render,
    hit(event) {
      const direction = adapter.sample(event);
      const curveHit = adapter.hitStroke(event);
      const edge = direction && adapter.guide.pick(direction,event)?.role === 'edge';
      return {curveHit, handleHit:edge || adapter.hitHandle()};
    }
  });
}

// Compare the pointer to the centerline in screen pixels and check visibility
// along the ray through that centerline, including where the shell is clipped.
export function hitRoundedStroke(ray, curves, shell, camera, canvas, event) {
  if (!curves.length) return null;
  const box=canvas.getBoundingClientRect();
  if (!shell.geometry.boundingSphere) shell.geometry.computeBoundingSphere();
  const bounds=shell.geometry.boundingSphere;
  const margin=event.pointerType==='touch' ? 22 : 10;
  const depth=camera.position.distanceTo(bounds.center)+bounds.radius;
  const prior=ray.params.Line.threshold;
  ray.params.Line.threshold=margin*2*Math.tan(camera.fov*Math.PI/360)*depth/box.height;
  const hits=ray.intersectObjects(curves,false);
  ray.params.Line.threshold=prior;
  const saved=ray.ray.clone();
  let best=null, nearest=margin;
  for (const hit of hits) {
    const screen=hit.point.clone().project(camera);
    const dist=Math.hypot(box.left+(1+screen.x)*box.width/2-event.clientX,
      box.top+(1-screen.y)*box.height/2-event.clientY);
    if (dist>nearest) continue;
    ray.setFromCamera(screen,camera);
    const surface=ray.intersectObject(shell)[0];
    const distance=hit.point.distanceTo(ray.ray.origin);
    if (!surface || distance<=surface.distance+.12) {best=hit; nearest=dist;}
  }
  ray.ray.copy(saved);
  return best;
}
