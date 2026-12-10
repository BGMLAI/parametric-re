const frame = document.querySelector('iframe');
const save = document.querySelector('#save'), open = document.querySelector('#open');
const status = document.querySelector('[role=status]');
const key = 'parametric.generator.versions';
const params = new URLSearchParams(location.search);
const embedded = params.get('osadzenie') === '1' && window !== window.parent;
document.body.classList.toggle('cad-embedded', embedded);
const recordId = /^[a-f0-9]{32}$/;
let pending;

function versions() {
  const records = JSON.parse(localStorage.getItem(key) || '[]');
  return records.filter(r => r && recordId.test(r.id) && typeof r.name === 'string');
}
function showVersions() {
  const list = open.elements.revision;
  list.replaceChildren();
  try {
    for (const row of versions()) list.add(new Option(row.name + ' · ' + new Date(row.time).toLocaleString('pl-PL'), row.id));
  } catch {status.textContent = 'Brak dostępu do listy zapisów w tej przeglądarce.';}
  if (!list.length) list.add(new Option('Brak zapisanych wersji', ''));
  open.querySelector('button').disabled = !list.value;
  list.disabled = !list.value;
}
function load() {
  const url = new URL('./edytor/', location.href);
  url.searchParams.set('surface','generator');
  const id = params.get('revision');
  if (id && recordId.test(id)) {
    url.searchParams.set('revision',id);
    const item = [...open.elements.revision.options].find(o => o.value === id);
    if (item) {
      open.elements.revision.value = id;
      save.elements.name.value = versions().find(r => r.id === id).name;
    }
  } else url.searchParams.set('shape',params.get('shape') || 'wstega');
  frame.src = url.href;
}
function revisionUrl(id) {
  const url = new URL(location.href);
  url.searchParams.delete('shape');
  url.searchParams.set('revision', id);
  return url;
}
open.addEventListener('submit',e => {
  e.preventDefault();
  const id = open.elements.revision.value;
  if (!recordId.test(id)) return;
  location.assign(revisionUrl(id));
});
save.addEventListener('submit',e => {
  e.preventDefault();
  if (pending) return;
  const name = save.elements.name.value.trim();
  if (!name) {save.elements.name.focus();return;}
  const token = crypto.randomUUID();
  const timer = setTimeout(() => {
    pending = null; save.querySelector('button').disabled = false;
    status.textContent = 'Edytor nie potwierdził zapisu. Spróbuj ponownie.';
  },45000);
  pending = {name,token,timer};
  status.textContent = 'Zapisywanie projektu…';
  save.querySelector('button').disabled = true;
  frame.contentWindow.postMessage({type:'parametric:save',token},location.origin);
});
window.addEventListener('message',e => {
  if (e.origin !== location.origin || e.source !== frame.contentWindow || !e.data) return;
  const message = e.data;
  if (message.type === 'parametric:ready') {save.querySelector('button').disabled = false; return;}
  if (message.type === 'parametric:startup-error') {status.textContent = message.message;return;}
  if (message.type === 'parametric:save-from-mesh') {save.requestSubmit();return;}
  if (!pending || message.token !== pending.token || !['parametric:saved','parametric:error'].includes(message.type)) return;
  const {name,timer} = pending; clearTimeout(timer); pending = null;
  save.querySelector('button').disabled = false;
  if (message.type === 'parametric:error') {status.textContent = message.message;return;}
  if (!recordId.test(message.cadId)) {status.textContent = 'Brak potwierdzenia wersji projektu.';return;}
  history.replaceState(null,'',revisionUrl(message.cadId));
  try {
    localStorage.setItem(key,JSON.stringify([{id:message.cadId,name,time:Date.now()},...versions()]));
    showVersions(); open.elements.revision.value = message.cadId;
    status.textContent = 'Zapisano projekt „' + name + '” na tym urządzeniu.';
  } catch {status.textContent = 'Dokument zapisano. Zachowaj bieżący adres, aby wrócić do tej wersji.';}
});
showVersions();
load();
