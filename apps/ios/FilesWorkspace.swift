import PhotosUI
import SwiftUI
import UIKit
import UniformTypeIdentifiers
import WebKit

struct FilesScreen: View {
  let relay: Relay
  var session: RemoteSession? = nil
  var onInsertPath: ((String) -> Void)? = nil
  @Environment(\.dismiss) private var dismiss
  @State private var titleText = ""

  var body: some View {
    NavigationStack {
      FilesWorkspace(
        relay: relay,
        session: session?.id,
        onTitleChange: { titleText = $0 },
        onInsertPath: onInsertPath == nil
          ? nil
          : { path in
            onInsertPath?(path)
            dismiss()
          }
      )
      .navigationTitle(titleText.isEmpty ? String(localized: "Files") : titleText)
      .navigationBarTitleDisplayMode(.inline)
      .toolbar {
        ToolbarItem(placement: .cancellationAction) {
          Button("Close") { dismiss() }.accessibilityIdentifier("close-files")
        }
      }
    }
  }
}

private struct FilesWorkspace: UIViewRepresentable {
  let relay: Relay
  let session: String?
  let onTitleChange: (String) -> Void
  let onInsertPath: ((String) -> Void)?
  @Environment(\.locale) var locale

  func makeCoordinator() -> Bridge {
    Bridge(
      relay: relay,
      session: session,
      zh: Bundle.main.preferredLocalizations.first?.hasPrefix("zh") ?? locale.identifier.hasPrefix("zh"),
      onTitleChange: onTitleChange,
      onInsertPath: onInsertPath
    )
  }

  func makeUIView(context: Context) -> WKWebView {
    let config = WKWebViewConfiguration()
    config.websiteDataStore = .nonPersistent()
    config.userContentController.addScriptMessageHandler(
      context.coordinator, contentWorld: .page, name: "files"
    )
    let view = WKWebView(frame: .zero, configuration: config)
    let bg = UIColor(red: 16.0 / 255.0, green: 18.0 / 255.0, blue: 22.0 / 255.0, alpha: 1.0)
    view.isOpaque = false
    view.backgroundColor = bg
    view.scrollView.backgroundColor = bg
    view.navigationDelegate = context.coordinator
    context.coordinator.webView = view
    if let url = Bundle.main.url(
      forResource: "files-index", withExtension: "html", subdirectory: "files-ui")
    {
      view.loadFileURL(url, allowingReadAccessTo: url.deletingLastPathComponent())
    }
    return view
  }

  func updateUIView(_ view: WKWebView, context: Context) {
    context.coordinator.webView = view
    context.coordinator.onTitleChange = onTitleChange
    context.coordinator.onInsertPath = onInsertPath
  }

  static func dismantleUIView(_ view: WKWebView, coordinator: Bridge) {
    view.configuration.userContentController.removeScriptMessageHandler(
      forName: "files", contentWorld: .page
    )
  }

  @MainActor final class Bridge: NSObject, WKScriptMessageHandlerWithReply, WKNavigationDelegate,
    PHPickerViewControllerDelegate, UIDocumentPickerDelegate
  {
    struct DuplicateDecision {
      let policy: String
      let newName: String
    }

    let relay: Relay
    let session: String?
    let zh: Bool
    var onTitleChange: (String) -> Void
    var onInsertPath: ((String) -> Void)?
    weak var webView: WKWebView?
    static var drafts = [String: [String: Any]]()
    private var pendingUploadDir = "~"
    private var cancelTransferRequested = false
    private var duplicateWaiters = [String: CheckedContinuation<DuplicateDecision, Never>]()
    private var exportCleanupURL: URL?
    private var downloadContinuation: CheckedContinuation<[String: Any], Never>?

    var scope: String { relay.origin.absoluteString + "/" + (session ?? "host") }
    var hostLabel: String {
      relay.origin.host ?? relay.origin.absoluteString
    }

    init(
      relay: Relay,
      session: String?,
      zh: Bool,
      onTitleChange: @escaping (String) -> Void,
      onInsertPath: ((String) -> Void)?
    ) {
      self.relay = relay
      self.session = session
      self.zh = zh
      self.onTitleChange = onTitleChange
      self.onInsertPath = onInsertPath
    }

    func webView(
      _ webView: WKWebView, decidePolicyFor action: WKNavigationAction,
      decisionHandler: @escaping (WKNavigationActionPolicy) -> Void
    ) {
      let url = Bundle.main.url(
        forResource: "files-index", withExtension: "html", subdirectory: "files-ui")
      decisionHandler(
        action.request.url == url && action.targetFrame?.isMainFrame == true ? .allow : .cancel
      )
    }

    private func emitNativeEvent(_ payload: [String: Any]) {
      guard let webView,
        let data = try? JSONSerialization.data(withJSONObject: payload),
        let json = String(data: data, encoding: .utf8)
      else { return }
      webView.evaluateJavaScript(
        "globalThis.onFilesNativeEvent && globalThis.onFilesNativeEvent(\(json))"
      )
    }

    private func topPresenter() -> UIViewController? {
      let scenes = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }
      let window =
        scenes.flatMap(\.windows).first(where: \.isKeyWindow)
        ?? scenes.flatMap(\.windows).first
      var top = window?.rootViewController
      while let presented = top?.presentedViewController {
        top = presented
      }
      return top
    }

