const model = document.querySelector('model-viewer');
const reset = document.querySelector('#reset');
const state = document.querySelector('#loading');
const turntable = document.querySelector('#turntable');
const angle = document.querySelector('#azymut');
const cutBox = document.querySelector('#cuts');
const startOrbit = model.getAttribute('camera-orbit');
let cutMaterials = [];
const degrees = value => value * 180 / Math.PI;
function turn(value) {
  const orbit = model.getCameraOrbit();
  model.cameraOrbit = value + 'deg ' + degrees(orbit.phi) + 'deg ' + orbit.radius + 'm';
}
async function ready() {
  state.hidden = true;
  reset.hidden = false;
  turntable.hidden = false;
  if (cutBox) {
    const entries = model.model.materials.filter(m => /docink/i.test(m.name));
    await Promise.all(entries.map(m => m.ensureLoaded()));
    cutMaterials = entries.map(m => {
      const material = m.pbrMetallicRoughness;
      return [material, Array.from(material.baseColorFactor)];
    });
    if (cutMaterials.length) {
      cutBox.parentElement.hidden = false;
      cutBox.onchange = () => {
        for (const [material,color] of cutMaterials) material.setBaseColorFactor(cutBox.checked ? [1,.19,.02,1] : color);
      };
      if (location.hash === '#dociecia') { cutBox.checked = true; cutBox.onchange(); }
    }
  }
  angle.value = Math.round((degrees(model.getCameraOrbit().theta) + 360) % 360);
}
model.addEventListener('load', ready);
if (model.loaded) ready();
model.addEventListener('camera-change', () => {
  angle.value = Math.round((degrees(model.getCameraOrbit().theta) + 360) % 360);
});
angle.addEventListener('input', () => turn(Number(angle.value)));
for (const b of turntable.querySelectorAll('button')) {
  b.addEventListener('click', () => turn(degrees(model.getCameraOrbit().theta) + Number(b.dataset.turn)));
}
model.addEventListener('error', () => {
  state.hidden = false;
  state.textContent = 'Widok 3D jest niedostępny. Poniżej możesz otworzyć wizualizację lub pobrać model.';
  reset.hidden = turntable.hidden = true;
  model.showPoster?.();
});
reset.addEventListener('click', () => {
  model.cameraOrbit = startOrbit;
  model.cameraTarget = 'auto auto auto';
  model.fieldOfView = 'auto';
  model.jumpCameraToGoal();
});
