const zoom = document.querySelector('#macro');
const photo = zoom.querySelector(':scope > img');
document.querySelectorAll('.sample').forEach(sample => {
  sample.addEventListener('click', event => {
    if (!zoom.showModal || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    photo.src = sample.href;
    photo.alt = sample.querySelector('img').alt;
    zoom.querySelector('h2').textContent = sample.dataset.caption;
    zoom.querySelector('p').textContent = sample.dataset.note + ' Fotografia referencyjna Precious Plastic.';
    zoom.showModal();
  });
});
zoom.querySelector('button').addEventListener('click', () => zoom.close());
zoom.addEventListener('click', e => { if (e.target === zoom) {const r = zoom.getBoundingClientRect(); if(e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) zoom.close();} });