import {buildingGeometry} from './budynki.mjs';
import {applyBuildingSurfaceTools} from './narzedzia-powierzchni-budynku.mjs';
import {createPanelMesh} from './plaszczyzna-modulow.mjs';

const eps=1e-6;
const cm=n=>(n/10).toLocaleString('pl-PL',{maximumFractionDigits:2});
const distance=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1]);
const dot=(a,b)=>a.reduce((s,n,i)=>s+n*b[i],0);

function sourceProfiles(source) {
  const roof=new Map(),edges=new Map();
  for(let i=0;i<source.faces.length;i++){
    const face=source.faces[i],group=source.faceMeta[i].group;
    for(let k=0;k<3;k++){
      const a=face[k],b=face[(k+1)%3];
      if(group.startsWith('kolebka-')){
        const [x,y,z]=source.vertices[a];
        if(Math.abs(y+source.state.length/2)<eps && x<=eps)roof.set(a,[x,z]);
      }
      const key=Math.min(a,b)+':'+Math.max(a,b);
      if(edges.has(key))edges.delete(key);else edges.set(key,{a,b,group});
    }
  }
  const gate=new Map();
  for(const {a,b,group} of edges.values()){
    if(!group.startsWith('brama') || Math.max(source.vertices[a][2],source.vertices[b][2])<eps)continue;
    for(const id of [a,b])gate.set(id,[source.vertices[id][0],source.vertices[id][2]]);
  }
  const ordered=map=>[...map.values()].sort((a,b)=>a[0]-b[0]);
  return {half:ordered(roof),gate:ordered(gate)};
}

// Walk the CAD polyline until the straight chord to the previous joint has
// the required physical width. This is the distance on the resulting panel.
function stations(path,pitch) {
  const points=[path[0]];
  let segment=0;
  while(segment+1<path.length){
    const start=points.at(-1),a=path[segment],b=path[segment+1];
    if(distance(start,b)<pitch-eps){segment++;continue;}
    const dx=b[0]-a[0],dy=b[1]-a[1],x=a[0]-start[0],y=a[1]-start[1];
    const aa=dx*dx+dy*dy,bb=x*dx+y*dy,cc=x*x+y*y-pitch*pitch;
    const t=Math.max(0,Math.min(1,(-bb+Math.sqrt(Math.max(0,bb*bb-aa*cc)))/aa));
    points.push([a[0]+t*dx,a[1]+t*dy]);
    if(t>1-1e-10)segment++;
  }
  return points;
}

function contourDeviation(a,b) {
  let max=0,sum=0,count=0,where=a[0];
  for(const [from,to] of [[a,b],[b,a]])for(let i=0;i<from.length;i++){
    const samples=[from[i]];
    if(i)samples.push(from[i].map((n,k)=>(n+from[i-1][k])/2));
    for(const p of samples){
      let nearest=Infinity;
      for(let j=1;j<to.length;j++){
        const q=to[j-1],s=to[j],dx=s[0]-q[0],dy=s[1]-q[1];
        const u=Math.max(0,Math.min(1,((p[0]-q[0])*dx+(p[1]-q[1])*dy)/(dx*dx+dy*dy)));
        nearest=Math.min(nearest,Math.hypot(p[0]-q[0]-u*dx,p[1]-q[1]-u*dy));
      }
      if(nearest>max){max=nearest;where=p;}
      sum+=nearest*nearest;count++;
    }
  }
  return {max,rms:Math.sqrt(sum/count),where};
}

function fittedProfile(half,pitch) {
  const feet=stations(half,pitch),crown=stations([...half].reverse(),pitch);
  let selected,candidates=0;
  for(let i=0;i<feet.length;i++){
    const end=feet[i];
    let j=0;
    while(j+1<crown.length && crown[j+1][0]>end[0]+eps)j++;
    const closure=distance(end,crown[j]);
    if(closure>pitch+eps)continue;
    const right=crown.slice(0,j+1).reverse();
    if(closure<eps)right.shift();
    const profile=[...feet.slice(0,i+1),...right];
    const {max,rms,where}=contourDeviation(half,profile);
    candidates++;
    if(!selected || max<selected.max-eps || (Math.abs(max-selected.max)<eps && rms<selected.rms-eps)){
      selected={profile,max,rms,where,closure:closure<pitch-eps?closure:0,
        closureHeight:(end[1]+crown[j][1])/2};
    }
  }
  const full=[...selected.profile,...selected.profile.slice(0,-1).reverse().map(([x,z])=>[-x,z])];
  return {...selected,full,candidates};
}

