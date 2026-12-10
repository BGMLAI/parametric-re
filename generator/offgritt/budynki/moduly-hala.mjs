import {buildingGeometry} from './budynki.mjs';

const separation = Math.sqrt(3) / 2;
const mm = value => new Intl.NumberFormat('pl-PL', {maximumFractionDigits: 1}).format(value);
const edgeKey = (a,b) => a < b ? a+':'+b : b+':'+a;

// Integer coordinates in the transverse triangular lattice: X in half sides, Z in row heights.
// Each horizontal band contains a contiguous run of upright and inverted whole triangles.
function section(width,height,opening,side) {
  const pitch=side*separation;
  const rows=Math.max(2,Math.round(height/pitch));
  const doorHeight=Math.min(height*.82, opening*.72);
  const gateRows=Math.min(rows-1,Math.max(1,Math.round(doorHeight/pitch)));
  const points=[],ids=new Map(),edges=new Map(),cap=[];
  function vertex(x,z) {
    const key=x+':'+z;
    if(!ids.has(key)) {ids.set(key,points.length);points.push([x*side/2,z*pitch]);}
    return ids.get(key);
  }
  for(let row=0;row<rows;row++){
    const widthAtMid=width*Math.sqrt(1-((row+.5)/rows)**2);
    const outer=Math.max(0,Math.round(widthAtMid/side-.5));
    const openingAtMid=row<gateRows ? opening*Math.sqrt(1-((row+.5)/gateRows)**2) : 0;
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
  if(foot.length!==2)throw Error('Nie udało się domknąć przekroju hali na siatce modułów.');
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
function foldProfile(profile,side,width,height) {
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
      const deviation=Math.abs(1-1/relativeRadius)*Math.hypot(...apex);
      return {apex,key,deviation,available:i===last-i||Math.abs(cellX)>1e-7};
    }).filter(c=>c.apex[1]>0&&c.available).sort((a,b)=>a.deviation-b.deviation);
  });
  function match(i,seen) {
    for(const candidate of candidates[i]){
      if(seen.has(candidate.key))continue;
      seen.add(candidate.key);
      const occupant=slots.get(candidate.key);
      if(occupant===undefined||match(occupant,seen)){
        slots.set(candidate.key,i);selected[i]=candidate.apex;return true;
      }
    }
    return false;
  }
  for(let i=0;i<candidates.length;i++)if(!match(i,new Set()))throw Error('Brak miejsca na pełne trójkąty przy załamaniu kolebki.');
  // The source arch is symmetric; reserve a pair of mirrored cells for each fold.
  for(let i=0;i<last-i;i++)selected[last-i]=[-selected[i][0],selected[i][1]];
  return selected;
}

