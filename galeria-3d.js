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
  const cards = new Map();
  const hero = document.querySelector('.re-detail');
  let active, source, frame, observer;

  function expanded(a, open) {
    a.setAttribute('aria-expanded', String(open));
    if (open) a.setAttribute('aria-controls', viewer.id);
    else a.removeAttribute('aria-controls');
  }
  function select(trigger) {
    if (active) expanded(active, false);
    active = trigger;
    expanded(trigger, true);
    link.href = trigger.href;
  }

  function close(restoreFocus = true) {
    if (!active) return;
    observer?.disconnect();
    frame.remove();
    viewer.parentElement.classList.remove('re-g3-open');
    viewer.remove();
    expanded(active, false);
    if (source === hero) expanded(hero, false);
    if (restoreFocus) {
      if (location.hash === active.dataset.reView) {
        const target = source === hero ? hero.closest('.re-cover') : cards.get(active.pathname);
        history.replaceState(null, '', '#' + target.id);
      }
      source.focus();
    }
    active = source = frame = observer = null;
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
    const model = doc?.querySelector('model-viewer#model');
    if (!model && !doc?.querySelector('#scene')) return unavailable();
    doc.documentElement.classList.add('re-g3-inner');
    doc.addEventListener('keydown', escape);
    if (model) {
      // The project's own viewer changes geometry and the download link.
      // Keep the address and full view in sync without recreating that viewer.
      const base = cards.get(active.pathname).querySelector('a.house-model');
      for (const button of doc.querySelectorAll('#moduly-ab button[data-model-src]')) {
        button.addEventListener('click', () => {
          if (frame !== child || button.getAttribute('aria-pressed') !== 'true') return;
          const next = button.dataset.modelMode === 'modules'
            ? views.get(base.dataset.reView + '-moduly-ab') : base;
          if (!next || next === active) return;
          select(next);
          history.replaceState(null, '', next.dataset.reView);
        });
      }
    }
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
    const from = event.currentTarget;
    const trigger = from === hero ? cards.get(hero.pathname)?.querySelector('a.house-model') : from;
    if (!trigger || from.origin !== location.origin) return;
    event.preventDefault();
    if (active === trigger) return close();
    history.pushState(null, '', trigger.dataset.reView);
    openView(trigger, from);
  }
  function openView(trigger, from) {
    close(false);
    const card = cards.get(trigger.pathname);
    const fallback = card.hidden ? hero : trigger;
    source = from || (trigger.getClientRects().length ? trigger : fallback);
    if (source === hero) expanded(hero, true);
    select(trigger);
    title.textContent = card.dataset.project;
    link.setAttribute('aria-label', 'Pełny projekt w nowej karcie · ' + title.textContent);
    status.hidden = false;
    status.textContent = 'Wczytuję widok 3D…';
    const child = document.createElement('iframe');
    child.src = active.href;
    child.title = title.textContent + ' · model 3D';
    child.addEventListener('load', () => sizeViewer(child), {once:true});
    frame = child;
    viewer.append(child);
    card.parentElement.classList.add('re-g3-open');
    card.after(viewer);
    title.focus({preventScroll:true});
    viewer.scrollIntoView({block:'start'});
  }

  for (const card of document.querySelectorAll(':is(.houses,.re-hero-project) > .house[data-project]')) {
    const model = card.querySelector('a.house-model');
    if (!model || model.origin !== location.origin || !model.pathname.startsWith('/modele/')) continue;
    cards.set(model.pathname, card);
    const extra = card.hidden ? document.querySelectorAll('.re-about a[href$="#moduly-ab"]')
      : card.querySelectorAll('.block-fit-note a, .house-caption a[href$="#moduly-ab"]');
    for (const a of [model, ...extra]) {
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
  if (hero) {
    hero.addEventListener('click', show);
    const arrow = hero.querySelector('span');
    if (arrow) arrow.textContent = arrow.textContent.replace('↗', '↓');
  }
  function followHash() {
    const view = views.get(location.hash);
    if (view && view !== active) openView(view);
    if (!view && active) close(false);
  }
  window.addEventListener('hashchange', followHash);
  followHash();
})();
