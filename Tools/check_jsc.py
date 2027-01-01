"""Exercise the embedded bridge in JavaScriptCore. No Swift or iOS build is performed."""
from contextlib import contextmanager
import ctypes as C
import ctypes.util
import json
from pathlib import Path
import re
import textwrap

ROOT = Path(__file__).resolve().parents[1]
LIBRARY = (ctypes.util.find_library("javascriptcoregtk-4.1") or
           ctypes.util.find_library("JavaScriptCore"))
if not LIBRARY:
    raise SystemExit("JavaScriptCore GTK 4.1 or Apple's JavaScriptCore framework is required.")
lib = C.CDLL(LIBRARY)
Ref = C.c_void_p
Refs = C.POINTER(Ref)


def bind(name, result, *args):
    fn = getattr(lib, name)
    fn.argtypes, fn.restype = args, result
    return fn


new_context = bind("JSGlobalContextCreate", Ref, Ref)
release_context = bind("JSGlobalContextRelease", None, Ref)
new_string = bind("JSStringCreateWithUTF8CString", Ref, C.c_char_p)
release_string = bind("JSStringRelease", None, Ref)
str_capacity = bind("JSStringGetMaximumUTF8CStringSize", C.c_size_t, Ref)
str_copy = bind("JSStringGetUTF8CString", C.c_size_t, Ref, C.POINTER(C.c_char), C.c_size_t)
as_string = bind("JSValueToStringCopy", Ref, Ref, Ref, Refs)
make_value = bind("JSValueMakeString", Ref, Ref, Ref)
is_string = bind("JSValueIsString", C.c_bool, Ref, Ref)
protect = bind("JSValueProtect", None, Ref, Ref)
unprotect = bind("JSValueUnprotect", None, Ref, Ref)
evaluate = bind("JSEvaluateScript", Ref, Ref, Ref, Ref, Ref, C.c_int, Refs)
is_function = bind("JSObjectIsFunction", C.c_bool, Ref, Ref)
is_object = bind("JSValueIsObject", C.c_bool, Ref, Ref)
invoke = bind("JSObjectCallAsFunction", Ref, Ref, Ref, Ref, C.c_size_t, Refs, Refs)


def read_text(ctx, value):
    string = as_string(ctx, value, None)
    if not string:
        raise RuntimeError("JSValueToStringCopy failed")
    try:
        buffer = C.create_string_buffer(str_capacity(string))
        size = str_copy(string, buffer, len(buffer))
        if size == 0:
            raise RuntimeError("JSStringGetUTF8CString failed")
        return buffer.raw[:size - 1].decode("utf-8")
    finally:
        release_string(string)


def run_script(ctx, source):
    error = Ref()
    string = new_string(source.encode("utf-8"))
    try:
        value = evaluate(ctx, string, None, None, 1, C.byref(error))
        if error.value:
            raise RuntimeError(read_text(ctx, error))
        return value
    finally:
        release_string(string)


def call(ctx, fn, operation, state, payload):
    # Mirror DemoRuntime.run by passing three separate JS strings. Never interpolate input.
    args = (Ref * 3)()
    error = Ref()
    try:
        for i, text in enumerate([operation, state, json.dumps(payload, ensure_ascii=False, allow_nan=False)]):
            string = new_string(text.encode("utf-8"))
            try:
                args[i] = make_value(ctx, string)
                protect(ctx, args[i])
            finally:
                release_string(string)
        result = invoke(ctx, fn, None, len(args), args, C.byref(error))
        if error.value:
            raise RuntimeError(read_text(ctx, error))
        if not result or not is_string(ctx, result):
            raise RuntimeError("Expected a serialized JSON result")
        return read_text(ctx, result)
    finally:
        for value in args:
            if value:
                unprotect(ctx, value)


def walkthrough(ctx, fn):
    state = call(ctx, fn, "create", "{}", {})
    assert json.loads(state)["role"] == "guest"

    def send(action, **fields):
        nonlocal state
        state = call(ctx, fn, "apply", state, {"type": action, **fields})
        return json.loads(state)

    def client():
        snap = json.loads(state)
        return next(c for c in snap["clients"] if c["id"] == snap["selected"])

    send("role", role="client")
    send("onboard", goal="Build wrist control")
    assert client()["goal"] == "Build wrist control"
    send("pay", product="join", success=False, id="failed")
    assert client()["credits"] == 0 and not client()["until"]
    snap = send("pay", product="join", success=True, id="approved")
    assert client()["credits"] == 1 and client()["months"] == 1
    available = [slot["id"] for slot in snap["slots"] if not slot["client"]]
    send("book", id=available[0], note="Practice · left")
    assert client()["credits"] == 0
    snap = send("move", id=available[0], to=available[1])
    assert client()["credits"] == 0
    moved = next(s for s in snap["slots"] if s["id"] == available[1])
    assert moved["client"] == client()["id"] and moved["note"] == "Practice · left"
    send("cancel", id=available[1])
    assert client()["credits"] == 1
    send("pay", product="renew", success=True, id="renewal")
    assert client()["credits"] == 3 and client()["months"] == 2
    print("PASS  guest → client → onboarding, decline, join, reserve, move, cancel, renew")

    rows = client()["plan"]["moves"]
    before = state
    try:
        send("log", sets=[dict(rows[0], reps=0)], note="")
    except RuntimeError as error:
        assert "reps" in str(error)
    else:
        raise AssertionError("Invalid workout accepted")
    assert state == before
    note = 'Demo · left "hold" 💪'
    rows[0].update(kg=15.5, rpe=8.5)
    send("log", sets=rows, note=note)
    saved = client()["logs"][0]
    assert saved["sets"] == rows and saved["note"] == note
    print("PASS  rejected workout, JS exception recovery and Unicode log round trip")

    for text, kind, kcal in [("2 eggs", "meal", 144),
                             ("Set my goal to 2200 kcal and 140 g protein", "target", 2200)]:
        preview = json.loads(call(ctx, fn, "parse", "{}", {"text": text}))
        assert preview["type"] == kind and preview["kcal"] == kcal
        send(kind, name=preview["name"], kcal=kcal + 1, protein=preview["protein"])
    assert client()["meals"][0]["kcal"] == 145 and client()["target"]["kcal"] == 2201
    send("role", role="owner")
    assert client()["logs"][0]["note"] == note
    assert len(client()["payments"]) == 3
    print("PASS  meal and target parsing, edited confirmation, coach log and payment state")

    # Leave a simulated reservation in the archive, then switch to the other athlete.
    # Restoring must retain both records without restoring the coach session.
    send("role", role="client")
    send("book", id=available[0], note="Reload · wrist control")
    assert client()["credits"] == 2
    send("role", role="owner")
    snap = send("select", id="b")
    assert snap["role"] == "owner" and snap["selected"] == "b"
    archive = call(ctx, fn, "archive", state, {})
    assert json.loads(archive) == {
        "version": 1, "clients": snap["clients"], "slots": snap["slots"], "audit": snap["audit"]
    }, "Archive should contain durable records only"
    return archive


