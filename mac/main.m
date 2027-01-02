// MPK play-along: the Play page in a window of its own, with two things a web page can't have on a Mac in every browser: ears for the song that is
// playing in another app, and the MPK mini itself.
//
// It hears one app at a time, through the Mac's own "system audio" permission, which the Mac asks for once. The sound goes to the page's ear in memory and
// nowhere else: nothing here writes a sound down, and nothing here uses a network. It can't press a key, move the mouse or look at a screen. The installer
// reads that from the finished program, call by call.
//
// Which app is the song: one that gives sound, and is not this one, not on a call (its microphone is open), and not a game (it says so itself).
// The one that plays stays the song as long as it sounds. What you picked by hand against another app is remembered.
#import <Cocoa/Cocoa.h>
#import <CoreAudio/AudioHardwareTapping.h>
#import <CoreAudio/CATapDescription.h>
#import <CoreAudio/CoreAudio.h>
#import <CoreMIDI/CoreMIDI.h>
#import <WebKit/WebKit.h>
#import <dlfcn.h>
#import <libproc.h>
#import <mach/mach_time.h>

enum { RATE = 48000, BLOCK = 2048 };   // what the page gets: one channel, always at this rate, 43 ms at a time
static const double HUSH = 1500;       // ms without sound after which a song is over, as in docs/play/hear.js
static const float FLOOR = 1e-5f;      // and what counts as no sound there
static const double LOOK = 0.5;        // seconds between two looks at who is playing
static const double REST = 180000;     // ms of silence after which the screen may go to sleep again
static NSString *const kPage = @"https://play-along.thebonhomme.com/"; // where the page thinks it is. Nothing is ever fetched from there, and the app goes to no other page: it is what keeps its progress apart
static double tick;
static double ms(UInt64 host) { return host * tick; }
static double now(void) { return ms(mach_absolute_time()); }

#pragma mark - Asking the Mac about sound

static AudioObjectPropertyAddress at(AudioObjectPropertySelector s, AudioObjectPropertyScope c) { return (AudioObjectPropertyAddress){ s, c, kAudioObjectPropertyElementMain }; }
static UInt32 number(AudioObjectID o, AudioObjectPropertySelector s, AudioObjectPropertyScope c) { AudioObjectPropertyAddress a = at(s, c); UInt32 v = 0, n = sizeof v; return AudioObjectGetPropertyData(o, &a, 0, NULL, &n, &v) ? 0 : v; }
static NSString *word(AudioObjectID o, AudioObjectPropertySelector s) { AudioObjectPropertyAddress a = at(s, kAudioObjectPropertyScopeGlobal); CFStringRef v = NULL; UInt32 n = sizeof v; return AudioObjectGetPropertyData(o, &a, 0, NULL, &n, &v) || !v ? nil : CFBridgingRelease(v); }
static NSArray<NSNumber *> *list(AudioObjectID o, AudioObjectPropertySelector s, AudioObjectPropertyScope c) {
  AudioObjectPropertyAddress a = at(s, c); UInt32 n = 0; if (AudioObjectGetPropertyDataSize(o, &a, 0, NULL, &n) || !n) return @[]; AudioObjectID *v = calloc(1, n); NSMutableArray *r = [NSMutableArray new];
  if (!AudioObjectGetPropertyData(o, &a, 0, NULL, &n, v)) for (UInt32 i = 0; i < n / sizeof *v; i++) [r addObject:@(v[i])]; free(v); return r;
}
/** ms from a sound's place in the Mac's own mix to the ear: what the output device still holds back. For Bluetooth that is most of the delay you know. */
static double delayOf(AudioObjectID process) {
  AudioObjectID d = list(process, kAudioProcessPropertyDevices, kAudioObjectPropertyScopeOutput).firstObject.unsignedIntValue ?: number(kAudioObjectSystemObject, kAudioHardwarePropertyDefaultOutputDevice, kAudioObjectPropertyScopeGlobal);
  AudioObjectPropertyAddress a = at(kAudioDevicePropertyNominalSampleRate, kAudioObjectPropertyScopeGlobal); Float64 rate = 0; UInt32 n = sizeof rate; AudioObjectGetPropertyData(d, &a, 0, NULL, &n, &rate); if (rate < 1) return 0;
  AudioObjectID s = list(d, kAudioDevicePropertyStreams, kAudioObjectPropertyScopeOutput).firstObject.unsignedIntValue; double f = number(d, kAudioDevicePropertyLatency, kAudioObjectPropertyScopeOutput) + number(d, kAudioDevicePropertySafetyOffset, kAudioObjectPropertyScopeOutput) + (s ? number(s, kAudioStreamPropertyLatency, kAudioObjectPropertyScopeGlobal) : 0);
  return 1000 * f / rate;
}

#pragma mark - One app, heard

