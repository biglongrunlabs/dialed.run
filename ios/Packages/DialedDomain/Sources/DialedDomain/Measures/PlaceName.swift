/// A place as the website names it: "Minneapolis, MN, United States" for the
/// weather provider's "Minneapolis, Hennepin County, Minnesota, United States".
public enum PlaceName {
  private static let states = [
    "alabama": "AL", "alaska": "AK", "arizona": "AZ", "arkansas": "AR", "california": "CA",
    "colorado": "CO", "connecticut": "CT", "delaware": "DE", "florida": "FL", "georgia": "GA",
    "hawaii": "HI", "idaho": "ID", "illinois": "IL", "indiana": "IN", "iowa": "IA", "kansas": "KS",
    "kentucky": "KY", "louisiana": "LA", "maine": "ME", "maryland": "MD", "massachusetts": "MA",
    "michigan": "MI", "minnesota": "MN", "mississippi": "MS", "missouri": "MO", "montana": "MT",
    "nebraska": "NE", "nevada": "NV", "new hampshire": "NH", "new jersey": "NJ",
    "new mexico": "NM", "new york": "NY", "north carolina": "NC", "north dakota": "ND",
    "ohio": "OH", "oklahoma": "OK", "oregon": "OR", "pennsylvania": "PA", "puerto rico": "PR",
    "rhode island": "RI", "south carolina": "SC", "south dakota": "SD", "tennessee": "TN",
    "texas": "TX", "utah": "UT", "vermont": "VT", "virginia": "VA", "washington": "WA",
    "west virginia": "WV", "wisconsin": "WI", "wyoming": "WY"
  ]

  private static let provinces = [
    "alberta": "AB", "british columbia": "BC", "manitoba": "MB", "new brunswick": "NB",
    "newfoundland and labrador": "NL", "northwest territories": "NT", "nova scotia": "NS",
    "nunavut": "NU", "ontario": "ON", "prince edward island": "PE", "quebec": "QC", "québec": "QC",
    "saskatchewan": "SK", "yukon": "YT"
  ]

  private static let territories = [
    "australian capital territory": "ACT", "new south wales": "NSW", "northern territory": "NT",
    "queensland": "QLD", "south australia": "SA", "tasmania": "TAS", "victoria": "VIC",
    "western australia": "WA"
  ]

  /// Each country whose regions have postal abbreviations, by its name.
  private static let regions = [
    "united states": states, "united states of america": states, "usa": states,
    "canada": provinces, "australia": territories
  ]

  /// The city, its region and its country. A county or a district is left out.
  public static func short(_ address: String) -> String {
    let parts = address.split(separator: ",")
      .map { $0.trimming(while: \.isWhitespace) }
      .filter { !$0.isEmpty && !$0.contains(/\b(?:county|district)\b/.ignoresCase()) }
    guard parts.count > 2, let country = parts.last else { return parts.joined(separator: ", ") }
    let region = parts[parts.count - 2]
    let code = regions[country.lowercased()]?[region.lowercased()]
    return [parts[0], code ?? region, country].joined(separator: ", ")
  }
}

private extension Substring {
  func trimming(while isTrimmed: (Character) -> Bool) -> String {
    String(drop(while: isTrimmed).reversed().drop(while: isTrimmed).reversed())
  }
}
