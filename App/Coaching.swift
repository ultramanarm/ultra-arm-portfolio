import Foundation
import SwiftUI

// All dates in the shared model are UTC ISO strings with milliseconds.
private func coachingDate(_ value: String) -> Date {
    let parser = ISO8601DateFormatter()
    parser.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
    return parser.date(from: value) ?? .distantPast
}

private enum Offer: String, Identifiable {
    case join, renew, extra
    var id: String { rawValue }

    var title: String {
        switch self {
        case .join: return "First month"
        case .renew: return "Monthly renewal"
        case .extra: return "Extra live session"
        }
    }

    var detail: String {
        switch self {
        case .join: return "Online coaching and one live session."
        case .renew: return "One more month of online coaching and two live sessions."
        case .extra: return "One session credit within your current membership."
        }
    }

    var price: Int {
        switch self {
        case .join: return 101
        case .renew: return 202
        case .extra: return 51
        }
    }
}

private struct MembershipSummary: View {
    let client: Client

    var body: some View {
        let active = coachingDate(client.until) > Date()
        Panel {
            HStack {
                Text("Membership").font(.headline)
                Spacer()
                Text(active ? "Active" : client.months == 0 ? "New" : "Expired")
                    .font(.subheadline.bold())
                    .foregroundStyle(active ? Color.lime : Color.secondary)
            }
            if !client.until.isEmpty {
                Text("\(active ? "Valid until" : "Ended") \(stamp(client.until))")
                    .font(.subheadline).foregroundStyle(.secondary)
            }
            HStack(spacing: 12) {
                Text("\(active ? client.credits : 0)")
                    .font(.largeTitle.bold().monospacedDigit()).foregroundStyle(Color.lime)
                Text(client.credits == 1 && active ? "Session credit" : "Session credits").font(.subheadline)
            }
        }
    }
}

private struct PaymentHistory: View {
    let client: Client

    var body: some View {
        Panel {
            Text("Simulated payments").font(.headline)
            if client.payments.isEmpty {
                Text("No payments yet").foregroundStyle(.secondary)
            }
            ForEach(client.payments, id: \.id) { payment in
                Divider()
                HStack(alignment: .firstTextBaseline) {
                    VStack(alignment: .leading, spacing: 5) {
                        Text(Offer(rawValue: payment.product)?.title ?? "Coaching")
                            .font(.subheadline.bold())
                        Text(stamp(payment.date)).foregroundStyle(.secondary)
                    }
                    Spacer()
                    VStack(alignment: .trailing, spacing: 5) {
                        Text("SGD \(payment.amount)").monospacedDigit()
                        Text(payment.success ? "Approved" : "Declined")
                            .foregroundStyle(payment.success ? Color.lime : Color.orange)
                    }
                }
                .font(.caption)
            }
        }
    }
}

@MainActor
struct MembershipView: View {
    @EnvironmentObject var store: Store
    @State private var checkout: Offer?

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                Heading("Demo · Example prices", "Your plan")
                if store.state.role == "client" {
                    MembershipSummary(client: store.client)
                    Text("Simulated payments · Manual renewal")
                        .font(.subheadline).foregroundStyle(.secondary)
                    offerCard(store.client.months == 0 ? .join : .renew)
                    if coachingDate(store.client.until) > Date() {
                        offerCard(.extra)
                    }
                    PaymentHistory(client: store.client)
                }
            }
            .padding()
        }
        .sheet(item: $checkout) { offer in
            Checkout(offer: offer)
                .presentationDetents([.medium, .large])
        }
    }

    private func offerCard(_ offer: Offer) -> some View {
        Panel {
            HStack(alignment: .firstTextBaseline) {
                Text(offer.title).font(.headline)
                Spacer()
                Text("SGD \(offer.price)").font(.headline).foregroundStyle(Color.lime)
            }
            Text(offer.detail).foregroundStyle(.secondary)
            Button(offer == .renew ? "Review renewal" : "Review demo checkout") {
                checkout = offer
            }
            .buttonStyle(ActionButton())
        }
    }
}

