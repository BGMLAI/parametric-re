import {buildingGeometry} from './budynki.mjs';
import {applyBuildingSurfaceTools} from './narzedzia-powierzchni-budynku.mjs';

const separation = Math.sqrt(3) / 2;
const mm = value => new Intl.NumberFormat('pl-PL', {maximumFractionDigits: 1}).format(value);
const edgeKey = (a,b) => a < b ? a+':'+b : b+':'+a;

// Integer coordinates in the transverse triangular lattice: X in half sides, Z in row heights.
// Each horizontal band contains a contiguous run of upright and inverted whole triangles.
function section(width,height,opening,side,offsets) {
  const pitch=side*separation;
  const rows=Math.max(2,Math.round(height/pitch)+offsets.rows);
  const doorHeight=Math.min(height*.82, opening*.72);
  const gateRows=Math.min(rows-1,Math.max(1,Math.round(doorHeight/pitch)+offsets.gateRows));
  const points=[],ids=new Map(),edges=new Map(),cap=[];
  function vertex(x,z) {
    const key=x+':'+z;
    if(!ids.has(key)) {ids.set(key,points.length);points.push([x*side/2,z*pitch]);}
    return ids.get(key);
  }
  let previousOuter=Infinity;
  for(let row=0;row<rows;row++){
    const widthAtMid=(width+offsets.width*side)*Math.sqrt(1-((row+.5)/rows)**2);
    const outer=Math.max(0,Math.round(widthAtMid/side-.5)+(offsets.rowTweak?.[row]||0));
    if(outer>previousOuter)throw Error('Profil kolebki musi zwężać się ku górze.');
    previousOuter=outer;
    const openingAtMid=row<gateRows ? (opening+offsets.opening*side)*Math.sqrt(1-((row+.5)/gateRows)**2) : 0;
    const inner=row<gateRows ? Math.min(outer-1,Math.max(0,Math.round(openingAtMid/side-.5))) : -1;
    for(let i=-outer;i<=outer;i++){
      const upright=(i+row)%2!==0;
      const base=row+(upright?0:1),tip=row+(upright?1:0);
      const face=[vertex(i-1,base),vertex(i+1,base),vertex(i,tip)];
      if(!upright)face.reverse();
      cap.push({face,gate:Math.abs(i)<=inner});
      for(let j=0;j<3;j++){
        const a=face[j],b=face[(j+1)%3],key=edgeKey(a,b);
        if(edges.has(key))edges.delete(key);else edges.set(key,[a,b]);
      }
    }
  }
  const adjacent=new Map(),foot=[];
  for(const [a,b] of edges.values()){
    if(points[a][1]===0&&points[b][1]===0)continue;
    for(const [p,q] of [[a,b],[b,a]]){
      if(!adjacent.has(p))adjacent.set(p,[]);
      adjacent.get(p).push(q);
    }
  }
  for(const [p,ns] of adjacent)if(ns.length===1)foot.push(p);
  if(foot.length!==2)throw Error('Nie udało się domknąć przekroju hali na siatce trójkątów.');
  const rim=[foot.sort((a,b)=>points[a][0]-points[b][0])[0]];
  while(true){
    const choices=adjacent.get(rim.at(-1)).filter(p=>p!==rim.at(-2));
    if(!choices.length)break;
    if(choices.length!==1||rim.length>adjacent.size)throw Error('Niejednoznaczny obrys kolebki.');
    rim.push(choices[0]);
  }
  return {points,cap,rim,doorHeight};
}

