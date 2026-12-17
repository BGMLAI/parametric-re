(() => {
  const cover = document.querySelector('.re-cover');
  const projects = [
    ['dwie-bryly', 'Dwie pochylone bryły', cover.querySelector('img').alt, cover.querySelector('img').getAttribute('src')],
    ['dom-muszla', 'Dom Muszla', 'Dziewięć pasów trójkątów tworzy spiralę. Jej brzegi rozchodzą się przy przeszklonym wejściu od strony ścieżki.', 'modele/dom-muszla/ogrod.webp?v=a9e3775b1d'],
    ['r27-kasety', 'Owal dla dwojga', 'Namiot glampingowy dla dwóch osób. Wypukły front wypełniają trójkątne pola PET. Za łóżkiem 160 × 200 cm znajduje się ściana z pionowych tub i osobna łazienka.', 'modele/r27-kasety/ogrod.webp?v=c5e02706e8'],
    ['between-waves', 'Between Waves', 'Wysoka bryła z ażurowymi, skręconymi ścianami.', 'modele/between-waves/widok.webp?v=5e1a86f25f'],
    ['grzbiet-basen', 'Grzbiet nad tarasem', 'Dwa szczyty na północnym tarasie. Wyższy jest nad barem, niższy nad leżakami. Porównaj, ile słońca dociera do tej samej niecki przed zmianą i po niej.', 'modele/grzbiet-basen/ogrod.webp?v=bd045954f8'],
  ];
  const pager = cover.querySelector('.re-pager');
  const detail = cover.querySelector('.re-detail');
  const meter = cover.querySelector('.re-meter');
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  let index = 0, pending = 0;
  async function step(direction) {
    const ticket = ++pending;
    const prev = index;
    index = (index + direction + projects.length) % projects.length;
    const [slug, title, alt, photo] = projects[index];
    const img = new Image();
    img.src = photo;
    img.alt = alt;
    if (slug === 'dom-muszla') img.style.objectPosition='66% center';
    try {
      await img.decode();
    } catch {
      if (ticket === pending) index = prev;
      return;
    }
    if (ticket !== pending) return;
    const old = cover.querySelector('img');
    old.replaceWith(img);
    detail.href = document.querySelector('.house-model[href^="modele/' + slug + '/"]').href;
    detail.querySelector('b').textContent = title;
    meter.querySelector('span').textContent = '0' + (index + 1);
    meter.style.setProperty('--pos', index);
    if (!reduced.matches && img.animate) {
      img.animate([{opacity:.55,transform:'scale(1.02)'}, {opacity:1,transform:'none'}], {duration:480,easing:'ease-out'});
    }
  }
  pager.hidden = false;
  pager.children[0].addEventListener('click', () => step(-1));
  pager.children[1].addEventListener('click', () => step(1));
  cover.addEventListener('keydown', e => {
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      e.preventDefault();
      step(e.key === 'ArrowLeft' ? -1 : 1);
    }
  });
  let origin;
  cover.addEventListener('touchstart', e => {
    origin = e.touches.length === 1 ? e.touches[0] : null;
  }, {passive:true});
  cover.addEventListener('touchend', e => {
    if (!origin || e.touches.length) return;
    const delta = e.changedTouches[0].screenX - origin.screenX;
    if (Math.abs(delta) > 55 && Math.abs(e.changedTouches[0].screenY - origin.screenY) < Math.abs(delta) / 2) {
      step(delta < 0 ? 1 : -1);
    }
    origin = null;
  }, {passive:true});

  // Parametric line studies. Pointer movement changes curvature or ring rotation.
  const {sin, cos, PI} = Math;
  const point = (x,y) => x.toFixed(1) + ',' + y.toFixed(1);
  function ribbon(t) {
    const uCount = 44, vCount = 20;
    function project(i,j) {
      const u = 2*i/uCount-1, v = 2*j/vCount-1;
      const amplitude = 65 + 23*t;
      const y = 124 + v*46 - u*22 - amplitude * sin(PI*(u + 0.26*v + 0.12*t)) * (0.85 + 0.19*v);
      return point(270 + u*172 - v*59, y);
    }
    let str = '';
    for (let j = 0; j <= vCount; ++j) {
      str += 'M' + project(0,j);
      for (let i=1;i<=uCount;++i) str += 'L' + project(i,j);
    }
    for (let i=0;i<=uCount;++i) {
      str += 'M'+project(i,0);
      for (let j=1;j<=vCount;++j) str += 'L'+project(i,j);
    }
    return str;
  }
  function rods(t) {
    let str = '';
    for (const [x,y,r,h,tilt,twist] of [[342,205,109,117,-22,-1],[177,213,101,168,34,1]]) {
      const section = (i,top) => {
        const a = i*PI/24 + (top ? twist*(1.15 + .63*t) : 0);
        const radius = r*(top ? .72 : 1);
        return point(x + (top ? tilt : 0) + radius*cos(a), y - (top ? h : 0) + .29*radius*sin(a));
      };
      for(let i=0;i<48;i++) {
        str += 'M'+section(i,false)+'L'+section(i,true);
        for (const top of [true,false]) str += 'M'+section(i,top)+'L'+section(i+1,top);
      }
    }
    return str;
  }
  for(const svg of document.querySelectorAll('[data-diagram]')) {
    const line = document.createElementNS(svg.namespaceURI, 'path');
    svg.append(line);
    const draw = svg.dataset.diagram === 'rods' ? rods : ribbon;
    const card = svg.closest('a');
    let t = 0, target = 0, frame;
    function redraw() {
      t += (target-t)*.16;
      if (Math.abs(target-t) < .003) t = target;
      line.setAttribute('d',draw(t));
      frame = t === target ? 0 : requestAnimationFrame(redraw);
    }
    function move(value) {
      if (reduced.matches) return;
      target = value;
      if (!frame) redraw();
    }
    redraw();
    card.addEventListener('pointermove', e => {
      if (e.pointerType === 'touch') return;
      const rect = card.getBoundingClientRect();
      move(2*(e.clientX-rect.left)/rect.width - 1);
    });
    card.addEventListener('pointerleave', () => move(0));
    card.addEventListener('focus', () => move(.7));
    card.addEventListener('blur', () => move(0));
  }
})();
