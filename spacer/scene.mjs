import * as T from './engine.js'
const css=document.createElement('link')
css.rel='stylesheet';css.href=new URL('./view.css',import.meta.url);document.head.append(css)
const rad=Math.PI/180
const slider=(id,label,min,max,value,step=.1)=>`<label>${label}<output id="${id}Val"></output><input id="${id}" type="range" min="${min}" max="${max}" step="${step}" value="${value}"></label>`
function building(parts,scale){
  const group=new T.Group()
  group.name='Projekt'
  for(const {positions,index,color,matrix,name,rails,joints} of parts){
    const g=new T.BufferGeometry()
    g.setAttribute('position',new T.Float32BufferAttribute(positions,3))
    if(index)g.setIndex(Array.from(index))
    if(matrix)g.applyMatrix4(new T.Matrix4().fromArray(matrix))
    g.rotateX(-Math.PI/2);g.scale(scale,scale,scale);g.computeVertexNormals()
    const mat=(color)=>new T.MeshStandardMaterial({color,side:T.DoubleSide,roughness:.8,flatShading:true})
    let materials=mat(color||'#d4baa0')
    if(rails!=null){
      materials=[materials,mat('#647973'),mat('#865234')]
      g.addGroup(0,rails,0);g.addGroup(rails,joints-rails,1);g.addGroup(joints,index.length-joints,2)
    }
    const mesh=new T.Mesh(g,materials)
    mesh.name=name;mesh.castShadow=mesh.receiveShadow=true;group.add(mesh)
  }
  const box=new T.Box3().setFromObject(group),size=box.getSize(new T.Vector3())
  if(box.isEmpty()||!Number.isFinite(size.length())||!size.length())throw Error('Brak geometrii do pokazania.')
  const center=box.getCenter(new T.Vector3())
  for(const mesh of group.children)mesh.position.set(-center.x,-box.min.y,-center.z)
  return {group,size}
}
export function visit(parts,scale,name){
  const {group,size}=building(parts,scale)
  const span=Math.max(.4,size.length()),start=Math.max(2,Math.round(span*1.25))
  const renderer=new T.WebGLRenderer({antialias:true,preserveDrawingBuffer:true})
  const dlg=document.createElement('dialog')
  dlg.className='tour';dlg.setAttribute('aria-label','Spacer po projekcie')
  dlg.innerHTML=`<div class="layout"><div class="stage3">
  <button class="exit3" id="exit3">← Wróć do edycji</button><div class="notice3" role="status"></div>
  <div class="pad3" hidden><button data-key="w" aria-label="Naprzód">↑</button><button data-key="a" aria-label="W lewo">←</button><button data-key="s" aria-label="Do tyłu">↓</button><button data-key="d" aria-label="W prawo">→</button></div>
  <button class="camera3 primary" id="shot">Zrób zdjęcie</button></div>
  <aside><small>PARAMETRIC.RE &nbsp; / &nbsp; SPACER 3D</small><h2></h2>
  <p id="dim"></p>
  <div class="row3"><button id="outside">Obejdź</button><button id="inside">Wejdź do środka</button></div>
  <p id="help3"></p>
  <details open><summary>Działka z dwóch zdjęć · beta</summary>
  <p>Zrób poziome zdjęcie na wprost. Przesuń aparat w prawo o około 50 cm, bez obracania i zmiany powiększenia. Zrób drugie zdjęcie. Wybierz tę samą rozdzielczość.</p>
  <label>1. Lewe zdjęcie<input id="left3" type="file" accept="image/*"></label>
  <label>2. Prawe zdjęcie<input id="right3" type="file" accept="image/*"></label>
  <label>Przesunięcie (cm)<input type="number" id="base3" min="5" max="300" step="any" value="50"></label>
  <label>Wysokość aparatu (m)<input type="number" id="eye3" min=".2" max="5" step="any" value="1.6"></label>
  <label>Poziomy kąt widzenia (°)<input type="number" id="fov3" min="25" max="110" step="any" value="70"></label>
  <div class="row3"><button class="primary" id="make3">Odtwórz teren 3D</button><button id="origin3" hidden>Kadr aparatu</button><button id="clear3" hidden>Usuń teren</button></div>
  <p id="outcome3" aria-live="polite">Obliczenia na urządzeniu. Głębia jest przybliżona. Poza wspólnym kadrem i w miejscach bez szczegółów zostaną luki. Zielona płaszczyzna przed obliczeniem to pomocniczy grunt.</p></details>
  ${slider('turn3','Obrót bryły',-180,180,0,1)}
  ${slider('side3','W prawo / w lewo',-Math.max(30,start),Math.max(30,start),0)}
  ${slider('depth3','Odległość od aparatu',.1,Math.max(60,start*3),start)}
  ${slider('elev3','Poziom podstawy',-5,5,0,.05)}
  ${slider('look3','Wysokość oczu',.05,Math.max(3,Math.ceil(size.y)),1.6,.05)}
  <div class="row3"><button id="glb3">Pobierz scenę 3D (.glb)</button></div>
  <p>Widok zawiera elementy z edytora. Przy otwartym dachu, ścianie lub samym pierścieniu kamera może stać na zewnątrz. Możesz przejść przez ściany. Po powrocie do edycji dodaj zdjęcia ponownie.</p>
  </aside></div>`
  const $=s=>dlg.querySelector(s),stage=$('.stage3'),canvas=renderer.domElement
  const get=id=>Number($('#'+id).value)
  $('h2').textContent=name
  $('#dim').textContent=[size.x,size.z,size.y].map(v=>v.toLocaleString('pl',{maximumFractionDigits:3})).join(' × ')+' m · szerokość, głębokość, wysokość'
  canvas.tabIndex=0;canvas.setAttribute('aria-label','Widok 3D');stage.append(canvas)
  document.body.append(dlg);dlg.showModal()
  const scene=new T.Scene(),project=new T.Group(),camera=new T.PerspectiveCamera(54,1,.005,Math.max(600,span*12))
  const controls=new T.OrbitControls(camera,canvas)
  renderer.setPixelRatio(Math.min(2,devicePixelRatio))
  scene.background=new T.Color('#dcebef')
  scene.fog=new T.Fog(0xdcebef,Math.max(60,span*3),Math.max(155,span*8))
  const sun=new T.DirectionalLight('#fff1dd',2.2)
  sun.position.set(span,span*1.7,span*.7)
  const ground=new T.Mesh(new T.PlaneGeometry(800,800),new T.MeshStandardMaterial({color:'#adbfa3',side:T.DoubleSide}))
  ground.rotation.x=-Math.PI/2;ground.position.y=-.018
  const grid=new T.GridHelper(120,120,0x829881,0x99ac93)
  grid.position.y=-.012
  renderer.shadowMap.enabled=true;sun.castShadow=true;ground.receiveShadow=true
  sun.shadow.mapSize.set(1024,1024);sun.shadow.normalBias=.012
  Object.assign(sun.shadow.camera,{top:span,bottom:-span,left:-span,right:span,far:span*5})
  sun.shadow.camera.updateProjectionMatrix()
  project.add(group);scene.add(project,ground,grid,sun,new T.HemisphereLight('#fffaff','#c5c6b8',1.85))
  let walk=false,drag,frame,last=0,terrain,worker,busy=false,origin,noticeTimer
  const keys=new Set(),abort=new AbortController()
  function note(msg){clearTimeout(noticeTimer);$('.notice3').textContent=msg;noticeTimer=setTimeout(()=>$('.notice3').textContent='',4700)}
  function draw(){renderer.render(scene,camera)}
  function resize(){
    camera.aspect=stage.clientWidth/Math.max(1,stage.clientHeight)
    camera.updateProjectionMatrix();renderer.setSize(stage.clientWidth,stage.clientHeight,false);draw()
  }
  const observer=new ResizeObserver(resize);observer.observe(stage);resize()
  function position(){
    const prev=group.position.clone()
    group.position.set(get('side3'),get('elev3'),start-get('depth3'))
    group.rotation.y=get('turn3')*rad
    const delta=group.position.clone().sub(prev)
    if(!origin){controls.target.add(delta);camera.position.add(delta)}
    sun.target.position.copy(group.position);sun.target.updateMatrixWorld()
    sun.position.copy(group.position).add(new T.Vector3(span,span*1.7,span*.7))
    for(const id of ['turn3','side3','depth3','elev3','look3'])$('#'+id+'Val').textContent=get(id)+(id==='turn3'?'°':' m')
    draw()
  }
  function mode(on){
    walk=on;origin=false;keys.clear();drag=null
    controls.enabled=!walk;$('.pad3').hidden=!walk
    $('#inside').setAttribute('aria-pressed',String(on));$('#outside').setAttribute('aria-pressed',String(!on))
    $('#help3').textContent=walk?'Rozglądaj się przeciągając. Poruszaj się strzałkami, klawiszami WASD lub przyciskami na ekranie.':'Przeciągnij, aby obrócić widok. Zbliż dwoma palcami lub kółkiem myszy.'
    camera.fov=walk?72:54;camera.updateProjectionMatrix()
    canvas.focus({preventScroll:true})
  }
  function outside(){
    mode(false)
    controls.target.copy(group.position);controls.target.y+=size.y*.4
    camera.position.copy(controls.target).add(new T.Vector3(.55,.36,.95).normalize().multiplyScalar(span*1.12/Math.min(1,camera.aspect)))
    controls.update();draw()
  }
  function inside(){
    mode(true)
    const h=Math.min(get('look3'),Math.max(.05,size.y*.54))
    $('#look3').value=h
    camera.position.copy(group.position);camera.position.y+=get('look3')
    const ring=parts.find(p=>p.eye)
    if(ring){
      const offset=group.children[parts.indexOf(ring)].position
      const [x,y]=ring.eye((get('look3')-offset.y)/scale)
      camera.position.copy(group.localToWorld(new T.Vector3(x*scale+offset.x,get('look3'),-y*scale+offset.z)))
    }
    // Look down the open axis instead of starting against the nearest wall.
    const ray=new T.Raycaster(),dir=new T.Vector3(),limit=span*.52
    group.updateMatrixWorld(true)
    const depths=Array.from({length:24},(_,i)=>{
      const a=i*Math.PI/12
      ray.set(camera.position,dir.set(-Math.sin(a),0,-Math.cos(a)))
      return Math.min(limit,ray.intersectObject(group,true)[0]?.distance??limit)
    })
    let best=-Infinity,yaw=0
    depths.forEach((v,i)=>{
      const score=v+.45*(depths[(i+23)%24]+depths[(i+1)%24])-.2*(depths[(i+20)%24]+depths[(i+4)%24])
      if(score>best){best=score;yaw=i*Math.PI/12}
    })
    if(ring&&parts.length>1){
      const offset=camera.position.clone().sub(group.position)
      if(Math.hypot(offset.x,offset.z)>.1)yaw=Math.atan2(offset.x,offset.z)
    }
    camera.rotation.order='YXZ';camera.rotation.set(.08,yaw,0)
    position()
    if(size.y<1.6)note('Niski model. Obniżono kamerę do wysokości obiektu.')
  }
  controls.addEventListener('change',draw)
  controls.addEventListener('start',()=>origin=false)
  $('#inside').onclick=inside;$('#outside').onclick=outside
  dlg.oninput=e=>{
    if(e.target.type!=='range')return
    if(e.target.id==='look3'&&walk)camera.position.y=group.position.y+get('look3')
    position()
  }
  position();outside()
  function step(now){
    const dt=Math.min(.08,(now-last)/1000);last=now
    if(!keys.size||!walk){frame=null;return}
    const speed=Math.min(3,Math.max(.25,span*.24))*dt,yaw=camera.rotation.y
    const f=Number(keys.has('w'))-Number(keys.has('s')),s=Number(keys.has('d'))-Number(keys.has('a'))
    camera.position.x+=speed*(Math.cos(yaw)*s-Math.sin(yaw)*f)
    camera.position.z-=speed*(Math.sin(yaw)*s+Math.cos(yaw)*f)
    draw();frame=requestAnimationFrame(step)
  }
  function move(k){if(!walk)return;keys.add(k);if(!frame){last=performance.now();frame=requestAnimationFrame(step)}}
  const key=e=>({ArrowUp:'w',ArrowDown:'s',ArrowLeft:'a',ArrowRight:'d'})[e.key]||e.key.toLowerCase()
  dlg.onkeydown=e=>{
    if(!walk||e.target.tagName==='INPUT'||e.ctrlKey||e.altKey||e.metaKey||!['w','a','s','d'].includes(key(e)))return
    e.preventDefault();move(key(e))
  }
  dlg.onkeyup=e=>keys.delete(key(e))
  window.addEventListener('blur',()=>keys.clear(),{signal:abort.signal})
  for(const b of dlg.querySelectorAll('[data-key]')){
    b.onpointerdown=e=>{b.setPointerCapture(e.pointerId);move(b.dataset.key)}
    b.onlostpointercapture=()=>keys.delete(b.dataset.key)
    b.onclick=e=>{if(!e.detail){move(b.dataset.key);setTimeout(()=>keys.delete(b.dataset.key),160)}}
  }
  canvas.onpointerdown=e=>{if(walk){canvas.setPointerCapture(e.pointerId);drag=e}}
  canvas.onlostpointercapture=()=>drag=null
  canvas.onpointermove=e=>{
    if(!walk||drag?.pointerId!==e.pointerId)return
    camera.rotation.y-=(e.clientX-drag.clientX)*.006
    camera.rotation.x=Math.max(-1.54,Math.min(1.54,camera.rotation.x-(e.clientY-drag.clientY)*.006))
    drag=e;draw()
  }

  function download(blob,file){
    if(!blob){note('Nie udało się zapisać obrazu.');return}
    const a=document.createElement('a')
    a.href=URL.createObjectURL(blob);a.download=file;a.click()
    setTimeout(()=>URL.revokeObjectURL(a.href),30000)
  }
  $('#shot').onclick=()=>{
    grid.visible=false;draw()
    canvas.toBlob(b=>download(b,walk?'wnetrze.png':'projekt.png'))
    grid.visible=!terrain;draw()
  }
  $('#glb3').onclick=async()=>{
    $('#glb3').disabled=true
    try{
      const data=await new T.GLTFExporter().parseAsync(project,{binary:true})
      download(new Blob([data],{type:'model/gltf-binary'}),'parametric.glb')
    }catch{note('Nie udało się zapisać modelu.')}
    finally{$('#glb3').disabled=false}
  }
  function dispose(obj){
    obj.traverse(m=>{
      m.geometry?.dispose()
      if(m.material)for(const mat of [m.material].flat()){mat.map?.dispose();mat.dispose()}
    })
  }
  function clear(){
    if(terrain){project.remove(terrain);dispose(terrain);terrain=null;ground.visible=true}
    grid.visible=true;$('#origin3').hidden=$('#clear3').hidden=true
  }
  $('#clear3').onclick=()=>{
    clear();outside()
    $('#left3').value=$('#right3').value='';$('#outcome3').textContent='Usunięto zdjęcia i model terenu.'
  }
  function stereo(data){
    return new Promise((ok,no)=>{
      worker=new Worker(new URL('./stereo.mjs',import.meta.url),{type:'module'})
      worker.onmessage=e=>e.data.error?no(Error(e.data.error)):ok(e.data)
      worker.onerror=()=>no(Error('Nie udało się uruchomić rekonstrukcji.'))
      worker.postMessage(data)
    })
  }
  async function photo(file){
    const bitmap=await createImageBitmap(file)
    const texture=document.createElement('canvas')
    texture.width=Math.min(bitmap.width,2048)
    texture.height=Math.round(bitmap.height*texture.width/bitmap.width)
    if(texture.height>texture.width*1.6||texture.height<texture.width*.32||texture.width<320){
      bitmap.close();throw Error('Użyj zwykłych kadrów o szerokości co najmniej 320 pikseli.')
    }
    texture.getContext('2d').drawImage(bitmap,0,0,texture.width,texture.height);bitmap.close()
    const c=document.createElement('canvas'),w=c.width=420,h=c.height=Math.round(texture.height*w/texture.width)
    const ctx=c.getContext('2d');ctx.drawImage(texture,0,0,w,h)
    const rgba=ctx.getImageData(0,0,w,h).data
    const gray=Uint8Array.from({length:w*h},(_,i)=>(rgba[4*i]+2*rgba[4*i+1]+rgba[4*i+2])/4)
    return {gray,w,h,texture}
  }
  $('#make3').onclick=async()=>{
    if(busy)return
    const a=$('#left3').files[0],b=$('#right3').files[0],msg=$('#outcome3')
    if(!a||!b){msg.textContent='Wybierz osobno lewe i prawe zdjęcie.';return}
    for(const input of dlg.querySelectorAll('input[type=number]')){
      if(!input.value||!input.reportValidity()){msg.textContent='Sprawdź dane aparatu.';return}
    }
    const base=get('base3')/100,height=get('eye3'),fov=get('fov3')
    busy=true;$('#make3').disabled=true
    msg.textContent='Szukam wspólnych punktów na obu zdjęciach…'
    try{
      const {gray,w,h,texture}=await photo(a),right=await photo(b)
      if(!dlg.open)return
      if(right.h!==h)throw Error('Proporcje zdjęć są różne. Wybierz dwa kadry z tego samego aparatu.')
      const {pos,uv,faces}=await stereo([gray,right.gray,w,h,base,fov,height])
      if(!dlg.open)return
      const geo=new T.BufferGeometry()
      geo.setAttribute('position',new T.Float32BufferAttribute(pos,3))
      geo.setAttribute('uv',new T.Float32BufferAttribute(uv,2));geo.setIndex(faces)
      const map=new T.CanvasTexture(texture);map.colorSpace=T.SRGBColorSpace
      clear()
      terrain=new T.Mesh(geo,new T.MeshBasicMaterial({map,side:T.DoubleSide}))
      terrain.name='Fragment działki z pary zdjęć';terrain.position.z=start;project.add(terrain)
      grid.visible=false;ground.visible=false
      $('#origin3').hidden=$('#clear3').hidden=false
      $('#origin3').onclick=()=>{
        mode(false);origin=true
        camera.fov=2*Math.atan(Math.tan(fov*rad/2)/camera.aspect)/rad;camera.updateProjectionMatrix()
        camera.position.set(0,height,start);controls.target.set(0,height,0)
        controls.update();draw()
      }
      $('#origin3').click()
      msg.textContent='Teren · '+(faces.length/3).toLocaleString('pl')+' trójkątów. Ustaw odległość i obrót. Model jest częściowy, z lukami poza dopasowaniem. Plik GLB zawiera zdjęcie.'
    }catch(e){msg.textContent=(terrain?'Zachowano poprzedni teren. ':'')+(e.name==='InvalidStateError'?'Nie udało się odczytać zdjęcia. Wybierz JPEG lub PNG.':e.message)}
    finally{worker?.terminate();worker=null;busy=false;$('#make3').disabled=false}
  }
  $('#exit3').onclick=()=>dlg.close()
  dlg.onclose=()=>{
    observer.disconnect();worker?.terminate();abort.abort();cancelAnimationFrame(frame);clearTimeout(noticeTimer)
    controls.dispose();dispose(scene);sun.shadow.dispose();renderer.dispose();renderer.forceContextLoss();dlg.remove()
  }
}
