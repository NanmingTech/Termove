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
    let server = app.textFields["relay-address"]
    server.tap()
    server.typeText(address)
    let credential = app.secureTextFields["relay-credential"]
    credential.tap()
    credential.typeText(token)
    app.buttons["connect-host"].tap()
    let item = app.buttons["session-" + sessionID]
    XCTAssertTrue(item.waitForExistence(timeout: 20), "The enrolled host did not return its session.")
    item.tap()
    XCTAssertTrue(
      app.staticTexts["preview-heading"].waitForExistence(timeout: 10), "Preview did not open.")
    app.buttons["request-takeover"].tap()
    app.buttons["confirm-takeover"].tap()
    XCTAssertTrue(app.staticTexts["terminal-connected"].waitForExistence(timeout: 30), "The live terminal did not confirm a connection.")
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
    XCTAssertTrue(app.buttons["disconnect-terminal"].waitForExistence(timeout: 10))
    app.buttons["open-composer"].tap()
    XCTAssertEqual(draft.value as? String, command)
    app.buttons["send-draft"].tap()
    app.buttons["disconnect-terminal"].tap()
    let preview = app.staticTexts["preview-heading"]
    XCTAssertTrue(preview.waitForExistence(timeout: 10))
    if UIDevice.current.userInterfaceIdiom == .pad {
      XCTAssertLessThan(item.frame.midX, preview.frame.minX)
    }
    app.buttons["refresh-preview"].tap()
    let output = app.staticTexts["preview-output"]
    XCTAssertTrue(output.waitForExistence(timeout: 10))
    let marker = XCTNSPredicateExpectation(predicate: NSPredicate(format: "label CONTAINS %@", "SIMULATOR_TERMOVE_OK"), object: output)
    XCTAssertEqual(XCTWaiter.wait(for: [marker], timeout: 10), .completed)
    XCUIDevice.shared.orientation = .portrait
    XCTAssertTrue(
      app.staticTexts["preview-heading"].waitForExistence(timeout: 10),
      "Back did not return to preview.")
    app.buttons["close-preview"].tap()
    app.buttons["change-host"].tap()
    app.alerts.buttons["confirm-change-host"].tap()
    app.buttons["remove-credential"].tap()
    app.alerts.buttons["confirm-remove-credential"].tap()
    XCTAssertFalse(app.buttons["connect-host"].isEnabled)
  }
}
