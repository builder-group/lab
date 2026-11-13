import SwiftUI
import UIKit

@MainActor
struct PhotoGallery: UIViewControllerRepresentable {
    var photos: [MirrorPhoto]
    var repository: PhotoRepository
    var onEdit: (UUID) -> Void
    var onMove: (UUID, UUID) -> Void
    var onToggleInclusion: (UUID) -> Void
    var onRemove: (UUID) -> Void

    func makeUIViewController(context: Context) -> PhotoGalleryController { PhotoGalleryController() }

    func updateUIViewController(_ controller: PhotoGalleryController, context: Context) {
        controller.configure(self)
    }
}

@MainActor
final class PhotoGalleryController: UICollectionViewController, UICollectionViewDelegateFlowLayout,
    UICollectionViewDragDelegate, UICollectionViewDropDelegate
{
    private var configuration: PhotoGallery?
    private var orderedIDs: [UUID] = []
    private var photosByID: [UUID: MirrorPhoto] = [:]
    private var dataSource: UICollectionViewDiffableDataSource<Int, UUID>!

    init() {
        let layout = UICollectionViewFlowLayout()
        layout.minimumInteritemSpacing = 2
        layout.minimumLineSpacing = 2
        layout.sectionInset = .zero
        super.init(collectionViewLayout: layout)
    }
    required init?(coder: NSCoder) { nil }

    override func viewDidLoad() {
        super.viewDidLoad()
        collectionView.backgroundColor = .clear
        collectionView.alwaysBounceVertical = true
        collectionView.showsVerticalScrollIndicator = true
        collectionView.dragInteractionEnabled = true
        collectionView.dragDelegate = self
        collectionView.dropDelegate = self
        collectionView.accessibilityIdentifier = "photo-gallery"
        collectionView.register(GalleryPhotoCell.self, forCellWithReuseIdentifier: GalleryPhotoCell.reuseIdentifier)
        dataSource = UICollectionViewDiffableDataSource<Int, UUID>(collectionView: collectionView) {
            [weak self] collection, indexPath, id in
            guard let self, let photo = self.photosByID[id], let configuration = self.configuration,
                let cell = collection.dequeueReusableCell(
                    withReuseIdentifier: GalleryPhotoCell.reuseIdentifier, for: indexPath) as? GalleryPhotoCell
            else { return nil }
            cell.configure(photo: photo, repository: configuration.repository)
            self.configureAccessibility(cell, photo: photo)
            return cell
        }
    }

    func configure(_ configuration: PhotoGallery) {
        loadViewIfNeeded()
        self.configuration = configuration
        photosByID = Dictionary(uniqueKeysWithValues: configuration.photos.map { ($0.id, $0) })
        let ids = configuration.photos.map(\.id)
        if ids != orderedIDs {
            orderedIDs = ids
            applyOrder(animated: !dataSource.snapshot().itemIdentifiers.isEmpty)
        }
        for case let cell as GalleryPhotoCell in collectionView.visibleCells {
            guard let id = cell.photoID, let photo = photosByID[id] else { continue }
            cell.configure(photo: photo, repository: configuration.repository)
            configureAccessibility(cell, photo: photo)
        }
    }

    override func viewDidLayoutSubviews() {
        super.viewDidLayoutSubviews()
        let width =
            collectionView.bounds.width - collectionView.adjustedContentInset.left
            - collectionView.adjustedContentInset.right
        let side = max(1, (width - 4) / 3)
        if let layout = collectionViewLayout as? UICollectionViewFlowLayout, layout.itemSize.width != side {
            layout.itemSize = CGSize(width: side, height: side)
            layout.invalidateLayout()
        }
    }

    override func collectionView(_ collectionView: UICollectionView, didSelectItemAt indexPath: IndexPath) {
        guard let id = dataSource.itemIdentifier(for: indexPath) else { return }
        configuration?.onEdit(id)
    }

    override func collectionView(
        _ collectionView: UICollectionView, contextMenuConfigurationForItemAt indexPath: IndexPath, point: CGPoint
    ) -> UIContextMenuConfiguration? {
        guard let id = dataSource.itemIdentifier(for: indexPath) else { return nil }
        return UIContextMenuConfiguration(identifier: id.uuidString as NSString, previewProvider: nil) {
            [weak self] _ in
            self?.menu(for: id)
        }
    }

    override func collectionView(
        _ collectionView: UICollectionView,
        previewForHighlightingContextMenuWithConfiguration configuration: UIContextMenuConfiguration
    ) -> UITargetedPreview? {
        preview(for: configuration)
    }

    override func collectionView(
        _ collectionView: UICollectionView,
        previewForDismissingContextMenuWithConfiguration configuration: UIContextMenuConfiguration
    ) -> UITargetedPreview? {
        preview(for: configuration)
    }

    private func preview(for configuration: UIContextMenuConfiguration) -> UITargetedPreview? {
        guard let string = configuration.identifier as? String, let id = UUID(uuidString: string),
            let indexPath = dataSource.indexPath(for: id), let cell = collectionView.cellForItem(at: indexPath)
        else { return nil }
        let parameters = UIDragPreviewParameters()
        parameters.backgroundColor = .clear
        parameters.visiblePath = UIBezierPath(rect: cell.contentView.bounds)
        return UITargetedPreview(view: cell.contentView, parameters: parameters)
    }

    private func menu(for id: UUID) -> UIMenu? {
        guard let photo = photosByID[id], let index = orderedIDs.firstIndex(of: id) else { return nil }
        let edit = UIAction(title: "Edit Photo", image: UIImage(systemName: "slider.horizontal.3")) { [weak self] _ in
            self?.configuration?.onEdit(id)
        }
        let inclusion = UIAction(
            title: photo.included ? "Exclude from Video" : "Include in Video",
            image: UIImage(systemName: photo.included ? "eye.slash" : "eye")
        ) { [weak self] _ in self?.configuration?.onToggleInclusion(id) }
        let earlier = UIAction(
            title: "Move Earlier", image: UIImage(systemName: "arrow.left"), attributes: index == 0 ? .disabled : []
        ) { [weak self] _ in self?.move(id, by: -1) }
        let later = UIAction(
            title: "Move Later", image: UIImage(systemName: "arrow.right"),
            attributes: index == orderedIDs.count - 1 ? .disabled : []
        ) { [weak self] _ in self?.move(id, by: 1) }
        let remove = UIAction(title: "Remove Photo", image: UIImage(systemName: "trash"), attributes: .destructive) {
            [weak self] _ in self?.confirmRemoval(id)
        }
        return UIMenu(children: [edit, inclusion, UIMenu(options: .displayInline, children: [earlier, later]), remove])
    }

    private func configureAccessibility(_ cell: GalleryPhotoCell, photo: MirrorPhoto) {
        let index = orderedIDs.firstIndex(of: photo.id) ?? 0
        cell.accessibilityLabel = "\(photo.name), \(index + 1) of \(orderedIDs.count)"
        cell.accessibilityValue = photo.included ? "Included in video" : "Excluded from video"
        cell.accessibilityHint = "Double-tap to edit the photo. Use Actions to reorder or remove this photo."
        var actions = [
            UIAccessibilityCustomAction(name: "Edit Photo") { [weak self] _ in
                self?.configuration?.onEdit(photo.id)
                return true
            },
            UIAccessibilityCustomAction(name: photo.included ? "Exclude from Video" : "Include in Video") {
                [weak self] _ in
                self?.configuration?.onToggleInclusion(photo.id)
                return true
            },
        ]
        if index > 0 {
            actions.append(
                UIAccessibilityCustomAction(name: "Move Earlier") { [weak self] _ in
                    self?.move(photo.id, by: -1)
                    return true
                })
        }
        if index + 1 < orderedIDs.count {
            actions.append(
                UIAccessibilityCustomAction(name: "Move Later") { [weak self] _ in
                    self?.move(photo.id, by: 1)
                    return true
                })
        }
        actions.append(
            UIAccessibilityCustomAction(name: "Remove Photo") { [weak self] _ in
                self?.confirmRemoval(photo.id)
                return true
            })
        cell.accessibilityCustomActions = actions
    }

    private func confirmRemoval(_ id: UUID) {
        guard let photo = photosByID[id], let collectionView, presentedViewController == nil else { return }
        let confirmation = UIAlertController(
            title: "Remove “\(photo.name)” from this project?", message: nil, preferredStyle: .actionSheet)
        confirmation.addAction(
            UIAlertAction(title: "Remove Photo", style: .destructive) { [weak self] _ in
                self?.configuration?.onRemove(id)
            })
        confirmation.addAction(UIAlertAction(title: "Cancel", style: .cancel))
        let cell = dataSource.indexPath(for: id).flatMap { collectionView.cellForItem(at: $0) }
        let source = cell?.contentView ?? collectionView
        confirmation.popoverPresentationController?.sourceView = source
        confirmation.popoverPresentationController?.sourceRect = source.bounds
        present(confirmation, animated: true)
    }

    private func move(_ id: UUID, by offset: Int) {
        guard let index = orderedIDs.firstIndex(of: id), orderedIDs.indices.contains(index + offset) else { return }
        reorder(id, to: index + offset)
    }

    private func reorder(_ id: UUID, to destination: Int) {
        guard let source = orderedIDs.firstIndex(of: id), source != destination,
            orderedIDs.indices.contains(destination)
        else { return }
        let target = orderedIDs[destination]
        orderedIDs.remove(at: source)
        orderedIDs.insert(id, at: destination)
        applyOrder(animated: true)
        UISelectionFeedbackGenerator().selectionChanged()
        configuration?.onMove(id, target)
    }

    private func applyOrder(animated: Bool) {
        var snapshot = NSDiffableDataSourceSnapshot<Int, UUID>()
        snapshot.appendSections([0])
        snapshot.appendItems(orderedIDs)
        dataSource.apply(snapshot, animatingDifferences: animated)
    }

    func collectionView(
        _ collectionView: UICollectionView, itemsForBeginning session: any UIDragSession, at indexPath: IndexPath
    ) -> [UIDragItem] {
        guard let id = dataSource.itemIdentifier(for: indexPath) else { return [] }
        session.localContext = self
        let item = UIDragItem(itemProvider: NSItemProvider(object: id.uuidString as NSString))
        item.localObject = id
        return [item]
    }

    func collectionView(_ collectionView: UICollectionView, dragPreviewParametersForItemAt indexPath: IndexPath)
        -> UIDragPreviewParameters?
    {
        guard let cell = collectionView.cellForItem(at: indexPath) else { return nil }
        let parameters = UIDragPreviewParameters()
        parameters.visiblePath = UIBezierPath(rect: cell.contentView.bounds)
        parameters.backgroundColor = .clear
        return parameters
    }

    func collectionView(_ collectionView: UICollectionView, canHandle session: any UIDropSession) -> Bool {
        guard session.localDragSession?.localContext as? PhotoGalleryController === self,
            session.items.count == 1, let id = session.items.first?.localObject as? UUID
        else { return false }
        return orderedIDs.contains(id)
    }

    func collectionView(
        _ collectionView: UICollectionView, dragSessionIsRestrictedToDraggingApplication session: any UIDragSession
    ) -> Bool { true }

    func collectionView(
        _ collectionView: UICollectionView, dropSessionDidUpdate session: any UIDropSession,
        withDestinationIndexPath destinationIndexPath: IndexPath?
    ) -> UICollectionViewDropProposal {
        UICollectionViewDropProposal(
            operation: self.collectionView(collectionView, canHandle: session) ? .move : .forbidden,
            intent: .insertAtDestinationIndexPath)
    }

    func collectionView(
        _ collectionView: UICollectionView, performDropWith coordinator: any UICollectionViewDropCoordinator
    ) {
        guard let item = coordinator.items.first, let id = item.dragItem.localObject as? UUID, !orderedIDs.isEmpty
        else { return }
        let destination = min(
            orderedIDs.count - 1, max(0, coordinator.destinationIndexPath?.item ?? orderedIDs.count - 1))
        reorder(id, to: destination)
        coordinator.drop(item.dragItem, toItemAt: IndexPath(item: destination, section: 0))
    }
}

