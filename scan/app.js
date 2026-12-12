'use strict'
const $=s=>document.querySelector(s),stage=$('#stage')
const esc=v=>String(v??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
let session,db,mode,photo,parsed,generation=0
const host=window.frameElement?.scanner
function aliasKey(){return 'wzory.scan.aliases.v1.'+session.user.name}
function aliases(){
 try{const items=JSON.parse(localStorage.getItem(aliasKey()));return Array.isArray(items)?items:[]}catch{return []}
}
function saveAliases(items){
 try{localStorage.setItem(aliasKey(),JSON.stringify(items))}
 catch{alert('Nie udało się zapisać aliasów na tym urządzeniu.')}
}
function knownAlias(client){
 return aliases().some(a=>a.id===client[0]&&eq(a.number,client[1])&&clientKey(a.name)===clientKey(parsed.client))
}
function aliasList(){
 const items=aliases()
 if(!items.length)return
 const details=document.createElement('details')
 details.id='aliases'
 details.innerHTML='<summary>Zapamiętane nazwy ('+items.length+')</summary>'
 items.forEach((a,i)=>{
  const row=document.createElement('div')
  row.className='panel'
  row.innerHTML=esc(a.name)+' → '+esc(a.number)+' · '+esc(a.client)+'<button>Zapomnij</button>'
  row.querySelector('button').onclick=()=>{
   saveAliases(items.filter((_,index)=>index!==i))
   details.remove();aliasList()
   if($('#aliases'))$('#aliases').open=true
  }
  details.append(row)
 })
 stage.append(details)
}
const api='https://soma3-wzory-api.pileksoftware.workers.dev/api/'
async function request(path,data){
 const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),18000)
 try{
 const r=await fetch(api+path,{method:data?'POST':'GET',headers:data?{'Content-Type':'application/json'}:session?{Authorization:'Bearer '+session.token}:{},body:data?JSON.stringify(data):undefined,signal:controller.signal})
 if(!r.ok)throw Error(r.status===401?'Sprawdź PIN lub zaloguj się ponownie.':'Nie udało się połączyć z bazą. Spróbuj ponownie.')
 return await r.json()
 }finally{clearTimeout(timer)}
}
function screen(html){stage.innerHTML=html;scrollTo(0,0)}
function home(){
 generation++;photo=null;parsed=null
 if(host){
  if(host.guest)return choose('find')
  screen('<span class="tag">Karta produkcyjna</span><h1>Co chcesz zrobić?</h1><button class="primary" id="find">Znajdź wzór ze zdjęcia</button><button id="add">Dodaj wzór ze zdjęcia</button><p><small>Zdjęcie zostaje na tym urządzeniu.</small></p>')
  $('#find').onclick=()=>choose('find')
  $('#add').onclick=()=>choose('add')
  aliasList()
  return
 }
 screen('<span class="tag">Wersja próbna</span><h1>Skanuj kartę produkcyjną</h1><p>Odczytaj indeks klisz i znajdź wzór w bazie.</p>'+
 (session?'<p>'+esc(session.user.name)+' <button id="logout">Wyloguj</button></p>':'')+
 '<button class="primary" id="find">Znajdź wzór ze zdjęcia</button>'+
 (session&&session.user.role!=='guest'?'<button id="add">Dodaj wzór ze zdjęcia</button>':'<button id="login">Zaloguj się, żeby dodać wzór</button>')+
 '<div class="panel"><b>Zdjęcie zostaje na telefonie</b><p>Do wyszukiwania wystarczy tryb Gościa. Szkice operatora zapisują się tylko na tym urządzeniu.</p></div><p role="status"></p>')
 $('#find').onclick=()=>session?choose('find'):login('Gość','','find')
 if($('#login'))$('#login').onclick=users
 if($('#add'))$('#add').onclick=()=>choose('add')
 if($('#logout'))$('#logout').onclick=()=>{session=db=null;home()}
 if(session)aliasList()
}
async function users(){
 const id=++generation
 screen('<p role="status">Pobieram listę osób…</p>')
 try{const data=await request('users');if(id!==generation)return
 screen('<h1>Wybierz osobę</h1>'+data.users.filter(u=>u.role!=='guest').map(u=>'<button class="user">'+esc(u.name)+'</button>').join('')+'<button id="guest">Gość · tylko wyszukiwanie</button>')
 $('#guest').onclick=()=>login('Gość','','find')
 for(const button of document.querySelectorAll('.user'))button.onclick=()=>{
 const name=button.textContent
 screen('<h1>'+esc(name)+'</h1><form><label>PIN<input type="password" required autocomplete="off"></label><button class="primary">Zaloguj się</button></form><p role="status"></p>')
 $('form').onsubmit=e=>{e.preventDefault();login(name,$('input').value)}
 }
 }catch(e){if(id===generation)failure(e)}
}
function failure(e){screen('<h1>Spróbuj ponownie</h1><p>'+esc(e.message)+'</p><button id="retry">Wróć na początek</button>');$('#retry').onclick=home}
async function login(name,pin,next){
 const id=++generation
 screen('<p>Łączę z bazą…</p>')
 try{const user=await request('login',{name,pin});if(id!==generation)return
 session=user;next?choose(next):home()
 }catch(e){if(id===generation)failure(e)}
}
function choose(action){
 mode=action
 screen('<span class="tag">'+(mode==='find'?'Wyszukiwanie':'Nowy szkic')+'</span><h1>'+(mode==='find'?'Znajdź wzór ze zdjęcia':'Dodaj wzór ze zdjęcia')+'</h1><p>Ustaw telefon nad kartą. Zmieść całą tabelę w kadrze, a szczególnie prawą kolumnę z kliszami.</p><label class="file primary"><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" style="vertical-align:-5px" aria-hidden="true"><path d="M3 6h4l2-3h6l2 3h4q2 0 2 2v11q0 2-2 2H3q-2 0-2-2V8q0-2 2-2Z"/><circle cx="12" cy="13" r="4"/></svg> Zrób zdjęcie<input type="file" capture="environment" accept="image/*" hidden></label><label class="file">Wybierz z galerii<input type="file" accept="image/*" hidden></label><button id="manual">Wpisz indeks ręcznie</button><p><small>Pierwszy odczyt wymaga pobrania ok. 10 MB danych językowych i silnika OCR.</small></p>')
 $('#manual').onclick=()=>{photo=null;parsed=CardParser.parse({});review()}
 if(host){
  $('#stage .tag').textContent=mode==='add'?'Nowy wzór':'Wyszukiwanie'
  if(!host.guest){
   const back=document.createElement('button')
   back.textContent='Zmień tryb';back.onclick=home;stage.append(back)
  }else aliasList()
 }
 for(const input of document.querySelectorAll('input'))input.onchange=()=>{if(input.files[0])scan(input.files[0])}
}
async function scan(file){
 const id=++generation;photo=null
 screen('<h1>Odczytuję kartę</h1><progress></progress><p role="status">Otwieram zdjęcie…</p>')
 try{
 let img
 if(typeof createImageBitmap==='function')img=await createImageBitmap(file).catch(()=>null)
 if(!img){
  img=new Image()
  const url=URL.createObjectURL(file)
  try{img.src=url;await img.decode()}finally{URL.revokeObjectURL(url)}
 }
 if(id!==generation){img.close?.();return}
 const ratio=Math.min(1,2200/Math.max(img.width,img.height)),c=canvas(Math.round(img.width*ratio),Math.round(img.height*ratio))
 c.getContext('2d').drawImage(img,0,0,c.width,c.height)
 img.close?.()
 const result=await readCard(c,msg=>{if(id===generation)$('[role=status]').textContent=msg})
 if(id!==generation)return
 photo=result.src;parsed=CardParser.parse(result.raw);review()
 }catch(e){if(id!==generation)return
 parsed=CardParser.parse({});review(e.message.startsWith('Nie widzę')?e.message:'Nie udało się odczytać zdjęcia. Wybierz inne zdjęcie lub wpisz indeks ręcznie.')}
}
function review(error=''){
 const list=parsed.indices,tied=list.length>1&&list[0].count===list[1].count
 screen('<h1>Sprawdź odczyt</h1><div id="image"></div><p class="notice">'+esc(error||(tied?'Tyle samo klisz dla kilku indeksów. Wybierz właściwy.':list.length>1?'Proponuję najczęstszy indeks. Sprawdź, czy dotyczy tego wzoru.':photo&&!list.length?'Nie udało się rozpoznać indeksu. Wpisz go poniżej.':''))+'</p><div class="chips">'+list.map(x=>'<button data-index="'+esc(x.index)+'">'+esc(x.index)+' · '+x.count+' szt.</button>').join('')+'</div><form><label>Indeks klisz<input id="idx" required placeholder="1/115" value="'+esc(parsed.idx??(tied?'':list[0]?.index))+'"></label><label>Klient z karty<input id="client" value="'+esc(parsed.client)+'"></label><label>Nazwa wzoru<textarea id="name" rows="2">'+esc(parsed.name)+'</textarea></label>'+(mode==='add'?'<label>Farby oddzielone przecinkiem<input id="inks" value="'+esc(parsed.inks.join(', '))+'"></label>':'')+'<button class="primary">'+(mode==='find'?'Szukaj w bazie':'Sprawdź klienta i wzór')+'</button></form><button id="again">Inne zdjęcie</button><p role="status"></p>')
 if(photo){photo.className='preview';$('#image').append(photo)}
 if($('#inks')&&parsed.otherInks?.length){
  const extra=document.createElement('details')
  const suggestions=parsed.otherInks.filter(name=>!parsed.inks.includes(name))
  extra.innerHTML='<summary>Niepewne odczyty farb ('+suggestions.length+')</summary><small>Dotknij tylko tych, które chcesz dodać.</small><div class="chips"></div>'
  for(const name of suggestions){
   const button=document.createElement('button')
   button.type='button';button.textContent='+ '+name
   button.onclick=()=>{
    const field=$('#inks')
    field.value=[...new Set([...field.value.split(',').map(s=>s.trim()).filter(Boolean),name])].join(', ')
    button.remove()
    const count=extra.querySelectorAll('button').length
    if(count)extra.querySelector('summary').textContent='Niepewne odczyty farb ('+count+')'
    else extra.remove()
   }
   extra.querySelector('.chips').append(button)
  }
  if(suggestions.length)$('#inks').closest('label').after(extra)
 }
 for(const b of document.querySelectorAll('[data-index]'))b.onclick=()=>$('#idx').value=b.dataset.index
 $('#again').onclick=()=>choose(mode)
 $('form').onsubmit=async e=>{
 e.preventDefault();const m=$('#idx').value.match(/^\s*(\d+)\s*\/\s*(\d+)\s*$/)
 if(!m){$('[role=status]').textContent='Wpisz numer klienta i wzoru, np. 1/115.';return}
 parsed.idx=m[1]+'/'+m[2];parsed.client=$('#client').value.trim();parsed.name=$('#name').value.trim()
 if($('#inks'))parsed.inks=[...new Set($('#inks').value.split(',').map(CardParser.ink).filter(Boolean))]
 const id=++generation;$('form button').disabled=true;$('[role=status]').textContent='Sprawdzam bazę…'
 try{const sheets=host?await host.snapshot():(await request('bootstrap')).sheets;if(id!==generation)return;db=sheets;match(m[1],m[2])}
 catch(e){if(id===generation){$('form button').disabled=false;$('[role=status]').textContent=e.message}}
 }
}
const eq=(a,b)=>String(a).trim().replace(/^0+(?=\d)/,'')===String(b).trim().replace(/^0+(?=\d)/,'')
function match(n,num){
 const clients=db.Klienci.slice(1).filter(r=>eq(r[1],n))
 if(clients.length===1){
  const client=clients[0]
  if(!parsed.client||namesAgree(parsed.client,client[2])||knownAlias(client))return result(client,num)
  screen('<span class="tag">'+esc(parsed.idx)+'</span><h1>Czy chodzi o tego klienta?</h1>'+
   '<p class="notice">Nazwy się różnią. Sprawdź numer klienta i obie nazwy.</p>'+
   '<article class="panel"><small>Na karcie</small><p>'+esc(parsed.client)+'</p>'+
   '<small>W bazie · klient nr '+esc(client[1])+'</small><p><strong>'+esc(client[2])+'</strong></p></article>'+
   '<label class="alias-option"><input id="rememberAlias" type="checkbox"> Zapamiętaj tę nazwę na tym urządzeniu</label>'+
   '<button id="confirmClient" class="primary">Tak, to ten klient</button><button id="back">Nie, popraw dane</button>')
  $('#confirmClient').onclick=()=>{
   if($('#rememberAlias').checked&&!knownAlias(client)){
    saveAliases([...aliases(),{id:client[0],number:client[1],client:client[2],name:parsed.client}])
   }
   result(client,num)
  }
  $('#back').onclick=()=>review()
  return
 }
 screen('<h1>'+(clients.length?'Wybierz klienta':'Nie znaleziono klienta')+'</h1><p>Klient '+esc(n)+' · '+esc(parsed.client)+'</p>'+clients.map((r,i)=>'<button data-i="'+i+'">'+esc(r[2])+'</button>').join('')+
 (!clients.length&&mode==='add'?'<label>Potwierdź nazwę nowego klienta<input id="new" value="'+esc(parsed.client)+'"></label><button id="create" class="primary">Utwórz klienta w szkicu</button>':'')+'<button id="back">Popraw dane</button>')
 for(const b of document.querySelectorAll('[data-i]'))b.onclick=()=>result(clients[b.dataset.i],num)
 if($('#create')){
  if(host)$('#create').textContent='Przejdź do formularza klienta'
  $('#create').onclick=()=>{const name=$('#new').value.trim();if(!name)return $('#new').focus();parsed.client=name;draft(['',n,name],num)}
 }
 $('#back').onclick=()=>review()
}
function clientKey(value){
 const words=String(value??'').toLowerCase().normalize('NFKD').replace(/\p{M}/gu,'')
  .replaceAll('ł','l').replace(/[^\p{L}\d]+/gu,' ').trim()
 return words.replace(/\s+(?:s\s*p(?:olka)?\s*z\s*o(?:\s*o)?|spolka z ograniczona odpowiedzialnoscia|s\s*a|spolka akcyjna|sp k|gmbh|ltd)$/u,'')
}
function namesAgree(a,b){
 const x=clientKey(a),y=clientKey(b)
 if(x.replaceAll(' ','')===y.replaceAll(' ',''))return true
 const [short,long]=x.length<=y.length?[x,y]:[y,x]
 // A shortened name must match whole words, not part of a different brand.
 return short.replaceAll(' ','').length>=4&&(' '+long+' ').includes(' '+short+' ')
}
function result(client,num){
 const row=db.Wzory.slice(1).filter(r=>String(r[3])===String(client[0])&&eq(r[1],num)).sort((a,b)=>Number(b[0])-Number(a[0]))[0]
 if(host&&row)return host.open(row[0],client[0])
 if(host&&mode==='add')return draft(client,num)
 screen('<span class="tag">'+esc(parsed.idx)+'</span><h1>'+esc(row?row[2]:'Nie znaleziono wzoru nr '+num)+'</h1><p>Klient nr '+esc(client[1])+' · '+esc(client[2])+'</p>'+
 (!row&&parsed.name?'<div class="panel"><small>Motyw z karty</small><br>'+esc(parsed.name)+'</div>':'')+
 (row?'<h2>Sekcje i wałki</h2>'+db.Sekcje.slice(1).filter(r=>String(r[0])===String(row[0])&&(r[2]||r[3])).sort((a,b)=>a[1]-b[1]).map(r=>'<div class="result"><b>'+esc(r[1])+'</b>'+esc(r[2])+' · '+esc(r[3])+'</div>').join('')+db.Uwagi.slice(1).filter(r=>String(r[0])===String(row[0])).map(r=>'<p class="panel">'+esc(r[3])+'<br><small>'+esc(r[1])+'</small></p>').join(''):'')+
 (mode==='add'?'<button id="draft" class="primary">'+(row?'Przygotuj osobny szkic':'Uzupełnij sekcje')+'</button>':'')+'<button id="back">Popraw dane</button><button id="next">Skanuj kolejną kartę</button>')
 if($('#draft'))$('#draft').onclick=()=>draft(client,num)
 $('#back').onclick=()=>review();$('#next').onclick=()=>choose(mode)
}
function draft(client,number){
 if(mode!=='add'||session.user.role==='guest')return
 if(host)return host.add(client,{number,name:parsed.name,inks:[...parsed.inks]})
 showScanForm({client:client[1]+' · '+client[2],number,name:parsed.name,inks:parsed.inks,colors:Object.fromEntries(db.kolor.slice(1)),aniloxy:db.Aniloxy.slice(1).map(r=>r[0]),back:()=>review()})
 scrollTo(0,0)
}
if(host){
 session={user:{name:host.owner,role:host.guest?'guest':'operator'}}
 document.body.classList.toggle('light-mode',host.light)
 $('footer').hidden=true
 $('#home').textContent='Zamknij'
 $('#home').onclick=host.close
}else $('#home').onclick=home
home()
