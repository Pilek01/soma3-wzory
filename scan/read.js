// Locate the four long vertical rules and the first three horizontal rules.
function canvas(w,h){
 const c=document.createElement('canvas');c.width=w;c.height=h;return c
}
function rotate(src,turn){
 const w=src.width,h=src.height,c=canvas(turn%2?h:w,turn%2?w:h),g=c.getContext('2d')
 g.translate(c.width/2,c.height/2);g.rotate(turn*Math.PI/2);g.drawImage(src,-w/2,-h/2);return c
}
function grid(src){
 const c=canvas(800,600),g=c.getContext('2d');g.drawImage(src,0,0,800,600)
 const d=g.getImageData(0,0,800,600).data,mask=new Uint8Array(480000)
 for(let i=2404;i<477596;i++){
  const p=i*4;mask[i]=d[p]*2+65<Math.max(d[p-12]+d[p+12],d[p-9600]+d[p+9600])?1:0
 }
 function lines(vertical){
  const found=[],n=vertical?600:800,mid=vertical?400:300
  for(let delta=-100;delta<=100;delta+=2){
   const votes=new Uint16Array(mid*2)
   for(let a=35;a<n-35;a+=2){
    const shift=Math.round(delta*(a/n-.5))
    for(let b=5;b<mid*2-5;b++)if(mask[vertical?a*800+b:b*800+a])votes[b-shift]++
   }
   for(let b=2;b<votes.length-2;b++){
    const score=(votes[b-1]+votes[b]+votes[b+1])/n*2
    if(score>.29)found.push({b,delta,score,at:a=>b+delta*(a/n-.5)})
   }
  }
  const out=[]
  for(const l of found.sort((a,b)=>b.score-a.score))if(!out.some(x=>Math.abs(x.b-l.b)<10))out.push(l)
  return out
 }
 const vs=lines(true),hs=lines(false)
 let best
 for(const x of vs)for(const y of vs){
  const w=y.b-x.b;if(w<430)continue
  const pick=(ls,pos,range)=>ls.filter(l=>Math.abs(l.b-pos)<range).sort((a,b)=>(b.score-Math.abs(b.b-pos)/range*.4)-(a.score-Math.abs(a.b-pos)/range*.4))[0]
  const left=pick(vs,x.b+.17*w,.04*w),right=pick(vs,x.b+.716*w,.045*w)
  if(!left||!right)continue
  for(const top of hs.filter(l=>l.b<240)){
   for(const third of hs){
    const h=third.b-top.b;if(h<55||h>135)continue
    const second=pick(hs,top.b+h*.5,h*.14),fourth={score:1,b:third.b+h/4,at:a=>third.at(a)+(third.at(a)-top.at(a))/4}
    if(!second||!fourth)continue
    const score=[x,y,left,right,top,second,third,fourth].reduce((s,l)=>s+Math.min(l.score,1),0)-Math.abs(h-99)/28-Math.abs(top.b-92)/40-Math.abs(top.delta-third.delta)/15-Math.abs(second.delta-top.delta)/20
    if(!best||score>best.score)best={left,right,end:y,top,second,third,fourth,score}
   }
  }
 }
 return best
}
function crop(src,a,b,t,u,x1,x2,y1,y2,scale=2){
 const w=Math.round((b.b-a.b)*(x2-x1)*scale*2),h=Math.round((u.b-t.b)*(y2-y1)*scale*2)
 const c=canvas(w,h),g=c.getContext('2d'),im=g.createImageData(w,h),data=src.getContext('2d').getImageData(0,0,src.width,src.height).data
 for(let j=0;j<h;j++){
  const v=y1+(y2-y1)*j/h
  for(let i=0;i<w;i++){
   const k=x1+(x2-x1)*i/w
   let x=a.b+(b.b-a.b)*k,y=t.at(x)*(1-v)+u.at(x)*v
   x=a.at(y)*(1-k)+b.at(y)*k;y=t.at(x)*(1-v)+u.at(x)*v
   const p=(Math.round(y*src.height/600)*src.width+Math.round(x*src.width/800))*4,q=(j*w+i)*4
   const avg=Math.max(data[p-4*12]||0,data[p+4*12]||0,data[p-4*src.width*9]||0,data[p+4*src.width*9]||0)-10;im.data[q]=im.data[q+1]=im.data[q+2]=Math.min(255,Math.max(0,255+((data[p]??255)-avg)*2.5));im.data[q+3]=255
  }
 }
  if(a.b>400){
  for(let x=0;x<w;x+=96){
   const len=Math.min(96,w-x),remove=[]
   for(let j=0;j<h;j++){
    let n=0
    for(let i=x;i<x+len;i++)if(im.data[4*(j*w+i)]<165)n++
    if(n>len*.72)remove.push(j)
   }
   for(const j of remove)for(let y=Math.max(0,j-3);y<=Math.min(h-1,j+3);y++)im.data.fill(255,4*(y*w+x),4*(y*w+x+len))
  }
 }
 g.putImageData(im,0,0);return c
}
let engine
async function readCard(image,status,manual=false){
 const base=new URL('./ocr/',location.href).href
 status('Ustawiam kartę…')
 const start=image.height>image.width?1:0
 const options=(manual?[0]:[start,start+2]).map(turn=>{const src=rotate(image,turn);return {src,layout:grid(src)}})
 const {src,layout}=options.sort((a,b)=>(b.layout?.score||0)-(a.layout?.score||0))[0]
 if(!layout)throw Error('Nie widzę całej tabeli. Zrób zdjęcie z góry, z widocznymi krawędziami karty.')
 const {left,right,end,top,second,third,fourth}=layout
 const fields={
 plates:crop(src,right,end,third,fourth,.012,.983,1.95,9.3),
 client:crop(src,left,right,top,second,.02,.443,.32,.94),
 motif:crop(src,left,right,second,third,.008,.99,.29,.94),
 inks:crop(src,right,end,top,fourth,.006,.98,.109,.98)}
 status('Uruchamiam odczyt tekstu…')
 engine ||= Tesseract.createWorker('pol+eng',1,{workerPath:base+'worker.min.js',corePath:base,langPath:base}).catch(e=>{engine=null;throw e})
 const worker=await engine,raw={}
 for(const [key,c] of Object.entries(fields)){
  status('Czytam kartę · '+(Object.keys(raw).length+1)+' z 4')
  await worker.setParameters({tessedit_pageseg_mode:key==='client'?'7':'6'})
  raw[key]=(await worker.recognize(c)).data.text.trim()
  if(key==='plates'&&!CardParser.parse({plates:raw.plates}).indices.length){
   const enlarged=crop(src,right,end,third,fourth,.012,.983,1.95,9.3,3.5)
   raw.plates=(await worker.recognize(enlarged)).data.text.trim()
  }
  if(key==='client'&&/\b5[. ]+A\b/i.test(raw.client)){
   const smaller=crop(src,left,right,top,second,.02,.443,.32,.94,1.4)
   const retry=(await worker.recognize(smaller)).data.text.trim()
   if(/\bS[. ]+A\b/i.test(retry))raw.client=retry
  }
 }
 return {src,raw}
}




