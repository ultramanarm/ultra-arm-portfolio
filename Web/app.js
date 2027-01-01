;(function(){
'use strict'
const $ = id => document.getElementById(id)
const esc = x => String(x).replace(/[&<>"']/g, c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))
const copy = x => JSON.parse(JSON.stringify(x))
const price = {join:101,renew:202,extra:51}
const productName = {join:'First month',renew:'Renewal',extra:'Extra session'}
const mark = '<svg class="mark" viewBox="0 0 50 34" aria-hidden="true"><path fill="#d2ff55" d="M8 1H18L12 23H20L26 1H36L27 33H7L1 25ZM39 1H46L49 33H39L38 22H33Z"/></svg>'
const icons = {
  Today:'M3 10 12 3l9 7v11h-6v-7H9v7H3Z',
  Train:'M2 9v6m4-9v12M6 12h12M18 6v12m4-9v6',
  Food:'M4 3v6a3 3 0 0 0 6 0V3M7 3v18M19 21V3c-4 2-5 7-5 11h5',
  Sessions:'M3 5h18v16H3ZM7 3v5m10-5v5M3 11h18M7 15h2m4 0h2',
  Plan:'M2 5h20v14H2ZM2 10h20M6 15h4',
  Clients:'M12 8a4 4 0 1 1-8 0 4 4 0 1 1 8 0ZM2 21a6 6 0 0 1 12 0M16 5a4 4 0 0 1 0 7m2 4q4 0 4 5',
  Program:'M5 4h14v17H5ZM9 3h6v4H9ZM9 12h6m-6 4h4',
  Progress:'M3 20V4m0 16h18M7 15l5-6 3 3 6-8',
  Ledger:'M5 3h14v18l-4-2-3 2-3-2-4 2ZM9 8h6m-6 5h6'
}
let s = UA.create(), page = '', rest = 0, sessionNote = '', moving = '', checkout = '', promptText = '', toastTimer, transaction=0
const client = () => s.clients.find(x=>x.id===s.selected && x.coach==='demo-coach')
const owner = () => s.role==='owner'
const stamp = d=>new Date(d).toLocaleString('en-SG',{timeZone:'Asia/Singapore',day:'numeric',month:'short',hour:'numeric',minute:'2-digit',hour12:true})
const val = id=>$(id).value.trim()
const numeric = id=> val(id)==='' ? NaN : Number(val(id))
const active = () => Date.parse(client().until)>Date.now()
const button=(label,act,style='',data='')=>`<button type="button" class="${style}" data-act="${act}" data-param="${esc(data)}">${label}</button>`
const card=content=>`<section class="card">${content}</section>`
const heading=(tag,title)=>`<div class="tag lime">${esc(tag)}</div><h1>${esc(title)}</h1>`
const field=(label,id,v='',type='text',options='')=>`<label>${label}<input id="${id}" type="${type}" value="${esc(v)}" ${options}></label>`
const msg=(t,bad=false)=>{
  clearTimeout(toastTimer)
  $('toast').className=bad?'bad':''
  $('toast').textContent=t
  $('toast').hidden=false
  toastTimer=setTimeout(()=>$('toast').hidden=true,3600)
}
function send(type,fields={}){s=UA.apply(s,{type,...fields})}
function home(){
  return `<section class="hero">
  <svg viewBox="0 0 236 248" aria-hidden="true">
  <g fill="none" stroke="#d2ff55"><circle cx="119" cy="121" r="109"/><circle cx="119" cy="121" r="94" stroke-dasharray="2 7" stroke-width="8"/>
  <path stroke-width="15" d="m1 219 76-86 5-60 41-30 39 19-29 48-22 10-17 54-61 82"/><path stroke-width="9" d="m83 75 46 19 11 32M99 65l45 20m-33-30 33 13M44 187l42 25"/></g></svg>
  <span class="tag lime">1:1 coaching &nbsp;/&nbsp; Singapore</span>
  <h1>Stronger<br>at the<br><span class="lime">table.</span></h1>
  <p>Personal programs and 1:1 table sessions.</p>
  ${button('Try the client demo &nbsp; →','role','primary wide','client')}
  </section>
  <div class="spread"><h3>Demo Coach</h3><span class="pill">Armwrestling</span></div>
  <h2>Coaching options</h2>
  <small>Fictional example pricing · SGD · No charges</small>
  ${card([['First month','Online coaching + 1 live session',101],['Monthly from month 2','Online coaching + 2 live sessions',202],['Extra live session','One additional 1:1 session',51]].map(([name,desc,cost])=>`<div class="rule"><div class="spread"><b>${name}</b><b class="price">S$${cost}</b></div><p>${desc}</p></div>`).join(''))}
  ${button('Explore the coach demo','role','wide','owner')}`
}
function onboarding(){
  return heading('Client demo','Meet Taylor Example')+card(`
  <p>The coach sees your goal and workouts. Food stays private.</p>
  <label>Training goal<select id="focus"><option>Build wrist control</option><option>Improve left arm strength</option><option>Prepare for table practice</option></select></label>
  ${button('Start training','onboard','primary wide')}`)
}
function status(c){
  return `<div class="spread"><h3>${Date.parse(c.until)>Date.now()?'Active membership':c.until?'Membership expired':'No active membership'}</h3><span class="pill">${Date.parse(c.until)>Date.now()?c.credits:0} credit${Date.parse(c.until)>Date.now()&&c.credits===1?'':'s'}</span></div>
  <p>${c.until?'Through '+stamp(c.until)+' SGT':'Try the simulated first month to book.'}</p>`
}
function today(c){
  const p=c.activeProgram||c.plan
  const next=s.slots.find(q=>q.client===c.id && Date.parse(q.date)>Date.now())
  return heading('Client demo · '+c.goal,'Hi, '+c.name.split(' ')[0])+`<section class="hero"><span class="tag lime">${c.activeProgram?'Active program':'Assigned by the coach'}</span>
  <h2>${esc(p.title)}</h2>
  <p>${p.kind==='weekly'?esc(schedule(p)):p.moves.length+' sets · '+new Set(p.moves.map(q=>q.name)).size+' movements'}</p>
  ${button(c.activeProgram?'Open workout &nbsp; →':'Choose program &nbsp; →','nav','primary wide','Train')}</section>`+
  card(status(c)+button(c.months?'Manage plan':'Try membership','nav','wide','Plan'))+
  card(`<small>Next session</small><h2>${next?stamp(next.date)+' SGT':'No session booked'}</h2>${button(next?'Manage booking':'Find a time','nav','wide','Sessions')}`)+
  history(c)
}

function history(c){
  const best = new Map()
  c.logs.forEach(l=>l.sets.forEach(x=>best.set(x.name.toLowerCase()+'|'+x.side,x)))
  return `<h2>Personal records</h2>`+
    card([...best.values()].map(x=>`<div class="spread rule"><div>${esc(x.name)} <small>${x.side}</small></div><b class="price">${UA.best(c.logs,x.name,x.side)} kg</b></div>`).join(''))+
    `<h2>Workout history</h2>`+c.logs.map(workoutCard).join('')
}

const weekdays=['Monday','Tuesday','Wednesday','Thursday','Friday','Saturday','Sunday']
const dayName=key=>dayLabel(key,{weekday:'long',day:'numeric',month:'long',year:'numeric'})
const shortDate=key=>dayLabel(key,{day:'numeric',month:'short',year:'numeric'})
const schedule=p=>p.kind==='normal'?'Normal · Any day':p.schedule
const details=x=>`${x.kg} kg × ${x.reps} · RPE ${x.rpe}`
const prescription=rows=>rows.map(x=>`<div class="rule lift"><div><b>${esc(x.name)}</b> <span class="muted">${x.side}</span></div><div>${details(x)}</div></div>`).join('')
function workoutCard(l){
  const day=l.day?shortDate(l.day):stamp(l.date)
  return card(`<small>${day} SGT</small>${l.programTitle?`<h3>${esc(l.programTitle)}</h3>`:''}`+
    prescription(l.sets)+(l.note?`<p>${esc(l.note)}</p>`:'')+
    (l.prescribed?`<details><summary>Prescribed sets</summary>${prescription(l.prescribed)}${targetExtras(l.prescribedRest,l.prescribedNote)}</details>`:''))
}

// Preserve each unfinished log independently while browsing other days or tabs.
// These buffers are local to the current demo role and never enter the history.
const buffers=new Map()
let trainingDay, panel='', pending='', editor=null
const signature=rows=>JSON.stringify(rows.map(x=>[x.name,x.side,x.kg,x.reps,x.rpe]))
function editRows(key,rows,name=''){
  if(!buffers.has(key))buffers.set(key,{key,rows:copy(rows),name,note:'',original:signature(rows)})
  editor=buffers.get(key)
  return editor
}
function captureRows(){
  if(page==='Train'&&panel==='builder')buffers.get('builder').title=val('title')
  if(!editor||!$('lift0'))return
  editor.rows=editor.rows.map((x,i)=>({name:val('lift'+i),side:val('side'+i),kg:val('kg'+i),reps:val('reps'+i),rpe:val('rpe'+i)}))
  if(owner()&&$('title'))editor.name=val('title')
  if($('note'))editor.note=val('note')
  if($('seconds'))editor.rest=val('seconds')
}
function newSet(){return {name:'',side:'Left',kg:10,reps:8,rpe:7}}
function typedRows(d=editor){
  const n=x=>x===''?NaN:Number(x)
  return d.rows.map(x=>({...x,kg:n(x.kg),reps:n(x.reps),rpe:n(x.rpe)}))
}
function setEditor(d){
  return `<datalist id="exercises">${['Belt pronation','Cable cupping','Cable row','Wrist rise','Wrist curl','Hammer curl'].map(k=>`<option value="${k}"></option>`).join('')}</datalist>`+
    d.rows.map((x,i)=>card(`<div class="spread"><small>Set ${i+1}</small><div>${button('Duplicate','dup','plain compact',i)}${button('Remove','remove','plain compact danger',i)}</div></div>
    ${field('Exercise','lift'+i,x.name,'text','list="exercises" maxlength="100" placeholder="Choose or type a movement"')}
    <div class="valuegrid"><label>Arm<select id="side${i}">${['Left','Right','Both'].map(k=>`<option ${k===x.side?'selected':''}>${k}</option>`).join('')}</select></label>
    ${field('kg','kg'+i,x.kg,'number','step="any" inputmode="decimal"')}
    ${field('Reps','reps'+i,x.reps,'number','inputmode="numeric"')}
    ${field('RPE','rpe'+i,x.rpe,'number','step="0.5" inputmode="decimal"')}</div>`)).join('')+
    button('+ Custom exercise','add','wide')
}
function routine(c){
  const d=editRows('assign-'+c.id,c.plan.moves,c.plan.title)
  return heading('Coach · '+c.name,'Assign program')+
    field('Routine title','title',d.name)+setEditor(d)+button('Assign to '+esc(c.name),'saveSets','primary wide')
}

function dayPlan(p,weekday){
  return p.workouts?.find(day=>day.weekday===weekday)||p
}
function workingCopy(p){
  return p?{rows:copy(p.moves),rest:p.rest,note:p.note}:{rows:[newSet()],rest:90,note:''}
}
function openBuilder(id){
  const pendingDraft=buffers.get('builder')
  if(pendingDraft?.id!==id){
    if(pendingDraft&&!window.confirm('Discard the unfinished program?'))return
    const t=UA.training(s)
    const p=id&&t.editableIDs.includes(id)&&t.programs.find(x=>x.id===id)
    if(id&&!p)throw Error('Only current personal programs are editable.')
    const days=weekdays.map((_,i)=>p?.weekdays?.includes(i)?workingCopy(dayPlan(p,i)):null)
    buffers.set('builder',{id,title:p?.title||'',kind:p?.kind||'normal',days,selected:p?.weekdays?.[0]??0,
      normal:workingCopy(p?.kind==='normal'?p:null)})
  }
  panel='builder'
}
function workoutPayload(d){
  return {moves:typedRows(d),rest:d.rest===''?NaN:Number(d.rest),note:d.note}
}
function programPayload(b){
  const payload={title:b.title,kind:b.kind}
  if(b.kind==='normal')return {...payload,weekdays:[],...workoutPayload(b.normal)}
  const workouts=b.days.flatMap((d,weekday)=>d?[{weekday,...workoutPayload(d)}]:[])
  return {...payload,weekdays:workouts.map(d=>d.weekday),workouts}
}
function weeklyEditor(b){
  const selected=b.selected,d=b.days[selected],name=weekdays[selected]
  const sources=b.days.map((day,i)=>day&&i!==selected?
    button('Copy '+weekdays[i],'copyDay','',i):'').join('')+
    (client().myPrograms||[]).filter(p=>p.kind==='normal').map(p=>
      button('Use '+esc(p.title),'copyNormal','',p.id)).join('')
  return `<div class="week choose-days" role="group" aria-label="Edit weekday">${weekdays.map((day,i)=>
      `<button type="button" data-act="weekday" data-param="${i}" class="${b.days[i]?'planned':'off'}"
        aria-label="${day}, ${b.days[i]?'training':'rest'}" aria-pressed="${selected===i}">${day.slice(0,2)}</button>`).join('')}</div>
    <div class="spread"><div><h3>${name}</h3><small>${d?'Training':'Rest day'}</small></div>
      ${d?button('Make rest day','clearDay','plain danger'):button('Add workout','addDay')}</div>`+
    (sources?`<details class="copies"><summary>Copy from…</summary><div>${sources}</div></details>`:'')
}
function builder(){
  const b=buffers.get('builder'),weekly=b.kind==='weekly'
  const d=editor=weekly?b.days[b.selected]:b.normal
  const fields=d?setEditor(d)+field('Rest (seconds)','seconds',d.rest,'number','min="0" max="3600" inputmode="numeric"')+
    field(weekly?'Day notes':'Program notes','note',d.note,'text','maxlength="500" placeholder="Optional"'):''
  return `<div class="spread"><h2>${b.id?'Edit':'Create'} program</h2>${button('Cancel','cancelBuild','plain')}</div>`+
    field('Program name','title',b.title,'text','maxlength="100" placeholder="e.g. Grip strength"')+
    (b.id?`<p>${weekly?'Weekly recurring':'Normal'}</p>`:`<div class="pair toggle" role="group" aria-label="Schedule">
      <button type="button" data-act="kind" data-param="normal" aria-pressed="${!weekly}">Normal</button>
      <button type="button" data-act="kind" data-param="weekly" aria-pressed="${weekly}">Weekly recurring</button></div>`)+
    (weekly?weeklyEditor(b):'<p>Log any time, without a schedule.</p>')+fields+
    (b.id===client().activeProgram?.id?'<p>Switch to the saved version to start it.</p>':'')+
    button(b.id?'Save changes':'Save program','create','primary wide')
}
function showTargets(p){
  if(!p.workouts)return prescription(p.moves)
  return p.workouts.map(day=>`<details><summary>${weekdays[day.weekday]} · ${day.moves.length} set${day.moves.length===1?'':'s'}</summary>`+
    prescription(day.moves)+targetExtras(day.rest,day.note)+'</details>').join('')
}
function targetExtras(seconds,note){
  return (seconds===undefined?'':`<small>${seconds?seconds+'s rest':'No rest'}</small>`)+(note?`<p>${esc(note)}</p>`:'')
}
function picker(t){
  function choice(p){
    const active=t.active?.id===p.id, editable=t.editableIDs.includes(p.id)
    const old=active&&p.source==='mine'&&!editable
    const action=active?button('Resume','resume'):p.kind==='normal'?button('Train now','startProgram','',p.id):
      button(pending===p.id?'Selected':'Select','pick',pending===p.id?'chosen':'',p.id)
    return `<section class="choice${active?' current':''}"><div class="spread"><div>
      ${active?`<small class="lime">✓ Active${old?" · Earlier version":""}</small>`:''}
      <h3>${esc(p.title)}</h3><p>${esc(schedule(p))}${active&&p.start?' · Since '+shortDate(p.start):''}</p></div><div class="choice-buttons">${action}${editable?button('Edit','editProgram','plain',p.id):''}</div></div>
      ${!active&&pending===p.id?`<div class="targets">${showTargets(p)}</div>
        ${button((t.active?'Switch':'Start')+' today','startProgram','primary wide',p.id)}`:''}</section>`
  }
  const groups=[['coach','Assigned by the coach'],['mine','My programs'],['available','Available']]
  return `<div class="spread"><h1>Programs</h1>${button('History','history','plain')}</div>`+
    button('Create program','build','wide')+groups.map(([source,label])=>{
      const rows=t.programs.filter(p=>p.source===source)
      return rows.length?`<h2>${label}</h2>`+rows.map(choice).join(''):''
    }).join('')
}
function strip(t){
  const label=dayLabel(t.selected,{month:'long',year:'numeric'})
  return `<section class="week-panel" aria-label="Training week in Singapore time">
    <div class="cal-bar"><h2>${label}</h2>
      <button type="button" data-act="trainDay" data-param="${t.today}" aria-label="Jump to today">Today</button>
      <button type="button" data-act="week" data-param="-1" aria-label="Previous week">‹</button>
      <button type="button" data-act="week" data-param="1" aria-label="Next week">›</button>
    </div>
    <div class="week">${t.days.map((d,i)=>{
      const status=d.state==='before'?'before program':d.state
      return `<button type="button" class="train-day ${d.state}" id="train-${d.key}" data-act="trainDay" data-param="${d.key}"
        aria-label="${dayName(d.key)}, ${status}" aria-pressed="${d.key===t.selected}"${d.key===t.today?' aria-current="date"':''}>
        <small>${weekdays[i][0]}</small><b>${d.number}</b><i aria-hidden="true"></i></button>`
    }).join('')}</div>
  </section>`
}
function training(c){
  const t=UA.training(s,{day:trainingDay}), p=t.active
  if(panel==='history')return button('← Train','resume','plain')+history(c)
  if(panel==='builder')return builder()
  if(panel==='picker'||!p)return picker(t)
  const weekly=p.kind==='weekly'
  trainingDay=weekly?t.selected:undefined
  const index=t.days.findIndex(d=>d.key===t.selected)
  const state=weekly?t.days[index].state:'training'
  const title={before:'Before program',rest:'Rest day',completed:'Completed',training:'Workout',upcoming:'Upcoming'}[state]
  const head=`<div class="spread"><div><small class="lime">${weekly?'Weekly · SGT':'Normal'}</small>
    <h2 class="program-name">${esc(p.title)}</h2></div>${button('Change','change','compact')}</div>`+
    (weekly?strip(t):'')+`<div class="spread"><h2 aria-live="polite">${title}</h2>${button('History','history','plain')}</div>`
  if(state==='before'||state==='rest')return head
  if(state==='completed')return head+c.logs.filter(l=>(l.day||dayOfSlot(l))===t.selected).map(workoutCard).join('')
  const day=dayPlan(p,index)
  const target=`<section class="targets"><div class="spread"><small>Prescribed</small><small>${day.rest?day.rest+'s rest':'No rest'}</small></div>
    ${prescription(day.moves)}${day.note?`<p>${esc(day.note)}</p>`:''}</section>`
  if(state==='upcoming')return head+target
  const d=editRows('log-'+p.runID+'-'+(trainingDay||''),day.moves)
  const timer=day.rest?`<span class="pill" id="rest">Rest timer</span>${button('Start '+day.rest+'s','timer','compact',day.rest)}${button('Stop','stop','plain')}`:''
  return head+target+`<div class="spread sticky"><h3>Actual</h3>${timer}</div>`+setEditor(d)+
    field('Session notes','note',d.note,'text','placeholder="Optional"')+button('Save workout','saveSets','primary wide')
}
function ledger(c){
  const choices=c.months?['renew',...(active()?['extra']:[])]:['join']
  return heading(owner()?c.name:'Membership · Private draft',owner()?'Client ledger':'Your plan')+card(status(c))+
    (owner()?'':checkout?card(`<small>Simulated checkout · SGD</small><h2>${productName[checkout]} · S$${price[checkout]}</h2>
      <p>${checkout==='extra'?'One extra live session.':'One month of online coaching + '+(checkout==='join'?'one live session.':'two live sessions.')} No actual charge or automatic renewal.</p>
      ${button('Simulate success','pay','primary wide','success')}${button('Simulate decline','pay','wide','fail')}${button('Back','back','plain wide')}`):
    choices.map(k=>button(productName[k]+' · S$'+price[k],'checkout',k==='extra'?'wide':'primary wide',k)).join(''))+
    `<h2>Simulated payments</h2>`+card(c.payments.map(x=>`<div class="rule"><div class="spread"><b>${productName[x.product]} · S$${x.amount}</b><span class="${x.success?'lime':'danger'}">${x.success?'Success':'Declined'}</span></div><small>${stamp(x.date)} SGT</small></div>`).join('') || '<p>No payments yet.</p>')
}

let selectedDay, selectedTime=''
const dayOfSlot = slot=>new Date(Date.parse(slot.date)+28800000).toISOString().slice(0,10)
const dayLabel = (key,options)=>new Date(key+'T12:00:00Z').toLocaleDateString('en-GB',{timeZone:'UTC',...options})
function calendarView(cal){
  const month=dayLabel(cal.selected,{month:'long',year:'numeric'})
  const cells=cal.days.map(d=>{
    const today=d.key===cal.today, selected=d.key===cal.selected
    const label=dayLabel(d.key,{weekday:'long',month:'long',day:'numeric',year:'numeric'})+
      ', '+(d.level==='past'?'past':d.total?d.open+' of '+d.total+' open':'no slots')+
      (d.mine?', '+d.mine+' reserved by you':'')
    return `<button type="button" class="cal-day ${d.level}${d.mine?' reserved':''}" id="day-${d.key}"
      data-act="day" data-param="${d.key}" aria-label="${esc(label)}" aria-pressed="${selected}"${today?' aria-current="date"':''}>
      <b>${d.number}</b><em>${d.total?d.open+'/'+d.total:'–'}</em></button>`
  }).join('')
  return `<section class="calendar" aria-label="Session availability in Singapore time">
    <div class="cal-bar"><h2 aria-live="polite">${month}</h2>
      <button type="button" data-act="day" data-param="${cal.today}" aria-label="Jump to today">Today</button>
      <button type="button" data-act="month" data-param="-1" aria-label="Previous month">‹</button>
      <button type="button" data-act="month" data-param="1" aria-label="Next month">›</button>
    </div>
    <div class="cal-grid">${['Mon','Tue','Wed','Thu','Fri','Sat','Sun'].map(x=>'<span>'+x+'</span>').join('')}
      ${'<i aria-hidden="true"></i>'.repeat(cal.leading)}${cells}
    </div>
    <div class="cal-key"><b>Open / total</b><span class="plentiful">2+ open</span><span class="limited">1 left</span><span class="full">Full</span></div>
  </section>`
}

// The grid uses only the calendar's public time and status. Resolve details for
// one selected reservation, scoped to the active role, outside the grid.
const timeLabel=date=>new Date(date).toLocaleTimeString('en-GB',
  {timeZone:'Asia/Singapore',hour:'2-digit',minute:'2-digit',hourCycle:'h23'})
function timeGrid(day,canAdd){
  const labels={open:'Available',booked:'Booked',mine:'✓ Yours'}
  const cells=day.times.map(t=>{
    const time=timeLabel(t.date), label=labels[t.kind]
    return `<button type="button" class="slot ${t.kind}" data-act="time" data-param="${esc(t.date)}"
      aria-pressed="${selectedTime===t.date}" aria-label="${time} ${label}" aria-controls="slot-action">
      <b>${time}</b><span>${label}</span></button>`
  })
  if(canAdd)cells.push(`<button type="button" class="slot new-time" data-act="time" data-param="add"
    aria-pressed="${selectedTime==='add'}" aria-controls="slot-action">+ Add time</button>`)
  return cells.length?`<div class="time-grid" role="group" aria-labelledby="daydetail">${cells.join('')}</div>`:
    '<p>No upcoming times on this day.</p>'
}
function slotAction(day,c,canAdd){
  if(canAdd&&selectedTime==='add'){
    return field('Start time · SGT','slottime','','time','step="60"')+button('Open slot','open','primary wide')
  }
  const time=day.times.find(t=>t.date===selectedTime)
  if(!time||(!owner()&&time.kind==='booked'))return ''
  const slot=s.slots.find(x=>x.date===time.date)
  if(!slot)return ''
  if(owner()&&time.kind==='booked'){
    const athlete=s.clients.find(x=>x.coach==='demo-coach'&&x.id===slot.client)
    return athlete?card(`<h3>${esc(athlete.name)}</h3>${slot.note?'<p>'+esc(slot.note)+'</p>':''}`):''
  }
  if(time.kind==='mine'&&slot.client===c.id){
    if(moving)return ''
    return card(`<small>Reserved · Simulation</small><h3>${stamp(slot.date)} SGT</h3>
      ${slot.note?'<p>'+esc(slot.note)+'</p>':''}<div class="pair">
      ${button('Reschedule','reschedule','wide',slot.id)}${button('Cancel booking','cancel','danger wide',slot.id)}</div>`)
  }
  if(time.kind!=='open'||slot.client)return ''
  if(owner())return button('Close','close','wide danger',slot.id)
  if(!active()||(!moving&&!c.credits))return button('Get session credits','nav','wide primary','Plan')
  if(Date.parse(slot.date)+3600000>Date.parse(c.until))return '<p>Outside your membership period.</p>'+button('Manage plan','nav','wide','Plan')
  if(moving)return button('Move here','move','wide primary',slot.id)
  return field('Focus for your next session','sessionnote',sessionNote,'text','placeholder="Optional"')+
    button('Book · 1 credit','book','wide primary',slot.id)
}
function sessions(c){
  const cal=UA.calendar(s,{now:Date.now(),day:selectedDay})
  selectedDay=cal.selected
  const day=cal.days.find(d=>d.key===selectedDay)
  const credits=active()?c.credits:0
  const canAdd=owner()&&day.key>=cal.today
  const head=heading('Simulation · Singapore time',owner()?'Coach calendar':'Live sessions')
  const balance=owner()?'':`<div class="spread session-summary"><b>1:1 with the coach · 60 min</b>
    <span class="pill">${credits} credit${credits===1?'':'s'}</span></div>`
  const original=moving&&s.slots.find(x=>x.id===moving&&x.client===c.id)
  const prompt=original?`<div class="spread moving"><b>Move ${stamp(original.date)}</b>${button('Keep existing time','keep')}</div>`:''
  const detail=`<h2 id="daydetail" aria-live="polite">${dayLabel(day.key,{weekday:'long',day:'numeric',month:'long'})}</h2>
    ${timeGrid(day,canAdd)}<div id="slot-action" aria-live="polite">${slotAction(day,c,canAdd)}</div>`
  return head+balance+prompt+calendarView(cal)+detail
}
// Only the reducer owns messages, proposals, diary entries and nutrition goals.
// These local fields preserve typing across tab switches within one demo role.
let foodHistory=null, chatOffset=null, foodDay='', foodFields=null, staged=null
// Blob URLs stay in this one offline page, never in the model. The reducer gets
// only an opaque ID, media kind and byte count. No filename or file bytes.
const mediaURLs=new Map()
function clearAttachment(){
  if(staged){
    URL.revokeObjectURL(mediaURLs.get(staged.id))
    mediaURLs.delete(staged.id)
    staged=null
  }
}
function chooseAttachment(file){
  const photo=/^image\/(?:jpeg|png|gif|webp|heic|heif)$/.test(file.type)
  const video=/^video\/(?:mp4|quicktime|webm)$/.test(file.type)
  if(!photo&&!video)throw Error('Choose a supported photo or video.')
  if(!file.size||file.size>(photo?5:15)*1024*1024)throw Error(photo?'Choose a photo up to 5 MiB.':'Choose a video up to 15 MiB.')
  const id=crypto.randomUUID()
  clearAttachment()
  mediaURLs.set(id,URL.createObjectURL(file))
  staged={id,kind:photo?'photo':'video',bytes:file.size}
}
function mediaTag(attachment,preview=false){
  if(!attachment)return ''
  const src=mediaURLs.get(attachment.id)
  if(!src)return '<small>Preview unavailable</small>'
  const props=`src="${esc(src)}" class="local-media" data-local-id="${esc(attachment.id)}"${preview?' data-preview="'+esc(attachment.id)+'"':''}`
  return attachment.kind==='photo'?`<img ${props} alt="Local meal photo">`:
    `<video ${props} controls playsinline preload="metadata" aria-label="Local meal video"></video>`
}
const singaporeToday=()=>new Date(Date.now()+28800000).toISOString().slice(0,10)
function keepTyping(){
  if($('prompt'))promptText=$('prompt').value
  if(foodFields&&$('kcal')){
    if($('mealname'))foodFields.name=$('mealname').value
    foodFields.kcal=$('kcal').value
    foodFields.protein=$('protein').value
  }
}
function foodNumbers({totals,target,exampleTarget}){
  function amount(key,label){
    const value=totals[key], goal=target[key]
    return `<div><small>${label}</small><div><b>${value}</b> / ${goal}</div>
      <progress max="${goal}" value="${Math.min(goal,value)}" aria-hidden="true"></progress></div>`
  }
  return `<div class="food-metrics" aria-label="Today's confirmed totals in Singapore time">
    ${amount('kcal','kcal today · SGT')}${amount('protein','Protein · g')}</div>` +
    (exampleTarget?'<div class="example-targets">Example targets</div>':'')
}
function proposal(p,media){
  if(!p){foodFields=null;return ''}
  const goal=p.type==='target', edit=Number.isInteger(p.editIndex)
  if(foodFields?.id!==p.id){
    foodFields={id:p.id,name:p.name,kcal:p.kcal||'',protein:p.kcal?p.protein:''}
  }
  const f=foodFields, action=goal?'Confirm goal':edit?'Confirm changes':'Confirm meal'
  const title=goal?'Daily goal':edit?'Edit meal':p.type==='manual'?'Manual entry':'Meal estimate'
  return `<section class="proposal" aria-label="Unsaved proposal">
    <div class="spread"><h3>${title}</h3><small>Unsaved</small></div>
    ${goal?'':field('Meal name','mealname',f.name,'text','maxlength="240"')}
    <div class="pair">${field('kcal','kcal',f.kcal,'number','min="1" inputmode="numeric"')}
    ${field('Protein (g)','protein',f.protein,'number','min="0" step="any" inputmode="decimal"')}</div>
    ${goal||!media.length?'':`<section class="draft-links"><small>Linked to this meal</small>
      ${media.map((ref,i)=>`<div class="spread"><div id="linked-${i}"><b>${ref.attachment.kind==='photo'?'Photo':'Video'}</b> ${ref.text.toLowerCase()===ref.attachment.kind?'':esc(ref.text)}</div>
      <button type="button" class="plain" data-act="chatUnlink" data-param="${esc(ref.id)}" aria-describedby="linked-${i}">Exclude</button></div>`).join('')}</section>`}
    <div class="row">${button('Discard','chatDiscard','plain',p.id)}${button(action,'chatConfirm','primary',p.id)}</div>
  </section>`
}
function conversation(view){
  let previous=''
  const bubbles=view.messages.map(m=>{
    const day=dayOfSlot(m), mine=m.role==='user'
    const divider=previous===day?'':`<div class="chat-day">${day===view.today?'Today':shortDate(day)}</div>`
    previous=day
    return divider+`<p class="bubble ${mine?'mine':'reply'}"><span class="sr-only">${mine?'You':'Wonton'} </span>${mediaTag(m.attachment)}${esc(m.text)}</p>`
  }).join('')
  const attach=`<button type="button" class="attach plain" data-act="pickMedia" aria-label="Attach photo or video" title="Local demo files only">+</button>
    <input type="file" hidden id="media-picker" accept="image/jpeg,image/png,image/gif,image/webp,image/heic,image/heif,video/mp4,video/quicktime,video/webm" aria-label="Choose a demo photo or video">`
  const preview=staged?`<div class="attachment row">${mediaTag(staged,true)}
    <span>Local only · No analysis</span>${button('Remove','removeMedia','plain')}</div>`:''
  const compose=preview+`<div class="composer">
    ${staged?'':attach}
    <textarea id="prompt" aria-label="Message Wonton" rows="1" maxlength="240" placeholder="${staged?'Optional caption':'Message Wonton'}" enterkeyhint="send">${esc(promptText)}</textarea>
    ${button('Send','chat','primary')}</div>`
  return `<div class="transcript" id="thread" tabindex="0" aria-label="Wonton conversation">
    <div role="log" aria-label="Messages">${bubbles}</div>${proposal(view.pending,view.draftMedia)}</div>${compose}`
}
const macros=m=>`${m.kcal} kcal · ${m.protein} g protein`
const foodTime=d=>new Date(d).toLocaleTimeString('en-GB',{timeZone:'Asia/Singapore',hour:'2-digit',minute:'2-digit'})
function foodStamp(date,relativeTo){
  const day=dayOfSlot({date}), time=foodTime(date)
  const sameDay=relativeTo&&day===dayOfSlot({date:relativeTo})
  const full=dayName(day)+', '+time+' Singapore time'
  return `<time datetime="${esc(date)}" aria-label="${esc(full)}">${sameDay?time:shortDate(day)+' · '+time+' SGT'}</time>`
}
function weekHistory(week,selected){
  const expanded=!!foodHistory.expanded
  const days=week.days.map(d=>`<button type="button" data-act="foodDay" data-param="${d.day}"
    aria-label="${esc(d.spoken)}" aria-pressed="${d.day===selected.day}"${d.day===week.today?' aria-current="date"':''}>
    <span>${d.weekday}</span><b>${d.number}</b><i aria-hidden="true" class="${d.meals.length?'logged':''}"></i>
  </button>`).join('')
  return `<div class="week-tools">
    <h2 aria-live="polite">${esc(selected.monthTitle)}</h2>
    <button type="button" data-act="foodWeek" data-param="-1" aria-label="Previous week">‹</button>
    <button type="button" data-act="foodWeek" data-param="0" aria-label="Go to today">Today</button>
    <button type="button" data-act="foodWeek" data-param="1" aria-label="Next week">›</button>
    </div>
    <div class="food-dates" role="group" aria-label="${esc(week.spoken)}">${days}</div>
    <button type="button" class="food-summary" data-act="foodSummary" aria-expanded="${expanded}"
      aria-controls="food-rows" aria-label="${esc(week.spoken)}, ${week.totals.kcal+' calories, '+week.totals.protein+' grams of protein'}, ${expanded?'show selected day':'show daily totals'}">
      <b>${esc(week.label)}</b><span>${macros(week.totals)}</span></button>
    <div id="food-rows">${expanded?weekRows(week):dayHistory(selected,week.today)}</div>`
}
function weekRows(week){
  return `<div class="day-row day-columns" aria-hidden="true"><span>Day · SGT</span><span>kcal</span><span>Protein</span></div>`+
    week.days.map(d=>`<button type="button" class="day-row${d.meals.length?'':' empty'}" data-act="foodRow" data-param="${d.day}"
      aria-label="${esc(d.spoken)}"${d.day===week.today?' aria-current="date"':''}>
      <span><b>${d.day===week.today?'Today':d.weekday}</b> ${d.shortDate}</span>
      <span>${d.totals.kcal}</span><span>${d.totals.protein} g</span></button>`).join('')
}
function dayHistory(day,today){
  return `<div class="diary-summary" aria-live="polite">
    <h2 aria-label="${esc(dayName(day.day))}">${day.day===today?'Today':day.weekday} · ${day.shortDate}</h2>
    <p>${macros(day.totals)}</p></div>`+
    (day.meals.map(m=>`<button type="button" class="meal-row" data-act="foodMeal" data-param="${m.index}">
      ${foodStamp(m.date,m.date)}
      <span><b>${esc(m.name)}</b><span>${macros(m)}</span></span></button>`).join('')||'<p class="empty-diary">No meals confirmed.</p>')
}
function mealHistory(meal,view){
  const ready=view.canEdit&&!staged&&!promptText.trim()
  const refs=meal.references.filter(m=>m.role==='user')
  return button('‹ Day','foodBack','plain diary-back')+
    `<div class="diary-summary">${foodStamp(meal.date)}<h2>${esc(meal.name)}</h2><p>${macros(meal)}</p></div>
    ${ready?button('Edit','chatEdit','edit-meal',meal.index):'<p class="hold-edit">Finish the draft in chat before editing.</p>'}
    ${meal.ingredients.length?`<h3>Reported portions</h3><ul>${meal.ingredients.map(x=>`<li>${esc(x)}</li>`).join('')}</ul>`:''}
    ${refs.length?`<h3>From chat</h3>${refs.map(m=>`<article class="meal-source">${foodStamp(m.date,meal.date)}
      ${mediaTag(m.attachment)}<p>${esc(m.text)}</p></article>`).join('')}`:'<p>No references</p>'}
    ${meal.corrections.length?`<h3>Previous entries</h3>${meal.corrections.map(m=>`<article class="meal-source">
      ${foodStamp(m.date,meal.date)}<p>${esc(m.name)}</p><span>${macros(m)}</span></article>`).join('')}`:''}`
}
function diary(view){
  const week=UA.foodWeek(s,{day:foodHistory.day})
  const day=week.days.find(x=>x.day===foodHistory.day)
  const meal=day?.meals.find(m=>m.index===foodHistory.meal)
  const content=meal?mealHistory(meal,view):weekHistory(week,day)
  return `<section class="transcript diary" aria-label="Meal history">${content}</section>`
}
function food(){
  const view=UA.food(s)
  foodDay=view.today
  return `<section class="wonton">
    <div class="spread chat-title"><div><h1>${foodHistory?'Meal history':'Wonton'}</h1><span>Private · Offline simulation</span></div>
     <div class="row">${foodHistory||view.pending||staged?'':button('Manual','chatManual','plain')}${button(foodHistory?'Back to chat':'History','chatHistory')}</div></div>
    ${foodHistory?diary(view):foodNumbers(view)+conversation(view)}
    </section>`
}
function roster(c){
  return heading('Demo Coach · Owner demo','Your athletes')+
  s.clients.filter(x=>x.coach==='demo-coach').map(x=>button(esc(x.name)+(x.id===c.id?' &nbsp; ✓':''),'select',x.id===c.id?'primary wide':'wide',x.id)).join('')+
  card(`<small>${esc(c.name)} · ${esc(c.goal||'Goal pending')}</small><h2>${esc(c.plan.title)}</h2><p>${c.logs.length} workouts · ${c.plan.moves.length} assigned sets</p>
  <p>Active · ${c.activeProgram?esc(c.activeProgram.title)+' · '+esc(schedule(c.activeProgram)):'No program'}</p>
  <div class="pair">${button('Edit program','nav','wide','Program')}${button('View progress','nav','wide','Progress')}</div>`)+
  card(status(c)+button('Payment history','nav','wide','Ledger'))+
  button('Manage availability','nav','wide','Sessions')
}
function render(top=true){
  editor=null
  const c=client()
  const tabs=owner()?['Clients','Program','Progress','Sessions','Ledger']:['Today','Train','Food','Sessions','Plan']
  const guest=s.role==='guest', welcome=!guest&&!owner()&&!c.goal
  const view={Today:today,Train:training,Food:food,Sessions:sessions,Plan:ledger,Clients:roster,Program:routine,Progress:x=>heading(x.name,'Progress')+history(x),Ledger:ledger}
  const nav=tabs.map(t=>button(`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${icons[t]}"/></svg>${t}`,'nav',page===t?'on':'',t)).join('')
  $('app').className=page==='Food'?'food-open':''
  $('app').innerHTML=`<header><div class="word">${mark}ULTRA ARM</div>${guest?'<span class="pill">Private demo</span>':button('Switch role','role','compact','guest')}</header>
  ${guest?home():welcome?onboarding():view[page](c)}
  <footer>Demo only · Refresh to reset</footer>
  ${guest||welcome?'':`<nav aria-label="Main">${nav}</nav>`}`
  if(top) window.scrollTo(0,0)
  const thread=$('thread')
  if(thread){
    $('prompt').value=promptText
    thread.scrollTop=chatOffset??thread.scrollHeight
    chatOffset=null
  }
  tick()
}
function tick(){
  if(page==='Food'&&foodDay&&foodDay!==singaporeToday()){
    keepTyping()
    render(false)
    return
  }
  const seconds=Math.ceil((rest-Date.now())/1000)
  if($('rest')) $('rest').textContent=seconds>0?'Rest · '+seconds+'s':rest?'Rest complete':'Rest timer'
}
setInterval(tick,500)
$('app').addEventListener('change',event=>{
  if(event.target.id!=='media-picker'||page!=='Food'||s.role!=='client')return
  const file=event.target.files?.[0]
  event.target.value=''
  if(!file)return
  try {
    keepTyping()
    chooseAttachment(file)
    render(false)
  } catch(e){msg(e.message,true)}
})
$('app').addEventListener('error',event=>{
  if(staged&&event.target.dataset?.preview===staged.id){
    keepTyping()
    clearAttachment()
    render(false)
    msg('This format cannot be previewed. Try another photo or video.',true)
  }else if(event.target.classList?.contains('local-media')){
    // A failed local preview should not keep retrying on every visit.
    // Keep the message and its provenance, drop only the failed URL.
    const id=event.target.dataset.localId
    if(mediaURLs.get(id)===event.target.src){
      URL.revokeObjectURL(event.target.src)
      mediaURLs.delete(id)
    }
    event.target.replaceWith('Preview unavailable')
  }
},true)
$('app').addEventListener('keydown',event=>{
  if(event.target.id==='prompt'&&event.key==='Enter'&&!event.shiftKey&&!event.isComposing){
    event.preventDefault()
    document.querySelector('button[data-act="chat"]').click()
  }
})
$('app').addEventListener('click',event=>{
  const b=event.target.closest('button[data-act]')
  if(!b)return
  const {act,param:id}=b.dataset
  $('toast').hidden=true
  try {
    let top=true
    if($('sessionnote'))sessionNote=val('sessionnote')
    keepTyping()
    captureRows()
    const bld=buffers.get('builder')
    switch(act){
      case 'role':
        send('role',{role:id});selectedDay=trainingDay=undefined;selectedTime='';page=owner()?'Clients':'Today'
        buffers.clear()
        clearAttachment();foodFields=foodHistory=chatOffset=null;foodDay=panel=pending=checkout=moving=promptText=sessionNote='';rest=0
        break
      case 'onboard':send('onboard',{goal:val('focus')});break
      case 'select':send('select',{id});break
      case 'nav':
        if(id==='Sessions')selectedDay=undefined
        if(id==='Train'){trainingDay=undefined;panel=pending=''}
        selectedTime=''
        if(id==='Food'){
          if(!client().chat)send('chatOpen')
          foodHistory=null
        }
        moving=checkout='';page=id;break
      case 'history':panel='history';break
      case 'change':panel='picker';pending='';break
      case 'resume':panel=pending='';break
      case 'build':case 'editProgram':openBuilder(id);break
      case 'cancelBuild':buffers.delete('builder');panel='picker';break
      case 'kind':bld.kind=id;top=false;break
      case 'weekday':bld.selected=+id;top=false;break
      case 'addDay':case 'clearDay':case 'copyDay':case 'copyNormal':{
        const i=bld.selected, day=weekdays[i]
        if(act==='clearDay'){
          if(!window.confirm('Remove the '+day+' workout?'))return
          bld.days[i]=null
        }else{
          if(bld.days[i]&&!window.confirm('Replace the '+day+' workout?'))return
          if(act==='copyDay')bld.days[i]=copy(bld.days[+id])
          else if(act==='copyNormal'){
            const p=client().myPrograms.find(x=>x.id===id&&x.kind==='normal')
            bld.days[i]=workingCopy(p)
          }else bld.days[i]=workingCopy()
        }
        top=false;break
      }
      case 'create':{
        const program=programPayload(bld)
        if(bld.id)send('editProgram',{id:bld.id,program})
        else send('createProgram',{program})
        buffers.delete('builder');pending='';panel='picker'
        msg('Saved to My programs')
        break
      }
      case 'pick':pending=id;top=false;break
      case 'startProgram':{
        const old=client().activeProgram
        if(old){
          const unsaved=[...buffers.values()].some(d=>d.key?.startsWith('log-')&&
            (d.note||signature(typedRows(d))!==d.original))
          if(unsaved&&!window.confirm('Switch program and discard unfinished sets?'))return
        }
        send('startProgram',{id})
        for(const key of buffers.keys())if(key.startsWith('log-'))buffers.delete(key)
        rest=0;trainingDay=undefined;panel=pending=''
        break
      }
      case 'week':case 'trainDay':{
        trainingDay=act==='trainDay'?id:UA.training(s,{day:trainingDay,offset:Number(id)}).selected
        render(false)
        $('train-'+trainingDay)?.focus({preventScroll:true})
        return
      }
      case 'timer':rest=Date.now()+Number(id)*1000;tick();return
      case 'stop':rest=0;tick();return
      case 'add':case 'dup':case 'remove':{
        const rows=editor.rows
        if(act==='remove'){
          if(rows.length===1)throw Error('Keep at least one set.')
          rows.splice(+id,1)
        }else if(act==='dup')rows.splice(+id+1,0,copy(rows[+id]))
        else rows.push(newSet())
        render(false)
        if(act==='add')$('lift'+(rows.length-1)).focus()
        return
      }
      case 'saveSets':{
        const sets=typedRows()
        const pr=sets.some(x=>x.kg>UA.best(client().logs,x.name,x.side))
        if(owner())send('assign',{plan:{title:editor.name,moves:sets}})
        else send('log',{sets,note:editor.note,runID:client().activeProgram.runID,day:trainingDay})
        buffers.delete(editor.key);rest=0
        if(owner())page='Clients'
        msg(owner()?'Program assigned':pr?'Workout saved · New personal record':'Workout saved')
        break
      }
      case 'checkout':checkout=id;break
      case 'back':checkout='';break
      case 'pay':
        send('pay',{id:'demo-'+(++transaction),product:checkout,success:id==='success'})
        checkout='';msg(id==='success'?'Simulated success · Credits updated':'Simulated decline · No credit change',id!=='success')
        break
      case 'month':case 'day':{
        selectedTime=''
        selectedDay=act==='day'?id:UA.calendar(s,{now:Date.now(),day:selectedDay,offset:Number(id)}).selected
        render(false)
        const focus=act==='day'?$('day-'+selectedDay):document.querySelector?.('.cal-bar [data-param="'+id+'"]')
        focus?.focus({preventScroll:true})
        if(act==='day')$('daydetail')?.scrollIntoView({block:'center',behavior:'smooth'})
        return
      }
      case 'time':{
        selectedTime=id
        render(false)
        document.querySelector?.('.slot[aria-pressed="true"]')?.focus({preventScroll:true})
        $('slot-action')?.scrollIntoView({block:'nearest'})
        return
      }
      case 'book':send('book',{id,note:sessionNote});sessionNote='';top=false;msg('Session reserved · Simulation');break
      case 'reschedule':moving=id;selectedTime='';break
      case 'keep':{
        const original=s.slots.find(x=>x.id===moving&&x.client===client().id)
        if(original){selectedDay=dayOfSlot(original);selectedTime=original.date}
        moving='';break
      }
      case 'move':send('move',{id:moving,to:id});moving='';top=false;msg('Booking moved · No credit change');break
      case 'cancel':
        if(!window.confirm('Cancel this demo session and return one credit?'))return
        send('cancel',{id});moving=selectedTime='';top=false;msg('Booking cancelled · 1 credit returned');break
      case 'open':{
        const date=selectedDay+'T'+val('slottime')
        send('open',{date})
        selectedTime=new Date(date+'+08:00').toISOString()
        top=false;msg('Slot opened');break
      }
      case 'close':send('close',{id});selectedTime='';top=false;msg('Slot removed');break
      case 'pickMedia':$('media-picker').click();return
      case 'removeMedia':clearAttachment();break
      case 'chatHistory':
        if(foodHistory)foodHistory=null
        else{
          chatOffset=$('thread').scrollTop
          foodHistory={day:UA.food(s).today}
        }
        break
      case 'foodWeek':{
        if(id==='0')foodHistory={day:UA.food(s).today}
        else{
          const day=foodHistory.day
          const index=UA.foodWeek(s,{day}).days.findIndex(d=>d.day===day)
          foodHistory.day=UA.foodWeek(s,{day,offset:Number(id)}).days[index].day
        }
        break
      }
      case 'foodSummary':foodHistory.expanded=!foodHistory.expanded;break
      case 'foodRow':case 'foodDay':foodHistory={day:id};break
      case 'foodMeal':foodHistory.meal=Number(id);break
      case 'foodBack':delete foodHistory.meal;break
      case 'chatUnlink':
        send('chatUnlink',{id})
        if(foodFields)foodFields.id=UA.food(s).pending?.id
        break
      case 'chatEdit':
        if(staged||promptText.trim()||!UA.food(s).canEdit)throw Error('Finish your draft first.')
        send('chatEdit',{index:Number(id)});foodHistory=chatOffset=null
        break
      case 'chatManual':send('chatManual');break
      case 'chatDiscard':send('chatDiscard',{id});foodFields=null;break
      case 'chat':
        if(staged){
          send('chatMedia',{attachment:staged,text:promptText.trim()?promptText:undefined})
          staged=null;promptText=''
          break
        }
        if(!promptText.trim())throw Error('Write a message first.')
        send('chat',{text:promptText});promptText=''
        break
      case 'chatConfirm':{
        if(staged||promptText.trim())throw Error('Send or clear your message before confirming.')
        const p=UA.food(s).pending
        if(!p||p.id!==id)throw Error('Check the current proposal.')
        const name=p.type==='target'?p.name:val('mealname')
        send('chatConfirm',{id,name,kcal:numeric('kcal'),protein:numeric('protein')})
        foodFields=null
        break
      }
    }
    render(top)
  } catch(e){msg(e.message,true)}
})
render()

})()
