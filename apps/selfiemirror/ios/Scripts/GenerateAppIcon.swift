import AppKit
import Foundation

final class LogoParser: NSObject, XMLParserDelegate {
    var paths: [String] = []
    func parser(_ parser: XMLParser, didStartElement name: String, namespaceURI: String?, qualifiedName: String?, attributes: [String: String]) {
        if name == "path", let d = attributes["d"] { paths.append(d) }
    }
}
let source = CommandLine.arguments.count > 2 ? CommandLine.arguments[2] : "Resources/Brand/sm_logo.svg"
let xml = XMLParser(data: try Data(contentsOf: URL(fileURLWithPath: source)))
let logo = LogoParser(); xml.delegate = logo
precondition(xml.parse(), "The supplied logo must be valid SVG")
let context = CGContext(data: nil, width: 1024, height: 1024, bitsPerComponent: 8, bytesPerRow: 4096, space: CGColorSpaceCreateDeviceRGB(), bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue)!
context.setFillColor(NSColor(calibratedWhite: 0.97, alpha: 1).cgColor); context.fill(CGRect(x: 0, y: 0, width: 1024, height: 1024))
context.translateBy(x: 0, y: 1024); context.scaleBy(x: 4, y: -4)
context.setFillColor(NSColor.black.cgColor)
let regex = try NSRegularExpression(pattern: "[MLCZ]|[-+]?(?:[0-9]*\\.)?[0-9]+(?:[eE][-+]?[0-9]+)?")
for d in logo.paths {
    let ns = d as NSString
    let tokens = regex.matches(in: d, range: NSRange(location: 0, length: ns.length)).map { ns.substring(with: $0.range) }
    let path = CGMutablePath(); var i = 0; var command = ""
    func number() -> CGFloat { defer { i += 1 }; return CGFloat(Double(tokens[i])!) }
    while i < tokens.count {
        if ["M", "L", "C", "Z"].contains(tokens[i]) { command = tokens[i]; i += 1 }
        switch command {
        case "M": path.move(to: CGPoint(x: number(), y: number())); command = "L"
        case "L": path.addLine(to: CGPoint(x: number(), y: number()))
        case "C":
            let c1 = CGPoint(x: number(), y: number()), c2 = CGPoint(x: number(), y: number()), end = CGPoint(x: number(), y: number())
            path.addCurve(to: end, control1: c1, control2: c2)
        case "Z": path.closeSubpath(); command = ""
        default: preconditionFailure("Unsupported SVG path command")
        }
    }
    context.addPath(path); context.fillPath()
}
let image = NSBitmapImageRep(cgImage: context.makeImage()!)
try image.representation(using: .png, properties: [:])!.write(to: URL(fileURLWithPath: CommandLine.arguments[1]))
