// Native DabbleCAD uses 1:100 model units. Crop only roof faces at user cut planes,
// retaining the apertures already cut by the original ribbon generator.
function clipPolygon(vertices, plane){
  if(!vertices.length)return vertices;
  const n=plane.normal,o=plane.origin,sign=plane.keep===-1?-1:1;
  const dot=p=>sign*((p[0]-o[0])*n[0]+(p[1]-o[1])*n[1]+(p[2]-o[2])*n[2]);
  const out=[];
  let a=vertices.at(-1), da=dot(a);
  for(const b of vertices){
    const db=dot(b);
    if((da>=0)!==(db>=0)){
      const t=da/(da-db);
      out.push(a.map((value,i)=>value+(b[i]-value)*t));
    }
    if(db>=0)out.push(b);
    a=b;da=db;
  }
  return out;
}

function readSurface(geometry, wanted, matrix, cuts=[], sampleMiddle){
  const attr=geometry.getAttribute('position'), index=geometry.index;
  const tex=wanted?geometry.getAttribute('uv'):null;
  const faces=[],vertices=[],uv=[],map=new Map();
  const planes=cuts.filter(c=>c.enabled);
  function read(i){
    const j=index?index.getX(i):i;
    const pair=tex?[tex.getX(j),tex.getY(j)]:null;
    const [x,y,z]=pair&&sampleMiddle?sampleMiddle(pair[0],pair[1]*2-1):[attr.getX(j),attr.getY(j),attr.getZ(j)];
    const xyz=matrix?[0,1,2].map(k=>matrix[k]*x+matrix[4+k]*y+matrix[8+k]*z+matrix[12+k]):[x,y,z];
    return pair?[...xyz,...pair]:xyz;
  }
  function point(p){
    const mm=p.slice(0,3).map(n=>n*100);
    const key=mm.map(n=>Math.round(n*10000)).concat(p.slice(3).map(n=>Math.round(n*1e8))).join(',');
    let id=map.get(key);
    if(id===undefined){id=vertices.length;vertices.push(mm);if(tex)uv.push(p.slice(3));map.set(key,id);}
    return id;
  }
  function face(fi){
    let poly=[read(fi*3),read(fi*3+1),read(fi*3+2)];
    for(const cut of planes){poly=clipPolygon(poly,cut);if(poly.length<3)return;}
    const ids=poly.map(point);
    for(let i=1;i+1<ids.length;i++){
      const [a,b,c]=[ids[0],ids[i],ids[i+1]];
      if(a!==b&&b!==c&&c!==a)faces.push([a,b,c]);
    }
  }
  if(wanted){for(const fi of wanted)face(fi);}
  else {const count=(index?.count??attr.count)/3;for(let fi=0;fi<count;fi++)face(fi);}
  return tex?{vertices,faces,uv}:{vertices,faces};
}

export function generatorSurfaceMM(dialog){
  if(dialog.spherePreview){
    const shell=dialog.spherePreview.outerSurface();
    try{return readSurface(shell);}finally{shell.dispose();}
  }
  const {geometry,topFaces,matrix,cuts,sampleMiddle}=dialog.ribbonPreview.roofSource();
  return readSurface(geometry,topFaces,matrix,cuts,sampleMiddle);
}
