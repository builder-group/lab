import Foundation

enum AppConfig {
    static let supportEmail = "support@builder.group"
    static let privacyPolicyURL = URL(string: "https://builder.group/apps/selfiemirror/legal/privacy")!
    static var version: String {
        Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? "1.0"
    }
    static var build: String { Bundle.main.object(forInfoDictionaryKey: "CFBundleVersion") as? String ?? "1" }
    static var versionLabel: String { "Version \(version) (\(build))" }
}