@MainActor
private struct Checkout: View {
    @EnvironmentObject var store: Store
    @Environment(\.dismiss) private var dismiss
    @State private var attempt = UUID().uuidString
    let offer: Offer

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                Heading("SIMULATED CHECKOUT", offer.title)
                Text("SGD \(offer.price) · Example").font(.title2.bold())
                Text(offer.detail)
                Text("No charge or automatic renewal.")
                    .font(.subheadline).foregroundStyle(.secondary)
                Button("Simulate success") { complete(true) }.buttonStyle(ActionButton())
                Button("Simulate decline") { complete(false) }
                    .frame(maxWidth: .infinity, minHeight: 44)
                    .foregroundStyle(.orange)
                Button("Go back") { dismiss() }.frame(maxWidth: .infinity, minHeight: 44)
            }
            .padding(24)
        }
        .presentationDragIndicator(.visible)
    }

    private func complete(_ success: Bool) {
        dismiss()
        if store.send("pay", ["id": attempt, "product": offer.rawValue, "success": success]) {
            store.toast(success ? "Demo payment approved. Credits updated." : "Demo payment declined. Credits unchanged.")
        }
    }
}

@MainActor
struct OwnerView: View {
    @EnvironmentObject var store: Store

    private var roster: [Client] {
        store.state.clients.filter { $0.coach == "demo-coach" }
    }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                Text("Clients").font(.largeTitle.bold())
                if store.state.role == "owner", roster.contains(where: { $0.id == store.state.selected }) {
                    Panel {
                        Picker("Client", selection: Binding(
                            get: { store.state.selected },
                            set: { _ = store.send("select", ["id": $0]) }
                        )) {
                            ForEach(roster, id: \.id) { client in
                                Text(client.name).tag(client.id)
                            }
                        }
                        .pickerStyle(.segmented)
                        if !store.client.goal.isEmpty {
                            Label(store.client.goal, systemImage: "target")
                                .font(.subheadline).foregroundStyle(.secondary)
                        }
                        Divider()
                        if let active = store.training()?.active {
                            Text("Active").font(.caption.bold()).foregroundStyle(Color.lime)
                            Text(active.title).font(.title3.bold())
                            Text(active.schedule).font(.subheadline).foregroundStyle(.secondary)
                            DisclosureGroup("Current targets") {
                                ProgramTargets(program: active)
                            }
                        } else {
                            Text("No active program").foregroundStyle(.secondary)
                        }
                        Divider()
                        Text("Assigned").font(.caption.bold()).foregroundStyle(Color.lime)
                        Text(store.client.plan.title).font(.headline)
                        Text("\(store.client.plan.moves.count) sets · \(store.client.logs.count) workouts")
                            .font(.subheadline).foregroundStyle(.secondary)
                        NavigationLink {
                            ProgramEditor()
                        } label: {
                            Label("Edit program", systemImage: "square.and.pencil")
                        }
                        .buttonStyle(ActionButton())
                        NavigationLink {
                            HistoryView()
                        } label: {
                            Label("Progress", systemImage: "chart.line.uptrend.xyaxis")
                                .frame(maxWidth: .infinity, minHeight: 44)
                        }
                    }
                    MembershipSummary(client: store.client)
                    NavigationLink {
                        ScrollView { PaymentHistory(client: store.client).padding() }
                            .navigationTitle(store.client.name).navigationBarTitleDisplayMode(.inline)
                    } label: {
                        HStack {
                            Label("Payment history", systemImage: "creditcard")
                            Spacer()
                            Image(systemName: "chevron.right").font(.caption)
                        }.frame(minHeight: 44)
                    }
                } else {
                    Text("No assigned clients").foregroundStyle(.secondary)
                }
            }
            .padding()
        }
    }
}

// The JS model and all formatting use the Singapore calendar, regardless of device zone.
enum SessionClock {
    static let zone = TimeZone(identifier: "Asia/Singapore")!
    private static func formatter(_ format: String) -> DateFormatter {
        let f = DateFormatter()
        f.locale = Locale(identifier: "en_US_POSIX")
        f.calendar = Calendar(identifier: .gregorian)
        f.timeZone = zone
        f.dateFormat = format
        return f
    }
    static let key = formatter("yyyy-MM-dd")
    static let month = formatter("MMMM yyyy")
    static let day = formatter("EEE, d MMM")
    static let long = formatter("EEEE, d MMMM yyyy")
    static let clock = formatter("HH:mm")
    static func label(_ key: String, _ format: DateFormatter) -> String {
        guard let date = self.key.date(from: key) else { return key }
        return format.string(from: date)
    }
}

private enum CalendarPalette {
    static let open = Color(red: 0.41, green: 0.91, blue: 0.63)
    static let limited = Color(red: 1, green: 0.76, blue: 0.34)
    static let full = Color(red: 1, green: 0.48, blue: 0.47)
}

