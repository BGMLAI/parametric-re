// Millimetres, degrees and [x, y, z] coordinates. The base lies at z = 0.
export const DEFAULTS = Object.freeze({
  baseShape: 'oval', baseRadius: 1250, baseAspect: 0.78,
  ringShape: 'oval', ringRadius: 1090, ringAspect: 0.74,
  originX:0, originY:0, x: 120, y: 0, z: 2450, yaw: 12, tiltX: 19, tiltY: 23, twist: 38,
  count: 48, profile: 'slat', diameter: 44, overhang: 650, stockLength: 0,
  openingAngle: 0, openingHeight: 0,
});

export const LIMITS = Object.freeze({
  baseRadius: [100, 4000], baseAspect: [0.25, 1],
  ringRadius: [100, 4000], ringAspect: [0.25, 1],
  originX:[-1000000,1000000], originY:[-1000000,1000000],
  x: [-4000, 4000], y: [-4000, 4000], z: [0, 6000],
  yaw: [-180, 180], tiltX: [-85, 85], tiltY: [-85, 85], twist: [-180, 180],
  count: [3, 180], diameter: [3, 150], overhang: [0, 3000], stockLength: [0, 12000],
  arcStart: [-180, 180], arcSpan: [10, 360], wallRows: [2, 4],
  openingAngle: [-180, 180], openingHeight: [0, 6000],
});

export function normalizeSettings(input = {}) {
  const settings = { ...DEFAULTS };
  for (const [key, choices] of Object.entries({
    baseShape: ['circle', 'oval'], ringShape: ['circle', 'oval'], profile: ['round', 'slat'],
  })) {
    if (choices.includes(input?.[key])) settings[key] = input[key];
  }
  for (const [key, [min, max]] of Object.entries(LIMITS)) {
    if (!(key in settings)) continue;
    const raw = input?.[key];
    if (typeof raw !== 'number' && (typeof raw !== 'string' || !raw.trim())) continue;
    const value = Number(raw);
    if (Number.isFinite(value)) settings[key] = Math.max(min, Math.min(max, value));
  }
  settings.count = Math.round(settings.count);
  return settings;
}

const TAU = Math.PI * 2;
const radians = angle => angle * Math.PI / 180;

function ringAxes(yaw, tiltX, tiltY) {
  const [a, b, c] = [tiltX, tiltY, yaw].map(radians);
  const [ca, cb, cc] = [Math.cos(a), Math.cos(b), Math.cos(c)];
  const [sa, sb, sc] = [Math.sin(a), Math.sin(b), Math.sin(c)];
  // Rotate about X, then Y, then Z. Columns are local X and Y in world coordinates.
  return [[cc * cb, sc * cb, -sb], [cc * sb * sa - sc * ca, sc * sb * sa + cc * ca, cb * sa]];
}

function contours(s, offset=0) {
  const b = s.baseRadius * (s.baseShape === 'circle' ? 1 : s.baseAspect);
  const r = s.ringRadius * (s.ringShape === 'circle' ? 1 : s.ringAspect);
  const [ux,uy] = ringAxes(s.yaw,s.tiltX,s.tiltY);
  const phase=radians(s.twist);
  function ellipse(a,b,t) {
    const c=Math.cos(t), h=Math.sin(t);
    if (!offset) return [a*c,b*h];
    // A parallel curve keeps a fixed normal distance even near an oval's tips.
    const nc=c/a, nh=h/b, n=Math.hypot(nc,nh);
    return [a*c+offset*nc/n,b*h+offset*nh/n];
  }
  function base(t) { const [x,y]=ellipse(s.baseRadius,b,t); return [s.originX+x,s.originY+y,0]; }
  function guide(t) {
    const [x,y]=ellipse(s.ringRadius,r,t+phase);
    return [s.originX+s.x,s.originY+s.y,s.z].map((p,k)=>p+ux[k]*x+uy[k]*y);
  }
  return {base,guide};
}

function rodBetween(base,guide,s) {
  const direction=guide.map((p,k)=>p-base[k]), reach=Math.hypot(...direction);
  const axisDefined=reach>1e-8, length=axisDefined?(s.stockLength || reach+s.overhang):0;
  const tip=axisDefined?base.map((p,k)=>p+direction[k]*length/reach):[...base];
  return {base,guide,tip,length,reach,axisDefined,fits:axisDefined && length+1e-8>=reach};
}

// A smooth local arch trims the foot along the same straight post axis.
// Keep the original footprint for the slat orientation and the mounting joint.
function trimFoot(rod,s,angle,span,ceiling) {
  if (!s.openingHeight || !rod.fits || rod.guide[2]<=0) return rod;
  const offset=angle-radians(s.openingAngle);
  const distance=Math.abs(Math.atan2(Math.sin(offset),Math.cos(offset)));
  const halfWidth=Math.min(Math.PI*.45,span*.34);
  if (distance>=halfWidth) return rod;
  const height=s.openingHeight*(1+Math.cos(Math.PI*distance/halfWidth))*.5;
  const rise=Math.min(height,Math.max(0,ceiling));
  const fraction=rise/rod.guide[2];
  return {...rod,footprint:rod.base,base:rod.base.map((v,k)=>v+(rod.guide[k]-v)*fraction),
    reach:rod.reach*(1-fraction),length:rod.length-rod.reach*fraction,
    cutBeyondJoint:height>ceiling+1e-7};
}

/** Straight rods between two corresponding anchors, optionally extended beyond the guide.
 * With a fixed stockLength, guide is the desired contact and tip is the actual endpoint.
 */
export function buildStraws(input = {}) {
  const settings = normalizeSettings(input);
  const s = settings;
  const contour = contours(s);
  const straws = [], baseLoop = [], ringLoop = [];
  const bounds = { min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity] };
  function include(point) {
    for (let d = 0; d < 3; d++) {
      bounds.min[d] = Math.min(bounds.min[d], point[d]);
      bounds.max[d] = Math.max(bounds.max[d], point[d]);
    }
  }
  // Use a multiple of count so every attachment is exactly a vertex of its displayed loop.
  const stride = Math.ceil(120 / s.count);
  const sections = stride * s.count;
  for (let i = 0; i < sections; i++) {
    const t = TAU * i / sections;
    const guide=contour.guide(t);
    const rod=trimFoot(rodBetween(contour.base(t),guide,s),s,t,TAU,guide[2]-s.diameter/2);
    const base=rod.base;
    baseLoop.push(base);
    ringLoop.push(guide);
    include(base);
    include(guide);
    if (i % stride !== 0) continue;

    include(rod.tip);
    straws.push(rod);
  }
  return { settings, baseLoop, ringLoop, straws, bounds };
}

// Each independently moving guide has its own grounded array of straight rods.
export const MAX_RINGS = 6;
const ROW_PITCH=1.15;
const MAX_WALL_INTERVALS=210;
const length3=(p,q)=>Math.hypot(p[0]-q[0],p[1]-q[1],p[2]-q[2]);
const subtract=(p,q)=>p.map((v,k)=>v-q[k]);
const dot3=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
const cross3=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const unit3=a=>a.map(v=>v/(Math.hypot(...a)||1));

