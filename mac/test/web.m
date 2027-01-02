// What a page can do inside this Mac's web view: web HOW   (HOW: https, file or scheme)
#import <Cocoa/Cocoa.h>
#import <WebKit/WebKit.h>
#import <mach/mach_time.h>
static NSString *const kPage = @"<!doctype html><meta charset=utf8><title>x</title><body>hi<script>"
"async function facts(){const o={};o.secure=isSecureContext;o.origin=location.origin;try{o.before=localStorage.getItem('n');localStorage.setItem('n',String(1+Number(o.before||0)))}catch(e){o.store=String(e)}"
"o.midi=typeof navigator.requestMIDIAccess;o.ua=navigator.userAgent;o.lang=navigator.language;const c=new AudioContext();o.state0=c.state;o.rate=c.sampleRate;"
"const u=URL.createObjectURL(new Blob([\"registerProcessor('e',class extends AudioWorkletProcessor{process(){return true}})\"],{type:'text/javascript'}));"
"try{await c.audioWorklet.addModule(u);new AudioWorkletNode(c,'e').connect(c.destination);o.worklet='ok'}catch(e){o.worklet=String(e)}await new Promise(r=>setTimeout(r,1500));o.state=c.state;o.time=c.currentTime;o.base=c.baseLatency;o.out=c.outputLatency;o.stamp=c.getOutputTimestamp?JSON.stringify(c.getOutputTimestamp()):'none';o.now=performance.now();"
"o.vis=document.visibilityState;o.raf=await new Promise(r=>{let n=0,t=performance.now();(function f(){n++;performance.now()-t<1000?requestAnimationFrame(f):r(n)})();setTimeout(()=>r('stalled '+n),3000)});"
"try{const r=await fetch('https://example.com/');o.net=r.status}catch(e){o.net='blocked'}const a=[];for(let i=0;i<8;i++){const t0=performance.now(),h=await webkit.messageHandlers.clock.postMessage('t'),t1=performance.now();a.push([+(t1-t0).toFixed(2),+(h-(t0+t1)/2).toFixed(3)])}o.clock=a;return JSON.stringify(o)}"
"</script>";
@interface H : NSObject <WKScriptMessageHandlerWithReply, WKURLSchemeHandler> @end
@implementation H
- (void)userContentController:(WKUserContentController *)u didReceiveScriptMessage:(WKScriptMessage *)m replyHandler:(void (^)(id, NSString *))r { mach_timebase_info_data_t tb; mach_timebase_info(&tb); r(@(mach_absolute_time() * ((double)tb.numer / tb.denom / 1e6)), nil); }
- (void)webView:(WKWebView *)w startURLSchemeTask:(id<WKURLSchemeTask>)t { NSData *d = [kPage dataUsingEncoding:NSUTF8StringEncoding]; [t didReceiveResponse:[[NSURLResponse alloc] initWithURL:t.request.URL MIMEType:@"text/html" expectedContentLength:d.length textEncodingName:@"utf-8"]]; [t didReceiveData:d]; [t didFinish]; }
- (void)webView:(WKWebView *)w stopURLSchemeTask:(id<WKURLSchemeTask>)t {}
@end
int main(int c, const char **v) { @autoreleasepool {
  NSApplication *app = NSApplication.sharedApplication; [app setActivationPolicy:NSApplicationActivationPolicyRegular]; H *h = [H new]; WKWebViewConfiguration *o = [WKWebViewConfiguration new]; o.mediaTypesRequiringUserActionForPlayback = WKAudiovisualMediaTypeNone; [o setURLSchemeHandler:h forURLScheme:@"playalong"];
  [o.userContentController addScriptMessageHandlerWithReply:h contentWorld:WKContentWorld.pageWorld name:@"clock"]; WKWebView *w = [[WKWebView alloc] initWithFrame:NSMakeRect(0, 0, 800, 600) configuration:o];
  NSWindow *n = [[NSWindow alloc] initWithContentRect:NSMakeRect(50, 50, 800, 600) styleMask:NSWindowStyleMaskTitled backing:NSBackingStoreBuffered defer:NO]; n.contentView = w; [n makeKeyAndOrderFront:nil]; [app activateIgnoringOtherApps:YES];
  NSString *how = @(v[1]); NSString *tmp = [NSTemporaryDirectory() stringByAppendingPathComponent:@"playalong-probe.html"]; [kPage writeToFile:tmp atomically:YES encoding:NSUTF8StringEncoding error:nil];
  if ([how isEqualToString:@"https"]) [w loadHTMLString:kPage baseURL:[NSURL URLWithString:@"https://play-along.thebonhomme.com/"]]; else if ([how isEqualToString:@"file"]) [w loadFileURL:[NSURL fileURLWithPath:tmp] allowingReadAccessToURL:[NSURL fileURLWithPath:tmp]]; else [w loadRequest:[NSURLRequest requestWithURL:[NSURL URLWithString:@"playalong://app/"]]];
  dispatch_after(dispatch_time(DISPATCH_TIME_NOW, 2 * NSEC_PER_SEC), dispatch_get_main_queue(), ^{ [w callAsyncJavaScript:@"return await facts()" arguments:nil inFrame:nil inContentWorld:WKContentWorld.pageWorld completionHandler:^(id r, NSError *e) { printf("%s: %s\n", v[1], [(r ?: e) description].UTF8String); fflush(stdout); [w.configuration.websiteDataStore fetchDataRecordsOfTypes:WKWebsiteDataStore.allWebsiteDataTypes completionHandler:^(NSArray *x) { printf("records %lu\n", (unsigned long)x.count); exit(0); }]; }]; });
  dispatch_after(dispatch_time(DISPATCH_TIME_NOW, 25 * NSEC_PER_SEC), dispatch_get_main_queue(), ^{ printf("%s: no answer\n", v[1]); exit(1); }); [app run];
} return 0; }
