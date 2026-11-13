import Foundation
import ImageIO
import UIKit
import UniformTypeIdentifiers

actor PhotoRepository {
    let directory: URL
    private let images = NSCache<NSString, UIImage>()
    private let thumbnails = NSCache<NSString, UIImage>()
    private let sourceThumbnails = NSCache<NSString, UIImage>()

    init(directory: URL) {
        self.directory = directory
        images.countLimit = 3
        images.totalCostLimit = 48 * 1024 * 1024
        thumbnails.countLimit = 60
        thumbnails.totalCostLimit = 8 * 1024 * 1024
        sourceThumbnails.countLimit = 30
        sourceThumbnails.totalCostLimit = 8 * 1024 * 1024
    }

    func clearCaches() {
        images.removeAllObjects()
        thumbnails.removeAllObjects()
        sourceThumbnails.removeAllObjects()
    }

    func importPhoto(data: Data, name: String) throws -> MirrorPhoto {
        try Task.checkCancellation()
        guard
            let source = CGImageSourceCreateWithData(
                data as CFData, [kCGImageSourceShouldCache: false] as CFDictionary),
            let image = Self.decode(source, maximum: 1920)
        else { throw ProjectError.unreadablePhoto }
        let id = UUID()
        let filename = id.uuidString + ".jpg"
        let type = CGImageSourceGetType(source).flatMap { UTType($0 as String) }
        let originalFilename = id.uuidString + "-original." + (type?.preferredFilenameExtension ?? "image")
        let bytes = NSMutableData()
        guard let destination = CGImageDestinationCreateWithData(bytes, UTType.jpeg.identifier as CFString, 1, nil)
        else { throw ProjectError.unreadablePhoto }
        CGImageDestinationAddImage(
            destination, image, [kCGImageDestinationLossyCompressionQuality: 0.94] as CFDictionary)
        guard CGImageDestinationFinalize(destination) else { throw ProjectError.unreadablePhoto }
        try Task.checkCancellation()
        try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
        let originalURL = directory.appendingPathComponent(originalFilename)
        let workingURL = directory.appendingPathComponent(filename)
        do {
            try data.write(to: originalURL, options: .atomic)
            try (bytes as Data).write(to: workingURL, options: .atomic)
        } catch {
            try? FileManager.default.removeItem(at: originalURL)
            try? FileManager.default.removeItem(at: workingURL)
            throw error
        }
        return MirrorPhoto(
            id: id, filename: filename, originalFilename: originalFilename, name: name,
            width: Double(image.width), height: Double(image.height), circle: .initialSource)
    }

    func removeImported(_ photos: [MirrorPhoto]) {
        for photo in photos {
            for filename in [photo.filename, photo.originalFilename].compactMap({ $0 }) {
                guard filename == (filename as NSString).lastPathComponent, filename != ".", filename != ".." else {
                    continue
                }
                try? FileManager.default.removeItem(at: directory.appendingPathComponent(filename))
            }
            images.removeObject(forKey: photo.filename as NSString)
            sourceThumbnails.removeObject(forKey: photo.filename as NSString)
        }
        thumbnails.removeAllObjects()
    }

    func image(for photo: MirrorPhoto) throws -> UIImage {
        try Task.checkCancellation()
        if let image = images.object(forKey: photo.filename as NSString) { return image }
        let image = try Self.load(directory.appendingPathComponent(photo.filename), maximum: 1920)
        images.setObject(image, forKey: photo.filename as NSString, cost: Self.cost(image))
        return image
    }

    func thumbnail(for photo: MirrorPhoto) throws -> UIImage {
        try Task.checkCancellation()
        let key = "\(photo.filename):\(photo.rotation):\(photo.flipped):\(photo.crop)" as NSString
        if let image = thumbnails.object(forKey: key) { return image }
        let image = try Self.load(directory.appendingPathComponent(photo.filename), maximum: 360)
        let size = PhotoGeometry(photo: photo).croppedSize
        let scale = min(1, 180 / max(size.width, size.height))
        let rendered = PhotoRenderer.render(
            image: image, photo: photo, target: nil,
            output: CGSize(width: max(1, size.width * scale), height: max(1, size.height * scale)))
        thumbnails.setObject(rendered, forKey: key, cost: Self.cost(rendered))
        return rendered
    }

    /// Uncropped upright pixels for layer-based filmstrip previews; edits stay in their rendering transforms.
    func sourceThumbnail(for photo: MirrorPhoto) throws -> UIImage {
        try Task.checkCancellation()
        let key = photo.filename as NSString
        if let image = sourceThumbnails.object(forKey: key) { return image }
        let image = try Self.load(directory.appendingPathComponent(photo.filename), maximum: 256)
        try Task.checkCancellation()
        sourceThumbnails.setObject(image, forKey: key, cost: Self.cost(image))
        return image
    }

    func movie(_ document: ProjectDocument) async throws -> URL {
        try await MovieExporter().export(document: document, directory: directory)
    }

    func frames(_ document: ProjectDocument) async throws -> [URL] {
        guard !document.includedPhotos.isEmpty else { throw ExportError.noPhotos }
        let output = FileManager.default.temporaryDirectory.appendingPathComponent(
            "MirrorFrames-" + UUID().uuidString, isDirectory: true)
        try FileManager.default.createDirectory(at: output, withIntermediateDirectories: true)
        do {
            var urls: [URL] = []
            for (index, photo) in document.includedPhotos.enumerated() {
                try Task.checkCancellation()
                let url = output.appendingPathComponent("SelfieMirror-\(index + 1).jpg")
                try autoreleasepool {
                    let image = try Self.exportImage(photo, directory: directory)
                    let rendered = PhotoRenderer.render(
                        image: image, photo: photo, target: document.target, output: document.format.size)
                    guard let data = rendered.jpegData(compressionQuality: 0.95) else {
                        throw ProjectError.unreadablePhoto
                    }
                    try data.write(to: url, options: .atomic)
                }
                urls.append(url)
                await Task.yield()
            }
            return urls
        } catch {
            try? FileManager.default.removeItem(at: output)
            throw error
        }
    }

    static func exportImage(_ photo: MirrorPhoto, directory: URL) throws -> UIImage {
        let filename = photo.originalFilename ?? photo.filename
        return try load(directory.appendingPathComponent(filename), maximum: 4096)
    }

    private static func load(_ url: URL, maximum: Int) throws -> UIImage {
        guard let source = CGImageSourceCreateWithURL(url as CFURL, [kCGImageSourceShouldCache: false] as CFDictionary),
            let image = decode(source, maximum: maximum)
        else { throw ProjectError.unreadablePhoto }
        return UIImage(cgImage: image)
    }

    private static func decode(_ source: CGImageSource, maximum: Int) -> CGImage? {
        CGImageSourceCreateThumbnailAtIndex(
            source, 0,
            [
                kCGImageSourceCreateThumbnailFromImageAlways: true,
                kCGImageSourceCreateThumbnailWithTransform: true,
                kCGImageSourceThumbnailMaxPixelSize: maximum,
                kCGImageSourceShouldCacheImmediately: true,
            ] as CFDictionary)
    }

    private static func cost(_ image: UIImage) -> Int {
        image.cgImage.map { $0.bytesPerRow * $0.height } ?? 0
    }
}
