"use strict";
const {test} = require("node:test");
const assert = require("node:assert/strict");
const vm = require("node:vm");
const fs = require("node:fs");
const UA = require("../Shared/core.js");
const role = role => ({type:"role", role});
const client = () => UA.apply(UA.create(),role("client"));
const owner = () => UA.apply(UA.create(),role("owner"));
const user = state => state.clients.find(c => c.id === state.selected);
const pay = (product = "join", success = true, id = "demo-1") => ({type:"pay", product, success, id});
const joined = () => UA.apply(client(),pay());
const book = {type:"book",id:"s1",note:"Grip setup"};
const set = {name:"Belt pronation",side:"Left",kg:13.5,reps:8,rpe:7.5};
const log = {type:"log",sets:[set],note:"Pause at the top"};
const food = {type:"meal",name:"Rice bowl",kcal:430,protein:23.5};
const target = {type:"target",kcal:2100,protein:120};

test("standalone script mode exposes a global and accepts a JSON round trip", () => {
  const context = {};
  vm.runInNewContext(fs.readFileSync(require.resolve("../Shared/core.js"),"utf8"),context);
  const state = JSON.parse(JSON.stringify(context.UA.create()));
  assert.equal(state.role,"guest");
  assert.equal(context.UA.apply(state,role("client")).selected,"a");
  assert.equal(context.UA.best([],set.name,set.side),0);
});

test("guest, owner and client transitions remain within their demo roles", () => {
  const admin = [{type:"select",id:"b"},{type:"assign",plan:user(client()).plan},
    {type:"open",date:"2040-01-02T12:00"},{type:"close",id:"s1"}];
  const actions = [pay(),book,log,food,target,{type:"onboard",goal:"Grip strength"},
    {type:"cancel",id:"s2"},{type:"move",id:"s2",to:"s1"}];
  for (const action of admin.concat(actions)) assert.throws(() => UA.apply(UA.create(),action));
  for (const action of admin) assert.throws(() => UA.apply(client(),action), /Coach/);
  for (const action of actions) assert.throws(() => UA.apply(owner(),action), /Client/);
  assert.throws(() => UA.apply(client(),role("operator")));
  assert.throws(() => UA.apply({...client(),selected:"b"},log));
  const other = owner();
  other.clients[1].coach = "another";
  assert.throws(() => UA.apply(other,{type:"select",id:"b"}));
  assert.throws(() => UA.apply({...other,selected:"b"},{type:"assign",plan:user(client()).plan}));
});

test("coach edits only the selected athlete and returning as client resets selection", () => {
  const state = UA.apply(owner(),{type:"select",id:"b"});
  const plan = {title:"Wrist day",moves:[set]};
  const updated = UA.apply(state,{type:"assign",plan});
  assert.deepEqual(user(updated).plan,plan);
  assert.notDeepEqual(user(state).plan,plan);
  assert.equal(updated.audit[0].client,"b");
  assert.equal(UA.apply(updated,role("client")).selected,"a");
  assert.throws(() => UA.apply(state,{type:"assign",plan:{...plan,moves:[]}}));
});

test("new program becomes reusable client routine, history and PR split by side", () => {
  const plan = {title:"Table control",moves:[{...set,name:"Cable riser"}]};
  const assigned = UA.apply(owner(),{type:"assign",plan});
  const onboarded = UA.apply(UA.apply(assigned,role("client")),{type:"onboard",goal:"Control the riser"});
  const before = JSON.stringify(onboarded);
  const saved = UA.apply(onboarded,{...log,sets:user(onboarded).plan.moves});
  assert.equal(JSON.stringify(onboarded),before);
  assert.deepEqual(user(saved).plan,plan);
  assert.equal(user(saved).logs[0].note,log.note);
  assert.equal(user(saved).goal,"Control the riser");
  assert.equal(UA.best(user(saved).logs,"cable RISER ","Left"),13.5);
  assert.equal(UA.best(user(saved).logs,"Cable riser","Right"),0);
  assert.equal(UA.best(user(saved).logs,"Cable riser","Both"),0);
  assert.deepEqual(saved.clients[1],assigned.clients[1]);
});

test("invalid workout sets reject the whole workout", () => {
  const state = client();
  const before = JSON.stringify(state);
  for (const bad of [{name:" "},{side:"L"},{reps:1.5},{reps:0},{kg:-1},{kg:NaN},
    {kg:Infinity},{reps:"10"},{rpe:0},{rpe:8.2},{rpe:11}]) {
    assert.throws(() => UA.apply(state,{...log,sets:[set,{...set,...bad}]}));
  }
  assert.throws(() => UA.apply(state,{type:"log",sets:[]}));
  assert.equal(JSON.stringify(state),before);
});

test("failed payments are visible, never alter entitlement, replay has no effect", () => {
  const state = client();
  const failed = UA.apply(state,pay("join",false));
  assert.equal(user(failed).payments[0].success,false);
  assert.equal(user(failed).credits,0);
  assert.equal(user(failed).until,"");
  assert.equal(user(failed).months,0);
  assert.deepEqual(UA.apply(failed,pay("join",false)),failed);
  assert.throws(() => UA.apply(failed,pay()));
  assert.throws(() => UA.apply(failed,book));
  const active = UA.apply(failed,pay("join",true,"next"));
  assert.equal(user(active).payments.length,2);
  assert.equal(user(active).credits,1);
  const declined = UA.apply(active,pay("renew",false,"retry"));
  assert.equal(user(active).until,user(declined).until);
  assert.equal(user(active).credits,user(declined).credits);
});

