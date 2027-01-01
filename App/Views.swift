import SwiftUI
import Foundation
import PhotosUI
import CoreTransferable
import UniformTypeIdentifiers
import AVKit
import AVFoundation
import ImageIO
import UIKit

extension Color {
    static let lime = Color(red: 0.82, green: 1, blue: 0.33)
    static let ink = Color(red: 0.06, green: 0.075, blue: 0.08)
}

struct Heading: View {
    let eyebrow: String
    let title: String
    init(_ eyebrow: String, _ title: String) {
        self.eyebrow = eyebrow
        self.title = title
    }
    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            Text(eyebrow.uppercased()).font(.caption.bold()).tracking(1.2).foregroundStyle(Color.lime)
            Text(title).font(.largeTitle.weight(.heavy)).tracking(-1)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }
}

struct Panel<Content: View>: View {
    private let content: Content
    init(@ViewBuilder _ build: () -> Content) { content = build() }
    var body: some View {
        VStack(alignment: .leading, spacing: 12) { content }
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(16)
            .background(Color.white.opacity(0.065), in: RoundedRectangle(cornerRadius: 18))
            .overlay(RoundedRectangle(cornerRadius: 18).stroke(Color.white.opacity(0.07)))
    }
}

struct ActionButton: ButtonStyle {
    @Environment(\.isEnabled) private var enabled
    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .font(.headline)
            .frame(maxWidth: .infinity, minHeight: 48)
            .padding(.horizontal, 4)
            .foregroundStyle(Color.ink)
            .background(Color.lime, in: RoundedRectangle(cornerRadius: 14))
            .opacity(enabled ? (configuration.isPressed ? 0.72 : 1) : 0.4)
    }
}

// Original interlocking angled strokes, built from normalized points.
private struct ArmMark: Shape {
    func path(in rect: CGRect) -> Path {
        var p = Path()
        for stroke in [[(8,1),(18,1),(12,23),(20,23),(26,1),(36,1),(27,33),(7,33),(1,25)],
                       [(39,1),(46,1),(49,33),(39,33),(38,22),(33,22)]] {
            p.addLines(stroke.map { x, y in
                CGPoint(x: CGFloat(x) * rect.width / 50, y: CGFloat(y) * rect.height / 34)
            })
            p.closeSubpath()
        }
        return p
    }
}

@MainActor
struct RootView: View {
    @StateObject private var store = Store()

    var body: some View {
        VStack(spacing: 0) {
            HStack(spacing: 7) {
                ArmMark().fill(Color.lime).frame(width: 36, height: 25).accessibilityHidden(true)
                Text("ULTRA ARM").font(.headline.weight(.black).italic())
                Spacer()
                if store.state.role == "guest" {
                    Text("PRIVATE DEMO").font(.caption2.bold()).foregroundStyle(Color.lime)
                } else {
                    Button("Switch role") {
                        store.notice = nil
                        store.send("role", ["role": "guest"])
                    }.font(.subheadline.bold()).frame(minHeight: 44)
                }
            }
            .padding(.horizontal, 18)
            .frame(minHeight: 54)
            Divider()
            Group {
                if store.state.role == "owner" {
                    TabView {
                        NavigationStack { OwnerView() }.tabItem { Label("Clients", systemImage: "person.2.fill") }
                        NavigationStack { BookingView() }.tabItem { Label("Calendar", systemImage: "calendar") }
                    }
                } else if store.state.role == "client" {
                    if store.client.goal.isEmpty {
                        Welcome()
                    } else {
                        TabView {
                            NavigationStack { TrainingView() }.tabItem { Label("Train", systemImage: "dumbbell.fill") }
                            NavigationStack { FoodView() }.tabItem { Label("Food", systemImage: "fork.knife") }
                            NavigationStack { BookingView() }.tabItem { Label("Sessions", systemImage: "calendar") }
                            NavigationStack { MembershipView() }.tabItem { Label("Plan", systemImage: "creditcard") }
                        }
                    }
                } else {
                    Storefront()
                }
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity)
        }
        .environmentObject(store)
        .background(Color.ink.ignoresSafeArea())
        .tint(Color.lime)
        .overlay(alignment: .top) {
            if let message = store.notice {
                Text(message).font(.subheadline.bold()).foregroundStyle(Color.ink)
                    .padding(12).background(Color.lime, in: RoundedRectangle(cornerRadius: 12))
                    .padding(.horizontal).padding(.top, 6)
                    .allowsHitTesting(false)
                    .task(id: message) {
                        try? await Task.sleep(for: .seconds(3))
                        if !Task.isCancelled, store.notice == message { store.notice = nil }
                    }
            }
        }
        .alert("Check that entry", isPresented: Binding(
            get: { store.error != nil }, set: { if !$0 { store.error = nil } }
        )) { Button("OK") { store.error = nil } } message: { Text(store.error ?? "") }
    }
}

