function showScanForm({client,number,name,inks,colors,aniloxy,back}){
 const key='scan-draft-v1:'+client+':'+number
 screen('<span class="tag">Szkic na telefonie</span><h1>'+esc(client)+'</h1><label>Numer wzoru<input id="number" value="'+esc(number)+'"></label><label>Nazwa wzoru<textarea id="title">'+esc(name)+'</textarea></label><div id="sections"></div><label>Uwagi<textarea id="note"></textarea></label><button class="primary" id="save">Zapisz szkic na telefonie</button><p role="status"></p><button id="back">Wróć do odczytu</button>')
 const palette={black:'#111',cyan:'#00aeef',yellow:'#ffda00',magenta:'#ed008c',...Object.fromEntries(Object.entries(colors).map(([k,v])=>[k.toLowerCase(),v]))}
 const buttons=(items,dots)=>items.map(item=>{
 const hex=palette[String(item).toLowerCase()]
 return '<button data-value="'+esc(item)+'">'+(dots&&/^#[a-f0-9]{6}$/i.test(hex)?'<i class="dot" style="background:'+hex+'"></i>':'')+esc(item)+'</button>'
 }).join('')
 for(let i=1;i<=10;i++){
 const section=document.createElement('details')
 section.innerHTML='<summary>Sekcja '+i+'<span>—</span></summary><label>Farba<input placeholder="Nazwa lub numer"></label><div class="chips">'+buttons(inks,true)+'</div><label>Wałek rastrowy<input placeholder="Anilox"></label><div class="chips">'+buttons(aniloxy,false)+'</div>'
 $('#sections').append(section)
 section.open=i===1
 section.querySelector('summary').onclick=e=>{
 e.preventDefault();const pos=e.currentTarget.getBoundingClientRect().top
 for(const other of stage.querySelectorAll('details'))if(other!==section)other.open=false
 section.open=!section.open;scrollBy(0,section.getBoundingClientRect().top-pos)
 }
 for(const b of section.querySelectorAll('button'))b.onclick=()=>{
 const input=b.parentElement.previousElementSibling.querySelector('input')
 input.value=input.value===b.dataset.value?'':b.dataset.value
 refresh()
 }
 }
 const sections=[...stage.querySelectorAll('details')]
 function values(){return sections.map(s=>[...s.querySelectorAll('input')].map(i=>i.value.trim()))}
 function refresh(){
 const all=values()
 sections.forEach((s,i)=>{
 s.querySelector('span').textContent=all[i].filter(Boolean).join(' · ')||'—'
 s.querySelectorAll('.chips').forEach((group,j)=>group.querySelectorAll('button').forEach(b=>{
 b.setAttribute('aria-pressed',String(b.dataset.value===all[i][j]))
 b.querySelector('em')?.remove()
 if(!j&&all.some(row=>row[0]===b.dataset.value)){const mark=document.createElement('em');mark.textContent=' ✓';b.append(mark)}
 }))
 })
 $('[role=status]').textContent=''
 }
 $('#sections').oninput=refresh
 $('#save').onclick=()=>{
 try{
 const record={number:$('#number').value,name:$('#title').value,sections:values(),note:$('#note').value}
 localStorage.setItem(key,JSON.stringify(record));$('[role=status]').textContent='Zapisano lokalnie. Otwórz ponownie ten sam indeks, aby wrócić do szkicu.'
 }catch{$('[role=status]').textContent='Brak miejsca na szkic. Dane pozostają w formularzu.'}
 }
 $('#back').onclick=back
 try{
 const saved=JSON.parse(localStorage.getItem(key))
 if(saved&&confirm('Masz szkic dla tego indeksu. Wczytać go?')){
 $('#number').value=saved.number;$('#title').value=saved.name;$('#note').value=saved.note
 sections.forEach((s,i)=>s.querySelectorAll('input').forEach((input,j)=>input.value=saved.sections[i][j]));refresh()
 }
 }catch{}
}
