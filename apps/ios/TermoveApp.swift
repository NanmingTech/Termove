import Darwin
import SwiftUI
import UIKit

func isValidPairingHost(_ raw: String) -> Bool {
  guard !raw.isEmpty, raw.count <= 255 else { return false }
  if raw.hasPrefix("[") || raw.hasSuffix("]") {
    guard raw.hasPrefix("["), raw.hasSuffix("]"), raw.count > 2 else { return false }
    let inner = String(raw.dropFirst().dropLast())
    guard inner.contains(":") else { return false }
    var addr6 = in6_addr()
    return inner.withCString { inet_pton(AF_INET6, $0, &addr6) == 1 }
  }
  if raw.contains(":") {
    var addr6 = in6_addr()
    return raw.withCString { inet_pton(AF_INET6, $0, &addr6) == 1 }
  }
  guard !raw.hasPrefix("."), !raw.hasSuffix("."), !raw.contains("..") else { return false }
  let labels = raw.split(separator: ".", omittingEmptySubsequences: false)
  guard !labels.isEmpty else { return false }
  for label in labels {
    guard !label.isEmpty, label.count <= 63 else { return false }
    guard label.first != "-", label.last != "-" else { return false }
    for scalar in label.unicodeScalars {
      let v = scalar.value
      let isAlphaNum = (v >= 0x30 && v <= 0x39) || (v >= 0x41 && v <= 0x5A) || (v >= 0x61 && v <= 0x7A)
      if !isAlphaNum && v != 0x2D { return false }
    }
  }
  return true
}

func pairingLinkAlertText(_ link: URL) -> String {
  let note = String(localized: "Review the host and authenticate independently before taking control.")
  return "\(link.absoluteString)\n\(note)"
}

@MainActor func runWhenPresentationIdle(retries: Int = 15, _ action: @escaping @MainActor () -> Void) {
  let scenes = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }
  let root =
    scenes.flatMap(\.windows).first(where: \.isKeyWindow)?.rootViewController
    ?? scenes.flatMap(\.windows).first?.rootViewController
  var cur = root
  var busy = false
  while let next = cur?.presentedViewController {
    if next.isBeingDismissed || next.isBeingPresented {
      busy = true
      break
    }
    cur = next
  }
  if (busy || cur?.isBeingDismissed == true || cur?.isBeingPresented == true) && retries > 0 {
    DispatchQueue.main.asyncAfter(deadline: .now() + 0.08) {
      runWhenPresentationIdle(retries: retries - 1, action)
    }
  } else {
    action()
  }
}

func friendlyHostDisplayName(savedName: String?, origin: URL) -> String {
  let endpoint = origin.absoluteString
  let trimmed = savedName?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
  if !trimmed.isEmpty && trimmed != endpoint {
    return trimmed
  }
  if let host = origin.host, !host.isEmpty {
    return host
  }
  return endpoint
}

private let TermoveAccentGreen = Color(red: 0.345, green: 0.757, blue: 0.259)

@main struct TermoveApp: App {
  var body: some Scene {
    WindowGroup {
      HostScreen()
        .tint(TermoveAccentGreen)
    }
  }
}

struct HostScreen: View {
  private enum Prompt {
    case open(URL)
    case leave
    case removeKey(String)
    case forgetHost(String)
    var title: LocalizedStringKey {
      switch self {
      case .open: return "Open this pairing link?"
      case .leave: return "Leave this host?"
      case .forgetHost: return "Forget this host and its credential?"
      case .removeKey: return "Delete this saved credential?"
      }
    }
  }
  @AppStorage("relayAddress") private var saved = ""
  @AppStorage("relayHosts") private var hostData = Data()
  @State private var hosts = [String: String]()
  @State private var hostName = ""
  @State private var credentialOrigin = ""
  @State private var hasSavedKey = false
  @State private var showingPolicy = false
  @State private var drafts = [String: String]()
  @State private var linkText = ""
  @State private var prompt: Prompt?
  @State private var coverLinkPrompt: URL?
  @State private var terminalCoverPresented = false
  @State private var hostFilesOpen = false
  @Environment(\.scenePhase) private var phase
  @Environment(\.horizontalSizeClass) private var sizeClass
  @State private var columns = NavigationSplitViewVisibility.all
  @State private var address = ""
  @FocusState private var credentialFocused: Bool
  @State private var credential = ""
  @State private var relay: Relay?
  @State private var sessions = [RemoteSession]()
  @State private var selected: RemoteSession?
  @State private var pendingID: String?
  @State private var pairingHost: String?
  @State private var error = ""
  @State private var busy = false
  @State private var remember = true
  @State private var initialized = false
  var origin: String { (try? Relay.canonicalOrigin(address).absoluteString) ?? "" }
  var credentialForAddress: String {
    credentialOrigin.isEmpty || credentialOrigin == origin ? credential : drafts[origin] ?? ""
  }