    private nonisolated func sanitizeFileName(_ raw: String) -> String {
      let trimmed = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        .replacingOccurrences(of: "/", with: "_")
        .replacingOccurrences(of: "\\", with: "_")
        .replacingOccurrences(of: ":", with: "_")
      return trimmed.isEmpty ? "upload-\(Int(Date().timeIntervalSince1970))" : trimmed
    }

    func picker(_ picker: PHPickerViewController, didFinishPicking results: [PHPickerResult]) {
      picker.dismiss(animated: true)
      guard !results.isEmpty else { return }
      let targetDir = pendingUploadDir
      Task {
        var staged = [URL]()
        defer {
          for url in staged { try? FileManager.default.removeItem(at: url.deletingLastPathComponent()) }
        }
        for item in results {
          if let url = await copyItemProviderToTemp(item.itemProvider, suggested: item.itemProvider.suggestedName) {
            staged.append(url)
          }
        }
        await uploadLocalFiles(staged, toDir: targetDir)
      }
    }

    private func copyItemProviderToTemp(_ provider: NSItemProvider, suggested: String?) async -> URL? {
      let typeId =
        provider.registeredTypeIdentifiers.first(where: {
          UTType($0)?.conforms(to: .image) == true || UTType($0)?.conforms(to: .movie) == true
        }) ?? provider.registeredTypeIdentifiers.first ?? UTType.item.identifier
      return await withCheckedContinuation { continuation in
        provider.loadFileRepresentation(forTypeIdentifier: typeId) { url, _ in
          guard let url else {
            continuation.resume(returning: nil)
            return
          }
          let tempDir = FileManager.default.temporaryDirectory.appendingPathComponent(
            "termove-pick-\(UUID().uuidString)", isDirectory: true)
          try? FileManager.default.createDirectory(at: tempDir, withIntermediateDirectories: true)
          let ext = url.pathExtension
          let base = self.sanitizeFileName(suggested ?? url.deletingPathExtension().lastPathComponent)
          let fileName = ext.isEmpty || base.lowercased().hasSuffix(".\(ext.lowercased())") ? base : "\(base).\(ext)"
          let dest = tempDir.appendingPathComponent(fileName)
          do {
            try FileManager.default.copyItem(at: url, to: dest)
            continuation.resume(returning: dest)
          } catch {
            try? FileManager.default.removeItem(at: tempDir)
            continuation.resume(returning: nil)
          }
        }
      }
    }

    func documentPicker(_ controller: UIDocumentPickerViewController, didPickDocumentsAt urls: [URL]) {
      if let cont = downloadContinuation {
        downloadContinuation = nil
        if let cleanup = exportCleanupURL {
          exportCleanupURL = nil
          try? FileManager.default.removeItem(at: cleanup)
        }
        cont.resume(returning: ["savedPath": urls.first?.lastPathComponent ?? "Files"])
        return
      }
      guard !urls.isEmpty else { return }
      let targetDir = pendingUploadDir
      Task {
        var staged = [URL]()
        defer {
          for url in staged { try? FileManager.default.removeItem(at: url.deletingLastPathComponent()) }
        }
        for url in urls {
          let tempDir = FileManager.default.temporaryDirectory.appendingPathComponent(
            "termove-doc-\(UUID().uuidString)", isDirectory: true)
          try? FileManager.default.createDirectory(at: tempDir, withIntermediateDirectories: true)
          let dest = tempDir.appendingPathComponent(sanitizeFileName(url.lastPathComponent))
          let scoped = url.startAccessingSecurityScopedResource()
          defer { if scoped { url.stopAccessingSecurityScopedResource() } }
          if (try? FileManager.default.copyItem(at: url, to: dest)) != nil {
            staged.append(dest)
          } else {
            try? FileManager.default.removeItem(at: tempDir)
          }
        }
        await uploadLocalFiles(staged, toDir: targetDir)
      }
    }

