const TAU = 2 * Math.PI;
const HOME_YAW = -0.55;
const HOME_PITCH = 0.23;
const LIGHT = [-0.54, -0.38, 0.75];

const dot = (a, b) => a[0]*b[0] + a[1]*b[1] + a[2]*b[2];
const sub = (a, b) => [a[0]-b[0], a[1]-b[1], a[2]-b[2]];
const cross = (a, b) => [a[1]*b[2]-a[2]*b[1], a[2]*b[0]-a[0]*b[2], a[0]*b[1]-a[1]*b[0]];
const unit = v => v.map(n => n / (Math.hypot(...v) || 1));
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const along = (p, u, distance) => p.map((n, i) => n + u[i]*distance);
const basisPoint = (p, u, a, v, b) => p.map((n, i) => n + u[i]*a + v[i]*b);

function buildMesh(model) {
  const vertices = [], faces = [];
  function vertex(p, normal) {
    const shade = 0.66 + 0.26*dot(normal, LIGHT) + 0.09*Math.max(0, normal[2]);
    return vertices.push([p, shade]) - 1;
  }
  function quad(a,b,c,d,color) {
    faces.push([a,b,c,color], [a,c,d,color]);
  }
  function endCap(p, normal, rim, color) {
    const origin = vertex(p,normal);
    const edge = rim.map(point => vertex(point,normal));
    edge.forEach((a,i) => faces.push([origin,a,edge[(i+1)%edge.length],color]));
  }
  const diameter = model.settings.diameter;
  model.straws.forEach(({base, tip}, index) => {
    const delta = sub(tip,base);
    if (Math.hypot(...delta) < 0.001) return;
    const axis = unit(delta);
    let tangent = [-base[1],base[0],0];
    tangent = sub(tangent, axis.map(n => n * dot(tangent,axis)));
    if (Math.hypot(...tangent) < 0.001) tangent = Math.abs(axis[2]) < .8 ? cross(axis,[0,0,1]) : cross(axis,[0,1,0]);
    const u = unit(tangent), v = cross(axis,u);
    const tint = 8*Math.sin(index*17.3);
    const color = [243+tint*.45,203+tint,151+tint];
    const capColor = [207+tint,165+tint,115+tint];
    const foot = [], head = [];
    if (model.settings.profile === 'slat') {
      for (const [w,t] of [[1,1],[-1,1],[-1,-1],[1,-1]]) {
        foot.push(basisPoint(base,u,w*diameter*.5,v,t*diameter*.18));
        head.push(basisPoint(tip,u,w*diameter*.5,v,t*diameter*.18));
      }
      const normals = [v,u.map(n=>-n),v.map(n=>-n),u];
      normals.forEach((normal,i) => {
        const j = (i+1)%4;
        quad(vertex(foot[i],normal),vertex(foot[j],normal),vertex(head[j],normal),vertex(head[i],normal),color);
      });
    } else {
      const bottom = [], top = [];
      for (let i=0;i<12;i++) {
        const angle = TAU*i/12;
        const normal = u.map((n,k) => n*Math.cos(angle)+v[k]*Math.sin(angle));
        foot.push(along(base,normal,diameter*.5));
        head.push(along(tip,normal,diameter*.5));
        bottom.push(vertex(foot[i],normal));
        top.push(vertex(head[i],normal));
      }
      bottom.forEach((a,i) => {
        const j=(i+1)%bottom.length;
        quad(a,bottom[j],top[j],top[i],color);
      });
    }
    endCap(base,axis.map(n=>-n),foot,capColor);
    endCap(tip,axis,head,capColor);
  });

  const loop = model.ringLoop, count = loop.length;
  if (count > 2) {
    const plane = unit(cross(sub(loop[1],loop[0]),sub(loop[Math.floor(count/2)],loop[0])));
    const radius = clamp(diameter*.47,8,42);
    const green = [89,130,111];
    const sections = loop.map((p,i) => {
      const tangent = unit(sub(loop[(i+1)%count],loop[(i+count-1)%count]));
      const out = unit(cross(tangent,plane));
      return Array.from({length:8}, (_,j) => {
        const angle = TAU*j/8;
        const normal = out.map((n,k) => n*Math.cos(angle)+plane[k]*Math.sin(angle));
        return vertex(along(p,normal,radius),normal);
      });
    });
    sections.forEach((row,i) => {
      const next = sections[(i+1)%count];
      row.forEach((a,j) => quad(a,row[(j+1)%8],next[(j+1)%8],next[j],green));
    });
  }
  return {vertices,faces};
}

