import XCTest

final class TakeoverUITests: XCTestCase {
  private func launchApp() -> XCUIApplication {
    XCUIDevice.shared.orientation = .portrait
    let app = XCUIApplication()
    app.launchArguments = ["-relayAddress", ""]
    if let language = ProcessInfo.processInfo.environment["TERMOVE_TEST_LANGUAGE"] {
      app.launchArguments += ["-AppleLanguages", "(\(language))", "-AppleLocale", language == "zh-Hans" ? "zh_CN" : "en_US"]
    }
    app.launch()
    return app
  }

  /// UIKit can expose a covered sidebar before the outgoing presentation has finished dismissing.
  private func confirm(in app: XCUIApplication, trigger: String, action: String, labels: [String],
                       file: StaticString = #filePath, line: UInt = #line) {
    let opener = app.buttons[trigger]
    let matches = NSPredicate(format: "identifier == %@ OR label IN %@", action, labels)
    let button = app.alerts.buttons.matching(matches).firstMatch
    opener.tap()
    if !button.waitForExistence(timeout: 5), !app.alerts.firstMatch.exists, opener.isHittable {
      opener.tap()
    }
    let available = XCTNSPredicateExpectation(predicate: NSPredicate(format: "exists == true AND hittable == true"), object: button)
    XCTAssertEqual(XCTWaiter.wait(for: [available], timeout: 15), .completed, "Missing confirmation for \(trigger)", file: file, line: line)
    button.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5)).tap()
    let closed = NSPredicate(format: "exists == false")
    if XCTWaiter.wait(for: [XCTNSPredicateExpectation(predicate: closed, object: button)], timeout: 5) != .completed && button.isHittable {
      button.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5)).tap()
    }
    XCTAssertEqual(XCTWaiter.wait(for: [XCTNSPredicateExpectation(predicate: closed, object: button)], timeout: 10), .completed, "Confirmation remained open for \(trigger)", file: file, line: line)
  }

  func testPublicRelayLinkFillsAddress() throws {
    guard #available(iOS 16.4, *) else { throw XCTSkip("Opening links in XCTest requires iOS 16.4.") }
    let app = launchApp()
    let address = "https://termove-qa.invalid:9443"
    app.open(URL(string: "termove://relay/v1?endpoint=https%3A%2F%2Ftermove-qa.invalid%3A9443")!)
    let field = app.textFields["relay-address"]
    XCTAssertTrue(field.waitForExistence(timeout: 15))
    XCTAssertEqual(field.value as? String, address)
    let connect = app.buttons["connect-host"]
    XCTAssertTrue(connect.waitForExistence(timeout: 10))
    XCTAssertFalse(connect.isEnabled)
    if let language = ProcessInfo.processInfo.environment["TERMOVE_TEST_LANGUAGE"] {
      XCTAssertEqual(connect.label, language == "zh-Hans" ? "连接" : "Connect")
    }
  }

  func testPreviewAndTakeControl() throws {
    let environment = ProcessInfo.processInfo.environment
    guard let address = environment["TERMOVE_TEST_RELAY"],
      let token = environment["TERMOVE_TEST_DEVICE_KEY"]
    else { throw XCTSkip("Provide an isolated session and a disposable enrolled device.") }
    let sessionID = try XCTUnwrap(environment["TERMOVE_TEST_SESSION_ID"], "Use the matching simulator test runner.")
    continueAfterFailure = false
    defer { XCUIDevice.shared.orientation = .portrait }
    let app = launchApp()
    let chinese = environment["TERMOVE_TEST_LANGUAGE"] == "zh-Hans"
    let guide = app.staticTexts["pairing-guide"]
    XCTAssertTrue(guide.waitForExistence(timeout: 10))
    XCTAssertEqual(guide.label, chinese ? "配对电脑" : "Pair your computer")
    app.buttons["privacy-policy"].tap()
    let title = app.staticTexts["policy-title"]
    XCTAssertTrue(title.waitForExistence(timeout: 10))
    XCTAssertTrue(title.label.contains(chinese ? "隐私政策" : "privacy policy"))
    app.buttons[chinese ? "English" : "简体中文"].tap()
    XCTAssertTrue(title.label.contains(chinese ? "privacy policy" : "隐私政策"))
    app.buttons["close-policy"].tap()
    let server = app.textFields["relay-address"]
    server.tap()
    server.typeText(address + "\n")
    let credential = app.secureTextFields["relay-credential"]
    credential.typeText(token)
    app.buttons["connect-host"].tap()
    let item = app.buttons["session-" + sessionID]
    XCTAssertTrue(item.waitForExistence(timeout: 20), "The enrolled host did not return its session.")
    XCTAssertTrue(app.buttons["host-files"].exists, "Connected host card did not expose Browse host files.")
    item.tap()
    if !app.staticTexts["preview-heading"].waitForExistence(timeout: 4), item.isHittable {
      item.tap()
    }
    XCTAssertTrue(
      app.staticTexts["preview-heading"].waitForExistence(timeout: 10), "Preview did not open.")
    let sessionFiles = app.buttons["session-files"]
    let sessionGit = app.buttons["session-git"]
    XCTAssertTrue(sessionFiles.waitForExistence(timeout: 10), "Preview did not expose Files action.")
    XCTAssertLessThan(sessionFiles.frame.minX, sessionGit.frame.minX, "Files should appear side-by-side next to Git.")
    sessionFiles.tap()
    if !app.buttons["close-files"].waitForExistence(timeout: 4), sessionFiles.isHittable {
      sessionFiles.tap()
    }
    XCTAssertTrue(app.buttons["close-files"].waitForExistence(timeout: 10), "Files workspace cover did not present.")
    func capture(_ name: String) {
      let shot = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
      shot.name = name
      shot.lifetime = .keepAlways
      add(shot)
    }
    let tablet = UIDevice.current.userInterfaceIdiom == .pad
    func returnToList(_ closeID: String, file: StaticString = #filePath, line: UInt = #line) {
      guard !tablet else { return }
      let back = app.buttons["back-to-list"]
      let close = app.buttons[closeID]
      back.tap()
      // The navigation bar changes after SwiftUI removes the detail view.
      if !close.waitForExistence(timeout: 5), back.isHittable { back.tap() }
      XCTAssertTrue(close.waitForExistence(timeout: 15), file: file, line: line)
    }
    if tablet { XCUIDevice.shared.orientation = .landscapeLeft }
    let readme = app.buttons["file-README.md"]
    XCTAssertTrue(readme.waitForExistence(timeout: 15))
    XCTAssertFalse(app.webViews.firstMatch.exists)
    capture("files-list")
    readme.tap()
    let file = app.staticTexts["file-preview"]
    XCTAssertTrue(file.waitForExistence(timeout: 10))
    XCTAssertEqual(file.label.trimmingCharacters(in: .whitespacesAndNewlines), "# Atlas")
    capture("files-preview")
    if tablet {
      XCTAssertLessThan(readme.frame.maxX, file.frame.minX)
    }
    returnToList("close-files")
    app.buttons["close-files"].tap()
    XCTAssertTrue(app.staticTexts["preview-heading"].waitForExistence(timeout: 10))
    sessionGit.tap()
    if !app.buttons["close-git"].waitForExistence(timeout: 4), sessionGit.isHittable {
      sessionGit.tap()
    }
    let working = app.buttons["working-hello.txt"]
    let staged = app.buttons["staged-hello.txt"]
    XCTAssertTrue(working.waitForExistence(timeout: 15))
    XCTAssertTrue(staged.exists)
    XCTAssertFalse(app.webViews.firstMatch.exists)
    capture("git-list")
    working.tap()
    let added = app.staticTexts["+Updated on host"]
    XCTAssertTrue(added.waitForExistence(timeout: 15))
    capture("git-diff")
    if tablet {
      XCTAssertLessThan(working.frame.maxX, added.frame.minX)
    }
    returnToList("close-git")
    staged.tap()
    XCTAssertTrue(app.staticTexts["+Git workspace fixture"].waitForExistence(timeout: 15))
    returnToList("close-git")
    app.buttons["close-git"].tap()
    XCUIDevice.shared.orientation = .portrait
    confirm(in: app, trigger: "request-takeover", action: "confirm-takeover", labels: ["Take control", "接管"])
    XCTAssertTrue(app.staticTexts["terminal-connected"].waitForExistence(timeout: 30), "The live terminal did not confirm a connection.")
    XCTAssertTrue(app.buttons["terminal-files"].exists, "Fullscreen terminal toolbar did not expose Files action.")
    app.buttons["terminal-key-Ctrl-C"].tap()
    app.buttons["open-composer"].tap()
    let draft = app.textViews["terminal-draft"]
    draft.tap()
    let composer = XCTAttachment(screenshot: app.screenshot())
    composer.name = "Terminal draft before typing"
    composer.lifetime = .keepAlways
    add(composer)
    let command = "m=SIMULATOR_\necho ${m}TERMOVE_OK\n"
    draft.typeText(command)
    app.buttons["keep-draft"].tap()
    XCUIDevice.shared.orientation = .landscapeLeft
    XCTAssertTrue(app.buttons["disconnect-terminal"].waitForExistence(timeout: 15), "Expected connected terminal after rotation")
    app.buttons["open-composer"].tap()
    XCTAssertEqual(draft.value as? String, command)
    app.buttons["send-draft"].tap()
    app.buttons["disconnect-terminal"].tap()
    let preview = app.staticTexts["preview-heading"]
    XCTAssertTrue(preview.waitForExistence(timeout: 15), "Expected preview after disconnect")
    if UIDevice.current.userInterfaceIdiom == .pad {
      XCTAssertLessThan(item.frame.midX, preview.frame.minX)
    }
    app.buttons["refresh-preview"].tap()
    let output = app.staticTexts["preview-output"]
    XCTAssertTrue(output.waitForExistence(timeout: 15), "Expected preview output")
    let marker = XCTNSPredicateExpectation(predicate: NSPredicate(format: "label CONTAINS %@", "SIMULATOR_TERMOVE_OK"), object: output)
    XCTAssertEqual(XCTWaiter.wait(for: [marker], timeout: 10), .completed)
    XCUIDevice.shared.orientation = .portrait
    XCTAssertTrue(
      app.staticTexts["preview-heading"].waitForExistence(timeout: 10),
      "Back did not return to preview.")
    confirm(in: app, trigger: "request-takeover", action: "confirm-takeover", labels: ["Take control", "接管"])
    XCTAssertTrue(app.staticTexts["terminal-connected"].waitForExistence(timeout: 20))
    app.buttons["disconnect-terminal"].tap()
    XCTAssertTrue(preview.waitForExistence(timeout: 15))
    app.buttons["close-preview"].tap()
    confirm(in: app, trigger: "change-host", action: "confirm-change-host", labels: ["Change host", "切换主机"])
    let remove = app.buttons["remove-credential"]
    XCTAssertTrue(remove.waitForExistence(timeout: 15), "Host settings did not display the saved device credential")
    confirm(in: app, trigger: "remove-credential", action: "confirm-remove-credential", labels: ["Delete credential", "删除凭据"])
    let connect = app.buttons["connect-host"]
    let cleared = XCTNSPredicateExpectation(predicate: NSPredicate(format: "exists == true AND enabled == false"), object: connect)
    XCTAssertEqual(XCTWaiter.wait(for: [cleared], timeout: 10), .completed)
  }
}