function bounded(value,fallback,[min,max]) {
  return (typeof value==='number' || (typeof value==='string' && value.trim())) && Number.isFinite(Number(value))
    ? Math.min(max,Math.max(min,Number(value))) : fallback;
}
function ringSettings(input) {
  const ring=normalizeSettings(input);
  ring.arcStart=bounded(input?.arcStart,0,LIMITS.arcStart);
  ring.arcSpan=bounded(input?.arcSpan,360,LIMITS.arcSpan);
  ring.wallMode=input?.wallMode===true;
  ring.wallRows=Math.round(bounded(input?.wallRows,2,LIMITS.wallRows));
  if (ring.wallMode) { ring.profile='round'; ring.openingHeight=0; }
  if (ring.wallMode && input?.uprightWall) {
    Object.assign(ring,{uprightWall:true,ringRadius:ring.baseRadius,ringShape:ring.baseShape,
      ringAspect:ring.baseAspect,stockLength:0,overhang:0});
    if (input.fanBeforeWall) ring.fanBeforeWall=ringSettings({...input.fanBeforeWall,wallMode:false});
  }
  return ring;
}

export function setTubeRows(input,rows) {
  const ring=ringSettings(input);
  if(rows===1) return ringSettings({...(ring.fanBeforeWall||ring),originX:ring.originX,originY:ring.originY,wallMode:false});
  const initial=ring.wallMode?{}:{x:0,y:0,yaw:0,tiltX:0,tiltY:0,twist:0};
  return ringSettings({...ring,...initial,wallRows:rows,uprightWall:true,wallMode:true,
    fanBeforeWall:ring.wallMode?ring.fanBeforeWall:ring});
}
export function normalizeAssembly(input={}) {
  const list=Array.isArray(input?.rings) && input.rings.length ? input.rings.slice(0,MAX_RINGS) : [input];
  return {rings:list.map(ringSettings), selected:Math.round(bounded(input?.selected,0,[0,list.length-1]))};
}
export function nestedRing(existingRings,selected=0) {
  const rings=Array.isArray(existingRings)?existingRings.map(ringSettings):[];
  if (!rings.length) return ringSettings(DEFAULTS);
  if (rings.length>=MAX_RINGS)return null;
  const host=rings[selected]??rings[0];
  const concentric=rings.filter(r=>r.originX===host.originX && r.originY===host.originY);
  const s=concentric.reduce((a,b)=>a.baseRadius<b.baseRadius?a:b);
  const next=ringSettings({...s, baseRadius:s.baseRadius*.70, ringRadius:s.ringRadius*.70,
    x:s.x*.70,y:s.y*.70,z:s.z*.86,diameter:s.diameter*.78,overhang:s.overhang*.70,
    wallMode:false, count:Math.max(6,Math.round(s.count*.78))});
  return checkedAssembly({rings:[...rings,next]}).valid?next:null;
}

// Place the new footprint beside the selected one. Also test other edges
// when a neighbour or the site boundary already occupies that position.
export function besideRing(input, {fullCircle=false}={}) {
  const state=normalizeAssembly(input);
  if(state.rings.length>=MAX_RINGS)return null;
  const model=checkedAssembly(state);
  if(!model.valid)return null;
  const selected=state.rings[state.selected];
  const shape=fullCircle ? ringSettings({...DEFAULTS,baseShape:'circle',ringShape:'circle',profile:'round',
    x:0,y:0,yaw:0,tiltX:0,tiltY:0,twist:24}) : selected;
  const original=checkedAssembly(shape);
  if(!original.valid)return null;
  function footprint(layer) {
    const r=layer.settings;
    const half=[r.baseRadius,r.baseRadius*(r.baseShape==='oval'?r.baseAspect:1)], center=[r.originX,r.originY];
    return {min:half.map((v,i)=>Math.min(layer.bounds.min[i],center[i]-v)),
      max:half.map((v,i)=>Math.max(layer.bounds.max[i],center[i]+v))};
  }
  const box=footprint(original.layers[0]), boxes=model.layers.map(footprint);
  const target=[selected.originX,selected.originY], origin=[shape.originX,shape.originY];
  const gap=Math.max(300,2*shape.diameter), candidates=[];
  for(const other of boxes)for(const axis of [0,1])for(const sign of [1,-1]) {
    const pos=[...target];
    pos[axis]=sign>0 ? Math.ceil(other.max[axis]+gap-(box.min[axis]-origin[axis])) :
      Math.floor(other.min[axis]-gap-(box.max[axis]-origin[axis]));
    if(pos.some((p,i)=>p<LIMITS[i?'originY':'originX'][0]||p>LIMITS[i?'originY':'originX'][1]))continue;
    const offset=pos.map((p,i)=>p-origin[i]);
    if(boxes.some(b=>[0,1].every(i=>box.min[i]+offset[i]<b.max[i]+gap && box.max[i]+offset[i]>b.min[i]-gap)))continue;
    candidates.push({pos,distance:Math.hypot(pos[0]-target[0],pos[1]-target[1]),axis,sign});
  }
  // Prefer the X direction for a row of columns while it remains nearby.
  candidates.sort((a,b)=>a.axis-b.axis || a.distance-b.distance || b.sign-a.sign);
  for(const {pos} of candidates){
    const next=ringSettings({...shape,originX:pos[0],originY:pos[1]});
    if(checkedAssembly({rings:[...state.rings,next]}).valid)return next;
  }
  return null;
}
export function photoAssembly() {
  return normalizeAssembly({rings:[
    {baseRadius:1950,baseAspect:.88,ringRadius:1800,ringAspect:.84,x:80,y:35,z:3500,
      yaw:9,tiltX:-25,tiltY:-25,twist:24,count:31,diameter:66,overhang:790,arcStart:100,arcSpan:150},
    {baseRadius:1330,baseAspect:.91,ringRadius:1170,ringAspect:.86,x:-60,y:50,z:2890,
      yaw:-6,tiltX:19,tiltY:-12,twist:-45,count:25,diameter:52,overhang:540,arcStart:-79,arcSpan:120},
    {baseRadius:870,baseAspect:.95,ringRadius:740,ringAspect:.90,x:28,y:-25,z:2020,
      yaw:12,tiltX:-14,tiltY:22,twist:22,count:15,diameter:47,overhang:460,arcStart:123,arcSpan:92}
  ]});
}
export function wallAssembly() {
  return normalizeAssembly({rings:[{...DEFAULTS,baseShape:'circle',ringShape:'circle',
    baseRadius:1020,ringRadius:1020,x:0,y:0,z:2250,tiltX:0,tiltY:0,yaw:0,twist:0,
    profile:'round',diameter:76,overhang:0,wallMode:true,wallRows:2,arcStart:0,arcSpan:360}]});
}

