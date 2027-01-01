"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const vm = require("node:vm");

const read = path => readFileSync(join(__dirname, "..", path), "utf8");
const decode = s => s.replace(/&(amp|lt|gt|quot|#39|nbsp);/g, (_, key) =>
  ({ amp: "&", lt: "<", gt: ">", quot: '"', "#39": "'", nbsp: " " })[key]);
const text = html => decode(html.replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();
const attr = (tag, key) => decode((new RegExp('\\b' + key + '="([^"]*)"').exec(tag) || [])[1] || "");

// Load the delivered file in script order. Only emulate the controls it uses.
// Every click comes from current markup and calls the actual delegated listener.
// No browser layout, accessibility tree, native form validation or iOS runtime.
function openDemo(confirm = () => true, start = "2030-01-15T09:00:00Z") {
  const html = read("Demo.html");
  assert.match(html, /<main id="app"/);
  assert.match(html, /id="toast" role="status"/);
  const toast = { hidden: true };
  const fields = new Map(), buttons = [];
  let markup, listener, interval, keyboard, chooseFile, loadError, pickerClicks = 0, sequence = 0;
  const revoked = [];
  let now = Date.parse(start);
  class Clock extends Date {
    constructor(...args) { super(...(args.length ? args : [now])); }
    static now() { return now; }
  }
  const app = {
    addEventListener(name, handler) {
      if (name === "click") listener = handler;
      if (name === "keydown") keyboard = handler;
      if (name === "change") chooseFile = handler;
      if (name === "error") loadError = handler;
    },
    set innerHTML(next) {
      markup = next;
      fields.clear();
      buttons.length = 0;
      if (next.includes('id="thread"')) fields.set("thread", {scrollTop:0, scrollHeight:1400});
      for (const [tag] of next.matchAll(/<input\b[^>]*>/g)) {
        fields.set(attr(tag, "id"), { value: attr(tag, "value"), focus() {}, click() { pickerClicks++; } });
      }
      for (const [, kind, attrs, body] of next.matchAll(/<(textarea|select|span)\b([^>]*)>([\s\S]*?)<\/\1>/g)) {
        const id = attr(attrs, "id");
        if (!id) continue;
        const options = [...body.matchAll(/<option\b([^>]*)>(.*?)<\/option>/g)];
        const selected = options.find(m => m[1].includes("selected")) || options[0];
        const value = kind === "select" ? text(selected[2]) : decode(body);
        fields.set(id, { value, options: options.map(m => text(m[2])), textContent: text(body), scrollIntoView() {} });
      }
      for (const [, attrs, label] of next.matchAll(/<button\b([^>]*)>([\s\S]*?)<\/button>/g)) {
        if (/\bdisabled\b/.test(attrs)) continue;
        const dataset = { act: attr(attrs, "data-act"), param: attr(attrs, "data-param") };
        if (dataset.act) buttons.push({ label: text(label), dataset, pressed: attr(attrs, "aria-pressed"), labelA11y: attr(attrs, "aria-label"), current: attr(attrs, "aria-current") });
      }
    }
  };
  const context = vm.createContext({
    document: {
      getElementById(id) { return id === "app" ? app : id === "toast" ? toast : fields.get(id) || null; },
      querySelector(selector) {
        if (selector !== 'button[data-act="chat"]') return null;
        const send = buttons.find(b => b.dataset.act === "chat");
        return send && { click() { listener({ target: { closest: () => send } }); } };
      }
    },
    crypto: { randomUUID() { return "00000000-0000-4000-8000-" + String(++sequence).padStart(12, "0"); } },
    URL: {
      createObjectURL() { return "blob:local-sample-" + sequence; },
      revokeObjectURL(url) { revoked.push(url); }
    },
    Date: Clock, window: { scrollTo() {}, confirm }, confirm,
    setInterval(fn) { interval = fn; }, setTimeout() {}, clearTimeout() {}
  });
  const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)];
  assert.equal(scripts.length, 3);
  for (const [, script] of scripts) vm.runInContext(script, context, { filename: "Demo.html" });
  assert.equal(typeof listener, "function");
  function field(id) {
    assert.ok(fields.has(id), "Missing rendered field " + id);
    return fields.get(id);
  }
  return {
    field,
    fill(id, value) {
      const el = field(id);
      if (el.options?.length) assert.ok(el.options.includes(value), "Unknown select option " + value);
      el.value = String(value);
    },
    rawAbsent: regex => assert.doesNotMatch(markup, regex),
    rawSeen: regex => assert.match(markup, regex),
    attach(type, size) {
      const clicks = pickerClicks;
      this.click("+");
      assert.equal(pickerClicks,clicks + 1);
      const selected = {id:"media-picker", value:"name", files:[{type,size,name:"hidden-sample.dat"}]};
      chooseFile({target:selected});
      assert.equal(selected.value,"");
    },
    rejectPreview() {
      const preview = /data-preview="([^"]+)"/.exec(markup)[1];
      loadError({target:{dataset:{preview}}});
    },
    rejectSaved() {
      const tag = markup.match(/<img [^>]*data-local-id[^>]*>|<video [^>]*data-local-id[^>]*><\/video>/)?.[0];
      assert.ok(tag, "No saved media to reject");
      assert.doesNotMatch(tag,/data-preview/);
      loadError({target:{
        dataset:{localId:attr(tag,"data-local-id")}, src:attr(tag,"src"),
        classList:{contains:name=>name==="local-media"},
        replaceWith:replacement=>{markup=markup.replace(tag,replacement);}
      }});
    },
    revoked,
    week(key) {
      const dates = buttons.filter(b => b.dataset.act === "trainDay" && b.pressed);
      assert.equal(dates.length, 7);
      assert.deepEqual(dates.map(d => d.labelA11y.split(" ")[0].replace(",", "")),
        ["Monday","Tuesday","Wednesday","Thursday","Friday","Saturday","Sunday"]);
      assert.deepEqual(dates.filter(d => d.pressed === "true").map(d => d.dataset.param), [key]);
      const today = new Clock(now + 8 * 3600000).toISOString().slice(0,10);
      assert.deepEqual(dates.filter(d => d.current === "date").map(d => d.dataset.param),
        dates.some(d => d.dataset.param === today) ? [today] : []);
    },
    pressed(label) {
      const selected = buttons.filter(b => b.dataset.act === "time" && b.pressed === "true");
      assert.deepEqual(selected.map(b => b.label), [label]);
    },
    count: label => buttons.filter(b => b.label === label).length,
    click(label, index = 0) {
      const button = buttons.filter(b => b.label === label)[index];
      assert.ok(button, "Missing button " + label + " among " + buttons.map(b => b.label).join(", "));
      listener({ target: { closest(selector) { return selector === "button[data-act]" ? button : null; } } });
    },
    selectedDiaryDay(key) {
      const dates = buttons.filter(b => b.dataset.act === "foodDay");
      assert.equal(dates.length,7);
      assert.deepEqual(dates.map(b => b.labelA11y.replace(/^Today, /,"").split(",")[0]),
        ["Monday","Tuesday","Wednesday","Thursday","Friday","Saturday","Sunday"]);
      assert.deepEqual(dates.filter(d => d.pressed==="true").map(d=>d.dataset.param),[key]);
      const today = new Clock(now+8*3600000).toISOString().slice(0,10);
      assert.deepEqual(dates.filter(d=>d.current==="date").map(d=>d.dataset.param),
        dates.some(d=>d.dataset.param===today)?[today]:[]);
      return dates.find(d=>d.dataset.param===key).labelA11y;
    },
    diaryDay(key,act="foodDay") {
      const dates = buttons.filter(b => b.dataset.act===act);
      assert.equal(dates.length,7);
      const date = dates.find(b=>b.dataset.param===key);
      assert.ok(date, "No date button for "+key);
      this.click(date.label);
      this.selectedDiaryDay(key);
    },
    meal(index) {
      const items = buttons.filter(b => b.dataset.act === "foodMeal");
      const item = items.find(b => b.dataset.param === String(index));
      assert.ok(item, "No meal item for "+index);
      this.click(item.label,items.filter(b=>b.label===item.label).indexOf(item));
    },
    enterChat() {
      let prevented = false;
      keyboard({target:{id:"prompt"}, key:"Enter", preventDefault() { prevented = true; }});
      assert.equal(prevented, true);
    },
    advance(seconds) { now += seconds * 1000; interval(); },
    seen: regex => assert.match(text(markup), regex),
    absent: regex => assert.doesNotMatch(text(markup), regex),
    notice(regex) { assert.equal(toast.hidden, false); assert.match(toast.textContent, regex); },
    credits(n) { assert.match(text(markup), new RegExp("\\b" + n + " credits?\\b")); },
    reservation() {
      const date = /Reserved · Simulation<\/small>\s*<h3>([^<]+)<\/h3>/.exec(markup);
      assert.ok(date, "Missing booked session time");
      return date[1];
    }
  };
}