def check_restore(ctx, fn, archive):
    expected = json.loads(archive)
    invalid_roster = json.loads(archive)
    invalid_roster["clients"][0]["coach"] = "outside"
    invalid_slot = json.loads(archive)
    invalid_slot["slots"][0]["client"] = "outside"
    for invalid in ("{", json.dumps(dict(expected, version=999)),
                    json.dumps(invalid_roster), json.dumps(invalid_slot)):
        try:
            call(ctx, fn, "restore", invalid, {})
        except RuntimeError as error:
            assert "Unknown demo operation" not in str(error)
        else:
            raise AssertionError("Malformed or unsupported archive accepted")

    restored = call(ctx, fn, "restore", archive, {})
    state = json.loads(restored)
    assert state["role"] == "guest" and state["selected"] == "a"
    for field in ("clients", "slots", "audit"):
        assert state[field] == expected[field], f"Reload changed {field}"
    print("PASS  malformed and unsupported archives rejected, fresh context restored guest state")

    def project(state_json):
        return json.loads(call(ctx, fn, "project", state_json, {}))

    guest = project(restored)
    assert guest["role"] == "guest" and guest["selected"] == ""
    assert guest["clients"] == guest["slots"] == guest["audit"] == []
    client_state = call(ctx, fn, "apply", restored, {"type": "role", "role": "client"})
    view = project(client_state)
    alex = next(c for c in state["clients"] if c["id"] == "a")
    assert view["role"] == "client" and view["selected"] == "a"
    assert view["clients"] == [alex]
    assert view["slots"] == [slot for slot in state["slots"] if slot["client"] in ("", "a")]
    assert view["audit"] == []
    try:
        project(json.dumps(dict(state, role="client", selected="b")))
    except RuntimeError as error:
        assert "Invalid demo role" in str(error)
    else:
        raise AssertionError("Client was allowed to select another athlete")
    assert any(slot["client"] == "b" for slot in state["slots"])
    assert any(slot["client"] == "a" and slot["note"] == "Reload · wrist control"
               for slot in view["slots"])
    assert alex["credits"] == 2 and alex["months"] == 2
    assert [(p["id"], p["success"]) for p in alex["payments"]] == [
        ("renewal", True), ("approved", True), ("failed", False)
    ]
    assert alex["logs"][0]["sets"][0]["kg"] == 15.5
    assert alex["meals"][0]["kcal"] == 145 and alex["target"] == {"kcal": 2201, "protein": 140}
    print("PASS  guest privacy, client-only records, workout, edited nutrition, payments and booking")

    owner_state = call(ctx, fn, "apply", client_state, {"type": "role", "role": "owner"})
    owner = project(owner_state)
    assert owner["role"] == "owner" and {c["id"] for c in owner["clients"]} == {"a", "b"}
    assert owner["audit"] == [] and owner["slots"] == state["slots"]
    for member in owner["clients"]:
        assert member["meals"] == [] and member["target"] == {"kcal": 0, "protein": 0}
    coach_view = next(c for c in owner["clients"] if c["id"] == "a")
    for field in ("logs", "payments", "credits"):
        assert coach_view[field] == alex[field]
    again = call(ctx, fn, "apply", owner_state, {"type": "role", "role": "client"})
    assert project(again)["clients"] == [alex], "Owner redaction must preserve private records"
    print("PASS  owner roster and ledger retained, nutrition redacted without data loss")


def check_calendar(ctx, fn, archive):
    # Reuse only the v0.2 record schema without any new calendar fields. The
    # clock is local to this test's fresh JSContext, including credit actions.
    start = "2028-02-26T15:00:00.000Z"  # 23:00 SGT
    run_script(ctx, 'Date.now = () => Date.parse("2028-02-26T15:00:00.000Z")')
    records = json.loads(archive)
    records["slots"] = [
        {"id":"elapsed", "date":start, "client":"", "note":""},
        {"id":"private-b", "date":"2028-02-26T16:00:00.000Z", "client":"b", "note":"Private focus"},
        {"id":"first", "date":"2028-02-27T16:00:00.000Z", "client":"", "note":""},
        {"id":"second", "date":"2028-02-28T03:00:00.000Z", "client":"", "note":""},
        {"id":"private-a", "date":"2028-02-29T15:00:00.000Z", "client":"a", "note":"Private move"},
        {"id":"march", "date":"2028-02-29T16:00:00.000Z", "client":"", "note":""}
    ]
    alex = next(c for c in records["clients"] if c["id"] == "a")
    alex["until"] = "2028-03-26T15:00:00.000Z"
    state = call(ctx, fn, "restore", json.dumps(records), {})

    def send(action, **fields):
        nonlocal state
        state = call(ctx, fn, "apply", state, {"type": action, **fields})
        return next(c for c in json.loads(state)["clients"] if c["id"] == "a")

    def calendar(**query):
        result = call(ctx, fn, "calendar", state, query)
        assert not any(text in result for text in ("Private", "private-", "Taylor Example", "Morgan Example"))
        data = json.loads(result)
        assert all(set(time) == {"date", "kind"} for d in data["days"] for time in d["times"])
        return data

    try:
        calendar()
    except RuntimeError as error:
        assert "Unknown demo operation" not in str(error)
    else:
        raise AssertionError("Calendar exposed to a guest")

    send("role", role="client")
    feb = calendar()
    assert feb["selected"] == "2028-02-29" and feb["today"] == "2028-02-26"
    assert feb["leading"] == 1 and len(feb["days"]) == 29
    assert [d["level"] for d in feb["days"][-5:]] == [
        "past", "unavailable", "full", "plentiful", "full"
    ]
    assert feb["days"][-1]["mine"] == 1 and feb["days"][-1]["times"][0]["kind"] == "mine"
    assert feb["days"][-3]["times"][0]["kind"] == "booked"
    assert calendar(day="2028-03-31", offset=-1)["selected"] == "2028-02-29"
    assert calendar(day="2028-12-31", offset=1)["selected"] == "2029-01-31"
    assert calendar(day="2028-03-01")["days"][0]["level"] == "limited"
    midnight = 1835452800000  # 2028-03-01 00:00 SGT
    assert calendar(now=midnight - 1)["today"] == "2028-02-29"
    assert calendar(now=midnight)["today"] == "2028-03-01"
    assert calendar(now=midnight)["days"][0]["total"] == 0

    send("role", role="owner")
    send("select", id="b")
    coach = calendar()
    assert coach["selected"] == "2028-02-27"
    assert all(d["mine"] == 0 for d in coach["days"])
    assert coach["days"][-1]["times"][0]["kind"] == "booked"
    send("role", role="client")
    assert send("move", id="private-a", to="march")["credits"] == alex["credits"]
    assert calendar()["selected"] == "2028-03-01"
    assert calendar(day="2028-02-29")["days"][-1]["open"] == 1
    assert send("cancel", id="march")["credits"] == alex["credits"] + 1
    assert calendar(day="2028-03-01")["days"][0]["level"] == "limited"
    assert send("book", id="first", note="Private sample")["credits"] == alex["credits"]
    assert calendar()["days"][-2]["mine"] == 1
    print("PASS  v0.2 archive calendar, Singapore boundaries, anonymous occupancy and credits")