// A depth value at every sample keeps crossing rods and both halves of the ring
// in their proper order, including when a single rod passes in front and behind.
function drawFace(a,b,c,color,width,height,depth,rgba) {
  if (a[1]>b[1]) [a,b]=[b,a];
  if (b[1]>c[1]) [b,c]=[c,b];
  if (a[1]>b[1]) [a,b]=[b,a];
  const abX=b[0]-a[0], abY=b[1]-a[1], acX=c[0]-a[0], acY=c[1]-a[1];
  const determinant=abX*acY-acX*abY;
  if (Math.abs(determinant)<1e-7) return;
  const zX=((b[2]-a[2])*acY-(c[2]-a[2])*abY)/determinant;
  const zY=(abX*(c[2]-a[2])-acX*(b[2]-a[2]))/determinant;
  const lightX=((b[3]-a[3])*acY-(c[3]-a[3])*abY)/determinant;
  const lightY=(abX*(c[3]-a[3])-acX*(b[3]-a[3]))/determinant;
  const slopeAC=acX/acY, slopeAB=abY ? abX/abY : 0;
  const slopeBC=c[1]>b[1] ? (c[0]-b[0])/(c[1]-b[1]) : 0;
  const firstY=Math.max(0,Math.ceil(a[1]-.5)), endY=Math.min(height,Math.ceil(c[1]-.5));
  for (let y=firstY;y<endY;y++) {
    const py=y+.5, dy=py-a[1];
    const x1=a[0]+dy*slopeAC;
    const x2=py<b[1] ? a[0]+dy*slopeAB : b[0]+(py-b[1])*slopeBC;
    const firstX=Math.max(0,Math.ceil(Math.min(x1,x2)-.5));
    const endX=Math.min(width,Math.ceil(Math.max(x1,x2)-.5));
    const dx=firstX+.5-a[0];
    let z=a[2]+dx*zX+dy*zY, light=a[3]+dx*lightX+dy*lightY;
    let pixel=y*width+firstX;
    for (let x=firstX;x<endX;x++,pixel++,z+=zX,light+=lightX) {
      if (z<=depth[pixel]) continue;
      depth[pixel]=z;
      const i=4*pixel;
      rgba[i]=color[0]*light; rgba[i+1]=color[1]*light; rgba[i+2]=color[2]*light; rgba[i+3]=255;
    }
  }
}

function drawGround(ctx,project,model,scale,width,height) {
  ctx.lineCap='butt';
  const bg=ctx.createLinearGradient(0,0,0,height);
  bg.addColorStop(0,'#f7f5ef'); bg.addColorStop(1,'#eae7dc');
  ctx.fillStyle=bg;
  ctx.fillRect(0,0,width,height);
  const baseRadius=model.settings.baseRadius;
  const radius=Math.max(baseRadius*1.8,300);
  const spacing=10**Math.floor(Math.log10(radius))*0.5;
  function line(a,b) {
    const p=project(a),q=project(b);
    ctx.moveTo(p[0],p[1]);ctx.lineTo(q[0],q[1]);
  }
  ctx.beginPath();
  for (let i=-Math.floor(radius/spacing);i<=Math.floor(radius/spacing);i++) {
    const n=i*spacing, half=Math.sqrt(Math.max(0,radius*radius-n*n));
    line([-half,n,0],[half,n,0]);line([n,-half,0],[n,half,0]);
  }
  ctx.lineWidth=width/1500;ctx.strokeStyle='rgba(83,91,69,.12)';ctx.stroke();
  ctx.lineCap='round';
  ctx.strokeStyle='rgba(86,77,57,.14)';
  ctx.lineWidth=Math.max(.5,model.settings.diameter*scale*.82);
  ctx.beginPath();
  for (const {base,tip} of model.straws) {
    line(base,[tip[0]+tip[2]*.35,tip[1]+tip[2]*.18,0]);
  }
  ctx.stroke();
  ctx.beginPath();
  const loop=model.baseLoop;
  loop.forEach((p,i) => line(p,loop[(i+1)%loop.length]));
  ctx.lineWidth=Math.max(.8,width/900);
  ctx.strokeStyle='rgba(69,82,69,.38)';ctx.stroke();
}

