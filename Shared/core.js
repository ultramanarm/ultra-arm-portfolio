// Ultra Arm demo. Same in-memory model for JavaScriptCore, an offline browser and Node.
// The role switch is a test harness, never an authentication or data privacy boundary.
var UA = (function () {
  "use strict";
  const hour = 3600000;
  const day = 24 * hour;
  const coach = "demo-coach";
  const ownID = "a";
  const products = {
    join: { amount: 101, credits: 1 },
    renew: { amount: 202, credits: 2 },
    extra: { amount: 51, credits: 1 }
  };
  const clone = value => JSON.parse(JSON.stringify(value));
  const iso = ms => new Date(ms).toISOString();
  function check(ok, message) { if (!ok) throw new Error(message); }
  function str(value, label, max, optional = false) {
    if (optional && value == null) return "";
    check(typeof value === "string" && (optional || value.trim()) && value.trim().length <= max,
      "Enter " + label + " up to " + max + " characters.");
    return value.trim();
  }
  function number(n, label, min, max, integer = false) {
    check(Number.isFinite(n) && n >= min && n <= max && (!integer || Number.isInteger(n)),
      "Enter " + (integer ? "a whole number for " : "") + label + " from " + min + " to " + max + ".");
    return n;
  }
  function sets(rows) {
    check(Array.isArray(rows) && rows.length > 0 && rows.length <= 200, "Include 1 to 200 sets.");
    return rows.map(row => {
      check(row && ["Left","Right","Both"].includes(row.side), "Choose Left, Right or Both.");
      check(Number.isInteger(row.rpe * 2), "Use half or whole steps for RPE.");
      return {name: str(row.name, "an exercise", 100), side: row.side,
        kg: number(row.kg, "kg", 0, 1000), reps: number(row.reps, "reps", 1, 999, true),
        rpe: number(row.rpe, "RPE", 1, 10)};
    });
  }
  function best(logs, name, side) {
    let kg = 0;
    const key = name.trim().toLowerCase();
    for (const log of logs) for (const row of log.sets) {
      if (row.side === side && row.name.trim().toLowerCase() === key) kg = Math.max(kg, row.kg);
    }
    return kg;
  }
  // Preserve the Singapore time of day. Clamp month-end to the last valid day.
  function nextMonth(ms) {
    const d = new Date(ms + 8 * hour);
    const date = d.getUTCDate();
    d.setUTCMonth(d.getUTCMonth() + 2, 0);
    d.setUTCDate(Math.min(date, d.getUTCDate()));
    return iso(d.getTime() - 8 * hour);
  }
  function start(value) {
    check(typeof value === "string" && /^\d{4}-\d\d-\d\dT\d\d:\d\d(:\d\d(\.\d+)?)?(Z|[+-]\d\d:\d\d)?$/.test(value),
      "Choose a session date and time.");
    const date = value.slice(0, 10);
    const calendar = Date.parse(date + "T00:00:00Z");
    check(Number.isFinite(calendar) && iso(calendar).startsWith(date) && Number(value.slice(11,13)) < 24,
      "Choose a valid date and time.");
    const ms = Date.parse(/(Z|[+-]\d\d:\d\d)$/.test(value) ? value : value + "+08:00");
    check(Number.isFinite(ms), "Choose a valid date and time.");
    return ms;
  }

  function create() {
    const now = Date.now();
    const tomorrow = (Math.floor((now + 8 * hour) / day) + 1) * day - 8 * hour;
    const slots = [10, 14, 18, 34, 42, 58, 66, 106, 114].map((offset, i) => ({
      id: "s" + (i + 1), date: iso(tomorrow + offset * hour), client: "", note: ""
    }));
    function client(id, name, lift, weight) {
      const moves = ["Left","Right"].map((side,i) => ({name:lift, side, kg:weight+i, reps:8, rpe:7}));
      moves.push({name:"Cable row", side:"Both", kg:32, reps:10, rpe:8});
      return {id, name, coach, goal:"", plan:{title:"Table strength · A", moves},
        logs:[3, 8].map((days,i) => ({date:iso(now - days * day), note:"Controlled tempo",
          sets:moves.map(row => Object.assign({}, row, {kg:row.kg - 1 - i}))})),
        credits:0, months:0, until:"", payments:[], meals:[], target:{kcal:2200, protein:135}};
    }
    const a = client(ownID, "Taylor Example", "Belt pronation", 12);
    const b = client("b", "Morgan Example", "Cable cupping", 16);
    b.goal = "Build wrist control";
    b.months = 2;
    b.until = nextMonth(now - 2 * day);
    b.credits = 1;
    b.payments = [
      {date:iso(now - 2 * day), product:"renew", amount:202, success:true, id:"sample-2"},
      {date:iso(now - 33 * day), product:"join", amount:101, success:true, id:"sample-1"}
    ];
    slots[1].client = b.id;
    slots[1].note = "Review table setup";
    return {role:"guest", selected:ownID, clients:[a,b], slots, audit:[]};
  }

  // Programs use Singapore civil days. Only workout timestamps are instants.
  // Arithmetic on UTC-midnight representations keeps week boundaries independent
  // of the device's locale, first-weekday preference and daylight saving time.
  const sgtDay = ms => iso(ms + 8 * hour).slice(0, 10);
  function dayStamp(key) {
    check(typeof key === "string" && /^\d{4}-\d{2}-\d{2}$/.test(key), "Choose a valid workout date.");
    const ms = Date.parse(key + "T00:00:00Z");
    check(Number.isFinite(ms) && iso(ms).startsWith(key), "Choose a valid workout date.");
    return ms;
  }
  const weekday = key => (new Date(dayStamp(key)).getUTCDay() + 6) % 7;
  const weekdayNames = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

  function targets(p) {
    return {moves:sets(p.moves), rest:number(p.rest, "rest (seconds)", 0, 3600, true),
      note:str(p.note, "a note", 500, true)};
  }

  // v0.5 weekly routines have a single prescription shared by all their days.
  function prescription(p, key) {
    if (!p.workouts) return p;
    const n = weekday(key);
    const workout = p.workouts.find(w => w.weekday === n);
    check(workout, "Choose a scheduled workout.");
    return workout;
  }

  // Whitelist fields. Client input never chooses the owner, identity, activation
  // date, schedule text or source of a template.
  function template(p, source, id) {
    check(p && (p.kind === "weekly" || p.kind === "normal"), "Choose Normal or Weekly.");
    const weekly = p.kind === "weekly";
    const days = p.weekdays === undefined && !weekly ? [] : p.weekdays;
    check(Array.isArray(days) && (weekly ? days.length > 0 : days.length === 0) &&
      days.length <= 7 && new Set(days).size === days.length &&
      days.every(n => Number.isInteger(n) && n >= 0 && n < 7), "Check your workout weekdays.");
    const weekdays = days.slice().sort((a,b) => a-b);
    const schedule = !weekly ? "Any time" : weekdays.length === 7 ? "Daily" :
      weekdays.map(n => weekdayNames[n]).join(" · ");
    const clean = {id, source, title:str(p.title, "a program name", 100), kind:p.kind, weekdays, schedule};
    if (p.workouts === undefined) return Object.assign(clean, targets(p));
    check(weekly && Array.isArray(p.workouts) && p.workouts.length === weekdays.length,
      "Add a workout for each selected weekday.");
    // Equal length plus one match per distinct weekday excludes extra and duplicate days.
    const workouts = weekdays.map(n => {
      const w = p.workouts.find(item => item && item.weekday === n);
      check(w && typeof w.note === "string", "Check the workout for " + weekdayNames[n] + ".");
      return Object.assign({weekday:n}, targets(w));
    });
    // The top-level summary is always derived, never a second editable prescription.
    return Object.assign(clean, targets(workouts[0]), {workouts});
  }

  // A personal template keeps its original ID as the root. Editing advances
  // the revision, leaving any active run and its recorded workouts untouched.
  function lineage(id) {
    const match = typeof id === "string" && /^([a-z]+-mine-[1-9]\d*)(?:-r([1-9]\d*))?$/.exec(id);
    check(match && Number.isSafeInteger(Number(match[2] || 0)), "Invalid personal program ID.");
    return {root:match[1], revision:Number(match[2] || 0)};
  }

  function choices(c, today) {
    // The assignment starts on confirmation, with recovery days in between.
    // Freeze the weekdays and sets for the whole run, even after a coach edit.
    const anchor = weekday(today);
    const assigned = template({
      title:c.plan.title, moves:c.plan.moves, kind:"weekly", rest:90,
      note:"Keep your wrist stacked.", weekdays:[0,2,4].map(n => (anchor + n) % 7)
    }, "coach", c.id + "-coach-" + (c.programRevision || 0));
    const available = template({
      title:"Wrist control", kind:"normal", rest:60, note:"Pause at the top.",
      moves:["Left","Right"].map(side => ({name:"Cable cupping", side, kg:8, reps:10, rpe:7}))
    }, "available", c.id + "-wrist");
    const list = [assigned, available, ...(c.myPrograms || [])];
    if (c.activeProgram) {
      const index = list.findIndex(p => p.id === c.activeProgram.id);
      if (index < 0) list.unshift(c.activeProgram); // A superseded assignment or personal revision.
      else list[index] = c.activeProgram;
    }
    return list;
  }

  function trainingDay(c, key, today) {
    const p = c.activeProgram;
    if (p && p.kind === "weekly" && key >= p.start) {
      if (!p.weekdays.includes(weekday(key))) return "rest";
      if (key > today) return "upcoming";
      return c.logs.some(log => log.runID === p.runID && log.day === key) ? "completed" : "training";
    }
    // Old undated workouts used an instant only. No old entry migrates or
    // silently completes a newly activated prescription for the same date.
    return c.logs.some(log => (log.day || sgtDay(Date.parse(log.date))) === key) ? "completed" : "before";
  }

  function training(state, {now = Date.now(), day: selected, offset = 0} = {}) {
    check(state.role === "owner" || (state.role === "client" && state.selected === ownID),
      "Choose a training role.");
    const c = state.clients.find(x => x.id === state.selected && x.coach === coach);
    check(c, "Client outside your roster.");
    check(Number.isFinite(now) && [-1,0,1].includes(offset), "Invalid training query.");
    const today = sgtDay(now);
    const target = dayStamp(selected === undefined ? today : selected) + 7 * offset * day;
    const key = iso(target).slice(0, 10);
    const monday = target - weekday(key) * day;
    const days = Array.from({length:7}, (_, i) => {
      const key = iso(monday + i * day).slice(0, 10);
      return {key, number:Number(key.slice(-2)), state:trainingDay(c, key, today)};
    });
    // Coach sees the current run and assignment, never unused personal templates.
    const programs = choices(c, today).filter(p =>
      state.role === "client" || p.source !== "mine" || p.runID);
    const editableIDs = state.role === "client" ? (c.myPrograms || []).map(p => p.id) : [];
    return clone({today, selected:key, days, programs, editableIDs, active:c.activeProgram || null});
  }

  // Archives may arrive with object keys reordered. Array order is significant.
  function sameData(a,b) {
    if (a === b) return true;
    if (!a || !b || typeof a !== "object" || typeof b !== "object" ||
        Array.isArray(a) !== Array.isArray(b)) return false;
    const keys = Object.keys(a);
    return keys.length === Object.keys(b).length && keys.every(k => sameData(a[k], b[k]));
  }

  // The v1 save envelope also accepts clients without any v0.5 fields.
  function validatePrograms(c) {
    const revision = c.programRevision === undefined ? 0 : c.programRevision;
    const runs = c.programRuns === undefined ? 0 : c.programRuns;
    const mine = c.myPrograms === undefined ? [] : c.myPrograms;
    const valid = ok => check(ok, "Invalid saved training program.");
    valid(Number.isSafeInteger(revision) && revision >= 0 && Number.isSafeInteger(runs) && runs >= 0);
    valid(Array.isArray(mine) && Array.isArray(c.logs));
    const runPrefix = c.id + "-run-";
    const revisions = new Map(), titles = new Set();
    mine.forEach((p, i) => {
      valid(p && p.source === "mine" && sameData(p, template(p, "mine", p.id)));
      const {root, revision} = lineage(p.id);
      valid(root === c.id + "-mine-" + (mine.length-i) && !titles.has(p.title.toLowerCase()));
      titles.add(p.title.toLowerCase());
      revisions.set(root, {revision, program:p});
    });
    const active = c.activeProgram;
    if (runs) {
      valid(active && active.runID === runPrefix + runs);
      const name = active.source;
      const {runID, start, ...snapshot} = active;
      valid(sameData(snapshot, template(active, name, active.id)));
      if (name === "mine") {
        const {root, revision} = lineage(active.id);
        const current = revisions.get(root);
        valid(current && revision <= current.revision);
        if (revision === current.revision) valid(sameData(snapshot, current.program));
        else valid(!mine.some(p => p !== current.program && p.title.toLowerCase() === active.title.toLowerCase()));
      }
      else if (name === "available") valid(active.id === c.id + "-wrist" && active.kind === "normal");
      else {
        const n = Number(String(active.id).split("-").pop());
        valid(name === "coach" && active.kind === "weekly" && Number.isSafeInteger(n) &&
          n >= 0 && n <= revision && active.id === c.id + "-coach-" + n);
      }
      if (active.kind === "weekly") dayStamp(start);
      else valid(start === undefined);
    } else valid(active === undefined);
    const completed = new Set();
    for (const log of c.logs) {
      valid(Number.isFinite(Date.parse(log.date)));
      const hasDetails = log.prescribedRest !== undefined || log.prescribedNote !== undefined;
      if (log.runID === undefined) {
        valid(!hasDetails && log.day === undefined && log.prescribed === undefined && log.programTitle === undefined);
        continue;
      }
      const n = Number(String(log.runID).split("-").pop());
      valid(Number.isSafeInteger(n) && n > 0 && n <= runs && log.runID === runPrefix + n);
      str(log.programTitle, "a program name", 100);
      sets(log.prescribed);
      if (hasDetails) {
        number(log.prescribedRest, "rest (seconds)", 0, 3600, true);
        valid(typeof log.prescribedNote === "string" && log.prescribedNote.length <= 500);
      }
      if (log.day !== undefined) {
        dayStamp(log.day);
        const key = log.runID + "/" + log.day;
        valid(!completed.has(key) && log.day <= sgtDay(Date.parse(log.date)));
        completed.add(key);
      }
      if (n === runs) {
        valid(active.kind === "weekly" ?
          log.day >= active.start && active.weekdays.includes(weekday(log.day)) : log.day === undefined);
        const planned = prescription(active, log.day);
        valid(log.programTitle === active.title && sameData(log.prescribed, planned.moves));
        // Old logs predate rest and cue snapshots. Split workouts always include both.
        if (hasDetails || active.workouts)
          valid(log.prescribedRest === planned.rest && log.prescribedNote === planned.note);
      }
    }
    return true;
  }

  // Wonton boundary. The provider receives a short, detached request and can
  // only propose data. The client reducer owns identity, dates and all writes.
  function nutrition() {
    if (typeof Nutrition !== "undefined") return Nutrition;
    if (typeof module !== "undefined" && module.exports) return require("./nutrition.js");
    throw new Error("The offline meal estimator is unavailable.");
  }
  function nutritionValues(item, goal) {
    return {kcal:number(item.kcal, "kcal", 1, 12000, true),
      protein:number(item.protein, "protein (g)", goal ? 1 : 0, 700)};
  }
  // Never send reference IDs, corrections or captions to the text estimator.
  function mealValues({date,name,kcal,protein}) { return {date,name,kcal,protein}; }
  function privateClient(state) {
    check(state.role === "client" && state.selected === ownID, "Private client diary.");
    const c = state.clients.find(x => x.id === ownID && x.coach === coach);
    check(c && (!c.chat || c.chat.client === c.id), "Cannot open this diary.");
    return c;
  }
  function diary(c, today) {
    let kcal = 0, protein = 0, latest = null;
    for (let i=0; i<c.meals.length; i++) {
      const meal = c.meals[i];
      if (sgtDay(Date.parse(meal.date)) !== today) continue;
      if (!latest) latest = Object.assign({index:i}, mealValues(meal));
      kcal += meal.kcal;
      protein += meal.protein;
    }
    return {totals:{kcal, protein:Math.round(protein*100)/100},latest};
  }
  function food(state, {now = Date.now()} = {}) {
    const c = privateClient(state);
    check(Number.isFinite(now), "Cannot open this diary.");
    const today = sgtDay(now), chat = c.chat;
    const pending = chat && chat.day === today ? chat.pending : null;
    const ids = new Set(pending && chat.sourceIDs || []);
    const draftMedia = chat ? chat.messages.filter(m => m.attachment && ids.has(m.id)) : [];
    const canEdit = !(chat && chat.day === today && (pending || chat.context || chat.sourceIDs?.length));
    return clone({today, canEdit, totals:diary(c,today).totals, target:c.target, meals:c.meals.map(mealValues),
      messages:chat ? chat.messages : [], pending:pending || null, draftMedia, profile:chat ? chat.profile : {},
      exampleTarget:!(chat ? chat.chosen : hasGoal(state,c))});
  }

  // Format Singapore civil dates once, for both SwiftUI and the offline
  // preview. These display fields are never part of a stored meal or archive.
  const months = ["January","February","March","April","May","June","July","August",
    "September","October","November","December"];
  const longWeekdays = ["Monday","Tuesday","Wednesday","Thursday","Friday","Saturday","Sunday"];
  function historyLabels(days,today) {
    const start = days[0].day, end = days[6].day, splitYear = start.slice(0,4) !== end.slice(0,4);
    const thisMonday = dayStamp(today) - weekday(today)*day;
    const delta = (dayStamp(start)-thisMonday)/(7*day);
    const full = days.map((row,i) => {
      const key = row.day, year = key.slice(0,4), month = months[Number(key.slice(5,7))-1];
      const n = Number(key.slice(8)), count = row.meals.length;
      const date = longWeekdays[i]+", "+n+" "+month+" "+year;
      row.monthTitle = month+(splitYear || year !== today.slice(0,4) ? " "+year : "");
      row.weekday = weekdayNames[i];
      row.number = n;
      row.shortDate = n+" "+month.slice(0,3);
      row.spoken = (key === today ? "Today, " : "")+date+", "+count+(count === 1 ? " meal" : " meals")+
        ", "+row.totals.kcal+" calories, "+row.totals.protein+" grams of protein";
      return date;
    });
    const first = start.slice(0,7) === end.slice(0,7) ? days[0].number : days[0].shortDate;
    const range = first+"–"+days[6].shortDate;
    const label = delta === 0 ? "This week" : delta === -1 ? "Last week" : delta === 1 ? "Next week" : range;
    return {range,label,spoken:full[0]+" to "+full[6]+", Singapore time"};
  }

  // History is a read-only projection. A reference is resolved only by a
  // confirmed link into this client's messages, never by date or proximity.
  function foodWeek(state, {now = Date.now(), day: selected, offset = 0} = {}) {
    const c = privateClient(state);
    check(Number.isFinite(now) && [-1,0,1].includes(offset), "Invalid week.");
    const today = sgtDay(now), key = selected === undefined ? today : selected;
    const monday = dayStamp(key) + (7*offset - weekday(key))*day;
    const days = Array.from({length:7}, (_,i) => ({
      day:iso(monday + i*day).slice(0,10), totals:{kcal:0,protein:0}, meals:[]
    }));
    const start = days[0].day, end = days[6].day;
    dayStamp(start); dayStamp(end);
    const map = new Map(days.map(d => [d.day,d]));
    const messages = new Map((c.chat?.messages || []).filter(m => m.role === "user").map(m => [m.id,m]));
    const totals = {kcal:0,protein:0};
    c.meals.forEach((item,index) => {
      const slot = map.get(sgtDay(Date.parse(item.date)));
      if (!slot) return;
      const trail = item.trail;
      const references = (trail?.ids || []).map(id => messages.get(id)).filter(Boolean);
      slot.meals.push(Object.assign(mealValues(item), {index,references,
        ingredients:nutrition().portions(trail?.portions),corrections:trail?.changes || []}));
      for (const t of [slot.totals, totals]) {
        t.kcal += item.kcal;
        t.protein += item.protein;
      }
    });
    for (const d of days) {
      d.meals.sort((a,b) => Date.parse(b.date) - Date.parse(a.date) || a.index - b.index);
      d.totals.protein = Math.round(d.totals.protein*100)/100;
    }
    totals.protein = Math.round(totals.protein*100)/100;
    return clone({today,start,end,totals,days,...historyLabels(days,today)});
  }

  const topics = ["goal","targets","routine","preferences"];
  const prompts = {
    goal:"What would you like your meals to help with?",
    targets:"Do you have daily calorie and protein targets, or would you like guidance?",
    routine:"When do you usually eat or train?",
    preferences:"Any foods you prefer or avoid?"
  };
  function hasGoal(state,c) {
    return c.target.kcal !== 2200 || c.target.protein !== 135 ||
      state.audit.some(x => x.client === c.id && x.type === "target");
  }
  function nextTopic(chat) {
    return topics.find(key => chat.profile[key] === undefined) || "";
  }
  function ask(chat, prefix = "") {
    chat.asked = nextTopic(chat);
    const prompt = prompts[chat.asked] || "You’re set. Tell me what you ate or ask about today’s totals.";
    return prefix ? prefix + " " + prompt : prompt;
  }
  // Account for details offered together. A food request can interrupt setup
  // at any point, even before any profile answers have been given.
  function learn(chat, text) {
    const line = text.trim().toLowerCase().replace(/[.!?]+$/, "");
    const profile = chat.profile;
    if (/^(?:pause|later|not now|maybe later|skip (?:setup|all)|ask me later|stop setup)$/.test(line)) {
      chat.paused = true;
      chat.asked = "";
      return "Paused. Say “resume” whenever you’re ready.";
    }
    if (/^(?:resume|continue|resume setup|finish setup|continue setup)$/.test(line)) {
      chat.paused = false;
      return ask(chat);
    }
    const modify = /^(?:update|change|edit|set)(?: my)? (?:nutrition |dietary )?(goal|goals|routine|preferences|targets?)$/.exec(line);
    if (modify) {
      const key = ["target","goals"].includes(modify[1]) ? "targets" : modify[1];
      chat.asked = key;
      return prompts[key];
    }
    const key = chat.asked;
    if (key === "targets" && !/\d/.test(line) &&
        /^(?:yes|i do|i have (?:a )?target|i only know my protein target|i know my targets)$/.test(line))
      return "Send both your daily kcal and grams of protein, or say “skip” for now.";
    if (key && /^(skip|pass|prefer not to say|i don['’]?t know|not sure|unknown|unsure|idk)$/.test(line)) {
      if (profile[key] === undefined) profile[key] = "";
      return ask(chat);
    }
    const dietary = /\b(vegetarian|vegan|allergic|allergy|avoid|intolerant|halal|gluten.free|dairy.free|no dairy|no nuts|no allergies|no restrictions|i prefer|i don['’]?t eat)\b/.test(line);
    const routine = /\b(usually|typically|most days|every morning|every evening|i train|i work out|shift work|i eat (?:at|around|breakfast|lunch|dinner)|meals a day)\b/.test(line);
    const aim = /\b(lose weight|lose fat|fat loss|cutting|bulking|gain muscle|build muscle|gain weight|maintain|maintenance|more energy|recover|recovery|get stronger|strength|performance|leaner|my (?:nutrition )?goal is)\b/.test(line);
    const help = /\b(guidance|need help|no targets?|don['’]?t have (?:any |a )?(?:targets?|goals?)|help me choose)\b/.test(line);
    if (/\b(how many calories should i|how much protein should i|what should my (?:macros|targets|calories)|help me (?:set|calculate|choose) (?:my )?(?:goals|targets|macros))\b/.test(line)) {
      if (!chat.chosen) profile.targets = "guidance";
      const answer = "Personal targets depend on your needs. Track a typical day and review it with the coach or a dietitian.";
      return chat.paused || !nextTopic(chat) ? answer : ask(chat,answer);
    }
    if (dietary && !/\?/.test(text) && !/^(?:i (?:ate|had)|log|what|how|can|should)\b/.test(line) &&
        (chat.pending || chat.context)) {
      profile.preferences = text;
      return "I’ll keep that in mind for food ideas.";
    }
    if (/^(?:[0-9]+|a|an|one|two|three|four|five|six|seven|eight|nine|ten)\s+(?:boiled |large )?eggs?$/.test(line) ||
        /^(?:rice|chicken|eggs?|laksa|soup|pizza|toast|pasta|chicken rice)$/i.test(line)) return null;
    // Leave actual meal requests, numeric goals and conversational questions to the provider.
    if (/\b(kcal|kcals|calories?|cals?|protein|grams?)\b|\d\s*g\b/.test(line) ||
        /^(?:how (?:many|much)|what |can (?:i|you) |did i |should i |any ideas|actually|instead|add |remove |log |i (?:ate|had) |today|yesterday)/.test(line) ||
        /^(?:yes|confirm|save|ok|thanks|hello|hi)$/.test(line)) return null;
    if (chat.pending || chat.context) return null;
    if (!key && !dietary && !routine && !aim && !help) return null;
    if (!dietary && !routine && !aim && !help &&
        (/\b(eggs?|chicken|rice|laksa|noodles|toast|bread|soup|fish|banana|milk|pizza|yogurt|oats)\b/.test(line)
          || /\d/.test(line)) && key !== "routine" && key !== "preferences") return null;
    if (dietary) profile.preferences = text;
    if (routine) profile.routine = text;
    if (aim) profile.goal = text;
    if (help && !chat.chosen) profile.targets = "guidance";
    if (!dietary && !routine && !aim && !help) {
      if (key === "targets" && !/^(no|none|help|not yet|nothing)$/.test(line)) return null;
      profile[key] = key === "targets" ? "guidance" : text;
    }
    let prefix = "";
    if (help || (key === "targets" && profile.targets === "guidance")) {
      prefix = chat.chosen ? "I’ll keep your confirmed targets until you choose new ones." :
        "Track a typical day first. The numbers above are examples. The coach can help you choose personal targets.";
    } else if (dietary) prefix = "I’ll keep that in mind for food ideas.";
    else if (aim) prefix = "Got it.";
    if (chat.paused) { chat.asked = ""; return prefix || "Noted."; }
    return ask(chat,prefix);
  }

  function checkProposal(item, c) {
    check(item && ["meal","target","manual"].includes(item.type), "Invalid nutrition proposal.");
    const manual = item.type === "manual", goal = item.type === "target";
    const name = goal ? "Daily goal" : str(item.name, "a meal", 240, manual);
    const values = manual && item.kcal === 0 && item.protein === 0 ?
      {kcal:0,protein:0} : nutritionValues(item,goal);
    const clean = Object.assign({type:item.type,name},values);
    if (item.editIndex !== undefined) {
      check(!goal, "A meal cannot be a goal.");
      clean.editIndex = number(item.editIndex, "meal index", 0, c.meals.length-1, true);
    }
    return clean;
  }

  // A conversation holds only opaque references. Binary content stays outside
  // the archive and never enters the estimator request or the coach view.
  function mediaRef(a) {
    check(a && typeof a.id === "string" &&
      /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(a.id) &&
      ["photo","video"].includes(a.kind), "Choose a photo or video.");
    const bytes = number(a.bytes,"file size",1,(a.kind === "photo" ? 5 : 15)*1024*1024,true);
    const ref = {id:a.id,kind:a.kind,bytes};
    if (a.container !== undefined) {
      check(a.kind === "video" && ["mp4","mov","m4v"].includes(a.container), "Unsupported video format.");
      ref.container = a.container;
    }
    check(sameData(ref,a),"Unexpected media fields.");
    return ref;
  }

  function validateFood(c, mediaIDs = new Set()) {
    nutritionValues(c.target,true);
    check(Array.isArray(c.meals), "Invalid meal history.");
    for (const meal of c.meals) {
      str(meal.name,"a meal",240);
      nutritionValues(meal,false);
      check(Number.isFinite(Date.parse(meal.date)), "Invalid meal date.");
    }
    if (c.chat === undefined) {
      check(c.meals.every(m => m.trail === undefined), "Missing meal conversation.");
      return true; // Original v1 envelopes have no chat.
    }
    const h = c.chat, valid = ok => check(ok, "Invalid private conversation.");
    valid(h && h.client === c.id && Array.isArray(h.messages) && h.profile &&
      typeof h.paused === "boolean" && typeof h.chosen === "boolean" &&
      (h.asked === "" || topics.includes(h.asked)) && nutrition().validContext(h.context));
    dayStamp(h.day);
    for (const [k,v] of Object.entries(h.profile))
      valid(topics.includes(k) && typeof v === "string" && v.length <= 240);
    h.messages.forEach((m,i) => {
      if (m.attachment !== undefined) {
        const ref = mediaRef(m.attachment);
        valid(m.role === "user" && !mediaIDs.has(ref.id.toLowerCase()));
        mediaIDs.add(ref.id.toLowerCase());
      }
      valid(m.id === c.id+"-m"+(i+1) && ["user","assistant"].includes(m.role) &&
        Number.isFinite(Date.parse(m.date)) && typeof m.text === "string" && m.text.trim() &&
        m.text.length <= (m.role === "user" ? 240 : 1000));
    });
    // Require a single owner and one destination for every linked message.
    // Old conversations have no links. Do not infer links when restoring them.
    const used = new Set(), lookup = new Map(h.messages.map((m,i) => [m.id,{m,i}]));
    function links(ids,draft) {
      valid(Array.isArray(ids));
      let prior = -1;
      for (const id of ids) {
        const found = lookup.get(id);
        valid(found && found.m.role === "user" && !used.has(id) && found.i > prior);
        if (draft) valid(sgtDay(Date.parse(found.m.date)) === h.day &&
          h.pending?.type !== "target" && (found.m.attachment || h.pending || h.context));
        prior = found.i;
        used.add(id);
      }
    }
    for (const m of c.meals) if (m.trail !== undefined) {
      const tr = m.trail;
      valid(tr && Object.keys(tr).length === 3 && Array.isArray(tr.changes) &&
        (tr.portions === null || nutrition().portions(tr.portions).length > 0));
      links(tr.ids,false);
      for (const old of tr.changes) {
        valid(old && sameData(old,mealValues(old)) && Number.isFinite(Date.parse(old.date)));
        str(old.name,"a meal",240);
        nutritionValues(old,false);
      }
    }
    if (h.sourceIDs !== undefined) links(h.sourceIDs,true);
    if (h.draftPortions !== undefined) valid(h.pending && h.pending.type === "meal" &&
      nutrition().portions(h.draftPortions).length > 0);
    if (h.pending) {
      const p = h.pending;
      const proposal = checkProposal(p,c);
      const m = h.messages.find(x => x.id === p.id);
      valid(m && m.role === "assistant" && sgtDay(Date.parse(m.date)) === h.day && p.day === h.day &&
        sameData(p,Object.assign(proposal,{id:p.id,day:h.day})));
      if (p.editIndex !== undefined) valid(sameData(h.original,c.meals[p.editIndex]));
      else valid(!h.original);
    } else valid(!h.original);
    return true;
  }

  function converse(s,c,a,now,date) {
    const dayKey = sgtDay(now);
    const first = !c.chat;
    if (first) {
      const chosen = hasGoal(s,c);
      c.chat = {client:c.id,day:dayKey,messages:[],profile:chosen ? {targets:"confirmed"} : {},
        paused:false,chosen,asked:"",context:null,pending:null};
    }
    const h = c.chat;
    function say(text,role="assistant") {
      const id = c.id+"-m"+(h.messages.length+1);
      const clean = str(text,"a message",role==="user"?240:1000);
      h.messages.push({id,date,role,text:role==="user" ? text : clean});
      return id;
    }
    function clearLinks() { delete h.sourceIDs; delete h.draftPortions; }
    function clear() { h.pending = null; h.context = null; delete h.original; clearLinks(); }
    function include(id) { (h.sourceIDs || (h.sourceIDs = [])).push(id); }
    function propose(item,id) {
      const proposal = checkProposal(item,c);
      h.pending = Object.assign(proposal,{id,day:dayKey});
      if (proposal.editIndex !== undefined) h.original = clone(c.meals[proposal.editIndex]);
      else delete h.original;
    }
    if (first) {
      const intro = h.chosen ? "I’ve kept your daily targets." : "Hi, I’m Wonton.";
      say(ask(h,intro)+" You can also log a meal, skip or say “later”.");
    }
    if (a.type === "chatOpen") return;
    if (h.day !== dayKey) {
      clear();
      h.day = dayKey;
    }
    if (a.type === "chatUnlink") {
      const m = h.messages.find(m => m.id === a.id);
      check(h.pending && m?.attachment && h.sourceIDs?.includes(a.id), "Reference unavailable.");
      h.sourceIDs = h.sourceIDs.filter(id => id !== a.id);
      return;
    }
    if (a.type === "chatMedia") {
      const ref = mediaRef(a.attachment);
      check(!s.clients.some(x => x.chat?.messages.some(m =>
        m.attachment?.id.toLowerCase() === ref.id.toLowerCase())), "Duplicate private attachment.");
      const caption = str(a.text,"a caption",240,true) ? a.text : "";
      const id = say(caption || (ref.kind === "photo" ? "Photo" : "Video"),"user");
      if (h.pending?.type !== "target") include(id);
      h.messages[h.messages.length-1].attachment = ref;
      h.asked = "";
      say("I can’t analyze photos or videos offline. What did you eat, and how much?");
      return;
    }
    if (a.type === "chatDiscard" || a.type === "chatConfirm") {
      const p = h.pending;
      check(p && a.id === p.id, "That draft has changed or expired. Check the latest message.");
      if (a.type === "chatDiscard") { clear(); say("Discarded."); return; }
      const goal = p.type === "target";
      const values = nutritionValues(a,goal);
      if (goal) {
        c.target = values;
        h.chosen = true;
        h.profile.targets = "confirmed";
      } else {
        const entry = Object.assign({date,name:str(a.name,"a meal",240)},values);
        const previous = h.original;
        const trail = previous?.trail ? clone(previous.trail) : {ids:[],portions:null,changes:[]};
        if (h.sourceIDs) trail.ids = trail.ids.concat(h.sourceIDs);
        const portions = h.draftPortions || h.context;
        if (nutrition().portions(portions).length) trail.portions = clone(portions);
        if (previous && (previous.name !== entry.name || previous.kcal !== entry.kcal ||
            previous.protein !== entry.protein)) {
          trail.changes.unshift(Object.assign(mealValues(previous),{date}));
        }
        if (trail.ids.length || trail.changes.length || trail.portions) entry.trail = trail;
        if (p.editIndex !== undefined) {
          check(sameData(h.original,c.meals[p.editIndex]), "That meal has changed. Reopen History.");
          entry.date = h.original.date;
          c.meals[p.editIndex] = entry;
        } else c.meals.unshift(entry);
      }
      clear();
      const details = values.kcal+" kcal · "+values.protein+" g protein";
      if (goal) say(!h.paused && nextTopic(h) ? ask(h,"Targets saved.") : "Daily targets saved. "+details+".");
      else {
        let text = (p.editIndex !== undefined ? "Updated " : "Logged ") + str(a.name,"a meal",240)+" · "+details+".";
        if (!h.historyTip) { text += " You can edit saved meals in History."; h.historyTip = true; }
        if (!h.paused && nextTopic(h) && !h.resumeTip) { text += " Say “resume” to finish setup."; h.resumeTip = true; }
        say(text);
      }
      return;
    }
    if (a.type === "chatManual" || a.type === "chatEdit") {
      check(!h.pending, "Confirm or discard the open draft first.");
      if (a.type === "chatEdit") check(!h.context && !h.sourceIDs?.length, "Finish the current meal first.");
      const sources = h.sourceIDs;
      clear();
      if (a.type === "chatManual" && sources) h.sourceIDs = sources;
      h.asked = "";
      if (a.type === "chatManual") {
        propose({type:"manual",name:"",kcal:0,protein:0},say("Enter the meal and label values."));
      } else {
        const index = number(a.index,"meal index",0,c.meals.length-1,true);
        const item = c.meals[index];
        propose(Object.assign({},item,{type:"meal",editIndex:index}),say("Review the changes to this meal."));
      }
      return;
    }

    const text = str(a.text,"a message",240);
    const inputID = say(a.text,"user");
    const learning = learn(h,text);
    if (learning) {
      if (!h.pending && !h.context) clearLinks();
      say(learning);
      return;
    }
    const view = diary(c,dayKey);
    const goalReply = h.asked === "targets" && !h.pending && /\d/.test(text) &&
      /\b(kcals?|calories?)\b/i.test(text) && /protein/i.test(text) &&
      !/\b(ate|had|log|meal|left|remaining)\b/i.test(text);
    h.asked = "";
    const request = {text:goalReply ? "Goal: "+text : text, context:h.context,pending:h.pending,
      latest:view.latest, totals:view.totals, target:c.target, profile:h.profile};
    const reply = nutrition().respond(clone(request));
    check(reply && typeof reply.text === "string", "Please try that message again.");
    let answer = reply.text;
    if (!h.chosen && answer.startsWith("Your daily goal is ")) answer = answer.replace("Your daily goal is ", "The example targets are ");
    if (!h.chosen && /\b(left|remaining|one option is)\b/i.test(answer)) answer += " Based on example targets.";
    if (reply.proposal && reply.proposal.type === "meal" && !h.reviewTip) {
      answer += " You can correct a portion here before confirming.";
      h.reviewTip = true;
    }
    if (/\b(dinner|lunch|what (?:can|should) i eat|meal ideas?)\b/i.test(text) &&
        !reply.proposal && !h.dinnerTip) {
      answer += " Ask what’s left today to check your totals.";
      h.dinnerTip = true;
    }
    const id = say(answer);
    const mealTurn = reply.proposal ? reply.proposal.type !== "target" : !!reply.context;
    if (mealTurn) {
      const continuing = nutrition().continuesMeal(text,h.context,h.pending);
      if ((h.context || h.pending) && !continuing) clearLinks();
      include(inputID);
      if (nutrition().portions(reply.context).length) h.draftPortions = clone(reply.context);
      else if (!reply.proposal || !continuing) delete h.draftPortions;
    } else if (reply.proposal || (!h.pending && !h.context)) clearLinks();
    if (reply.proposal === null) {
      h.pending = null;
      delete h.original;
    } else if (reply.proposal !== undefined) {
      const edit = reply.proposal.editIndex;
      if (edit !== undefined)
        check(edit === (h.pending && h.pending.editIndex !== undefined ? h.pending.editIndex :
          view.latest ? view.latest.index : -1), "Review this meal in History.");
      propose(reply.proposal,id);
      h.context = null;
    }
    if (reply.context !== undefined) {
      check(nutrition().validContext(reply.context), "Please restate that portion.");
      h.context = clone(reply.context);
    }
  }

  function apply(state, action) {
    check(action && typeof action.type === "string", "Unknown action.");
    const s = clone(state), a = action, now = Date.now(), date = iso(now);
    const owner = s.role === "owner", client = s.role === "client";
    const authorized = id => s.clients.find(c => c.id === id && c.coach === coach);
    const c = authorized(s.selected);
    if (a.type === "role") {
      check(["guest","client","owner"].includes(a.role), "Unknown demo role.");
      s.role = a.role;
      s.selected = ownID;
      return s;
    }
    check(owner || (client && s.selected === ownID), "Select an authorized demo role.");
    check(c, "Client outside your roster.");
    if (["select", "assign", "open", "close"].includes(a.type)) check(owner, "Coach only.");
    else check(client, "Client only.");
    const active = Date.parse(c.until) > now;
    function slot(id) {
      const row = s.slots.find(x => x.id === id);
      check(row && Date.parse(row.date) > now, "Choose an upcoming session.");
      return row;
    }
    function available(id) {
      const row = slot(id);
      check(row.client === "", "That time is already booked.");
      check(active && Date.parse(row.date) + hour <= Date.parse(c.until),
        "Your membership must cover the full session.");
      return row;
    }
    function ownBooking(id) {
      const row = slot(id);
      check(row.client === c.id, "Choose one of your bookings.");
      return row;
    }
    function clear(row) { row.client = ""; row.note = ""; }

    switch (a.type) {
      case "select":
        check(authorized(a.id), "Client outside your roster.");
        s.selected = a.id;
        return s;
      case "onboard":
        c.goal = str(a.goal, "a training goal", 250);
        break;
      case "assign":
        check(a.plan, "Choose a program.");
        c.plan = {title:str(a.plan.title, "a program name", 100), moves:sets(a.plan.moves)};
        c.programRevision = (c.programRevision || 0) + 1;
        break;
      case "createProgram":
      case "editProgram": {
        if (!c.myPrograms) c.myPrograms = [];
        const mine = c.myPrograms, editing = a.type === "editProgram";
        const index = editing ? mine.findIndex(p => p.id === a.id) : -1;
        let id = c.id + "-mine-" + (mine.length + 1);
        if (editing) {
          check(index !== -1 && a.program && (a.program.id === undefined || a.program.id === a.id) &&
            (a.program.source === undefined || a.program.source === "mine"), "Choose a current personal program.");
          const {root, revision} = lineage(a.id);
          check(Number.isSafeInteger(revision + 1), "Program revision limit reached.");
          id = root + "-r" + (revision + 1);
        }
        const p = template(a.program, "mine", id);
        const unique = choices(c, sgtDay(now)).every(other =>
          other.title.toLowerCase() !== p.title.toLowerCase() ||
          (editing && other.source === "mine" && lineage(other.id).root === lineage(id).root));
        check(unique, "Choose a different program name.");
        if (editing) mine[index] = p;
        else mine.unshift(p);
        break;
      }
      case "startProgram": {
        const today = sgtDay(now);
        const selected = choices(c, today).find(p => p.id === a.id);
        check(selected, "Choose an available program.");
        check(!selected.runID, "That program is already active.");
        c.programRuns = (c.programRuns || 0) + 1;
        c.activeProgram = clone(selected);
        c.activeProgram.runID = c.id + "-run-" + c.programRuns;
        if (selected.kind === "weekly") c.activeProgram.start = today;
        break;
      }
      case "log": {
        const log = {date, sets:sets(a.sets), note:str(a.note, "a note", 500, true)};
        const p = c.activeProgram;
        if (p || a.runID !== undefined || a.day !== undefined) {
          check(p && a.runID === p.runID, "The active program changed. Check your workout.");
          if (p.kind === "weekly") {
            dayStamp(a.day);
            check(trainingDay(c, a.day, sgtDay(now)) === "training", "Choose an unfinished training day.");
            log.day = a.day;
          } else check(a.day === undefined, "Normal workouts have no scheduled date.");
          const planned = prescription(p, log.day);
          Object.assign(log, {runID:p.runID, programTitle:p.title, prescribed:clone(planned.moves),
            prescribedRest:planned.rest, prescribedNote:planned.note});
        }
        c.logs.unshift(log);
        break;
      }
      case "pay": {
        const id = str(a.id, "a simulation ID", 160);
        check(["join","renew","extra"].includes(a.product) && typeof a.success === "boolean",
          "Choose a valid simulated payment and result.");
        for (const user of s.clients) {
          const old = user.payments.find(p => p.id === id);
          if (old) {
            check(user === c && old.product === a.product && old.success === a.success,
              "That payment ID was already used.");
            return s; // A duplicate event never grants additional credit.
          }
        }
        if (a.product === "join") check(!c.months, "The first month is available once.");
        if (a.product === "renew") check(c.months > 0, "Join before renewing.");
        if (a.product === "extra") check(active, "Activate a membership first.");
        const product = products[a.product];
        c.payments.unshift({date, product:a.product, amount:product.amount, success:a.success, id});
        if (a.success) {
          if (a.product !== "extra") {
            if (!active) c.credits = 0;
            c.until = nextMonth(active ? Date.parse(c.until) : now);
            c.months++;
          }
          c.credits += product.credits;
        }
        break;
      }
      case "open": {
        const when = start(a.date);
        check(when > now, "Choose a future date and time.");
        check(!s.slots.some(x => Math.abs(Date.parse(x.date) - when) < hour), "Sessions cannot overlap.");
        s.slots.push({id:"slot-" + when, date:iso(when), client:"", note:""});
        s.slots.sort((a,b) => Date.parse(a.date) - Date.parse(b.date));
        break;
      }
      case "close":
        check(!slot(a.id).client, "A booked session cannot be closed.");
        s.slots = s.slots.filter(x => x.id !== a.id);
        break;
      case "book": {
        const row = available(a.id);
        check(c.credits >= 1, "You need one session credit.");
        row.note = str(a.note, "a session note", 500, true);
        row.client = c.id;
        c.credits--;
        break;
      }
      case "move": {
        const from = ownBooking(a.id), to = available(a.to);
        to.client = c.id;
        to.note = from.note;
        clear(from);
        break;
      }
      case "cancel":
        clear(ownBooking(a.id));
        c.credits++;
        break;
      case "chatUnlink":
      case "chatMedia":
      case "chatOpen":
      case "chat":
      case "chatManual":
      case "chatEdit":
      case "chatDiscard":
      case "chatConfirm":
        if (a.type === "chatOpen" && c.chat) return s;
        converse(s,c,a,now,date);
        validateFood(c);
        break;
      case "target":
      case "meal": {
        const goal = a.type === "target";
        check(!c.chat, "Use the current Wonton confirmation.");
        const values = nutritionValues(a,goal);
        if (goal) c.target = values;
        else c.meals.unshift(Object.assign({date,name:str(a.name, "a meal", 240)}, values));
        break;
      }
      default: throw new Error("Unknown action.");
    }
    s.audit.unshift({date, role:s.role, type:a.type, client:["open","close"].includes(a.type) ? "" : c.id});
    return s;
  }
  // Read-only Singapore calendar. The capacity count is the coach's supply,
  // independent of credit balance. A booking still goes through apply().
  function calendar(state, {now = Date.now(), day: selected, offset = 0} = {}) {
    const owner = state.role === "owner";
    check(owner || (state.role === "client" && state.selected === ownID), "Choose a calendar role.");
    check(state.clients.some(c => c.id === state.selected && c.coach === coach), "Client outside your roster.");
    check(Number.isFinite(now) && [-1, 0, 1].includes(offset), "Invalid calendar query.");
    const key = ms => iso(ms + 8 * hour).slice(0, 10);
    const today = key(now);
    const upcoming = state.slots.filter(s => Date.parse(s.date) > now)
      .sort((a,b) => Date.parse(a.date) - Date.parse(b.date));
    if (selected === undefined) {
      const first = owner ? upcoming[0] : (upcoming.find(s => s.client === ownID) ||
        upcoming.find(s => !s.client));
      selected = first ? key(Date.parse(first.date)) : today;
    }
    const anchor = new Date(selected + "T00:00:00Z");
    check(typeof selected === "string" && /^\d{4}-\d{2}-\d{2}$/.test(selected) &&
      Number.isFinite(anchor.getTime()) && iso(anchor.getTime()).startsWith(selected), "Invalid calendar day.");
    const number = anchor.getUTCDate();
    anchor.setUTCMonth(anchor.getUTCMonth() + offset, 1);
    const month = iso(anchor.getTime()).slice(0,7);
    const leading = (anchor.getUTCDay() + 6) % 7;
    const last = new Date(anchor.getTime());
    last.setUTCMonth(last.getUTCMonth() + 1, 0);
    const length = last.getUTCDate();
    const days = Array.from({length}, (_, i) => ({
      key:month + "-" + String(i+1).padStart(2,"0"), number:i+1, open:0, total:0, mine:0, times:[]
    }));
    // Do not return slot IDs, notes, client identifiers or the unfiltered roster.
    for (const slot of upcoming) {
      const stamp = key(Date.parse(slot.date));
      if (stamp.slice(0,7) !== month) continue;
      const d = days[Number(stamp.slice(8))-1];
      const kind = !slot.client ? "open" : !owner && slot.client === ownID ? "mine" : "booked";
      d.times.push({date:slot.date, kind});
      d.total++;
      if (kind === "open") d.open++;
      if (kind === "mine") d.mine++;
    }
    for (const d of days) {
      d.level = d.key < today ? "past" : !d.total ? "unavailable" :
        !d.open ? "full" : d.open === 1 ? "limited" : "plentiful";
    }
    return {month, today, selected:days[Math.min(number,length)-1].key, leading, days};
  }

  return {create, apply, best, calendar, training, validatePrograms, food, foodWeek, validateFood};
})();
if (typeof module !== "undefined" && module.exports) module.exports = UA;
