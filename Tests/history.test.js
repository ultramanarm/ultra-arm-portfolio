"use strict";
const {test} = require("node:test");
const assert = require("node:assert/strict");
const vm = require("node:vm");
const {readFileSync} = require("node:fs");
const {join} = require("node:path");

const read = file => readFileSync(join(__dirname, "..", file), "utf8");
const wrapper = /let function = js\.evaluateScript\("""([\s\S]*?)"""\)/.exec(read("App/Store.swift"))[1];
const leap = "2032-02-29T15:59:59Z"; // Sunday in Singapore
const legacyTime = "2028-12-31T15:59:59Z";
const media = (id,kind="photo") => ({
  id:"ad2ecad1-debe-4988-b983-" + String(id).padStart(12,"0"), kind, bytes:456,
  ...(kind === "video" ? {container:"mp4"} : {})
});

// Use the actual Swift dispatcher with a controlled clock and new VM at each launch.
function session(archive, time = leap) {
  const ctx = vm.createContext({time});
  vm.runInContext("Date.now=()=>Date.parse(time)",ctx);
  for (const path of ["Shared/core.js","Shared/nutrition.js"]) vm.runInContext(read(path),ctx);
  const dispatch = vm.runInContext(wrapper,ctx);
  let state = archive ? dispatch("restore",archive,"{}") : dispatch("create","{}","{}");
  const run = (op, data={}) => dispatch(op,state,JSON.stringify(data));
  const ui = {
    setTime(t) { ctx.time = t; },
    save:()=>run("archive"),
    project:()=>JSON.parse(run("project")),
    food:()=>JSON.parse(run("food")),
    week:(options)=>JSON.parse(run("foodWeek",options)),
    forged:id=>dispatch("foodWeek",JSON.stringify({...JSON.parse(state),selected:id}),"{}"),
    send(type,data={}) { state=run("apply",{type,...data}); },
    client() { ui.send("role",{role:"client"}); ui.send("chatOpen"); return ui; },
    say:text=>ui.send("chat",{text}),
    upload:(attachment,text)=>ui.send("chatMedia",{attachment,text}),
    confirm(fields={}) {
      const {id,name,kcal,protein}=ui.food().pending;
      ui.send("chatConfirm",{id,name,kcal,protein,...fields});
    },
    discard:()=>ui.send("chatDiscard",{id:ui.food().pending.id}),
    entries:options=>ui.week(options).days.flatMap(d=>d.meals)
  };
  return ui;
}
const texts = entry=>entry.references.map(r=>r.text);
const attachments = entry=>entry.references.filter(m=>m.attachment).map(m=>m.attachment);

test("v0.6 and exact v0.7 archives retain unreferenced meals even alongside earlier photo and video messages",()=>{
  for (const [name, time] of [["v06",leap],["v07",legacyTime]]) {
    const bytes = read("Tests/"+name+"-archive.json").trimEnd(), before=JSON.parse(bytes);
    const ui = session(bytes,time);
    assert.equal(ui.save(),bytes);
    ui.client();
    const [row] = ui.entries();
    assert.deepEqual([row.references,row.corrections,row.ingredients],[[],[],[]]);
    if (ui.food().pending) {
      assert.deepEqual(ui.food().draftMedia,[]);
      ui.confirm();
      assert.deepEqual(ui.entries()[0].references,[]);
    }
    const old = ui.entries().find(m=>m.name===row.name);
    ui.send("chatEdit",{index:old.index});
    ui.confirm({kcal:row.kcal+1});
    const next = session(ui.save(),time).client();
    const corrected = next.entries().find(m=>m.name===row.name);
    assert.deepEqual(corrected.references,[]);
    assert.equal(corrected.corrections[0].kcal,row.kcal);
    const after = JSON.parse(next.save());
    for (const key of ["plan","myPrograms","activeProgram","logs","payments","credits","months","target","until"])
      assert.deepEqual(after.clients[0][key],before.clients[0][key]);
    assert.deepEqual(after.slots,before.slots);
    assert.deepEqual(after.clients[1],before.clients[1]);
  }
});

