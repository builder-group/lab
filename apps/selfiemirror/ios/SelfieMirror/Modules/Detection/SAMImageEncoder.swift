import Foundation
import onnxruntime_objc

protocol SAMEncoding: Actor {
    func prepare(_ photo: MirrorPhoto, at url: URL, cache: SAMEmbeddingCache, generation: UInt64) async throws
        -> PreparedSAMImage
    func releaseResources() async
}

/// Encoder work has its own executor so a speculative image cannot block a cached foreground decode.
actor SAMImageEncoder: SAMEncoding {
    private var environment: ORTEnv?
    private var session: ORTSession?

    func prepare(_ photo: MirrorPhoto, at url: URL, cache: SAMEmbeddingCache, generation: UInt64) throws
        -> PreparedSAMImage
    {
        try Task.checkCancellation()
        try cache.validate(generation)
        if let embedding = cache.value(for: photo.id) {
            return PreparedSAMImage(embedding: embedding, milliseconds: 0)
        }
        if session == nil {
            let loaded = try SAMRuntime.load("sam2_hiera_tiny_encoder")
            environment = loaded.environment
            session = loaded.session
        }
        try Task.checkCancellation()
        try cache.validate(generation)
        return try autoreleasepool {
            let values = try ImageTensor.floats(at: url)
            let data = values.withUnsafeBytes { NSMutableData(bytes: $0.baseAddress!, length: $0.count) }
            let input = try ORTValue(tensorData: data, elementType: .float, shape: [1, 3, 1024, 1024])
            guard let session else { throw ProjectError.missingModel }
            try Task.checkCancellation()
            try cache.validate(generation)
            let started = ContinuousClock.now
            let outputs = try session.run(
                withInputs: ["image": input], outputNames: Set(try session.outputNames()), runOptions: nil)
            let elapsed = started.duration(to: .now).components
            let milliseconds = Double(elapsed.seconds) * 1000 + Double(elapsed.attoseconds) / 1e15
            let embedding = SAMEmbedding(values: outputs)
            // Keep completed work for later edits unless resource release invalidated it
            try cache.insert(embedding, for: photo.id, generation: generation)
            try Task.checkCancellation()
            return PreparedSAMImage(embedding: embedding, milliseconds: milliseconds)
        }
    }

    func releaseResources() {
        session = nil
        environment = nil
    }
}

struct PreparedSAMImage: Sendable {
    let embedding: SAMEmbedding
    let milliseconds: Double
}

/// Runtime tensor outputs are immutable after inference; decode only reads them in its own input dictionary.
final class SAMEmbedding: @unchecked Sendable {
    let values: [String: ORTValue]
    init(values: [String: ORTValue]) { self.values = values }
}

/// The encoder and decoder share at most two immutable embeddings. All cache mutation is lock protected.
final class SAMEmbeddingCache: @unchecked Sendable {
    private let lock = NSLock()
    private var entries: [UUID: SAMEmbedding] = [:]
    private var order: [UUID] = []
    private var revision: UInt64 = 0
    var generation: UInt64 { lock.withLock { revision } }
    var count: Int { lock.withLock { entries.count } }

    func value(for id: UUID) -> SAMEmbedding? {
        lock.withLock {
            guard let entry = entries[id] else { return nil }
            order.removeAll { $0 == id }
            order.append(id)
            return entry
        }
    }

    func insert(_ value: SAMEmbedding, for id: UUID, generation: UInt64) throws {
        try lock.withLock {
            guard revision == generation else { throw CancellationError() }
            entries[id] = value
            order.removeAll { $0 == id }
            order.append(id)
            while order.count > 2 { entries.removeValue(forKey: order.removeFirst()) }
        }
    }

    func validate(_ generation: UInt64) throws {
        guard lock.withLock({ revision == generation }) else { throw CancellationError() }
    }

    @discardableResult func invalidate() -> UInt64 {
        lock.withLock {
            revision &+= 1
            entries.removeAll()
            order.removeAll()
            return revision
        }
    }
}

enum SAMRuntime {
    static func load(_ name: String) throws -> (environment: ORTEnv, session: ORTSession) {
        guard let url = Bundle.main.url(forResource: name, withExtension: "onnx") else {
            throw ProjectError.missingModel
        }
        let environment = try ORTEnv(loggingLevel: .warning)
        let options = try ORTSessionOptions()
        try options.setIntraOpNumThreads(2)
        try options.setGraphOptimizationLevel(.all)
        try options.addConfigEntry(withKey: "session.intra_op.allow_spinning", value: "0")
        try options.addConfigEntry(withKey: "session.inter_op.allow_spinning", value: "0")
        try options.addConfigEntry(withKey: "session.enable_cpu_mem_arena", value: "0")
        let session = try ORTSession(env: environment, modelPath: url.path, sessionOptions: options)
        return (environment, session)
    }
}

/// Speculative inference yields to battery life and thermal headroom; explicit user edits remain available.
enum DetectionPreloading {
    static var isAllowed: Bool {
        !ProcessInfo.processInfo.isLowPowerModeEnabled && ProcessInfo.processInfo.thermalState == .nominal
    }
}
