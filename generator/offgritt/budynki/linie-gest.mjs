// Editor overlays have a constant width in CSS pixels, including after zoom.
// The original 3D centerline still supplies the precise hit and depth tests.
const palettes = new WeakMap();
function materials(lattice, sample) {
  let palette = palettes.get(lattice);
  if (palette) return palette;
  function stroke(color, width) {
    const material = new sample.constructor({color, side:2, depthTest:true, depthWrite:false});
    const viewport = {value:[1, 1]};
    material.userData.viewport = viewport;
    material.onBeforeCompile = shader => {
      shader.uniforms.strokeViewport = viewport;
      shader.vertexShader = 'attribute vec3 mate; attribute float sideSign; uniform vec2 strokeViewport;\n' + shader.vertexShader;
      shader.vertexShader = shader.vertexShader.replace('#include <project_vertex>', `#include <project_vertex>
        vec4 endClip = projectionMatrix * modelViewMatrix * vec4(mate, 1.);
        vec2 d = (endClip.xy / endClip.w - gl_Position.xy / gl_Position.w) * strokeViewport;
        vec2 normal = vec2(-d.y, d.x) / max(length(d), .001);
        gl_Position.xy += normal * sideSign * ${width.toFixed(1)} / strokeViewport * gl_Position.w;
      `);
    };
    material.customProgramCacheKey = () => 'editor-stroke-' + width;
    return material;
  }
  palette = {
    guide:stroke(0x075788, 3.5), drawn:stroke(0x994818, 4), hover:stroke(0xc04513, 6)
  };
  lattice.material.addEventListener('dispose', () => Object.values(palette).forEach(m => m.dispose()));
  palettes.set(lattice, palette);
  return palette;
}

export function addVisibleStroke(line, lattice, shell, handleMaterial) {
  if (!shell || !handleMaterial) return;
  const input = line.geometry.getAttribute('position');
  if (!input?.count) return;
  const geometry = new line.geometry.constructor();
  const positions = [], mates = [], sides = [];
  for (let i = 0; i + 1 < input.count; i += 2) {
    const a = [input.getX(i), input.getY(i), input.getZ(i)];
    const b = [input.getX(i+1), input.getY(i+1), input.getZ(i+1)];
    positions.push(...a, ...a, ...b, ...b, ...a, ...b);
    mates.push(...b, ...b, ...a, ...a, ...b, ...a);
    sides.push(-1, 1, 1, 1, 1, -1);
  }
  const attribute = (values, size) => new input.constructor(new Float32Array(values), size);
  geometry.setAttribute('position', attribute(positions, 3));
  geometry.setAttribute('mate', attribute(mates, 3));
  geometry.setAttribute('sideSign', attribute(sides, 1));
  const palette = materials(lattice, handleMaterial);
  const idle = line.userData.lineId ? palette.drawn : palette.guide;
  const stroke = new shell.constructor(geometry, idle);
  stroke.renderOrder = 2;
  stroke.onBeforeRender = renderer => {
    stroke.material.userData.viewport.value = [renderer.domElement.clientWidth, renderer.domElement.clientHeight];
  };
  stroke.userData.highlight = on => { stroke.material = on ? palette.hover : idle; };
  line.add(stroke);
  function dispose() {
    line.removeEventListener('removed', dispose);
    line.remove(stroke);
    geometry.dispose();
  }
  line.addEventListener('removed', dispose);
  return dispose;
}

const svgNS = 'http://www.w3.org/2000/svg';
function overlay(canvas) {
  const svg = document.createElementNS(svgNS, 'svg');
  svg.setAttribute('aria-hidden', 'true');
  Object.assign(svg.style, {position:'absolute',inset:'0',width:'100%',height:'100%',pointerEvents:'none',overflow:'hidden'});
  const trace = document.createElementNS(svgNS, 'polyline');
  for (const [k,v] of Object.entries({fill:'none',stroke:'#a54317','stroke-width':4,'stroke-linecap':'round','stroke-linejoin':'round'})) trace.setAttribute(k,v);
  svg.append(trace);
  canvas.after(svg);
  return trace;
}

// Preserve corners while limiting the cost of the editable parametric curve.
function simplify(points) {
  function reduce(part, tolerance) {
    if (part.length < 3) return part;
    const a=part[0], b=part.at(-1), dx=b.x-a.x, dy=b.y-a.y;
    let farthest=tolerance, split=0;
    for (let i=1;i<part.length-1;i++) {
      const p=part[i], t=Math.max(0,Math.min(1,((p.x-a.x)*dx+(p.y-a.y)*dy)/(dx*dx+dy*dy || 1)));
      const dist=Math.hypot(p.x-a.x-t*dx,p.y-a.y-t*dy);
      if (dist>farthest) {split=i; farthest=dist;}
    }
    return split ? [...reduce(part.slice(0,split+1),tolerance).slice(0,-1), ...reduce(part.slice(split),tolerance)] : [a,b];
  }
  let threshold=2, result=reduce(points,threshold);
  while (result.length>12) result=reduce(points,threshold*=1.6);
  return result.map(point=>point.anchor);
}

