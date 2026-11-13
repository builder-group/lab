import Foundation
import Observation

@Observable @MainActor
final class ProjectLibrary {
    private(set) var summaries: [ProjectSummary] = []
    private(set) var loading = false
    var error: String?
    private(set) var errorTitle = "Couldn’t Load Projects"
    let storage: ProjectStorage

    init(storage: ProjectStorage = ProjectStorage()) { self.storage = storage }

    func load() async { await refresh() }

    func refresh() async {
        guard !loading else { return }
        loading = true
        defer { loading = false }
        do {
            summaries = try await storage.list()
            let warnings = await storage.listWarnings
            errorTitle = "Couldn’t Open Some Projects"
            error = warnings.isEmpty ? nil : warnings.joined(separator: "\n")
        } catch {
            errorTitle = "Couldn’t Load Projects"
            self.error = AppErrorMessage.message(
                for: error, fallback: "Try reopening SelfieMirror.")
        }
    }

    func create(title: String? = nil) async -> ProjectDocument? {
        var document = ProjectDocument()
        if let title, !title.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
            document.title = title.trimmingCharacters(in: .whitespacesAndNewlines)
        } else {
            let names = Set(summaries.map(\.title))
            var number = 1
            while names.contains("Project \(number)") { number += 1 }
            document.title = "Project \(number)"
        }
        do {
            try await storage.write(document)
            summaries.insert(ProjectSummary(document), at: 0)
            return document
        } catch {
            errorTitle = "Couldn’t Create Project"
            self.error = AppErrorMessage.message(for: error, fallback: "Try again.")
            return nil
        }
    }

    func createSample() async -> ProjectDocument? {
        do {
            let document = try await SampleProject.create(in: storage)
            summaries.insert(ProjectSummary(document), at: 0)
            return document
        } catch {
            errorTitle = "Couldn’t Open Sample Photos"
            self.error = AppErrorMessage.message(for: error, fallback: "Try again.")
            return nil
        }
    }

    func open(_ id: UUID) async -> ProjectDocument? {
        do { return try await storage.read(id) } catch {
            errorTitle = "Couldn’t Open Project"
            self.error = AppErrorMessage.message(for: error, fallback: "Try again.")
            return nil
        }
    }

    func rename(_ id: UUID, to title: String) async {
        let title = title.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !title.isEmpty else { return }
        do {
            var document = try await storage.read(id)
            guard document.title != title else { return }
            document.title = title
            document.modifiedAt = max(Date(), document.modifiedAt.addingTimeInterval(0.000001))
            try await storage.write(document)
            await refresh()
        } catch {
            errorTitle = "Couldn’t Rename Project"
            self.error = AppErrorMessage.message(for: error, fallback: "Try again.")
        }
    }

    @discardableResult func delete(_ id: UUID) async -> Bool {
        do {
            try await storage.remove(id)
            summaries.removeAll { $0.id == id }
            return true
        } catch {
            errorTitle = "Couldn’t Delete Project"
            self.error = AppErrorMessage.message(for: error, fallback: "Try again.")
            return false
        }
    }
}
