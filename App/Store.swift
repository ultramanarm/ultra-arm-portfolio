import Foundation
import JavaScriptCore
import SwiftUI

struct Lift: Decodable, Equatable {
    var name: String
    var side: String
    var kg: Double
    var reps: Int
    var rpe: Double

    var json: [String: Any] {
        ["name": name, "side": side, "kg": kg, "reps": reps, "rpe": rpe]
    }
}

struct Plan: Decodable, Equatable {
    var title: String
    var moves: [Lift]
}

struct DailyWorkout: Decodable {
    let weekday: Int
    let moves: [Lift]
    let rest: Int
    let note: String
}

struct TrainingProgram: Decodable, Identifiable {
    let id, title, source, schedule, kind, note: String
    let moves: [Lift]
    let rest: Int
    let weekdays: [Int]
    let workouts: [DailyWorkout]?
    let start, runID: String?
    var weekly: Bool { kind == "weekly" }

    // v0.5 routines and coach assignments share one workout across training days.
    func target(for weekday: Int) -> DailyWorkout {
        workouts?.first { $0.weekday == weekday }
            ?? DailyWorkout(weekday: weekday, moves: moves, rest: rest, note: note)
    }
}

struct TrainingWeek: Decodable {
    struct Day: Decodable, Identifiable {
        let key, state: String
        let number: Int
        var id: String { key }
    }
    let today, selected: String
    let days: [Day]
    let programs: [TrainingProgram]
    let editableIDs: [String]
    let active: TrainingProgram?
    var current: Day? { days.first { $0.key == selected } }
    // The seven day keys are Monday-first in Singapore, regardless of device locale.
    var weekday: Int { days.firstIndex { $0.key == selected } ?? 0 }
}

struct Workout: Decodable {
    // Older logs are timestamped only. Program targets are frozen at save time.
    let programTitle, day, runID: String?
    let prescribed: [Lift]?
    let prescribedRest: Int?
    let prescribedNote: String?
    let date: String
    let sets: [Lift]
    let note: String
}

struct Meal: Decodable {
    let date, name: String
    let kcal, protein: Double
}

struct FoodMedia: Decodable, Equatable, Identifiable {
    let id, kind: String
    let bytes: Int
    let container: String?  // Pre-0.8 clips were stored as MOV.
}

struct FoodChat: Decodable {
    struct Message: Decodable, Identifiable {
        let id, date, role, text: String
        let attachment: FoodMedia?
    }
    struct Proposal: Decodable, Identifiable {
        let id, type, name, day: String
        let kcal, protein: Double
        let editIndex: Int?
    }
    let messages, draftMedia: [Message]
    let canEdit: Bool
    let pending: Proposal?
    let meals: [Meal]
    let totals, target: Target
    let today: String
    let exampleTarget: Bool
}

struct FoodWeek: Decodable {
    struct Entry: Decodable, Identifiable {
        let index: Int
        var id: Int { index }
        let date, name: String
        let kcal, protein: Double
        let ingredients: [String]
        let references: [FoodChat.Message]
        let corrections: [Meal]
    }
    struct Day: Decodable, Identifiable {
        let day, weekday, shortDate, monthTitle, spoken: String
        let number: Int
        var id: String { day }
        let totals: Target
        let meals: [Entry]
    }
    let today, start, end, label, range, spoken: String
    let totals: Target
    let days: [Day]
}

struct Target: Decodable {
    let kcal, protein: Double
}

struct Payment: Decodable, Identifiable {
    let id, date, product: String
    let amount: Int
    let success: Bool
}

struct Client: Decodable, Identifiable {
    let id, name, coach, goal: String
    let credits, months: Int
    let until: String
    let plan: Plan
    let logs: [Workout]
    let meals: [Meal]
    let target: Target
    let payments: [Payment]

