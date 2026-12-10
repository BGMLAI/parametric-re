/* Parametric's embedded generator. The standalone DabbleCAD renderer keeps its own UI. */
(() => {
  "use strict";
  if (window.parent === window || new URLSearchParams(location.search).get("surface") !== "generator") return;
  const generator = "dialog:is([data-ribbon-dialog],[data-building-editor],[data-rolled-editor])";
  const triangleInterface = import("../siatka-interfejs.mjs?v=modul30-2");
  const committedView = import("./podglad-projektu.mjs");
  const detail = "dialog[data-plane-cut-dialog]";
  let trianglesRequested = new URLSearchParams(location.search).get("step") === "triangles";
  let requestedModule = new URLSearchParams(location.search).get("step") === "moduly"
    ? new URLSearchParams(location.search).get("przyklad") : null;
  let enterStep = () => {};
  window.addEventListener("message", event => {
    if (event.origin !== location.origin || event.source !== window.parent ||
        event.data?.type !== "parametric:triangles") return;
    trianglesRequested = true;
    enterStep();
  });
  const root = document.documentElement;
  root.dataset.parametricSurface = "generator";
  root.lang = "pl";
  const pageTitle = "Generator brył · Parametric";
  document.title = pageTitle;
  new MutationObserver(() => {
    if (document.title !== pageTitle) document.title = pageTitle;
  }).observe(document.querySelector("title"), {childList:true,subtree:true,characterData:true});

  // Keep the render engine mounted at its normal size. display:none would break
  // WebGL sizing and the renderer's own loading-state measurement.
  const css = document.createElement("style");
  css.textContent = `
    html, body { width:100%; height:100%; overflow:hidden; background:#f5f8fa !important; margin:0 }
    body > :not(${generator},${detail},#parametric-generator-state) {
      opacity:0 !important; visibility:hidden !important; pointer-events:none !important
    }
    #parametric-generator-state[hidden] { display:none }
    #parametric-generator-state { position:fixed; inset:0; display:grid; place-content:center;
      justify-items:center; gap:14px; box-sizing:border-box; padding:20px; text-align:center;
      color:#17434a; background:#f5f8fa; font:16px/1.45 system-ui,sans-serif }
    #parametric-generator-state p { margin:0 }
    #parametric-generator-state:has([data-committed-shape]) {
      display:flex;flex-flow:row wrap;align-items:center;justify-content:center;align-content:center;
      gap:8px 12px;overflow:auto;padding:8px 12px}
    #parametric-generator-state [data-committed-shape]{width:100%;height:clamp(120px,calc(100% - 114px),600px);
      display:block;touch-action:none;cursor:grab;border-radius:4px}
    #parametric-generator-state [data-committed-shape]:active{cursor:grabbing}
    #parametric-generator-state p{flex-basis:100%}
    #parametric-generator-state button { padding:10px 16px; border:0; border-radius:5px;
      background:#115c63; color:white; font:600 16px/1.35 system-ui,sans-serif; cursor:pointer }
    #parametric-generator-state button[hidden] { display:none }
    #parametric-generator-state button[data-edit-shape] { color:#115c63;background:white;border:1px solid #115c63 }
    ${generator}[open], ${detail}[open] { position:fixed !important; inset:0 !important;
      box-sizing:border-box !important; width:100% !important; height:100% !important;
      max-width:none !important; max-height:none !important; margin:0 !important;
      border:0 !important; border-radius:0 !important; box-shadow:none !important;
      color-scheme:light; font-family:system-ui,sans-serif; overscroll-behavior:contain }
    ${generator}::backdrop, ${detail}::backdrop { background:transparent }
    ${generator} [data-ribbon-close], ${generator} [data-sphere-action="close"],
    ${generator}:has([data-parametric-shape]) [data-ribbon-new-sphere] { display:none !important }
    ${generator} :is([data-ribbon-header], header) { flex-wrap:wrap; align-items:center }
    ${generator} [data-parametric-shape] { min-width:0; max-width:100% }
    dialog:is([data-building-editor],[data-rolled-editor])[open] { overflow:auto !important; padding:clamp(12px,2vw,24px) !important }
    dialog:is([data-building-editor],[data-rolled-editor]) form { max-width:800px; margin:auto }
    dialog[data-building-editor] canvas { max-height:52dvh; object-fit:contain }
    dialog[data-ribbon-dialog] [data-ribbon-add-line][aria-pressed=false] {
      background:#e0eaf0 !important; color:#22333b !important; border-color:#7295a0 !important }
    dialog[data-ribbon-dialog][data-ribbon-tool=move] [data-ribbon-grip-mode] {
      background:#14566d; color:white; border:1px solid #14566d; border-radius:4px; padding:5px 3px }
    dialog[data-ribbon-dialog] [data-ribbon-grip-mode] { font:inherit; font-size:13px }
    @media(min-width:700px) {
      dialog[data-ribbon-dialog] div:has(> canvas[data-ribbon-grip]) { height:clamp(240px,59vh,570px) !important }
    }
    @media(max-width:600px){
      ${generator} :is([data-ribbon-header],header,[data-ribbon-footer],footer) { gap:5px !important; padding:6px 9px !important }
      ${generator} :is([data-ribbon-body],[data-sphere-body]) { padding-inline:9px !important; overflow-x:hidden !important }
      ${generator} :is(h2,summary) { overflow-wrap:anywhere }
      ${generator} :is([data-ribbon-header],header) label { max-width:100% }
      ${generator} button { max-width:100%; white-space:normal !important }
      dialog[data-building-editor] input { min-width:0 }
    }`;
  document.head.append(css);

  document.addEventListener("DOMContentLoaded", () => {
    const state = document.createElement("section");
    state.id = "parametric-generator-state";
    const status = document.createElement("p");
    status.setAttribute("role", "status");
    const button = document.createElement("button");
    button.type = "button";
    button.dataset.editShape = "";
    const triangles = document.createElement("button");
    triangles.type = "button";
    triangles.textContent = "Generuj trójkąty";
    const nameProject = document.createElement('button');
    nameProject.type='button';
    nameProject.textContent='Nazwij i zapisz wersję';
    nameProject.onclick=()=>window.parent.postMessage({type:'parametric:name-project'},location.origin);
    state.append(status,nameProject,button,triangles);
    document.body.append(state);
    let lastShape = new URLSearchParams(location.search).get("shape") || "wstega";
    let editRequested = false, requestedPreview = false, clearPreview;
    function previewAppliedModel(visible) {
      if (!visible) {
        requestedPreview=false;
        if(clearPreview){clearPreview();clearPreview=null;}
        return;
      }
      if(requestedPreview) return;
      requestedPreview=true;
      committedView.then(({previewDocument})=>{
        if (state.hidden || !requestedPreview || clearPreview) return;
        clearPreview=previewDocument(state,window.dabble.editor);
      }).catch(()=>{status.textContent='Podgląd 3D jest niedostępny. Wybierz „Edytuj kształt”, aby obejrzeć model.';});
    }
    // The native revision bridge already opens its saved node on first load.
    // A second open here would replace an asynchronously mounted rolled form.
    let openingRevision = new URLSearchParams(location.search).has("revision");
    function editableNodeCount() {
      return window.dabble?.editor?.doc?.nodes?.filter(n =>
        n.params?.ribbon || n.params?.offgrittBuilding || n.params?.formaZwijana).length || 0;
    }
    function openExisting() {
      if (editRequested) return;
      editRequested = true;
      const request = new Event("parametric:edit-shape");
      document.dispatchEvent(request);
      if (request.parametricError) {
        status.textContent = request.parametricError;
        editRequested = false;
        trianglesRequested = false;
      }
    }
    enterStep = function() {
      if ((!trianglesRequested && !requestedModule) || !root.dataset.parametricReady) return;
      if (document.querySelector(detail+"[open]")) return;
      const active = document.querySelector(generator+"[open]");
      if (active) {
        triangleInterface.then(({installTriangleUI})=>{
          if(!active.open)return;
          installTriangleUI(active);
          if(requestedModule && active.dataset.buildingEditor === requestedModule && active.openModuleExample) {
            requestedModule=null;
            active.openModuleExample();
            return;
          }
          if(!trianglesRequested)return;
          if(!active.enterParametricTriangles)return;
          trianglesRequested = false;
          active.enterParametricTriangles();
        });
      } else if (!openingRevision && editableNodeCount()) openExisting();
    };

    function hideFloor(preview) {
      const scene = preview?.shell?.parent;
      if (!scene) return;
      let changed = false;
      for (const object of scene.children) {
        if (object.visible && (object.type === "GridHelper" || object === preview.ground)) {
          object.visible = false;
          changed = true;
        }
      }
      if (changed && preview.renderer) preview.renderer.render(scene, preview.camera);
    }
    function refresh() {
      const active = document.querySelector(generator+"[open]");
      const cut = document.querySelector(detail+"[open]");
      state.hidden = Boolean(active || cut);
      if (state.hidden) previewAppliedModel(false);
      if (cut) hideFloor(cut.planePreview);
      if (active) {
        editRequested = false;
        openingRevision = false;
        triangleInterface.then(({installTriangleUI})=>installTriangleUI(active));
        enterStep();
        hideFloor(active.ribbonPreview || active.spherePreview);
        lastShape = active.dataset.buildingEditor || active.dataset.rolledEditor || active.querySelector("[data-parametric-shape]")?.value || lastShape;
        if (active.spherePreview) {
          active.setAttribute("aria-label", lastShape === "szescian" ? "Formowanie sześcianu" : "Formowanie bryły");
          const move = active.querySelector('[data-sphere-action="move"]');
          if (move) move.textContent = "Przesuwaj całą bryłę";
        }
        const apply = active.querySelector("[data-ribbon-insert],[data-sphere-action=insert],button[type=submit]");
        if (apply && /^(?:Wstaw|Zastosuj)/.test(apply.textContent.trim())) apply.textContent = "Zastosuj kształt";
        return;
      }
      const ready = !!root.dataset.parametricReady;
      const hasModel = editableNodeCount() > 0;
      const error = document.querySelector("body > [role=alert]");
      const text = error ? "Nie udało się otworzyć projektu w generatorze." :
        !ready ? "Otwieranie generatora…" : hasModel ? "Kształt zastosowany. Zapisz wersję, żeby móc do niej wrócić." : "Wybierz kształt, aby rozpocząć projekt.";
      if (status.textContent !== text) status.textContent = text;
      button.hidden = !ready || !!error;
      previewAppliedModel(ready && hasModel && !error);
      triangles.hidden = nameProject.hidden = button.hidden || !hasModel;
      button.textContent = hasModel ? "Edytuj kształt" : "Otwórz generator";
      enterStep();
    }
    triangles.addEventListener("click", () => {openingRevision=false;trianglesRequested=true;enterStep();});
    button.addEventListener("click", () => {
      const app = window.dabble;
      trianglesRequested=false;
      if (editableNodeCount()) {
        openExisting();
        return;
      }
      const shelf = app?.shapes;
      if(shelf?.select){shelf.select.value="offgritt";shelf.select.dispatchEvent(new Event("change"));}
      const entry = shelf?.grid.querySelector('[data-generator="ribbon"]');
      if (!entry) {status.textContent="Nie udało się otworzyć generatora tej bryły.";return;}
      const shape = lastShape;
      entry.click();
      requestAnimationFrame(() => {
        const picker = document.querySelector(generator+"[open] [data-parametric-shape]");
        if (picker && picker.value !== shape && [...picker.options].some(option => option.value === shape)) {
          picker.value = shape; picker.dispatchEvent(new Event("change", {bubbles:true}));
        }
      });
    });
    document.addEventListener("change", event => {
      if (event.target.matches?.("[data-parametric-shape]")) {
        lastShape = event.target.value;
        requestAnimationFrame(refresh);
      }
    }, true);
    const watch = new MutationObserver(refresh);
    watch.observe(document.body, {childList:true});
    watch.observe(root, {attributes:true,attributeFilter:["data-parametric-ready"]});
    document.addEventListener("close", refresh, true);
    refresh();
  });
})();