function onboard(ui) {
  ui.click("Try the client demo →");
  ui.seen(/Meet Taylor Example/);
  ui.fill("focus", "Improve left arm strength");
  ui.click("Start training");
  ui.seen(/Improve left arm strength Hi, Taylor/);
}

test("Demo.html guest sees draft services, owner assigns a reusable routine, client logs and owner reviews", () => {
  const ui = openDemo();
  ui.seen(/Demo Coach.*Coaching options.*Fictional example pricing.*No charges.*S\$101.*S\$202.*S\$51/);
  ui.absent(/Taylor Example|Morgan Example|Personal records/);
  ui.click("Explore the coach demo");
  ui.seen(/Your athletes.*Taylor Example.*Morgan Example/);
  ui.click("Morgan Example");
  ui.seen(/Build wrist control/);
  ui.click("Taylor Example");
  ui.click("Edit program");
  ui.fill("title", "Arm circuit");
  ui.fill("lift0", "Cable rise");
  ui.click("Assign to Taylor Example");
  ui.notice(/Program assigned/);
  ui.click("Switch role");
  onboard(ui);
  ui.seen(/Assigned by the coach Arm circuit/);
  ui.click("Choose program →");
  ui.click("Select");
  ui.click("Start today");
  assert.equal(ui.field("lift0").value, "Cable rise");
  ui.click("Start 90s");
  ui.advance(12);
  assert.match(ui.field("rest").textContent, /78s/);
  ui.click("Stop");
  assert.equal(ui.field("rest").textContent, "Rest timer");
  ui.fill("kg0", 18.5);
  ui.fill("reps0", 0);
  ui.click("Save workout");
  ui.notice(/reps/);
  assert.equal(ui.field("kg0").value, "18.5");
  ui.fill("reps0", 7);
  ui.fill("rpe0", 8.5);
  ui.click("Duplicate");
  ui.fill("side1", "Right");
  ui.fill("kg1", 16);
  ui.click("+ Custom exercise");
  ui.fill("lift4", "Wrist curl");
  ui.fill("note", "Slow eccentric");
  ui.click("Save workout");
  ui.notice(/New personal record/);
  ui.seen(/Completed/);
  ui.click("History");
  ui.seen(/Cable rise Left 18\.5 kg.*Cable rise Right 16 kg.*Wrist curl/);
  ui.seen(/18\.5 kg × 7 · RPE 8\.5.*Slow eccentric/);
  ui.click("Train");
  ui.absent(/Save workout/);
  ui.click("T 17");
  ui.seen(/Upcoming.*Cable rise Left 12 kg/);
  ui.absent(/Wrist curl|Slow eccentric/);
  ui.click("Switch role");
  ui.click("Explore the coach demo");
  ui.click("View progress");
  ui.seen(/Slow eccentric/);
  ui.click("Clients");
  ui.click("Morgan Example");
  ui.click("View progress");
  ui.absent(/Slow eccentric|Cable rise/);
});

test("Demo.html checkout decline, activation, time selection, renewal and owner privacy", () => {
  const ui = openDemo();
  onboard(ui);
  ui.click("Sessions");
  ui.seen(/10:00 Available 14:00 Booked 18:00 Available/);
  ui.absent(/Get session credits|Book · 1 credit/);
  ui.click("10:00 Available");
  ui.credits(0);
  assert.equal(ui.count("Book · 1 credit"), 0);
  ui.click("Get session credits");
  ui.click("First month · S$101");
  ui.seen(/Simulated checkout.*No actual charge/);
  ui.click("Simulate decline");
  ui.notice(/No credit change/);
  ui.seen(/No active membership.*Declined/);
  ui.credits(0);
  ui.click("First month · S$101");
  ui.click("Simulate success");
  ui.credits(1);
  ui.seen(/Active membership.*Success.*Declined/);
  ui.click("Sessions");
  ui.click("14:00 Booked");
  ui.pressed("14:00 Booked");
  ui.rawAbsent(/Morgan Example|Review table setup|"s2"|Cancel booking|Reschedule|Book · 1 credit/);
  ui.click("10:00 Available");
  ui.fill("sessionnote", "Table drill");
  ui.click("Plan");
  ui.click("Sessions");
  ui.click("10:00 Available");
  assert.equal(ui.field("sessionnote").value, "Table drill");
  ui.credits(1);
  ui.seen(/16 2\/3/);
  assert.equal(ui.count("Book · 1 credit"), 1);
  ui.click("Book · 1 credit");
  ui.credits(0);
  ui.seen(/10:00 ✓ Yours.*Reserved · Simulation.*Table drill/);
  const first = ui.reservation();
  ui.click("18:00 Available");
  ui.absent(/Reschedule|Cancel booking/);
  ui.seen(/16 1\/3.*10:00 ✓ Yours/);
  ui.credits(0);
  ui.click("10:00 ✓ Yours");
  assert.equal(ui.reservation(), first);
  ui.click("Reschedule");
  ui.click("18:00 Available");
  ui.seen(/10:00 ✓ Yours.*18:00 Available/);
  ui.credits(0);
  ui.click("Move here");
  assert.notEqual(ui.reservation(), first);
  ui.credits(0);
  ui.seen(/18:00 ✓ Yours.*Table drill/);
  ui.click("Cancel booking");
  ui.credits(1);
  ui.seen(/16 2\/3.*18:00 Available/);
  ui.absent(/✓ Yours|Cancel booking|Table drill/);
  ui.click("Plan");
  ui.click("Renewal · S$202");
  ui.click("Simulate success");
  ui.credits(3);
  ui.click("Extra session · S$51");
  ui.click("Simulate success");
  ui.credits(4);
  ui.click("Switch role");
  ui.click("Explore the coach demo");
  ui.click("Payment history");
  ui.credits(4);
  ui.seen(/Client ledger.*Extra session.*Success.*Renewal.*Success.*First month.*Success.*Declined/);
  ui.click("Sessions");
  ui.seen(/Coach calendar.*14:00 Booked/);
  ui.rawAbsent(/Morgan Example|Review table setup|Open slot|>Close</);
  ui.click("14:00 Booked");
  ui.seen(/Morgan Example.*Review table setup/);
  ui.absent(/Open slot|Close/);
  ui.click("10:00 Available");
  ui.rawAbsent(/Morgan Example|Review table setup/);
  assert.equal(ui.count("Close"), 1);
  ui.click("+ Add time");
  ui.rawAbsent(/Morgan Example|Review table setup|>Close</);
  ui.fill("slottime", "11:00");
  ui.click("Open slot");
  ui.seen(/16 3\/4.*10:00 Available 11:00 Available 14:00 Booked 18:00 Available/);
  ui.pressed("11:00 Available");
  ui.click("+ Add time");
  ui.fill("slottime", "11:30");
  ui.click("Open slot");
  ui.notice(/overlap/);
  ui.click("11:00 Available");
  ui.click("Close");
  ui.seen(/16 2\/3/);
  ui.absent(/11:00 Available|Close/);
  ui.click("14 –");
  assert.equal(ui.count("+ Add time"), 0);
});

