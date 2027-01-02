#if TEST
// Only for the pretend iPad (ios/test/run.js), never in the app you install: a song from a file in place of what plays, a pretend MPK, and a diary of what the page shows.
import CoreMIDI
import Foundation
import UIKit

let env = ProcessInfo.processInfo.environment

/// Plays a WAV file (16 bits, one channel, 48 kHz) into the ear in its own time, and writes down when it began.
final class PretendEar: Ear {
    var may: ((String) -> Void)?, sound: (([Float], Double) -> Void)?
    private let dir: String, work = DispatchQueue(label: "song"); private var timer: DispatchSourceTimer?, t0 = 0.0, told = false
    init?() { guard let d = env["MPK_TEST"] else { return nil }; dir = d }
    func listen() {
        if env["MPK_EAR"] == "no", !told { told = true; may?("asking"); DispatchQueue.main.asyncAfter(deadline: .now() + 2) { self.may?("no") }; return }
        if timer != nil { may?("yes"); return }
        may?("asking"); DispatchQueue.main.asyncAfter(deadline: .now() + 1.5) { self.may?("yes"); self.play() }
    }
    func rest() { timer?.cancel(); timer = nil }
    private func play() {
        guard let d = FileManager.default.contents(atPath: dir + "/song.wav") else { return }
        let x = d.dropFirst(44).withUnsafeBytes { Array($0.bindMemory(to: Int16.self)) }, step = 1024
        t0 = Clock.now + 4000; try? "\(t0) 0\n".write(toFile: dir + "/song.start", atomically: true, encoding: .utf8) // four seconds of silence first
        var at = -4 * 48000
        let t = DispatchSource.makeTimerSource(flags: .strict, queue: work); timer = t; t.schedule(deadline: .now(), repeating: .milliseconds(10), leeway: .milliseconds(1))
        t.setEventHandler { [self] in
            while Double(at + step) / 48 < Clock.now - t0 { sound?((at..<(at + step)).map { $0 >= 0 && $0 < x.count ? Float(x[$0]) / 32768 : 0 }, t0 + Double(at + step) / 48); at += step }
        }
        t.resume()
    }
}

enum Test {
    private static var client = MIDIClientRef(), mpk = MIDIEndpointRef()
    static func start(_ desk: Desk) {
        guard let dir = env["MPK_TEST"] else { return }
        let fm = FileManager.default; var all = ""
        func take(_ n: String) -> String? { guard let d = fm.contents(atPath: dir + "/" + n) else { return nil }; try? fm.removeItem(atPath: dir + "/" + n); return String(data: d, encoding: .utf8) }
        let state = String(data: fm.contents(atPath: dir + "/state.js") ?? Data(), encoding: .utf8) ?? "null"
        MIDIClientCreateWithBlock("test" as CFString, &client, nil)
        var s: [String] = []
        #if canImport(ScreenCaptureKit)
        if #available(iOS 27.2, *) { s.append("this pretend iPad \(ScreenEar.can ? "says it can" : "says it can't") be asked for its sound") } else { s.append("this pretend iPad is older than 27.2") }
        #else
        s.append("built without Apple's ScreenCaptureKit")
        #endif
        try? s.joined(separator: "\n").write(toFile: dir + "/notes.txt", atomically: true, encoding: .utf8)
        Timer.scheduledTimer(withTimeInterval: 0.1, repeats: true) { _ in
            if let js = take("do.js") { desk.web.evaluateJavaScript(js) { _, e in if let e { all += "{\"error\":\"\((e as NSError).userInfo["WKJavaScriptExceptionMessage"] ?? "?")\"}\n" } } }
            if let k = take("mpk") { // "in", "out", or "hit START MS COUNT": pad 1 on every beat, to the millisecond
                let w = k.split(separator: " ").map(String.init)
                if w[0] == "in" { MIDISourceCreateWithProtocol(client, "MPK mini 3" as CFString, ._1_0, &mpk) } else if w[0] == "out" { MIDIEndpointDispose(mpk) }
                else if let a = Double(w[1]), let every = Double(w[2]), let n = Int(w[3]) {
                    DispatchQueue.global(qos: .userInteractive).async {
                        for i in 0..<n {
                            let at = a + Double(i) * every; while Clock.now < at { usleep(300) }
                            var l = MIDIEventList(); let p = MIDIEventListInit(&l, ._1_0); var u: UInt32 = 0x2099_2464; MIDIEventListAdd(&l, MemoryLayout<MIDIEventList>.size, p, mach_absolute_time(), 1, &u); MIDIReceivedEventList(mpk, &l)
                        }
                    }
                }
            }
            if let w = take("turn"), let scene = UIApplication.shared.connectedScenes.first as? UIWindowScene { scene.requestGeometryUpdate(.iOS(interfaceOrientations: w == "landscape" ? .landscapeRight : .portrait)) { e in all += "{\"note\":\"\(e.localizedDescription)\"}\n" } }
            let a = Clock.now
            desk.web.evaluateJavaScript(state) { r, _ in all += "{\"a\":\(a),\"b\":\(Clock.now),\"s\":\(r as? String ?? "null")}\n"; try? all.write(toFile: dir + "/log.jsonl", atomically: true, encoding: .utf8) }
        }
    }
}
#endif
