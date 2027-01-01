"use strict";
const {test} = require("node:test");
const assert = require("node:assert/strict");
const {readFileSync} = require("node:fs");
const {join} = require("node:path");
const vm = require("node:vm");
const UA = require("../Shared/core.js");
const read = file => readFileSync(join(__dirname, "..", file), "utf8");
const swift = read("App/Store.swift");
const bridge = /let function = js\.evaluateScript\("""([\s\S]*?)"""\)/.exec(swift)[1];
const sun = "2028-12-31T15:59:59.999Z"; // One millisecond before Monday SGT.

// Each relaunch gets a new VM and the native dispatcher's serialized save only.
function launch(saved, clock = sun) {
  const env = vm.createContext({now:Date.parse(clock)});
  vm.runInContext("Date.now = () => now", env);
  for (const file of ["Shared/core.js", "Shared/nutrition.js"]) vm.runInContext(read(file), env);
  const run = vm.runInContext(bridge, env);
  let state = saved ? run("restore", saved, "{}") : run("create", "{}", "{}");
  const query = (op, data = {}) => JSON.parse(run(op, state, JSON.stringify(data)));
  return {
    at(when) { env.now = Date.parse(when); },
    send(type, props) { state = run("apply", state, JSON.stringify({...props, type})); },
    role(role) { this.send("role", {role}); },
    week(args) { return query("training", args); },
    choose(source) { return this.week().programs.find(p => p.source === source && !p.runID); },
    start(p) { this.send("startProgram", {id:p.id}); return this.week().active; },
    save() { return run("archive", state, "{}"); },
    view() { return query("project"); },
    client() { return this.view().clients[0]; }
  };
}
const lift = {name:"Pronation", side:"Right", kg:7.5, reps:8, rpe:7.5};
const normal = {title:"Grip", moves:[lift], rest:75, note:"Stay tight", kind:"normal"};
const weekly = {...normal, title:"Riser", kind:"weekly", weekdays:[6,0]};
const log = {sets:[{...lift, kg:8}], note:"Actual"};
const status = (ui, day) => ui.week({day}).days.find(d => d.key === day).state;

test("v0.4 imports unselected, history uses Singapore workout dates and chooser leaves the save unchanged", () => {
  const saved = launch().save();
  const ui = launch(saved);
  assert.throws(() => ui.week());
  ui.role("client");
  const {active, today, selected, days, programs} = ui.week();
  assert.equal(active, null);
  assert.equal(today, "2028-12-31");
  assert.equal(selected, today);
  assert.deepEqual(days.map(d => d.number), [25,26,27,28,29,30,31]);
  assert.equal(days[3].state, "completed");
  assert.deepEqual(programs.map(p => p.source), ["coach","available"]);
  assert.deepEqual(programs[0].moves, ui.client().plan.moves);
  assert.equal(ui.save(), saved);
  assert.throws(() => ui.week({day:"2029-02-29"}));
  assert.throws(() => ui.week({offset:2}));
});

test("weekly custom template is opt-in, Sunday rolls to Monday at SGT midnight and repeats across years", () => {
  const ui = launch();
  ui.role("client");
  ui.send("createProgram", {program:weekly});
  assert.equal(ui.week().active, null);
  const p = ui.start(ui.choose("mine"));
  assert.deepEqual(p.weekdays,[0,6]);
  assert.equal(p.start,"2028-12-31");
  assert.equal(status(ui,"2028-12-31"),"training");
  assert.equal(status(ui,"2029-01-01"),"upcoming");
  assert.equal(status(ui,"2029-01-02"),"rest");
  assert.equal(ui.week({offset:1}).selected,"2029-01-07");
  ui.at("2028-12-31T16:00:00Z");
  assert.equal(ui.week().selected, "2029-01-01");
  assert.deepEqual(ui.week().days.map(d => d.state),
    ["training","rest","rest","rest","rest","rest","upcoming"]);
  assert.equal(ui.week({offset:-1}).selected,"2028-12-25");
  assert.equal(ui.week({offset:1}).days[0].state,"upcoming");
  assert.deepEqual(ui.week().active, p);
});

