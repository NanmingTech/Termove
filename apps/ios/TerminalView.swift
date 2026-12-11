import OSLog
import SwiftUI
import WebKit

@MainActor final class TerminalConnection: ObservableObject {
  @Published var status = "Connecting…"
  @Published var connected = false
  @Published var pendingPaste: String?
  weak var web: WKWebView?
  weak var terminalContainer: UIView?
  private(set) var composing = false
  private var socket: URLSessionWebSocketTask?
  private var reader: Task<Void, Never>?
  private var writer: Task<Void, Never>?
  private var queue = [URLSessionWebSocketTask.Message]()
  private var attempted = false
  private var dimensions = (cols: 80, rows: 24)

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
    web?.evaluateJavaScript(active ? "window.setDraftMode(true)" : "window.setDraftMode(false)")
  }

  func resize(cols: Int, rows: Int) {
    dimensions = (cols, rows)
    send(["op": "resize", "cols": cols, "rows": rows])
  }
  func reconnect(_ relay: Relay, session: String) {
    attempted = false
    open(relay, session: session, cols: dimensions.cols, rows: dimensions.rows)
  }

  func open(_ relay: Relay, session: String, cols: Int, rows: Int) {
    guard !attempted else { return }
    attempted = true
    status = "Connecting…"
    dimensions = (cols, rows)
    do {
      let ws = try relay.socket(session, cols: cols, rows: rows)
      socket = ws
      ws.resume()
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
            if let error = event.error { throw RelayError(error) }
            if let text = event.data, let web = self.web {
              _ = try await web.callAsyncJavaScript(
                "window.writeFrame(value)", arguments: ["value": text], in: nil, contentWorld: .page
              )
            }
            if event.type == "ended" {
              self.close("Task ended")
              return
            }
            if !self.connected {
              self.status = "Connected"
              self.connected = true
              self.resize(cols: self.dimensions.cols, rows: self.dimensions.rows)
            }
          }
        } catch {
          if let self, self.socket === ws {
            let reason = ws.closeReason.flatMap { String(data: $0, encoding: .utf8) }
            if let reason, !reason.isEmpty { self.close(reason) }
            else if let failure = error as? RelayError { self.close(failure.localizedDescription) }
            else {
              do {
                let sessions = try await relay.sessions()
                guard self.socket === ws else { return }
                self.close(sessions.contains(where: { $0.id == session && $0.running })
                  ? "Connection lost. Review the controller before reconnecting." : "Session is no longer running.")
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
    await writer?.value
    guard connected, socket === ws else { return false }
    do {
      let message = try JSONEncoder().encode(["op": "input", "data": text])
      try await ws.send(.data(message))
      return socket === ws
    } catch {
      if socket === ws { close("Input could not reach the host. Return to the session to reconnect.") }
      return false
    }
  }
  func close(_ message: String) {
    reader?.cancel()
    writer?.cancel()
    reader = nil
    writer = nil
    queue.removeAll()
    socket?.cancel(with: .goingAway, reason: nil)
    socket = nil
    connected = false
    status = message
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
          parent.connection.open(parent.relay, session: parent.session, cols: cols, rows: rows)
        } else {
          parent.connection.resize(cols: cols, rows: rows)
        }
      } else if op == "input", !parent.connection.composing, let data = fields["data"] as? String {
        parent.connection.send(["op": "input", "data": data])
      } else if op == "paste", let data = fields["data"] as? String {
        parent.connection.pendingPaste = data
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
  }
  func makeCoordinator() -> Bridge { Bridge(self) }
  func makeUIView(context: Context) -> UIView {
    let container = UIView()
    let config = WKWebViewConfiguration()
    config.websiteDataStore = .nonPersistent()
    config.userContentController.add(context.coordinator, name: "terminal")
    let web = WKWebView(frame: container.bounds, configuration: config)
    web.autoresizingMask = [.flexibleWidth, .flexibleHeight]
    web.navigationDelegate = context.coordinator
    context.coordinator.web = web
    container.addSubview(web)
    connection.terminalContainer = container
    connection.web = web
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
    func textViewDidChange(_ textView: UITextView) { changed?(textView.text) }
  }

  func makeUIViewController(context: Context) -> Controller { Controller() }
  func updateUIViewController(_ controller: Controller, context: Context) {
    controller.changed = { text = $0 }
    if controller.editor.text != text { controller.editor.text = text }
  }
}

struct TerminalScreen: View {
  let relay: Relay
  let session: RemoteSession
  @StateObject private var connection = TerminalConnection()
  @Environment(\.scenePhase) private var phase
  @Environment(\.dismiss) private var dismiss
  @AppStorage("terminalFontSize") private var fontSize = 14
  @State private var reconnectPrompt: String?
  @State private var draft = ""
  @State private var compose = false
  @State private var sendingDraft = false
  private func openComposer() {
    connection.setComposing(true)
    compose = true
  }
  private func closeComposer() {
    compose = false
    connection.setComposing(false)
  }
  func setFont() {
    connection.web?.evaluateJavaScript("window.setTerminalFont(\(min(26, max(10, fontSize))))")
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
        if !connection.connected { Text(LocalizedStringKey(connection.status)).foregroundStyle(.red) }
      } else {
      ScrollView(.horizontal) { HStack {
        ForEach(
          [
            ("Esc", "\u{1b}"), ("Tab", "\t"), ("Ctrl-C", "\u{3}"), ("↑", "\u{1b}[A"),
            ("↓", "\u{1b}[B"), ("←", "\u{1b}[D"), ("→", "\u{1b}[C"), ("Ctrl-D", "\u{4}"),
            ("Ctrl-Z", "\u{1a}"), ("Ctrl-R", "\u{12}"), ("Ctrl-A", "\u{1}"), ("Ctrl-E", "\u{5}"), ("Ctrl-L", "\u{c}"),
          ], id: \.0
        ) { key in
          Button(key.0) { connection.send(["op": "input", "data": key.1]) }
            .buttonStyle(.bordered).disabled(!connection.connected)
            .accessibilityIdentifier("terminal-key-" + key.0)
        }
      }.padding(4) }
      if !connection.connected && connection.status != "Connecting…" {
        Button("Review and reconnect") { Task {
          do {
            guard let item = try await relay.sessions().first(where: { $0.id == session.id && $0.running })
            else { connection.status = "Task ended"; return }
            reconnectPrompt = String(localized: "Current controller: \(item.controller)")
          } catch { connection.status = error.localizedDescription }
        } }
      }
      Text(LocalizedStringKey(connection.status)).font(.footnote).foregroundStyle(.secondary)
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
            .disabled(sendingDraft || !connection.connected || draft.isEmpty || draft.utf8.count > 32 * 1024)
        }
      } else {
        ToolbarItemGroup(placement: .navigationBarLeading) {
          Button { openComposer() } label: { Label("Compose or paste text…", systemImage: "square.and.pencil") }
            .accessibilityIdentifier("open-composer")
          Menu {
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
    .confirmationDialog("Take control again?", isPresented: Binding(get: { reconnectPrompt != nil }, set: { if !$0 { reconnectPrompt = nil } })) {
      Button("Take control") { connection.reconnect(relay, session: session.id) }
      Button("Cancel", role: .cancel) {}
    } message: { Text(reconnectPrompt ?? "") }
    .onChange(of: connection.connected) { if $0 { setFont() } }
    .onChange(of: connection.pendingPaste) {
      guard let text = $0 else { return }
      draft += text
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
