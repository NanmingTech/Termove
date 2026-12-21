import OSLog
import SwiftUI
import WebKit

func sanitizeTerminalDraft(_ text: String) -> String {
  let pattern =
    "\u{001B}\\][^\u{0007}\u{001B}]*(?:\u{0007}|\u{001B}\\\\)|"
    + "(?:\u{001B}\\[|\u{009B})[0-?]*[ -/]*[@-~]|"
    + "\u{001B}[@-Z\\\\-_]|"
    + "\u{001B}|"
    + "[\\u{0080}-\\u{009F}]"
  guard let regex = try? NSRegularExpression(pattern: pattern) else {
    return text.replacingOccurrences(of: "\u{001B}", with: "")
  }
  let range = NSRange(text.startIndex..<text.endIndex, in: text)
  return regex.stringByReplacingMatches(in: text, options: [], range: range, withTemplate: "")
}

func formatDraftPayload(_ text: String, bracketedPaste: Bool) -> String {
  let sanitized = sanitizeTerminalDraft(text)
    .replacingOccurrences(of: "\r\n", with: "\r")
    .replacingOccurrences(of: "\n", with: "\r")
  guard !sanitized.isEmpty else { return "" }
  guard bracketedPaste else { return sanitized }
  let hasTrailingEnter = sanitized.hasSuffix("\r")
  let body = hasTrailingEnter ? String(sanitized.dropLast()) : sanitized
  if body.isEmpty { return "\r" }
  if hasTrailingEnter && !body.contains("\r") {
    return body + "\r"
  }
  return "\u{001B}[200~" + body + "\u{001B}[201~" + (hasTrailingEnter ? "\r" : "")
}

@MainActor final class TerminalConnection: ObservableObject {
  @Published var status = String(localized: "Connecting…")
  @Published var connected = false
  @Published var pendingPaste: String?
  @Published private(set) var applicationCursorKeys = false
  private(set) var bracketedPaste = false
  weak var web: WKWebView?
  weak var terminalContainer: UIView?
  private(set) var composing = false
  fileprivate var webReady = false
  fileprivate var fontSize = 14
  private var latestFrame: String?
  private var socket: URLSessionWebSocketTask?
  private var reader: Task<Void, Never>?
  private var writer: Task<Void, Never>?
  private var pinger: Task<Void, Never>?
  private var queue = [URLSessionWebSocketTask.Message]()
  private var attempted = false
  private var dimensions = (cols: 80, rows: 24)

  func arrowSequence(_ direction: Character) -> String {
    applicationCursorKeys ? "\u{001B}O\(direction)" : "\u{001B}[\(direction)"
  }

  func setComposing(_ active: Bool) {
    guard composing != active else { return }
    composing = active
    if active {
      web?.endEditing(true)
      web?.removeFromSuperview()
    } else if let web, let terminalContainer, web.superview == nil {
      web.frame = terminalContainer.bounds
      terminalContainer.addSubview(web)
    }
    if webReady {
      web?.evaluateJavaScript(active ? "window.setDraftMode(true)" : "window.setDraftMode(false)")
    }
  }

  fileprivate func updateModes(applicationCursorKeys: Bool, bracketedPaste: Bool) {
    self.applicationCursorKeys = applicationCursorKeys
    self.bracketedPaste = bracketedPaste
  }

  fileprivate func applyFrameToWeb(_ text: String) async {
    guard webReady, let web else { return }
    do {
      _ = try await web.callAsyncJavaScript(
        "window.writeFrame(value)",
        arguments: ["value": text],
        in: nil,
        contentWorld: .page
      )
    } catch {
      Logger(subsystem: "dev.termove.ios", category: "TerminalWeb")
        .warning("Deferred frame render while WebView recovers: \(error.localizedDescription)")
    }
  }

