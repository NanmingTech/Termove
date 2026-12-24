import SwiftUI

struct Repository: Decodable {
  struct Change: Decodable, Identifiable {
    let path, indexstatus, worktreestatus: String
    var id: String { path }
    var staged: Bool { indexstatus != "." && indexstatus != "?" }
    var unstaged: Bool { worktreestatus != "." }
  }

  let root, branch: String?
  let files: [Change]
}

struct GitScreen: View {
  let relay: Relay
  let session: RemoteSession
  @State private var selected: Repository.Change?
  @Environment(\.colorScheme) private var scheme
  @State private var staged = false
  @State private var revision = 0

  var body: some View {
    ReadOnlyBrowser(title: "Git · Read only", closeID: "close-git", selection: $selected) {
      RemoteContent(load: { try await relay.repository(session.id) }) { repo in
        List {
          if let root = repo.root {
            Section {
              Text("Read-only Git status and diff via personal relay")
                .font(.caption2)
                .foregroundStyle(.secondary)
              if let branch = repo.branch { Label(branch, systemImage: "arrow.triangle.branch") }
              Text(root).font(.caption.monospaced()).textSelection(.enabled)
            }
            if repo.files.isEmpty { Text("No changes.") }
            changes(repo.files.filter(\.unstaged), staged: false)
            changes(repo.files.filter(\.staged), staged: true)
          } else {
            Section {
              Text("Read-only Git status and diff via personal relay")
                .font(.caption2)
                .foregroundStyle(.secondary)
              Text("The session folder is not a Git repository.")
            }
          }
        }.refreshable { selected = nil; revision += 1 }
      }.id(revision)
    } detail: { file in
      RemoteContent(load: { try await relay.diff(session.id, path: file.path, staged: staged) }) { patch in
        VStack(alignment: .leading) {
          Text(file.path).font(.headline).lineLimit(2).padding(.horizontal)
          Text(staged ? "Staged changes" : "Working tree").font(.caption).padding(.horizontal)
          Divider()
          if patch.isEmpty {
            Text("No changes.").padding()
          } else {
            SourcePreview {
              let lines = patch.components(separatedBy: "\n")
              LazyVStack(alignment: .leading, spacing: 2) {
                ForEach(lines.indices, id: \.self) { i in
                  let line = lines[i]
                  Text(verbatim: line)
                    .foregroundStyle(lineColor(line))
                    .textSelection(.enabled)
                }
              }
            }
          }
        }.frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
      }.id(staged)
    }
  }

  private func lineColor(_ line: String) -> Color {
    if line.hasPrefix("+") { return scheme == .dark ? .green : Color(red: 0, green: 0.42, blue: 0.20) }
    if line.hasPrefix("-") { return scheme == .dark ? .red : Color(red: 0.74, green: 0.12, blue: 0.16) }
    return .primary
  }

  @ViewBuilder private func changes(_ files: [Repository.Change], staged: Bool) -> some View {
    if !files.isEmpty {
      Section {
        ForEach(files) { change in
          Button {
            self.staged = staged
            selected = change
          } label: {
            HStack {
              Text(staged ? change.indexstatus : change.worktreestatus).font(.body.monospaced())
              Text(change.path).foregroundStyle(.primary)
            }
          }.accessibilityIdentifier((staged ? "staged-" : "working-") + change.path)
            .listRowBackground(selected?.id == change.id && self.staged == staged ? Color.accentColor.opacity(0.14) : nil)
        }
      } header: {
        Text(staged ? "Staged changes" : "Working tree")
      }
    }
  }
}