// The panels fold around one square bay: four equilateral faces meet at an apex s/√2
// from the square. In cross-section each apex lies inside one of the two triangular
// lattice cells next to the rim edge. Match distinct cells; projected folds then
// cannot cross, including around re-entrant steps of the discretised ellipse.
function foldProfile(profile,side,width,height,roof) {
  const slots=new Map(),selected=[];
  const last=profile.length-2;
  const candidates=profile.slice(1,2+Math.floor(last/2)).map((b,i)=>{
    const a=profile[i],mx=(a[0]+b[0])/2,mz=(a[1]+b[1])/2;
    const nx=-(b[1]-a[1])/side,nz=(b[0]-a[0])/side;
    return [-1,1].map(sign=>{
      const apex=[mx+sign*nx*side/Math.SQRT2,mz+sign*nz*side/Math.SQRT2];
      const cellX=mx+sign*nx*side*separation/3;
      const key=[Math.abs(cellX),mz+sign*nz*side*separation/3].map(n=>Math.round(n*1e4)).join(':');
      const relativeRadius=Math.hypot(apex[0]/(width/2),apex[1]/height);
      const deviation=roof ? Math.sqrt(distanceToCurveSq([apex[0],0,apex[1]],roof)) : Math.abs(1-1/relativeRadius)*Math.hypot(...apex);
      return {apex,key,deviation,available:i===last-i||Math.abs(cellX)>1e-7};
    }).filter(c=>c.apex[1]>0&&c.available).sort((a,b)=>a.deviation-b.deviation);
  });
  let threshold=Infinity;
  function match(i,seen) {
    for(const candidate of candidates[i]){
      if(candidate.deviation>threshold||seen.has(candidate.key))continue;
      seen.add(candidate.key);
      const occupant=slots.get(candidate.key);
      if(occupant===undefined||match(occupant,seen)){
        slots.set(candidate.key,i);selected[i]=candidate.apex;return true;
      }
    }
    return false;
  }
  function assign(limit) {
    slots.clear();threshold=limit;
    return candidates.every((_,i)=>match(i,new Set()));
  }
  if(roof){
    const costs=[...new Set(candidates.flat().map(c=>c.deviation))].sort((a,b)=>a-b);
    let lo=0,hi=costs.length-1;
    while(lo<hi){
      const mid=(lo+hi)>>1;
      if(assign(costs[mid]))hi=mid;else lo=mid+1;
    }
    threshold=costs[lo]??Infinity;
  }
  if(!assign(threshold))throw Error('Brak miejsca na pełne trójkąty przy załamaniu kolebki.');
  // The source arch is symmetric; reserve a pair of mirrored cells for each fold.
  for(let i=0;i<last-i;i++)selected[last-i]=[-selected[i][0],selected[i][1]];
  return selected;
}