test("leap day, past logging, rest, future, duplicate and stale run protection survive a cold start", () => {
  const ui = launch(undefined, "2028-02-28T16:00:00Z");
  ui.role("client");
  const p = ui.start(ui.choose("coach"));
  assert.equal(p.start,"2028-02-29");
  assert.deepEqual(p.weekdays,[1,3,5]);
  const record = {...log, day:p.start, runID:p.runID};
  assert.equal(status(ui, "2028-02-28"), "before");
  assert.equal(status(ui, "2028-03-01"), "rest");
  assert.equal(status(ui, "2028-03-02"), "upcoming");
  const before = ui.save();
  for (const day of [undefined,"2028-02-27","2028-02-30","2028-03-01","2028-03-02"])
    assert.throws(() => ui.send("log", {...record, day}));
  assert.throws(() => ui.send("log", log));
  assert.throws(() => ui.send("log", {...record, runID:"wrong"}));
  assert.throws(() => ui.start(p));
  assert.equal(ui.save(), before);
  ui.at("2028-03-02T01:00:00Z");
  assert.throws(() => ui.send("log", {...record, day:"2028-03-01"}));
  ui.send("log", record);
  const restored = launch(ui.save(),"2028-03-02T01:00:00Z");
  restored.role("client");
  assert.equal(restored.week().selected, "2028-03-02");
  assert.equal(status(restored,p.start),"completed");
  assert.throws(() => restored.send("log", record));
  const saved = restored.client().logs[0];
  assert.equal(saved.day,p.start);
  assert.equal(saved.date,"2028-03-02T01:00:00.000Z");
  assert.deepEqual(saved.sets,log.sets);
  assert.deepEqual(saved.prescribed,p.moves);
  assert.equal(saved.programTitle,p.title);
});

test("normal routines repeat on demand, keep targets apart from actuals and do not rewrite assignments", () => {
  const ui = launch();
  ui.role("client");
  const baseline = ui.client();
  ui.send("createProgram",{program:{...normal,source:"coach",id:"b",start:"2030-02-01",runID:"forged"}});
  const p = ui.start(ui.choose("mine"));
  assert.equal(p.kind,"normal");
  assert.equal(p.start,undefined);
  assert.equal(p.source,"mine");
  assert.deepEqual(p.weekdays,[]);
  assert.equal(p.note,normal.note);
  assert.equal(p.rest,75);
  assert.throws(() => ui.send("log",{...log,runID:p.runID,day:"2028-12-31"}));
  ui.send("log",{...log,runID:p.runID});
  const next = launch(ui.save());
  next.role("client");
  assert.deepEqual(next.week().active,p);
  next.send("log",{...log,runID:p.runID});
  const c = next.client();
  assert.equal(c.logs.length,baseline.logs.length+2);
  assert.deepEqual(c.plan,baseline.plan);
  for (const item of c.logs.slice(0,2)) {
    assert.equal(item.day,undefined);
    assert.deepEqual(item.prescribed,[lift]);
    assert.deepEqual(item.sets,log.sets);
  }
  assert.doesNotMatch(JSON.stringify(JSON.parse(next.save()).audit),/Pronation|Stay tight|Actual/);
});

test("coach revision and same-day switches need explicit activation, with frozen history and independent runs", () => {
  const ui = launch();
  ui.role("client");
  const first = ui.start(ui.choose("coach"));
  const record = {...log, runID:first.runID, day:first.start};
  ui.send("log",record);
  const history = ui.client().logs;
  ui.role("owner");
  ui.send("assign",{plan:{title:"Revision",moves:[lift]}});
  assert.deepEqual(ui.week().active,first);
  ui.role("client");
  const next = ui.choose("coach");
  assert.equal(next.title,"Revision");
  assert.notEqual(next.id,first.id);
  assert.equal(status(ui, first.start),"completed");
  const second = ui.start(next);
  assert.equal(status(ui, first.start),"training");
  assert.throws(() => ui.send("log",record));
  ui.send("log",{...record,runID:second.runID});
  assert.deepEqual(ui.client().logs.slice(1),history);
  assert.deepEqual(ui.client().logs[0].prescribed,[lift]);
  assert.deepEqual(ui.client().logs[1].prescribed,first.moves);
  ui.at("2029-01-01T00:00:00Z");
  ui.start(ui.choose("available"));
  const third = ui.start(ui.choose("coach"));
  assert.notEqual(third.runID,second.runID);
  assert.equal(status(ui, first.start),"completed");
  assert.equal(status(ui, third.start),"training");
  assert.doesNotThrow(() => launch(ui.save()));
});