private extension SessionMonth.Day {
    var tint: Color {
        switch level {
        case "plentiful": return CalendarPalette.open
        case "limited": return CalendarPalette.limited
        case "full": return CalendarPalette.full
        default: return .secondary
        }
    }

    var detail: String {
        switch level {
        case "past": return "Past date"
        case "unavailable": return "No upcoming slots"
        case "full": return "Fully booked"
        default: return "\(open) open · \(total - open) booked"
        }
    }

    var spoken: String {
        let count = total > 0 ? "\(open) of \(total) open" : ""
        let levelText: String
        switch level {
        case "plentiful": levelText = "Plenty available"
        case "limited": levelText = "Limited availability"
        default: levelText = detail
        }
        return [SessionClock.label(key, SessionClock.long), levelText, count,
                mine > 0 ? "Your reservations, \(mine)" : ""].filter { !$0.isEmpty }.joined(separator: ", ")
    }
}

private struct AvailabilityGrid: View {
    let month: SessionMonth
    let choose: (String) -> Void
    let navigate: (Int) -> Void
    private static let weekdays = ["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"]
    private static let columns = Array(repeating: GridItem(.flexible(minimum: 0), spacing: 4), count: 7)

    var body: some View {
        VStack(spacing: 8) {
            HStack(spacing: 2) {
                Text(SessionClock.label(month.selected, SessionClock.month))
                    .font(.title2.bold()).lineLimit(1).minimumScaleFactor(0.72)
                    .accessibilityAddTraits(.isHeader)
                Spacer(minLength: 2)
                Button("Today") { choose(month.today) }
                    .font(.subheadline.weight(.semibold)).frame(minWidth: 46, minHeight: 44)
                arrow(-1, "Previous month", "chevron.left")
                arrow(1, "Next month", "chevron.right")
            }
            LazyVGrid(columns: Self.columns, spacing: 5) {
                ForEach(Self.weekdays, id: \.self) { weekday in
                    Text(weekday).font(.caption.bold()).foregroundStyle(.secondary)
                        .accessibilityHidden(true)
                }
                ForEach(0..<month.leading, id: \.self) { _ in
                    Color.clear.frame(height: 1).accessibilityHidden(true)
                }
                ForEach(month.days) { day in cell(day) }
            }
            HStack(spacing: 10) {
                Text("Open / total").foregroundStyle(.secondary).accessibilityLabel("Available over total upcoming sessions")
                Spacer(minLength: 0)
                Text("2+ open").foregroundStyle(CalendarPalette.open)
                Text("1 left").foregroundStyle(CalendarPalette.limited)
                Text("Full").foregroundStyle(CalendarPalette.full)
            }
            .font(.caption.weight(.semibold))
            .padding(.vertical, 4)
        }
    }

    private func arrow(_ offset: Int, _ label: String, _ symbol: String) -> some View {
        Button { navigate(offset) } label: {
            Image(systemName: symbol).font(.headline).frame(width: 44, height: 44)
                .contentShape(Rectangle())
        }
        .accessibilityLabel(label)
    }

    private func cell(_ day: SessionMonth.Day) -> some View {
        let selected = day.key == month.selected
        let today = day.key == month.today
        return Button { choose(day.key) } label: {
            VStack(spacing: 2) {
                Text("\(day.number)")
                    .font(.subheadline.weight(.semibold))
                    .foregroundStyle(day.level == "past" ? Color.secondary : Color.primary)
                    .underline(today, color: Color.lime)
                Text(day.total == 0 ? "–" : "\(day.open)/\(day.total)")
                    .font(.caption2.weight(.bold)).foregroundStyle(day.tint)
            }
            .monospacedDigit().lineLimit(1).minimumScaleFactor(0.65)
            .padding(.horizontal, 1)
            .frame(maxWidth: .infinity, minHeight: 46)
            .background(day.total > 0 ? day.tint.opacity(0.16) : Color.white.opacity(0.045),
                        in: RoundedRectangle(cornerRadius: 9))
            .overlay {
                if selected { RoundedRectangle(cornerRadius: 9).stroke(Color.lime, lineWidth: 2) }
            }
            .overlay(alignment: .topTrailing) {
                if day.mine > 0 {
                    Image(systemName: "checkmark.circle.fill").font(.system(size: 10))
                        .foregroundStyle(Color.lime).padding(2)
                }
            }
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel((today ? "Today, " : "") + day.spoken)
        .accessibilityAddTraits(selected ? .isSelected : [])
        .accessibilityIdentifier("day-\(day.key)")
    }
}

// Selection is local UI state. The store receives a command only from a
// separate action below the grid, never from a date or time button.
private enum TimeChoice: Equatable {
    case time(String)
    case add
}

private struct SessionTimeGrid: View {
    @Environment(\.dynamicTypeSize) private var typeSize
    let day: SessionMonth.Day
    let owner: Bool
    let selection: TimeChoice?
    let select: (TimeChoice) -> Void

