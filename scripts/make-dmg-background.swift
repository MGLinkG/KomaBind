#!/usr/bin/env swift
// 生成 macOS DMG 安装窗口的中文指引背景图（660×400，与 tauri.conf.json 的 dmg.windowSize 一致）。
// 用法：swift scripts/make-dmg-background.swift [输出路径]
// 默认输出到 src-tauri/dmg/background.png。

import AppKit

let width: CGFloat = 660
let height: CGFloat = 400

let outPath: String = {
    if CommandLine.arguments.count > 1 {
        return CommandLine.arguments[1]
    }
    return "src-tauri/dmg/background.png"
}()

guard
    let rep = NSBitmapImageRep(
        bitmapDataPlanes: nil,
        pixelsWide: Int(width),
        pixelsHigh: Int(height),
        bitsPerSample: 8,
        samplesPerPixel: 4,
        hasAlpha: true,
        isPlanar: false,
        colorSpaceName: .deviceRGB,
        bytesPerRow: 0,
        bitsPerPixel: 0
    )
else {
    fatalError("无法创建位图上下文")
}
rep.size = NSSize(width: width, height: height)

NSGraphicsContext.saveGraphicsState()
NSGraphicsContext.current = NSGraphicsContext(bitmapImageRep: rep)
guard let cg = NSGraphicsContext.current?.cgContext else {
    fatalError("无法获取绘图上下文")
}

// 背景：深色纵向渐变，与应用的纯黑/深色外观呼应。
let space = CGColorSpaceCreateDeviceRGB()
let top = CGColor(red: 0.094, green: 0.106, blue: 0.137, alpha: 1) // #181b23
let bottom = CGColor(red: 0.043, green: 0.051, blue: 0.071, alpha: 1) // #0b0d12
if let gradient = CGGradient(colorsSpace: space, colors: [top, bottom] as CFArray, locations: [0, 1]) {
    cg.drawLinearGradient(
        gradient,
        start: CGPoint(x: 0, y: height),
        end: CGPoint(x: 0, y: 0),
        options: []
    )
}

/// 以「距顶部 top 像素」为参数，水平居中绘制一行文字（AppKit 坐标原点在左下）。
func drawCenteredFromTop(
    _ text: String,
    top: CGFloat,
    font: NSFont,
    color: NSColor,
    tracking: CGFloat = 0
) {
    let attrs: [NSAttributedString.Key: Any] = [
        .font: font,
        .foregroundColor: color,
        .kern: tracking,
    ]
    let size = (text as NSString).size(withAttributes: attrs)
    let x = (width - size.width) / 2
    let y = height - top - size.height
    (text as NSString).draw(at: NSPoint(x: x, y: y), withAttributes: attrs)
}

// 标题与安装指引
drawCenteredFromTop(
    "KomaBind",
    top: 30,
    font: .systemFont(ofSize: 36, weight: .bold),
    color: NSColor(calibratedWhite: 0.97, alpha: 1),
    tracking: 0.5
)
drawCenteredFromTop(
    "将左侧 KomaBind 拖入右侧「应用程序」文件夹即可完成安装",
    top: 86,
    font: .systemFont(ofSize: 17, weight: .medium),
    color: NSColor(calibratedRed: 0.80, green: 0.83, blue: 0.87, alpha: 1)
)

// 中间拖拽箭头：指向右侧的「应用程序」快捷方式（两个图标由 Finder 绘制在 y=190 处）
let arrowY = height - 190
let arrowStart = CGPoint(x: 268, y: arrowY)
let arrowEnd = CGPoint(x: 388, y: arrowY)
cg.setStrokeColor(CGColor(red: 0.43, green: 0.66, blue: 0.99, alpha: 0.9))
cg.setLineWidth(3)
cg.setLineCap(.round)
cg.setLineJoin(.round)
cg.move(to: arrowStart)
cg.addLine(to: arrowEnd)
cg.move(to: CGPoint(x: arrowEnd.x - 12, y: arrowEnd.y + 9))
cg.addLine(to: arrowEnd)
cg.addLine(to: CGPoint(x: arrowEnd.x - 12, y: arrowEnd.y - 9))
cg.strokePath()

// 底部提示：未签名应用的首次打开方式
drawCenteredFromTop(
    "首次打开若提示「无法验证开发者」，请右键点击 KomaBind 并选择「打开」",
    top: 348,
    font: .systemFont(ofSize: 12.5, weight: .regular),
    color: NSColor(calibratedRed: 0.56, green: 0.59, blue: 0.64, alpha: 1)
)

NSGraphicsContext.restoreGraphicsState()

guard let png = rep.representation(using: .png, properties: [:]) else {
    fatalError("PNG 编码失败")
}
let url = URL(fileURLWithPath: outPath)
try FileManager.default.createDirectory(
    at: url.deletingLastPathComponent(),
    withIntermediateDirectories: true
)
try png.write(to: url)
print("DMG 背景图已生成：\(url.path)")
