import SwiftUI
import TipKit

@main
struct SelfieMirrorApp: App {
    @State private var library: ProjectLibrary
    @State private var guidance: GuidancePreferences
    @State private var photoEditPreferences: PhotoEditPreferences
    private let detector = SAMDetector()
    @Environment(\.scenePhase) private var scenePhase
    private let unitTesting = NSClassFromString("XCTestCase") != nil

    init() {
        let arguments = ProcessInfo.processInfo.arguments
        let storage: ProjectStorage
        if arguments.contains("--uitesting") {
            let root = FileManager.default.temporaryDirectory.appendingPathComponent(
                "SelfieMirrorUITests", isDirectory: true)
            if arguments.contains("--reset-test-library") {
                try? FileManager.default.removeItem(at: root)
                try? Tips.resetDatastore()
            }
            storage = ProjectStorage(root: root)
        } else {
            storage = ProjectStorage()
        }
        let defaults: UserDefaults
        if arguments.contains("--uitesting"), let testDefaults = UserDefaults(suiteName: "SelfieMirrorUITests") {
            if arguments.contains("--reset-test-library") {
                testDefaults.removePersistentDomain(forName: "SelfieMirrorUITests")
            }
            defaults = testDefaults
        } else {
            defaults = .standard
        }
        _guidance = State(initialValue: GuidancePreferences(defaults: defaults))
        _photoEditPreferences = State(initialValue: PhotoEditPreferences(defaults: defaults))
        _library = State(initialValue: ProjectLibrary(storage: storage))
        try? Tips.configure([.displayFrequency(.immediate)])
    }

    var body: some Scene {
        WindowGroup {
            Group {
                if unitTesting { Color.clear } else { ProjectsRoute(library: library, detector: detector) }
            }
            .environment(guidance)
            .environment(photoEditPreferences)
            .onChange(of: scenePhase) { _, phase in
                guard !unitTesting, phase == .background else { return }
                Task { await detector.releaseResources() }
            }
            .onReceive(NotificationCenter.default.publisher(for: UIApplication.didReceiveMemoryWarningNotification)) {
                _ in
                guard !unitTesting else { return }
                Task { await detector.releaseResources() }
            }
        }
    }
}