function roofOpeningPlan(edits,source,profile,bays,side,offsets) {
  const removed=new Set(),changes=[],notes=[];
  const limit=profile.length-1,halfLength=bays*side/2;
  for(const [n,edit] of edits.entries()){
    if(edit.type!=='hole'){
      if(edit.offset?.some(v=>Math.abs(v)>1e-8))throw Error('Projekt ma ręcznie odkształconą powłokę. Cofnij przesunięcie, aby otrzymać wariant kolebki z pełnych trójkątów.');
      continue;
    }
    const a=edit.anchors?.[0];
    if(edit.anchors?.length!==1||!a?.group?.startsWith('kolebka-')||!(Number.isFinite(edit.radius)&&edit.radius>0))throw Error('Ten wariant siatki obsługuje okrągłe otwory na obu połaciach kolebki.');
    // The editor reuses the saved face only while its geometry signature still matches.
    const {width,length,height,opening}=source.state;
    const signature=[source.faces.length,source.vertices.length,width,length,height,opening].join('/');
    const face=source.faces[a.faceIndex];
    let center;
    if(a.s===signature&&face&&source.faceMeta[a.faceIndex].group===a.group&&a.barycentric?.length===3){
      center=[0,1,2].map(j=>face.reduce((v,k,i)=>v+source.vertices[k][j]*a.barycentric[i],0));
    }else if(a.normalized?.length===3&&a.normalized.every(Number.isFinite)){
      center=[(a.normalized[0]-.5)*width,(a.normalized[1]-.5)*length,a.normalized[2]*height];
    }else throw Error('Brakuje położenia świetlika na powierzchni źródłowej.');
    let best=Infinity,station=0;
    for(let i=0;i<limit;i++){
      const [x,z]=profile[i],dx=profile[i+1][0]-x,dz=profile[i+1][1]-z;
      const t=Math.max(0,Math.min(1,((center[0]-x)*dx+(center[2]-z)*dz)/side**2));
      const d=Math.hypot(x+t*dx-center[0],z+t*dz-center[2]);
      if(d<best){best=d;station=i+t;}
    }
    // A connected polyomino on the unfolded bay layout keeps the aperture border on module edges.
    // Always retain one complete bay separating a skylight from the footing, gables or another aperture.
    const longitudinal=(center[1]+halfLength)/side;
    const inside=[];
    for(let j=0;j<bays;j++)for(let i=0;i<limit;i++){
      if(Math.hypot(i+.5-station-offsets.holeStation,j+.5-longitudinal-offsets.holeY)*side<=edit.radius+side*offsets.holeRadius)inside.push([i,j]);
    }
    if(!inside.length)inside.push([Math.min(limit-1,Math.max(0,Math.floor(station))),Math.min(bays-1,Math.max(0,Math.floor(longitudinal)))]);
    for(const [i,j] of inside){
      if(i<1||i>=limit-1||j<1||j>=bays-1)throw Error('Świetlik dochodzi do podstawy lub szczytu hali. Przesuń go w głąb połaci albo zmniejsz promień.');
      for(let x=i-1;x<=i+1;x++)for(let y=j-1;y<=j+1;y++)if(removed.has(x+','+y))throw Error('Świetliki łączą się na siatce trójkątów. Zwiększ odstęp między nimi.');
    }
    for(const [i,j] of inside)removed.add(i+','+j);
    const xs=inside.map(p=>p[0]),ys=inside.map(p=>p[1]),loX=Math.min(...xs),hiX=Math.max(...xs)+1,loY=Math.min(...ys),hiY=Math.max(...ys)+1;
    const name='Świetlik '+(n+1);
    changes.push({label:name+' · rozpiętość wzdłuż hali',before:2*edit.radius,after:(hiY-loY)*side},
      {label:name+' · rozpiętość po łuku obrysu',before:2*edit.radius,after:(hiX-loX)*side},
      {label:name+' · środek wzdłuż hali od jej środka',before:center[1],after:(loY+hiY)*side/2-halfLength},
      {label:name+' · środek po łuku od lewej podstawy¹',before:station*side,after:(loX+hiX)*side/2});
    notes.push(name+' obejmuje '+inside.length+' pól po cztery trójkąty. Obrzeże biegnie po pełnych krawędziach. ¹Położenie źródłowe rzutowano na przekrój modułowy.');
  }
  return {removed,changes,notes};
}

const initial = {width:0,rows:0,opening:0,gateRows:0,bays:0,holeStation:0,holeY:0,holeRadius:0,partialOpening:false,clipRim:false,fitFolds:false};

function createCandidate(state,source,side,offsets,reference) {
  const {width,length,height,opening}=source.state;
  const {points,cap,rim,doorHeight}=section(width,height,opening,side,offsets);
  const profile=rim.map(id=>points[id]);
  const apex=foldProfile(profile,side,width,height,offsets.fitFolds ? reference.roof : null);
  const bays=Math.max(2,Math.round(length/side)+offsets.bays);
  const holes=roofOpeningPlan(state.surfaceEdits||[],source,profile,bays,side,offsets);
  const gateBoundary=new Map();
  for(const {face,gate} of cap)if(gate)for(let j=0;j<3;j++){
    const a=face[j],b=face[(j+1)%3],key=edgeKey(a,b);
    if(gateBoundary.has(key))gateBoundary.delete(key);else gateBoundary.set(key,[a,b]);
  }
  const openingEdges=Array.from(gateBoundary.values()).map(f=>f.map(i=>points[i]));
  const candidate={points,cap,profile,apex,bays,holes,openingEdges,doorHeight};
  if(offsets.partialOpening)refineAperture(candidate,reference,source,side,offsets);
  return candidate;
}

