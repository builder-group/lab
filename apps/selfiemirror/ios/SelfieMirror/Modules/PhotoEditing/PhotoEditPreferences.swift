import Foundation
import Observation

@Observable @MainActor
final class PhotoEditPreferences {
    var autoFitOnRelease: Bool {
        didSet { defaults.set(autoFitOnRelease, forKey: Self.autoFitKey) }
    }
    @ObservationIgnored private let defaults: UserDefaults
    private static let autoFitKey = "auto-fit-on-release"

    init(defaults: UserDefaults = .standard) {
        self.defaults = defaults
        autoFitOnRelease = defaults.object(forKey: Self.autoFitKey) as? Bool ?? true
    }
}
