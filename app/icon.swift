// App-Symbol der Mac-App „Ohmwerk“, im Code gezeichnet: ein Ω aus Kupfer mit warmem
// Leuchten auf fast schwarzem, warmem Grund. Gewählt aus drei Entwürfen (docs/entwuerfe/2026-12-12-icon): bei 16 Pixeln am klarsten.
//   swift app/icon.swift <ziel.png>   → 1024×1024 (app/bauen.sh macht daraus AppIcon.icns und public/favicon.png)
import AppKit

let S: CGFloat = 1024
let bild = NSImage(size: NSSize(width: S, height: S))
bild.lockFocus()
let ctx = NSGraphicsContext.current!.cgContext
let raum = CGColorSpaceCreateDeviceRGB()
func farbe(_ r: CGFloat, _ g: CGFloat, _ b: CGFloat, _ a: CGFloat = 1) -> CGColor { NSColor(red: r, green: g, blue: b, alpha: a).cgColor }
func hex(_ h: UInt32, _ a: CGFloat = 1) -> CGColor { farbe(CGFloat((h >> 16) & 0xff) / 255, CGFloat((h >> 8) & 0xff) / 255, CGFloat(h & 0xff) / 255, a) }

// Grund: abgerundetes Quadrat im macOS-Raster (824 px Inhalt, 100 px Rand), Verlauf warmes Graphit → fast schwarz
let feld = CGRect(x: 100, y: 100, width: 824, height: 824)
let grundPfad = CGPath(roundedRect: feld, cornerWidth: 186, cornerHeight: 186, transform: nil)
ctx.saveGState()
ctx.setShadow(offset: CGSize(width: 0, height: -10), blur: 28, color: farbe(0, 0, 0, 0.45))
ctx.addPath(grundPfad); ctx.setFillColor(hex(0x0f0c0b)); ctx.fillPath()
ctx.restoreGState()
ctx.saveGState(); ctx.addPath(grundPfad); ctx.clip()
let grund = CGGradient(colorsSpace: raum, colors: [hex(0x2a2220), hex(0x0f0c0b)] as CFArray, locations: [0, 1])!
ctx.drawLinearGradient(grund, start: CGPoint(x: 512, y: 924), end: CGPoint(x: 512, y: 100), options: [])
let schein = CGGradient(colorsSpace: raum, colors: [hex(0xff9a3c, 0.35), hex(0xff9a3c, 0)] as CFArray, locations: [0, 1])!
ctx.drawRadialGradient(schein, startCenter: CGPoint(x: 512, y: 413), startRadius: 0, endCenter: CGPoint(x: 512, y: 413), endRadius: 412, options: [])

// Ω aus der Systemschrift (abgerundet, sehr fett) als Pfad, mittig, mit Kupferverlauf hell oben → dunkel unten
let basis = NSFont.systemFont(ofSize: 640, weight: .heavy)
let schrift = basis.fontDescriptor.withDesign(.rounded).flatMap { NSFont(descriptor: $0, size: 640) } ?? basis
var zeichen: [UniChar] = Array("Ω".utf16), glyphe = [CGGlyph](repeating: 0, count: 1)
CTFontGetGlyphsForCharacters(schrift as CTFont, &zeichen, &glyphe, 1)
if let roh = CTFontCreatePathForGlyph(schrift as CTFont, glyphe[0], nil) {
    let r = roh.boundingBoxOfPath
    var lage = CGAffineTransform(translationX: 512 - r.midX, y: 500 - r.midY)
    if let pfad = roh.copy(using: &lage) {
        ctx.saveGState()
        ctx.setShadow(offset: .zero, blur: 40, color: hex(0xff8a2a, 0.55))
        ctx.addPath(pfad); ctx.setFillColor(hex(0xe07a33)); ctx.fillPath()
        ctx.restoreGState()
        ctx.saveGState(); ctx.addPath(pfad); ctx.clip()
        let kupfer = CGGradient(colorsSpace: raum, colors: [hex(0xffd7a1), hex(0xf08a3c), hex(0xb8541c)] as CFArray, locations: [0, 0.55, 1])!
        ctx.drawLinearGradient(kupfer, start: CGPoint(x: 512, y: r.height / 2 + 500), end: CGPoint(x: 512, y: 500 - r.height / 2), options: [])
        ctx.restoreGState()
    }
}
ctx.restoreGState()
bild.unlockFocus()

let rep = NSBitmapImageRep(data: bild.tiffRepresentation!)!
try! rep.representation(using: .png, properties: [:])!.write(to: URL(fileURLWithPath: CommandLine.arguments[1]))
