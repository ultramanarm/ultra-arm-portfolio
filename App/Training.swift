import SwiftUI

// Keep incomplete numeric input local until every row can become a valid Lift.
private struct DraftSet: Identifiable {
    let id = UUID()
    var name: String
    var side: String
    var kg: String
    var reps: String
    var rpe: String

    init(_ lift: Lift) {
        name = lift.name
        side = lift.side
        kg = displayNumber(lift.kg)
        reps = String(lift.reps)
        rpe = displayNumber(lift.rpe)
    }

    var value: Lift? {
        let movement = name.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !movement.isEmpty, movement.utf16.count <= 100,
              let weight = Double(kg.replacingOccurrences(of: ",", with: ".")),
              weight.isFinite, (0...1000).contains(weight),
              let count = Int(reps), (1...999).contains(count),
              let effort = Double(rpe.replacingOccurrences(of: ",", with: ".")),
              effort.isFinite, (1...10).contains(effort), (effort * 2).rounded() == effort * 2
        else { return nil }
        return Lift(name: movement, side: side, kg: weight, reps: count, rpe: effort)
    }
}

private func displayNumber(_ number: Double) -> String {
    let text = String(number)
    return text.hasSuffix(".0") ? String(text.dropLast(2)) : text
}

private struct SetFields: View {
    @Binding var row: DraftSet
    let number: Int
    let copy: () -> Void
    let remove: () -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            HStack(spacing: 8) {
                Text("\(number)").font(.subheadline.bold()).foregroundStyle(Color.lime)
                    .frame(minWidth: 22)
                TextField("Exercise", text: $row.name)
                    .font(.headline)
                    .accessibilityLabel("Exercise for set \(number)")
                Button(action: copy) {
                    Image(systemName: "plus.square.on.square").frame(width: 44, height: 44)
                }
                .accessibilityLabel("Duplicate set \(number)").disabled(row.value == nil)
                Menu {
                    Button("Delete set", role: .destructive, action: remove)
                } label: {
                    Image(systemName: "ellipsis").frame(width: 36, height: 44)
                }.accessibilityLabel("Set \(number) options")
            }
            Picker("Arm", selection: $row.side) {
                ForEach(["Left", "Right", "Both"], id: \.self) { Text($0) }
            }.pickerStyle(.segmented)
            HStack(spacing: 10) {
                numberField("kg", $row.kg)
                numberField("Reps", $row.reps, integer: true)
                numberField("RPE", $row.rpe)
            }
            if row.value == nil {
                Text(row.name.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
                     ? "Name this exercise." : "Check kg, whole reps and RPE (1–10 in 0.5 steps).")
                    .font(.footnote)
                    .foregroundStyle(.orange)
            }
        }
    }

    private func numberField(_ label: String, _ text: Binding<String>, integer: Bool = false) -> some View {
        VStack(alignment: .leading, spacing: 4) {
            Text(label).font(.caption.bold()).foregroundStyle(.secondary)
            TextField(label, text: text)
                .keyboardType(integer ? .numberPad : .decimalPad)
                .textFieldStyle(.roundedBorder)
                .monospacedDigit()
                .accessibilityLabel("Set \(number), \(label)")
        }
    }
}

private struct RoutineRows: View {
    @Binding var rows: [DraftSet]
    private let exercises = ["Belt pronation", "Cable cupping", "Riser curl", "Back pressure", "Cable row"]

    var body: some View {
        ForEach($rows) { $row in
            let index = rows.firstIndex { $0.id == row.id } ?? 0
            SetFields(row: $row, number: index + 1, copy: {
                if let lift = row.value, rows.count < 200 {
                    rows.insert(DraftSet(lift), at: index + 1)
                }
            }, remove: {
                let id = row.id
                rows.removeAll { $0.id == id }
            })
            Divider()
        }
        Menu {
            ForEach(exercises, id: \.self) { name in
                Button(name) { add(name) }
            }
            Button("Custom exercise") { add("") }
        } label: {
            Label("Add set", systemImage: "plus.circle.fill")
                .frame(maxWidth: .infinity, minHeight: 44)
        }
        .buttonStyle(.bordered)
        .disabled(rows.count >= 200)
    }

    private func add(_ name: String) {
        rows.append(DraftSet(Lift(name: name, side: name == "Cable row" ? "Both" : "Left",
                                  kg: 10, reps: 8, rpe: 7)))
    }
}

private struct RestClock: View {
    @Binding var deadline: Date?
    let prescribed: Int
    private var intervals: [Int] {
        if prescribed == 0 || [60, 90, 120].contains(prescribed) { return [60, 90, 120] }
        return [60, prescribed, 120].sorted()
    }

