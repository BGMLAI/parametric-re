// Selections are expressed in the generator's grid coordinates. A change to the
// number of bays or roof subdivisions still addresses the corresponding feature.
const cache=new WeakMap();
function topology(mesh){
  if(cache.has(mesh))return cache.get(mesh);
  const groups=new Map();
  mesh.faceMeta.forEach((meta,index)=>{
    const {group,row,column,half}=meta;
    if(!groups.has(group))groups.set(group,{rows:0,cols:0,faces:[],cells:new Map()});
    const g=groups.get(group);
    g.rows=Math.max(g.rows,row+1);g.cols=Math.max(g.cols,column+1);
    g.faces.push(index);g.cells.set([row,column,half].join('/'),index);
  });
  cache.set(mesh,groups);return groups;
}

const segmentKey=(a,b)=>a<b?a+'/'+b:b+'/'+a;
function edgesForCell(meta){
  const [a,b,c,d]=meta.corners,{row,column}=meta;
  return [
    [a,b,'row',row],[b,c,'col',column+1],[c,d,'row',row+1],
    [d,a,'col',column],[a,c,'diag',row-column]
  ];
}
function gridLine(mesh,group,index,a,b){
  const seed=edgesForCell(mesh.faceMeta[index]).find(edge=>segmentKey(...edge)===segmentKey(a,b));
  if(!seed)return [[a,b]];
  const neighbors=new Map(),edges=new Map();
  for(const fi of group.faces){
    for(const [i,j,axis,band] of edgesForCell(mesh.faceMeta[fi])){
      const k=segmentKey(i,j);
      if(i===j||axis!==seed[2]||band!==seed[3]||edges.has(k))continue;
      edges.set(k,[i,j]);
      if(!neighbors.has(i))neighbors.set(i,[]);
      if(!neighbors.has(j))neighbors.set(j,[]);
      neighbors.get(i).push(k);neighbors.get(j).push(k);
    }
  }
  // An opening may interrupt a row; only its connected run is under the cursor.
  const seen=new Set(),pending=[a],result=[];
  while(pending.length){
    for(const k of neighbors.get(pending.pop())??[]){
      if(seen.has(k))continue;
      seen.add(k);const edge=edges.get(k);result.push(edge);pending.push(...edge);
    }
  }
  return result;
}

function resolve(mesh,target){
  const g=topology(mesh).get(target.group);
  if(!g)return null;
  if(target.kind==='surface')return {ids:new Set(g.faces.flatMap(i=>mesh.faces[i])),faces:g.faces};
  const row=Math.min(g.rows-1,Math.floor(target.u*g.rows));
  const col=Math.min(g.cols-1,Math.floor(target.v*g.cols));
  const fi=g.cells.get([row,col,target.half].join('/'));
  if(fi===undefined)return null; // A doorway can remove a cell when dimensions change.
  if(target.kind==='face')return {ids:new Set(mesh.faces[fi]),faces:[fi]};
  const ids=target.slots.map(slot=>mesh.faces[fi][slot]);
  if(target.kind==='vertex')return {ids:new Set(ids)};
  const edges=gridLine(mesh,g,fi,...ids);
  return {ids:new Set(edges.flat()),edges};
}

function screenSegment(p,a,b){
  const x=b.x-a.x,y=b.y-a.y,len=x*x+y*y;
  const t=len?Math.max(0,Math.min(1,((p.x-a.x)*x+(p.y-a.y)*y)/len)):0;
  return Math.hypot(p.x-a.x-t*x,p.y-a.y-t*y);
}
export function pickMeshPart(mesh,edited,faceIndex,project,x,y,mode='auto',touch=false){
  const meta=mesh.faceMeta[faceIndex],face=mesh.faces[faceIndex];
  if(!meta||!face)return null;
  const points=face.map(i=>project(edited.vertices[i]));
  if(points.some(p=>!p))return null;
  const cursor={x,y},distances=points.map(p=>Math.hypot(x-p.x,y-p.y));
  const lengths=points.map((a,i)=>Math.hypot(a.x-points[(i+1)%3].x,a.y-points[(i+1)%3].y));
  const shortest=Math.min(...lengths);
  const vd=Math.min(...distances),vertex=distances.indexOf(vd);
  const edgeDistances=points.map((p,i)=>screenSegment(cursor,p,points[(i+1)%3]));
  const ed=Math.min(...edgeDistances),edge=edgeDistances.indexOf(ed);
  const g=topology(mesh).get(meta.group);
  const ref={group:meta.group,u:(meta.row+.5)/g.rows,v:(meta.column+.5)/g.cols,half:meta.half};
  if(mode==='vertex'||(mode==='auto'&&vd<=Math.min(touch?8:4,shortest*.18))){
    return {...ref,kind:'vertex',slots:[vertex]};
  }
  const area=Math.abs((points[1].x-points[0].x)*(points[2].y-points[0].y)-(points[1].y-points[0].y)*(points[2].x-points[0].x));
  const innerRadius=area/(lengths.reduce((sum,n)=>sum+n,0)||1);
  if(mode==='edge'||(mode==='auto'&&ed<=Math.min(touch?16:9,innerRadius*.78))){
    return {...ref,kind:'edge',slots:[edge,(edge+1)%3]};
  }
  if(mode==='face'||(mode==='auto'&&g.faces.length===mesh.faces.length))return {...ref,kind:'face'};
  return {kind:'surface',group:meta.group};
}

export function translatedVertices(mesh,moves){
  if(!moves?.length)return mesh.vertices;
  const points=mesh.vertices.slice();
  for(const {target,offset} of moves){
    const part=resolve(mesh,target);
    if(!part)continue;
    for(const i of part.ids)points[i]=points[i].map((n,k)=>n+offset[k]);
  }
  return points;
}
export {resolve as meshPart};
