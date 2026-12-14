import Foundation
import Security

struct RemoteSession: Decodable, Identifiable, Equatable {
  let id: String
  let name: String
  let device: String?
  let running: Bool
  let exitcode: Int?
  let pendingapprovals: Int?
  var controller: String { device.flatMap { $0.isEmpty ? nil : $0 } ?? String(localized: "Unknown") }
  var status: String {
    running ? String(localized: "Controller: \(controller)") : exitcode.map { String(localized: "Ended · exit \($0)") } ?? String(localized: "Ended · exit status unknown")
  }
}

struct RelayError: LocalizedError {
  let message: String
  let status: OSStatus?
  init(_ message: String, status: OSStatus? = nil) { self.message = message; self.status = status }
  var errorDescription: String? { NSLocalizedString(message, comment: "") }
}

private final class NoRedirects: NSObject, URLSessionTaskDelegate {
  func urlSession(
    _ session: URLSession, task: URLSessionTask,
    willPerformHTTPRedirection response: HTTPURLResponse, newRequest request: URLRequest,
    completionHandler: @escaping (URLRequest?) -> Void
  ) { completionHandler(nil) }
}

struct Relay {
  let origin: URL
  let token: String
  private static let transport: URLSession = {
    let config = URLSessionConfiguration.ephemeral
    config.timeoutIntervalForRequest = 12
    config.httpShouldSetCookies = false
    config.urlCredentialStorage = nil
    return URLSession(configuration: config, delegate: NoRedirects(), delegateQueue: nil)
  }()

  static func canonicalOrigin(_ address: String) throws -> URL {
    let text = address.trimmingCharacters(in: .whitespacesAndNewlines)
    guard var parts = URLComponents(string: text), let host = parts.host?.lowercased(), !host.isEmpty,
      parts.scheme?.lowercased() == "https"
        || (parts.scheme?.lowercased() == "http" && ["localhost", "127.0.0.1", "[::1]"].contains(host)),
      parts.user == nil, parts.password == nil, parts.query == nil, parts.fragment == nil,
      ["", "/"].contains(parts.path)
    else {
      throw RelayError(
        "Enter the HTTPS origin of your relay, including any custom port, without a path or query."
      )
    }
    parts.scheme = parts.scheme?.lowercased()
    parts.host = host
    parts.path = ""
    if (parts.scheme == "https" && parts.port == 443) || (parts.scheme == "http" && parts.port == 80) {
      parts.port = nil
    }
    guard let url = parts.url else { throw RelayError("Invalid relay address.") }
    return url
  }
  init(_ address: String, token: String) throws {
    let url = try Self.canonicalOrigin(address)
    let credential = token.trimmingCharacters(in: .whitespacesAndNewlines)
    guard !credential.isEmpty else {
      throw RelayError("Enter the device credential issued by your host.")
    }
    self.origin = url
    self.token = credential
  }

  private func request(_ path: String) -> URLRequest {
    var result = URLRequest(url: origin.appendingPathComponent(path))
    result.setValue("Bearer " + token, forHTTPHeaderField: "Authorization")
    return result
  }
  private func fetch<T: Decodable>(_ path: String, _ type: T.Type) async throws -> T {
    let (data, response): (Data, URLResponse)
    do { (data, response) = try await Self.transport.data(for: request(path)) }
    catch let err as URLError where [.serverCertificateUntrusted, .serverCertificateHasBadDate, .serverCertificateHasUnknownRoot, .secureConnectionFailed].contains(err.code) {
      throw RelayError("TLS verification failed. Use the certificate’s host name and a certificate chain trusted by this device.")
    }
    switch (response as? HTTPURLResponse)?.statusCode {
    case 200: return try JSONDecoder().decode(type, from: data)
    case 401:
      throw RelayError("Device credential invalid or revoked. Get a new credential from the host.")
    case 404, 409:
      throw RelayError("This session is unavailable. Refresh the session list and choose an active task.")
    case 503:
      throw RelayError("The relay is reachable, but the host session service is unavailable.")
    default: throw RelayError("This address did not return a Termove relay response.")
    }
  }
  private static func validatedSessionPathID(_ id: String) throws -> String {
    guard UUID(uuidString: id) != nil else {
      throw RelayError("Invalid session identifier.")
    }
    return id.lowercased()
  }

