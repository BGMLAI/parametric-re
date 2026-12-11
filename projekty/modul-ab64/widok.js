const viewer = document.querySelector('#ab64-viewer');
const playback = document.querySelector('#play');
const status = document.querySelector('#model-status');
const tabs = [...document.querySelectorAll('[data-view]')];
const views = {
  motion: ['ab64-ruch.glb', 'Sześć trójkątów A/B w układzie płaskim i podczas zginania.', '30deg 42deg auto'],
  contact: ['ab64-styk.glb', 'Sześć trójkątów A/B w zmierzonej pozycji pierwszego styku.', '30deg 42deg auto'],
  parts: ['ab64-typy.glb', 'Osobne moduły A i B pokazujące wypukłe boki, naroże i wklęsłe gniazda.', '35deg 55deg auto']
};
let mode = 'motion';

function syncPlayback() {
  const canPlay = mode === 'motion' && viewer.loaded && viewer.availableAnimations.length > 0;
  playback.disabled = !canPlay;
  playback.textContent = canPlay && !viewer.paused ? 'Wstrzymaj zginanie' : 'Odtwórz zginanie';
}

function selectView(next) {
  if (next === mode) return;
  viewer.pause();
  mode = next;
  const [src, alt, orbit] = views[mode];
  viewer.setAttribute('alt', alt);
  viewer.setAttribute('camera-orbit', orbit);
  viewer.setAttribute('src', src);
  for (const tab of tabs) tab.setAttribute('aria-pressed', String(tab.dataset.view === mode));
  playback.disabled = true;
  playback.textContent = 'Odtwórz zginanie';
  status.textContent = 'Ładowanie modelu 3D…';
}

for (const tab of tabs) tab.addEventListener('click', () => selectView(tab.dataset.view));
document.querySelector('[data-jump]').addEventListener('click', () => {
  selectView('parts');
  document.querySelector('[data-view="parts"]').focus();
  document.querySelector('#model').scrollIntoView();
});

viewer.addEventListener('load', () => {
  status.textContent = '';
  syncPlayback();
});
viewer.addEventListener('error', () => {
  status.textContent = 'Podgląd 3D jest niedostępny. Zobacz animację lub pobierz model niżej.';
  playback.disabled = true;
});
viewer.addEventListener('finished', syncPlayback);

playback.addEventListener('click', () => {
  if (viewer.paused) viewer.play();
  else viewer.pause();
  syncPlayback();
});