    // Never expose a different roster member if initialization fails.
    fileprivate static let unavailable = Client(
        id: "", name: "Unavailable", coach: "", goal: "", credits: 0, months: 0, until: "",
        plan: Plan(title: "", moves: []), logs: [], meals: [],
        target: Target(kcal: 0, protein: 0), payments: []
    )
}

struct Slot: Decodable, Identifiable {
    let id, date, client, note: String
}

// Derived for the active role only. None of these types are part of the save file.
struct SessionMonth: Decodable {
    struct Time: Decodable, Identifiable {
        let date, kind: String
        var id: String { date }
    }
    struct Day: Decodable, Identifiable {
        let key, level: String
        let number, open, total, mine: Int
        let times: [Time]
        var id: String { key }
    }
    let month, today, selected: String
    let leading: Int
    let days: [Day]
    var current: Day? { days.first { $0.key == selected } }
}

struct AuditEntry: Decodable {
    let date, role, type, client: String
}

struct Snapshot: Decodable {
    let role: String
    let clients: [Client]
    let slots: [Slot]
    let selected: String
    let audit: [AuditEntry]
}

struct Estimate: Decodable {
    let type, name: String
    let kcal, protein: Double
    let hint: String
}

func storedInstant(_ date: String) -> Date? {
    let parser = ISO8601DateFormatter()
    parser.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
    let fractional = parser.date(from: date)
    parser.formatOptions = [.withInternetDateTime]
    return fractional ?? parser.date(from: date)
}

func stamp(_ date: String) -> String {
    guard let instant = storedInstant(date) else { return "—" }
    let display = DateFormatter()
    display.locale = Locale(identifier: "en_SG")
    display.timeZone = TimeZone(identifier: "Asia/Singapore")
    display.dateFormat = "d MMM yyyy · h:mm a 'SGT'"
    return display.string(from: instant)
}

private struct BridgeError: LocalizedError {
    let message: String
    var errorDescription: String? { message }
}

// The context has no native callbacks or references to the Store. Only the two
// bundled scripts and a constant wrapper are evaluated. All user input is data.
private struct DemoRuntime {
    private let context: JSContext
    private let invoke: JSValue

