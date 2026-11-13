import TipKit
import XCTest

@testable import SelfieMirror

final class SettingsTests: XCTestCase {
    @MainActor func testAutomaticFittingDefaultsOnAndPersistsBothStates() throws {
        let name = "SelfieMirror.PhotoEditPreferencesTests.\(UUID().uuidString)"
        let defaults = try XCTUnwrap(UserDefaults(suiteName: name))
        defer { defaults.removePersistentDomain(forName: name) }
        let preferences = PhotoEditPreferences(defaults: defaults)
        XCTAssertTrue(preferences.autoFitOnRelease)
        preferences.autoFitOnRelease = false
        XCTAssertFalse(PhotoEditPreferences(defaults: defaults).autoFitOnRelease)
        preferences.autoFitOnRelease = true
        XCTAssertTrue(PhotoEditPreferences(defaults: defaults).autoFitOnRelease)
    }

    @MainActor func testTipReplayPersistsAndRearmsAllThreeContexts() throws {
        let name = "SelfieMirror.GuidanceTests.\(UUID().uuidString)"
        let defaults = try XCTUnwrap(UserDefaults(suiteName: name))
        defer { defaults.removePersistentDomain(forName: name) }
        let preferences = GuidancePreferences(defaults: defaults)
        let original = [MirrorOutlineTip().id, VideoAlignmentTip().id, PhotoOrderTip().id]
        preferences.replay()
        let generation = preferences.generation
        XCTAssertFalse(generation.isEmpty)
        let restored = GuidancePreferences(defaults: defaults)
        XCTAssertEqual(restored.generation, generation)
        let replayed = [
            MirrorOutlineTip(generation: generation).id, VideoAlignmentTip(generation: generation).id,
            PhotoOrderTip(generation: generation).id,
        ]
        XCTAssertEqual(Set(original).intersection(replayed).count, 0)
        preferences.replay()
        XCTAssertNotEqual(preferences.generation, generation)
    }

    func testSupportDraftUsesConfiguredContactAndKeepsDeviceDetailsScopedToHelp() throws {
        let feedback = SupportDraft(kind: .feedback, systemVersion: "27.0")
        let help = SupportDraft(kind: .help, systemVersion: "27.0")
        let components = try XCTUnwrap(URLComponents(url: XCTUnwrap(help.mailURL), resolvingAgainstBaseURL: false))
        XCTAssertEqual(components.path, AppConfig.supportEmail)
        XCTAssertEqual(components.queryItems?.first(where: { $0.name == "subject" })?.value, "SelfieMirror Support")
        XCTAssertTrue(help.body.contains("iOS 27.0"))
        XCTAssertFalse(feedback.body.contains("27.0"))
        XCTAssertEqual(components.queryItems?.first(where: { $0.name == "body" })?.value, help.body)
    }
}
