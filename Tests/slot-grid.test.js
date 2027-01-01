"use strict";
// Domain checks only. A time visible in the query is not a guaranteed booking.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const vm = require("node:vm");
const { readFileSync } = require("node:fs");
const context = vm.createContext({});
vm.runInContext('Date.now = () => Date.parse("2029-05-31T14:00:00Z")', context);
vm.runInContext(readFileSync(require.resolve("../Shared/core.js"), "utf8"), context);
const { create, apply, calendar } = context.UA;

function fixture() {
  let state = apply(create(), {type:"role", role:"client"});
  state = apply(state, {type:"pay", product:"join", id:"sample", success:true});
  state.slots = [
    {id:"early", date:"2029-05-31T15:30:00.000Z", client:"", note:""},
    {id:"late", date:"2029-05-31T16:30:00.000Z", client:"", note:""}
  ];
  return state;
}

test("a stale open time cannot replace a reservation after the coach closes the time", () => {
  const booked = apply(fixture(), {type:"book", id:"early", note:"Sample left grip"});
  const viewed = calendar(booked, {day:"2029-06-01"}).days[0].times[0];
  assert.equal(viewed.kind, "open");
  const chosen = booked.slots.find(s => s.date === viewed.date);
  const coach = apply(booked, {type:"role", role:"owner"});
  const closed = apply(coach, {type:"close", id:chosen.id});
  const current = apply(closed, {type:"role", role:"client"});
  const before = JSON.stringify(current);
  assert.throws(() => apply(current, {type:"move", id:"early", to:chosen.id}), /upcoming/);
  assert.equal(JSON.stringify(current), before);
  assert.equal(current.clients[0].credits, 0);
  assert.equal(current.slots[0].note, "Sample left grip");
  assert.equal(calendar(current, {day:"2029-06-01"}).days[0].times.length, 0);
});

test("a 23:30 Singapore start needs coverage through 00:30 exactly, including on a move", () => {
  const state = fixture();
  state.clients[0].until = "2029-05-31T16:29:59.999Z";
  assert.equal(calendar(state).days[30].times[0].kind, "open");
  assert.throws(() => apply(state, {type:"book", id:"early"}), /full session/);
  assert.equal(state.clients[0].credits, 1);
  state.clients[0].until = "2029-05-31T16:30:00.000Z";
  const booked = apply(state, {type:"book", id:"early"});
  assert.equal(booked.clients[0].credits, 0);
  assert.throws(() => apply(booked, {type:"move", id:"early", to:"late"}), /full session/);
  assert.equal(calendar(booked).days[30].times[0].kind, "mine");
  const renewed = apply(booked, {type:"pay", product:"renew", id:"renewal", success:true});
  const moved = apply(renewed, {type:"move", id:"early", to:"late"});
  assert.equal(calendar(moved).selected, "2029-06-01");
  assert.equal(moved.clients[0].credits, renewed.clients[0].credits);
});
