// The native document stays on the editor's origin. Parametric receives only a receipt.
const publishedEditor = location.pathname === "/generator/edytor/";
const parentOrigin = publishedEditor ? location.origin : "http://127.0.0.1:8828";
const pending = new Map();
let connection;
const generatorSurface = window !== window.parent && new URLSearchParams(location.search).get("surface") === "generator";
let editedNodeId;
let saveQueue = Promise.resolve();
let committingNativeAction = false;
const commitSelector = '[data-ribbon-insert], [data-sphere-action="insert"], form button[type="submit"]';

function isGeneratorNode(node) {
  return Boolean(node?.params?.offgrittBuilding?.id || node?.params?.ribbon || node?.params?.formaZwijana?.kind);
}

function currentShape(editor) {
  const active = editedNodeId && editor.node(editedNodeId);
  if (isGeneratorNode(active)) return active;
  const selected=editor.selectedNodes().filter(isGeneratorNode);
  if(selected.length===1)return selected[0];
  const shapes = editor.doc.nodes.filter(isGeneratorNode);
  return shapes.length === 1 ? shapes[0] : null;
}

function editCurrentShape(event) {
  const app = window.dabble;
  if (!generatorSurface || !app?.editor || document.querySelector("dialog[open]")) return;
  const node = currentShape(app.editor);
  if (!node || node.locked) {
    if (event && typeof event==='object')event.parametricError=node?'Wybrana bryła jest zablokowana do edycji.':'Wybierz jedną edytowalną bryłę w projekcie.';
    return;
  }
  editedNodeId = node.id;
  app.editor.select([node.id]);
  app.inspector.render();
  function restoreMesh() {
    const settings = node.params?.parametricTriangles;
    const dialog = document.querySelector("dialog[open]");
    if (!settings || !dialog) return;
    if (typeof dialog.restoreParametricMesh === "function") dialog.restoreParametricMesh(settings);
    else dialog.parametricMeshToRestore = settings;
  }
  if (node.params.offgrittBuilding) {
    app.inspector.host.querySelector("[data-building-edit]")?.click();
    restoreMesh();
  } else {
    const panel = app.shapes;
    panel.select.value = "offgritt";
    panel.select.dispatchEvent(new Event("change"));
    panel.grid.querySelector('[data-generator="ribbon"]')?.click();
    restoreMesh();
  }
}

