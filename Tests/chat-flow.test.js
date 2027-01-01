"use strict";
const {test} = require("node:test");
const assert = require("node:assert/strict");
const {readFileSync} = require("node:fs");
const {join} = require("node:path");
const vm = require("node:vm");
const read = file => readFileSync(join(__dirname, "..", file), "utf8");
const wrapper = /let function = js\.evaluateScript\("""([\s\S]*?)"""\)/.exec(read("App/Store.swift"))[1];

// Every launch has a fresh VM. Only the actual native archive crosses launches.
function launch(saved) {
  const ctx = vm.createContext({});
  vm.runInContext('Date.now = () => Date.parse("2032-02-29T15:59:59Z")', ctx);
  for (const file of ["Shared/core.js", "Shared/nutrition.js"])
    vm.runInContext(read(file), ctx, {filename:file});
  const run = vm.runInContext(wrapper, ctx);
  let state = saved ? run("restore", saved, "{}") : run("create", "{}", "{}");
  const invoke = (op, fields = {}, source = state) => run(op, source, JSON.stringify(fields));
  const ui = {
    food: () => JSON.parse(invoke("food")),
    view: () => JSON.parse(invoke("project")),
    save: () => invoke("archive"),
    chat: () => JSON.parse(invoke("archive")).clients.find(c => c.id === "a").chat,
    send(type, fields = {}) { state = invoke("apply", {...fields, type}); },
    say(text) {
      ui.send("chat", {text});
      const answer = ui.food().messages.at(-1);
      assert.equal(answer.role, "assistant");
      assert.ok(answer.text.trim());
      return answer.text;
    },
    enter() {
      ui.send("role", {role:"client"});
      ui.send("chatOpen");
      return ui;
    },
    confirm() {
      const {id, name, kcal, protein} = ui.food().pending;
      ui.send("chatConfirm", {id, name, kcal, protein});
    },
    forged(fields, selected) {
      return invoke("apply", fields, JSON.stringify({...JSON.parse(state), selected}));
    }
  };
  return ui;
}

test("setup learns several volunteered details and resumes only unanswered topics after relaunch", () => {
  const ui = launch().enter();
  const first = ui.food();
  assert.equal(first.exampleTarget, true);
  assert.equal(ui.chat().asked, "goal");
  const detail = "Build muscle. I train most evenings. I prefer vegetarian meals.";
  ui.say(detail);
  for (const field of ["goal", "routine", "preferences"]) assert.equal(ui.food().profile[field], detail);
  assert.equal(ui.chat().asked, "targets");
  const restored = launch(ui.save()).enter();
  assert.deepEqual(restored.food().messages, ui.food().messages);
  restored.say("I need guidance");
  assert.equal(restored.chat().asked, "");
  assert.equal(restored.food().profile.targets, "guidance");
  assert.equal(restored.food().exampleTarget, true);
  assert.deepEqual(restored.food().target, first.target);
  assert.equal(restored.food().pending, null);
  assert.deepEqual(restored.food().meals, []);
  const complete = launch(restored.save()).enter();
  complete.send("chatOpen");
  assert.deepEqual(complete.food(), restored.food());
  assert.equal(complete.chat().asked, "");
});

test("skip records no answer, later pauses prompts and a meal can interrupt setup before resume", () => {
  const ui = launch().enter();
  ui.say("skip");
  assert.equal(ui.chat().asked, "targets");
  assert.equal(ui.food().profile.goal, "");
  ui.say("later");
  assert.equal(ui.chat().paused, true);
  const next = launch(ui.save()).enter();
  assert.deepEqual(next.food(), ui.food());
  assert.equal(next.chat().asked, "");
  next.say("2 eggs");
  assert.equal(next.food().pending.kcal, 144);
  next.confirm();
  assert.equal(next.food().totals.kcal, 144);
  assert.equal(next.chat().paused, true);
  assert.equal(next.chat().asked, "");
  assert.ok(!next.chat().resumeTip);
  next.say("resume");
  assert.equal(next.chat().paused, false);
  assert.equal(next.chat().asked, "targets");
  next.say("skip");
  assert.equal(next.chat().asked, "routine");
  next.say("I train on weekdays");
  assert.equal(next.chat().asked, "preferences");
  next.say("skip");
  assert.equal(next.chat().asked, "");
  assert.equal(next.food().exampleTarget, true);
  assert.deepEqual(launch(next.save()).enter().food(), next.food());
});