    var body: some View {
        HStack {
            if let end = deadline {
                TimelineView(.periodic(from: .now, by: 1)) { context in
                    let remaining = max(0, Int(ceil(end.timeIntervalSince(context.date))))
                    Label(remaining == 0 ? "Rest complete" : "Rest · \(remaining)s", systemImage: "timer")
                        .monospacedDigit().foregroundStyle(Color.lime)
                }
                Spacer()
                Button("Reset") { deadline = nil }
            } else {
                Label("Rest", systemImage: "timer")
                Spacer()
                ForEach(intervals, id: \.self) { seconds in
                    Button("\(seconds)s") { deadline = Date().addingTimeInterval(Double(seconds)) }
                        .buttonStyle(.bordered)
                }
            }
        }
        .font(.subheadline.bold())
        .padding(.horizontal, 16)
        .frame(minHeight: 54)
        .background(.ultraThinMaterial)
    }
}

private let weekdayNames = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"]

private extension TrainingWeek.Day {
    var status: String {
        switch state {
        case "training": return "Training"
        case "rest": return "Rest day"
        case "completed": return "Completed"
        case "upcoming": return "Upcoming workout"
        default: return "Before program"
        }
    }
}

private struct TrainingStrip: View {
    let week: TrainingWeek
    let choose: (String?) -> Void
    let navigate: (Int) -> Void

    var body: some View {
        VStack(spacing: 3) {
            HStack(spacing: 4) {
                Text(SessionClock.label(week.selected, SessionClock.day))
                    .font(.headline).lineLimit(1).minimumScaleFactor(0.75)
                    .accessibilityLabel(SessionClock.label(week.selected, SessionClock.long) + ", Singapore time")
                Spacer(minLength: 0)
                Button("Today") { choose(nil) }
                    .font(.subheadline.bold()).frame(minWidth: 48, minHeight: 44)
                arrow(-1, "Previous week", "chevron.left")
                arrow(1, "Next week", "chevron.right")
            }
            HStack(spacing: 0) {
                ForEach(Array(week.days.enumerated()), id: \.offset) { item in
                    dateButton(item.element, index: item.offset)
                }
            }
        }
    }

    private func arrow(_ offset: Int, _ label: String, _ image: String) -> some View {
        Button { navigate(offset) } label: {
            Image(systemName: image).font(.subheadline.bold()).frame(width: 44, height: 44)
                .contentShape(Rectangle())
        }.accessibilityLabel(label)
    }

    private func dateButton(_ day: TrainingWeek.Day, index: Int) -> some View {
        let selected = day.key == week.selected
        let today = day.key == week.today
        return Button { choose(day.key) } label: {
            VStack(spacing: 4) {
                Text(String(weekdayNames[index].prefix(1)))
                    .font(.caption.bold()).foregroundStyle(today ? Color.lime : Color.secondary)
                Text(String(day.number)).font(.subheadline.bold().monospacedDigit())
                    .lineLimit(1).minimumScaleFactor(0.6)
                    .foregroundStyle(selected ? Color.ink : Color.primary)
                    .frame(width: 34, height: 34)
                    .background(selected ? Color.lime : Color.clear, in: Circle())
                    .overlay(Circle().stroke(today && !selected ? Color.lime.opacity(0.6) : .clear, lineWidth: 1))
                Group {
                    switch day.state {
                    case "completed": Image(systemName: "checkmark").font(.system(size: 10, weight: .bold))
                    case "rest": Capsule().fill(Color.secondary).frame(width: 8, height: 2)
                    case "training": Circle().frame(width: 5, height: 5)
                    case "upcoming": Circle().stroke(lineWidth: 1).frame(width: 5, height: 5)
                    default: Color.clear
                    }
                }.foregroundStyle(Color.lime).frame(width: 12, height: 10)
            }
            .frame(maxWidth: .infinity, minHeight: 68).contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityLabel(SessionClock.label(day.key, SessionClock.long))
        .accessibilityValue((today ? "Today, " : "") + day.status)
        .accessibilityAddTraits(selected ? .isSelected : [])
        .accessibilityIdentifier("train-day-" + day.key)
    }
}

private struct TargetRows: View {
    let moves: [Lift]
    var body: some View {
        ForEach(Array(moves.enumerated()), id: \.offset) { row in
            let set = row.element
            HStack(alignment: .firstTextBaseline, spacing: 7) {
                Text("\(row.offset + 1)").font(.caption.monospacedDigit()).foregroundStyle(.secondary)
                VStack(alignment: .leading, spacing: 2) {
                    Text(set.name).font(.subheadline.weight(.medium))
                    Text(set.side).font(.caption).foregroundStyle(.secondary)
                }
                Spacer(minLength: 0)
                VStack(alignment: .trailing, spacing: 2) {
                    Text("\(displayNumber(set.kg)) kg × \(set.reps)").font(.subheadline.bold())
                    Text("RPE \(displayNumber(set.rpe))").font(.caption).foregroundStyle(.secondary)
                }.monospacedDigit()
            }.accessibilityElement(children: .combine)
        }
    }
}

private struct Prescription: View {
    let program: DailyWorkout
    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack {
                Text("Targets · \(program.moves.count) \(program.moves.count == 1 ? "set" : "sets")")
                    .font(.subheadline.bold()).foregroundStyle(Color.lime)
                Spacer()
                Label(program.rest == 0 ? "No rest" : "\(program.rest)s rest", systemImage: "timer")
                    .font(.caption.bold()).foregroundStyle(.secondary)
            }
            TargetRows(moves: program.moves)
            if !program.note.isEmpty {
                Text(program.note).font(.footnote).foregroundStyle(.secondary)
            }
        }
    }
}