test("programs, assignments and run IDs never cross athlete or guest boundaries", () => {
  const ui = launch();
  const actions = [{type:"createProgram",program:weekly},{type:"startProgram",id:"x"}];
  for (const a of actions) assert.throws(() => ui.send(a.type,a));
  ui.role("client");
  ui.send("createProgram",{program:weekly});
  const active = ui.start(ui.choose("mine"));
  ui.send("createProgram",{program:{...normal,title:"Unshared draft"}});
  ui.role("owner");
  assert.deepEqual(ui.week().active,active);
  assert.doesNotMatch(JSON.stringify(ui.week()), /Unshared draft/);
  assert.doesNotMatch(JSON.stringify(ui.view()), /Unshared draft/);
  ui.send("select",{id:"b"});
  for (const a of actions) assert.throws(() => ui.send(a.type,a));
  ui.send("assign",{plan:{title:"Morgan only",moves:[lift]}});
  const other = ui.week();
  assert.equal(other.active,null);
  assert.ok(!other.programs.some(p => p.title === active.title));
  assert.ok(!other.programs.some(p => p.source === "mine"));
  const restored = launch(ui.save());
  assert.throws(() => restored.week());
  restored.role("client");
  assert.deepEqual(restored.week().active,active);
  assert.equal(restored.choose("mine").title,"Unshared draft");
  assert.doesNotMatch(JSON.stringify(restored.week()), /Morgan only|Morgan Example/);
  assert.throws(() => restored.start(other.programs[0]));
  const tampered = {...JSON.parse(ui.save()),role:"client",selected:"b"};
  assert.throws(() => UA.training(tampered));
  tampered.role = "owner";
  tampered.clients[1].coach = "other";
  assert.throws(() => UA.training(tampered));
});

test("bad self-authored templates and corrupt saved program links fail without mutating earlier data", () => {
  const ui = launch();
  ui.role("client");
  ui.send("createProgram",{program:weekly});
  const p = ui.start(ui.choose("mine"));
  ui.send("log",{...log,runID:p.runID,day:p.start});
  const saved = ui.save();
  for (const bad of [{title:"  "},{title:" RISER "},{kind:"dates"},{weekdays:[]},
    {weekdays:[1,1]},{weekdays:[7]},{weekdays:[-1]},{weekdays:[1.5]},{rest:-1},{rest:0.1},
    {moves:[]},{moves:[{...lift,side:"Both arms"}]},{moves:[{...lift,rpe:9.1}]},{note:"X".repeat(501)}])
    assert.throws(() => ui.send("createProgram",{program:{...weekly,title:"Test",...bad}}));
  assert.equal(ui.save(),saved);
  for (const change of [
    c => { c.activeProgram.runID = "b-run-1"; },
    c => { c.activeProgram.start = "2028-02-31"; },
    c => { c.myPrograms[0].weekdays = []; },
    c => { c.logs[0].runID = "b-run-1"; },
    c => { c.logs.push(c.logs[0]); }
  ]) {
    const data = JSON.parse(saved);
    change(data.clients[0]);
    assert.throws(() => launch(JSON.stringify(data)));
  }
});