  fileprivate func handleWebReady(_ relay: Relay, session: String, cols: Int, rows: Int) {
    webReady = true
    dimensions = (cols, rows)
    web?.evaluateJavaScript("window.setTerminalFont(\(min(26, max(10, fontSize))))")
    web?.evaluateJavaScript(composing ? "window.setDraftMode(true)" : "window.setDraftMode(false)")
    if !attempted {
      open(relay, session: session, cols: cols, rows: rows)
    } else {
      if let latestFrame {
        Task { await applyFrameToWeb(latestFrame) }
      }
      if connected {
        resize(cols: cols, rows: rows)
      }
    }
  }

  func resize(cols: Int, rows: Int) {
    dimensions = (cols, rows)
    send(["op": "resize", "cols": cols, "rows": rows])
  }

  func reconnect(_ relay: Relay, session: String) {
    if !webReady, let web,
      let index = Bundle.main.url(
        forResource: "index", withExtension: "html", subdirectory: "TerminalResources")
    {
      web.loadFileURL(index, allowingReadAccessTo: index.deletingLastPathComponent())
    }
    attempted = false
    open(relay, session: session, cols: dimensions.cols, rows: dimensions.rows)
  }

  func open(_ relay: Relay, session: String, cols: Int, rows: Int) {
    guard !attempted else { return }
    attempted = true
    status = String(localized: "Connecting…")
    dimensions = (cols, rows)
    do {
      let ws = try relay.socket(session, cols: cols, rows: rows)
      socket = ws
      ws.resume()
      pinger?.cancel()
      pinger = Task { [weak self] in
        while !Task.isCancelled {
          do { try await Task.sleep(nanoseconds: 15_000_000_000) } catch { return }
          guard let self, self.socket === ws, self.connected else { continue }
          ws.sendPing { [weak self] error in
            guard error != nil else { return }
            Task { @MainActor [weak self] in
              guard let self, self.socket === ws else { return }
              self.close("Connection lost. Review the controller before reconnecting.")
            }
          }
        }
      }
      reader = Task { [weak self] in
        do {
          while !Task.isCancelled {
            let frame = try await ws.receive()
            let bytes: Data
            switch frame {
            case .data(let raw): bytes = raw
            case .string(let raw): bytes = Data(raw.utf8)
            @unknown default: continue
            }
            struct Event: Decodable {
              let type: String
              let data: String?
              let error: String?
            }
            let event = try JSONDecoder().decode(Event.self, from: bytes)
            guard let self, self.socket === ws else { return }
            if event.error != nil { throw RelayError("Connection lost. Review the controller before reconnecting.") }
            if event.type == "ended" {
              if let text = event.data {
                self.latestFrame = text
                await self.applyFrameToWeb(text)
              }
              self.close("Task ended")
              return
            }
            if !self.connected {
              self.status = String(localized: "Connected")
              self.connected = true
              self.resize(cols: self.dimensions.cols, rows: self.dimensions.rows)
            }
            if let text = event.data {
              self.latestFrame = text
              await self.applyFrameToWeb(text)
              guard self.socket === ws else { return }
            }
          }
        } catch {
          if let self, self.socket === ws {
            if let message = Self.disconnectMessage(code: ws.closeCode.rawValue, reason: ws.closeReason) {
              self.close(message)
            } else if let failure = error as? RelayError {
              self.close(failure.localizedDescription)
            } else {
              do {
                let sessions = try await relay.sessions()
                guard self.socket === ws else { return }
                self.close(
                  sessions.contains(where: {
                    $0.id.caseInsensitiveCompare(session) == .orderedSame && $0.running
                  })
                    ? "Connection lost. Review the controller before reconnecting."
                    : "Session is no longer running.")
              } catch {
                if self.socket === ws { self.close(error.localizedDescription) }
              }
            }
          }
        }
      }
    } catch { close(error.localizedDescription) }
  }

