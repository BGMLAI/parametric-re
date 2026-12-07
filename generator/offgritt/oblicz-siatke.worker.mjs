import {generateFixedTriangles} from "./siatka-rownoboczna.mjs";

self.onmessage = async ({data}) => {
  try {
    const result = await generateFixedTriangles(data.surface, data.sideMM);
    self.postMessage({result});
  } catch (error) {
    self.postMessage({error: error instanceof Error ? error.message : "Nie udało się obliczyć siatki."});
  }
};
