'use strict';
const KEY='train-os-v1';
const $=id=>document.getElementById(id),clone=x=>JSON.parse(JSON.stringify(x));
const kind=e=>e.type||'strength',minuteKind=e=>['cardio','circuit','mobility'].includes(kind(e));
const localDay=(d=new Date())=>`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
function validDay(s){if(typeof s!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(s))return false;const d=new Date(s+'T12:00:00');return Number.isFinite(+d)&&localDay(d)===s}
const initialState=()=>({version:1,program:clone(TARGET_PROGRAM),sessions:[],reviews:[],draft:null,week:1,mode:'reduced'});
let state=initialState(),unreadableRaw=null,lastStored=null,storageOK=true,timer,period='7';
function toast(msg){$('toast').textContent=msg;$('toast').style.display='block';clearTimeout(timer);timer=setTimeout(()=>$('toast').style.display='none',5500)}
function num(x,max){return typeof x==='number'&&Number.isFinite(x)&&x>=0&&x<=max}
const optionalString=x=>x===undefined||typeof x==='string';
function checkExercises(exercises,draft){
 if(!Array.isArray(exercises)||!exercises.length||exercises.length>40)throw Error('Esercizi non validi.');
 const ids=new Set();
 for(const e of exercises){
  if(!e||typeof e.id!=='string'||!e.id||ids.has(e.id)||typeof e.name!=='string'||!['equipment','loadLabel','repRange','guidance','rest'].every(k=>optionalString(e[k]))||!Array.isArray(e.muscles)||!e.muscles.every(m=>typeof m==='string')||!Array.isArray(e.sets)||!e.sets.length||e.sets.length>20)throw Error('Esercizio non valido.');
  if(!['strength','timed_strength','cardio','circuit','mobility'].includes(kind(e)))throw Error('Tipo esercizio non valido.');
  if(draft&&(typeof e.note!=='string'||(e.rir!==undefined&&e.rir!==null&&(!num(e.rir,10)||!Number.isInteger(e.rir)))))throw Error('Nota o RIR non valido.');
  ids.add(e.id);
  for(const s of e.sets){
   if(!s)throw Error('Serie non valida.');
   if(minuteKind(e)){if(!num(s.minutes,1440))throw Error('Minuti non validi.');}
   else if(kind(e)==='timed_strength'){if(!num(s.seconds,86400))throw Error('Secondi non validi.');}
   else if(!(s.kg===null||num(s.kg,1000))||!num(s.reps,1000)||!Number.isInteger(s.reps))throw Error('Kg o ripetizioni non validi.');
   if(draft&&(typeof s.done!=='boolean'||(s.done&&kind(e)==='strength'&&s.kg===null)))throw Error('Serie completata senza carico.');
  }
 }
}
function checkProgram(p){
 if(!p||![1,2].includes(p.schemaVersion)||typeof p.name!=='string'||!optionalString(p.intro)||!Array.isArray(p.workouts)||!p.workouts.length||p.workouts.length>30||(p.cycleWeeks!==undefined&&p.cycleWeeks!==4))throw Error('Programma non valido (supportate versioni 1 e 2).');
 const ids=new Set();for(const w of p.workouts){if(!w||typeof w.id!=='string'||!w.id||ids.has(w.id)||typeof w.name!=='string'||!optionalString(w.day)||!optionalString(w.description))throw Error('Scheda non valida o ID duplicato.');ids.add(w.id);checkExercises(w.exercises,false)}
 if(p.rules!==undefined&&(!p.rules||typeof p.rules!=='object'||Array.isArray(p.rules)||!Object.values(p.rules).every(v=>typeof v==='string'||(Array.isArray(v)&&v.every(x=>typeof x==='string')))))throw Error('Indicazioni di programma non valide.');
 if(p.dayNames!==undefined&&(!Array.isArray(p.dayNames)||p.dayNames.length!==7||!p.dayNames.every(x=>typeof x==='string')))throw Error('Giorni non validi.');
 if(p.schedule!==undefined){if(!Array.isArray(p.schedule)||p.schedule.length!==4)throw Error('Calendario non valido.');const weeks=new Set();for(const w of p.schedule){if(!w||!Number.isInteger(w.week)||w.week<1||w.week>4||weeks.has(w.week)||typeof w.name!=='string'||!Array.isArray(w.days)||w.days.length!==7||!w.days.every(id=>id===null||ids.has(id)))throw Error('Calendario con settimane o schede non valide.');weeks.add(w.week)}}
 return p;
}
function checkDraft(d){if(!d||typeof d.workoutId!=='string'||typeof d.name!=='string'||typeof d.note!=='string'||(d.week!==undefined&&(!Number.isInteger(d.week)||d.week<1||d.week>4))||(d.sessionDay!==undefined&&!validDay(d.sessionDay))||(d.mode!==undefined&&!['reduced','full'].includes(d.mode)))throw Error('Sessione non valida.');checkExercises(d.exercises,true);return d}
function checkBackup(b){
 if(!b||b.version!==1||!Array.isArray(b.sessions)||b.sessions.length>10000||(b.week!==undefined&&(!Number.isInteger(b.week)||b.week<1||b.week>4))||(b.mode!==undefined&&!['reduced','full'].includes(b.mode)))throw Error('Backup non riconosciuto.');checkProgram(b.program);
 if(b.draft){checkDraft(b.draft);if(!b.program.workouts.some(w=>w.id===b.draft.workoutId))throw Error('Bozza senza scheda.');}
 for(const s of b.sessions){if(!s||!['done','skipped'].includes(s.status)||typeof s.id!=='string'||!Number.isFinite(Date.parse(s.date))||(s.sessionDay!==undefined&&!validDay(s.sessionDay)))throw Error('Storico non valido.');if(s.status==='done')checkDraft(s);else if(typeof s.name!=='string'||typeof s.reason!=='string'||typeof s.note!=='string'||!Array.isArray(s.muscles)||!s.muscles.every(m=>typeof m==='string'))throw Error('Pausa non valida.');}
 if(b.reviews!==undefined&&(!Array.isArray(b.reviews)||b.reviews.length>10000||!b.reviews.every(r=>r&&validDay(r.from)&&validDay(r.to)&&r.from<=r.to&&typeof r.text==='string'&&r.text.length<=6000)))throw Error('Commenti del periodo non validi.');return b;
}
function normaliseState(){state.week=state.week||1;state.mode=state.mode||'reduced';state.reviews=state.reviews||[];if(!state.draft)state.draft=makeDraft();if(!state.draft.sessionDay)state.draft.sessionDay=localDay();}
try{const raw=localStorage.getItem(KEY);lastStored=raw;if(raw){unreadableRaw=raw;state=checkBackup(JSON.parse(raw));unreadableRaw=null}}catch(e){storageOK=false;toast('Archivio non leggibile o memoria non disponibile. Scarica un backup prima di continuare.')}
function persist(){
 if(unreadableRaw!==null){$('save-status').textContent='ARCHIVIO DA RECUPERARE';toast('Esporta i dati originali da Dati, poi ripristina un backup valido.');return false}
 try{if(localStorage.getItem(KEY)!==lastStored){$('save-status').textContent='ALTRA FINESTRA AGGIORNATA';toast('Dati cambiati in un’altra finestra. Fai un backup di questa bozza e ricarica prima di continuare.');return false}const raw=JSON.stringify(state);localStorage.setItem(KEY,raw);lastStored=raw;storageOK=true;$('save-status').textContent='SALVATO SUL DISPOSITIVO';return true}catch(e){storageOK=false;$('save-status').textContent='SALVATAGGIO NON RIUSCITO';toast('Memoria non disponibile o piena. Scarica subito il backup JSON.');return false}
}
function reducedVolume(program=state.program,week=state.week,mode=state.mode){return program.cycleWeeks===4&&(program.schemaVersion===2?mode==='reduced':week<=2)}
function comparable(a,b){return a.id===b.id&&kind(a)===kind(b)&&(a.loadLabel||'Carico (kg)')===(b.loadLabel||'Carico (kg)')&&(a.equipment||'')===(b.equipment||'')}
function latestExercise(e){const sessions=state.sessions.filter(s=>s.status==='done').slice().sort((a,b)=>(b.sessionDay||localDay(new Date(b.date))).localeCompare(a.sessionDay||localDay(new Date(a.date)))||b.date.localeCompare(a.date));for(const s of sessions){const pe=s.exercises.find(x=>comparable(x,e)&&x.sets.some(s=>s.done));if(pe)return pe}return null}
function makeDraft(id){
 const w=state.program.workouts.find(w=>w.id===id)||state.program.workouts[0],week=state.week||1,mode=state.mode||'reduced';
 return {workoutId:w.id,name:w.name,programName:state.program.name,week,mode,sessionDay:localDay(),note:'',exercises:w.exercises.map(e=>{
  const pe=latestExercise(e),strength=['strength','timed_strength'].includes(kind(e));
  const count=reducedVolume(state.program,week,mode)&&strength?Math.max(1,e.sets.length-1):e.sets.length;
  return {id:e.id,name:e.name,muscles:clone(e.muscles),equipment:e.equipment||'',type:kind(e),rest:e.rest||'',loadLabel:e.loadLabel||'Carico (kg)',repRange:e.repRange||'',guidance:e.guidance||'',rir:null,note:'',previousSetup:pe?.note||'',sets:e.sets.slice(0,count).map((s,i)=>{
   const ps=pe?.sets[i];if(minuteKind(e))return {minutes:s.minutes,done:false};
   if(kind(e)==='timed_strength')return {seconds:ps?.done?ps.seconds:s.seconds,done:false};
   return {kg:ps?.done?ps.kg:s.kg,reps:ps?.done?ps.reps:s.reps,done:false};
  })};
 })};
}
normaliseState();
function node(tag,attrs={},content){const n=document.createElement(tag);for(const[k,v]of Object.entries(attrs)){if(k==='class')n.className=v;else n.setAttribute(k,v)}if(content!==undefined)n.textContent=content;return n}
function show(page){for(const id of ['workout','history','data'])$(id).hidden=id!==page;document.querySelectorAll('nav button').forEach(b=>b.classList.toggle('active',b.dataset.page===page));if(page==='history')renderHistory();window.scrollTo(0,0)}
function inputNumber(value,{max=1000,step='1',label,nullable=false,onchange}){
 const i=node('input',{type:'number',min:'0',max:String(max),step,inputmode:step==='1'?'numeric':'decimal','aria-label':label,placeholder:'—'});i.value=value??'';
 i.addEventListener('input',()=>{if(i.value===''&&nullable){i.setCustomValidity('');onchange(null);return}const v=Number(i.value);if(i.value===''||!num(v,max)||(step==='1'&&!Number.isInteger(v))){i.setCustomValidity('Inserisci un valore valido.');$('save-status').textContent='CONTROLLA I VALORI';return}i.setCustomValidity('');onchange(v)});return i;
}
function renderSchedule(){
 const sc=state.program.schedule?.find(x=>x.week===state.week);$('schedule').replaceChildren();
 if(sc){const list=node('ul',{class:'schedule-list'});sc.days.forEach((id,i)=>{const name=id?state.program.workouts.find(w=>w.id===id).name:'Riposo';list.append(node('li',{},`${(state.program.dayNames||['Lun','Mar','Mer','Gio','Ven','Sab','Dom'])[i]} · ${name}`))});$('schedule').append(list)}
 $('program-rules').replaceChildren();const rules=state.program.rules;if(rules){const details=node('details');details.append(node('summary',{},'Indicazioni del programma'));for(const v of Object.values(rules)){const vals=Array.isArray(v)?v:[v];vals.forEach(v=>details.append(node('p',{class:'fine'},v)))}$('program-rules').append(details)}
}
function render(){
 const d=state.draft,w=state.program.workouts.find(w=>w.id===d.workoutId);
 $('workout-title').textContent=d.name;$('workout-meta').textContent=[w.day,w.durationMinutes?`${w.durationMinutes} min previsti`:null,w.description].filter(Boolean).join(' · ');
 $('workout-select').replaceChildren(...state.program.workouts.map(w=>node('option',{value:w.id},[w.day,w.name].filter(Boolean).join(' · '))));$('workout-select').value=d.workoutId;
 $('week-control').hidden=state.program.cycleWeeks!==4;
 $('week-select').replaceChildren(...[1,2,3,4].map(i=>{const sc=state.program.schedule?.find(x=>x.week===i);return node('option',{value:i},`Settimana ${i}${sc?' · '+sc.name:''}`)}));$('week-select').value=String(state.week);
 $('mode-control').hidden=state.program.schemaVersion!==2;$('mode-select').value=state.mode;
 $('program-info').textContent=state.program.intro||'Programma importato. Imposta e registra i carichi effettivi.';
 $('cycle-info').textContent=state.program.cycleWeeks===4?`Ciclo: settimana ${d.week||state.week} · ${reducedVolume()?'volume di rientro':'volume completo'}. La settimana si seleziona manualmente. La modalità Rientro resta attiva finché scegli Regime.`:'Carichi e ripetizioni ripartono dalle serie completate. Nessun incremento automatico.';
 $('load-program-top').hidden=JSON.stringify(state.program)===JSON.stringify(TARGET_PROGRAM);
 $('session-note').value=d.note;$('session-date').value=d.sessionDay||localDay();$('session-date').max=localDay();$('exercises').replaceChildren();renderSchedule();
 d.exercises.forEach((e,ei)=>{
  const meta=w.exercises.find(x=>x.id===e.id)||{},card=node('article',{class:'exercise'}),head=node('div',{class:'exercise-head'}),minutes=minuteKind(e),timed=kind(e)==='timed_strength',strength=kind(e)==='strength',unit=minutes?'minutes':timed?'seconds':null;
  head.append(node('span',{},String(ei+1).padStart(2,'0')),node('h2',{},e.name));card.append(head,node('p',{class:'equipment'},e.equipment||meta.equipment||'Attrezzatura non specificata'));
  card.append(node('p',{},minutes?'Registra i minuti effettivi':`${e.muscles.join(' / ')} · ${e.sets.length} serie${e.repRange?' × '+e.repRange:timed?' a tempo':''} · Recupero ${e.rest||'libero'}`));
  if(e.guidance||meta.guidance)card.append(node('p',{class:'guidance'},e.guidance||meta.guidance));
  if(strength)card.append(node('p',{class:'load-label'},e.loadLabel||meta.loadLabel||'Carico (kg)'));
  if(e.previousSetup){const prev=node('details');prev.append(node('summary',{},'Nota della sessione precedente'),node('p',{},e.previousSetup));card.append(prev)}
  const labels=node('div',{class:unit?'set-grid cardio labels':'set-grid labels'});(unit?['SET',minutes?'MINUTI':'SECONDI','FATTO']:['SET','KG','REPS','FATTO']).forEach(t=>labels.append(node('span',{},t)));card.append(labels);
  e.sets.forEach((s,si)=>{
   const row=node('div',{class:unit?'set-grid cardio':'set-grid'});row.append(node('span',{class:'set-number'},String(si+1).padStart(2,'0')));
   for(const field of unit?[unit]:['kg','reps'])row.append(inputNumber(s[field],{max:field==='minutes'?1440:field==='seconds'?86400:1000,step:['reps','seconds'].includes(field)?'1':'any',nullable:field==='kg',label:`${e.name}, serie ${si+1}, ${field}`,onchange:v=>{s[field]=v;if(field==='kg'&&v===null){s.done=false;done.checked=false}persist()}}));
   const done=node('input',{type:'checkbox','aria-label':`${e.name}, serie ${si+1} completata`});done.checked=s.done;done.addEventListener('change',()=>{if(done.checked&&strength&&s.kg===null){done.checked=false;return toast('Imposta il carico effettivo prima di completare la serie.')}s.done=done.checked;persist()});row.append(done);card.append(row);
  });
  if(!minutes){const rirLabel=node('label',{class:'rir-label'},'RIR · opzionale (0–10)'),rir=inputNumber(e.rir??null,{max:10,nullable:true,label:`RIR ${e.name}`,onchange:v=>{e.rir=v;persist()}});rirLabel.append(rir);card.append(rirLabel)}
  const details=node('details'),summary=node('summary',{},'Commento esercizio'),note=node('textarea',{'aria-label':`Nota per ${e.name}`,maxlength:'2000',placeholder:'Tecnica, posizione TRX, sensazioni…'});note.value=e.note;note.addEventListener('input',()=>{e.note=note.value;persist()});details.append(summary,note);if(e.note)details.open=true;card.append(details);$('exercises').append(card);
 });
 $('exercises').append(node('p',{class:'fine'},'Manubri: kg per singolo manubrio salvo indicazione diversa. UNICA: kg indicati sulla macchina. Corpo libero: 0 kg = nessuna zavorra. Le spunte sono sempre relative a questa sessione.'));
}
function progress(s){const all=s.exercises.flatMap(e=>e.sets),done=all.filter(s=>s.done).length;return {done,total:all.length,label:done===all.length?'COMPLETA':'PARZIALE'}}
function exerciseText(e){return `${e.name}${e.equipment?' · '+e.equipment:''}${kind(e)==='strength'&&e.loadLabel?' · '+e.loadLabel:''}: ${e.sets.map((x,i)=>`S${i+1} ${minuteKind(e)?x.minutes+' min':kind(e)==='timed_strength'?x.seconds+' sec':(x.kg??'—')+' kg × '+x.reps} ${x.done?'[completata]':'[non completata]'}`).join('; ')}${e.rir!==null&&e.rir!==undefined?' · RIR '+e.rir:''}${e.note?' · Nota: '+e.note:''}`}
function sessionDay(s){return s.sessionDay||localDay(new Date(s.date))}
function reportRange(){
 const today=localDay();if(period==='custom'){const from=$('report-from').value,to=$('report-to').value;if(!validDay(from)||!validDay(to)||from>to)return null;return {from,to}}
 if(period==='all'){const days=state.sessions.map(sessionDay);for(const r of state.reviews)days.push(r.from);return {from:days.length?days.sort()[0]:today,to:today}}
 const d=new Date(today+'T12:00:00');d.setDate(d.getDate()-(Number(period)-1));return {from:localDay(d),to:today};
}
function reviewFor(r){return state.reviews.find(x=>x.from===r.from&&x.to===r.to)}
function report(){
 const range=reportRange();if(!range)return 'Seleziona un intervallo di date valido.';
 const sessions=state.sessions.filter(s=>sessionDay(s)>=range.from&&sessionDay(s)<=range.to).slice().sort((a,b)=>sessionDay(a).localeCompare(sessionDay(b))||a.date.localeCompare(b.date));
 const lines=['TRAIN/OS · Report per il coach',`Periodo: ${range.from} → ${range.to} (date locali)`,`Programma attuale: ${state.program.name}`,`Esportato: ${new Date().toLocaleString('it-IT')}`,'Dati registrati manualmente. Nessun aumento automatico. Copiare non cancella dati.',''];
 let completed=0,partial=0,skipped=0;for(const s of sessions){if(s.status==='skipped')skipped++;else if(progress(s).label==='COMPLETA')completed++;else partial++;}
 lines.push(`Sessioni registrate: ${sessions.length} · complete ${completed} · parziali ${partial} · saltate ${skipped}`,'I giorni senza registrazioni non sono automaticamente giorni di riposo o sessioni saltate.','');
 for(const s of sessions){lines.push(`${sessionDay(s)} — ${s.name}${s.week?' · ciclo settimana '+s.week:''}${s.mode?' · '+(s.mode==='reduced'?'rientro':'regime'):''} — ${s.status==='skipped'?'SALTATO':progress(s).label}`);if(s.programName)lines.push(`Programma sessione: ${s.programName}`);if(s.status==='skipped')lines.push(`Motivo: ${s.reason}`,`Gruppi previsti: ${s.muscles.join(', ')}`);else s.exercises.forEach(e=>lines.push(exerciseText(e)));if(s.note)lines.push(`Note sessione: ${s.note}`);lines.push('')}
 if(!sessions.length)lines.push('Nessuna sessione registrata nel periodo.','');
 const reviews=state.reviews.filter(r=>r.from<=range.to&&r.to>=range.from);if(reviews.length){lines.push('COMMENTI DEL COACH / PERSONALI SALVATI');for(const r of reviews)lines.push(`${r.from} → ${r.to}: ${r.text}`);lines.push('')}
 lines.push('APPLE HEALTH / WITHINGS','Non letti automaticamente da TRAIN/OS. Allegare separatamente i dati dello stesso periodo. Valori mancanti non significano zero. Non sommare due volte misure o allenamenti sincronizzati tra sorgenti.','', 'Richiesta al coach: analizza aderenza, prestazioni, RIR, commenti e i dati salute effettivamente allegati. Segnala i dati mancanti; proponi eventuali modifiche senza presumere aggiornamenti automatici dell’app.');return lines.join('\n');
}
function renderReport(){const range=reportRange();$('report-dates').hidden=period!=='custom';$('report').value=report();$('review-note').value=range?reviewFor(range)?.text||'':''}
function renderHistory(){
 $('history-list').replaceChildren();if(!state.sessions.length)$('history-list').append(node('p',{},'Nessuna sessione salvata.'));
 for(const s of state.sessions){const card=node('article',{class:'history-item'});card.append(node('p',{class:'eyebrow'},sessionDay(s)),node('h2',{},s.name));if(s.week)card.append(node('p',{},`Ciclo settimana ${s.week}`));if(s.status==='skipped')card.append(node('p',{},`Saltato · ${s.reason}`),node('p',{},`Gruppi previsti: ${s.muscles.join(', ')}`));else{const p=progress(s);card.append(node('p',{},`${p.label} · ${p.done}/${p.total} serie / blocchi completati`));const details=node('details'),list=node('ul');details.append(node('summary',{},'Dettaglio sessione'));s.exercises.forEach(e=>list.append(node('li',{},exerciseText(e))));details.append(list);card.append(details)}if(s.note)card.append(node('p',{},s.note));$('history-list').append(card)}renderReport();
}
function uid(){return globalThis.crypto?.randomUUID?.()||`${Date.now()}-${Math.random().toString(36).slice(2)}`}
function validInputs(){const bad=[...document.querySelectorAll('#exercises input')].find(i=>!i.checkValidity());if(bad){bad.reportValidity();return false}const d=$('session-date').value;if(!validDay(d)||d>localDay()){toast('Scegli una data valida, non futura.');return false}return true}
function replaceDraft(id,week,mode){if(!confirm('La bozza corrente verrà sostituita. Lo storico resta. Salva prima la sessione se vuoi conservarla. Continuare?')){render();return}const previous=clone(state);if(week)state.week=week;if(mode)state.mode=mode;state.draft=makeDraft(id);if(!persist())state=previous;render()}
for(const b of document.querySelectorAll('nav button'))b.onclick=()=>show(b.dataset.page);
$('session-note').oninput=()=>{state.draft.note=$('session-note').value;persist()};
$('session-date').onchange=()=>{if(validDay($('session-date').value)&&$('session-date').value<=localDay()){state.draft.sessionDay=$('session-date').value;persist()}};
$('workout-select').onchange=()=>replaceDraft($('workout-select').value);
$('week-select').onchange=()=>replaceDraft(state.draft.workoutId,Number($('week-select').value));
$('mode-select').onchange=()=>replaceDraft(state.draft.workoutId,null,$('mode-select').value);
$('finish').onclick=()=>{if(!validInputs())return;const p=progress(state.draft);if(!p.done)return toast('Spunta almeno una serie / blocco oppure registra una sessione saltata.');if(!confirm(`Salvare sessione ${p.label.toLowerCase()}: ${p.done}/${p.total} serie / blocchi?`))return;const previous=clone(state);state.draft.sessionDay=$('session-date').value;state.sessions.unshift({...clone(state.draft),id:uid(),date:new Date().toISOString(),status:'done'});state.draft=makeDraft(state.draft.workoutId);if(!persist()){state=previous;return}render();show('history');toast('Allenamento salvato. Puoi esportarlo anche più tardi.')};
$('skip-toggle').onclick=()=>{$('skip-form').hidden=!$('skip-form').hidden};
$('skip-form').onsubmit=ev=>{ev.preventDefault();if(!validInputs())return;if(!confirm('Registrare la sessione saltata e chiudere la bozza corrente?'))return;const previous=clone(state),d=state.draft;state.sessions.unshift({id:uid(),date:new Date().toISOString(),sessionDay:$('session-date').value,status:'skipped',programName:state.program.name,week:d.week||state.week,mode:d.mode||state.mode,workoutId:d.workoutId,name:d.name,muscles:[...new Set(d.exercises.flatMap(e=>e.muscles))],reason:$('skip-reason').value,note:[d.note,$('skip-note').value].filter(Boolean).join('\n')});state.draft=makeDraft(d.workoutId);if(!persist()){state=previous;return}$('skip-form').reset();$('skip-form').hidden=true;render();show('history');toast('Pausa registrata.')};
$('report-period').onchange=()=>{period=$('report-period').value;renderReport()};
$('report-from').value=localDay();$('report-to').value=localDay();$('report-from').onchange=renderReport;$('report-to').onchange=renderReport;
$('save-review').onclick=()=>{const range=reportRange();if(!range)return toast('Seleziona prima un periodo valido.');const text=$('review-note').value.trim();if(!text)return toast('Scrivi un commento prima di salvarlo.');const previous=clone(state),existing=reviewFor(range);if(existing)existing.text=text;else state.reviews.push({...range,text});if(!persist()){state=previous;return}renderReport();toast('Commento salvato e incluso nel report.')};
$('review-note').oninput=()=>{$('save-review').textContent='Salva commento del periodo'};
$('copy').onclick=async()=>{if(!reportRange())return toast('Seleziona un periodo valido.');try{await navigator.clipboard.writeText(report());toast('Report copiato. Incollalo nella tua chat.')}catch(e){$('report').focus();$('report').select();toast('Seleziona e copia il testo del report.')}};
function download(name,data,raw=false,type='application/json'){const url=URL.createObjectURL(new Blob([raw?data:JSON.stringify(data,null,2)],{type}));const a=node('a',{href:url,download:name});document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),30000)}
$('download-report').onclick=()=>{const r=reportRange();if(!r)return toast('Seleziona un periodo valido.');download(`train-os-report-${r.from}-${r.to}.txt`,report(),true,'text/plain;charset=utf-8')};
$('backup').onclick=()=>unreadableRaw!==null?download('train-os-originale-da-recuperare.json',unreadableRaw,true):download(`train-os-backup-${localDay()}.json`,state);
function activateProgram(p){checkProgram(p);if(!confirm(`Caricare “${p.name}”? Lo storico resta. La bozza viene sostituita: scarica prima un backup se necessario.`))return;const previous=clone(state);state.program=clone(p);state.week=1;state.mode='reduced';state.draft=makeDraft();if(!persist()){state=previous;return}render();toast('Programma caricato. Seleziona seduta, ciclo e volume.')}
$('load-program').onclick=()=>activateProgram(TARGET_PROGRAM);$('load-program-top').onclick=()=>activateProgram(TARGET_PROGRAM);
async function readFile(input){const f=input.files[0];if(!f)return null;if(f.size>10000000)throw Error('File troppo grande: massimo 10 MB.');return JSON.parse(await f.text())}
$('restore').onchange=async()=>{try{const b=await readFile($('restore'));if(!b)return;checkBackup(b);if(!confirm(`Ripristinare ${b.sessions.length} sessioni? I dati correnti verranno sostituiti. Scarica prima un backup se vuoi conservarli.`))return;const previous=state,previousRaw=unreadableRaw;unreadableRaw=null;state=b;normaliseState();if(!persist()){state=previous;unreadableRaw=previousRaw;return}render();toast('Backup ripristinato.')}catch(e){toast('Importazione annullata: '+e.message)}finally{$('restore').value=''}};
$('import-program').onchange=async()=>{try{const p=await readFile($('import-program'));if(p)activateProgram(p)}catch(e){toast('Importazione annullata: '+e.message)}finally{$('import-program').value=''}};
render();if(storageOK)persist();else $('save-status').textContent='DATI NON DISPONIBILI';