function candidateDimensions(source,side,candidate) {
  const {width,length,height,opening}=source.state;
  const {profile,apex,bays,holes,openingEdges,doorHeight}=candidate;
  const floorGate=openingEdges.flat().filter(p=>p[1]===0);
  const actualOpening=2*Math.max(...floorGate.map(p=>p[0]));
  const newDoorHeight=Math.max(...openingEdges.flat().map(p=>p[1]));
  const shell=[...profile,...apex],newHeight=Math.max(...shell.map(p=>p[1]));
  function atElevation(z){
    let high=-Infinity;
    for(let i=0;i<profile.length-1;i++){
      for(const [a,b] of [[profile[i],profile[i+1]],[profile[i],apex[i]],[apex[i],profile[i+1]]]){
        if(z<Math.min(a[1],b[1])||z>Math.max(a[1],b[1]))continue;
        if(a[1]===b[1]){high=Math.max(high,a[0],b[0]);continue;}
        high=Math.max(high,a[0]+(b[0]-a[0])*(z-a[1])/(b[1]-a[1]));
      }
    }
    return high;
  }
  return [
    {label:'Rozstaw obu podstaw kolebki',before:width,after:profile.at(-1)[0]-profile[0][0]},
    {label:'Szerokość całkowita z fałdami',before:width,after:Math.max(...shell.map(p=>p[0]))-Math.min(...shell.map(p=>p[0]))},
    {label:'Długość między ścianami szczytowymi',before:length,after:bays*side},
    {label:'Najwyższy punkt dachu nad podstawą',before:height,after:newHeight},
    {label:'Prawa połać w połowie pierwotnej wysokości · od osi',before:width*Math.sqrt(3)/4,after:atElevation(height/2)},
    {label:'Brama · szerokość w siatce przy podłożu',before:opening,after:actualOpening},
    {label:'Brama · maksymalna wysokość otworu',before:doorHeight,after:newDoorHeight},
    ...holes.changes
  ];
}

function assemble(source,side,candidate) {
  const {points,cap,profile,apex,bays,holes}=candidate;
  const actualLength=bays*side;
  const vertices=[],faces=[],groups=[],ids=new Map();
  function vertex(x,y,z){
    const key=[x,y,z].map(v=>Math.round(v*1e5)).join(':');
    if(!ids.has(key)){ids.set(key,vertices.length);vertices.push([x,y,z]);}
    return ids.get(key);
  }
  function add(face,group){faces.push(face);groups.push(group);}
  function ring(p,j){return vertex(p[0],j*side-actualLength/2,p[1]);}
  for(const {face,gate} of cap){
    const ps=face.map(i=>points[i]);
    add(ps.map(p=>ring(p,bays)).reverse(),'tyl');
    if(!gate)add(ps.map(p=>ring(p,0)),'przod');
  }
  for(let i=0;i<profile.length-1;i++){
    const a=profile[i],b=profile[i+1];
    const group=(a[0]+b[0])/2<0?'kolebka-lewa':'kolebka-prawa';
    for(let j=0;j<bays;j++){
      const mask=holes.masks ? holes.masks.get(i+','+j) : holes.removed.has(i+','+j)?15:0;
      if(mask===15)continue;
      const peak=vertex(apex[i][0],(j+.5)*side-actualLength/2,apex[i][1]);
      // Directed cycle with outwards normals for a contour walking from left to right.
      const corners=[[a,j],[b,j],[b,j+1],[a,j+1]].map(([p,row],k)=>
        (mask & (1<<k)) && (mask & (1<<((k+3)%4))) ? undefined : ring(p,row));
      for(let k=0;k<4;k++)if(!(mask & (1<<k)))add([corners[k],corners[(k+1)%4],peak],group);
    }
  }
  const changes=candidateDimensions(source,side,candidate);
  return {vertices,faces,groups,changes,steps:[
    {group:'tyl',label:'Tylny szczyt',detail:'Poziome rzędy trójkątów wypełniają szczyt od podstawy do korony.'},
    {group:'przod',label:'Szczyt z bramą',detail:'Łuk bramy biegnie schodkowo po bokach trójkątów.'},
    {group:'kolebka-lewa',label:'Lewa połać',detail:'Pasy biegną między szczytami. Cztery trójkąty tworzą jedno załamanie na polu '+mm(side)+' × '+mm(side)+' mm.'},
    {group:'kolebka-prawa',label:'Prawa połać',detail:'Krawędź prawej połaci styka się z lewą. Zaznaczone otwory pozostają puste.'}
  ],notes:['Kolebka ma '+bays+' przęseł wzdłuż hali. Każde pole dachu składa się z czterech pełnych trójkątów. Wierzchołek fałdy leży '+mm(side/Math.SQRT2)+' mm od płaszczyzny jej czterech narożników.','Wymiary odnoszą się do węzłów siatki. Gładkie łuki szczytu i bramy zastępują odcinki trójkątnej siatki.',...holes.notes]};
}