def check_slot_times(ctx, fn, archive):
    # A one-hour slot at 23:30 belongs only to its starting day. Store the
    # records out of order to distinguish their archive order from time order.
    records = json.loads(archive)
    dates = [f"2029-05-31T{h}:30:00.000Z" for h in range(15, 20)]
    records["slots"] = [
        {"id": f"hidden-{i}", "date": dates[i], "client": client,
         "note": "Private note" if client else ""}
        for i, client in [(3, "b"), (4, ""), (0, ""), (2, "a"), (1, "")]
    ]
    restored = call(ctx, fn, "restore", json.dumps(records), {})
    run_script(ctx, 'Date.now = () => Date.parse("2029-05-31T14:00:00.000Z")')
    for role in ("client", "owner"):
        state = call(ctx, fn, "apply", restored, {"type":"role", "role":role})
        before = call(ctx, fn, "archive", state, {})
        assert json.loads(before) == records
        may = json.loads(call(ctx, fn, "calendar", state, {"day":"2029-05-31"}))
        june = json.loads(call(ctx, fn, "calendar", state, {"day":"2029-05-31", "offset":1}))
        assert may["days"][-1]["times"] == [{"date":dates[0], "kind":"open"}]
        first = june["days"][0]
        kinds = ["open", "mine" if role == "client" else "booked", "booked", "open"]
        assert first["times"] == [{"date":d, "kind":k} for d, k in zip(dates[1:], kinds)]
        assert (first["total"], first["open"], first["mine"]) == (4, 2, kinds.count("mine"))
        assert call(ctx, fn, "archive", state, {}) == before
        if role == "client":
            view = json.loads(call(ctx, fn, "project", state, {}))
            actionable = {s["date"] for s in view["slots"]}
            assert actionable == set(dates) - {dates[3]}
            assert view["clients"] == [c for c in records["clients"] if c["id"] == "a"]
    print("PASS  ordered and private slot times across Singapore midnight, saved credits unchanged")


def rejected(ctx, fn, operation, state, **payload):
    try:
        call(ctx, fn, operation, state, payload)
    except RuntimeError as error:
        assert "Unknown demo operation" not in str(error)
    else:
        raise AssertionError(f"Invalid {operation} accepted")


def check_training(ctx, fn, archive):
    # Start with the v0.4 client fields, including legacy workout history.
    records = json.loads(archive)
    fields = ("id", "coach", "name", "goal", "plan", "logs", "credits", "months",
              "until", "payments", "meals", "target")
    records["clients"] = [{key: c[key] for key in fields} for c in records["clients"]]
    original = next(c for c in records["clients"] if c["id"] == "a")
    run_script(ctx, 'Date.now = () => Date.parse("2028-12-31T15:59:59.999Z")')
    state = call(ctx, fn, "restore", json.dumps(records), {})
    rejected(ctx, fn, "training", state)

    def send(action, **fields):
        nonlocal state
        state = call(ctx, fn, "apply", state, {"type": action, **fields})

    def training(**query):
        return json.loads(call(ctx, fn, "training", state, query))

    send("role", role="client")
    rejected(ctx, fn, "training", json.dumps(dict(json.loads(state), selected="b")))
    picker = training()
    assert picker["active"] is None and picker["today"] == picker["selected"] == "2028-12-31"
    coach = next(p for p in picker["programs"] if p["source"] == "coach")
    assert coach["moves"] == original["plan"]["moves"]
    send("startProgram", id=coach["id"])
    assigned = training()["active"]
    assert assigned["start"] == "2028-12-31" and training()["days"][6]["state"] == "training"
    send("role", role="owner")
    send("assign", plan={"title": "New assignment", "moves": coach["moves"][:1]})
    assert training()["active"] == assigned
    send("select", id="b")
    assert training()["active"] is None
    assert "New assignment" not in json.dumps(training())
    send("role", role="client")
    assert "New assignment" in [p["title"] for p in training()["programs"]]
    print("PASS  v0.4 picker, confirmed coach plan, safe reassignment and roster isolation")

    template = {"title": "Sunday + Monday", "kind": "weekly", "weekdays": [0, 6],
                "moves": coach["moves"][:2], "note": "Slow return", "rest": 75}
    send("createProgram", program=template)
    assert training()["active"] == assigned
    mine = next(p for p in training()["programs"] if p["source"] == "mine")
    send("startProgram", id=mine["id"])
    week = training()
    active = week["active"]
    assert all(active[key] == value for key, value in template.items())
    assert week["days"][0]["key"] == "2028-12-25" and week["days"][6]["number"] == 31
    assert training(offset=1)["selected"] == "2029-01-07"
    log = {"day": week["today"], "runID": active["runID"],
           "sets": [dict(template["moves"][0], reps=9)], "note": "Actual"}
    rejected(ctx, fn, "apply", state, type="log", **dict(log, day="2029-01-01"))
    send("log", **log)
    rejected(ctx, fn, "apply", state, type="log", **log)
    assert training()["days"][6]["state"] == "completed"
    run_script(ctx, 'Date.now = () => Date.parse("2028-12-31T16:00:00.000Z")')
    monday = training()
    assert monday["today"] == monday["selected"] == "2029-01-01"
    assert [d["state"] for d in monday["days"]] == ["training"] + ["rest"] * 5 + ["upcoming"]
    assert training(offset=-1)["days"][6]["state"] == "completed"
    assert training(offset=1)["days"][0]["state"] == "upcoming"
    print("PASS  weekly builder, Singapore New Year rollover, future and duplicate log guards")
    after = call(ctx, fn, "archive", state, {})
    durable = json.loads(after)
    assert durable["slots"] == records["slots"]
    updated = next(c for c in durable["clients"] if c["id"] == "a")
    assert updated["logs"][1:] == original["logs"]
    for key in ("credits", "months", "until", "payments", "meals", "target"):
        assert updated[key] == original[key]
    return after