function speak(ui, message) {
  ui.fill("prompt", message);
  ui.click("Send");
  assert.equal(ui.field("prompt").value, "", "Message should leave the composer");
}

test("Demo.html Wonton asks for portions, revises one proposal and answers using only confirmed totals", () => {
  const ui = openDemo();
  onboard(ui);
  ui.click("Food");
  ui.seen(/Wonton Private · Offline simulation Manual History.*0 \/ 2200.*0 \/ 135/);
  ui.absent(/Meal example|Goal example|Review message|Confirm meal/);
  ui.click("History");
  ui.diaryDay("2030-01-15");
  ui.seen(/No meals confirmed/);
  ui.click("Back to chat");
  ui.fill("prompt", "I had rice and chicken");
  ui.enterChat();
  ui.seen(/I had rice and chicken.*rice/i);
  assert.equal(ui.count("Confirm meal"), 0);
  speak(ui, "150 g rice and 100 g chicken");
  assert.equal(ui.field("kcal").value, "360");
  assert.equal(ui.field("protein").value, "35.1");
  speak(ui, "actually 200 g rice");
  assert.equal(ui.count("Confirm meal"), 1);
  assert.equal(ui.field("kcal").value, "425");
  assert.equal(ui.field("protein").value, "36.4");
  speak(ui, "How much protein left?");
  ui.seen(/How much protein left\?.*135 g protein/i);
  assert.equal(ui.field("kcal").value, "425");
  ui.fill("kcal", 395);
  ui.fill("mealname", "Bowl for the demo");
  ui.click("History");
  ui.diaryDay("2030-01-15");
  ui.seen(/No meals confirmed/);
  ui.click("Back to chat");
  assert.equal(ui.field("kcal").value, "395");
  ui.fill("prompt", "actually 3 eggs");
  ui.click("Confirm meal");
  ui.notice(/Send or clear/);
  ui.fill("prompt", "");
  ui.click("Confirm meal");
  ui.seen(/395 \/ 2200.*36\.4 \/ 135/);
  assert.equal(ui.count("Confirm meal"), 0);
  speak(ui, "What should I eat?");
  ui.seen(/What should I eat\?.*(kcal|protein)/i);
  assert.equal(ui.count("Confirm meal"), 0);
  speak(ui, "Set my goal to 2200 kcal and 140 g protein");
  assert.equal(ui.field("protein").value, "140");
  ui.seen(/36\.4 \/ 135.*Daily goal/);
  ui.fill("protein", 145);
  ui.click("Confirm goal");
  ui.seen(/36\.4 \/ 145/);
  ui.click("History");
  ui.diaryDay("2030-01-15");
  ui.seen(/Bowl for the demo 395 kcal · 36\.4 g protein/);
  assert.equal(ui.count("Edit"),0);
  ui.meal(0);
  ui.seen(/Reported portions.*From chat.*actually 200 g rice/);
  ui.absent(/How much protein left|What should I eat/);
  assert.equal(ui.count("Edit"),1);
});

test("Demo.html chat handles corrections, manual recovery, edits, escaped text and role isolation", () => {
  const ui = openDemo();
  onboard(ui);
  ui.click("Food");
  speak(ui, "skip");
  speak(ui, "2 eggs");
  assert.equal(ui.field("kcal").value, "144");
  speak(ui, "actually 3 eggs");
  assert.equal(ui.field("kcal").value, "216");
  ui.click("Plan");
  ui.click("Food");
  assert.equal(ui.field("protein").value, "18.9");
  ui.click("Discard");
  ui.seen(/0 \/ 2200/);
  speak(ui, "laksa");
  assert.equal(ui.field("kcal").value, "");
  assert.equal(ui.field("protein").value, "");
  ui.fill("kcal", 400);
  ui.click("Confirm meal");
  ui.notice(/protein/i);
  ui.seen(/0 \/ 2200/);
  ui.fill("protein", 31.5);
  ui.fill("mealname", "Demo <bowl> & soup");
  ui.click("Confirm meal");
  ui.click("History");
  ui.diaryDay("2030-01-15");
  ui.meal(0);
  ui.seen(/Demo <bowl> & soup 400 kcal · 31\.5 g protein/);
  ui.rawAbsent(/<bowl>/);
  ui.click("Edit");
  assert.equal(ui.field("mealname").value, "Demo <bowl> & soup");
  ui.fill("kcal", 375);
  ui.click("Confirm changes");
  ui.seen(/375 \/ 2200.*31\.5 \/ 135/);
  ui.click("Manual");
  ui.fill("mealname", "Black coffee");
  ui.fill("kcal", 4);
  ui.fill("protein", 0);
  ui.click("Confirm meal");
  ui.seen(/379 \/ 2200/);
  ui.click("History");
  ui.seen(/379 kcal · 31\.5 g protein/);
  ui.diaryDay("2030-01-15");
  ui.seen(/Black coffee.*Demo <bowl> & soup 375 kcal/);
  ui.meal(1);
  ui.seen(/Previous entries.*Demo <bowl> & soup 400 kcal/);
  ui.rawAbsent(/<bowl>/);
  ui.click("Back to chat");
  ui.fill("prompt", "unsubmitted meal");
  ui.click("Switch role");
  ui.rawAbsent(/actually 3 eggs|laksa|bowl|unsubmitted meal|Black coffee/);
  ui.click("Explore the coach demo");
  ui.click("View progress");
  ui.rawAbsent(/actually 3 eggs|laksa|bowl|unsubmitted meal|Black coffee|Wonton|Food/);
  ui.click("Switch role");
  ui.click("Try the client demo →");
  ui.click("Food");
  ui.seen(/379 \/ 2200.*actually 3 eggs.*laksa/);
  assert.equal(ui.field("prompt").value, "");
  openDemo().rawAbsent(/actually 3 eggs|bowl/);
});

