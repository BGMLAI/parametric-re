// A layer of these rhombohedra has three 60° rhombic sides. Reversing the
// horizontal offset on alternate storeys keeps the envelope close to vertical.
const clamp = (x, min, max) => Math.min(max, Math.max(min, x));
const key = (i, j) => i + ',' + j;
const rowStart = j => -Math.floor((j + 1) / 2);

const corners2D = [[0,0],[1,0],[1,1],[0,1]];
const wallSides = [
  {di:0,dj:-1,a:[0,0],b:[1,0]},
  {di:1,dj:0,a:[1,0],b:[1,1]},
  {di:0,dj:1,a:[1,1],b:[0,1]},
  {di:-1,dj:0,a:[0,1],b:[0,0]}
];

// Linear wings between the two CAD rectangles. Outside those wings, use
// the rim height and account for lateral movement in the separate wall samples.
function roofZ(x,y,{width,length,height}) {
  const t = Math.min((width/2-Math.abs(x))/(width*.27), (length/2-Math.abs(y))/(length*.28));
  return height * (.76 + .24 * clamp(t,0,1));
}

function pavilionPlan(state, side, options) {
  const {width,length,height,opening} = state;
  const pitch = Math.sqrt(3) * side / 2;
  const rise = Math.sqrt(2 / 3) * side;
  const driftY = side / Math.sqrt(12);
  const gateWidth = Math.ceil(opening / side + .5 - 1e-10);
  const nx = Math.max(gateWidth + 6, Math.round(width / side - 1.5) + (options?.nx ?? 0));
  const ny = Math.max(7, Math.round((length - driftY) / pitch) + (options?.ny ?? 0));
  const eave = Math.max(2, Math.round(.76 * height / rise));
  const crown = Math.max(eave, Math.round(height / rise));
  const doorRows = clamp(Math.round(Math.min(2250, .86 * .76 * height) / rise), 1, eave - 1);
  // Keep the passage axes of the two southern portals coincident.
  const innerNx = clamp(Math.round(.46 * width / side + 1.5) + (options?.ix ?? 0), gateWidth + 2, nx - 4);
  const innerNy = clamp(Math.round((.44 * length + driftY) / pitch) + (options?.iy ?? 0), 2, ny - 4);
  const west = (options?.east ? Math.ceil : Math.floor)((nx - innerNx) / 2);
  const south = clamp(2 * Math.round((ny - innerNy) / 4), 2, ny - innerNy - 1);
  // Alternating the two admissible void origins centres a half-column offset
  // without moving the portals off their common axis.
  const westAt = j => options?.centreVoid && (nx-innerNx)%2 ? Math.floor((nx-innerNx)/2)+(j%2===1?1:0) : west;
  const hole = (q, j) => q >= westAt(j) && q < westAt(j) + innerNx && j >= south && j < south + innerNy;
  const gateCount = Math.min(innerNx - 2, gateWidth);
  // In grid coordinates X = i + j/2, measured at the portal foot.
  const innerLeft = rowStart(south) + westAt(south) + south / 2;
  const meanWidth=nx+(options?.halfWidth ? .5 : 0);
  const gateLeft = clamp(Math.round((meanWidth - gateCount) / 2), innerLeft + 1, innerLeft + innerNx - gateCount - 1);
  function position(i, j, k) {
    return [(i + j / 2 - meanWidth / 2 + ((k % 2) - .5) / 2 + (options?.x ?? 0)) * side,
      (j - ny / 2) * pitch + ((k % 2) - .5) * driftY + (options?.y ?? 0) * pitch, k * rise];
  }
  function fittedLevel(i,j) {
    // At a fixed parity the four roof heights are independent of level.
    // The integer closest to their midrange minimises the worst corner error.
    let bestLevel=eave,bestMax=Infinity;
    for(let parity=0;parity<2;parity++){
      let lo=Infinity,hi=-Infinity;
      for(const [di,dj] of corners2D){
        const [x,y]=position(i+di,j+dj,parity);
        const z=roofZ(x,y,state); lo=Math.min(lo,z);hi=Math.max(hi,z);
      }
      const min=eave+((eave%2===parity)?0:1), max=crown-((crown%2===parity)?0:1);
      if(max<min)continue;
      const ideal=(lo+hi)/(2*rise)+(options.bias??0);
      const level=clamp(2*Math.round((ideal-parity)/2)+parity,min,max);
      const error=Math.max(Math.abs(level*rise-lo),Math.abs(level*rise-hi));
      if(error<bestMax){bestLevel=level;bestMax=error;}
    }
    return bestLevel;
  }
  const columns = new Map();
  for (let j = 0; j < ny; j++) for (let q = 0; q < nx + (options?.halfWidth && j%2 ? 1 : 0); q++) {
    if (hole(q, j)) continue;
    const t = clamp(Math.min(q / Math.max(1, west - 1), (nx - 1 - q) / Math.max(1, nx - west - innerNx - 1),
      j / Math.max(1, south - 1), (ny - 1 - j) / Math.max(1, ny - south - innerNy - 1)), 0, 1);
    const i = rowStart(j) + q;
    columns.set(key(i,j), {i, j, top: options ? fittedLevel(i,j) : Math.round(eave + t * (crown - eave))});
  }
  // At a stair corner, diagonally opposite high cells must join through a
  // full side. Fill the intervening existing roof cell, preserving both voids.
  let adjusted;
  do {
    adjusted = false;
    for (const {i,j} of columns.values()) {
      for (const cornerX of [i,i+1]) for (const cornerY of [j,j+1]) {
        const ring=[[0,0],[-1,0],[-1,-1],[0,-1]].map(([x,y])=>columns.get(key(cornerX+x,cornerY+y)));
        for (let d=0; d<2; d++) {
          const minHigh=Math.min(ring[d]?.top??0,ring[d+2]?.top??0);
          const links=[ring[(d+1)%4],ring[(d+3)%4]].filter(Boolean).sort((a,b)=>b.top-a.top);
          if (!links.length || links[0].top>=minHigh) continue;
          links[0].top=minHigh;
          adjusted=true;
        }
      }
    }
  } while(adjusted);
  return {nx, ny, rise, eave, crown, doorRows, gateCount, gateLeft, columns, position, south, innerNy, hole};
}

