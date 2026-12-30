/// The words of adding a piece from its link, which are the website's.
public enum AddPieceCopy: String, CaseIterable, Sendable {
  case title = "Add a piece"
  case pasteLink = "Paste a product link"
  case linkStart = "https://"
  case pasteHint = "We fill what the shop's page says. You set size and colour."
  case working = "Continuing"
  case byHand = "Add by hand"
  case several = "Paste several links"

  // The form's fields.
  case link = "Product link"
  case canBeEmpty = "optional"
  case category = "Category"
  case type = "Type"
  case whatIsIt = "What is it?"
  case brand = "Brand"
  case name = "Model / name"
  case gender = "Gender"
  case layer = "Layer"
  case weight = "Weight"
  case fabric = "Fabric"
  case windResistant = "Wind resistant"
  case waterResistant = "Water resistant"
  case visibility = "Visibility"
  case color = "Color"
  case colorHint = "Pick the nearest. A print is its main color."
  case size = "Size"
  case colorway = "Colorway"
  case estimated = "Estimated"
  case estimatedSaid = "Estimated works at"
  case add = "Add to closet"
  case adding = "Adding"
  case added = "Added to your closet."

  // What the page has to do with a field.
  case reading = "Reading"
  case fromLink = "From link"
  case waiting = "Waiting for the page"
  case missed = "We couldn't read that page. Fill in what you know."
  case noReads = "No reads left"
  case noReadsWhy = "You can read this link at {at}, or fill in the rest yourself."
  case tomorrow = "{at} tomorrow"

  // Why a field was refused.
  case nameIt = "Give it a name."
  case nameTooLong = "Keep the name under 80 characters."
  case brandTooLong = "Keep the brand under 60 characters."
  case sizeTooLong = "Keep the size under 20 characters."
  case colorTooLong = "Keep the color under 30 characters."
  case notALink = "That isn't a link. Paste the address of the shop's page."
  case linkTooLong = "That link is too long. Paste the shop page's address."
  case linkDenied = "That link isn't allowed here. Remove it to save the rest."

  case ourEndFailed = "Our end failed. Nothing changed."

  // The pieces like it that are there already.
  case already = "Already in your closet"
  case sameName = "Same name"
  case noneYet = "No {pieces} yet."

  /// The first choice of a list, which answers nothing.
  case notSet = "Not set"
  case noGender = "None"
  case base = "Base"
  case mid = "Mid"
  case outer = "Outer"
  case light = "Light"
  case heavy = "Heavy"
  case synthetic = "Synthetic"
  case merino = "Merino"
  case cotton = "Cotton"
  case blend = "Blend"
  case down = "Down"
  case plain = "Plain"
  case reflective = "Reflective trim"
  case hiViz = "Hi-viz"
  case men = "Men's"
  case women = "Women's"
  case unisex = "Unisex"
  case kids = "Kids'"
  case black = "Black"
  case white = "White"
  case grey = "Grey"
  case navy = "Navy"
  case brown = "Brown"
  case beige = "Beige"
  case red = "Red"
  case orange = "Orange"
  case yellow = "Yellow"
  case green = "Green"
  case blue = "Blue"
  case purple = "Purple"
  case pink = "Pink"
}

public extension CopyKey {
  static func addPiece(_ words: AddPieceCopy) -> CopyKey {
    CopyKey(words.rawValue)
  }
}