struct ProgramTargets: View {
    let program: TrainingProgram

    var body: some View {
        if let workouts = program.workouts {
            ForEach(workouts, id: \.weekday) { workout in
                DisclosureGroup {
                    Prescription(program: workout).padding(.vertical, 8)
                } label: {
                    HStack {
                        Text(weekdayNames[workout.weekday]).font(.subheadline.bold())
                        Spacer()
                        Text(workout.moves.first?.name ?? "").font(.caption).foregroundStyle(.secondary)
                    }.frame(minHeight: 36)
                }
            }
        } else {
            Prescription(program: program.target(for: 0))
        }
    }
}

private struct WorkoutDraft {
    var rows: [DraftSet]
    var note = ""
    var deadline: Date?

    private let original: [Lift]
    init(_ moves: [Lift]) {
        original = moves
        rows = moves.map(DraftSet.init)
    }

    var changed: Bool {
        !note.isEmpty || rows.count != original.count || rows.compactMap(\.value) != original
    }
}

@MainActor
private struct WorkoutLog: View {
    @EnvironmentObject var store: Store
    let program: DailyWorkout
    @Binding var draft: WorkoutDraft
    let save: () -> Void
    @State private var replaceWith: [Lift]?

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            HStack {
                Text("Actual sets").font(.headline)
                Spacer()
                Menu {
                    Button("Use targets") { replace(program.moves) }
                    if let last = store.client.logs.first {
                        Button("Repeat last workout") { replace(last.sets) }
                    }
                } label: {
                    Label("Fill sets", systemImage: "arrow.triangle.2.circlepath")
                        .font(.subheadline).frame(minHeight: 44)
                }
            }
            RoutineRows(rows: $draft.rows)
            TextField("Session notes", text: $draft.note, axis: .vertical)
                .lineLimit(1...4).textFieldStyle(.roundedBorder)
            Button(draft.rows.count == 1 ? "Save workout · 1 set" : "Save workout · \(draft.rows.count) sets",
                   action: save)
                .buttonStyle(ActionButton())
                .accessibilityLabel("Save workout")
                .accessibilityIdentifier("save-workout")
                .accessibilityValue("\(draft.rows.count) sets")
                .disabled(draft.rows.isEmpty || draft.rows.contains { $0.value == nil })
        }
        .confirmationDialog("Replace edited sets?", isPresented: Binding(
            get: { replaceWith != nil }, set: { if !$0 { replaceWith = nil } }
        ), titleVisibility: .visible, presenting: replaceWith) { lifts in
            Button("Replace sets", role: .destructive) { draft.rows = lifts.map(DraftSet.init) }
            Button("Keep sets", role: .cancel) {}
        }
    }

    private func replace(_ moves: [Lift]) {
        if draft.changed { replaceWith = moves }
        else { draft.rows = moves.map(DraftSet.init) }
    }
}

@MainActor
struct TrainingView: View {
    @EnvironmentObject var store: Store
    @Environment(\.scenePhase) private var phase
    @State private var week: TrainingWeek?
    @State private var choosing = false
    @State private var candidate: String?
    @State private var switchTo: TrainingProgram?
    @State private var drafts: [String: WorkoutDraft] = [:]
    @State private var finishedNormal = false