// Reuse the native controls, including their drawing modes, undo and validation.
// A saved document and a fresh preset get the same editing surface.
function exposeEditingTools(dialog) {
  const host = dialog.querySelector("[data-ribbon-body],[data-sphere-body],form");
  if (!host) return;
  let bar = host.querySelector("[data-parametric-edit-tools]");
  if (!bar) {
    bar = document.createElement("div");
    bar.dataset.parametricEditTools = "";
    bar.setAttribute("role","group");
    bar.setAttribute("aria-label","Narzędzia kształtu");
  }
  if (host.firstElementChild !== bar) host.prepend(bar);
  if (dialog.hasAttribute("data-building-editor") && dialog.setParametricRotation &&
      !dialog.querySelector("[data-building-action=rotate]")) {
    const fields=host.querySelector("[data-rotation-fields]");
    if(fields) {
      const turn=document.createElement("button");
      turn.type="button";turn.textContent="Obróć bryłę";turn.dataset.buildingAction="rotate";
      turn.setAttribute("aria-pressed","false");
      fields.hidden=true;
      turn.onclick=()=>{
        fields.hidden=!fields.hidden;
        turn.setAttribute("aria-pressed",String(!fields.hidden));
        if(!fields.hidden)fields.querySelector("input")?.focus({preventScroll:true});
      };
      bar.append(turn);
    }
  }
  const actions = [
    ["[data-building-action=undo]", null],
    ["[data-building-action=redo]", null],
    ["[data-sphere-action=form]", null],
    ["[data-sphere-action=control-points]", null],
    ["[data-ribbon-add-line],[data-sphere-action=add-line],[data-building-action=add-line]", null],
    ["[data-ribbon-finish-line],[data-sphere-action=finish-line],[data-building-action=finish-line]", null],
    ["[data-ribbon-cancel-line],[data-sphere-action=cancel-line],[data-building-action=cancel-line]", null],
    ["[data-ribbon-add-point],[data-sphere-action=add-point],[data-building-action=add-point]", "Dodaj punkt"],
    ["[data-ribbon-add-hole],[data-sphere-action=add-hole],[data-building-action=add-hole]", "Dodaj otwór"],
    ["[data-ribbon-rotate],[data-sphere-action=rotate],[data-building-action=rotate]", "Obróć bryłę"],
    ["[data-plane-tool=add]", "Tnij płaszczyzną"],
    ["[data-tube-walls-open]", "Ściany z tub"],
  ];
  const shortcut = (key,label,activate,available) => {
    let button=bar.querySelector("[data-tool-shortcut="+key+"]");
    if(!button && available) {
      button=document.createElement("button");
      button.type="button";button.dataset.toolShortcut=key;button.textContent=label;button.onclick=activate;
      bar.append(button);
    }
    return button;
  };
  shortcut("mesh","Siatka trójkątów",()=>dialog.enterParametricTriangles(),dialog.enterParametricTriangles);
  shortcut("fit","Dopasuj widok",()=>dialog.ribbonPreview.fitShape(),dialog.ribbonPreview?.fitShape);
  let before = bar.querySelector("[data-tool-shortcut]");
  for (const [selector,label] of actions.slice().reverse()) {
    const button = dialog.querySelector(selector);
    if (!button) continue;
    if (label && button.textContent !== label) button.textContent = label;
    if (button.matches("[data-sphere-action=add-line]") && button.textContent !== "Rysuj linię") button.textContent = "Rysuj linię";
    if (button.parentNode !== bar || button.nextElementSibling !== before) bar.insertBefore(button,before);
    before = button;
  }
  const gripLabel = dialog.querySelector("[data-ribbon-grip-mode],[data-building-grab]")?.closest("label");
  if (gripLabel && bar.firstElementChild !== gripLabel) bar.prepend(gripLabel);
  const canvas=dialog.ribbonPreview?.canvas || dialog.spherePreview?.canvas || host.querySelector("canvas[data-building-preview]") || host.querySelector("canvas");
  if(canvas && host.contains(canvas)) {
    let stage=canvas;
    while(stage.parentElement!==host) stage=stage.parentElement;
    if(bar.nextElementSibling!==stage) bar.after(stage);
    // Keep the numeric controls next to the object while rotating. Moving the
    // existing fields preserves the renderer's input, focus and history logic.
    const fields=dialog.querySelector("[data-rotation-fields]") || dialog.querySelector("[data-sphere-angle]")?.closest("label")?.parentElement;
    const rotate=bar.querySelector("[data-ribbon-rotate],[data-sphere-action=rotate],[data-building-action=rotate]");
    const activeRotation=rotate?.getAttribute("aria-pressed")==="true" || dialog.dataset.ribbonRotating==="true";
    if(fields && activeRotation && fields.parentElement!==host) stage.after(fields);
    if(fields && activeRotation && stage.nextElementSibling!==fields) stage.after(fields);
  }
  return dialog.querySelector("[data-plane-tool=add]");
}

if (generatorSurface) {
  const style = document.createElement("style");
  style.textContent = `
    [data-parametric-edit-tools] {position:sticky;top:0;z-index:3;display:flex;flex-wrap:wrap;
      align-items:center;gap:5px;background:#f5f8fa;padding:6px 0;border-bottom:1px solid #cad9d7}
    [data-parametric-edit-tools] button {min-height:36px!important;padding:5px 10px!important;font:600 14px system-ui;
      border:1px solid #7295a0;border-radius:5px;color:#22333b;background:#e0eaf0;cursor:pointer}
    [data-parametric-edit-tools] button[aria-pressed=true] {outline:2px solid #126a63;outline-offset:-2px}
    [data-parametric-edit-tools]:empty {display:none}
    [data-rotation-fields][hidden] {display:none!important}
    @media(max-width:600px){[data-parametric-edit-tools] button{font-size:13px;padding:5px 8px!important}}
  `;
  document.head.append(style);
  let openCut=new URLSearchParams(location.search).get("step")==="cut";
  let cutOpening=false;
  let reportedKind;
  function activeKind(dialog) {
    return dialog.dataset.buildingEditor || (dialog.sphereState
      ? (dialog.sphereState.startShape==="cube" ? "szescian" : "kula")
      : dialog.ribbonState?.formaZwijana?.kind || "wstega");
  }
  function syncCut(){
    const dialog=document.querySelector("dialog:is([data-ribbon-dialog],[data-building-editor])[open]");
    if(!dialog)return;
    const button=exposeEditingTools(dialog);
    const kind=activeKind(dialog);
    const sourceId=dialog.ribbonState?.formaZwijana?.values?.sourceId??null;
    const fingerprint=kind+":"+(sourceId??"");
    if(reportedKind!==fingerprint) {
      reportedKind=fingerprint;
      window.parent.postMessage({type:"parametric:shape-changed",kind,sourceId},parentOrigin);
    }
    if(!openCut || cutOpening || !button || !document.documentElement.dataset.parametricReady)return;
    cutOpening=true;
    requestAnimationFrame(()=>{
      cutOpening=false;
      const ribbon=button.closest("dialog");
      if(!ribbon?.open)return;
      const expected=new URLSearchParams(location.search).get("shape");
      const loaded=activeKind(ribbon);
      if(expected && loaded!==expected){
        syncCut();return;
      }
      openCut=false;button.click();
    });
  }
  const cutObserver=new MutationObserver(syncCut);
  cutObserver.observe(document.documentElement,{childList:true,subtree:true,attributes:true,attributeFilter:["data-parametric-ready","aria-pressed"]});
  window.addEventListener("message",e=>{
    if(e.source===window.parent && e.origin===parentOrigin && e.data?.type==="parametric:cut"){openCut=true;syncCut();}
  });
  syncCut();
  document.addEventListener("parametric:edit-shape", editCurrentShape);
  function commitManually(event) {
    if (committingNativeAction) return;
    const modal = event.target.closest?.('dialog[data-ribbon-dialog][open], dialog[data-building-editor][open], dialog[data-rolled-editor][open]');
    if (!modal || (event.type === "click" && !event.target.closest(commitSelector))) return;
    event.preventDefault();event.stopImmediatePropagation();
    try { commitShape(modal, window.dabble.editor, false); }
    catch (error) {
      let message = modal.querySelector('[data-parametric-save-error]');
      if (!message) {
        message = document.createElement("p");
        message.setAttribute("role", "alert");message.dataset.parametricSaveError = "";
        modal.append(message);
      }
      message.textContent = error.message;
    }
  }
  document.addEventListener("click", commitManually, true);
  document.addEventListener("submit", commitManually, true);
  const ready = new MutationObserver(() => {
    if (!document.documentElement.dataset.parametricReady) return;
    ready.disconnect();
    if (location.pathname.startsWith("/projekt/") || (publishedEditor && new URLSearchParams(location.search).has("revision"))) editCurrentShape();
  });
  ready.observe(document.documentElement, {attributes:true, attributeFilter:["data-parametric-ready"]});
}

