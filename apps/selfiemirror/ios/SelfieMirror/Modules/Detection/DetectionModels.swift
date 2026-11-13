import Foundation

/// Inference and fitting durations, excluding image loading, model loading and scheduling.
struct DetectionTiming: Codable, Equatable, Sendable {
    var encoderMs: Double
    var decoderMs: Double
    var fitMs: Double
}

struct DetectionResult: Sendable {
    var circle: MirrorCircle
    var timing: DetectionTiming
}

struct MirrorBox: Sendable {
    var x1: Double
    var y1: Double
    var x2: Double
    var y2: Double
}
