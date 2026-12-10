import {layoutTubeWall} from './sciana-tuby.mjs';
const nativeShapes = [["wstega","Wstęga"],["kula","Kula"],["szescian","Sześcian"]];

export function shapePicker(options, current, select){
  const wrap=document.createElement('label'), picker=document.createElement('select');
  wrap.style.cssText='display:flex;align-items:center;flex-wrap:wrap;gap:6px;font:600 14px system-ui';
  picker.setAttribute('aria-label','Kształt początkowy');
  picker.dataset.parametricShape='';picker.dataset.buildingPicker='';
  picker.style.cssText='max-width:100%;padding:7px 10px;background:#fff;color:#1c3739;border:1px solid #8caaa7;border-radius:5px';
  for(const [id,title] of [...nativeShapes,...Object.entries(options).map(([id,p])=>[id,p.title])]){
    const archived=['muszla','lodzik','przegrzebek','wiezyczka'].includes(id);
    if(archived && current!==id)continue;
    const row=document.createElement('option');row.value=id;row.textContent=id==='muszla'?'Arkusz spiralny · projekt archiwalny':title;
    row.disabled=archived;picker.append(row);
  }
  picker.value=current;
  picker.onchange=()=>select(picker.value);
  wrap.append('Kształt początkowy',picker);
  return wrap;
}