test("Demo.html Wonton resets confirmed totals at Singapore midnight and keeps dated history", () => {
  const ui = openDemo();
  onboard(ui);
  ui.click("Food");
  speak(ui, "2 eggs");
  ui.fill("mealname", "Before midnight");
  ui.click("Confirm meal");
  speak(ui, "1 egg");
  ui.seen(/144 \/ 2200/);
  ui.advance(7 * 3600);
  ui.seen(/0 \/ 2200.*0 \/ 135/);
  assert.equal(ui.count("Confirm meal"), 0);
  ui.click("History");
  ui.diaryDay("2030-01-15");
  ui.meal(0);
  ui.seen(/Before midnight 144 kcal/);
  ui.click("Edit");
  ui.fill("kcal", 155);
  ui.click("Confirm changes");
  ui.seen(/0 \/ 2200/);
  ui.click("History");
  ui.diaryDay("2030-01-15");
  ui.meal(0);
  ui.seen(/Before midnight 155 kcal.*Previous entries.*Before midnight 144 kcal/);
});

test("Demo.html Wonton learns preferences conversationally and can pause and resume", () => {
  const ui = openDemo();
  onboard(ui);
  ui.click("Food");
  ui.seen(/Example targets.*What would you like your meals to help with/);
  speak(ui, "Build muscle");
  ui.seen(/Build muscle.*targets.*guidance/i);
  speak(ui, "I need guidance");
  ui.seen(/I need guidance.*usually eat or train/i);
  speak(ui, "later");
  ui.seen(/later.*resume/);
  ui.click("Train");
  ui.click("Food");
  speak(ui, "resume");
  ui.seen(/resume.*usually eat or train/);
  speak(ui, "I eat lunch at noon");
  ui.seen(/lunch at noon.*prefer or avoid/i);
  speak(ui, "No dairy");
  ui.seen(/No dairy.*food ideas/i);
  assert.equal(ui.count("Confirm meal"), 0);
  speak(ui, "Set my goal to 2100 kcal and 130 g protein");
  ui.click("Confirm goal");
  ui.rawAbsent(/class="example-targets"/);
  ui.seen(/0 \/ 2100.*0 \/ 130/);
  ui.click("Switch role");
  ui.click("Explore the coach demo");
  ui.rawAbsent(/No dairy|lunch at noon|I need guidance|Build muscle|Wonton/);
});

test("Demo.html attachment events preview, remove and send local media without analysis or nutrition writes", () => {
  // File picker, URL creation and decode failures are test doubles; actual playback requires a browser.
  const ui = openDemo();
  onboard(ui);
  ui.click("Food");
  ui.attach("image/svg+xml", 100);
  ui.notice(/supported photo/);
  ui.attach("image/jpeg", 5*1024*1024+1);
  ui.notice(/5 MiB/);
  ui.attach("video/mp4", 15*1024*1024+1);
  ui.notice(/15 MiB/);
  ui.attach("image/png", 123);
  ui.rawSeen(/<img src="blob:local-sample-1".*data-preview=/);
  ui.click("Remove");
  ui.rawAbsent(/blob:local-sample-1/);
  assert.deepEqual(ui.revoked,["blob:local-sample-1"]);
  ui.attach("video/mp4", 456);
  ui.rejectPreview();
  ui.notice(/cannot be previewed/);
  ui.rawAbsent(/blob:local-sample-2/);
  ui.attach("image/jpeg", 123);
  ui.seen(/Local only · No analysis/);
  speak(ui,"2 eggs");
  ui.rawSeen(/<img src="blob:local-sample-3".*alt="Local meal photo">2 eggs/);
  ui.seen(/can’t analyze photos or videos offline/);
  ui.attach("video/mp4", 456);
  ui.click("Send");
  ui.rawSeen(/<video src="blob:local-sample-4".*controls playsinline/);
  ui.rawAbsent(/hidden-sample\.dat|Confirm meal|data-preview=/);
  ui.click("History");
  ui.diaryDay("2030-01-15");
  ui.seen(/No meals confirmed/);
  ui.click("Back to chat");
  ui.attach("image/png", 321);
  ui.click("Switch role");
  assert.deepEqual(ui.revoked,["blob:local-sample-1","blob:local-sample-2","blob:local-sample-5"]);
  ui.click("Explore the coach demo");
  ui.rawAbsent(/blob:|2 eggs|hidden-sample|Wonton/);
  ui.click("Switch role");
  ui.click("Try the client demo →");
  ui.click("Food");
  ui.rawSeen(/blob:local-sample-3.*blob:local-sample-4/);
  ui.rawAbsent(/blob:local-sample-5/);
  speak(ui,"2 eggs");
  assert.equal(ui.field("kcal").value, "144");
});

test("Demo.html meal history navigates each week and returns to a staged attachment, in-progress fields and scroll offset", () => {
  const ui = openDemo();
  onboard(ui);
  ui.click("Food");
  speak(ui, "2 eggs");
  ui.fill("mealname", "Earlier meal");
  ui.click("Confirm meal");
  speak(ui,"100 g rice");
  ui.fill("kcal",151);
  ui.fill("protein",4.1);
  ui.fill("mealname","Private draft");
  ui.fill("prompt","Pending caption");
  ui.attach("image/png",720);
  ui.field("thread").scrollTop=243;
  ui.click("History");
  ui.selectedDiaryDay("2030-01-15");
  ui.seen(/January.*This week 144 kcal · 12\.6 g protein.*Today · 15 Jan.*Earlier meal/);
  ui.absent(/January 2030|14 Jan – 20 Jan/);
  ui.rawAbsent(/Private draft|Pending caption|blob:local-sample|Confirm meal/);
  ui.click("This week 144 kcal · 12.6 g protein");
  ui.rawSeen(/data-act="foodSummary" aria-expanded="true"/);
  ui.seen(/Today 15 Jan 144 12\.6 g/);
  ui.rawAbsent(/Earlier meal|Private draft|data-act="foodMeal"/);
  ui.click("‹");
  ui.selectedDiaryDay("2030-01-08");
  ui.seen(/Last week 0 kcal · 0 g protein/);
  ui.diaryDay("2030-01-09","foodRow");
  ui.seen(/Wed · 9 Jan.*No meals confirmed/);
  ui.click("›");
  ui.click("›");
  ui.selectedDiaryDay("2030-01-23");
  ui.seen(/Next week.*Wed · 23 Jan/);
  ui.click("Today");
  ui.selectedDiaryDay("2030-01-15");
  ui.seen(/144 kcal · 12\.6 g protein.*Earlier meal/);
  ui.meal(0);
  ui.seen(/Finish the draft in chat/);
  ui.absent(/Edit/);
  ui.click("‹ Day");
  ui.click("This week 144 kcal · 12.6 g protein");
  ui.click("Back to chat");
  assert.equal(ui.field("thread").scrollTop,243);
  assert.equal(ui.field("prompt").value,"Pending caption");
  assert.equal(ui.field("mealname").value,"Private draft");
  assert.equal(ui.field("kcal").value,"151");
  assert.equal(ui.field("protein").value,"4.1");
  ui.rawSeen(/blob:local-sample-1.*data-preview/);
  ui.click("Remove");
  ui.fill("prompt","");
  ui.click("Confirm meal");
  ui.seen(/295 \/ 2200.*16\.7 \/ 135/);
});

