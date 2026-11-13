import Foundation

actor ProjectStorage {
    nonisolated let root: URL
    private(set) var listWarnings: [String] = []
    private var deleted: Set<UUID> = []

    init(
        root: URL = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
            .appendingPathComponent("SelfieMirror/projects", isDirectory: true)
    ) {
        self.root = root
    }

    nonisolated func directory(for id: UUID) -> URL { root.appendingPathComponent(id.uuidString, isDirectory: true) }

    func read(_ id: UUID) throws -> ProjectDocument {
        let url = directory(for: id).appendingPathComponent("project.json")
        do {
            let document = try JSONDecoder().decode(ProjectDocument.self, from: Data(contentsOf: url))
            guard document.id == id, document.version == 1, valid(document) else { throw ProjectError.invalidDraft }
            return document
        } catch {
            throw StorageError.unreadable(id, error.localizedDescription)
        }
    }

    func list() throws -> [ProjectSummary] {
        listWarnings = []
        guard FileManager.default.fileExists(atPath: root.path) else { return [] }
        let folders = try FileManager.default.contentsOfDirectory(
            at: root, includingPropertiesForKeys: [.isDirectoryKey], options: .skipsHiddenFiles)
        var summaries: [ProjectSummary] = []
        for folder in folders {
            guard let id = UUID(uuidString: folder.lastPathComponent) else { continue }
            do { summaries.append(ProjectSummary(try read(id))) } catch {
                listWarnings.append(error.localizedDescription)
            }
        }
        return summaries.sorted { $0.modifiedAt > $1.modifiedAt }
    }

    func write(_ document: ProjectDocument) throws {
        guard !deleted.contains(document.id) else { throw StorageError.deleted }
        guard document.version == 1, valid(document) else { throw ProjectError.invalidDraft }
        let folder = directory(for: document.id)
        let url = folder.appendingPathComponent("project.json")
        // Refuse to overwrite an unreadable manifest with an in-memory replacement
        if FileManager.default.fileExists(atPath: url.path) {
            let existing = try read(document.id)
            // A cancelled debounced save may reach the actor after a newer flush
            if existing.modifiedAt > document.modifiedAt { return }
        }
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        try JSONEncoder().encode(document).write(to: url, options: .atomic)
    }

    func remove(_ id: UUID) throws {
        let folder = directory(for: id)
        guard FileManager.default.fileExists(atPath: folder.path) else {
            deleted.insert(id)
            return
        }
        try FileManager.default.removeItem(at: folder)
        deleted.insert(id)
    }

    private func valid(_ document: ProjectDocument) -> Bool {
        func safeName(_ name: String) -> Bool {
            !name.isEmpty && name != "." && name != ".." && !name.contains("/") && !name.contains("\\")
        }
        let photos = document.photos + document.pendingPhotos
        let validPendingIndex =
            document.pendingPhotos.isEmpty
            ? document.pendingIndex == 0 : document.pendingPhotos.indices.contains(document.pendingIndex)
        return document.secondsPerPhoto.isFinite && (0.2...2).contains(document.secondsPerPhoto)
            && [document.target.x, document.target.y, document.target.radius].allSatisfy(\.isFinite)
            && document.target.radius > 0 && photos.count <= 30 && validPendingIndex
            && Set(photos.map(\.id)).count == photos.count
            && photos.allSatisfy { photo in
                safeName(photo.filename) && (photo.originalFilename.map(safeName) ?? true)
                    && photo.width.isFinite && photo.height.isFinite && photo.width > 0 && photo.height > 0
                    && [photo.circle.x, photo.circle.y, photo.circle.radius, photo.rotation].allSatisfy(\.isFinite)
                    && photo.circle.radius > 0 && photo.crop == photo.crop.clamped
            }
    }
}

enum StorageError: LocalizedError {
    case unreadable(UUID, String)
    case deleted
    var errorDescription: String? {
        switch self {
        case .unreadable:
            return "This project couldn’t be opened. Its saved files haven’t been changed."
        case .deleted: return "This project was deleted. Its latest changes couldn’t be saved."
        }
    }
}
