const versions = {
  "ogrod-pet.webp": "6744022204",
  "ogrod-pet-skos.webp": "9f0b37e5f2",
  "ogrod-tektura.webp": "929fc33d3c",
  "ogrod-tektura-skos.webp": "1b5d90cc1c",
  "dom-pet.webp": "10d77b0443",
  "dom-pet-skos.webp": "d57dd53920",
  "dom-tektura.webp": "167ac2a4e5",
  "dom-tektura-skos.webp": "35fe8c518d"
};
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
  const file = direction+'-'+material+(tilted ? '-skos' : '')+'.webp';
  image.src = new URL('./'+file+'?v='+versions[file], import.meta.url).href;
  image.alt = (garden ? 'Widok na ogród' : 'Widok do wnętrza domu') + (tilted ? ' pod kątem' : ' na wprost') +
    (card ? ' przez cztery arkusze PET w tekturowej ramie.' : ' przez przezroczyste bloczki i ich zaokrąglone krawędzie.');
  view.setAttribute('aria-busy','true');
  try {
    await image.decode();
    if (generation !== current) return;
    view.src = image.src;
    view.alt = image.alt;
    status.textContent = (garden ? 'Z domu na ogród. ' : 'Z ogrodu do domu. ') +
      (card
        ? (tilted ? 'Spójrz na boczną krawędź ramy. Pod kątem widać jej głębokość i stopnie, na których opierają się cztery arkusze PET.' : 'Cztery przezroczyste arkusze PET są wklejone w tekturową ramę. Otwór rozszerza się po obu stronach.')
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