    init() throws {
        guard let js = JSContext() else {
            throw BridgeError(message: "The offline demo engine could not start.")
        }
        for script in ["core", "nutrition"] {
            guard let url = Bundle.main.url(forResource: script, withExtension: "js") else {
                throw BridgeError(message: "Missing demo resource \(script).js.")
            }
            js.evaluateScript(try String(contentsOf: url, encoding: .utf8), withSourceURL: url)
            try Self.check(js)
        }
        let function = js.evaluateScript("""
        (function(operation, stateJSON, inputJSON) {
            "use strict";
            const input = JSON.parse(inputJSON);
            switch (operation) {
                case "create": return JSON.stringify(UA.create());
                case "foodWeek": return JSON.stringify(UA.foodWeek(JSON.parse(stateJSON), input));
                case "food": return JSON.stringify(UA.food(JSON.parse(stateJSON), input));
                case "training": return JSON.stringify(UA.training(JSON.parse(stateJSON), input));
                case "calendar": return JSON.stringify(UA.calendar(JSON.parse(stateJSON), input));
                case "apply": return JSON.stringify(UA.apply(JSON.parse(stateJSON), input));
                // This is one fictional roster. Never persist a login or an owner selection.
                case "archive": {
                    const {clients, slots, audit} = JSON.parse(stateJSON);
                    return JSON.stringify({version: 1, clients, slots, audit});
                }
                case "restore": {
                    const {version, clients, slots, audit} = JSON.parse(stateJSON);
                    if (version !== 1) throw new Error("Unsupported demo save version.");
                    const roster = new Set(["a", "b"]), mediaIDs = new Set();
                    if (!Array.isArray(clients) || clients.length !== roster.size ||
                        !clients.every(c => c.coach === "demo-coach" && roster.delete(c.id) &&
                            Number.isSafeInteger(c.credits) && c.credits >= 0 &&
                            Number.isSafeInteger(c.months) && c.months >= 0 && UA.validatePrograms(c) && UA.validateFood(c, mediaIDs)) ||
                        !Array.isArray(slots) || !Array.isArray(audit) ||
                        new Set(slots.map(s => s.id)).size !== slots.length ||
                        !slots.every(s => ["", "a", "b"].includes(s.client) &&
                            Number.isFinite(Date.parse(s.date)) && (s.client || s.note === ""))) {
                        throw new Error("Invalid demo roster or bookings.");
                    }
                    return JSON.stringify({role:"guest", selected:"a", clients, slots, audit});
                }
                // Only this reduced snapshot is published to SwiftUI. The reducer keeps full state.
                case "project": {
                    const {role, selected, clients, slots} = JSON.parse(stateJSON);
                    if (role === "guest") {
                        return JSON.stringify({role, selected:"", clients:[], slots:[], audit:[]});
                    }
                    const owner = role === "owner";
                    if (!owner && (role !== "client" || selected !== "a")) throw new Error("Invalid demo role.");
                    const visible = clients.filter(c => c.coach === "demo-coach" && (owner || c.id === "a"));
                    if (!visible.some(c => c.id === selected)) throw new Error("Unknown demo client.");
                    const available = slots.filter(s => s.client === "" || visible.some(c => c.id === s.client));
                    if (owner) for (const c of visible) {
                        delete c.myPrograms;
                        delete c.chat;
                        c.meals = [];
                        c.target = {kcal:0, protein:0};
                    }
                    return JSON.stringify({role, selected, clients:visible, slots:available, audit:[]});
                }
                case "parse": return JSON.stringify(Nutrition.parse(input.text));
                default: throw new Error("Unknown demo operation.");
            }
        })
        """)
        try Self.check(js)
        guard let function = function, function.isObject else {
            throw BridgeError(message: "Could not load the offline demo.")
        }
        context = js
        invoke = function
    }

    private static func check(_ js: JSContext) throws {
        if let exception = js.exception {
            js.exception = nil
            let detail = exception.toString() ?? "The demo could not complete that change."
            throw BridgeError(message: detail.hasPrefix("Error: ") ? String(detail.dropFirst(7)) : detail)
        }
    }

    func run(_ operation: String, state: String = "{}", input: [String: Any] = [:]) throws -> String {
        guard JSONSerialization.isValidJSONObject(input) else {
            throw BridgeError(message: "Check the values and enter finite numbers.")
        }
        let body = try JSONSerialization.data(withJSONObject: input)
        let result = invoke.call(withArguments: [operation, state, String(decoding: body, as: UTF8.self)])
        try Self.check(context)
        guard let result = result, result.isString, let json = result.toString() else {
            throw BridgeError(message: "The offline demo returned an unreadable response.")
        }
        return json
    }
}

// Local only, inside the app container. Exclude the whole folder (including
// temporary files from atomic replacement) from backup. Use synthetic data only.
private struct DemoFile {
    private let file: URL

    init() throws {
        let manager = FileManager.default
        let support = try manager.url(for: .applicationSupportDirectory, in: .userDomainMask,
                                      appropriateFor: nil, create: true)
        var folder = support.appendingPathComponent("UltraArmDemo", isDirectory: true)
        try manager.createDirectory(at: folder, withIntermediateDirectories: true)
        var values = URLResourceValues()
        values.isExcludedFromBackup = true
        try folder.setResourceValues(values)
        file = folder.appendingPathComponent("session.json")
    }

    func load() throws -> String? {
        do {
            return try String(contentsOf: file, encoding: .utf8)
        } catch let error as CocoaError where error.code == .fileReadNoSuchFile || error.code == .fileNoSuchFile {
            return nil
        }
    }

    private var mediaRoot: URL {
        file.deletingLastPathComponent().appendingPathComponent("ChatMedia", isDirectory: true)
    }