  func sessions() async throws -> [RemoteSession] {
    try await fetch("v1/sessions", [RemoteSession]?.self) ?? []
  }
  func preview(_ id: String) async throws -> String {
    let cleanID = try Self.validatedSessionPathID(id)
    struct Preview: Decodable { let data: String }
    return try await fetch("v1/sessions/\(cleanID)/preview", Preview.self).data
  }
  func git(_ id: String, request payload: [String: Any]) async throws -> [String: Any] {
    guard UUID(uuidString: id) != nil else { throw RelayError("invalid") }
    var req = request("v1/sessions/\(id)/git")
    req.httpMethod = "POST"
    req.setValue("application/json", forHTTPHeaderField: "Content-Type")
    req.httpBody = try JSONSerialization.data(withJSONObject: payload)
    req.timeoutInterval = 120
    let (data, response) = try await Self.transport.data(for: req)
    guard let code = (response as? HTTPURLResponse)?.statusCode else { throw RelayError("network") }
    guard code == 200 else { return ["error": code == 401 ? "auth" : "unavailable"] }
    guard data.count <= 4 * 1024 * 1024,
      let result = try JSONSerialization.jsonObject(with: data) as? [String: Any]
    else { throw RelayError("invalid") }
    return result
  }
  func files(_ id: String? = nil, request payload: [String: Any]) async throws -> [String: Any] {
    let endpointPath: String
    if let id, !id.isEmpty {
      guard UUID(uuidString: id) != nil else { throw RelayError("invalid") }
      endpointPath = "v1/sessions/\(id.lowercased())/files"
    } else {
      endpointPath = "v1/files"
    }
    var req = request(endpointPath)
    req.httpMethod = "POST"
    req.setValue("application/json", forHTTPHeaderField: "Content-Type")
    req.httpBody = try JSONSerialization.data(withJSONObject: payload)
    req.timeoutInterval = 120
    let (data, response) = try await Self.transport.data(for: req)
    guard let code = (response as? HTTPURLResponse)?.statusCode else { throw RelayError("network") }
    guard code == 200 else {
      if code == 401 { return ["error": "auth"] }
      if code == 409 { return ["error": "confirm"] }
      return ["error": "unavailable"]
    }
    guard data.count <= 20 * 1024 * 1024,
      let result = try JSONSerialization.jsonObject(with: data) as? [String: Any]
    else { throw RelayError("invalid") }
    return result
  }

  func socket(_ id: String, cols: Int, rows: Int) throws -> URLSessionWebSocketTask {
    let cleanID = try Self.validatedSessionPathID(id)
    var req = request("v1/sessions/\(cleanID)/attach")
    guard var parts = URLComponents(url: req.url!, resolvingAgainstBaseURL: false) else {
      throw RelayError("Invalid relay address.")
    }
    parts.scheme = parts.scheme == "https" ? "wss" : "ws"
    parts.queryItems = [
      URLQueryItem(name: "takeover", value: "true"),
      URLQueryItem(name: "cols", value: String(min(320, max(1, cols)))),
      URLQueryItem(name: "rows", value: String(min(160, max(1, rows)))),
    ]
    req.url = parts.url
    let result = Self.transport.webSocketTask(with: req)
    result.maximumMessageSize = 4 * 1024 * 1024
    return result
  }
}

/// The device owns its GitHub credential. Only operations that contact GitHub receive it.
struct GitAccount {
  let key: String
  let send: ([String: Any]) async throws -> [String: Any]

  func request(_ input: [String: Any]) async throws -> [String: Any] {
    var q = input
    guard let op = q["op"] as? String else { throw RelayError("invalid") }
    let candidate = q.removeValue(forKey: "token") as? String
    switch op {
    case "forget":
      try DeviceKey.forget(key)
      return [:]
    case "connect":
      guard let token = candidate, !token.isEmpty else { throw RelayError("invalid") }
      q["op"] = "account"
      q["token"] = token
      let response = try await send(q)
      if response["error"] == nil { try DeviceKey.save(key, token) }
      return response
    case "account", "repos", "owners", "clone", "publish", "publishbranch", "fetch", "push", "pull", "sync":
      let saved = DeviceKey.read(key)
      if !saved.isEmpty { q["token"] = saved }
      return try await send(q)
    default:
      return try await send(q)
    }
  }
}

enum DeviceKey {
  static func query(_ server: String) -> [String: Any] {
    [
      kSecClass as String: kSecClassGenericPassword,
      kSecAttrService as String: "dev.termove.ios.relay", kSecAttrAccount as String: server,
    ]
  }
  static func read(_ server: String) -> String {
    var q = query(server)
    q[kSecReturnData as String] = true
    var value: CFTypeRef?
    guard SecItemCopyMatching(q as CFDictionary, &value) == errSecSuccess,
      let bytes = value as? Data
    else { return "" }
    return String(decoding: bytes, as: UTF8.self)
  }
  static func save(_ server: String, _ token: String) throws {
    var item = query(server)
    let fields: [String: Any] = [
      kSecValueData as String: Data(token.utf8),
      kSecAttrAccessible as String: kSecAttrAccessibleWhenUnlockedThisDeviceOnly,
    ]
    let updated = SecItemUpdate(item as CFDictionary, fields as CFDictionary)
    if updated == errSecSuccess { return }
    guard updated == errSecItemNotFound else {
      throw RelayError("Could not update the credential in Keychain.", status: updated)
    }
    item.merge(fields) { _, new in new }
    let added = SecItemAdd(item as CFDictionary, nil)
    guard added == errSecSuccess else {
      throw RelayError("Could not store the credential in Keychain.", status: added)
    }
  }
  static func forget(_ server: String) throws {
    let result = SecItemDelete(query(server) as CFDictionary)
    guard result == errSecSuccess || result == errSecItemNotFound else {
      throw RelayError("Keychain could not remove this device credential.", status: result)
    }
  }
}