    func documentPickerWasCancelled(_ controller: UIDocumentPickerViewController) {
      if let cont = downloadContinuation {
        downloadContinuation = nil
        if let cleanup = exportCleanupURL {
          exportCleanupURL = nil
          try? FileManager.default.removeItem(at: cleanup)
        }
        cont.resume(returning: ["cancelled": true])
      }
    }

    private func uploadLocalFiles(_ files: [URL], toDir targetDir: String) async {
      for fileURL in files {
        cancelTransferRequested = false
        let originalName = sanitizeFileName(fileURL.lastPathComponent)
        let totalSize =
          (try? FileManager.default.attributesOfItem(atPath: fileURL.path)[.size] as? NSNumber)?
          .int64Value ?? 0
        let transferId = "up-\(UUID().uuidString)"
        var activeUploadId = ""
        do {
          emitNativeEvent([
            "type": "transferProgress",
            "id": transferId,
            "kind": "upload",
            "name": originalName,
            "done": 0,
            "total": totalSize,
          ])
          var beginRes = try await relay.files(
            session,
            request: [
              "op": "upload_begin",
              "dir": targetDir,
              "name": originalName,
              "size": totalSize,
              "confirmed": true,
            ]
          )
          if let err = beginRes["error"] as? String {
            emitNativeEvent([
              "type": "transferError",
              "id": transferId,
              "kind": "upload",
              "name": originalName,
              "error": err,
            ])
            continue
          }
          var beginData = (beginRes["data"] as? [String: Any]) ?? [:]
          if (beginData["exists"] as? Bool) == true {
            let reqId = UUID().uuidString
            emitNativeEvent([
              "type": "uploadDuplicate",
              "requestId": reqId,
              "name": originalName,
              "existingSize": (beginData["existingSize"] as? NSNumber)?.int64Value ?? 0,
              "suggestedName": (beginData["suggestedName"] as? String) ?? originalName,
            ])
            let decision = await withCheckedContinuation { (cont: CheckedContinuation<DuplicateDecision, Never>) in
              duplicateWaiters[reqId] = cont
            }
            duplicateWaiters.removeValue(forKey: reqId)
            if decision.policy == "skip" {
              emitNativeEvent(["type": "transferCancelled"])
              continue
            }
            beginRes = try await relay.files(
              session,
              request: [
                "op": "upload_begin",
                "dir": targetDir,
                "name": originalName,
                "size": totalSize,
                "conflictPolicy": decision.policy,
                "newName": decision.newName,
                "confirmed": true,
              ]
            )
            if let err = beginRes["error"] as? String {
              emitNativeEvent([
                "type": "transferError",
                "id": transferId,
                "kind": "upload",
                "name": originalName,
                "error": err,
              ])
              continue
            }
            beginData = (beginRes["data"] as? [String: Any]) ?? [:]
          }
          if (beginData["skipped"] as? Bool) == true {
            emitNativeEvent(["type": "transferCancelled"])
            continue
          }

          let finalName = (beginData["name"] as? String) ?? originalName
          activeUploadId = (beginData["uploadId"] as? String) ?? ""
          let handle = try FileHandle(forReadingFrom: fileURL)
          defer { try? handle.close() }
          var offset: Int64 = 0
          var cancelled = false
          while true {
            if cancelTransferRequested {
              cancelled = true
              break
            }
            let chunk = try handle.read(upToCount: 256 * 1024) ?? Data()
            if chunk.isEmpty { break }
            let chunkRes = try await relay.files(
              session,
              request: [
                "op": "upload_chunk",
                "dir": targetDir,
                "uploadId": activeUploadId,
                "offset": offset,
                "data64": chunk.base64EncodedString(),
                "confirmed": true,
              ]
            )
            if let err = chunkRes["error"] as? String {
              throw RelayError(err)
            }
            offset += Int64(chunk.count)
            emitNativeEvent([
              "type": "transferProgress",
              "id": transferId,
              "kind": "upload",
              "name": finalName,
              "done": offset,
              "total": max(totalSize, offset),
            ])
          }

          if cancelled || cancelTransferRequested {
            if !activeUploadId.isEmpty {
              _ = try? await relay.files(
                session,
                request: [
                  "op": "upload_cancel",
                  "dir": targetDir,
                  "uploadId": activeUploadId,
                  "confirmed": true,
                ]
              )
            }
            emitNativeEvent(["type": "transferCancelled"])
            continue
          }

          let commitRes = try await relay.files(
            session,
            request: [
              "op": "upload_commit",
              "dir": targetDir,
              "uploadId": activeUploadId,
              "name": finalName,
              "size": offset,
              "conflictPolicy": "overwrite",
              "confirmed": true,
            ]
          )
          if let err = commitRes["error"] as? String {
            _ = try? await relay.files(
              session,
              request: [
                "op": "upload_cancel",
                "dir": targetDir,
                "uploadId": activeUploadId,
                "confirmed": true,
              ]
            )
            emitNativeEvent([
              "type": "transferError",
              "id": transferId,
              "kind": "upload",
              "name": finalName,
              "error": err,
            ])
            continue
          }
          let entry = (commitRes["data"] as? [String: Any])?["entry"] as? [String: Any]
          emitNativeEvent([
            "type": "uploadComplete",
            "name": finalName,
            "path": (entry?["path"] as? String) ?? "\(targetDir)/\(finalName)",
          ])
        } catch {
          if !activeUploadId.isEmpty {
            _ = try? await relay.files(
              session,
              request: [
                "op": "upload_cancel",
                "dir": targetDir,
                "uploadId": activeUploadId,
                "confirmed": true,
              ]
            )
          }
          emitNativeEvent([
            "type": "transferError",
            "id": transferId,
            "kind": "upload",
            "name": originalName,
            "error": "unavailable",
          ])
        }
      }
    }

