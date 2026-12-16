// Rectified stereo. Positive disparity means the camera moved to the right.
// Windowed matching on brightness differences and horizontal gradients.
export function reconstruct(left,right,w,h,baseline,fov,height){
  const n=w*h, range=Math.floor(w*.22), f=w/(2*Math.tan(fov*Math.PI/360))
  const fail=()=>{throw Error('Za mało wspólnych punktów. Ustaw aparat poziomo, przesuń go w prawo bez obrotu i powtórz zdjęcia w tej samej kolejności.')}
  const best=new Float32Array(n).fill(Infinity), second=best.slice(),reverse=best.slice()
  const shift=new Int16Array(n), other=new Int16Array(n)
  const sums=new Int32Array(n), r=4
  // Estimate a small, global vertical displacement. Reject pairs with almost no texture.
  let dy=0,score=Infinity
  for(let offset=-6;offset<=6;offset++){
    let loss=0,count=0
    for(let y=10;y<h-10;y+=11)for(let x=range+4;x<w-4;x+=11){
      const k=y*w+x
      if(Math.abs(left[k-2]-left[k+2])<16)continue
      let min=Infinity
      for(let d=0;d<=range;d++){
        let e=0
        for(let j of [-w-2,-w+1,-2,0,2,w-1,w+2])e+=Math.abs(left[k+j]-right[k+j+offset*w-d])
        if(e<min)min=e
      }
      loss+=min;count++
    }
    if(count>12&&loss/count<score){dy=offset;score=loss/count}
  }
  if(!Number.isFinite(score))fail()
  for(let d=0;d<=range;d++){
    for(let y=7;y<h-7;y++){
      let row=0
      for(let x=0;x<w;x++){
        const i=y*w+x,j=i+dy*w-d
        row+=x<=d||x===w-1?100:Math.min(60,Math.abs(left[i]-right[j]))+
          Math.min(42,Math.abs(left[i+1]-left[i-1]-right[j+1]+right[j-1]))
        sums[i]=row+sums[i-w]
      }
    }
    for(let y=7+r;y<h-7-r;y++)for(let x=d+r+1;x<w-r-1;x++){
      const i=y*w+x,a=i+r*w,b=i-(r+1)*w
      const cost=sums[a+r]-sums[a-r-1]-sums[b+r]+sums[b-r-1]
      if(cost<best[i]){
        second[i]=best[i];best[i]=cost;shift[i]=d
      }else if(cost<second[i])second[i]=cost
      if(cost<reverse[i-d]){reverse[i-d]=cost;other[i-d]=d}
    }
  }
  const pos=[],uv=[],faces=[],ids=new Int32Array(n).fill(-1)
  for(let y=12;y<h-12;y+=2)for(let x=6;x<w-6;x+=2){
    const i=y*w+x,d=shift[i]
    if(d<2||d>=range||best[i]>2500||second[i]<best[i]*1.09+15||Math.abs(other[i-d]-d)>1)continue
    const z=f*baseline/d
    ids[i]=pos.length/3
    pos.push((x-w/2)*z/f,height+(h/2-y)*z/f,-z)
    uv.push((x+.5)/w,1-(y+.5)/h)
    const tri=(a,b,c)=>{
      if(ids[a]<0||ids[b]<0||ids[c]<0)return
      const ds=[shift[a],shift[b],shift[c]]
      if(Math.max(...ds)-Math.min(...ds)>Math.max(1,d*.12))return
      faces.push(ids[a],ids[b],ids[c])
    }
    tri(i-2*w-2,i-2,i);tri(i-2*w-2,i,i-2*w)
  }
  if(faces.length<n*.035)fail()
  return {pos,uv,faces,dy}
}
if(typeof self!=='undefined'&&typeof document==='undefined')self.onmessage=({data})=>{
  try{self.postMessage(reconstruct(...data))}
  catch(e){self.postMessage({error:e.message})}
}
