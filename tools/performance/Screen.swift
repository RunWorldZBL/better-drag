// Read-only macOS probe. Never switches modes, captures pixels or exports device identifiers.
import AppKit
import CoreGraphics
import QuartzCore

struct ScreenSample: Encodable {
    let width, height, pixelsWide, pixelsHigh: Int
    let modeHz: Double
    let intervalsMs: [Double]
}

func fail(_ reason: String) -> Never {
    FileHandle.standardError.write(Data((reason + "\n").utf8))
    exit(1)
}

final class Sampler: NSObject {
    var times = [CFTimeInterval]()

    @objc func tick(_ link: CADisplayLink) {
        times.append(link.timestamp)
    }
}

let display = CGMainDisplayID()
let app = NSApplication.shared
app.setActivationPolicy(.prohibited)
guard CGDisplayIsAsleep(display) == 0, CGDisplayIsInMirrorSet(display) == 0,
    let mode = CGDisplayCopyDisplayMode(display),
    let screen = NSScreen.screens.first(where: {
        $0.deviceDescription[NSDeviceDescriptionKey("NSScreenNumber")] as? CGDirectDisplayID == display
    })
else { fail("Expected one awake, unmirrored primary screen") }

let sampler = Sampler()
let link = screen.displayLink(target: sampler, selector: #selector(Sampler.tick))
link.add(to: .main, forMode: .common)
let end = Date().addingTimeInterval(10)
while sampler.times.count < 191 && Date() < end {
    RunLoop.main.run(until: Date().addingTimeInterval(0.05))
}
link.invalidate()

guard sampler.times.count >= 191, display == CGMainDisplayID(),
    CGDisplayCopyDisplayMode(display)?.ioDisplayModeID == mode.ioDisplayModeID
else { fail("Screen mode changed or too few native display-link samples") }

let times = sampler.times.dropFirst(10).prefix(181)
let intervals = zip(times, times.dropFirst()).map { t0, t1 in
    ((t1 - t0) * 1_000_000).rounded() / 1_000
}
let sample = ScreenSample(width: mode.width, height: mode.height, pixelsWide: mode.pixelWidth,
                          pixelsHigh: mode.pixelHeight, modeHz: mode.refreshRate, intervalsMs: intervals)
FileHandle.standardOutput.write(try JSONEncoder().encode(sample))
