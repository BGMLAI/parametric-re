function bounds(vertices) {
  const lo=[Infinity,Infinity,Infinity], hi=[-Infinity,-Infinity,-Infinity];
  for (const p of vertices) for (let i=0;i<3;i++) {
    lo[i]=Math.min(lo[i],p[i]); hi[i]=Math.max(hi[i],p[i]);
  }
  return {centre:hi.map((n,i)=>(n+lo[i])/2),extent:hi.map((n,i)=>n-lo[i])};
}
function normalize(vertices,centre,scale){
  const xyz=new Float32Array(vertices.length*3);
  for(const [i,p] of vertices.entries()) for(let j=0;j<3;j++) xyz[i*3+j]=(p[j]-centre[j])*scale;
  return xyz;
}
// Both comparison panels project the same world positions when fitting their cameras.
export function comparisonFrame(source,result) {
  const vertices=source.vertices.concat(result.vertices);
  const {centre,extent}=bounds(vertices),scale=1.85/(Math.hypot(...extent)||1);
  return {centre,scale,positions:normalize(vertices,centre,scale)};
}

// A cut panel can contain several CAD triangles. Draw the perimeter of the
// physical piece; its internal triangulation is invisible on the building.
function panelEdges(mesh) {
  const edges = new Map(), full = mesh.fullCount;
  mesh.faces.forEach((face,i) => {
    const piece = i < full ? -i-1 : mesh.trimIds[i-full];
    for (let k=0;k<3;k++) {
      const a=face[k], b=face[(k+1)%3], key=Math.min(a,b)+','+Math.max(a,b);
      const old=edges.get(key);
      if (old) { if (old.piece === piece) old.internal=true; }
      else edges.set(key,{a,b,piece,internal:false});
    }
  });
  const result=[];
  for(const edge of edges.values()) if(!edge.internal)result.push(edge.a,edge.b);
  return result;
}

