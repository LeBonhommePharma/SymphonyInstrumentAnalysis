import CoreMIDI
import Foundation

/// Milliseconds on the iPad's own clock, the one that also stamps keys and sound.
enum Clock {
    private static let tick: Double = { var b = mach_timebase_info_data_t(); mach_timebase_info(&b); return Double(b.numer) / Double(b.denom) / 1e6 }()
    static func ms(_ t: UInt64) -> Double { Double(t) * tick }
    static var now: Double { ms(mach_absolute_time()) }
}

/// Every music keyboard on the USB-C port, plugged in now or later.
final class Keys {
    var heard: (([[Any]]) -> Void)?   // [[source, bytes, ms]]
    var ports: (([[Any]]) -> Void)?   // [[source, name]]
    private var client = MIDIClientRef(), port = MIDIPortRef(), open: [MIDIEndpointRef] = []

    func start() {
        MIDIClientCreateWithBlock("MPK play-along" as CFString, &client) { [weak self] n in
            if n.pointee.messageID == .msgSetupChanged { DispatchQueue.main.async { self?.look() } }
        }
        MIDIInputPortCreateWithBlock(client, "in" as CFString, &port) { [weak self] list, from in
            let source = UInt(bitPattern: from), now = Clock.now
            self?.heard?(list.unsafeSequence().map { p in
                let at = p.pointee.timeStamp, n = Int(p.pointee.length), first = UnsafeRawPointer(p) + MemoryLayout<MIDIPacket>.offset(of: \.data)! // a packet can be longer than what its type shows
                return [source, (0..<n).map { Int((first + $0).load(as: UInt8.self)) }, at == 0 ? now : Clock.ms(at)]
            })
        }
        look()
    }
    func look() {
        for s in open { MIDIPortDisconnectSource(port, s) }
        open = []
        var names: [[Any]] = []
        for i in 0..<MIDIGetNumberOfSources() {
            let s = MIDIGetSource(i); var name: Unmanaged<CFString>?
            MIDIObjectGetStringProperty(s, kMIDIPropertyDisplayName, &name); let called = name?.takeRetainedValue() as String? ?? "MIDI"
            guard MIDIPortConnectSource(port, s, UnsafeMutableRawPointer(bitPattern: UInt(s))) == noErr else { continue }
            open.append(s); names.append([UInt(s), called])
        }
        ports?(names)
    }
}