test("Demo.html shows the selected month, week indicators and full accessible dates across New Year",()=>{
  const ui=openDemo(undefined,"2026-12-31T15:59:59Z");
  onboard(ui);
  ui.click("Food");
  speak(ui,"2 eggs");
  ui.fill("mealname","Night snack");
  ui.click("Confirm meal");
  ui.click("History");
  assert.equal(ui.selectedDiaryDay("2026-12-31"),
    "Today, Thursday, 31 December 2026, 1 meal, 144 calories, 12.6 grams of protein");
  ui.seen(/December 2026.*Mon 28 Tue 29 Wed 30 Thu 31 Fri 1 Sat 2 Sun 3.*Today · 31 Dec.*23:59 Night snack/);
  ui.absent(/Mon, 28 Dec|Sun, 3 Jan|31 Dec 2026|23:59 SGT/);
  ui.rawSeen(/aria-label="Monday, 28 December 2026 to Sunday, 3 January 2027, Singapore time"/);
  ui.rawSeen(/<span>Thu<\/span><b>31<\/b><i aria-hidden="true" class="logged">/);
  ui.rawSeen(/datetime="2026-12-31T15:59:59\.000Z" aria-label="Thursday,? 31 December 2026, 23:59 Singapore time"/);
  ui.diaryDay("2027-01-01");
  ui.seen(/January 2027.*Fri · 1 Jan.*No meals confirmed/);
  ui.rawAbsent(/Night snack|data-act="foodMeal"/);
  ui.rawSeen(/aria-label="Today, Thursday, 31 December 2026,[^"]+" aria-pressed="false" aria-current="date"/);
  ui.advance(1);
  assert.match(ui.selectedDiaryDay("2027-01-01"),/^Today, Friday, 1 January 2027, 0 meals/);
  ui.seen(/Today · 1 Jan/);
  ui.click("This week 144 kcal · 12.6 g protein");
  ui.seen(/Thu 31 Dec 144 12\.6 g Today 1 Jan 0 0 g/);
  ui.diaryDay("2026-12-31","foodRow");
  ui.seen(/December 2026.*Thu · 31 Dec.*23:59 Night snack/);
  ui.meal(0);
  ui.seen(/31 Dec 2026 · 23:59 SGT Night snack.*From chat 23:59 2 eggs/);
  ui.absent(/From chat 31 Dec/);
  ui.rawSeen(/<article class="meal-source"><time datetime="2026-12-31T15:59:59\.000Z" aria-label="Thursday,? 31 December 2026, 23:59 Singapore time"/);
  ui.click("‹ Day");
  ui.selectedDiaryDay("2026-12-31");
  ui.click("›");
  ui.selectedDiaryDay("2027-01-07");
  ui.seen(/January.*Next week.*Thu · 7 Jan/);
  ui.absent(/January 2027|Night snack/);
  ui.click("›");
  ui.selectedDiaryDay("2027-01-14");
  ui.seen(/11–17 Jan.*Thu · 14 Jan/);
  ui.click("Today");
  ui.selectedDiaryDay("2027-01-01");
  ui.seen(/Today · 1 Jan.*No meals confirmed/);
  ui.click("Back to chat");
  ui.seen(/0 \/ 2200/);
});

test("Demo.html week totals toggle independently and tapping any strip date returns to the day list",()=>{
  const ui=openDemo();
  onboard(ui);
  ui.click("Food");
  speak(ui,"100 g rice");
  ui.click("Confirm meal");
  ui.advance(86400);
  speak(ui,"1 egg");
  ui.click("Confirm meal");
  ui.click("History");
  ui.selectedDiaryDay("2030-01-16");
  ui.seen(/This week 202 kcal · 9 g protein.*Today · 16 Jan 72 kcal · 6\.3 g protein/);
  ui.absent(/100 g cooked white rice/);
  const summary="This week 202 kcal · 9 g protein";
  ui.click(summary);
  ui.seen(/Tue 15 Jan 130 2\.7 g Today 16 Jan 72 6\.3 g/);
  ui.click(summary);
  ui.seen(/Today · 16 Jan.*1 egg/);
  ui.click(summary);
  ui.diaryDay("2030-01-15");
  ui.rawAbsent(/data-act="foodRow"/);
  ui.seen(/Tue · 15 Jan 130 kcal · 2\.7 g protein.*100 g cooked white rice/);
  ui.meal(1);
  ui.click("Edit");
  ui.fill("kcal",150);
  ui.click("Confirm changes");
  ui.click("History");
  ui.seen(/This week 222 kcal · 9 g protein.*Today · 16 Jan 72 kcal/);
  ui.diaryDay("2030-01-15");
  ui.meal(1);
  ui.seen(/15 Jan 2030 · 17:00 SGT.*Previous entries 16 Jan 2030 · 17:00 SGT/);
  ui.click("Switch role");
  ui.click("Explore the coach demo");
  ui.rawAbsent(/foodSummary|100 g cooked white rice|1 egg|foodDay|Previous entries/);
});

test("Demo.html meal references stay separate for photos and videos, including an excluded attachment", () => {
  const ui = openDemo();
  onboard(ui);
  ui.click("Food");
  ui.attach("image/jpeg",100);
  speak(ui,"  First <image> & bowl  ");
  speak(ui,"  2 eggs  ");
  ui.seen(/Linked to this meal Photo First <image> & bowl/);
  ui.fill("mealname","Breakfast");
  ui.click("Confirm meal");
  ui.attach("video/mp4",210);
  speak(ui,"Second meal video");
  ui.attach("image/jpeg",300);
  speak(ui,"Unrelated photo");
  speak(ui,"100 g rice");
  assert.equal(ui.count("Exclude"),2);
  ui.fill("mealname","Lunch");
  ui.fill("kcal",135);
  ui.click("Exclude",1);
  assert.equal(ui.count("Exclude"),1);
  assert.equal(ui.field("mealname").value,"Lunch");
  assert.equal(ui.field("kcal").value,"135");
  ui.click("Confirm meal");
  ui.click("History");
  ui.diaryDay("2030-01-15");
  ui.seen(/279 kcal · 15\.3 g protein.*Lunch.*Breakfast/);
  ui.rawAbsent(/blob:local-sample|Unrelated photo/);
  ui.meal(0);
  ui.seen(/Lunch 135 kcal.*Reported portions.*From chat.*Second meal video.*100 g rice/);
  ui.rawSeen(/<video src="blob:local-sample-2".*controls/);
  ui.rawAbsent(/blob:local-sample-[13]|First &lt;image|Unrelated photo|2 eggs/);
  ui.click("‹ Day");
  ui.meal(1);
  ui.seen(/Breakfast 144 kcal.*From chat.*First <image> & bowl.*2 eggs/);
  ui.rawSeen(/<img src="blob:local-sample-1"/);
  ui.rawAbsent(/<image>|blob:local-sample-[23]|Unrelated photo|Second meal video|100 g rice/);
  ui.rawSeen(/<p>  First &lt;image&gt; &amp; bowl  <\/p>/);
  ui.rawSeen(/<p>  2 eggs  <\/p>/);
  ui.rejectSaved();
  ui.seen(/Preview unavailable.*First <image> & bowl/);
  assert.deepEqual(ui.revoked,["blob:local-sample-1"]);
  ui.click("‹ Day");
  ui.meal(0);
  ui.rawSeen(/<video src="blob:local-sample-2".*controls/);
  ui.rawAbsent(/Preview unavailable|First &lt;image|Unrelated photo/);
  ui.click("‹ Day");
  ui.meal(1);
  ui.seen(/Preview unavailable.*First <image> & bowl.*2 eggs/);
  ui.rawAbsent(/blob:local-sample|Second meal video|Unrelated photo/);
  ui.click("Back to chat");
  ui.seen(/Unrelated photo/);
  ui.rawSeen(/blob:local-sample-3/);
  ui.click("Switch role");
  ui.click("Explore the coach demo");
  ui.rawAbsent(/blob:local-sample|Unrelated photo|Second meal video|Breakfast|Lunch/);
});