export function openingPairAssembly() {
  return normalizeAssembly({rings:[
    {originX:-2330,originY:130,baseRadius:2150,baseAspect:.76,ringRadius:760,ringAspect:.76,
      x:1040,y:70,z:4200,yaw:4,tiltX:8,tiltY:-8,twist:13,count:68,diameter:37,overhang:65,
      openingAngle:-53,openingHeight:1900},
    {originX:2280,originY:-140,baseRadius:1660,baseAspect:.80,ringRadius:800,ringAspect:.78,
      x:-770,y:30,z:3180,yaw:-4,tiltX:-6,tiltY:7,twist:-15,count:62,diameter:38,overhang:58,
      openingAngle:-132,openingHeight:1660}
  ]});
}

function wallStations(contour, start, span, diameter) {
  const samples=Math.max(60,Math.ceil(360*span/TAU));
  const cumulative=[0];
  let lastB=contour.base(start),lastG=contour.guide(start);
  for (let i=1;i<=samples;i++) {
    const t=start+span*i/samples, b=contour.base(t),g=contour.guide(t);
    cumulative.push(cumulative[i-1]+Math.max(length3(lastB,b),length3(lastG,g)));
    lastB=b;lastG=g;
  }
  const intervals=Math.max(3,Math.ceil(cumulative.at(-1)/(diameter*1.55)));
  function lengthAt(f) {
    const x=Math.max(0,Math.min(samples,f*samples)),i=Math.min(samples-1,Math.floor(x));
    return cumulative[i]+(cumulative[i+1]-cumulative[i])*(x-i);
  }
  function angle(f) {
    const distance=cumulative.at(-1)*f;
    let lo=0,hi=samples;
    while (hi-lo>1) {const mid=(lo+hi)>>1;if(cumulative[mid]<=distance)lo=mid;else hi=mid;}
    return start+span*(lo+(distance-cumulative[lo])/(cumulative[hi]-cumulative[lo]||1))/samples;
  }
  return {intervals,angle,lengthAt};
}

function emptyBounds() {return {min:[Infinity,Infinity,Infinity],max:[-Infinity,-Infinity,-Infinity]};}
function extend(bounds,p,radius=0) {
  for (let k=0;k<3;k++) {
    bounds.min[k]=Math.min(bounds.min[k],p[k]-radius);
    bounds.max[k]=Math.max(bounds.max[k],p[k]+radius);
  }
}

// With alternating half-steps the centre on the next circle is one tube
// diameter away from both neighbouring centres. The resulting zigzag of
// real tangencies is a closed barrier (or an endpoint-to-endpoint wall).
function touchingCircleRows(s,span) {
  if (!s.wallMode || (s.baseShape!=='circle' && s.baseAspect!==1) ||
      (s.ringShape!=='circle' && s.ringAspect!==1) ||
      Math.abs(s.baseRadius-s.ringRadius)>1e-8 || s.x!==0 || s.y!==0 ||
      s.tiltX!==0 || s.tiltY!==0 || (s.twist+s.yaw)%360!==0) return null;
  const d=s.diameter;
  let best=null;
  for(let intervals=3;intervals<=MAX_WALL_INTERVALS;intervals++) {
    const half=span/(2*intervals),sin=Math.sin(half),cos=Math.cos(half);
    const chord=2*s.baseRadius*sin;
    if(chord<d-1e-8 || chord>=2*d)continue;
    const radii=[s.baseRadius]; let minStep=Infinity;
    for(let j=1;j<s.wallRows;j++) {
      const r=radii[j-1],h2=d*d-(r*sin)**2;
      if(h2<=0)break;
      const next=r*cos+Math.sqrt(h2),step=next-r;
      // The outer guide must clear the material of the neighbouring row.
      if(step<=.53*d || (j>=2 && next-radii[j-2]<d-1e-8))break;
      minStep=Math.min(minStep,step);
      radii.push(next);
    }
    const score=Math.abs(chord/d-1.30);
    if(radii.length===s.wallRows && (!best||score<best.score))
      best={intervals,radii,minStep,score};
  }
  return best;
}

// Start with equally spaced feet along the oval. In each successive row a new
// centre sits on the outward intersection of the two neighbours' contact circles.
// Extending the parameter beyond an open sector keeps the stagger at both ends.
function touchingOvalRows(s,start,span) {
  if(!s.wallMode || s.baseShape!=='oval' || s.ringShape!=='oval' || s.baseAspect===1 ||
     s.ringAspect!==s.baseAspect || s.ringRadius!==s.baseRadius ||
     s.x || s.y || s.yaw || s.tiltX || s.tiltY || s.twist)return null;
  const source=contours(s);
  const map=wallStations(source,start,TAU,s.diameter);
  const perimeter=map.lengthAt(1), arcLength=map.lengthAt(span/TAU);
  const intervals=Math.max(3,Math.round(arcLength/(1.30*s.diameter)));
  if(intervals>MAX_WALL_INTERVALS)return null;
  const halfPitch=span/(2*intervals);
  function foot(row,t) {
    if(row===0) {
      const fraction=(t-start)/span*arcLength/perimeter;
      return source.base(map.angle(fraction-Math.floor(fraction)));
    }
    const a=foot(row-1,t-halfPitch),b=foot(row-1,t+halfPitch);
    const dx=b[0]-a[0],dy=b[1]-a[1], chord=Math.hypot(dx,dy);
    const h=Math.sqrt(Math.max(0,s.diameter**2-chord**2/4))/(chord||1);
    return [(a[0]+b[0])/2+h*dy,(a[1]+b[1])/2-h*dx,0];
  }
  return {intervals,contour(row) {
    return {base:t=>foot(row,t),guide(t){const [x,y]=foot(row,t);return [x,y,s.z];}};
  }};
}

// A slat is broad along u; v points through its narrow thickness. Use the same
// material frame for the bolt, the solid collision test, and the displayed post.
function localTangent(base,s){return [s.originY-base[1],base[0]-s.originX,0];}

