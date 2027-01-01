"use strict";
// Execute the dispatch function embedded in Swift with its actual JS resources.
// Freeze the reducer's clock as well as the calendar query so credit tests never
// depend on the host date, time zone, or network.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const vm = require("node:vm");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const read = file => readFileSync(join(__dirname, "..", file), "utf8");
const swift = read("App/Store.swift");
const source = /let function = js\.evaluateScript\("""([\s\S]*?)"""\)/.exec(swift)[1];
const scripts = JSON.parse(/for script in (\[.*?\]) \{/.exec(swift)[1]);
const now = Date.parse("2028-02-26T15:00:00.000Z"); // 23:00 in Singapore.

function launch(archive) {
  const context = vm.createContext({ now });
  vm.runInContext("Date.now = () => now", context);
  for (const name of scripts) vm.runInContext(read("Shared/" + name + ".js"), context);
  const invoke = vm.runInContext(source, context);
  let state = archive ? invoke("restore", archive, "{}") : invoke("create", "{}", "{}");
  return {
    send(type, fields = {}) { state = invoke("apply", state, JSON.stringify({ type, ...fields })); },
    role(role) { this.send("role", {role}); },
    calendar(args = {}) {
      return JSON.parse(invoke("calendar", state, JSON.stringify({now, ...args})));
    },
    view() { return JSON.parse(invoke("project", state, "{}")); },
    save() { return invoke("archive", state, "{}"); }
  };
}

const slot = (id, utc, client = "") => ({
  id, date: new Date(utc).toISOString(), client, note: client ? "PRIVATE " + id : ""
});
const yesterday = slot("past", "2028-02-25T05:00Z");
const started = slot("at-clock", "2028-02-26T15:00Z");
const other = slot("secret-b", "2028-02-26T16:00Z", "b");
const first = slot("first", "2028-02-27T16:00Z");
const second = slot("second", "2028-02-28T03:00Z");
const own = slot("secret-a", "2028-02-28T16:00Z", "a");
const late = slot("late", "2028-02-29T15:00Z");
const next = slot("next", "2028-02-29T16:00Z");
const sample = [yesterday, started, other, first, second, own, late, next];

// Hand-build the v0.2 container. A calendar must be derivable without any
// persisted selection, role, computed counts or month cache.
function legacy(slots) {
  const clients = JSON.parse(launch().save()).clients;
  if (slots.some(s => s.client === "a")) {
    Object.assign(clients[0], {
      credits:0, months:1, until:"2028-03-26T15:00:00.000Z",
      payments:[{date:new Date(now).toISOString(), id:"private-activation",
        product:"join", amount:101, success:true}]
    });
  }
  return JSON.stringify({version:1, clients, slots, audit:[]});
}

function session(slots = sample, role = "client") {
  const app = launch(legacy(slots));
  app.role(role);
  return app;
}

const dateRow = (app, day) => app.calendar({day}).days.find(item => item.key === day);
const counts = d => [d.open, d.total, d.mine, d.level];

test("calendar rejects guests and selects an upcoming own booking, first opening or today", () => {
  const app = launch(legacy(sample));
  assert.throws(() => app.calendar());
  app.role("client");
  assert.equal(app.calendar().selected, "2028-02-29");
  assert.equal(app.calendar({day:"2028-02-28"}).selected, "2028-02-28");
  assert.equal(session([yesterday, started, other, first]).calendar().selected, "2028-02-28");
  assert.equal(session([yesterday, started, other]).calendar().selected, "2028-02-26");
  assert.equal(session([]).calendar().selected, "2028-02-26");
  app.role("owner");
  assert.equal(app.calendar().selected, "2028-02-27");
  app.send("select", {id:"b"});
  assert.equal(app.calendar().selected, "2028-02-27");
  assert.equal(session([], "owner").calendar().selected, "2028-02-26");
});

test("Monday-first months clamp leap days, non-leap days and year boundaries in both directions", () => {
  const app = session();
  for (const [day, offset, expected, length, leading] of [
    ["2028-01-31", 1, "2028-02-29", 29, 1],
    ["2028-03-31", -1, "2028-02-29", 29, 1],
    ["2029-01-31", 1, "2029-02-28", 28, 3],
    ["2028-12-31", 1, "2029-01-31", 31, 0],
    ["2029-01-01", -1, "2028-12-01", 31, 4],
    ["2028-10-11", 0, "2028-10-11", 31, 6]
  ]) {
    const cal = app.calendar({day, offset});
    assert.equal(cal.selected, expected);
    assert.equal(cal.month, expected.slice(0,7));
    assert.equal(cal.today, "2028-02-26");
    assert.equal(cal.leading, leading);
    assert.equal(cal.days.length, length);
    cal.days.forEach((d, index) => {
      assert.equal(d.number, index + 1);
      assert.equal(d.key, cal.month + "-" + String(index+1).padStart(2, "0"));
    });
  }
});

test("Singapore midnight and leap-day month cutoff use the slot start, excluding elapsed times", () => {
  const app = session();
  const feb = app.calendar({day:"2028-02-26"});
  assert.deepEqual(counts(feb.days[24]), [0,0,0,"past"]);
  assert.deepEqual(counts(feb.days[25]), [0,0,0,"unavailable"]);
  assert.deepEqual(counts(feb.days[26]), [0,1,0,"full"]);
  assert.deepEqual(counts(feb.days[27]), [2,2,0,"plentiful"]);
  assert.deepEqual(counts(feb.days[28]), [1,2,1,"limited"]);
  assert.deepEqual(feb.days[28].times, [{date:own.date,kind:"mine"}, {date:late.date,kind:"open"}]);
  assert.deepEqual(dateRow(app, "2028-03-01").times, [{date:next.date,kind:"open"}]);
  assert.equal(feb.days.reduce((n,d) => n + d.total, 0), 5);
  const midnight = Date.parse(next.date);
  assert.equal(app.calendar({now:midnight - 1}).today, "2028-02-29");
  const march = app.calendar({now:midnight});
  assert.equal(march.today, "2028-03-01");
  assert.equal(march.selected, "2028-03-01");
  assert.deepEqual(counts(march.days[0]), [0,0,0,"unavailable"]);
});

test("busy times are anonymous and owner selections never turn a booking into mine", () => {
  const app = session();
  const saved = app.save();
  for (const role of ["client","owner"]) {
    app.role(role);
    if (role === "owner") app.send("select", {id:"b"});
    const cal = app.calendar({day:"2028-02-27"});
    assert.deepEqual(Object.keys(cal).sort(), ["days","leading","month","selected","today"]);
    assert.doesNotMatch(JSON.stringify(cal), /Taylor|Morgan|secret-|PRIVATE|private-activation/);
    for (const d of cal.days) {
      assert.deepEqual(Object.keys(d).sort(), ["key","level","mine","number","open","times","total"]);
      assert.equal(d.total, d.times.length);
      assert.equal(d.open, d.times.filter(t => t.kind === "open").length);
      assert.equal(d.mine, d.times.filter(t => t.kind === "mine").length);
      for (const time of d.times) {
        assert.deepEqual(Object.keys(time).sort(), ["date","kind"]);
        assert.ok(["open","mine","booked"].includes(time.kind));
      }
    }
    assert.deepEqual(cal.days[26].times, [{date:other.date,kind:"booked"}]);
    assert.equal(cal.days[28].times[0].kind, role === "owner" ? "booked" : "mine");
    if (role === "owner") assert.ok(cal.days.every(d => d.mine === 0));
    else assert.ok(!app.view().slots.some(slot => slot.id === other.id));
  }
  assert.deepEqual(JSON.parse(app.save()), JSON.parse(saved));
});

test("v0.2 cold restore, booking and month-crossing move preserve the credit ledger", () => {
  const app = session([other, late, next]);
  const credits = ui => ui.view().clients[0].credits;
  const feb = ui => counts(dateRow(ui, "2028-02-29"));
  const mar = ui => counts(dateRow(ui, "2028-03-01"));
  assert.deepEqual(feb(app), [1,1,0,"limited"]);
  assert.throws(() => app.send("book", {id:late.id}));
  app.send("pay", {product:"join", success:true, id:"demo-checkout"});
  assert.equal(credits(app), 1);
  app.send("book", {id:late.id, note:"Synthetic focus"});
  assert.equal(credits(app), 0);
  assert.deepEqual(feb(app), [0,1,1,"full"]);
  const restarted = launch(app.save());
  assert.throws(() => restarted.calendar());
  restarted.role("client");
  assert.deepEqual(restarted.calendar(), app.calendar());
  assert.throws(() => restarted.send("cancel", {id:other.id}));
  assert.throws(() => restarted.send("move", {id:late.id, to:other.id}));
  assert.deepEqual(feb(restarted), [0,1,1,"full"]);
  restarted.send("move", {id:late.id, to:next.id});
  assert.equal(credits(restarted), 0);
  assert.equal(restarted.calendar().selected, "2028-03-01");
  assert.deepEqual(feb(restarted), [1,1,0,"limited"]);
  assert.deepEqual(mar(restarted), [0,1,1,"full"]);
  restarted.send("cancel", {id:next.id});
  assert.deepEqual(mar(restarted), [1,1,0,"limited"]);
  assert.equal(credits(restarted), 1);
  assert.throws(() => restarted.send("cancel", {id:next.id}));
  assert.equal(credits(restarted), 1);
});

test("coach availability changes update both calendars without altering reserved slots", () => {
  const app = session([other], "owner");
  const day = () => counts(dateRow(app,"2028-02-27"));
  assert.deepEqual(day(), [0,1,0,"full"]);
  assert.throws(() => app.send("close", {id:other.id}));
  app.send("open", {date:"2028-02-27T10:00"});
  assert.deepEqual(day(), [1,2,0,"limited"]);
  app.send("open", {date:"2028-02-27T11:00"});
  assert.deepEqual(day(), [2,3,0,"plentiful"]);
  const openID = app.view().slots.find(slot => !slot.client).id;
  app.role("client");
  assert.deepEqual(day(), [2,3,0,"plentiful"]);
  assert.throws(() => app.send("close", {id:openID}));
  app.role("owner");
  app.send("close", {id:openID});
  assert.deepEqual(day(), [1,2,0,"limited"]);
});

test("invalid dates and excessive month offsets are rejected without state changes", () => {
  const app = session();
  const before = app.save();
  for (const args of [{day:"2028-02-30"}, {day:"2029-02-29"}, {day:"01/02/2028"},
                      {now:null}, {offset:2}, {offset:-2}, {offset:0.5}]) {
    assert.throws(() => app.calendar(args));
  }
  assert.equal(app.save(), before);
});
