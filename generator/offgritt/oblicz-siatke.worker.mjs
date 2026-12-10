import {generateFixedTriangles} from "./siatka-rownoboczna.mjs";

self.onmessage = async ({data}) => {
  try {
    const result = data.building
      ? (await import('./budynki/moduly-plan.mjs?v=powloki-3')).buildModulePlan(data.building, data.sideMM)
      : await generateFixedTriangles(data.surface, data.sideMM);
    self.postMessage({result});
  } catch (error) {
    self.postMessage({error: error instanceof Error ? error.message : "Nie udało się obliczyć siatki."});
  }
};