// Use the upright packing as the station pattern, even after the ring moves.
// First twist straight tubes in the wall's own frame, then rotate their axes
// about the footprint centre and intersect each one with the actual ground.
function shapedWall(s,start,span) {
  const baseAspect=s.baseShape==='circle'?1:s.baseAspect;
  const guideAspect=s.ringShape==='circle'?1:s.ringAspect;
  if(!s.wallMode || !(s.tiltX || s.tiltY || s.twist || s.yaw || s.x || s.y) ||
    Math.abs(guideAspect-baseAspect)>1e-9 || s.ringRadius!==s.baseRadius ||
    s.overhang!==0 || s.stockLength!==0)return null;
  const flat={...s,ringShape:s.baseShape,ringAspect:s.baseAspect,
    originX:0,originY:0,x:0,y:0,tiltX:0,tiltY:0,twist:0,yaw:0};
  const circle=touchingCircleRows(flat,span), oval=circle?null:touchingOvalRows(flat,start,span);
  const packing=circle||oval;
  if(!packing)return null;
  const phase=radians(s.twist), turn=radians(s.yaw), ca=Math.cos(turn),sa=Math.sin(turn);
  const [ux,uy]=ringAxes(0,s.tiltX,s.tiltY),uz=cross3(ux,uy);
  const rotate=(x,y,z)=>ux.map((v,i)=>x*v+y*uy[i]+z*uz[i]);
  const center=rotate(s.x,s.y,s.z);
  // Phase and rotation cancel on a circle. On an oval they act differently:
  // the first advances a station along the perimeter, the second rotates it.
  const angularShift=baseAspect===1?Math.abs(Math.sin((phase+turn)/2)):
    Math.abs(Math.sin(phase/2))+Math.abs(Math.sin(turn/2));
  const strain=angularShift+Math.hypot(s.x,s.y)/Math.max(s.z,1);
  const extra=s.diameter*strain*1.3;
  const rigid=strain<1e-12;
  return {intervals:packing.intervals,center,normal:uz,extra,rigid,
    railRadius:circle?Math.min(32,s.diameter*.22,(circle.minStep-s.diameter/2)*.88):Math.min(32,s.diameter*.13),
    contour(row) {
      const original=oval?oval.contour(row):contours(flat,circle.radii[row]-s.baseRadius);
      function foot(t) {
        const p=original.base(t), r=Math.hypot(p[0],p[1]);
        const scale=1+row*extra/Math.max(1,r);
        return [p[0]*scale,p[1]*scale];
      }
      function guide(t) {
        const [x,y]=foot(t+phase),p=rotate(ca*x-sa*y+s.x,sa*x+ca*y+s.y,s.z);
        return [s.originX+p[0],s.originY+p[1],p[2]];
      }
      function base(t) {
        const lower=rotate(...foot(t),0),g=guide(t);
        const f=lower[2]/(g[2]-lower[2] || 1e-9);
        return [s.originX+lower[0]-f*(g[0]-s.originX-lower[0]),
          s.originY+lower[1]-f*(g[1]-s.originY-lower[1]),0];
      }
      return {base,guide};
    }};
}

function postFrame(rod,s) {
  const axis=unit(sub(rod.tip,rod.base));
  let tangent=localTangent(rod.footprint||rod.base,s);
  tangent=sub(tangent,mul(axis,dot(tangent,axis)));
  if(sq(tangent)<1e-6)tangent=cross(axis,Math.abs(axis[2])<.8?basis[2]:basis[1]);
  const u=unit(tangent);
  return {axis,u,v:cross(axis,u)};
}

function postJoint(rod,s,railRadius,railTangent,topMounted) {
  const {axis,u,v}=postFrame(rod,s), d=s.diameter;
  const radius=Math.min(d*.071,railRadius*.40);
  const headRadius=radius*2.15;
  if(topMounted) {
    // Touching rows leave no free side face. Mount the rail to a plug in
    // each real tube end, with an axial screw through the top of the rail.
    const capThickness=Math.min(3,d*.044);
    const spacer=rod.endAllowance||0, seat=add(rod.tip,mul(axis,capThickness));
    const railPoint=add(seat,mul(axis,railRadius+spacer));
    return {railPoint,start:add(railPoint,mul(axis,railRadius)),end:sub(rod.tip,mul(axis,Math.min(d*.36,rod.length*.4))),
      radius,headRadius,endHead:false,capCenter:rod.tip,capNormal:axis,capRadius:d*.42,capThickness,
      ...(spacer>1e-5?{spacerStart:seat,spacerEnd:add(seat,mul(axis,spacer)),spacerRadius:headRadius*.91}:{})};
  }
  // Common normal to the inclined post and its local rail tangent. Offset
  // the rail beyond the *entire* rectangular post, including its corners.
  let normal=cross(axis,railTangent);
  if(sq(normal)<1e-14)normal=v; else normal=unit(normal);
  if(dot(normal,v)<0)normal=mul(normal,-1);
  const nu=Math.abs(dot(normal,u)), nv=Math.abs(dot(normal,v));
  const isSlat=s.profile==='slat', ru=d*.5, rv=d*.18;
  const support=isSlat?nu*ru+nv*rv:ru;
  const sideU=ru/(nu||1e-12),sideV=rv/(nv||1e-12);
  const sideDepth=isSlat?Math.min(sideU,sideV):ru;
  // Seat the outer washer flat on the face that the oblique bore exits.
  const face=sideU<sideV?u:v;
  const endNormal=isSlat?mul(face,-Math.sign(dot(normal,face))):mul(normal,-1);
  // Reserve solid material above a transverse bore even when the stock
  // finishes exactly at the design guide. An exposed pin spans the setback.
  const height=Math.min(rod.reach,rod.length-headRadius*1.5);
  const center=add(rod.base,mul(axis,height));
  const railPoint=add(center,mul(normal,support+railRadius+d*.025));
  return {railPoint,start:add(railPoint,mul(normal,railRadius)),end:sub(center,mul(normal,sideDepth)),
    spacerStart:add(center,mul(normal,sideDepth)),spacerEnd:sub(railPoint,mul(normal,railRadius)),
    spacerRadius:headRadius*.91,radius,headRadius,endNormal,endHead:true};
}

