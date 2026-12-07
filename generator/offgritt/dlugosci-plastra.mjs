// Least-displacement corrections enforce the selected bar length while the
// whole connected sheet can leave the guide surface and hinge at shared edges.
export function settleSheet(mesh,side) {
  const x=Float64Array.from(mesh.vertices.flat()), edges=[],seen=new Set();
  for(const face of mesh.faces)for(let i=0;i<3;i++){
    const a=face[i],b=face[(i+1)%3],id=Math.min(a,b)+','+Math.max(a,b);
    if(!seen.has(id)){seen.add(id);edges.push(3*a,3*b);}
  }
  const count=edges.length/2,n=x.length,ids=Uint32Array.from(edges),dir=new Float64Array(3*count);
  const rhs=new Float64Array(n),step=new Float64Array(n),r=new Float64Array(n),p=new Float64Array(n),hp=new Float64Array(n),trial=new Float64Array(n);
  function dot(a,b){let out=0;for(let i=0;i<n;i++)out+=a[i]*b[i];return out;}
  function error(coords,linearize){
    let sum=0,max=0;
    if(linearize)rhs.fill(0);
    for(let e=0;e<count;e++){
      const i=ids[2*e],j=ids[2*e+1],k=e*3;
      const dx=coords[i]-coords[j],dy=coords[i+1]-coords[j+1],dz=coords[i+2]-coords[j+2];
      const d=Math.hypot(dx,dy,dz),v=d-side;
      sum+=v*v;max=Math.max(max,Math.abs(v));
      if(linearize&&d>0){
        dir[k]=dx/d;dir[k+1]=dy/d;dir[k+2]=dz/d;
        for(let a=0;a<3;a++){const f=dir[k+a]*v;rhs[i+a]-=f;rhs[j+a]+=f;}
      }
    }
    return {sum,max};
  }
  function multiply(vec,result,penalty){
    for(let i=0;i<n;i++)result[i]=penalty*vec[i];
    for(let e=0;e<count;e++){
      const i=ids[2*e],j=ids[2*e+1],k=3*e;
      const s=dir[k]*(vec[i]-vec[j])+dir[k+1]*(vec[i+1]-vec[j+1])+dir[k+2]*(vec[i+2]-vec[j+2]);
      for(let a=0;a<3;a++){const f=dir[k+a]*s;result[i+a]+=f;result[j+a]-=f;}
    }
  }
  const tolerance=Math.max(1e-7,side*1e-8);
  let penalty=.0006;
  for(let pass=0;pass<72;pass++){
    const old=error(x,true);
    if(old.max<=tolerance)break;
    step.fill(0);r.set(rhs);p.set(r);
    let rr=dot(r,r),initial=rr;
    if(!Number.isFinite(rr)||rr<1e-26)break;
    for(let iter=0;iter<(count>13000?180:450);iter++){
      multiply(p,hp,penalty);
      const denom=dot(p,hp);
      if(denom<=0)break;
      const alpha=rr/denom;
      for(let i=0;i<n;i++){step[i]+=alpha*p[i];r[i]-=alpha*hp[i];}
      const next=dot(r,r);
      if(next<Math.max(initial*1e-11,1e-26))break;
      const beta=next/rr;rr=next;
      for(let i=0;i<n;i++)p[i]=r[i]+beta*p[i];
    }
    let accepted=false;
    for(let scale=1;scale>=1/32;scale/=2){
      for(let i=0;i<n;i++)trial[i]=x[i]+scale*step[i];
      if(error(trial,false).sum<old.sum){
        x.set(trial);penalty=Math.max(1e-9,penalty*.48);accepted=true;break;
      }
    }
    if(!accepted){penalty*=6;if(penalty>1)break;}
  }
  const residual=error(x,false).max;
  if(residual>tolerance)return null;
  return {vertices:mesh.vertices.map((_,i)=>[x[3*i],x[3*i+1],x[3*i+2]]),faces:mesh.faces,unresolvedCrossings:0};
}