def check_normal(ctx, fn, archive):
    # Fresh JS contexts must retain the run ID, actuals and frozen prescription.
    run_script(ctx, 'Date.now = () => Date.parse("2028-12-31T16:00:00.000Z")')
    invalid = json.loads(archive)
    next(c for c in invalid["clients"] if c["id"] == "a")["activeProgram"]["moves"] = []
    rejected(ctx, fn, "restore", json.dumps(invalid))
    state = call(ctx, fn, "restore", archive, {})
    state = call(ctx, fn, "apply", state, {"type": "role", "role": "client"})
    alex = json.loads(call(ctx, fn, "project", state, {}))["clients"][0]
    week = json.loads(call(ctx, fn, "training", state, {}))
    saved = alex["logs"][0]
    assert week["active"]["runID"] == saved["runID"]
    assert saved["day"] == "2028-12-31" and saved["programTitle"] == week["active"]["title"]
    assert saved["prescribed"] == week["active"]["moves"] and saved["sets"][0]["reps"] == 9
    assert week["active"]["moves"][0]["reps"] == 8
    program = {"title": "Grip drill", "kind": "normal", "weekdays": [],
               "moves": saved["sets"], "note": "Brief hold", "rest": 60}
    state = call(ctx, fn, "apply", state, {"type": "createProgram", "program": program})
    menu = json.loads(call(ctx, fn, "training", state, {}))
    assert menu["active"] == week["active"]
    normal = next(p for p in menu["programs"] if p["title"] == program["title"])
    state = call(ctx, fn, "apply", state, {"type": "startProgram", "id": normal["id"]})
    run = json.loads(call(ctx, fn, "training", state, {}))["active"]
    assert run["kind"] == "normal" and "start" not in run and run["weekdays"] == []
    for note in ("First", "Second"):
        state = call(ctx, fn, "apply", state, {"type": "log", "runID": run["runID"],
                                             "sets": run["moves"], "note": note})
    rebuilt = call(ctx, fn, "archive", state, {})
    again = call(ctx, fn, "restore", rebuilt, {})
    client = call(ctx, fn, "apply", again, {"type": "role", "role": "client"})
    assert json.loads(call(ctx, fn, "training", client, {}))["active"] == run
    current = json.loads(call(ctx, fn, "project", client, {}))["clients"][0]
    assert current["logs"][2:] == alex["logs"] and current["plan"] == alex["plan"]
    assert [w["note"] for w in current["logs"][:2]] == ["Second", "First"]
    assert all("day" not in w and w["date"] for w in current["logs"][:2])
    owner = call(ctx, fn, "apply", again, {"type": "role", "role": "owner"})
    other = call(ctx, fn, "apply", owner, {"type": "select", "id": "b"})
    result = json.loads(call(ctx, fn, "training", other, {}))
    assert result["active"] is None and not any(p["source"] == "mine" for p in result["programs"])
    print("PASS  restored targets vs actuals, undated repeatable Normal workouts and retained history")


@contextmanager
def bridge():
    store = (ROOT / "App/Store.swift").read_text(encoding="utf-8")
    sources = re.search(r"for script in (\[.*?\]) \{", store)
    wrapper = re.search(r'let function = js\.evaluateScript\("""\n(.*?)\n\s*"""\)', store, re.S)
    assert sources and wrapper, "Could not extract the resource list and bridge from Store.swift"
    scripts = json.loads(sources[1])
    assert scripts == ["core", "nutrition"]
    ctx = new_context(None)
    if not ctx:
        raise RuntimeError("Could not start JavaScriptCore")
    try:
        for script in scripts:
            run_script(ctx, (ROOT / "Shared" / (script + ".js")).read_text(encoding="utf-8"))
        fn = run_script(ctx, textwrap.dedent(wrapper[1]))
        assert fn and is_object(ctx, fn) and is_function(ctx, fn)
        protect(ctx, fn)
        try:
            yield ctx, fn
        finally:
            unprotect(ctx, fn)
    finally:
        release_context(ctx)