// Vertical distances at roof corners and horizontal distances to the two CAD
// rectangles at rim nodes. Each corner occurrence and each reported dimension is an RMS sample.
function scorePlan(p,state) {
  const {width,length,opening,height}=state;
  let max=-Infinity, sum2=0, samples=0, worstFeature;
  let xmin=Infinity,xmax=-Infinity,ymin=Infinity,ymax=-Infinity;
  let west=-Infinity,east=Infinity,south=-Infinity,north=Infinity;
  let streetLeftMin=Infinity,streetLeftMax=-Infinity,eave=Infinity,crown=-Infinity;
  function sample(delta,feature){
    const value=Math.abs(delta);
    if(value>max){max=value;worstFeature=feature;}
    sum2+=value*value;samples++;
  }
  for(const {i,j,top} of p.columns.values()){
    for(const [di,dj] of corners2D){
      const [x,y,z]=p.position(i+di,j+dj,top);
      sample(z-roofZ(x,y,state),'Dach • wysokość narożnika tarasu');
    }
    for(const {di,dj,a,b} of wallSides){
      const ni=i+di,nj=j+dj;
      const neighbor=p.columns.get(key(ni,nj));
      if(neighbor){
        // Riser corners can lie between two terraces on several shifted layers.
        // Include the actual exposed vertices, just as in the dimension report.
        if(neighbor.top>=top)continue;
        for(let k=neighbor.top;k<=top;k++) for(const [ci,cj] of [a,b]){
          const [x,y,z]=p.position(i+ci,j+cj,k);
          sample(z-roofZ(x,y,state),'Dach • wysokość węzła na uskoku tarasu');
        }
        continue;
      }
      const inner=p.hole(ni-rowStart(nj),nj);
      if(inner)crown=Math.max(crown,top*p.rise);
      else eave=Math.min(eave,top*p.rise);
      const halfW=(inner ? .46 : 1)*width/2, halfL=(inner ? .44 : 1)*length/2;
      for(const [ci,cj] of [a,b]) for(let parity=0;parity<2;parity++){
        const [x,y]=p.position(i+ci,j+cj,parity);
        if(!inner) {
          xmin=Math.min(xmin,x);xmax=Math.max(xmax,x);ymin=Math.min(ymin,y);ymax=Math.max(ymax,y);
          if(di===-1){streetLeftMin=Math.min(streetLeftMin,x);streetLeftMax=Math.max(streetLeftMax,x);}
        } else if(dj===1 && j+1===p.south) south=Math.max(south,y);
        else if(dj===-1 && j===p.south+p.innerNy) north=Math.min(north,y);
        else if(x<0) west=Math.max(west,x); else east=Math.min(east,x);
        const dx=Math.abs(x)-halfW,dy=Math.abs(y)-halfL;
        const horizontal=dx>0||dy>0 ? Math.hypot(Math.max(0,dx),Math.max(0,dy)) : Math.min(-dx,-dy);
        sample(horizontal,inner ? 'Ściana dziedzińca • odsunięcie węzła od obrysu w rzucie' :
          'Elewacja zewnętrzna • odsunięcie węzła od obrysu w rzucie');
      }
    }
  }
  // Both portal axes coincide in X. At a jamb, even and odd levels are offset.
  for(const end of [0,1]) for(const parity of [0,1]){
    const x=p.position(p.gateLeft+end*p.gateCount,0,parity)[0];
    sample(x-(end-.5)*opening,'Oba portale • położenie ościeża');
  }
  const clearPortalWidth=p.position(p.gateLeft+p.gateCount,0,0)[0]-p.position(p.gateLeft,0,1)[0];
  sample(clearPortalWidth-opening,'Oba portale • wspólna szerokość w świetle');
  sample(p.doorRows*p.rise-Math.min(2250,.76*height*.86),'Oba portale • wysokość przejścia');
  sample(streetLeftMax+width/2,'Zachodnia elewacja • największe cofnięcie od obrysu projektu');
  sample(-width/2-streetLeftMin,'Zachodnia elewacja • skrajne wysunięcie na zachód');
  sample(eave-.76*height,'Okap zewnętrzny • wysokość');
  sample(crown-height,'Dach przy dziedzińcu • najwyższy poziom');
  sample((xmax-xmin)-width,'Obrys zewnętrzny • szerokość');
  sample((ymax-ymin)-length,'Obrys zewnętrzny • długość');
  sample((east-west)-width*.46,'Dziedziniec • wolna szerokość między uskokami');
  sample((north-south)-length*.44,'Dziedziniec • wolna długość między uskokami');
  return {max,worstFeature,rms:Math.sqrt(sum2/samples),samples,clearWidth:east-west,clearLength:north-south};
}