// Unmodified archive output from 71dc2e8ce7523222445bc0a34810d59a96996b79,
// using only the synthetic roster and a fixed clock (sun, above).
test("actual v0.4 archive round-trips intact, then upgrades without losing unrelated records", () => {
  const saved = read("Tests/v04-archive.json").trimEnd();
  const ui = launch(saved);
  assert.equal(ui.save(), saved);
  ui.role("client");
  assert.equal(ui.week().active, null);
  const before = ui.client();
  const slots = ui.view().slots;
  assert.equal(before.logs[0].note, "Before upgrade");
  assert.equal(before.meals[0].name, "Eggs");
  assert.equal(before.payments[0].id, "fictional-december");
  assert.equal(slots.find(s => s.id === "s1").note, "Synthetic reservation");
  const active = ui.start(ui.choose("coach"));
  ui.send("log", {...log, day:active.start, runID:active.runID});
  const next = launch(ui.save());
  next.role("client");
  assert.deepEqual(next.week().active, active);
  assert.deepEqual(next.view().slots, slots);
  const after = next.client();
  assert.deepEqual(after.logs.slice(1), before.logs);
  for (const key of ["payments","credits","months","until","target","meals","plan","goal"])
    assert.deepEqual(after[key], before[key]);
  assert.deepEqual(JSON.parse(next.save()).clients[1], JSON.parse(saved).clients[1]);
});

const mon = {weekday:0, moves:[lift], rest:0, note:"Maintain tension"};
const sunday = {weekday:6, moves:[
  {...lift,name:"Belt curl",side:"Left",kg:10,reps:6},
  {...lift,name:"Belt curl",side:"Right",kg:12,reps:5}
], rest:120, note:"Brace elbow"};
const split = {title:"Table split", kind:"weekly", weekdays:[6,0], workouts:[sunday,mon]};

test("per-day targets follow the scheduled SGT day, even when entered later in another year", () => {
  const ui = launch();
  ui.role("client");
  ui.send("createProgram",{program:split});
  const p = ui.start(ui.choose("mine"));
  assert.deepEqual(p.workouts,[mon,sunday]);
  assert.deepEqual(p.moves,mon.moves);
  assert.equal(p.rest,mon.rest);
  assert.equal(p.note,mon.note);
  assert.equal(status(ui,"2029-01-01"),"upcoming");
  ui.at("2028-12-31T16:00:00Z");
  for (const [day,target] of [["2028-12-31",sunday],["2029-01-01",mon]]) {
    ui.send("log",{...log,runID:p.runID,day,prescribedRest:999,prescribedNote:"Ignore"});
    const saved = ui.client().logs[0];
    assert.equal(saved.day,day);
    assert.deepEqual(saved.sets,log.sets);
    assert.deepEqual(saved.prescribed,target.moves);
    assert.equal(saved.prescribedRest,target.rest);
    assert.equal(saved.prescribedNote,target.note);
  }
  const later = launch(ui.save(),"2029-01-07T02:00:00Z");
  later.role("client");
  assert.deepEqual(later.week().active,p);
  assert.equal(status(later,"2028-12-31"),"completed");
  assert.equal(status(later,"2029-01-02"),"rest");
  later.send("log",{...log,runID:p.runID,day:"2029-01-07"});
  assert.deepEqual(later.client().logs[0].prescribed,sunday.moves);
  assert.throws(() => later.send("log",{...log,runID:p.runID,day:"2029-01-02"}));
});

test("weekly workout days require exact coverage, valid prescriptions and a weekly schedule", () => {
  const ui = launch();
  ui.role("client");
  ui.send("createProgram",{program:normal});
  const saved = ui.save(), id = ui.choose("mine").id;
  const invalid = [null,[],[sunday],[sunday,sunday],[mon,sunday,mon],[sunday,null],
    [sunday,{...mon,weekday:3}],[sunday,{...mon,weekday:"0"}],[mon,{...sunday,moves:[]}],
    [mon,{...sunday,moves:[{...lift,reps:1.5}]}],[mon,{...sunday,rest:3601}],
    [mon,{...sunday,rest:-2}],[mon,{...sunday,note:null}],[mon,{...sunday,note:"a".repeat(501)}]];
  for (const workouts of invalid) {
    const program = {...split,workouts};
    assert.throws(() => ui.send("createProgram",{program}));
    assert.throws(() => ui.send("editProgram",{id,program}));
  }
  assert.throws(() => ui.send("editProgram",{id,program:{...normal,workouts:[]}}));
  assert.equal(ui.save(),saved);
});