def check_revisions(archive):
    # Simulate an installed v0.5 weekly plan and log without v0.6 metadata.
    old = json.loads(archive)
    original = next(c for c in old["clients"] if c["id"] == "a")
    for log in original["logs"]:
        log.pop("prescribedNote", None)
        log.pop("prescribedRest", None)
    left, right = original["activeProgram"]["moves"]
    monday = {"weekday": 0, "moves": [left], "rest": 60, "note": "Controlled curl"}
    wednesday = {"weekday": 2, "moves": [dict(right, kg=16, reps=6, rpe=8.5), left],
                 "rest": 105, "note": "Pause at the top"}
    split = {"title": "Alternating arms", "kind": "weekly", "weekdays": [0, 2],
             "workouts": [monday, wednesday]}
    updated = dict(wednesday, moves=[dict(right, reps=12)], rest=45, note="Lighter return")
    revision = dict(split, workouts=[monday, updated])

    # Helpers always use the current JSContext. Only serialized records survive a restart.
    def send(action, **fields):
        nonlocal state
        state = call(ctx, fn, "apply", state, {"type": action, **fields})

    def training():
        return json.loads(call(ctx, fn, "training", state, {}))

    def logs():
        return json.loads(call(ctx, fn, "project", state, {}))["clients"][0]["logs"]

    def check_log(saved, target):
        assert saved["prescribed"] == target["moves"]
        assert saved["prescribedRest"] == target["rest"] and saved["prescribedNote"] == target["note"]

    with bridge() as (ctx, fn):
        run_script(ctx, 'Date.now = () => Date.parse("2028-12-31T16:00:00Z")')
        state = call(ctx, fn, "restore", json.dumps(old), {})
        send("role", role="client")
        assert logs() == original["logs"] and training()["active"] == original["activeProgram"]
        for bad in ([monday], [monday, monday], [monday, dict(wednesday, moves=[])]):
            rejected(ctx, fn, "apply", state, type="createProgram", program=dict(split, workouts=bad))
        send("createProgram", program=split)
        choices = training()
        first = next(p for p in choices["programs"] if p["title"] == split["title"])
        assert first["id"] in choices["editableIDs"]
        send("startProgram", id=first["id"])
        active = training()["active"]
        assert active["workouts"] == split["workouts"] and active["start"] == "2029-01-01"
        send("editProgram", id=first["id"], program=revision)
        menu = training()
        assert menu["active"] == active and first["id"] not in menu["editableIDs"]
        revised = next(p for p in menu["programs"] if p["title"] == split["title"]
                       and p["id"] in menu["editableIDs"])
        assert revised["id"] != active["id"] and revised["workouts"] == revision["workouts"]
        unique = dict(revision, title="Rejected edit")
        forbidden = [p["id"] for p in menu["programs"] if p["source"] != "mine"]
        for key in [first["id"], "b-mine-1", *forbidden]:
            rejected(ctx, fn, "apply", state, type="editProgram", id=key, program=unique)
        for forged in (dict(unique, id="b-mine-1"), dict(unique, source="coach")):
            rejected(ctx, fn, "apply", state, type="editProgram", id=revised["id"], program=forged)
        send("role", role="owner")
        rejected(ctx, fn, "apply", state, type="editProgram", id=revised["id"], program=unique)
        assert not training()["editableIDs"] and revised["id"] not in [p["id"] for p in training()["programs"]]
        assert "myPrograms" not in json.loads(call(ctx, fn, "project", state, {}))["clients"][0]
        frozen = call(ctx, fn, "archive", state, {})
        print("PASS  v0.5 import, per-day validation, safe revisions, stale and unauthorized edit guards")

    with bridge() as (ctx, fn):
        # Wednesday SGT. Backfill Monday and then log Wednesday on the original running plan.
        run_script(ctx, 'Date.now = () => Date.parse("2029-01-02T16:00:00Z")')
        invalid = json.loads(frozen)
        next(c for c in invalid["clients"] if c["id"] == "a")["activeProgram"]["workouts"].pop()
        rejected(ctx, fn, "restore", json.dumps(invalid))
        state = call(ctx, fn, "restore", frozen, {})
        assert json.loads(state)["role"] == "guest"
        send("role", role="client")
        assert training()["active"] == active and revised["id"] in training()["editableIDs"]
        assert [d["state"] for d in training()["days"][:3]] == ["training", "rest", "training"]
        rejected(ctx, fn, "apply", state, type="log", runID=active["runID"], day="2029-01-02", sets=[left])
        for day, target in (("2029-01-01", monday), ("2029-01-03", wednesday)):
            send("log", runID=active["runID"], day=day, sets=[dict(right, reps=4)], note="Actual")
            check_log(logs()[0], target)
        history = logs()
        assert history[2:] == original["logs"]
        send("startProgram", id=revised["id"])
        run = training()["active"]
        assert run["runID"] != active["runID"] and run["workouts"] == revision["workouts"]
        rejected(ctx, fn, "apply", state, type="log", runID=active["runID"], day="2029-01-03", sets=[right])
        send("log", runID=run["runID"], day="2029-01-03", sets=[right])
        check_log(logs()[0], updated)
        after = call(ctx, fn, "archive", state, {})

    with bridge() as (ctx, fn):
        run_script(ctx, 'Date.now = () => Date.parse("2029-01-09T16:00:00Z")')
        state = call(ctx, fn, "restore", after, {})
        send("role", role="client")
        assert training()["active"] == run and training()["days"][2]["state"] == "training"
        assert logs()[1:] == history
        check_log(logs()[0], updated)
        print("PASS  fresh-context revisions, scheduled moves, rest and notes, retained history after activation")