function closestLayout(state,side,original) {
  const previous=scorePlan(original,state);
  let best=original, score=previous, selection={}, count=1;
  const seen=new Set(), geometries=new Set();
  function geometryKey(plan) {
    // All columns use the same rhombohedral layers. Physical origins, heights
    // and portal boundaries uniquely specify the exposed faces. Coordinates are
    // canonicalised to a micron; candidate shifts are multiples of a quarter row.
    const corners=[];
    for (const {i,j,top} of plan.columns.values()) {
      const [x,y]=plan.position(i,j,0);
      corners.push(Math.round(x*1000),Math.round(y*1000),top);
    }
    const jamb=plan.position(plan.gateLeft,0,0)[0];
    return [Math.round(jamb*1000),plan.gateCount,plan.doorRows,...corners].join(',');
  }
  geometries.add(geometryKey(original));
  const minWidth=Math.min(.46*state.width,previous.clearWidth);
  const minLength=Math.min(.44*state.length,previous.clearLength);
  const minPortalWidth=Math.min(state.opening,(original.gateCount-.5)*side);
  const minPortalHeight=Math.min(2250,.76*state.height*.86,original.doorRows*original.rise);
  function compare(options){
    const signature=JSON.stringify(Object.entries(options).filter(([,v])=>v).sort());
    if(seen.has(signature))return;
    seen.add(signature);
    const plan=pavilionPlan(state,side,options), candidate=scorePlan(plan,state);
    if(candidate.clearWidth < minWidth-1e-6 || candidate.clearLength < minLength-1e-6 ||
       (plan.gateCount-.5)*side < minPortalWidth-1e-6 || plan.doorRows*plan.rise < minPortalHeight-1e-6)return;
    const geometry=geometryKey(plan);
    if(geometries.has(geometry))return;
    geometries.add(geometry);count++;
    if(candidate.max < score.max-1e-7 ||
        Math.abs(candidate.max-score.max)<=1e-7 && candidate.rms<score.rms-1e-7){
      best=plan;score=candidate;selection=options;
    }
  }
  compare({});
  // A change in the void's width can require a different phase of its zigzag.
  for (const nx of [0,1]) for (const ix of [-1,0]) {
    compare({nx,ix,centreVoid:1});
    compare({nx,ix,centreVoid:1,halfWidth:1});
  }
  // Explore neighbouring counts of whole cells and half-cell positions. Two
  // passes let the street outline and the courtyard be centred together.
  for(let pass=0;pass<2;pass++){
    const start=selection;
    for(const [name,values] of [
      ['nx',[-1,0,1,2]],['halfWidth',[0,1]],['ix',[-2,-1,0,1]],['east',[0,1]],
      ['x',[-.5,-.25,0,.25,.5]],['ny',[-1,0,1]],['iy',[-1,0,1]],['y',[-.5,-.25,0,.25,.5]],
      ['bias',[-.16,0,.16]]
    ]){
      const current=selection;
      for(const val of values)compare({...current,[name]:val});
    }
    if(selection===start)break;
  }
  return {plan:best, fit:{candidates:count,previousMaxMM:previous.max,maxMM:score.max,
    previousRmsMM:previous.rms,rmsMM:score.rms,samples:score.samples,worstFeature:score.worstFeature,
    metricLabel:'Wysokości węzłów połaci i uskoków, odsunięcia ścian od obrysów, wymiary zewnętrzne oraz światło dziedzińca i portali. Prześwity zachowują wymagany wymiar lub wcześniejszy osiągnięty, gdy był mniejszy.'}};
}

