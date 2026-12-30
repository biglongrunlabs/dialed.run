import DialedDomain

/// The form's answers, and what the page has to do with each. It is the
/// website's rule (`link-fill.ts`): a page fills only what is empty and the
/// runner has not changed, and fills it once.
struct LinkFill: Equatable {
  private(set) var draft: GarmentDraft
  /// The fields the runner has changed, which are theirs from then on.
  private var edited: Set<GarmentField> = []
  /// The fields that hold what the page said.
  private(set) var filled: Set<GarmentField> = []
  /// Whether the page has answered anything at all.
  private(set) var hasFilled = false

  init(_ draft: GarmentDraft) {
    self.draft = draft
  }

  /// The read is of the link the form opened with, so it has nothing to say of
  /// another.
  var isRelinked: Bool {
    edited.contains(.link)
  }

  /// Whether a field still waits for the page. The category always holds a
  /// value, so it waits until it or its type is picked.
  func isOpen(_ field: GarmentField) -> Bool {
    if edited.contains(field) || filled.contains(field) {
      return false
    }
    return field == .category ? !edited.contains(.type) : empty.contains(field)
  }

  /// The fields a page can answer that hold nothing.
  private var empty: Set<GarmentField> {
    let isEmpty: [GarmentField: Bool] = [
      .type: draft.type == nil, .brand: draft.brand.isEmpty, .name: draft.name.isEmpty,
      .layer: draft.layer == nil, .weight: draft.weight == nil, .fabric: draft.fabric == nil,
      .windResistant: !draft.isWindResistant, .waterResistant: !draft.isWaterResistant
    ]
    return Set(isEmpty.filter(\.value).keys)
  }

  /// The runner's own change. A new category clears the type, which belongs to
  /// one category.
  mutating func edit<Value>(
    _ field: GarmentField, _ place: WritableKeyPath<GarmentDraft, Value>, _ value: Value
  ) {
    draft[keyPath: place] = value
    edited.insert(field)
    filled.remove(field)
    if field == .category {
      draft.type = nil
      filled.remove(.type)
    }
  }

  /// What the page says. The category goes first, since a type goes in only
  /// where it is one of its category's.
  mutating func fill(_ values: LinkRead.Values) {
    if isRelinked {
      return
    }
    fill(.category, \.category, values.category)
    let type = draft.category.types.first { $0 == values.type }
    fill(.type, \.type, type.map(Optional.some))
    fill(.name, \.name, values.name)
    fill(.brand, \.brand, values.brand)
    fill(.layer, \.layer, values.layer.map(Optional.some))
    fill(.weight, \.weight, values.weight.map(Optional.some))
    fill(.fabric, \.fabric, values.fabric.map(Optional.some))
    fill(.windResistant, \.isWindResistant, values.wind.map { $0 == .holds })
    fill(.waterResistant, \.isWaterResistant, values.water.map { $0 == .holds })
  }

  private mutating func fill<Value>(
    _ field: GarmentField, _ place: WritableKeyPath<GarmentDraft, Value>, _ value: Value?
  ) {
    guard let value, isOpen(field) else { return }
    draft[keyPath: place] = value
    filled.insert(field)
    hasFilled = true
  }
}
