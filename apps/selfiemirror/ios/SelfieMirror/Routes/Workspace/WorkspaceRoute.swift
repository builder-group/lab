import PhotosUI
import SwiftUI

struct WorkspaceRoute: View {
    let session: ProjectSession
    var initialImport = false
    @State private var showingPhotos = false
    @State private var choosePhotos = false
    @State private var chosen: [PhotosPickerItem] = []
    @State private var transferring = false
    @State private var initialImportPresented = false
    @State private var editor: PhotoDestination?
    @State private var sharing = false
    @State private var renaming = false
    @State private var title = ""
    @State private var removing: UUID?
    @State private var confirmation: SuccessToast.Message?
    @State private var setupConfirmation: SuccessToast.Message?
    @State private var removedInEditor = false
    @Environment(PhotoEditPreferences.self) private var photoEditPreferences
    @Environment(\.dismiss) private var dismiss
    @Environment(\.scenePhase) private var scenePhase

    var body: some View {
        photoPresentation(projectContent, active: !showingPhotos)
            .navigationTitle(session.document.title)
            .navigationBarTitleDisplayMode(.inline)
            .toolbar(.visible, for: .navigationBar)
            .toolbar { toolbar }
            .navigationDestination(isPresented: $showingPhotos) {
                photoPresentation(
                    PhotosRoute(session: session, onAdd: addPhotos, onEdit: openPhoto, onRemove: removePhoto),
                    active: showingPhotos
                )
                .onDisappear {
                    if editor == nil && !choosePhotos { session.cancelImport() }
                }
            }
            .sheet(isPresented: $sharing, onDismiss: finishPhotoInteraction) {
                ExportRoute(session: session)
            }
            .alert("Rename Project", isPresented: $renaming) {
                TextField("Project name", text: $title)
                Button("Save") { session.rename(title) }
                Button("Cancel", role: .cancel) {}
            }
            .onChange(of: showingPhotos) { _, showing in
                if showing { session.startInteraction() } else { finishPhotoInteraction() }
            }
            .onChange(of: photoEditPreferences.autoFitOnRelease) { _, _ in session.refreshPreloadingBudget() }
            .task {
                session.resumeWarmth()
                if let photo = session.pendingPhoto {
                    session.startInteraction()
                    editor = PhotoDestination(id: photo.id, setup: true)
                } else if initialImport && session.document.photos.isEmpty && !initialImportPresented {
                    initialImportPresented = true
                    choosePhotos = true
                }
            }
            .onDisappear {
                session.suspend()
                if !showingPhotos && editor == nil && !sharing && !choosePhotos {
                    session.cancelImport()
                    session.discardPending()
                }
                Task { await session.flush() }
            }
    }

    private var emptyProject: some View {
        ContentUnavailableView {
            Label("Add mirror photos", systemImage: "photo.on.rectangle")
        } description: {
            Text("Choose photos with a round handheld mirror.\nWe’ll help you line them up.")
        } actions: {
            Button("Choose Photos", systemImage: "plus", action: addPhotos)
                .buttonStyle(.borderedProminent).tint(.primary).foregroundStyle(Color.editorBackground)
        }
    }

    @ToolbarContentBuilder private var toolbar: some ToolbarContent {
        ToolbarItem(placement: .principal) {
            Button {
                title = session.document.title
                renaming = true
            } label: {
                Text(session.document.title).font(.headline).lineLimit(1)
            }.buttonStyle(.plain).accessibilityLabel("Rename \(session.document.title)")
        }
        ToolbarItem(placement: .topBarTrailing) {
            Menu {
                Section {
                    Button("Rename", systemImage: "pencil") {
                        title = session.document.title
                        renaming = true
                    }
                    Button("Add Photos…", systemImage: "plus", action: addPhotos)
                        .disabled(session.document.photos.count >= 30)
                }
                if let photo = session.selected {
                    Section("Current Photo") {
                        Button("Edit Photo", systemImage: "photo") { openPhoto(photo.id) }
                            .accessibilityIdentifier("edit-current-photo")
                        Button("Exclude from Video", systemImage: "eye.slash") { session.setIncluded(photo.id, false) }
                        Button("Remove Photo", systemImage: "trash", role: .destructive) { removing = photo.id }
                    }
                }
            } label: {
                Image(systemName: "ellipsis")
            }
            .accessibilityLabel("Project options")
            .confirmationDialog(
                "Remove “\(session.document.photos.first(where: { $0.id == removing })?.name ?? "Photo")” from this project?",
                isPresented: Binding(get: { removing != nil }, set: { if !$0 { removing = nil } }),
                titleVisibility: .visible
            ) {
                Button("Remove Photo", role: .destructive) {
                    if let id = removing { removePhoto(id) }
                    removing = nil
                }
            }
        }
        ToolbarItem(placement: .topBarTrailing) {
            Button("Share", systemImage: "square.and.arrow.up") {
                session.startInteraction()
                sharing = true
            }.labelStyle(.iconOnly).disabled(session.document.includedPhotos.isEmpty)
        }
    }

