import Photos

enum PhotoLibraryWriter {
    static func save(_ urls: [URL], frames: Bool) async throws {
        try Task.checkCancellation()
        // Photos executes this block on its own queue; it must not inherit a caller's main-actor isolation
        try await PHPhotoLibrary.shared().performChanges { @Sendable in
            for url in urls {
                if frames {
                    PHAssetChangeRequest.creationRequestForAssetFromImage(atFileURL: url)
                } else {
                    PHAssetChangeRequest.creationRequestForAssetFromVideo(atFileURL: url)
                }
            }
        }
    }
}
