export function rotateXYZ(point,center,angles){
  const [a,b,c]=angles.map(d=>d*Math.PI/180),[x,y,z]=point.map((n,k)=>n-center[k]);
  const cx=Math.cos(a),sx=Math.sin(a),cy=Math.cos(b),sy=Math.sin(b),cz=Math.cos(c),sz=Math.sin(c);
  const xz=cz*x-sz*y,yz=sz*x+cz*y,xy=cy*xz+sy*z,zy=-sy*xz+cy*z;
  return [xy+center[0],cx*yz-sx*zy+center[1],sx*yz+cx*zy+center[2]];
}
export function angleFields(container,getRotation,setRotation){
  const fields=[];
  const group=document.createElement('fieldset');
  group.dataset.rotationFields='';group.style.cssText='display:flex;gap:8px;flex-wrap:wrap;align-items:center;border:0;padding:4px 0;margin:0';
  const legend=document.createElement('legend');legend.textContent='Obrót bryły';group.append(legend);
  for(const [i,axis] of ['X','Y','Z'].entries()){
    const label=document.createElement('label'),input=document.createElement('input');
    input.type='number';input.step='any';input.dataset.rotationAxis=axis;input.style.width='5em';
    input.setAttribute('aria-label','Obrót '+axis+' w stopniach');label.append(axis+' ° ',input);group.append(label);fields.push(input);
    input.oninput=()=>{if(input.value.trim()&&Number.isFinite(input.valueAsNumber)){const a=getRotation().slice();a[i]=input.valueAsNumber;setRotation(a);}};
  }
  const reset=document.createElement('button');reset.type='button';reset.textContent='Wyzeruj obrót';reset.onclick=()=>setRotation([0,0,0]);group.append(reset);
  container.append(group);
  const sync=()=>{const a=getRotation();fields.forEach((input,i)=>{if(document.activeElement!==input)input.value=String(Math.round(a[i]*1000)/1000);});};
  sync();return sync;
}
function dimensions(positions){
  const lo=[Infinity,Infinity,Infinity],hi=[-Infinity,-Infinity,-Infinity];
  for(let n=0;n<positions.length;n++) {const i=n%3;lo[i]=Math.min(lo[i],positions[n]);hi[i]=Math.max(hi[i],positions[n]);}
  return lo.map((v,i)=>Number.isFinite(v)?(v+hi[i])/2:0);
}
function apply(state,mesh,model,inverse,spherePose,frame){
  const center=state.rotationCenter??dimensions(mesh.positions);
  frame.center=center;
  frame.matrix=inverse.clone().multiply(spherePose({rotation:state.rotation,center},model));
  frame.inverse=frame.matrix.clone().invert();
  if(!state.rotation?.some(n=>n!==0))return;
  const m=frame.matrix.elements,xyz=mesh.positions;
  for(let i=0;i<xyz.length;i+=3){
    const x=xyz[i],y=xyz[i+1],z=xyz[i+2];
    for(let k=0;k<3;k++)xyz[i+k]=m[k]*x+m[k+4]*y+m[k+8]*z+m[k+12];
  }
}
function delta(vector,frame){
  if(!frame.inverse)return vector;
  const [x,y,z]=vector.toArray(),m=frame.inverse.elements;
  return vector.set(m[0]*x+m[4]*y+m[8]*z,m[1]*x+m[5]*y+m[9]*z,m[2]*x+m[6]*y+m[10]*z);
}
function mount(dialog,getState,update,frame,scene,camera,canvas,orbit,transform,proxy){
  dialog.ribbonRotationControl=transform;
  dialog.parametricRotation=()=>[...(getState().rotation||[0,0,0])];
  dialog.setParametricRotation=angles=>{
    if(!Array.isArray(angles)||angles.length!==3||!angles.every(Number.isFinite))throw TypeError('Podaj trzy kąty w stopniach.');
    const state=getState();
    if(!state.rotationCenter&&frame.center)state.rotationCenter=frame.center.slice();
    state.rotation=angles.slice();update();return dialog.parametricRotation();
  };
  const bar=document.createElement('div');bar.dataset.ribbonRotation='';bar.style.cssText='display:flex;align-items:center;gap:12px;flex-wrap:wrap';
  const button=document.createElement('button');button.type='button';button.dataset.ribbonRotate='';button.textContent='Obróć bryłę';button.setAttribute('aria-pressed','false');bar.append(button);
  const syncFields=angleFields(bar,dialog.parametricRotation,dialog.setParametricRotation);
  const host=dialog.querySelector('[data-ribbon-body]');host.prepend(bar);
  const gizmo=transform.getHelper();gizmo.visible=false;scene.add(proxy,gizmo);
  transform.setMode('rotate');transform.setSpace('world');transform.setSize(.8);
  let enabled=false,syncing=false;
  const sync=()=>{
    syncFields();if(!enabled)return;
    syncing=true;
    try{
      proxy.position.fromArray(frame.center||[0,0,0]);
      proxy.rotation.set(...dialog.parametricRotation().map(d=>d*Math.PI/180),'XYZ');
      proxy.updateMatrixWorld(true);
    }finally{syncing=false;}
  };
  const paint=()=>dialog.ribbonPreview?.renderer.render(scene,camera);
  const toggle=()=>{
    enabled=!enabled;dialog.dataset.ribbonRotating=String(enabled);
    button.setAttribute('aria-pressed',String(enabled));gizmo.visible=enabled;
    if(enabled){sync();transform.attach(proxy);}else{transform.detach();orbit.enabled=true;}
    paint();return enabled;
  };
  dialog.toggleParametricRotation=toggle;button.onclick=toggle;
  transform.addEventListener('dragging-changed',e=>{orbit.enabled=!e.value;});
  transform.addEventListener('change',paint);
  transform.addEventListener('objectChange',()=>{if(!syncing&&enabled){dialog.setParametricRotation(proxy.rotation.toArray().slice(0,3).map(v=>v*180/Math.PI));}});
  dialog.addEventListener('parametric:geometry-changed',sync);
  dialog.addEventListener('close',()=>{transform.detach();transform.dispose();scene.remove(proxy,gizmo);},{once:true});
  return bar;
}
function fitShape(camera,orbit,shell,canvas,render){
  const rect=canvas.getBoundingClientRect();
  if(rect.width<2||rect.height<2||!shell.geometry.attributes.position?.count)return false;
  const geometry=shell.geometry;
  geometry.computeBoundingBox();
  const box=geometry.boundingBox;
  if(box.isEmpty())return false;
  const center=box.getCenter(camera.position.clone()),dir=camera.position.clone().sub(orbit.target);
  if(dir.lengthSq()<1e-10)camera.getWorldDirection(dir).multiplyScalar(-1);else dir.normalize();
  camera.updateMatrixWorld();
  const m=camera.matrixWorld.elements,pos=geometry.attributes.position;
  const tanY=Math.tan(camera.fov*Math.PI/360)/camera.zoom,tanX=tanY*rect.width/rect.height;
  let distance=.5;
  for(let i=0;i<pos.count;i++){
    const x=pos.getX(i)-center.x,y=pos.getY(i)-center.y,z=pos.getZ(i)-center.z;
    const horizontal=x*m[0]+y*m[1]+z*m[2],vertical=x*m[4]+y*m[5]+z*m[6],depth=x*m[8]+y*m[9]+z*m[10];
    distance=Math.max(distance,depth+Math.max(camera.near*2,1.12*Math.max(Math.abs(horizontal)/tanX,Math.abs(vertical)/tanY)));
  }
  orbit.target.copy(center);camera.position.copy(center).addScaledVector(dir,distance);
  camera.aspect=rect.width/rect.height;
  const diagonal=box.getSize(center.clone()).length();camera.far=Math.max(camera.far,distance+diagonal*2);
  camera.updateProjectionMatrix();orbit.update();render();return true;
}
function autoFrame(dialog,preview,orbit){
  preview.fitShape=()=>fitShape(preview.camera,orbit,preview.shell,preview.canvas,()=>preview.renderer.render(preview.shell.parent,preview.camera));
  let kind=dialog.ribbonState?.formaZwijana?.kind||'wstega',frame=0;
  function schedule(){
    // The aperture, fan and spire each have a different reference view.
    // Set it once when opening a specimen. Subsequent edits keep the camera.
    const directions={lodzik:[.23,-1,.09],przegrzebek:[.05,-.22,1],wiezyczka:[.12,-1,.12]};
    const direction=directions[kind];
    if(direction) {
      const camera=preview.camera,distance=Math.max(1,camera.position.distanceTo(orbit.target));
      const axis=camera.position.clone().fromArray(direction).normalize();
      camera.position.copy(orbit.target).addScaledVector(axis,distance);
      orbit.update();
    }
    cancelAnimationFrame(frame);let retries=4;
    const fit=()=>{if(!dialog.open)return;if(!preview.fitShape()&&retries-->0)frame=requestAnimationFrame(fit);};
    frame=requestAnimationFrame(fit);
  }
  schedule();
  dialog.addEventListener('parametric:geometry-changed',()=>{
    const next=dialog.ribbonState?.formaZwijana?.kind||'wstega';
    if(next!==kind){kind=next;schedule();}
  });
  dialog.addEventListener('close',()=>cancelAnimationFrame(frame),{once:true});
}
globalThis.offgrittRibbonPose={apply,delta,mount,autoFrame};