  @discardableResult func send(_ values: [String: Any]) -> Bool {
    guard connected, let ws = socket else { return false }
    guard let bytes = try? JSONSerialization.data(withJSONObject: values),
      let json = String(data: bytes, encoding: .utf8)
    else { return false }
    if queue.count >= 256 {
      close("Input paused after the connection fell behind. Return to the session to reconnect.")
      return false
    }
    queue.append(.string(json))
    guard writer == nil else { return true }
    writer = Task {
      do {
        while self.socket === ws && !queue.isEmpty { try await ws.send(queue.removeFirst()) }
        if self.socket === ws { writer = nil }
      } catch {
        if self.socket === ws {
          close("Input could not reach the host. Return to the session to reconnect.")
        }
      }
    }
    return true
  }

  func sendDraft(_ text: String) async -> Bool {
    guard connected, composing, let ws = socket else { return false }
    let payload = formatDraftPayload(text, bracketedPaste: bracketedPaste)
    guard !payload.isEmpty, payload.utf8.count <= 32 * 1024 else { return false }
    await writer?.value
    guard connected, socket === ws else { return false }
    do {
      let message = try JSONEncoder().encode(["op": "input", "data": payload])
      try await ws.send(.data(message))
      return socket === ws
    } catch {
      if socket === ws {
        close("Input could not reach the host. Return to the session to reconnect.")
      }
      return false
    }
  }

  static func disconnectMessage(code: Int, reason: Data?) -> String? {
    let text = reason.flatMap { String(data: $0, encoding: .utf8) }
    if code == 4001 || text == "Device credential revoked by host" {
      return "The host revoked this device. Enroll again in Manage relay devices."
    }
    if code == 4002 || text == "Another controller took over this session" {
      return "Another device took control. Your task is still running on the host."
    }
    if code == 1008 { return "This session is unavailable. Refresh the session list and choose an active task." }
    return nil
  }

  func close(_ message: String) {
    reader?.cancel()
    writer?.cancel()
    pinger?.cancel()
    reader = nil
    writer = nil
    pinger = nil
    queue.removeAll()
    status = Self.disconnectMessage(code: socket?.closeCode.rawValue ?? 0, reason: socket?.closeReason) ?? message
    socket?.cancel(with: .goingAway, reason: nil)
    socket = nil
    connected = false
  }
}

