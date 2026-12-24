import Foundation
import HTTPTypes
import OpenAPIRuntime

/// Says that a photo is a JPEG. The contract takes three kinds of picture, so
/// the generated client calls the file plain bytes, which the server refuses.
struct PhotoTypeMiddleware: ClientMiddleware {
  private static let uploads: Set = [Operations.SetPiecePhoto.id, Operations.AddKitPhoto.id]

  @concurrent func intercept(
    _ request: HTTPRequest,
    body: HTTPBody?,
    baseURL: URL,
    operationID: String,
    next: @concurrent @Sendable (HTTPRequest, HTTPBody?, URL) async throws -> (HTTPResponse, HTTPBody?)
  ) async throws -> (HTTPResponse, HTTPBody?) {
    guard let body, Self.uploads.contains(operationID) else {
      return try await next(request, body, baseURL)
    }
    // The part's own headers come before its bytes, so the first is the one.
    let form = try await Data(collecting: body, upTo: .max).replacing(
      Data("application/octet-stream".utf8), with: Data("image/jpeg".utf8), maxReplacements: 1
    )
    return try await next(request, HTTPBody(form), baseURL)
  }
}
