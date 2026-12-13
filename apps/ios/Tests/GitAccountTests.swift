import XCTest
@testable import Termove

final class GitAccountTests: XCTestCase {
  func testGitHubCredentialScopeAndOfflineRemoval() async throws {
    let key = "github:fixture/" + UUID().uuidString
    defer { try? DeviceKey.forget(key) }
    let candidate = UUID().uuidString
    var calls = 0
    let account = GitAccount(key: key) { request in
      calls += 1
      if request["op"] as? String == "status" {
        XCTAssertNil(request["token"])
      } else {
        XCTAssertTrue(request["token"] as? String == candidate)
      }
      return ["data": "fixture"]
    }
    let result = try await account.request(["op": "connect", "token": candidate])
    XCTAssertFalse(String(describing: result).contains(candidate))
    XCTAssertTrue(DeviceKey.read(key) == candidate)
    for op in ["publish", "repos", "sync", "status"] {
      _ = try await account.request(["op": op])
    }
    let rejected = GitAccount(key: key) { _ in ["error": "auth"] }
    _ = try await rejected.request(["op": "connect", "token": UUID().uuidString])
    XCTAssertTrue(DeviceKey.read(key) == candidate)
    _ = try await account.request(["op": "forget"])
    XCTAssertTrue(DeviceKey.read(key).isEmpty)
    XCTAssertEqual(calls, 5)
  }
}
