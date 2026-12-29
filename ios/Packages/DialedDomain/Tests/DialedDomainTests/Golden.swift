import DialedDomain
import Foundation
import Testing

/// The web's answers, one file a subject (design 381). A field here is a
/// group of vectors, and `GoldenFilesTests` fails on a group with no field.
struct Golden<File: Decodable> {
  let file: File
  let groups: Set<String>

  init(_ name: String) throws {
    let url = try #require(
      Bundle.module.url(forResource: name, withExtension: "json", subdirectory: "Golden")
    )
    let data = try Data(contentsOf: url)
    file = try JSONDecoder().decode(File.self, from: data)
    let json = try JSONSerialization.jsonObject(with: data)
    groups = try Set(#require(json as? [String: Any]).keys)
  }

  /// The groups this file's type reads.
  var read: Set<String> {
    Set(Mirror(reflecting: file).children.compactMap(\.label))
  }
}

extension Audience: Decodable {}
extension WritableAudience: Decodable {}

struct MeasuresFile: Decodable {
  struct DistanceLabel: Decodable { let distanceM: Double, unit: DistanceUnit, out: String }
  struct DistanceForms: Decodable { let distanceM: Double, unit: DistanceUnit, shown: String, said: String }
  struct WindLabel: Decodable { let windKph: Double, unit: DistanceUnit, out: String }
  struct Duration: Decodable { let durationS: Int, out: String }
  struct PaceLabel: Decodable { let durationS: Int, distanceM: Double, unit: DistanceUnit, out: String? }
  struct PaceForms: Decodable {
    let durationS: Int, distanceM: Double, unit: DistanceUnit, shown: String?, said: String?
  }

  struct TypedDistance: Decodable { let typed: String, unit: DistanceUnit, out: Double? }
  struct PaceUnit: Decodable { let unit: DistanceUnit, shown: String, said: String }

  let formatDistance: [DistanceLabel]
  let distanceForms: [DistanceForms]
  let wholeDistanceForms: [DistanceForms]
  let formatWind: [WindLabel]
  let formatDuration: [Duration]
  let spokenDuration: [Duration]
  let formatPace: [PaceLabel]
  let paceForms: [PaceForms]
  let paceUnit: [PaceUnit]
  let typedDistance: [TypedDistance]
}

struct ClosetFile: Decodable {
  struct TypeWord: Decodable { let type: String, out: String }
  struct CategoryWord: Decodable { let category: String, out: String }
  struct Group: Decodable { let group: String }
  struct Kind: Decodable { let category: String, type: String?, shown: String, said: String }
  struct Said: Decodable { let shown: String, said: String }
  struct Domain: Decodable { let link: String, out: String? }
  struct Coverage: Decodable { let judged: Int, out: String }
  struct Overlap: Decodable {
    let lowC: Double?, highC: Double?, fromC: Double?, toC: Double?, out: Bool
  }

  /// One of the pieces that are in view together, and its badge.
  struct Badge: Decodable {
    let view: String, id: String, retired: Bool, judged: Int, dialed: Int, warm: Int, cold: Int
    let out: String?
  }

  struct Dialed: Decodable { let id: String, retired: Bool, judged: Int, dialed: Int }

  let typeWords: [TypeWord]
  let categoryWords: [CategoryWord]
  let groups: [Group]
  let kinds: [Kind]
  let saidWords: [Said]
  let linkDomains: [Domain]
  let coverage: [Coverage]
  let overlaps: [Overlap]
  let mostDialed: [Dialed]
  let badges: [Badge]
}

struct FeedFile: Decodable {
  struct Posted: Decodable {
    let epochSeconds: Double, nowEpochSeconds: Double, timeZone: String, shown: String, said: String
  }

  struct Range: Decodable { let minC: Double, maxC: Double, unit: TempUnit, shown: String, said: String }
  struct Precip: Decodable { let precip: String, out: String }

  let postedLabel: [Posted]
  let rangeForms: [Range]
  let precipWords: [Precip]
}

struct ConditionsFile: Decodable {
  struct Words: Decodable {
    let feelsC: Double, minC: Double, maxC: Double, precip: String, unit: TempUnit
    let matched: String, feels: String, sameSaid: String, sameInWindowSaid: String
  }

  struct Share: Decodable { let share: String, out: String }
  struct Group: Decodable { let group: String, out: String }
  struct Place: Decodable { let address: String, out: String }

  let words: [Words]
  let shareWords: [Share]
  let groupLabels: [Group]
  let placeNames: [Place]
}

struct TemperatureFile: Decodable {
  struct WorksAtForms: Decodable {
    let lowC: Double?, highC: Double?, unit: TempUnit, shown: String?, said: String?
  }

  let worksAtForms: [WorksAtForms]
  struct Label: Decodable { let tempC: Double, unit: TempUnit, out: String }
  struct Whole: Decodable { let tempC: Double, unit: TempUnit, out: Int }
  struct Typed: Decodable { let value: Double, unit: TempUnit, out: Double }
  struct BandLabel: Decodable { let floorC: Double, unit: TempUnit, out: String }
  struct BandForms: Decodable { let floorC: Double, unit: TempUnit, shown: String, said: String }
  struct Floor: Decodable { let tempC: Double, out: Int }
  struct Middle: Decodable { let floorC: Double, out: Double }
  struct Stored: Decodable { let storedC: Double, out: Int }
  struct Offset: Decodable { let level: Int, unit: TempUnit, out: String }

