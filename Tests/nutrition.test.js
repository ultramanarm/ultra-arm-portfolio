"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { runInNewContext } = require("node:vm");
const { parse } = require("../Shared/nutrition.js");

test("review combines rounded portions and explains assumptions", () => {
  const meal = "I had 150 g rice and 100 g chicken breast";
  const draft = parse(meal);
  assert.equal(draft.type, "meal");
  assert.equal(draft.name, meal);
  assert.equal(draft.kcal, 360);
  assert.equal(draft.protein, 35.1);
  assert.match(draft.hint, /cooked white rice.*cooked chicken breast/);
  const combo = parse("Log 150g rice, 100g chicken, and 2 eggs.");
  assert.deepEqual([combo.type, combo.kcal, combo.protein], ["meal", 504, 47.7]);
  assert.equal(parse("Two eggs + 100 g cooked white rice").kcal, 274);
  draft.kcal = 0;
  assert.equal(parse(meal).kcal, 360);
});

test("unsupported combinations never silently log the known portion", () => {
  for (const input of ["1 egg + mystery soup", "50 g dry rice", "150g raw chicken", "laksa"]) {
    const draft = parse(input);
    assert.deepEqual([draft.type, draft.kcal, draft.protein], ["manual", 0, 0]);
    assert.match(draft.hint, /manually/);
  }
});

test("ambiguous portions and malformed input are reversible questions", () => {
  for (const input of [null, {}, "", "a".repeat(241), "rice and chicken", "1.5 eggs",
                       "500 chicken", "0 eggs", "100 g rice or 2 eggs", "1 egg +"]) {
    const draft = parse(input);
    assert.deepEqual([draft.type, draft.kcal, draft.protein], ["question", 0, 0]);
    assert.ok(draft.hint);
  }
});

test("numeric targets require explicit intent and both values", () => {
  for (const input of ["I want 2200 kcals and 140g protein", "Set my goal to 2200 kcal and 140 g protein",
                       "Daily target: 2,200 calories + 140 grams of protein",
                       "I aim for 140g protein and 2200 kcal per day",
                       "Goals: protein 140g, 2200 kcal"]) {
    const draft = parse(input);
    assert.deepEqual([draft.type, draft.kcal, draft.protein], ["target", 2200, 140]);
  }
  assert.equal(parse("I had 2200 kcal and 140g protein").type, "manual");
  for (const input of ["Goal 2200 kcal and .5 grams protein", "Goal 2200 kcal", "goal -2000 kcal, 140 g protein",
                       "target 0 calories 130 g protein", "Goal: 2200.5 kcal 140 g protein",
                       "target 2000–2200 kcal and 140g protein", "target 2000 kcal and 800g protein"]) {
    assert.equal(parse(input).type, "question");
  }
});

test("browser and JavaScriptCore entry exposes a plain JSON object without Node globals", () => {
  const context = {};
  runInNewContext(readFileSync(require.resolve("../Shared/nutrition.js"), "utf8"), context);
  const result = context.Nutrition.parse("2 eggs");
  assert.deepEqual(JSON.parse(JSON.stringify(result)), parse("2 eggs"));
  assert.deepEqual(Object.keys(result).sort(), ["hint", "kcal", "name", "protein", "type"]);
});
