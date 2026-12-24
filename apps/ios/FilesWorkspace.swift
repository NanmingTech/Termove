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
    .clipped()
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
            Text("Read-only preview via personal relay · Use Take control for interactive edits")
              .font(.caption2)
              .foregroundStyle(.secondary)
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
                if entry.isDir { browse(entry.path) } else {
                  selected = entry
                }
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
        FileDetailView(entryName: entry.name, file: file)
      }
    }.onChange(of: hidden) { _ in browse(path) }
  }
}

private struct FileDetailView: View {
  let entryName: String
  let file: RemoteFile
  @State private var showMarkdownSource = false

  private var isMarkdown: Bool {
    let lower = entryName.lowercased()
    return lower.hasSuffix(".md") || lower.hasSuffix(".markdown") || lower.hasSuffix(".mdx")
  }

  var body: some View {
    VStack(alignment: .leading, spacing: 8) {
      HStack(alignment: .center, spacing: 8) {
        Text(entryName).font(.headline).lineLimit(2)
        Spacer()
        if isMarkdown && file.tooLarge != true && file.previewUnsupported != true && file.data64 == nil {
          HStack(spacing: 4) {
            Button {
              showMarkdownSource = false
            } label: {
              Text("Rendered")
                .font(.caption.weight(.medium))
                .foregroundStyle(!showMarkdownSource ? Color.primary : Color.secondary)
                .padding(.horizontal, 12)
                .padding(.vertical, 7)
                .frame(minHeight: 32)
                .background(!showMarkdownSource ? Color.accentColor.opacity(0.22) : Color.clear, in: Capsule())
                .contentShape(Capsule())
            }
            .buttonStyle(.plain)
            .accessibilityIdentifier("markdown-mode-rendered")
            .accessibilityAddTraits(!showMarkdownSource ? .isSelected : [])
            Button {
              showMarkdownSource = true
            } label: {
              Text("Source")
                .font(.caption.weight(.medium))
                .foregroundStyle(showMarkdownSource ? Color.primary : Color.secondary)
                .padding(.horizontal, 12)
                .padding(.vertical, 7)
                .frame(minHeight: 32)
                .background(showMarkdownSource ? Color.accentColor.opacity(0.22) : Color.clear, in: Capsule())
                .contentShape(Capsule())
            }
            .buttonStyle(.plain)
            .accessibilityIdentifier("markdown-mode-source")
            .accessibilityAddTraits(showMarkdownSource ? .isSelected : [])
          }
          .padding(2)
          .background(Color.secondary.opacity(0.14), in: Capsule())
          .accessibilityElement(children: .contain)
          .accessibilityIdentifier("markdown-mode-picker")
        }
      }
      .padding(.horizontal)
      .padding(.top, 8)
      .zIndex(1)
      Divider()
      if file.tooLarge == true {
        Text("Too large to preview.").padding()
      } else if let encoded = file.data64, let data = Data(base64Encoded: encoded),
                let image = UIImage(data: data) {
        Image(uiImage: image).resizable().scaledToFit().padding()
      } else if file.previewUnsupported == true || file.data64 != nil {
        Text("This file cannot be previewed.").padding()
      } else if isMarkdown && !showMarkdownSource {
        MarkdownPreviewView(source: file.text ?? "")
      } else {
        SourcePreview {
          Text(verbatim: file.text ?? "").textSelection(.enabled).accessibilityIdentifier("file-preview")
        }
      }
    }
    .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
  }
}

struct MarkdownPreviewView: View {
  let source: String

  private struct Block: Identifiable {
    let id: Int
    let kind: Kind
    enum Kind {
      case heading(level: Int, text: String)
      case code(String)
      case bullet(String)
      case paragraph(String)
    }
  }