@interface Ear : NSObject
@property(nonatomic, copy) NSString *key, *name;
@property(nonatomic, copy) NSSet<NSNumber *> *from;            // its sound processes: a browser has its sound made by a helper
@property(atomic) BOOL on;                                     // its sound goes to the page
@property(atomic) double loud, since, opened;                  // when it was last heard, since when, and when this ear was opened
@property(nonatomic) int tries;                                // how often in a row it was opened anew and still heard nothing
@property(nonatomic) double early;                             // ms: the hub stamps a sound this much later than it stood in the mix. Measured by mac/test/clock.m on macOS 26 and 27
@property(atomic, copy) void (^give)(NSData *, double);        // BLOCK samples, and the time of their end
@end
@implementation Ear { AudioObjectID tap, hub; AudioDeviceIOProcID io; double rate, place, due; float last, box[BLOCK]; int n; }
- (BOOL)open {
  CATapDescription *d = [[CATapDescription alloc] initMonoMixdownOfProcesses:[self.from.allObjects sortedArrayUsingSelector:@selector(compare:)]]; d.name = @"MPK play-along"; d.privateTap = YES; d.muteBehavior = CATapUnmuted;
  if (AudioHardwareCreateProcessTap(d, &tap) || !tap) { tap = 0; return NO; } rate = self.rateNow; if (rate < 1) { [self close]; return NO; }
  // The hub holds the tap alone, no speaker and no headphones: changing those while a song plays is nothing to it.
  NSDictionary *o = @{ @kAudioAggregateDeviceNameKey : @"MPK play-along", @kAudioAggregateDeviceUIDKey : NSUUID.UUID.UUIDString, @kAudioAggregateDeviceIsPrivateKey : @YES, @kAudioAggregateDeviceIsStackedKey : @NO, @kAudioAggregateDeviceTapAutoStartKey : @NO, @kAudioAggregateDeviceTapListKey : @[ @{ @kAudioSubTapUIDKey : d.UUID.UUIDString, @kAudioSubTapDriftCompensationKey : @YES } ] };
  if (AudioHardwareCreateAggregateDevice((__bridge CFDictionaryRef)o, &hub)) { hub = 0; [self close]; return NO; }
  __weak Ear *me = self; if (AudioDeviceCreateIOProcIDWithBlock(&io, hub, dispatch_queue_create("ear", dispatch_queue_attr_make_with_qos_class(DISPATCH_QUEUE_SERIAL, QOS_CLASS_USER_INTERACTIVE, 0)), ^(const AudioTimeStamp *t, const AudioBufferList *in, const AudioTimeStamp *when, AudioBufferList *out, const AudioTimeStamp *then) { [me take:in at:when->mHostTime ? ms(when->mHostTime) : now()]; })) { io = NULL; [self close]; return NO; }
  self.early = 1000.0 * number(hub, kAudioDevicePropertySafetyOffset, kAudioObjectPropertyScopeInput) / rate + 1; n = 0; due = 0; self.opened = now(); if (AudioDeviceStart(hub, io)) { [self close]; return NO; } return YES;
}
- (double)rateNow { AudioStreamBasicDescription f = { 0 }; UInt32 z = sizeof f; AudioObjectPropertyAddress a = at(kAudioTapPropertyFormat, kAudioObjectPropertyScopeGlobal); return AudioObjectGetPropertyData(tap, &a, 0, NULL, &z, &f) ? 0 : f.mSampleRate; }
- (BOOL)stale { return fabs(self.rateNow - rate) > 1; }
- (void)close { if (io) { AudioDeviceStop(hub, io); AudioDeviceDestroyIOProcID(hub, io); } if (hub) AudioHardwareDestroyAggregateDevice(hub); if (tap) AudioHardwareDestroyProcessTap(tap); io = NULL; hub = tap = 0; }
- (void)dealloc { [self close]; }
- (void)take:(const AudioBufferList *)in at:(double)t0 {
  if (!in->mNumberBuffers || !in->mBuffers[0].mData) return; const AudioBuffer *b = &in->mBuffers[0]; int ch = MAX(1, (int)b->mNumberChannels), m = b->mDataByteSize / 4 / ch; const float *x = b->mData; double sum = 0; for (int i = 0; i < m; i++) { float v = x[i * ch]; sum += v * v; }
  if (m && sqrt(sum / m) > FLOOR) { if (t0 - self.loud > HUSH) self.since = t0; self.loud = t0 + 1000 * m / rate; }
  if (!self.on) { n = 0; due = 0; return; } if (due && fabs(t0 - due) > 20) { n = 0; place = 0; } else if (!due) place = 0; due = t0 + 1000 * m / rate; // a hole in the sound: the page sees it in the times
  double step = rate / RATE; for (; place < m; place += step) { // straight lines between samples: the page listens far below where that would be heard
    int i = (int)floor(place); float a = i > 0 ? x[(i - 1) * ch] : last, z = x[i * ch]; box[n++] = a + (z - a) * (float)(place - i);
    if (n == BLOCK) { n = 0; void (^give)(NSData *, double) = self.give; if (give) give([NSData dataWithBytes:box length:sizeof box], t0 + 1000 * (place - 1 + step) / rate); }
  } place -= m; if (m) last = x[(m - 1) * ch];
}
@end

#pragma mark - Who is who

