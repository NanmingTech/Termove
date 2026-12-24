import XCTest
@testable import Termove

final class ViewerTests: XCTestCase {
  func testPrivateResources() throws {
    XCTAssertEqual(Set(PrivacyPolicy.languages.keys), ["zh", "en"])
    for policy in PrivacyPolicy.languages.values { XCTAssertEqual(policy.sections.count, 5) }
    XCTAssertNil(Bundle.main.object(forInfoDictionaryKey: "NSPhotoLibraryAddUsageDescription"))
    for folder in ["git-ui", "files-ui"] {
      XCTAssertNil(Bundle.main.url(forResource: folder, withExtension: nil))
    }
    XCTAssertNotNil(Bundle.main.url(forResource: "PrivacyInfo", withExtension: "xcprivacy"))
  }

  @MainActor func testDisconnectReasons() {
    XCTAssertTrue(TerminalConnection.disconnectMessage(code: 4001, reason: nil)?.contains("revoked") == true)
    XCTAssertTrue(TerminalConnection.disconnectMessage(code: 4002, reason: nil)?.contains("took control") == true)
    XCTAssertNil(TerminalConnection.disconnectMessage(code: 0, reason: Data("unexpected".utf8)))
  }

  func testHostCredentialsAreIndependent() throws {
    let first = "https://\(UUID().uuidString).invalid"
    let second = "https://\(UUID().uuidString).invalid"
    defer { try? DeviceKey.forget(first); try? DeviceKey.forget(second) }
    let key = UUID().uuidString
    try DeviceKey.save(first, key)
    XCTAssertTrue(DeviceKey.read(second).isEmpty)
    try DeviceKey.save(second, UUID().uuidString)
    try DeviceKey.forget(second)
    XCTAssertTrue(DeviceKey.read(second).isEmpty)
    XCTAssertTrue(DeviceKey.read(first) == key)
    XCTAssertThrowsError(try Relay.canonicalOrigin("http://host.invalid"))
    XCTAssertThrowsError(try Relay.canonicalOrigin("https://user@host.invalid"))
  }

  func testMultilineInput() {
    XCTAssertEqual(formatDraftPayload("one\ntwo\n", bracketedPaste: false), "one\rtwo\r")
    XCTAssertEqual(formatDraftPayload("one\ntwo\n", bracketedPaste: true), "\u{1b}[200~one\rtwo\u{1b}[201~\r")
  }

  func testTerminalResourcesBundled() throws {
    for (name, ext) in [("xterm", "js"), ("xterm", "css"), ("addon-fit", "js")] {
      let url = try XCTUnwrap(Bundle.main.url(forResource: name, withExtension: ext, subdirectory: "TerminalResources"))
      let data = try Data(contentsOf: url)
      XCTAssertFalse(data.isEmpty, "TerminalResources/\(name).\(ext) should not be empty")
    }
  }

  func testPairingHostValidation() {
    XCTAssertTrue(isValidPairingHost("macmini.local"))
    XCTAssertTrue(isValidPairingHost("100.75.238.75"))
    XCTAssertTrue(isValidPairingHost("[fd7a:115c:a1e0::1]"))
    XCTAssertFalse(isValidPairingHost("[Tap here](https://evil.example)"))
    XCTAssertFalse(isValidPairingHost("host/path"))
    XCTAssertFalse(isValidPairingHost("user@host"))
    XCTAssertFalse(isValidPairingHost(""))
  }

  func testControllerAndFriendlyHostNames() throws {
    let unclaimed = RemoteSession(
      id: UUID().uuidString,
      name: "build",
      device: "",
      claimed: false,
      running: true,
      exitcode: nil,
      pendingapprovals: nil
    )
    XCTAssertFalse(unclaimed.controller.lowercased().contains("unknown"))
    XCTAssertTrue(unclaimed.status.contains("No active controller") || !unclaimed.status.contains("Unknown"))

    let claimedUnnamed = RemoteSession(
      id: UUID().uuidString,
      name: "build",
      device: "Unknown",
      claimed: true,
      running: true,
      exitcode: nil,
      pendingapprovals: nil
    )
    XCTAssertFalse(claimedUnnamed.controller.lowercased().contains("unknown"))

    let origin = try Relay.canonicalOrigin("https://macmini.local:9443")
    XCTAssertEqual(friendlyHostDisplayName(savedName: nil, origin: origin), "macmini.local")
    XCTAssertEqual(friendlyHostDisplayName(savedName: "https://macmini.local:9443", origin: origin), "macmini.local")
    XCTAssertEqual(friendlyHostDisplayName(savedName: "Work Mac", origin: origin), "Work Mac")
  }
}
