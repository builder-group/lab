import SwiftUI
import UIKit

struct PagedPhotos: UIViewControllerRepresentable {
    var photos: [MirrorPhoto]
    var selectedID: UUID?
    var target: MirrorCircle
    var format: FrameFormat
    var playing: Bool
    var editable = false
    var immediate = false
    var repository: PhotoRepository
    var navigationRevision: () -> UInt64
    var onSelect: (UUID, UInt64) -> UUID?
    var onInteract: () -> Void
    var onBegin: () -> Void = {}
    var onCircle: (MirrorCircle) -> Void = { _ in }
    var onPreview: (MirrorCircle) -> Void = { _ in }

    func makeCoordinator() -> Coordinator { Coordinator(self) }
    func makeUIViewController(context: Context) -> UIPageViewController {
        let controller = UIPageViewController(transitionStyle: .scroll, navigationOrientation: .horizontal)
        controller.dataSource = context.coordinator
        controller.delegate = context.coordinator
        context.coordinator.controller = controller
        if let photo = photos.first(where: { $0.id == selectedID }) ?? photos.first {
            controller.setViewControllers([context.coordinator.page(photo)], direction: .forward, animated: false)
            context.coordinator.visibleID = photo.id
        }
        return controller
    }
    func updateUIViewController(_ controller: UIPageViewController, context: Context) {
        let coordinator = context.coordinator
        let startedPlayback = playing && !coordinator.parent.playing
        coordinator.parent = self
        let existingIDs = Set(photos.map(\.id))
        coordinator.pages = coordinator.pages.filter { existingIDs.contains($0.key) }
        if photos.isEmpty {
            coordinator.visibleID = nil
            controller.setViewControllers(nil, direction: .forward, animated: false)
            return
        }
        coordinator.suppressInteraction = true
        if startedPlayback { for page in coordinator.pages.values { page.canvas.resetZoom() } }
        coordinator.suppressInteraction = false
        coordinator.reconcilePaging()
        for page in coordinator.pages.values {
            if let photo = photos.first(where: { $0.id == page.photoID }) {
                page.configure(photo: photo, target: target, format: format, editable: editable, repository: repository)
                coordinator.wire(page, photo: photo)
            }
        }
        coordinator.showSelection()
    }

    final class Coordinator: NSObject, UIPageViewControllerDataSource, UIPageViewControllerDelegate {
        var parent: PagedPhotos
        weak var controller: UIPageViewController?
        var pages: [UUID: PhotoPageController] = [:]
        var visibleID: UUID?
        var transitioning = false
        var suppressInteraction = false
        var interactiveRevision: UInt64 = 0
        init(_ parent: PagedPhotos) { self.parent = parent }
        func page(_ photo: MirrorPhoto) -> PhotoPageController {
            if let page = pages[photo.id] { return page }
            let page = PhotoPageController()
            page.configure(
                photo: photo, target: parent.target, format: parent.format, editable: parent.editable,
                repository: parent.repository)
            wire(page, photo: photo)
            pages[photo.id] = page
            return page
        }
        func wire(_ page: PhotoPageController, photo: MirrorPhoto) {
            if let scroll = controller?.view.subviews.compactMap({ $0 as? UIScrollView }).first {
                page.canvas.configurePagingPan(scroll.panGestureRecognizer)
            }
            page.canvas.onBegin = { [weak self] in
                guard let self, self.visibleID == photo.id else { return }
                self.parent.onBegin()
            }
            page.canvas.onPreview = { [weak self] circle in
                guard let self, self.visibleID == photo.id else { return }
                self.parent.onPreview(circle)
            }
            page.canvas.onChange = { [weak self] circle in
                guard let self, self.visibleID == photo.id else { return }
                self.parent.onCircle(circle)
            }
            page.canvas.onZoom = { [weak self, weak page] zoomed in
                guard let self, let page, self.visibleID == photo.id else { return }
                if !self.suppressInteraction { self.parent.onInteract() }
                self.reconcilePaging(page: page)
            }
        }
        func reconcilePaging(page: PhotoPageController? = nil) {
            let zoomed = (page ?? visibleID.flatMap { pages[$0] })?.canvas.isZoomed ?? false
            for scroll in controller?.view.subviews.compactMap({ $0 as? UIScrollView }) ?? [] {
                scroll.isScrollEnabled = !zoomed
                scroll.panGestureRecognizer.maximumNumberOfTouches = 1
                for page in pages.values { page.canvas.configurePagingPan(scroll.panGestureRecognizer) }
            }
        }
        func showSelection() {
            guard !transitioning, let controller,
                let selected = parent.photos.first(where: { $0.id == parent.selectedID }) ?? parent.photos.first,
                selected.id != visibleID
            else { return }
            let old = parent.photos.firstIndex(where: { $0.id == visibleID }) ?? 0
            let next = parent.photos.firstIndex(where: { $0.id == selected.id }) ?? 0
            visibleID = selected.id
            let page = page(selected)
            if parent.playing {
                suppressInteraction = true
                page.canvas.resetZoom()
                suppressInteraction = false
            }
            reconcilePaging(page: page)
            let animate = !parent.playing && !parent.immediate
            transitioning = animate
            controller.setViewControllers([page], direction: next >= old ? .forward : .reverse, animated: animate) {
                [weak self] _ in
                guard let self else { return }
                self.transitioning = false
                self.trim()
                self.showSelection()
            }
        }
        func trim() {
            guard let index = parent.photos.firstIndex(where: { $0.id == visibleID }) else {
                pages = [:]
                return
            }
            let keep = Set(parent.photos[max(0, index - 1)...min(parent.photos.count - 1, index + 1)].map(\.id))
            pages = pages.filter { keep.contains($0.key) }
        }
        func pageViewController(
            _ pageViewController: UIPageViewController, viewControllerBefore viewController: UIViewController
        ) -> UIViewController? { neighbor(viewController, offset: -1) }
        func pageViewController(
            _ pageViewController: UIPageViewController, viewControllerAfter viewController: UIViewController
        ) -> UIViewController? { neighbor(viewController, offset: 1) }
        private func neighbor(_ controller: UIViewController, offset: Int) -> UIViewController? {
            guard let page = controller as? PhotoPageController,
                let index = parent.photos.firstIndex(where: { $0.id == page.photoID }),
                parent.photos.indices.contains(index + offset)
            else { return nil }
            return self.page(parent.photos[index + offset])
        }
        func pageViewController(
            _ pageViewController: UIPageViewController, willTransitionTo pendingViewControllers: [UIViewController]
        ) {
            parent.onInteract()
            interactiveRevision = parent.navigationRevision()
            transitioning = true
        }
        func pageViewController(
            _ pageViewController: UIPageViewController, didFinishAnimating finished: Bool,
            previousViewControllers: [UIViewController], transitionCompleted completed: Bool
        ) {
            transitioning = false
            if completed, let page = pageViewController.viewControllers?.first as? PhotoPageController,
                let id = page.photoID
            {
                visibleID = id
                reconcilePaging(page: page)
                parent.selectedID = parent.onSelect(id, interactiveRevision)
                trim()
            }
            showSelection()
        }
    }
}

final class PhotoPageController: UIViewController {
    let canvas = PhotoCanvasView(frame: .zero)
    var photoID: UUID?
    override func loadView() { view = canvas }
    func configure(
        photo: MirrorPhoto, target: MirrorCircle, format: FrameFormat, editable: Bool, repository: PhotoRepository
    ) {
        photoID = photo.id
        canvas.configure(
            photo: photo, target: target, format: format, source: false, editable: editable, repository: repository)
    }
}