  private static func parse(_ raw: String) -> [Block] {
    let lines = raw.replacingOccurrences(of: "\r\n", with: "\n").components(separatedBy: "\n")
    var blocks: [Block] = []
    var i = 0
    while i < lines.count {
      let line = lines[i]
      let trimmed = line.trimmingCharacters(in: .whitespaces)
      if trimmed.isEmpty {
        i += 1
        continue
      }
      if trimmed.hasPrefix("```") {
        i += 1
        var codeLines: [String] = []
        while i < lines.count && !lines[i].trimmingCharacters(in: .whitespaces).hasPrefix("```") {
          codeLines.append(lines[i])
          i += 1
        }
        if i < lines.count { i += 1 }
        blocks.append(Block(id: blocks.count, kind: .code(codeLines.joined(separator: "\n"))))
        continue
      }
      if let hashes = trimmed.prefix(while: { $0 == "#" }) as Substring?,
         !hashes.isEmpty, hashes.count <= 4,
         trimmed.dropFirst(hashes.count).first == " " {
        let headingText = String(trimmed.dropFirst(hashes.count + 1)).trimmingCharacters(in: .whitespaces)
        blocks.append(Block(id: blocks.count, kind: .heading(level: hashes.count, text: headingText)))
        i += 1
        continue
      }
      if trimmed.hasPrefix("- ") || trimmed.hasPrefix("* ") {
        blocks.append(Block(id: blocks.count, kind: .bullet(String(trimmed.dropFirst(2)))))
        i += 1
        continue
      }
      var para: [String] = []
      while i < lines.count {
        let cur = lines[i].trimmingCharacters(in: .whitespaces)
        if cur.isEmpty || cur.hasPrefix("```") || cur.hasPrefix("#") || cur.hasPrefix("- ") || cur.hasPrefix("* ") {
          break
        }
        para.append(cur)
        i += 1
      }
      if !para.isEmpty {
        blocks.append(Block(id: blocks.count, kind: .paragraph(para.joined(separator: " "))))
      }
    }
    return blocks
  }

  private func inlineMarkdown(_ text: String) -> Text {
    if let attributed = try? AttributedString(markdown: text) {
      return Text(attributed)
    }
    return Text(verbatim: text)
  }

  @ViewBuilder
  private func blockView(_ block: Block) -> some View {
    switch block.kind {
    case .heading(let level, let text):
      let font: Font = level == 1 ? .title2.bold() : level == 2 ? .title3.bold() : .headline
      if block.id == 0 {
        inlineMarkdown(text).font(font).textSelection(.enabled).accessibilityIdentifier("file-preview")
      } else {
        inlineMarkdown(text).font(font).textSelection(.enabled)
      }
    case .code(let code):
      ScrollView(.horizontal, showsIndicators: false) {
        if block.id == 0 {
          Text(verbatim: code)
            .font(.system(.footnote, design: .monospaced))
            .textSelection(.enabled)
            .padding(10)
            .accessibilityIdentifier("file-preview")
        } else {
          Text(verbatim: code)
            .font(.system(.footnote, design: .monospaced))
            .textSelection(.enabled)
            .padding(10)
        }
      }
      .frame(maxWidth: .infinity, alignment: .leading)
      .background(Color.secondary.opacity(0.12), in: RoundedRectangle(cornerRadius: 8))
    case .bullet(let text):
      HStack(alignment: .top, spacing: 6) {
        Text("•")
        if block.id == 0 {
          inlineMarkdown(text).textSelection(.enabled).accessibilityIdentifier("file-preview")
        } else {
          inlineMarkdown(text).textSelection(.enabled)
        }
      }
    case .paragraph(let text):
      if block.id == 0 {
        inlineMarkdown(text).textSelection(.enabled).accessibilityIdentifier("file-preview")
      } else {
        inlineMarkdown(text).textSelection(.enabled)
      }
    }
  }

  var body: some View {
    let blocks = Self.parse(source)
    ScrollView {
      VStack(alignment: .leading, spacing: 10) {
        if blocks.isEmpty {
          Text("Empty file").foregroundStyle(.secondary)
            .accessibilityIdentifier("file-preview")
        } else {
          ForEach(blocks) { block in
            blockView(block)
          }
        }
      }
      .frame(maxWidth: .infinity, alignment: .leading)
      .padding()
    }
  }
}