def check_chat():
    # Only the native dispatcher's archived JSON crosses the three JS contexts.
    # A leap-day session ends at 16:00 UTC (midnight in Singapore).
    late = 'Date.now = () => Date.parse("2032-02-29T15:59:59.000Z")'
    midnight = 'Date.now = () => Date.parse("2032-02-29T16:00:00.000Z")'

    def send(action, **fields):
        nonlocal state
        state = call(ctx, fn, "apply", state, {"type": action, **fields})

    def food():
        return json.loads(call(ctx, fn, "food", state, {}))

    def message(text):
        send("chat", text=text)
        result = food()
        history = result["messages"]
        assert any(m["role"] == "user" and m["text"] == text for m in history)
        assert history[-1]["role"] == "assistant" and history[-1]["text"].strip()
        assert len({m["id"] for m in history}) == len(history)
        return result

    def deny(action, **fields):
        rejected(ctx, fn, "apply", state, type=action, **fields)

    def saved():
        return call(ctx, fn, "archive", state, {})

    zero = {"kcal": 0, "protein": 0}
    with bridge() as (ctx, fn):
        run_script(ctx, late)
        state = call(ctx, fn, "create", "{}", {})
        rejected(ctx, fn, "food", state)
        deny("chat", text="2 eggs")
        send("role", role="client")
        send("onboard", goal="Practice grip")
        before = json.loads(saved())
        forged = json.dumps(dict(json.loads(state), selected="b"))
        rejected(ctx, fn, "food", forged)
        rejected(ctx, fn, "apply", forged, type="chat", text="2 eggs")
        send("chatOpen")
        initial = food()
        assert initial["messages"] and initial["today"] == "2032-02-29"
        send("chatOpen")
        assert food()["messages"] == initial["messages"]
        message("I had rice and chicken")
        message("150 g")
        first = message("100 g")["pending"]
        assert first["type"] == "meal" and (first["kcal"], first["protein"]) == (360, 35.1)
        draft = message("actually 200 g rice")["pending"]
        assert draft["id"] != first["id"] and draft["day"] == initial["today"]
        assert (draft["kcal"], draft["protein"]) == (425, 36.4)
        summary = message("How much protein is left?")
        assert summary["pending"] == draft and summary["target"] == initial["target"]
        assert summary["totals"] == zero and not summary["meals"]
        deny("chatManual")
        deny("meal", name="Bypass", kcal=1, protein=1)
        deny("target", kcal=2000, protein=125)
        deny("chatDiscard", id=first["id"])
        deny("chatConfirm", id=first["id"], name="Stale", kcal=360, protein=35.1)
        assert food() == summary
        pending_archive = saved()
        print("PASS  private chat, one greeting, portion follow-ups, correction and superseded draft rejection")

    with bridge() as (ctx, fn):
        run_script(ctx, late)
        # Never allow replay by attaching the other client's transcript,
        # inventing a message role or changing a draft's quantity outside bounds.
        for mutate in (lambda h: h.update(client="b"),
                       lambda h: h["messages"][0].update(role="owner"),
                       lambda h: h["pending"].update(protein=-10)):
            invalid = json.loads(pending_archive)
            mutate(next(c for c in invalid["clients"] if c["id"] == "a")["chat"])
            rejected(ctx, fn, "restore", json.dumps(invalid))
        state = call(ctx, fn, "restore", pending_archive, {})
        rejected(ctx, fn, "food", state)
        send("role", role="client")
        assert food() == summary
        meal = {"id": draft["id"], "name": "Synthetic meal · 米饭", "kcal": 411, "protein": 34.5}
        for bad in (dict(meal, kcal=0), dict(meal, protein=-1), dict(meal, name=" ")):
            deny("chatConfirm", **bad)
        assert food() == summary
        send("chatConfirm", **meal)
        deny("chatConfirm", **meal)
        result = food()
        assert result["pending"] is None and len(result["meals"]) == 1
        assert result["totals"] == {"kcal": 411, "protein": 34.5}
        old = result["meals"][0]
        assert old["name"] == meal["name"]
        deny("chatEdit", index=-1)
        deny("chatEdit", index=1)
        send("chatEdit", index=0)
        edit = food()["pending"]
        assert edit["editIndex"] == 0 and edit["name"] == meal["name"]
        deny("chatEdit", index=0)
        stale = json.loads(saved())
        next(c for c in stale["clients"] if c["id"] == "a")["meals"][0]["name"] = "Changed elsewhere"
        rejected(ctx, fn, "restore", json.dumps(stale))
        send("chatDiscard", id=edit["id"])
        deny("chatConfirm", **dict(meal, id=edit["id"]))
        assert food()["meals"] == [old]
        send("chatManual")
        manual = food()["pending"]
        send("chatConfirm", id=manual["id"], name="Synthetic snack", kcal=120, protein=4)
        assert food()["totals"] == {"kcal": 531, "protein": 38.5}
        print("PASS  restored proposal, validated confirmation, replay protection, discard and manual meal")

        goal = message("Set my goal to 2100 kcal and 142 g protein")["pending"]
        assert goal["type"] == "target" and food()["target"] == initial["target"]
        send("chatConfirm", id=goal["id"], name=goal["name"], kcal=2150, protein=141)
        advice = message("What should I eat?")
        assert advice["pending"] is None and advice["target"] == {"kcal": 2150, "protein": 141}
        assert advice["totals"] == {"kcal": 531, "protein": 38.5}
        pending = message("2 eggs")
        eggs = pending["pending"]
        assert eggs["type"] == "meal" and eggs["kcal"] == 144
        send("role", role="owner")
        for athlete in ("a", "b"):
            send("select", id=athlete)
            rejected(ctx, fn, "food", state)
            deny("chat", text="3 eggs")
            deny("chatConfirm", id=eggs["id"], name="Eggs", kcal=144, protein=12.6)
            deny("chatEdit", index=0)
            view = json.loads(call(ctx, fn, "project", state, {}))
            assert all("chat" not in c and c["meals"] == [] and c["target"] == zero for c in view["clients"])
            assert "Synthetic snack" not in json.dumps(view)
        after = saved()
        raw = json.loads(after)
        assert raw["clients"][1] == before["clients"][1] and raw["slots"] == before["slots"]
        assert not any(text in json.dumps(raw["audit"]) for text in ("Synthetic snack", "200 g rice"))
        print("PASS  edited goal, read-only meal suggestion, unmodified second client and coach redaction")

    with bridge() as (ctx, fn):
        run_script(ctx, midnight)
        state = call(ctx, fn, "restore", after, {})
        assert json.loads(state)["role"] == "guest"
        send("role", role="client")
        today = food()
        assert today["today"] == "2032-03-01" and today["totals"] == zero
        assert today["target"] == advice["target"] and today["meals"] == pending["meals"]
        assert today["messages"] == pending["messages"] and today["pending"] is None
        deny("chatConfirm", id=eggs["id"], name="Eggs", kcal=144, protein=12.6)
        send("chatEdit", index=1)
        edit = food()["pending"]
        assert edit["editIndex"] == 1 and edit["name"] == old["name"]
        send("chatConfirm", id=edit["id"], name="Corrected meal", kcal=400, protein=32)
        revised = food()
        assert revised["totals"] == zero and len(revised["meals"]) == 2
        assert revised["meals"][0] == today["meals"][0]
        assert revised["meals"][1] == dict(old, name="Corrected meal", kcal=400, protein=32)
        state = call(ctx, fn, "restore", saved(), {})
        send("role", role="client")
        assert food() == revised
        print("PASS  Singapore midnight, expired draft rejection and date-preserving diary edit on relaunch")


def history_records(week):
    # A rollover can change the Today announcement and the year in a month title.
    # All underlying days, meals, corrections, references and totals must match.
    return [{k: v for k, v in d.items() if k not in ("spoken", "monthTitle")} for d in week["days"]]