@MainActor
private struct Storefront: View {
    @EnvironmentObject var store: Store
    @State private var confirmingReset = false
    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 18) {
                VStack(alignment: .leading, spacing: 16) {
                    Text("DEMO COACH   /   SINGAPORE").font(.caption.bold()).tracking(1).foregroundStyle(Color.lime)
                    VStack(alignment: .leading, spacing: -2) {
                        Text("Armwrestling")
                        Text("coaching").foregroundStyle(Color.lime)
                    }
                    .font(.system(size: 38, weight: .heavy).italic())
                    .minimumScaleFactor(0.6)
                    .lineLimit(1)
                    Text("Personal programs and 1:1 table sessions.")
                        .font(.subheadline)
                    Button("Client demo") { store.send("role", ["role": "client"]) }
                        .buttonStyle(ActionButton())
                        .accessibilityIdentifier("client-demo")
                }
                .padding(20)
                .background(alignment: .trailing) {
                    ArmMark().fill(Color.lime.opacity(0.10)).frame(width: 250, height: 175).offset(x: 50)
                }
                .background(LinearGradient(colors: [Color.lime.opacity(0.13), .white.opacity(0.03)],
                                           startPoint: .topLeading, endPoint: .bottomTrailing))
                .clipShape(RoundedRectangle(cornerRadius: 22))
                VStack(alignment: .leading, spacing: 12) {
                    HStack {
                        Text("Coaching plans").font(.headline)
                        Spacer()
                        Text("Draft · SGD").font(.caption.bold()).foregroundStyle(.secondary)
                    }
                    offer("First month", "Online + 1 live session", 101)
                    Divider()
                    offer("Monthly from month 2", "Online + 2 live sessions", 202)
                    Divider()
                    offer("Extra live session", "1:1 with the coach", 51)
                }.padding(.horizontal, 4)
                Button {
                    store.send("role", ["role": "owner"])
                } label: {
                    Label("Coach demo", systemImage: "person.2")
                        .frame(maxWidth: .infinity, minHeight: 38)
                }
                .buttonStyle(.bordered)
                .accessibilityIdentifier("coach-demo")
                Text("Fictional entries only. Simulated bookings and payments.")
                    .font(.caption).foregroundStyle(.secondary)
                Button("Reset demo data", role: .destructive) { confirmingReset = true }
                    .frame(maxWidth: .infinity, minHeight: 44)
                    .confirmationDialog("Reset both sample clients?", isPresented: $confirmingReset,
                                        titleVisibility: .visible) {
                        Button("Reset both clients", role: .destructive) { store.resetDemo() }
                        Button("Keep data", role: .cancel) {}
                    } message: {
                        Text("This replaces saved workouts, meals, chat, attachments, programs, bookings and mock payments with the original examples.")
                    }
            }.padding()
        }
    }

    private func offer(_ title: String, _ text: String, _ amount: Int) -> some View {
        VStack(alignment: .leading, spacing: 4) {
            HStack {
                Text(title).font(.headline)
                Spacer()
                Text("S$\(amount)").font(.headline).foregroundStyle(Color.lime)
            }
            Text(text).font(.subheadline).foregroundStyle(.secondary)
        }
    }
}

@MainActor
private struct Welcome: View {
    @EnvironmentObject var store: Store
    @State private var goal = "Build wrist control"
    var body: some View {
        ScrollView {
            VStack(spacing: 16) {
                Heading(store.client.name, "Training goal")
                Panel {
                    Picker("Training focus", selection: $goal) {
                        ForEach(["Build wrist control", "Improve left arm strength", "Prepare for table practice"],
                                id: \.self) { Text($0) }
                    }.pickerStyle(.inline)
                    Text("The coach sees your goal and workouts. Food stays private.")
                        .font(.footnote).foregroundStyle(.secondary)
                    Button("Start training") { store.send("onboard", ["goal": goal]) }
                        .buttonStyle(ActionButton())
                }
            }.padding()
        }
    }
}

// Only the item explicitly returned by PhotosPicker is imported. Keep the
// preview in memory. Nothing is written to the chat until the user taps Send.
private struct PickedMedia: Transferable {
    let kind: String
    let data: Data
    let preview: Data
    let container: String?

    enum ImportError: LocalizedError {
        case tooLarge, unreadable
        var errorDescription: String? {
            switch self {
            case .tooLarge: return "Choose a photo up to 5 MB or a video up to 15 MB."
            case .unreadable: return "Couldn’t open that file. Try another photo or short video."
            }
        }
    }