    private func performDownload(_ q: [String: Any]) async -> [String: Any] {
      cancelTransferRequested = false
      guard let remotePath = q["path"] as? String, !remotePath.isEmpty else {
        return ["error": "invalid"]
      }
      let fileName = sanitizeFileName((q["name"] as? String) ?? "download")
      let totalSize = (q["size"] as? NSNumber)?.int64Value ?? 0
      let mode = (q["mode"] as? String) ?? "save"
      let transferId = "dl-\(UUID().uuidString)"
      let tempDir = FileManager.default.temporaryDirectory.appendingPathComponent(
        "termove-dl-\(UUID().uuidString)", isDirectory: true)
      do {
        try FileManager.default.createDirectory(at: tempDir, withIntermediateDirectories: true)
        let tempFile = tempDir.appendingPathComponent(fileName)
        FileManager.default.createFile(atPath: tempFile.path, contents: nil)
        let handle = try FileHandle(forWritingTo: tempFile)
        var offset: Int64 = 0
        while true {
          if cancelTransferRequested {
            try? handle.close()
            try? FileManager.default.removeItem(at: tempDir)
            return ["cancelled": true]
          }
          let readRes = try await relay.files(
            session,
            request: [
              "op": "read",
              "path": remotePath,
              "offset": offset,
              "length": 256 * 1024,
              "preview": false,
            ]
          )
          if let err = readRes["error"] as? String {
            try? handle.close()
            try? FileManager.default.removeItem(at: tempDir)
            return ["error": err]
          }
          let data = (readRes["data"] as? [String: Any]) ?? [:]
          let b64 = (data["data64"] as? String) ?? ""
          let chunk = Data(base64Encoded: b64) ?? Data()
          if !chunk.isEmpty {
            try handle.write(contentsOf: chunk)
            offset += Int64(chunk.count)
            emitNativeEvent([
              "type": "transferProgress",
              "id": transferId,
              "kind": "download",
              "name": fileName,
              "done": offset,
              "total": max(totalSize, offset),
            ])
          }
          let eof = (data["eof"] as? Bool) ?? true
          if eof || chunk.isEmpty { break }
        }
        try handle.close()

        guard let presenter = topPresenter() else {
          try? FileManager.default.removeItem(at: tempDir)
          return ["error": "unavailable"]
        }
        if mode == "share" {
          return await withCheckedContinuation { continuation in
            let activity = UIActivityViewController(activityItems: [tempFile], applicationActivities: nil)
            if let pop = activity.popoverPresentationController {
              pop.sourceView = self.webView ?? presenter.view
              pop.sourceRect = CGRect(
                x: (self.webView ?? presenter.view).bounds.midX,
                y: 44,
                width: 1,
                height: 1
              )
            }
            activity.completionWithItemsHandler = { _, completed, _, _ in
              try? FileManager.default.removeItem(at: tempDir)
              continuation.resume(
                returning: completed ? ["savedPath": fileName] : ["cancelled": true]
              )
            }
            presenter.present(activity, animated: true)
          }
        } else {
          exportCleanupURL = tempDir
          return await withCheckedContinuation { continuation in
            self.downloadContinuation = continuation
            let exporter = UIDocumentPickerViewController(forExporting: [tempFile], asCopy: true)
            exporter.delegate = self
            presenter.present(exporter, animated: true)
          }
        }
      } catch {
        try? FileManager.default.removeItem(at: tempDir)
        return ["error": "unavailable"]
      }
    }

