import SwiftUI

struct FilmTimeline: View {
    private enum Handle: Hashable { case playhead, start, end }
    @ObservedObject var converter: Converter
    let video: Media.Video
    let compact: Bool
    @FocusState private var focus: Handle?
    @State private var dragAnchor: Double?
    private let trim = Color(red: 1, green: 0.77, blue: 0)
    private var height: CGFloat { compact ? 42 : 54 }
    private var gif: Bool { converter.options.mode == .gif }
    private var duration: Double { max(0, gif ? converter.media?.duration ?? video.duration : converter.lastFrame) }
    private var start: Double { converter.options.gifStart }
    private var end: Double { min(duration, start + converter.options.gifDuration) }

    var body: some View {
        VStack(spacing: 8) {
            HStack(spacing: 10) {
                (Text(timeCode(converter.position)).fontWeight(.semibold)
                 + Text(" / " + timeCode(video.duration)).foregroundColor(.secondary))
                    .font(.system(size: 13, design: .monospaced))
                    .fixedSize()
                HStack(spacing: 8) {
                    Button { converter.step(-1) } label: {
                        Label(L("上一帧", "Previous frame"), systemImage: "chevron.left").frame(minHeight: 20)
                    }
                        .disabled(converter.position <= 0)
                    Button { converter.step(1) } label: {
                        Label(L("下一帧", "Next frame"), systemImage: "chevron.right").frame(minHeight: 20)
                    }
                        .disabled(converter.position >= converter.lastFrame)
                }
                .modifier(GlassButton())
                .controlSize(.large)
                .fixedSize()
                .disabled(converter.disabled)
                Text(converter.previewError ? L("这一位置无法预览，请移动指示线重试", "Move the playhead to retry the preview.")
                    : gif ? L("拖动黄色边框选择 GIF 片段，左右方向键微调 0.1 秒", "Drag the yellow edges. Use ← → for 0.1 s steps.")
                    : L("拖动白线预览画面，聚焦后用 ← → 逐帧移动", "Drag to preview. Use ← → to step by frame."))
                    .lineLimit(1).foregroundStyle(.secondary).font(.system(size: 12))
                Spacer(minLength: 0)
                if !gif {
                    Button(action: converter.saveFrameCover) {
                        Text(converter.coverSaving ? L("正在保存…", "Saving…") : L("设为封面", "Set as cover")).frame(minHeight: 20)
                    }
                        .modifier(GlassButton())
                        .controlSize(.large)
                        .fixedSize()
                        .disabled(!converter.canSetCover)
                }
            }
            GeometryReader { geometry in
                let inset: CGFloat = gif ? 16 : 7
                let width = max(1, geometry.size.width - 2 * inset)
                ZStack(alignment: .topLeading) {
                    RoundedRectangle(cornerRadius: 8).fill(Color(red: 0.09, green: 0.09, blue: 0.105))
                    perforations.offset(y: 3).allowsHitTesting(false)
                    perforations.offset(y: height + 11).allowsHitTesting(false)
                    track(width)
                        .offset(x: inset, y: 9)
                    if gif {
                        handle(.start, width: width).offset(x: inset + offset(start, width) - 14, y: 9)
                        handle(.end, width: width).offset(x: inset + offset(end, width), y: 9)
                    } else if let cover = converter.cover?.time {
                        Text(L("封面", "Cover"))
                            .font(.system(size: 10, weight: .semibold))
                            .foregroundStyle(.white)
                            .padding(.horizontal, 6).padding(.vertical, 2)
                            .background(.blue, in: Capsule())
                            .position(x: max(22, min(geometry.size.width - 22, inset + offset(cover, width))), y: 1)
                            .allowsHitTesting(false)
                    }
                }
            }
            .frame(height: height + 18)
        }
        .padding(.horizontal, compact ? 12 : 14)
        .padding(.vertical, compact ? 8 : 10)
    }

    private var perforations: some View {
        Canvas { context, size in
            for x in stride(from: 6.0, to: size.width - 9, by: 14) {
                context.fill(Path(roundedRect: CGRect(x: x, y: 0, width: 6, height: 4), cornerRadius: 1), with: .color(.white.opacity(0.23)))
            }
        }
        .frame(height: 4)
        .accessibilityHidden(true)
    }

    private func offset(_ seconds: Double, _ width: CGFloat) -> CGFloat {
        min(width, max(0, width * seconds / max(duration, 0.001)))
    }

