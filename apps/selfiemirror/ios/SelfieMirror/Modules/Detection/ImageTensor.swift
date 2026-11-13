import Foundation
import UIKit

enum ImageTensor {
    // Square-stretch upright RGB pixels before channel normalization
    static func floats(at url: URL) throws -> [Float] {
        guard let image = UIImage(contentsOfFile: url.path) else { throw ProjectError.unreadablePhoto }
        let side = 1024
        let count = side * side
        let format = UIGraphicsImageRendererFormat()
        format.scale = 1
        format.opaque = true
        let resized = UIGraphicsImageRenderer(size: CGSize(width: side, height: side), format: format).image { _ in
            image.draw(in: CGRect(x: 0, y: 0, width: side, height: side))
        }
        guard let cg = resized.cgImage else { throw ProjectError.unreadablePhoto }
        var pixels = [UInt8](repeating: 0, count: count * 4)
        let drawn = pixels.withUnsafeMutableBytes { bytes -> Bool in
            guard
                let context = CGContext(
                    data: bytes.baseAddress, width: side, height: side, bitsPerComponent: 8, bytesPerRow: side * 4,
                    space: CGColorSpaceCreateDeviceRGB(),
                    bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue | CGBitmapInfo.byteOrder32Big.rawValue)
            else { return false }
            context.draw(cg, in: CGRect(x: 0, y: 0, width: side, height: side))
            return true
        }
        guard drawn else { throw ProjectError.unreadablePhoto }
        let mean: [Float] = [0.485, 0.456, 0.406]
        let std: [Float] = [0.229, 0.224, 0.225]
        var tensor = [Float](repeating: 0, count: count * 3)
        for channel in 0..<3 {
            for i in 0..<count {
                tensor[channel * count + i] = (Float(pixels[i * 4 + channel]) / 255 - mean[channel]) / std[channel]
            }
        }
        return tensor
    }
}