function commitShape(modal, editor, reopen=true) {
  const action = modal.querySelector(commitSelector);
  if (!action) throw Error("Zakończ otwarte narzędzie przed zapisaniem kształtu.");
  if (modal.parametricMeshPending?.()) throw Error("Trwa obliczanie siatki. Zapisz projekt po zakończeniu obliczeń.");
  const status = () => modal.querySelector('[role="alert"]')?.textContent.trim() ||
    modal.querySelector('[role="status"]')?.textContent.trim() || "Sprawdź wymiary i zakończ aktywną operację.";
  const invalid = modal.querySelector("input:invalid");
  if (invalid) { invalid.reportValidity(); throw Error(status()); }
  if (action.disabled) throw Error(status());
  modal.commitPendingTubeWall?.();
  const before = new Set(editor.doc.nodes.map(node => node.id));
  const previous = currentShape(editor);
  if (previous?.locked) throw Error("Wybrana bryła jest zablokowana do edycji.");
  const capturesMesh = typeof modal.parametricMeshSettings === "function";
  const meshSettings = capturesMesh ? modal.parametricMeshSettings() : null;
  committingNativeAction = true;
  try {
    if (modal.hasAttribute("data-building-editor") && action.form && action.type === "submit") {
      // The originating click can still be active. Invoke the validated building
      // form handler once without recursively clicking the same submit button.
      action.form.dispatchEvent(new SubmitEvent("submit", {bubbles:true, cancelable:true, submitter:action}));
    } else {
      action.click();
    }
  } finally { committingNativeAction = false; }
  if (modal.open) throw Error(status());
  const added = editor.doc.nodes.find(node => !before.has(node.id) && isGeneratorNode(node));
  const target = added || previous || currentShape(editor);
  if (!target) throw Error("Nie udało się zastosować kształtu w dokumencie.");
  // In the single-shape surface a switch of starting form replaces the edited
  // node. Native edit dialogs update it in place. Other scene objects survive.
  if (added && previous && previous.id !== added.id) {
    const ownedPlanes = (previous.params.ribbon?.extraPlanes || []).map(plane => plane.id);
    const otherRefs = new Set(editor.doc.nodes.filter(node => node.id !== previous.id)
      .flatMap(node => (node.params?.ribbon?.extraPlanes || []).map(plane => plane.id)));
    editor.select([previous.id, ...ownedPlanes.filter(id => editor.node(id)?.params?.offgrittPlane && !otherRefs.has(id))]);
    editor.deleteSelection();
  }
  editedNodeId = target.id;
  editor.select([target.id]);
  if (capturesMesh && JSON.stringify(target.params.parametricTriangles ?? null) !== JSON.stringify(meshSettings)) {
    const params = {...target.params};
    if (meshSettings) params.parametricTriangles = {...meshSettings};
    else delete params.parametricTriangles;
    editor.patchSelection(node => node.id === target.id ? {params} : {});
  }
  if(reopen)requestAnimationFrame(editCurrentShape);
}

