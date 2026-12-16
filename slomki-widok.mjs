const TAU = 2 * Math.PI;
const HOME_YAW = -0.55;
const HOME_PITCH = 0.23;
const LIGHT = [-0.54, -0.38, 0.75];

const dot = (a, b) => a[0]*b[0] + a[1]*b[1] + a[2]*b[2];
const sub = (a, b) => [a[0]-b[0], a[1]-b[1], a[2]-b[2]];
const cross = (a, b) => [a[1]*b[2]-a[2]*b[1], a[2]*b[0]-a[0]*b[2], a[0]*b[1]-a[1]*b[0]];
const unit = v => v.map(n => n / (Math.hypot(...v) || 1));
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const along = (p, u, distance) => p.map((n, i) => n + u[i]*distance);

function prepareLayer(layer) {
  const diameter = layer.settings.diameter;
  const slat = layer.settings.profile === 'slat';
  const origin = [layer.settings.originX ?? 0,layer.settings.originY ?? 0,0];
  const rods = [];
  for (const [index,rod] of layer.straws.entries()) {
    if (rod.fits === false || rod.axisDefined === false) continue;
    const delta = sub(rod.tip,rod.base);
    const length = Math.hypot(...delta);
    if (length < .001 || delta[2] <= .000001) continue;
    const axis = unit(delta);
    const foot=rod.footprint??rod.base;
    let tangent = [origin[1]-foot[1],foot[0]-origin[0],0];
    tangent = sub(tangent,axis.map(n=>n*dot(tangent,axis)));
    if (Math.hypot(...tangent) < .001)
      tangent = Math.abs(axis[2])<.8 ? cross(axis,[0,0,1]) : cross(axis,[0,1,0]);
    const u = unit(tangent), v = cross(axis,u);
    rods.push({base:rod.base,foot,tip:rod.tip,delta,axis,u,v,contacts:rod.contactAngles,
      width:u.map(n=>n*diameter*.5),depth:v.map(n=>n*diameter*(slat?.18:.5)),
      tint:.96+.04*Math.sin(index*17.3)});
  }

  return {rods,slat,diameter,origin,loops:layer.ringLoops||[layer.ringLoop],
    closed:layer.railClosed??(layer.settings.arcSpan??360)===360,fasteners:layer.fasteners??[],
    baseLoop:layer.baseLoop,baseLoops:layer.baseLoops||[layer.baseLoop],openingAngles:layer.openingAngles,settings:layer.settings,
    railRadius:layer.railRadius??clamp(diameter*.47,8,42)};
}

// Side walls reach the ground plane on an oblique cut; a tilted circular end
// drawn at its centre height would leave one edge hanging above the ground.
function profileMesh(slat,contacts=[]) {
  const angles=Array.from({length:16},(_,i)=>TAU*i/16);
  // Include the physical tangency points so the display's inscribed polygon
  // cannot turn two touching tubular rows into an apparent open slit.
  angles.push(...contacts);
  const stops=[...new Set(angles.map(a=>Math.round(((a%TAU+TAU)%TAU)*1e7)))].sort((a,b)=>a-b);
  const perimeter=slat?[[1,1],[-1,1],[-1,-1],[1,-1]]:
    stops.map(s=>[Math.cos(s/1e7),Math.sin(s/1e7)]);
  const verts=[];
  function add(p,z,n,cap=0){verts.push(...p,z,...n,cap);}
  for(let i=0;i<perimeter.length;i++){
    const a=perimeter[i],b=perimeter[(i+1)%perimeter.length];
    const flat=unit([b[1]-a[1],a[0]-b[0],0]);
    const na=slat?flat:[...a,0],nb=slat?flat:[...b,0];
    add(a,0,na);add(b,0,nb);add(b,1,nb); add(a,0,na);add(b,1,nb);add(a,1,na);
    for(const z of [0,1]){
      const normal=[0,0,z?1:-1];add([0,0],z,normal,1);add(a,z,normal,1);add(b,z,normal,1);
    }
  }
  return new Float32Array(verts);
}

// The same indexed solids are drawn by WebGL and the software depth buffer.
function fittingMesh(layer){
  const vertices=[],indices=[];
  const sides=12;
  function tube(loop,radius,closed,plane,roundEnds=false){
    const count=loop.length,start=vertices.length/7;
    if(count<2)return;
    function cap(i,normal) {
      if(roundEnds) {
        let previous=start+i*sides;
        for(let band=1;band<=3;band++){
          const first=vertices.length/7,angle=Math.PI*band/8;
          for(let j=0;j<sides;j++){
            const side=(start+i*sides+j)*7+3;
            const n=normal.map((v,k)=>v*Math.sin(angle)+vertices[side+k]*Math.cos(angle));
            vertices.push(...along(loop[i],n,radius),...n,0);
            const next=(j+1)%sides;
            indices.push(previous+j,previous+next,first+next,previous+j,first+next,first+j);
          }
          previous=first;
        }
        const tip=vertices.length/7;
        vertices.push(...along(loop[i],normal,radius),...normal,0);
        for(let j=0;j<sides;j++)indices.push(previous+j,previous+(j+1)%sides,tip);
        return;
      }
      const center=vertices.length/7;
      vertices.push(...loop[i],...normal,0);
      for(let j=0;j<sides;j++){
        const offset=(start+i*sides+j)*7;
        vertices.push(vertices[offset],vertices[offset+1],vertices[offset+2],...normal,0);
      }
      for(let j=0;j<sides;j++)indices.push(center,center+1+j,center+1+(j+1)%sides);
    }
    let firstTangent,lastTangent;
    for(let i=0;i<count;i++){
      const before=closed?(i+count-1)%count:Math.max(0,i-1);
      const after=closed?(i+1)%count:Math.min(count-1,i+1);
      const tangent=unit(sub(loop[after],loop[before]));
      if(i===0)firstTangent=tangent;
      if(i===count-1)lastTangent=tangent;
      const out=unit(cross(tangent,plane));
      const up=cross(out,tangent);
      for(let j=0;j<sides;j++){
        const a=TAU*j/sides, normal=out.map((v,k)=>v*Math.cos(a)+up[k]*Math.sin(a));
        vertices.push(...along(loop[i],normal,radius),...normal,0);
        if(!closed&&i===count-1)continue;
        const row=i*sides, next=(i+1)%count*sides, j1=(j+1)%sides;
        indices.push(start+row+j,start+row+j1,start+next+j1,start+row+j,start+next+j1,start+next+j);
      }
    }
    if(!closed){cap(0,firstTangent.map(n=>-n));cap(count-1,lastTangent);}
  }
  const transverse=axis=>unit(cross(axis,Math.abs(axis[2])<.8?[0,0,1]:[0,1,0]));
  for(const loop of layer.loops){
    if(!loop||loop.length<2)continue;
    const t=unit(sub(loop[1],loop[0]));
    const middle=loop[Math.max(1,Math.floor(loop.length/2))];
    const normal=cross(t,sub(middle,loop[0]));
    tube(loop,layer.railRadius,layer.closed,Math.hypot(...normal)>.00001?unit(normal):transverse(t),true);
  }
  for(const joint of layer.fasteners){
    if(joint.capCenter)
      tube([joint.capCenter,along(joint.capCenter,joint.capNormal,joint.capThickness)],
        joint.capRadius,false,transverse(joint.capNormal));
    if(joint.spacerStart && Math.hypot(...sub(joint.spacerEnd,joint.spacerStart))>.00001)
      tube([joint.spacerStart,joint.spacerEnd],joint.spacerRadius,false,
        transverse(unit(sub(joint.spacerEnd,joint.spacerStart))));
  }
  const railCount=indices.length;
  for(const joint of layer.fasteners){
    const axis=unit(sub(joint.end,joint.start)),plane=transverse(axis);
    tube([joint.start,joint.end],joint.radius,false,plane);
    const thickness=joint.headDepth??joint.headRadius*.3;
    tube([along(joint.start,axis,-thickness),joint.start],joint.headRadius,false,plane);
    if(joint.endHead!==false){
      const normal=joint.endNormal??axis;
      tube([joint.end,along(joint.end,normal,thickness)],joint.headRadius,false,transverse(normal));
    }
  }
  return {vertices:new Float32Array(vertices),indices:new Uint32Array(indices),railCount};
}