def check_food_week():
    # The untouched v0.7 dispatcher from 67404e2c7c23b9845dc172e0e15b0264b4f091b9
    # produced this synthetic fixture at Sunday 23:59:59 Singapore time. Only
    # metadata exists for the two fictional attachments.
    baseline = (ROOT / "Tests/v07-archive.json").read_bytes()
    previous = json.loads(baseline)
    sunday = 'Date.now = () => Date.parse("2028-12-31T15:59:59.000Z")'
    monday = 'Date.now = () => Date.parse("2028-12-31T16:00:00.000Z")'
    zero = {"kcal": 0, "protein": 0}
    photo = {"kind": "photo", "id": "ce634da8-7b97-492e-8de1-2eb7091f404d", "bytes": 4096}
    video = {"kind": "video", "id": "ab1d0531-79cd-43b3-82ee-0b8c1d701cb7", "bytes": 16384}

    def send(action, **fields):
        nonlocal state
        state = call(ctx, fn, "apply", state, {"type": action, **fields})

    def query(op="foodWeek", **fields):
        return json.loads(call(ctx, fn, op, state, fields))

    def media(meal):
        return [m["attachment"] for m in meal["references"] if "attachment" in m]

    def confirm(label, kcal, protein):
        key = query("food")["pending"]["id"]
        send("chatConfirm", id=key, name=label, kcal=kcal, protein=protein)

    with bridge() as (ctx, fn):
        run_script(ctx, sunday)
        state = call(ctx, fn, "restore", baseline.decode("utf-8"), {})
        assert call(ctx, fn, "archive", state, {}).encode("utf-8") == baseline
        rejected(ctx, fn, "foodWeek", state)
        send("role", role="client")
        rejected(ctx, fn, "foodWeek", json.dumps(dict(json.loads(state), selected="b")))
        rejected(ctx, fn, "foodWeek", state, day="2029-02-29")
        rejected(ctx, fn, "foodWeek", state, offset=2)
        legacy = query("food")
        assert legacy["target"] == {"kcal": 2050, "protein": 140}
        assert legacy["pending"]["name"] == "2 eggs" and legacy["pending"]["kcal"] == 144
        assert [m["attachment"]["kind"] for m in legacy["messages"] if "attachment" in m] == ["photo", "video"]
        week = query()
        assert week["today"] == week["end"] == "2028-12-31" and week["start"] == "2028-12-25"
        assert [d["day"] for d in week["days"]] == [f"2028-12-{i}" for i in range(25, 32)]
        assert all(d["totals"] == zero and d["meals"] == [] for d in week["days"][:-1])
        last = week["days"][-1]
        assert week["totals"] == last["totals"] == {"kcal": 360, "protein": 35.1}
        assert len(last["meals"]) == 1
        bowl = last["meals"][0]
        assert bowl["index"] == 0 and bowl["name"] == "Legacy bowl"
        assert bowl["references"] == [] and bowl["corrections"] == []
        assert call(ctx, fn, "archive", state, {}).encode("utf-8") == baseline
        print("PASS  exact v0.7 archive round trip, legacy totals, pending meal and no invented references")

        run_script(ctx, monday)
        fresh = query()
        assert fresh["today"] == fresh["start"] == "2029-01-01" and fresh["end"] == "2029-01-07"
        assert fresh["totals"] == zero and query("food")["pending"] is None
        assert history_records(query(offset=-1)) == history_records(week)
        assert query(day="2028-12-31", offset=1) == fresh
        assert query(now=1861891199000)["today"] == "2028-12-31"
        rejected(ctx, fn, "apply", state, type="chatConfirm", id=legacy["pending"]["id"],
                 name="Expired", kcal=144, protein=12.6)
        removed = dict(photo, id="d3f23df5-cf69-451a-abe9-0c93a0365b5f")
        send("chatMedia", attachment=removed)
        send("chatMedia", attachment=photo)
        send("chat", text="2 eggs")
        draft = query("food")
        assert [m["attachment"] for m in draft["draftMedia"]] == [removed, photo]
        unlinkID = draft["draftMedia"][0]["id"]
        send("chatUnlink", id=unlinkID)
        rejected(ctx, fn, "apply", state, type="chatUnlink", id=unlinkID)
        unlinked = query("food")
        assert unlinked["draftMedia"] == draft["draftMedia"][1:]
        assert unlinked["messages"] == draft["messages"] and unlinked["pending"] == draft["pending"]
        assert query() == fresh
        confirm("Monday eggs", 144, 12.6)
        initial = query()["days"][0]["meals"][0]
        assert media(initial) == [photo]
        rejected(ctx, fn, "apply", state, type="chatUnlink", id=draft["draftMedia"][1]["id"])
        assert any(m["role"] == "user" and m["text"] == "2 eggs" for m in initial["references"])
        assert initial["corrections"] == []
        send("chatMedia", attachment=video)
        send("chat", text="150 g rice and 100 g chicken")
        assert query()["totals"] == {"kcal": 144, "protein": 12.6}
        assert query()["days"][0]["meals"] == [initial]
        confirm("Monday bowl", 360, 35.1)
        logged = query()
        assert logged["totals"] == logged["days"][0]["totals"] == {"kcal": 504, "protein": 47.7}
        meals = {m["index"]: m for m in logged["days"][0]["meals"]}
        assert media(meals[0]) == [video] and media(meals[1]) == [photo]
        assert len(meals[0]["ingredients"]) == 2 and all(isinstance(s, str) for s in meals[0]["ingredients"])
        ids = [{m["id"] for m in meals[i]["references"]} for i in (0, 1)]
        assert ids[0].isdisjoint(ids[1])
        assert query(offset=-1)["days"][-1]["meals"][0]["index"] == 2
        archive = call(ctx, fn, "archive", state, {})
        print("PASS  Singapore year boundary, confirmed-only totals, unlinking, private photo and video references")

    with bridge() as (ctx, fn):
        run_script(ctx, 'Date.now = () => Date.parse("2029-01-07T16:00:00Z")')
        state = call(ctx, fn, "restore", archive, {})
        send("role", role="client")
        assert query()["totals"] == zero and history_records(query(offset=-1)) == history_records(logged)
        send("chatEdit", index=1)
        assert history_records(query(offset=-1)) == history_records(logged)
        confirm("Revised eggs", 200, 17)
        revised = query(offset=-1)
        assert revised["totals"] == {"kcal": 560, "protein": 52.1}
        assert query()["totals"] == query("food")["totals"] == zero
        corrected = next(m for m in revised["days"][0]["meals"] if m["index"] == 1)
        assert corrected["date"] == initial["date"] and corrected["name"] == "Revised eggs"
        assert media(corrected) == [photo]
        assert ids[1].issubset({m["id"] for m in corrected["references"]})
        assert len(corrected["corrections"]) == 1
        old = corrected["corrections"][0]
        assert old["date"] == "2029-01-07T16:00:00.000Z"
        assert all(old[k] == initial[k] for k in ("name", "kcal", "protein"))
        send("role", role="owner")
        for athlete in ("a", "b"):
            send("select", id=athlete)
            rejected(ctx, fn, "foodWeek", state, day="2029-01-01")
            coach = json.dumps(query("project"))
            assert not any(v in coach for v in (photo["id"], video["id"], "Monday bowl", "Revised eggs"))
        saved = call(ctx, fn, "archive", state, {})
        raw = json.loads(saved)
        assert raw["clients"][1] == previous["clients"][1] and raw["slots"] == previous["slots"]
        assert not any(v in json.dumps(raw["audit"]) for v in (photo["id"], video["id"], "Monday bowl"))
        state = call(ctx, fn, "restore", saved, {})
        send("role", role="client")
        assert query(offset=-1) == revised and query("food")["target"] == legacy["target"]
        print("PASS  past-week correction, original media and targets preserved after relaunch, owner denied")


