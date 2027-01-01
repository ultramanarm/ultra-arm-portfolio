import SwiftUI

@main
@MainActor
struct UltraArmApp: App {
    var body: some Scene {
        WindowGroup {
            RootView()
                .preferredColorScheme(.dark)
        }
    }
}