export function createStrawView(canvas) {
  const ctx=canvas.getContext('2d',{alpha:false});
  const layer=document.createElement('canvas');
  const layerCtx=layer.getContext('2d');
  let model,mesh,frame,zoom=1,yaw=HOME_YAW,pitch=HOME_PITCH,raf=0,depth,pixels;
  let disposed=false;
  const active=new Map();
  const abort=new AbortController();
  const previousTouch=canvas.style.touchAction;
  canvas.style.touchAction='none';
  const orient=() => {
    const c=Math.cos(yaw),s=Math.sin(yaw),v=Math.cos(pitch),h=Math.sin(pitch);
    return [[c,s,0],[s*h,-c*h,-v],[s*v,-c*v,h]];
  };
  function fit() {
    if (!model) return;
    yaw=HOME_YAW;pitch=HOME_PITCH;zoom=1;
    const center=model.bounds.min.map((n,i)=>(n+model.bounds.max[i])/2);
    const [right,down]=orient();
    let ex=1,ey=1;
    for (const [p] of mesh.vertices) {
      const v=sub(p,center);
      ex=Math.max(ex,Math.abs(dot(v,right)));ey=Math.max(ey,Math.abs(dot(v,down)));
    }
    frame={center,spanX:ex*2,spanY:ey*2};
    queue();
  }
  function render() {
    raf=0;
    if (!model || disposed) return;
    const box=canvas.getBoundingClientRect();
    if (!box.width || !box.height) return;
    const density=Math.min(Math.max(window.devicePixelRatio||1,1.65),2,Math.sqrt(1900000/(box.width*box.height)));
    const w=Math.max(1,Math.round(box.width*density)),h=Math.max(1,Math.round(box.height*density));
    if (!pixels || layer.width!==w || layer.height!==h) {
      canvas.width=w;canvas.height=h;layer.width=w;layer.height=h;
      pixels=layerCtx.createImageData(w,h);depth=new Float32Array(w*h);
    } else pixels.data.fill(0);
    depth.fill(-Infinity);
    const basis=orient(),scale=zoom*Math.min(.83*w/frame.spanX,.83*h/frame.spanY);
    function project(p) {
      const v=sub(p,frame.center);
      return [w*.5+scale*dot(v,basis[0]),h*.49+scale*dot(v,basis[1]),dot(v,basis[2])];
    }
    drawGround(ctx,project,model,scale,w,h);
    const points=mesh.vertices.map(([p,shade]) => [...project(p),shade]);
    for (const [a,b,c,color] of mesh.faces) drawFace(points[a],points[b],points[c],color,w,h,depth,pixels.data);
    layerCtx.putImageData(pixels,0,0);ctx.drawImage(layer,0,0);
  }
  function queue() {
    if (!raf && !disposed) raf=requestAnimationFrame(render);
  }
  function zoomBy(factor) {zoom=clamp(zoom*factor,.12,8);queue();}
  function orbit(dx,dy) {yaw+=dx*.008;pitch=clamp(pitch+dy*.007,.025,1.47);queue();}
  function on(type,handler,options={}) {canvas.addEventListener(type,handler,{...options,signal:abort.signal});}
  on('pointerdown',e=>{
    if (e.button!==0 || active.size>=2) return;
    active.set(e.pointerId,[e.clientX,e.clientY]);canvas.setPointerCapture(e.pointerId);
    canvas.style.cursor='grabbing';
  });
  on('pointermove',e=>{
    const last=active.get(e.pointerId);
    if (!last) return;
    const other=[...active.entries()].find(([id])=>id!==e.pointerId);
    const p=[e.clientX,e.clientY];
    active.set(e.pointerId,p);
    if (other) {
      const q=other[1],prev=Math.hypot(last[0]-q[0],last[1]-q[1]),next=Math.hypot(p[0]-q[0],p[1]-q[1]);
      if (prev>2 && next>2) zoomBy(next/prev);
    } else orbit(p[0]-last[0],p[1]-last[1]);
  });
  function release(e) {active.delete(e.pointerId);if (!active.size) canvas.style.cursor='grab';}
  on('pointerup',release);on('pointercancel',release);on('lostpointercapture',release);
  on('wheel',e=>{e.preventDefault();const units=e.deltaMode===1?16:e.deltaMode===2?canvas.clientHeight:1;zoomBy(Math.exp(-e.deltaY*units*.0015));},{passive:false});
  on('keydown',e=>{
    const commands={ArrowLeft:()=>orbit(-10,0),ArrowRight:()=>orbit(10,0),ArrowUp:()=>orbit(0,10),ArrowDown:()=>orbit(0,-10),'+':()=>zoomBy(1.15),'=':()=>zoomBy(1.15),'-':()=>zoomBy(1/1.15),Home:fit};
    if (Object.hasOwn(commands,e.key)) {e.preventDefault();commands[e.key]();}
  });
  canvas.style.cursor='grab';
  const observer=new ResizeObserver(queue);
  observer.observe(canvas);
  return {
    update(newModel) {model=newModel;mesh=buildMesh(model);if (!frame) fit();else queue();},
    resetView:fit,
    dispose() {disposed=true;observer.disconnect();abort.abort();cancelAnimationFrame(raf);canvas.style.touchAction=previousTouch;canvas.style.cursor='';active.clear();pixels=null;depth=null;mesh=null;model=null;layer.width=1;layer.height=1;}
  };
}
