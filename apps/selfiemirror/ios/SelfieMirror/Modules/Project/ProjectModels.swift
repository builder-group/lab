import CoreGraphics
import Foundation

struct PhotoCrop: Codable, Equatable, Sendable {
    var x: Double
    var y: Double
    var width: Double
    var height: Double
    static let full = PhotoCrop(x: 0, y: 0, width: 1, height: 1)

    var clamped: PhotoCrop {
        guard [x, y, width, height].allSatisfy(\.isFinite) else { return .full }
        let width = min(1, max(0.05, width))
        let height = min(1, max(0.05, height))
        return PhotoCrop(x: min(1 - width, max(0, x)), y: min(1 - height, max(0, y)), width: width, height: height)
    }
}

struct MirrorPhoto: Codable, Equatable, Identifiable, Sendable {
    var id: UUID
    var filename: String
    var originalFilename: String? = nil
    var name: String
    var width: Double
    var height: Double
    var circle: MirrorCircle
    var rotation: Double = 0
    var flipped = false
    var crop: PhotoCrop = .full
    var included = true
    var origin: OutlineOrigin = .guide
    var timing: DetectionTiming? = nil
    var size: CGSize { CGSize(width: width, height: height) }
}

enum OutlineOrigin: String, Codable, Sendable { case guide, manual, sam }

struct ProjectDocument: Codable, Equatable, Identifiable, Sendable {
    var id = UUID()
    var title = "Untitled project"
    var createdAt = Date()
    var modifiedAt = Date()
    var photos: [MirrorPhoto] = []
    var pendingPhotos: [MirrorPhoto] = []
    var pendingIndex = 0
    var target = MirrorCircle(x: 0.5, y: 0.56, radius: 0.34)
    var format: FrameFormat = .story
    var secondsPerPhoto: Double = 0.6
    var version = 1
    var includedPhotos: [MirrorPhoto] { photos.filter(\.included) }
    var holdDuration: Double { Self.holdDuration(for: secondsPerPhoto) }
    var duration: Double { Double(includedPhotos.count) * holdDuration }

    static func holdDuration(for seconds: Double) -> Double {
        let safe = seconds.isFinite ? min(2, max(0.2, seconds)) : 0.6
        return Double(Int((safe * 30).rounded())) / 30
    }
}

extension ProjectDocument {
    private enum CodingKeys: String, CodingKey {
        case id, title, createdAt, modifiedAt, photos, pendingPhotos, pendingIndex, target, format, secondsPerPhoto,
            version
    }

    init(from decoder: any Decoder) throws {
        let values = try decoder.container(keyedBy: CodingKeys.self)
        id = try values.decode(UUID.self, forKey: .id)
        title = try values.decode(String.self, forKey: .title)
        createdAt = try values.decode(Date.self, forKey: .createdAt)
        modifiedAt = try values.decode(Date.self, forKey: .modifiedAt)
        photos = try values.decode([MirrorPhoto].self, forKey: .photos)
        pendingPhotos = try values.decodeIfPresent([MirrorPhoto].self, forKey: .pendingPhotos) ?? []
        pendingIndex = try values.decodeIfPresent(Int.self, forKey: .pendingIndex) ?? 0
        target = try values.decode(MirrorCircle.self, forKey: .target)
        format = try values.decode(FrameFormat.self, forKey: .format)
        secondsPerPhoto = try values.decode(Double.self, forKey: .secondsPerPhoto)
        version = try values.decode(Int.self, forKey: .version)
    }
}

struct ProjectSummary: Identifiable, Equatable, Sendable {
    var id: UUID
    var title: String
    var modifiedAt: Date
    var photoCount: Int
    var needsSetup: Bool
    var cover: MirrorPhoto?

    init(_ document: ProjectDocument) {
        id = document.id
        title = document.title
        modifiedAt = document.modifiedAt
        photoCount = document.photos.count + document.pendingPhotos.count
        needsSetup = !document.pendingPhotos.isEmpty
        cover = document.includedPhotos.first ?? document.photos.first ?? document.pendingPhotos.first
    }
}

enum ProjectError: LocalizedError {
    case unreadablePhoto, missingModel, noCircle, invalidDraft, tooManyPhotos
    var errorDescription: String? {
        switch self {
        case .unreadablePhoto: return "This photo couldn’t be opened. Try choosing it again."
        case .missingModel: return "Automatic fitting is unavailable. Turn off Auto-fit to adjust manually."
        case .noCircle:
            return
                "Couldn’t fit the mirror. Adjust the outline around its edge and release to retry, or turn off Auto-fit."
        case .invalidDraft: return "This project couldn’t be opened. Its saved files haven’t been changed."
        case .tooManyPhotos: return "Each project can have up to 30 photos. Remove a photo to add another."
        }
    }
}