function halfPlane(polygon,signed) {
  const result=[];
  if(!polygon.length)return result;
  let a=polygon.at(-1),da=signed(a);
  for(const b of polygon){
    const db=signed(b);
    if((da<0)!==(db<0)){
      const t=da/(da-db);
      result.push(a.map((n,k)=>n+t*(b[k]-n)));
    }
    if(db<=0)result.push(b);
    a=b;da=db;
  }
  return result;
}
const area2D=poly=>Math.abs(poly.reduce((s,[x,y],i)=>{const [u,v]=poly[(i+1)%poly.length];return s+x*v-y*u;},0))/2;

// A pair of overlapping apertures removes their common area only once.
// The clipping rectangle and all aperture fragments have CCW winding.
function uncoveredArea(border,holes) {
  if(holes.length<2)return area2D(border)-(holes.length?area2D(holes[0]):0);
  let parts=[border];
  for(const hole of holes){
    const remaining=[];
    for(let inside of parts){
      for(let i=0;i<hole.length && inside.length>=3;i++){
        const [ax,ay]=hole[i],[bx,by]=hole[(i+1)%hole.length];
        const signed=([x,y])=>(by-ay)*(x-ax)-(bx-ax)*(y-ay);
        const outside=halfPlane(inside,p=>-signed(p));
        if(outside.length>=3 && area2D(outside)>eps)remaining.push(outside);
        inside=halfPlane(inside,signed);
      }
    }
    parts=remaining;
  }
  return parts.reduce((s,p)=>s+area2D(p),0);
}

// Reuse the 24 clipping planes, centre and surface normal of the original
// CAD operation. Their intersection with each longitudinal plane is convex.
function strips(profile,length,features) {
  const patches=[],holePoints=features.map(()=>[]);
  let netArea=0;
  for(let i=0;i<profile.length-1;i++){
    const a=profile[i],b=profile[i+1],width=distance(a,b);
    const u=[0,-1,0],v=[(b[0]-a[0])/width,0,(b[1]-a[1])/width],n=[-v[2],0,v[0]];
    const origin=[a[0],length/2,a[1]],polygon=[[0,0],[length,0],[length,width],[0,width]];
    const world=([s,t])=>[a[0]+v[0]*t,length/2-s,a[1]+v[2]*t];
    const holes=[];
    features.forEach((f,k)=>{
      if(dot(n,f.anchors[0].normal)<.45)return;
      const center=f.points[0];
      let hole=polygon;
      for(const plane of f.planes){
        const offset=dot(plane.n,origin.map((value,j)=>value-center[j]))-plane.d;
        const du=dot(plane.n,u),dv=dot(plane.n,v);
        hole=halfPlane(hole,([s,t])=>offset+du*s+dv*t);
        if(hole.length<3)return;
      }
      if(area2D(hole)<eps)return;
      holes.push(hole);holePoints[k].push(...hole.map(world));
    });
    const group=(a[0]+b[0])<0?'kolebka-lewa':'kolebka-prawa';
    netArea+=uncoveredArea(polygon,holes);
    patches.push({origin,u,v,polygon,group,holes,width});
  }
  return {patches,holePoints,netArea};
}