struct TerminalWeb: UIViewRepresentable {
  let relay: Relay
  let session: String
  let connection: TerminalConnection
  final class Bridge: NSObject, WKScriptMessageHandler, WKNavigationDelegate {
    let parent: TerminalWeb
    var web: WKWebView?
    init(_ parent: TerminalWeb) { self.parent = parent }
    func userContentController(
      _ userContentController: WKUserContentController, didReceive message: WKScriptMessage
    ) {
      guard message.frameInfo.isMainFrame, let fields = message.body as? [String: Any],
        let op = fields["op"] as? String
      else { return }
      if op == "ready" || op == "resize" {
        let cols = min(320, max(1, fields["cols"] as? Int ?? 80))
        let rows = min(160, max(1, fields["rows"] as? Int ?? 24))
        if op == "ready" {
          parent.connection.handleWebReady(parent.relay, session: parent.session, cols: cols, rows: rows)
        } else {
          parent.connection.resize(cols: cols, rows: rows)
        }
      } else if op == "input", !parent.connection.composing, let data = fields["data"] as? String {
        parent.connection.send(["op": "input", "data": data])
      } else if op == "paste", let data = fields["data"] as? String {
        parent.connection.pendingPaste = sanitizeTerminalDraft(data)
      } else if op == "modes" {
        parent.connection.updateModes(
          applicationCursorKeys: fields["applicationCursorKeys"] as? Bool ?? false,
          bracketedPaste: fields["bracketedPaste"] as? Bool ?? false
        )
      }
    }
    func webView(
      _ webView: WKWebView, decidePolicyFor action: WKNavigationAction,
      decisionHandler: @escaping (WKNavigationActionPolicy) -> Void
    ) {
      let index = Bundle.main.url(
        forResource: "index", withExtension: "html", subdirectory: "TerminalResources")
      decisionHandler(
        action.request.url == index && action.targetFrame?.isMainFrame == true ? .allow : .cancel)
    }
    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
      parent.connection.webReady = false
      guard
        let index = Bundle.main.url(
          forResource: "index", withExtension: "html", subdirectory: "TerminalResources")
      else { return }
      webView.loadFileURL(index, allowingReadAccessTo: index.deletingLastPathComponent())
    }
  }
  func makeCoordinator() -> Bridge { Bridge(self) }
  func makeUIView(context: Context) -> UIView {
    let container = UIView()
    let config = WKWebViewConfiguration()
    config.websiteDataStore = .nonPersistent()
    let language = Bundle.main.preferredLocalizations.first == "zh-Hans" ? "zh-Hans" : "en"
    config.userContentController.addUserScript(WKUserScript(
      source: "document.documentElement.lang = '\(language)'",
      injectionTime: .atDocumentStart, forMainFrameOnly: true))
    config.userContentController.add(context.coordinator, name: "terminal")
    let web = WKWebView(frame: container.bounds, configuration: config)
    web.autoresizingMask = [.flexibleWidth, .flexibleHeight]
    web.navigationDelegate = context.coordinator
    context.coordinator.web = web
    container.addSubview(web)
    connection.terminalContainer = container
    connection.web = web
    connection.webReady = false
    guard
      let index = Bundle.main.url(
        forResource: "index", withExtension: "html", subdirectory: "TerminalResources")
    else { return container }
    web.loadFileURL(index, allowingReadAccessTo: index.deletingLastPathComponent())
    return container
  }
  func updateUIView(_ uiView: UIView, context: Context) {}
  static func dismantleUIView(_ uiView: UIView, coordinator: Bridge) {
    coordinator.web?.configuration.userContentController.removeScriptMessageHandler(forName: "terminal")
    coordinator.web = nil
    coordinator.parent.connection.webReady = false
    coordinator.parent.connection.close("Disconnected")
  }
}

private struct DraftEditor: UIViewControllerRepresentable {
  @Binding var text: String
  final class InputView: UITextView {
    override func didMoveToWindow() {
      super.didMoveToWindow()
      guard window != nil else { return }
      DispatchQueue.main.async { [weak self] in
        guard let self, self.window?.isKeyWindow == true else { return }
        self.becomeFirstResponder()
      }
    }
  }

  final class Controller: UIViewController, UITextViewDelegate {
    let editor = InputView()
    var changed: ((String) -> Void)?

    override func loadView() {
      editor.font = .monospacedSystemFont(ofSize: UIFont.preferredFont(forTextStyle: .body).pointSize, weight: .regular)
      editor.adjustsFontForContentSizeCategory = true
      editor.autocapitalizationType = .none
      editor.autocorrectionType = .no
      editor.keyboardType = .asciiCapable
      editor.smartDashesType = .no
      editor.smartQuotesType = .no
      editor.smartInsertDeleteType = .no
      editor.spellCheckingType = .no
      editor.delegate = self
      editor.accessibilityIdentifier = "terminal-draft"
      view = editor
    }

    override func viewDidAppear(_ animated: Bool) {
      super.viewDidAppear(animated)
      if editor.window != nil { editor.becomeFirstResponder() }
      Logger(subsystem: "dev.termove.ios", category: "DraftEditor").debug("Appeared. Keyboard focus: \(self.editor.isFirstResponder)")
    }

    override func viewWillDisappear(_ animated: Bool) {
      editor.resignFirstResponder()
      super.viewWillDisappear(animated)
    }

    func textViewDidBeginEditing(_ textView: UITextView) {
      Logger(subsystem: "dev.termove.ios", category: "DraftEditor").debug("Began editing. Keyboard focus: \(textView.isFirstResponder)")
    }
    func textViewDidChange(_ textView: UITextView) {
      let clean = sanitizeTerminalDraft(textView.text)
      if clean != textView.text {
        textView.text = clean
      }
      changed?(clean)
    }
  }