  func choose(_ endpoint: String) {
    if !credentialOrigin.isEmpty { drafts[credentialOrigin] = credential }
    address = endpoint
    hostName = hosts[origin] ?? ""
    credentialOrigin = origin
    let stored = DeviceKey.read(origin)
    hasSavedKey = !stored.isEmpty
    credential = drafts[origin] ?? stored
    error = ""
  }

  func storeHost(_ endpoint: String) {
    let name = hostName.trimmingCharacters(in: .whitespacesAndNewlines)
    hosts[endpoint] = name.isEmpty ? endpoint : name
    if let data = try? JSONEncoder().encode(hosts) { hostData = data }
  }

  func connect() async {
    error = ""
    busy = true
    defer { busy = false }
    do {
      let client = try Relay(address, token: credentialForAddress)
      let endpoint = client.origin.absoluteString
      let found = try await client.sessions()
      if remember {
        do { try DeviceKey.save(endpoint, client.token) } catch {
          remember = false
          self.error = String(localized: "Connected for this visit. Keychain could not save this credential.")
        }
      } else {
        try DeviceKey.forget(endpoint)
      }
      storeHost(endpoint)
      hasSavedKey = remember
      saved = endpoint
      credential = client.token
      credentialOrigin = endpoint
      sessions = found
      relay = client
      UIApplication.shared.sendAction(#selector(UIResponder.resignFirstResponder), to: nil, from: nil, for: nil)
      openPending()
    } catch { self.error = error.localizedDescription }
  }
  func refresh() async {
    guard let client = relay else { return }
    do {
      let current = try await client.sessions()
      guard relay?.origin == client.origin else { return }
      if sessions != current { sessions = current }
      error = ""
      openPending()
    } catch { if relay?.origin == client.origin { self.error = error.localizedDescription } }
  }

  func openPending() {
    guard let pendingID, relay != nil else { return }
    if let item = sessions.first(where: { $0.id.caseInsensitiveCompare(pendingID) == .orderedSame }) {
      selected = item
    } else {
      error = String(localized: "The linked session was not found on this relay.")
    }
    self.pendingID = nil
    pairingHost = nil
  }

  private func handleIncomingURL(_ url: URL) {
    if relay == nil && credential.isEmpty && selected == nil && !terminalCoverPresented {
      receive(url)
      return
    }
    let hasCompactPreviewCover =
      !(UIDevice.current.userInterfaceIdiom == .pad && sizeClass == .regular) && selected != nil
    if terminalCoverPresented || hasCompactPreviewCover {
      coverLinkPrompt = url
    } else {
      prompt = .open(url)
    }
  }

  func receive(_ url: URL) {
    let scheme = url.scheme?.lowercased()
    let urlHost = url.host?.lowercased()
    if scheme == "termove", urlHost == "relay", url.path == "/v1", url.user == nil,
      url.password == nil, url.port == nil, url.fragment == nil,
      let q = URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems,
      q.allSatisfy({ ["endpoint", "id"].contains($0.name) }),
      Set(q.map(\.name)).count == q.count,
      let target = q.first(where: { $0.name == "endpoint" })?.value,
      let parsed = try? Relay(target, token: "validate-address"), parsed.origin.scheme == "https"
    {
      let requested = q.first(where: { $0.name == "id" })?.value
      if let requested, UUID(uuidString: requested) == nil {
        error = String(localized: "Invalid task in the pairing link.")
        return
      }
      selected = nil
      pendingID = requested?.lowercased()
      if relay?.origin == parsed.origin {
        Task { await refresh() }
        return
      }
      relay = nil
      sessions = []
      choose(parsed.origin.absoluteString)
      pairingHost = parsed.origin.host
      return
    }
    guard scheme == "termove", urlHost == "session", url.path == "/v1",
      url.user == nil, url.password == nil, url.port == nil, url.fragment == nil,
      let q = URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems,
      Set(q.map(\.name)).count == q.count
    else {
      error = String(localized: "This pairing link is invalid. Open a personal relay link from the host.")
      return
    }
    let sshHost = q.first(where: { $0.name == "host" })?.value?.trimmingCharacters(in: .whitespacesAndNewlines)
    if let sshHost, !sshHost.isEmpty, !isValidPairingHost(sshHost) {
      error = String(localized: "This pairing link is invalid. Open a personal relay link from the host.")
      return
    }
    guard let id = q.first(where: { $0.name == "id" })?.value else {
      if let sshHost, !sshHost.isEmpty {
        selected = nil
        pendingID = nil
        pairingHost = sshHost
        error = String(localized: "This is an SSH host link for \(sshHost). On iPhone and iPad, open Manage relay devices on that host to pair via HTTPS relay.")
      } else {
        error = String(localized: "This pairing link is invalid. Open a personal relay link from the host.")
      }
      return
    }
    guard UUID(uuidString: id) != nil else {
      error = String(localized: "Invalid task in the pairing link.")
      return
    }
    pendingID = id.lowercased()
    pairingHost = sshHost
    selected = nil
    if let activeRelay = relay {
      let activeHost = activeRelay.origin.host?.lowercased()
      let targetHost = sshHost?.trimmingCharacters(in: CharacterSet(charactersIn: "[]")).lowercased()
      if targetHost == nil || targetHost?.isEmpty == true || activeHost == targetHost {
        Task { await refresh() }
      } else if let sshHost {
        error = String(localized: "Linked session is on \(sshHost). Tap Change host to connect to the relay for \(sshHost).")
      }
    }
  }

  var body: some View {
    Group {
      if UIDevice.current.userInterfaceIdiom == .pad && sizeClass == .regular {
        GeometryReader { geometry in
          NavigationSplitView(columnVisibility: $columns) {
            hostList.navigationSplitViewColumnWidth(min: 260, ideal: 320)
          } detail: {
            NavigationStack {
              if let relay, let item = selected {
                PreviewScreen(
                  relay: relay,
                  hostDisplayName: friendlyHostDisplayName(
                    savedName: hosts[relay.origin.absoluteString],
                    origin: relay.origin
                  ),
                  session: sessions.first { $0.id == item.id } ?? item,
                  close: { selected = nil },
                  incomingLink: $coverLinkPrompt,
                  terminalPresented: $terminalCoverPresented,
                  onConfirmLink: { url in receive(url) }
                ).id(item.id)
              } else {
                Text("Choose a session to preview its latest output.")
              }
            }
          }.navigationSplitViewStyle(.balanced)
            .onChange(of: selected?.id) { _ in
              columns = selected != nil && geometry.size.width < 840 ? .detailOnly : .all
            }
            .onChange(of: geometry.size.width) { width in
              columns = selected != nil && width < 840 ? .detailOnly : .all
            }
        }
      } else {
        NavigationStack { hostList }
          .fullScreenCover(item: $selected) { item in
            if let relay {
              NavigationStack {
                PreviewScreen(
                  relay: relay,
                  hostDisplayName: friendlyHostDisplayName(
                    savedName: hosts[relay.origin.absoluteString],
                    origin: relay.origin
                  ),
                  session: sessions.first { $0.id == item.id } ?? item,
                  close: { selected = nil },
                  incomingLink: $coverLinkPrompt,
                  terminalPresented: $terminalCoverPresented,
                  onConfirmLink: { url in receive(url) }
                )
              }
            }
          }
      }
    }
    .onOpenURL { url in
      handleIncomingURL(url)
    }
    .fullScreenCover(isPresented: $hostFilesOpen) {
      if let relay {
        FilesScreen(relay: relay)
      }
    }
    .alert(
      prompt?.title ?? "",
      isPresented: Binding(get: { prompt != nil }, set: { if !$0 { prompt = nil } }),
      presenting: prompt
    ) { choice in
      confirmationActions(choice)
      Button("Cancel", role: .cancel) { prompt = nil }.accessibilityIdentifier("cancel-host-prompt")
    } message: { choice in
      switch choice {
      case .open(let link):
        Text(verbatim: pairingLinkAlertText(link))
      case .leave:
        Text("Running tasks stay on \(relay?.origin.absoluteString ?? address).")
      case .forgetHost(let endpoint), .removeKey(let endpoint):
        Text("\(endpoint) · This works offline. The host owner can also revoke this device.")
      }
    }
  }

  var hostList: some View {
      List {
        if let relay {
          Section("Connected host") {
            let endpoint = relay.origin.absoluteString
            let displayName = friendlyHostDisplayName(savedName: hosts[endpoint], origin: relay.origin)
            Label(displayName, systemImage: "desktopcomputer")
            if displayName != endpoint { Text(endpoint).font(.caption).foregroundStyle(.secondary) }
            Button {
              hostFilesOpen = true
            } label: {
              Label("Browse host files", systemImage: "folder")
            }.accessibilityIdentifier("host-files")
            Button("Privacy policy") { showingPolicy = true }.accessibilityIdentifier("privacy-policy")
            Button("Change host") {
              prompt = .leave
            }.accessibilityIdentifier("change-host")
          }
          Section("Sessions") {
            if sessions.isEmpty {
              Text("Create a persistent session on the host to see it here.").foregroundStyle(
                .secondary)
            }
            ForEach(sessions) { item in
              Button {
                selected = item
              } label: {
                HStack {
                  VStack(alignment: .leading) {
                    Text(item.name).foregroundStyle(.primary)
                    Text(item.status).font(.caption)
                      .foregroundStyle(.secondary)
                    if let pending = item.pendingapprovals, pending > 0 { Text("Pending approvals: \(pending)").font(.caption) }
                  }
                  Spacer()
                  Image(systemName: "chevron.right").foregroundStyle(.secondary)
                }
              }.accessibilityIdentifier("session-" + item.id)
            }
          }
        } else {
          Section {
            Label("Pair your computer", systemImage: "desktopcomputer").font(.headline)
              .accessibilityIdentifier("pairing-guide")
            Text("Create a session in Hosts and sessions on your computer. Start its HTTPS relay, then enroll this device under Manage relay devices.")
              .font(.subheadline)
            DisclosureGroup("Setup and troubleshooting") {
              Text("1. Create a persistent session on the computer in Hosts and sessions.")
              Text("2. Start the host’s relay on your private network with a trusted TLS certificate. Use the name on that certificate.")
              Text("3. Open Manage relay devices on the computer. Enroll this device and transfer its one-time credential privately.")
              Text("4. Verify the HTTPS address before entering the credential. It grants access to all sessions and files of this host account.")
              Text("Cannot connect?").font(.headline)
              Text("Check that the computer is awake and the relay port is reachable. For a LAN, allow Termove in Settings → Privacy & Security → Local Network. For a revoked credential, enroll again on the computer.")
            }
          }
          if !hosts.isEmpty {
            DisclosureGroup("Saved hosts") {
              ForEach(hosts.keys.sorted(), id: \.self) { key in
                Button { choose(key) } label: {
                  VStack(alignment: .leading) {
                    Text(hosts[key] ?? key)
                    Text(key).font(.caption).foregroundStyle(.secondary)
                  }
                }.disabled(busy)
                  .swipeActions {
                    Button("Forget host", role: .destructive) { prompt = .forgetHost(key) }
                  }
              }
            }
          }
          Section {
            TextField("Host name (optional)", text: $hostName)
            TextField("https://host.example:9443", text: $address)
              .accessibilityIdentifier("relay-address")
              .textContentType(.URL).keyboardType(.URL).textInputAutocapitalization(.never)
              .autocorrectionDisabled()
              .submitLabel(.next)
              .onSubmit {
                if origin.isEmpty { error = String(localized: "Invalid relay address.") }
                else { credentialFocused = true }
              }
              .onChange(of: origin) { newOrigin in
                hasSavedKey = false
                if let savedName = hosts[newOrigin] { hostName = savedName }
                else if hosts.values.contains(hostName) { hostName = "" }
              }
              .task(id: origin) {
                let endpoint = origin
                guard !endpoint.isEmpty else { return }
                do { try await Task.sleep(nanoseconds: 250_000_000) } catch { return }
                let stored = await Task.detached {
                  !DeviceKey.read(endpoint).isEmpty
                }.value
                guard !Task.isCancelled, origin == endpoint else { return }
                if hasSavedKey != stored { hasSavedKey = stored }
              }
            SecureField("Device credential", text: Binding(get: { credentialForAddress }, set: {
              if !credentialOrigin.isEmpty { drafts[credentialOrigin] = credential }
              credential = $0
              credentialOrigin = origin
            })).textInputAutocapitalization(.never)
              .focused($credentialFocused)
              .accessibilityIdentifier("relay-credential")
              .autocorrectionDisabled()
              .disabled(origin.isEmpty)
              .onSubmit { if !busy { Task { await connect() } } }
            if hasSavedKey {
              Button("Use saved credential") {
                if !credentialOrigin.isEmpty && credentialOrigin != origin {
                  drafts[credentialOrigin] = credential
                }
                let stored = DeviceKey.read(origin)
                drafts[origin] = stored
                credential = stored
                credentialOrigin = origin
              }
              Button("Delete saved credential…", role: .destructive) { prompt = .removeKey(origin) }
                .accessibilityIdentifier("remove-credential")
            }
            Toggle("Save credential in Keychain", isOn: $remember)
          } header: {
            Text("Your relay")
          } footer: {
            Text(
              "On your host, run wsh session relay enroll with a device name to get a credential.")
          }.disabled(busy)
          DisclosureGroup("Open a pairing link") {
            TextField("termove://…", text: $linkText).textInputAutocapitalization(.never).autocorrectionDisabled()
            Button("Review link") {
              if let url = URL(string: linkText.trimmingCharacters(in: .whitespacesAndNewlines)) { prompt = .open(url) }
              else { error = String(localized: "Invalid pairing link.") }
            }
          }
          if let pairingHost {
            Text(
              "Linked session on \(pairingHost). Connect to the relay for that host to preview it.")
          }
        }
        if !error.isEmpty {
          Section {
            Text(verbatim: error).foregroundStyle(.red)
          }
        }
      }
      .safeAreaInset(edge: .bottom) {
        if relay == nil {
          Button {
            Task { await connect() }
          } label: {
            HStack {
              if busy { ProgressView() }
              Text(busy ? LocalizedStringKey("Connecting…") : "Connect")
            }.frame(maxWidth: .infinity)
          }
          .buttonStyle(.borderedProminent)
          .accessibilityLabel(busy ? Text("Connecting…") : Text("Connect"))
          .accessibilityIdentifier("connect-host")
          .disabled(busy || origin.isEmpty || credentialForAddress.isEmpty)
          .padding(.horizontal)
          .padding(.vertical, 6)
          .background(.bar)
        }
      }
      .navigationTitle("Sessions")
      .sheet(isPresented: $showingPolicy) { PrivacyPolicyView() }
      .refreshable { await refresh() }
      .toolbar {
        if relay == nil {
          Button("Privacy policy") { showingPolicy = true }.accessibilityIdentifier("privacy-policy")
        } else {
          Button {
            Task { await refresh() }
          } label: {
            Image(systemName: "arrow.clockwise")
          }.accessibilityLabel("Refresh sessions").disabled(busy)
        }
      }
      .task(id: relay?.origin) {
        guard relay != nil else { return }
        while !Task.isCancelled {
          do { try await Task.sleep(nanoseconds: 8_000_000_000) } catch { return }
          if phase == .active { await refresh() }
        }
      }
      .onChange(of: phase) { if $0 == .active && relay != nil { Task { await refresh() } } }
      .onAppear {
        guard !initialized else { return }
        initialized = true
        hosts = (try? JSONDecoder().decode([String: String].self, from: hostData)) ?? [:]
        let legacy = saved
        if let normalized = try? Relay.canonicalOrigin(legacy).absoluteString {
          if legacy != normalized {
            let old = DeviceKey.read(legacy)
            if !old.isEmpty {
              do {
                if DeviceKey.read(normalized).isEmpty { try DeviceKey.save(normalized, old) }
                try DeviceKey.forget(legacy)
              } catch { self.error = error.localizedDescription }
            }
          }
          choose(normalized)
          storeHost(normalized)
          saved = normalized
        }
      }
  }

  @ViewBuilder private func confirmationActions(_ choice: Prompt) -> some View {
    switch choice {
    case .open(let link):
      Button("Open link") {
        self.prompt = nil
        receive(link)
      }.accessibilityIdentifier("confirm-open-link")
    case .leave:
      Button("Change host") {
        self.prompt = nil
        UIApplication.shared.sendAction(#selector(UIResponder.resignFirstResponder), to: nil, from: nil, for: nil)
        let keySaved = !origin.isEmpty && !DeviceKey.read(origin).isEmpty
        if hasSavedKey != keySaved { hasSavedKey = keySaved }
        drafts.removeAll()
        credential = keySaved ? DeviceKey.read(origin) : ""
        credentialOrigin = origin
        relay = nil
        sessions = []
        selected = nil
        error = ""
      }.accessibilityIdentifier("confirm-change-host")
    case .forgetHost(let endpoint):
      Button("Forget host", role: .destructive) {
        do {
          try DeviceKey.forget(endpoint)
          hosts.removeValue(forKey: endpoint)
          hostData = try JSONEncoder().encode(hosts)
          drafts.removeValue(forKey: endpoint)
          if saved == endpoint { saved = "" }
          if credentialOrigin == endpoint { credential = ""; credentialOrigin = "" }
          if origin == endpoint { address = ""; hostName = ""; hasSavedKey = false }
          error = ""
        } catch { self.error = error.localizedDescription }
      }
    case .removeKey(let endpoint):
      Button("Delete credential", role: .destructive) {
        self.prompt = nil
        do {
          try DeviceKey.forget(endpoint)
          drafts.removeValue(forKey: endpoint)
          if credentialOrigin == endpoint { credential = "" }
          if origin == endpoint { hasSavedKey = false }
          error = String(localized: "Saved credential removed from this device.")
        } catch { self.error = error.localizedDescription }
      }.accessibilityIdentifier("confirm-remove-credential")
    }
  }
}

struct PreviewScreen: View {
  private enum ActiveCover: String, Identifiable {
    case files, git, terminal
    var id: String { rawValue }
  }
  @State private var activeCover: ActiveCover?
  let relay: Relay
  let hostDisplayName: String
  let session: RemoteSession
  var close: (() -> Void)? = nil
  @Binding var incomingLink: URL?
  @Binding var terminalPresented: Bool
  var onConfirmLink: ((URL) -> Void)? = nil
  @State private var history: String?
  @State private var failure = ""
  @State private var confirming = false
  @State private var takeoverController = ""
  @State private var checkingController = false
  @State private var takeoverError = ""
  @Environment(\.dismiss) private var dismiss

  init(
    relay: Relay,
    hostDisplayName: String? = nil,
    session: RemoteSession,
    close: (() -> Void)? = nil,
    incomingLink: Binding<URL?> = .constant(nil),
    terminalPresented: Binding<Bool> = .constant(false),
    onConfirmLink: ((URL) -> Void)? = nil
  ) {
    self.relay = relay
    self.hostDisplayName = hostDisplayName ?? friendlyHostDisplayName(savedName: nil, origin: relay.origin)
    self.session = session
    self.close = close
    self._incomingLink = incomingLink
    self._terminalPresented = terminalPresented
    self.onConfirmLink = onConfirmLink
  }

  func preview() async {
    history = nil
    failure = ""
    do { history = try await relay.preview(session.id) } catch {
      failure = error.localizedDescription
    }
  }
  func reviewTakeover() async {
    checkingController = true
    takeoverError = ""
    defer { checkingController = false }
    do {
      guard
        let current = try await relay.sessions().first(where: {
          $0.id.caseInsensitiveCompare(session.id) == .orderedSame && $0.running
        })
      else {
        takeoverError = String(localized: "Task ended")
        return
      }
      takeoverController = current.controller
      confirming = true
    } catch { takeoverError = error.localizedDescription }
  }
  var body: some View {
    VStack(alignment: .leading, spacing: 12) {
      Text(hostDisplayName + " · " + session.status).font(.subheadline).foregroundStyle(.secondary)
      Text("Screen preview").font(.headline).accessibilityIdentifier("preview-heading")
      if let history {
        ScrollViewReader { proxy in ScrollView([.horizontal, .vertical]) {
          Text(history.isEmpty ? String(localized: "No output yet.") : history).font(
            .system(.caption, design: .monospaced)
          ).textSelection(.enabled).accessibilityIdentifier("preview-output").id("output")
        }.onAppear { proxy.scrollTo("output", anchor: .bottomLeading) }
        }.frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
        HStack(spacing: 12) {
          Button("Files") { runWhenPresentationIdle { activeCover = .files } }.accessibilityIdentifier("session-files")
          Button("Git") { runWhenPresentationIdle { activeCover = .git } }.accessibilityIdentifier("session-git")
        }
        Button("Refresh preview") { Task { await preview() } }.accessibilityIdentifier("refresh-preview")
        if session.running {
          Button("Take control") { Task { await reviewTakeover() } }
            .buttonStyle(.borderedProminent).disabled(checkingController).accessibilityIdentifier("request-takeover")
          if !takeoverError.isEmpty { Text(takeoverError).foregroundStyle(.red) }
        } else {
          Text("Task ended").foregroundStyle(.secondary)
        }
      } else if !failure.isEmpty {
        Text(failure).foregroundStyle(.red)
        Button("Retry") { Task { await preview() } }
        Spacer()
      } else {
        ProgressView()
        Spacer()
      }
    }.padding().navigationTitle(session.name).navigationBarTitleDisplayMode(.inline)
      .toolbar { ToolbarItem(placement: .cancellationAction) {
        Button("Close") { if let close { close() } else { dismiss() } }.accessibilityIdentifier("close-preview")
      } }
      .alert("Take control of this session?", isPresented: $confirming) {
        Button("Cancel", role: .cancel) { confirming = false }
        Button("Take control") {
          confirming = false
          runWhenPresentationIdle { activeCover = .terminal }
        }.accessibilityIdentifier("confirm-takeover")
      } message: {
        Text("Current controller: \(takeoverController). Taking control disconnects any active controller. The task keeps running.")
      }
      .fullScreenCover(item: $activeCover) { cover in
        switch cover {
        case .git:
          GitScreen(relay: relay, session: session)
        case .files:
          FilesScreen(relay: relay, session: session)
        case .terminal:
          NavigationStack {
            TerminalScreen(
              relay: relay,
              session: session,
              incomingLink: $incomingLink,
              onConfirmLink: { url in
                activeCover = nil
                terminalPresented = false
                if let close { close() } else { dismiss() }
                onConfirmLink?(url)
              }
            )
          }
        }
      }
      .alert(
        "Open this pairing link?",
        isPresented: Binding(
          get: { activeCover != .terminal && incomingLink != nil },
          set: { if !$0 && activeCover != .terminal { incomingLink = nil } }
        ),
        presenting: incomingLink
      ) { link in
        Button("Open link") {
          incomingLink = nil
          if let close { close() } else { dismiss() }
          onConfirmLink?(link)
        }.accessibilityIdentifier("confirm-open-link")
        Button("Cancel", role: .cancel) { incomingLink = nil }.accessibilityIdentifier("cancel-host-prompt")
      } message: { link in
        Text(verbatim: pairingLinkAlertText(link))
      }
      .onChange(of: activeCover) { terminalPresented = ($0 == .terminal) }
      .onDisappear {
        if activeCover != .terminal { terminalPresented = false }
      }
      .task { await preview() }
  }
}
