import SwiftUI
#if canImport(UIKit)
import UIKit
#elseif canImport(AppKit)
import AppKit
#endif

// MARK: - Curve Color Palette (matches docs/api/client-appearance.md & globals.css)

enum CurveTheme {
    static let paper = Color.dynamic(light: 0xFAF8F4, dark: 0x16171A)
    static let surface = Color.dynamic(light: 0xFFFFFF, dark: 0x1F2125)
    static let ink = Color.dynamic(light: 0x1F2328, dark: 0xE6E4DF)
    static let muted = Color.dynamic(light: 0x6B7280, dark: 0x9AA0A6)
    static let line = Color.dynamic(light: 0xE5E2DA, dark: 0x2E3136)
    static let accent = Color.dynamic(light: 0x2F4B7C, dark: 0x8FB0E8)
    static let accentText = Color.dynamic(light: 0xFFFFFF, dark: 0x16171A)
    static let accentTint = Color.dynamic(light: 0xEDF1F7, dark: 0x252E3F)
    static let correct = Color.dynamic(light: 0x2E7D5B, dark: 0x6CC79B)
    static let incorrect = Color.dynamic(light: 0xB4472E, dark: 0xE8917A)

    /// Heatmap intensities 0..4 using accent opacity (never red)
    static func heatColor(for intensity: Int) -> Color {
        switch intensity {
        case 1: return accent.opacity(0.24)
        case 2: return accent.opacity(0.48)
        case 3: return accent.opacity(0.74)
        case 4: return accent
        default: return line.opacity(0.65)
        }
    }

    // MARK: - Typography

    static let brandFont = Font.custom("Georgia", size: 24).weight(.medium)

    static func japaneseFont(size: CGFloat, weight: Font.Weight = .regular) -> Font {
        // Hiragino Sans is built into iOS, iPadOS, and macOS with accurate Japanese kanji glyphs
        let fontName: String
        switch weight {
        case .semibold, .bold, .heavy, .black:
            fontName = "HiraginoSans-W6"
        case .medium:
            fontName = "HiraginoSans-W5"
        default:
            fontName = "HiraginoSans-W3"
        }
        return .custom(fontName, size: size)
    }

    static func textbookKanaFont(size: CGFloat) -> Font {
        // YuKyokasho is Apple's built-in Japanese textbook typeface (accurate さ/き/り/ふ)
        // Falls back cleanly to Hiragino Sans if unavailable on a simulator runtime
        #if canImport(UIKit)
        if UIFont(name: "YuKyo-Medium", size: size) != nil {
            return .custom("YuKyo-Medium", size: size)
        }
        if UIFont(name: "YuKyo_Yoko-Medium", size: size) != nil {
            return .custom("YuKyo_Yoko-Medium", size: size)
        }
        return .custom("HiraginoSans-W3", size: size)
        #elseif canImport(AppKit)
        if NSFont(name: "YuKyo-Medium", size: size) != nil {
            return .custom("YuKyo-Medium", size: size)
        }
        if NSFont(name: "YuKyo_Yoko-Medium", size: size) != nil {
            return .custom("YuKyo_Yoko-Medium", size: size)
        }
        return .custom("HiraginoSans-W3", size: size)
        #else
        return .system(size: size, design: .serif)
        #endif
    }

    static let pageMaxWidth: CGFloat = 640
    static let pagePadding: CGFloat = 20
    static let cardRadius: CGFloat = 16
    static let controlRadius: CGFloat = 10
    static let minTapTarget: CGFloat = 46
}

extension Color {
    static func dynamic(light: UInt32, dark: UInt32) -> Color {
        #if canImport(UIKit)
        return Color(UIColor { traits in
            let hex = traits.userInterfaceStyle == .dark ? dark : light
            return UIColor(
                red: CGFloat((hex >> 16) & 0xFF) / 255.0,
                green: CGFloat((hex >> 8) & 0xFF) / 255.0,
                blue: CGFloat(hex & 0xFF) / 255.0,
                alpha: 1.0
            )
        })
        #elseif canImport(AppKit)
        return Color(NSColor(name: nil) { appearance in
            let isDark = appearance.bestMatch(from: [.darkAqua, .aqua]) == .darkAqua
            let hex = isDark ? dark : light
            return NSColor(
                srgbRed: CGFloat((hex >> 16) & 0xFF) / 255.0,
                green: CGFloat((hex >> 8) & 0xFF) / 255.0,
                blue: CGFloat(hex & 0xFF) / 255.0,
                alpha: 1.0
            )
        })
        #else
        return Color(
            red: Double((light >> 16) & 0xFF) / 255.0,
            green: Double((light >> 8) & 0xFF) / 255.0,
            blue: Double(light & 0xFF) / 255.0
        )
        #endif
    }
}

// MARK: - Button Styles

struct CurvePrimaryButtonStyle: ButtonStyle {
    var fullWidth: Bool = true
    @Environment(\.isEnabled) private var isEnabled

    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .font(.system(size: 16, weight: .semibold))
            .foregroundStyle(CurveTheme.accentText)
            .frame(maxWidth: fullWidth ? .infinity : nil)
            .frame(minHeight: CurveTheme.minTapTarget)
            .padding(.horizontal, 16)
            .background(
                RoundedRectangle(cornerRadius: CurveTheme.controlRadius)
                    .fill(CurveTheme.accent)
            )
            .opacity(!isEnabled ? 0.52 : configuration.isPressed ? 0.85 : 1.0)
            .contentShape(Rectangle())
    }
}

struct CurveSecondaryButtonStyle: ButtonStyle {
    var fullWidth: Bool = true
    var tinted: Bool = false
    @Environment(\.isEnabled) private var isEnabled

    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .font(.system(size: 16, weight: .semibold))
            .foregroundStyle(tinted ? CurveTheme.accent : CurveTheme.ink)
            .frame(maxWidth: fullWidth ? .infinity : nil)
            .frame(minHeight: CurveTheme.minTapTarget)
            .padding(.horizontal, 14)
            .background(
                RoundedRectangle(cornerRadius: CurveTheme.controlRadius)
                    .fill(tinted ? CurveTheme.accentTint : CurveTheme.surface)
            )
            .overlay(
                RoundedRectangle(cornerRadius: CurveTheme.controlRadius)
                    .stroke(tinted ? Color.clear : CurveTheme.line, lineWidth: 1)
            )
            .opacity(!isEnabled ? 0.52 : configuration.isPressed ? 0.82 : 1.0)
            .contentShape(Rectangle())
    }
}

struct CurveMinimalButtonStyle: ButtonStyle {
    @Environment(\.isEnabled) private var isEnabled

    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .font(.system(size: 15, weight: .semibold))
            .foregroundStyle(CurveTheme.accent)
            .frame(minHeight: 40)
            .padding(.horizontal, 10)
            .opacity(!isEnabled ? 0.5 : configuration.isPressed ? 0.7 : 1.0)
            .contentShape(Rectangle())
    }
}
