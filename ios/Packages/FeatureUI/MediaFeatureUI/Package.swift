// swift-tools-version: 6.2
// An iOS-only package (docs/ios/workplan/05-testing.md, section 2): it is
// tested through xcodebuild and exempt from the mutation bar under
// docs/ios/workplan/04-swift-gates.md's rule. It names iOS alone, so the
// Swift pack builds it for iOS, and `swift test`, Periphery and mutation
// testing leave it out.
// The photo step's views; each binds a model from Features/Media.
import PackageDescription

let strict: [SwiftSetting] = [
  .swiftLanguageMode(.v6),
  .treatAllWarnings(as: .error),
  .strictMemorySafety(),
  .defaultIsolation(MainActor.self),
  .enableUpcomingFeature("ExistentialAny"),
  .enableUpcomingFeature("InternalImportsByDefault"),
  .enableUpcomingFeature("MemberImportVisibility"),
  .enableUpcomingFeature("NonisolatedNonsendingByDefault"),
  .enableUpcomingFeature("InferIsolatedConformances")
]

let package = Package(
  name: "MediaFeatureUI",
  platforms: [.iOS(.v26)],
  products: [.library(name: "MediaFeatureUI", targets: ["MediaFeatureUI"])],
  dependencies: [
    .package(path: "../../DialedDesignCore"),
    .package(path: "../../DialedDesignSystem"),
    .package(path: "../../DialedDomain"),
    .package(path: "../../Features/Media")
  ],
  targets: [
    .target(
      name: "MediaFeatureUI",
      dependencies: [
        .product(name: "DialedDesignCore", package: "DialedDesignCore"),
        .product(name: "DialedDesignSystem", package: "DialedDesignSystem"),
        .product(name: "DialedDomain", package: "DialedDomain"),
        .product(name: "Media", package: "Media")
      ],
      swiftSettings: strict
    )
  ]
)