@interface Who : NSObject
@property(nonatomic, copy) NSString *key, *name; @property(nonatomic) BOOL own, game, app;
@end
@implementation Who @end
typedef pid_t (*Answers)(pid_t); typedef int (*Allowed)(CFStringRef, CFDictionaryRef); typedef void (*Request)(CFStringRef, CFDictionaryRef, void (^)(Boolean));
static Who *whoIs(pid_t pid) {
  static Answers answers; static dispatch_once_t once; dispatch_once(&once, ^{ answers = (Answers)dlsym(RTLD_DEFAULT, "responsibility_get_pid_responsible_for_pid"); });
  Who *w = [Who new]; pid_t boss = answers ? answers(pid) : pid; w.own = pid == getpid() || boss == getpid(); NSRunningApplication *a = [NSRunningApplication runningApplicationWithProcessIdentifier:pid];
  if (boss > 0 && boss != pid && (!a || a.activationPolicy != NSApplicationActivationPolicyRegular)) { NSRunningApplication *b = [NSRunningApplication runningApplicationWithProcessIdentifier:boss]; if (b && b.activationPolicy == NSApplicationActivationPolicyRegular) a = b; } // Safari's sound is made by a helper that answers to Safari
  char path[PROC_PIDPATHINFO_MAXSIZE] = ""; proc_pidpath(pid, path, sizeof path); NSString *file = @(path); NSURL *home = a.bundleURL; NSRange r = [file rangeOfString:@".app/"];
  if (!home && r.length) home = [NSURL fileURLWithPath:[file substringToIndex:r.location + 4]]; NSDictionary *say = home ? [NSBundle bundleWithURL:home].infoDictionary : nil; NSString *sort = say[@"LSApplicationCategoryType"];
  w.app = home != nil; w.game = [sort isKindOfClass:NSString.class] && [sort hasSuffix:@"games"]; for (NSString *k in @[ @"LSSupportsGameMode", @"GCSupportsGameMode" ]) if ([say[k] respondsToSelector:@selector(boolValue)] && [say[k] boolValue]) w.game = YES;
  w.key = a.bundleIdentifier ?: say[@"CFBundleIdentifier"] ?: (file.length ? file : [NSString stringWithFormat:@"%d", pid]);
  w.name = a.localizedName ?: say[@"CFBundleDisplayName"] ?: say[@"CFBundleName"] ?: ([file hasPrefix:@"/System/"] || [file hasPrefix:@"/usr/"] || !file.length ? @"" : file.lastPathComponent); return w; // "": the Mac itself, as when an iPhone plays through it
}

#pragma mark - The app

@interface App : NSObject <NSApplicationDelegate, WKScriptMessageHandlerWithReply, WKNavigationDelegate, WKUIDelegate, NSWindowDelegate>
@property(nonatomic, strong) WKWebView *web; @property(nonatomic) MIDIEndpointRef pretend; @property(nonatomic, strong) NSMutableArray *played; // the last two only in --check
- (void)page:(NSRect)r; - (void)midi;
@end
@implementation App {
  NSWindow *win; BOOL first, ready, want, going, asked, answered, yes, went; NSString *may, *said; id<NSObject> awake;
  dispatch_queue_t work; dispatch_source_t beat; double lastly; NSMutableDictionary<NSNumber *, Who *> *known; NSMutableDictionary<NSString *, Ear *> *ears; Ear *song; NSString *held, *calls, *began; // only on `work`. held: picked by hand or by the page. calls: an app that plays but has the microphone open. began: one that just said it starts a song
  NSMutableDictionary<NSString *, NSDictionary *> *notes;      // what Spotify and Music said they play, by app. Only on `work`
  NSMutableDictionary<NSString *, NSArray *> *over;            // the app you picked -> the apps it was picked over
  MIDIClientRef client; MIDIPortRef port; NSMutableArray<NSNumber *> *sources;
}

- (void)say:(NSString *)what with:(NSArray *)a { // to the page, from any thread, in order
  NSData *d = [NSJSONSerialization dataWithJSONObject:a options:0 error:nil]; if (!d) return; NSString *js = [NSString stringWithFormat:@"HOST.from.%@(...%@)", what, [[NSString alloc] initWithData:d encoding:NSUTF8StringEncoding]];
  dispatch_async(dispatch_get_main_queue(), ^{ if (self->ready) [self.web evaluateJavaScript:js completionHandler:nil]; });
}

#pragma mark May it hear?
static int allowed(void) { static Allowed f; static dispatch_once_t once; dispatch_once(&once, ^{ void *l = dlopen("/System/Library/PrivateFrameworks/TCC.framework/TCC", RTLD_LAZY); f = l ? (Allowed)dlsym(l, "TCCAccessPreflight") : NULL; }); return f ? f(CFSTR("kTCCServiceAudioCapture"), NULL) : 0; } // 0 yes, 1 no, 2 not asked yet. A Mac that can't say is simply tried
static void request(void (^done)(BOOL)) { // the Mac asks you, once
  void *l = dlopen("/System/Library/PrivateFrameworks/TCC.framework/TCC", RTLD_LAZY); Request f = l ? (Request)dlsym(l, "TCCAccessRequest") : NULL; if (f) f(CFSTR("kTCCServiceAudioCapture"), NULL, ^(Boolean y) { done(y); }); else done(YES);
}
/** You come back from System Settings. A Mac can go on telling a program that is open what it told it at first, so if it still says no, the program opens itself anew and asks again. */
- (void)applicationDidBecomeActive:(NSNotification *)n {
  if (!went) return; went = NO; dispatch_after(dispatch_time(DISPATCH_TIME_NOW, NSEC_PER_SEC), work, ^{ if (!allowed()) return; dispatch_async(dispatch_get_main_queue(), ^{
    NSWorkspaceOpenConfiguration *c = [NSWorkspaceOpenConfiguration configuration]; c.createsNewApplicationInstance = YES; [NSWorkspace.sharedWorkspace openApplicationAtURL:NSBundle.mainBundle.bundleURL configuration:c completionHandler:^(NSRunningApplication *a, NSError *e) { if (a) dispatch_async(dispatch_get_main_queue(), ^{ [NSApp terminate:nil]; }); }]; }); });
}
- (void)may:(NSString *)m { if ([m isEqualToString:may]) return; may = m; [self say:@"may" with:@[ m ]]; }
- (void)gate { // on `work`, at every look while the page wants a song
  int a = allowed(); if (a == 2 && yes) a = 0; if (!a) { [self may:@"yes"]; going = YES; return; } if (going) { going = NO; [self drop]; }
  if (a == 1 || answered) { [self may:@"no"]; return; } [self may:@"asking"]; if (asked) return; asked = YES; request(^(BOOL y) { dispatch_async(self->work, ^{ self->answered = !y; self->yes = y; [self look]; }); });
}

