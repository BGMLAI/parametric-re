const pi = Math.PI;
export const presets = {
  'hala-kolebkowa': {title:'Hala kolebkowa z bramą', width:6400, length:8400, height:3600, opening:3400, color:'#be704c', accent:'#e1ae74'},
  'pawilon-ze-swietlikiem': {title:'Pawilon z otwartym świetlikiem', width:6800, length:6000, height:5400, opening:1900, color:'#809978', accent:'#bdca92'},
  'wiata-dwufalowa': {title:'Wiata dwufalowa', width:9400, length:5700, height:3700, opening:1800, color:'#668e9c', accent:'#a4c5bf'}
};

// Physical millimetres, Z up. All surfaces share their boundary vertices.
export function buildingGeometry(id, overrides={}) {
  const preset = presets[id];
  if (!preset) throw new Error('Nieznany budynek');
  const state = Object.fromEntries(['width','length','height','opening'].map(key=>[key,overrides[key]??preset[key]]));
  const {width:w,length:l,height:h,opening:o} = state;
  for (const value of Object.values(state)) if (!Number.isFinite(value)||value<=0) throw new Error('Wymiary muszą być dodatnie');
  if (w<2400||w>20000||l<2400||l>20000||h<1400||h>12000||o<400||o>Math.min(w,l)*0.82) throw new Error('Wymiary budynku lub otworu poza zakresem');
  if(id==='wiata-dwufalowa' && o>h*.85) throw new Error('Prześwit pod okapem powinien być niższy od wierzchołka');
  const vertices=[],faces=[],faceMeta=[],lookup=new Map();
  function point(p) {
    const key=p.map(x=>Math.round(x*100)).join('/');
    if(!lookup.has(key)){lookup.set(key,vertices.length);vertices.push(p.map(x=>Math.abs(x)<1e-8?0:x));}
    return lookup.get(key);
  }
  function field(group,row,column,points,reverse=false){
    const [a,b,c,d]=points.map(point),corners=[a,b,c,d];
    for(const [half,indices] of [[0,[a,b,c]],[1,[a,c,d]]]){
      if(new Set(indices).size!==3)continue;
      faces.push(reverse?indices.reverse():indices);faceMeta.push({group,row,column,half,corners});
    }
  }
  const intervals=(span)=>Math.max(2,Math.round(span/600));
  let entry;
  if(id==='hala-kolebkowa'){
    const arcSteps=intervals(pi*(w/2+h)/4),bays=intervals(l);
    function arch(side,t,y,radX=w/2,radZ=h){const a=t*pi/2;return [side*radX*Math.cos(a),y,radZ*Math.sin(a)];}
    for(const side of [-1,1])for(let r=0;r<arcSteps;r++)for(let j=0;j<bays;j++){
      const get=(row,col)=>arch(side,row/arcSteps,l*(col/bays-.5));
      field('kolebka-'+(side<0?'lewa':'prawa'),r,j,[get(r,j),get(r,j+1),get(r+1,j+1),get(r+1,j)],side<0);
    }
    for(const side of [-1,1])for(const end of [-1,1]){
      const doorX=end<0?o/2:0,doorZ=end<0?Math.min(h*.82,o*.72):0;
      const depth=intervals(Math.max(h-doorZ,w/2-doorX));
      const get=(r,j)=>arch(side,j/arcSteps,end*l/2,doorX+(w/2-doorX)*r/depth,doorZ+(h-doorZ)*r/depth);
      for(let r=0;r<depth;r++)for(let j=0;j<arcSteps;j++)field((end<0?'brama':'szczyt')+(side<0?'-lewy':'-prawy'),r,j,[get(r,j),get(r,j+1),get(r+1,j+1),get(r+1,j)],side*end<0);
    }
    entry='Brama łukowa w przedniej ścianie otwarta do podłoża. Tylna ściana jest wypełniona.';
  }else if(id==='pawilon-ze-swietlikiem'){
    const sectors=2*Math.max(10,Math.round(pi*(w+l)/2400)),rings=intervals(h*1.1),doorSpan=Math.max(2,Math.round(sectors/9)),doorRows=Math.max(2,Math.round(rings*.43));
    const doorAngle=2*pi*doorSpan/sectors;
    function get(r,j){
      const t=r/rings,a=-pi/2-doorAngle/2+2*pi*j/sectors;
      // Centre-to-outer radii taper gently at the wall and more sharply at the crown.
      const cap=t*t,rx=(w/2)*(1-cap)+(o/2)*cap,ry=(l/2)*(1-cap)+(o/2)*cap;
      return [rx*Math.cos(a),ry*Math.sin(a),h*t];
    }
    for(let r=0;r<rings;r++)for(let j=0;j<sectors;j++){
      if(r<doorRows&&j<doorSpan)continue;
      field('powłoka',r,j,[get(r,j),get(r,j+1),get(r+1,j+1),get(r+1,j)]);
    }
    entry='Wejście od południa sięga podłoża. Korona kończy się otwartym pierścieniem o podanej średnicy.';
  }else{
    const cols=2*Math.max(4,Math.round(w/1200)),strips=Math.max(3,Math.round(l/1200));
    const get=(side,r,j)=>{
      const u=j/cols,v=r/strips,x=w*(u-.5),y=side*l*(1-v)/2;
      const crest=.5-.5*Math.cos(4*pi*u);
      const sag=Math.sin(pi*v/2);
      return [x,y,o+(h-o)*(.70*crest+.30*sag)];
    };
    for(const side of [-1,1])for(let r=0;r<strips;r++)for(let j=0;j<cols;j++)field('fala-'+(side<0?'przód':'tył'),r,j,[get(side,r,j),get(side,r,j+1),get(side,r+1,j+1),get(side,r+1,j)],side>0);
    // Four tapered triangular folds turn down from the free ends to the ground.
    for(const side of [-1,1])for(const right of [false,true]){
      const start=right?cols-2:0, rows=intervals(o);
      const foot=get(side,0,start+1);foot[2]=0;
      const p=(r,j)=>{const rim=get(side,0,start+j),t=r/rows;return rim.map((x,i)=>foot[i]+t*(x-foot[i]));};
      for(let r=0;r<rows;r++)for(let j=0;j<2;j++)field('podpora-'+(side<0?'przód':'tył')+(right?'-prawa':'-lewa'),r,j,[p(r,j),p(r,j+1),p(r+1,j+1),p(r+1,j)],side>0);
    }
    entry='Cztery zwężające się fałdy schodzą do ziemi. Przestrzeń pod dwufalowym dachem i oba boki są otwarte.';
  }
  return {id,title:preset.title,unit:'mm',vertices,faces,faceMeta,color:preset.color,accent:preset.accent,entry,state};
}
