import Foundation

struct SupportDraft: Identifiable {
    enum Kind { case feedback, help }
    let id = UUID()
    let kind: Kind
    let systemVersion: String
    var title: String { kind == .feedback ? "Send Feedback" : "Get Help" }
    var subject: String { kind == .feedback ? "SelfieMirror Feedback" : "SelfieMirror Support" }
    var details: String { "SelfieMirror \(AppConfig.version) (\(AppConfig.build))\niOS \(systemVersion)" }
    var body: String {
        kind == .feedback
            ? "Hi!\n\n"
            : "Hi!\n\nI need help with…\n\n\n\(details)"
    }
    var mailURL: URL? {
        var components = URLComponents()
        components.scheme = "mailto"
        components.path = AppConfig.supportEmail
        components.queryItems = [
            URLQueryItem(name: "subject", value: subject), URLQueryItem(name: "body", value: body),
        ]
        return components.url
    }
}