#pragma mark Who plays
- (void)listen { if (!work) { work = dispatch_queue_create("who plays", DISPATCH_QUEUE_SERIAL); beat = dispatch_source_create(DISPATCH_SOURCE_TYPE_TIMER, 0, 0, work); dispatch_source_set_timer(beat, DISPATCH_TIME_NOW, LOOK * NSEC_PER_SEC, 20 * NSEC_PER_MSEC); dispatch_source_set_event_handler(beat, ^{ [self look]; }); known = [NSMutableDictionary new]; ears = [NSMutableDictionary new]; notes = [NSMutableDictionary new]; over = [([NSUserDefaults.standardUserDefaults dictionaryForKey:@"over"] ?: @{}) mutableCopy]; dispatch_resume(beat); } }
- (void)want:(BOOL)y { dispatch_async(work, ^{ if (y) { self->want = YES; self->may = self->said = nil; [self look]; } else { self->want = NO; self->going = NO; [self drop]; [self keepAwake:NO]; } }); }
- (void)drop { for (Ear *e in ears.allValues) { [e close]; e.give = nil; } [ears removeAllObjects]; song = nil; held = began = nil; }
- (void)keepAwake:(BOOL)y { if (y && !awake) awake = [NSProcessInfo.processInfo beginActivityWithOptions:NSActivityUserInitiated | NSActivityIdleDisplaySleepDisabled reason:@"A song is being played along to"]; else if (!y && awake) { [NSProcessInfo.processInfo endActivity:awake]; awake = nil; } } // on `work`. Hands on the MPK look like nobody to a Mac