test("Demo.html unfinished portions and unassigned media block history edits without losing chat context", () => {
  const ui = openDemo();
  onboard(ui);
  ui.click("Food");
  speak(ui,"2 eggs");
  ui.click("Confirm meal");
  function checkLocked() {
    ui.click("History");
    ui.diaryDay("2030-01-15");
    ui.meal(0);
    assert.equal(ui.count("Edit"),0);
    ui.seen(/Finish the draft in chat/);
    ui.click("Back to chat");
  }
  speak(ui,"I had rice and chicken");
  checkLocked();
  speak(ui,"150 g");
  checkLocked();
  speak(ui,"100 g");
  assert.equal(ui.field("kcal").value,"360");
  ui.click("Discard");
  ui.attach("image/jpeg",100);
  ui.click("Send");
  checkLocked();
  speak(ui,"3 eggs");
  assert.equal(ui.count("Exclude"),1);
  ui.click("Discard");
  ui.click("History");
  ui.diaryDay("2030-01-15");
  ui.meal(0);
  ui.rawAbsent(/blob:|rice|chicken|3 eggs/);
  ui.click("Edit");
  assert.equal(ui.field("kcal").value,"144");
});

test("Demo.html goal, discard and Singapore date changes prevent media from carrying to a new meal", () => {
  const ui = openDemo();
  onboard(ui);
  ui.click("Food");
  ui.attach("image/jpeg",100);
  speak(ui,"First demo photo");
  speak(ui,"Set my goal to 2000 kcal and 130 g protein");
  ui.click("Confirm goal");
  speak(ui,"2 eggs");
  assert.equal(ui.count("Exclude"),0);
  ui.attach("image/jpeg",200);
  speak(ui,"Second demo photo");
  assert.equal(ui.count("Exclude"),1);
  ui.click("Discard");
  speak(ui,"3 eggs");
  assert.equal(ui.count("Exclude"),0);
  ui.attach("video/mp4",300);
  speak(ui,"Demo clip");
  ui.advance(7 * 3600);
  speak(ui,"1 egg");
  assert.equal(ui.count("Exclude"),0);
  ui.click("Confirm meal");
  ui.click("History");
  ui.diaryDay("2030-01-16");
  ui.meal(0);
  ui.seen(/1 egg/);
  ui.rawAbsent(/blob:local-sample|demo photo|Demo clip/);
});

test("Demo.html manual-only meal has no invented chat text or ingredients after a confirmed correction",()=>{
  const ui = openDemo();
  onboard(ui);
  ui.click("Food");
  speak(ui,"What should I eat?");
  ui.click("Manual");
  ui.fill("mealname","Label only");
  ui.fill("kcal",310);
  ui.fill("protein",26);
  ui.click("Confirm meal");
  function inspect(){
    ui.click("History");
    ui.diaryDay("2030-01-15");
    ui.meal(0);
    ui.seen(/No references/);
    ui.absent(/From chat|Reported portions|What should I eat/);
  }
  inspect();
  ui.click("Edit");
  ui.fill("kcal",315);
  ui.click("Confirm changes");
  inspect();
  ui.seen(/315 kcal.*Previous entries.*310 kcal/);
});

test("Store.swift's literal wrapper accepts JSON data, recovers from a rejected command and previews food", () => {
  const ctx = vm.createContext({});
  for (const name of ["core", "nutrition"]) vm.runInContext(read("Shared/" + name + ".js"), ctx);
  const source = /let function = js\.evaluateScript\("""([\s\S]*?)"""\)/.exec(read("App/Store.swift"));
  assert.ok(source, "Missing JavaScriptCore wrapper");
  const invoke = vm.runInContext(source[1], ctx);
  let state = invoke("create", "{}", "{}");
  const apply = action => {
    state = invoke("apply", state, JSON.stringify(action));
    return JSON.parse(state);
  };
  assert.equal(JSON.parse(state).role, "guest");
  assert.throws(() => apply({ type: "book", id: "s1" }), /authorized/);
  apply({ type: "role", role: "client" });
  const goal = 'One "quote", backslash \\, newline\nand Unicode 💪';
  assert.equal(apply({ type: "onboard", goal }).clients[0].goal, goal);
  assert.equal(apply({ type: "pay", product: "join", success: true, id: "test" }).clients[0].credits, 1);
  assert.equal(apply({ type: "book", id: "s1" }).clients[0].credits, 0);
  const previous = state;
  assert.throws(() => apply({ type: "book", id: "s1" }), /booked/);
  assert.equal(previous, state);
  assert.equal(apply({ type: "cancel", id: "s1" }).clients[0].credits, 1);
  const preview = JSON.parse(invoke("parse", "{}", JSON.stringify({ text: "2 eggs" })));
  assert.equal(preview.kcal, 144);
  assert.equal(JSON.parse(state).clients[0].meals.length, 0);
});

