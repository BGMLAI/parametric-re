import {rotateXYZ} from './poza-bryly.mjs';

export function boundsCenter(vertices){
  const low=[Infinity,Infinity,Infinity],high=[-Infinity,-Infinity,-Infinity];
  for(const p of vertices)for(let k=0;k<3;k++){low[k]=Math.min(low[k],p[k]);high[k]=Math.max(high[k],p[k]);}
  return low.map((n,k)=>(n+high[k])/2);
}

export function worldPoint(p,m){
  if(!m)return p;
  return [0,1,2].map(k=>m[k]*p[0]+m[k+4]*p[1]+m[k+8]*p[2]+100*m[k+12]);
}

function equations(cuts,m,scale){
  return cuts.filter(c=>c.enabled).map(({normal:n,origin,keep})=>{
    const sign=keep===-1?-1:1;
    const normal=m?[0,4,8].map(i=>n[0]*m[i]+n[1]*m[i+1]+n[2]*m[i+2]):n;
    const offset=n.reduce((a,v,k)=>a+v*(origin[k]-(m?m[k+12]:0)),0)*scale;
    return p=>sign*(normal[0]*p[0]+normal[1]*p[1]+normal[2]*p[2]-offset);
  });
}

function polygon(points,planes){
  for(const distance of planes){
    if(points.length<3)return [];
    const inside=[];let a=points.at(-1),da=distance(a);
    for(const b of points){
      const db=distance(b);
      if((da>=0)!==(db>=0)){
        const t=da/(da-db);
        if(t>0 && t<1)inside.push(a.map((val,k)=>val+(b[k]-val)*t));
      }
      if(db>=0)inside.push(b);
      a=b;da=db;
    }
    points=inside;
  }
  return points;
}

// Extra coordinates carry UVs and barycentric weights through the same intersections.
export function cropSurface(surface,cuts){
  const eqs=equations(cuts,null,100);
  if(!eqs.length)return surface;
  const vertices=[],uv=[],faces=[],sourceFaces=[],weights=[],ids=new Map();
  const textured=surface.uv?.length===surface.vertices.length;
  for(const [fi,face] of surface.faces.entries()){
    const p=polygon(face.map((id,k)=>[...surface.vertices[id],...(textured?surface.uv[id]:[]),+(k===0),+(k===1),+(k===2)]),eqs);
    const indices=p.map(point=>{
      const key=point.slice(0,textured?5:3).map(x=>Math.round(x*1e6)).join('/');
      if(ids.has(key))return ids.get(key);
      const id=vertices.length;ids.set(key,id);vertices.push(point.slice(0,3));if(textured)uv.push(point.slice(3,5));return id;
    });
    for(let j=1;j+1<p.length;j++){
      const tri=[indices[0],indices[j],indices[j+1]];
      if(new Set(tri).size<3)continue;
      faces.push(tri);sourceFaces.push(fi);weights.push([p[0],p[j],p[j+1]].map(row=>row.slice(-3)));
    }
  }
  return {...surface,vertices,faces,uv:textured?uv:undefined,sourceFaces,weights};
}

export function cropPositions(positions,colors,cuts,params={}){
  const {matrix=null,scale=1,center,rotation}=params;
  const planes=equations(cuts,matrix,scale),turn=rotation?.some(n=>n!==0);
  if(!turn&&!planes.length)return {positions,colors};
  const xyz=[],rgb=colors?[]:null;
  for(let i=0;i<positions.length;i+=9){
    const input=[];
    for(let j=0;j<3;j++){
      const k=i+3*j,p=[positions[k],positions[k+1],positions[k+2]];
      const q=turn?rotateXYZ(p,center,rotation):p;
      input.push(rgb?[...q,colors[k],colors[k+1],colors[k+2]]:q);
    }
    const row=polygon(input,planes);
    for(let j=1;j+1<row.length;j++)for(const q of [row[0],row[j],row[j+1]]){
      xyz.push(q[0],q[1],q[2]);if(rgb)rgb.push(q[3],q[4],q[5]);
    }
  }
  return {positions:xyz,colors:rgb};
}