function buildLayer(s,index) {
  const rows=s.wallMode?s.wallRows:1;
  const start=radians(s.arcStart),span=radians(s.arcSpan),closed=s.arcSpan===360;
  const pack=touchingCircleRows(s,span);
  const oval=touchingOvalRows(s,start,span);
  const shaped=shapedWall(s,start,span);
  const offsets=Array.from({length:rows},(_,i)=>pack?pack.radii[i]-s.baseRadius:i*s.diameter*ROW_PITCH);
  const railRadius=shaped ? shaped.railRadius : pack ? Math.min(32,s.diameter*.22,(pack.minStep-s.diameter/2)*.88) :
    oval ? Math.min(32,s.diameter*.13) : Math.min(32,Math.max(3,s.diameter*.30));
  const packed=pack||oval||shaped;
  const stations=packed?{intervals:packed.intervals,angle:f=>start+span*f}:
    s.wallMode?wallStations(contours(s,offsets.at(-1)),start,span,s.diameter):null;
  const intervals=stations?Math.min(MAX_WALL_INTERVALS,stations.intervals):s.count-(closed?0:1);
  const issues=[],bounds=emptyBounds(),straws=[],ringLoops=[],baseLoops=[],openingAngles=[],fasteners=[];
  if(stations?.intervals>MAX_WALL_INTERVALS) issues.push('Obwód wymaga więcej niż '+MAX_WALL_INTERVALS+' tub w rzędzie. Zwiększ średnicę tub albo zmniejsz obwód.');
  let tooLow=false,cutBeyondJoint=false,shortCount=0,degenerate=0;
  for (let row=0;row<rows;row++) {
    const contour=shaped?shaped.contour(row):oval?oval.contour(row):contours(s,offsets[row]);
    const shift=row%2/2;
    const count=intervals+(closed||shift?0:1);
    const stationsOnRow=[];
    const stationAngle=j=>stations?stations.angle((j+shift)/intervals):start+(j+shift)*span/intervals;
    // A plug belongs on a real end. If any stock projects past the design
    // guide, retain the editable ring height and use transverse joints instead.
    const topMounted=s.wallMode && (s.stockLength?
      Array.from({length:count},(_,j)=>stationAngle(j)).every(t=>
        Math.abs(s.stockLength-length3(contour.base(t),contour.guide(t)))<1e-6):s.overhang===0);
    function at(angle) {
      const rod=rodBetween(contour.base(angle),contour.guide(angle),s);
      // A square-cut tube that crosses the top section obliquely must
      // extend by its projected half-diameter to cover that section in full.
      // The axial plug and its rail attach to this actual, extended end.
      if(shaped && !shaped.rigid && rod.axisDefined){
        const axis=unit3(subtract(rod.guide,rod.base)), c=Math.min(1,dot3(axis,shaped.normal));
        if(c>1e-4){
          const allowance=.5*s.diameter*Math.sqrt(Math.max(0,1-c*c))/c;
          rod.endAllowance=allowance;
          rod.length+=allowance;
          rod.tip=rod.guide.map((v,k)=>v+allowance*axis[k]);
        }
      }
      const tangent=unit(sub(contour.guide(angle+.0001),contour.guide(angle-.0001)));
      const joint=postJoint(rod,s,railRadius,tangent,topMounted);
      if (!s.openingHeight) return {angle,rod,joint};
      const lowestMount=Math.min(rod.guide[2],joint.start[2],joint.end[2],joint.railPoint[2])-joint.headRadius;
      const trimmed=trimFoot(rod,s,angle,span,lowestMount);
      if(trimmed.cutBeyondJoint)cutBeyondJoint=true;
      return {angle,rod:trimmed,joint};
    }
    for(let j=0;j<count;j++) {
      const station=at(stationAngle(j));
      const {angle,rod,joint}=station;
      if(!rod.axisDefined)degenerate++; else if(!rod.fits)shortCount++;
      if(rod.tip[2]<-1e-8)tooLow=true;
      fasteners.push({...joint,row,rodIndex:straws.length});
      straws.push({...rod,angle,row,ringIndex:index});
      extend(bounds,rod.base,s.diameter/2);extend(bounds,rod.tip,s.diameter/2);
      extend(bounds,joint.start,joint.headRadius);extend(bounds,joint.end,joint.headRadius);
      stationsOnRow.push(station);
    }
    // Sample between consecutive real fixings in their unwrapped order.
    // On an open row the last fixing is the physical end of the rail.
    const ring=[],base=[];
    for(let j=0;j<count;j++) {
      const entry=stationsOnRow[j];
      ring.push(entry.joint.railPoint);base.push(entry.rod.base);
      if(row===0)openingAngles.push(entry.angle);
      if(j+1===count && !closed)break;
      const next=stationsOnRow[(j+1)%count].angle+(j+1===count?TAU:0);
      const width=next-entry.angle;
      const divisions=Math.max(1,Math.ceil(width/(TAU/120)));
      for(let i=1;i<divisions;i++){
        const between=at(entry.angle+width*i/divisions);
        ring.push(between.joint.railPoint);base.push(between.rod.base);
        if(row===0)openingAngles.push(between.angle);
      }
    }
    for(const p of ring) {extend(bounds,p,railRadius); if(p[2]<railRadius)tooLow=true;}
    for(const p of base)extend(bounds,p);
    ringLoops.push(ring);baseLoops.push(base);
  }
  if(tooLow)issues.push('Obręcz lub koniec tuby schodzi poniżej podłoża. Podnieś pierścień lub zmniejsz pochylenie.');
  if(cutBeyondJoint)issues.push('Krawędź wejścia dochodzi do mocowania górnej obręczy.');
  if(s.openingHeight && straws.every(r=>r.base[2]>1e-6))issues.push('Żadna słomka tej kolumny nie sięga już podłoża.');
  if(shortCount)issues.push('Za krótki materiał. Do obręczy nie sięga '+shortCount+' elementów.');
  if(degenerate)issues.push('Punkt podstawy pokrywa się z mocowaniem obręczy. Podnieś lub przesuń pierścień.');
  const layer={settings:s,railClosed:closed,fasteners,ringLoops,baseLoops,openingAngles,ringLoop:ringLoops[0],baseLoop:baseLoops[0],straws,bounds,railRadius,issues};
  if(s.wallMode) {
    layer.wallCoverage=wallCoverage(layer,shaped);
    Object.assign(layer.wallCoverage,packed && (!shaped || shaped.rigid)?contactChain(layer,closed):{solidBarrier:false});
    if(shaped)layer.wallCoverage.extraRowSpacingMM=shaped.extra;
    if(layer.wallCoverage.solidBarrier) {
      // The analytic circles touch between mesh samples. All radial lines
      // must cross the chain; an inscribed polygon can leave a sub-mm sliver.
      layer.wallCoverage.continuous=true;
      layer.wallCoverage.maxGapMM=0;
    }
    if(!layer.wallCoverage.continuous || (s.uprightWall && !shaped && !layer.wallCoverage.solidBarrier))
      issues.push('Między rzędami tub zostaje prześwit. Zmień kształt lub średnicę tub.');
  }
  return layer;
}

function contactChain(layer,closed) {
  const {settings:s,straws}=layer;
  const rows=Array.from({length:s.wallRows},()=>[]);
  for(const rod of straws){rod.contactAngles=[];rows[rod.row].push(rod);}
  let maxContactErrorMM=0,contacts=0;
  const record=(a,b)=>{
    const dir=unit3(subtract(b.guide,a.guide)),{u,v}=postFrame(a,s);
    a.contactAngles.push(Math.atan2(dot3(dir,v),dot3(dir,u)));
  };
  for(let i=1;i<rows.length;i++) {
    const even=i%2?rows[i-1]:rows[i],odd=i%2?rows[i]:rows[i-1];
    for(let j=0;j<odd.length;j++) {
      const neighbors=[even[j],even[closed?(j+1)%even.length:j+1]];
      for(const other of neighbors) {
        if(!other)return {solidBarrier:false};
        const r=odd[j];
        // In an inclined parallel bundle the feet are cut on the ground:
        // horizontal distances can exceed a diameter. Both top ends share
        // a plane perpendicular to the axes. Their normal separation is
        // invariant all the way down to that common cut.
        const axis=unit3(subtract(r.guide,r.base)),otherAxis=unit3(subtract(other.guide,other.base));
        const delta=subtract(r.guide,other.guide);
        maxContactErrorMM=Math.max(maxContactErrorMM,Math.hypot(...cross3(axis,otherAxis))*Math.max(r.reach,other.reach),
          Math.abs(dot3(delta,axis)),Math.abs(Math.hypot(...cross3(delta,axis))-s.diameter));
        record(r,other);record(other,r);contacts++;
      }
    }
  }
  return {solidBarrier:contacts>0 && maxContactErrorMM<1e-6 && straws.every(r=>r.fits),contacts,maxContactErrorMM};
}

