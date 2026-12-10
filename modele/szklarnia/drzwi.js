const model = document.querySelector('model-viewer');
const button = document.querySelector('#przesun-drzwi');
let opened = false;
let frame = 0;

function enableDoor() {
  if (!model.availableAnimations.includes('Drzwi unoszone')) return;
  model.animationName = 'Drzwi unoszone';
  model.pause();
  button.hidden = false;
  button.setAttribute('aria-expanded', 'false');
}

button.addEventListener('click', () => {
  cancelAnimationFrame(frame);
  opened = !opened;
  button.setAttribute('aria-expanded', String(opened));
  button.textContent = opened ? 'Zamknij drzwi' : 'Otwórz drzwi';
  const start = model.currentTime;
  const end = opened ? model.duration - .001 : 0;
  const distance = Math.abs(end - start);
  const timestamp = performance.now();
  function animateDoor(now) {
    const fraction = Math.min(1, (now - timestamp) / Math.max(1, distance * 1000));
    model.currentTime = start + (end - start) * fraction;
    if (fraction < 1) frame = requestAnimationFrame(animateDoor);
  }
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) model.currentTime = end;
  else frame = requestAnimationFrame(animateDoor);
});
model.addEventListener('load', enableDoor);
if (model.loaded) enableDoor();
