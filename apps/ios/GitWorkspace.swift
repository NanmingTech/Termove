import SwiftUI
import UIKit
import WebKit

struct GitScreen: View {
  let relay: Relay
  let session: RemoteSession
  @Environment(\.dismiss) private var dismiss
  var body: some View {
    NavigationStack {
      GitWorkspace(relay: relay, session: session.id)
        .navigationTitle("Git").navigationBarTitleDisplayMode(.inline)
        .toolbar { ToolbarItem(placement: .cancellationAction) {
          Button("Close") { dismiss() }.accessibilityIdentifier("close-git")
        } }
    }
  }
}

private struct GitWorkspace: UIViewRepresentable {
  let relay: Relay
  let session: String
  @Environment(\.locale) var locale
  func makeCoordinator() -> Bridge {
    Bridge(relay: relay, session: session, zh: Bundle.main.preferredLocalizations.first?.hasPrefix("zh") ?? locale.identifier.hasPrefix("zh"))
  }
  func makeUIView(context: Context) -> WKWebView {
    let config = WKWebViewConfiguration()
    config.websiteDataStore = .nonPersistent()
    config.userContentController.addScriptMessageHandler(context.coordinator, contentWorld: .page, name: "git")
    let view = WKWebView(frame: .zero, configuration: config)
    let bg = UIColor(red: 16.0 / 255.0, green: 18.0 / 255.0, blue: 22.0 / 255.0, alpha: 1.0)
    view.isOpaque = false
    view.backgroundColor = bg
    view.scrollView.backgroundColor = bg
    view.navigationDelegate = context.coordinator
    if let url = Bundle.main.url(forResource: "index", withExtension: "html", subdirectory: "git-ui") {
      view.loadFileURL(url, allowingReadAccessTo: url.deletingLastPathComponent())
    }
    return view
  }
  func updateUIView(_ view: WKWebView, context: Context) {}
  static func dismantleUIView(_ view: WKWebView, coordinator: Bridge) {
    view.configuration.userContentController.removeScriptMessageHandler(forName: "git", contentWorld: .page)
  }

  @MainActor final class Bridge: NSObject, WKScriptMessageHandlerWithReply, WKNavigationDelegate {
    let relay: Relay
    let session: String
    let zh: Bool
    static var drafts = [String: String]()
    var scope: String { relay.origin.absoluteString + "/" + session }
    init(relay: Relay, session: String, zh: Bool) {
      self.relay = relay
      self.session = session
      self.zh = zh
    }
    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction,
                 decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
      let url = Bundle.main.url(forResource: "index", withExtension: "html", subdirectory: "git-ui")
      decisionHandler(action.request.url == url && action.targetFrame?.isMainFrame == true ? .allow : .cancel)
    }
    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage,
                               replyHandler: @escaping (Any?, String?) -> Void) {
      guard message.frameInfo.isMainFrame, let body = message.body as? String, body.utf8.count <= 1024 * 1024,
        let obj = try? JSONSerialization.jsonObject(with: Data(body.utf8)) as? [String: Any],
        let op = obj["op"] as? String else { replyHandler(nil, "invalid"); return }
      Task {
        let q = obj
        let key = "github:" + relay.origin.absoluteString
        do {
          let response: [String: Any]
          switch op {
          case "settings":
            response = ["host": relay.origin.absoluteString, "zh": zh, "confirmWrites": true, "draft": Self.drafts[scope] ?? ""]
          case "draft":
            Self.drafts[scope] = q["value"] as? String
            response = [:]
          default:
            let account = GitAccount(key: key) { input in
              try await self.relay.git(self.session, request: input)
            }
            response = try await account.request(q)
          }
          let data = try JSONSerialization.data(withJSONObject: response)
          replyHandler(String(decoding: data, as: UTF8.self), nil)
        } catch let failure as RelayError where failure.status != nil {
          replyHandler(#"{"error":"credential"}"#, nil)
        } catch let failure as URLError {
          let tls = [.secureConnectionFailed, .serverCertificateUntrusted, .serverCertificateHasBadDate, .serverCertificateHasUnknownRoot] as [URLError.Code]
          replyHandler(tls.contains(failure.code) ? #"{"error":"tls"}"# : #"{"error":"network"}"#, nil)
        } catch {
          replyHandler(#"{"error":"unavailable"}"#, nil)
        }
      }
    }
  }
}
