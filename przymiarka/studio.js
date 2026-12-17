(() => {
'use strict'
const $ = id => document.getElementById(id)
const canvas=$('photo'), ctx=canvas.getContext('2d'), bg=document.createElement('canvas')
const models=[
 ['dwie-bryly','Dwie pochylone bryły'],['kamyk','Kamyk'],['between-waves','Between Waves'],
 ['szklarnia','Szklarnia ogrodowa'],['restauracja','Pod sklepieniem']
]
const chosen=new URLSearchParams(location.search).get('projekt')
let selected=Math.max(0,models.findIndex(([key])=>key===chosen)), image=null, frame=0, photoToken=0
let x=.5,y=.755, show=true, drag=null
const sliders=['angle','size','light','shadow']
const notice=(text,bad=false)=>{$('status').textContent=text;$('status').classList.toggle('error',bad)}
const clamp=(n,lo,hi)=>Math.min(Math.max(n,lo),hi)
function demo(){
 bg.width=1600;bg.height=1100
 const c=bg.getContext('2d')
 const sky=c.createLinearGradient(0,0,0,790)
 sky.addColorStop(0,'#a5c1ce');sky.addColorStop(.8,'#fae8cd');sky.addColorStop(1,'#ead2a3')
 c.fillStyle=sky;c.fillRect(0,0,1600,1100)
 c.fillStyle='#fffae5';c.beginPath();c.arc(1190,254,83,0,2*Math.PI);c.fill()
 let seed=492
 function next(){seed=seed*16807%2147483647;return seed/2147483647}
 for(let i=0;i<4;i++){
   c.beginPath();c.moveTo(0,1100)
   for(let j=0;j<=1600;j+=2){
    let h=420+i*73+Math.sin(j*.004+i*2)*89+28*Math.cos(j*.009+i)+Math.sin(j*.021)*9-next()*(3+i*4)
    c.lineTo(j,h)
   }
   c.lineTo(1600,1100);c.fillStyle=['#b5bfb3','#909f91','#667f72','#405a4f'][i];c.fill()
 }
 const land=c.createLinearGradient(0,600,0,1100)
 land.addColorStop(0,'#aab78e');land.addColorStop(1,'#65734d')
 c.fillStyle=land;c.beginPath();c.moveTo(0,625);c.bezierCurveTo(520,645,880,762,1600,618);c.lineTo(1600,1100);c.lineTo(0,1100);c.fill()
 for(let i=0;i<17000;i++){let px=next()*1600,py=705+next()*395;c.fillStyle=next()>.5?'#ffffff22':'#293d231a';c.fillRect(px,py,next()*8,.6+next()*1.7)}
 for(let i=0;i<23;i++){
    let left=i<12,px=left?next()*215:1430+next()*190,py=640+next()*117,h=90+next()*230
    c.fillStyle=i%3?'#344d41':'#293e38';c.fillRect(px-3,py-h,6,h)
    for(let j=0;j<5;j++){let w=h*(.06+j*.022);c.beginPath();c.moveTo(px,py-h*(1-j*.135));c.lineTo(px-w,py-h*(.67-j*.135));c.lineTo(px+w,py-h*(.67-j*.135));c.fill()}
 }
}
function draw(){
 if(canvas.width!==bg.width||canvas.height!==bg.height){canvas.width=bg.width;canvas.height=bg.height}
 const W=canvas.width,H=canvas.height
 ctx.drawImage(bg,0,0)
 if(!image||!show)return
 const factor=Math.min(W/image.naturalWidth,H*.94/image.naturalHeight)*Number($('size').value)/100
 const w=image.naturalWidth*factor,h=image.naturalHeight*factor,X=x*W,Y=y*H
 ctx.save();ctx.translate(X,Y-h*.042)
 ctx.scale(w*.58,h*.17)
 let shade=ctx.createRadialGradient(0,0,0,0,0,1)
 shade.addColorStop(0,'rgba(15,21,21,.96)');shade.addColorStop(.54,'rgba(15,21,21,.68)');shade.addColorStop(1,'rgba(15,21,21,0)')
 ctx.globalAlpha=Number($('shadow').value)/100;ctx.fillStyle=shade;ctx.fillRect(-1,-1,2,2);ctx.restore()
 ctx.save();ctx.filter='brightness('+$('light').value+'%)';ctx.drawImage(image,X-w/2,Y-h,w,h);ctx.restore()
}
function visible(v){
 show=v;$('compare').textContent=v?'Pokaż tło':'Pokaż budynek'
 $('compare').setAttribute('aria-pressed',String(!v));$('save').disabled=!image||!v;draw()
}
function values(){
 for(const id of sliders)$(id).parentNode.querySelector('output').textContent=(id==='angle'?Number($(id).value)*30+'°':$(id).value+'%')
}
async function render(){
 const id=++frame,[key,name]=models[selected],a=Number($('angle').value)
 image=null;visible(true);values()
 $('project').textContent=name;$('view').textContent=String(a+1).padStart(2,'0')+' z 12'
 $('link').href='../modele/'+key+'/'
 Array.from($('models').children).forEach((el,i)=>el.setAttribute('aria-pressed',String(selected===i)))
 const img=new Image()
 img.src='widoki/'+key+'-'+a+'.webp?v=a5133af22f'
 try{await img.decode()}catch{if(id===frame)notice('Nie udało się otworzyć widoku. Wybierz inny projekt lub kąt.',true);return}
 if(id!==frame)return
 image=img;visible(true)
}
function home(){
 x=.5;y=.755;drag=null
 sliders.forEach(id=>$(id).value=$(id).defaultValue)
 render()
}
function clear(){
 ++photoToken;demo();$('file').value='';$('clear').hidden=true;$('tag').textContent='Tło przykładowe'
 $('upload').textContent='＋  Wybierz zdjęcie działki';notice('Zdjęcie zostaje na Twoim urządzeniu. Możesz je też przeciągnąć na podgląd.');home()
}
async function photo(file){
 if(!file)return
 const id=++photoToken
 if(!/^image\/(jpeg|png|webp|avif)$/.test(file.type)){notice('Wybierz zdjęcie w formacie JPG, PNG, WebP lub AVIF.',true);return}
 if(file.size>35*1024*1024){notice('Wybierz zdjęcie o wielkości do 35 MB.',true);return}
 const src=URL.createObjectURL(file),img=new Image()
 try{
   img.src=src;await img.decode()
   if(id!==photoToken)return
   const scale=Math.min(1,2560/Math.max(img.naturalWidth,img.naturalHeight))
   if(Math.min(img.naturalWidth,img.naturalHeight)*scale<60)throw Error()
   bg.width=Math.round(img.naturalWidth*scale);bg.height=Math.round(img.naturalHeight*scale)
   bg.getContext('2d').drawImage(img,0,0,bg.width,bg.height)
   $('clear').hidden=false;$('tag').textContent='Twoja działka'
   $('upload').textContent='Zmień zdjęcie';notice('Przeciągnij budynek palcem lub myszą. Strzałkami dopracujesz położenie.')
   x=.5;y=.76;visible(true)
 }catch{if(id===photoToken)notice('Nie udało się odczytać obrazu. Spróbuj innego zdjęcia JPG lub PNG.',true)}
 finally{URL.revokeObjectURL(src)}
}
for(const [i,[key,name]]of models.entries()){
 const b=document.createElement('button'),pic=new Image()
 b.type='button';b.title=name;b.setAttribute('aria-label',name)
 pic.alt='';pic.src='../modele/'+key+'/widok.webp?v=a5133af22f';b.append(pic)
 b.onclick=()=>{selected=i;$('angle').value=0;render()}
 $('models').append(b)
}
$('upload').onclick=()=>$('file').click()
$('file').onchange=e=>{photo(e.target.files[0]);e.target.value=''}
$('clear').onclick=clear;$('reset').onclick=home
$('compare').onclick=()=>visible(!show)
for(const name of ['dragenter','dragover','dragleave','drop'])$('drop').addEventListener(name,e=>{
 e.preventDefault();$('drop').classList.toggle('over',name==='dragenter'||name==='dragover')
 if(name==='drop')photo(e.dataTransfer.files[0])
})
function coords(e){
 const r=canvas.getBoundingClientRect(),s=Math.min(r.width/canvas.width,r.height/canvas.height)
 return [((e.clientX-r.left)-r.width/2)/(canvas.width*s)+.5,((e.clientY-r.top)-r.height/2)/(canvas.height*s)+.5]
}
canvas.onpointerdown=e=>{
 if(!e.isPrimary||!show)return
 const [a,b]=coords(e);if(a<0||a>1||b<0||b>1)return
 canvas.setPointerCapture(e.pointerId);drag=[a-x,b-y];canvas.style.cursor='grabbing'
}
canvas.onpointermove=e=>{
 if(!drag||!canvas.hasPointerCapture(e.pointerId))return
 const [a,b]=coords(e)
 x=clamp(a-drag[0],0,1);y=clamp(b-drag[1],.02,1);draw()
}
canvas.onlostpointercapture=()=>{drag=null;canvas.style.cursor='grab'}
canvas.onkeydown=e=>{
 let v={ArrowUp:[0,-1],ArrowDown:[0,1],ArrowLeft:[-1,0],ArrowRight:[1,0]}[e.key]
 if(!v)return
 e.preventDefault();let d=e.shiftKey?.05:.005
 x=clamp(x+d*v[0],0,1);y=clamp(y+d*v[1],.02,1);visible(true)
}
for(const id of sliders)$(id).oninput=()=>{values();if(id==='angle')render();else visible(true)}
$('save').onclick=()=>{
 if(!image||!show)return
 const name='parametric-re-'+models[selected][0]+'.png'
 canvas.toBlob(blob=>{
    if(!blob){notice('Zapis obrazu nie powiódł się.',true);return}
    const link=document.createElement('a'),address=URL.createObjectURL(blob)
    link.href=address;link.download=name;link.click();setTimeout(()=>URL.revokeObjectURL(address),30000)
 },'image/png')
}
clear()
})()