export function meshView(canvas, mesh, options={}) {
  const {extent,centre}=bounds(mesh.vertices), frame=options.frame;
  const xyz=normalize(mesh.vertices,frame?.centre??centre,frame?.scale??1.85/(Math.hypot(...extent)||1));
  const framingPositions=frame?.positions??xyz;
  const panels=options.panelFinish === true;
  const color=panels?[.83,.80,.72]:options.source?[.61,.73,.82]:[.53,.77,.64];
  const cutColor=[.84,.48,.25];
  const panelLines=panels?panelEdges(mesh):null;
  let highlightCuts=Boolean(options.highlightCuts);
  const flat=options.flat===true;
  let edgesVisible=options.edges===true;
  let yaw=flat && extent[1]>extent[0]?Math.PI/2:flat?0:options.yaw??-.79;
  let pitch=flat?-Math.PI/2:options.pitch??.61, queued=0, previous=null;
  const gl=canvas.getContext("webgl2",{antialias:true,alpha:false});
  const ctx=gl?null:canvas.getContext("2d");
  const normals=new Float32Array(xyz.length);
  const faceNormals=ctx&&!options.source&&!flat?new Float32Array(mesh.faces.length*3):null;
  if(options.source || faceNormals)for(const [face,[a,b,c]] of mesh.faces.entries()) {
    const i=a*3,j=b*3,k=c*3;
    const ax=xyz[j]-xyz[i],ay=xyz[j+1]-xyz[i+1],az=xyz[j+2]-xyz[i+2];
    const bx=xyz[k]-xyz[i],by=xyz[k+1]-xyz[i+1],bz=xyz[k+2]-xyz[i+2];
    const nx=ay*bz-az*by,ny=az*bx-ax*bz,nz=ax*by-ay*bx;
    if(faceNormals){
      const length=Math.hypot(nx,ny,nz)||1;
      faceNormals.set([nx/length,ny/length,nz/length],face*3);
      continue;
    }
    for(const index of [i,j,k]){
      const sign=(nx*normals[index]+ny*normals[index+1]+nz*normals[index+2])<0?-1:1;
      normals[index]+=nx*sign;normals[index+1]+=ny*sign;normals[index+2]+=nz*sign;
    }
  }
  if(options.source)for(let i=0;i<normals.length;i+=3){
    const r=Math.hypot(normals[i],normals[i+1],normals[i+2])||1;
    normals[i]/=r;normals[i+1]/=r;normals[i+2]/=r;
  }
  let dispose=()=>{}, paint;
  // Frame the actual projected mesh, including long low roofs, in the available
  // canvas. A bounding sphere leaves most of a wide preview empty.
  function framing(w,h) {
    const cy=Math.cos(yaw),sy=Math.sin(yaw),cp=Math.cos(pitch),sp=Math.sin(pitch);
    let minX=Infinity,maxX=-Infinity,minY=Infinity,maxY=-Infinity;
    for(let i=0;i<framingPositions.length;i+=3) {
      const x=framingPositions[i],y=framingPositions[i+1],z=framingPositions[i+2],u=x*cy+y*sy,v=z*cp-(-x*sy+y*cy)*sp;
      minX=Math.min(minX,u);maxX=Math.max(maxX,u);minY=Math.min(minY,v);maxY=Math.max(maxY,v);
    }
    return {u:(maxX+minX)/2,v:(maxY+minY)/2,px:.9*Math.min(w/Math.max(1e-9,maxX-minX),h/Math.max(1e-9,maxY-minY))};
  }
  if(gl){
    const vertex=`#version 300 es
      in vec3 pos; in vec3 normal; out float shade; out vec3 viewPosition; uniform vec2 az; uniform vec2 el; uniform vec2 fit; uniform vec2 centre;
      void main(){float d= -pos.x*az.y+pos.y*az.x;
        float nd=-normal.x*az.y+normal.y*az.x;
        vec3 n=vec3(normal.x*az.x+normal.y*az.y,normal.z*el.x-nd*el.y,nd*el.x+normal.z*el.y);
        shade=abs(dot(n,normalize(vec3(-0.38,0.55,0.75))));
        viewPosition=vec3(pos.x*az.x+pos.y*az.y,pos.z*el.x-d*el.y,d*el.x+pos.z*el.y);
        gl_Position=vec4((viewPosition.xy-centre)*fit,-0.7*viewPosition.z,1.0);}`;
    const fragment=`#version 300 es
      precision highp float; in float shade; in vec3 viewPosition; uniform vec3 color;uniform vec2 finish;
      out vec4 pixel;void main(){
        float illumination=1.0;
        if(finish.x==1.0){illumination=0.54+0.46*shade;}
        if(finish.x==2.0){
          vec3 n=normalize(cross(dFdx(viewPosition),dFdy(viewPosition)));
          illumination=0.54+0.46*abs(dot(n,normalize(vec3(-0.38,0.55,0.75))));
        }
        pixel=vec4(color*illumination,finish.y);}`;
    const shaders=[[gl.VERTEX_SHADER,vertex],[gl.FRAGMENT_SHADER,fragment]].map(([type,source])=>{
      const shader=gl.createShader(type);gl.shaderSource(shader,source);gl.compileShader(shader);return shader;
    });
    const program=gl.createProgram();
    for(const shader of shaders)gl.attachShader(program,shader);
    gl.linkProgram(program);
    if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw Error("Przeglądarka nie mogła uruchomić podglądu 3D.");
    gl.useProgram(program);
    function buffer(target,data){
      const object=gl.createBuffer();gl.bindBuffer(target,object);gl.bufferData(target,data,gl.STATIC_DRAW);return object;
    }
    const positions=buffer(gl.ARRAY_BUFFER,xyz);
    const loc=gl.getAttribLocation(program,"pos");gl.enableVertexAttribArray(loc);gl.vertexAttribPointer(loc,3,gl.FLOAT,false,0,0);
    const normalBuffer=buffer(gl.ARRAY_BUFFER,normals);
    const normalLoc=gl.getAttribLocation(program,"normal");gl.enableVertexAttribArray(normalLoc);gl.vertexAttribPointer(normalLoc,3,gl.FLOAT,false,0,0);
    const tri=new Uint32Array(mesh.faces.length*3);
    const lines=panels?Uint32Array.from(panelLines):new Uint32Array(mesh.faces.length*6);
    mesh.faces.forEach(([a,b,c],i)=>{tri.set([a,b,c],3*i);if(!panels)lines.set([a,b,b,c,c,a],6*i);});
    const faces=buffer(gl.ELEMENT_ARRAY_BUFFER,tri),edges=buffer(gl.ELEMENT_ARRAY_BUFFER,lines);
    const uniforms=Object.fromEntries(["az","el","fit","centre","color","finish"].map(k=>[k,gl.getUniformLocation(program,k)]));
    gl.clearColor(.92,.95,.94,1);gl.enable(gl.DEPTH_TEST);
    paint=(w,h)=>{
      gl.viewport(0,0,w,h);gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);
      gl.uniform2f(uniforms.az,Math.cos(yaw),Math.sin(yaw));gl.uniform2f(uniforms.el,Math.cos(pitch),Math.sin(pitch));
      const {u,v,px}=framing(w,h);
      gl.uniform2f(uniforms.centre,u,v);gl.uniform2f(uniforms.fit,2*px/w,2*px/h);
      gl.enable(gl.POLYGON_OFFSET_FILL);gl.polygonOffset(1,1);
      gl.uniform2f(uniforms.finish,flat?0:options.source?1:2,1);gl.uniform3fv(uniforms.color,color);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,faces);
      if(panels && highlightCuts) {
        const first=mesh.fullCount*3;
        gl.drawElements(gl.TRIANGLES,first,gl.UNSIGNED_INT,0);
        gl.uniform3fv(uniforms.color,cutColor);
        gl.drawElements(gl.TRIANGLES,tri.length-first,gl.UNSIGNED_INT,first*tri.BYTES_PER_ELEMENT);
      }else gl.drawElements(gl.TRIANGLES,tri.length,gl.UNSIGNED_INT,0);
      gl.disable(gl.POLYGON_OFFSET_FILL);
      if(edgesVisible){
        gl.enable(gl.BLEND);gl.blendFunc(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA);
        gl.uniform2f(uniforms.finish,0,panels?(highlightCuts?.32:.14):flat?.22:.21);gl.uniform3f(uniforms.color,.14,.29,.26);
        gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,edges);gl.drawElements(gl.LINES,lines.length,gl.UNSIGNED_INT,0);gl.disable(gl.BLEND);
      }
    };
    dispose=()=>{
      for(const b of [positions,normalBuffer,faces,edges])gl.deleteBuffer(b);
      for(const s of shaders)gl.deleteShader(s);
      gl.deleteProgram(program);gl.getExtension("WEBGL_lose_context")?.loseContext();
    };
  }else if(ctx){
    const order=mesh.faces.map((_,i)=>i), points=new Float64Array(xyz.length);
    const vertexLight=options.source?new Float64Array(mesh.vertices.length):null;
    const fill=(light,tone=color)=>`rgb(${tone[0]*255*light},${tone[1]*255*light},${tone[2]*255*light})`;
    const panelBorder=panelLines && new Set();
    if(panelBorder)for(let i=0;i<panelLines.length;i+=2){
      const a=panelLines[i],b=panelLines[i+1];panelBorder.add(Math.min(a,b)+','+Math.max(a,b));
    }
    paint=(w,h)=>{
      const {u,v,px}=framing(w,h), cy=Math.cos(yaw),sy=Math.sin(yaw),cp=Math.cos(pitch),sp=Math.sin(pitch);
      function lighting(data,i){
        const nx=data[i],ny=data[i+1],nz=data[i+2],nd= -nx*sy+ny*cy;
        return .54+.46*Math.abs(-.38*(nx*cy+ny*sy)+.55*(nz*cp-nd*sp)+.75*(nd*cp+nz*sp))/Math.hypot(.38,.55,.75);
      }
      for(let i=0;i<xyz.length;i+=3){
        const x=xyz[i],y=xyz[i+1],z=xyz[i+2], d= -x*sy+y*cy;
        points[i]=w/2+(x*cy+y*sy-u)*px;points[i+1]=h/2-(z*cp-d*sp-v)*px;points[i+2]=d*cp+z*sp;
        if(vertexLight)vertexLight[i/3]=lighting(normals,i);
      }
      const depths=mesh.faces.map(f=>points[3*f[0]+2]+points[3*f[1]+2]+points[3*f[2]+2]);
      order.sort((a,b)=>depths[a]-depths[b]);
      ctx.fillStyle="#ebf3ef";ctx.fillRect(0,0,w,h);
      ctx.lineWidth=Math.max(0.55,Math.min(2,devicePixelRatio));
      for(const id of order){
        const [a,b,c]=mesh.faces[id];
        ctx.fillStyle=fill(faceNormals?lighting(faceNormals,3*id):1,panels&&highlightCuts&&id>=mesh.fullCount?cutColor:color);
        if(vertexLight){
          const la=vertexLight[a],lb=vertexLight[b],lc=vertexLight[c];
          const x=points[3*a],y=points[3*a+1],dx=points[3*b]-x,dy=points[3*b+1]-y,ex=points[3*c]-x,ey=points[3*c+1]-y;
          const det=dx*ey-dy*ex;
          ctx.fillStyle=fill((la+lb+lc)/3);
          if(Math.abs(det)>4 && Math.max(la,lb,lc)-Math.min(la,lb,lc)>.015){
            // Interpolate the light on the source surface through its three vertices.
            const gx=((lb-la)*ey-(lc-la)*dy)/det,gy=(dx*(lc-la)-ex*(lb-la))/det;
            const square=gx*gx+gy*gy,min=Math.min(la,lb,lc),max=Math.max(la,lb,lc);
            const gradient=ctx.createLinearGradient(x+gx*(min-la)/square,y+gy*(min-la)/square,x+gx*(max-la)/square,y+gy*(max-la)/square);
            gradient.addColorStop(0,fill(min));gradient.addColorStop(1,fill(max));ctx.fillStyle=gradient;
          }
        }
        ctx.strokeStyle=edgesVisible&&!panels?(flat?"rgba(36,74,66,.22)":"rgba(36,74,66,.25)"):ctx.fillStyle;
        ctx.beginPath();ctx.moveTo(points[3*a],points[3*a+1]);
        ctx.lineTo(points[3*b],points[3*b+1]);ctx.lineTo(points[3*c],points[3*c+1]);ctx.closePath();ctx.fill();ctx.stroke();
        if(panels && edgesVisible){
          ctx.strokeStyle=highlightCuts?"rgba(36,58,56,.32)":"rgba(36,58,56,.14)";ctx.beginPath();
          const face=mesh.faces[id];
          for(let k=0;k<3;k++){
            const start=face[k],end=face[(k+1)%3];
            if(!panelBorder.has(Math.min(start,end)+','+Math.max(start,end)))continue;
            ctx.moveTo(points[start*3],points[start*3+1]);ctx.lineTo(points[end*3],points[end*3+1]);
          }
          ctx.stroke();
        }
      }
    };
  }else throw Error("Przeglądarka nie udostępnia płótna do wyświetlenia siatki.");
  function update(){
    if(queued)return;
    queued=requestAnimationFrame(()=>{
      queued=0;
      const r=canvas.getBoundingClientRect(),ratio=Math.min(devicePixelRatio||1,2);
      const w=Math.max(1,Math.round(r.width*ratio)),h=Math.max(1,Math.round(r.height*ratio));
      if(canvas.width!==w)canvas.width=w;if(canvas.height!==h)canvas.height=h;
      paint(w,h);
    });
  }
  const events=new AbortController();
  const listen=(name,fn)=>canvas.addEventListener(name,fn,{signal:events.signal});
  function setAngles(a,b){yaw=a;pitch=Math.max(-1.55,Math.min(1.55,b));update();}
  const rotate=(a,b)=>{if(flat)return;setAngles(yaw+a,pitch+b);options.onRotate?.(yaw,pitch);};
  listen("pointerdown",e=>{if(previous)return;previous=[e.pointerId,e.clientX,e.clientY];canvas.setPointerCapture(e.pointerId);});
  listen("pointermove",e=>{
    if(!previous||e.pointerId!==previous[0])return;
    rotate((e.clientX-previous[1])*.01,(e.clientY-previous[2])*.01);previous=[e.pointerId,e.clientX,e.clientY];
  });
  listen("lostpointercapture",()=>{previous=null;});
  listen("keydown",e=>{
    const movement={ArrowLeft:[-.15,0],ArrowRight:[.15,0],ArrowUp:[0,.15],ArrowDown:[0,-.15]}[e.key];
    if(movement){e.preventDefault();rotate(...movement);}
  });
  const resize=new ResizeObserver(update);resize.observe(canvas);update();
  return {extent, rotate, setAngles, viewAngles:()=>({yaw,pitch}),setEdges(visible){edgesVisible=visible;update();},setHighlightCuts(visible){highlightCuts=visible;update();},
    destroy(){events.abort();resize.disconnect();cancelAnimationFrame(queued);dispose();}};
}
