// Okładzina pokazowa. Wymiary w mm. Nie modyfikuje siatki pól budynku.
const sub = (a,b) => a.map((x,i)=>x-b[i]);
const scale = (a,s) => a.map(x=>x*s);
const add = (a,b) => a.map((x,i)=>x+b[i]);
const cross = (a,b) => [a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const dot = (a,b) => a.reduce((v,x,i)=>v+x*b[i],0);
const unit = a => scale(a,1/(Math.hypot(...a)||1));
const mix = (v,w) => v[0].map((_,i)=>v.reduce((sum,p,j)=>sum+p[i]*w[j],0));
const key = (a,b) => a<b ? a+'-'+b : b+'-'+a;
const name = m => [m.group,m.row,m.column].join('|');

export function scaleMesh(geometry) {
  const {vertices,faces,faceMeta} = geometry;
  if(!Array.isArray(faceMeta) || faceMeta.length !== faces.length) throw Error('Each face requires faceMeta');
  const cells=new Map(), normals=new Map(), positions=[], colors=[], panels=[];
  const normalFor=(g,v)=>g+'|'+v;
  for(let i=0;i<faces.length;i++){
    const ids=faces[i], m=faceMeta[i], k=name(m);
    if(!cells.has(k)) cells.set(k,{...m,faces:[],map:new Map()});
    const c=cells.get(k);
    const normal=cross(sub(vertices[ids[1]],vertices[ids[0]]),sub(vertices[ids[2]],vertices[ids[0]]));
    const n=unit(normal);
    c.faces.push({ids,n}); c.map.set(m.half,ids);
    for(const id of ids){const nk=normalFor(m.group,id);normals.set(nk,add(normals.get(nk)||[0,0,0],n));}
  }
  for(const [k,n] of normals)normals.set(k,unit(n));
  function triangle(a,b,c,n,col){
    if(dot(cross(sub(b,a),sub(c,a)),n)<0)[b,c]=[c,b];
    positions.push(...a,...b,...c); colors.push(...col,...col,...col);
  }
  const tbl=new Map(),edgeMap=new Map();
  for(const c of cells.values()){
    if(c.faces.length!==2 || !c.map.has(0) || !c.map.has(1))continue;
    const ids=c.corners||[...c.map.get(0),c.map.get(1).find(v=>!c.map.get(0).includes(v))];
    if(ids.length!==4||new Set(ids).size!==4||ids.includes(undefined))continue;
    if(!c.map.get(0).includes(ids[0]) || !c.map.get(1).includes(ids[0]) || !c.map.get(0).includes(ids[2]) || !c.map.get(1).includes(ids[2]))
      throw Error('Supply corners [lower-left,lower-right,upper-right,upper-left] for '+name(c));
    c.ids=ids; tbl.set(name(c),c);
    const ek=c.group+'|'+key(ids[0],ids[1]);
    if(!edgeMap.has(ek))edgeMap.set(ek,[]);
    edgeMap.get(ek).push(c);
  }
  for(const c of tbl.values()){
    const [a,b,u,v]=c.ids;
    c.next=edgeMap.get(c.group+'|'+key(u,v))?.find(other=>other.row===c.row+1);
    if(c.next)c.next.previous=c;
  }
  function qpoint(c,u,v){
    const idx=u>=v?[0,1,2]:[0,2,3], w=u>=v?[1-u,u-v,v]:[1-v,u,v-u];
    const ids=idx.map(i=>c.ids[i]);
    return [mix(ids.map(i=>vertices[i]),w),unit(mix(ids.map(i=>normals.get(normalFor(c.group,i))),w))];
  }
  function startPanel(c,kind) {
    const p={group:c.group,row:c.row,column:c.column,kind,first:positions.length/9,count:0};panels.push(p);return p;
  }
  function colorFor(c) {
    const k=Math.sin(53*(Number(c.row)||0)+17*(Number(c.column)||0))*0.024;
    return [0.745+k,0.768+k,0.766+k];
  }
  function side(a,b,innerA,innerB,tint){
    const n=cross(sub(b,a),sub(innerA,a));
    triangle(a,b,innerA,n,tint);triangle(b,innerB,innerA,n,tint);
  }
  for(const c of cells.values()){
    const color=colorFor(c), edge=scale(color,.72), back=scale(color,.81);
    if(!c.ids){
      for(const {ids,n} of c.faces){
        const p=startPanel(c,'docinka');
        const up=ids.map(i=>add(vertices[i],scale(n,11)));
        const down=ids.map(i=>add(vertices[i],scale(n,7)));
        triangle(...up,n,color);triangle(...down,scale(n,-1),back);
        for(let i=0;i<3;i++)side(up[i],up[(i+1)%3],down[i],down[(i+1)%3],edge);
        p.count=positions.length/9-p.first;
      }
      continue;
    }
    const p=startPanel(c,c.next?'luska':'docinka-pojedyncza');
    const U=6, count=c.next?5:3,top=[],base=[],nn=[];
    for(let i=0;i<=U;i++){
      const u=i/U,lip=c.previous ? .29*Math.pow(Math.abs(2*u-1),1.7):0;
      const steps=c.next?[lip,(lip+1)/2,1,1.42,1.73,2]:[lip,(lip+1)/2,.8+.2*lip,1];
      top[i]=[];base[i]=[];nn[i]=[];
      for(const r of steps){
        const other=r>1?c.next:c;
        const u1=other!==c && other.ids[0]!==c.ids[3]?1-u:u;
        const [v,n]=qpoint(other,u1,other===c?r:r-1);
        // Every higher row starts one field above the previous row. The stepped
        // underside keeps its exposed low edge above the buried upper half.
        const h=5+15*(2-r);
        const belly=Math.max(0,1-Math.abs((r-.43)/.62))*(.4+.6*Math.sin(Math.PI*u));
        const thickness=3+7*belly;
        base[i].push(add(v,scale(n,h)));top[i].push(add(v,scale(n,h+thickness)));nn[i].push(n);
      }
    }
    for(let i=0;i<U;i++)for(let j=0;j<count;j++){
      const n=nn[i][j],minus=scale(n,-1),a=top[i][j],b=top[i+1][j],cc=top[i+1][j+1],dd=top[i][j+1];
      triangle(a,b,cc,n,color);triangle(a,cc,dd,n,color);
      const e=base[i][j],f=base[i+1][j],g=base[i+1][j+1],h=base[i][j+1];
      triangle(e,f,g,minus,back);triangle(e,g,h,minus,back);
      if(j===0)side(b,a,f,e,edge);
      if(j===count-1)side(dd,cc,h,g,edge);
      if(i===0)side(a,dd,e,h,edge);
      if(i===U-1)side(cc,b,g,f,edge);
    }
    p.count=positions.length/9-p.first;
  }
  return {positions,colors,panels};
}