test("confirmed provenance includes precise input and portion changes, omits unrelated turns and freezes prior totals",()=>{
  const ui = session().client();
  const initial="  I had Rice and CHICKEN!  ", caption="  Lunch · 假  ";
  ui.upload(media(1),caption);
  ui.say(initial);
  ui.say("150 g");
  ui.say("How much protein is left?");
  ui.say("100 g");
  ui.say("Actually 200 g rice");
  ui.say("What should I eat for dinner?");
  ui.say("yes");
  assert.deepEqual(ui.entries(),[]);
  const before=ui.save();
  assert.throws(()=>ui.confirm({protein:-1}));
  assert.equal(ui.save(),before);
  const restored=session(before).client();
  assert.deepEqual(restored.food().draftMedia.map(m=>m.attachment),[media(1)]);
  restored.confirm();
  const [first]=restored.entries();
  assert.deepEqual(texts(first),[caption,initial,"150 g","100 g","Actually 200 g rice"]);
  assert.deepEqual(first.ingredients,["200 g cooked white rice","100 g cooked chicken breast"]);
  assert.deepEqual(restored.week().totals,{kcal:425,protein:36.4});
  restored.say("Actually 250 g rice");
  assert.deepEqual(restored.entries(),[first]);
  restored.discard();
  restored.say("Actually 300 g rice");
  restored.upload(media(2,"video"),"Correction clip");
  assert.deepEqual(restored.entries(),[first]);
  restored.confirm();
  const changed=restored.entries()[0];
  assert.equal(changed.date,first.date);
  assert.deepEqual(texts(changed),[...texts(first),"Actually 300 g rice","Correction clip"]);
  assert.deepEqual(changed.ingredients,["300 g cooked white rice","100 g cooked chicken breast"]);
  assert.deepEqual(attachments(changed),[media(1),media(2,"video")]);
  assert.equal(changed.corrections.length,1);
  assert.deepEqual(changed.corrections[0],{name:first.name,date:first.date,kcal:425,protein:36.4});
  restored.setTime("2032-02-29T16:00:00Z");
  restored.send("chatEdit",{index:0});
  restored.confirm({name:"Corrected bowl",kcal:550});
  const final=session(restored.save(),"2032-03-01T05:00:00Z").client();
  assert.deepEqual(final.entries(),[]);
  const previous=final.entries({offset:-1})[0];
  assert.equal(previous.date,first.date);
  assert.deepEqual(previous.references,changed.references);
  assert.deepEqual(previous.ingredients,changed.ingredients);
  assert.deepEqual(previous.corrections.map(m=>m.kcal),[555,425]);
  assert.equal(final.week({offset:-1}).totals.kcal,550);
});

test("week and daily totals agree across leap Sunday, Singapore midnight and different device zones",()=>{
  const ui=session().client();
  ui.say("1 egg");
  ui.confirm();
  ui.say("2 eggs");
  ui.confirm();
  const sunday=ui.week();
  assert.deepEqual([sunday.start,sunday.end],["2032-02-23","2032-02-29"]);
  assert.equal(sunday.days.length,7);
  assert.deepEqual(sunday.days[6].totals,{kcal:216,protein:18.9});
  assert.deepEqual(sunday.totals,ui.food().totals);
  assert.deepEqual(sunday.days[6].meals.map(m=>m.index),[0,1]);
  ui.upload(media(7),"Sunday");
  ui.setTime("2032-02-29T16:00:00Z");
  assert.equal(ui.week().today,"2032-03-01");
  const yesterday=ui.week({offset:-1});
  assert.deepEqual(yesterday.days,sunday.days.map(d=>({...d,spoken:d.spoken.replace(/^Today, /,"")})));
  assert.equal(yesterday.label,"Last week");
  assert.equal(ui.week().label,"This week");
  assert.deepEqual(ui.week().days.map(d=>d.meals),[[],[],[],[],[],[],[]]);
  ui.say("1 egg");
  assert.deepEqual(ui.food().draftMedia,[]);
  ui.confirm();
  assert.deepEqual(ui.week().totals,{kcal:72,protein:6.3});
  assert.equal(ui.week({day:"2032-02-25",offset:1}).start,"2032-03-01");
  assert.equal(ui.week({day:"2032-01-01"}).start,"2031-12-29");
  assert.throws(()=>ui.week({day:"2032-02-30"}));
  assert.throws(()=>ui.week({offset:1.1}));
});

test("an attachment belongs only to the reviewed meal, including manual entry, replacement and exclusion",()=>{
  const ui=session().client();
  ui.upload(media(3),"Manual reference");
  ui.send("chatManual");
  ui.confirm({name:"Fictional plate",kcal:301,protein:19});
  assert.deepEqual(attachments(ui.entries()[0]),[media(3)]);
  ui.upload(media(4),"Abandoned");
  assert.equal(ui.food().canEdit,false);
  assert.throws(()=>ui.send("chatEdit",{index:0}));
  ui.say("2 eggs");
  ui.say("150 g rice");
  assert.deepEqual(ui.food().draftMedia,[]);
  ui.confirm();
  assert.deepEqual(texts(ui.entries()[0]),["150 g rice"]);
  ui.upload(media(5));
  ui.say("I had chicken");
  assert.equal(ui.food().canEdit,false);
  assert.throws(()=>ui.send("chatEdit",{index:0}));
  ui.say("50 g");
  const ref=ui.food().draftMedia[0];
  ui.send("chatUnlink",{id:ref.id});
  assert.throws(()=>ui.send("chatUnlink",{id:ref.id}));
  ui.confirm({references:[ref],sourceIDs:[ref.id]});
  assert.deepEqual(texts(ui.entries()[0]),["I had chicken","50 g"]);
  assert.ok(ui.food().messages.some(m=>m.id===ref.id));
  ui.upload(media(6));
  ui.say("What's left?");
  ui.say("1 egg");
  ui.confirm();
  assert.deepEqual(texts(ui.entries()[0]),["1 egg"]);
  ui.send("chatManual");
  ui.confirm({name:"No source",kcal:50,protein:3});
  assert.deepEqual(ui.entries()[0].references,[]);
  assert.equal(ui.food().canEdit,true);
});