@MainActor
private final class GalleryPhotoCell: UICollectionViewCell {
    static let reuseIdentifier = "gallery-photo"
    private let imageView = UIImageView()
    private let excludedBadge = UIImageView(image: UIImage(systemName: "eye.slash.fill"))
    private var thumbnailTask: Task<Void, Never>?
    private var renderedPhoto: MirrorPhoto?
    private(set) var photoID: UUID?

    override init(frame: CGRect) {
        super.init(frame: frame)
        isAccessibilityElement = true
        accessibilityTraits = .button
        contentView.backgroundColor = .secondarySystemFill
        imageView.contentMode = .scaleAspectFill
        imageView.clipsToBounds = true
        imageView.translatesAutoresizingMaskIntoConstraints = false
        excludedBadge.translatesAutoresizingMaskIntoConstraints = false
        excludedBadge.tintColor = .white
        excludedBadge.contentMode = .scaleAspectFit
        excludedBadge.layer.shadowColor = UIColor.black.cgColor
        excludedBadge.layer.shadowOpacity = 0.7
        excludedBadge.layer.shadowRadius = 3
        contentView.addSubview(imageView)
        contentView.addSubview(excludedBadge)
        NSLayoutConstraint.activate([
            imageView.leadingAnchor.constraint(equalTo: contentView.leadingAnchor),
            imageView.trailingAnchor.constraint(equalTo: contentView.trailingAnchor),
            imageView.topAnchor.constraint(equalTo: contentView.topAnchor),
            imageView.bottomAnchor.constraint(equalTo: contentView.bottomAnchor),
            excludedBadge.trailingAnchor.constraint(equalTo: contentView.trailingAnchor, constant: -8),
            excludedBadge.bottomAnchor.constraint(equalTo: contentView.bottomAnchor, constant: -8),
            excludedBadge.widthAnchor.constraint(equalToConstant: 22),
            excludedBadge.heightAnchor.constraint(equalToConstant: 22),
        ])
    }
    required init?(coder: NSCoder) { nil }

    override func prepareForReuse() {
        super.prepareForReuse()
        thumbnailTask?.cancel()
        thumbnailTask = nil
        imageView.image = nil
        renderedPhoto = nil
        photoID = nil
        accessibilityCustomActions = nil
    }

    func configure(photo: MirrorPhoto, repository: PhotoRepository) {
        let changedPhoto = photoID != photo.id
        photoID = photo.id
        imageView.alpha = photo.included ? 1 : 0.38
        excludedBadge.isHidden = photo.included
        guard renderedPhoto != photo else { return }
        renderedPhoto = photo
        thumbnailTask?.cancel()
        if changedPhoto { imageView.image = nil }
        thumbnailTask = Task { [weak self] in
            guard let thumbnail = try? await repository.thumbnail(for: photo), !Task.isCancelled,
                let self, self.renderedPhoto == photo
            else { return }
            self.imageView.image = thumbnail
        }
    }
}
