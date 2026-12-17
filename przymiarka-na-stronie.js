// Keep one same-origin studio alive while the visitor compares the five designs.
(() => {
  if (!/^https?:$/.test(location.protocol) || !window.ResizeObserver) return;
  const grid = document.querySelector('.re-pick .re-grid');
  if (!grid) return;
  const css = new URL(document.currentScript.src);
  css.pathname = css.pathname.replace(/\.js$/, '.css');
  const projects = new Map();
  for (const card of grid.querySelectorAll('a[href]')) {
    const url = new URL(card.href);
    const key = url.searchParams.get('projekt');
    if (url.origin === location.origin && url.pathname.endsWith('/przymiarka/') &&
        /^[a-z0-9-]+$/.test(key || '')) projects.set('#przymiarka-' + key, card);
  }
  if (!projects.size) return;
  const panel = document.createElement('section');
  panel.id = 're-przymiarka';
  panel.hidden = true;
  panel.setAttribute('aria-labelledby', 're-przymiarka-title');
  panel.innerHTML = `
    <div class="re-fit-bar">
      <h3 id="re-przymiarka-title" tabindex="-1"></h3>
      <a target="_blank" rel="noopener">Otwórz osobno ↗</a>
      <button type="button">Zamknij <span aria-hidden="true">×</span></button>
    </div>
    <p role="status">Wczytuję przymiarkę…</p>`;
  grid.after(panel);
  const title = panel.querySelector('h3');
  const full = panel.querySelector('a');
  const status = panel.querySelector('[role=status]');
  let active, frame, observer, preview;
  const buttons = new Map();

  function close(restore = true) {
    if (!active) return;
    const card = projects.get(active);
    if (restore && location.hash === active) history.replaceState(null, '', '#wybor');
    card.setAttribute('aria-expanded', 'false');
    observer?.disconnect();
    window.removeEventListener('scroll', pin);
    window.removeEventListener('resize', pin);
    buttons.clear();
    frame.remove();
    active = frame = observer = preview = null;
    panel.hidden = true;
    if (restore) {
      card.focus({preventScroll:true});
      card.scrollIntoView({block:'center'});
    }
  }

  // The frame expands to full content height. Keep the photo in sight when
  // the user scrolls the parent page to the slider controls on a phone.
  function pin() {
    if (!preview) return;
    const {top, width} = frame.getBoundingClientRect();
    const available = preview.parentElement.offsetHeight - preview.offsetHeight;
    const offset = width <= 850 && innerHeight > 570
      ? Math.min(available, Math.max(0, -top)) : 0;
    preview.style.transform = 'translateY(' + offset + 'px)';
  }

  function select(hash, record) {
    if (hash === active) return;
    if (record) history.pushState(null, '', hash);
    projects.get(active)?.setAttribute('aria-expanded', 'false');
    active = hash;
    const card = projects.get(hash);
    card.setAttribute('aria-expanded', 'true');
    title.textContent = card.textContent.trim();
    full.href = card.href;
    full.setAttribute('aria-label', 'Otwórz pełną przymiarkę w nowej karcie · ' + title.textContent);
    frame.title = title.textContent + ' · przymiarka na zdjęciu działki';
    const button = buttons.get(hash);
    if (button && button.getAttribute('aria-pressed') !== 'true') button.click();
  }

  function attach(child) {
    if (frame !== child) return;
    const doc = child.contentDocument;
    function unavailable() {
      if (frame !== child) return;
      child.hidden = true;
      status.textContent = 'Nie udało się wczytać podglądu. Wybierz „Otwórz osobno”.';
    }
    if (!doc?.querySelector('#photo') || !doc.querySelector('#link')) return unavailable();
    for (const b of doc.querySelectorAll('#models button')) {
      const key = b.querySelector('img')?.src.match(/\/modele\/([a-z0-9-]+)\/widok\.webp/)?.[1];
      const hash = '#przymiarka-' + key;
      if (projects.has(hash)) {
        buttons.set(hash, b);
        b.addEventListener('click', () => select(hash, true));
      }
    }
    if (buttons.size !== projects.size) return unavailable();
    // The chosen card may have changed while the studio was loading.
    const button = buttons.get(active);
    if (button.getAttribute('aria-pressed') !== 'true') button.click();
    doc.addEventListener('keydown', escape);
    const link = doc.querySelector('#link');
    link.target = '_blank';
    link.rel = 'noopener';
    doc.documentElement.classList.add('re-fit-inner');
    const style = doc.createElement('link');
    style.rel = 'stylesheet';
    style.href = css.href;
    style.onerror = unavailable;
    style.onload = () => {
      if (frame !== child) return;
      preview = doc.querySelector('.preview');
      observer = new ResizeObserver(() => {
        if (frame !== child) return;
        child.style.height = Math.ceil(doc.body.getBoundingClientRect().height) + 'px';
        status.hidden = true;
        child.style.visibility = 'visible';
        pin();
      });
      observer.observe(doc.body);
      window.addEventListener('scroll', pin, {passive:true});
      window.addEventListener('resize', pin);
    };
    doc.head.append(style);
  }

  function show(hash, record) {
    if (!frame) {
      const child = document.createElement('iframe');
      frame = child;
      status.hidden = false;
      status.textContent = 'Wczytuję przymiarkę…';
      child.addEventListener('load', () => attach(child), {once:true});
      child.src = projects.get(hash).href;
      panel.hidden = false;
      panel.append(child);
    }
    select(hash, record);
    title.focus({preventScroll:true});
    panel.scrollIntoView({block:'start'});
  }
  function escape(event) {
    if (!event.defaultPrevented && event.key === 'Escape') close();
  }
  for (const [hash, card] of projects) {
    card.setAttribute('aria-controls', panel.id);
    card.setAttribute('aria-expanded', 'false');
    card.addEventListener('click', event => {
      if (event.defaultPrevented || event.button || event.ctrlKey || event.metaKey ||
          event.shiftKey || event.altKey) return;
      event.preventDefault();
      show(hash, true);
    });
  }
  panel.querySelector('button').addEventListener('click', () => close());
  panel.addEventListener('keydown', escape);
  grid.addEventListener('keydown', escape);
  function followHash() {
    if (projects.has(location.hash)) show(location.hash, false);
    else close(false);
  }
  window.addEventListener('hashchange', followHash);
  followHash();
})();
