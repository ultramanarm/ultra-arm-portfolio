"use strict";
// Run the exact JS dispatch function embedded in the native app. Each launch
// creates a new VM, sharing only the UTF-8 bytes of a simulated local save.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const vm = require("node:vm");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");

const read = file => readFileSync(join(__dirname, "..", file), "utf8");
const swift = read("App/Store.swift");
const wrapper = /let function = js\.evaluateScript\("""([\s\S]*?)"""\)/.exec(swift)[1];

function launch(bytes) {
  const env = vm.createContext({});
  for (const name of ["core", "nutrition"]) vm.runInContext(read("Shared/" + name + ".js"), env);
  const run = vm.runInContext(wrapper, env);
  let state = bytes ? run("restore", bytes.toString("utf8"), "{}") : run("create", "{}", "{}");
  return {
    send(type, props = {}) { state = run("apply", state, JSON.stringify({ ...props, type })); },
    view() { return JSON.parse(run("project", state, "{}")); },
    review(text) { return JSON.parse(run("parse", "{}", JSON.stringify({ text }))); },
    save() { return Buffer.from(run("archive", state, "{}"), "utf8"); }
  };
}

const guest = { role:"guest", selected:"", clients:[], slots:[], audit:[] };
const client = ui => ui.send("role", {role:"client"});
const owner = ui => ui.send("role", {role:"owner"});
const transfer = {product:"join", success:true, id:"sample-activation"};
const set = {name:"Cable riser", side:"Left", kg:16.5, reps:8, rpe:8.5};

test("confirmed workout, food, edited goal, ledger and booking survive two cold starts", () => {
  const first = launch();
  assert.deepEqual(first.view(), guest);
  client(first);
  first.send("onboard", {goal:"Improve left arm strength"});
  first.send("log", {sets:[set], note:"Slow tempo · 左"});
  const meal = first.review("2 eggs");
  first.send("meal", {name:meal.name, kcal:150, protein:meal.protein});
  const target = first.review("Goal: 2200 kcal and 140 g protein");
  first.send("target", {kcal:target.kcal, protein:145});
  first.send("pay", {...transfer, success:false, id:"decline"});
  first.send("pay", transfer);
  first.send("book", {id:"s1", note:"Check grip"});
  const expected = first.view();
  const bytes = first.save();
  const restored = launch(bytes);
  assert.deepEqual(restored.view(), guest);
  assert.throws(() => restored.send("cancel", {id:"s1"}));
  client(restored);
  assert.deepEqual(restored.view(), expected);
  assert.deepEqual(restored.view().clients[0].logs[0].sets, [set]);
  assert.equal(restored.view().clients[0].meals[0].kcal, 150);
  assert.equal(restored.view().clients[0].target.protein, 145);
  restored.send("pay", transfer);
  assert.equal(restored.view().clients[0].payments.length, 2);
  assert.equal(restored.view().clients[0].credits, 0);
  restored.send("move", {id:"s1", to:"s3"});
  const next = launch(restored.save());
  client(next);
  assert.equal(next.view().slots.find(s => s.id === "s3").note, "Check grip");
  next.send("cancel", {id:"s3"});
  assert.equal(next.view().clients[0].credits, 1);
  assert.throws(() => next.send("cancel", {id:"s3"}));
});

test("owner selection never becomes a login, and private nutrition stays out of coach snapshots", () => {
  const ui = launch();
  client(ui);
  ui.send("meal", {name:"Private sample", kcal:310, protein:12});
  ui.send("target", {kcal:2101, protein:123});
  const alex = ui.view().clients[0];
  owner(ui);
  ui.send("select", {id:"b"});
  const plan = {title:"Morgan only", moves:[set]};
  ui.send("assign", {plan});
  const bytes = ui.save();
  assert.deepEqual(Object.keys(JSON.parse(bytes)).sort(), ["audit", "clients", "slots", "version"]);
  assert.equal(ui.view().selected, "b");
  assert.deepEqual(ui.view().clients[0].meals, []);
  assert.deepEqual(ui.view().clients[0].target, {kcal:0,protein:0});
  assert.deepEqual(ui.view().audit, []);
  const next = launch(bytes);
  assert.deepEqual(next.view(), guest);
  client(next);
  assert.deepEqual(next.view().clients, [alex]);
  assert.equal(next.view().slots.some(s => s.client === "b"), false);
  assert.throws(() => next.send("select", {id:"b"}));
  assert.throws(() => next.send("cancel", {id:"s2"}));
  owner(next);
  assert.deepEqual(next.view().clients.find(c => c.id === "b").plan, plan);
  assert.doesNotMatch(JSON.stringify(next.view()), /Private sample/);
  assert.deepEqual(next.save(), bytes, "sanitized views must never overwrite the full save");
});

test("draft previews and rejected changes never enter an archive", () => {
  const ui = launch();
  client(ui);
  const before = ui.save();
  assert.equal(ui.review("100 g rice").type, "meal");
  assert.equal(ui.review("Goal: 2200 kcal and 140 g protein").type, "target");
  assert.throws(() => ui.send("log", {sets:[{...set, reps:0}]}));
  assert.throws(() => ui.send("book", {id:"s1"}));
  assert.deepEqual(ui.save(), before);
  const next = launch(before);
  client(next);
  assert.deepEqual(next.view().clients[0].meals, []);
});

test("corrupt saves, unknown versions and cross-client references fail closed", () => {
  const bytes = launch().save();
  assert.throws(() => launch(bytes.subarray(0, 14)));
  for (const change of [
    x => { x.version = 2; },
    x => { x.clients[1].id = "a"; },
    x => { x.clients[0].coach = "another"; },
    x => { x.clients[0].credits = -1; },
    x => { x.slots[0].client = "stranger"; },
    x => { x.slots[0].note = "unclaimed private note"; },
    x => { x.slots[0].id = x.slots[1].id; }
  ]) {
    const archive = JSON.parse(bytes);
    change(archive);
    assert.throws(() => launch(Buffer.from(JSON.stringify(archive))));
  }
  const injected = {...JSON.parse(bytes), role:"owner", selected:"b"};
  assert.deepEqual(launch(Buffer.from(JSON.stringify(injected))).view(), guest);
});
