import Darwin
import Foundation
import Photos

enum AppErrorMessage {
    static func message(for error: any Error, fallback: String) -> String {
        var cause: NSError? = error as NSError
        for _ in 0..<8 {
            guard let current = cause else { break }
            if (current.domain == NSCocoaErrorDomain && current.code == CocoaError.fileWriteOutOfSpace.rawValue)
                || (current.domain == NSPOSIXErrorDomain && current.code == Int(ENOSPC))
                || (current.domain == PHPhotosErrorDomain && current.code == PHPhotosError.Code.notEnoughSpace.rawValue)
            {
                return "Not enough iPhone storage. Free up some space, then try again."
            }
            if (current.domain == NSURLErrorDomain
                && [
                    URLError.notConnectedToInternet.rawValue, URLError.networkConnectionLost.rawValue,
                    URLError.timedOut.rawValue,
                ].contains(current.code))
                || (current.domain == PHPhotosErrorDomain
                    && [PHPhotosError.Code.networkAccessRequired.rawValue, PHPhotosError.Code.networkError.rawValue]
                        .contains(current.code))
            {
                return "Check your internet connection, then try again."
            }
            cause = current.userInfo[NSUnderlyingErrorKey] as? NSError
        }
        return (error as? ProjectError)?.errorDescription
            ?? (error as? StorageError)?.errorDescription
            ?? (error as? ExportError)?.errorDescription
            ?? fallback
    }
}
