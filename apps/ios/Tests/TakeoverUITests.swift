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

  private func waitHittable(_ element: XCUIElement, timeout: TimeInterval = 15, step: String,
                            file: StaticString = #filePath, line: UInt = #line) {
    let ready = XCTNSPredicateExpectation(
      predicate: NSPredicate(format: "exists == true AND hittable == true"),
      object: element
    )
    XCTAssertEqual(XCTWaiter.wait(for: [ready], timeout: timeout), .completed, step, file: file, line: line)
  }

  private static func elementHasKeyboardFocus(_ element: XCUIElement) -> Bool {
    if (element.value(forKey: "hasKeyboardFocus") as? Bool) == true {
      return true
    }
    return element.descendants(matching: .any)
      .matching(NSPredicate(format: "hasKeyboardFocus == true"))
      .firstMatch.exists
  }

  private func ensureKeyboardFocus(_ element: XCUIElement, tapFirst: Bool = true, timeout: TimeInterval = 15, step: String,
                                   file: StaticString = #filePath, line: UInt = #line) {
    func waitFocused(_ seconds: TimeInterval) -> XCTWaiter.Result {
      let predicate = NSPredicate { obj, _ in
        guard let target = obj as? XCUIElement else { return false }
        return Self.elementHasKeyboardFocus(target)
      }
      return XCTWaiter.wait(for: [XCTNSPredicateExpectation(predicate: predicate, object: element)], timeout: seconds)
    }
    if tapFirst {
      element.tap()
    }
    var result = waitFocused(3)
    if result != .completed {
      if element.exists && element.isHittable {
        element.tap()
      }
      result = waitFocused(4)
    }
    if result != .completed {
      if element.exists && element.isHittable {
        element.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5)).tap()
      }
      result = waitFocused(timeout)
    }
    XCTAssertEqual(result, .completed, step, file: file, line: line)
  }

  private func dismissControl(_ button: XCUIElement, timeout: TimeInterval = 15, step: String,
                              file: StaticString = #filePath, line: UInt = #line) {
    waitHittable(button, timeout: timeout, step: "\(step) (control not hittable)", file: file, line: line)
    button.tap()
    let gone = NSPredicate(format: "exists == false")
    if XCTWaiter.wait(for: [XCTNSPredicateExpectation(predicate: gone, object: button)], timeout: 5) != .completed,
       button.exists && button.isHittable {
      button.tap()
    }
    XCTAssertEqual(
      XCTWaiter.wait(for: [XCTNSPredicateExpectation(predicate: gone, object: button)], timeout: timeout),
      .completed,
      step,
      file: file,
      line: line
    )
  }

  /// UIKit can expose a covered sidebar before the outgoing presentation has finished dismissing.
  private func confirm(in app: XCUIApplication, trigger: String, action: String, labels: [String],
                       file: StaticString = #filePath, line: UInt = #line) {
    let opener = app.buttons[trigger]
    waitHittable(opener, timeout: 15, step: "Step: confirmation trigger \(trigger) not hittable", file: file, line: line)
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
    XCTAssertTrue(field.waitForExistence(timeout: 15), "Step: relay-address field did not appear after deep link")
    XCTAssertEqual(field.value as? String, address, "Step: deep link did not populate relay-address")
    let connect = app.buttons["connect-host"]
    XCTAssertTrue(connect.waitForExistence(timeout: 10), "Step: connect-host button did not appear")
    XCTAssertFalse(connect.isEnabled, "Step: connect-host should stay disabled without a device credential")
    if let language = ProcessInfo.processInfo.environment["TERMOVE_TEST_LANGUAGE"] {
      XCTAssertEqual(connect.label, language == "zh-Hans" ? "连接" : "Connect", "Step: connect-host localization mismatch")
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
    let tablet = UIDevice.current.userInterfaceIdiom == .pad
    let guide = app.staticTexts["pairing-guide"]
    XCTAssertTrue(guide.waitForExistence(timeout: 10), "Step: pairing guide did not appear")
    XCTAssertEqual(guide.label, chinese ? "配对电脑" : "Pair your computer", "Step: pairing guide language mismatch")
    let policyButton = app.buttons["privacy-policy"]
    waitHittable(policyButton, step: "Step: privacy-policy button not hittable")
    policyButton.tap()
    let title = app.staticTexts["policy-title"]
    if !title.waitForExistence(timeout: 5), policyButton.isHittable {
      policyButton.tap()
    }
    XCTAssertTrue(title.waitForExistence(timeout: 15), "Step: privacy policy title did not appear")
    XCTAssertTrue(title.label.contains(chinese ? "隐私政策" : "privacy policy"), "Step: privacy policy initial language mismatch")
    let toggleButton = app.buttons[chinese ? "English" : "简体中文"]
    waitHittable(toggleButton, step: "Step: privacy policy toggle button not hittable")
    toggleButton.tap()
    let expectedToggled = chinese ? "privacy policy" : "隐私政策"
    let toggledPredicate = NSPredicate(format: "label CONTAINS %@", expectedToggled)
    if XCTWaiter.wait(for: [XCTNSPredicateExpectation(predicate: toggledPredicate, object: title)], timeout: 5) != .completed,
       toggleButton.exists && toggleButton.isHittable {
      toggleButton.tap()
    }
    XCTAssertEqual(
      XCTWaiter.wait(for: [XCTNSPredicateExpectation(predicate: toggledPredicate, object: title)], timeout: 10),
      .completed,
      "Step: privacy policy toggle language mismatch (actual label: \(title.label))"
    )
    dismissControl(app.buttons["close-policy"], step: "Step: privacy policy sheet did not dismiss")
    let server = app.textFields["relay-address"]
    waitHittable(server, step: "Step: relay-address field not hittable after closing policy")
    if tablet {
      ensureKeyboardFocus(server, tapFirst: true, step: "Step: relay-address field did not acquire keyboard focus on iPad")
    } else {
      server.tap()
    }
    server.typeText(address + "\n")
    let credential = app.secureTextFields["relay-credential"]
    let credentialReady = XCTNSPredicateExpectation(
      predicate: NSPredicate(format: "exists == true AND enabled == true AND hittable == true"),
      object: credential
    )
    XCTAssertEqual(XCTWaiter.wait(for: [credentialReady], timeout: 15), .completed, "Step: relay-credential field not enabled/hittable")
    if tablet {
      ensureKeyboardFocus(credential, tapFirst: false, step: "Step: relay-credential field did not acquire keyboard focus on iPad")
    }
    credential.typeText(token)
    let connectButton = app.buttons["connect-host"]
    let connectReady = XCTNSPredicateExpectation(
      predicate: NSPredicate(format: "exists == true AND enabled == true AND hittable == true"),
      object: connectButton
    )
    XCTAssertEqual(XCTWaiter.wait(for: [connectReady], timeout: 15), .completed, "Step: connect-host button not enabled/hittable")
    connectButton.tap()
    let item = app.buttons["session-" + sessionID]
    waitHittable(item, timeout: 20, step: "Step: enrolled host did not return a hittable session row")
    XCTAssertTrue(app.buttons["host-files"].exists, "Step: connected host card did not expose Browse host files")
    item.tap()
    if !app.staticTexts["preview-heading"].waitForExistence(timeout: 4), item.isHittable {
      item.tap()
    }
    XCTAssertTrue(
      app.staticTexts["preview-heading"].waitForExistence(timeout: 10), "Step: preview did not open")
    let sessionFiles = app.buttons["session-files"]
    let sessionGit = app.buttons["session-git"]
    waitHittable(sessionFiles, step: "Step: preview did not expose hittable Files action")
    waitHittable(sessionGit, step: "Step: preview did not expose hittable Git action")
    XCTAssertLessThan(sessionFiles.frame.minX, sessionGit.frame.minX, "Step: Files should appear side-by-side next to Git")
    sessionFiles.tap()
    let closeFiles = app.buttons["close-files"]
    if !closeFiles.waitForExistence(timeout: 4), sessionFiles.isHittable {
      sessionFiles.tap()
    }
    waitHittable(closeFiles, step: "Step: Files workspace cover did not present")
    func capture(_ name: String) {
      let shot = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
      shot.name = name
      shot.lifetime = .keepAlways
      add(shot)
    }
    func dumpFailureDiagnostics(_ step: String) {
      capture("failure-" + step)
      let tree = XCTAttachment(string: app.debugDescription)
      tree.name = "failure-tree-" + step
      tree.lifetime = .keepAlways
      add(tree)
    }
    func returnToList(_ closeID: String, file: StaticString = #filePath, line: UInt = #line) {
      guard !tablet else { return }
      let back = app.buttons["back-to-list"]
      let close = app.buttons[closeID]
      waitHittable(back, timeout: 15, step: "Step: back-to-list button not hittable", file: file, line: line)
      back.tap()
      // The navigation bar changes after SwiftUI removes the detail view.
      if !close.waitForExistence(timeout: 5), back.isHittable { back.tap() }
      waitHittable(close, timeout: 15, step: "Step: returnToList did not restore hittable \(closeID)", file: file, line: line)
    }
    if tablet { XCUIDevice.shared.orientation = .landscapeLeft }
    let readme = app.buttons["file-README.md"]
    waitHittable(readme, timeout: 15, step: "Step: file-README.md row did not become hittable in Files list")
    XCTAssertFalse(app.webViews.firstMatch.exists, "Step: Files list must not mount a WKWebView")
    capture("files-list")
    readme.tap()
    let file = app.staticTexts["file-preview"]
    if !file.waitForExistence(timeout: 5), readme.isHittable {
      readme.tap()
    }
    XCTAssertTrue(file.waitForExistence(timeout: 10), "Step: rendered Markdown file-preview did not appear for README.md")
    XCTAssertEqual(file.label.trimmingCharacters(in: .whitespacesAndNewlines), "Atlas", "Step: rendered Markdown heading did not match Atlas")
    capture("files-preview")
    let renderedButton = app.buttons["markdown-mode-rendered"]
    let sourceButton = app.buttons["markdown-mode-source"]
    waitHittable(renderedButton, step: "Step: markdown Rendered button did not become hittable")
    waitHittable(sourceButton, step: "Step: markdown Source button did not become hittable")
    XCTAssertEqual(renderedButton.label, chinese ? "渲染" : "Rendered", "Step: markdown Rendered button localization mismatch")
    XCTAssertEqual(sourceButton.label, chinese ? "源码" : "Source", "Step: markdown Source button localization mismatch")
    sourceButton.tap()
    let sourcePredicate = NSPredicate(format: "exists == true AND label CONTAINS %@", "# Atlas")
    if XCTWaiter.wait(for: [XCTNSPredicateExpectation(predicate: sourcePredicate, object: file)], timeout: 4) != .completed,
       sourceButton.isHittable {
      sourceButton.tap()
    }
    XCTAssertEqual(
      XCTWaiter.wait(for: [XCTNSPredicateExpectation(predicate: sourcePredicate, object: file)], timeout: 10),
      .completed,
      "Step: tapping markdown Source did not show raw # Atlas (actual label: \(file.label))"
    )
    waitHittable(renderedButton, step: "Step: markdown Rendered button not hittable after switching to Source")
    renderedButton.tap()
    let renderedPredicate = NSPredicate(format: "exists == true AND label == %@", "Atlas")
    if XCTWaiter.wait(for: [XCTNSPredicateExpectation(predicate: renderedPredicate, object: file)], timeout: 4) != .completed,
       renderedButton.isHittable {
      renderedButton.tap()
    }
    XCTAssertEqual(
      XCTWaiter.wait(for: [XCTNSPredicateExpectation(predicate: renderedPredicate, object: file)], timeout: 10),
      .completed,
      "Step: tapping markdown Rendered did not restore rendered Atlas (actual label: \(file.label))"
    )
    if tablet {
      XCTAssertLessThan(readme.frame.maxX, file.frame.minX, "Step: iPad Files split layout expected list left of preview")
    }
    returnToList("close-files")
    dismissControl(closeFiles, step: "Step: Files workspace cover did not dismiss")
    XCTAssertTrue(app.staticTexts["preview-heading"].waitForExistence(timeout: 10), "Step: closing Files did not return to session preview")
    waitHittable(sessionGit, step: "Step: Git action not hittable after closing Files")
    sessionGit.tap()
    let closeGit = app.buttons["close-git"]
    if !closeGit.waitForExistence(timeout: 4), sessionGit.isHittable {
      sessionGit.tap()
    }
    waitHittable(closeGit, step: "Step: Git workspace cover did not present")
    let working = app.buttons["working-hello.txt"]
    let staged = app.buttons["staged-hello.txt"]
    waitHittable(working, timeout: 15, step: "Step: Git working-hello.txt did not become hittable")
    XCTAssertTrue(staged.exists, "Step: Git staged-hello.txt did not appear")
    XCTAssertFalse(app.webViews.firstMatch.exists, "Step: Git view must not mount a WKWebView")
    capture("git-list")
    working.tap()
    let added = app.staticTexts["+Updated on host"]
    if !added.waitForExistence(timeout: 5), working.isHittable {
      working.tap()
    }
    if !added.waitForExistence(timeout: 15) {
      dumpFailureDiagnostics("git-working-diff")
      let visibleTexts = app.staticTexts.allElementsBoundByIndex.prefix(20).map(\.label).joined(separator: " | ")
      XCTFail("Step: Git working diff did not show +Updated on host (visible staticTexts: \(visibleTexts))")
    }
    capture("git-diff")
    if tablet {
      XCTAssertLessThan(working.frame.maxX, added.frame.minX, "Step: iPad Git split layout expected list left of diff")
    }
    returnToList("close-git")
    waitHittable(staged, timeout: 15, step: "Step: Git staged-hello.txt did not become hittable")
    staged.tap()
    let stagedLine = app.staticTexts["+Git workspace fixture"]
    if !stagedLine.waitForExistence(timeout: 5), staged.isHittable {
      staged.tap()
    }
    if !stagedLine.waitForExistence(timeout: 15) {
      dumpFailureDiagnostics("git-staged-diff")
      let visibleTexts = app.staticTexts.allElementsBoundByIndex.prefix(20).map(\.label).joined(separator: " | ")
      XCTFail("Step: Git staged diff did not show +Git workspace fixture (visible staticTexts: \(visibleTexts))")
    }
    returnToList("close-git")
    dismissControl(closeGit, step: "Step: Git workspace cover did not dismiss")
    XCUIDevice.shared.orientation = .portrait
    confirm(in: app, trigger: "request-takeover", action: "confirm-takeover", labels: ["Take control", "接管"])
    XCTAssertTrue(app.staticTexts["terminal-connected"].waitForExistence(timeout: 30), "Step: live terminal did not confirm a connection")
    XCTAssertTrue(app.buttons["terminal-files"].exists, "Step: fullscreen terminal toolbar did not expose Files action")
    let ctrlC = app.buttons["terminal-key-Ctrl-C"]
    waitHittable(ctrlC, step: "Step: terminal-key-Ctrl-C not hittable")
    ctrlC.tap()
    let openComposer = app.buttons["open-composer"]
    waitHittable(openComposer, step: "Step: open-composer not hittable")
    openComposer.tap()
    let draft = app.textViews["terminal-draft"]
    if !draft.waitForExistence(timeout: 5), openComposer.isHittable {
      openComposer.tap()
    }
    waitHittable(draft, step: "Step: terminal-draft composer did not become hittable")
    if tablet {
      ensureKeyboardFocus(draft, tapFirst: true, step: "Step: terminal-draft composer did not acquire keyboard focus on iPad")
    } else {
      draft.tap()
    }
    let composer = XCTAttachment(screenshot: app.screenshot())
    composer.name = "Terminal draft before typing"
    composer.lifetime = .keepAlways
    add(composer)
    let command = "m=SIMULATOR_\necho ${m}TERMOVE_OK\n"
    draft.typeText(command)
    dismissControl(app.buttons["keep-draft"], step: "Step: composer sheet did not dismiss after keep-draft")
    XCUIDevice.shared.orientation = .landscapeLeft
    let disconnect = app.buttons["disconnect-terminal"]
    waitHittable(disconnect, step: "Step: expected hittable connected terminal after rotation")
    waitHittable(openComposer, step: "Step: open-composer not hittable after rotation")
    openComposer.tap()
    if !draft.waitForExistence(timeout: 5), openComposer.isHittable {
      openComposer.tap()
    }
    waitHittable(draft, step: "Step: composer draft did not reopen after rotation")
    XCTAssertEqual(draft.value as? String, command, "Step: composer draft did not persist across rotation")
    dismissControl(app.buttons["send-draft"], step: "Step: composer sheet did not dismiss after send-draft")
    dismissControl(disconnect, step: "Step: live terminal cover did not dismiss after disconnect")
    let preview = app.staticTexts["preview-heading"]
    XCTAssertTrue(preview.waitForExistence(timeout: 15), "Step: expected preview after disconnect")
    if UIDevice.current.userInterfaceIdiom == .pad {
      XCTAssertLessThan(item.frame.midX, preview.frame.minX, "Step: iPad expected session list left of preview")
    }
    let refreshPreview = app.buttons["refresh-preview"]
    waitHittable(refreshPreview, step: "Step: refresh-preview not hittable after disconnect")
    refreshPreview.tap()
    let output = app.staticTexts["preview-output"]
    XCTAssertTrue(output.waitForExistence(timeout: 15), "Step: expected preview output")
    let marker = XCTNSPredicateExpectation(predicate: NSPredicate(format: "label CONTAINS %@", "SIMULATOR_TERMOVE_OK"), object: output)
    XCTAssertEqual(XCTWaiter.wait(for: [marker], timeout: 10), .completed, "Step: preview output did not include SIMULATOR_TERMOVE_OK")
    XCUIDevice.shared.orientation = .portrait
    XCTAssertTrue(
      app.staticTexts["preview-heading"].waitForExistence(timeout: 10),
      "Step: rotating back to portrait did not stay on preview")
    confirm(in: app, trigger: "request-takeover", action: "confirm-takeover", labels: ["Take control", "接管"])
    XCTAssertTrue(app.staticTexts["terminal-connected"].waitForExistence(timeout: 20), "Step: second takeover did not confirm terminal connection")
    dismissControl(disconnect, step: "Step: second disconnect did not dismiss live terminal")
    XCTAssertTrue(preview.waitForExistence(timeout: 15), "Step: second disconnect did not return to preview")
    dismissControl(app.buttons["close-preview"], step: "Step: preview did not dismiss after close-preview")
    confirm(in: app, trigger: "change-host", action: "confirm-change-host", labels: ["Change host", "切换主机"])
    let remove = app.buttons["remove-credential"]
    waitHittable(remove, timeout: 15, step: "Step: host settings did not display a hittable saved device credential")
    confirm(in: app, trigger: "remove-credential", action: "confirm-remove-credential", labels: ["Delete credential", "删除凭据"])
    let connect = app.buttons["connect-host"]
    let cleared = XCTNSPredicateExpectation(predicate: NSPredicate(format: "exists == true AND enabled == false"), object: connect)
    XCTAssertEqual(XCTWaiter.wait(for: [cleared], timeout: 10), .completed, "Step: Connect button did not disable after credential removal")
  }
}
