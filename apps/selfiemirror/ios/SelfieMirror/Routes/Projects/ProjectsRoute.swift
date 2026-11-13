import SwiftUI

struct ProjectsRoute: View {
    @Bindable var library: ProjectLibrary
    let detector: any MirrorDetecting
    @Environment(PhotoEditPreferences.self) private var photoEditPreferences
    @Environment(\.dynamicTypeSize) private var dynamicType
    @State private var settings = false
    @State private var opened: ProjectSession?
    @State private var creating = false
    @State private var opening = false
    @State private var deleting: ProjectSummary?
    @State private var renaming: ProjectSummary?
    @State private var title = ""
    @State private var confirmation: SuccessToast.Message?

    var body: some View {
        NavigationStack {
            Group {
                if library.loading && library.summaries.isEmpty {
                    ProgressView()
                } else if library.summaries.isEmpty {
                    welcome
                } else {
                    gallery
                }
            }
            .background(Color.editorBackground)
            .disabled(opening)
            .modifier(SuccessToast(message: $confirmation, identifier: "project-deletion-confirmation"))
            .navigationTitle(library.summaries.isEmpty ? "" : "Projects")
            .toolbar(library.summaries.isEmpty ? .hidden : .visible, for: .navigationBar)
            .toolbar {
                if !library.summaries.isEmpty {
                    ToolbarItem(placement: .topBarTrailing) { settingsButton }
                    ToolbarItem(placement: .topBarTrailing) {
                        Button("New Project", systemImage: "plus", action: newProject).labelStyle(.iconOnly)
                    }
                }
            }
            .navigationDestination(isPresented: $settings) { SettingsRoute() }
            .navigationDestination(isPresented: Binding(get: { opened != nil }, set: { if !$0 { closeProject() } })) {
                if let opened { WorkspaceRoute(session: opened, initialImport: creating) }
            }
            .alert("Rename Project", isPresented: Binding(get: { renaming != nil }, set: { if !$0 { renaming = nil } }))
            {
                TextField("Project name", text: $title)
                Button("Save") { renameProject() }
                Button("Cancel", role: .cancel) { renaming = nil }
            }
            .alert(
                library.errorTitle,
                isPresented: Binding(get: { library.error != nil }, set: { if !$0 { library.error = nil } })
            ) {
                Button("OK") { library.error = nil }
            } message: {
                Text(library.error ?? "")
            }
        }
        .tint(.primary)
        .task { await library.load() }
        .onChange(of: opened?.document.photos.isEmpty) { _, isEmpty in
            if isEmpty == false { creating = false }
        }
    }

    private var welcome: some View {
        GeometryReader { geometry in
            ScrollView {
                welcomeContent.frame(minHeight: geometry.size.height)
            }.scrollBounceBehavior(.basedOnSize)
        }
    }

    private var welcomeContent: some View {
        VStack(spacing: 20) {
            Spacer(minLength: 8)
            Image("Welcome")
                .resizable().scaledToFit().frame(maxHeight: dynamicType.isAccessibilitySize ? 140 : 280)
                .accessibilityHidden(true)
            VStack(spacing: 10) {
                Text("Mirror photos.\nOne video.").font(.largeTitle.bold()).multilineTextAlignment(.center)
                    .fixedSize(horizontal: false, vertical: true).accessibilityIdentifier("welcome-heading")
                Text("Choose photos with a round handheld mirror.\nWe’ll help you line them up.")
                    .font(.body).foregroundStyle(.secondary).multilineTextAlignment(.center)
                    .fixedSize(horizontal: false, vertical: true).accessibilityIdentifier("welcome-description")
            }
            Spacer(minLength: 12)
            VStack(spacing: 8) {
                Button(action: newProject) {
                    Label("Choose Photos", systemImage: "photo.on.rectangle")
                        .labelStyle(WelcomeButtonLabelStyle(showIcon: !dynamicType.isAccessibilitySize))
                        .font(.headline).multilineTextAlignment(.center).fixedSize(horizontal: false, vertical: true)
                        .frame(maxWidth: .infinity).padding(.vertical, 10)
                }.buttonStyle(.borderedProminent).tint(.primary).foregroundStyle(Color.editorBackground)
                    .controlSize(.large)
                Button(action: openSampleProject) {
                    Text("Try sample photos").font(.subheadline)
                        .multilineTextAlignment(.center).fixedSize(horizontal: false, vertical: true)
                        .frame(maxWidth: .infinity, minHeight: 44).contentShape(Rectangle())
                }.buttonStyle(.plain).foregroundStyle(.secondary)
                    .accessibilityHint("Practice outlining mirrors with four sample photos.")
                    .accessibilityIdentifier("try-sample-photos")
            }.padding(.horizontal, 28).padding(.bottom, 14)
        }.padding(.horizontal, 18)
    }