    func mediaLocation(_ attachment: FoodMedia, for client: String) throws -> URL {
        guard client == "a", let key = UUID(uuidString: attachment.id),
              ["photo", "video"].contains(attachment.kind) else {
            throw BridgeError(message: "Unavailable attachment.")
        }
        let ext = attachment.container ?? "mov"
        guard ["mov", "mp4", "m4v"].contains(ext) else {
            throw BridgeError(message: "Unavailable video.")
        }
        let folder = mediaRoot.appendingPathComponent(client, isDirectory: true)
        return folder.appendingPathComponent(key.uuidString)
            .appendingPathExtension(attachment.kind == "photo" ? "jpg" : ext)
    }

    func saveMedia(_ data: Data, as attachment: FoodMedia, for client: String) throws -> URL {
        let url = try mediaLocation(attachment, for: client)
        let maxBytes = (attachment.kind == "photo" ? 5 : 15) * 1024 * 1024
        guard !data.isEmpty, data.count == attachment.bytes, data.count <= maxBytes,
              !FileManager.default.fileExists(atPath: url.path) else {
            throw BridgeError(message: "Choose a smaller photo or video.")
        }
        try FileManager.default.createDirectory(at: url.deletingLastPathComponent(), withIntermediateDirectories: true)
        try data.write(to: url, options: [.atomic, .completeFileProtection])
        return url
    }

    func removeDemoMedia() throws {
        if FileManager.default.fileExists(atPath: mediaRoot.path) {
            try FileManager.default.removeItem(at: mediaRoot)
        }
    }

    func save(_ json: String) throws {
        try Data(json.utf8).write(to: file, options: [.atomic, .completeFileProtection])
    }
}

@MainActor
final class Store: ObservableObject {
    @Published private(set) var state = Snapshot(role: "guest", clients: [], slots: [], selected: "", audit: [])
    @Published var error: String?
    @Published var notice: String?

    private var runtime: DemoRuntime?
    private var stateJSON: String?

    var client: Client {
        state.clients.first { $0.id == state.selected } ?? .unavailable
    }

    init() {
        do {
            let engine = try DemoRuntime()
            runtime = engine
            if let archive = try DemoFile().load() {
                try accept(engine.run("restore", state: archive), engine: engine, save: false)
            } else {
                try accept(engine.run("create"), engine: engine, save: false)
            }
        } catch {
            // Never replace an unreadable save with seed data on the next command.
            self.error = runtime == nil ? error.localizedDescription :
                "The saved demo could not open. Unlock the device and reopen the app, or reset demo data to start over."
        }
    }

    // Decode the full record and the view projection before committing. A failed
    // write leaves both the previous view and the next reducer input untouched.
    private func accept(_ json: String, engine: DemoRuntime, save: Bool) throws {
        let decoder = JSONDecoder()
        _ = try decoder.decode(Snapshot.self, from: Data(json.utf8))
        let visible = try engine.run("project", state: json)
        let next = try decoder.decode(Snapshot.self, from: Data(visible.utf8))
        if next.role == "client" {
            let diary = try engine.run("food", state: json)
            _ = try decoder.decode(FoodChat.self, from: Data(diary.utf8))
        }
        if save {
            let archive = try engine.run("archive", state: json)
            try DemoFile().save(archive)
        }
        stateJSON = json
        state = next
    }

    @discardableResult
    func send(_ type: String, _ fields: [String: Any] = [:]) -> Bool {
        do {
            guard let engine = runtime, let previous = stateJSON else {
                throw BridgeError(message: "Demo data unavailable. Reopen the app or reset demo data.")
            }
            var input = fields
            input["type"] = type
            let next = try engine.run("apply", state: previous, input: input)
            try accept(next, engine: engine, save: type != "role" && type != "select")
            error = nil
            return true
        } catch {
            self.error = error.localizedDescription
            return false
        }
    }

