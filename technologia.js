(() => {
  if (!window.ResizeObserver || !/^https?:$/.test(location.protocol)) return;
  const tabs = [...document.querySelectorAll('.re-steps a')];
  const host = document.querySelector('#re-stage');
  const title = host.querySelector('h3');
  const link = host.querySelector('.re-stage-top a');
  const status = host.querySelector('p');
  const hash = tab => '#' + tab.id;
  const byHash = value => tabs.find(tab => hash(tab) === value);
  let active, observer, frame;
  function clear() {
    observer?.disconnect();
    frame?.remove();
    if (active) {
      active.setAttribute('aria-expanded','false');
    }
    active = frame = observer = null;
  }
  function close() {
    if (!active) return;
    const previous = active;
    if (location.hash === hash(active)) history.replaceState(null,'','#modul');
    clear();
    host.hidden = true;
    previous.focus({preventScroll:true});
    previous.scrollIntoView({block:'center'});
  }
  const escape = e => { if (!e.defaultPrevented && e.key === 'Escape') close(); };
  host.querySelector('button').addEventListener('click',close);
  host.addEventListener('keydown',escape);
  function open(tab, focus) {
    clear();
    active = tab;
    tab.setAttribute('aria-expanded','true');
    const child = document.createElement('iframe');
    frame = child;
    title.textContent = tab.dataset.title;
    const whole = tab.id === 'montaz' && history.state?.reMode === 'calosc';
    link.href = tab.href + (whole ? '#calosc' : '');
    child.title = tab.dataset.title + ' · parametric.re';
    child.style.height = '520px';
    child.style.visibility = 'hidden';
    status.textContent = 'Wczytuję model…';
    status.hidden = false;
    child.addEventListener('load', () => {
      if (frame !== child) return;
      const doc = child.contentDocument;
      if (!doc?.querySelector('canvas')) {
        status.textContent = 'Widok się nie wczytał. Otwórz pełny model z linku powyżej.';
        child.remove();
        return;
      }
      const style = doc.createElement('style');
      // Keep height independent of the frame viewport, including the mobile canvas.
      style.textContent = `
        html{overflow:hidden}body{display:flow-root;margin-block:0;min-height:0}
        header,h1{display:none!important}.bar:empty{display:none}
        #stage{height:clamp(300px,48vw,560px)!important}
        @media(min-width:891px){article canvas:is(#model,#view){height:clamp(420px,40vw,590px)!important}}
        @media(max-width:890px){canvas#view,canvas#model{height:clamp(236px,68vw,396px)!important;min-height:0!important}}
        @media(max-width:520px){body{padding-inline:10px}select{max-width:100%}main{min-width:0}figure,article,aside{min-width:0}}
      `;
      doc.head.append(style);
      for (const a of doc.links) {
        if (a.hasAttribute('download') || a.getAttribute('href')?.startsWith('#')) continue;
        const other = tabs.find(t => t.href === a.href.split('#')[0]);
        if (other) {
          a.addEventListener('click', e => {
            if (e.defaultPrevented || e.button || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
            e.preventDefault();
            if (frame !== child || other === active) return;
            const state = a.hash === '#calosc' ? {reMode: 'calosc'} : null;
            history.pushState(state, '', hash(other));
            open(other, true);
          });
          continue;
        }
        a.target = '_blank';
        a.rel = 'noopener';
      }
      doc.addEventListener('keydown',escape);
      observer = new ResizeObserver(() => {
        if (frame !== child) return;
        const height = Math.ceil(doc.body.getBoundingClientRect().height);
        child.style.height = height + 1 + 'px';
        child.style.visibility = 'visible';
        status.hidden = true;
      });
      observer.observe(doc.body);
    }, {once:true});
    child.src = link.href;
    host.hidden = false;
    host.append(child);
    if (focus) title.focus({preventScroll:true});
    host.scrollIntoView({block:'start'});
  }
  for (const tab of tabs) {
    tab.setAttribute('aria-controls',host.id);
    tab.setAttribute('aria-expanded','false');
    tab.addEventListener('click', e => {
      if (e.defaultPrevented || e.button || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
      e.preventDefault();
      if (tab === active) return close();
      history.pushState(null,'',hash(tab));
      open(tab,true);
    });
  }
  function followHash() {
    // Retired links lead to the relevant current study.
    const alias = {
      '#spiecie':'#naroza', '#sworzen':'#naroza', '#kolek':'#naroza',
      '#podpora':'#montaz', '#rzad':'#montaz', '#prowadzenie':'#montaz', '#obrot':'#montaz'
    }[location.hash];
    if (alias) history.replaceState(null, '', alias);
    const target = byHash(location.hash);
    if (target) open(target,false);
    else if (active) {clear();host.hidden = true;}
  }
  window.addEventListener('hashchange',followHash);
  followHash();
})();