    private var minimumWidth: CGFloat {
        if typeSize.isAccessibilitySize { return 240 }
        return typeSize >= .xxLarge ? 134 : 100
    }

    var body: some View {
        LazyVGrid(columns: [GridItem(.adaptive(minimum: minimumWidth), spacing: 8)], spacing: 8) {
            ForEach(day.times) { item in
                let caption = item.kind == "open" ? "Available" : item.kind == "mine" ? "Yours" : "Booked"
                let tint = item.kind == "open" ? CalendarPalette.open :
                    item.kind == "mine" ? Color.lime : Color(white: 0.76)
                let time = SessionClock.clock.string(from: coachingDate(item.date))
                tile(.time(item.date), time: time, caption: caption, tint: tint, mine: item.kind == "mine",
                     identifier: "slot-\(item.date)")
            }
            if owner && day.level != "past" {
                tile(.add, time: nil, caption: "Add time", tint: .lime, identifier: "slot-add")
            }
        }
    }

    private func tile(_ choice: TimeChoice, time: String?, caption: String,
                      tint: Color, mine: Bool = false, identifier: String) -> some View {
        let selected = selection == choice
        let date = SessionClock.label(day.key, SessionClock.long)
        let spoken = time.map { "\(date), \($0) Singapore time, 60 minutes, \(caption)" }
            ?? "Add time on \(date)"
        return Button { select(choice) } label: {
            VStack(spacing: 4) {
                if let time {
                    Text(time).font(.headline.monospacedDigit())
                        .foregroundStyle(Color.primary)
                } else {
                    Image(systemName: "plus").font(.headline)
                }
                HStack(spacing: 4) {
                    if mine { Image(systemName: "checkmark.circle.fill") }
                    Text(caption)
                }
                .font(.caption.weight(.semibold))
            }
            .foregroundStyle(tint)
            .padding(.vertical, 8)
            .padding(.horizontal, 4)
            .frame(maxWidth: .infinity, minHeight: 66)
            .background(tint.opacity(selected ? 0.23 : 0.11), in: RoundedRectangle(cornerRadius: 12))
            .overlay {
                RoundedRectangle(cornerRadius: 12)
                    .strokeBorder(selected ? Color.white : tint.opacity(0.22), lineWidth: selected ? 2 : 1)
            }
            .overlay(alignment: .topTrailing) {
                if selected {
                    Circle().fill(Color.white).frame(width: 6, height: 6).padding(7)
                }
            }
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(spoken)
        .accessibilityAddTraits(selected ? .isSelected : [])
        .accessibilityIdentifier(identifier)
    }
}

@MainActor
struct BookingView: View {
    @EnvironmentObject var store: Store
    @Environment(\.scenePhase) private var phase
    @State private var selected: String?
    @State private var start = Date()
    @State private var choice: TimeChoice?
    @State private var moving: String?
    @State private var cancelling: Slot?
    @State private var note = ""
    @State private var now = Date()

    private var owner: Bool { store.state.role == "owner" }
    private var original: Slot? {
        store.state.slots.first {
            $0.id == moving && $0.client == store.client.id && coachingDate($0.date) > now
        }
    }