    // Read the full state here, so occupied times filtered from the client
    // snapshot still count as booked. Only anonymous dates and counts leave JS.
    func sessionMonth(day: String?, offset: Int = 0, now: Date = Date()) -> SessionMonth? {
        guard let engine = runtime, let source = stateJSON else { return nil }
        var fields: [String: Any] = ["offset": offset, "now": floor(now.timeIntervalSince1970 * 1000)]
        if let day { fields["day"] = day }
        guard let json = try? engine.run("calendar", state: source, input: fields) else { return nil }
        return try? JSONDecoder().decode(SessionMonth.self, from: Data(json.utf8))
    }

    func training(day: String? = nil, offset: Int = 0) -> TrainingWeek? {
        guard let engine = runtime, let source = stateJSON else { return nil }
        var fields: [String: Any] = ["offset": offset]
        if let day { fields["day"] = day }
        guard let json = try? engine.run("training", state: source, input: fields) else { return nil }
        return try? JSONDecoder().decode(TrainingWeek.self, from: Data(json.utf8))
    }

    func food() -> FoodChat? {
        guard let engine = runtime, let source = stateJSON, state.role == "client",
              let json = try? engine.run("food", state: source) else { return nil }
        return try? JSONDecoder().decode(FoodChat.self, from: Data(json.utf8))
    }

    func foodWeek(day: String? = nil, offset: Int = 0) -> FoodWeek? {
        guard let engine = runtime, let source = stateJSON, state.role == "client" else { return nil }
        var fields: [String: Any] = ["offset": offset]
        if let day { fields["day"] = day }
        guard let json = try? engine.run("foodWeek", state: source, input: fields) else { return nil }
        return try? JSONDecoder().decode(FoodWeek.self, from: Data(json.utf8))
    }

    // Only a client with the matching saved message can open a local media file.
    func mediaURL(_ ref: FoodMedia) -> URL? {
        guard state.role == "client", food()?.messages.contains(where: { $0.attachment == ref }) == true,
              let url = try? DemoFile().mediaLocation(ref, for: state.selected),
              let size = try? url.resourceValues(forKeys: [.fileSizeKey]).fileSize,
              size == ref.bytes else { return nil }
        return url
    }

    func sendMedia(_ data: Data, kind: String, container: String?, caption: String) -> Bool {
        guard state.role == "client", state.selected == "a" else { return false }
        let ref = FoodMedia(id: UUID().uuidString, kind: kind, bytes: data.count, container: container)
        do {
            let url = try DemoFile().saveMedia(data, as: ref, for: state.selected)
            var fields: [String: Any] = ["kind": kind, "id": ref.id, "bytes": data.count]
            if let container { fields["container"] = container }
            guard send("chatMedia", ["attachment": fields, "text": caption]) else {
                try FileManager.default.removeItem(at: url)
                return false
            }
            return true
        } catch {
            self.error = "Could not save this attachment locally. Keep your device unlocked and check free space."
            return false
        }
    }

    func resetDemo() {
        guard let engine = runtime else {
            error = "The offline demo engine is unavailable."
            return
        }
        do {
            try accept(engine.run("create"), engine: engine, save: true)
            error = nil
            do {
                try DemoFile().removeDemoMedia()
                toast("Demo data reset")
            } catch {
                self.error = "Records reset. Unlock the device and reset again to remove remaining demo attachments."
            }
        } catch {
            self.error = error.localizedDescription
        }
    }

    func toast(_ message: String) {
        notice = message
    }

    func parse(_ text: String) -> Estimate? {
        do {
            guard let engine = runtime else {
                throw BridgeError(message: "The offline demo is unavailable.")
            }
            let json = try engine.run("parse", input: ["text": text])
            let estimate = try JSONDecoder().decode(Estimate.self, from: Data(json.utf8))
            error = nil
            return estimate
        } catch {
            self.error = error.localizedDescription
            return nil
        }
    }
}
