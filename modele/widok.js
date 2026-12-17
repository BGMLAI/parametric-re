const model = document.querySelector('model-viewer');
const reset = document.querySelector('#reset');
const state = document.querySelector('#loading');
const turntable = document.querySelector('#turntable');
const angle = document.querySelector('#azymut');
const startOrbit = model.getAttribute('camera-orbit');
const degrees = value => value * 180 / Math.PI;

function turn(value) {
  const orbit = model.getCameraOrbit();
  model.cameraOrbit = value + 'deg ' + degrees(orbit.phi) + 'deg ' + orbit.radius + 'm';
}
function syncAngle() {
  if (!model.loaded) return;
  angle.value = Math.round(degrees(model.getCameraOrbit().theta) + 360) % 360;
}
function ready() {
  if (!model.loaded || !model.model) return;
  state.hidden = true;
  reset.hidden = false;
  turntable.hidden = false;
  syncAngle();
}
model.addEventListener('load', ready);
model.addEventListener('camera-change', syncAngle);
model.addEventListener('error', () => {
  state.hidden = false;
  state.textContent = 'Widok 3D jest niedostępny. Poniżej możesz otworzyć wizualizację lub pobrać model.';
  reset.hidden = turntable.hidden = true;
  model.showPoster?.();
});
angle.addEventListener('input', () => turn(Number(angle.value)));
for (const b of turntable.querySelectorAll('button')) {
  b.addEventListener('click', () => turn(degrees(model.getCameraOrbit().theta) + Number(b.dataset.turn)));
}
reset.addEventListener('click', () => {
  model.cameraOrbit = startOrbit;
  model.cameraTarget = 'auto auto auto';
  model.fieldOfView = 'auto';
  model.jumpCameraToGoal();
  syncAngle();
});
if (model.loaded) ready();