    var body: some View {
        ScrollViewReader { proxy in
            ScrollView {
                VStack(alignment: .leading, spacing: 12) {
                    if let week {
                        if let active = week.active, !choosing {
                            header(active)
                            if active.weekly {
                                TrainingStrip(week: week, choose: { show($0) },
                                              navigate: { show(week.selected, offset: $0) })
                            }
                            workout(active, week: week)
                        } else {
                            picker(week)
                        }
                    } else {
                        ProgressView("Programs").frame(maxWidth: .infinity)
                    }
                }.padding(.horizontal, 16).padding(.vertical, 10).id("train-header")
            }
            .onChange(of: scrollKey) { _, _ in
                proxy.scrollTo("train-header", anchor: .top)
            }
        }
        .safeAreaInset(edge: .bottom) {
            if !choosing, let week, let active = week.active, let draft = binding(active, week),
               active.target(for: week.weekday).rest > 0 {
                RestClock(deadline: draft.deadline, prescribed: active.target(for: week.weekday).rest)
            }
        }
        .scrollDismissesKeyboard(.interactively)
        .onAppear {
            finishedNormal = false
            show(nil)
        }
        .onChange(of: phase) { _, next in
            if next == .active { refreshDate() }
        }
        .task {
            while !Task.isCancelled {
                do { try await Task.sleep(for: .seconds(30)) } catch { break }
                refreshDate()
            }
        }
        .confirmationDialog("Discard unsaved sets and change program?", isPresented: Binding(
            get: { switchTo != nil }, set: { if !$0 { switchTo = nil } }
        ), titleVisibility: .visible, presenting: switchTo) { target in
            Button("Discard and switch", role: .destructive) { activate(target) }
            Button("Keep editing", role: .cancel) { choosing = false }
        }
    }

    private var scrollKey: String {
        guard !choosing, let week, let active = week.active, let run = active.runID else { return "programs" }
        if !active.weekly { return finishedNormal ? run + "-saved" : run }
        return run + week.selected + (week.current?.state ?? "")
    }

    private var history: some View {
        NavigationLink { HistoryView() } label: {
            Image(systemName: "chart.line.uptrend.xyaxis").frame(width: 44, height: 44)
                .contentShape(Rectangle())
        }
        .accessibilityLabel("History")
        .accessibilityIdentifier("training-history")
    }

    private func header(_ active: TrainingProgram) -> some View {
        HStack(spacing: 8) {
            VStack(alignment: .leading, spacing: 4) {
                Text(active.weekly ? "WEEKLY · SGT" : "NORMAL")
                    .font(.caption.bold()).foregroundStyle(Color.lime)
                Text(active.title).font(.title3.bold()).accessibilityAddTraits(.isHeader)
            }
            Spacer(minLength: 0)
            Button("Change") {
                candidate = nil
                choosing = true
            }.font(.subheadline.bold()).frame(minHeight: 44)
                .accessibilityLabel("Change program")
            history
        }
    }

    @ViewBuilder private func picker(_ week: TrainingWeek) -> some View {
        HStack {
            Text("Programs").font(.largeTitle.bold())
            Spacer()
            history
        }
        if let active = week.active {
            Button {
                choosing = false
                finishedNormal = false
                show(nil)
            } label: {
                HStack {
                    Image(systemName: "checkmark.circle.fill")
                    VStack(alignment: .leading, spacing: 4) {
                        Text(active.title).font(.headline)
                        Text(activeStatus(active)).font(.caption).foregroundStyle(.secondary)
                    }
                    Spacer()
                    Image(systemName: "chevron.right")
                }.frame(minHeight: 50)
            }.accessibilityHint("Return to active program")
            editLink(active, week: week)
        }
        NavigationLink { ProgramBuilder(week: week) } label: {
            Label("Create program", systemImage: "plus.circle.fill")
                .font(.headline).frame(maxWidth: .infinity, minHeight: 44)
        }.buttonStyle(.bordered).accessibilityIdentifier("create-program")
        programSection("My programs", source: "mine", week: week)
        programSection("Assigned", source: "coach", week: week)
        programSection("Available", source: "available", week: week)
    }

    @ViewBuilder private func editLink(_ program: TrainingProgram, week: TrainingWeek) -> some View {
        if program.source == "mine" && week.editableIDs.contains(program.id) {
            NavigationLink { ProgramBuilder(week: week, editing: program) } label: {
                Label("Edit", systemImage: "pencil").font(.subheadline.bold()).frame(minHeight: 40)
            }
            .accessibilityLabel("Edit " + program.title)
            .accessibilityIdentifier("edit-" + program.id)
        }
    }

    private func activeStatus(_ program: TrainingProgram) -> String {
        if program.source == "mine", week?.editableIDs.contains(program.id) == false {
            return "Active · Earlier version"
        }
        let origin = program.source == "coach" ? "Assigned" : program.source == "mine" ? "My programs" : "Available"
        guard let start = program.start else { return "Active · " + origin + " · Normal" }
        return "Active · " + origin + " · Since " + SessionClock.label(start, SessionClock.day) + "\n" + program.schedule
    }