function database() {
  if (!connection) {
    connection = new Promise((resolve, reject) => {
      const open = indexedDB.open("parametric-native-revisions", 1);
      open.onupgradeneeded = () => open.result.createObjectStore("documents", {keyPath:"id"});
      open.onsuccess = () => {
        open.result.onversionchange = () => { open.result.close(); connection = undefined; };
        resolve(open.result);
      };
      open.onerror = () => reject(open.error);
    }).catch(error => { connection = undefined; throw error; });
  }
  return connection;
}

async function get(id) {
  const db = await database();
  return new Promise((resolve, reject) => {
    const read = db.transaction("documents").objectStore("documents").get(id);
    read.onsuccess = () => resolve(read.result);
    read.onerror = () => reject(read.error);
  });
}

async function add(document) {
  const db = await database();
  return new Promise((resolve, reject) => {
    const tx = db.transaction("documents", "readwrite");
    tx.objectStore("documents").add(document);
    tx.oncomplete = resolve;
    tx.onabort = () => reject(tx.error || Error("Przeglądarka przerwała zapis dokumentu."));
  });
}

export async function openRevision(id) {
  const row = await get(id);
  if (!row) throw Error("Tej wersji nie ma w pamięci tej przeglądarki. Użyj przeglądarki i adresu witryny, pod którym projekt został zapisany.");
  editedNodeId = row.nodeId;
  return new Response(row.blob, {headers:{"Content-Length":String(row.blob.size), "Content-Type":"application/json"}});
}

async function saveRequest(token) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
  const id = Array.from(new Uint8Array(digest, 0, 16), byte => byte.toString(16).padStart(2, "0")).join("");
  const receipt = row => ({cadId:row.id, name:row.name, walls:row.walls || []});
  const old = await get(id);
  if (old) return receipt(old);
  const editor = window.dabble?.editor;
  if (!document.documentElement.dataset.parametricReady || !editor?.doc) {
    throw Error("Edytor nadal otwiera dokument. Spróbuj ponownie po załadowaniu sceny.");
  }
  if (document.querySelector("dialog[data-plane-cut-dialog][open]")) {
    throw Error("Zatwierdź cięcie albo zamknij jego podgląd przed zapisaniem projektu.");
  }
  const modal = document.querySelector("dialog[open]");
  if (modal && generatorSurface) commitShape(modal, editor);
  else if (modal) {
    const action = modal.querySelector("[data-ribbon-insert]");
    const instruction = action?.textContent.trim() || (modal.dataset.ribbonMode === "edit" ? "Zastosuj zmiany" : "zatwierdź zmiany");
    throw Error("Najpierw wybierz w edytorze „" + instruction + "”, aby zapisać aktualną bryłę.");
  }
  if (!editor.doc.nodes.length) throw Error("Dodaj bryłę do sceny przed zapisaniem wersji projektu.");
  const blob = new Blob([window.dabbleLib.doc.serializeDoc(editor.doc)], {type:"application/json"});
  const space = await navigator.storage?.estimate?.();
  if (Number.isFinite(space?.usage) && Number.isFinite(space?.quota) && blob.size > space.quota - space.usage) {
    throw Error("W pamięci tej przeglądarki zabrakło miejsca na dokument CAD.");
  }
  const shape = generatorSurface && currentShape(editor);
  const walls = editor.doc.nodes.filter(n => n.params?.tubeWall).map((n,i) => ({
    ...n.params.tubeWall, name:'Ściana '+(i+1), material:'tuby'
  }));
  const row = {id, name: String(shape?.name || editor.doc.name || "Mój projekt"), nodeId:shape?.id, created:Date.now(), blob, walls};
  try {
    await add(row);
  } catch (error) {
    if (error.name === "ConstraintError") {
      const saved = await get(id);
      if (saved) return receipt(saved);
    }
    throw error;
  }
  return receipt(row);
}

window.addEventListener("message", async event => {
  const {type, token} = event.data || {};
  if (window.parent === window || event.source !== window.parent || event.origin !== parentOrigin ||
      type !== "parametric:save" || typeof token !== "string" || !token.length || token.length > 256) return;
  let operation = pending.get(token);
  if (!operation) {
    operation = saveQueue.then(() => saveRequest(token));
    saveQueue = operation.catch(() => {});
    pending.set(token, operation);
  }
  try {
    const result = await operation;
    event.source.postMessage({type:"parametric:saved", token, ...result}, parentOrigin);
  } catch (error) {
    const message = error.name === "QuotaExceededError" ? "Brak miejsca na zapis w tej przeglądarce." :
      error.name === "SecurityError" ? "Przeglądarka zablokowała lokalny zapis dokumentu CAD." :
      error.message || "Nie udało się zapisać wersji CAD.";
    event.source.postMessage({type:"parametric:error", token, message}, parentOrigin);
  } finally {
    if (pending.get(token) === operation) pending.delete(token);
  }
});