test("goal confirmation is explicit, updates are private and dietary preferences guide subsequent ideas", () => {
  const ui = launch().enter();
  const baseline = ui.food().target;
  ui.say("Build muscle");
  ui.say("2050 kcal and 144 g protein");
  assert.equal(ui.food().pending.type, "target");
  assert.equal(ui.food().exampleTarget, true);
  assert.deepEqual(ui.food().target, baseline);
  ui.confirm();
  assert.equal(ui.food().exampleTarget, false);
  assert.deepEqual(ui.food().target, {kcal:2050,protein:144});
  assert.equal(ui.chat().asked, "routine");
  ui.say("I usually train at 6 pm");
  ui.say("No restrictions");
  assert.equal(ui.chat().asked, "");
  ui.say("Change my preferences");
  assert.equal(ui.chat().asked, "preferences");
  ui.say("I avoid chicken and eggs");
  assert.equal(ui.food().profile.preferences, "I avoid chicken and eggs");
  assert.doesNotMatch(ui.say("What should I eat for dinner?"), /\b(chicken|eggs?)\b/i);
  ui.say("Change my targets");
  ui.say("2130 kcal and 145 g protein");
  assert.equal(ui.food().pending.type, "target");
  assert.deepEqual(ui.food().target, {kcal:2050,protein:144});
  ui.confirm();
  const image = ui.save();
  const next = launch(image).enter();
  assert.deepEqual(next.food().target, {kcal:2130,protein:145});
  assert.equal(next.food().profile.preferences, "I avoid chicken and eggs");
  assert.equal(next.food().exampleTarget, false);
  assert.equal(next.food().pending, null);
  assert.deepEqual(next.food().meals, []);
  next.send("role", {role:"owner"});
  assert.throws(() => next.food());
  assert.doesNotMatch(JSON.stringify(next.view()), /I avoid chicken|6 pm|preferences|2130 kcal/);
  assert.doesNotMatch(JSON.stringify(JSON.parse(image).audit), /I avoid chicken|6 pm|2130 kcal/);
});

test("review, history, resume and meal-idea hints appear only in context and only once", () => {
  const ui = launch().enter();
  assert.ok(!ui.chat().reviewTip && !ui.chat().historyTip && !ui.chat().dinnerTip);
  assert.match(ui.say("2 eggs"), /correct/i);
  assert.equal(ui.chat().reviewTip, true);
  assert.ok(!ui.chat().historyTip);
  ui.confirm();
  const receipt = ui.food().messages.at(-1).text;
  assert.match(receipt, /history/i);
  assert.match(receipt, /resume/i);
  assert.ok(ui.chat().historyTip && ui.chat().resumeTip);
  ui.say("What should I eat for dinner?");
  assert.equal(ui.chat().dinnerTip, true);
  const next = launch(ui.save()).enter();
  assert.doesNotMatch(next.say("What should I eat for dinner?"), /ask.*left/i);
  assert.doesNotMatch(next.say("2 eggs"), /correct/i);
  next.confirm();
  assert.doesNotMatch(next.food().messages.at(-1).text, /history|resume/i);
  assert.equal(next.food().meals.length, 2);
});

test("pre-chat confirmations survive first open even when the saved target matches example values", () => {
  const ui = launch();
  ui.send("role", {role:"client"});
  ui.send("target", {kcal:2200,protein:135});
  ui.send("meal", {name:"Earlier meal", kcal:355,protein:24.5});
  assert.equal(ui.chat(), undefined);
  const prior = JSON.parse(ui.save());
  const next = launch(ui.save()).enter();
  assert.equal(next.food().exampleTarget, false);
  assert.equal(next.food().profile.targets, "confirmed");
  assert.deepEqual(next.food().totals, {kcal:355,protein:24.5});
  next.say("Get stronger");
  assert.equal(next.chat().asked, "routine");
  const updated = JSON.parse(next.save());
  for (const key of ["meals","target","plan","logs","payments","credits"])
    assert.deepEqual(updated.clients[0][key], prior.clients[0][key]);
  assert.deepEqual(updated.slots, prior.slots);
  assert.deepEqual(updated.clients[1], prior.clients[1]);
});

// Fictional local file references only. No file, camera or network is involved.
const MiB = 1024 * 1024;
const photo = {id:"50ad97a3-a3ee-4178-a6d4-bc688bcb9642",kind:"photo",bytes:5*MiB};
const video = {id:"fd9afbb1-9b58-4a86-8c08-cbd5be87cec7",kind:"video",bytes:15*MiB};

test("photo and video metadata survive relaunch without creating a draft, meal or shared media record", () => {
  const ui = launch().enter();
  const baseline = ui.food();
  const text = "2 eggs";
  ui.send("chatMedia", {attachment:photo, text});
  ui.send("chatMedia", {attachment:video});
  const stored = ui.save();
  const next = launch(stored);
  assert.throws(() => next.food());
  assert.deepEqual(next.view().clients, []);
  next.enter();
  const view = next.food();
  const items = view.messages.filter(m => m.attachment);
  assert.deepEqual(items.map(m => m.attachment), [photo, video]);
  assert.equal(items[0].text, text);
  for (const item of items) {
    assert.equal(item.role, "user");
    const response = view.messages[view.messages.indexOf(item)+1];
    assert.equal(response.role, "assistant");
    assert.ok(!response.attachment && response.text.trim());
  }
  for (const key of ["pending","totals","target","meals","profile"])
    assert.deepEqual(view[key], baseline[key]);
  assert.throws(() => next.send("chatMedia", {attachment:photo}));
  next.send("role", {role:"owner"});
  for (const selected of ["a","b"]) {
    next.send("select", {id:selected});
    assert.throws(() => next.food());
    const publicView = JSON.stringify(next.view());
    for (const a of [photo,video]) {
      assert.ok(!publicView.includes(a.id));
      assert.ok(!JSON.stringify(JSON.parse(stored).audit).includes(a.id));
    }
  }
  assert.deepEqual(next.enter().food(), view);
});

