/// An error that can mean the session it was sent with is over. The API's
/// failure is one, for what shares no package with it.
public protocol SessionEnding: Error {
  var endsSession: Bool { get }
}