function gpuRenderer(target) {
  const gl=target.getContext('webgl2',{alpha:true,antialias:true,premultipliedAlpha:true});
  if(!gl)return null;
  const program=gl.createProgram();
  const vertex=`#version 300 es
    layout(location=0) in vec3 pos;layout(location=1) in vec3 normal;layout(location=2) in float cap;
    layout(location=3) in vec3 base;layout(location=4) in vec3 delta;layout(location=5) in vec3 wide;
    layout(location=6) in vec3 thick;layout(location=7) in float tint;
    uniform vec3 center,right,down,front;uniform vec3 screen;uniform vec3 material;
    uniform bool rail;out vec3 color;
    void main(){
      vec3 world=pos,n=normal;float tone=1.;
      if(!rail){
        vec3 axis=normalize(delta), offset=wide*pos.x+thick*pos.y;
        world=base+pos.z*delta+offset;
        if(pos.z<0.5)world-=axis*(offset.z/max(axis.z,0.00000001));
        n=normalize(normal.x*normalize(wide)+normal.y*normalize(thick)+normal.z*axis);
        if(cap>0.5 && pos.z<0.5)n=vec3(0,0,-1);
        tone=tint*(1.-.13*cap);
      }
      vec3 v=world-center;
      gl_Position=vec4(dot(v,right)*screen.x,-dot(v,down)*screen.y,-dot(v,front)*screen.z,1.);
      color=material*(.73+.21*dot(n,vec3(-.54,-.38,.75))+.06*max(n.z,0.))*tone;
    }`;
  const fragment=`#version 300 es
    precision mediump float;in vec3 color;uniform int pickId;out vec4 pixel;
    void main(){pixel=pickId>0 ? vec4(float(pickId)/255.,0.,0.,1.) : vec4(color,1.);}`;
  for(const [type,code] of [[gl.VERTEX_SHADER,vertex],[gl.FRAGMENT_SHADER,fragment]]){
    const shader=gl.createShader(type);gl.shaderSource(shader,code);gl.compileShader(shader);
    if(!gl.getShaderParameter(shader,gl.COMPILE_STATUS)){
      gl.deleteShader(shader);gl.deleteProgram(program);return null;
    }
    gl.attachShader(program,shader);gl.deleteShader(shader);
  }
  gl.linkProgram(program);
  if(!gl.getProgramParameter(program,gl.LINK_STATUS)){gl.deleteProgram(program);return null;}
  const uniforms=Object.fromEntries(['center','right','down','front','screen','material','rail','pickId'].map(name=>[name,gl.getUniformLocation(program,name)]));
  // A small single-sample target returns the exact frontmost solid at a tap.
  const pickSize=41,pickTarget=gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER,pickTarget);
  function attachment(format,point){
    const storage=gl.createRenderbuffer();
    gl.bindRenderbuffer(gl.RENDERBUFFER,storage);
    gl.renderbufferStorage(gl.RENDERBUFFER,format,pickSize,pickSize);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER,point,gl.RENDERBUFFER,storage);
    return storage;
  }
  const pickColor=attachment(gl.RGBA8,gl.COLOR_ATTACHMENT0);
  const pickDepth=attachment(gl.DEPTH_COMPONENT16,gl.DEPTH_ATTACHMENT);
  gl.bindFramebuffer(gl.FRAMEBUFFER,null);
  function buffer(type,data){
    const b=gl.createBuffer();gl.bindBuffer(type,b);gl.bufferData(type,data,gl.STATIC_DRAW);return b;
  }
  function uploadProfile(slat,contacts){
    const data=profileMesh(slat,contacts);
    return {buffer:buffer(gl.ARRAY_BUFFER,data),count:data.length/7};
  }
  const profiles=[false,true].map(slat=>uploadProfile(slat));
  function attr(id,n,stride,offset,divisor){
    gl.enableVertexAttribArray(id);gl.vertexAttribPointer(id,n,gl.FLOAT,false,4*stride,4*offset);gl.vertexAttribDivisor(id,divisor);
  }
  function shapeAttrs(b) {
    gl.bindBuffer(gl.ARRAY_BUFFER,b);
    attr(0,3,7,0,0);attr(1,3,7,3,0);attr(2,1,7,6,0);
  }
  function upload(layer){
    const groups=new Map();
    for(const rod of layer.rods){
      const key=contactKey(rod);
      if(!groups.has(key))groups.set(key,[]);
      groups.get(key).push(rod);
    }
    const batches=[];
    for(const [key,group] of groups){
      const rods=new Float32Array(group.length*13);
      group.forEach((r,i)=>{
        const j=13*i;rods.set(r.base,j);rods.set(r.delta,j+3);rods.set(r.width,j+6);rods.set(r.depth,j+9);rods[j+12]=r.tint;
      });
      const profile=key?uploadProfile(false,group[0].contacts):profiles[Number(layer.slat)];
      batches.push({instances:buffer(gl.ARRAY_BUFFER,rods),profile,count:group.length,ownProfile:!!key});
    }
    const rail=fittingMesh(layer);
    return {batches,
      rails:buffer(gl.ARRAY_BUFFER,rail.vertices),indices:buffer(gl.ELEMENT_ARRAY_BUFFER,rail.indices),
      indexCount:rail.indices.length,railCount:rail.railCount};
  }
  function release(l){
    for(const batch of l.batches){gl.deleteBuffer(batch.instances);if(batch.ownProfile)gl.deleteBuffer(batch.profile.buffer);}
    gl.deleteBuffer(l.rails);gl.deleteBuffer(l.indices);
  }
  function render(layers,selected,center,basis,scale,w,h,depthSpan,highlightConnections,pick=null){
    if(pick){gl.bindFramebuffer(gl.FRAMEBUFFER,pickTarget);gl.disable(gl.DITHER);}
    gl.viewport(pick?-pick.left:0,pick?-pick.bottom:0,w,h);gl.clearColor(0,0,0,0);gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);
    gl.useProgram(program);gl.enable(gl.DEPTH_TEST);
    for(const [i,key] of ['right','down','front'].entries())gl.uniform3fv(uniforms[key],basis[i]);
    gl.uniform3fv(uniforms.center,center);gl.uniform3f(uniforms.screen,2*scale/w,2*scale/h,1/depthSpan);
    for(const [i,layer] of layers.entries()){
      gl.uniform1i(uniforms.pickId,pick?i+1:0);
      gl.uniform1i(uniforms.rail,0);gl.uniform3fv(uniforms.material,WOOD);
      for(const batch of layer.batches){
        shapeAttrs(batch.profile.buffer);gl.bindBuffer(gl.ARRAY_BUFFER,batch.instances);
        for(let k=0;k<4;k++)attr(3+k,3,13,k*3,1);
        attr(7,1,13,12,1);
        gl.drawArraysInstanced(gl.TRIANGLES,0,batch.profile.count,batch.count);
      }
      for(let loc=3;loc<=7;loc++){gl.disableVertexAttribArray(loc);gl.vertexAttribDivisor(loc,0);}
      gl.uniform1i(uniforms.rail,1);gl.uniform3fv(uniforms.material,i===selected?ACTIVE_RAIL:RAIL);
      shapeAttrs(layer.rails);gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,layer.indices);
      gl.drawElements(gl.TRIANGLES,layer.railCount,gl.UNSIGNED_INT,0);
      gl.uniform3fv(uniforms.material,jointColor(highlightConnections,i===selected));
      gl.drawElements(gl.TRIANGLES,layer.indexCount-layer.railCount,gl.UNSIGNED_INT,layer.railCount*4);
    }
    if(pick){
      gl.readPixels(0,0,pick.size,pick.size,gl.RGBA,gl.UNSIGNED_BYTE,pick.rgba);
      gl.bindFramebuffer(gl.FRAMEBUFFER,null);gl.enable(gl.DITHER);
    }
  }
  return {upload,release,render,dispose(){profiles.forEach(p=>gl.deleteBuffer(p.buffer));gl.deleteRenderbuffer(pickColor);
    gl.deleteRenderbuffer(pickDepth);gl.deleteFramebuffer(pickTarget);gl.deleteProgram(program);gl.getExtension('WEBGL_lose_context')?.loseContext();}};
}