    private var projectContent: some View {
        Group {
            if session.document.photos.isEmpty {
                emptyProject
            } else {
                VideoRoute(session: session, onEdit: openPhoto, onPhotos: { showingPhotos = true })
            }
        }.background(Color.editorBackground)
    }

    // The same state is presented only from the currently visible navigation destination
    private func photoPresentation<Content: View>(_ content: Content, active: Bool) -> some View {
        content
            .modifier(
                SuccessToast(
                    message: Binding(
                        get: { active && editor == nil ? confirmation : nil },
                        set: { if active && editor == nil { confirmation = $0 } }),
                    identifier: "photo-removal-confirmation")
            )
            .overlay {
                if active, let progress = session.progress ?? (transferring ? "Adding photos…" : nil) {
                    ImportProgressView(progress: progress)
                }
            }
            .disabled(active && (session.importing || transferring))
            .onReceive(NotificationCenter.default.publisher(for: UIApplication.didReceiveMemoryWarningNotification)) {
                _ in
                if active { session.relieveMemory() }
            }
            .onReceive(NotificationCenter.default.publisher(for: ProcessInfo.thermalStateDidChangeNotification)) { _ in
                if active { session.refreshPreloadingBudget() }
            }
            .onReceive(NotificationCenter.default.publisher(for: .NSProcessInfoPowerStateDidChange)) { _ in
                if active { session.refreshPreloadingBudget() }
            }
            .onChange(of: scenePhase) { _, phase in
                guard active else { return }
                if phase == .active {
                    if showingPhotos { session.startInteraction() } else { session.resumeWarmth() }
                } else {
                    session.suspend()
                    if phase == .background { session.relieveMemory() }
                    Task { await session.flush() }
                }
            }
            .onChange(of: chosen) { _, items in
                if active { importPhotos(items) }
            }
            .onChange(of: choosePhotos) { _, presented in
                if active && !presented && initialImport && chosen.isEmpty && !transferring
                    && session.document.photos.isEmpty && session.pending.isEmpty
                {
                    dismiss()
                }
            }
            .onChange(of: session.pendingPhoto?.id) { _, id in
                guard active else { return }
                if let id {
                    session.startInteraction()
                    editor = PhotoDestination(id: id, setup: true)
                } else if editor?.setup == true {
                    editor = nil
                    finishPhotoInteraction()
                }
            }
            .photosPicker(
                isPresented: Binding(get: { active && choosePhotos }, set: { if active { choosePhotos = $0 } }),
                selection: $chosen, maxSelectionCount: max(1, 30 - session.document.photos.count),
                selectionBehavior: .ordered, matching: .images, preferredItemEncoding: .current
            )
            .fullScreenCover(
                item: Binding(get: { active ? editor : nil }, set: { if active { editor = $0 } }),
                onDismiss: {
                    setupConfirmation = nil
                    finishPhotoInteraction()
                    if initialImport && session.document.photos.isEmpty && session.pending.isEmpty {
                        removedInEditor = false
                        dismiss()
                        return
                    }
                    if removedInEditor {
                        removedInEditor = false
                        Task {
                            await confirmRemoval()
                        }
                    }
                }
            ) { destination in
                Group {
                    if let photo = destination.setup
                        ? session.pendingPhoto : session.document.photos.first(where: { $0.id == destination.photoID })
                    {
                        PhotoEditorRoute(
                            photo: photo, repository: session.repository, detector: session.detector,
                            directory: session.directory, nextPhoto: destination.setup ? session.pendingNext : nil,
                            title: destination.setup ? "Outline Mirror" : "Edit Photo",
                            counter: photoCounter(destination),
                            confirmation: destination.setup ? (session.pendingNext == nil ? "Finish" : "Next") : "Done",
                            setup: destination.setup,
                            newPhotoCount: session.pending.count,
                            removalConfirmation: $setupConfirmation,
                            onDone: { result in
                                if destination.setup {
                                    session.acceptPending(result)
                                } else {
                                    session.applyPhoto(result)
                                    editor = nil
                                }
                            },
                            onCancel: {
                                if destination.setup { session.discardPending() }
                                editor = nil
                            },
                            onRemove: {
                                confirmation = nil
                                setupConfirmation = nil
                                if destination.setup {
                                    session.removePending()
                                    if session.pending.isEmpty {
                                        removedInEditor = true
                                    } else {
                                        Task {
                                            await confirmRemoval(inSetup: true)
                                        }
                                    }
                                } else {
                                    session.removePhoto(destination.photoID)
                                    removedInEditor = true
                                    editor = nil
                                }
                            }
                        ).id(photo.id)
                    }
                }
            }
            .alert(
                session.errorTitle,
                isPresented: Binding(
                    get: { active && session.error != nil }, set: { if active && !$0 { session.error = nil } })
            ) {
                Button("OK") { session.error = nil }
            } message: {
                Text(session.error ?? "")
            }
    }

