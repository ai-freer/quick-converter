import AppKit
import ApplicationServices

func attribute(_ element: AXUIElement, _ name: String) -> AnyObject? {
    var result: CFTypeRef?
    guard AXUIElementCopyAttributeValue(element, name as CFString, &result) == .success else { return nil }
    return result
}

func descendants(_ element: AXUIElement) -> [AXUIElement] {
    let children = attribute(element, kAXChildrenAttribute) as? [AXUIElement] ?? []
    return [element] + children.flatMap(descendants)
}

func title(_ element: AXUIElement) -> String {
    [kAXTitleAttribute, kAXDescriptionAttribute, kAXValueAttribute].compactMap {
        attribute(element, $0) as? String
    }.joined(separator: "|")
}

func bounds(_ element: AXUIElement) -> CGRect? {
    guard let position = attribute(element, kAXPositionAttribute), let dimensions = attribute(element, kAXSizeAttribute),
          CFGetTypeID(position) == AXValueGetTypeID(), CFGetTypeID(dimensions) == AXValueGetTypeID() else { return nil }
    var origin = CGPoint.zero
    var size = CGSize.zero
    AXValueGetValue(position as! AXValue, .cgPoint, &origin)
    AXValueGetValue(dimensions as! AXValue, .cgSize, &size)
    return CGRect(origin: origin, size: size)
}

func press(_ element: AXUIElement) {
    if AXUIElementPerformAction(element, kAXPressAction as CFString) == .success { return }
    guard let bounds = bounds(element) else { exit(4) }
    let point = CGPoint(x: bounds.midX, y: bounds.midY)
    CGEvent(mouseEventSource: nil, mouseType: .leftMouseDown, mouseCursorPosition: point, mouseButton: .left)?.post(tap: .cghidEventTap)
    CGEvent(mouseEventSource: nil, mouseType: .leftMouseUp, mouseCursorPosition: point, mouseButton: .left)?.post(tap: .cghidEventTap)
}

let arguments = Array(CommandLine.arguments.dropFirst())
guard AXIsProcessTrusted(), arguments.count >= 2, let pid = Int32(arguments[0]) else { exit(2) }
let app = AXUIElementCreateApplication(pid)
AXUIElementSetMessagingTimeout(app, 1)
let windows = (attribute(app, kAXWindowsAttribute) as? [AXUIElement]) ?? []
let command = arguments[1]
if command == "windowID" {
    let windows = CGWindowListCopyWindowInfo(.optionOnScreenOnly, kCGNullWindowID) as? [[String: Any]] ?? []
    if let window = windows.first(where: { $0[kCGWindowOwnerPID as String] as? Int32 == pid && $0[kCGWindowLayer as String] as? Int == 0 }),
       let id = window[kCGWindowNumber as String] { print(id); exit(0) }
    exit(3)
}
if command == "key" {
    guard arguments.count >= 3, let code = UInt16(arguments[2]) else { exit(3) }
    let flags: CGEventFlags = arguments.count > 3 && arguments[3] == "shift" ? .maskShift : []
    for down in [true, false] {
        let event = CGEvent(keyboardEventSource: nil, virtualKey: code, keyDown: down)
        event?.flags = flags
        event?.postToPid(pid)
    }
    exit(0)
}
let roots: [AXUIElement]
if command.hasPrefix("menu"), let menu = attribute(app, kAXMenuBarAttribute), CFGetTypeID(menu) == AXUIElementGetTypeID() {
    roots = attribute(menu as! AXUIElement, kAXChildrenAttribute) as? [AXUIElement] ?? []
} else { roots = windows }
let elements = roots.flatMap(descendants)
if command == "tree" || command == "menu-tree" {
    for item in elements {
        print(attribute(item, kAXRoleAttribute) as? String ?? "", title(item))
    }
    exit(0)
}
guard arguments.count >= 3, let target = elements.first(where: {
    title($0).split(separator: "|", omittingEmptySubsequences: false).contains(Substring(arguments[2]))
        && (arguments.count < 5 || attribute($0, kAXRoleAttribute) as? String == arguments[4])
}) else { exit(3) }
switch command {
case "press", "menu-press": press(target)
case "value": print(attribute(target, kAXValueAttribute) ?? "")
case "enabled": print((attribute(target, kAXEnabledAttribute) as? Bool) == true ? "true" : "false")
case "set":
    guard arguments.count >= 4,
          AXUIElementSetAttributeValue(target, kAXValueAttribute as CFString, arguments[3] as CFString) == .success else { exit(4) }
case "drag":
    guard arguments.count >= 4, let distance = Double(arguments[3]), let bounds = bounds(target) else { exit(4) }
    NSRunningApplication(processIdentifier: pid)?.activate(options: [])
    Thread.sleep(forTimeInterval: 0.15)
    let start = CGPoint(x: bounds.midX, y: bounds.midY)
    CGEvent(mouseEventSource: nil, mouseType: .leftMouseDown, mouseCursorPosition: start, mouseButton: .left)?.post(tap: .cghidEventTap)
    for step in 1...8 {
        let point = CGPoint(x: start.x + distance * Double(step) / 8, y: start.y)
        CGEvent(mouseEventSource: nil, mouseType: .leftMouseDragged, mouseCursorPosition: point, mouseButton: .left)?.post(tap: .cghidEventTap)
        Thread.sleep(forTimeInterval: 0.025)
    }
    let end = CGPoint(x: start.x + distance, y: start.y)
    CGEvent(mouseEventSource: nil, mouseType: .leftMouseUp, mouseCursorPosition: end, mouseButton: .left)?.post(tap: .cghidEventTap)
default: exit(4)
}