- (void)look {
  if (!want) return; if (song) lastly = song.loud; [self keepAwake:now() - lastly < REST]; [self gate]; if (!going) return; double t = now(); NSMutableDictionary<NSString *, NSMutableSet *> *play = [NSMutableDictionary new]; NSMutableDictionary<NSString *, Who *> *apps = [NSMutableDictionary new]; NSMutableSet *out = [NSMutableSet new], *live = [NSMutableSet new]; NSString *call = nil; // out: on a call
  for (NSNumber *p in list(kAudioObjectSystemObject, kAudioHardwarePropertyProcessObjectList, kAudioObjectPropertyScopeGlobal)) {
    AudioObjectID o = p.unsignedIntValue; [live addObject:p]; BOOL plays = number(o, kAudioProcessPropertyIsRunningOutput, kAudioObjectPropertyScopeGlobal), hears = number(o, kAudioProcessPropertyIsRunningInput, kAudioObjectPropertyScopeGlobal); if (!plays && !hears && !known[p]) continue;
    Who *w = known[p].app ? known[p] : (known[p] = whoIs((pid_t)number(o, kAudioProcessPropertyPID, kAudioObjectPropertyScopeGlobal))); if (w.own || w.game) continue; if (hears) { [out addObject:w.key]; if (plays) call = w.name; }
    if (plays || [ears[w.key].from containsObject:p]) { apps[w.key] = w; if (!play[w.key]) play[w.key] = [NSMutableSet new]; [play[w.key] addObject:p]; }
  }
  for (NSNumber *p in known.allKeys) if (![live containsObject:p]) [known removeObjectForKey:p];
  for (NSString *k in ears.allKeys) { Ear *e = ears[k]; BOOL gone = !play[k] || [out containsObject:k], deaf = t - MAX(e.loud, e.opened) > 20000 * pow(2, MIN(e.tries, 6)); // an ear that hears nothing for long is opened anew, since a tap can go deaf: after 20 s, then 40, and so on. Some apps hold their sound open and say nothing
    if (gone || ![e.from isEqual:play[k]] || e.stale || deaf) { [e close]; e.give = nil; [ears removeObjectForKey:k]; if (e.loud > e.opened) e.tries = 0; else if (deaf) e.tries++; if (!gone) [self hear:k as:apps[k].name from:play[k] like:e]; else if (e == song) song = nil; } }
  for (NSString *k in play) if (!ears[k] && ![out containsObject:k]) [self hear:k as:apps[k].name from:play[k] like:nil];
  calls = call; [self choose];
#ifdef TEST
  NSMutableString *d = [NSMutableString new]; for (NSNumber *p in known) { Who *w = known[p]; UInt32 o = p.unsignedIntValue; [d appendFormat:@"%@ pid %u %@ [%@] own %d game %d plays %u mic %u\n", p, number(o, kAudioProcessPropertyPID, kAudioObjectPropertyScopeGlobal), w.name, w.key, w.own, w.game, number(o, kAudioProcessPropertyIsRunningOutput, kAudioObjectPropertyScopeGlobal), number(o, kAudioProcessPropertyIsRunningInput, kAudioObjectPropertyScopeGlobal)]; } for (Ear *e in ears.allValues) [d appendFormat:@"ear %@ heard %.0f ms ago, opened %.0f ms ago, on %d\n", e.key, t - e.loud, t - e.opened, e.on]; [d writeToFile:@"/tmp/mpk-test/native.txt" atomically:YES encoding:NSUTF8StringEncoding error:nil];
#endif
}
- (void)hear:(NSString *)k as:(NSString *)name from:(NSSet *)from like:(Ear *)was {
  Ear *e = [Ear new]; e.key = k; e.name = name; e.from = from; if (was) { e.loud = was.loud; e.since = was.since; e.tries = was.tries; } __weak App *me = self; e.give = ^(NSData *x, double end) { [me say:@"sound" with:@[ [x base64EncodedStringWithOptions:0], @(end) ]]; };
  e.on = was && was == song; if (![e open]) { if (was == song) song = nil; return; } ears[k] = e; if (was && was == song) song = e;
}
static BOOL sounds(Ear *e, double t) { return e && t - e.loud < HUSH; }
- (NSArray<Ear *> *)sounding { double t = now(); NSMutableArray<Ear *> *all = [NSMutableArray new]; for (Ear *e in ears.allValues) if (sounds(e, t)) [all addObject:e]; return [all sortedArrayUsingComparator:^(Ear *a, Ear *b) { return a.since > b.since ? NSOrderedAscending : a.since < b.since ? NSOrderedDescending : [a.key compare:b.key]; }]; } // the newest first
- (BOOL)did:(NSString *)a beat:(NSString *)b { return b && [over[a] containsObject:b]; }
- (void)choose {
  NSArray<Ear *> *all = self.sounding; Ear *to = [all containsObject:song] ? song : nil; if (!to || ![held isEqual:song.key]) held = nil;
  if (!to) { for (Ear *e in all) if (!to || (notes[e.key] && !notes[to.key]) || [self did:e.key beat:to.key]) to = e; } // one that says which song it plays comes before one that doesn't
  else if (!held) for (Ear *e in all) if ([self did:e.key beat:to.key]) to = e;
  if (began && [all containsObject:ears[began]]) { if (![self did:to.key beat:began]) { to = ears[began]; held = nil; } began = nil; } // you pressed play there, just now
  [self follow:to ?: song among:all];
}
- (void)follow:(Ear *)to among:(NSArray<Ear *> *)all {
  if (to != song) { song.on = NO; to.on = YES; song = to; } NSMutableArray *others = [NSMutableArray new]; for (Ear *e in [all sortedArrayUsingDescriptors:@[ [NSSortDescriptor sortDescriptorWithKey:@"name" ascending:YES], [NSSortDescriptor sortDescriptorWithKey:@"key" ascending:YES] ]]) if (e != to) [others addObject:@{ @"key" : e.key, @"name" : e.name }];
  NSDictionary *n = to ? notes[to.key] : nil, *s = @{ @"key" : to.key ?: @"", @"name" : to.name ?: @"", @"id" : n[@"id"] ?: @"", @"title" : n[@"title"] ?: @"", @"by" : n[@"by"] ?: @"", @"late" : @(to ? round(10 * (delayOf(to.from.anyObject.unsignedIntValue) - to.early)) / 10 : 0), @"others" : others, @"call" : calls ?: @"" };
  NSString *j = [[NSString alloc] initWithData:[NSJSONSerialization dataWithJSONObject:s options:NSJSONWritingSortedKeys error:nil] encoding:NSUTF8StringEncoding]; if ([j isEqualToString:said]) return; said = j; [self say:@"song" with:@[ s ]];
}
/** hand: you pressed that app's name, and that is remembered. Otherwise the page found no beat in this one and tries the next. */
- (void)pick:(NSString *)k hand:(BOOL)hand {
  dispatch_async(work, ^{ NSArray<Ear *> *all = self.sounding; Ear *e = self->ears[k]; if (!e || e == self->song) return; self->held = k;
    if (hand) { for (Ear *o in all) if (o != e) { self->over[k] = [[NSSet setWithArray:[self->over[k] ?: @[] arrayByAddingObject:o.key]] allObjects]; NSMutableArray *back = [self->over[o.key] mutableCopy]; [back removeObject:k]; self->over[o.key] = back; } [NSUserDefaults.standardUserDefaults setObject:self->over forKey:@"over"]; }
    [self follow:e among:all]; });
}
/** Spotify and Music tell every app on the Mac what they play, when it starts and when it changes. */
- (void)told:(NSNotification *)n {
  NSString *k = [n.name hasPrefix:@"com.spotify"] ? @"com.spotify.client" : @"com.apple.Music"; NSDictionary *i = n.userInfo; BOOL plays = [i[@"Player State"] isEqual:@"Playing"]; NSString *(^s)(id) = ^(id v) { return v ? [v description] : @""; };
  NSDictionary *x = plays ? @{ @"id" : s(i[@"Track ID"] ?: i[@"PersistentID"] ?: i[@"Name"]), @"title" : s(i[@"Name"]), @"by" : s(i[@"Artist"]) } : nil;
  dispatch_async(work, ^{ if (!x) self->began = nil; else if (!self->notes[k]) self->began = k; self->notes[k] = x; if (self->going) [self choose]; });
}

