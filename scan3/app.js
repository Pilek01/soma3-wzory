(() => {
 'use strict';
 const $=s=>document.querySelector(s), stage=$('#stage'), host=window.frameElement?.scanner;
 if(!host){location.replace('../');return}
 document.body.classList.toggle('light-mode',host.light);
 $('#close').onclick=()=>host.close();
 const same=(a,b)=>String(a).trim().replace(/^0+(?=\d)/,'')===String(b).trim().replace(/^0+(?=\d)/,'');
 const parseIndex=s=>String(s).trim().match(/^(\d{1,3})\s*\/\s*(\d{1,4})$/);
 const addMode=host.mode==='add'&&!host.guest;
 const aliasKey='wzory.scan.aliases.v1.'+host.owner;
 let card={values:{plates:'',client:'',motif:'',inks:[]}},db=host.snapshot(),uncertain=[];
 const values=()=>card.values;
 function el(tag,text,parent=stage){
  const node=document.createElement(tag);node.textContent=text;parent.append(node);return node
 }
 function button(text,action,primary=false,parent=stage){
  const b=el('button',text,parent);b.type='button';b.onclick=action;if(primary)b.className='primary';return b
 }
 function decision(title,detail){
  stage.className='decision';stage.replaceChildren();scrollTo(0,0);
  el('h1',title);if(detail)el('p',detail);
 }
 function aliases(){
  try{const a=JSON.parse(localStorage.getItem(aliasKey));return Array.isArray(a)?a:[]}catch{return []}
 }
 function storeAliases(a){
  try{localStorage.setItem(aliasKey,JSON.stringify(a))}catch{alert('Nie udało się zapisać aliasów na tym urządzeniu.')}
 }
 function aliasList(){
  const a=aliases();if(!a.length)return;
  const list=el('details','');list.className='alias-list';
  el('summary','Zapamiętane nazwy ('+a.length+')',list);
  a.forEach((item,i)=>button('Zapomnij · '+item.name+' → '+item.client,()=>{
   storeAliases(a.filter((_,k)=>i!==k));list.remove();aliasList()
  },false,list))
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
 function save(){
  if(!Object.values(values()).some(x=>x.length)&&!card.formDraft){host.discard();return}
  if(!host.save(card)&&$('#entryStatus'))$('#entryStatus').textContent='Brak miejsca na szkic. Nie zamykaj formularza przed zapisem.';
 }
 function matching(n){return db.clients.filter(c=>same(c.number,n))}
 function pattern(c,num){return db.patterns.find(p=>p.clientId===c.id&&same(p.number,num))}
 function matchesName(c){
  const name=values().client.trim();
  return !name||namesAgree(name,c.name)||aliases().some(a=>a.id===c.id&&same(a.number,c.number)&&clientKey(a.name)===clientKey(name))
 }
 function check(key){
  const v=values(),m=parseIndex(v.plates);
  if(key==='client')card.auto=false;
  if(key==='plates'&&card.auto){v.client='';card.auto=false}
  const clientStatus=$('#clientStatus'),plateStatus=$('#plateStatus');
  clientStatus.replaceChildren();plateStatus.replaceChildren();
  if(m){
   const list=matching(m[1]);
   if(list.length===1){
    const c=list[0];
    if(!v.client.trim()&&key!=='client'){v.client=c.name;card.auto=true}
    clientStatus.textContent=matchesName(c)?'W bazie · '+c.name:'Sprawdź nazwę. W bazie · '+c.name;
    const existing=pattern(c,m[2]);
    if(existing)button('Wzór już istnieje · '+existing.name,()=>resolveIndex(v.plates),false,plateStatus);
   }else clientStatus.textContent=list.length?'Kilku klientów z tym numerem. Wybierzesz firmę przed przejściem dalej.':'Nowy klient. Wpisz nazwę lub zrób zdjęcie.';
  }
  if(key!=='client')$('#client').value=v.client;
  if(key){
   if(card.formDraft){
    card.formDraft.name=v.motif;
    if(m)card.formDraft.number=m[2];
   }
   save()
  }
 }
 function entry(message=''){
  stage.className='';stage.replaceChildren();
  Entry.open(stage,values(),{photo,change:check,next:()=>resolveIndex(values().plates)});
  const sources=el('div','',$('.entry-intro'));sources.className='sources';
  button('Galeria',()=>pickField('gallery'),false,sources);
  if(PhotoEditor.hasLast?.())button('Użyj ostatniego zdjęcia',()=>pickField('reuse'),false,sources);
  $('#entryStatus').textContent=message;
  check();
  const extra=el('div','');extra.id='extra';
  if(uncertain.length){
   el('small','Niepewne odczyty · dotknij, aby dodać',extra);
   el('br','',extra);
   for(const name of uncertain)button('+ '+name,()=>{
    if(!values().inks.includes(name))values().inks.push(name);
    uncertain=uncertain.filter(s=>s!==name);save();entry()
   },false,extra)
  }
  aliasList();scrollTo(0,0)
 }
 function pickField(source){
  decision(source==='reuse'?'Użyj ostatniego zdjęcia':'Wybierz z galerii','Które pole chcesz odczytać?');
  for(const [key,title] of Object.entries({plates:'Klisze',client:'Klient',motif:'Nazwa wzoru',inks:'Farby'})){
   button(title,()=>photo(key,source))
  }
  button('Wróć',()=>entry())
 }
 function photo(key,source='capture'){
  if(Object.values(values()).some(x=>x.length))save();
  stage.className='';stage.replaceChildren();scrollTo(0,0);
  PhotoEditor.open(stage,key,async canvas=>{
   decision('Odczytuję zdjęcie','Przy pierwszym odczycie pobieram dane językowe.');
   let timer;
   try{
    const raw=await Promise.race([LiveOCR.read(canvas,key),new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error()),40000)})]);
    const data=ScanFields.parse(raw,key);
    if(key==='plates'&&data.plates?.length>1){
     decision('Wybierz indeks','Najczęstszy indeks znajduje się na górze.');
     for(const p of data.plates)button(p.index+' · '+p.count+' szt.',()=>applyPhoto(key,p.index));
     button('Wróć do danych',()=>entry());return
    }
    const value=key==='plates'?data.plates?.[0]?.index:data[key];
    if(key==='inks')uncertain=data.otherInks||[];
    if(!value?.length){entry('Brak pewnego odczytu. Wpisz dane lub powtórz zdjęcie.');return}
    applyPhoto(key,value)
   }catch{LiveOCR.stop();entry('Nie udało się odczytać zdjęcia. Sprawdź połączenie lub wpisz dane ręcznie.')}
   finally{clearTimeout(timer)}
  },()=>entry(),source)
 }
 function applyPhoto(key,value){
  const v=values();
  v[key]=key==='inks'?[...new Set([...v.inks,...value])]:value;
  if(key==='client')card.auto=false;
  if(key==='plates'&&card.auto){v.client='';card.auto=false}
  entry('Sprawdź odczyt przed przejściem dalej.');check(key)
 }
 function startSearch(){
  stage.className='';stage.replaceChildren();LiveSearch.open(stage,resolveIndex)
 }
 function back(){if(addMode)entry();else startSearch()}
 async function resolveIndex(raw){
  const m=parseIndex(raw);
  if(!m){if(addMode){$('#entryStatus').textContent='Wpisz indeks klisz, np. 1/198.';$('#plates').focus()}else startSearch();return}
  if(addMode){values().plates=m[1]+'/'+m[2];save()}
  decision('Sprawdzam bazę…',m[1]+'/'+m[2]);
  try{db=await host.refresh()}catch(e){
   decision('Nie udało się sprawdzić bazy',e.message);
   button('Spróbuj ponownie',()=>resolveIndex(raw),true);button('Wróć',back);return
  }
  const list=matching(m[1]);
  if(!list.length){
   if(!addMode){decision('Nie znaleziono klienta','Klient nr '+m[1]);button('Skanuj ponownie',back,true);return}
   if(card.auto){values().client='';card.auto=false}
   if(!values().client.trim()){entry('Podaj nazwę nowego klienta.');$('#client').focus();return}
   if(!values().motif.trim()){entry('Podaj nazwę wzoru.');$('#motif').focus();return}
   decision('Dodać nowego klienta?',m[1]+' · '+values().client.trim());
   button('Przejdź do formularza klienta',()=>handoff({id:'',number:m[1],name:values().client.trim()}),true);
   button('Popraw dane',back);return
  }
  if(list.length>1){
   decision('Wybierz klienta','Numer '+m[1]+(values().client?' · '+values().client:''));
   for(const c of list)button(c.name,()=>select(c,m[2]));
   button('Wróć',back);return
  }
  const c=list[0];
  if(addMode&&!card.auto&&!matchesName(c)){
   decision('Czy chodzi o tego klienta?','Na karcie · '+values().client);
   el('h2','W bazie · '+c.number+' · '+c.name);
   const label=el('label',''),box=el('input','',label);box.type='checkbox';
   label.append('Zapamiętaj tę nazwę na tym urządzeniu');
   button('Tak, to ten klient',()=>{
    if(box.checked)storeAliases([...aliases(),{id:c.id,number:c.number,client:c.name,name:values().client.trim()}]);
    select(c,m[2])
   },true);button('Nie, popraw dane',back);return
  }
  select(c,m[2])
 }
 function select(c,num){
  const p=pattern(c,num);
  if(!addMode){
   if(p)return host.open(p.id,c.id);
   decision('Nie znaleziono wzoru nr '+num,c.number+' · '+c.name);
   button('Skanuj ponownie',back,true);return
  }
  if(p){
   decision('Ten wzór jest już w bazie',c.number+'/'+num+' · '+c.name);
   el('h2',p.name);
   el('p','Nowa wersja zachowa nazwę i historię wzoru. Sekcje możesz zmienić przed zapisaniem.');
   button('Otwórz wzór',()=>host.open(p.id,c.id),true);
   button('Dodaj nową wersję',()=>handoff(c,p.id));button('Popraw indeks',back);return
  }
  if(!values().motif.trim()){entry('Wpisz nazwę wzoru lub zrób zdjęcie.');$('#motif').focus();return}
  handoff(c)
 }
 function handoff(client,versionId=''){
  if(card.formDraft&&(card.clientId!==client.id||card.versionId!==versionId)){
   if(!confirm('Zmieniono klienta lub wersję wzoru. Przejść dalej bez sekcji poprzedniego szkicu?'))return;
   delete card.formDraft
  }
  values().client=client.name;values().motif=values().motif.trim();
  save();host.add(client,card,versionId)
 }
 if(!addMode)startSearch();
 else if(host.draft?.values){
  const d=host.draft;
  decision('Dokończyć wzór?', [d.values.plates,d.values.client,d.values.motif].filter(Boolean).join(' · '));
  button('Kontynuuj',()=>{
   card=d;
   if(d.formDraft&&!d.versionId){
    if(d.formDraft.name)values().motif=d.formDraft.name;
    if(d.formDraft.number&&parseIndex(values().plates))values().plates=values().plates.split('/')[0]+'/'+d.formDraft.number;
   }
   entry()
  },true);
  button('Odrzuć i zacznij od nowa',()=>{if(confirm('Usunąć zapisany szkic?')){host.discard();entry()}})
 }else entry()
})();
