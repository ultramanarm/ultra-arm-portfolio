"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const {respond, validContext} = require("../Shared/nutrition.js");
const baseline = {totals:{kcal:360,protein:35.1},target:{kcal:2200,protein:135}};
function chat(initial = {}) {
  const state = {...baseline, ...initial};
  return text => {
    const request = {...state, text}, before = JSON.stringify(request);
    const result = respond(request);
    assert.equal(JSON.stringify(request), before, "A provider cannot change the diary or input");
    assert.ok(result.text && result.text.length <= 1000);
    assert.ok(validContext(result.context));
    assert.ok(Object.keys(result).every(k => ["text","context","proposal"].includes(k)));
    if ("proposal" in result) state.pending = result.proposal;
    if ("context" in result) state.context = result.context;
    return result;
  };
}
function amount(reply,type,kcal,protein) {
  const p = reply.proposal;
  assert.deepEqual([p.type,p.kcal,p.protein],[type,kcal,protein]);
  return p;
}

test("Wonton retains unresolved portions through questions and corrections, with no speculative totals", () => {
  const send = chat();
  assert.match(send("I had rice and chicken").text, /grams of cooked rice/i);
  const partial = send("150 g");
  assert.match(partial.text, /grams of cooked chicken breast/i);
  assert.equal(partial.proposal,null);
  assert.equal(send("What's left today?").text,"1840 kcal and 99.9 g protein left today.");
  const first = amount(send("100 g"),"meal",360,35.1);
  assert.match(first.name,/150 g cooked white rice and 100 g cooked chicken breast/);
  const revised = amount(send("actually 200 g rice"),"meal",425,36.4);
  assert.match(revised.name,/200 g cooked white rice and 100 g cooked chicken breast/);
  const answer = send("How much protein do I have left?");
  assert.deepEqual(answer,{text:"1840 kcal and 99.9 g protein left today."});
  amount(send("add 1 egg"),"meal",497,42.7);
  assert.deepEqual(send("yes"),{text:"Use the card to confirm or discard this draft."});
  amount(send("make that 500 calories and 44 g protein"),"meal",500,44);
});

test("Wonton resolves multiple follow-ups in order and avoids silently accepting unsupported ingredients", () => {
  const send = chat();
  send("I had rice with chicken");
  amount(send("150g and 100g"),"meal",360,35.1);
  assert.match(send("actually 200 g").text,/Which food/);
  for (const line of ["laksa","100 g rice and laksa","fried chicken","2 eggs and mystery soup","1.5 eggs","0 eggs"]) {
    const p = amount(chat()(line),"manual",0,0);
    assert.equal(p.name,line);
  }
  const unknown = chat();
  unknown("laksa");
  assert.equal(unknown("300 kcal").proposal,undefined);
  amount(unknown("300 kcal and 18 g protein"),"meal",300,18);
  assert.equal(unknown("actually -250 kcal").proposal,undefined);
  assert.equal(unknown("actually 12001 kcal").proposal,undefined);
  assert.equal(unknown("actually 1.5 kcal").proposal,undefined);
});

test("Wonton corrects egg counts, preserves explicit edit destinations and never confirms through text", () => {
  const send = chat();
  amount(send("2 eggs"),"meal",144,12.6);
  amount(send("Actually, it was three eggs."),"meal",216,18.9);
  amount(send("add one egg"),"meal",288,25.2);
  amount(send("make it 275 kcal"),"meal",275,25.2);
  for (const line of ["confirm", "yes", "save", "what if I ate pizza?", "thanks"]) {
    assert.deepEqual(Object.keys(send(line)),["text"]);
  }
  const latest = {index:0,name:"2 eggs",kcal:144,protein:12.6};
  const correct = chat({latest});
  const draft = amount(correct("Actually 3 eggs"),"meal",216,18.9);
  assert.equal(draft.editIndex,0);
  assert.equal(correct("make it 225 kcal").proposal.editIndex,0);
  const historical = chat({latest,pending:{type:"meal",name:"1 egg",kcal:72,protein:6.3,editIndex:4}});
  assert.equal(historical("actually 2 eggs").proposal.editIndex,4);
  const fresh = chat({latest});
  fresh("I ate rice");
  assert.equal(fresh("actually 150 g rice").proposal.editIndex,undefined);
  assert.equal(chat({latest})("3 eggs").proposal.editIndex,undefined);
});

test("Wonton keeps numeric daily targets distinct from confirmed goals and limits meal ideas to reported constraints", () => {
  const send = chat();
  amount(send("Set my goal to 2200 kcal and 140 g protein"),"target",2200,140);
  amount(send("Actually 145 g protein"),"target",2200,145);
  assert.equal(send("What's my goal?").text,"Your daily goal is 2200 kcal and 135 g protein.");
  assert.equal(send("Set a goal of 2000 to 2100 kcal and 140 g protein").proposal,undefined);
  assert.equal(send("What should I eat?").proposal,undefined);
  assert.match(send("What should I eat?").text,/360 kcal and 35.1 g protein/);
  assert.match(send("How many calories are in 2 eggs?").text,/144 kcal and 12.6 g/);
  for (const preferences of ["None","No allergies","no restrictions",""]) {
    assert.match(chat({profile:{preferences}})("Any dinner ideas?").text,/One option/);
  }
  for (const preferences of ["avoid eggs", "vegan", "I have food intolerances", "no chicken"]) {
    const advice = chat({profile:{preferences}})("What can I have for dinner?");
    assert.doesNotMatch(advice.text, /rice|egg|chicken/);
    assert.match(advice.text,/fits your needs/);
  }
  assert.doesNotMatch(send("What should I eat with an egg allergy?").text,/rice|egg|chicken/);
  const small = chat({totals:{kcal:2110,protein:125}});
  assert.match(small("What should I eat?").text,/1 egg/);
  const full = chat({totals:{kcal:2450,protein:141.5}});
  assert.equal(full("What's left?").text,"0 kcal and 0 g protein left today.");
  assert.doesNotMatch(full("What should I eat?").text,/rice|egg|chicken/);
});

test("Wonton context accepts only bounded, unique portions with no free text or account identifiers", () => {
  const egg = {key:"egg",qty:2};
  assert.ok(validContext(null));
  assert.ok(validContext({foods:[egg,{key:"rice",qty:null}]}));
  for (const value of [false,1,"egg",{},[],{foods:[]},{foods:[null]},{foods:[egg,egg]},
    {foods:[{...egg,qty:0}]},{foods:[{...egg,qty:1.5}]},{foods:[{...egg,qty:21}]},
    {foods:[{key:"rice",qty:5001}]},{foods:[{key:"pasta",qty:120}]},
    {foods:[{...egg,secret:"x"}]},{foods:[egg],client:"b"}]) assert.equal(validContext(value),false);
});