function roofOpeningPlan(edits,source,profile,bays,side) {
  const removed=new Set(),changes=[],notes=[];
  const limit=profile.length-1,halfLength=bays*side/2;
  for(const [n,edit] of edits.entries()){
    if(edit.type!=='hole'){
      if(edit.offset?.some(v=>Math.abs(v)>1e-8))throw Error('Projekt ma ręcznie odkształconą powłokę. Cofnij przesunięcie, aby otrzymać wariant kolebki z pełnych modułów.');
      continue;
    }
    const a=edit.anchors?.[0];
    if(edit.anchors?.length!==1||!a?.group?.startsWith('kolebka-')||!(Number.isFinite(edit.radius)&&edit.radius>0))throw Error('Wariant modułowy obsługuje okrągłe otwory na obu połaciach kolebki.');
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
      if(Math.hypot(i+.5-station,j+.5-longitudinal)*side<=edit.radius)inside.push([i,j]);
    }
    if(!inside.length)inside.push([Math.min(limit-1,Math.max(0,Math.floor(station))),Math.min(bays-1,Math.max(0,Math.floor(longitudinal)))]);
    for(const [i,j] of inside){
      if(i<1||i>=limit-1||j<1||j>=bays-1)throw Error('Świetlik dochodzi do podstawy lub szczytu hali. Przesuń go w głąb połaci albo zmniejsz promień.');
      for(let x=i-1;x<=i+1;x++)for(let y=j-1;y<=j+1;y++)if(removed.has(x+','+y))throw Error('Świetliki łączą się na siatce modułów. Zwiększ odstęp między nimi.');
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

export function hallModules(state,side=300) {
  if(!(side>0&&Number.isFinite(side)))throw Error('Podaj dodatnią długość modułu.');
  if(state.planeCuts?.some(c=>c.enabled)||state.meshMoves?.some(m=>m.offset?.some(v=>Math.abs(v)>1e-8)))throw Error('Obecny wariant kolebki wymaga pełnego przekroju. Cofnij cięcie lub przesunięcie powierzchni, aby rozłożyć moduły.');
  const source=buildingGeometry('hala-kolebkowa',state);
  const {width,length,height,opening}=source.state;
  const {points,cap,rim,doorHeight}=section(width,height,opening,side);
  const profile=rim.map(id=>points[id]);
  const apex=foldProfile(profile,side,width,height);
  const bays=Math.max(2,Math.round(length/side)),actualLength=bays*side;
  const holes=roofOpeningPlan(state.surfaceEdits||[],source,profile,bays,side);
  const vertices=[],faces=[],groups=[],ids=new Map();
  function vertex(x,y,z){
    const key=[x,y,z].map(v=>Math.round(v*1e5)).join(':');
    if(!ids.has(key)){ids.set(key,vertices.length);vertices.push([x,y,z]);}
    return ids.get(key);
  }
  function add(face,group){faces.push(face);groups.push(group);}
  function ring(p,j){return vertex(p[0],j*side-actualLength/2,p[1]);}
  const gateBoundary=new Map();
  for(const {face,gate} of cap){
    const ps=face.map(i=>points[i]);
    add(ps.map(p=>ring(p,bays)).reverse(),'tyl');
    if(!gate)add(ps.map(p=>ring(p,0)),'przod');
    else for(let j=0;j<3;j++){
      const a=face[j],b=face[(j+1)%3],key=edgeKey(a,b);
      if(gateBoundary.has(key))gateBoundary.delete(key);else gateBoundary.set(key,[a,b]);
    }
  }
  for(let i=0;i<profile.length-1;i++){
    const a=profile[i],b=profile[i+1];
    const group=(a[0]+b[0])/2<0?'kolebka-lewa':'kolebka-prawa';
    for(let j=0;j<bays;j++){
      if(holes.removed.has(i+','+j))continue;
      const peak=vertex(apex[i][0],(j+.5)*side-actualLength/2,apex[i][1]);
      // Directed cycle with outwards normals for a contour walking from left to right.
      const corners=[ring(a,j),ring(b,j),ring(b,j+1),ring(a,j+1)];
      for(let k=0;k<4;k++)add([corners[k],corners[(k+1)%4],peak],group);
    }
  }
  const openingEdges=Array.from(gateBoundary.values()).map(f=>f.map(i=>points[i]));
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
  const changes=[
    {label:'Rozstaw obu podstaw kolebki',before:width,after:profile.at(-1)[0]-profile[0][0]},
    {label:'Szerokość całkowita z fałdami',before:width,after:Math.max(...shell.map(p=>p[0]))-Math.min(...shell.map(p=>p[0]))},
    {label:'Długość między ścianami szczytowymi',before:length,after:actualLength},
    {label:'Najwyższy punkt dachu nad podstawą',before:height,after:newHeight},
    {label:'Prawa połać w połowie pierwotnej wysokości · od osi',before:width*Math.sqrt(3)/4,after:atElevation(height/2)},
    {label:'Brama · prześwit przy podłożu',before:opening,after:actualOpening},
    {label:'Brama · maksymalna wysokość otworu',before:doorHeight,after:newDoorHeight},
    ...holes.changes
  ];
  return {vertices,faces,groups,changes,steps:[
    {group:'tyl',label:'Tylny szczyt',detail:'Ułóż pełny szczyt poziomymi rzędami trójkątów od podstawy do korony.'},
    {group:'przod',label:'Szczyt z bramą',detail:'Pozostaw wolne pole bramy. Jej łuk biegnie schodkowo po całych bokach modułów.'},
    {group:'kolebka-lewa',label:'Lewa połać',detail:'Połącz szczyty pasami. Cztery trójkąty tworzą jedno załamanie na polu '+mm(side)+' × '+mm(side)+' mm.'},
    {group:'kolebka-prawa',label:'Prawa połać',detail:'Domknij kolebkę przy wspólnych krawędziach i pozostaw zaznaczone otwory.'}
  ],notes:['Kolebka ma '+bays+' przęseł wzdłuż hali. Każde pole dachu składa się z czterech pełnych modułów. Wierzchołek fałdy leży '+mm(side/Math.SQRT2)+' mm od płaszczyzny jej czterech narożników.','Wymiary odnoszą się do węzłów siatki. Gładkie łuki szczytu i bramy zastępują odcinki trójkątnej siatki.',...holes.notes]};
}
