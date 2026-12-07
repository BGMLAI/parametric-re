// The three starting curves follow actual upper and lower skin edges in the native UV mesh.
// Each segment keeps its longitudinal coordinate so a grip deforms the exact touched spot.
function makeGuides(mesh,state,matrix,lattice,surfaceGeometry,scene,curves) {
  const cuts=(state.planeCuts||[]).filter(c=>c.enabled), m=matrix.elements;
  const groups=new Map([-1,0,1].map(v=>[v,{positions:[],sources:[],seen:new Set()}]));
  const pos=mesh.positions, uv=mesh.uv;
  function clip(a,b){
    let first=0,last=1;
    for(const cut of cuts){
      const distance=p=>cut.normal.reduce((sum,n,k)=>sum+n*(m[k]*p[0]+m[4+k]*p[1]+m[8+k]*p[2]+m[12+k]-cut.origin[k]),0)*(cut.keep===-1?-1:1);
      const da=distance(a),db=distance(b);
      if(da<0&&db<0)return null;
      if((da<0)!==(db<0)){const t=da/(da-db);if(da<0)first=Math.max(first,t);else last=Math.min(last,t);}
    }
    if(last<=first)return null;
    return [first,last].map(t=>a.map((value,k)=>value+(b[k]-value)*t));
  }
  for(let f=0;f<pos.length/9;f++){
    const k=f*6,p=f*9;
    const area=(uv[k+2]-uv[k])*(uv[k+5]-uv[k+1])-(uv[k+4]-uv[k])*(uv[k+3]-uv[k+1]);
    if(Math.abs(area)<1e-12||(!state.formaZwijana&&area<0))continue;
    for(let i=0;i<3;i++){
      const j=(i+1)%3,v=uv[k+i*2+1];
      if((v!==0&&v!==.5&&v!==1)||v!==uv[k+j*2+1])continue;
      const group=groups.get(2*v-1),u1=uv[k+i*2],u2=uv[k+j*2];
      const key=(area>0?'+':'-')+Math.min(u1,u2)+','+Math.max(u1,u2);
      if(group.seen.has(key))continue; group.seen.add(key);
      const t1=[0,1,2].map(n=>pos[p+3+n]-pos[p+n]),t2=[0,1,2].map(n=>pos[p+6+n]-pos[p+n]);
      const normal=[t1[1]*t2[2]-t1[2]*t2[1],t1[2]*t2[0]-t1[0]*t2[2],t1[0]*t2[1]-t1[1]*t2[0]];
      const norm=Math.hypot(...normal)||1;
      const point=(i,u)=>[0,1,2].map(n=>pos[p+i*3+n]+.035*normal[n]/norm).concat(u);
      const part=clip(point(i,u1),point(j,u2));if(!part)continue;
      for(const [x,y,z,u] of part){group.positions.push(x,y,z);group.sources.push(u);}
    }
  }
  for(const [v,g] of groups){
    if(!g.positions.length)continue;
    const line=lattice.clone(false);
    line.geometry=new surfaceGeometry.constructor();
    line.geometry.setAttribute('position',new surfaceGeometry.attributes.position.constructor(new Float32Array(g.positions),3));
    line.visible=true;line.userData={role:'surfaceGuide',guideV:v,sources:g.sources};
    scene.add(line);curves.push(line);
  }
}

function pick(ray,handles,curves,shell,camera,canvas,event){
  const rect=canvas.getBoundingClientRect(),margin=event.pointerType==='touch'?13:7;
  const saved=ray.ray.clone();
  const visible=point=>{
    const projected=point.clone().project(camera);
    ray.setFromCamera(projected,camera);
    const front=ray.intersectObject(shell)[0];
    const depth=point.clone().sub(ray.ray.origin).dot(ray.ray.direction);
    ray.ray.copy(saved);
    return !front || depth<=front.distance+.12;
  };
  const handleHit=ray.intersectObjects(handles.filter(h=>h.visible)).find(h=>visible(h.point));
  if(handleHit)return {handleHit,curveHit:null};
  const nearest=shell.geometry.boundingSphere;
  if(!nearest)shell.geometry.computeBoundingSphere();
  const bound=shell.geometry.boundingSphere;
  const length=camera.position.distanceTo(bound.center)+bound.radius;
  ray.params.Line.threshold=margin*2*Math.tan(camera.fov*Math.PI/360)*length/rect.height;
  const candidates=[];
  for(const h of ray.intersectObjects(curves)){
    const p=h.point.clone().project(camera);
    const dist=Math.hypot(rect.left+(1+p.x)*rect.width/2-event.clientX,rect.top+(1-p.y)*rect.height/2-event.clientY);
    if(dist<=margin)candidates.push({h,dist});
  }
  candidates.sort((a,b)=>a.dist-b.dist||a.h.distance-b.h.distance);
  for(const {h} of candidates){
    if(!visible(h.point))continue;
    const list=h.object.userData.sources;
    if(list){
      const attr=h.object.geometry.attributes.position,i=h.index;
      const a=h.point.clone().fromBufferAttribute(attr,i),b=h.point.clone().fromBufferAttribute(attr,i+1);
      const ab=b.sub(a),t=Math.max(0,Math.min(1,h.point.clone().sub(a).dot(ab)/(ab.lengthSq()||1)));
      h.grip={u:list[i]+(list[i+1]-list[i])*t,v:h.object.userData.guideV};
    }
    return {handleHit:null,curveHit:h};
  }
  return {handleHit:null,curveHit:null};
}

function deform(state,gesture,delta,event){
  if(!gesture.point){
    if(Math.hypot(event.clientX-gesture.x,event.clientY-gesture.y)<3)return false;
    let point=state.points.find(p=>p.guide&&Math.abs(p.u-gesture.u)<.012&&Math.abs(p.v-gesture.v)<.01);
    if(!point){point={id:'rg-'+crypto.randomUUID(),guide:true,u:gesture.u,v:gesture.v,offset:[0,0,0],radius:18};state.points.push(point);}
    gesture.point=point;gesture.original=point.offset.slice();
  }
  gesture.point.offset=gesture.original.map((x,i)=>x+delta.getComponent(i));return true;
}
const lowerFaces=new WeakMap();
function segments(state,line,mesh,build){
  const upper=build(state,line,mesh);
  if(!state.formaZwijana)return upper;
  let faces=lowerFaces.get(mesh);
  if(!faces){
    faces=[];const uv=mesh.uv;
    for(let k=0;k<uv.length;k+=6){
      const area=(uv[k+2]-uv[k])*(uv[k+5]-uv[k+1])-(uv[k+4]-uv[k])*(uv[k+3]-uv[k+1]);
      if(area<0)faces.push(k/6);
    }
    lowerFaces.set(mesh,faces);
  }
  const lower=build(state,line,{...mesh,topFaces:faces});
  const both=new Float32Array(upper.length+lower.length);
  both.set(upper);both.set(lower,upper.length);return both;
}
function offset(positions,face,k){
  const p=face*9;
  const x=positions[p+3]-positions[p],y=positions[p+4]-positions[p+1],z=positions[p+5]-positions[p+2];
  const a=positions[p+6]-positions[p],b=positions[p+7]-positions[p+1],c=positions[p+8]-positions[p+2];
  const n=[y*c-z*b,z*a-x*c,x*b-y*a];return .05*n[k]/(Math.hypot(...n)||1);
}
globalThis.offgrittLineGrip={makeGuides,pick,deform,segments,offset};