    var body: some View {
        ScrollViewReader { proxy in
            ScrollView {
                VStack(alignment: .leading, spacing: 14) {
                    header
                    if let month = store.sessionMonth(day: selected, now: now), let day = month.current {
                        AvailabilityGrid(month: month, choose: { key in
                            choose(key)
                            withAnimation { proxy.scrollTo("day-detail", anchor: .center) }
                        }, navigate: { offset in
                            if let next = store.sessionMonth(day: month.selected, offset: offset, now: now) {
                                choose(next.selected)
                            }
                        })
                        .id("month")
                        Divider()
                        dayHeader(day).id("day-detail")
                        if let old = original {
                            HStack {
                                Text("Move \(stamp(old.date))").font(.footnote.weight(.medium))
                                Spacer()
                                Button("Keep time") {
                                    resetSelection()
                                    choose(SessionClock.key.string(from: coachingDate(old.date)))
                                    choice = .time(old.date)
                                }.frame(minHeight: 44)
                            }
                        }
                        SessionTimeGrid(day: day, owner: owner, selection: choice) { next in
                            if choice != next {
                                note = ""
                                choice = next
                            }
                        }
                        VStack(spacing: 0) {
                            actions(for: day, proxy: proxy)
                        }
                        .id("slot-details")
                        .onChange(of: choice) { _, next in
                            if next != nil {
                                withAnimation { proxy.scrollTo("slot-details", anchor: .bottom) }
                            }
                        }
                    } else {
                        ContentUnavailableView("Calendar unavailable", systemImage: "calendar.badge.exclamationmark")
                    }
                }
                .padding(.horizontal, 16).padding(.vertical, 12)
            }
            .scrollDismissesKeyboard(.interactively)
        }
        .onAppear {
            refresh()
            if selected == nil, let month = store.sessionMonth(day: nil) { choose(month.selected) }
        }
        .onChange(of: phase) { _, value in if value == .active { refresh() } }
        .task {
            while !Task.isCancelled {
                do { try await Task.sleep(for: .seconds(15)) } catch { break }
                refresh()
            }
        }
        .alert("Cancel this demo session?", isPresented: Binding(
            get: { cancelling != nil },
            set: { if !$0 { cancelling = nil } }
        ), presenting: cancelling) { slot in
            Button("Cancel session", role: .destructive) {
                if store.send("cancel", ["id": slot.id]) {
                    resetSelection()
                    store.toast("Cancelled. One credit returned.")
                }
            }
            Button("Keep booking", role: .cancel) {}
        } message: { slot in
            Text("\(stamp(slot.date)) · One credit will be returned.")
        }
    }

    private var header: some View {
        HStack {
            VStack(alignment: .leading, spacing: 2) {
                Text(owner ? "Calendar" : "Sessions").font(.title.bold())
                Text("Demo · SGT · 60 min").font(.caption).foregroundStyle(.secondary)
                    .accessibilityLabel("Simulated sessions, Singapore time, 60 minutes")
            }
            Spacer()
            if !owner {
                let count = coachingDate(store.client.until) > now ? store.client.credits : 0
                NavigationLink { MembershipView() } label: {
                    HStack(spacing: 4) {
                        Image(systemName: "creditcard")
                        Text(count == 1 ? "1 credit" : "\(count) credits")
                    }
                    .font(.subheadline.bold())
                    .padding(.horizontal, 10).frame(minHeight: 44)
                    .background(Color.lime.opacity(0.1), in: Capsule())
                }
                .accessibilityHint("Review membership and credits")
            }
        }
    }

    private func dayHeader(_ day: SessionMonth.Day) -> some View {
        HStack {
            Text(SessionClock.label(day.key, SessionClock.day)).font(.headline)
            Spacer()
            Text(day.detail).font(.subheadline.weight(.medium)).foregroundStyle(day.tint)
        }
        .accessibilityElement(children: .combine)
        .accessibilityAddTraits(.isHeader)
    }

    @ViewBuilder private func actions(for day: SessionMonth.Day, proxy: ScrollViewProxy) -> some View {
        if choice == .add && owner && day.level != "past" {
            addSlot(day.key)
        } else if case let .time(date)? = choice,
                  let item = day.times.first(where: { $0.date == date }) {
            let startTime = coachingDate(date)
            let endTime = startTime.addingTimeInterval(3600)
            let tomorrow = SessionClock.key.string(from: endTime) != day.key
            let startText = SessionClock.clock.string(from: startTime)
            let endText = SessionClock.clock.string(from: endTime)
            VStack(alignment: .leading, spacing: 12) {
                HStack {
                    Text("\(startText) – \(endText)\(tomorrow ? " (+1 day)" : "")")
                        .font(.subheadline.bold().monospacedDigit())
                    Spacer()
                    Button { clearChoice() } label: {
                        Image(systemName: "xmark").frame(width: 44, height: 44)
                            .contentShape(Rectangle())
                    }.accessibilityLabel("Clear time selection")
                }
                if owner, let slot = store.state.slots.first(where: { $0.date == date }) {
                    coachActions(slot)
                } else if !owner, item.kind == "open",
                          let slot = store.state.slots.first(where: { $0.date == date && $0.client.isEmpty }) {
                    clientActions(slot)
                } else if !owner, item.kind == "mine",
                          let slot = store.state.slots.first(where: { $0.date == date && $0.client == store.client.id }) {
                    if !slot.note.isEmpty { Text(slot.note).font(.subheadline).foregroundStyle(.secondary) }
                    if moving == nil {
                        HStack {
                            Button("Reschedule") {
                                clearChoice()
                                moving = slot.id
                                withAnimation { proxy.scrollTo("month", anchor: .top) }
                            }.frame(minHeight: 44)
                            Spacer()
                            Button("Cancel", role: .destructive) { cancelling = slot }
                                .frame(minHeight: 44)
                        }.buttonStyle(.bordered)
                    } else {
                        Text("Choose an available time").font(.subheadline)
                    }
                } else {
                    Text("Booked").font(.subheadline).foregroundStyle(.secondary)
                }
            }
            .padding(.horizontal, 14).padding(.bottom, 14)
            .background(Color.white.opacity(0.055), in: RoundedRectangle(cornerRadius: 16))
        }
    }

