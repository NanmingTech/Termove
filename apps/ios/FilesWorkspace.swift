import SwiftUI

struct RemoteDirectory: Decodable {
  struct Entry: Decodable, Identifiable {
    let name, path: String
    let isDir: Bool
    let size: Int64
    var id: String { path }
  }
  let path, parent, home: String
  let drives: [String]?
  let entries: [Entry]
  let truncated: Bool?
}

struct RemoteFile: Decodable {
  let text, data64: String?
  let tooLarge, previewUnsupported: Bool?
}

/// A change of selection cancels the previous request, including a retry.
struct RemoteContent<Value, Content: View>: View {
  let load: () async throws -> Value
  @ViewBuilder let content: (Value) -> Content
  @State private var value: Value?
  @State private var failure: String?
  @State private var retry = 0

  var body: some View {
    Group {
      if let value {
        content(value)
      } else if let failure {
        VStack {
          Text(failure).foregroundStyle(.secondary)
          Button("Retry") { retry += 1 }
        }.padding()
      } else { ProgressView() }
    }
    .frame(maxWidth: .infinity, maxHeight: .infinity)
    .task(id: retry) {
      failure = nil
      do {
        let result = try await load()
        if !Task.isCancelled { value = result }
      } catch {
        if !Task.isCancelled { failure = error.localizedDescription }
      }
    }
  }
}

struct ReadOnlyBrowser<Row: Identifiable, Rows: View, Detail: View>: View {
  let title: LocalizedStringKey
  let closeID: String
  @Binding var selection: Row?
  @ViewBuilder let rows: () -> Rows
  @ViewBuilder let detail: (Row) -> Detail
  @Environment(\.dismiss) private var dismiss
  @Environment(\.horizontalSizeClass) private var sizeClass

  var body: some View {
    NavigationStack {
      GeometryReader { geometry in
        let split = sizeClass == .regular && geometry.size.width >= 800
        HStack(spacing: 0) {
          if selection == nil || split {
            rows().frame(maxWidth: split ? 340 : .infinity, maxHeight: .infinity)
          }
          if split { Divider() }
          if let selection {
            detail(selection).id(selection.id)
          } else if split {
            Text("Choose a file to preview.").foregroundStyle(.secondary)
              .frame(maxWidth: .infinity)
          }
        }
        .toolbar {
          ToolbarItem(placement: .cancellationAction) {
            if !split && selection != nil {
              Button("Back") { selection = nil }.accessibilityIdentifier("back-to-list")
            } else {
              Button("Close") { dismiss() }.accessibilityIdentifier(closeID)
            }
          }
        }
      }
      .navigationTitle(title).navigationBarTitleDisplayMode(.inline)
    }
  }
}

/// Anchor small previews at the top left while allowing long lines to scroll both ways.
struct SourcePreview<Content: View>: View {
  @ViewBuilder let content: () -> Content

  var body: some View {
    GeometryReader { viewport in
      ScrollView([.horizontal, .vertical]) {
        content()
          .font(.system(.footnote, design: .monospaced))
          .padding()
          .frame(minWidth: viewport.size.width, minHeight: viewport.size.height, alignment: .topLeading)
      }
    }
  }
}

struct FilesScreen: View {
  let relay: Relay
  var session: RemoteSession? = nil
  @State private var path = ""
  @State private var hidden = false
  @State private var selected: RemoteDirectory.Entry?
  @State private var revision = 0

  private func browse(_ location: String) {
    selected = nil
    path = location
    revision += 1
  }

  var body: some View {
    ReadOnlyBrowser(title: "Files · Read only", closeID: "close-files", selection: $selected) {
      RemoteContent(load: { try await relay.directory(session?.id, path: path, hidden: hidden) }) { folder in
        List {
          Section {
            Text(folder.path).font(.caption.monospaced()).textSelection(.enabled)
            HStack {
              if !folder.parent.isEmpty && folder.path != folder.parent {
                Button { browse(folder.parent) } label: { Label("Up", systemImage: "arrow.up") }
              }
              Spacer()
              Menu {
                Button("Home folder") { browse(folder.home) }
                Button("Starting folder") { browse("") }
                ForEach(folder.drives ?? [], id: \.self) { drive in
                  Button(drive) { browse(drive) }
                }
                Toggle("Show hidden files", isOn: $hidden)
              } label: { Label("Locations", systemImage: "folder") }
            }.buttonStyle(.borderless)
          }
          Section {
            if folder.entries.isEmpty { Text("Empty folder").foregroundStyle(.secondary) }
            ForEach(folder.entries) { entry in
              Button {
                if entry.isDir { browse(entry.path) } else { selected = entry }
              } label: {
                HStack {
                  Image(systemName: entry.isDir ? "folder" : "doc")
                  Text(entry.name).foregroundStyle(.primary).lineLimit(2)
                  Spacer()
                  if !entry.isDir {
                    Text(ByteCountFormatter.string(fromByteCount: entry.size, countStyle: .file))
                      .font(.caption).foregroundStyle(.secondary)
                  }
                }
              }.accessibilityIdentifier("file-" + entry.name)
                .listRowBackground(selected?.id == entry.id ? Color.accentColor.opacity(0.14) : nil)
            }
            if folder.truncated == true { Text("Only the first 5,000 entries are shown.") }
          }
        }.refreshable { browse(folder.path) }
      }.id(revision)
    } detail: { entry in
      RemoteContent(load: { try await relay.file(session?.id, path: entry.path) }) { file in
        VStack(alignment: .leading) {
          Text(entry.name).font(.headline).lineLimit(2).padding(.horizontal)
          Divider()
          if file.tooLarge == true {
            Text("Too large to preview.").padding()
          } else if let encoded = file.data64, let data = Data(base64Encoded: encoded),
                    let image = UIImage(data: data) {
            Image(uiImage: image).resizable().scaledToFit().padding()
          } else if file.previewUnsupported == true || file.data64 != nil {
            Text("This file cannot be previewed.").padding()
          } else {
            SourcePreview {
              Text(verbatim: file.text ?? "").textSelection(.enabled).accessibilityIdentifier("file-preview")
            }
          }
        }.frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
      }
    }.onChange(of: hidden) { _ in browse(path) }
  }
}
