'use strict';
const $=s=>document.querySelector(s), stage=$('#stage');
const labels={plates:'Klisze',client:'Klient',motif:'Motyw',inks:'Farby'};
const hints={
 plates:'Pokaż same indeksy, np. 1/198. Zmieść wszystkie wiersze z numerami.',
 client:'Pokaż samą nazwę firmy, bez sąsiednich kolumn.',
 motif:'Pokaż nazwę wzoru razem z kodem w nawiasie.',
 inks:'Pokaż listę farb. To pole możesz pominąć.',
 auto:'Przesuwaj telefon po karcie. Zatrzymaj ramkę na nagłówku i tekście pod nim.'
};
let stream, timer, epoch=0, mode, target, values, previous, photo, rect, light=false, busy=false;
function stop(){
 epoch++;clearTimeout(timer);busy=false;previous={};light=false;
 stream?.getTracks().forEach(t=>t.stop());stream=null;
 LiveOCR.stop();
}
function render(html){
 stop();stage.innerHTML=html;scrollTo(0,0);
 $('#exit').textContent='Początek';
 $('#exit').onclick=e=>{e.preventDefault();home()};
}
function home(){
 photo=null;
 render(`<div class="intro"><span class="tag">PROTOTYP · APARAT NA ŻYWO</span>
 <h1>Zbliż telefon do karty</h1><p>Wystarczy fragment z czytelnym tekstem.</p></div>
 <button class="mode" id="find"><svg viewBox="0 0 32 32" fill="none" stroke="currentColor" stroke-width="2.4"><circle cx="13" cy="13" r="10"/><path d="M20 20L30 30"/></svg><span><strong>Znajdź wzór</strong><small>Wystarczą numery z pola Klisze</small></span></button>
 <button class="mode" id="add"><svg viewBox="0 0 32 32" fill="none" stroke="currentColor" stroke-width="2.4"><rect x="4" y="2" width="24" height="28" rx="4"/><path d="M9 10h14M9 16h14M9 22h7"/></svg><span><strong>Zbierz dane wzoru</strong><small>Skanuj po kolei fragmenty karty</small></span></button>
 <p class="note">Po wyborze trybu włączy się aparat. Możesz też wybrać zdjęcie z galerii. Pierwszy odczyt wymaga pobrania około 10 MB.</p>
 <div class="panel"><b>Zdjęcia zostają na telefonie</b><p class="note">Wyszukiwanie korzysta z bazy Wzorów jako gość. Nowe dane możesz zapisać tylko jako szkic na tym urządzeniu.</p></div>
 <div id="saved"></div>`);
 $('#exit').onclick=null;$('#exit').textContent='Wróć do Wzorów';
 for(const key of ['find','add'])$('#'+key).onclick=()=>{mode=key;target=key==='find'?'plates':'auto';values={};scanner(true)};
 try{
  const saved=JSON.parse(localStorage.getItem('wzory.scan2.draft'));
  if(saved?.plates)button($('#saved'),'Otwórz ostatni szkic · '+saved.plates,()=>{mode='add';target='auto';values=saved;review()})
 }catch{}
}
function button(root,label,click,cls=''){
 const b=document.createElement('button');b.type='button';b.textContent=label;b.onclick=click;b.className=cls;root.append(b);return b
}
function status(text,warn=false){
 const el=$('#status');if(el){el.textContent=text;el.classList.toggle('warn',warn)}
}
function scanner(start=false){
 photo=null;
 render(`<div class="between"><h1>${mode==='find'?'Znajdź wzór':'Zbierz dane'}</h1>
 ${mode==='add'?'<button class="compact" id="auto">Automatycznie</button>':''}</div>
 <p id="hint"></p>
 <div class="viewport" hidden><video muted playsinline autoplay></video><div id="frame"></div><button id="flash" hidden>Latarka</button></div>
 <div id="picker" hidden><div id="picture"><canvas id="photo"></canvas><div id="box" hidden></div></div>
 <p class="muted">Przeciągnij palcem po zdjęciu, żeby zaznaczyć fragment. Bez zaznaczenia odczytam całe zdjęcie.</p>
 <div class="row"><button id="rotate">Obróć ↻</button><button id="reset">Cały kadr</button></div>
 <button class="primary" id="read">Odczytaj zdjęcie</button></div>
 <p role="status" id="status"></p><div id="choices"></div>
 <div class="row" id="tools"><button id="camera">Włącz aparat</button>
 <label class="file">Galeria<input id="file" type="file" accept="image/*" hidden></label>
 <label class="file" id="snap" hidden>Zdjęcie<input type="file" capture="environment" accept="image/*" hidden></label></div>
 <div id="fields"></div>
 <button id="edit">${mode==='find'?'Wpisz indeks ręcznie':'Sprawdź i popraw dane'}</button>
 ${mode==='add'?'<small>Dotknij pola, żeby odczytać je osobno lub zastąpić poprzedni wynik. Tryb automatyczny uzupełnia tylko puste pola.</small>':''}`);
 $('#camera').onclick=()=>stream?pause():camera();
 $('#edit').onclick=review;
 if($('#auto'))$('#auto').onclick=()=>selectField('auto');
 for(const input of document.querySelectorAll('input[type=file]'))input.onchange=()=>{if(input.files[0])loadPhoto(input.files[0]);input.value=''};
 drawFields();if(start)camera();else pause();
}
function drawFields(){
 $('#hint').textContent=hints[target];
 if(mode==='find')return;
 $('#auto').setAttribute('aria-pressed',target==='auto');
 $('#fields').replaceChildren();
 for(const [key,name] of Object.entries(labels)){
  const b=button($('#fields'),'',()=>selectField(key),values[key]?'done':'');
  b.setAttribute('aria-pressed',target===key);
  const title=document.createElement('b'),value=document.createElement('span');
  title.textContent=name;value.textContent=values[key]||(key==='inks'?'Opcjonalnie':'Do odczytu');b.append(title,value)
 }
 $('#edit').classList.toggle('primary',!!values.plates)
}
function selectField(key){
 if(busy){stop();$('#read').disabled=false}
 target=key;previous={};$('#choices').replaceChildren();drawFields();
 if(stream){epoch++;clearTimeout(timer);busy=false;loop(epoch)}
 else if(photo)status('Wybrano pole. Zaznacz fragment i odczytaj zdjęcie.');
 else status('Włącz aparat lub wybierz zdjęcie.')
}
function pause(msg='Aparat zatrzymany.'){
 stop();$('.viewport').hidden=true;$('#camera').textContent='Włącz aparat';$('#camera').disabled=false;
 $('#snap').hidden=false;status(msg,true)
}
async function camera(){
 stop();photo=null;const id=epoch;
 $('#choices').replaceChildren();$('#picker').hidden=true;$('#camera').disabled=true;$('#flash').hidden=true;
 status('Czekam na dostęp do aparatu…');
 try{
  if(!navigator.mediaDevices?.getUserMedia)throw Error();
  const media=await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:'environment'},width:{ideal:1920},height:{ideal:1080}},audio:false});
  if(id!==epoch){media.getTracks().forEach(t=>t.stop());return}
  stream=media;const video=$('video');video.muted=true;video.srcObject=media;
  $('.viewport').hidden=false;await video.play();if(id!==epoch)return;
  $('#camera').textContent='Pauza';$('#camera').disabled=false;$('#snap').hidden=true;
  const track=media.getVideoTracks()[0];
  track.onended=()=>{if(stream===media)pause('Utracono dostęp do aparatu. Włącz go ponownie.')};
  if(track.getCapabilities?.().torch){
   $('#flash').hidden=false;
   $('#flash').onclick=async()=>{try{await track.applyConstraints({advanced:[{torch:!light}]});light=!light;$('#flash').textContent=light?'Zgaś':'Latarka'}catch{status('Latarka jest niedostępna.',true)}}
  }
  status('Ustaw tekst poziomo w ramce.');loop(id)
 }catch(e){if(id===epoch)pause(e.name==='NotAllowedError'?'Brak zgody na aparat. Zezwól na dostęp w przeglądarce lub wybierz zdjęcie.':'Aparat niedostępny. Wybierz zdjęcie lub spróbuj ponownie.')}
}
function crop(image,x,y,w,h){
 const c=document.createElement('canvas'),s=Math.min(1,2400/Math.max(w,h));
 c.width=Math.max(1,Math.round(w*s));c.height=Math.max(1,Math.round(h*s));
 c.getContext('2d').drawImage(image,x,y,w,h,0,0,c.width,c.height);return c
}
function capture(){
 const video=$('video'),v=video.getBoundingClientRect(),r=$('#frame').getBoundingClientRect();
 const scale=Math.min(video.videoWidth/v.width,video.videoHeight/v.height);
 const w=r.width*scale,h=r.height*scale;
 return crop(video,(video.videoWidth-w)/2,(video.videoHeight-h)/2,w,h)
}
async function recognize(c,id,live){
 let timeout;
 try{
  const text=await Promise.race([LiveOCR.read(c,target,msg=>{if(id===epoch&&!previous.ready)status(msg)}),
   new Promise((_,reject)=>{timeout=setTimeout(()=>reject(Error('timeout')),35000)})]);
  if(id===epoch)accept(ScanFields.parse(text,target),live)
 }catch(e){
  if(id!==epoch)return;
  const msg='Nie udało się odczytać obrazu. Sprawdź internet i spróbuj ponownie.';
  if(live)pause(msg);else{LiveOCR.stop();status(msg,true)}
 }finally{clearTimeout(timeout)}
}
async function loop(id){
 if(id!==epoch||!stream)return;
 const c=capture();
 if(!LiveOCR.sharp(c)){previous={};status('Przytrzymaj telefon i ustaw ostrość na tekście.')}
 else await recognize(c,id,true);
 if(id===epoch&&stream)timer=setTimeout(()=>loop(id),380)
}
function found(index){
 photo=null;render('');ScanResults.show(stage,index,()=>{values={};scanner(true)})
}
function vibrate(){try{navigator.vibrate?.(60)}catch{}}
function choices(plates){
 const root=$('#choices');root.replaceChildren();
 for(const p of plates)button(root,p.index+' · '+p.count+' szt.',()=>{
  if(mode==='find')return found(p.index);
  values.plates=p.index;root.replaceChildren();target='auto';drawFields();status('Zapisano indeks '+p.index);vibrate()
 })
}
function accept(data,live){
 const next={ready:true},taken=[],pending=[];
 const plates=data.plates||[];
 if(plates.length>1&&(!values.plates||target==='plates')){
  if(live)pause();
  choices(plates);status('Różne indeksy. Wybierz właściwy, najczęstszy jest na górze.',true);return
 }
 for(const k of Object.keys(labels)){
  if(target==='auto'&&values[k])continue;
  const v=k==='plates'?plates[0]?.index:k==='inks'?data.inks?.join(', '):data[k];
  if(!v||((k==='client'||k==='motif')&&!/\p{L}{2}/u.test(v)))continue;
  next[k]=v;
  if(live&&previous[k]!==v){pending.push(v);continue}
  if(mode==='find'){vibrate();return found(v)}
  values[k]=v;taken.push(labels[k])
 }
 previous=next;
 if(taken.length){
  vibrate();target='auto';drawFields();$('#frame').classList.add('ok');
  status('✓ '+taken.join(', ')+'. Możesz przejść do kolejnego pola.');
  if(Object.keys(labels).every(k=>values[k])&&live){pause();status('Wszystkie pola gotowe. Sprawdź odczyt.')}
 }else if(pending.length){
  $('#frame').classList.remove('ok');
  status('Przytrzymaj jeszcze chwilę · '+pending.join(' · ').slice(0,90))
 }else{
  $('#frame').classList.remove('ok');
  const complete=values.plates&&values.client&&values.motif;
  status(mode==='find'?'Nie widzę indeksu. Pokaż numery z ukośnikiem.':complete?'Główne pola gotowe. Możesz jeszcze odczytać farby.':'Pokaż nagłówek z tekstem lub dotknij wybranego pola.',!live)
 }
 if(!live&&mode==='add'&&data.otherInks?.length){
  for(const name of data.otherInks)button($('#choices'),'+ '+name+' (niepewny odczyt)',e=>{
   values.inks=[values.inks,name].filter(Boolean).join(', ');drawFields();e.currentTarget.remove()
  })
 }
}
async function loadPhoto(file){
 pause();const id=epoch;
 $('#choices').replaceChildren();$('#picker').hidden=true;status('Wczytuję zdjęcie…');
 try{
  let img;
  if(window.createImageBitmap)img=await createImageBitmap(file).catch(()=>null);
  if(!img){
   img=new Image();const url=URL.createObjectURL(file);
   try{img.src=url;await img.decode()}finally{URL.revokeObjectURL(url)}
  }
  if(id!==epoch){img.close?.();return}
  photo=crop(img,0,0,img.width,img.height);img.close?.();
  $('#picker').hidden=false;$('#read').disabled=false;
  paint();status('Ustaw tekst poziomo i odczytaj zdjęcie.');
 }catch{if(id===epoch)status('Nie mogę otworzyć tego zdjęcia. Wybierz inne.',true)}
}
function paint(){
 const c=$('#photo'),box=$('#box');
 c.width=photo.width;c.height=photo.height;c.getContext('2d').drawImage(photo,0,0);
 $('#picture').style.width=(47*photo.width/photo.height)+(CSS.supports('height:1svh')?'svh':'vh');
 let anchor;
 function reset(){rect=null;box.hidden=true;$('#choices').replaceChildren()}
 reset();
 const point=e=>{
  const r=c.getBoundingClientRect(),unit=n=>Math.min(1,Math.max(0,n));
  return {x:unit((e.clientX-r.left)/r.width),y:unit((e.clientY-r.top)/r.height)}
 };
 c.onpointerdown=e=>{if(!busy){reset();anchor=point(e);c.setPointerCapture(e.pointerId)}};
 c.onpointermove=e=>{
  if(!anchor)return;
  const p=point(e);
  rect={x:Math.min(anchor.x,p.x),y:Math.min(anchor.y,p.y),w:Math.abs(anchor.x-p.x),h:Math.abs(anchor.y-p.y)};
  Object.assign(box.style,{left:rect.x*100+'%',top:rect.y*100+'%',width:rect.w*100+'%',height:rect.h*100+'%'});
  box.hidden=false
 };
 c.onpointerup=c.onpointercancel=()=>{anchor=null;if(!rect||rect.w*c.width<30||rect.h*c.height<12)reset()};
 $('#reset').onclick=reset;
 $('#rotate').onclick=()=>{
  if(busy)return;
  const r=document.createElement('canvas');r.width=c.height;r.height=c.width;
  const g=r.getContext('2d');g.translate(r.width,0);g.rotate(Math.PI/2);g.drawImage(c,0,0);photo=r;paint()
 };
 $('#read').onclick=async()=>{
  if(busy)return;
  const id=epoch;busy=true;$('#read').disabled=true;$('#choices').replaceChildren();previous={};
  const frame=rect?crop(c,rect.x*c.width,rect.y*c.height,rect.w*c.width,rect.h*c.height):c;
  await recognize(frame,id,false);
  if(id===epoch){busy=false;$('#read').disabled=false}
 }
}
function review(){
 photo=null;
 render('<h1>'+(mode==='find'?'Wpisz indeks':'Sprawdź dane')+'</h1><form id="review"></form><p id="status" role="status"></p><button id="back">Wróć do skanowania</button>');
 const form=$('#review');
 const keys=mode==='find'?['plates']:Object.keys(labels);
 for(const key of keys){
  const label=document.createElement('label');
  label.textContent=key==='plates'?'Indeks klisz':key==='inks'?'Farby po przecinku':labels[key];
  const field=document.createElement(key==='motif'?'textarea':'input');
  field.name=key;field.value=values[key]||'';
  if(key==='plates'){field.placeholder='1/198';field.required=true}
  field.oninput=()=>values[key]=field.value.trim();
  label.append(field);form.append(label)
 }
 const submit=document.createElement('button');submit.className='primary';submit.textContent=mode==='find'?'Szukaj w bazie':'Zapisz szkic na telefonie';form.append(submit);
 if(mode==='add')form.append('Szkic zastąpi poprzedni na tym urządzeniu. Dane nie trafią do bazy Wzorów.');
 form.onsubmit=e=>{
  e.preventDefault();
  const index=form.elements.plates.value.replace(/\s/g,'');
  if(!/^\d{1,3}\/\d{1,4}$/.test(index))return status('Wpisz indeks w formacie 1/198.',true);
  if(mode==='find')return found(index);
  values.plates=index;
  try{localStorage.setItem('wzory.scan2.draft',JSON.stringify(values));status('Zapisano szkic na tym urządzeniu.')}
  catch{status('Nie udało się zapisać szkicu.',true)}
 };
 $('#back').onclick=()=>scanner(true)
}
document.addEventListener('visibilitychange',()=>{
 if(document.hidden&&$('.viewport')&&(stream||$('#camera').disabled))pause('Aparat zatrzymany. Włącz ponownie, żeby kontynuować.')
});
window.addEventListener('pagehide',stop);
home();
