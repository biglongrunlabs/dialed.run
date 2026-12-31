// swift-tools-version: 6.2
// An iOS-only package (docs/ios/workplan/05-testing.md, section 2): it is
// tested through xcodebuild and exempt from the mutation bar under
// docs/ios/workplan/04-swift-gates.md's rule. It names iOS alone, so the
// Swift pack builds it for iOS, and `swift test`, Periphery and mutation
// testing leave it out.
// The one debug target: every file is wrapped in #if DEBUG.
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
  name: "DialedDebugHooks",
  platforms: [.iOS(.v26)],
  products: [.library(name: "DialedDebugHooks", targets: ["DialedDebugHooks"])],
  dependencies: [
    .package(path: "../Features/Auth"),
    .package(path: "../Features/Call"),
    .package(path: "../Features/Closet"),
    .package(path: "../DialedAPI"),
    .package(path: "../DialedAdapters"),
    .package(path: "../DialedClosetStore"),
    .package(path: "../DialedDesignCore"),
    .package(path: "../DialedDesignSystem"),
    .package(path: "../DialedDomain"),
    .package(path: "../DialedMedia"),
    .package(path: "../DialedOutbox"),
    .package(path: "../DialedPlatform"),
    .package(path: "../DialedRunStore"),
    .package(path: "../DialedTestSupport"),
    .package(path: "../Features/Feed"),
    .package(path: "../Features/Gates"),
    .package(path: "../Features/Log")
  ],
  targets: [
    .target(
      name: "DialedDebugHooks",
      dependencies: [
        .product(name: "Auth", package: "Auth"),
        .product(name: "Call", package: "Call"),
        .product(name: "Closet", package: "Closet"),
        .product(name: "DialedAPI", package: "DialedAPI"),
        .product(name: "DialedAdapters", package: "DialedAdapters"),
        .product(name: "DialedClosetStore", package: "DialedClosetStore"),
        .product(name: "DialedDesignCore", package: "DialedDesignCore"),
        .product(name: "DialedDesignSystem", package: "DialedDesignSystem"),
        .product(name: "DialedDomain", package: "DialedDomain"),
        .product(name: "DialedMedia", package: "DialedMedia"),
        .product(name: "DialedOutbox", package: "DialedOutbox"),
        .product(name: "DialedPlatform", package: "DialedPlatform"),
        .product(name: "DialedRunStore", package: "DialedRunStore"),
        .product(name: "DialedTestSupport", package: "DialedTestSupport"),
        .product(name: "Feed", package: "Feed"),
        .product(name: "Gates", package: "Gates"),
        .product(name: "Log", package: "Log")
      ],
      swiftSettings: strict
    )
  ]
)
