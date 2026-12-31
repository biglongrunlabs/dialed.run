public import DialedDomain
public import SwiftUI
import DialedDesignCore

/// A range of whole numbers, set by two thumbs on one bar.
public struct RangeBar: View {
  /// A thumb's name, and its number as it is said.
  public struct End {
    let name: CopyKey
    let said: String

    public init(_ name: CopyKey, said: String) {
      self.name = name
      self.said = said
    }
  }

  /// The thumb under a finger, and where it was when the drag began.
  private struct Held {
    let start: CGPoint
    let thumb: RangeTrack.Thumb
    let place: Double
  }

  @State private var width: CGFloat = 0
  @State private var held: Held?
  private let label: CopyKey
  private let value: Forms
  private let bounds: ClosedRange<Int>
  private let ends: (low: End, high: End)
  @Binding private var picked: ClosedRange<Int>

  /// `value` is the range in words, or that there is none.
  public init(
    _ label: CopyKey, value: Forms, in bounds: ClosedRange<Int>, picked: Binding<ClosedRange<Int>>,
    ends: (low: End, high: End)
  ) {
    self.label = label
    self.value = value
    self.bounds = bounds
    self.ends = ends
    _picked = picked
  }

  public var body: some View {
    VStack(alignment: .leading, spacing: Space.step2) {
      HStack(alignment: .firstTextBaseline, spacing: Space.step3) {
        MonoText(Forms(label.text), .small, in: Role.label)
          .accessibilityAddTraits(.isHeader)
          .frame(maxWidth: .infinity, alignment: .leading)
        MonoText(value, .small)
      }
      bar
    }
    .accessibilityElement(children: .contain)
    .accessibilityLabel(label.text)
  }

  private var bar: some View {
    let places = track.places(of: picked)
    return ZStack(alignment: .leading) {
      Capsule().fill(.role(.hairline2)).frame(height: Space.step1)
      Capsule().fill(.role(.ink))
        .frame(width: places.high - places.low, height: Space.step1)
        .offset(x: places.low)
      thumb(.low, ends.low, at: places.low)
      thumb(.high, ends.high, at: places.high)
    }
    .frame(height: Height.target)
    .onGeometryChange(for: CGFloat.self, of: \.size.width) { width = $0 }
    // The thumbs' middles reach the bar's ends.
    .padding(.horizontal, Self.side / 2)
    .contentShape(.rect)
    .gesture(DragGesture().onChanged(drag).onEnded { _ in held = nil })
  }

  private var track: RangeTrack {
    RangeTrack(bounds, width: width)
  }

  private func thumb(_ thumb: RangeTrack.Thumb, _ end: End, at place: Double) -> some View {
    Circle()
      .fill(.role(.ink))
      .frame(width: Self.side, height: Self.side)
      .frame(width: Height.target, height: Height.target)
      .offset(x: place - Height.target / 2)
      .accessibilityElement()
      .accessibilityLabel(end.name.text)
      .accessibilityValue(end.said)
      .accessibilityAdjustableAction { direction in
        let number = thumb == .low ? picked.lowerBound : picked.upperBound
        switch direction {
        case .increment: picked = track.moving(thumb, to: number + 1, of: picked)
        case .decrement: picked = track.moving(thumb, to: number - 1, of: picked)
        @unknown default: break
        }
      }
  }

  /// All of the bar can be dragged, and moves the thumb nearest to where the
  /// drag began. Only how far it goes sideways counts, so scrolling past does
  /// not move one.
  private func drag(_ drag: DragGesture.Value) {
    let moved = held?.start == drag.startLocation ? held : nil
    let holding = moved ?? hold(from: drag.startLocation)
    held = holding
    let value = track.value(at: holding.place + drag.translation.width)
    picked = track.moving(holding.thumb, to: value, of: picked)
  }

  private func hold(from start: CGPoint) -> Held {
    let thumb = track.nearest(to: start.x - Self.side / 2, of: picked)
    let places = track.places(of: picked)
    return Held(start: start, thumb: thumb, place: thumb == .low ? places.low : places.high)
  }

  private static var side: CGFloat {
    Space.step6
  }
}
