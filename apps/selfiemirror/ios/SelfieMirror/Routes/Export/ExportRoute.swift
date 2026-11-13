import Photos
import SwiftUI

struct ExportRoute: View {
    let session: ProjectSession
    @Environment(\.dismiss) private var dismiss
    @Environment(\.openURL) private var openURL
    @State private var activeAction: ExportAction?
    @State private var contentHeight: CGFloat = 240
    @State private var message: String?
    @State private var needsPhotoPermission = false
    @State private var confirmation: SuccessToast.Message?
    @State private var shared: SharedVideo?
    @State private var exportTask: Task<Void, Never>?
    @State private var sharedURL: URL?
    @ScaledMetric(relativeTo: .body) private var actionIconWidth: CGFloat = 24
    private var running: Bool { activeAction != nil }

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 12) {
                    VStack(spacing: 0) {
                        exportButton(.video) { await save(frames: false) }
                        Divider().padding(.leading, 50)
                        exportButton(.share) { await shareVideo() }
                        Divider().padding(.leading, 50)
                        exportButton(.photos) { await save(frames: true) }
                    }
                    .background(
                        Color(uiColor: .secondarySystemGroupedBackground), in: RoundedRectangle(cornerRadius: 20)
                    )
                    .accessibilityIdentifier("export-actions")
                    Text(
                        "\(session.document.includedPhotos.count) \(session.document.includedPhotos.count == 1 ? "photo" : "photos") · \(String(format: "%g", session.document.duration)) s · No audio"
                    )
                    .font(.footnote).foregroundStyle(.secondary).padding(.horizontal, 16)
                    if let message {
                        Label {
                            Text(message)
                        } icon: {
                            Image(systemName: "exclamationmark.circle.fill").foregroundStyle(.orange)
                        }.font(.subheadline).padding(.horizontal, 16)
                            .accessibilityElement(children: .combine).accessibilityIdentifier("export-error")
                        if needsPhotoPermission {
                            Button("Open Settings") {
                                if let url = URL(string: UIApplication.openSettingsURLString) { openURL(url) }
                            }.padding(.horizontal, 16).frame(minHeight: 44)
                        }
                    }
                }
                .padding(20)
                .onGeometryChange(for: CGFloat.self) {
                    $0.size.height
                } action: { height in
                    contentHeight = height
                }
            }
            .scrollBounceBehavior(.basedOnSize)
            .background(Color(uiColor: .systemGroupedBackground))
            .navigationTitle("Share").navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .confirmationAction) { Button("Done") { dismiss() }.disabled(running) }
                if running { ToolbarItem(placement: .cancellationAction) { Button("Cancel") { exportTask?.cancel() } } }
            }
            .sheet(item: $shared, onDismiss: cleanSharedExport) { item in SystemShareSheet(url: item.url) }
        }.tint(.primary).interactiveDismissDisabled(running)
            .modifier(SuccessToast(message: $confirmation, identifier: "export-confirmation"))
            .presentationDetents([.height(contentHeight + 56), .large])
            .presentationDragIndicator(.visible)
            .onDisappear {
                exportTask?.cancel()
                if shared == nil { cleanSharedExport() }
            }
    }

    private func exportButton(_ kind: ExportAction, action: @escaping @MainActor () async -> Void) -> some View {
        Button {
            begin(kind, action)
        } label: {
            HStack(spacing: 12) {
                Group {
                    if activeAction == kind {
                        ProgressView()
                    } else {
                        Image(systemName: kind.icon)
                    }
                }.frame(width: actionIconWidth)
                VStack(alignment: .leading, spacing: 3) {
                    Text(activeAction == kind ? kind.progress : kind.rawValue)
                    if kind != .share {
                        Text("To Photos").font(.caption).foregroundStyle(.secondary)
                    }
                }
                Spacer(minLength: 0)
            }
            .padding(.horizontal, 16).padding(.vertical, 14).frame(minHeight: 50)
            .contentShape(Rectangle())
        }.buttonStyle(.plain).disabled(running)
            .accessibilityLabel(activeAction == kind ? kind.progress : kind.rawValue)
            .accessibilityHint(kind == .share ? "" : "Saves to Photos.")
    }

    private func begin(_ kind: ExportAction, _ action: @escaping @MainActor () async -> Void) {
        guard !running else { return }
        activeAction = kind
        message = nil
        needsPhotoPermission = false
        confirmation = nil
        exportTask = Task {
            await action()
            activeAction = nil
        }
    }

    private func shareVideo() async {
        do {
            let url = try await session.repository.movie(session.document)
            sharedURL = url
            try Task.checkCancellation()
            shared = SharedVideo(url: url)
        } catch is CancellationError {
            cleanSharedExport()
            message = nil
        } catch {
            message = AppErrorMessage.message(for: error, fallback: "Couldn’t prepare the video. Try again.")
        }
    }

    private func save(frames: Bool) async {
        do {
            let permission = await PHPhotoLibrary.requestAuthorization(for: .addOnly)
            guard permission == .authorized || permission == .limited else {
                needsPhotoPermission = true
                message = "Allow SelfieMirror to save to Photos in iPhone Settings, or choose Share Video."
                return
            }
            let urls =
                frames
                ? try await session.repository.frames(session.document)
                : [try await session.repository.movie(session.document)]
            defer { removeExports(urls) }
            try Task.checkCancellation()
            try await PhotoLibraryWriter.save(urls, frames: frames)
            confirmation = .init("Saved to Photos")
        } catch is CancellationError { message = nil } catch {
            message = AppErrorMessage.message(
                for: error,
                fallback: frames ? "Couldn’t save the photos. Try again." : "Couldn’t save the video. Try again.")
        }
    }

    private func cleanSharedExport() {
        if let sharedURL {
            removeExports([sharedURL])
            self.sharedURL = nil
        }
    }

    private func removeExports(_ urls: [URL]) {
        for folder in Set(urls.map { $0.deletingLastPathComponent() }) {
            try? FileManager.default.removeItem(at: folder)
        }
    }
}

private enum ExportAction: String {
    case video = "Save Video"
    case share = "Share Video…"
    case photos = "Save Aligned Photos"

    var icon: String {
        switch self {
        case .video: "square.and.arrow.down"
        case .share: "square.and.arrow.up"
        case .photos: "photo.stack"
        }
    }

    var progress: String {
        switch self {
        case .video: "Saving video…"
        case .share: "Preparing video…"
        case .photos: "Saving photos…"
        }
    }
}

private struct SharedVideo: Identifiable {
    let id = UUID()
    let url: URL
}
private struct SystemShareSheet: UIViewControllerRepresentable {
    let url: URL
    func makeUIViewController(context: Context) -> UIActivityViewController {
        UIActivityViewController(activityItems: [url], applicationActivities: nil)
    }
    func updateUIViewController(_ controller: UIActivityViewController, context: Context) {}
}
