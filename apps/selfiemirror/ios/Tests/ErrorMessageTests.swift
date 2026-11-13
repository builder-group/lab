import Darwin
import Photos
import XCTest

@testable import SelfieMirror

final class ErrorMessageTests: XCTestCase {
    func testStorageErrorsIncludeRecoveryAcrossFrameworksAndWrappedFailures() {
        let errors: [any Error] = [
            CocoaError(.fileWriteOutOfSpace),
            NSError(domain: NSPOSIXErrorDomain, code: Int(ENOSPC)),
            NSError(domain: PHPhotosErrorDomain, code: PHPhotosError.Code.notEnoughSpace.rawValue),
            NSError(
                domain: "Export", code: 1,
                userInfo: [NSUnderlyingErrorKey: CocoaError(.fileWriteOutOfSpace)]),
        ]
        for error in errors {
            XCTAssertEqual(
                AppErrorMessage.message(for: error, fallback: "Try again."),
                "Not enough iPhone storage. Free up some space, then try again.")
        }
    }

    func testNetworkAndUnreadablePhotoFailuresOfferDifferentRecovery() {
        for error in [
            URLError(.notConnectedToInternet) as NSError,
            NSError(domain: PHPhotosErrorDomain, code: PHPhotosError.Code.networkAccessRequired.rawValue),
        ] {
            XCTAssertEqual(
                AppErrorMessage.message(for: error, fallback: "Couldn’t add photos."),
                "Check your internet connection, then try again.")
        }
        XCTAssertEqual(
            AppErrorMessage.message(for: ProjectError.unreadablePhoto, fallback: "Couldn’t add photos."),
            "This photo couldn’t be opened. Try choosing it again.")
    }

    func testUnknownSystemErrorsUseTheContextualFallback() {
        let error = NSError(domain: "Export", code: 1, userInfo: [NSLocalizedDescriptionKey: "Technical details"])
        XCTAssertEqual(
            AppErrorMessage.message(for: error, fallback: "Couldn’t save the video. Try again."),
            "Couldn’t save the video. Try again.")
        XCTAssertEqual(
            AppErrorMessage.message(for: StorageError.deleted, fallback: "Try again."),
            "This project was deleted. Its latest changes couldn’t be saved.")
    }
}