// For distance queries cache the direction and inverse squared length of each real edge.
function curve(edges) {
  return edges.map(([a,b])=>{
    const dx=b[0]-a[0],dy=b[1]-a[1],dz=b[2]-a[2];
    return {a,b,dx,dy,dz,inv:1/(dx*dx+dy*dy+dz*dz||1)};
  });
}
function distanceToCurveSq(p,segments) {
  let best=Infinity;
  for(const s of segments){
    const x=p[0]-s.a[0],y=p[1]-s.a[1],z=p[2]-s.a[2];
    const t=Math.max(0,Math.min(1,(x*s.dx+y*s.dy+z*s.dz)*s.inv));
    const dx=x-t*s.dx,dy=y-t*s.dy,dz=z-t*s.dz;
    best=Math.min(best,dx*dx+dy*dy+dz*dz);
  }
  return best;
}
function boundaryEdges(surface) {
  const edges=new Map();
  surface.faces.forEach((face,i)=>{
    for(let k=0;k<3;k++){
      const a=face[k],b=face[(k+1)%3],key=edgeKey(a,b);
      if(edges.has(key))edges.delete(key);
      else edges.set(key,{a:surface.vertices[a],b:surface.vertices[b],group:surface.faceMeta[i].group});
    }
  });
  return [...edges.values()];
}
const transverse = p => [p[0],0,p[2]];
function referenceCurves(source,state) {
  const front=-source.state.length/2,roof=[];
  source.faces.forEach((face,i)=>{
    if(!source.faceMeta[i].group.startsWith('kolebka-'))return;
    const edge=face.map(k=>source.vertices[k]).filter(p=>Math.abs(p[1]-front)<1e-7);
    if(edge.length===2)roof.push(edge.map(transverse));
  });
  const door=boundaryEdges(source).filter(({a,b,group})=>group.startsWith('brama') && Math.max(a[2],b[2])>1e-6);
  const hasHole=state.surfaceEdits?.some(e=>e.type==='hole');
  const openings=hasHole ? boundaryEdges(applyBuildingSurfaceTools(source,state))
    .filter(({a,b,group})=>group.startsWith('kolebka-') && Math.max(a[2],b[2])>1e-6)
    .map(({a,b})=>[a,b]) : [];
  return {roof:curve(roof),door:curve(door.map(({a,b})=>[transverse(a),transverse(b)])),holes:curve(openings)};
}

function apertureEdges({profile,bays,holes},side) {
  if(holes.rim)return holes.rim;
  const edges=[],get=(i,j)=>[profile[i][0],(j-bays/2)*side,profile[i][1]];
  for(const cell of holes.removed){
    const [i,j]=cell.split(',').map(Number);
    const corners=[get(i,j),get(i+1,j),get(i+1,j+1),get(i,j+1)];
    for(const [k,[di,dj]] of [[0,[0,-1]],[1,[1,0]],[2,[0,1]],[3,[-1,0]]])
      if(!holes.removed.has((i+di)+','+(j+dj)))edges.push([corners[k],corners[(k+1)%4]]);
  }
  return edges;
}

