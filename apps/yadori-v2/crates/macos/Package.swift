// swift-tools-version: 6.1

import Foundation
import PackageDescription

let package = Package(
    name: "yadori-v2-macos",
    platforms: [
        .macOS(.v12)
    ],
    products: [
        .library(
            name: "yadori-v2-macos",
            type: .static,
            targets: ["yadori-v2-macos"]
        )
    ],
    dependencies: [
        .package(
            url: "https://github.com/brendonovich/swift-rs",
            from: "1.0.9"
        )
    ],
    targets: [
        .target(
            name: "yadori-v2-macos",
            dependencies: [
                .product(name: "SwiftRs", package: "swift-rs")
            ],
            path: "src-swift",
            swiftSettings: ProcessInfo.processInfo.environment["APP_STORE"]
                != nil ? [.define("APP_STORE")] : []
        )
    ]
)
