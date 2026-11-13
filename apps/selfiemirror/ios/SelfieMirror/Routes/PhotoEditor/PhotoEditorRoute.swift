import SwiftUI
import TipKit

struct PhotoEditorRoute: View {
    let repository: PhotoRepository
    let title: String
    let counter: String
    let confirmation: String
    let setup: Bool
    let newPhotoCount: Int
    @Binding var removalConfirmation: SuccessToast.Message?
    let onDone: (MirrorPhoto) -> Void
    let onCancel: () -> Void
    let onRemove: () -> Void
    @State private var session: PhotoEditSession
    @State private var tool: PhotoTool = .mirror
    @State private var removing = false
    @State private var discard = false
    @State private var adjusting = false
    @State private var rotationBase: Double = 0
    @State private var cropBase = PhotoCrop.full
    @State private var showRefinementSuccess = false
    @Environment(PhotoEditPreferences.self) private var preferences
    @Environment(GuidancePreferences.self) private var guidance
    @Environment(\.scenePhase) private var scenePhase

    init(
        photo: MirrorPhoto, repository: PhotoRepository, detector: any MirrorDetecting, directory: URL,
        nextPhoto: MirrorPhoto? = nil,
        title: String, counter: String, confirmation: String, setup: Bool, newPhotoCount: Int,
        removalConfirmation: Binding<SuccessToast.Message?>,
        onDone: @escaping (MirrorPhoto) -> Void, onCancel: @escaping () -> Void, onRemove: @escaping () -> Void
    ) {
        self.repository = repository
        self.title = title
        self.counter = counter
        self.confirmation = confirmation
        self.setup = setup
        self.newPhotoCount = newPhotoCount
        _removalConfirmation = removalConfirmation
        self.onDone = onDone
        self.onCancel = onCancel
        self.onRemove = onRemove
        _session = State(
            initialValue: PhotoEditSession(
                photo: photo, detector: detector, directory: directory, nextPhoto: nextPhoto))
    }