function measureCandidate(c,ref,length,side) {
  let maxSq=0,groupMeans=0,groupCount=0;
  const regions=[];
  function compare(label,a,b,axial=0){
    if(!a.length && !b.length)return;
    if(!a.length || !b.length)throw Error('Nie udało się odwzorować obrysu otworu.');
    let sum=0,count=0,regionMax=0;
    for(const [from,to] of [[a,b],[b,a]])for(const {a:p,b:q} of from){
      const midpoint=[(p[0]+q[0])/2,(p[1]+q[1])/2,(p[2]+q[2])/2];
      for(const sample of [p,midpoint,q]){
        const d=distanceToCurveSq(sample,to)+axial*axial;
        regionMax=Math.max(regionMax,d);sum+=d;count++;
      }
    }
    regions.push({label,maxMM:Math.sqrt(regionMax)});maxSq=Math.max(maxSq,regionMax);
    groupMeans+=sum/count;groupCount++;
  }
  const axial=(length-c.bays*side)/2,top=p=>[p[0],0,p[1]];
  const gable=[],fold=[];
  for(let i=0;i<c.apex.length;i++){
    const a=top(c.profile[i]),m=top(c.apex[i]),b=top(c.profile[i+1]);
    gable.push([a,b]);fold.push([a,m],[m,b]);
  }
  compare('Szczyt',ref.roof,curve(gable),axial);
  compare('Fałdy między przęsłami',ref.roof,curve(fold));
  compare('Brama',ref.door,curve(c.openingEdges.filter(([a,b])=>Math.max(a[1],b[1])>1e-6).map(([a,b])=>[top(a),top(b)])),axial);
  compare('Świetliki',ref.holes,curve(apertureEdges(c,side)));
  return {maxMM:Math.sqrt(maxSq),rmsMM:Math.sqrt(groupMeans/groupCount),regions};
}