#pragma mark The MPK
- (void)midi {
  sources = [NSMutableArray new]; self.played = [NSMutableArray new]; __weak App *me = self; MIDIClientCreateWithBlock(CFSTR("MPK play-along"), &client, ^(const MIDINotification *n) { if (n->messageID == kMIDIMsgSetupChanged) dispatch_async(dispatch_get_main_queue(), ^{ [me plug]; }); });
  MIDIInputPortCreateWithBlock(client, CFSTR("in"), &port, ^(const MIDIPacketList *l, void *ref) {
    const MIDIPacket *p = &l->packet[0]; NSMutableArray *got = [NSMutableArray new]; for (UInt32 i = 0; i < l->numPackets; i++, p = MIDIPacketNext(p)) { NSMutableArray *b = [NSMutableArray arrayWithCapacity:p->length]; for (UInt16 q = 0; q < p->length; q++) [b addObject:@(p->data[q])]; [got addObject:@[ @((uintptr_t)ref), b, @(p->timeStamp ? ms(p->timeStamp) : now()) ]]; }
    [me say:@"midi" with:@[ got ]]; dispatch_async(dispatch_get_main_queue(), ^{ if (me.pretend) [me.played addObjectsFromArray:got]; });
  }); [self plug];
}
- (void)plug { // at the start, and each time a keyboard is plugged in or pulled out
  for (NSNumber *s in sources) MIDIPortDisconnectSource(port, s.unsignedIntValue); [sources removeAllObjects]; NSMutableArray *names = [NSMutableArray new];
  for (ItemCount i = 0; i < MIDIGetNumberOfSources(); i++) { MIDIEndpointRef e = MIDIGetSource(i); if (self.pretend && e != self.pretend) continue; CFStringRef c = NULL; MIDIObjectGetStringProperty(e, kMIDIPropertyDisplayName, &c); NSString *s = c ? CFBridgingRelease(c) : @"MIDI"; if (MIDIPortConnectSource(port, e, (void *)(uintptr_t)e)) continue; [sources addObject:@(e)]; [names addObject:@[ @(e), s ]]; }
  [self say:@"ports" with:@[ names ]];
}

#pragma mark The page
- (void)userContentController:(WKUserContentController *)u didReceiveScriptMessage:(WKScriptMessage *)m replyHandler:(void (^)(id, NSString *))r {
  NSArray *a = [m.body isKindOfClass:NSArray.class] ? m.body : @[]; NSString *w = [a.firstObject isKindOfClass:NSString.class] ? a[0] : @"", *k = a.count > 1 && [a[1] isKindOfClass:NSString.class] ? a[1] : @"";
  if ([w isEqualToString:@"clock"]) { r(@(now()), nil); return; }
  if ([w isEqualToString:@"ready"]) { ready = YES; if (port) [self plug]; } else if (!ready || self.pretend) { r(nil, nil); return; }
  else if ([w isEqualToString:@"listen"]) [self want:YES]; else if ([w isEqualToString:@"rest"]) [self want:NO];
  else if ([w isEqualToString:@"pick"]) [self pick:k hand:YES]; else if ([w isEqualToString:@"try"]) [self pick:k hand:NO];
  else if ([w isEqualToString:@"allow"]) { went = YES; [NSWorkspace.sharedWorkspace openURL:[NSURL URLWithString:@"x-apple.systempreferences:com.apple.preference.security?Privacy_AudioCapture"]]; }
  r(@YES, nil);
}
- (void)page:(NSRect)r {
  WKWebViewConfiguration *c = [WKWebViewConfiguration new]; c.mediaTypesRequiringUserActionForPlayback = WKAudiovisualMediaTypeNone; c.preferences.inactiveSchedulingPolicy = WKInactiveSchedulingPolicyNone; // it may make its own notes without a click, and goes on behind another window
  [c.userContentController addScriptMessageHandlerWithReply:self contentWorld:WKContentWorld.pageWorld name:@"app"]; self.web = [[WKWebView alloc] initWithFrame:r configuration:c]; self.web.navigationDelegate = self; self.web.UIDelegate = self; self.web.underPageBackgroundColor = [NSColor colorWithSRGBRed:8 / 255.0 green:9 / 255.0 blue:26 / 255.0 alpha:1];
  NSString *s = [NSString stringWithContentsOfURL:[NSBundle.mainBundle URLForResource:@"page" withExtension:@"html"] encoding:NSUTF8StringEncoding error:nil]; first = YES; if (s) [self.web loadHTMLString:s baseURL:[NSURL URLWithString:kPage]];
}
- (void)webView:(WKWebView *)w decidePolicyForNavigationAction:(WKNavigationAction *)a decisionHandler:(void (^)(WKNavigationActionPolicy))d { // the page stays where it is. A link of its own opens in your browser, and only when you press it
  NSURL *u = a.request.URL; if (first && a.targetFrame.isMainFrame && [@[ kPage, @"about:blank" ] containsObject:u.absoluteString]) { first = NO; d(WKNavigationActionPolicyAllow); return; }
  if (a.navigationType == WKNavigationTypeReload) { d(WKNavigationActionPolicyCancel); dispatch_async(dispatch_get_main_queue(), ^{ [self again]; }); return; }
  if (a.navigationType == WKNavigationTypeLinkActivated && ![u.absoluteString hasPrefix:kPage]) { if ([u.scheme isEqualToString:@"https"]) [NSWorkspace.sharedWorkspace openURL:u]; d(WKNavigationActionPolicyCancel); return; }
  d(WKNavigationActionPolicyCancel);
}
- (WKWebView *)webView:(WKWebView *)w createWebViewWithConfiguration:(WKWebViewConfiguration *)c forNavigationAction:(WKNavigationAction *)a windowFeatures:(WKWindowFeatures *)f { if ([a.request.URL.scheme isEqualToString:@"https"]) [NSWorkspace.sharedWorkspace openURL:a.request.URL]; return nil; }
- (void)webView:(WKWebView *)w runOpenPanelWithParameters:(WKOpenPanelParameters *)p initiatedByFrame:(WKFrameInfo *)f completionHandler:(void (^)(NSArray<NSURL *> *))d { NSOpenPanel *o = [NSOpenPanel openPanel]; o.allowsMultipleSelection = p.allowsMultipleSelection; [o beginSheetModalForWindow:win completionHandler:^(NSModalResponse r) { d(r == NSModalResponseOK ? o.URLs : nil); }]; }
- (void)again { ready = NO; if (work) [self want:NO]; [self page:self.web.frame]; win.contentView = self.web; }
- (void)webViewWebContentProcessDidTerminate:(WKWebView *)w { [self again]; } // the page fell over: it starts anew

