import AVFoundation
import Foundation

/// What plays on this iPad, in any app. Apple lets an app hear that once you have picked the whole screen in Apple's own window, from iPadOS 27 on;
/// 27.2 is the first that keeps the app's own notes out of it. Only the sound is asked for: no picture is taken, and nothing is kept.
protocol Ear: AnyObject {
    var may: ((String) -> Void)? { get set }              // "asking", "yes" or "no"
    var sound: (([Float], Double) -> Void)? { get set }   // one channel, 48 kHz; ms on the iPad's clock at its end
    func listen()
    func rest()
}

enum Ears {
    static func make() -> Ear? {
        #if TEST
        if env["MPK_EAR"] == "none" { return nil }
        if env["MPK_EAR"] != "real", let e = PretendEar() { return e }
        #endif
        #if canImport(ScreenCaptureKit)
        if #available(iOS 27.2, *), ScreenEar.can { return ScreenEar() }
        #endif
        return nil
    }
}

#if canImport(ScreenCaptureKit)
import ScreenCaptureKit

@available(iOS 27.2, *)
final class ScreenEar: NSObject, Ear, SCContentSharingPickerObserver, SCStreamDelegate, SCStreamOutput {
    static var can: Bool { SCContentSharingPicker.shared.isAvailable }
    var may: ((String) -> Void)?, sound: (([Float], Double) -> Void)?
    private var picked: SCContentFilter?, stream: SCStream?, want = false, watching = false
    private let work = DispatchQueue(label: "what plays")

    func listen() { // on the main thread, like everything here but the sound itself
        want = true
        if stream != nil { may?("yes"); return }
        if let f = picked { open(f, again: true) } else { ask() }
    }
    func rest() { want = false; let s = stream; stream = nil; if let s { Task { try? await s.stopCapture() } } }

    private func ask() {
        let p = SCContentSharingPicker.shared
        if !watching { watching = true; p.add(self) }
        p.isActive = true; may?("asking"); p.present()
    }
    func contentSharingPicker(_ p: SCContentSharingPicker, didUpdateWith f: SCContentFilter, for s: SCStream?) { DispatchQueue.main.async { self.picked = f; if self.want { self.open(f, again: false) } } }
    func contentSharingPicker(_ p: SCContentSharingPicker, didCancelFor s: SCStream?) { DispatchQueue.main.async { if self.stream == nil { self.may?("no") } } }
    func contentSharingPickerStartDidFailWithError(_ e: Error) { DispatchQueue.main.async { self.may?("no") } }

    /// again: this choice was made earlier. If the iPad no longer takes it, it asks anew.
    private func open(_ f: SCContentFilter, again: Bool) {
        Task { @MainActor in
            for small in [true, false] { // no picture is wanted, so the smallest one is asked for; an iPad that won't have that gets its usual size
                let c = SCStreamConfiguration(); c.capturesAudio = true; c.excludesCurrentProcessAudio = true; c.sampleRate = 48000; c.channelCount = 2
                if small { c.width = 64; c.height = 64 }
                let s = SCStream(filter: f, configuration: c, delegate: self)
                do { try s.addStreamOutput(self, type: .audio, sampleHandlerQueue: work); try await s.startCapture() } catch { continue }
                if want { stream = s; may?("yes") } else { try? await s.stopCapture() }
                return
            }
            picked = nil
            if want { if again { ask() } else { may?("no") } }
        }
    }
    func stream(_ s: SCStream, didStopWithError e: Error) { DispatchQueue.main.async { guard self.stream === s else { return }; self.stream = nil; self.picked = nil; self.may?("no") } } // you pressed stop on the iPad's own red mark, or another app took over

    func stream(_ s: SCStream, didOutputSampleBuffer b: CMSampleBuffer, of type: SCStreamOutputType) {
        guard type == .audio, b.isValid, let f = b.formatDescription?.audioStreamBasicDescription, f.mSampleRate > 0 else { return }
        var at = b.presentationTimeStamp; if let c = s.synchronizationClock { at = CMSyncConvertTime(at, from: c, to: CMClockGetHostTimeClock()) }
        let n = b.numSamples, whole = f.mFormatFlags & kAudioFormatFlagIsFloat == 0
        var y = [Float](repeating: 0, count: n)
        try? b.withAudioBufferList { list, _ in
            var of: Float = 0
            for k in list {
                let wide = max(1, Int(k.mNumberChannels)); guard let d = k.mData else { continue }; of += Float(wide)
                for c in 0..<wide {
                    if whole { let x = d.assumingMemoryBound(to: Int16.self); for i in 0..<min(n, Int(k.mDataByteSize) / 2 / wide) { y[i] += Float(x[i * wide + c]) / 32768 } }
                    else { let x = d.assumingMemoryBound(to: Float.self); for i in 0..<min(n, Int(k.mDataByteSize) / 4 / wide) { y[i] += x[i * wide + c] } }
                }
            }
            if of > 1 { for i in 0..<n { y[i] /= of } }
        }
        if f.mSampleRate != 48000, n > 1 { // it was asked for 48 kHz
            let step = f.mSampleRate / 48000, m = Int(Double(n) / step)
            y = (0..<m).map { let p = min(Double($0) * step, Double(n - 1)), i = Int(p), r = Float(p - Double(i)); return y[i] * (1 - r) + y[min(i + 1, n - 1)] * r }
        }
        sound?(y, 1000 * (at.seconds + Double(n) / f.mSampleRate))
    }
}
#endif