export function pavilionModules(state, side = 300, {fit=true} = {}) {
  if (side !== 300) throw Error('Ten wariant pawilonu wykorzystuje moduł o boku 300 mm.');
  const movesGeometry = edit => !Array.isArray(edit.offset) || edit.offset.some(n => Math.abs(n)>1e-8);
  if (state.surfaceEdits?.some(e => e.type==='hole' || movesGeometry(e)) ||
      state.meshMoves?.some(movesGeometry) || state.planeCuts?.some(c=>c.enabled !== false)) {
    throw Error('Wariant modułowy pawilonu wymaga bryły bez indywidualnych cięć, otworów i przesunięć siatki. Zachowaj edytowany projekt i utwórz wariant z jego czterech wymiarów.');
  }
  const {width, length, height, opening} = state;
  if (![width,length,height,opening].every(Number.isFinite) || width<2400 || length<2400 || height<1400 ||
      opening<400 || opening>.368*width+1e-6 || width>20000 || length>20000 || height>12000) {
    throw Error('Sprawdź wymiary pawilonu oraz szerokość wejścia w ścianie dziedzińca.');
  }
  const original = pavilionPlan(state, side);
  const fitted = fit ? closestLayout(state,side,original) : null;
  const p = fitted?.plan ?? original;
  const vertices = [], faces = [], groups = [], ids = new Map();
  const bounds = {outside: [Infinity,-Infinity,Infinity,-Infinity], west: -Infinity, east: Infinity,
    south: -Infinity, north: Infinity, roofUp:0, roofDown:0};
  const ranges = {leftMin:Infinity,leftMax:-Infinity,eaveMin:Infinity,crownMax:-Infinity};
  let roofHighPoint, roofLowPoint;
  function vertex(grid) {
    const k = grid.join(',');
    if (!ids.has(k)) { ids.set(k,vertices.length); vertices.push(p.position(...grid)); }
    return ids.get(k);
  }
  function quad(corners, group, gauge) {
    const [a,b,c,d] = corners.map(vertex);
    const dist = (u,v) => Math.hypot(...vertices[u].map((x,k)=>x-vertices[v][k]));
    if (dist(a,c) < dist(b,d)) faces.push([a,b,c], [a,c,d]);
    else faces.push([a,b,d], [b,c,d]);
    groups.push(group,group);
    if (gauge) for (const id of [a,b,c,d]) gauge(vertices[id]);
  }
  function roofGauge([x,y,z]) {
    const t = Math.min((width/2-Math.abs(x))/(width*.27), (length/2-Math.abs(y))/(length*.28));
    if (t < -1e-10 || t > 1+1e-10) return;
    const original = height * (.76 + .24*t), delta = z - original;
    if (delta>bounds.roofUp) {bounds.roofUp=delta; roofHighPoint=[x,y,z];}
    if (delta<bounds.roofDown) {bounds.roofDown=delta; roofLowPoint=[x,y,z];}
  }
  function outsideGauge([x,y]) {
    bounds.outside[0]=Math.min(bounds.outside[0],x); bounds.outside[1]=Math.max(bounds.outside[1],x);
    bounds.outside[2]=Math.min(bounds.outside[2],y); bounds.outside[3]=Math.max(bounds.outside[3],y);
  }
  // Directions trace each footprint cell counterclockwise viewed from above.
  const sides=wallSides;
  for (const {i,j,top} of p.columns.values()) {
    quad([[i,j,top],[i+1,j,top],[i+1,j+1,top],[i,j+1,top]],'dach',roofGauge);
    for(const {di,dj,a,b} of sides) {
      const ni=i+di,nj=j+dj,neighbor = p.columns.get(key(ni,nj));
      if (neighbor && neighbor.top>=top) continue;
      const courtyard = p.hole(ni-rowStart(nj),nj);
      const group = neighbor ? 'dach' : courtyard ? 'dziedziniec' : 'elewacje';
      if(!neighbor && courtyard)ranges.crownMax=Math.max(ranges.crownMax,top*p.rise);
      if(!neighbor && !courtyard)ranges.eaveMin=Math.min(ranges.eaveMin,top*p.rise);
      const southPortal = dj===-1 && j===0 || dj===1 && j+1===p.south && courtyard;
      const portalCell = southPortal && i+(j+(dj===1?1:0))/2 >= p.gateLeft &&
        i+(j+(dj===1?1:0))/2 < p.gateLeft+p.gateCount;
      const gauge = neighbor ? roofGauge : point => {
        const [x,y] = point;
        if(!courtyard) {
          outsideGauge(point);
          if(di===-1) {ranges.leftMin=Math.min(ranges.leftMin,x);ranges.leftMax=Math.max(ranges.leftMax,x);}
        } else if(dj===1 && j+1===p.south) bounds.south=Math.max(bounds.south,y);
        else if(dj===-1 && j===p.south+p.innerNy) bounds.north=Math.min(bounds.north,y);
        else if(x<0) bounds.west=Math.max(bounds.west,x);
        else bounds.east=Math.min(bounds.east,x);
      };
      for(let k=neighbor?.top??0; k<top; k++) {
        if(portalCell && k<p.doorRows) continue;
        quad([[i+a[0],j+a[1],k],[i+b[0],j+b[1],k],[i+b[0],j+b[1],k+1],[i+a[0],j+a[1],k+1]],group,gauge);
      }
    }
  }
  const delta=(label,before,after)=>({label,before,after});
  const [xMin,xMax,yMin,yMax] = bounds.outside;
  const clearances={
    passage:{
      min:[p.position(p.gateLeft,0,1)[0],yMin-side,0],
      max:[p.position(p.gateLeft+p.gateCount,0,0)[0],(bounds.south+bounds.north)/2,p.doorRows*p.rise]
    },
    courtyard:{min:[bounds.west,bounds.south,0],max:[bounds.east,bounds.north,p.crown*p.rise]}
  };
  const roofChange=(label,amount,point)=>({...delta(label,0,amount),...(point?{point,originalPoint:[point[0],point[1],point[2]-amount]}:{})});
  return {vertices,faces,groups,clearances,...(fitted?{fit:fitted.fit}:{}),
    steps:[
      {group:'elewacje',label:'Obwód zewnętrzny',detail:'Układaj kolejne pasy trójkątów od podstawy. Zostaw przejście w południowej elewacji.'},
      {group:'dziedziniec',label:'Obwód dziedzińca',detail:'Powtórz układ pasów wokół pustego środka. Drugi portal leży na osi pierwszego.'},
      {group:'dach',label:'Cztery skrzydła dachu',detail:'Połącz oba obwody pasami od okapu ku dziedzińcowi. Kolejne poziomy łączą skośne rzędy pełnych modułów.'}
    ],
    changes:[
      delta('Szerokość obrysu zewnętrznego',width,xMax-xMin),
      delta('Długość obrysu zewnętrznego',length,yMax-yMin),
      delta('Zachodnia elewacja • największe cofnięcie od obrysu projektu',0,ranges.leftMax+width/2),
      delta('Zachodnia elewacja • skrajne wysunięcie na zachód',0,-width/2-ranges.leftMin),
      delta('Dziedziniec • wolna szerokość między uskokami',.46*width,bounds.east-bounds.west),
      delta('Dziedziniec • wolna długość między uskokami',.44*length,bounds.north-bounds.south),
      delta('Oba portale • wspólna szerokość w świetle',opening,(p.gateCount-.5)*side),
      delta('Oba portale • wysokość przejścia',Math.min(2250,.76*height*.86),p.doorRows*p.rise),
      delta('Okap zewnętrzny • wysokość',.76*height,fit ? ranges.eaveMin : p.eave*p.rise),
      delta('Dach przy dziedzińcu • najwyższy poziom',height,fit ? ranges.crownMax : p.crown*p.rise),
      roofChange('Dach • największe podniesienie w porównanych węzłach',bounds.roofUp,roofHighPoint),
      roofChange('Dach • największe obniżenie w porównanych węzłach',bounds.roofDown,roofLowPoint)
    ],
    notes:['Rzut zachowuje cztery skrzydła i dwa przejścia od południa. Boki od wschodu i zachodu mają zębaty obrys. W pionie kolejne pasy odchylają się naprzemiennie.',
      'Pochyłe połacie zmieniają się w tarasy. Różnice wysokości dachu porównano w węzłach leżących nad obrysem wyjściowych połaci. Światło portali uwzględnia odsunięcie boków między pasami.']
  };
}