    @ViewBuilder private func programSection(_ title: String, source: String, week: TrainingWeek) -> some View {
        let options = week.programs.filter { $0.source == source && $0.id != week.active?.id }
        if !options.isEmpty {
            Text(title).font(.headline).padding(.top, 5)
            ForEach(options) { program in
                Panel {
                    Button {
                        if program.weekly { candidate = candidate == program.id ? nil : program.id }
                        else { requestStart(program) }
                    } label: {
                        HStack(spacing: 8) {
                            VStack(alignment: .leading, spacing: 5) {
                                Text(program.title).font(.headline).foregroundStyle(Color.primary)
                                Text(program.weekly ? "Weekly · " + program.schedule : "Normal · \(program.moves.count) \(program.moves.count == 1 ? "set" : "sets")")
                                    .font(.subheadline).foregroundStyle(.secondary)
                            }
                            Spacer(minLength: 0)
                            if program.weekly {
                                Image(systemName: candidate == program.id ? "checkmark.circle.fill" : "circle")
                            } else {
                                Label("Train now", systemImage: "play.fill").font(.subheadline.bold())
                            }
                        }.contentShape(Rectangle()).frame(minHeight: 44)
                    }
                    .accessibilityIdentifier("program-" + program.id)
                    .accessibilityAddTraits(candidate == program.id ? .isSelected : [])
                    .accessibilityHint(program.weekly ? "Review targets before starting" : "Make active and log sets")
                    editLink(program, week: week)
                    if candidate == program.id {
                        ProgramTargets(program: program)
                        Button(week.active == nil ? "Start today" : "Switch today") { requestStart(program) }
                            .buttonStyle(ActionButton())
                            .accessibilityIdentifier("start-program")
                    }
                }
            }
        }
    }

    @ViewBuilder private func workout(_ program: TrainingProgram, week: TrainingWeek) -> some View {
        let daily = program.target(for: week.weekday)
        if program.weekly, let day = week.current, day.state != "training" {
            if day.state == "completed" {
                Label("Completed", systemImage: "checkmark.circle.fill")
                    .font(.headline).foregroundStyle(Color.lime)
                ForEach(Array(workouts(on: day.key).enumerated()), id: \.offset) { entry in
                    WorkoutSummary(workout: entry.element)
                }
            } else if day.state == "upcoming" {
                Text("Upcoming").font(.headline)
                Panel { Prescription(program: daily) }
            } else if day.state == "rest" {
                Label("Rest day", systemImage: "moon.stars").font(.title2.bold()).padding(.top, 20)
                Text(program.schedule).font(.subheadline).foregroundStyle(.secondary)
            } else if let start = program.start {
                Text("Started " + SessionClock.label(start, SessionClock.day)).foregroundStyle(.secondary)
            }
        } else if !program.weekly && finishedNormal {
            Label("Workout saved", systemImage: "checkmark.circle.fill").foregroundStyle(Color.lime)
            Button("Train again") { finishedNormal = false; show(nil) }.buttonStyle(ActionButton())
            if let last = store.client.logs.first { WorkoutSummary(workout: last) }
        } else if let draft = binding(program, week) {
            Panel { Prescription(program: daily) }
            WorkoutLog(program: daily, draft: draft) { save(program, week) }
                .id(draftKey(program, week))
        }
    }

    private func workouts(on day: String) -> [Workout] {
        let parser = ISO8601DateFormatter()
        parser.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        return store.client.logs.filter { log in
            if let linked = log.day { return linked == day }
            guard let date = parser.date(from: log.date) else { return false }
            return SessionClock.key.string(from: date) == day
        }
    }

    private func draftKey(_ program: TrainingProgram, _ week: TrainingWeek) -> String {
        (program.runID ?? program.id) + "/" + (program.weekly ? week.selected : "normal")
    }

    private func binding(_ program: TrainingProgram, _ week: TrainingWeek) -> Binding<WorkoutDraft>? {
        let key = draftKey(program, week)
        guard let value = drafts[key] else { return nil }
        return Binding(get: { drafts[key] ?? value }, set: {
            if drafts[key] != nil { drafts[key] = $0 }
        })
    }

    private func refreshDate() {
        guard let week, week.today != SessionClock.key.string(from: Date()) else { return }
        show(week.selected == week.today ? nil : week.selected)
    }

    private func show(_ day: String?, offset: Int = 0) {
        guard let next = store.training(day: day, offset: offset) else {
            if store.state.role == "client" { store.error = "Could not open your training week. Reopen Train to retry." }
            return
        }
        week = next
        guard let active = next.active else { return }
        if active.weekly && next.current?.state != "training" { return }
        if !active.weekly && finishedNormal { return }
        let key = draftKey(active, next)
        if drafts[key] == nil { drafts[key] = WorkoutDraft(active.target(for: next.weekday).moves) }
    }

    private func requestStart(_ target: TrainingProgram) {
        if drafts.values.contains(where: { $0.changed }) {
            switchTo = target
        } else { activate(target) }
    }