const WOOD=[.92,.73,.50], ACTIVE_RAIL=[.43,.55,.46], RAIL=[.60,.54,.43];
const PIN=[.57,.56,.50], ACTIVE_PIN=[.05,.68,.61], OTHER_PIN=[.19,.53,.49];
const jointColor=(highlight,selected)=>highlight?(selected?ACTIVE_PIN:OTHER_PIN):PIN;

function contactKey(rod){
  return rod.contacts?.map(a=>Math.round(a*1e7)).sort((a,b)=>a-b).join(',')||'';
}

function indexedProfile(slat,contacts){
  const data=profileMesh(slat,contacts),points=[],indices=[],ids=new Map();
  for(let i=0;i<data.length;i+=7){
    const point=data.subarray(i,i+7),key=point.join(',');
    if(!ids.has(key)){ids.set(key,points.length);points.push(point);}
    indices.push(ids.get(key));
  }
  return {points,indices};
}

function softwareMesh(layer,exportOnly=false) {
  const vertices=[],faces=[],profiles=new Map(),rail=fittingMesh(layer);
  function light(normal){return .73+.21*dot(normal,LIGHT)+.06*Math.max(normal[2],0);}
  for(const rod of layer.rods){
    const key=contactKey(rod);
    if(!profiles.has(key))profiles.set(key,indexedProfile(layer.slat,rod.contacts));
    const profile=profiles.get(key);
    const first=vertices.length;
    for(const [x,y,t,nx,ny,nz,cap] of profile.points){
      const offset=rod.width.map((v,k)=>v*x+rod.depth[k]*y);
      const pos=(t?rod.tip:rod.base).map((v,k)=>v+offset[k]-(t?0:rod.axis[k]*offset[2]/rod.axis[2]));
      const n=cap&&!t?[0,0,-1]:unit(rod.u.map((v,k)=>nx*v+ny*rod.v[k]+nz*rod.axis[k]));
      vertices.push([pos,light(n)*rod.tint*(1-.13*cap)]);
    }
    for(let i=0;i<profile.indices.length;i+=3){
      faces.push([first+profile.indices[i],first+profile.indices[i+1],first+profile.indices[i+2]]);
    }
  }
  const railStart=faces.length,offset=vertices.length;
  for(let i=0;i<rail.vertices.length;i+=7)
    vertices.push([rail.vertices.subarray(i,i+3),light(rail.vertices.subarray(i+3,i+6))]);
  for(let i=0;i<rail.indices.length;i+=3)
    faces.push([offset+rail.indices[i],offset+rail.indices[i+1],offset+rail.indices[i+2]]);
  return {vertices,faces,railStart,jointStart:railStart+rail.railCount/3,
    projected:exportOnly?null:vertices.map(([,light])=>[0,0,0,light])};
}

