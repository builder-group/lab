import AVFoundation
import Foundation
import UIKit

/// A separate actor keeps video encoding away from display-image decoding and the main actor.
actor MovieExporter {
    func export(document: ProjectDocument, directory: URL) async throws -> URL {
        let photos = document.includedPhotos
        guard !photos.isEmpty else { throw ExportError.noPhotos }
        try Task.checkCancellation()
        let folder = FileManager.default.temporaryDirectory.appendingPathComponent(
            "MirrorVideo-" + UUID().uuidString, isDirectory: true)
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        var completed = false
        defer { if !completed { try? FileManager.default.removeItem(at: folder) } }
        let url = folder.appendingPathComponent("SelfieMirror.mp4")
        let output = document.format.size
        let writer = try AVAssetWriter(outputURL: url, fileType: .mp4)
        let input = AVAssetWriterInput(
            mediaType: .video,
            outputSettings: [
                AVVideoCodecKey: AVVideoCodecType.h264,
                AVVideoWidthKey: Int(output.width), AVVideoHeightKey: Int(output.height),
                AVVideoCompressionPropertiesKey: [
                    AVVideoAverageBitRateKey: 8_000_000,
                    AVVideoExpectedSourceFrameRateKey: 30,
                ],
            ])
        input.expectsMediaDataInRealTime = false
        let adaptor = AVAssetWriterInputPixelBufferAdaptor(
            assetWriterInput: input,
            sourcePixelBufferAttributes: [
                kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_32BGRA,
                kCVPixelBufferWidthKey as String: Int(output.width),
                kCVPixelBufferHeightKey as String: Int(output.height),
                kCVPixelBufferCGImageCompatibilityKey as String: true,
                kCVPixelBufferCGBitmapContextCompatibilityKey as String: true,
            ])
        guard writer.canAdd(input) else { throw ExportError.encoding }
        writer.add(input)
        guard writer.startWriting() else { throw writer.error ?? ExportError.encoding }
        writer.startSession(atSourceTime: .zero)
        let framesPerPhoto = max(1, Int((document.holdDuration * 30).rounded()))
        var frameIndex = 0
        do {
            for photo in photos {
                try Task.checkCancellation()
                guard let pool = adaptor.pixelBufferPool else { throw ExportError.encoding }
                let buffer = try autoreleasepool {
                    let image = try PhotoRepository.exportImage(photo, directory: directory)
                    return try Self.makeBuffer(
                        image: image, photo: photo, target: document.target, output: output, pool: pool)
                }
                for _ in 0..<framesPerPhoto {
                    try Task.checkCancellation()
                    while !input.isReadyForMoreMediaData {
                        guard writer.status == .writing else { throw writer.error ?? ExportError.encoding }
                        try await Task.sleep(for: .milliseconds(5))
                    }
                    guard adaptor.append(buffer, withPresentationTime: CMTime(value: Int64(frameIndex), timescale: 30))
                    else {
                        throw writer.error ?? ExportError.encoding
                    }
                    frameIndex += 1
                }
            }
            input.markAsFinished()
            writer.endSession(atSourceTime: CMTime(value: Int64(frameIndex), timescale: 30))
            await writer.finishWriting()
            try Task.checkCancellation()
            guard writer.status == .completed else { throw writer.error ?? ExportError.encoding }
            completed = true
            return url
        } catch {
            if writer.status == .writing || writer.status == .unknown { writer.cancelWriting() }
            try? FileManager.default.removeItem(at: folder)
            throw error
        }
    }

    private static func makeBuffer(
        image: UIImage, photo: MirrorPhoto, target: MirrorCircle, output: CGSize, pool: CVPixelBufferPool
    ) throws -> CVPixelBuffer {
        var optional: CVPixelBuffer?
        guard CVPixelBufferPoolCreatePixelBuffer(nil, pool, &optional) == kCVReturnSuccess, let buffer = optional else {
            throw ExportError.encoding
        }
        CVPixelBufferLockBaseAddress(buffer, [])
        defer { CVPixelBufferUnlockBaseAddress(buffer, []) }
        guard
            let context = CGContext(
                data: CVPixelBufferGetBaseAddress(buffer), width: Int(output.width), height: Int(output.height),
                bitsPerComponent: 8, bytesPerRow: CVPixelBufferGetBytesPerRow(buffer),
                space: CGColorSpaceCreateDeviceRGB(),
                bitmapInfo: CGBitmapInfo.byteOrder32Little.rawValue | CGImageAlphaInfo.premultipliedFirst.rawValue)
        else { throw ExportError.encoding }
        // Pixel buffers use a bottom-up CGContext. Match the UIKit preview coordinate system.
        context.translateBy(x: 0, y: output.height)
        context.scaleBy(x: 1, y: -1)
        UIGraphicsPushContext(context)
        PhotoRenderer.draw(image: image, photo: photo, target: target, output: output, context: context)
        UIGraphicsPopContext()
        return buffer
    }
}

enum ExportError: LocalizedError {
    case noPhotos, encoding
    var errorDescription: String? {
        switch self {
        case .noPhotos: return "Include a photo in the video before saving or sharing."
        case .encoding: return "Couldn’t create the video. Try again."
        }
    }
}
