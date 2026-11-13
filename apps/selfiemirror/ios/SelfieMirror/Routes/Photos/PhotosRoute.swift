import SwiftUI
import TipKit

struct PhotosRoute: View {
    let session: ProjectSession
    var onAdd: () -> Void
    var onEdit: (UUID) -> Void
    var onRemove: (UUID) -> Void
    @Environment(GuidancePreferences.self) private var guidance

    var body: some View {
        Group {
            if session.document.photos.isEmpty {
                ContentUnavailableView {
                    Label("No photos", systemImage: "photo.stack")
                } description: {
                    Text("Add mirror photos to this project.")
                } actions: {
                    Button("Add Photos", systemImage: "plus", action: onAdd).buttonStyle(.bordered)
                }
            } else {
                PhotoGallery(
                    photos: session.document.photos, repository: session.repository, onEdit: onEdit,
                    onMove: {
                        session.move($0, to: $1)
                        PhotoOrderTip(generation: guidance.generation).invalidate(reason: .actionPerformed)
                    },
                    onToggleInclusion: { id in
                        if let photo = session.document.photos.first(where: { $0.id == id }) {
                            session.setIncluded(id, !photo.included)
                        }
                    }, onRemove: onRemove
                )
                .safeAreaInset(edge: .top, spacing: 0) {
                    if session.document.photos.count > 1 {
                        TipView(PhotoOrderTip(generation: guidance.generation), arrowEdge: .bottom)
                            .id(guidance.generation).padding(.horizontal, 20).padding(.vertical, 8)
                            .dynamicTypeSize(...DynamicTypeSize.xxxLarge)
                            .accessibilityIdentifier("photo-order-tip")
                    }
                }
            }
        }
        .background(Color.editorBackground)
        .safeAreaInset(edge: .bottom, spacing: 0) {
            if !session.document.photos.isEmpty {
                Text("\(session.document.photos.count) of 30 photos")
                    .font(.footnote).foregroundStyle(.secondary)
                    .frame(maxWidth: .infinity).padding(12).background(Color.editorBackground)
                    .accessibilityElement(children: .combine).accessibilityIdentifier("photo-limit")
            }
        }
        .navigationTitle("Photos").navigationBarTitleDisplayMode(.inline)
        .toolbar {
            ToolbarItem(placement: .topBarTrailing) {
                Button("Add Photos", systemImage: "plus", action: onAdd).labelStyle(.iconOnly)
                    .disabled(session.document.photos.count >= 30)
            }
        }
    }
}