export function buildAssembly(input={}) {
  const settings=normalizeAssembly(input);
  const layers=settings.rings.map(buildLayer),bounds=emptyBounds(),issues=[];
  layers.forEach((layer,i)=>{
    extend(bounds,layer.bounds.min);extend(bounds,layer.bounds.max);
    for (const message of layer.issues) issues.push('Pierścień '+(i+1)+'. '+message);
  });
  return {settings,layers,bounds,issues,valid:issues.length===0};
}

// Look radially through each wall section. Intersect the actual finite tube
// (inscribed 16-sided prism, as drawn) with the section plane, then union its
// occupied angular intervals. This catches holes hidden in a side view.
function rodPrism(rod,radius,s) {
  const axis=unit3(subtract(rod.tip,rod.base));
  if(axis[2]<=1e-8)return null;
  let tangent=localTangent(rod.base,s);
  const overlap=dot3(tangent,axis);
  tangent=tangent.map((v,k)=>v-axis[k]*overlap);
  if(Math.hypot(...tangent)<1e-5) tangent=cross3(axis,Math.abs(axis[2])<.8?[0,0,1]:[0,1,0]);
  const u=unit3(tangent),v=cross3(axis,u);
  const vertices=[];
  for(const anchor of [rod.base,rod.tip])for(let i=0;i<16;i++) {
    const t=TAU*i/16;
    const rim=u.map((c,k)=>radius*(c*Math.cos(t)+v[k]*Math.sin(t)));
    const shift=anchor===rod.base?rim[2]/axis[2]:0;
    vertices.push(anchor.map((x,k)=>x+rim[k]-axis[k]*shift));
  }
  return vertices;
}

function angularGap(prisms,center,ux,uy,start,span) {
  const originX=dot3(center,ux), originY=dot3(center,uy), normal=cross3(ux,uy);
  const originZ=dot3(center,normal),end=start+span,intervals=[];
  let maxRadius=0;
  for(const prism of prisms) {
    const depths=prism.map(p=>dot3(p,normal)-originZ);
    let anchor,lo=Infinity,hi=-Infinity;
    function project(p) {
      const x=dot3(p,ux)-originX,y=dot3(p,uy)-originY;
      const polar=Math.atan2(y,x);
      if(anchor===undefined)anchor=polar;
      const relative=Math.atan2(Math.sin(polar-anchor),Math.cos(polar-anchor));
      lo=Math.min(lo,relative);hi=Math.max(hi,relative);
      maxRadius=Math.max(maxRadius,Math.hypot(x,y));
    }
    function intersect(a,b) {
      const da=depths[a],db=depths[b];
      if(Math.abs(da)<1e-7)project(prism[a]);
      if(da*db<0) {
        const f=da/(da-db);
        project(prism[a].map((x,k)=>x+f*(prism[b][k]-x)));
      }
    }
    const n=prism.length/2;
    for(let i=0;i<n;i++) {
      const j=(i+1)%n;
      intersect(i,j);intersect(i+n,j+n);intersect(i,i+n);
    }
    if(anchor===undefined)continue;
    for(let shift=-1;shift<=2;shift++) {
      const a=Math.max(start,anchor+lo+shift*TAU), b=Math.min(end,anchor+hi+shift*TAU);
      if(b>a)intervals.push([a,b]);
    }
  }
  let last=start,gap=0;
  intervals.sort((a,b)=>a[0]-b[0]);
  for(const [a,b] of intervals){gap=Math.max(gap,a-last);last=Math.max(last,b);}
  gap=Math.max(gap,end-last);
  return gap*Math.max(maxRadius,1);
}

function wallCoverage(layer,shaped) {
  const s=layer.settings, contour=shaped?shaped.contour(0):contours(s), start=radians(s.arcStart),span=radians(s.arcSpan);
  const prisms=layer.straws.filter(rod=>rod.fits).map(rod=>rodPrism(rod,s.diameter/2,s)).filter(Boolean);
  const vertical=layer.straws.every(rod=>Math.hypot(rod.base[0]-rod.guide[0],rod.base[1]-rod.guide[1])<1e-6
    && Math.abs(rod.guide[2]-s.z)<1e-6);
  const levels=vertical?[.5]:[0,.125,.25,.375,.5,.625,.75,.875,1];
  let maxGapMM=0;
  for(const f of levels) {
    const center=shaped?[s.originX+shaped.center[0]*f,s.originY+shaped.center[1]*f,shaped.center[2]*f]:
      [s.originX+s.x*f,s.originY+s.y*f,s.z*f];
    const normal=shaped?shaped.normal.map((v,i)=>f*v+(i===2?1-f:0)):null;
    function radial(t) {
      const base=contour.base(t),guide=contour.guide(t);
      const dir=subtract(guide,base);
      const along=normal?dot3(subtract(center,base),normal)/dot3(dir,normal):f;
      return base.map((x,k)=>x+along*dir[k]-center[k]);
    }
    const a=radial(0),b=radial(Math.PI/2),cross=cross3(a,b);
    if(Math.hypot(...cross)<1e-6*Math.hypot(...a)*Math.hypot(...b)+1e-5)
      return {maxGapMM:Math.max(s.baseRadius,s.ringRadius),sampled:true,continuous:false,sections:levels.length};
    const ux=unit3(a),uy=cross3(unit3(cross),ux);
    const angle=t=>{const p=radial(t);return Math.atan2(dot3(p,uy),dot3(p,ux));};
    const from=angle(start),to=angle(start+span);
    const sweep=s.arcSpan===360?TAU:((to-from+TAU)%TAU);
    maxGapMM=Math.max(maxGapMM,angularGap(prisms,center,ux,uy,from,sweep));
  }
  return {maxGapMM,sampled:!vertical,continuous:maxGapMM<=1e-5,sections:levels.length};
}

// All coordinates and clearances are in mm. Contact along a mounting rail and
// tangency are allowed; test interiors a few micrometres inside each profile.
const inset = 0.003;
const add=(a,b)=>[a[0]+b[0],a[1]+b[1],a[2]+b[2]];
const sub=subtract;
const mul=(v,s)=>[v[0]*s,v[1]*s,v[2]*s];
const dot=dot3;
const cross=cross3;
const sq=v=>dot(v,v);
const unit=v=>mul(v,1/(Math.sqrt(sq(v))||1));
const clamp=x=>Math.max(0,Math.min(1,x));
const basis=[[1,0,0],[0,1,0],[0,0,1]];

// Closest points on bounded axes, including parallel axes and both ends.
function axesDistance(a,b) {
  const w=sub(a.start,b.start), u=a.delta, v=b.delta;
  const uu=a.axisSq, vv=b.axisSq, uv=dot(u,v), uw=dot(u,w), vw=dot(v,w);
  const denom=uu*vv-uv*uv;
  let s=denom>uu*vv*1e-12?clamp((uv*vw-vv*uw)/denom):0;
  let t=(uv*s+vw)/vv;
  if(t<0){t=0;s=clamp(-uw/uu);}
  else if(t>1){t=1;s=clamp((uv-uw)/uu);}
  const gap=sub(add(w,mul(u,s)),mul(v,t));
  return {square:sq(gap),s,t};
}

