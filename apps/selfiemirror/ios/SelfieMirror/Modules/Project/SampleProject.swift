import Foundation

enum SampleProject {
    static func create(in storage: ProjectStorage) async throws -> ProjectDocument {
        var document = ProjectDocument(title: "Travel example")
        let repository = PhotoRepository(
            directory: storage.directory(for: document.id).appendingPathComponent("photos"))
        let samples: [(resource: String, name: String)] = [
            ("travel-01-waterfall", "Waterfall"),
            ("travel-02-landmark", "Landmark"),
            ("travel-03-overlook", "Overlook"),
            ("travel-04-garden", "Garden"),
        ]
        do {
            try await storage.write(document)
            for sample in samples {
                try Task.checkCancellation()
                guard let url = Bundle.main.url(forResource: sample.resource, withExtension: "png") else {
                    throw ProjectError.unreadablePhoto
                }
                let photo = try await repository.importPhoto(data: Data(contentsOf: url), name: sample.name)
                document.pendingPhotos.append(photo)
            }
            try Task.checkCancellation()
            try await storage.write(document)
            return document
        } catch {
            try? await storage.remove(document.id)
            throw error
        }
    }
}