    private func activate(_ target: TrainingProgram) {
        guard store.send("startProgram", ["id": target.id]) else { return }
        drafts.removeAll()
        finishedNormal = false
        candidate = nil
        choosing = false
        show(nil)
    }

    private func save(_ program: TrainingProgram, _ week: TrainingWeek) {
        let key = draftKey(program, week)
        guard let draft = drafts[key], let runID = program.runID else { return }
        let sets = draft.rows.compactMap(\.value)
        guard sets.count == draft.rows.count, !sets.isEmpty else { return }
        var fields: [String: Any] = ["runID": runID, "sets": sets.map(\.json), "note": draft.note]
        if program.weekly { fields["day"] = week.selected }
        if store.send("log", fields) {
            drafts[key] = nil
            finishedNormal = !program.weekly
            show(week.selected)
            store.toast("Workout saved")
        }
    }
}

// Values are local to the editor. Copying creates new row identities so a
// subsequent change to one weekday cannot affect another or the source routine.
private struct DayForm {
    private(set) var token = UUID()
    var rows: [DraftSet] = []
    var rest = 90
    var note = ""

    init(_ source: DailyWorkout? = nil) {
        if let source {
            rows = source.moves.map(DraftSet.init)
            rest = source.rest
            note = source.note
        }
    }

    var valid: Bool {
        !rows.isEmpty && !rows.contains { $0.value == nil } && note.utf16.count <= 500
    }

    var json: [String: Any] {
        ["moves": rows.compactMap(\.value).map(\.json), "rest": rest, "note": note]
    }

    func copy() -> DayForm {
        var result = self
        result.token = UUID()
        result.rows = rows.compactMap(\.value).map(DraftSet.init)
        return result
    }
}

private struct DayChange {
    let index: Int
    let replacement: DayForm?
    var title: String {
        let verb = replacement == nil ? "Clear " : "Replace "
        return verb + weekdayNames[index] + "’s workout?"
    }
}

private struct WorkoutFields: View {
    @Binding var form: DayForm

    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            Text("Target sets").font(.headline)
            RoutineRows(rows: $form.rows)
            Stepper("Rest · \(form.rest)s", value: $form.rest, in: 0...3600, step: 15)
            TextField("Workout notes", text: $form.note, axis: .vertical)
                .lineLimit(1...4).textFieldStyle(.roundedBorder)
            if form.note.utf16.count > 500 {
                Text("Use up to 500 characters.").font(.footnote).foregroundStyle(.orange)
            }
        }
    }
}

@MainActor
private struct ProgramBuilder: View {
    @EnvironmentObject var store: Store
    @Environment(\.dismiss) private var dismiss
    let week: TrainingWeek
    let editing: TrainingProgram?
    @State private var title: String
    @State private var weekly: Bool
    @State private var selected: Int
    @State private var forms: [Int: DayForm]
    @State private var change: DayChange?

    // Only the editor uses -1, for the undated Normal form. It is never sent.
    init(week: TrainingWeek, editing: TrainingProgram? = nil) {
        self.week = week
        self.editing = editing
        _title = State(initialValue: editing?.title ?? "")
        _weekly = State(initialValue: editing?.weekly ?? false)
        _selected = State(initialValue: editing?.weekdays.first ?? week.weekday)
        var initial = [-1: DayForm()]
        if let source = editing {
            if source.weekly {
                for day in source.weekdays {
                    initial[day] = DayForm(source.target(for: day))
                }
            } else {
                initial[-1] = DayForm(source.target(for: 0))
            }
        }
        _forms = State(initialValue: initial)
    }