test("Demo.html Singapore calendar tracks day counts, private bookings and cross-day moves", () => {
  const ui = openDemo();
  onboard(ui);
  ui.click("Plan");
  ui.click("First month · S$101");
  ui.click("Simulate success");
  ui.click("Sessions");
  ui.seen(/January 2030.*Mon Tue Wed Thu Fri Sat Sun.*16 2\/3.*17 2\/2/);
  ui.absent(/Morgan Example|Review table setup/);
  ui.click("›");
  ui.seen(/February 2030.*No upcoming times/);
  ui.click("‹");
  ui.click("Today");
  ui.seen(/15 January.*No upcoming times/);
  ui.click("16 2/3");
  ui.click("10:00 Available");
  ui.fill("sessionnote", "Cross-day drill");
  ui.click("17 2/2");
  assert.equal(ui.count("Book · 1 credit"), 0, "Day changes clear selection");
  ui.click("10:00 Available");
  assert.equal(ui.field("sessionnote").value, "Cross-day drill");
  ui.click("Book · 1 credit");
  ui.credits(0);
  ui.seen(/17 1\/2.*Yours.*Cross-day drill/);
  ui.click("Reschedule");
  ui.click("16 2/3");
  ui.click("10:00 Available");
  ui.click("Keep existing time");
  ui.credits(0);
  ui.seen(/16 2\/3.*17 1\/2.*Yours.*Cross-day drill/);
  ui.click("Reschedule");
  ui.click("16 2/3");
  ui.click("10:00 Available");
  ui.credits(0);
  ui.seen(/16 2\/3.*17 1\/2/);
  ui.click("Move here");
  ui.credits(0);
  ui.seen(/16 1\/3.*17 2\/2.*Yours.*Cross-day drill/);
  ui.rawAbsent(/Morgan Example|Review table setup|"s2"/);
  ui.click("Cancel booking");
  ui.credits(1);
  ui.seen(/16 2\/3/);
  ui.absent(/✓ Yours|Cross-day drill/);
  ui.click("Switch role");
  ui.click("Explore the coach demo");
  ui.click("Sessions");
  ui.rawAbsent(/Morgan Example|Review table setup/);
  ui.click("›");
  ui.click("1 –");
  ui.click("+ Add time");
  ui.fill("slottime", "11:00");
  ui.click("Open slot");
  ui.seen(/February 2030.*1 1\/1.*1 February.*11:00 Available/);
  ui.pressed("11:00 Available");
});

test("Demo.html last opening requires a separate booking and cancel confirmation", () => {
  let allow = false, prompts = 0;
  const ui = openDemo(() => { prompts++; return allow; });
  ui.click("Explore the coach demo");
  ui.click("Manage availability");
  ui.click("19 –");
  ui.click("+ Add time");
  ui.fill("slottime", "23:30");
  ui.seen(/19 –/);
  ui.click("Open slot");
  ui.seen(/19 1\/1.*23:30 Available/);
  ui.click("Switch role");
  onboard(ui);
  ui.click("Plan");
  ui.click("First month · S$101");
  ui.click("Simulate success");
  ui.click("Sessions");
  ui.click("19 1/1");
  for (let i=0; i<2; i++) {
    ui.click("23:30 Available");
    ui.pressed("23:30 Available");
    ui.credits(1);
    ui.seen(/19 1\/1/);
    ui.absent(/✓ Yours|Cancel booking/);
  }
  ui.click("Book · 1 credit");
  ui.credits(0);
  ui.seen(/19 0\/1.*23:30 ✓ Yours/);
  ui.click("23:30 ✓ Yours");
  assert.equal(prompts, 0);
  ui.click("Cancel booking");
  assert.equal(prompts, 1);
  ui.seen(/19 0\/1.*23:30 ✓ Yours/);
  ui.credits(0);
  allow = true;
  ui.click("Cancel booking");
  assert.equal(prompts, 2);
  ui.credits(1);
  ui.seen(/19 1\/1.*23:30 Available/);
  ui.absent(/Cancel booking|Reschedule/);
});


test("Demo.html Monday-first strip previews future targets, preserves drafts and revisits completed days", () => {
  const ui = openDemo();
  onboard(ui);
  ui.click("Train");
  ui.seen(/Programs.*Assigned by the coach.*Table strength.*Available.*Wrist control/);
  ui.absent(/Save workout/);
  ui.click("Select");
  ui.seen(/Belt pronation Left 12 kg × 8.*Start today/);
  ui.absent(/Save workout/);
  ui.click("Start today");
  ui.week("2030-01-15");
  ui.seen(/M 14 T 15 W 16 T 17 F 18 S 19 S 20.*Workout.*Prescribed.*Actual/);
  ui.fill("kg0", 17);
  ui.fill("note", "Arm draft");
  ui.click("W 16");
  ui.week("2030-01-16");
  ui.seen(/Rest day/);
  ui.absent(/Save workout|Arm draft|Prescribed/);
  ui.click("T 17");
  ui.seen(/Upcoming.*Belt pronation Left 12 kg × 8/);
  ui.absent(/Actual|Save workout/);
  ui.click("›");
  ui.week("2030-01-24");
  ui.seen(/Upcoming/);
  ui.click("‹");
  ui.click("‹");
  ui.week("2030-01-10");
  ui.seen(/Before program/);
  ui.click("S 12");
  ui.seen(/Completed.*Controlled tempo/);
  ui.absent(/Save workout/);
  ui.click("Today");
  ui.week("2030-01-15");
  assert.equal(ui.field("kg0").value, "17");
  assert.equal(ui.field("note").value, "Arm draft");
  ui.click("Save workout");
  ui.seen(/Completed.*17 kg × 8.*Arm draft.*Prescribed sets.*12 kg × 8/);
  ui.absent(/Save workout/);
  ui.click("T 17");
  ui.click("Food");
  ui.click("Train");
  ui.week("2030-01-15");
  ui.seen(/Completed.*Arm draft/);
  ui.click("Change");
  ui.seen(/✓ Active Table strength/);
  ui.click("Train now");
  ui.seen(/Normal Wrist control.*Actual/);
  ui.rawAbsent(/train-day|Arm draft/);
  ui.click("History");
  ui.seen(/Arm draft/);
});

test("Demo.html builds Normal and Weekly programs, repeats Normal logs, switches safely and isolates clients", () => {
  let confirm = false, prompts = 0;
  const ui = openDemo(() => { prompts++; return confirm; });
  onboard(ui);
  ui.click("Train");
  ui.click("Create program");
  ui.fill("title", "Custom <hold> & lift");
  ui.fill("lift0", "Wrist extension");
  ui.fill("side0", "Right");
  ui.fill("kg0", 8.5);
  ui.fill("reps0", 9);
  ui.fill("rpe0", 7.5);
  ui.fill("seconds", 45);
  ui.fill("note", "Pause twice");
  ui.click("Duplicate");
  ui.fill("side1", "Left");
  ui.click("Save program");
  ui.notice(/Saved to My programs/);
  ui.seen(/My programs Custom <hold> & lift Normal/);
  ui.rawAbsent(/<hold>|✓ Active/);
  ui.click("Train now");
  ui.seen(/Wrist extension Right 8.5 kg × 9 · RPE 7.5.*Wrist extension Left.*Pause twice/);
  ui.rawAbsent(/train-day/);
  ui.click("Start 45s");
  ui.advance(2);
  assert.match(ui.field("rest").textContent, /43s/);
  for (const text of ["First normal", "Second normal"]) {
    ui.fill("note", text);
    ui.click("Save workout");
    ui.notice(/Workout saved/);
    assert.equal(ui.field("note").value, "");
  }
  ui.fill("kg0", 19);
  ui.click("Change");
  ui.click("Create program");
  ui.fill("title", "Weekend");
  ui.click("Weekly recurring");
  ui.click("Save program");
  ui.notice(/weekday/);
  ui.click("Sa");
  ui.click("Add workout");
  ui.fill("lift0", "Pinch grip");
  ui.click("Su");
  ui.click("Copy Saturday");
  ui.click("Save program");
  ui.seen(/Weekend Sat · Sun.*✓ Active Custom/);
  ui.click("Select", 1);
  ui.click("Switch today");
  assert.equal(prompts, 1);
  ui.click("Resume");
  assert.equal(ui.field("kg0").value, "19");
  confirm = true;
  ui.click("Change");
  ui.click("Select", 1);
  ui.click("Switch today");
  assert.equal(prompts, 2);
  ui.week("2030-01-15");
  ui.seen(/Weekend.*Rest day/);
  ui.click("S 19");
  ui.seen(/Upcoming.*Pinch grip/);
  ui.absent(/Actual|Save workout/);
  ui.advance(4 * 86400);
  ui.click("Train");
  ui.week("2030-01-19");
  assert.equal(ui.field("lift0").value, "Pinch grip");
  ui.fill("note", "Weekend set");
  ui.click("Save workout");
  ui.click("History");
  ui.seen(/Weekend set.*Second normal.*First normal/);
  ui.click("Switch role");
  ui.click("Explore the coach demo");
  ui.seen(/Table strength.*Active · Weekend/);
  ui.click("Edit program");
  assert.equal(ui.field("lift0").value, "Belt pronation");
  ui.fill("title", "New coaching assignment");
  ui.click("Assign to Taylor Example");
  ui.seen(/New coaching assignment.*Active · Weekend/);
  ui.click("Morgan Example");
  ui.rawAbsent(/New coaching assignment|Weekend|Custom|Pinch grip/);
  ui.click("Switch role");
  ui.click("Try the client demo →");
  ui.click("Train");
  ui.seen(/Weekend.*Completed.*Weekend set/);
  ui.click("Change");
  ui.seen(/Assigned by the coach New coaching assignment.*My programs.*✓ Active Weekend/);
});


