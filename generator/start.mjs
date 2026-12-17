import {openRevision} from './zapis-dabblecad.mjs?v=powloki-3';
import {surfaceDocument} from './offgritt/budynki/Kolejne/trzy-czesci.mjs?v=poszycie-1';

async function start() {
  const until = performance.now() + 60000;
  while (!window.dabble?.shapes?.grid || !window.dabbleLib?.doc || document.querySelector('#boot')?.offsetHeight) {
    if (performance.now() > until) throw Error('Edytor brył nie zakończył uruchamiania.');
    await new Promise(resolve => setTimeout(resolve,80));
  }
  const app = window.dabble, lib = window.dabbleLib.doc;
  const id = new URLSearchParams(location.search).get('revision');
  if (id && !/^[a-f0-9]{32}$/.test(id)) throw Error('Nieznany numer wersji projektu.');
  const data = id ? await (await openRevision(id)).json() :
    {app:'DabbleCAD',version:1,name:'Moja bryła',nodes:[],meshes:{}};
  // Clean legacy geometry before the editor builds its scene. Project previews,
  // later saves and the 3D walk all read that same document.
  const load=app._loadDoc.bind(app);
  app._loadDoc=(doc,...args)=>load(surfaceDocument(doc,lib),...args);
  await app._loadDoc(lib.deserializeDoc(data),lib.uid('parametric'));
  app.dashboard.hide();
  const welcome = [...document.querySelectorAll('h1,h2,h3')].find(el => el.textContent === 'Welcome to DabbleCAD');
  for (let el = welcome; el; el = el.parentElement) {
    const close = el.querySelector('button[title="Close"],button[aria-label="Close"],button.modal-close,.modal-close');
    if (close) {close.click();break;}
  }
  const shelf = app.shapes;
  shelf.select.value = 'offgritt';
  shelf.select.dispatchEvent(new Event('change'));
  if (id) app.fit();
  else {
    const generate = shelf.grid.querySelector('[data-generator="ribbon"]');
    if (!generate) throw Error('Nie odnaleziono Generatora Wstęgi.');
    generate.click();
  }
  document.documentElement.dataset.parametricReady = id ? 'projekt' : 'wstega';
  window.parent.postMessage({type:'parametric:ready'},location.origin);
}
start().catch(error => {
  const status = document.createElement('p');
  status.setAttribute('role','alert'); status.textContent = error.message;
  document.body.append(status);
  window.parent.postMessage({type:'parametric:startup-error',message:error.message},location.origin);
});