test("revisions replace only the editable template, freezing the active run until an explicit switch", () => {
  const ui = launch();
  ui.role("client");
  ui.send("createProgram",{program:split});
  const old = ui.start(ui.choose("mine"));
  assert.deepEqual(ui.week().editableIDs,[old.id]);
  const updated = {...split,workouts:[mon,{...sunday,note:"New target",moves:[lift],rest:45}]};
  ui.send("editProgram",{id:old.id,program:updated});
  const revision = ui.choose("mine");
  assert.notEqual(revision.id,old.id);
  assert.deepEqual(ui.week().editableIDs,[revision.id]);
  assert.deepEqual(ui.week().active,old);
  ui.send("log",{...log, day:old.start,runID:old.runID});
  const previousLogs = ui.client().logs;
  assert.equal(previousLogs[0].prescribedNote,sunday.note);
  ui.send("editProgram",{id:revision.id,program:updated});
  const current = ui.choose("mine");
  assert.notEqual(current.id,revision.id);
  const restored = launch(ui.save());
  restored.role("client");
  assert.deepEqual(restored.week().active,old);
  assert.deepEqual(restored.week().editableIDs,[current.id]);
  assert.equal(restored.week().programs.some(p => p.id === revision.id),false);
  for (const id of [old.id,revision.id]) {
    assert.throws(() => restored.send("editProgram",{id,program:split}));
    assert.throws(() => restored.send("startProgram",{id}));
  }
  const active = restored.start(current);
  assert.notEqual(active.runID,old.runID);
  assert.equal(restored.week().programs.some(p => p.id === old.id),false);
  restored.send("log",{...log,day:active.start,runID:active.runID});
  assert.equal(restored.client().logs[0].prescribedNote,"New target");
  assert.equal(restored.client().logs[0].prescribedRest,45);
  assert.deepEqual(restored.client().logs.slice(1),previousLogs);
  assert.doesNotThrow(() => launch(restored.save()));
});

test("editing is client-scoped, and unpublished revisions stay private from the coach", () => {
  const ui = launch();
  ui.role("client");
  ui.send("createProgram",{program:normal});
  const a = ui.start(ui.choose("mine"));
  ui.send("createProgram",{program:split});
  const other = ui.choose("mine");
  const edit = id => ui.send("editProgram",{id,program:weekly});
  const baseline = ui.save();
  for (const id of ["b-mine-1",ui.choose("coach").id,ui.choose("available").id,undefined])
    assert.throws(() => edit(id));
  for (const bad of [{id:other.id},{source:"coach"},{title:"  TABLE SPLIT "},{title:"Wrist control"}])
    assert.throws(() => ui.send("editProgram",{id:a.id,program:{...weekly,...bad}}));
  assert.equal(ui.save(),baseline);
  ui.send("editProgram",{id:a.id,program:{...split,title:"Unpublished revision"}});
  assert.throws(() => ui.send("editProgram",{id:other.id,program:normal})); // old active title
  const next = ui.week().editableIDs.find(id => id !== other.id);
  assert.ok(next);
  ui.role("owner");
  assert.deepEqual(ui.week().editableIDs,[]);
  assert.deepEqual(ui.week().active,a);
  assert.doesNotMatch(JSON.stringify([ui.week(),ui.view()]),/Unpublished revision|Table split/);
  assert.throws(() => edit(next));
  ui.send("select",{id:"b"});
  assert.deepEqual(ui.week().editableIDs,[]);
  assert.equal(ui.week().active,null);
  assert.throws(() => edit(next));
  ui.role("guest");
  assert.throws(() => edit(next));
  ui.role("client");
  assert.deepEqual(ui.week().editableIDs,[other.id,next]);
  assert.deepEqual(JSON.parse(ui.save()).clients[1],JSON.parse(baseline).clients[1]);
});

