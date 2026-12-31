// swift-tools-version: 6.2
// A logic package (docs/ios/workplan/05-testing.md, section 2): it builds
// for macOS and iOS, imports no UI or Apple service framework, and is held
// to the bar (D-258).
// Logging a run: how far, the kit, the verdict (design 432).
import PackageDescription

let strict: [SwiftSetting] = [
  .swiftLanguageMode(.v6),
  .treatAllWarnings(as: .error),
  .strictMemorySafety(),
  .enableUpcomingFeature("ExistentialAny"),
  .enableUpcomingFeature("InternalImportsByDefault"),
  .enableUpcomingFeature("MemberImportVisibility"),
  .enableUpcomingFeature("NonisolatedNonsendingByDefault"),
  .enableUpcomingFeature("InferIsolatedConformances")
]

let package = Package(
  name: "Log",
  platforms: [.iOS(.v26), .macOS(.v26)],
  products: [.library(name: "Log", targets: ["Log"])],
  dependencies: [
    .package(path: "../../DialedAPI"),
    .package(path: "../../DialedDesignCore"),
    .package(path: "../../DialedDomain"),
    .package(path: "../../DialedPlatform"),
    .package(path: "../../DialedRunStore"),
    .package(path: "../../DialedTestSupport")
  ],
  targets: [
    .target(
      name: "Log",
      dependencies: [
        .product(name: "DialedAPI", package: "DialedAPI"),
        .product(name: "DialedDesignCore", package: "DialedDesignCore"),
        .product(name: "DialedDomain", package: "DialedDomain"),
        .product(name: "DialedPlatform", package: "DialedPlatform"),
        .product(name: "DialedRunStore", package: "DialedRunStore")
      ],
      swiftSettings: strict
    ),
    .testTarget(
      name: "LogTests",
      dependencies: [
        "Log",
        .product(name: "DialedAPI", package: "DialedAPI"),
        .product(name: "DialedDesignCore", package: "DialedDesignCore"),
        .product(name: "DialedDomain", package: "DialedDomain"),
        .product(name: "DialedPlatform", package: "DialedPlatform"),
        .product(name: "DialedRunStore", package: "DialedRunStore"),
        .product(name: "DialedTestSupport", package: "DialedTestSupport")
      ],
      swiftSettings: strict
    )
  ]
)
