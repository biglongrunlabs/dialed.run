import Foundation

/// One word of the server's kept on the phone, so that a start with no signal
/// still knows it.
struct KeptWord {
  let file: URL

  /// Nothing when it was never kept.
  func read() -> String? {
    try? String(contentsOf: file, encoding: .utf8)
  }

  /// Nothing is kept of no word, nor on a full phone, and the server is asked at
  /// each start anyway.
  func keep(_ word: String?) {
    forget()
    guard let word else { return }
    try? FileManager.default.createDirectory(
      at: file.deletingLastPathComponent(), withIntermediateDirectories: true
    )
    try? word.write(to: file, atomically: true, encoding: .utf8)
  }

  func forget() {
    try? FileManager.default.removeItem(at: file)
  }
}
