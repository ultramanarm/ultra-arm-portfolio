// Pure offline demo. No account, network, persistence, or permission to confirm a draft.
var Nutrition = (function () {
  "use strict";

  function reply(type, name, hint, kcal = 0, protein = 0) {
    return { type, name, kcal, protein, hint };
  }

  function target(line) {
    const ask = () => reply("question", "Daily goal",
      "Which daily numbers did you choose? Try “Goal: 2200 kcal and 140 g protein”.");
    // Require two explicit units and reject ranges, alternatives and other quantities.
    const numerals = line.replace(/(\d),(?=\d{3}\b)/g, "$1");
    const energy = /\b(\d+)\s*(?:kcals?|cals?|calories?)\b/.exec(numerals);
    const grams = /\b(\d+(?:\.\d+)?)\s*(?:g|grams?)\s*(?:of\s+)?protein\b/.exec(numerals)
      || /\bprotein\s*(?:of|to|:|=)?\s*(\d+(?:\.\d+)?)\s*(?:g|grams?)\b/.exec(numerals);
    if (!energy || !grams || /(^|[^0-9])\.\d/.test(numerals)
        || /[-−–—<>]|\b(or|between|under|over|less|more|not|avoid|weekly)\b/.test(line)
        || (numerals.match(/\d+(?:\.\d+)?/g) || []).length !== 2
        || /[.\d]\./.test(numerals.replace(grams[0], ""))) return ask();
    const kcal = Number(energy[1]), protein = Number(grams[1]);
    if (!(kcal > 0 && kcal <= 12000 && protein > 0 && protein <= 700)) return ask();
    return reply("target", "Daily goal", "Review your chosen daily values before saving.", kcal, protein);
  }

  function parse(text) {
    const note = typeof text === "string" ? text.trim() : "";
    if (!note || note.length > 240) {
      return reply("question", "", "Enter a fictional meal or goal in 1–240 characters.");
    }
    const line = note.toLowerCase().replace(/[.!]$/, "").trim();
    const request = /^(?:i want|i would like|i[’']d like)\b/.test(line) && /\bprotein\b/.test(line);
    if (request || /\b(goals?|targets?|aim(?:ing)?|daily|per day|a day|set my)\b/.test(line)) {
      return target(line);
    }
    const pieces = line.replace(/^(?:(?:i )?(?:ate|had|logged)|log|breakfast|lunch|dinner|snack)\b[:\s]*/, "")
      .split(/\s*(?:\+|,\s*(?:and\b)?|\band\b|\n)\s*/);
    const manual = () => reply("manual", note, "Enter the full meal’s kcal and protein manually. No partial estimate was used.");
    const clarify = () => reply("question", note, "How much did you have? Use cooked grams for rice or chicken and a count for eggs.");
    if (pieces.length > 20 || pieces.some(part => !part)) return clarify();
    // Synthetic serving examples. Round individual portions before adding them.
    let energy = 0, tenths = 0;
    const basis = new Set();
    for (const part of pieces) {
      const egg = /^(\d+|one|two|three|an?)\s*(?:x\s*)?(?:large |boiled )?eggs?$/.exec(part);
      const food = /^(\d+(?:\.\d+)?)\s*(?:g|grams?)\s*(?:of )?(?:cooked )?((?:white )?rice|chicken(?: breast)?)$/.exec(part);
      if (egg) {
        const count = Number(egg[1]) || ({ one: 1, two: 2, three: 3, a: 1, an: 1 })[egg[1]];
        if (!count || count > 20) return clarify();
        energy += 72 * count;
        tenths += 63 * count;
        basis.add("large eggs");
      } else if (food) {
        const grams = Number(food[1]);
        if (!grams || grams > 5000) return clarify();
        const rice = food[2].endsWith("rice");
        energy += Math.round(grams * (rice ? 130 : 165) / 100);
        tenths += Math.round(grams * (rice ? 27 : 310) / 100);
        basis.add(rice ? "cooked white rice" : "cooked chicken breast");
      } else if (/\b(rice|chicken|eggs?)\b/.test(part) && !/\b(fried|raw|dry|uncooked)\b/.test(part)) {
        return clarify();
      } else {
        return manual();
      }
    }
    if (!energy || energy > 12000 || tenths > 7000) return manual();
    return reply("meal", note, "Demo estimate assuming " + Array.from(basis).join(", ") +
      ". Edit the combined total before confirming.", energy, tenths / 10);
  }

  // Offline conversation provider. It can ask, answer or propose. It cannot
  // mutate a diary. Omitted fields leave the current draft / context in place.
  const names = {rice:"cooked white rice", chicken:"cooked chicken breast", egg:"eggs"};
  const counts = ["", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"];
  const validQuantity = (key,n) => Number.isFinite(n) && n > 0 &&
    (key === "egg" ? Number.isInteger(n) && n <= 20 : n <= 5000);
  function validContext(context) {
    if (context == null) return true;
    const foods = context.foods;
    return !Array.isArray(context) && Object.keys(context).length === 1 &&
      Array.isArray(foods) && foods.length >= 1 && foods.length <= 3 &&
      foods.every(f => f && Object.keys(f).length === 2 && ["egg","rice","chicken"].includes(f.key) &&
        (f.qty === null || validQuantity(f.key,f.qty))) &&
      new Set(foods.map(f => f.key)).size === foods.length;
  }

  // Strict recognition prevents an unknown ingredient from silently vanishing.
  function ingredient(piece) {
    const egg = /^(?:(\d+|[a-z]+)\s*(?:x\s*)?)?(?:large |boiled )?eggs?$/.exec(piece);
    if (egg) {
      const qty = !egg[1] ? null : /^(an?)$/.test(egg[1]) ? 1 : Number(egg[1]) || counts.indexOf(egg[1]);
      if (qty == null || validQuantity("egg",qty)) return {key:"egg",qty};
    }
    const forward = /^(?:(\d+(?:\.\d+)?)\s*(?:g|grams?)\s*(?:of )?)?(?:cooked )?((?:white )?rice|chicken(?: breast)?)$/.exec(piece);
    const reverse = /^(?:cooked )?((?:white )?rice|chicken(?: breast)?)\s+(\d+(?:\.\d+)?)\s*(?:g|grams?)$/.exec(piece);
    if (!forward && !reverse) return null;
    const key = (forward ? forward[2] : reverse[1]).endsWith("rice") ? "rice" : "chicken";
    const qty = forward && !forward[1] ? null : Number(forward ? forward[1] : reverse[2]);
    return qty == null || validQuantity(key,qty) ? {key,qty} : null;
  }

  function readFoods(line) {
    const parts = line.replace(/^(?:for (?:breakfast|lunch|dinner|a snack)[, ]+)?(?:(?:i |i've )?(?:just )?(?:ate|had|eaten|logged)|log|breakfast|lunch|dinner|snack)\b[:\s]*/, "")
      .replace(/\s+today$/,"")
      .replace(/\s+for (breakfast|lunch|dinner|a snack)$/,"")
      .split(/\s*(?:\+|,\s*(?:and\b)?|\band\b|\bwith\b|\n)\s*/);
    if (parts.length > 3) return null;
    const foods = parts.map(ingredient);
    if (!foods.every(Boolean) || !validContext({foods})) return null;
    return foods;
  }

  function portion(f) {
    if (f.key === "egg") return f.qty === 1 ? "1 egg" : f.qty + " eggs";
    return f.qty + " g " + names[f.key];
  }
  const quantityQuestion = key => key === "egg" ? "How many eggs did you have?" :
    "How many grams of " + (key === "rice" ? "cooked rice" : "cooked chicken breast") + " did you have?";
  const rounded = n => Math.round(n * 10) / 10;
  const macros = x => rounded(x.kcal) + " kcal and " + rounded(x.protein) + " g protein";
  function remaining(totals, goal) {
    return {kcal:Math.max(0,goal.kcal - totals.kcal), protein:Math.max(0, rounded(goal.protein - totals.protein))};
  }
  function suggestion(left, preferences, line) {
    // Free-text constraints cannot be checked safely by a three-food lookup.
    const prefs = String(preferences || "").trim().toLowerCase().replace(/[.!]+$/,"");
    const unrestricted = !prefs || /^(none|no (?:dietary )?(?:restrictions|allergies|preferences?)|anything)$/.test(prefs);
    const plainRequest = /^(?:please )?(?:what (?:to|can i|should i|could i) (?:have|eat|cook)|(?:can you )?(?:suggest|recommend)(?: me)?(?: an?)?(?: meal| snack)?|(?:any )?(?:meal|snack|dinner|lunch|breakfast) ideas?|what (?:fits|would fit)|what about (?:lunch|dinner|breakfast))(?: (?:for )?(?:lunch|dinner|breakfast|a snack|today|tonight|now|next|please|my remaining (?:calories|macros|targets)))?$/.test(line);
    if (!unrestricted || !plainRequest) {
      return "Choose a portion of a food you know fits your needs. " + macros(left) + " left today.";
    }
    // Re-use the same portion table as meal estimates. Never propose a log here.
    const ideas = ["150 g cooked rice and 100 g cooked chicken breast", "100 g cooked chicken breast",
      "2 eggs", "1 egg", "100 g cooked rice", "50 g cooked rice"];
    for (const idea of ideas) {
      const info = parse(idea);
      if (info.type === "meal" && info.kcal <= left.kcal && info.protein <= left.protein)
        return "One option is " + idea + " (about " + macros(info) + ").";
    }
    return macros(left) + " left today. I don’t have an example that fits both amounts.";
  }

  function answer(line, totals, goal, preferences) {
    const left = remaining(totals, goal);
    if (/\b(?:yesterday|tomorrow|last (?:week|month)|this week)\b/.test(line))
      return "I can check today’s totals. Open History for earlier entries.";
    if (/\b(?:suggest|recommend|(?:meal|snack|lunch|dinner|breakfast) ideas?|what (?:to|can i|should i|could i) (?:have|eat|cook)|what (?:fits|would fit)|what about (?:lunch|dinner|breakfast))\b/.test(line))
      return suggestion(left,preferences,line);
    if (/\b(?:left|remaining|how much (?:more|do i need)|how (?:am i|close)|still need|to go|room for)\b/.test(line))
      return macros(left) + " left today.";
    if (/\b(?:goal|goals|target|targets)\b/.test(line) && !/\d/.test(line))
      return "Your daily goal is " + macros(goal) + ".";
    const info = /^(?:how (?:many calories|much protein|many kcal) (?:are |is )?(?:there )?(?:in|for)|what(?:'s| is) in)\s+(.+)$/.exec(line);
    if (info) {
      const food = parse(info[1]);
      return food.type === "meal" ? "About " + macros(food) + " for " + food.name + "." :
        "I can estimate counted eggs or cooked rice and chicken breast in grams.";
    }
    if (/\b(?:so far|totals?|how much have i|how (?:many calories|much protein) (?:have i|did i)|how much did i|what (?:have i|did i) (?:eat|log)|today's (?:calories|protein)|my progress)\b/.test(line))
      return "You’ve logged " + macros(totals) + " today. " + macros(left) + " left.";
    return "";
  }

  // A macro correction must be fully consumed. The missing value can come
  // only from an existing estimate or an already confirmed entry.
  function macroEdit(line, base) {
    if (!base) return null;
    let energy, protein;
    for (const part of line.split(/\s*(?:,\s*(?:and\b)?|\band\b|\+)\s*/)) {
      const e = /^(\d+)\s*(?:kcals?|cals?|calories?)$/.exec(part);
      const g = /^(\d+(?:\.\d+)?)\s*(?:g|grams?)\s*(?:of\s+)?protein$/.exec(part) ||
        /^protein\s*(?:is|to|:|=)?\s*(\d+(?:\.\d+)?)\s*(?:g|grams?)$/.exec(part);
      if (e && energy === undefined) energy = Number(e[1]);
      else if (g && protein === undefined) protein = Number(g[1]);
      else return null;
    }
    if (base.type === "manual" && (energy === undefined || protein === undefined)) return null;
    const kcal = energy === undefined ? base.kcal : energy;
    const grams = protein === undefined ? base.protein : protein;
    if (!(kcal >= 1 && kcal <= 12000 && grams >= (base.type === "target" ? 1 : 0) && grams <= 700)) return null;
    return {type:base.type === "target" ? "target" : "meal", name:base.name, kcal, protein:grams};
  }

  function changeWords(line) {
    const correction = /^(?:actually|sorry|i meant|make (?:it|that)|change (?:it|that|my last meal) to|correction|it was|that was|instead)\b[,: ]*/.exec(line);
    const add = /^(?:also add|add|plus|i also had)\s+/.exec(line);
    const rest = line.slice((correction || add || [""])[0].length).replace(/^(?:it was|i meant)\s+/,"").replace(/ instead$/,"");
    return {correction,add,rest};
  }

  // A replacement meal gets a fresh reference list. A quantity answer, an
  // explicit correction or a change within an edit stays with the same meal.
  function continuesMeal(text, context, pending) {
    const line = text.trim().toLowerCase().replace(/’/g,"'").replace(/[.?!]+$/, "").trim();
    const {correction,add,rest} = changeWords(line);
    return !!(correction || add || context?.foods.some(f => f.qty === null) ||
      pending?.editIndex !== undefined || macroEdit(rest,pending) ||
      /^(\d+(?:\.\d+)?)\s*(g|grams?)?$/.test(rest));
  }
  function portions(context) {
    return context && validContext(context) && context.foods.every(f => f.qty !== null) ?
      context.foods.map(portion) : [];
  }

  function respond({text, pending, context, latest, totals, target:goal, profile} = {}) {
    const note = typeof text === "string" ? text.trim() : "";
    if (!note || note.length > 240) return {text:"Tell me about a meal in 1–240 characters."};
    const line = note.toLowerCase().replace(/’/g,"'").replace(/[.?!]+$/, "").trim();
    const question = /\?/.test(note) || /^(?:how|what|why|can|do|is|are|will|which|should|could|would|when)\b/.test(line);
    if (/^(?:yes|yeah|ok(?:ay)?|confirm|save|log (?:it|that)|looks good|thanks?|no|cancel|discard|never mind|nevermind)\b/.test(line))
      return {text:pending ? "Use the card to confirm or discard this draft." : "There’s no draft to confirm."};
    if (/^(?:hi|hello|hey|help|what can you do)\b/.test(line))
      return {text:"Tell me what you ate or ask what’s left today."};
    if (totals && goal) {
      const reply = answer(line,totals,goal,profile?.preferences);
      if (reply) return {text:reply};
    }
    if (question) return {text:"I can check today’s totals, estimate a meal or suggest an option."};
    const {correction,add,rest} = changeWords(line);
    const previous = correction && !pending && !context ? latest : null;
    const base = pending || previous || null;
    const index = pending ? pending.editIndex : previous?.index;
    const withIndex = proposal => Number.isSafeInteger(index) && index >= 0 && proposal.type !== "target" ?
      Object.assign({},proposal,{editIndex:index}) : proposal;
    const changed = !add && macroEdit(rest, base);
    if (changed && !changed.name) return {text:"Add a meal name and both numbers on the card."};
    if (changed) return {text:"Check the revised numbers below.",proposal:withIndex(changed),context:null};
    if (/\b(?:goals?|targets?|aim(?:ing)?|daily|per day|a day)\b/.test(line) ||
        (/^(?:i want|i would like|i'd like)\b/.test(line) && /\bprotein\b/.test(line))) {
      const result = target(line);
      if (result.type !== "target") return {text:"What daily calories and grams of protein did you choose?"};
      const {type,name,kcal,protein} = result;
      return {text:"Check your daily goal below.",proposal:{type,name,kcal,protein},context:null};
    }
    if (correction && !base && !context) return {text:"Which meal did you mean? Open History to edit a saved meal."};
    if (base?.type === "target" && correction) return {text:"What daily calories and grams of protein did you choose?"};
    const saved = validContext(context) && context ? context.foods :
      base?.name && base.type !== "target" ? readFoods(base.name.toLowerCase()) : null;
    const waiting = saved?.find(f => f.qty === null);
    const bare = /^(\d+(?:\.\d+)?)\s*(g|grams?)?$/.exec(rest);
    let incoming = readFoods(rest);
    if (!incoming && waiting && !bare) {
      const unanswered = saved.filter(f => f.qty == null);
      const answers = rest.split(/\s*(?:,|\band\b|\+)\s*/);
      if (answers.length === unanswered.length && answers.length > 1 &&
          answers.every(x => /^\d+(?:\.\d+)?\s*(g|grams?)?$/.test(x))) {
        incoming = answers.map((value,i) => ingredient(value + " " + names[unanswered[i].key]));
        if (!incoming.every(Boolean)) return {text:quantityQuestion(waiting.key)};
      }
    }
    if (bare && saved) {
      const key = waiting ? waiting.key : saved.length === 1 ? saved[0].key : null;
      if (!key) return {text:"Which food does that amount refer to?"};
      if (!validQuantity(key, Number(bare[1])) || (key === "egg") === !!bare[2]) return {text:quantityQuestion(key)};
      incoming = [{key,qty:Number(bare[1])}];
    }
    if (/\b(?:kcal|kcals|calories|protein)\b/.test(rest) && base)
      return {text:"Give both calories and grams of protein, or edit the numbers on the card."};
    if (!incoming) {
      if (correction || add || index !== undefined || waiting)
        return {text:"I can’t estimate that change. Enter the whole meal manually or give all its portions."};
      return {text:"I can’t estimate that whole meal offline. Enter its calories and protein below.",
        proposal:{type:"manual",name:note,kcal:0,protein:0},context:null};
    }
    if (correction && saved && !waiting && !incoming.some(item => saved.some(f => f.key === item.key)))
      return {text:"Did you want to add that food? Give the full meal to replace the estimate."};
    if ((add || correction) && base && !saved)
      return {text:"Edit the full meal in History or enter its complete calories and protein."};
    const merging = saved && (waiting || correction || add || index !== undefined);
    const foods = merging ? saved.map(f => ({...f})) : [];
    for (const item of incoming) {
      const prior = foods.find(f => f.key === item.key);
      if (prior) {
        if (add && prior.qty != null && item.qty != null) prior.qty += item.qty;
        else prior.qty = item.qty;
      } else foods.push({...item});
    }
    if (!validContext({foods})) return {text:"Please check the portion sizes or enter the meal manually."};
    const missing = foods.find(f => f.qty === null);
    if (missing) {
      if (index !== undefined) return {text:quantityQuestion(missing.key)};
      return {text:quantityQuestion(missing.key),context:{foods},proposal:null};
    }
    const meal = parse(foods.map(portion).join(" and "));
    if (meal.type !== "meal") return {text:"I can’t estimate those portions together. Enter the meal manually."};
    const {type,name,kcal,protein} = meal;
    return {text:"Estimate for " + name + ". Check the amounts below.",
      proposal:withIndex({type,name,kcal,protein}),context:{foods}};
  }

  return { parse, respond, validContext, continuesMeal, portions };
}());
if (typeof module !== "undefined" && module.exports) module.exports = Nutrition;