- (void)applicationDidFinishLaunching:(NSNotification *)n {
  NSMenu *bar = [NSMenu new]; void (^menu)(NSString *, NSArray *) = ^(NSString *t, NSArray *items) { NSMenuItem *i = [NSMenuItem new]; NSMenu *m = [[NSMenu alloc] initWithTitle:t]; for (NSArray *x in items) { NSMenuItem *y = [m addItemWithTitle:x[0] action:NSSelectorFromString(x[1]) keyEquivalent:x[2]]; if (x.count > 3) y.keyEquivalentModifierMask = [x[3] unsignedIntegerValue]; } i.submenu = m; [bar addItem:i]; };
  menu(@"MPK play-along", @[ @[ @"Hide MPK play-along", @"hide:", @"h" ], @[ @"Quit MPK play-along", @"terminate:", @"q" ] ]); menu(@"Edit", @[ @[ @"Copy", @"copy:", @"c" ] ]); menu(@"Window", @[ @[ @"Minimize", @"performMiniaturize:", @"m" ], @[ @"Full Screen", @"toggleFullScreen:", @"f", @(NSEventModifierFlagCommand | NSEventModifierFlagControl) ] ]); NSApp.mainMenu = bar;
  NSRect r = NSMakeRect(0, 0, 1280, 820); [self page:r]; win = [[NSWindow alloc] initWithContentRect:r styleMask:NSWindowStyleMaskTitled | NSWindowStyleMaskClosable | NSWindowStyleMaskMiniaturizable | NSWindowStyleMaskResizable backing:NSBackingStoreBuffered defer:NO]; win.releasedWhenClosed = NO; win.title = @"MPK play-along"; win.contentView = self.web; win.contentMinSize = NSMakeSize(760, 560); win.backgroundColor = self.web.underPageBackgroundColor; win.appearance = [NSAppearance appearanceNamed:NSAppearanceNameDarkAqua]; win.collectionBehavior = NSWindowCollectionBehaviorFullScreenPrimary;
  if (![win setFrameUsingName:@"MPK play-along"]) [win center]; [win setFrameAutosaveName:@"MPK play-along"]; [self midi];
  for (NSString *s in @[ @"com.spotify.client.PlaybackStateChanged", @"com.apple.Music.playerInfo" ]) [NSDistributedNotificationCenter.defaultCenter addObserver:self selector:@selector(told:) name:s object:nil suspensionBehavior:NSNotificationSuspensionBehaviorDeliverImmediately]; // also while another window is in front
  [self listen]; [win makeKeyAndOrderFront:nil]; [NSApp activateIgnoringOtherApps:YES];
#ifdef TEST
  [NSTimer scheduledTimerWithTimeInterval:0.1 target:self selector:@selector(testing) userInfo:nil repeats:YES];
#endif
}
#ifdef TEST
/** Only for the cloud Macs (mac/test/run.js) and never in what the installer builds: writes down what the page shows, does what a test asks, and takes its picture. */
- (void)testing {
  NSString *dir = @"/tmp/mpk-test/", *(^file)(NSString *) = ^(NSString *n) { NSString *p = [dir stringByAppendingString:n], *t = [NSString stringWithContentsOfFile:p encoding:NSUTF8StringEncoding error:nil]; if (t) [NSFileManager.defaultManager removeItemAtPath:p error:nil]; return t; };
  NSString *js = file(@"do.js"), *shot = file(@"shot"); static NSString *state; static NSMutableString *all; if (!state) state = [NSString stringWithContentsOfFile:[dir stringByAppendingString:@"state.js"] encoding:NSUTF8StringEncoding error:nil]; if (!all) all = [NSMutableString new];
  if (js) [self.web evaluateJavaScript:js completionHandler:^(id r, NSError *e) { if (e) { [all appendFormat:@"{\"error\":\"%@\"}\n", e.userInfo[@"WKJavaScriptExceptionMessage"]]; } }];
  if (shot) [self.web takeSnapshotWithConfiguration:nil completionHandler:^(NSImage *i, NSError *e) { [[[NSBitmapImageRep imageRepWithData:i.TIFFRepresentation] representationUsingType:NSBitmapImageFileTypePNG properties:@{}] writeToFile:[dir stringByAppendingString:shot] atomically:YES]; }];
  double a = now(); [self.web evaluateJavaScript:state completionHandler:^(id r, NSError *e) { [all appendFormat:@"{\"a\":%.3f,\"b\":%.3f,\"s\":%@}\n", a, now(), [r isKindOfClass:NSString.class] ? r : @"null"]; [all writeToFile:[dir stringByAppendingString:@"log.jsonl"] atomically:YES encoding:NSUTF8StringEncoding error:nil]; }];
}
#endif
- (BOOL)applicationShouldTerminateAfterLastWindowClosed:(NSApplication *)a { return YES; }
- (BOOL)applicationSupportsSecureRestorableState:(NSApplication *)a { return YES; }
@end

