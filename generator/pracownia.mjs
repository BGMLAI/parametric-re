const frame = document.querySelector('iframe');
const save = document.querySelector('#save'), open = document.querySelector('#open');
const status = document.querySelector('[role=status]');
const key = 'parametric.generator.versions';
const params = new URLSearchParams(location.search);
const embedded = params.get('osadzenie') === '1' && window !== window.parent;
document.body.classList.toggle('cad-embedded', embedded);
const recordId = /^[a-f0-9]{32}$/;
const resume = document.querySelector('#resume');
let pending, editorReady=false, meshBusy=false;
function refreshSave() {
  for(const b of save.querySelectorAll('button')) b.disabled = !editorReady || !!pending || meshBusy;
}

function versions() {
  const records = JSON.parse(localStorage.getItem(key) || '[]');
  return records.filter(r => r && recordId.test(r.id) && typeof r.name === 'string');
}
function showVersions() {
  const list = open.elements.revision;
  list.replaceChildren();
  try {
    const rows = versions();
    const currentId = new URL(location.href).searchParams.get('revision');
    resume.hidden=true;
    const counts = new Map();
    for (const row of rows) counts.set(row.name, (counts.get(row.name) || 0) + 1);
    if (rows.length && !recordId.test(currentId || '')) {
      const latest=rows[0];
      resume.href=revisionUrl(latest.id).href;
      resume.textContent='Wznów „' + latest.name + '” · wersja ' + counts.get(latest.name);
      resume.hidden=false;
      list.add(new Option('Wybierz zapisaną wersję', ''));
    }
    for (const row of rows) {
      const number = counts.get(row.name);
      counts.set(row.name, number - 1);
      const label = row.name + ' · wersja ' + number + ' · ' + new Date(row.time).toLocaleString('pl-PL');
      list.add(new Option(label,row.id));
    }
  } catch {status.textContent = 'Brak dostępu do listy zapisów w tej przeglądarce.';}
  if (!list.length) list.add(new Option('Brak zapisanych wersji', ''));
  open.querySelector('button').disabled = !list.value;
  list.disabled = !Array.from(list.options).some(option => recordId.test(option.value));
}
open.elements.revision.addEventListener('change',()=>{
  open.querySelector('button').disabled=!recordId.test(open.elements.revision.value);
});
function load() {
  const url = new URL('./edytor/', location.href);
  url.searchParams.set('surface','generator');
  url.searchParams.set('v','p9-20261217-2');
  const id = params.get('revision');
  if (id && recordId.test(id)) {
    url.searchParams.set('revision',id);
    const item = [...open.elements.revision.options].find(o => o.value === id);
    if (item) {
      open.elements.revision.value = id;
      open.querySelector('button').disabled=false;
      save.elements.name.value = versions().find(r => r.id === id).name;
    }
  } else {
    const example=params.get('przyklad');
    if (['hala-kolebkowa','pawilon-z-dziedzincem'].includes(example)) {
      url.searchParams.set('shape',example);
      url.searchParams.set('przyklad',example);
      url.searchParams.set('step','moduly');
    } else url.searchParams.set('shape',params.get('shape') || 'wstega');
  }
  frame.src = url.href;
}
function revisionUrl(id) {
  const url = new URL(location.href);
  url.searchParams.delete('shape');
  url.searchParams.delete('przyklad');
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
  if (pending || meshBusy || !editorReady) return;
  const name = save.elements.name.value.trim();
  if (!name) {save.elements.name.focus();return;}
  const token = crypto.randomUUID();
  const timer = setTimeout(() => {
    pending = null; refreshSave();
    status.textContent = 'Edytor nie potwierdził zapisu. Spróbuj ponownie.';
  },45000);
  pending = {name,token,timer,walk:e.submitter?.id==="walk"};
  status.textContent = 'Zapisywanie projektu…';
  refreshSave();
  frame.contentWindow.postMessage({type:'parametric:save',token},location.origin);
});
window.addEventListener('message',e => {
  if (e.origin !== location.origin || e.source !== frame.contentWindow || !e.data) return;
  const message = e.data;
  if (message.type === 'parametric:ready') {editorReady=true; refreshSave(); return;}
  if (message.type === 'parametric:name-project') {
    save.elements.name.focus(); save.elements.name.select(); return;
  }
  if (message.type === 'parametric:mesh-busy') {
    meshBusy=message.busy===true;
    const hint='Obliczanie siatki… Zapis będzie dostępny po zakończeniu lub anulowaniu obliczeń.';
    if (!pending && meshBusy) status.textContent=hint;
    else if (status.textContent===hint) status.textContent='';
    refreshSave(); return;
  }
  if (message.type === 'parametric:startup-error') {
    status.textContent = message.message;
    const link=document.querySelector('#fresh'), url=new URL(location.href);
    url.searchParams.delete('revision'); link.href=url.href; link.hidden=false;
    return;
  }
  if (message.type === 'parametric:save-from-mesh') {
    if (save.elements.name.value.trim()===save.elements.name.defaultValue && !recordId.test(new URL(location.href).searchParams.get('revision') || '')) {
      save.elements.name.focus();save.elements.name.select();
      status.textContent='Nadaj nazwę lub zachowaj „Moja bryła” i wybierz „Zapisz projekt”.';
    } else save.requestSubmit();
    return;
  }
  if (!pending || message.token !== pending.token || !['parametric:saved','parametric:error'].includes(message.type)) return;
  const {name,timer,walk} = pending; clearTimeout(timer); pending = null;
  refreshSave();
  if (message.type === 'parametric:error') {status.textContent = message.message;return;}
  if (!recordId.test(message.cadId)) {status.textContent = 'Brak potwierdzenia wersji projektu.';return;}
  history.replaceState(null,'',revisionUrl(message.cadId));
  if(walk) import('/spacer/scene.mjs').then(({visit})=>{
    const ed=frame.contentWindow.dabble.editor;
    const parts=[];
    for(const n of ed.doc.nodes){
      if(n.hidden||n.hole||n.params?.offgrittPlane)continue;
      const mesh=ed.meshes.get(n.id);
      if(!mesh?.geometry?.attributes.position)throw Error('Brak siatki elementu '+n.name);
      const g=mesh.geometry;
      parts.push({positions:g.attributes.position.array,index:g.index?.array,matrix:n.matrix,color:n.color,name:n.name});
    }
    visit(parts,.1,name);
  }).catch(e=>status.textContent='Błąd podglądu 3D. '+e.message);
  try {
    localStorage.setItem(key,JSON.stringify([{id:message.cadId,name,time:Date.now()},...versions()]));
    showVersions(); open.elements.revision.value = message.cadId;
    status.textContent = 'Zapisano projekt „' + name + '” na tym urządzeniu.';
  } catch {status.textContent = 'Dokument zapisano. Zachowaj bieżący adres, aby wrócić do tej wersji.';}
});
showVersions();
load();
