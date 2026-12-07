// The building tools use model scale 1:100, with Z up. UI lengths are full-scale metres.

const TAU = 2 * Math.PI;
const perMetre = 10;
const radians = value => value * Math.PI / 180;
const handles = [0,1,2,3,4].flatMap(station =>
  [['lewy','Lewy brzeg',0],['nerw','Środek',0.5],['prawy','Prawy brzeg',1]].map(([key,label,v]) => ({
    id:key+'-'+station, label:label+', przekrój '+station, u:station/4, v,
  })));

function parameters(length, width, curl, edge, twist) {
  return [
    {key:'length', label:'Długość', unit:'m', min:2, max:24, step:0.1, default:length},
    {key:'width', label:'Szerokość rozwinięcia', unit:'m', min:1, max:18, step:0.1, default:width},
    {key:'curl', label:'Zwinięcie', unit:'°', min:0, max:480, step:1, default:curl},
    {key:'edge', label:'Dogięcie wolnych brzegów', unit:'°', min:-75, max:110, step:1, default:edge},
    {key:'twist', label:'Skręt wzdłuż osi', unit:'°', min:-140, max:140, step:1, default:twist},
  ];
}

export const formyZwijane = {
  rulon:{name:'Rulon', parameters:parameters(8, 12, 370, 20, 0)},
  lisc:{name:'Liść', parameters:parameters(11, 7.5, 160, 0, 24)},
  kokon:{name:'Kokon', parameters:parameters(9, 12, 350, 45, 65)},

};

function valuesFor(kind, raw) {
  if (!Object.hasOwn(formyZwijane, kind)) throw new RangeError('Nieznany rodzaj formy.');
  const values=Object.fromEntries(formyZwijane[kind].parameters.map(p => {
    const value = raw?.[p.key];
    return [p.key, Number.isFinite(value) ? Math.max(p.min, Math.min(p.max, value)) : p.default];
  }));
  values.controlPoints={};
  for (const h of handles) {
    const delta=raw?.controlPoints?.[h.id];
    if (Array.isArray(delta) && delta.length===3 && delta.every(Number.isFinite)) values.controlPoints[h.id]=delta.slice();
  }
  return values;
}
export {valuesFor as parametryZwijane};

// Compact C2 influence keeps the control interpolatory: every other handle
// remains fixed when one boundary or midrib point moves.
function weight(distance) {
  const r=Math.abs(distance);
  return r<1 ? (1-r)**4*(4*r+1) : 0;
}

function section(kind, u, values) {
  const belly = Math.sin(Math.PI*u);
  if (kind === 'rulon') return {width:values.width, bend:1, asymmetry:0, y:0, z:0};
  if (kind === 'muszla') return {
    width:values.width*(0.085+0.915*u**1.15), bend:1.08-0.08*u,
    asymmetry:0.06*u, y:0, z:0,
  };
  if (kind === 'lisc') return {
    width:values.width*(0.035+0.965*belly)*(1+0.22*(0.5-u)),
    bend:0.8+0.2*belly, asymmetry:0.09*belly,
    y:0.04*values.length*belly, z:0.085*values.length*belly,
  };
  return {
    width:values.width*(0.13+0.87*belly**1.25),
    bend:1.1-0.1*belly, asymmetry:0.05*Math.sin(TAU*u),
    y:0.045*values.length*Math.sin(TAU*u), z:0.065*values.length*belly,
  };
}

// An expanding spiral swept by arc length. The tangent rotates faster near
// the tip. Its slight axial advance separates adjacent turns in 3D.
function shellFrame(u,state) {
  const growth=4.8, k=TAU*state.turns/Math.log(growth);
  const denominator=(growth-1)*(1+k*k);
  const pitch=0.18, horizontal=1/Math.hypot(1,pitch), axial=pitch*horizontal;
  function axis(t) {
    const radius=1+(growth-1)*t, phase=k*Math.log(radius), cs=Math.cos(phase),sn=Math.sin(phase);
    return {phase,point:[horizontal*(radius*cs-1+k*radius*sn)/denominator,axial*t,
      horizontal*(radius*sn-k*(radius*cs-1))/denominator]};
  }
  const {phase,point}=axis(u),centre=axis(.5).point;
  const c=Math.cos(phase),s=Math.sin(phase);
  return {origin:point.map((n,i)=>(n-centre[i])*state.length*perMetre),
    across:[-axial*c,horizontal,-axial*s], up:[-s,0,c]};
}



function makeRow(kind, u, state, across) {
  const s = section(kind, u, state);
  const bend = radians(state.curl)*s.bend;
  const edge = radians(state.edge)*Math.min(1, bend/radians(260));
  const twist = radians(state.twist)*(u-0.5);
  const ct = Math.cos(twist), st = Math.sin(twist);
  const profile = [];
  let width = 0;
  for (let j = 0; j <= across; ++j) {
    const t = j/across-0.5;
    // The cubic correction turns the free margins with zero change of angle
    // or tangent at the midrib. Spiral pitch keeps overlapping margins apart.
    const angle = bend*(t+s.asymmetry*t*t) + 4*edge*t*t*t;
    const pitch = 0.26*Math.min(1,bend/TAU);
    // Flare only the last part of each lip. Tightening the margins changes
    // their stand-off independently of an overall increase in curvature.
    const flare = 0.16*(1-state.edge/150)*Math.min(1,(bend/TAU)**2);
    const radialOffset = pitch*angle/TAU + flare*(2*t)**5;
    const sn = Math.sin(angle), cs = Math.cos(angle);
    const y = bend ? (1+radialOffset)*sn/bend : t;
    const z = bend ? (2*Math.sin(angle/2)**2-radialOffset*cs)/bend : 0;
    if (j) width += Math.hypot(y-profile[j-1][0],z-profile[j-1][1]);
    profile.push([y,z]);
  }
  // Normalise the developed width, including any extra sweep at the lips.
  const scale = perMetre*s.width/width;
  if(kind==='muszla'){
    const frame=shellFrame(u,state);
    const centre=bend ? Math.min(1,(bend/Math.PI)**2)/bend : 0;
    return profile.map(([y,z])=>{
      const lateral=scale*(ct*y-st*(z-centre)), height=scale*(st*y+ct*(z-centre));
      return frame.origin.map((x,k)=>x+lateral*frame.across[k]+height*frame.up[k]);
    });
  }
  return profile.map(([y,z]) => [
    perMetre*state.length*(u-0.5),
    perMetre*s.y+scale*(ct*y-st*z),
    perMetre*s.z+scale*(st*y+ct*z),
  ]);
}