#pragma mark - Its own check, before it is installed

static void spin(double s, BOOL (^until)(void)) { double e = now() + 1000 * s; while (now() < e && !until()) CFRunLoopRunInMode(kCFRunLoopDefaultMode, 0.05, true); }
/** "MPK play-along --check": a pretend keyboard is played through the Mac's own MIDI system, and the page is loaded and asked, all unseen. It listens to nothing. */
static int check(void) {
  __block int bad = 0; void (^ok)(BOOL, NSString *) = ^(BOOL y, NSString *t) { if (!y) bad++; printf("%s %s\n", y ? "ok  " : "FAIL", t.UTF8String); };
  App *a = [App new]; MIDIClientRef c = 0; MIDIEndpointRef out = 0; MIDIClientCreate(CFSTR("check"), NULL, NULL, &c); ok(!MIDISourceCreate(c, CFSTR("Pretend MPK"), &out), @"the Mac gives a pretend keyboard"); if (bad) return 1; a.pretend = out; [a midi];
  const Byte on[3] = { 0x90, 60, 100 }, knob[3] = { 0xB0, 70, 64 }; MIDIPacketList l; MIDIPacket *p = MIDIPacketListInit(&l); p = MIDIPacketListAdd(&l, sizeof l, p, mach_absolute_time(), 3, on); MIDIPacketListAdd(&l, sizeof l, p, mach_absolute_time() + 1000, 3, knob); MIDIReceived(out, &l);
  spin(2, ^{ return (BOOL)(a.played.count > 1); }); NSMutableArray *b = [NSMutableArray new]; for (NSArray *m in a.played) [b addObjectsFromArray:m[1]]; ok([b isEqual:(@[ @0x90, @60, @100, @0xB0, @70, @64 ])], @"a key and a knob arrive, whole and in order");
  ok(CATapDescription.class != Nil, @"this Mac can hand over an app's sound"); ok([NSBundle.mainBundle.infoDictionary[@"NSAudioCaptureUsageDescription"] length] > 0, @"it says why it asks"); ok(dlsym(RTLD_DEFAULT, "responsibility_get_pid_responsible_for_pid") != NULL, @"it can tell which app a sound belongs to");
  __block NSString *got = nil; [a page:NSMakeRect(0, 0, 1280, 820)]; spin(12, ^{ [a.web evaluateJavaScript:@"window.PLAY && HOST.check()" completionHandler:^(id r, NSError *e) { if ([r isKindOfClass:NSString.class]) got = r; }]; return (BOOL)(got != nil); });
  if (!got) printf("note the page could not be tried without a window\n"); else ok([got hasPrefix:@"ok"], [NSString stringWithFormat:@"the page: %@", [got hasPrefix:@"FAIL: "] ? [got substringFromIndex:6] : [got substringFromIndex:4]]);
  MIDIClientDispose(c); return bad ? 1 : 0;
}
int main(int argc, const char *argv[]) {
  @autoreleasepool {
    mach_timebase_info_data_t tb; mach_timebase_info(&tb); tick = (double)tb.numer / tb.denom / 1e6; NSApplication *app = NSApplication.sharedApplication; if (argc > 1 && !strcmp(argv[1], "--check")) { [app setActivationPolicy:NSApplicationActivationPolicyProhibited]; return check(); }
    static App *me; me = [App new]; app.delegate = me; [app setActivationPolicy:NSApplicationActivationPolicyRegular]; [app run];
  }
  return 0;
}
