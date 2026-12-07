import {settleSheet} from './dlugosci-plastra.mjs';

const minus = (a,b) => a.map((v,i)=>v-b[i]);
const distance = (a,b) => Math.hypot(...minus(a,b));

// This alternative puts a whole row of chord edges along each end of a
// rolled sheet. Both rims stay in their original planes on a circular arc.
export function crosswiseExtrusion(guide, side) {
  const cols = guide.faces[0][1]-guide.faces[0][0];
  if (cols<2 || guide.vertices.length%cols) return null;
  const profile = guide.vertices.slice(0,cols);
  const delta = minus(guide.vertices.at(-cols),profile[0]), span = Math.hypot(...delta);
  const at = [0];
  for (let i=1;i<cols;i++) at.push(at[i-1]+distance(profile[i],profile[i-1]));
  const width = at.at(-1);
  if (width<side || span<side*Math.sqrt(3)/2) return null;
  function position(s) {
    let lo=0, hi=cols-1;
    while (hi-lo>1) {
      const mid=(lo+hi)>>1;
      if (at[mid]<=s) lo=mid;
      else hi=mid;
    }
    const t=(s-at[lo])/(at[hi]-at[lo]||1);
    return profile[lo].map((x,k)=>x+(profile[hi][k]-x)*t);
  }
  // Convert the target chord into distance along the circular or spiral
  // section. Averaging is just the seed; the final shared bars are solved.
  let step=side;
  function meanChord(d) {
    let length=0;
    for (let i=0;i<24;i++) {
      const s=(width-d)*(i+.5)/24;
      length+=distance(position(s),position(s+d));
    }
    return length/24;
  }
  for (let i=0;i<4;i++) {
    if (step>width) return null;
    const chord=meanChord(step);
    if (chord<=side*.6) return null;
    step*=side/chord;
  }
  const half=meanChord(step/2), pitch=Math.sqrt(side*side-half*half);
  if (!Number.isFinite(pitch) || pitch<side/2) return null;
  const rows=Math.round(span/pitch)+1;
  const colsWide=Math.round(width/step)+1;
  if (rows<2||colsWide<2||rows*colsWide>18000) return null;
  const rowMargin=(span-(rows-1)*pitch)/2;
  const trim=(width-(colsWide-1)*step)/2;
  const vertices=[],faces=[];
  let previous;
  for (let i=0;i<rows;i++) {
    const odd=i%2, current=[];
    for (let j=0;j<colsWide;j++) {
      const p=position(trim+(j+odd/2-.25)*step);
      current.push(vertices.length);
      vertices.push(p.map((x,k)=>x+delta[k]*(rowMargin+i*pitch)/span));
    }
    if (previous) {
      const early=odd?previous:current, late=odd?current:previous;
      for (let j=0;j+1<late.length;j++) {
        faces.push(odd?[early[j],early[j+1],late[j]]:[early[j+1],early[j],late[j]]);
        faces.push(odd?[late[j],early[j+1],late[j+1]]:[late[j+1],early[j+1],late[j]]);
      }
    }
    previous=current;
  }
  return faces.length ? settleSheet({vertices,faces},side) : null;
}
