import SwiftUI

struct PrivacyPolicy: Decodable {
  struct Part: Decodable {
    let heading, body: String
  }
  let title, date: String
  let sections: [Part]

  static let languages: [String: PrivacyPolicy] = {
    guard let url = Bundle.main.url(forResource: "iphone-privacy", withExtension: "json"),
          let data = try? Data(contentsOf: url),
          let policies = try? JSONDecoder().decode([String: PrivacyPolicy].self, from: data)
    else { return [:] }
    return policies
  }()
}

struct PrivacyPolicyView: View {
  @Environment(\.dismiss) private var dismiss
  @State private var chinese = Bundle.main.preferredLocalizations.first == "zh-Hans"

  var body: some View {
    NavigationStack {
      ScrollView {
        VStack(alignment: .leading, spacing: 16) {
          Picker("Language", selection: $chinese) {
            Text(verbatim: "English").tag(false)
            Text(verbatim: "简体中文").tag(true)
          }.pickerStyle(.segmented)
          if let policy = PrivacyPolicy.languages[chinese ? "zh" : "en"] {
            Text(policy.title).font(.title2.bold()).accessibilityIdentifier("policy-title")
            Text(policy.date).font(.subheadline).foregroundStyle(.secondary)
            ForEach(policy.sections, id: \.heading) { part in
              VStack(alignment: .leading, spacing: 6) {
                Text(part.heading).font(.headline)
                Text(part.body).lineSpacing(4)
              }
            }
          } else {
            Text("Could not load the privacy policy.")
          }
        }.frame(maxWidth: 660).padding()
      }
      .navigationTitle("Privacy policy").navigationBarTitleDisplayMode(.inline)
      .toolbar {
        Button("Close") { dismiss() }.accessibilityIdentifier("close-policy")
      }
    }
  }
}