test("restore rejects forged revisions, partial days, inconsistent summaries and altered run targets", () => {
  const ui = launch();
  ui.role("client");
  ui.send("createProgram",{program:split});
  const first = ui.start(ui.choose("mine"));
  ui.send("log",{...log,day:first.start,runID:first.runID});
  const saved = ui.save();
  const bad = (archive,change) => {
    const bytes = JSON.parse(archive);
    change(bytes.clients[0]);
    assert.throws(() => launch(JSON.stringify(bytes)));
  };
  for (const change of [
    c => { c.myPrograms[0].workouts[1].rest++; },
    c => { c.myPrograms[0].workouts.pop(); },
    c => { c.activeProgram.workouts[1].weekday = 0; },
    c => { c.activeProgram.moves[0].kg++; },
    c => { c.logs[0].prescribed = mon.moves; },
    c => { c.logs[0].prescribedNote = "Changed"; },
    c => { delete c.logs[0].prescribedRest; }
  ]) bad(saved,change);
  ui.send("editProgram",{id:first.id,program:normal});
  const edited = ui.save();
  assert.doesNotThrow(() => launch(edited));
  for (const id of ["b-mine-1-r1","a-mine-1-r0","a-mine-1-r01","a-mine-2-r1","a-mine-1-r1-r2"]) {
    bad(edited,c => { c.myPrograms[0].id = id; });
    bad(edited,c => { c.activeProgram.id = id; });
  }
  bad(edited,c => { c.activeProgram.id = "a-mine-1-r2"; });
  bad(edited,c => { c.activeProgram.id = c.myPrograms[0].id; });
});

// Original archive output from 95b2747fc370d6f880180d9e68af4b0a5521350c.
// The only inputs were synthetic data and the fixed Sunday clock above.
test("actual v0.5 archive round-trips before a split revision and retains both modes and history", () => {
  const bytes = read("Tests/v05-archive.json").trimEnd();
  const old = JSON.parse(bytes);
  const alex = old.clients[0], active = alex.activeProgram;
  assert.equal(active.kind, "weekly");
  assert.equal(active.workouts, undefined);
  assert.equal(alex.logs[0].prescribedRest, undefined);
  const next = launch(bytes,"2029-01-01T03:00:00Z");
  assert.equal(next.save(),bytes);
  next.role("client");
  assert.deepEqual(next.week().active, active);
  assert.equal(next.week().editableIDs.length,2);
  next.send("editProgram",{id:active.id,program:split});
  next.send("log",{...log,day:"2029-01-01",runID:active.runID});
  const again = launch(next.save(),"2029-01-01T03:00:00Z");
  again.role("client");
  assert.deepEqual(again.week().active, active);
  assert.deepEqual(again.client().logs.slice(1),alex.logs);
  assert.deepEqual(again.client().logs[0].prescribed,weekly.moves);
  assert.equal(again.client().logs[0].prescribedRest,weekly.rest);
  assert.equal(again.client().logs[0].prescribedNote,weekly.note);
  const revision = again.week().programs.find(p => p.workouts);
  const run = again.start(revision);
  again.send("log",{...log,day:"2029-01-01",runID:run.runID});
  assert.deepEqual(again.client().logs[0].prescribed, mon.moves);
  const free = again.start(again.week().programs.find(p => p.title === "Grip"));
  again.send("log",{...log, runID:free.runID});
  const final = JSON.parse(again.save());
  assert.equal(final.clients[0].logs[0].day, undefined);
  assert.deepEqual(final.clients[0].logs.slice(3),alex.logs);
  assert.deepEqual(final.clients[1],old.clients[1]);
  assert.deepEqual(final.slots,old.slots);
  for (const field of ["goal","plan","meals","target","payments","credits","months","until"])
    assert.deepEqual(final.clients[0][field],alex[field]);
  assert.doesNotThrow(() => launch(again.save(),"2029-01-01T03:00:00Z"));
});