  let formatTemp: [Label]
  let tempInUnit: [Whole]
  let unitToC: [Typed]
  let bandLabel: [BandLabel]
  let bandForms: [BandForms]
  let bandFloorC: [Floor]
  let bandMiddleC: [Middle]
  let bandFloorOf: [Stored]
  let thermalOffsetLabel: [Offset]
  let thermalOffsetSaid: [Offset]
}

struct GarmentsFile: Decodable {
  struct Category: Decodable {
    let category: String, types: [String], attributes: [String], group: String, outerGroup: String
  }

  struct Estimate: Decodable {
    let category: String, layer: String?, weight: String?, windResistant: Bool
    let lowC: Double?, highC: Double?
  }

  struct Gender: Decodable { let name: String, out: String? }

  let categories: [Category]
  let estimates: [Estimate]
  let genders: [Gender]
}

struct DaysFile: Decodable {
  struct Label: Decodable { let epochSeconds: Double, timeZone: String, out: String }
  struct Zone: Decodable { let observed: String?, runner: String?, out: String? }
  struct Day: Decodable { let epochSeconds: Double, observed: String?, runner: String?, out: String }

  let dayLabel: [Label]
  let monthDayLabel: [Label]
  let proseDayLabel: [Label]
  let clockLabel: [Label]
  let runZoneOf: [Zone]
  let runDayOf: [Day]
}

struct AudienceFile: Decodable {
  struct Row: Decodable { let stored: Audience, writable: WritableAudience, word: String, seenByStrangers: Bool }

  let audiences: [Row]
}

struct VerdictsFile: Decodable {
  struct Row: Decodable { let value: Int, token: String, label: String, fill: String, onFill: String, text: String }

  let verdictScale: [Row]
}

struct PhotoFile: Decodable {
  struct Size: Decodable {
    let width: Int, height: Int
    var size: PhotoSize {
      PhotoSize(width: width, height: height)
    }
  }

  struct Region: Decodable {
    let region: PhotoRegion

    init(from decoder: any Decoder) throws {
      let sides = try [String: Double](from: decoder)
      region = try PhotoRegion(
        left: #require(sides["x"]), top: #require(sides["y"]),
        width: #require(sides["width"]), height: #require(sides["height"])
      )
    }
  }

  /// Where a tap was.
  struct Point: Decodable {
    let left: Double, top: Double
  }

  struct Mark: Decodable {
    let region: Region, source: BlurMark.Source
    var mark: BlurMark {
      BlurMark(region.region, source)
    }
  }

  struct Fit: Decodable { let photo: Size, out: Size }
  struct Pad: Decodable { let box: Region, out: Region }
  struct Clamp: Decodable { let photo: Size, box: Region, out: Region? }
  struct TapRegion: Decodable { let photo: Size, point: Point, out: Region }
  struct Tap: Decodable { let photo: Size, before: [Mark], point: Point, out: [Mark] }
  struct Cell: Decodable { let photo: Size, index: Int, region: Region }
  struct Press: Decodable {
    let photo: Size, before: [Mark], index: Int, isCovered: Bool, out: [Mark]
  }

  struct Blocks: Decodable {
    let photo: Size, box: Region, source: String, out: Region?, columns: Int?, rows: Int?
  }

  let fitWithin: [Fit]
  let padded: [Pad]
  let clamped: [Clamp]
  let tapRegion: [TapRegion]
  let afterTap: [Tap]
  let cells: [Cell]
  let afterCell: [Press]
  let coveredBlocks: [Blocks]
}

extension BlurMark.Source: Decodable {}

struct KitFile: Decodable {
  struct SkyRow: Decodable { let precipMm: Double, out: String }
  struct Reading: Decodable { let tempC: Double, unit: TempUnit, shown: String, said: String }
  struct Matched: Decodable { let feelsLikeC: Double, unit: TempUnit, shown: String, said: String }
  struct Judged: Decodable { let verdict: Int, out: Int }
  struct Tag: Decodable { let tag: String }

  struct Piece: Decodable { let itemId: String, name: String, category: String, layer: String? }
  struct Record: Decodable { let total: Int, dialed: Int, colder: Int, warmer: Int }
  struct Drawn: Decodable {
    let pieceId: String?, flag: String?, tag: String?, words: String
  }

  struct ChipCase: Decodable {
    let verdict: Int?
    let kit: [Piece]
    let records: [String: Record]
    let tagUse: [String: Int]
    let chosenFlags: [String: String]
    let chosenTags: [String]
    let out: [Drawn]
  }

  let sky: [SkyRow]
  let reading: [Reading]
  let matched: [Matched]
  let judgedBand: [Judged]
  let tags: [Tag]
  let chips: [ChipCase]
}