    private var days: [Int] { forms.keys.filter { $0 >= 0 }.sorted() }
    private var routines: [TrainingProgram] {
        week.programs.filter { !$0.weekly && week.editableIDs.contains($0.id) }
    }
    private var copyDays: [Int] {
        days.filter { $0 != selected && forms[$0]?.valid == true }
    }
    private var valid: Bool {
        let name = title.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !name.isEmpty, name.utf16.count <= 100 else { return false }
        if weekly { return !days.isEmpty && days.allSatisfy { forms[$0]?.valid == true } }
        return forms[-1]?.valid == true
    }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                TextField("Program name", text: $title)
                    .font(.headline).textFieldStyle(.roundedBorder)
                    .accessibilityIdentifier("program-name")
                if title.utf16.count > 100 {
                    Text("Use up to 100 characters.").font(.footnote).foregroundStyle(.orange)
                }
                if editing == nil {
                    Picker("Schedule", selection: $weekly) {
                        Text("Normal").tag(false)
                        Text("Weekly recurring").tag(true)
                    }.pickerStyle(.segmented)
                } else {
                    Text(weekly ? "Weekly recurring" : "Normal").font(.subheadline.bold())
                        .foregroundStyle(.secondary)
                }
                if weekly { weekEditor }
                else { fields(-1) }
                if weekly, let incomplete = days.first(where: { forms[$0]?.valid != true }) {
                    Button("Finish " + weekdayNames[incomplete] + "’s sets") { selected = incomplete }
                        .font(.footnote.bold()).foregroundStyle(.orange)
                }
                if let editing, editing.id == week.active?.id {
                    Text("Choose the saved version to start it.").font(.footnote).foregroundStyle(.secondary)
                }
                Button(editing == nil ? "Save program" : "Save changes", action: save)
                    .buttonStyle(ActionButton()).disabled(!valid)
                    .accessibilityIdentifier("save-program")
            }.padding()
        }
        .navigationTitle(editing == nil ? "Create program" : "Edit program")
        .navigationBarTitleDisplayMode(.inline)
        .scrollDismissesKeyboard(.interactively)
        .confirmationDialog(change?.title ?? "Update workout?", isPresented: Binding(
            get: { change != nil }, set: { if !$0 { change = nil } }
        ), titleVisibility: .visible, presenting: change) { action in
            Button(action.replacement == nil ? "Make rest day" : "Replace workout", role: .destructive) {
                forms[action.index] = action.replacement
            }
            Button("Keep workout", role: .cancel) {}
        }
    }

    private var weekEditor: some View {
        VStack(alignment: .leading, spacing: 14) {
            HStack(spacing: 0) {
                ForEach(weekdayNames.indices, id: \.self) { day in
                    weekday(day)
                }
            }
            Divider()
            HStack {
                Text(weekdayNames[selected]).font(.title3.bold())
                Spacer()
                if !copyDays.isEmpty || !routines.isEmpty { copyMenu }
            }
            if forms[selected] != nil {
                fields(selected)
                Button("Make rest day", role: .destructive) { replace(with: nil) }
                    .frame(minHeight: 44).accessibilityIdentifier("make-rest")
            } else {
                HStack {
                    Label("Rest day", systemImage: "moon.stars").foregroundStyle(.secondary)
                    Spacer()
                    Button("Add workout") { forms[selected] = DayForm() }
                        .buttonStyle(.bordered).accessibilityIdentifier("add-workout")
                }
            }
        }
    }

    private func fields(_ index: Int) -> some View {
        let initial = forms[index] ?? DayForm()
        let form = Binding<DayForm>(
            get: {
                guard let live = forms[index], live.token == initial.token else { return initial }
                return live
            },
            set: { if forms[index]?.token == initial.token { forms[index] = $0 } }
        )
        // A focused input from a cleared day cannot change its replacement.
        return WorkoutFields(form: form).id(initial.token)
    }

    private func weekday(_ index: Int) -> some View {
        let current = index == selected
        let row = forms[index]
        let state = row == nil ? "Rest" : row?.valid == true ? "Train" : "Draft"
        return Button { selected = index } label: {
            VStack(spacing: 4) {
                Text(String(weekdayNames[index].prefix(2)))
                    .font(.subheadline.bold()).lineLimit(1).minimumScaleFactor(0.65)
                    .foregroundStyle(current ? Color.ink : Color.primary)
                    .frame(width: 35, height: 35)
                    .background(current ? Color.lime : Color.white.opacity(0.08), in: Circle())
                Text(state).font(.caption2.weight(.medium)).lineLimit(1).minimumScaleFactor(0.72)
                    .foregroundStyle(dayColor(row))
            }
            .frame(maxWidth: .infinity, minHeight: 56).contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityLabel(weekdayNames[index])
        .accessibilityValue(state)
        .accessibilityAddTraits(current ? .isSelected : [])
        .accessibilityIdentifier("program-weekday-\(index)")
    }

    private func dayColor(_ row: DayForm?) -> Color {
        guard let row else { return .secondary }
        return row.valid ? .lime : .orange
    }

    private var copyMenu: some View {
        Menu {
            if !copyDays.isEmpty {
                Section("This week") {
                    ForEach(copyDays, id: \.self) { index in
                        Button(weekdayNames[index]) {
                            if let source = forms[index], source.valid { replace(with: source.copy()) }
                        }
                    }
                }
            }
            if !routines.isEmpty {
                Section("Normal routines") {
                    ForEach(routines) { source in
                        Button(source.title) { replace(with: DayForm(source.target(for: 0))) }
                    }
                }
            }
        } label: {
            Label("Copy from", systemImage: "doc.on.doc").font(.subheadline.bold()).frame(minHeight: 44)
        }.accessibilityIdentifier("copy-workout")
    }

    private func replace(with newForm: DayForm?) {
        if let old = forms[selected], !old.rows.isEmpty || !old.note.isEmpty || old.rest != 90 {
            change = DayChange(index: selected, replacement: newForm)
        } else {
            forms[selected] = newForm
        }
    }

    private func save() {
        guard valid else { return }
        var program: [String: Any] = ["title": title, "kind": weekly ? "weekly" : "normal"]
        if weekly {
            program["weekdays"] = days
            program["workouts"] = days.compactMap { day -> [String: Any]? in
                guard var entry = forms[day]?.json else { return nil }
                entry["weekday"] = day
                return entry
            }
        } else if let normal = forms[-1] {
            program.merge(normal.json) { _, value in value }
        }
        var fields: [String: Any] = ["program": program]
        if let editing { fields["id"] = editing.id }
        if store.send(editing == nil ? "createProgram" : "editProgram", fields) {
            store.toast(editing == nil ? "Saved to My programs" : "Changes saved")
            dismiss()
        }
    }
}