    static var transferRepresentation: some TransferRepresentation {
        FileRepresentation(importedContentType: .image) { file in
            try checkSize(file.file, megabytes: 5)
            guard let source = CGImageSourceCreateWithURL(file.file as CFURL, nil) else {
                throw ImportError.unreadable
            }
            let options: [CFString: Any] = [
                kCGImageSourceCreateThumbnailFromImageAlways: true,
                kCGImageSourceCreateThumbnailWithTransform: true,
                kCGImageSourceThumbnailMaxPixelSize: 1600
            ]
            guard let image = CGImageSourceCreateThumbnailAtIndex(source, 0, options as CFDictionary),
                  let jpeg = UIImage(cgImage: image).jpegData(compressionQuality: 0.84) else {
                throw ImportError.unreadable
            }
            guard jpeg.count <= 5 * 1024 * 1024 else { throw ImportError.tooLarge }
            return PickedMedia(kind: "photo", data: jpeg, preview: jpeg, container: nil)
        }
        FileRepresentation(importedContentType: .movie) { file in
            try checkSize(file.file, megabytes: 15)
            let ext = file.file.pathExtension.lowercased()
            guard ["mov", "mp4", "m4v"].contains(ext) else { throw ImportError.unreadable }
            let asset = AVURLAsset(url: file.file)
            guard try await asset.load(.isPlayable) else { throw ImportError.unreadable }
            let generator = AVAssetImageGenerator(asset: asset)
            generator.appliesPreferredTrackTransform = true
            generator.maximumSize = CGSize(width: 360, height: 360)
            let frame = try await generator.image(at: .zero)
            guard let jpeg = UIImage(cgImage: frame.image).jpegData(compressionQuality: 0.8) else {
                throw ImportError.unreadable
            }
            let bytes = try Data(contentsOf: file.file)
            return PickedMedia(kind: "video", data: bytes, preview: jpeg, container: ext)
        }
    }

    private static func checkSize(_ url: URL, megabytes: Int) throws {
        guard let size = try url.resourceValues(forKeys: [.fileSizeKey]).fileSize, size > 0 else {
            throw ImportError.unreadable
        }
        guard size <= megabytes * 1024 * 1024 else { throw ImportError.tooLarge }
    }
}

private func foodAmount(_ amount: Double) -> String {
    amount.formatted(.number.grouping(.never).precision(.fractionLength(0...2)))
}

@MainActor
private struct FoodView: View {
    @EnvironmentObject var store: Store
    @Environment(\.scenePhase) private var phase
    @State private var view: FoodChat?
    @State private var message = ""
    @State private var selection: PhotosPickerItem?
    @State private var media: PickedMedia?
    @State private var importing = false
    @State private var playing: FoodMedia?
    @State private var positioned = false
    @State private var showHistory = false
    @State private var openFailed = false
    @FocusState private var composing: Bool

    var body: some View {
        VStack(spacing: 0) {
            if let chat = view {
                header(chat)
                Divider()
                transcript(chat)
                Divider()
                composer(chat)
            } else if openFailed {
                Button("Retry opening Wonton") { openChat() }
                    .frame(minHeight: 44)
            } else {
                ProgressView("Opening Wonton")
            }
        }
        .onAppear { openChat() }
        // Keep the transcript and draft mounted while browsing a separate stack.
        .sheet(isPresented: $showHistory) {
            MealHistory(today: view?.today ?? "", canEdit: view?.canEdit == true && !importing && media == nil &&
                        message.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty) { index in
                guard store.send("chatEdit", ["index":index]) else { return }
                showHistory = false
                refresh()
            }
        }
        .onChange(of: phase) { _, next in if next == .active && view != nil { refresh() } }
        .onDisappear { composing = false }
        .task {
            while !Task.isCancelled {
                do { try await Task.sleep(for: .seconds(30)) } catch { return }
                if let current = view, current.today != SessionClock.key.string(from: Date()) { refresh() }
            }
        }
        .task(id: selection) {
            guard let item = selection else { return }
            importing = true
            defer {
                if selection == item { importing = false; selection = nil }
            }
            do {
                guard let loaded = try await item.loadTransferable(type: PickedMedia.self) else {
                    throw PickedMedia.ImportError.unreadable
                }
                if !Task.isCancelled && selection == item && store.state.role == "client" { media = loaded }
            } catch {
                if !Task.isCancelled && selection == item {
                    store.error = (error as? PickedMedia.ImportError)?.errorDescription ??
                        PickedMedia.ImportError.unreadable.errorDescription
                }
            }
        }
        .sheet(item: $playing) { ref in
            if let url = store.mediaURL(ref) {
                LocalMediaViewer(ref: ref, url: url)
            } else {
                Text("Attachment unavailable").presentationDetents([.medium])
            }
        }
    }

