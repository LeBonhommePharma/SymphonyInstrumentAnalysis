import AVFoundation
import SwiftUI
import WebKit

@main
struct PlayAlong: App {
    @Environment(\.scenePhase) private var phase
    private static let desk = Desk()
    private static let night = Color(.sRGB, red: 8 / 255, green: 9 / 255, blue: 26 / 255)
    var body: some Scene {
        WindowGroup {
            Page(desk: Self.desk).ignoresSafeArea(.keyboard).background(Self.night.ignoresSafeArea()).preferredColorScheme(.dark).persistentSystemOverlays(.hidden)
        }
        .onChange(of: phase) { _, p in Self.desk.seen(p != .background) }
    }
}

struct Page: UIViewRepresentable {
    let desk: Desk
    func makeUIView(context: Context) -> UIView { desk.room }
    func updateUIView(_ v: UIView, context: Context) {}
}

/// Between the page and the iPad. The page calls it with webkit.messageHandlers.app, as it does on the Mac, and is answered through HOST.from (mac/host.js).
final class Desk: NSObject, WKScriptMessageHandlerWithReply, WKNavigationDelegate, WKUIDelegate {
    static let home = "https://play-along.thebonhomme.com/" // where the page thinks it is, which is what keeps its progress. Nothing is ever fetched from there
    let room = UIView()
    private(set) var web: WKWebView!
    private let keys = Keys(), ear = Ears.make()
    private var ready = false, shown = true, first = false, lively = Clock.now, left = 0

    override init() {
        super.init()
        room.backgroundColor = UIColor(red: 8 / 255, green: 9 / 255, blue: 26 / 255, alpha: 1)
        page()
        keys.heard = { [weak self] m in DispatchQueue.main.async { self?.lively = Clock.now; self?.say("midi", [m]) } }
        keys.ports = { [weak self] p in DispatchQueue.main.async { self?.say("ports", [p]) } }
        keys.start()
        ear?.may = { [weak self] m in self?.say("may", [m]); if m == "yes" { self?.song() } }
        ear?.sound = { [weak self] x, end in
            let loud = x.contains { abs($0) > 0.001 }, b = x.withUnsafeBytes { Data($0) }.base64EncodedString()
            DispatchQueue.main.async { if loud { self?.lively = Clock.now }; self?.say("sound", [b, end]) }
        }
        NotificationCenter.default.addObserver(forName: AVAudioSession.routeChangeNotification, object: nil, queue: .main) { [weak self] _ in self?.song() }
        Timer.scheduledTimer(withTimeInterval: 10, repeats: true) { [weak self] _ in if let s = self { UIApplication.shared.isIdleTimerDisabled = Clock.now - s.lively < 180_000 } } // hands on the MPK look like nobody to an iPad
        #if TEST
        Test.start(self)
        #endif
    }

    /// To the page, in order. Not while it is out of sight: the iPad puts it to sleep there, and everything would wait in line.
    func say(_ what: String, _ a: [Any]) {
        guard ready, shown || what == "may", let d = try? JSONSerialization.data(withJSONObject: a), let s = String(data: d, encoding: .utf8) else { return }
        web.evaluateJavaScript("HOST.from.\(what)(...\(s))", completionHandler: nil)
    }
    /// Who plays and how late it reaches the ear. An iPad doesn't say which app it is, or which song.
    private func song() { say("song", [["key": "pad", "name": "", "id": "", "title": "", "by": "", "call": "", "others": [], "late": 1000 * AVAudioSession.sharedInstance().outputLatency] as [String: Any]]) }

    func seen(_ y: Bool) {
        guard y != shown else { return }; shown = y; left += 1
        if y { keys.look(); song(); return }
        let now = left; DispatchQueue.main.asyncAfter(deadline: .now() + 180) { [weak self] in guard let s = self, s.left == now else { return }; s.ear?.rest(); s.say("may", ["no"]) } // nobody is listened to for long behind their back
    }

    private func page() {
        ready = false; first = true
        let c = WKWebViewConfiguration(); c.mediaTypesRequiringUserActionForPlayback = []; c.allowsInlineMediaPlayback = true
        c.userContentController.addScriptMessageHandler(self, contentWorld: .page, name: "app")
        c.userContentController.addUserScript(WKUserScript(source: "window.PAD = { hears: \(ear != nil) }", injectionTime: .atDocumentStart, forMainFrameOnly: true))
        web?.removeFromSuperview(); web = WKWebView(frame: room.bounds, configuration: c); web.autoresizingMask = [.flexibleWidth, .flexibleHeight]; web.navigationDelegate = self; web.uiDelegate = self
        web.isOpaque = false; web.backgroundColor = .clear; web.underPageBackgroundColor = room.backgroundColor; web.scrollView.contentInsetAdjustmentBehavior = .never; web.allowsLinkPreview = false
        #if TEST
        web.isInspectable = true
        #endif
        room.addSubview(web)
        if let u = Bundle.main.url(forResource: "page", withExtension: "html") ?? Bundle.module.url(forResource: "page", withExtension: "html"), let s = try? String(contentsOf: u, encoding: .utf8) { web.loadHTMLString(s, baseURL: URL(string: Self.home)) }
    }

    func userContentController(_ u: WKUserContentController, didReceive m: WKScriptMessage, replyHandler r: @escaping (Any?, String?) -> Void) {
        switch (m.body as? [Any])?.first as? String {
        case "clock": r(Clock.now, nil); return
        case "ready": ready = true; keys.look()
        case "listen", "allow": if ready { ear?.listen() }
        case "rest": ear?.rest()
        default: break
        }
        r(true, nil)
    }

    func webView(_ w: WKWebView, decidePolicyFor a: WKNavigationAction, decisionHandler d: @escaping (WKNavigationActionPolicy) -> Void) { // the page stays where it is. A link of its own opens in your browser, and only when you press it
        let u = a.request.url, main = a.targetFrame?.isMainFrame ?? false
        if first, main, u?.absoluteString == Self.home || u?.absoluteString == "about:blank" { first = false; d(.allow); return }
        if a.navigationType == .linkActivated, let u, u.scheme == "https", !u.absoluteString.hasPrefix(Self.home) { UIApplication.shared.open(u) }
        d(.cancel)
    }
    func webView(_ w: WKWebView, createWebViewWith c: WKWebViewConfiguration, for a: WKNavigationAction, windowFeatures f: WKWindowFeatures) -> WKWebView? { if let u = a.request.url, u.scheme == "https" { UIApplication.shared.open(u) }; return nil }
    func webView(_ w: WKWebView, requestMediaCapturePermissionFor o: WKSecurityOrigin, initiatedByFrame f: WKFrameInfo, type: WKMediaCaptureType, decisionHandler d: @escaping (WKPermissionDecision) -> Void) { d(type == .microphone ? .grant : .deny) } // the iPad itself asks you
    func webViewWebContentProcessDidTerminate(_ w: WKWebView) { ear?.rest(); page() } // the page fell over: it starts anew
}