test("join, renew and top-up issue draft simulated receipts once", () => {
  const state = client();
  assert.throws(() => UA.apply(state,pay("renew")));
  assert.throws(() => UA.apply(state,pay("extra")));
  assert.throws(() => UA.apply(state,pay("join",true,"sample-2")));
  assert.throws(() => UA.apply(state,pay("join","yes")));
  const first = UA.apply(state,pay());
  assert.deepEqual(UA.apply(first,pay()),first);
  assert.throws(() => UA.apply(first,pay("join",true,"2")));
  const second = UA.apply(first,pay("renew",true,"2"));
  assert.ok(user(second).until > user(first).until);
  assert.equal(user(second).months,2);
  assert.equal(user(second).credits,3);
  const extra = UA.apply(second,pay("extra",true,"3"));
  assert.equal(user(extra).until,user(second).until);
  assert.equal(user(extra).credits,4);
  assert.deepEqual(user(extra).payments.map(p => p.amount),[51,202,101]);
  assert.deepEqual(UA.apply(extra,pay("extra",true,"3")),extra);
});

test("expired credit cannot be used, renewal starts fresh and clamps Singapore month-end", () => {
  const expired = joined();
  user(expired).until = "2020-01-01T00:00:00.000Z";
  assert.throws(() => UA.apply(expired,book));
  assert.throws(() => UA.apply(expired,pay("extra",true,"2")));
  const fresh = UA.apply(expired,pay("renew",true,"2"));
  assert.equal(user(fresh).credits,2);
  user(fresh).until = "2096-01-30T17:30:00.000Z"; // 31 January at 01:30 SGT.
  const leap = UA.apply(fresh,pay("renew",true,"3"));
  assert.equal(user(leap).until,"2096-02-28T17:30:00.000Z");
});

test("booking, atomic rescheduling and cancellation conserve credits", () => {
  const state = joined();
  const booked = UA.apply(state,book);
  assert.equal(user(booked).credits,0);
  assert.equal(booked.slots[0].client,"a");
  assert.throws(() => UA.apply(booked,book));
  assert.throws(() => UA.apply(booked,{...book,id:"s3"}));
  assert.throws(() => UA.apply(booked,{type:"move",id:"s1",to:"s2"}));
  assert.equal(booked.slots[0].note,book.note);
  const moved = UA.apply(booked,{type:"move",id:"s1",to:"s3"});
  assert.equal(moved.slots[0].client,"");
  assert.equal(moved.slots[0].note,"");
  assert.equal(moved.slots[2].client,"a");
  assert.equal(moved.slots[2].note,book.note);
  assert.equal(user(moved).credits,0);
  const cancel = {type:"cancel",id:"s3"};
  const free = UA.apply(moved,cancel);
  assert.equal(user(free).credits,1);
  assert.throws(() => UA.apply(free,cancel));
  assert.equal(free.slots[2].client,"");
  assert.equal(free.slots[2].note,"");
});

test("a client cannot take, cancel or move another athlete's session, or book past expiry", () => {
  const state = joined();
  assert.throws(() => UA.apply(state,{...book,id:"s2"}));
  assert.throws(() => UA.apply(state,{type:"cancel",id:"s2"}));
  assert.throws(() => UA.apply(state,{type:"move",id:"s2",to:"s1"}));
  user(state).until = new Date(Date.parse(state.slots[0].date)+59*60000).toISOString();
  assert.throws(() => UA.apply(state,book));
  state.slots[0].date = "2020-01-01T00:00:00.000Z";
  assert.throws(() => UA.apply(state,book));
});

test("coach availability uses SGT, rejects overlaps, preserves reservations", () => {
  const state = owner();
  const open = date => ({type:"open",date});
  for (const date of ["","2020-01-01T00:00","2099-02-29T14:00","2099-01-01T24:00",state.slots[0].date])
    assert.throws(() => UA.apply(state,open(date)));
  const more = UA.apply(state,open("2099-01-05T12:30"));
  const added = more.slots[more.slots.length-1];
  assert.equal(added.date,"2099-01-05T04:30:00.000Z");
  assert.throws(() => UA.apply(more,open("2099-01-05T05:29:00Z")));
  assert.doesNotThrow(() => UA.apply(more,open("2099-01-05T05:30:00Z")));
  assert.throws(() => UA.apply(more,{type:"close",id:"s2"}));
  assert.deepEqual(UA.apply(more,{type:"close",id:added.id}).slots,state.slots);
});

test("meal and goal confirmation are separate, validated and omitted from audit detail", () => {
  const state = client();
  const saved = UA.apply(state,food);
  assert.equal(user(saved).meals[0].name,food.name);
  assert.deepEqual(user(saved).target,user(state).target);
  const edited = UA.apply(saved,target);
  assert.equal(user(edited).target.protein,target.protein);
  assert.deepEqual(user(edited).meals,user(saved).meals);
  assert.equal(JSON.stringify(edited.audit).includes(food.name),false);
  for (const bad of [{...food,name:""},{...target,kcal:0},{...target,protein:-1},{...target,protein:0},{...target,kcal:1.3},{...food,protein:701},{...food,kcal:NaN}])
    assert.throws(() => UA.apply(state,bad));
});