    private func header(_ chat: FoodChat) -> some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack {
                VStack(alignment: .leading, spacing: 2) {
                    Text("Wonton").font(.title2.bold())
                    Label("Private · Offline simulation", systemImage: "lock.fill")
                        .font(.caption).foregroundStyle(.secondary)
                }
                Spacer()
                Button { showHistory = true } label: {
                    Label("History", systemImage: "clock.arrow.circlepath")
                        .font(.subheadline.bold()).frame(minHeight: 44)
                }.accessibilityLabel("Meal history").accessibilityIdentifier("meal-history")
            }
            HStack(spacing: 18) {
                meter("kcal", chat.totals.kcal, chat.target.kcal, .lime)
                meter("g protein", chat.totals.protein, chat.target.protein, .cyan)
            }
            Text(chat.exampleTarget ? "Today · SGT · Example targets" : "Today · SGT")
                .font(.caption2.weight(.medium)).foregroundStyle(.secondary)
        }.padding(.horizontal, 16).padding(.vertical, 10)
    }

    private func meter(_ label: String, _ value: Double, _ goal: Double, _ tint: Color) -> some View {
        VStack(alignment: .leading, spacing: 4) {
            HStack(alignment: .firstTextBaseline, spacing: 4) {
                Text(foodAmount(value)).font(.headline.bold())
                Text("/ \(foodAmount(goal)) \(label)").font(.caption).foregroundStyle(.secondary)
            }.monospacedDigit()
            ProgressView(value: min(value, goal), total: goal).tint(tint).accessibilityHidden(true)
        }.frame(maxWidth: .infinity, alignment: .leading).accessibilityElement(children: .combine)
    }

    private func transcript(_ chat: FoodChat) -> some View {
        ScrollViewReader { proxy in
            ScrollView {
                LazyVStack(spacing: 10) {
                    ForEach(chat.messages) { item in
                        bubble(item)
                    }
                    if let p = chat.pending {
                        MealProposalCard(proposal: p, links: chat.draftMedia, open: { playing = $0 }) { action, fields in
                            if action == "chatConfirm" && (media != nil || importing ||
                                !message.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty) {
                                store.error = "Send or clear your message before confirming."
                            } else if store.send(action, fields) { refresh() }
                        }.id("proposal-" + p.id)
                    }
                    Color.clear.frame(height: 1).id("chat-end")
                }.padding(14)
            }
            .scrollDismissesKeyboard(.interactively)
            .onAppear {
                guard !positioned else { return }
                positioned = true
                proxy.scrollTo("chat-end", anchor: .bottom)
            }
            .onChange(of: chat.messages.last?.id) { _, _ in
                withAnimation(.easeOut(duration: 0.2)) { proxy.scrollTo("chat-end", anchor: .bottom) }
            }
            .onChange(of: composing) { _, focused in
                if focused { proxy.scrollTo("chat-end", anchor: .bottom) }
            }
        }
    }

    private func bubble(_ item: FoodChat.Message) -> some View {
        let mine = item.role == "user"
        return HStack(alignment: .bottom, spacing: 0) {
            if mine { Spacer(minLength: 36) }
            VStack(alignment: .leading, spacing: 6) {
                if let ref = item.attachment {
                    Button { playing = ref } label: {
                        Label(ref.kind == "photo" ? "View photo" : "Play video",
                              systemImage: ref.kind == "photo" ? "photo" : "play.circle.fill")
                            .font(.headline).frame(minHeight: 44)
                    }.tint(Color.ink)
                    if item.text != (ref.kind == "photo" ? "Photo" : "Video") {
                        Text(item.text).font(.body)
                    }
                } else {
                    Text(item.text).font(.body)
                        .accessibilityLabel((mine ? "You. " : "Wonton. ") + item.text)
                }
                Text(shortTime(item.date)).font(.caption2).opacity(0.7)
                    .accessibilityLabel(stamp(item.date))
            }
            .padding(.horizontal, 13).padding(.vertical, 10)
            .foregroundStyle(mine ? Color.ink : Color.primary)
            .background(mine ? Color.lime : Color.white.opacity(0.09),
                        in: RoundedRectangle(cornerRadius: 17, style: .continuous))
            if !mine { Spacer(minLength: 36) }
        }
    }

    private func shortTime(_ iso: String) -> String {
        let parser = ISO8601DateFormatter()
        parser.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        guard let date = parser.date(from: iso) else { return "" }
        if SessionClock.key.string(from: date) == view?.today { return SessionClock.clock.string(from: date) }
        return SessionClock.day.string(from: date) + " · " + SessionClock.clock.string(from: date)
    }

    private func composer(_ chat: FoodChat) -> some View {
        VStack(spacing: 5) {
            if let item = media {
                HStack {
                    if let thumbnail = UIImage(data: item.preview) {
                        Image(uiImage: thumbnail).resizable().scaledToFill().frame(width: 62, height: 62)
                            .clipShape(RoundedRectangle(cornerRadius: 12))
                    }
                    VStack(alignment: .leading) {
                        Text(item.kind == "photo" ? "Photo" : "Video").font(.headline)
                        Text("Local only · No analysis").font(.caption).foregroundStyle(.secondary)
                    }
                    Spacer()
                    Button { media = nil } label: {
                        Image(systemName: "xmark.circle.fill").frame(width: 44, height: 44)
                    }.accessibilityLabel("Remove attachment")
                }.padding(.horizontal, 5)
            }
            HStack(alignment: .bottom, spacing: 5) {
                PhotosPicker(selection: $selection, matching: .any(of: [.images, .videos])) {
                    Image(systemName: "paperclip").font(.title3).frame(width: 44, height: 44)
                }
                .accessibilityLabel("Attach a photo or video")
                .accessibilityIdentifier("wonton-attach").disabled(importing || media != nil)
                if importing {
                    ProgressView("Preparing preview").frame(maxWidth: .infinity, minHeight: 44)
                } else {
                    TextField(media == nil ? "Message Wonton" : "Optional caption", text: $message, axis: .vertical)
                        .focused($composing).lineLimit(1...4)
                        .padding(.horizontal, 12).padding(.vertical, 10)
                        .background(Color.white.opacity(0.08), in: RoundedRectangle(cornerRadius: 18))
                        .accessibilityIdentifier("wonton-input")
                }
                Button { send() } label: {
                    Image(systemName: "arrow.up.circle.fill").font(.system(size: 34, weight: .semibold))
                        .frame(width: 44, height: 44).contentShape(Rectangle())
                }
                .accessibilityLabel("Send").accessibilityIdentifier("wonton-send")
                .disabled(importing || message.utf16.count > 240 ||
                          (media == nil && message.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty))
            }
            if message.utf16.count > 240 {
                Text("Use up to 240 characters.").font(.caption).foregroundStyle(.orange)
            } else if chat.pending == nil && media == nil && !importing {
                Button("Enter meal manually") {
                    composing = false
                    if store.send("chatManual") { refresh() }
                }.font(.caption.bold()).frame(minHeight: 30)
            }
        }.padding(.horizontal, 9).padding(.vertical, 6)
    }

    private func send() {
        if let item = media {
            if store.sendMedia(item.data, kind: item.kind, container: item.container, caption: message) {
                media = nil
                message = ""
                refresh()
            }
        } else if store.send("chat", ["text": message]) {
            message = ""
            refresh()
            if view?.pending != nil { composing = false }
        }
    }

    private func openChat() {
        guard store.state.role == "client" else { return }
        if store.send("chatOpen") { refresh() }
        openFailed = view == nil
    }

    private func refresh() {
        guard store.state.role == "client" else { return }
        view = store.food()
        openFailed = view == nil
    }
}

