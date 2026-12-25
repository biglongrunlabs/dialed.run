public import Feed
public import SwiftUI
import DialedDesignCore
import DialedDesignSystem
import DialedDomain

/// The Feed tab (iOS-2 item 8): the runs of everyone the runner follows.
public struct FeedView: View {
  @Environment(\.scenePhase) private var phase
  @State private var model: FeedModel
  /// The first run in view.
  @State private var topRun: String?
  private let entry: @MainActor (String) -> EntryModel

  /// It keeps the first model it is given for as long as it is on screen.
  /// `entry` makes the model of a run's own page, from the run's id.
  public init(model: FeedModel, entry: @escaping @MainActor (String) -> EntryModel) {
    _model = State(initialValue: model)
    self.entry = entry
  }

  public var body: some View {
    Screen(.feed, .tabRoot(Forms(CopyKey.feed(.title).text))) {
      if let notice = model.notice {
        StaleNotice(notice, age: nil, failures: model.failures, retry: reload)
      }
      if let words = model.readyToLog {
        ReadyRow(words, action: model.logWaitingRun)
      }
      switch model.content {
      case .loading:
        ForEach(0 ..< 2, id: \.self) { _ in PostSkeleton() }
      case .nothing:
        EmptyView()
      case let .nobody(followsSomeone):
        NobodyYet(followsSomeone: followsSomeone, findARunner: model.findARunner)
      case let .posts(tiles):
        WebLink(.feed(.findARunner), action: model.findARunner)
          .frame(maxWidth: .infinity, alignment: .trailing)
        Posts(tiles: tiles, model: model)
      }
    }
    .onScrollGeometryChange(for: Bool.self) { scroll in
      scroll.contentOffset.y + scroll.contentInsets.top < 1
    } action: { _, isAtTop in
      model.isAtTop = isAtTop
    }
    .scrollPosition(id: place, anchor: .top)
    .refreshable { await model.refresh() }
    .task(id: phase) {
      if phase == .active {
        await model.appear()
      }
    }
    .webPage($model.page, closed: reload)
    .webPage($model.runPage, closed: reload)
    .navigationDestination(item: $model.opened) { id in
      EntryView(model: entry(id), changed: reload)
    }
  }

  /// Holds the first run in view where it is while runs go in over it. At the
  /// top nothing is held, so new runs are seen.
  private var place: Binding<String?> {
    Binding { model.isAtTop ? nil : topRun } set: { topRun = $0 }
  }

  private func reload() {
    Task { await model.reload() }
  }
}

private struct NobodyYet: View {
  let followsSomeone: Bool
  let findARunner: () -> Void

  var body: some View {
    Heading(Forms(
      shown: "[\(CopyKey.feed(.nobodyYet).text)]", said: CopyKey.feed(.nobodyYet).text
    ))
    Words(.feed(.nobodyPosted), TypeStep.lead)
    Words(.feed(followsSomeone ? .noneShared : .followSomeone), in: .quiet)
    WebButton(.feed(.findARunner), .ink, action: findARunner)
  }
}

private struct Posts: View {
  private enum Part {
    case foot
  }

  let tiles: [PostTile]
  let model: FeedModel

  var body: some View {
    ScrollViewReader { page in
      column.onChange(of: model.paging.failures) {
        // The reason is under the button, where Log a run would cover it. It is
        // laid out only after this change.
        Task { page.scrollTo(Part.foot, anchor: .bottom) }
      }
    }
  }

  private var column: some View {
    LazyVStack(alignment: .leading, spacing: 0) {
      ForEach(tiles) { tile in
        VStack(spacing: 0) {
          if tile.id != tiles.first?.id {
            PostBand()
          }
          PostCard(tile, from: model, isCreditHeard: tile.id == credited)
        }
      }
      if model.more != .nothing {
        PostBand()
        foot.padding(.vertical, Space.step6).id(Part.foot)
      }
    }
    .scrollTargetLayout()
  }

  /// The credit is on every card, and heard on the first alone.
  private var credited: String? {
    tiles.first(where: \.isCredited)?.id
  }

  @ViewBuilder private var foot: some View {
    switch model.more {
    case .nothing:
      EmptyView()
    case .offered:
      ControlAction(model.paging, ifItFails: .feed(.notMore), run: showMore) {
        SubmitButton(
          ButtonWords(.feed(.showMore), working: .feed(.showingMore)), .secondary,
          isSending: model.paging.isSending, action: showMore
        )
      }
    case .end:
      MonoText(Forms(CopyKey.feed(.end).text), .extraSmall, in: .quiet)
        .frame(maxWidth: .infinity)
    }
  }

  private func showMore() {
    Task { await model.showMore() }
  }
}

private extension PostCard where Credit == WeatherCredit? {
  init(_ tile: PostTile, from model: FeedModel, isCreditHeard: Bool) {
    self.init(
      PostAuthor(
        tile.name, initial: tile.initial, posted: tile.posted, device: tile.device, tag: tile.tag,
        verdict: tile.verdict
      ),
      photo: tile.photo.map { address in
        PhotoItem(id: "\(address)", read: model.reads) { try await model.photo(address) }
      },
      place: tile.place,
      strip: PostStrip(tile.distance, conditions: tile.conditions, indoor: tile.indoor),
      said: tile.said,
      menu: tile.isOwn ? [] : [PostAction(.entry(.report)) { model.report(tile) }]
    ) {
      model.opened = tile.id
    } credit: {
      if tile.isCredited {
        WeatherCredit(.label, isRepeat: !isCreditHeard)
      }
    }
  }
}
