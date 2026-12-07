import {scaleMesh} from '../luski.mjs';

// All input and output coordinates are millimetres, Z up.
const add=(a,b)=>a.map((x,i)=>x+b[i]);
const sub=(a,b)=>a.map((x,i)=>x-b[i]);
const mul=(a,s)=>a.map(x=>x*s);
const dot=(a,b)=>a.reduce((s,x,i)=>s+x*b[i],0);
const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const unit=a=>mul(a,1/Math.hypot(...a));
const key=(a,b)=>a<b?a+'|'+b:b+'|'+a;
const cardboard=[.74,.54,.32],cutEdge=[.56,.35,.2],tubeColor=[.31,.45,.45],boreColor=[.22,.32,.32];
const radius=40,bore=25,sides=10,panelClearance=45;

// Move the visible panels outside the frame with a common vertex at each crease.
// The least-squares offset handles junctions of more than three planes.
function offsetSkin(vertices,faces){
  const normalLists=vertices.map(()=>[]);
  for(const [a,b,c] of faces){
    const n=unit(cross(sub(vertices[b],vertices[a]),sub(vertices[c],vertices[a])));
    for(const id of [a,b,c]){
      const list=normalLists[id];if(!list.some(x=>dot(x,n)>.99999))list.push(n);
    }
  }
  return vertices.map((p,i)=>{
    const list=normalLists[i];if(!list.length)return p.slice();
    const M=[[.001,0,0,0],[0,.001,0,0],[0,0,.001,0]];
    for(const n of list)for(let j=0;j<3;j++){M[j][3]+=panelClearance*n[j];for(let k=0;k<3;k++)M[j][k]+=n[j]*n[k];}
    for(let j=0;j<3;j++){
      let best=j;for(let m=j+1;m<3;m++)if(Math.abs(M[m][j])>Math.abs(M[best][j]))best=m;
      [M[j],M[best]]=[M[best],M[j]];const div=M[j][j];for(let k=j;k<4;k++)M[j][k]/=div;
      for(let m=0;m<3;m++)if(m!==j){const f=M[m][j];for(let k=j;k<4;k++)M[m][k]-=f*M[j][k];}
    }
    const delta=M.map(row=>row[3]);return add(p,mul(delta,Math.min(1,150/Math.hypot(...delta))));
  });
}
function makeParts(geometry){
  const {vertices,faces}=geometry;
  const outer=scaleMesh({...geometry,vertices:offsetSkin(vertices,faces)});
  const {positions,colors,panels}=outer,parts=[];
  const tri=(a,b,c,col)=>{positions.push(...a,...b,...c);colors.push(...col,...col,...col);};
  const quad=(a,b,c,d,col)=>{tri(a,b,c,col);tri(a,c,d,col);};
  const start=()=>positions.length/9;
  const end=(role,first,detail)=>parts.push({role,first,count:start()-first,...detail});
  for(const p of panels)parts.push({role:'panel',first:p.first,count:p.count,group:p.group,row:p.row,column:p.column});
  const layers={panel:{first:0,count:start()}},edges=new Map(),omitted=[];
  const blockStart=start();
  faces.forEach((face,index)=>{
    for(let i=0;i<3;i++){const a=face[i],b=face[(i+1)%3];edges.set(key(a,b),[Math.min(a,b),Math.max(a,b)]);}
    const pts=face.map(i=>vertices[i]),[a,b,c]=pts;
    const lengths=[Math.hypot(...sub(b,c)),Math.hypot(...sub(c,a)),Math.hypot(...sub(a,b))];
    const per=lengths.reduce((s,x)=>s+x,0),area2=cross(sub(b,a),sub(c,a)),rr=Math.hypot(...area2)/per;
    // The validated 600-mm field retreats 40.1 at tube midheight and 36.721 at the face.
    if(rr<=40.1){omitted.push(index);return;}
    const n=unit(area2),ic=pts[0].map((_,j)=>pts.reduce((s,p,i)=>s+p[j]*lengths[i]/per,0));
    const inset=(dist,z)=>pts.map(p=>add(add(ic,mul(sub(p,ic),1-dist/rr)),mul(n,z)));
    const lo=inset(36.7211422,-20),mid=inset(40.1,0),hi=inset(36.7211422,20);
    const first=start();tri(...hi,cardboard);tri(lo[2],lo[1],lo[0],cardboard);
    for(let i=0;i<3;i++){const j=(i+1)%3;quad(lo[i],lo[j],mid[j],mid[i],cutEdge);quad(mid[i],mid[j],hi[j],hi[i],cutEdge);}
    end('bloczek',first,{face:index});
  });
  layers.bloczek={first:blockStart,count:start()-blockStart};
  const tubeStart=start();
  for(const edge of edges.values()){
    const [a,b]=edge.map(i=>vertices[i]),axis=unit(sub(b,a)),len=Math.hypot(...sub(b,a));
    const u=unit(cross(axis,Math.abs(axis[2])<.8?[0,0,1]:[0,1,0])),v=cross(axis,u);
    const arrays=[[],[],[],[]];
    // Visual square-ended stock. No contact, collar or force transfer is inferred.
    const endGap=Math.min(35,len*.12);
    for(let j=0;j<sides;j++){
      const angle=2*Math.PI*j/sides,radial=add(mul(u,Math.cos(angle)),mul(v,Math.sin(angle)));
      for(let k=0;k<4;k++){const back=k%2===1;const pos=back?add(b,mul(axis,-endGap)):add(a,mul(axis,endGap));arrays[k].push(add(pos,mul(radial,k<2?radius:bore)));}
    }
    const [A,B,C,D]=arrays,first=start();
    for(let i=0;i<sides;i++){
      const j=(i+1)%sides;
      quad(A[i],A[j],B[j],B[i],tubeColor);quad(C[j],C[i],D[i],D[j],boreColor);
      quad(A[j],A[i],C[i],C[j],tubeColor);quad(B[i],B[j],D[j],D[i],tubeColor);
    }
    end('tuba',first,{edge});
  }
  layers.tuba={first:tubeStart,count:start()-tubeStart};
  const counts={bloczek:faces.length-omitted.length,tuba:edges.size,panel:panels.length};
  return {positions,colors,panels,parts,layers,counts,omitted};
}
export {makeParts as buildingSurface};

