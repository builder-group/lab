import SwiftUI

struct ContactRoute: View {
    let draft: SupportDraft
    @Environment(\.dismiss) private var dismiss
    @Environment(\.openURL) private var openURL
    @State private var copied = false
    @State private var unavailable = false

    var body: some View {
        NavigationStack {
            Form {
                Section {
                    Text(AppConfig.supportEmail).textSelection(.enabled)
                    Button("Open Email App", systemImage: "envelope") {
                        guard let url = draft.mailURL else {
                            unavailable = true
                            return
                        }
                        openURL(url) { accepted in if !accepted { unavailable = true } }
                    }
                    Button(
                        copied ? "Email Address Copied" : "Copy Email Address",
                        systemImage: copied ? "checkmark" : "document.on.document"
                    ) {
                        UIPasteboard.general.string = AppConfig.supportEmail
                        copied = true
                    }
                } footer: {
                    if unavailable {
                        Text("Couldn’t open an email app. Copy the address to email us.")
                    }
                }
                if draft.kind == .help {
                    Section("App details") {
                        Text(draft.details).font(.subheadline).textSelection(.enabled)
                    }
                }
            }
            .navigationTitle(draft.title).navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .confirmationAction) {
                    Button("Done") { dismiss() }.accessibilityIdentifier("close-contact")
                }
            }
        }
    }
}
