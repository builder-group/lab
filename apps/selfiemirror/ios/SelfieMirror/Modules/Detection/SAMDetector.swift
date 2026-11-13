import Foundation
import onnxruntime_objc

protocol MirrorDetecting: Sendable {
    /// Prepares reusable image features without choosing a mirror outline.
    func prepare(_ photo: MirrorPhoto, at url: URL) async throws -> Double
    func releaseResources() async
    func detect(_ photo: MirrorPhoto, at url: URL, box: MirrorBox?) async throws -> DetectionResult
}

extension MirrorDetecting {
    func releaseResources() async {}
}

actor SAMDetector: MirrorDetecting {
    private var environment: ORTEnv?
    private var decoder: ORTSession?
    private let cache = SAMEmbeddingCache()
    private let encoder: any SAMEncoding
    private var releasing = false

    init(encoder: any SAMEncoding = SAMImageEncoder()) { self.encoder = encoder }

    private func loadDecoder() throws {
        guard decoder == nil else { return }
        let loaded = try SAMRuntime.load("sam2_hiera_tiny_decoder")
        environment = loaded.environment
        decoder = loaded.session
    }

    func prepare(_ photo: MirrorPhoto, at url: URL) async throws -> Double {
        try Task.checkCancellation()
        guard !releasing else { throw CancellationError() }
        let generation = cache.generation
        if cache.value(for: photo.id) != nil { return 0 }
        let prepared = try await encoder.prepare(photo, at: url, cache: cache, generation: generation)
        try Task.checkCancellation()
        try cache.validate(generation)
        return prepared.milliseconds
    }

    func releaseResources() async {
        releasing = true
        let generation = cache.invalidate()
        decoder = nil
        environment = nil
        await encoder.releaseResources()
        if cache.generation == generation { releasing = false }
    }

    var cachedPhotoCount: Int { cache.count }

    func detect(_ photo: MirrorPhoto, at url: URL, box explicitBox: MirrorBox? = nil) async throws -> DetectionResult {
        try Task.checkCancellation()
        guard !releasing else { throw CancellationError() }
        let generation = cache.generation
        let prepared: PreparedSAMImage
        if let embedding = cache.value(for: photo.id) {
            prepared = PreparedSAMImage(embedding: embedding, milliseconds: 0)
        } else {
            prepared = try await encoder.prepare(photo, at: url, cache: cache, generation: generation)
        }
        try Task.checkCancellation()
        try cache.validate(generation)
        try loadDecoder()
        guard let decoder else { throw ProjectError.missingModel }
        var inputs = prepared.embedding.values
        let box = explicitBox ?? Alignment.box(for: photo)
        let scale = min(1, 512 / max(photo.width, photo.height))
        let width = Int((photo.width * scale).rounded())
        let height = Int((photo.height * scale).rounded())
        let sourceGuide =
            explicitBox.map {
                MirrorCircle(
                    x: ($0.x1 + $0.x2) / (2 * photo.width),
                    y: ($0.y1 + $0.y2) / (2 * photo.height),
                    radius: max($0.x2 - $0.x1, $0.y2 - $0.y1) / (2 * Alignment.mirrorBoxPadding * photo.width))
            } ?? photo.circle
        let guide = FittedCircle(
            x: sourceGuide.x * Double(width), y: sourceGuide.y * Double(height),
            radius: sourceGuide.radius * Double(width))
        inputs["mask_input"] = try tensor([Float](repeating: 0, count: 256 * 256), shape: [1, 1, 256, 256])
        inputs["has_mask_input"] = try tensor([0], shape: [1])
        var dimensions: [Int32] = [Int32(height), Int32(width)]
        let dimensionData = dimensions.withUnsafeMutableBytes {
            NSMutableData(bytes: $0.baseAddress!, length: $0.count)
        }
        inputs["orig_im_size"] = try ORTValue(tensorData: dimensionData, elementType: .int32, shape: [2])
        var best: (circle: MirrorCircle, score: Double)?
        var decoderMs = 0.0
        var fitMs = 0.0
        let outputNames = Set(try decoder.outputNames())
        for prompt in prompts(for: box, center: sourceGuide, photo: photo) {
            try Task.checkCancellation()
            inputs["point_coords"] = try tensor(
                prompt.coordinates, shape: [1, NSNumber(value: prompt.labels.count), 2])
            inputs["point_labels"] = try tensor(prompt.labels, shape: [1, NSNumber(value: prompt.labels.count)])
            let started = ContinuousClock.now
            let outputs = try decoder.run(
                withInputs: inputs, outputNames: outputNames, runOptions: nil)
            try Task.checkCancellation()
            decoderMs += milliseconds(since: started)
            let fitStarted = ContinuousClock.now
            if let candidate = try fittedCircle(outputs: outputs, photo: photo, box: box, guide: guide),
                best == nil || candidate.score > best!.score
            {
                best = candidate
            }
            fitMs += milliseconds(since: fitStarted)
        }
        guard let best else { throw ProjectError.noCircle }
        return DetectionResult(
            circle: best.circle,
            timing: DetectionTiming(encoderMs: prepared.milliseconds, decoderMs: decoderMs, fitMs: fitMs))
    }

    private func prompts(for box: MirrorBox, center: MirrorCircle, photo: MirrorPhoto)
        -> [(coordinates: [Float], labels: [Float])]
    {
        let left = Float(box.x1 / photo.width * 1024)
        let top = Float(box.y1 / photo.height * 1024)
        let right = Float(box.x2 / photo.width * 1024)
        let bottom = Float(box.y2 / photo.height * 1024)
        let corners = [left, top, right, bottom]
        let foreground = [Float(center.x * 1024), Float(center.y * 1024)]
        let background = [left, bottom, right, top, left, top, right, bottom]
        // SAM labels: 0 background, 1 foreground, 2/3 the opposite corners of a box
        return [
            (corners, [2, 3]),
            (corners + foreground, [2, 3, 1]),
            (corners + foreground + background, [2, 3, 1, 0, 0, 0, 0]),
        ]
    }

    private func fittedCircle(
        outputs: [String: ORTValue], photo: MirrorPhoto, box: MirrorBox, guide: FittedCircle
    ) throws -> (circle: MirrorCircle, score: Double)? {
        guard let masks = outputs["masks"], let scores = outputs["iou_predictions"] else { return nil }
        let shape = try masks.tensorTypeAndShapeInfo().shape.map(\.intValue)
        guard shape.count >= 2, let w = shape.last, w > 0 else { return nil }
        let h = shape[shape.count - 2]
        guard h > 0, w <= Int.max / h else { return nil }
        let count = w * h
        let maskData = try masks.tensorData() as Data
        let scoreData = try scores.tensorData() as Data
        let fitBox = MirrorBox(
            x1: box.x1 / photo.width * Double(w), y1: box.y1 / photo.height * Double(h),
            x2: box.x2 / photo.width * Double(w), y2: box.y2 / photo.height * Double(h))
        var best: (circle: MirrorCircle, score: Double)?
        withExtendedLifetime(outputs) {
            maskData.withUnsafeBytes { raw in
                let floats = raw.bindMemory(to: Float.self)
                scoreData.withUnsafeBytes { scoresRaw in
                    let scores = scoresRaw.bindMemory(to: Float.self)
                    for plane in 0..<(floats.count / count) {
                        guard plane < scores.count, scores[plane].isFinite, scores[plane] >= 0.55 else { continue }
                        // The pinned decoder resizes a binary 0–255 mask, rather than returning logits
                        let binary = (0..<count).map { floats[plane * count + $0] > 127.5 ? UInt8(1) : UInt8(0) }
                        guard
                            let fit = MaskCircleFitter.fit(
                                mask: binary, width: w, height: h, box: fitBox, guide: guide), fit.isReliable
                        else { continue }
                        let displacement = hypot(fit.x - guide.x, fit.y - guide.y) / guide.radius
                        let sizeChange = abs(fit.radius / guide.radius - 1)
                        let score =
                            fit.support * fit.coverage + fit.maskOverlap * 0.25
                            + Double(scores[plane]) * 0.2 - (displacement + sizeChange) * 0.15
                        if best == nil || score > best!.score {
                            best = (
                                MirrorCircle(
                                    x: fit.x / Double(w), y: fit.y / Double(h), radius: fit.radius / Double(w)), score
                            )
                        }
                    }
                }
            }
        }
        return best
    }

    private func tensor(_ values: [Float], shape: [NSNumber]) throws -> ORTValue {
        let data = values.withUnsafeBytes { NSMutableData(bytes: $0.baseAddress!, length: $0.count) }
        return try ORTValue(tensorData: data, elementType: .float, shape: shape)
    }

    private func milliseconds(since start: ContinuousClock.Instant) -> Double {
        let components = start.duration(to: .now).components
        return Double(components.seconds) * 1000 + Double(components.attoseconds) / 1e15
    }
}