// A depth value at every sample keeps crossing rods and both halves of the ring
// in their proper order, including when a single rod passes in front and behind.
function drawFace(a,b,c,color,width,height,depth,rgba,owners,id) {
  if (a[1]>b[1]) [a,b]=[b,a];
  if (b[1]>c[1]) [b,c]=[c,b];
  if (a[1]>b[1]) [a,b]=[b,a];
  const abX=b[0]-a[0], abY=b[1]-a[1], acX=c[0]-a[0], acY=c[1]-a[1];
  const determinant=abX*acY-acX*abY;
  if (Math.abs(determinant)<1e-7) return;
  const zX=((b[2]-a[2])*acY-(c[2]-a[2])*abY)/determinant;
  const zY=(abX*(c[2]-a[2])-acX*(b[2]-a[2]))/determinant;
  const lightX=((b[3]-a[3])*acY-(c[3]-a[3])*abY)/determinant;
  const lightY=(abX*(c[3]-a[3])-acX*(b[3]-a[3]))/determinant;
  const slopeAC=acX/acY, slopeAB=abY ? abX/abY : 0;
  const slopeBC=c[1]>b[1] ? (c[0]-b[0])/(c[1]-b[1]) : 0;
  const firstY=Math.max(0,Math.ceil(a[1]-.5)), endY=Math.min(height,Math.ceil(c[1]-.5));
  for (let y=firstY;y<endY;y++) {
    const py=y+.5, dy=py-a[1];
    const x1=a[0]+dy*slopeAC;
    const x2=py<b[1] ? a[0]+dy*slopeAB : b[0]+(py-b[1])*slopeBC;
    const firstX=Math.max(0,Math.ceil(Math.min(x1,x2)-.5));
    const endX=Math.min(width,Math.ceil(Math.max(x1,x2)-.5));
    const dx=firstX+.5-a[0];
    let z=a[2]+dx*zX+dy*zY, light=a[3]+dx*lightX+dy*lightY;
    let pixel=y*width+firstX;
    for (let x=firstX;x<endX;x++,pixel++,z+=zX,light+=lightX) {
      if (z<=depth[pixel]) continue;
      depth[pixel]=z;
      owners[pixel]=id;
      const i=4*pixel;
      rgba[i]=color[0]*light; rgba[i+1]=color[1]*light; rgba[i+2]=color[2]*light; rgba[i+3]=255;
    }
  }
}

function drawGround(ctx,project,layers,width,height,movingLayer) {
  const bg=ctx.createLinearGradient(0,0,0,height);
  bg.addColorStop(0,'#f8f6ef');bg.addColorStop(1,'#e9e6db');
  ctx.fillStyle=bg;ctx.fillRect(0,0,width,height);
  let minX=Infinity,minY=Infinity,maxX=-Infinity,maxY=-Infinity;
  for(const layer of layers) for(const {foot:[x,y]} of layer.rods){
    minX=Math.min(minX,x);maxX=Math.max(maxX,x);
    minY=Math.min(minY,y);maxY=Math.max(maxY,y);
  }
  if(!Number.isFinite(minX))return;
  const cx=(minX+maxX)/2,cy=(minY+maxY)/2;
  const radius=Math.max(300,Math.hypot(maxX-minX,maxY-minY)*.70);
  const spacing=10**Math.floor(Math.log10(radius*.8))*.5;
  ctx.beginPath();ctx.lineCap='butt';
  for (const vertical of [true,false]){
    const c=vertical?cx:cy;
    for(let i=Math.ceil((c-radius)/spacing);i<=Math.floor((c+radius)/spacing);i++){
      const n=i*spacing,half=Math.sqrt(Math.max(0,radius*radius-(n-c)**2));
      const [a,b]=vertical?[[n,cy-half,0],[n,cy+half,0]]:[[cx-half,n,0],[cx+half,n,0]];
      const p=project(a),q=project(b);ctx.moveTo(p[0],p[1]);ctx.lineTo(q[0],q[1]);
    }
  }
  ctx.strokeStyle='rgba(83,91,69,.105)';ctx.lineWidth=width/1600;ctx.stroke();
  for(const layer of layers){
    let left=Infinity,top=Infinity,right=-Infinity,bottom=-Infinity;
    for(const rod of layer.rods){
      if(rod.base[2]>.01)continue;
      const [x,y]=project(rod.base);
      left=Math.min(left,x);top=Math.min(top,y);right=Math.max(right,x);bottom=Math.max(bottom,y);
    }
    if(!Number.isFinite(left))continue;
    const rx=Math.max(2,(right-left)*.68),ry=Math.max(2,(bottom-top)*.68,rx*.055);
    ctx.save();ctx.translate((left+right)/2,(top+bottom)/2);ctx.scale(rx,ry);
    const shadow=ctx.createRadialGradient(0,0,0,0,0,1);
    shadow.addColorStop(0,'rgba(81,71,48,.16)');shadow.addColorStop(.7,'rgba(91,78,57,.09)');shadow.addColorStop(1,'rgba(91,78,57,0)');
    ctx.fillStyle=shadow;ctx.fillRect(-1,-1,2,2);ctx.restore();
  }
  if(movingLayer && movingLayer.baseLoop?.length){
    ctx.save();ctx.beginPath();ctx.setLineDash([5,4]);ctx.lineWidth=Math.max(1.5,width/650);
    for(const [i,point] of movingLayer.baseLoop.entries()){
      const [x,y]=project(point);
      if(i===0)ctx.moveTo(x,y);else ctx.lineTo(x,y);
    }
    if(movingLayer.closed)ctx.closePath();
    ctx.strokeStyle='#08786c';ctx.stroke();ctx.restore();
  }
}

