import DialedAPI
import DialedDebugHooks
import DialedDomain
import DialedMedia
import DialedOutbox
import DialedPlatform
import Foundation

/// The server's part, over the real API: what each screen asks for, as one
/// call of the client.
struct LiveServices: AppServices {
  let client: DialedClient

  func signIn(email: String, password: String) async throws -> Account {
    try await client.signIn(email: email, password: password)
  }

  func signOut() async throws {
    try await client.signOut()
  }

  func accountGate() async throws -> AccountGate {
    try await client.accountGate()
  }

  func needsOnboarding() async throws -> Bool {
    try await client.needsOnboarding()
  }

  func oldestVersion() async throws -> String? {
    try await client.oldestVersion()
  }

  func runner() async throws -> String {
    try await client.account().id
  }

  func closet() async throws -> [ClosetPiece] {
    try await client.closet()
  }

  func feed(after cursor: String?) async throws -> FeedPage {
    try await client.feed(after: cursor)
  }

  func entry(_ id: String) async throws -> Entry {
    try await client.entry(id)
  }

  func feedPlace() async throws -> FeedPlace {
    try await client.feedPlace()
  }

  func wornNow(at spot: Spot) async throws -> WornNow? {
    try await client.wornNow(at: spot)
  }

  func savedWornNow() async throws -> WornNow? {
    try await client.savedWornNow()
  }

  func units() async throws -> Units {
    try await client.units()
  }

  func piece(_ id: String) async throws -> PieceDetail {
    try await client.piece(id)
  }

  func startLinkRead(_ link: String) async throws -> LinkRead {
    try await client.startLinkRead(link)
  }

  func linkRead(_ id: String) async throws -> LinkRead {
    try await client.linkRead(id)
  }

  func addPiece(_ piece: NewPiece, key: String) async throws -> String {
    try await client.addPiece(piece, key: key)
  }

  func kitOptions(for runID: String) async throws -> KitOptions {
    try await client.kitOptions(for: runID)
  }

  func suggestedKit(for runID: String) async throws -> SuggestedKit? {
    try await client.suggestedKit(for: runID)
  }

  func attachKit(_ kit: KitToSend, to runID: String, key: String) async throws -> String {
    try await client.attachKit(kit, to: runID, key: key)
  }

  func changeKit(_ id: String, to kit: KitToSend, revision: Int) async throws {
    try await client.changeKit(id, to: kit, revision: revision)
  }

  func kit(_ id: String) async throws -> Kit {
    try await client.kit(id)
  }

  func submitVerdict(_ verdict: VerdictToSend, on kitID: String) async throws {
    try await client.submitVerdict(verdict, on: kitID)
  }

  func record(of kitID: String, in band: Band) async throws -> BandRecord {
    try await client.record(of: kitID, in: band)
  }

  func verdicts(in band: Band, except kitID: String) async throws -> [Verdict: Int] {
    try await client.verdicts(in: band, except: kitID)
  }

  func wear(of pieceID: String, in band: Band) async throws -> BandWear {
    try await client.wear(of: pieceID, in: band)
  }

  func countsInTotals() async throws -> Bool {
    try await client.countsInTotals()
  }

  func account() async throws -> Account {
    try await client.account()
  }

  func call(_ ask: CallAsk) async throws -> CallAnswer {
    try await client.call(ask)
  }

  func send(_ photo: BlurredPhoto, to target: PhotoTarget, key: String) async throws {
    switch target {
    case let .piece(id): try await client.addPhoto(photo, toPiece: id, key: key)
    case let .kit(id): try await client.addPhoto(photo, toKit: id, key: key)
    }
  }

  func removePhoto(ofPiece id: String, version: String) async throws {
    try await client.removePhoto(ofPiece: id, version: version)
  }

  func bytes(of address: PhotoAddress) async throws -> Data {
    switch address {
    case let .piece(id, size, version):
      try await client.closetPhoto(
        of: id, DialedAPI.PhotoSize(rawValue: size.rawValue) ?? .card, version: version
      )
    case let .kit(id, photo): try await client.kitPhoto(photo, of: id)
    }
  }
}
