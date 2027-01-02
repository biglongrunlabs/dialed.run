public import DialedDomain
public import SwiftUI
import DialedDesignCore

/// One square of a map of something: ink with a check while it is on. Its name
/// says where it is, since what it draws says only whether it is on.
public struct AreaCell: View {
  private let label: CopyKey
  private let isOn: Bool
  private let action: () -> Void

  public init(_ label: CopyKey, isOn: Bool, action: @escaping () -> Void) {
    self.label = label
    self.isOn = isOn
    self.action = action
  }

  public var body: some View {
    Button(action: action) {
      RoundedRectangle(cornerRadius: Radius.tight)
        .fill(.role(.ink))
        .opacity(isOn ? 1 : 0)
        .overlay { RoundedRectangle(cornerRadius: Radius.tight).strokeBorder(.role(.ink)) }
        .overlay {
          if isOn {
            // The square is as large at every text size, so the check stops
            // growing while it still has a margin in it (#2581).
            Icon(.check)
              .foregroundStyle(.role(.ground))
              .dynamicTypeSize(...DynamicTypeSize.accessibility2)
          }
        }
        .frame(width: Height.target, height: Height.target)
        .contentShape(.rect)
    }
    .buttonStyle(.plain)
    .accessibilityLabel(label.text)
    .accessibilityAddTraits(isOn ? .isSelected : [])
  }
}
