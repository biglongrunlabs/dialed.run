#if DEBUG
  import DialedAPI
  import DialedDomain
  import Foundation
  import Log

  extension StubScenario {
    /// The run a scenario about logging starts at.
    var run: (any RunBeingLogged)? {
      switch self {
      case .logNoDistance: PretendRun(id: nil)
      case .logEmptyCloset, .logKit, .logKitNoSuggestion, .logKitUnconfirmed,
           .logKitWaitingForWeather, .logOffline, .logPhotoNewTerms, .logPhotoOffline,
           .logPhotoOfflineLate, .logPhotoTooBig, .logRefused, .logSavesOffline: PretendRun(id: "R1")
      case .logVerdict, .logVerdictUnconfirmed: PretendRun(id: "R1", kitID: "K1")
      default: nil
      }
    }
  }

  /// What the server says while a run is logged.
  extension StubServices {
    private static let conditions = RunConditions(
      temperature: .init(celsius: 5), feelsLike: .init(celsius: 2.2), sky: .damp,
      coldest: .init(celsius: 1), warmest: .init(celsius: 4), isProviders: true
    )
    private static let day = RunDay(
      startedAt: Date(timeIntervalSince1970: 1_788_001_440), observedZone: "America/Chicago",
      runnerZone: nil
    )
    private static let closetGroups = [
      KitGroup(name: "tops", pieces: [
        option("1", "Rover Half-zip", "Janji", "Half-zip"),
        option("2", "Merino Tee", "Smartwool", "Tee"),
        option("5", "Singlet", nil, "Singlet", isMatch: false)
      ]),
      KitGroup(name: "bottoms", pieces: [option("6", "Session Shorts", "Tracksmith", "Shorts")]),
      KitGroup(name: "outer", pieces: [
        option("3", "Houdini Jacket", "Patagonia", "Jacket", isMatch: false)
      ]),
      KitGroup(name: "hands_head", pieces: [option("7", "Power Gloves", nil, "Gloves")]),
      KitGroup(name: "shoes", pieces: [option("4", "Pegasus 41", "Nike", "Shoes")])
    ]

    private static func option(
      _ id: String, _ name: String, _ brand: String?, _ kind: String, isMatch: Bool = true
    ) -> KitOption {
      KitOption(id: id, name: name, brand: brand, kind: kind, isMatch: isMatch, photo: nil)
    }

    func kitOptions(for _: String) async throws -> KitOptions {
      switch scenario {
      case .logOffline: throw APIFailure.unreachable
      case .logRefused: throw refusal("NOT_FOUND")
      default: break
      }
      let isPending = scenario == .logKitWaitingForWeather
      return KitOptions(
        distance: .init(metres: 9978), conditions: isPending ? nil : Self.conditions,
        isWeatherPending: isPending, kitID: nil, audience: .runners,
        groups: scenario == .logEmptyCloset ? [] : Self.closetGroups
      )
    }

    func suggestedKit(for _: String) async throws -> SuggestedKit? {
      switch scenario {
      case .logEmptyCloset, .logKitNoSuggestion: nil
      default: SuggestedKit(pieceIDs: ["1", "6", "7"], day: Self.day, conditions: Self.conditions)
      }
    }

    func attachKit(_: KitToSend, to _: String, key _: String) async throws -> String {
      if scenario == .logSavesOffline {
        throw APIFailure.unreachable
      }
      return "K1"
    }

    func changeKit(_: String, to _: KitToSend, revision _: Int) async throws {}

    func kit(_ id: String) async throws -> Kit {
      Kit(
        id: id, day: Self.day, distance: .init(metres: 9978), conditions: Self.conditions,
        pieces: [
          KitPiece(id: "1", name: "Rover Half-zip", category: "top", layer: "mid"),
          KitPiece(id: "6", name: "Session Shorts", category: "bottom", layer: nil),
          KitPiece(id: "7", name: "Power Gloves", category: "gloves", layer: nil)
        ],
        answer: KitAnswer(audience: .runners), watchRating: nil, revision: 0
      )
    }

    func submitVerdict(_: VerdictToSend, on _: String) async throws {}

    func record(of _: String, in _: Band) async throws -> BandRecord {
      BandRecord(
        pieces: [
          "1": .init(runs: 9, dialed: 8, colder: 1, warmer: 0),
          "7": .init(runs: 4, dialed: 1, colder: 3, warmer: 0)
        ],
        tags: [.handsCold: 3]
      )
    }

    func verdicts(in _: Band, except _: String) async throws -> [Verdict: Int] {
      [.bitCold: 2, .dialed: 5, .bitWarm: 1]
    }

    func wear(of _: String, in _: Band) async throws -> BandWear {
      BandWear(worn: 9, total: 10)
    }

    func countsInTotals() async throws -> Bool {
      true
    }

    func account() async throws -> Account {
      Account(
        id: "stub", email: "runner@example.com",
        isEmailConfirmed: ![.logKitUnconfirmed, .logVerdictUnconfirmed].contains(scenario)
      )
    }
  }
#endif
