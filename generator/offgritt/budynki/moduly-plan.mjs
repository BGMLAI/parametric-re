import {smoothHallModules} from './moduly-hala-gladka.mjs?v=luk-2';
import {smoothPavilionModules} from './moduly-pawilon-gladki.mjs';
import {hallModules} from './moduly-hala.mjs?v=powloki-3';
import {pavilionModules} from './moduly-pawilon.mjs?v=powloki-3';

const shapes = new Map([
  ['hala-kolebkowa', hallModules],
  ['pawilon-z-dziedzincem', pavilionModules],
]);

const edgeId = (a,b) => a < b ? a + '/' + b : b + '/' + a;
const topologyError = () => Error('Proponowany układ nie tworzy ciągłej powłoki. Zmień wymiary budynku.');

function connectPanels(plan, side, hasTrims) {
  const {vertices,faces,groups,steps} = plan;
  const stepIds = new Set(steps.map(s => s.group));
  const neighbors = faces.map(() => [-1,-1,-1]);
  const edges = new Map(), triangles = new Set();
  let maxEdgeErrorMM = 0;
  if (!faces.length || groups.length !== faces.length) throw topologyError();
  for (const [i,face] of faces.entries()) {
    const key = [...face].sort((a,b) => a-b).join('/');
    if (face.length !== 3 || new Set(face).size !== 3 || triangles.has(key) || !stepIds.has(groups[i])) throw topologyError();
    triangles.add(key);
    for (let k=0;k<3;k++) {
      const a=face[k], b=face[(k+1)%3];
      const p=vertices[a], q=vertices[b];
      if (!p || !q) throw topologyError();
      const error = Math.abs(Math.hypot(p[0]-q[0],p[1]-q[1],p[2]-q[2]) - side);
      if (!Number.isFinite(error) || error > 0.0001) throw Error('Co najmniej jeden bok pola różni się od 300 mm. Zmień wymiary i przelicz układ.');
      maxEdgeErrorMM = Math.max(maxEdgeErrorMM,error);
      const id=edgeId(a,b), first=edges.get(id);
      if (!first) { edges.set(id,{i,k}); continue; }
      if (neighbors[first.i][first.k] !== -1) throw topologyError();
      neighbors[i][k] = first.i;
      neighbors[first.i][first.k] = i;
    }
  }
  if (hasTrims) {
    // At a cut or a dihedral seam a full side can meet several shorter edges.
    // Neighbours here describe full side-to-side connections between stock panels.
    if (plan.extraTriangles.length !== plan.extraGroups.length ||
        plan.extraTriangles.length !== plan.extraPieceIds.length ||
        new Set(plan.extraPieceIds).size !== plan.extraPieceCount) throw topologyError();
    for (const [i,face] of plan.extraTriangles.entries()) {
      if (!stepIds.has(plan.extraGroups[i]) || face.length !== 3 || new Set(face).size !== 3 ||
          face.some(v => !vertices[v]?.every(Number.isFinite))) throw topologyError();
      const id = [...face].sort((a,b) => a-b).join('/');
      if (triangles.has(id)) throw topologyError();
      triangles.add(id);
    }
    return {neighbors,maxEdgeErrorMM};
  }
  const boundaryDegrees = new Map();
  for (const {i,k} of edges.values()) {
    if (neighbors[i][k] !== -1) continue;
    for (const v of [faces[i][k],faces[i][(k+1)%3]]) boundaryDegrees.set(v,(boundaryDegrees.get(v) ?? 0)+1);
  }
  if ([...boundaryDegrees.values()].some(n => n !== 2)) throw topologyError();
  const visited = new Set([0]), queue = [0];
  for (let pos=0;pos<queue.length;pos++) {
    for (const next of neighbors[queue[pos]]) {
      if (next === -1 || visited.has(next)) continue;
      visited.add(next);queue.push(next);
    }
  }
  if (visited.size !== faces.length) throw topologyError();
  return {neighbors,maxEdgeErrorMM};
}

export function buildModulePlan({id,state,fit=true,method},side) {
  const generate = shapes.get(id);
  if (!generate || side !== 300) throw Error('Ten układ wymaga hali kolebkowej lub pawilonu z dziedzińcem i modułu 30 cm.');
  const smooth = fit && method !== 'building-fit-v2';
  const smoothBuilder = id === 'hala-kolebkowa' ? smoothHallModules : smoothPavilionModules;
  const plan = smooth ? smoothBuilder(state,side) : generate(state,side,{fit});
  if (!plan) throw Error('Brak rozwiązania modułowego dla tych zmian bryły.');
  return {...plan,...connectPanels(plan,side,smooth),method:smooth?'building-skin-v3':fit?'building-fit-v2':'building-modules-v1',side,sideMM:side};
}