@MainActor
private struct MealProposalCard: View {
    let proposal: FoodChat.Proposal
    let links: [FoodChat.Message]
    let open: (FoodMedia) -> Void
    let action: (String, [String: Any]) -> Void
    @State private var name: String
    @State private var kcal: String
    @State private var protein: String

    init(proposal: FoodChat.Proposal, links: [FoodChat.Message], open: @escaping (FoodMedia) -> Void,
         action: @escaping (String, [String: Any]) -> Void) {
        self.proposal = proposal
        self.links = links
        self.open = open
        self.action = action
        _name = State(initialValue: proposal.name)
        _kcal = State(initialValue: proposal.kcal == 0 ? "" : String(Int(proposal.kcal)))
        _protein = State(initialValue: proposal.kcal == 0 ? "" : foodAmount(proposal.protein))
    }

    var body: some View {
        let goal = proposal.type == "target"
        let edit = proposal.editIndex != nil
        return Panel {
            HStack {
                Text(goal ? "Daily goal" : edit ? "Edit meal" : proposal.type == "manual" ? "Manual meal" : "Meal estimate")
                    .font(.headline)
                Spacer()
                Text("Unsaved").font(.caption.bold()).foregroundStyle(Color.lime)
            }
            if !goal {
                TextField("Meal name", text: $name, axis: .vertical)
                    .lineLimit(1...3).textFieldStyle(.roundedBorder)
            }
            HStack {
                valueField("kcal", $kcal, integer: true)
                valueField("Protein (g)", $protein, integer: false)
            }
            ForEach(links) { item in
                if let ref = item.attachment {
                    HStack {
                        Button { open(ref) } label: {
                            Label(ref.kind == "photo" ? "Linked photo" : "Linked video",
                                  systemImage: ref.kind == "photo" ? "photo" : "play.circle")
                        }.frame(minHeight: 44)
                        Spacer()
                        Button("Unlink") { action("chatUnlink", ["id":item.id]) }
                            .frame(minHeight: 44)
                            .accessibilityLabel("Unlink from meal, keep in chat")
                    }.font(.subheadline)
                }
            }
            HStack {
                Button("Discard") { action("chatDiscard", ["id": proposal.id]) }
                    .frame(minWidth: 72, minHeight: 44)
                Button(goal ? "Confirm goal" : edit ? "Confirm changes" : "Confirm meal") {
                    guard let energy = Int(kcal), let grams = Double(protein.replacingOccurrences(of: ",", with: ".")),
                          grams.isFinite else { return }
                    action("chatConfirm", ["id": proposal.id, "name": name, "kcal": energy, "protein": grams])
                }.buttonStyle(ActionButton()).disabled(!valid)
                    .accessibilityIdentifier("wonton-confirm")
            }
        }
    }