  func makeUIViewController(context: Context) -> Controller { Controller() }
  func updateUIViewController(_ controller: Controller, context: Context) {
    controller.changed = { text = $0 }
    if controller.editor.text != text { controller.editor.text = text }
  }
}

struct TerminalScreen: View {
  private enum ActiveCover: String, Identifiable {
    case files, git
    var id: String { rawValue }
  }
  @State private var activeCover: ActiveCover?
  let relay: Relay
  let session: RemoteSession
  @Binding var incomingLink: URL?
  var onConfirmLink: ((URL) -> Void)? = nil
  @StateObject private var connection = TerminalConnection()
  @Environment(\.scenePhase) private var phase
  @Environment(\.dismiss) private var dismiss
  @AppStorage("terminalFontSize") private var fontSize = 14
  @State private var reconnectPrompt: String?
  @State private var draft = ""
  @State private var compose = false
  @State private var sendingDraft = false

  init(
    relay: Relay,
    session: RemoteSession,
    incomingLink: Binding<URL?> = .constant(nil),
    onConfirmLink: ((URL) -> Void)? = nil
  ) {
    self.relay = relay
    self.session = session
    self._incomingLink = incomingLink
    self.onConfirmLink = onConfirmLink
  }

  private func openComposer() {
    connection.setComposing(true)
    compose = true
  }
  private func closeComposer() {
    compose = false
    connection.setComposing(false)
  }
  func setFont() {
    let clamped = min(26, max(10, fontSize))
    connection.fontSize = clamped
    if connection.webReady {
      connection.web?.evaluateJavaScript("window.setTerminalFont(\(clamped))")
    }
  }
  private var toolbarKeys: [(String, () -> String)] {
    [
      ("Esc", { "\u{001B}" }),
      ("Tab", { "\t" }),
      ("Ctrl-C", { "\u{0003}" }),
      ("↑", { connection.arrowSequence("A") }),
      ("↓", { connection.arrowSequence("B") }),
      ("←", { connection.arrowSequence("D") }),
      ("→", { connection.arrowSequence("C") }),
      ("Ctrl-D", { "\u{0004}" }),
      ("Ctrl-Z", { "\u{001A}" }),
      ("Ctrl-R", { "\u{0012}" }),
      ("Ctrl-A", { "\u{0001}" }),
      ("Ctrl-E", { "\u{0005}" }),
      ("Ctrl-L", { "\u{000C}" }),
    ]
  }
  var body: some View {
    VStack(spacing: 0) {
      ZStack {
        TerminalWeb(relay: relay, session: session.id, connection: connection)
          .accessibilityHidden(compose)
        if compose { DraftEditor(text: $draft).padding(.horizontal) }
      }
      if compose {
        Text("\(draft.utf8.count) bytes · \(draft.components(separatedBy: "\n").count) lines. Newlines may execute commands.")
          .font(.footnote).foregroundStyle(.secondary).padding(6)
        if !connection.connected { Text(verbatim: connection.status).foregroundStyle(.red) }
      } else {
        ScrollView(.horizontal) {
          HStack {
            ForEach(toolbarKeys, id: \.0) { key in
              Button(key.0) { connection.send(["op": "input", "data": key.1()]) }
                .buttonStyle(.bordered).disabled(!connection.connected)
                .accessibilityIdentifier("terminal-key-" + key.0)
            }
          }.padding(4)
        }
        if !connection.connected && connection.status != String(localized: "Connecting…") {
          Button("Review and reconnect") {
            Task {
              do {
                guard
                  let item = try await relay.sessions().first(where: {
                    $0.id.caseInsensitiveCompare(session.id) == .orderedSame && $0.running
                  })
                else {
                  connection.status = String(localized: "Task ended")
                  return
                }
                reconnectPrompt = String(localized: "Current controller: \(item.controller)")
              } catch { connection.status = error.localizedDescription }
            }
          }
        }
        Text(verbatim: connection.status).font(.footnote).foregroundStyle(.secondary)
          .accessibilityIdentifier(connection.connected ? "terminal-connected" : "terminal-status")
      }
    }
    .navigationTitle(compose ? String(localized: "Compose input") : session.name).navigationBarTitleDisplayMode(.inline)
    .toolbar {
      if compose {
        ToolbarItem(placement: .cancellationAction) {
          Button("Keep draft and close") { closeComposer() }.accessibilityIdentifier("keep-draft").disabled(sendingDraft)
        }
        ToolbarItem(placement: .confirmationAction) {
          Button("Send exactly this text") {
            guard !sendingDraft else { return }
            sendingDraft = true
            Task {
              if await connection.sendDraft(draft) { draft = ""; closeComposer() }
              sendingDraft = false
            }
          }.accessibilityIdentifier("send-draft")
            .disabled(sendingDraft || !connection.connected || sanitizeTerminalDraft(draft).isEmpty || draft.utf8.count > 32 * 1024)
        }
      } else {
        ToolbarItemGroup(placement: .navigationBarLeading) {
          Button { openComposer() } label: { Label("Compose or paste text…", systemImage: "square.and.pencil") }
            .accessibilityIdentifier("open-composer")
          Button { runWhenPresentationIdle { activeCover = .files } } label: { Label("Files", systemImage: "folder") }
            .accessibilityIdentifier("terminal-files")
          Menu {
          Button("Files") { runWhenPresentationIdle { activeCover = .files } }
          Button("Git") { runWhenPresentationIdle { activeCover = .git } }
          Button("Larger text") { fontSize = min(26, fontSize + 1) }
          Button("Smaller text") { fontSize = max(10, fontSize - 1) }
          } label: { Label("Terminal options", systemImage: "textformat.size") }
            .accessibilityIdentifier("terminal-options")
        }
        ToolbarItem(placement: .primaryAction) {
          Button("Disconnect") {
            connection.close("Disconnected")
            dismiss()
          }.accessibilityIdentifier("disconnect-terminal")
        }
      }
    }
    .fullScreenCover(item: $activeCover) { cover in
      switch cover {
      case .git:
        GitScreen(relay: relay, session: session)
      case .files:
        FilesScreen(relay: relay, session: session)
      }
    }
    .confirmationDialog("Take control again?", isPresented: Binding(get: { reconnectPrompt != nil }, set: { if !$0 { reconnectPrompt = nil } })) {
      Button("Take control") { connection.reconnect(relay, session: session.id) }
      Button("Cancel", role: .cancel) {}
    } message: { Text(reconnectPrompt ?? "") }
    .alert(
      "Open this pairing link?",
      isPresented: Binding(get: { incomingLink != nil }, set: { if !$0 { incomingLink = nil } }),
      presenting: incomingLink
    ) { link in
      Button("Open link") {
        incomingLink = nil
        connection.close("Disconnected")
        dismiss()
        onConfirmLink?(link)
      }.accessibilityIdentifier("confirm-open-link")
      Button("Cancel", role: .cancel) { incomingLink = nil }.accessibilityIdentifier("cancel-host-prompt")
    } message: { link in
      Text(verbatim: pairingLinkAlertText(link))
    }
    .onAppear {
      connection.fontSize = min(26, max(10, fontSize))
    }
    .onChange(of: connection.connected) { if $0 { setFont() } }
    .onChange(of: connection.pendingPaste) {
      guard let text = $0 else { return }
      draft += sanitizeTerminalDraft(text)
      openComposer()
      connection.pendingPaste = nil
    }
    .onChange(of: fontSize) { _ in setFont() }
    .onChange(of: phase) {
      if $0 == .background {
        connection.close("Disconnected while in background. Return to the session to reconnect.")
      }
    }
    .onDisappear { connection.close("Disconnected") }
  }
}