function rodSolid(rod,settings) {
  const {axis,u,v}=postFrame(rod,settings), d=settings.diameter, slat=settings.profile==='slat';
  const ru=d/2-inset, rv=(slat?d*.18:d/2)-inset;
  const supportRadius=(x,y)=>slat?Math.abs(x)+Math.abs(y):Math.hypot(x,y);
  const topDrop=supportRadius(ru*u[2],rv*v[2]);
  if(axis[2]<=1e-7 || rod.tip[2]-topDrop<=inset)return null;
  const foot=add(rod.base,mul(axis,inset/axis[2])), tip=sub(rod.tip,mul(axis,inset));
  const footU=sub(u,mul(axis,u[2]/axis[2])),footV=sub(v,mul(axis,v[2]/axis[2]));
  const support=(direction)=>{
    const a=ru*dot(u,direction), b=rv*dot(v,direction), c=ru*dot(footU,direction),e=rv*dot(footV,direction);
    const top=dot(tip,direction)+supportRadius(a,b)>dot(foot,direction)+supportRadius(c,e);
    const x=top?a:c,y=top?b:e, n=Math.hypot(x,y)||1;
    const dx=ru*(slat?Math.sign(x):x/n), dy=rv*(slat?Math.sign(y):y/n);
    return add(top?tip:foot,add(mul(top?u:footU,dx),mul(top?v:footV,dy)));
  };
  const start=sub(rod.base,mul(axis,topDrop/axis[2])),delta=sub(rod.tip,start);
  const radius=slat?Math.hypot(ru,rv):ru;
  const min=basis.map((v,i)=>support(mul(v,-1))[i]), max=basis.map((v,i)=>support(v)[i]);
  return {start,delta,axisSq:sq(delta),radius,support,min,max,guide:rod.guide};
}

function railSolid(a,b,r) {
  const radius=r-inset,delta=sub(b,a);
  return {start:a,delta,axisSq:sq(delta),radius,
    min:a.map((v,i)=>Math.min(v,b[i])-radius),max:a.map((v,i)=>Math.max(v,b[i])+radius),
    support:d=>add(dot(d,delta)>0?b:a,mul(unit(d),radius))};
}

// Finite cylinders have flat caps. In a touching wall, a rounded collision
// envelope around the cap of a plug would incorrectly enter the adjacent row.
function cylinderPart(start,end,outerRadius) {
  const direction=unit(sub(end,start)),radius=outerRadius-inset;
  const a=add(start,mul(direction,inset)),b=sub(end,mul(direction,inset)),delta=sub(b,a);
  const support=d=>{
    const radial=sub(d,mul(direction,dot(d,direction)));
    return add(dot(d,delta)>0?b:a,mul(unit(radial),radius));
  };
  return {start:a,delta,axisSq:sq(delta),radius,support,
    min:basis.map((v,i)=>support(mul(v,-1))[i]),max:basis.map((v,i)=>support(v)[i])};
}

function fixingParts(f) {
  const axis=unit(sub(f.start,f.end)),head=mul(axis,.3*f.headRadius);
  const parts=[cylinderPart(f.end,f.start,f.radius),cylinderPart(f.start,add(f.start,head),f.headRadius)];
  if(f.endHead)parts.push(cylinderPart(f.end,add(f.end,mul(f.endNormal,.3*f.headRadius)),f.headRadius));
  if(f.spacerStart)parts.push(cylinderPart(f.spacerStart,f.spacerEnd,f.spacerRadius));
  if(f.capCenter)parts.push(cylinderPart(f.capCenter,add(f.capCenter,mul(f.capNormal,f.capThickness)),f.capRadius));
  return parts;
}

function segmentOrigin(a,b) {
  const ab=sub(b,a), t=clamp(-dot(a,ab)/(sq(ab)||1));
  return t===0?{points:[a],near:a}:t===1?{points:[b],near:b}:{points:[a,b],near:add(a,mul(ab,t))};
}
function triangleOrigin(a,b,c) {
  const ab=sub(b,a),ac=sub(c,a), n=cross(ab,ac), nn=sq(n);
  if(nn>1e-18){
    const near=mul(n,dot(a,n)/nn), aq=sub(near,a);
    const s=dot(cross(aq,ac),n)/nn,t=dot(cross(ab,aq),n)/nn;
    if(s>=0&&t>=0&&s+t<=1)return {points:[a,b,c],near};
  }
  return [segmentOrigin(a,b),segmentOrigin(b,c),segmentOrigin(c,a)].reduce((p,q)=>sq(p.near)<=sq(q.near)?p:q);
}
function reduceHull(points) {
  if(points.length===2)return segmentOrigin(...points);
  if(points.length===3)return triangleOrigin(...points);
  // If the origin lies outside a tetrahedron it is closest to one of its
  // outward faces. Degenerate tetrahedra reduce to the closest triangle.
  let best;
  for(const [a,b,c,d] of [[0,1,2,3],[0,2,3,1],[0,3,1,2],[1,3,2,0]]){
    const n=cross(sub(points[b],points[a]),sub(points[c],points[a]));
    const other=dot(n,sub(points[d],points[a])), origin=-dot(n,points[a]);
    if(Math.abs(other)>1e-12 && origin*other>0)continue;
    const face=triangleOrigin(points[a],points[b],points[c]);
    if(!best||sq(face.near)<sq(best.near))best=face;
  }
  return best||{points,near:[0,0,0]};
}
// Convex support test uses the actual obliquely cut foot, flat rod tip and
// rectangular slat sides. Circumscribed cylinders serve only as a quick reject.
function intersect(a,b) {
  const support=d=>sub(a.support(d),b.support(mul(d,-1)));
  let near=support(basis[0]),points=[near];
  for(let iteration=0;iteration<48;iteration++){
    const distance=Math.sqrt(sq(near));
    if(distance<1e-7)return true;
    const d=mul(near,-1/distance),next=support(d),extent=dot(next,d);
    if(extent<0)return false;
    if(extent+distance<=1e-8)return false;
    ({near,points}=reduceHull([...points,next]));
  }
  // An inconclusive near-contact may not be saved as a validated assembly.
  return true;
}

function clashes(parts) {
  parts.sort((a,b)=>a.min[0]-b.min[0]);
  for(let i=0;i<parts.length;i++) {
    const a=parts[i];
    for(let j=i+1;j<parts.length && parts[j].min[0]<=a.max[0];j++) {
      const b=parts[j];
      if(a.min[1]>b.max[1]||b.min[1]>a.max[1]||a.min[2]>b.max[2]||b.min[2]>a.max[2])continue;
      const own=a.layer===b.layer&&a.row===b.row;
      if(own && a.rail && b.rail)continue;
      const closest=axesDistance(a,b),radius=a.radius+b.radius;
      if(closest.square>=radius*radius)continue;
      if(own && a.index!==undefined && a.index===b.index && (a.fixing||b.fixing))continue;
      if(own && ((a.rail&&b.fixing)||(b.rail&&a.fixing))) {
        const rail=a.rail?a:b,fixture=a.fixing?a:b;
        const p=add(rail.start,mul(rail.delta,a.rail?closest.s:closest.t));
        // Only the local portion of the designated rail is drilled for this fixing.
        if(sq(sub(p,fixture.railPoint))<=4*radius*radius)continue;
      }
      if((a.rail&&b.rail)||intersect(a,b))return [a,b];
    }
  }
}

