import Foundation
import Observation

@Observable @MainActor
final class GuidancePreferences {
    private(set) var generation: String
    @ObservationIgnored private let defaults: UserDefaults
    private static let key = "guidance-generation"

    init(defaults: UserDefaults = .standard) {
        self.defaults = defaults
        generation = defaults.string(forKey: Self.key) ?? ""
    }

    func replay() {
        generation = UUID().uuidString
        defaults.set(generation, forKey: Self.key)
    }
}
