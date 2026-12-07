export {buildingSurface} from './trzy-czesci.mjs';

export const presets={
  'pawilon-z-dziedzincem':{title:'Pawilon z otwartym dziedzińcem',width:9600,length:7800,height:3300,opening:2100,color:'#9ea6a4',accent:'#a2b4ac'},
  'hala-pilasta':{title:'Hala z trzema zębami dachu',width:10200,length:6200,height:5000,opening:3150,color:'#95a4aa',accent:'#aab7bd'}
};

const lerp=(a,b,t)=>a+(b-a)*t;
const divisions=(length)=>Math.max(1,Math.round(length/600));
function knots(bounds,counts){
  const values=[bounds[0]];
  for(let i=0;i<bounds.length-1;i++){
    const count=counts?.[i]??divisions(bounds[i+1]-bounds[i]);
    for(let j=1;j<=count;j++)values.push(lerp(bounds[i],bounds[i+1],j/count));
  }
  return values;
}
function registers(){
  const vertices=[], faces=[],faceMeta=[],ids=new Map();
  function id(p){
    const c=p.map(x=>Math.round(x*100000)/100000),k=c.join('/');
    if(!ids.has(k)){ ids.set(k,vertices.length);vertices.push(c); }
    return ids.get(k);
  }
  function field(group,row,column,points,reverse=false){
    const corners=points.map(id),[a,b,c,d]=corners;
    for(const [half,tri] of [[0,[a,b,c]],[1,[a,c,d]]]){
      if(new Set(tri).size!==3)throw Error('Zdegenerowane pole '+group);
      faces.push(reverse?tri.reverse():tri);faceMeta.push({group,row,column,half,corners});
    }
  }
  return {vertices,faces,faceMeta,field};
}
function wall(field,group,foot,top,doorWidth,doorH,reverse=false,heightReference=Math.max(...top.map(p=>p[2]))){
  const lower=knots([0,doorH]),n=lower.length-1,above=divisions(heightReference-doorH);
  const get=(r,j)=>[...foot[j],r<=n?lower[r]:lerp(doorH,top[j][2],(r-n)/above)];
  for(let r=0;r<n+above;r++)for(let j=0;j<foot.length-1;j++){
    if(doorWidth && r<n && Math.abs((foot[j][0]+foot[j+1][0])/2)<doorWidth/2)continue;
    field(group,r,j,[get(r,j),get(r,j+1),get(r+1,j+1),get(r+1,j)],reverse);
  }
}
function courtyard(state,model){
  const {width:w,length:l,height:h,opening:o}=state;
  const innerW=.46*w,innerL=.44*l,eave=h*.76,doorH=Math.min(2250,eave*.86);
  if(o>innerW*.8)throw Error('Wejście musi zmieścić się w wewnętrznej ścianie dziedzińca (maks. 36,8% szerokości budynku).');
  // Same topology on both rings; the portals have the same physical width.
  const doorXs=W=>[-W/2,-o/2,o/2,W/2],out=doorXs(w);
  const counts=out.slice(1).map((v,i)=>divisions(v-out[i]));
  const xs0=knots(out,counts),xs1=knots(doorXs(innerW),counts),ys0=knots([-l/2,l/2]),ys1=knots([-innerL/2,innerL/2],[ys0.length-1]);
  const edges=(X,Y)=>[X.map(x=>[x,Y[0]]),Y.map(y=>[X.at(-1),y]),X.map(x=>[-x,Y.at(-1)]),Y.map(y=>[X[0],-y])];
  const outer=edges(xs0,ys0),inner=edges(xs1,ys1);
  // Each roof corner is shared by both wings at every subdivision.
  const depth=divisions(Math.max((w-innerW)/2,(l-innerL)/2));
  for(let s=0;s<4;s++){
    const A=outer[s],B=inner[s],roof=(r,j)=>[lerp(A[j][0],B[j][0],r/depth),lerp(A[j][1],B[j][1],r/depth),lerp(eave,h,r/depth)];
    for(let r=0;r<depth;r++)for(let j=0;j<A.length-1;j++)model.field('skrzydło-'+s,r,j,[roof(r,j),roof(r,j+1),roof(r+1,j+1),roof(r+1,j)]);
    wall(model.field,'elewacja-'+s,A,A.map(p=>[...p,eave]),s===0?o:0,doorH);
    wall(model.field,'dziedziniec-'+s,B,B.map(p=>[...p,h]),s===0?o:0,doorH,true);
  }
  return {entry:'Dwa otwarte portale naprzeciwko siebie prowadzą z zewnątrz przez południowe skrzydło na otwarty dziedziniec.',dimensions:{courtyardWidth:innerW,courtyardLength:innerL,doorWidth:o,doorHeight:doorH,eaveHeight:eave}};
}
function sawtooth(state,model){
  const {width:w,length:l,height:h,opening:o}=state,teeth=3,base=.60*h,doorH=Math.min(3150,base*.88),pitch=w/teeth;
  // True saw section with two different slopes and no coincident vertical boundary.
  const folds=[-w/2];
  for(let i=0;i<teeth;i++)folds.push(-w/2+(i+.72)*pitch,-w/2+(i+1)*pitch);
  const ordered=[...folds];
  for(const x of [-o/2,o/2])if(!ordered.some(y=>Math.abs(y-x)<.00001))ordered.push(x);
  ordered.sort((a,b)=>a-b);
  const xs=knots(ordered),ys=knots([-l/2,l/2]);
  const height=x=>{
    const t=Math.min(teeth,Math.max(0,(x+w/2)/pitch));
    const u=t-Math.floor(t);
    return base+(h-base)*(u<=.72?u/.72:(1-u)/.28);
  };
  for(let f=0;f<folds.length-1;f++){
    const reverse=f%2===1;
    const panelXs=xs.filter(x=>x>=folds[f]-.00001&&x<=folds[f+1]+.00001);
    if(reverse)panelXs.reverse();
    // y is the column axis, x is the lower-edge-to-crest row axis.
    const at=(r,j)=>[panelXs[r],ys[j],height(panelXs[r])];
    for(let r=0;r<panelXs.length-1;r++)for(let j=0;j<ys.length-1;j++)
      model.field('ząb-'+(1+Math.floor(f/2))+(reverse?'-stromy':'-długi'),r,j,[at(r,j),at(r,j+1),at(r+1,j+1),at(r+1,j)],!reverse);
  }
  for(const side of [-1,1]){
    const wallY=side*l/2,foot=xs.map(x=>[x,wallY]);
    wall(model.field,side<0?'front-z-bramą':'szczyt-pełny',foot,foot.map(p=>[...p,height(p[0])]),side<0?o:0,doorH,side>0,base);
    const leg=ys.map(y=>[side*w/2,y]);wall(model.field,side<0?'bok-zachodni':'bok-wschodni',leg,leg.map(p=>[...p,base]),0,doorH,side<0,base);
  }
  return {entry:'Jedna prostokątna brama od posadzki w południowej ścianie szczytowej. Trzy wyraźne grzbiety, z dłuższą i krótszą połacią.',dimensions:{toothCount:teeth,pitch,shallowRun:pitch*.72,steepRun:pitch*.28,valleyHeight:base,doorWidth:o,doorHeight:doorH}};
}
export function buildingGeometry(id,overrides={}){
  const preset=presets[id];if(!preset)throw Error('Nieznana bryła '+id);
  const state=Object.fromEntries(['width','length','height','opening'].map(k=>[k,overrides[k]??preset[k]]));
  const {width:w,length:l,height:h,opening:o}=state;
  if(!Object.values(state).every(Number.isFinite)||w<2400||w>20000||l<2400||l>20000||h<1400||h>12000||o<400||o>Math.min(w,l)*.82)throw Error('Wymiary bryły lub wejścia poza zakresem.');
  const {field,vertices,faces,faceMeta}=registers();
  const description=(id==='hala-pilasta'?sawtooth:courtyard)(state,{field});
  return {id,title:preset.title,unit:'mm',vertices,faces,faceMeta,state,color:preset.color,accent:preset.accent,...description};
}