function examplePair(seed,label) {
  const ui=session().client();
  ui.upload(media(seed),label+" still");
  ui.say("2 eggs");
  ui.confirm({name:label+" breakfast"});
  ui.upload(media(seed+1,"video"),label+" clip");
  ui.say("100 g rice");
  ui.confirm({name:label+" lunch"});
  return JSON.parse(ui.save());
}
// The demo has exactly one authorized client identity. Generate each record
// independently, then assign the second record to the other fictional roster
// member. No runtime identity switch or alternate client login is introduced.
function pairedArchive(one,two) {
  const data=structuredClone(one), other=data.clients[1], source=two.clients[0];
  const relabel=id=>id.replace(/^a-m/,"b-m");
  other.chat=structuredClone(source.chat);
  other.chat.client="b";
  for (const m of other.chat.messages) m.id=relabel(m.id);
  other.meals=structuredClone(source.meals);
  for (const m of other.meals) m.trail.ids=m.trail.ids.map(relabel);
  return data;
}

test("two fictional clients each have two separate same-instant meals, private references and coach redaction",()=>{
  const a=examplePair(101,"Alpha"), b=examplePair(201,"Beta");
  for (const [self,other,seed,ownName,hidden] of [[a,b,101,"Alpha","Beta"],[b,a,201,"Beta","Alpha"]]) {
    const archive=pairedArchive(self,other), saved=JSON.stringify(archive), ui=session(saved);
    assert.equal(ui.save(),saved);
    assert.throws(()=>ui.week());
    ui.client();
    const [lunch,breakfast]=ui.entries();
    assert.equal(breakfast.name,ownName+" breakfast");
    assert.deepEqual(attachments(breakfast),[media(seed)]);
    assert.deepEqual(attachments(lunch),[media(seed+1,"video")]);
    assert.ok(!JSON.stringify(ui.week()).includes(hidden));
    assert.throws(()=>ui.forged("b"));
    const otherID=archive.clients[1].chat.messages.find(m=>m.attachment).attachment;
    assert.throws(()=>ui.upload(otherID));
    ui.send("chatEdit",{index:1});
    ui.confirm({protein:11});
    assert.deepEqual(JSON.parse(ui.save()).clients[1],archive.clients[1]);
    ui.send("role",{role:"owner"});
    for (const id of ["a","b"]) {
      ui.send("select",{id});
      assert.throws(()=>ui.week());
      assert.throws(()=>ui.send("chatEdit",{index:0}));
      assert.doesNotMatch(JSON.stringify(ui.project()),/Alpha|Beta|attachment|trail|sourceIDs|ad2ecad1/);
    }
    assert.doesNotMatch(JSON.stringify(JSON.parse(ui.save()).audit),/Alpha|Beta|ad2ecad1/);
  }
});

test("restore rejects foreign, absent, duplicate and assistant links and unsafe video containers",()=>{
  const data=pairedArchive(examplePair(301,"One"),examplePair(401,"Two"));
  for (const alter of [
    (a,b)=>{a.meals[0].trail.ids=b.meals[0].trail.ids;},
    a=>{a.meals[0].trail.ids=["a-m999"];},
    a=>{a.meals[0].trail.ids=a.meals[1].trail.ids;},
    a=>{a.meals[0].trail.ids=["a-m1"];},
    a=>{a.meals[0].trail.ids.reverse();},
    a=>{a.meals[0].trail.portions={foods:[{key:"egg",qty:0}]};},
    a=>{a.meals[0].trail.changes=[{date:"bad",name:"x",kcal:10,protein:1}];},
    (a,b)=>{b.chat.messages[1].attachment.id=a.chat.messages[1].attachment.id.toUpperCase();},
    a=>{a.chat.messages.find(m=>m.attachment?.kind==="video").attachment.container="../bad";}
  ]) {
    const tampered=structuredClone(data);
    alter(...tampered.clients);
    assert.throws(()=>session(JSON.stringify(tampered)));
  }
  const ui=session().client();
  assert.throws(()=>ui.upload({...media(801),container:"mp4"}));
  assert.throws(()=>ui.upload({...media(802,"video"),container:"../../"}));
  for (const [n, container] of ["mp4","mov","m4v"].entries()) {
    ui.upload({...media(n+810,"video"),container});
  }
  assert.equal(session(ui.save()).client().food().messages.filter(m=>m.attachment).length,3);
});
