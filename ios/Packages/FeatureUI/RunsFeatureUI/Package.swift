// swift-tools-version: 6.2
// An iOS-only package (docs/ios/workplan/05-testing.md, section 2): it is
// tested through xcodebuild and exempt from the mutation bar under
// docs/ios/workplan/04-swift-gates.md's rule. It names iOS alone, so the
// Swift pack builds it for iOS, and `swift test`, Periphery and mutation
// testing leave it out.
// Log a run and the pages before Apple's questions; they bind Features/Runs.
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
  name: "RunsFeatureUI",
  platforms: [.iOS(.v26)],
  products: [.library(name: "RunsFeatureUI", targets: ["RunsFeatureUI"])],
  dependencies: [
    .package(path: "../../DialedDesignCore"),
    .package(path: "../../DialedDesignSystem"),
    .package(path: "../../DialedDomain"),
    .package(path: "../../Features/Runs")
  ],
  targets: [
    .target(
      name: "RunsFeatureUI",
      dependencies: [
        .product(name: "Runs", package: "Runs"),
        .product(name: "DialedDesignCore", package: "DialedDesignCore"),
        .product(name: "DialedDesignSystem", package: "DialedDesignSystem"),
        .product(name: "DialedDomain", package: "DialedDomain")
      ],
      swiftSettings: strict
    )
  ]
)
