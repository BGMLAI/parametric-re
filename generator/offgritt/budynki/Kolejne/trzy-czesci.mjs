import {scaleMesh} from '../luski.mjs';

// All input and output coordinates are millimetres, Z up.
const add=(a,b)=>a.map((x,i)=>x+b[i]);
const sub=(a,b)=>a.map((x,i)=>x-b[i]);
const mul=(a,s)=>a.map(x=>x*s);
const dot=(a,b)=>a.reduce((s,x,i)=>s+x*b[i],0);
const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const unit=a=>mul(a,1/Math.hypot(...a));
const panelClearance=45;

// Move the visible panels outside the frame with a common vertex at each crease.
// The least-squares offset handles junctions of more than three planes.
function offsetSkin(vertices,faces){
  const normalLists=vertices.map(()=>[]);
  for(const [a,b,c] of faces){
    const n=unit(cross(sub(vertices[b],vertices[a]),sub(vertices[c],vertices[a])));
    for(const id of [a,b,c]){
      const list=normalLists[id];if(!list.some(x=>dot(x,n)>.99999))list.push(n);
    }
  }
  return vertices.map((p,i)=>{
    const list=normalLists[i];if(!list.length)return p.slice();
    const M=[[.001,0,0,0],[0,.001,0,0],[0,0,.001,0]];
    for(const n of list)for(let j=0;j<3;j++){M[j][3]+=panelClearance*n[j];for(let k=0;k<3;k++)M[j][k]+=n[j]*n[k];}
    for(let j=0;j<3;j++){
      let best=j;for(let m=j+1;m<3;m++)if(Math.abs(M[m][j])>Math.abs(M[best][j]))best=m;
      [M[j],M[best]]=[M[best],M[j]];const div=M[j][j];for(let k=j;k<4;k++)M[j][k]/=div;
      for(let m=0;m<3;m++)if(m!==j){const f=M[m][j];for(let k=j;k<4;k++)M[m][k]-=f*M[j][k];}
    }
    const delta=M.map(row=>row[3]);return add(p,mul(delta,Math.min(1,150/Math.hypot(...delta))));
  });
}

// Preserve the original PET skin and its placement, including the cut edges.
// There is no physical frame in a concept mesh.
export function buildingSurface(geometry){
  const skin=scaleMesh({...geometry,vertices:offsetSkin(geometry.vertices,geometry.faces)});
  const panel={first:0,count:skin.positions.length/9};
  const parts=skin.panels.map(({first,count,group,row,column})=>({role:'panel',first,count,group,row,column}));
  return {...skin,parts,layers:{panel},counts:{panel:parts.length}};
}

// In v2 building meshes the skin was followed by flat-coloured filler and
// tube triangles. Clipping preserved that order and the per-face colours.
// Restrict this recognition to those generated meshes, never imported CAD.
const oldPaint=[[.74,.54,.32],[.56,.35,.2],[.31,.45,.45],[.22,.32,.32]]
  .map(rgb=>rgb.map(Math.fround));
function skinFromV2(mesh){
  const {positions,colors}=mesh;
  if(!colors?.length || positions.length!==colors.length || colors.length%9 || mesh.groups)return mesh;
  let end=colors.length;
  while(end>=9){
    const i=end-9;
    const match=oldPaint.some(rgb=>rgb.every((v,k)=>
      colors[i+k]===v && colors[i+k+3]===v && colors[i+k+6]===v));
    if(!match)break;
    end-=9;
  }
  if(end===colors.length || !end)return mesh;
  return {...mesh,positions:positions.slice(0,end),colors:colors.slice(0,end)};
}

// The published Wstega-R27-z-oknami.dabble once contained two untagged
// meshes. Import assigns new node IDs, but retains the content-based mesh
// IDs. Check the actual geometry too, so edited or unrelated parts survive.
const retiredWindowMeshes=new Map([
  ['wstega-0fad3664badccf29427b',[3792384,0x61caa0c9]],
  ['wstega-ea64e813dd055845280e',[1729728,0x4a0d9a4d]]
]);
function retiredWindowMesh(mesh){
  const expected=retiredWindowMeshes.get(mesh?.id);
  if(!expected || mesh.positions?.length!==expected[0])return false;
  const p=mesh.positions;
  const bits=new Uint32Array(p.buffer,p.byteOffset,p.length);
  let hash=2166136261;
  for(let i=0;i<bits.length;i++)hash=Math.imul(hash^bits[i],16777619);
  return (hash>>>0)===expected[1];
}

// Operate on a deserialized working copy only. The original revision in
// IndexedDB and its source coordinates are retained for re-opening.
export function surfaceDocument(doc,lib){
  const meshes=new Map(), byId=new Map(doc.nodes.map(n=>[n.id,n]));
  const reveal=new Map();
  function surface(node){
    const p=node.params;
    if(p?.tubeWall)return node;
    if(['tube','ring'].includes(p?.r27?.kind)||retiredWindowMesh(p?.mesh))return null;
    if(p?.offgrittBuilding?.version===2 && p.mesh){
      if(!meshes.has(p.mesh)){
        const skin=skinFromV2(p.mesh);
        if(skin!==p.mesh)skin.id=lib.uid('m');
        meshes.set(p.mesh,skin);
      }
      const mesh=meshes.get(p.mesh);
      if(mesh!==p.mesh)return {...node,params:{...p,mesh,offgrittBuilding:{...p.offgrittBuilding,version:3}}};
    }
    if(!node.children)return node;
    let children=node.children.map(surface).filter(Boolean);
    const rigid=p?.offgrittRigid;
    if(!rigid){
      if(children.length===node.children.length&&children.every((child,i)=>child===node.children[i]))return node;
      return children.length?{...node,children}:null;
    }
    const source=byId.get(rigid.sourceId);
    // Old R27 bundles could contain panels, a continuous skin, or only
    // hardware with a hidden smooth source next to the bundle.
    const shells=children.filter(n=>n.params?.r27?.kind!=='block');
    if(shells.length)children=shells;
    else if(source?.params?.ribbon && source.params.mesh && source.hidden && !reveal.has(source.id)){
      const matrix=lib.mat4(node.matrix).multiply(lib.mat4(source.matrix)).toArray();
      reveal.set(source.id,{hidden:node.hidden,matrix});
      return null;
    }
    if(!children.length)return null;
    const params={...p};
    delete params.offgrittRigid;
    const name=/^R27 · \d+ bloczków i \d+ tub$/.test(node.name)?'R27 · powłoka':node.name;
    return {...node,name,params,children};
  }
  const visible=doc.nodes.map(surface).filter(Boolean);
  if(visible.length===doc.nodes.length&&visible.every((node,i)=>node===doc.nodes[i]))return doc;
  return {...doc,nodes:visible.map(n=>reveal.has(n.id)?{...n,...reveal.get(n.id)}:n)};
}

