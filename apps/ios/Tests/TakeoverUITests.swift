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
    let server = app.textFields["relay-address"]
    server.tap()
    server.typeText(address)
    let credential = app.secureTextFields["relay-credential"]
    credential.tap()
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
    let chinese = environment["TERMOVE_TEST_LANGUAGE"] == "zh-Hans"
    let sessionFiles = app.buttons["session-files"]
    let sessionGit = app.buttons["session-git"]
    XCTAssertTrue(sessionFiles.waitForExistence(timeout: 10), "Preview did not expose Files action.")
    XCTAssertLessThan(sessionFiles.frame.minX, sessionGit.frame.minX, "Files should appear side-by-side next to Git.")
    sessionFiles.tap()
    if !app.buttons["close-files"].waitForExistence(timeout: 4), sessionFiles.isHittable {
      sessionFiles.tap()
    }
    XCTAssertTrue(app.buttons["close-files"].waitForExistence(timeout: 10), "Files workspace cover did not present.")
    func captureFiles(_ state: String) {
      let shot = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
      shot.name = "files-" + state
      shot.lifetime = .keepAlways
      add(shot)
    }
    let readmePred = NSPredicate(format: "label CONTAINS %@", "README.md")
    let readmeRow = app.webViews.buttons.matching(readmePred).firstMatch
    XCTAssertTrue(readmeRow.waitForExistence(timeout: 25), "Files workspace did not list README.md in session cwd")
    captureFiles("list")
    if UIDevice.current.userInterfaceIdiom == .pad {
      XCUIDevice.shared.orientation = .landscapeLeft
      let landReady = NSPredicate { _, _ in
        let frame = app.frame
        return frame.width > frame.height && readmeRow.isHittable && readmeRow.frame.maxX < frame.width * 0.65
      }
      XCTAssertEqual(
        XCTWaiter.wait(for: [XCTNSPredicateExpectation(predicate: landReady, object: nil)], timeout: 15),
        .completed,
        "iPad landscape Files workspace did not settle"
      )
    }
    readmeRow.tap()
    let rawToggle = app.webViews.buttons[chinese ? "原始文本" : "Raw"]
    if !rawToggle.waitForExistence(timeout: 4), readmeRow.isHittable {
      readmeRow.tap()
    }
    XCTAssertTrue(rawToggle.waitForExistence(timeout: 15), "Files workspace did not open Markdown preview")
    if UIDevice.current.userInterfaceIdiom == .pad {
      XCTAssertLessThan(readmeRow.frame.maxX, rawToggle.frame.minX, "iPad landscape should show left list and right preview side-by-side")
    } else {
      XCTAssertFalse(readmeRow.isHittable, "iPhone should display full-width detail preview")
    }
    captureFiles("preview")
    XCUIDevice.shared.orientation = .portrait
    app.buttons["close-files"].tap()
    XCTAssertTrue(app.staticTexts["preview-heading"].waitForExistence(timeout: 10), "Closing Files should return to session preview without taking over.")
    sessionGit.tap()
    if !app.buttons["close-git"].waitForExistence(timeout: 4), sessionGit.isHittable {
      sessionGit.tap()
    }
    let initialize = app.webViews.buttons[chinese ? "初始化仓库" : "Initialize repository"]
    XCTAssertTrue(initialize.waitForExistence(timeout: 25), "Git did not display the localized empty-state action")
    initialize.tap()
    app.webViews.buttons[chinese ? "确认" : "Confirm"].tap()
    let changedFile = app.webViews.buttons["hello.txt"]
    XCTAssertTrue(changedFile.waitForExistence(timeout: 25), "Git did not list the fixture after initialization")
    func captureGit(_ state: String) {
      // App-frame capture can keep portrait bounds after rotating the iPad.
      let shot = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
      shot.name = "git-" + state
      shot.lifetime = .keepAlways
      add(shot)
    }
    let split = app.webViews.descendants(matching: .any)[chinese ? "提交操作" : "Commit action"].firstMatch
    XCTAssertTrue(split.waitForExistence(timeout: 15), "Missing commit options")
    captureGit("list")
    split.tap()
    let amend = app.webViews.buttons[chinese ? "修改上次提交" : "Amend last commit"]
    XCTAssertTrue(amend.waitForExistence(timeout: 15), "Amend was missing from the split menu")
    amend.tap()
    XCTAssertTrue(amend.waitForExistence(timeout: 15), "Primary action did not update")
    if UIDevice.current.userInterfaceIdiom == .pad {
      XCUIDevice.shared.orientation = .landscapeLeft
      // WKWebView can expose portrait hit targets while UIKit is already in landscape.
      let ready = NSPredicate { _, _ in
        let frame = app.frame
        return frame.width > frame.height && changedFile.isHittable &&
          changedFile.frame.width > frame.width * 0.75
      }
      let layout = XCTNSPredicateExpectation(predicate: ready, object: nil)
      XCTAssertEqual(XCTWaiter.wait(for: [layout], timeout: 15), .completed, "The file list did not fill the landscape view")
    }
    changedFile.tap()
    XCTAssertTrue(app.webViews.buttons[chinese ? "固定对比" : "Pin comparison"].waitForExistence(timeout: 15), "Git did not open the file comparison")
    let pin = app.webViews.buttons[chinese ? "固定对比" : "Pin comparison"]
    if UIDevice.current.userInterfaceIdiom == .pad {
      XCTAssertLessThan(changedFile.frame.maxX, pin.frame.minX)
    } else {
      XCTAssertFalse(changedFile.isHittable)
    }
    captureGit("diff")
    app.webViews.buttons[chinese ? "关闭" : "Close"].tap()
    XCUIDevice.shared.orientation = .portrait
    let stage = app.webViews.buttons[chinese ? "全部暂存" : "Stage all"]
    XCTAssertTrue(stage.waitForExistence(timeout: 15), "Missing batch staging action")
    stage.tap()
    let confirmWrite = app.webViews.buttons[chinese ? "确认" : "Confirm"]
    confirmWrite.tap()
    let unstage = app.webViews.buttons[chinese ? "全部取消暂存" : "Unstage all"]
    XCTAssertTrue(unstage.waitForExistence(timeout: 15), "Remote index did not update after staging")
    unstage.tap()
    confirmWrite.tap()
    XCTAssertTrue(stage.waitForExistence(timeout: 15), "Remote index did not update after unstaging")
    app.buttons["close-git"].tap()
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
