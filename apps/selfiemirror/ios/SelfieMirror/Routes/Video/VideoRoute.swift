import SwiftUI
import TipKit

struct VideoRoute: View {
    let session: ProjectSession
    var onEdit: (UUID) -> Void
    var onPhotos: () -> Void
    @Environment(GuidancePreferences.self) private var guidance
    @Environment(\.dynamicTypeSize) private var dynamicType

    var body: some View {
        VStack(spacing: 12) {
            if session.document.includedPhotos.isEmpty {
                ContentUnavailableView {
                    Label("No photos included", systemImage: "eye.slash")
                } description: {
                    Text("View your project photos, then touch and hold one and choose Include in Video.")
                } actions: {
                    Button("View Photos", systemImage: "photo.stack", action: onPhotos)
                        .buttonStyle(.bordered).buttonBorderShape(.capsule)
                        .accessibilityIdentifier("open-photos")
                }
            } else {
                preview.frame(maxWidth: .infinity, maxHeight: .infinity)
                SequenceControls(session: session, onPhotos: onPhotos).dynamicTypeSize(...DynamicTypeSize.xxxLarge)
            }
        }.padding(.top, 6).padding(.bottom, 4)
    }

    private var preview: some View {
        VideoPreviewLayout(output: session.document.format.size) {
            ZStack(alignment: .bottomTrailing) {
                PagedPhotos(
                    photos: session.document.includedPhotos, selectedID: session.selectedID,
                    target: session.document.target, format: session.document.format,
                    playing: session.playback.isPlaying, editable: !session.playback.isPlaying,
                    immediate: session.playback.isScrubbing, repository: session.repository,
                    navigationRevision: { session.interactionRevision },
                    onSelect: { session.selectFromSwipe($0, startedAt: $1) }, onInteract: session.playback.pause,
                    onBegin: session.startInteraction,
                    onCircle: {
                        session.setTarget($0)
                        VideoAlignmentTip(generation: guidance.generation).invalidate(reason: .actionPerformed)
                        session.endInteraction()
                    },
                    onPreview: session.previewTarget)
                if !session.playback.isPlaying, let photo = session.selected {
                    Button {
                        onEdit(photo.id)
                    } label: {
                        if dynamicType.isAccessibilitySize {
                            Image(systemName: "photo").font(.system(size: 20)).frame(width: 44, height: 44)
                        } else {
                            Label("Edit Photo", systemImage: "photo").font(.footnote.weight(.medium))
                                .padding(.horizontal, 12).frame(height: 36)
                        }
                    }.buttonStyle(.plain).background(.regularMaterial, in: Capsule()).padding(12)
                        .dynamicTypeSize(...DynamicTypeSize.xxxLarge).accessibilityIdentifier("edit-photo")
                        .accessibilityLabel("Edit Photo")
                }
            }
            VStack(spacing: 0) {
                TipView(VideoAlignmentTip(generation: guidance.generation), arrowEdge: .top)
                    .id(guidance.generation)
                    .dynamicTypeSize(...DynamicTypeSize.xxxLarge)
                    .accessibilityIdentifier("video-alignment-tip")
            }.padding(.horizontal, 20)
        }.accessibilityElement(children: .contain).accessibilityIdentifier("video-preview")
    }

}

// Measure help at a readable width before fitting the image
private struct VideoPreviewLayout: Layout {
    let output: CGSize

    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
        proposal.replacingUnspecifiedDimensions()
    }

    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
        guard subviews.count == 2 else { return }
        let tipHeight = subviews[1].sizeThatFits(ProposedViewSize(width: bounds.width, height: nil)).height
        let helpSpacing: CGFloat = tipHeight > 0 ? 8 : 0
        let imageSpace = CGSize(
            width: max(0, bounds.width - 24), height: max(0, bounds.height - tipHeight - helpSpacing))
        let image = Alignment.fittedRect(image: output, inside: imageSpace)
        let height = image.height + tipHeight + helpSpacing
        let top = bounds.midY - height / 2
        subviews[0].place(
            at: CGPoint(x: bounds.midX, y: top), anchor: .top,
            proposal: ProposedViewSize(width: image.width, height: image.height))
        let helpTop = top + image.height + helpSpacing
        subviews[1].place(
            at: CGPoint(x: bounds.midX, y: helpTop), anchor: .top,
            proposal: ProposedViewSize(width: bounds.width, height: tipHeight))

    }
}