function normal(a, b, c, d) {
  const dx=b[0]-a[0], dy=b[1]-a[1], dz=b[2]-a[2];
  const ex=d[0]-c[0], ey=d[1]-c[1], ez=d[2]-c[2];
  const x=dy*ez-dz*ey, y=dz*ex-dx*ez, z=dx*ey-dy*ex;
  const length = Math.hypot(x,y,z);
  return length ? [x/length,y/length,z/length] : [0,0,1];
}

function makeRows(kind, params) {
  const along=24, across=48;
  const rows=[];
  const moved=handles.filter(h=>params.controlPoints[h.id]);
  for (let i=0; i<=along; ++i) {
    const row=makeRow(kind,i/along,params,across);
    for (const h of moved) {
      const w=weight(4*(i/along-h.u))*perMetre;
      if (!w) continue;
      const delta=params.controlPoints[h.id];
      for (let j=0;j<=across;++j) {
        const influence=w*weight(2*(j/across-h.v));
        if (influence) for (let k=0;k<3;++k) row[j][k]+=influence*delta[k];
      }
    }
    rows.push(row);
  }
  return rows;
}

// Native Ribbon UVs run from 0 to 1 along the form and from -1 to 1
// across it. Keep the lips separate, including where their angles overlap.
export function probkujZwijana(kind, raw = {}) {
  const params=valuesFor(kind,raw), rows=makeRows(kind,params);
  const along=rows.length-1,across=rows[0].length-1;
  let normals;
  function sample(grid,u,v) {
    const x=Math.max(0,Math.min(1,u))*along;
    const y=Math.max(0,Math.min(1,(v+1)/2))*across;
    const i=Math.min(along-1,Math.floor(x)), j=Math.min(across-1,Math.floor(y));
    const s=x-i,t=y-j;
    const a=grid[i][j], b=grid[i+1][j], c=grid[i+1][j+1], d=grid[i][j+1];
    return [0,1,2].map(k=>(1-s)*((1-t)*a[k]+t*d[k])+s*((1-t)*b[k]+t*c[k]));
  }
  function sampleNormal(u,v) {
    // Average at mesh vertices, so a thickness offset stays continuous as
    // the native editor samples different resolutions or cuts an opening.
    normals ??= rows.map((row,i)=>row.map((_,j)=>normal(
      rows[Math.max(0,i-1)][j],rows[Math.min(along,i+1)][j],
      row[Math.max(0,j-1)],row[Math.min(across,j+1)])));
    const n=sample(normals,u,v), magnitude=Math.hypot(...n);
    return magnitude ? n.map(x=>x/magnitude) : [0,0,1];
  }
  return {params,at:(u,v)=>sample(rows,u,v),normal:sampleNormal};
}

export function geometriaZwijana(kind, raw = {}) {
  const params=valuesFor(kind,raw),rows=makeRows(kind,params);
  const along=rows.length-1,across=rows[0].length-1;
  const vertices=rows.flat(), faces=[];
  const at=(i,j)=>i*(across+1)+j;
  const outer=[], inner=[];
  for (let i=0; i<=along; ++i) for (let j=0; j<=across; ++j) {
    const a=at(i,j), v=vertices[a];
    if (i<along && j<across) {
      const b=at(i+1,j), c=at(i+1,j+1), d=at(i,j+1);
      faces.push([a,b,c],[a,c,d]);
    }
    const n=normal(rows[Math.max(0,i-1)][j],rows[Math.min(along,i+1)][j],
      rows[i][Math.max(0,j-1)],rows[i][Math.min(across,j+1)]);
    // Thin numerical skin for DabbleCAD solid operations; CAD working units.
    const localWidth=section(kind,i/along,params).width;
    const half=Math.min(0.09, 0.0006*perMetre*localWidth);
    outer.push(v.map((v,k)=>v+half*n[k]));
    inner.push(v.map((v,k)=>v-half*n[k]));
  }
  const positions=new Float32Array((2*faces.length+4*(along+across))*9);
  let offset=0;
  function triangle(a,b,c) {
    positions.set(a,offset); positions.set(b,offset+3); positions.set(c,offset+6); offset+=9;
  }
  for (const [a,b,c] of faces) {
    triangle(outer[a],outer[b],outer[c]); triangle(inner[a],inner[c],inner[b]);
  }
  // Close only the narrow thickness faces around the four physical edges.
  function rim(a,b) {
    triangle(outer[b],outer[a],inner[a]); triangle(outer[b],inner[a],inner[b]);
  }
  for (let i=0; i<along; ++i) {
    rim(at(i,0),at(i+1,0)); rim(at(i+1,across),at(i,across));
  }
  for (let j=0; j<across; ++j) {
    rim(at(along,j),at(along,j+1)); rim(at(0,j+1),at(0,j));
  }
  return {params,positions,vertices,faces};
}