    var body: some View {
        NavigationStack {
            VStack(spacing: 0) {
                VStack(spacing: 0) {
                    preview.padding(.top, 6)
                    controls.frame(height: tool == .mirror ? 42 : 104).dynamicTypeSize(...DynamicTypeSize.xxxLarge)
                }
                .modifier(
                    SuccessToast(
                        message: $removalConfirmation, identifier: "setup-removal-confirmation",
                        clearOnDisappear: false)
                )
                PhotoToolPicker(selection: $tool).padding(.vertical, 12)
            }
            .background(Color.editorBackground)
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Cancel") {
                        if setup {
                            discard = true
                        } else {
                            session.stop()
                            onCancel()
                        }
                    }
                    .accessibilityIdentifier("cancel-photo-edit")
                    .confirmationDialog(
                        "Discard \(newPhotoCount) new \(newPhotoCount == 1 ? "photo" : "photos")?",
                        isPresented: $discard, titleVisibility: .visible
                    ) {
                        Button(newPhotoCount == 1 ? "Discard Photo" : "Discard Photos", role: .destructive) {
                            session.stop()
                            onCancel()
                        }
                        Button("Keep Editing", role: .cancel) {}
                    }
                }
                ToolbarItem(placement: .principal) {
                    VStack(spacing: 2) {
                        Text(title).font(.subheadline.weight(.semibold))
                        Text(counter).font(.caption).foregroundStyle(.secondary)
                    }
                }
                ToolbarItem(placement: .topBarTrailing) {
                    Menu {
                        Button("Undo", systemImage: "arrow.uturn.backward", action: session.undo).disabled(
                            !session.history.canUndo)
                        Button("Redo", systemImage: "arrow.uturn.forward", action: session.redo).disabled(
                            !session.history.canRedo)
                        Divider()
                        Button(
                            session.photo.included ? "Exclude from Video" : "Include in Video",
                            systemImage: session.photo.included ? "eye.slash" : "eye"
                        ) {
                            session.setIncluded(!session.photo.included)
                        }
                        Button("Remove Photo", systemImage: "trash", role: .destructive) { removing = true }
                    } label: {
                        Image(systemName: "ellipsis")
                    }.accessibilityLabel("Photo options")
                        .confirmationDialog(
                            "Remove “\(session.photo.name)” from this project?", isPresented: $removing,
                            titleVisibility: .visible
                        ) {
                            Button("Remove Photo", role: .destructive) {
                                session.stop()
                                onRemove()
                            }
                        }
                }
                ToolbarItem(placement: .confirmationAction) {
                    Button(confirmation) {
                        MirrorOutlineTip(generation: guidance.generation).invalidate(reason: .actionPerformed)
                        onDone(session.accepted())
                    }.fontWeight(.semibold)
                        .accessibilityIdentifier("accept-photo-edit")
                }
            }
        }
        .tint(.primary)
        .interactiveDismissDisabled()
        .task {
            session.setAutoFitOnRelease(preferences.autoFitOnRelease)
            session.start()
        }
        .onChange(of: preferences.autoFitOnRelease) { _, enabled in
            showRefinementSuccess = false
            session.setAutoFitOnRelease(enabled)
        }
        .task(id: session.refinementCount) {
            guard session.refinementCount > 0 else { return }
            showRefinementSuccess = true
            do { try await Task.sleep(for: .seconds(1.5)) } catch { return }
            showRefinementSuccess = false
        }
        .onChange(of: session.refining) { _, refining in if refining { showRefinementSuccess = false } }
        .onChange(of: session.message) { _, message in
            if tool == .mirror, let message {
                UIAccessibility.post(notification: .announcement, argument: message)
            }
        }
        .onReceive(NotificationCenter.default.publisher(for: UIApplication.didReceiveMemoryWarningNotification)) { _ in
            session.relieveMemory()
        }
        .onReceive(NotificationCenter.default.publisher(for: ProcessInfo.thermalStateDidChangeNotification)) { _ in
            session.cancelPreloadingIfNeeded()
        }
        .onReceive(NotificationCenter.default.publisher(for: .NSProcessInfoPowerStateDidChange)) { _ in
            session.cancelPreloadingIfNeeded()
        }
        .onDisappear { session.suspend() }
        .onChange(of: scenePhase) { _, phase in
            if phase == .active { session.start() } else { session.suspend() }
        }
    }

    private var preview: some View {
        Group {
            if tool == .mirror {
                VStack(spacing: 8) {
                    canvas
                    TipView(
                        MirrorOutlineTip(
                            generation: guidance.generation, autoFitOnRelease: session.autoFitOnRelease),
                        arrowEdge: .top
                    ).id(guidance.generation)
                        .dynamicTypeSize(...DynamicTypeSize.xxxLarge).padding(.horizontal, 20)
                    HStack {
                        automaticFittingToggle
                        Spacer()
                        if adjusting {
                            Text("\(Int((session.photo.circle.radius * 200).rounded()))%")
                                .font(.caption.monospacedDigit()).foregroundStyle(.secondary)
                        }
                    }.frame(height: 44).padding(.horizontal, 16).dynamicTypeSize(...DynamicTypeSize.xxxLarge)
                }
            } else {
                canvas
            }
        }.frame(maxWidth: .infinity, maxHeight: .infinity)
    }

    private var canvas: some View {
        Group {
            if tool == .mirror {
                PhotoCanvas(
                    photo: session.photo, target: .initialTarget, format: .story, source: true, editable: true,
                    repository: repository,
                    onBegin: {
                        showRefinementSuccess = false
                        session.beginInteraction()
                    }, onChange: session.finishCircle)
            } else {
                CropCanvas(
                    photo: session.photo, repository: repository, onBegin: session.beginInteraction,
                    onChange: {
                        session.previewCrop($0)
                        session.finishAdjustment()
                    })
            }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .overlay(alignment: .bottom) {
            if tool == .mirror && (session.refining || session.preparing) {
                HStack(spacing: 8) {
                    ProgressView().controlSize(.small)
                    Text(session.refining ? "Fitting outline…" : "Preparing photo…").font(.caption)
                }.padding(.horizontal, 12).padding(.vertical, 8).background(.regularMaterial, in: Capsule()).padding(
                    .bottom, 10
                )
                .allowsHitTesting(false)
                .accessibilityIdentifier("refinement-progress")
            } else if tool == .mirror && showRefinementSuccess {
                Label {
                    Text("Outline fitted")
                } icon: {
                    Image(systemName: "checkmark.circle.fill").foregroundStyle(.green)
                }.font(.caption)
                    .padding(.horizontal, 12).padding(.vertical, 8).background(.regularMaterial, in: Capsule())
                    .padding(.bottom, 10).allowsHitTesting(false).accessibilityIdentifier("refinement-success")
            } else if tool == .mirror, let message = session.message {
                Label {
                    Text(message)
                } icon: {
                    Image(systemName: "exclamationmark.circle.fill").foregroundStyle(.orange)
                }.font(.caption).padding(.horizontal, 12).padding(.vertical, 10)
                    .background(.regularMaterial, in: RoundedRectangle(cornerRadius: 16))
                    .padding(.horizontal, 20).padding(.bottom, 10).allowsHitTesting(false)
                    .accessibilityElement(children: .combine).accessibilityIdentifier("refinement-warning")
            }
        }
        .dynamicTypeSize(...DynamicTypeSize.xxxLarge)
        .accessibilityElement(children: .contain).accessibilityIdentifier("photo-editor-canvas")
    }

    private var controls: some View {
        VStack(spacing: 6) {
            if tool == .crop {
                HStack {
                    Button {
                        session.toggleFlip()
                    } label: {
                        Image(systemName: "arrow.left.and.right.righttriangle.left.righttriangle.right")
                    }
                    .accessibilityLabel("Flip photo")
                    Button {
                        session.rotateLeft()
                    } label: {
                        Image(systemName: "rotate.left")
                    }
                    .accessibilityLabel("Rotate photo left")
                    Spacer()
                    Button("Reset", action: session.resetCrop).font(.subheadline)
                        .disabled(session.photo.rotation == 0 && !session.photo.flipped && session.photo.crop == .full)
                }.font(.system(size: 20)).buttonStyle(.plain).frame(height: 44).padding(.horizontal, 20)
                    .overlay {
                        Text("Straighten · " + String(format: "%g°", straightenAngle))
                            .accessibilityIdentifier("straighten-value")
                            .font(.caption.monospacedDigit()).foregroundStyle(.secondary).allowsHitTesting(false)
                    }
            }
            AdjustmentRuler(
                value: tool == .crop ? straightenAngle : session.photo.circle.radius * 200,
                minimum: tool == .crop ? -45 : 5, maximum: tool == .crop ? 45 : 150,
                step: tool == .crop ? 0.5 : 1, label: tool == .crop ? "Straighten photo" : "Mirror size",
                onChange: { value in
                    if tool == .crop {
                        previewStraighten(value)
                    } else {
                        var circle = session.photo.circle
                        circle.radius = value / 200
                        session.previewCircle(circle)
                    }
                },
                onBegin: {
                    rotationBase = quarterTurn
                    cropBase = session.photo.crop
                    adjusting = true
                    session.beginInteraction()
                },
                onEnd: { value in
                    if tool == .crop {
                        previewStraighten(value)
                        session.finishAdjustment()
                    } else {
                        var circle = session.photo.circle
                        circle.radius = value / 200
                        session.finishCircle(circle)
                    }
                    adjusting = false
                }
            ).frame(height: 42).padding(.horizontal, 16)
        }
    }

    private var automaticFittingToggle: some View {
        @Bindable var preferences = preferences
        return Toggle(isOn: $preferences.autoFitOnRelease) {
            Label {
                Text(preferences.autoFitOnRelease ? "Auto-fit (On)" : "Auto-fit (Off)")
                    .foregroundStyle(preferences.autoFitOnRelease ? Color.primary : Color.secondary)
            } icon: {
                Image(systemName: "wand.and.stars")
                    .foregroundStyle(preferences.autoFitOnRelease ? Color.yellow : Color.secondary)
            }
        }
        .toggleStyle(.button).buttonStyle(.bordered).buttonBorderShape(.capsule).controlSize(.small)
        .font(.subheadline).tint(.gray).frame(minHeight: 44)
        .accessibilityLabel("Automatic mirror fitting")
        .accessibilityValue(preferences.autoFitOnRelease ? "On" : "Off")
        .accessibilityHint("Fits the current outline when turned on, then after adjustments.")
        .accessibilityIdentifier("auto-fit-on-release")
    }

    private var quarterTurn: Double { (session.photo.rotation / 90).rounded(.toNearestOrEven) * 90 }
    private var straightenAngle: Double { session.photo.rotation - (adjusting ? rotationBase : quarterTurn) }

    private func previewStraighten(_ value: Double) {
        session.previewRotation(rotationBase + value)
        session.previewCrop(PhotoGeometry(photo: session.photo).coveredCrop(cropBase))
    }

}

private enum PhotoTool: String, CaseIterable {
    case mirror, crop
    var title: String { rawValue.capitalized }
    var symbol: String { self == .mirror ? "circle.dashed" : "crop.rotate" }
}

private struct PhotoToolPicker: View {
    @Binding var selection: PhotoTool
    var body: some View {
        GlassDock {
            ForEach(PhotoTool.allCases, id: \.self) { tool in
                Button {
                    selection = tool
                } label: {
                    VStack(spacing: 4) {
                        Image(systemName: "arrowtriangle.down.fill").font(.system(size: 6)).foregroundStyle(
                            selection == tool ? .yellow : .clear
                        ).frame(height: 6)
                        Image(systemName: tool.symbol).font(.system(size: 23)).frame(height: 25)
                        Text(tool.title).font(.caption2).dynamicTypeSize(...DynamicTypeSize.xxxLarge)
                    }.foregroundStyle(selection == tool ? Color.primary : .secondary).frame(width: 100, height: 54)
                        .contentShape(Rectangle())
                }.buttonStyle(.plain).accessibilityLabel(tool.title).accessibilityIdentifier("tool-\(tool.rawValue)")
                    .accessibilityAddTraits(selection == tool ? [.isSelected] : [])
            }
        }
    }
}
