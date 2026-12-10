const chips = [...document.querySelectorAll('.chip')];
const photo = document.querySelector('.plate-texture');
const sampleName = document.getElementById('plate-name');
const caption = document.getElementById('plate-caption');
const dialog = document.getElementById('powiekszenie');
const largePhoto = document.getElementById('lightbox-photo');
const largeName = document.getElementById('lightbox-name');
const largeCredit = document.getElementById('lightbox-credit');

const facade = document.getElementById('lightbox-facade');

function showDetail(image, title, source, sample) {
  facade.hidden = !sample?.dataset.facade;
  if (!facade.hidden) {
    facade.href = '../../index.html#' + sample.dataset.facade;
    facade.textContent = sample.dataset.facadeLabel + ' ↗';
  } else {
    facade.removeAttribute('href');
    facade.textContent = '';
  }
  largePhoto.src = image.currentSrc || image.src;
  largePhoto.alt = image.alt;
  largeName.textContent = title;
  largeCredit.textContent = source;
  dialog.showModal();
  document.getElementById('close').focus();
}

function selectSample(button) {
  const img = button.querySelector('img');
  const name = button.querySelector('span').textContent;
  chips.forEach(chip => chip.setAttribute('aria-pressed', String(chip === button)));
  photo.src = img.src;
  photo.alt = img.alt;
  sampleName.textContent = name;
  caption.textContent = button.dataset.caption;
  showDetail(img, name, 'Fotografia powierzchni · Precious Plastic', button);
}

chips.forEach(chip => chip.addEventListener('click', () => selectSample(chip)));
document.querySelector('.macro-button').addEventListener('click', () => {
  showDetail(photo, sampleName.textContent, 'Fotografia powierzchni · Precious Plastic', chips.find(chip => chip.getAttribute('aria-pressed') === 'true'));
});
document.querySelector('.show-house').addEventListener('click', () => {
  showDetail(document.querySelector('.house'), 'Dwie pochylone bryły', 'Wizualizacja projektu · parametric.re');
});
document.getElementById('close').addEventListener('click', () => dialog.close());
dialog.addEventListener('click', event => { if (event.target === dialog) dialog.close(); });