export function createStrawView(canvas) {
  const ctx=canvas.getContext('2d',{alpha:false});
  const layer=document.createElement('canvas');
  let gpu=gpuRenderer(layer),fallback,layerCtx;
  let model,layers=[],assets=[],frame,zoom=1,yaw=HOME_YAW,pitch=HOME_PITCH,raf=0,depth,pixels;
  let disposed=false,highlightConnections=true,focusedJoint=null;
  let moveColumn=null,moveDrag=null;
  let directEdit=null,describeHit=null,directDrag=null,hover=null;
  let selectColumn=null,dragOpening=null,openingDrag=null,tap=null,owners=null;
  const active=new Map(),abort=new AbortController();
  const previousTouch=canvas.style.touchAction;
  canvas.style.touchAction='none';
  function software() {fallback=document.createElement('canvas');layerCtx=fallback.getContext('2d');}
  if(!gpu)software();
  layer.addEventListener('webglcontextlost',e=>{
    e.preventDefault();if(disposed)return;
    gpu=null;software();assets=layers.map(softwareMesh);queue();
  },{signal:abort.signal});
  const orient=()=>{
    const c=Math.cos(yaw),s=Math.sin(yaw),v=Math.cos(pitch),h=Math.sin(pitch);
    return [[c,s,0],[s*h,-c*h,-v],[s*v,-c*v,h]];
  };
  function adjustFrame(onlyIfClipped=false) {
    if(!model)return;
    const [right,down,front]=orient();
    const min=[Infinity,Infinity,Infinity],max=[-Infinity,-Infinity,-Infinity];
    function include(p,r=0){
      const q=[dot(p,right),dot(p,down),dot(p,front)];
      for(let k=0;k<3;k++){min[k]=Math.min(min[k],q[k]-r);max[k]=Math.max(max[k],q[k]+r);}
    }
    for(const l of layers){
      for(const rod of l.rods){
        const r=l.diameter*.54;
        const footDepth=l.slat?Math.abs(rod.width[2])+Math.abs(rod.depth[2]):Math.hypot(rod.width[2],rod.depth[2]);
        include(rod.base,r);include(along(rod.base,rod.axis,-footDepth/rod.axis[2]),r);include(rod.tip,r);
      }
      for(const loop of l.loops)for(const p of loop)include(p,l.railRadius);
    }
    if(!Number.isFinite(min[0]))return;
    if(onlyIfClipped && frame){
      const box=canvas.getBoundingClientRect();
      const scale=Math.min(.85*box.width/frame.spanX,.85*box.height/frame.spanY)*zoom;
      const x=dot(frame.center,right),y=dot(frame.center,down);
      if(scale>0 && Math.max(x-min[0],max[0]-x)*scale<box.width*.485 &&
        Math.max(y-min[1],max[1]-y)*scale<box.height*.485)return;
    }
    const mid=min.map((x,k)=>(x+max[k])/2);
    const center=right.map((n,k)=>n*mid[0]+down[k]*mid[1]+front[k]*mid[2]);
    frame={center,spanX:Math.max(1,max[0]-min[0]),spanY:Math.max(1,max[1]-min[1])};
  }
  function fit() {
    focusedJoint=null;
    yaw=layers.length>1?.01:HOME_YAW;pitch=layers.length>1?.09:HOME_PITCH;
    let widest=0;
    for(let i=1;i<layers.length;i++)for(let j=0;j<i;j++){
      const [dx,dy]=sub(layers[i].origin,layers[j].origin),distance=Math.hypot(dx,dy);
      if(distance>widest){
        widest=distance;yaw=Math.atan2(dy,dx);pitch=.28;
      }
    }
    if(moveColumn){yaw=0;pitch=Math.PI/2;}
    zoom=1;adjustFrame();queue();
  }
  function focusConnection() {
    const selected=model?.settings.selected??0,layer=layers[selected];
    if(!layer?.fasteners.length)return false;
    const front=orient()[2];
    // Pick the joint nearest the viewer so intervening rows rarely mask it.
    const joint=layer.fasteners.reduce((best,j)=>dot(j.start,front)>dot(best.start,front)?j:best);
    const towardsPost=unit(sub(joint.end,joint.start));
    const sign=joint.endHead===false||dot(towardsPost,front)<0?-1:1;
    const face=sign>0&&joint.endNormal?joint.endNormal:towardsPost.map(n=>n*sign);
    // Look slightly across the face, showing the connection's depth and the rail beside it.
    const phi=Math.atan2(face[0],-face[1]);
    if(Math.hypot(face[0],face[1])>.01)yaw=phi+.38;
    pitch=clamp(Math.asin(clamp(face[2],-1,1))+.12,.07,1.05);
    focusedJoint=layer.fasteners.indexOf(joint);
    frameConnection(joint,layer);
    return true;
  }
  function frameConnection(joint,layer) {
    const center=joint.start.map((n,k)=>(n+joint.end[k])/2);
    const span=Math.max(40,layer.diameter*7.5);
    frame={center,spanX:span,spanY:span};
    zoom=1;queue();
  }
  function projection(w,h){
    const basis=orient(),scale=zoom*Math.min(.85*w/frame.spanX,.85*h/frame.spanY);
    function project(p){
      const v=sub(p,frame.center);
      return [w*.5+scale*dot(v,basis[0]),h*.5+scale*dot(v,basis[1]),dot(v,basis[2])];
    }
    return {basis,scale,project};
  }
  function depthSpan(){
    return Math.max(100,Math.hypot(...sub(model.bounds.max,model.bounds.min))*2+Math.hypot(...sub(frame.center,model.bounds.min)));
  }
  // Orthographic projection interpolates the depth of a hit linearly.
  function directHit(e){
    if(!directEdit||!frame||!model||moveColumn||dragOpening)return null;
    const box=canvas.getBoundingClientRect(),{project,scale,basis}=projection(box.width,box.height);
    const x=e.clientX-box.left,y=e.clientY-box.top,tolerance=e.pointerType==='touch'?9:5;
    let best=null,depth=-Infinity,rail=null,railDepth=-Infinity;
    function consider(index,kind,z){
      if(kind==='rail'&&z>railDepth){rail={index,kind,scale,basis};railDepth=z;}
      if(z>depth){depth=z;best={index,kind,scale,basis};}
    }
    function triangle(a,b,c,index,kind){
      const det=(b[0]-a[0])*(c[1]-a[1])-(c[0]-a[0])*(b[1]-a[1]);
      if(Math.abs(det)<.001)return;
      const u=((x-a[0])*(c[1]-a[1])-(y-a[1])*(c[0]-a[0]))/det;
      const v=((b[0]-a[0])*(y-a[1])-(b[1]-a[1])*(x-a[0]))/det;
      if(u>=0&&v>=0&&u+v<=1)consider(index,kind,a[2]+u*(b[2]-a[2])+v*(c[2]-a[2]));
    }
    function segment(a,b,r,index,kind){
      const dx=b[0]-a[0],dy=b[1]-a[1];
      const t=clamp(((x-a[0])*dx+(y-a[1])*dy)/(dx*dx+dy*dy||1),0,1);
      if(Math.hypot(x-a[0]-t*dx,y-a[1]-t*dy)<=tolerance+r*scale)
        consider(index,kind,a[2]+t*(b[2]-a[2])+r+tolerance/scale);
    }
    layers.forEach((l,index)=>{
      for(const [row,loop] of l.loops.entries()){
        const top=loop.map(project),base=l.baseLoops[row].map(project);
        for(let i=0;i<top.length-(l.closed?0:1);i++){
          const j=(i+1)%top.length;
          triangle(top[i],base[i],base[j],index,'wall');
          triangle(top[i],base[j],top[j],index,'wall');
          triangle(top[0],top[i],top[j],index,'face');
          segment(top[i],top[j],l.railRadius,index,'rail');
        }
      }
      for(const rod of l.rods)segment(project(rod.base),project(rod.tip),l.diameter/2,index,'wall');
    });
    // The thin guide and its attached straws meet at the same pixels. Give
    // the guide its own handle there, while a different column can occlude it.
    return rail&&rail.index===best.index?rail:best;
  }
  function setHover(hit){
    if(hover?.index===hit?.index && hover?.kind===hit?.kind)return;
    hover=hit;describeHit?.(hit?.kind,hit?.index);queue();
  }
  function drawDirectHit(project,density){
    if(!hover||!layers[hover.index]||moveColumn||dragOpening)return;
    const l=layers[hover.index];
    ctx.save();ctx.lineJoin='round';ctx.lineWidth=2*density;ctx.strokeStyle='#117c68';
    ctx.fillStyle='rgba(42,151,121,.13)';
    const loops=hover.kind==='wall'?[...l.loops,...l.baseLoops]:l.loops;
    for(const loop of loops){
      ctx.beginPath();
      loop.forEach((point,i)=>{const [x,y]=project(point);if(i)ctx.lineTo(x,y);else ctx.moveTo(x,y);});
      if(l.closed||hover.kind==='face')ctx.closePath();
      if(hover.kind==='face')ctx.fill();
      ctx.stroke();
    }
    ctx.restore();
  }
  function drawOpening(project,density){
    const outline=layers[model.settings.selected??0];
    if(!dragOpening||!outline?.openingAngles?.length)return;
    ctx.save();ctx.lineJoin='round';ctx.lineCap='round';ctx.beginPath();
    for(const [i,point] of outline.baseLoop.entries()){
      const [x,y]=project(point);if(i===0)ctx.moveTo(x,y);else ctx.lineTo(x,y);
    }
    if(outline.closed)ctx.closePath();
    ctx.strokeStyle='rgba(255,255,255,.92)';ctx.lineWidth=6*density;ctx.stroke();
    ctx.strokeStyle='#a54b21';ctx.lineWidth=3*density;ctx.stroke();ctx.restore();
  }
  function openingHandle(e){
    const outline=layers[model?.settings.selected??0],angles=outline?.openingAngles;
    if(!frame||!angles?.length)return null;
    const box=canvas.getBoundingClientRect(),{project,scale,basis}=projection(box.width,box.height);
    const x=e.clientX-box.left,y=e.clientY-box.top,loop=outline.baseLoop;
    const radius=e.pointerType==='touch'?19:10;
    let hit=null;
    for(let i=0;i<(outline.closed?loop.length:loop.length-1);i++){
      const j=(i+1)%loop.length,p=project(loop[i]),q=project(loop[j]);
      const dx=q[0]-p[0],dy=q[1]-p[1],d2=dx*dx+dy*dy;
      if(!d2)continue;
      const t=clamp(((x-p[0])*dx+(y-p[1])*dy)/d2,0,1);
      const distance=Math.hypot(x-p[0]-dx*t,y-p[1]-dy*t),z=p[2]+t*(q[2]-p[2]);
      if(distance>radius || (hit && (distance>hit.distance+1 || (Math.abs(distance-hit.distance)<=1 && z<=hit.z))))continue;
      const end=j===0?angles[0]+TAU:angles[j];
      hit={distance,z,angle:(angles[i]+t*(end-angles[i]))*360/TAU,
        height:loop[i][2]+t*(loop[j][2]-loop[i][2]),startY:e.clientY,scale:scale*Math.max(.2,-basis[1][2])};
    }
    return hit;
  }
  function pickColumn(e){
    if(!frame||!model||!selectColumn)return;
    if(raf){cancelAnimationFrame(raf);render();}
    const box=canvas.getBoundingClientRect(),w=canvas.width,h=canvas.height;
    const x=Math.floor((e.clientX-box.left)*w/box.width),y=Math.floor((e.clientY-box.top)*h/box.height);
    if(x<0||x>=w||y<0||y>=h)return;
    const r=Math.min(20,Math.ceil((e.pointerType==='touch'?8:3)*w/box.width)),size=r*2+1;
    let rgba;
    if(gpu){
      const {basis,scale}=projection(w,h);
      rgba=new Uint8Array(size*size*4);
      gpu.render(assets,model.settings.selected??0,frame.center,basis,scale,w,h,depthSpan(),false,
        {left:x-r,bottom:h-1-y-r,size,rgba});
    }
    let best=Infinity,id=0;
    for(let dy=-r;dy<=r;dy++)for(let dx=-r;dx<=r;dx++){
      const d=dx*dx+dy*dy;
      if(d>=best||d>r*r||x+dx<0||x+dx>=w||y+dy<0||y+dy>=h)continue;
      const at=rgba?rgba[4*((r-dy)*size+r+dx)]:owners[(y+dy)*w+x+dx];
      if(at){id=at;best=d;}
    }
    if(id && id-1!==model.settings.selected)selectColumn(id-1);
  }
  function render() {
    raf=0;
    if(!model||!frame||disposed)return;
    const box=canvas.getBoundingClientRect();
    if(!box.width||!box.height)return;
    const density=Math.min(Math.max(window.devicePixelRatio||1,gpu?1:1.25),2,Math.sqrt((gpu?2800000:1200000)/(box.width*box.height)));
    const w=Math.max(1,Math.round(box.width*density)),h=Math.max(1,Math.round(box.height*density));
    if(canvas.width!==w||canvas.height!==h){canvas.width=w;canvas.height=h;}
    const {basis,scale,project}=projection(w,h);
    const selected=model.settings.selected??0;
    drawGround(ctx,project,layers,w,h,moveColumn?layers[selected]:null);
    if(gpu){
      if(layer.width!==w||layer.height!==h){layer.width=w;layer.height=h;}
      gpu.render(assets,selected,frame.center,basis,scale,w,h,depthSpan(),highlightConnections);ctx.drawImage(layer,0,0);
    }else{
      if(!pixels||fallback.width!==w||fallback.height!==h){
        fallback.width=w;fallback.height=h;pixels=layerCtx.createImageData(w,h);depth=new Float32Array(w*h);owners=new Uint8Array(w*h);
      }else pixels.data.fill(0);
      depth.fill(-Infinity);owners.fill(0);
      const wood=WOOD.map(n=>255*n);
      assets.forEach((mesh,k)=>{
        const points=mesh.projected;
        for(let i=0;i<points.length;i++){
          const p=mesh.vertices[i][0],q=points[i];
          const x=p[0]-frame.center[0],y=p[1]-frame.center[1],z=p[2]-frame.center[2];
          q[0]=w*.5+scale*(x*basis[0][0]+y*basis[0][1]);
          q[1]=h*.5+scale*(x*basis[1][0]+y*basis[1][1]+z*basis[1][2]);
          q[2]=x*basis[2][0]+y*basis[2][1]+z*basis[2][2];
        }
        const metal=(k===selected?ACTIVE_RAIL:RAIL).map(n=>255*n);
        const pin=jointColor(highlightConnections,k===selected).map(n=>255*n);
        mesh.faces.forEach(([a,b,c],j)=>drawFace(points[a],points[b],points[c],
          j<mesh.railStart?wood:j<mesh.jointStart?metal:pin,w,h,depth,pixels.data,owners,k+1));
      });
      layerCtx.putImageData(pixels,0,0);ctx.drawImage(fallback,0,0);
    }
    drawDirectHit(project,density);drawOpening(project,density);
  }
  function queue() {
    if (!raf && !disposed) raf=requestAnimationFrame(render);
  }
  function zoomBy(factor) {zoom=clamp(zoom*factor,.12,8);queue();}
  function orbit(dx,dy) {yaw+=dx*.008;pitch=clamp(pitch+dy*.007,.025,1.47);queue();}
  function on(type,handler,options={}) {canvas.addEventListener(type,handler,{...options,signal:abort.signal});}
  on('pointerdown',e=>{
    if (e.button!==0 || active.size>=2) return;
    if(openingDrag)return;
    if(active.size){directDrag=null;setHover(null);}
    tap=selectColumn && !dragOpening && !moveColumn && active.size===0?{id:e.pointerId,x:e.clientX,y:e.clientY}:null;
    if(moveColumn){
      if(active.size||!frame||!model)return;
      const box=canvas.getBoundingClientRect(),selected=layers[model.settings.selected??0];
      const scale=zoom*Math.min(.85*box.width/frame.spanX,.85*box.height/frame.spanY);
      if(!selected || !(scale>0))return;
      moveDrag={x:e.clientX,y:e.clientY,origin:selected.origin,scale};
    }
    else if(dragOpening && !active.size)openingDrag=openingHandle(e);
    else if(!active.size){
      const hit=directHit(e);setHover(hit);
      if(hit)directDrag={...hit,startX:e.clientX,startY:e.clientY,settings:layers[hit.index].settings};
    }
    active.set(e.pointerId,[e.clientX,e.clientY]);canvas.setPointerCapture(e.pointerId);
    canvas.style.cursor=openingDrag?'ns-resize':'grabbing';
  });
  on('pointermove',e=>{
    const last=active.get(e.pointerId);
    if (!last){
      if(dragOpening&&!active.size&&e.pointerType==='mouse')canvas.style.cursor=openingHandle(e)?'ns-resize':'grab';
      else if(directEdit&&!moveColumn&&!active.size&&e.pointerType==='mouse'){
        const hit=directHit(e);setHover(hit);canvas.style.cursor=hit?'move':'grab';
      }
      return;
    }
    const other=[...active.entries()].find(([id])=>id!==e.pointerId);
    const p=[e.clientX,e.clientY];
    active.set(e.pointerId,p);
    if(tap){
      if(Math.hypot(p[0]-tap.x,p[1]-tap.y)<(e.pointerType==='touch'?7:4))return;
      tap=null;
    }
    if(openingDrag && dragOpening){
      const delta=openingDrag.startY-e.clientY;
      if(!openingDrag.moved && Math.abs(delta)<3)return;
      openingDrag.moved=true;
      const angle=((openingDrag.angle+180)%360+360)%360-180;
      dragOpening(angle,Math.max(0,Math.round(openingDrag.height+delta/openingDrag.scale)));
    } else if(moveDrag && moveColumn){
      moveColumn(Math.round(moveDrag.origin[0]+(p[0]-moveDrag.x)/moveDrag.scale),
        Math.round(moveDrag.origin[1]-(p[1]-moveDrag.y)/moveDrag.scale));
    } else if(directDrag && !other){
      const {scale,basis,index,kind,settings,startX,startY}=directDrag;
      const dx=(p[0]-startX)/scale,dy=(p[1]-startY)/scale;
      const right=basis[0],down=basis[1];
      let next;
      if(kind==='wall'){
        // The entire column stays on the ground, including in an oblique view.
        const groundY=dy/Math.max(.15,basis[2][2]);
        next={originX:settings.originX+dx*right[0]+groundY*right[1],
          originY:settings.originY+dx*right[1]-groundY*right[0]};
      }else{
        next={x:settings.x+dx*right[0]+dy*down[0],y:settings.y+dx*right[1]+dy*down[1],z:settings.z+dy*down[2]};
      }
      directEdit(index,next);
    } else if (other) {
      const q=other[1],prev=Math.hypot(last[0]-q[0],last[1]-q[1]),next=Math.hypot(p[0]-q[0],p[1]-q[1]);
      if (prev>2 && next>2) zoomBy(next/prev);
    } else orbit(p[0]-last[0],p[1]-last[1]);
  });
  function release(e) {
    const clicked=e.type==='pointerup' && tap?.id===e.pointerId &&
      Math.hypot(e.clientX-tap.x,e.clientY-tap.y)<(e.pointerType==='touch'?7:4);
    const clickedIndex=directDrag?.index;
    if(tap?.id===e.pointerId)tap=null;
    if(!active.has(e.pointerId))return;
    active.delete(e.pointerId);
    if(!active.size){
      canvas.style.cursor=moveColumn?'move':'grab';
      if(moveDrag){moveDrag=null;adjustFrame(true);queue();}
      if(openingDrag){openingDrag=null;adjustFrame(true);queue();}
      if(directDrag){directDrag=null;setHover(null);adjustFrame(true);queue();}
    }
    if(clicked){if(clickedIndex!==undefined)selectColumn?.(clickedIndex);else pickColumn(e);}
  }
  on('pointerleave',()=>{if(!active.size)setHover(null);});
  on('pointerup',release);on('pointercancel',release);on('lostpointercapture',release);
  on('wheel',e=>{e.preventDefault();if(moveDrag||directDrag)return;setHover(null);const units=e.deltaMode===1?16:e.deltaMode===2?canvas.clientHeight:1;zoomBy(Math.exp(-e.deltaY*units*.0015));},{passive:false});
  on('keydown',e=>{
    if(dragOpening && e.key.startsWith('Arrow') && model){
      const selected=layers[model.settings.selected??0].settings;
      const angle=selected.openingAngle??0,height=selected.openingHeight??0,step=e.shiftKey?10:1;
      const offset={ArrowLeft:[-5*step,0],ArrowRight:[5*step,0],ArrowUp:[0,10*step],ArrowDown:[0,-10*step]}[e.key];
      if(offset){e.preventDefault();dragOpening(((angle+offset[0]+180)%360+360)%360-180,Math.max(0,height+offset[1]));}
      return;
    }
    if(moveColumn&&e.key.startsWith('Arrow')&&model){
      e.preventDefault();
      const [x,y]=layers[model.settings.selected??0].origin,step=e.shiftKey?100:10;
      const delta={ArrowLeft:[-step,0],ArrowRight:[step,0],ArrowUp:[0,step],ArrowDown:[0,-step]}[e.key];
      if(delta)moveColumn(x+delta[0],y+delta[1]);
      return;
    }
    const commands={ArrowLeft:()=>orbit(-10,0),ArrowRight:()=>orbit(10,0),ArrowUp:()=>orbit(0,10),ArrowDown:()=>orbit(0,-10),'+':()=>zoomBy(1.15),'=':()=>zoomBy(1.15),'-':()=>zoomBy(1/1.15),Home:fit};
    if (Object.hasOwn(commands,e.key)) {e.preventDefault();commands[e.key]();}
  });
  canvas.style.cursor='grab';
  const observer=new ResizeObserver(queue);
  observer.observe(canvas);
  return {
    visitParts(){
      return layers.map((l,i)=>{
        const mesh=softwareMesh(l,true);
        const positions=new Float32Array(mesh.vertices.length*3);
        mesh.vertices.forEach(([v],j)=>positions.set(v,j*3));
        const index=new Uint32Array(mesh.faces.length*3);
        mesh.faces.forEach((v,j)=>index.set(v,j*3));
        const enter=i===model.settings.selected||(!model.settings.selected&&i===0);
        const eye=enter&&l.rods.length ? height=>{
          const center=[0,0];
          for(const rod of l.rods){
            const t=Math.max(0,Math.min(1,(height-rod.base[2])/(rod.tip[2]-rod.base[2]||1)));
            for(let k=0;k<2;k++)center[k]+=(rod.base[k]+t*(rod.tip[k]-rod.base[k]))/l.rods.length;
          }
          return center;
        }:null;
        return {positions,index,eye,color:'#ce9962',name:'Pierścień '+(i+1),
                rails:mesh.railStart*3,joints:mesh.jointStart*3};
      });
    },
    update(newModel) {
      if(newModel.valid===false)return;
      const next=newModel.layers||[newModel], old=layers;
      const nextLayers=[],nextAssets=[];
      for(const [i,l] of next.entries()){
        const key=JSON.stringify(l.settings);
        if(old[i]?.key===key){nextLayers.push(old[i]);nextAssets.push(assets[i]);continue;}
        const prepared=prepareLayer(l);
        prepared.key=key;nextLayers.push(prepared);
        nextAssets.push(gpu?gpu.upload(prepared):softwareMesh(prepared));
        if(gpu&&assets[i])gpu.release(assets[i]);
      }
      if(gpu)for(let i=next.length;i<assets.length;i++)gpu.release(assets[i]);
      const selectionChanged=model?.settings.selected!==newModel.settings.selected;
      layers=nextLayers;assets=nextAssets;model=newModel;
      const selected=layers[newModel.settings.selected??0];
      if(moveDrag||openingDrag||directDrag)queue();
      else if(old.length!==next.length)fit();
      else if(focusedJoint!==null && selected?.fasteners.length){
        if(selectionChanged)focusConnection();
        else frameConnection(selected.fasteners[Math.min(focusedJoint,selected.fasteners.length-1)],selected);
      }
      else if(!frame||focusedJoint!==null)fit();
      else if(zoom<=1 && layers.some((l,i)=>l!==old[i]))adjustFrame(true);
      queue();
    },
    resetView:fit,focusConnection,
    setDirectEdit(edit,describe){directEdit=edit;describeHit=describe;},
    setSelectColumn(callback){selectColumn=typeof callback==='function'?callback:null;},
    setOpeningEdit(callback){
      dragOpening=typeof callback==='function'?callback:null;
      openingDrag=null;tap=null;directDrag=null;setHover(null);
      if(dragOpening){
        moveColumn=null;moveDrag=null;
        if(pitch>1.17||focusedJoint!==null){focusedJoint=null;pitch=.36;zoom=1;adjustFrame();}
      }
      active.clear();canvas.style.cursor=moveColumn?'move':'grab';queue();
    },
    setColumnMove(callback){
      moveColumn=typeof callback==='function'?callback:null;
      if(moveColumn){dragOpening=null;openingDrag=null;}
      moveDrag=null;tap=null;directDrag=null;setHover(null);active.clear();canvas.style.cursor=moveColumn?'move':'grab';
      if(moveColumn){focusedJoint=null;yaw=0;pitch=Math.PI/2;zoom=1;adjustFrame();}
      queue();
    },
    topView(){focusedJoint=null;yaw=0;pitch=Math.PI/2;zoom=1;adjustFrame();queue();},
    setShowConnections(value){highlightConnections=Boolean(value);queue();},
    dispose() {
      disposed=true;observer.disconnect();abort.abort();cancelAnimationFrame(raf);active.clear();
      if(gpu){assets.forEach(gpu.release);gpu.dispose();}
      canvas.style.touchAction=previousTouch;canvas.style.cursor='';layers=[];assets=[];model=null;pixels=null;depth=null;owners=null;
      if(fallback)fallback.width=fallback.height=1;
      layer.width=layer.height=1;
    }
  };
}
