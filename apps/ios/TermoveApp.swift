import SwiftUI
import UIKit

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

@main struct TermoveApp: App {
  var body: some Scene { WindowGroup { HostScreen() } }
}

struct HostScreen: View {
  private enum Prompt {
    case open(URL)
    case leave
    case removeKey(String)
    var title: LocalizedStringKey {
      switch self {
      case .open: return "Open this pairing link?"
      case .leave: return "Leave this host?"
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
  @State private var hasSavedGitKey = false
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
    hasSavedGitKey = !origin.isEmpty && !DeviceKey.read("github:" + origin).isEmpty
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
          self.error = "Connected for this visit. Keychain could not save this credential."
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
      error = "The linked session was not found on this relay."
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
        error = "Invalid task in the pairing link."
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
      error = "This pairing link is invalid. Open a personal relay link from the host."
      return
    }
    let sshHost = q.first(where: { $0.name == "host" })?.value?.trimmingCharacters(in: .whitespacesAndNewlines)
    guard let id = q.first(where: { $0.name == "id" })?.value else {
      if let sshHost, !sshHost.isEmpty {
        selected = nil
        pendingID = nil
        pairingHost = sshHost
        error = "This is an SSH host link for \(sshHost). On iPhone and iPad, open Manage relay devices on that host to pair via HTTPS relay."
      } else {
        error = "This pairing link is invalid. Open a personal relay link from the host."
      }
      return
    }
    guard UUID(uuidString: id) != nil else {
      error = "Invalid task in the pairing link."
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
        error = "Linked session is on \(sshHost). Tap Change host to connect to the relay for \(sshHost)."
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
      case .open:
        Text("Review the host and authenticate independently before taking control.")
      case .leave:
        Text("Running tasks stay on \(relay?.origin.absoluteString ?? address).")
      case .removeKey(let endpoint):
        Text("\(endpoint) · This works offline. The host owner can also revoke this device.")
      }
    }
  }