    private var valid: Bool {
        let goal = proposal.type == "target"
        guard let energy = Int(kcal), (1...12000).contains(energy),
              let grams = Double(protein.replacingOccurrences(of: ",", with: ".")), grams.isFinite,
              grams >= (goal ? 1 : 0), grams <= 700 else { return false }
        return goal || (!name.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty && name.utf16.count <= 240)
    }

    private func valueField(_ label: String, _ value: Binding<String>, integer: Bool) -> some View {
        VStack(alignment: .leading) {
            Text(label).font(.caption.bold()).foregroundStyle(.secondary)
            TextField(label, text: value).keyboardType(integer ? .numberPad : .decimalPad)
                .textFieldStyle(.roundedBorder)
        }
    }
}

// The canonical timestamps remain on the records. The selected day already
// supplies the date in the list. On details, show it again only if it changes.
private func logTime(_ iso: String, within meal: String? = nil) -> String {
    guard let instant = storedInstant(iso) else { return "—" }
    let time = SessionClock.clock.string(from: instant)
    if let meal, let anchor = storedInstant(meal),
       SessionClock.key.string(from: anchor) == SessionClock.key.string(from: instant) {
        return time
    }
    let date = DateFormatter()
    date.locale = Locale(identifier: "en_SG")
    date.timeZone = SessionClock.zone
    date.dateFormat = "d MMM yyyy"
    return date.string(from: instant) + " · " + time + " SGT"
}

private func nutritionLine(_ totals: Target) -> String {
    foodAmount(totals.kcal) + " kcal · " + foodAmount(totals.protein) + " g protein"
}

@MainActor
private struct MealHistory: View {
    @EnvironmentObject private var store: Store
    @Environment(\.dismiss) private var dismiss
    @Environment(\.dynamicTypeSize) private var textSize
    let today: String
    let canEdit: Bool
    let edit: (Int) -> Void
    @State private var week: FoodWeek?
    @State private var focus: String?
    @State private var breakdown = false