test("Demo.html copies independent daily prescriptions, edits active plans safely and keeps logged targets", () => {
  let allow = false;
  const prompts = [];
  const ui = openDemo(message => { prompts.push(message); return allow; });
  onboard(ui);
  ui.click("Train");
  assert.equal(ui.count("Edit"), 0, "Built-ins cannot be edited");
  ui.click("Create program");
  ui.fill("title", "Base grip");
  ui.fill("lift0", "Wrist rise");
  ui.fill("seconds", 35);
  ui.fill("note", "Straight arm");
  ui.click("Save program");
  ui.click("Create program");
  ui.fill("title", "Weekly split");
  ui.click("Weekly recurring");
  ui.seen(/Monday Rest day/);
  ui.click("Use Base grip");
  assert.equal(ui.field("lift0").value, "Wrist rise");
  ui.fill("kg0", 21);
  ui.click("Tu");
  ui.click("Copy Monday");
  assert.equal(ui.field("kg0").value, "21");
  ui.fill("lift0", "Cup");
  ui.fill("kg0", 15);
  ui.fill("seconds", 75);
  ui.fill("note", "Pause at top");
  ui.click("Duplicate");
  ui.fill("side1", "Right");
  ui.click("Copy Monday");
  assert.match(prompts[0], /Replace the Tuesday workout/);
  assert.equal(ui.field("lift0").value, "Cup");
  ui.click("Make rest day");
  assert.match(prompts[1], /Remove the Tuesday workout/);
  assert.equal(ui.field("side1").value, "Right");
  ui.click("Mo");
  assert.equal(ui.field("lift0").value, "Wrist rise");
  assert.equal(ui.field("seconds").value, "35");
  assert.equal(ui.field("note").value, "Straight arm");
  assert.equal(ui.count("Duplicate"), 1);
  ui.click("Fr");
  ui.click("Copy Monday");
  allow = true;
  ui.click("Copy Tuesday");
  assert.equal(ui.field("lift0").value, "Cup");
  ui.click("Make rest day");
  ui.seen(/Friday Rest day/);
  ui.click("Save program");
  assert.equal(ui.count("Edit"), 2);
  ui.click("Select", 1);
  ui.seen(/Weekly split Mon · Tue.*Monday · 1 set.*Tuesday · 2 sets/);
  ui.click("Start today");
  ui.week("2030-01-15");
  ui.seen(/75s rest.*Cup Left 15 kg.*Cup Right.*Pause at top.*Start 75s/);
  ui.absent(/Straight arm|Wrist rise/);
  assert.equal(ui.field("lift0").value, "Cup");
  ui.fill("kg0", 17);
  ui.click("›");
  ui.click("M 21");
  ui.seen(/Upcoming.*35s rest.*Wrist rise Left 21 kg.*Straight arm/);
  ui.absent(/Pause at top|Save workout/);
  ui.click("Today");
  assert.equal(ui.field("kg0").value, "17");
  ui.click("Save workout");
  ui.seen(/Completed.*Cup Left 17 kg.*Prescribed sets.*Cup Left 15 kg.*75s rest.*Pause at top/);
  ui.click("Change");
  ui.click("Edit");
  ui.click("Tu");
  ui.fill("lift0", "Lever");
  ui.fill("seconds", 0);
  ui.fill("note", "Slow release");
  ui.click("Save changes");
  ui.notice(/Saved to My programs/);
  ui.seen(/✓ Active · Earlier version Weekly split/);
  assert.equal(ui.count("Edit"), 2, "Old versions stay read-only");
  ui.click("Resume");
  ui.seen(/Completed.*Cup Left 17 kg.*75s rest.*Pause at top/);
  ui.absent(/Lever|Slow release/);
  ui.click("Change");
  ui.click("Select", 1);
  ui.click("Switch today");
  ui.seen(/No rest.*Lever.*Slow release/);
  assert.equal(ui.field("lift0").value, "Lever");
  ui.absent(/Start 75s|Rest timer/);
  ui.click("History");
  ui.seen(/Weekly split.*Cup Left 17 kg.*Prescribed sets.*Cup Left 15 kg.*75s rest.*Pause at top/);
  ui.absent(/Lever|Slow release/);
  ui.click("← Train");
  ui.click("Change");
  ui.click("Train now");
  assert.equal(prompts.length, 4, "Untouched Tuesday differs from Monday but is not an unsaved change");
  ui.seen(/Normal Base grip.*35s rest.*Wrist rise Left 10 kg.*Straight arm/);
  ui.rawAbsent(/train-day|Pause at top/);
  ui.click("Change");
  ui.click("Edit", 1);
  ui.fill("kg0", 28);
  ui.click("Save changes");
  ui.click("Resume");
  assert.equal(ui.field("kg0").value, "10");
  ui.click("Change");
  ui.click("Train now");
  assert.equal(ui.field("kg0").value, "28");
  ui.rawAbsent(/train-day/);
});

test("Demo.html retains a personal builder draft while a different workout is activated", () => {
  const ui = openDemo();
  onboard(ui);
  ui.click("Train");
  ui.click("Train now");
  ui.click("Change");
  ui.click("Create program");
  ui.fill("title", "Draft in progress");
  ui.fill("lift0", "Table curl");
  ui.click("Food");
  ui.click("Train");
  ui.click("Change");
  ui.click("Select");
  ui.click("Switch today");
  ui.week("2030-01-15");
  ui.click("Change");
  ui.click("Create program");
  assert.equal(ui.field("title").value, "Draft in progress");
  assert.equal(ui.field("lift0").value, "Table curl");
  ui.click("Save program");
  ui.seen(/Draft in progress/);
});
