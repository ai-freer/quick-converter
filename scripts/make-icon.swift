import AppKit
import Foundation

let root = URL(fileURLWithPath: CommandLine.arguments[1], isDirectory: true)
let set = root.appendingPathComponent("AppIcon.iconset", isDirectory: true)
try FileManager.default.createDirectory(at: set, withIntermediateDirectories: true)
for (name, size) in [("icon_16x16",16),("icon_16x16@2x",32),("icon_32x32",32),("icon_32x32@2x",64),("icon_128x128",128),("icon_128x128@2x",256),("icon_256x256",256),("icon_256x256@2x",512),("icon_512x512",512),("icon_512x512@2x",1024)] {
  let rep = NSBitmapImageRep(bitmapDataPlanes:nil, pixelsWide:size, pixelsHigh:size, bitsPerSample:8, samplesPerPixel:4, hasAlpha:true, isPlanar:false, colorSpaceName:.deviceRGB, bytesPerRow:0, bitsPerPixel:0)!
  NSGraphicsContext.saveGraphicsState()
  NSGraphicsContext.current = NSGraphicsContext(bitmapImageRep:rep)
  let transform = AffineTransform(scale:CGFloat(size)/1024)
  (transform as NSAffineTransform).concat()
  let background = NSBezierPath(roundedRect: NSRect(x: 62, y: 62, width: 900, height: 900), xRadius: 206, yRadius: 206)
  let blue = NSColor(srgbRed: 0.25, green: 0.41, blue: 0.87, alpha: 1)
  let indigo = NSColor(srgbRed: 0.14, green: 0.25, blue: 0.64, alpha: 1)
  NSGradient(starting: indigo, ending: blue)?.draw(in: background, angle: 72)

  let video = NSBezierPath(roundedRect: NSRect(x: 195, y: 292, width: 615, height: 455), xRadius: 74, yRadius: 74)
  NSColor(srgbRed: 0.14, green: 0.25, blue: 0.59, alpha: 1).setFill()
  video.fill()
  NSColor.white.setStroke()
  video.lineWidth = 48
  video.stroke()

  let play = NSBezierPath()
  play.move(to: NSPoint(x: 418, y: 401))
  play.line(to: NSPoint(x: 418, y: 638))
  play.line(to: NSPoint(x: 615, y: 519))
  play.close()
  NSColor.white.setFill()
  play.fill()
  play.lineJoinStyle = .round
  play.lineWidth = 16
  play.stroke()

  let badge = NSBezierPath(ovalIn: NSRect(x: 580, y: 151, width: 311, height: 311))
  NSColor(srgbRed: 0.08, green: 0.17, blue: 0.39, alpha: 1).setFill()
  badge.fill()
  NSColor(srgbRed: 0.69, green: 0.85, blue: 1, alpha: 1).setStroke()
  badge.lineWidth = 14
  badge.stroke()

  let arrows = NSBezierPath()
  arrows.lineWidth = 30
  arrows.lineCapStyle = .round
  arrows.lineJoinStyle = .round
  arrows.move(to: NSPoint(x: 655, y: 350))
  arrows.line(to: NSPoint(x: 816, y: 350))
  arrows.move(to: NSPoint(x: 774, y: 391))
  arrows.line(to: NSPoint(x: 816, y: 350))
  arrows.line(to: NSPoint(x: 774, y: 310))
  arrows.move(to: NSPoint(x: 816, y: 263))
  arrows.line(to: NSPoint(x: 655, y: 263))
  arrows.move(to: NSPoint(x: 697, y: 303))
  arrows.line(to: NSPoint(x: 655, y: 263))
  arrows.line(to: NSPoint(x: 697, y: 222))
  NSColor.white.setStroke()
  arrows.stroke()
  NSGraphicsContext.restoreGraphicsState()
  try rep.representation(using:.png,properties:[:])!.write(to:set.appendingPathComponent(name+".png"))
}