def check_history_labels():
    # Exact v0.8 JS resources and Store.swift wrapper, commit
    # 281bd38a95676eb21bd5b133ed501a6a2a932095, at 18:00 in Singapore.
    # Two fictional attachment descriptors, no files or personal information.
    original = (ROOT / "Tests/v08-archive.json").read_bytes()
    with bridge() as (ctx, fn):
        def query(**fields):
            return json.loads(call(ctx, fn, "foodWeek", state, fields))

        def role(name):
            nonlocal state
            state = call(ctx, fn, "apply", state, {"type": "role", "role": name})

        run_script(ctx, 'Date.now = () => Date.parse("2026-12-31T10:00:00Z")')
        state = call(ctx, fn, "restore", original.decode("utf-8"), {})
        rejected(ctx, fn, "foodWeek", state)
        role("client")
        pending = json.loads(call(ctx, fn, "food", state, {}))["pending"]
        assert pending["kcal"] == 130 and pending["day"] == "2026-12-31"
        week = query()
        thursday, friday = week["days"][3:5]
        assert thursday["totals"] == week["totals"] == {"kcal": 216, "protein": 18.9}
        meal, = thursday["meals"]
        assert meal["date"] == "2026-12-31T10:00:00.000Z" and meal["name"] == "3 eggs"
        assert [r["text"] for r in meal["references"]] == [
            "Example photo", "Example clip", "I had 2 eggs", "Actually 3 eggs"]
        assert [r["attachment"]["kind"] for r in meal["references"] if "attachment" in r] == ["photo", "video"]
        assert meal["corrections"] == [dict(name="2 eggs", kcal=144, protein=12.6, date=meal["date"])]
        assert call(ctx, fn, "archive", state, {}).encode("utf-8") == original
        print("PASS  v0.8 archive round trip, meal correction, both media references and pending estimate")

        assert week["label"] == "This week" and week["range"] == "28 Dec–3 Jan"
        assert all(part in week["spoken"] for part in ("28 December 2026", "3 January 2027", "Singapore"))
        assert [d["weekday"] for d in week["days"]] == "Mon Tue Wed Thu Fri Sat Sun".split()
        assert [d["number"] for d in week["days"]] == [28, 29, 30, 31, 1, 2, 3]
        assert (thursday["monthTitle"], friday["monthTitle"]) == ("December 2026", "January 2027")
        assert (thursday["shortDate"], friday["shortDate"]) == ("31 Dec", "1 Jan")
        assert all(part in thursday["spoken"] for part in ("Today", "Thursday", "31 December 2026",
                                                         "1 meal", "216", "18.9"))
        assert "Today" not in friday["spoken"] and friday["meals"] == []
        assert query(offset=-1)["label"] == "Last week" and query(offset=1)["label"] == "Next week"
        print("PASS  cross-year calendar heading, weekdays, date numbers and full spoken labels")

        run_script(ctx, 'Date.now = () => Date.parse("2026-12-31T16:00:00Z")')
        midnight = query()
        assert midnight["today"] == "2027-01-01" and history_records(midnight) == history_records(week)
        assert [d["day"] for d in midnight["days"] if "Today" in d["spoken"]] == ["2027-01-01"]
        assert "Friday" in midnight["days"][4]["spoken"] and "1 January 2027" in midnight["days"][4]["spoken"]
        assert json.loads(call(ctx, fn, "food", state, {}))["pending"] is None
        ordinary = query(offset=1)
        assert ordinary["range"] == "4–10 Jan" and ordinary["totals"] == {"kcal": 0, "protein": 0}
        assert all(d["monthTitle"] == "January" and not d["meals"] for d in ordinary["days"])
        assert query(day=ordinary["start"], offset=-1) == midnight
        assert query(day="2027-01-12")["label"] == "11–17 Jan"
        role("owner")
        rejected(ctx, fn, "foodWeek", state, day="2026-12-31")
        visible = call(ctx, fn, "project", state, {})
        assert not any(r["text"] in visible for r in meal["references"])
        assert call(ctx, fn, "archive", state, {}).encode("utf-8") == original
        print("PASS  Singapore midnight, ordinary week, empty dates, navigation and read-only private history")


def main():
    if not __debug__:
        raise SystemExit("Run this check without Python optimization so assertions are active.")
    with bridge() as (ctx, fn):
        print(f"PASS  {LIBRARY} loaded both shared scripts and App/Store.swift wrapper")
        archive = walkthrough(ctx, fn)
    # The first JSContext has been released. Only its serialized archive crosses this boundary.
    with bridge() as (ctx, fn):
        check_restore(ctx, fn, archive)
    with bridge() as (ctx, fn):
        check_calendar(ctx, fn, archive)
    with bridge() as (ctx, fn):
        check_slot_times(ctx, fn, archive)
    with bridge() as (ctx, fn):
        weekly = check_training(ctx, fn, archive)
    with bridge() as (ctx, fn):
        check_normal(ctx, fn, weekly)
    check_revisions(weekly)
    check_chat()
    check_food_week()
    check_history_labels()


if __name__ == "__main__":
    main()