    func userContentController(
      _ controller: WKUserContentController, didReceive message: WKScriptMessage,
      replyHandler: @escaping (Any?, String?) -> Void
    ) {
      guard message.frameInfo.isMainFrame, let body = message.body as? String,
        body.utf8.count <= 2 * 1024 * 1024,
        let obj = try? JSONSerialization.jsonObject(with: Data(body.utf8)) as? [String: Any],
        let op = obj["op"] as? String
      else {
        replyHandler(nil, "invalid")
        return
      }
      Task {
        do {
          let response: [String: Any]
          switch op {
          case "settings":
            var out: [String: Any] = [
              "host": hostLabel,
              "zh": zh,
              "confirmWrites": true,
              "hasTerminal": onInsertPath != nil,
            ]
            if let savedDraft = Self.drafts[scope] {
              out["draft"] = savedDraft
            }
            response = out
          case "draft":
            if let val = obj["value"] as? [String: Any] {
              Self.drafts[scope] = val
            } else {
              Self.drafts.removeValue(forKey: scope)
            }
            response = [:]
          case "cwdChanged":
            let short = (obj["shortPath"] as? String) ?? "~"
            onTitleChange("\(hostLabel) · \(short)")
            response = [:]
          case "copyPath":
            if let p = obj["path"] as? String, !p.isEmpty {
              UIPasteboard.general.string = p
            }
            response = [:]
          case "copyText":
            if let t = obj["text"] as? String {
              UIPasteboard.general.string = t
            }
            response = [:]
          case "insertPath":
            let raw = ((obj["quotedPath"] as? String) ?? (obj["path"] as? String) ?? "")
            let payload = raw.hasSuffix(" ") ? raw : "\(raw) "
            if let onInsertPath, !raw.isEmpty {
              onInsertPath(payload)
              response = [:]
            } else {
              response = ["error": "unavailable"]
            }
          case "pickUpload":
            pendingUploadDir = (obj["dir"] as? String) ?? "~"
            let source = (obj["source"] as? String) ?? "files"
            if let presenter = topPresenter() {
              if source == "photos" {
                var cfg = PHPickerConfiguration()
                cfg.selectionLimit = 0
                cfg.filter = .any(of: [.images, .videos])
                let picker = PHPickerViewController(configuration: cfg)
                picker.delegate = self
                presenter.present(picker, animated: true)
              } else {
                let picker = UIDocumentPickerViewController(
                  forOpeningContentTypes: [.item], asCopy: true)
                picker.allowsMultipleSelection = true
                picker.delegate = self
                presenter.present(picker, animated: true)
              }
              response = [:]
            } else {
              response = ["error": "unavailable"]
            }
          case "resolveUploadDuplicate":
            if let reqId = obj["requestId"] as? String, let waiter = duplicateWaiters[reqId] {
              waiter.resume(
                returning: DuplicateDecision(
                  policy: (obj["policy"] as? String) ?? "skip",
                  newName: (obj["newName"] as? String) ?? ""
                )
              )
            }
            response = [:]
          case "cancelTransfer":
            cancelTransferRequested = true
            response = [:]
          case "download":
            response = await performDownload(obj)
          default:
            response = try await relay.files(session, request: obj)
          }
          let data = try JSONSerialization.data(withJSONObject: response)
          replyHandler(String(decoding: data, as: UTF8.self), nil)
        } catch let failure as URLError {
          let tls =
            [
              .secureConnectionFailed, .serverCertificateUntrusted, .serverCertificateHasBadDate,
              .serverCertificateHasUnknownRoot,
            ] as [URLError.Code]
          replyHandler(
            tls.contains(failure.code) ? #"{"error":"tls"}"# : #"{"error":"network"}"#, nil
          )
        } catch {
          replyHandler(#"{"error":"unavailable"}"#, nil)
        }
      }
    }
  }
}