// Orthographic preview of the actual source triangles, using the dimensions in the dialog.
export function createBuildingPreview(id){
  const canvas=document.createElement('canvas');
  canvas.width=640;canvas.height=370;canvas.dataset.buildingPreview=id;
  canvas.style.cssText='width:100%;height:auto;display:block;background:#edf3f0;border:1px solid #c1cec9;border-radius:5px;touch-action:none';
  canvas.setAttribute('role','img');
  const ctx=canvas.getContext('2d');
  let geometry, angle=-.65, dragging,projection,screenPoints,wallTubes=[],inspectWalls=false;
  let fixedFrame=null,highlightFace=null;
  function projected([x,y,z]){
    const {ca,sa}=projection,depth=-x*sa+y*ca;
    return [x*ca+y*sa,depth*.38-z*.925,depth*.925+z*.38];
  }
  function project(p){
    if(!projection)return null;
    const [x,y]=projected(p),{dx,dy,scale}=projection,r=canvas.getBoundingClientRect();
    return {x:r.left+(dx+x*scale)*r.width/canvas.width,y:r.top+(dy+y*scale)*r.height/canvas.height};
  }
  function hit(clientX,clientY){
    if(!geometry||!projection)return null;
    const r=canvas.getBoundingClientRect(),{dx,dy,scale}=projection;
    const x=((clientX-r.left)*canvas.width/r.width-dx)/scale,y=((clientY-r.top)*canvas.height/r.height-dy)/scale;
    let best=null;
    geometry.faces.forEach((f,faceIndex)=>{
      const [a,b,c]=f.map(i=>screenPoints[i]);
      const det=(b[1]-c[1])*(a[0]-c[0])+(c[0]-b[0])*(a[1]-c[1]);
      if(Math.abs(det)<1e-8)return;
      const u=((b[1]-c[1])*(x-c[0])+(c[0]-b[0])*(y-c[1]))/det,v=((c[1]-a[1])*(x-c[0])+(a[0]-c[0])*(y-c[1]))/det,w=1-u-v;
      if(Math.min(u,v,w)<-1e-7)return;
      const depth=u*a[2]+v*b[2]+w*c[2];
      if(!best||depth>best.depth)best={faceIndex,barycentric:[u,v,w],depth};
    });
    return best;
  }
  function draw(){
    if(!geometry||!ctx)return;
    const {vertices,faces,title}=geometry, ca=Math.cos(angle),sa=Math.sin(angle);
    ctx.clearRect(0,0,640,370);
    if(!faces.length){projection=null;screenPoints=null;return;}
    projection={ca,sa};
    const pts=vertices.map(projected);screenPoints=pts;
    const xs=pts.map(p=>p[0]), ys=pts.map(p=>p[1]);
    const left=Math.min(...xs),right=Math.max(...xs),top=Math.min(...ys),bottom=Math.max(...ys);
    const scale=fixedFrame?.scale??Math.min(596/Math.max(1,right-left),326/Math.max(1,bottom-top));
    const dx=fixedFrame?.dx??(640-(right+left)*scale)/2,dy=fixedFrame?.dy??(370-(bottom+top)*scale)/2;
    Object.assign(projection,{dx,dy,scale});
    const ordered=faces.map((face,faceIndex)=>{const pts3=face.map(i=>pts[i]);return {faceIndex,pts3,z:(pts3[0][2]+pts3[1][2]+pts3[2][2])/3};});
    for(const tube of wallTubes){
      const a=projected([tube.x,tube.y,tube.z]),b=projected([tube.x,tube.y,tube.z+tube.height]);
      ordered.push({a,b,tube,z:inspectWalls?1e15+(a[2]+b[2])/2:(a[2]+b[2])/2});
    }
    ordered.sort((a,b)=>a.z-b.z);
    ctx.lineWidth=.65;ctx.lineJoin='round';ctx.strokeStyle='#446660';
    for(const item of ordered){
      if(item.tube){
        const width=Math.max(.7,item.tube.diameter*scale);
        ctx.lineWidth=width;ctx.strokeStyle='#af6c37';ctx.beginPath();
        ctx.moveTo(dx+item.a[0]*scale,dy+item.a[1]*scale);ctx.lineTo(dx+item.b[0]*scale,dy+item.b[1]*scale);ctx.stroke();
        ctx.beginPath();ctx.ellipse(dx+item.b[0]*scale,dy+item.b[1]*scale,width/2,width*.19,0,0,2*Math.PI);
        ctx.fillStyle='#e1af77';ctx.fill();
        ctx.lineWidth=.65;ctx.strokeStyle='#446660';continue;
      }
      const [a,b,c]=item.pts3;
      const ux=b[0]-a[0],uy=b[1]-a[1],uz=b[2]-a[2],vx=c[0]-a[0],vy=c[1]-a[1],vz=c[2]-a[2];
      const nx=uy*vz-uz*vy,ny=uz*vx-ux*vz,nz=ux*vy-uy*vx;
      const light=Math.abs((-.25*nx-.72*ny+.64*nz)/(Math.hypot(nx,ny,nz)||1));
      ctx.fillStyle=highlightFace?.(item.faceIndex)?'hsl(162 42% '+(46+24*light)+'%)':'hsl(157 16% '+(49+30*light)+'%)';
      ctx.beginPath();ctx.moveTo(dx+a[0]*scale,dy+a[1]*scale);ctx.lineTo(dx+b[0]*scale,dy+b[1]*scale);ctx.lineTo(dx+c[0]*scale,dy+c[1]*scale);ctx.closePath();ctx.fill();ctx.stroke();
    }
    canvas.setAttribute('aria-label',title+' · widok przestrzenny');
    canvas.dispatchEvent(new Event('parametric:preview-drawn'));
  }
  canvas.onpointerdown=e=>{if(e.button!==0)return;dragging={x:e.clientX,angle};canvas.setPointerCapture(e.pointerId);};
  canvas.onpointermove=e=>{if(dragging){angle=dragging.angle+(e.clientX-dragging.x)*.012;draw();}};
  canvas.onlostpointercapture=()=>{dragging=null;};
  return {canvas,hit,project,update(next){geometry=next;draw();},
    lockFrame(active){fixedFrame=active&&projection?{...projection}:null;},
    highlightFaces(test){highlightFace=test;draw();},
    setWalls(walls,inspect){wallTubes=walls.flatMap(w=>layoutTubeWall(w).tubes);inspectWalls=inspect;draw();}};
}
