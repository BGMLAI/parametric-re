// A layer of these rhombohedra has three 60° rhombic sides. Reversing the
// horizontal offset on alternate storeys keeps the envelope close to vertical.
const clamp = (x, min, max) => Math.min(max, Math.max(min, x));
const key = (i, j) => i + ',' + j;
const rowStart = j => -Math.floor((j + 1) / 2);

function pavilionPlan({width, length, height, opening}, side) {
  const pitch = Math.sqrt(3) * side / 2;
  const rise = Math.sqrt(2 / 3) * side;
  const driftY = side / Math.sqrt(12);
  const gateWidth = Math.ceil(opening / side + .5 - 1e-10);
  const nx = Math.max(gateWidth + 6, Math.round(width / side - 1.5));
  const ny = Math.max(7, Math.round((length - driftY) / pitch));
  const eave = Math.max(2, Math.round(.76 * height / rise));
  const crown = Math.max(eave, Math.round(height / rise));
  const doorRows = clamp(Math.round(Math.min(2250, .86 * .76 * height) / rise), 1, eave - 1);
  // Keep the passage axes of the two southern portals coincident.
  const innerNx = clamp(Math.round(.46 * width / side + 1.5), gateWidth + 2, nx - 4);
  const innerNy = clamp(Math.round((.44 * length + driftY) / pitch), 2, ny - 4);
  const west = Math.floor((nx - innerNx) / 2);
  const south = clamp(2 * Math.round((ny - innerNy) / 4), 2, ny - innerNy - 1);
  const hole = (q, j) => q >= west && q < west + innerNx && j >= south && j < south + innerNy;
  const gateCount = Math.min(innerNx - 2, gateWidth);
  // In grid coordinates X = i + j/2, measured at the portal foot.
  const innerLeft = rowStart(south) + west + south / 2;
  const gateLeft = clamp(Math.round((nx - gateCount) / 2), innerLeft + 1, innerLeft + innerNx - gateCount - 1);
  const columns = new Map();
  for (let j = 0; j < ny; j++) for (let q = 0; q < nx; q++) {
    if (hole(q, j)) continue;
    const t = clamp(Math.min(q / Math.max(1, west - 1), (nx - 1 - q) / Math.max(1, nx - west - innerNx - 1),
      j / Math.max(1, south - 1), (ny - 1 - j) / Math.max(1, ny - south - innerNy - 1)), 0, 1);
    const i = rowStart(j) + q;
    columns.set(key(i,j), {i, j, top: Math.round(eave + t * (crown - eave))});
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
  function position(i, j, k) {
    return [(i + j / 2 - nx / 2 + ((k % 2) - .5) / 2) * side,
      (j - ny / 2) * pitch + ((k % 2) - .5) * driftY, k * rise];
  }
  return {nx, ny, rise, eave, crown, doorRows, gateCount, gateLeft, columns, position, south, innerNy, hole};
}

export function pavilionModules(state, side = 300) {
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
  const p = pavilionPlan(state, side);
  const vertices = [], faces = [], groups = [], ids = new Map();
  const bounds = {outside: [Infinity,-Infinity,Infinity,-Infinity], west: -Infinity, east: Infinity,
    south: -Infinity, north: Infinity, roofUp:0, roofDown:0};
  const ranges = {leftMin:Infinity,leftMax:-Infinity};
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
  const sides=[
    {di:0,dj:-1,a:[0,0],b:[1,0]},
    {di:1,dj:0,a:[1,0],b:[1,1]},
    {di:0,dj:1,a:[1,1],b:[0,1]},
    {di:-1,dj:0,a:[0,1],b:[0,0]}
  ];
  for (const {i,j,top} of p.columns.values()) {
    quad([[i,j,top],[i+1,j,top],[i+1,j+1,top],[i,j+1,top]],'dach',roofGauge);
    for(const {di,dj,a,b} of sides) {
      const ni=i+di,nj=j+dj,neighbor = p.columns.get(key(ni,nj));
      if (neighbor && neighbor.top>=top) continue;
      const courtyard = p.hole(ni-rowStart(nj),nj);
      const group = neighbor ? 'dach' : courtyard ? 'dziedziniec' : 'elewacje';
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
  return {vertices,faces,groups,clearances,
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
      delta('Okap zewnętrzny • wysokość',.76*height,p.eave*p.rise),
      delta('Dach przy dziedzińcu • najwyższy poziom',height,p.crown*p.rise),
      roofChange('Dach • największe podniesienie w porównanych węzłach',bounds.roofUp,roofHighPoint),
      roofChange('Dach • największe obniżenie w porównanych węzłach',bounds.roofDown,roofLowPoint)
    ],
    notes:['Rzut zachowuje cztery skrzydła i dwa przejścia od południa. Boki od wschodu i zachodu mają zębaty obrys. W pionie kolejne pasy odchylają się naprzemiennie.',
      'Pochyłe połacie zmieniają się w tarasy. Różnice wysokości dachu porównano w węzłach leżących nad obrysem wyjściowych połaci. Światło portali uwzględnia odsunięcie boków między pasami.']
  };
}