    private func track(_ width: CGFloat) -> some View {
        let frames = converter.thumbnails
        let count = max(1, frames.isEmpty ? 12 : frames.count)
        let tile = width / CGFloat(count)
        let view = ZStack(alignment: .leading) {
            HStack(spacing: 0) {
                ForEach(0..<count, id: \.self) { index in
                    ZStack {
                        Color(red: 0.15, green: 0.15, blue: 0.17)
                        if !frames.isEmpty, let image = frames[index].image {
                            Image(nsImage: image).resizable().scaledToFill()
                        }
                    }
                    .frame(width: tile, height: height).clipped()
                    .overlay(alignment: .leading) { if index > 0 { Rectangle().fill(.black.opacity(0.65)).frame(width: 1) } }
                }
            }
            .accessibilityHidden(true)
            if gif {
                let leading = offset(start, width)
                let trailing = offset(end, width)
                Rectangle().fill(.black.opacity(0.62)).frame(width: leading, height: height)
                Rectangle().fill(.black.opacity(0.62)).frame(width: width - trailing, height: height).offset(x: trailing)
                Rectangle().strokeBorder(trim, lineWidth: 3).frame(width: max(0, trailing - leading), height: height).offset(x: leading)
            } else if let cover = converter.cover?.time {
                Rectangle().fill(.blue).frame(width: 2, height: height).offset(x: offset(cover, width) - 1)
            }
            VStack(spacing: 0) {
                Circle().frame(width: 8, height: 8)
                Rectangle().frame(width: 2, height: height - 8)
            }
            .foregroundStyle(.white)
            .shadow(color: .black.opacity(0.45), radius: 1)
            .offset(x: min(width - 8, max(0, offset(converter.position, width) - 4)))
        }
        .frame(width: width, height: height)
        .clipShape(RoundedRectangle(cornerRadius: 3))
        .contentShape(Rectangle())
        .gesture(DragGesture(minimumDistance: 0).onChanged { gesture in
            guard !converter.disabled else { return }
            focus = .playhead
            converter.seek(duration * gesture.location.x / width)
        })
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(gif ? L("预览时间", "Preview time") : L("封面时间", "Cover time"))
        .accessibilityValue(timeCode(converter.position))
        .accessibilityAdjustableAction { direction in
            if direction == .increment { converter.step(1) }
            if direction == .decrement { converter.step(-1) }
        }
        return keyInput(view, target: .playhead)
    }

    private func handle(_ handle: Handle, width: CGFloat) -> some View {
        let value = handle == .start ? start : end
        let view = ZStack {
            RoundedRectangle(cornerRadius: 3).fill(trim)
            Capsule().fill(.black.opacity(0.55)).frame(width: 2, height: 17)
        }
        .frame(width: 14, height: height)
        .gesture(DragGesture(minimumDistance: 0).onChanged { gesture in
            guard !converter.disabled else { return }
            focus = handle
            if dragAnchor == nil { dragAnchor = value }
            move(handle, to: (dragAnchor ?? value) + duration * gesture.translation.width / width)
        }.onEnded { _ in dragAnchor = nil })
        .accessibilityLabel(handle == .start ? L("GIF 开始", "GIF start") : L("GIF 结束", "GIF end"))
        .accessibilityValue(timeCode(value))
        .accessibilityAdjustableAction { direction in
            if direction == .increment { move(handle, to: value + 0.1) }
            if direction == .decrement { move(handle, to: value - 0.1) }
        }
        return keyInput(view, target: handle)
    }

    private func move(_ handle: Handle, to seconds: Double) {
        guard !converter.disabled else { return }
        let value = (seconds * 100).rounded() / 100
        if handle == .start {
            let next = min(max(0, end - 0.1), max(0, value))
            converter.gifRange(start: next, end: end)
            converter.seek(next)
        } else {
            let next = min(duration, max(start + 0.1, value))
            converter.gifRange(start: start, end: next)
            converter.seek(next)
        }
    }

    private func adjust(_ handle: Handle, _ direction: Int, shifted: Bool = false) {
        if handle == .playhead { converter.step(direction) }
        else { move(handle, to: (handle == .start ? start : end) + Double(direction) * (shifted ? 1 : 0.1)) }
    }

    @ViewBuilder private func keyInput<Content: View>(_ content: Content, target: Handle) -> some View {
        let focusable = content
            .focusable(!converter.disabled)
            .focused($focus, equals: target)
            .overlay { if focus == target { RoundedRectangle(cornerRadius: 3).strokeBorder(.blue, lineWidth: 2).allowsHitTesting(false) } }
        if #available(macOS 14, *) {
            focusable.onKeyPress(keys: [.leftArrow, .rightArrow, .upArrow, .downArrow, .home, .end], phases: [.down, .repeat]) { press in
                switch press.key {
                case .leftArrow, .downArrow: adjust(target, -1, shifted: press.modifiers.contains(.shift))
                case .rightArrow, .upArrow: adjust(target, 1, shifted: press.modifiers.contains(.shift))
                case .home: if target == .playhead { converter.seek(0) }
                case .end: if target == .playhead { converter.seek(converter.lastFrame) }
                default: return .ignored
                }
                return .handled
            }
        } else {
            focusable.onMoveCommand { direction in
                switch direction {
                case .left, .down: adjust(target, -1)
                case .right, .up: adjust(target, 1)
                default: break
                }
            }
        }
    }
}