    var body: some View {
        NavigationStack {
            Group {
                if let week, let selected = week.days.first(where: { $0.day == (focus ?? week.today) }) {
                    List {
                        VStack(spacing: 6) {
                            monthHeader(selected)
                                .padding(.horizontal, 10)
                            HStack(spacing: 0) {
                                ForEach(week.days) { day in
                                    dateButton(day, selected: day.day == selected.day, current: day.day == week.today)
                                }
                            }
                        }
                        .padding(.vertical, 8)
                        .listRowInsets(EdgeInsets(top: 0, leading: 6, bottom: 0, trailing: 6))
                        weekSummary(week)
                        if breakdown {
                            weekRows(week)
                        } else {
                            dailyLog(selected, current: selected.day == week.today)
                        }
                    }.listStyle(.plain)
                } else {
                    Button("Retry loading history") { showToday() }
                }
            }
            .navigationTitle("Meal history")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .confirmationAction) {
                    Button("Done") { dismiss() }.accessibilityLabel("Back to chat")
                }
            }
        }
        .onAppear { if week == nil { showToday() } }
        // Retain the selected civil date while refreshing Today across midnight.
        .onChange(of: today) { _, _ in week = store.foodWeek(day: focus) }
        .tint(Color.lime)
    }

    private func select(_ day: FoodWeek.Day) {
        focus = day.day
        breakdown = false
    }

    private func showToday() {
        let fresh = store.foodWeek()
        week = fresh
        focus = fresh?.today
        breakdown = false
    }

    private func move(_ offset: Int) {
        guard let week, let focus,
              let index = week.days.firstIndex(where: { $0.day == focus }),
              let next = store.foodWeek(day: focus, offset: offset),
              next.days.indices.contains(index) else { return }
        self.week = next
        self.focus = next.days[index].day
    }

    private func monthHeader(_ day: FoodWeek.Day) -> some View {
        let label = Text(day.monthTitle).font(.title2.bold()).accessibilityAddTraits(.isHeader)
        let controls = HStack(spacing: 2) {
            Button { move(-1) } label: {
                Image(systemName: "chevron.left").frame(width: 44, height: 44)
            }.accessibilityLabel("Previous week").accessibilityIdentifier("food-previous-week")
            Button("Today") { showToday() }
                .font(.body.weight(.medium)).frame(minWidth: 48, minHeight: 44)
                .accessibilityLabel("Go to today").accessibilityIdentifier("food-today")
            Button { move(1) } label: {
                Image(systemName: "chevron.right").frame(width: 44, height: 44)
            }.accessibilityLabel("Next week").accessibilityIdentifier("food-next-week")
        }.buttonStyle(.borderless)
        return ViewThatFits(in: .horizontal) {
            HStack(spacing: 0) {
                label.fixedSize()
                Spacer(minLength: 4)
                controls.fixedSize()
            }
            VStack(alignment: .leading, spacing: 2) {
                label
                controls.frame(maxWidth: .infinity, alignment: .trailing)
            }
        }
    }

    private func dateButton(_ day: FoodWeek.Day, selected: Bool, current: Bool) -> some View {
        Button { select(day) } label: {
            VStack(spacing: 4) {
                Text(day.weekday).font(.caption.weight(.medium))
                    .foregroundStyle(current ? Color.lime : Color.secondary)
                Text(String(day.number)).font(.title3.weight(selected ? .bold : .medium))
                    .monospacedDigit()
                    .foregroundStyle(selected ? Color.ink : Color.primary)
                    .frame(width: 37, height: 37)
                    .background(selected ? Color.lime : Color.clear, in: Circle())
                    .overlay {
                        if current && !selected { Circle().stroke(Color.lime, lineWidth: 1.5) }
                    }
                Circle().fill(day.meals.isEmpty ? Color.clear : Color.lime)
                    .frame(width: 5, height: 5).accessibilityHidden(true)
            }
            .lineLimit(1).minimumScaleFactor(0.5)
            .frame(maxWidth: .infinity, minHeight: 72)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityLabel(day.spoken)
        .accessibilityAddTraits(selected ? .isSelected : [])
        .accessibilityIdentifier("food-day-" + day.day)
    }

    private func weekSummary(_ week: FoodWeek) -> some View {
        let title = Text(week.label).font(.subheadline.weight(.medium))
        let values = Text(nutritionLine(week.totals)).font(.subheadline).monospacedDigit()
        let spoken = [week.spoken, foodAmount(week.totals.kcal) + " calories",
                      foodAmount(week.totals.protein) + " grams of protein"].joined(separator: ", ")
        return Button { breakdown.toggle() } label: {
            HStack(spacing: 6) {
                ViewThatFits(in: .horizontal) {
                    HStack {
                        title.fixedSize()
                        Spacer(minLength: 8)
                        values.fixedSize()
                    }
                    VStack(alignment: .leading, spacing: 3) {
                        title
                        values
                    }
                        .frame(maxWidth: .infinity, alignment: .leading)
                }
                Image(systemName: breakdown ? "chevron.up" : "chevron.down")
                    .font(.caption.bold()).foregroundStyle(Color.lime)
            }
            .foregroundStyle(.secondary)
            .frame(minHeight: 44).contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityLabel(spoken)
        .accessibilityValue(breakdown ? "Expanded" : "Collapsed")
        .accessibilityHint(breakdown ? "Show selected day" : "Show daily totals")
        .accessibilityIdentifier("food-week-summary")
    }

    @ViewBuilder
    private func weekRows(_ week: FoodWeek) -> some View {
        if textSize < .xxLarge {
            HStack(spacing: 8) {
                Text("Day · SGT")
                Spacer(minLength: 0)
                Text("kcal").frame(width: 62, alignment: .trailing)
                Text("Protein").frame(width: 80, alignment: .trailing)
            }.font(.caption).foregroundStyle(.secondary).accessibilityHidden(true)
        }
        ForEach(week.days) { day in
            Button { select(day) } label: {
                let current = day.day == week.today
                let date = HStack(spacing: 6) {
                    Text(current ? "Today" : day.weekday)
                        .fontWeight(.semibold)
                        .foregroundStyle(current ? Color.lime : Color.primary)
                    Text(day.shortDate).foregroundStyle(.secondary)
                }
                Group {
                    if textSize >= .xxLarge {
                        VStack(alignment: .leading, spacing: 4) {
                            date
                            Text(nutritionLine(day.totals)).font(.subheadline)
                        }
                    } else {
                        HStack(spacing: 8) {
                            date
                            Spacer(minLength: 0)
                            Text(foodAmount(day.totals.kcal)).frame(width: 62, alignment: .trailing)
                            Text(foodAmount(day.totals.protein) + " g").frame(width: 80, alignment: .trailing)
                        }
                    }
                }
                .font(.subheadline).monospacedDigit()
                .frame(maxWidth: .infinity, minHeight: 44, alignment: .leading).contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .accessibilityLabel(day.spoken)
            .accessibilityIdentifier("food-row-" + day.day)
        }
    }

    @ViewBuilder
    private func dailyLog(_ day: FoodWeek.Day, current: Bool) -> some View {
        VStack(alignment: .leading, spacing: 4) {
            Text((current ? "Today" : day.weekday) + " · " + day.shortDate).font(.title3.bold())
            Text(nutritionLine(day.totals)).font(.subheadline).monospacedDigit().foregroundStyle(.secondary)
        }
        .padding(.vertical, 6)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(day.spoken)
        .accessibilityAddTraits(.isHeader)
        .accessibilityIdentifier("food-selected-day")
        if day.meals.isEmpty {
            Text("No meals logged").foregroundStyle(.secondary)
                .listRowSeparator(.hidden)
        }
        ForEach(day.meals) { meal in
            NavigationLink {
                MealRecord(meal: meal, canEdit: canEdit, edit: edit)
            } label: {
                HStack(alignment: .firstTextBaseline, spacing: 12) {
                    Text(logTime(meal.date, within: meal.date)).font(.subheadline)
                        .foregroundStyle(.secondary).monospacedDigit()
                        .accessibilityLabel(stamp(meal.date))
                    VStack(alignment: .leading, spacing: 5) {
                        Text(meal.name).font(.headline)
                        Text(foodAmount(meal.kcal) + " kcal · " + foodAmount(meal.protein) + " g protein")
                            .font(.subheadline).monospacedDigit().foregroundStyle(.secondary)
                    }
                }.frame(minHeight: 48).padding(.vertical, 4)
            }.accessibilityIdentifier("food-meal-" + String(meal.index))
        }
    }
}

@MainActor
private struct MealRecord: View {
    @EnvironmentObject private var store: Store
    let meal: FoodWeek.Entry
    let canEdit: Bool
    let edit: (Int) -> Void
    @State private var playing: FoodMedia?

    var body: some View {
        List {
            Section {
                VStack(alignment: .leading, spacing: 6) {
                    Text(meal.name).font(.title3.bold())
                    Text(foodAmount(meal.kcal) + " kcal · " + foodAmount(meal.protein) + " g protein")
                        .font(.headline).foregroundStyle(Color.lime).monospacedDigit()
                    Text(logTime(meal.date)).font(.caption).foregroundStyle(.secondary)
                        .accessibilityLabel(stamp(meal.date))
                }.padding(.vertical, 6)
                if canEdit {
                    Button("Edit in chat") { edit(meal.index) }
                        .frame(minHeight: 44).accessibilityIdentifier("food-edit")
                } else {
                    Text("Finish the draft in chat before editing.").font(.footnote).foregroundStyle(.secondary)
                }
            }
            if !meal.ingredients.isEmpty {
                Section("Reported portions") {
                    ForEach(meal.ingredients, id: \.self) { item in Text(item) }
                }
            }
            Section("References") {
                if meal.references.isEmpty {
                    Text("No references").foregroundStyle(.secondary)
                }
                ForEach(meal.references) { item in
                    reference(item)
                }
            }
            if !meal.corrections.isEmpty {
                Section("Previous values") {
                    ForEach(Array(meal.corrections.enumerated()), id: \.offset) { row in
                        VStack(alignment: .leading, spacing: 5) {
                            Text(row.element.name).font(.subheadline.bold())
                            Text(foodAmount(row.element.kcal) + " kcal · " + foodAmount(row.element.protein) + " g protein")
                                .font(.subheadline).monospacedDigit()
                            Text("Changed " + logTime(row.element.date, within: meal.date))
                                .font(.caption).foregroundStyle(.secondary)
                                .accessibilityLabel("Changed " + stamp(row.element.date))
                        }
                    }
                }
            }
        }
        .navigationTitle("Meal details").navigationBarTitleDisplayMode(.inline)
        .sheet(item: $playing) { ref in
            if let url = store.mediaURL(ref) {
                LocalMediaViewer(ref: ref, url: url)
            } else {
                Text("Attachment unavailable").presentationDetents([.medium])
            }
        }
    }

    private func reference(_ item: FoodChat.Message) -> some View {
        VStack(alignment: .leading, spacing: 5) {
            if let ref = item.attachment {
                if store.mediaURL(ref) != nil {
                    Button { playing = ref } label: {
                        Label(ref.kind == "photo" ? "View photo" : "Play video",
                              systemImage: ref.kind == "photo" ? "photo" : "play.circle")
                    }.frame(minHeight: 44)
                } else {
                    Label(ref.kind == "photo" ? "Photo unavailable" : "Video unavailable",
                          systemImage: "exclamationmark.circle").foregroundStyle(.secondary)
                }
                if item.text != (ref.kind == "photo" ? "Photo" : "Video") {
                    Text(verbatim: item.text).textSelection(.enabled)
                }
            } else {
                Text(verbatim: item.text).textSelection(.enabled)
            }
            Text(logTime(item.date, within: meal.date)).font(.caption).foregroundStyle(.secondary)
                .accessibilityLabel(stamp(item.date))
        }.padding(.vertical, 2)
    }
}

@MainActor
private struct LocalMediaViewer: View {
    let ref: FoodMedia
    let url: URL
    @Environment(\.dismiss) private var dismiss
    @State private var player: AVPlayer?

    var body: some View {
        NavigationStack {
            Group {
                if ref.kind == "video" {
                    VideoPlayer(player: player)
                        .onAppear { player = AVPlayer(url: url) }
                        .onDisappear { player?.pause(); player = nil }
                } else if let image = UIImage(contentsOfFile: url.path) {
                    Image(uiImage: image).resizable().scaledToFit()
                } else {
                    Text("Attachment unavailable")
                }
            }
            .toolbar { ToolbarItem(placement: .confirmationAction) { Button("Done") { dismiss() } } }
        }
    }
}