export function checkedAssembly(input) {
  const model=buildAssembly(input);
  if(!model.valid)return model;
  const parts=[];
  const reject=msg=>({...model,valid:false,issues:[...model.issues,msg]});
  for(const [layer,group] of model.layers.entries()) {
    for(const [index,rod] of group.straws.entries()){
      if(!rod.axisDefined||!rod.fits)return reject('Pierścień '+(layer+1)+': co najmniej jedna słomka nie sięga do swojego mocowania.');
      const solid=rodSolid(rod,group.settings);
      if(!solid)return reject('Pierścień '+(layer+1)+': koniec słomki dochodzi do gruntu. Podnieś pierścień.');
      parts.push({...solid,rail:false,row:rod.row,layer,index});
    }
    for(const f of group.fasteners) {
      for(const solid of fixingParts(f)){
        if(solid.min[2]<-inset)return reject('Pierścień '+(layer+1)+': mocowanie słupka schodzi poniżej podłoża.');
        parts.push({...solid,fixing:true,railPoint:f.railPoint,row:f.row,layer,index:f.rodIndex});
      }
    }
    for(const [row,loop] of group.ringLoops.entries()) {
      for(let i=0;i<loop.length-(group.railClosed?0:1);i++) {
        const a=loop[i],b=loop[(i+1)%loop.length];
        if(Math.min(a[2],b[2]) < group.railRadius-inset)return reject('Pierścień '+(layer+1)+': obręcz wchodzi w grunt. Podnieś ją lub zmniejsz pochylenie.');
        const solid=railSolid(a,b,group.railRadius);
        if(solid.axisSq>1e-12)parts.push({...solid,rail:true,row,layer});
      }
    }
  }
  const collision=clashes(parts);
  if(collision){
    const describe=p=>(p.rail?'obręcz':(p.fixing?'mocowanie słupka ':'słomka ')+(p.index+1))+' (pierścień '+(p.layer+1)+', rząd '+(p.row+1)+')';
    return reject('Kolizja: '+collision.map(describe).join(' i ')+'. Zmień rozstaw, skręt lub położenie pierścienia.');
  }
  for(const part of parts){
    extend(model.layers[part.layer].bounds,part.min);extend(model.layers[part.layer].bounds,part.max);
    extend(model.bounds,part.min);extend(model.bounds,part.max);
  }
  return model;
}

// Each edit begins at the last displayed, validated assembly. Large slider
// jumps are sampled in order so a valid far endpoint does not by itself
// license a jump through an intervening invalid pose.
const angularControls=new Set(['twist','tiltX','tiltY','yaw','arcStart','arcSpan']);
const ratioControls=new Set(['baseAspect','ringAspect']);
const contactStops=new WeakMap();

// Move the entire section along the pointer's path. Checking each axis in
// isolation would test a different path, particularly near the next column.
export function moveRingTranslation(current,index,position){
  const {rings}=current.settings, ring=rings[index];
  const target={};
  for(const [key,value] of Object.entries(position)){
    const [min,max]=LIMITS[key];
    target[key]=Math.max(min,Math.min(max,Math.round(value)));
  }
  const keys=Object.keys(target),distance=Math.hypot(...keys.map(k=>target[k]-ring[k]));
  if(!distance)return {model:current,reason:''};
  const steps=Math.min(64,Math.ceil(distance/120));
  function sample(t){
    const pose={...ring};
    for(const k of keys)pose[k]=ring[k]+t*(target[k]-ring[k]);
    return checkedAssembly({selected:index,rings:rings.map((r,i)=>i===index?pose:r)});
  }
  let best=current,lo=0;
  for(let i=1;i<=steps;i++){
    let hi=i/steps;
    const model=sample(hi);
    if(model.valid){best=model;lo=hi;continue;}
    while((hi-lo)*distance>1){
      const mid=(lo+hi)/2,attempt=sample(mid);
      if(attempt.valid){best=attempt;lo=mid;}else hi=mid;
    }
    return {model:best,reason:model.issues[0]};
  }
  return {model:best,reason:keys.some(k=>target[k]!==Math.round(position[k]))?'Granica zakresu.':''};
}

export function moveRingParameter(current,key,request) {
  const {settings}=current, {rings,selected}=settings;
  const ring=rings[selected], from=ring[key];
  const value=Number(request);
  if(!Number.isFinite(from) || !Number.isFinite(value) || !Object.hasOwn(LIMITS,key))
    return {model:current,limited:true,reason:'Podaj wartość liczbową.'};
  const [min,max]=LIMITS[key];
  const to=Math.max(min,Math.min(max,value));
  if(to===from)return {model:current,limited:value!==to,reason:value!==to?'Granica zakresu.':''};
  if(ring.wallMode && key==='openingHeight')
    return {model:current,limited:true,reason:'Wycięcie wejścia jest dostępne dla jednego rzędu.'};
  const direction=Math.sign(to-from), stop=contactStops.get(current);
  if(stop && stop.key===key && stop.direction===direction && direction*(to-stop.failed)>=0)
    return {model:current,limited:true,reason:stop.reason};
  const sample=position=>checkedAssembly({selected,rings:rings.map((r,i)=>i===selected?{...r,[key]:position}:r)});
  const angle=angularControls.has(key), ratio=ratioControls.has(key);
  const interval=angle ? 6 : ratio ? 0.05 : 120;
  const precision=angle ? 0.1 : ratio ? 0.001 : 1;
  // A single upright wall with a sliding top ring has no neighbouring
  // geometry to cross as its height increases or decreases.
  const straightLift=key==='z' && rings.length===1 && ring.uprightWall &&
    !(ring.x || ring.y || ring.tiltX || ring.tiltY || ring.twist || ring.yaw);
  const steps=straightLift?1:Math.min(64,Math.ceil(Math.abs(to-from)/interval));
  let best=current, low=from;
  for(let i=1;i<=steps;i++){
    let high=i===steps?to:from+(to-from)*i/steps;
    let attempt=sample(high);
    if(attempt.valid) {best=attempt;low=high;continue;}
    let reason=attempt.issues[0] || 'Granica ruchu.';
    while(Math.abs(high-low)>precision){
      const mid=(high+low)/2;
      attempt=sample(mid);
      if(attempt.valid){best=attempt;low=mid;}
      else {high=mid;reason=attempt.issues[0] || reason;}
    }
    reason=reason.replace(/\. Zmień rozstaw, skręt lub położenie pierścienia\.$/,'.');
    contactStops.set(best,{key,direction,failed:high,reason});
    return {model:best,limited:true,reason};
  }
  return {model:best,limited:to!==value,reason:to!==value?'Granica zakresu.':''};
}