export function hallModules(state,side=300,{fit=true}={}) {
  if(!(side>0&&Number.isFinite(side)))throw Error('Podaj dodatnią długość boku pola.');
  if(state.planeCuts?.some(c=>c.enabled)||state.meshMoves?.some(m=>m.offset?.some(v=>Math.abs(v)>1e-8)))throw Error('Obecny wariant kolebki wymaga pełnego przekroju. Cofnij cięcie lub przesunięcie powierzchni, aby rozłożyć siatkę.');
  const source=buildingGeometry('hala-kolebkowa',state);
  const original=createCandidate(state,source,side,initial,null);
  if(!fit)return assemble(source,side,original);
  const reference=referenceCurves(source,state);
  function openingSizes(c){
    const floor=c.openingEdges.flat().filter(p=>p[1]===0);
    return [2*Math.max(...floor.map(p=>p[0])),Math.max(...c.openingEdges.flat().map(p=>p[1])),
      ...c.holes.changes.filter((_,i)=>i%4<2).map(m=>m.after)];
  }
  const oldSizes=openingSizes(original);
  const targetSizes=[source.state.opening,original.doorHeight,...original.holes.changes.filter((_,i)=>i%4<2).map(m=>m.before)];
  function score(c){
    const m=measureCandidate(c,reference,source.state.length,side);
    const dimensions=candidateDimensions(source,side,c);
    const errors=dimensions.map(({before,after})=>Math.abs(after-before));
    const maxDimension=Math.max(...errors);
    m.maxMM=Math.max(m.maxMM,maxDimension);
    const squared=errors.reduce((v,n)=>v+n*n,0)/errors.length;
    m.rmsMM=Math.sqrt((m.regions.length*m.rmsMM**2+squared)/(m.regions.length+1));
    m.regions.push({label:dimensions[errors.indexOf(maxDimension)].label,maxMM:maxDimension});
    return m;
  }
  const previous=score(original);
  let best=original,winning=initial,metrics=previous;
  function signature(c) {
    return [c.profile,c.apex,c.bays,c.openingEdges,c.holes.masks?[...c.holes.masks]:[...c.holes.removed]].map(v=>JSON.stringify(v)).join('|');
  }
  const seen=new Set([signature(original)]);
  function evaluate(offsets) {
    let candidate;
    try{candidate=createCandidate(state,source,side,offsets,reference);}catch{return;}
    const sizes=openingSizes(candidate);
    if(!sizes.every(Number.isFinite) || sizes.some((v,i)=>i<2
      ? v<Math.min(oldSizes[i],targetSizes[i])-1e-6
      : Math.abs(v-targetSizes[i])>Math.abs(oldSizes[i]-targetSizes[i])+1e-6))return;
    const key=signature(candidate);
    if(seen.has(key))return;
    seen.add(key);
    const m=score(candidate);
    if(m.maxMM<metrics.maxMM-1e-7 || (Math.abs(m.maxMM-metrics.maxMM)<=1e-7 && m.rmsMM<metrics.rmsMM-1e-7)){
      best=candidate;winning=offsets;metrics=m;
    }
  }
  // Optimise the transverse envelope first; then refine its gate and bay count.
  for(const rows of [-1,0,1])for(const width of [-.75,-.375,0,.375,.75]){
    evaluate({...initial,rows,width,fitFolds:true});
  }
  const envelope=winning;
  for(const gateRows of [-1,0,1])for(const opening of [-.5,0,.5])for(const bays of [-1,0,1]){
    evaluate({...envelope,gateRows,opening,bays});
  }
  if(reference.holes.length){
    for(const base of new Set([initial,envelope,winning])){
      for(const holeStation of [-.3,0,.3])for(const holeY of [-.3,0,.3])for(const holeRadius of [-.2,0,.2]){
        evaluate({...base,holeStation,holeY,holeRadius});
      }
    }
    const openingFit=winning;
    for(const rows of [-1,0,1])for(const width of [-.75,-.375,0,.375,.75]){
      evaluate({...openingFit,rows,width,fitFolds:true});
    }
  }
  if(reference.holes.length && state.surfaceEdits.filter(e=>e.type==='hole').length===1) {
    const bases=[initial,envelope,winning];
    for(const rows of [-1,0,1])for(const width of [-.75,-.375,0,.375,.75]){
      bases.push({...winning,rows,width,fitFolds:true});
    }
    for(const base of bases)for(const holeStation of [-.25,0,.25])for(const holeY of [-.25,0,.25]){
      for(const clipRim of [false,true])evaluate({...base,holeStation,holeY,holeRadius:0,partialOpening:true,clipRim});
    }
  }
  // Move one complete, mirrored lattice row by half a module at each side.
  // Keep the transverse section monotone so the roof retains a single arch.
  const rowCount=Math.max(2,Math.round(source.state.height/(side*separation))+winning.rows);
  for(const order of [1,-1]){
    for(let k=0;k<rowCount;k++){
      const row=order===1?k:rowCount-1-k;
      const base=winning;
      for(const delta of [-1,0,1])for(const fitFolds of [false,true]){
        evaluate({...base,fitFolds,rowTweak:{...base.rowTweak,[row]:delta}});
      }
    }
  }
  const result=assemble(source,side,best);
  result.fit={candidates:seen.size,previousMaxMM:previous.maxMM,previousRmsMM:previous.rmsMM,...metrics,previousRegions:previous.regions,
    openingPolicy:'Szerokość bramy w siatce zachowuje co najmniej wcześniejszy wymiar do wartości zadanej. Oba wymiary świetlika pozostają co najmniej tak blisko projektu jak w pierwszym układzie.',
    metricLabel:'Odległości w obu kierunkach od końców i środków krawędzi do porównywanego obrysu. Porównujemy przekrój szczytu, połowę przęsła, bramę, obrzeża świetlików i wszystkie wymiary z tabeli. RMS nadaje jednakową wagę każdemu obrysowi i grupie wymiarów z tabeli.'};
  return result;
}

