// The gallery shares the project's own viewer, including its sun data and cameras.
(() => {
  if (!window.ResizeObserver || !/^https?:$/.test(location.protocol)) return;
  const styles = new URL(document.currentScript.src);
  styles.pathname = styles.pathname.replace(/\.js$/, '.css');
  const viewer = document.createElement('section');
  viewer.id = 're-galeria-3d';
  viewer.setAttribute('aria-labelledby', 're-g3-title');
  viewer.innerHTML = `
    <div class="re-g3-bar">
      <h3 id="re-g3-title" tabindex="-1"></h3>
      <a class="re-g3-link" target="_blank" rel="noopener">Pełny projekt ↗</a>
      <button class="re-g3-close" type="button">Zamknij <span aria-hidden="true">×</span></button>
    </div>
    <p class="re-g3-status" role="status">Wczytuję widok 3D…</p>`;
  const title = viewer.querySelector('h3');
  const link = viewer.querySelector('a');
  const status = viewer.querySelector('[role=status]');
  const views = new Map();
  let active, frame, observer;

  function close(restoreFocus = true) {
    if (!active) return;
    observer?.disconnect();
    frame.remove();
    viewer.parentElement.classList.remove('re-g3-open');
    viewer.remove();
    active.setAttribute('aria-expanded', 'false');
    active.removeAttribute('aria-controls');
    if (restoreFocus) {
      if (location.hash === active.dataset.reView) {
        history.replaceState(null, '', '#' + active.closest('.house').id);
      }
      active.focus();
    }
    active = frame = observer = null;
  }
  function escape(event) {
    if (event.key === 'Escape' && !event.defaultPrevented) close();
  }
  viewer.querySelector('button').addEventListener('click', () => close());
  viewer.addEventListener('keydown', escape);

  function sizeViewer(child) {
    const doc = child.contentDocument;
    function unavailable() {
      if (frame !== child) return;
      status.textContent = 'Nie udało się otworzyć modelu. Skorzystaj z linku „Pełny projekt”.';
      child.hidden = true;
    }
    if (child !== frame) return;
    if (!doc?.querySelector('#scene')) return unavailable();
    doc.documentElement.classList.add('re-g3-inner');
    doc.addEventListener('keydown', escape);
    for (const a of doc.querySelectorAll('a[href]:not([download])')) {
      a.target = '_blank';
      a.rel = 'noopener';
    }
    const style = doc.createElement('link');
    style.rel = 'stylesheet';
    style.href = styles.href;
    style.onerror = unavailable;
    style.onload = () => {
      if (frame !== child) return;
      // Measure the content, never the frame viewport, so it can also shrink.
      observer = new ResizeObserver(() => {
        if (frame !== child) return;
        child.style.height = Math.ceil(doc.body.getBoundingClientRect().height) + 'px';
      });
      observer.observe(doc.body);
      // The project's fit() resets its camera on resize. If the GLB was cached
      // before this stylesheet loaded, reapply the requested view after layout.
      requestAnimationFrame(() => requestAnimationFrame(() => {
        if (frame !== child) return;
        const win = child.contentWindow;
        if (win.location.hash && doc.querySelector('#scene[data-status=ready]')) {
          win.dispatchEvent(new win.HashChangeEvent('hashchange'));
        }
        child.style.visibility = 'visible';
        status.hidden = true;
      }));
    };
    doc.head.append(style);
  }

  function show(event) {
    if (event.defaultPrevented || event.button || event.metaKey || event.ctrlKey ||
        event.shiftKey || event.altKey) return;
    event.preventDefault();
    const trigger = event.currentTarget;
    if (active === trigger) return close();
    history.pushState(null, '', trigger.dataset.reView);
    openView(trigger);
  }
  function openView(trigger) {
    close(false);
    active = trigger;
    const card = active.closest('.house');
    title.textContent = card.dataset.project;
    link.href = active.href;
    link.setAttribute('aria-label', 'Pełny projekt w nowej karcie · ' + title.textContent);
    active.setAttribute('aria-expanded', 'true');
    active.setAttribute('aria-controls', viewer.id);
    status.hidden = false;
    status.textContent = 'Wczytuję widok 3D…';
    const child = document.createElement('iframe');
    child.src = active.href;
    child.title = title.textContent + ' · model 3D i światło';
    child.addEventListener('load', () => sizeViewer(child), {once:true});
    frame = child;
    viewer.append(child);
    card.parentElement.classList.add('re-g3-open');
    card.after(viewer);
    title.focus({preventScroll:true});
    viewer.scrollIntoView({block:'start'});
  }

  for (const card of document.querySelectorAll('.houses > .house[data-project]')) {
    const model = card.querySelector('a.house-model');
    const photo = card.querySelector('.photo-link img');
    if (!model || model.origin !== location.origin ||
        !photo || new URL(photo.src).pathname !== model.pathname + 'ogrod.webp') continue;
    for (const a of [model, ...card.querySelectorAll('.block-fit-note a')]) {
      if (a.origin !== model.origin || a.pathname !== model.pathname) continue;
      a.dataset.reView = '#3d-' + card.id + (a.hash ? '-' + a.hash.slice(1) : '');
      views.set(a.dataset.reView, a);
      a.setAttribute('aria-expanded', 'false');
      if (a === model) {
        const arrow = a.querySelector('span');
        if (arrow) arrow.textContent = '↓';
      } else {
        a.textContent = a.textContent.replace('↗', '↓');
      }
      a.addEventListener('click', show);
    }
  }
  function followHash() {
    const view = views.get(location.hash);
    if (view && view !== active) openView(view);
    if (!view && active) close(false);
  }
  window.addEventListener('hashchange', followHash);
  followHash();
})();