export function smoothHallModules(state={},side=300) {
  if(!Number.isFinite(side)||side<=0)throw Error('Podaj dodatnią długość boku pola.');
  if(state.planeCuts?.some(c=>c.enabled)||state.meshMoves?.some(m=>m.offset?.some(v=>Math.abs(v)>eps)) ||
     state.surfaceEdits?.some(e=>e.type!=='hole' && e.offset?.some(v=>Math.abs(v)>eps)))
    throw Error('Gładka kolebka wymaga stałego przekroju. Cofnij cięcie lub przesunięcie powierzchni.');
  const source=buildingGeometry('hala-kolebkowa',state);
  const {width,height,length,opening}=source.state;
  const edits=(state.surfaceEdits||[]).filter(e=>e.type==='hole');
  if(edits.some(e=>e.anchors?.length!==1 || !e.anchors[0].group?.startsWith('kolebka-') || !(e.radius>0)))
    throw Error('Otwór kolebki musi mieć środek na połaci i dodatni promień.');
  const features=edits.length ? applyBuildingSurfaceTools(source,{surfaceEdits:edits}).toolFeatures||[] : [];
  if(features.length!==edits.length)throw Error('Nie udało się odczytać otworu z modelu CAD.');
  const {half,gate}=sourceProfiles(source),pitch=side*Math.sqrt(3)/2;
  const fitted=fittedProfile(half,pitch),profile=fitted.full;
  const original=[...half,...half.slice(0,-1).reverse().map(([x,z])=>[-x,z])];
  const roof=strips(profile,length,features);
  const mesh=createPanelMesh(side);
  let phase=0;
  for(const patch of roof.patches){
    mesh.addPatch({...patch,phase:[phase,0]});
    // At a narrow closure the face is trimmed before the next row. Restart
    // the following full strip on a real lattice line.
    phase=phase===0?side/2:0;
  }
  for(const front of [true,false]){
    mesh.addPatch({origin:[0,front?-length/2:length/2,0],u:[front?1:-1,0,0],v:[0,0,1],
      polygon:profile,holes:front?[gate]:[],group:front?'przod':'tyl'});
  }
  const top=newP=>Math.max(...newP.map(p=>p[1]));
  const changes=[
    {label:'Rozstaw podstaw i szerokość dachu',before:width,after:profile.at(-1)[0]-profile[0][0]},
    {label:'Długość między szczytami',before:length,after:length},
    {label:'Wysokość kalenicy',before:height,after:top(profile)},
    {label:'Szerokość bramy przy ziemi',before:opening,after:gate.at(-1)[0]-gate[0][0]},
    {label:'Wysokość bramy',before:Math.min(height*.82,opening*.72),after:top(gate)}
  ];
  if(features.length){
    const cad=strips(original,length,features);
    features.forEach((f,i)=>{
      const before=cad.holePoints[i],after=roof.holePoints[i];
      if(!before.length||!after.length)throw Error('Otwór świetlika nie przecina gładkiej połaci.');
      const tangent=[f.anchors[0].normal[2],0,-f.anchors[0].normal[0]];
      for(const [label,axis] of [['wzdłuż hali',[0,1,0]],['w płaszczyźnie otworu',tangent]]){
        const span=points=>{const values=points.map(p=>dot(p,axis));return Math.max(...values)-Math.min(...values);};
        changes.push({label:'Świetlik '+(i+1)+' · '+label,before:span(before),after:span(after)});
      }
    });
  }
  const closure=fitted.closure>eps ? ' Pas fragmentów brzegowych na każdej połaci ma '+cm(fitted.closure)+' cm szerokości. Jego środek leży '+cm(fitted.closureHeight)+' cm nad podstawą.' : '';
  const {vertices,faces,groups,extraTriangles,extraGroups,extraPieceIds,extraPieceCount}=mesh;
  return {vertices,faces,groups,extraTriangles,extraGroups,extraPieceIds,extraPieceCount,changes,
    fitSummary:'Porównano '+fitted.candidates+' układów pasów. Największa zmierzona odchyłka od obrysu CAD wynosi '+cm(fitted.max)+' cm na wysokości '+cm(fitted.where[1])+' cm, po obu stronach hali.'+closure,
    steps:[
      {group:'tyl',label:'Pełny szczyt',detail:'Fragmenty trójkątów wypełniają brzeg płaskiej siatki.'},
      {group:'przod',label:'Szczyt z bramą',detail:'Brzegi pól biegną po łuku bramy z projektu.'},
      {group:'kolebka-lewa',label:'Lewa połać',detail:'Płaskie pasy biegną wzdłuż hali. Nachylenie zmienia się na styku sąsiednich pasów.'},
      {group:'kolebka-prawa',label:'Prawa połać',detail:'Prawa połać pokazuje podział pól przy otworach.'}
    ],
    notes:['Pełny pas ma '+cm(pitch)+' cm szerokości. Styki kolejnych trójkątów wzdłuż hali mijają się o '+cm(side/2)+' cm.'],
    profile,roofNetAreaMM2:roof.netArea,profileDeviationMM:fitted.max};
}