private struct SequenceControls: View {
    let session: ProjectSession
    var onPhotos: () -> Void
    private let durations = [0.3, 0.5, 0.6, 1.0, 1.5, 2.0]

    var body: some View {
        VStack(spacing: 10) {
            HStack(spacing: 0) {
                Button(action: session.playback.playPause) {
                    Image(systemName: session.playback.isPlaying ? "pause.fill" : "play.fill")
                        .font(.system(size: 18)).frame(width: 44, height: 48)
                }.buttonStyle(.plain).accessibilityLabel(session.playback.isPlaying ? "Pause" : "Play")
                Rectangle().fill(.primary.opacity(0.12)).frame(width: 1, height: 48)
                VideoTimeline(
                    photos: session.document.includedPhotos, time: session.playback.time,
                    duration: session.document.duration, repository: session.repository,
                    target: session.document.target, format: session.document.format,
                    onScrub: session.playback.scrub, onEnd: session.playback.finishScrubbing
                ).frame(height: 48)
            }.background(.primary.opacity(0.12), in: RoundedRectangle(cornerRadius: 6))
            ViewThatFits(in: .horizontal) {
                HStack(spacing: 12) {
                    videoMenu.frame(minWidth: 0, maxWidth: .infinity, alignment: .leading)
                    timecode
                    photosButton.frame(minWidth: 0, maxWidth: .infinity, alignment: .trailing)
                }
                VStack(spacing: 2) {
                    HStack {
                        videoMenu
                        Spacer()
                        photosButton
                    }
                    timecode.frame(maxWidth: .infinity)
                }
            }
        }.padding(.horizontal, 20)
    }

    private var videoMenu: some View {
        Menu {
            Menu {
                ForEach(FrameFormat.allCases) { format in
                    Button {
                        session.setFormat(format)
                    } label: {
                        if session.document.format == format {
                            Label(format.label, systemImage: "checkmark")
                        } else {
                            Text(format.label)
                        }
                    }
                }
            } label: {
                Label("Aspect Ratio", systemImage: "aspectratio")
            }
            .accessibilityValue(session.document.format.label).accessibilityIdentifier("aspect-ratio-menu")
            Menu {
                ForEach(durations, id: \.self) { value in
                    Button {
                        session.setTiming(value)
                    } label: {
                        if abs(session.document.secondsPerPhoto - value) < 0.01 {
                            Label(durationLabel(value), systemImage: "checkmark")
                        } else {
                            Text(durationLabel(value))
                        }
                    }
                }
            } label: {
                Label("Time per Photo", systemImage: "timer")
            }
            .accessibilityValue(durationLabel(session.document.holdDuration))
            .accessibilityIdentifier("photo-timing-menu")
            Divider()
            Button("Center Mirrors", systemImage: "scope", action: session.center)
            Button("Fill Frame", systemImage: "arrow.up.left.and.arrow.down.right", action: session.fill)
        } label: {
            Label("Video", systemImage: "slider.horizontal.3")
        }.menuOrder(.fixed).font(.subheadline).buttonStyle(.bordered).buttonBorderShape(.capsule).controlSize(.small)
            .fixedSize()
            .frame(minHeight: 44).accessibilityLabel("Video options").accessibilityIdentifier("video-options")
    }

    private var timecode: some View {
        Text(timeLabel(session.playback.time) + " / " + timeLabel(session.document.duration))
            .font(.caption.monospacedDigit()).foregroundStyle(.secondary).lineLimit(1).fixedSize()
            .accessibilityLabel("Video time")
            .accessibilityValue(
                String(format: "%.1f of %.1f seconds", session.playback.time, session.document.duration)
            )
            .accessibilityIdentifier("video-time")
    }

    private var photosButton: some View {
        Button("Photos", systemImage: "photo.stack", action: onPhotos)
            .font(.subheadline).buttonStyle(.bordered).buttonBorderShape(.capsule).controlSize(.small)
            .fixedSize().frame(minHeight: 44).accessibilityIdentifier("open-photos")
    }

    private func durationLabel(_ seconds: Double) -> String { String(format: "%g s", seconds) }
    private func timeLabel(_ seconds: Double) -> String {
        String(format: "%02d:%04.1f", Int(seconds) / 60, seconds.truncatingRemainder(dividingBy: 60))
    }
}
