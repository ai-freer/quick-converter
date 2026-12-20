import Foundation

enum AppLanguage: String, Codable, CaseIterable {
    case zh, en

    @MainActor static var current: Self = .zh
}

@MainActor func L(_ zh: String, _ en: String) -> String {
    AppLanguage.current == .en ? en : zh
}
