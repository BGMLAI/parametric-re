const section = document.querySelector('#okna');
const controls = section.querySelector('.okna-wybor');
const view = section.querySelector('#widok-okna');
const status = section.querySelector('#okna-podpis');
let generation = 0;
async function showWindow(){
  const current = ++generation;
  const {material, direction, angle} = Object.fromEntries(new FormData(controls));
  const card = material === 'tektura';
  const garden = direction === 'ogrod';
  const tilted = angle === 'skos';
  const image = new Image();
  image.src = new URL('./'+direction+'-'+material+(tilted ? '-skos' : '')+'.webp', import.meta.url).href;
  image.alt = (garden ? 'Widok na ogród' : 'Widok do wnętrza domu') + (tilted ? ' pod kątem' : ' na wprost') +
    (card ? ' przez trójkątne okna w tekturowej ramie.' : ' przez przezroczyste bloczki i ich zaokrąglone krawędzie.');
  view.setAttribute('aria-busy','true');
  try {
    await image.decode();
    if (generation !== current) return;
    view.src = image.src;
    view.alt = image.alt;
    status.textContent = (garden ? 'Z domu na ogród. ' : 'Z ogrodu do domu. ') +
      (card
        ? (tilted ? 'Pod kątem widać, ile widoku zasłania głęboka krawędź ramy.' : 'Przez środek każdego trójkąta patrzysz przez dwa arkusze. Między nimi widać tekturową ramę.')
        : (tilted ? 'Na obłych łączeniach obraz się załamuje. Przesunięcie głowy zmienia też odbicia.' : 'Światło przechodzi także przez krawędzie bloczków. Przy ich połączeniach obraz się załamuje.'));
  } catch {
    if (generation === current) status.textContent = 'Nie udało się wczytać wybranego widoku. Wybierz inne ujęcie lub odśwież stronę.';
  } finally {
    if (generation === current) view.removeAttribute('aria-busy');
  }
}
controls.hidden = false;
controls.addEventListener('change',showWindow);
controls.addEventListener('submit',e=>e.preventDefault());
window.addEventListener('pageshow',()=>{ if (generation || controls.querySelector('input:checked:not([checked])')) showWindow(); });