    private func finishPhotoInteraction() {
        if showingPhotos {
            session.startInteraction()
        } else {
            session.resumeWarmth()
            session.endInteraction()
        }
    }

    private func addPhotos() {
        session.playback.pause()
        choosePhotos = true
    }
    private func removePhoto(_ id: UUID) {
        guard session.document.photos.contains(where: { $0.id == id }) else { return }
        confirmation = nil
        setupConfirmation = nil
        session.removePhoto(id)
        Task {
            await confirmRemoval()
        }
    }

    private func confirmRemoval(inSetup: Bool = false) async {
        guard await session.flush() else { return }
        let message = SuccessToast.Message("Photo removed")
        if inSetup { setupConfirmation = message } else { confirmation = message }
    }

    private func openPhoto(_ id: UUID) {
        session.startInteraction()
        editor = PhotoDestination(id: id, setup: false)
    }
    private func photoCounter(_ destination: PhotoDestination) -> String {
        if destination.setup { return "\(session.pendingIndex + 1) of \(session.pending.count)" }
        let index = session.document.photos.firstIndex(where: { $0.id == destination.photoID }) ?? 0
        return "\(index + 1) of \(session.document.photos.count)"
    }
    private func importPhotos(_ items: [PhotosPickerItem]) {
        guard !items.isEmpty, !transferring else { return }
        transferring = true
        session.startInteraction()
        let existingCount = session.document.photos.count
        session.startImport(
            count: items.count,
            load: { index in
                try Task.checkCancellation()
                guard let bytes = try await items[index].loadTransferable(type: Data.self) else {
                    throw ProjectError.unreadablePhoto
                }
                try Task.checkCancellation()
                return (bytes, "Photo \(existingCount + index + 1)")
            },
            onFinish: {
                transferring = false
                chosen = []
                if session.pending.isEmpty { finishPhotoInteraction() }
            })
    }
}

private struct ImportProgressView: View {
    let progress: String
    @State private var showDownloadHint = false

    var body: some View {
        VStack(spacing: 12) {
            ProgressView(progress)
            if showDownloadHint {
                Text("Photos stored in iCloud may take a moment to download.")
                    .font(.footnote).foregroundStyle(.secondary).multilineTextAlignment(.center)
                    .accessibilityIdentifier("photo-import-download-hint")
            }
        }
        .padding(24).frame(maxWidth: 320)
        .background(.regularMaterial, in: RoundedRectangle(cornerRadius: 20))
        .padding(.horizontal, 20)
        .task {
            do { try await Task.sleep(for: .seconds(8)) } catch { return }
            showDownloadHint = true
        }
    }
}

struct PhotoDestination: Identifiable {
    let photoID: UUID
    let setup: Bool
    var id: String { setup ? "setup" : photoID.uuidString }
    init(id: UUID, setup: Bool) {
        photoID = id
        self.setup = setup
    }
}