  var hostList: some View {
      List {
        if let relay {
          Section("Connected host") {
            Label((hosts[relay.origin.absoluteString] ?? relay.origin.absoluteString), systemImage: "desktopcomputer")
            Text(relay.origin.absoluteString).font(.caption)
            Button {
              hostFilesOpen = true
            } label: {
              Label("Browse host files", systemImage: "folder")
            }.accessibilityIdentifier("host-files")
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
          if !hosts.isEmpty {
            DisclosureGroup("Saved hosts") {
              ForEach(hosts.keys.sorted(), id: \.self) { key in
                Button { choose(key) } label: {
                  VStack(alignment: .leading) {
                    Text(hosts[key] ?? key)
                    Text(key).font(.caption).foregroundStyle(.secondary)
                  }
                }.disabled(busy)
              }
            }
          }
          Section {
            TextField("Host name (optional)", text: $hostName)
            TextField("https://host.example:9443", text: $address)
              .accessibilityIdentifier("relay-address")
              .textContentType(.URL).keyboardType(.URL).textInputAutocapitalization(.never)
              .autocorrectionDisabled()
              .onChange(of: origin) { newOrigin in
                hasSavedKey = false
                hasSavedGitKey = false
                if let savedName = hosts[newOrigin] { hostName = savedName }
                else if hosts.values.contains(hostName) { hostName = "" }
              }
              .task(id: origin) {
                let endpoint = origin
                guard !endpoint.isEmpty else { return }
                do { try await Task.sleep(nanoseconds: 250_000_000) } catch { return }
                let stored = await Task.detached {
                  (!DeviceKey.read(endpoint).isEmpty, !DeviceKey.read("github:" + endpoint).isEmpty)
                }.value
                guard !Task.isCancelled, origin == endpoint else { return }
                if hasSavedKey != stored.0 { hasSavedKey = stored.0 }
                if hasSavedGitKey != stored.1 { hasSavedGitKey = stored.1 }
              }
            SecureField("Device credential", text: Binding(get: { credentialForAddress }, set: {
              if !credentialOrigin.isEmpty { drafts[credentialOrigin] = credential }
              credential = $0
              credentialOrigin = origin
            })).textInputAutocapitalization(.never)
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
            if hasSavedGitKey {
              Button("Clear GitHub credential", role: .destructive) {
                do {
                  try DeviceKey.forget("github:" + origin)
                  hasSavedGitKey = false
                  error = "Saved credential removed from this device."
                } catch { self.error = error.localizedDescription }
              }
            }
            Toggle("Save credential in Keychain", isOn: $remember)
          } header: {
            Text("Your relay")
          } footer: {
            Text(
              "On your host, run wsh session relay enroll with a device name to get a credential.")
          }.disabled(busy)
          DisclosureGroup("Set up a private relay") {
            Text("1. Create a persistent session on the computer in Hosts and sessions.")
            Text("2. Start the host’s relay on your private network with a trusted TLS certificate. Use the name on that certificate.")
            Text("3. Open Manage relay devices on the computer. Enroll this device and transfer its one-time credential privately.")
            Text("4. Open its personal relay link using the system camera, or paste it here. Enter the credential and connect.")
          }
          DisclosureGroup("Open a pairing link") {
            TextField("termove://…", text: $linkText).textInputAutocapitalization(.never).autocorrectionDisabled()
            Button("Review link") {
              if let url = URL(string: linkText.trimmingCharacters(in: .whitespacesAndNewlines)) { prompt = .open(url) }
              else { error = "Invalid pairing link." }
            }
          }
          if let pairingHost {
            Text(
              "Linked session on \(pairingHost). Connect to the relay for that host to preview it.")
          }
        }
        if !error.isEmpty {
          Section {
            Text(LocalizedStringKey(error)).foregroundStyle(.red)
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
              Text(busy ? "Connecting…" : "Connect")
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
      .refreshable { await refresh() }
      .toolbar {
        if relay != nil {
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
        let gitSaved = !origin.isEmpty && !DeviceKey.read("github:" + origin).isEmpty
        if hasSavedGitKey != gitSaved { hasSavedGitKey = gitSaved }
        let keySaved = !origin.isEmpty && !DeviceKey.read(origin).isEmpty
        if hasSavedKey != keySaved { hasSavedKey = keySaved }
        relay = nil
        sessions = []
        selected = nil
        error = ""
      }.accessibilityIdentifier("confirm-change-host")
    case .removeKey(let endpoint):
      Button("Delete credential", role: .destructive) {
        self.prompt = nil
        do {
          try DeviceKey.forget(endpoint)
          drafts.removeValue(forKey: endpoint)
          if credentialOrigin == endpoint { credential = "" }
          if origin == endpoint { hasSavedKey = false }
          error = "Saved credential removed from this device."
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
  @State private var pendingInsertedPath = ""
  let relay: Relay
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
    session: RemoteSession,
    close: (() -> Void)? = nil,
    incomingLink: Binding<URL?> = .constant(nil),
    terminalPresented: Binding<Bool> = .constant(false),
    onConfirmLink: ((URL) -> Void)? = nil
  ) {
    self.relay = relay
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
      Text(relay.origin.absoluteString + " · " + session.status).font(.subheadline).foregroundStyle(.secondary)
      Text("Screen preview").font(.headline).accessibilityIdentifier("preview-heading")
      if let history {
        ScrollViewReader { proxy in ScrollView([.horizontal, .vertical]) {
          Text(history.isEmpty ? "No output yet." : history).font(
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
          FilesScreen(
            relay: relay,
            session: session,
            onInsertPath: session.running
              ? { path in
                pendingInsertedPath = path
                Task { await reviewTakeover() }
              }
              : nil
          )
        case .terminal:
          NavigationStack {
            TerminalScreen(
              relay: relay,
              session: session,
              initialDraft: pendingInsertedPath,
              incomingLink: $incomingLink,
              onConfirmLink: { url in
                activeCover = nil
                terminalPresented = false
                if let close { close() } else { dismiss() }
                onConfirmLink?(url)
              }
            )
          }.onAppear { pendingInsertedPath = "" }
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
      } message: { _ in
        Text("Review the host and authenticate independently before taking control.")
      }
      .onChange(of: activeCover) { terminalPresented = ($0 == .terminal) }
      .onDisappear {
        if activeCover != .terminal { terminalPresented = false }
      }
      .task { await preview() }
  }
}