    @ViewBuilder private func coachActions(_ slot: Slot) -> some View {
        if slot.client.isEmpty {
            Button("Close slot") {
                if store.send("close", ["id": slot.id]) {
                    clearChoice()
                    store.toast("Slot closed")
                }
            }.buttonStyle(.bordered).controlSize(.large)
        } else if let athlete = store.state.clients.first(where: { $0.id == slot.client && $0.coach == "demo-coach" }) {
            Label(athlete.name, systemImage: "person.fill").font(.headline)
            if !slot.note.isEmpty { Text(slot.note).font(.subheadline).foregroundStyle(.secondary) }
        } else {
            Text("Booked").foregroundStyle(.secondary)
        }
    }

    @ViewBuilder private func clientActions(_ slot: Slot) -> some View {
        let expiry = coachingDate(store.client.until)
        if moving == nil && (expiry <= now || store.client.credits < 1) {
            NavigationLink("Get session credits") { MembershipView() }
                .buttonStyle(ActionButton())
        } else if coachingDate(slot.date).addingTimeInterval(3600) > expiry {
            NavigationLink("Renew to cover this session") { MembershipView() }
                .buttonStyle(ActionButton())
        } else if moving == nil {
            TextField("Optional focus for the coach", text: $note, axis: .vertical)
                .textFieldStyle(.roundedBorder)
            Text("In person · Demo studio").font(.footnote).foregroundStyle(.secondary)
            Button("Confirm demo booking · 1 credit") { confirm(slot) }
                .buttonStyle(ActionButton())
        } else if original != nil {
            Button("Confirm demo move") { confirm(slot) }
                .buttonStyle(ActionButton())
        }
    }

    private func addSlot(_ day: String) -> some View {
        HStack {
            DatePicker("Start time", selection: $start, displayedComponents: .hourAndMinute)
                .labelsHidden()
                .environment(\.timeZone, SessionClock.zone)
            Spacer()
            Button {
                let clock = SessionClock.clock.string(from: start)
                if store.send("open", ["date": day + "T" + clock + ":00+08:00"]) {
                    start = start.addingTimeInterval(3600)
                    clearChoice()
                    store.toast("Slot opened")
                }
            } label: {
                Label("Open slot", systemImage: "plus")
            }
            .buttonStyle(.borderedProminent).controlSize(.large).foregroundStyle(Color.ink)
            .accessibilityHint("Add one hour on the selected date, Singapore time")
        }
        .padding(.vertical, 4)
    }

    private func choose(_ key: String) {
        selected = key
        clearChoice()
        if owner, let midnight = SessionClock.key.date(from: key) {
            let morning = midnight.addingTimeInterval(9 * 3600)
            let nextHour = Date(timeIntervalSince1970: ceil(Date().timeIntervalSince1970 / 3600) * 3600)
            start = max(morning, nextHour)
        }
    }

    private func refresh() {
        now = Date()
        if moving != nil && original == nil { resetSelection() }
        if case let .time(date)? = choice, coachingDate(date) <= now { clearChoice() }
    }

    private func confirm(_ slot: Slot) {
        if let from = moving {
            if store.send("move", ["id": from, "to": slot.id]) {
                resetSelection()
                choice = .time(slot.date)
                store.toast("Session moved. Credits unchanged.")
            }
        } else if store.send("book", ["id": slot.id, "note": note]) {
            resetSelection()
            choice = .time(slot.date)
            store.toast("Session booked")
        }
    }

    private func clearChoice() {
        choice = nil
        note = ""
    }

    private func resetSelection() {
        moving = nil
        clearChoice()
    }
}
