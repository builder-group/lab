import MessageUI
import SwiftUI

struct SettingsRoute: View {
    @Environment(GuidancePreferences.self) private var guidance
    @State private var confirmation: SuccessToast.Message?
    @State private var contact: SupportDraft?
    @State private var contactError: String?

    var body: some View {
        Form {
            Section {
                Button {
                    guidance.replay()
                    confirmation = .init("Tips will appear again")
                } label: {
                    Label("Show Tips Again", systemImage: "lightbulb")
                }.accessibilityIdentifier("replay-tips")
            } header: {
                Text("Tips")
            }
            Section {
                Button("Send Feedback", systemImage: "bubble.left") { openContact(.feedback) }
                Button("Get Help", systemImage: "envelope") { openContact(.help) }
            } header: {
                Text("Feedback & Support")
            }
            Section {
                Link(destination: AppConfig.privacyPolicyURL) {
                    Label("Privacy Policy", systemImage: "hand.raised")
                }.accessibilityIdentifier("privacy-policy")
            } header: {
                Text("Legal")
            } footer: {
                Text(AppConfig.versionLabel).frame(maxWidth: .infinity).padding(.top, 8)
            }
        }
        .modifier(SuccessToast(message: $confirmation, identifier: "tips-replay-confirmation"))
        .navigationTitle("Settings").navigationBarTitleDisplayMode(.inline)
        .toolbar(.visible, for: .navigationBar)
        .sheet(item: $contact) { draft in
            if MFMailComposeViewController.canSendMail() {
                MailComposer(draft: draft) { error in
                    contact = nil
                    contactError = error == nil ? nil : "Try again."
                }.ignoresSafeArea()
            } else {
                ContactRoute(draft: draft)
            }
        }
        .alert(
            "Couldn’t Send Email",
            isPresented: Binding(get: { contactError != nil }, set: { if !$0 { contactError = nil } })
        ) {
            Button("OK") { contactError = nil }
        } message: {
            Text(contactError ?? "")
        }
        .tint(.primary)
    }

    private func openContact(_ kind: SupportDraft.Kind) {
        contact = SupportDraft(kind: kind, systemVersion: UIDevice.current.systemVersion)
    }
}