export function installStrokeInteraction(dialog,canvas,status,editor) {
  if (!editor) return;
  const host=canvas.parentElement, trace=overlay(canvas);
  const tip=document.createElement('span');
  tip.dataset.lineHint='';
  Object.assign(tip.style,{position:'absolute',top:'6px',left:'8px',background:'#f7fbfbe8',color:'#164e67',padding:'3px 7px',font:'600 12px/1.35 system-ui',borderRadius:'3px',pointerEvents:'none'});
  host.append(tip);
  const hints=()=>{
    const drawing=editor.drawing();
    const points=editor.pointMode?.() ?? (canvas.dataset.ribbonGrip==='points');
    const action = editor.action?.();
    const placement = action === 'hole' ? 'Wskaż miejsce otworu na powierzchni' :
      action === 'point' ? 'Wskaż miejsce nowego punktu' : '';
    const editingHint=editor.guideHint?.();
    tip.textContent=placement || (drawing?'Narysuj linię jednym ruchem':points?'Chwyć punkt':(editor.lines?.() ?? dialog.ribbonState?.lines)?.length?'Chwyć niebieską lub brązową linię':(editingHint || 'Chwyć niebieską linię'));
    dialog.dataset.ribbonTool=drawing?'draw':editor.editing()?'move':'other';
    tip.hidden=!placement&&!drawing&&!editor.editing();
    canvas.style.cursor=drawing?'crosshair':'';
  };
  hints();dialog.addEventListener('parametric:geometry-changed',hints);
  dialog.addEventListener('click',hints);
  const toolStatus = new MutationObserver(hints);
  toolStatus.observe(status,{childList:true,subtree:true,characterData:true});
  dialog.addEventListener('close',()=>toolStatus.disconnect(),{once:true});
  let stroke=null, hovered=null, lastMove=null, frame=0;
  function highlight(line) {
    if (line===hovered) return;
    hovered?.children[0]?.userData.highlight?.(false);
    hovered=line;
    hovered?.children[0]?.userData.highlight?.(true);
    editor.render();
  }
  function hover(e) {
    if (e.buttons || !editor.editing() || e.pointerType==='touch' || dialog.dataset.ribbonRotating==='true') return;
    const hit=editor.hit(e), line=hit.curveHit?.object;
    highlight(line);
    canvas.style.cursor=line || hit.handleHit ? 'grab':'';
  }
  function add(e, force=false) {
    const rect=canvas.getBoundingClientRect();
    const x=e.clientX-rect.left,y=e.clientY-rect.top,prev=stroke.points.at(-1);
    if (prev && Math.hypot(x-prev.x,y-prev.y)<(force?1:5)) return;
    const hit=editor.sample(e);
    if (!hit) {if (stroke.moved) stroke.ended=true; return;}
    const anchor=editor.anchor ? editor.anchor(hit) : {u:hit.uv.x,v:hit.uv.y*2-1,lift:0};
    stroke.points.push({x,y,anchor});
    trace.setAttribute('points',stroke.points.map(p=>p.x+','+p.y).join(' '));
  }
  function clear() {
    stroke=null;
    trace.removeAttribute('points');
    canvas.style.cursor=editor.drawing()?'crosshair':'';
  }
  host.addEventListener('pointerdown', e=>{
    if (e.target!==canvas || e.button!==0 || !e.isPrimary || dialog.dataset.ribbonRotating==='true') return;
    if (!editor.drawing()) {
      if (hovered) canvas.style.cursor='grabbing';
      return;
    }
    e.stopImmediatePropagation();e.preventDefault();
    stroke={id:e.pointerId,x:e.clientX,y:e.clientY,points:[],moved:false,ended:false};
    add(e,true);
    canvas.setPointerCapture(e.pointerId);
  },true);
  host.addEventListener('pointermove', e=>{
    if (!stroke) {
      if (e.target===canvas && !e.buttons && e.pointerType!=='touch') {
        lastMove=e;
        if (!frame) frame=requestAnimationFrame(()=>{frame=0;if(!stroke && dialog.open)hover(lastMove);});
      }
      return;
    }
    if (e.pointerId!==stroke.id) return;
    e.stopImmediatePropagation();e.preventDefault();
    if (Math.hypot(e.clientX-stroke.x,e.clientY-stroke.y)>=5) stroke.moved=true;
    if (!stroke.ended && stroke.moved) add(e);
  },true);
  host.addEventListener('pointerup', e=>{
    if (stroke?.id!==e.pointerId) return;
    e.stopImmediatePropagation();e.preventDefault();
    if (!stroke.ended) add(e,true);
    const points=stroke.points, moved=stroke.moved||Math.hypot(e.clientX-stroke.x,e.clientY-stroke.y)>=5;
    clear();
    if (canvas.hasPointerCapture(e.pointerId)) canvas.releasePointerCapture(e.pointerId);
    if (!moved) {editor.single(e);return;}
    if (points.length<2) {status.textContent='Zacznij i poprowadź linię po widocznej powierzchni.';return;}
    editor.commit(simplify(points));
    status.textContent='Linia gotowa. Chwyć jej brązowy odcinek i przeciągnij.';
  },true);
  for(const name of ['pointercancel','lostpointercapture']) host.addEventListener(name,e=>{if(stroke?.id===e.pointerId)clear();},true);
  canvas.addEventListener('pointerleave',()=>{if(frame){cancelAnimationFrame(frame);frame=0;}if(!stroke)highlight(null);});
  dialog.addEventListener('close',()=>cancelAnimationFrame(frame),{once:true});
}
