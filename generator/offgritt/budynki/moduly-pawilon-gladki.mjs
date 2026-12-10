import {buildingGeometry} from './Kolejne/budynki-kolejne.mjs';
import {createPanelMesh} from './plaszczyzna-modulow.mjs';

const Z = [0,0,1];
const nearest = (value,step) => Math.round(value/step)*step;
const rectangle = (x0,y0,x1,y1) => [[x0,y0],[x1,y0],[x1,y1],[x0,y1]];
const perimeter = (width,length,z) => rectangle(-width/2,-length/2,width/2,length/2).map(p=>[...p,z]);

function assertUnmodified(state) {
  const moved = e => !Array.isArray(e.offset) || e.offset.some(d=>Math.abs(d)>1e-8);
  if(state.surfaceEdits?.some(e=>e.type==='hole'||moved(e)) || state.meshMoves?.some(moved) ||
     state.planeCuts?.some(c=>c.enabled!==false)){
    throw Error('Układ płaski pawilonu wymaga bryły bez indywidualnych cięć, otworów i przesunięć siatki.');
  }
}

// Each source wing joins two parallel segments and is a single trapezoid.
// Bases are local to the individual surfaces so a panel has its true side
// length on a slope as well as on a vertical wall.
export function smoothPavilionModules(state,side=300) {
  if(side!==300)throw Error('Moduł pawilonu ma bok 300 mm.');
  assertUnmodified(state);
  const source=buildingGeometry('pawilon-z-dziedzincem',state);
  const {width,length,height}=source.state;
  const {courtyardWidth,courtyardLength,doorWidth,doorHeight,eaveHeight}=source.dimensions;
  const pitch=side*Math.sqrt(3)/2;
  const w=nearest(width,side/2), l=nearest(length,side/2);
  const eave=nearest(eaveHeight,pitch);
  const outer=perimeter(w,l,eave), inner=perimeter(courtyardWidth,courtyardLength,height);
  const mesh=createPanelMesh(side);
  const {addPatch}=mesh;

  function wall(a,b,top,group,hasPortal) {
    const span=Math.hypot(b[0]-a[0],b[1]-a[1]);
    const u=[(b[0]-a[0])/span,(b[1]-a[1])/span,0];
    const holes=hasPortal ? [rectangle((span-doorWidth)/2,0,(span+doorWidth)/2,doorHeight)] : [];
    addPatch({origin:[a[0],a[1],0],u,v:Z,polygon:rectangle(0,0,span,top),group,holes});
  }
  for(let i=0;i<4;i++) {
    const j=(i+1)%4;
    wall(outer[i],outer[j],eave,'elewacje',i===0);
    wall(inner[j],inner[i],height,'dziedziniec',i===0);
    const span=i%2 ? l : w, innerSpan=i%2 ? courtyardLength : courtyardWidth;
    const run=i%2 ? (w-courtyardWidth)/2 : (l-courtyardLength)/2;
    const rise=height-eave, slope=Math.hypot(run,rise);
    const u=[(outer[j][0]-outer[i][0])/span,(outer[j][1]-outer[i][1])/span,0];
    const v=[-u[1]*run/slope,u[0]*run/slope,rise/slope];
    const inset=(span-innerSpan)/2;
    addPatch({origin:outer[i],u,v,polygon:[[0,0],[span,0],[span-inset,slope],[inset,slope]],group:'dach'});
  }

  const change=(label,before,after,originalPoint,point)=>({label,before,after,originalPoint,point});
  const changes=[
    change('Szerokość obrysu zewnętrznego',width,w,[width/2,0,0],[w/2,0,0]),
    change('Długość obrysu zewnętrznego',length,l,[0,-length/2,0],[0,-l/2,0]),
    change('Okap zewnętrzny • wysokość',eaveHeight,eave,[0,-length/2,eaveHeight],[0,-l/2,eave]),
    change('Dach przy dziedzińcu • wysokość',height,height,[0,courtyardLength/2,height],[0,courtyardLength/2,height]),
    change('Dziedziniec • wolna szerokość',courtyardWidth,courtyardWidth,[courtyardWidth/2,0,0],[courtyardWidth/2,0,0]),
    change('Dziedziniec • wolna długość',courtyardLength,courtyardLength,[0,courtyardLength/2,0],[0,courtyardLength/2,0]),
    change('Oba portale • wspólna szerokość w świetle',doorWidth,doorWidth,[doorWidth/2,-length/2,0],[doorWidth/2,-l/2,0]),
    change('Oba portale • wysokość przejścia',doorHeight,doorHeight,[0,-length/2,doorHeight],[0,-l/2,doorHeight])
  ];
  const cm=n=>(Math.abs(n)/10).toLocaleString('pl-PL',{maximumFractionDigits:2});
  const eaveDifference=eave-eaveHeight;
  const adjustment=Math.abs(eaveDifference)<.01 ? 'Okap zachowuje wysokość projektu.' :
    'Okap '+(eaveDifference>0?'podnosi się':'obniża się')+' o '+cm(eaveDifference)+' cm do pełnego rzędu trójkątów.';
  const {vertices,faces,groups,extraTriangles,extraGroups,extraPieceIds,extraPieceCount}=mesh;
  return {vertices,faces,groups,extraTriangles,extraGroups,extraPieceIds,extraPieceCount,changes,
    fitSummary:adjustment+' Cztery połacie są płaskie. Docinki domykają krawędzie i oba przejścia.',
    clearances:{
      courtyard:{min:[-courtyardWidth/2,-courtyardLength/2,0],max:[courtyardWidth/2,courtyardLength/2,height]},
      passage:{min:[-doorWidth/2,-l/2,0],max:[doorWidth/2,0,doorHeight]}
    },
    steps:[
      {group:'elewacje',label:'Cztery ściany zewnętrzne',detail:'Zacznij od podstawy. Pasy modułów biegną poziomo. W południowej ścianie pozostaw otwór wejściowy.'},
      {group:'dziedziniec',label:'Ściany dziedzińca',detail:'Na obrysie dziedzińca ułóż pionowe ściany. Drugi portal leży na osi pierwszego.'},
      {group:'dach',label:'Cztery płaskie połacie',detail:'Układaj moduły od okapu do wyższej krawędzi dziedzińca. Przy narożach połącz połacie wzdłuż prostych linii.'}
    ],
    notes:['Szerokość i długość budynku dopasowano do najbliższych 15 cm, a wysokość okapu do pełnych rzędów trójkątów. Wymiary dziedzińca i obu otworów pochodzą z projektu.',
      'Pełny trójkąt ma trzy boki po 30 cm. Na prostych krawędziach ścian, połaci i otworów osobno pokazano pola docinane.']
  };
}
