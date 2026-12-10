import {meshView} from '../podglad-siatki.mjs';

// Read the meshes that were committed to the CAD document, including tube walls.
// The preview has its own camera and does not change the document.
function documentSurface(editor) {
  const vertices = [], faces = [];
  for (const node of editor.doc.nodes) {
    if (node.hidden) continue;
    const mesh = editor.meshes.get(node.id);
    const positions = mesh?.geometry?.getAttribute('position');
    if (!positions || mesh.visible === false) continue;
    mesh.updateWorldMatrix(true, false);
    const start = vertices.length;
    const point = mesh.position.clone();
    for (let i=0; i<positions.count; i++) {
      point.fromBufferAttribute(positions,i).applyMatrix4(mesh.matrixWorld);
      vertices.push(point.toArray());
    }
    const index = mesh.geometry.index;
    const count = index?.count ?? positions.count;
    for (let i=0; i+2<count; i+=3) {
      faces.push(index ? [start+index.getX(i),start+index.getX(i+1),start+index.getX(i+2)]
                       : [start+i,start+i+1,start+i+2]);
    }
  }
  return {vertices,faces};
}

export function previewDocument(host, editor) {
  const surface = documentSurface(editor);
  if (!surface.faces.length) return null;
  const canvas = document.createElement('canvas');
  canvas.dataset.committedShape='';
  canvas.tabIndex = 0;
  canvas.setAttribute('role','img');
  canvas.setAttribute('aria-label','Zastosowany projekt 3D. Przeciągnij lub użyj strzałek, aby go obrócić.');
  canvas.addEventListener('dabble-longpress', event=>event.preventDefault());
  host.prepend(canvas);
  try {
    const view=meshView(canvas,surface,{source:true});
    return () => { view.destroy(); canvas.remove(); };
  } catch (error) {
    canvas.remove();
    throw error;
  }
}