    private var settingsButton: some View {
        Button("Settings", systemImage: "gearshape") { settings = true }
            .labelStyle(.iconOnly).font(.system(size: 20)).frame(minWidth: 44, minHeight: 44)
            .accessibilityIdentifier("open-settings")
    }

    private var gallery: some View {
        ScrollView {
            LazyVGrid(columns: [GridItem(.flexible(), spacing: 16), GridItem(.flexible(), spacing: 16)], spacing: 24) {
                ForEach(library.summaries) { project in
                    Button {
                        openProject(project.id)
                    } label: {
                        ProjectCard(
                            project: project,
                            directory: library.storage.directory(for: project.id).appendingPathComponent("photos"))
                    }
                    .buttonStyle(.plain)
                    .accessibilityLabel(
                        "Open \(project.title), \(project.photoCount) \(project.photoCount == 1 ? "photo" : "photos")"
                    )
                    .contextMenu {
                        Button("Rename", systemImage: "pencil") {
                            title = project.title
                            renaming = project
                        }
                        Button("Delete Project", systemImage: "trash", role: .destructive) { deleting = project }
                    }
                    .confirmationDialog(
                        "Delete “\(project.title)”?",
                        isPresented: Binding(
                            get: { deleting?.id == project.id },
                            set: { if !$0 && deleting?.id == project.id { deleting = nil } }),
                        titleVisibility: .visible
                    ) {
                        Button("Delete Project", role: .destructive) {
                            deleting = nil
                            Task {
                                if await library.delete(project.id) { confirmation = .init("Project deleted") }
                            }
                        }
                    }
                }
            }.padding(20)
        }.accessibilityIdentifier("projects-gallery")
    }

    private func newProject() {
        guard opened == nil, !opening else { return }
        opening = true
        Task {
            defer { opening = false }
            if let document = await library.create() {
                creating = true
                opened = ProjectSession(
                    document: document, storage: library.storage, detector: detector,
                    preferences: photoEditPreferences)
            }
        }
    }

    private func openSampleProject() {
        guard opened == nil, !opening else { return }
        opening = true
        Task {
            defer { opening = false }
            if let document = await library.createSample() {
                creating = true
                opened = ProjectSession(
                    document: document, storage: library.storage, detector: detector,
                    preferences: photoEditPreferences)
            }
        }
    }

    private func openProject(_ id: UUID) {
        guard opened == nil, !opening else { return }
        opening = true
        Task {
            defer { opening = false }
            if let document = await library.open(id) {
                creating = false
                opened = ProjectSession(
                    document: document, storage: library.storage, detector: detector,
                    preferences: photoEditPreferences)
            }
        }
    }

    private func closeProject() {
        guard let session = opened else { return }
        let discardCreation = creating && session.document.photos.isEmpty && session.pending.isEmpty
        session.suspend()
        session.cancelImport()
        opened = nil
        opening = true
        Task {
            await session.cancelImportAndWait()
            session.suspend()
            if discardCreation {
                let deleted = await library.delete(session.document.id)
                opening = false
                if !deleted {
                    creating = false
                    opened = session
                }
                return
            }
            let saved = await session.flush()
            await library.refresh()
            opening = false
            if !saved {
                creating = false
                opened = session
            }
        }
    }

    private func renameProject() {
        guard let id = renaming?.id else { return }
        renaming = nil
        let name = title
        Task { await library.rename(id, to: name) }
    }
}

private struct WelcomeButtonLabelStyle: LabelStyle {
    let showIcon: Bool

    func makeBody(configuration: Configuration) -> some View {
        HStack {
            if showIcon { configuration.icon }
            configuration.title
        }
    }
}

private struct ProjectCard: View {
    let project: ProjectSummary
    let directory: URL
    @State private var image: UIImage?

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            Color.secondary.opacity(0.08).aspectRatio(0.8, contentMode: .fit)
                .overlay {
                    if let image {
                        Image(uiImage: image).resizable().scaledToFill()
                    } else {
                        Image(systemName: "video").font(.largeTitle).foregroundStyle(.tertiary)
                    }
                }
                .clipShape(RoundedRectangle(cornerRadius: 12))
            Text(project.title).font(.headline).lineLimit(1)
            Text(
                project.needsSetup
                    ? "Finish setup · \(project.photoCount) \(project.photoCount == 1 ? "photo" : "photos")"
                    : "\(project.photoCount) \(project.photoCount == 1 ? "photo" : "photos")"
            )
            .font(.subheadline).foregroundStyle(.secondary)
        }
        .task(id: project) {
            guard let photo = project.cover else {
                image = nil
                return
            }
            image = try? await PhotoRepository(directory: directory).thumbnail(for: photo)
        }
    }
}