// On a folded bay the diagonals also join whole modules. For one skylight,
// test the four panel centroids independently against the actual CAD cut outline.
// Project the local rim to a tangent plane. The original boundary segments may
// have additional vertices where the clipping planes meet the CAD triangulation.
function refineAperture(c,reference,source,side,offsets){
  const {holes,profile,apex,bays}=c;
  const points=reference.holes.map(s=>s.a);
  const mid=(k)=>(Math.min(...points.map(p=>p[k]))+Math.max(...points.map(p=>p[k])))/2;
  const nx=mid(0)/(source.state.width/2)**2,nz=mid(2)/source.state.height**2,n=Math.hypot(nx,nz);
  if(!n)throw Error('Nie udało się określić płaszczyzny świetlika.');
  const project=p=>[p[1],(p[0]*nz-p[2]*nx)/n];
  const polygon=reference.holes.map(s=>[project(s.a),project(s.b)]);
  function inside(p){
    let parity=false;
    for(const [a,b] of polygon)if((a[1]>p[1])!==(b[1]>p[1])){
      if(p[0] < a[0]+(p[1]-a[1])*(b[0]-a[0])/(b[1]-a[1]))parity=!parity;
    }
    return parity;
  }
  const facesToTest=new Set();
  for(const key of holes.removed){
    const [i,j]=key.split(',').map(Number);
    for(let di=-2;di<=2;di++)for(let dj=-2;dj<=2;dj++){
      if(i+di>=0 && i+di<apex.length && j+dj>=0 && j+dj<bays)facesToTest.add([i+di,j+dj].join(','));
    }
  }
  const masks=new Map(),edges=new Map(),rimNodes=new Map();
  const wholeCells=[...holes.removed].map(k=>k.split(',').map(Number));
  const minU=Math.min(...wholeCells.map(p=>p[0])),maxU=Math.max(...wholeCells.map(p=>p[0]))+1;
  const minV=Math.min(...wholeCells.map(p=>p[1])),maxV=Math.max(...wholeCells.map(p=>p[1]))+1;
  let removedPanels=0;
  for(const key of facesToTest){
    const [i,j]=key.split(',').map(Number);
    const uv=[[i,j],[i+1,j],[i+1,j+1],[i,j+1],[i+.5,j+.5]];
    const xyz=uv.map(([u,v],k)=>{
      const p=k===4?apex[i]:profile[u];return [p[0],(v-bays/2)*side,p[1]];
    });
    let mask=0;
    for(let k=0;k<4;k++){
      const inds=[k,(k+1)%4,4];
      if(offsets.clipRim && inds.some(n=>uv[n][0]<minU || uv[n][0]>maxU || uv[n][1]<minV || uv[n][1]>maxV))continue;
      const p=project([0,1,2].map(axis=>inds.reduce((s,idx)=>s+xyz[idx][axis],0)/3));
      if(!inside([p[0]-offsets.holeY*side,p[1]-offsets.holeStation*side]))continue;
      if(i===0||i===apex.length-1||j===0||j===bays-1)throw Error('Otwór dochodzi do końca kolebki.');
      mask|=1<<k;removedPanels++;
      for(let t=0;t<3;t++){
        const a=inds[t],b=inds[(t+1)%3],ids=[uv[a].join(','),uv[b].join(',')];
        const e=ids.slice().sort().join(';');
        if(edges.has(e))edges.delete(e);else edges.set(e,{ids,points:[xyz[a],xyz[b]],uv:[uv[a],uv[b]]});
      }
    }
    if(mask)masks.set(key,mask);
  }
  if(!removedPanels)throw Error('Wycięcie nie objęło pełnego trójkąta.');
  for(const {ids:[a,b]} of edges.values())for(const [v,w] of [[a,b],[b,a]]){
    if(!rimNodes.has(v))rimNodes.set(v,[]);
    rimNodes.get(v).push(w);
  }
  if([...rimNodes.values()].some(list=>list.length!==2))throw Error('Obrzeże świetlika styka się w jednym narożniku.');
  const seen=new Set(),stack=[rimNodes.keys().next().value];
  while(stack.length){const v=stack.pop();if(!seen.has(v)){seen.add(v);stack.push(...rimNodes.get(v));}}
  if(seen.size!==rimNodes.size)throw Error('Świetlik musi mieć jedno obrzeże.');
  holes.masks=masks;holes.rim=[...edges.values()].map(e=>e.points);
  const rimUV=[...edges.values()].flatMap(e=>e.uv);
  const limits=k=>{const values=rimUV.map(p=>p[k]);return [Math.min(...values),Math.max(...values)];};
  const [u0,u1]=limits(0),[v0,v1]=limits(1);
  [v1-v0,u1-u0,(v0+v1-bays)/2,(u0+u1)/2].forEach((value,i)=>{holes.changes[i].after=value*side;});
  holes.notes=['Świetlik pomija '+removedPanels+' pełnych trójkątów. Obrzeże prowadzi także po ukośnych krawędziach fałd. ¹Położenie źródłowe rzutowano na przekrój modułowy.'];
}