@MainActor
struct ProgramEditor: View {
    @EnvironmentObject var store: Store
    @Environment(\.dismiss) private var dismiss
    @State private var title = ""
    @State private var rows: [DraftSet] = []
    @State private var loaded = false

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                Heading(store.client.name, "Edit program")
                Text("The client chooses when to start.").font(.footnote).foregroundStyle(.secondary)
                TextField("Program title", text: $title).font(.headline).textFieldStyle(.roundedBorder)
                RoutineRows(rows: $rows)
                Button("Assign program") {
                    let plan: [String: Any] = ["title": title, "moves": rows.compactMap(\.value).map(\.json)]
                    if store.send("assign", ["plan": plan]) {
                        store.toast("Program assigned")
                        dismiss()
                    }
                }
                .buttonStyle(ActionButton())
                .disabled(title.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty ||
                          rows.isEmpty || rows.contains { $0.value == nil })
            }.padding()
        }
        .scrollDismissesKeyboard(.interactively)
        .onAppear {
            if !loaded {
                title = store.client.plan.title
                rows = store.client.plan.moves.map(DraftSet.init)
                loaded = true
            }
        }
    }
}

private struct WorkoutSummary: View {
    let workout: Workout

    var body: some View {
        Panel {
            if let title = workout.programTitle { Text(title).font(.headline) }
            if let day = workout.day {
                Text(SessionClock.label(day, SessionClock.long)).font(.subheadline.bold())
            }
            Text("Logged " + stamp(workout.date)).font(.caption).foregroundStyle(.secondary)
            Text("Actual sets").font(.subheadline.bold()).foregroundStyle(Color.lime)
            TargetRows(moves: workout.sets)
            if !workout.note.isEmpty {
                Text(workout.note).font(.subheadline).foregroundStyle(.secondary)
            }
            if let prescribed = workout.prescribed {
                DisclosureGroup("Original targets") {
                    VStack(alignment: .leading, spacing: 10) {
                        TargetRows(moves: prescribed)
                        if let rest = workout.prescribedRest {
                            Label(rest == 0 ? "No rest" : "\(rest)s rest", systemImage: "timer").font(.footnote)
                        }
                        if let cue = workout.prescribedNote, !cue.isEmpty {
                            Text(cue).font(.footnote).foregroundStyle(.secondary)
                        }
                    }.padding(.top, 6)
                }.font(.subheadline)
            }
        }
    }
}

private struct RecordKey: Hashable {
    let exercise: String
    let side: String
}

@MainActor
struct HistoryView: View {
    @EnvironmentObject var store: Store

    private var best: [Lift] {
        var records = [RecordKey: Lift]()
        for workout in store.client.logs {
            for set in workout.sets {
                let key = RecordKey(exercise: set.name.lowercased(), side: set.side)
                if set.kg > (records[key]?.kg ?? -1) { records[key] = set }
            }
        }
        return records.values.sorted { ($0.name, $0.side) < ($1.name, $1.side) }
    }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                Heading("\(store.client.name) · \(store.client.logs.count) workouts", "Progress")
                Panel {
                    Label("Personal records", systemImage: "trophy.fill")
                        .font(.headline).foregroundStyle(Color.lime)
                    ForEach(Array(best.enumerated()), id: \.offset) { entry in
                        liftRow(entry.element)
                    }
                }
                Text("Workouts").font(.title2.bold())
                if store.client.logs.isEmpty { Text("No workouts saved yet.") }
                ForEach(Array(store.client.logs.enumerated()), id: \.offset) { entry in
                    WorkoutSummary(workout: entry.element)
                }
            }.padding()
        }
    }

    private func liftRow(_ lift: Lift) -> some View {
        HStack(alignment: .top) {
            VStack(alignment: .leading) {
                Text(lift.name).font(.subheadline.bold())
                Text(lift.side).font(.caption).foregroundStyle(.secondary)
            }
            Spacer()
            Text("\(displayNumber(lift.kg)) kg × \(lift.reps)").monospacedDigit()
        }
    }
}