test("the client bridge rejects oversized, unsafe, duplicate and unauthorized attachment references", () => {
  const ui = launch();
  const action = {type:"chatMedia",attachment:photo};
  assert.throws(() => ui.send("chatMedia", {attachment:photo}));
  ui.send("role", {role:"owner"});
  assert.throws(() => ui.send("chatMedia", {attachment:photo}));
  ui.enter();
  assert.throws(() => ui.forged(action, "b"));
  const before = ui.save();
  for (const attachment of [null,{}, {...photo,bytes:0}, {...video,bytes:1.5}, {...photo,bytes:-1},
    {...photo,bytes:photo.bytes+1},{...video,bytes:video.bytes+1}, {...photo,kind:"audio"},
    {...photo,id:"../media"}, {...video,id:""}, {...photo,url:"https://example.invalid"},
    {...photo,client:"b"}, {...video,bytes:"123"}])
    assert.throws(() => ui.send("chatMedia", {attachment}));
  assert.equal(ui.save(), before);
  ui.send("chatMedia", {attachment:photo});
  const after = ui.save();
  assert.throws(() => ui.send("chatMedia", {attachment:{...video,id:photo.id}}));
  assert.equal(ui.save(), after);
});

test("corrupt, stale-owner and duplicated attachment metadata fail closed at restore", () => {
  const ui = launch().enter();
  ui.send("chatMedia", {attachment:photo});
  ui.send("chatMedia", {attachment:video});
  const stored = ui.save();
  for (const alter of [
    h => { h.client = "b"; },
    h => { h.messages.find(m => m.attachment).attachment.bytes++; },
    h => { h.messages.find(m => m.attachment).attachment.path = "../media"; },
    h => { h.messages.filter(m => m.attachment)[1].attachment.id = photo.id; },
    h => { h.messages.at(-1).attachment = {...video,id:"f4807cac-bcd9-4766-ac32-25e8fd7bce50"}; }
  ]) {
    const data = JSON.parse(stored);
    alter(data.clients[0].chat);
    assert.throws(() => launch(JSON.stringify(data)));
  }
  assert.deepEqual(launch(stored).enter().food(), ui.food());
});

// Created by the unmodified v0.6 resources and Store.swift dispatcher
// e5be1f1168c9cfedae5195abb439837086427eec at a fixed SGT leap-day instant.
test("actual v0.6 archive keeps the active split, revised template, totals and booking through chat edits", () => {
  const bytes = read("Tests/v06-archive.json").trimEnd();
  const old = JSON.parse(bytes), before = old.clients[0];
  const ui = launch(bytes);
  assert.equal(ui.save(),bytes);
  ui.enter();
  assert.equal(ui.food().exampleTarget,false);
  assert.deepEqual(ui.food().totals,{kcal:410,protein:23.5});
  assert.deepEqual(ui.food().target,{kcal:2050,protein:145});
  assert.match(ui.say("Build strength"),/usually/);
  ui.say("2 eggs");
  ui.confirm();
  assert.deepEqual(ui.food().totals,{kcal:554,protein:36.1});
  const next = launch(ui.save()).enter();
  assert.deepEqual(next.food(),ui.food());
  next.send("chatEdit",{index:1});
  const proposal = next.food().pending;
  next.send("chatConfirm",{id:proposal.id,name:"Lunch correction",kcal:460,protein:33});
  assert.deepEqual(next.food().totals,{kcal:604,protein:45.6});
  const current = JSON.parse(next.save()), c = current.clients[0];
  for (const key of ["goal","plan","logs","activeProgram","myPrograms","payments","credits","months","until","target"])
    assert.deepEqual(c[key],before[key]);
  assert.equal(c.meals[1].date,before.meals[0].date);
  assert.deepEqual(current.clients[1],old.clients[1]);
  assert.deepEqual(current.slots,old.slots);
});

test("questions about target guidance do not prescribe numbers or prevent logging during setup", () => {
  const ui = launch().enter();
  const result = ui.say("How many calories should I eat?");
  assert.doesNotMatch(result,/\d/);
  assert.equal(ui.food().pending,null);
  ui.say("Build strength");
  assert.equal(ui.chat().asked,"routine");
  ui.say("2 eggs");
  assert.equal(ui.food().pending.kcal,144);
  ui.say("I avoid nuts");
  assert.equal(ui.food().profile.preferences,"I avoid nuts");
  assert.equal(ui.food().pending.kcal,144);
  ui.confirm();
  ui.say("Change my goals");
  assert.equal(ui.chat().asked,"targets");
  ui.say("yes");
  assert.equal(ui.chat().asked,"targets");
  ui.say("2150 kcal and 130 g protein");
  assert.equal(ui.food().pending.type,"target");
  assert.equal(ui.food().exampleTarget,true);
  ui.confirm();
  assert.equal(ui.food().exampleTarget,false);
  assert.deepEqual(ui.food().target,{kcal:2150,protein:130});
});
