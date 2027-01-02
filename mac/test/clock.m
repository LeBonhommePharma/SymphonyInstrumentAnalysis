// Which moment does a tap's time stand for? Taps a process that plays clicks and knows when each one left for the speaker (beep.m), and compares.
// clock PID FILE FRAMES : FRAMES is how much the tap hands over at a time
#import <Foundation/Foundation.h>
#import <CoreAudio/CoreAudio.h>
#import <CoreAudio/AudioHardwareTapping.h>
#import <CoreAudio/CATapDescription.h>
#import <mach/mach_time.h>
#import <math.h>
static double tick; static double ms(UInt64 h) { return h * tick; }
static UInt32 u32(AudioObjectID o, AudioObjectPropertySelector s, AudioObjectPropertyScope sc) { AudioObjectPropertyAddress a = { s, sc, 0 }; UInt32 v = 0, n = sizeof v; AudioObjectGetPropertyData(o, &a, 0, NULL, &n, &v); return v; }
static NSArray<NSNumber *> *ids(AudioObjectID o, AudioObjectPropertySelector s, AudioObjectPropertyScope sc) { AudioObjectPropertyAddress a = { s, sc, 0 }; UInt32 n = 0; if (AudioObjectGetPropertyDataSize(o, &a, 0, NULL, &n) || !n) return @[]; AudioObjectID *v = malloc(n); AudioObjectGetPropertyData(o, &a, 0, NULL, &n, v); NSMutableArray *r = [NSMutableArray new]; for (UInt32 i = 0; i < n / 4; i++) [r addObject:@(v[i])]; free(v); return r; }
__attribute__((unused)) static NSString *str(AudioObjectID o, AudioObjectPropertySelector s) { AudioObjectPropertyAddress a = { s, kAudioObjectPropertyScopeGlobal, 0 }; CFStringRef v = NULL; UInt32 n = sizeof v; AudioObjectGetPropertyData(o, &a, 0, NULL, &n, &v); return v ? CFBridgingRelease(v) : @"?"; }
typedef struct { double *at; int n; double last; float peak; double first; long frames; } Hits;
static void scan(Hits *h, const AudioBufferList *l, const AudioTimeStamp *t, double rate) { // the host time of every click
  const float *x = l->mBuffers[0].mData; UInt32 ch = l->mBuffers[0].mNumberChannels, n = l->mBuffers[0].mDataByteSize / 4 / (ch ?: 1); double t0 = ms(t->mHostTime); if (!h->first) h->first = t0; h->frames += n;
  for (UInt32 i = 0; i < n; i++) { float v = fabsf(x[i * ch]); if (v > h->peak) h->peak = v; double at = t0 + 1000.0 * i / rate; if (v > 0.2 && at - h->last > 150) { if (h->n < 200) h->at[h->n++] = at; } if (v > 0.2) h->last = at; }
}
int main(int c, const char **v) { @autoreleasepool {
  mach_timebase_info_data_t tb; mach_timebase_info(&tb); tick = (double)tb.numer / tb.denom / 1e6; pid_t pid = atoi(v[1]); AudioObjectID proc = 0; UInt32 want = atoi(v[3]);
  AudioObjectPropertyAddress a = { kAudioHardwarePropertyTranslatePIDToProcessObject, kAudioObjectPropertyScopeGlobal, 0 }; UInt32 n = sizeof proc; AudioObjectGetPropertyData(kAudioObjectSystemObject, &a, sizeof pid, &pid, &n, &proc);
  CATapDescription *d = [[CATapDescription alloc] initMonoMixdownOfProcesses:@[ @(proc) ]]; d.privateTap = YES; d.muteBehavior = CATapUnmuted; AudioObjectID tap = 0, agg = 0; AudioHardwareCreateProcessTap(d, &tap);
  AudioStreamBasicDescription f; n = sizeof f; AudioObjectPropertyAddress fa = { kAudioTapPropertyFormat, kAudioObjectPropertyScopeGlobal, 0 }; AudioObjectGetPropertyData(tap, &fa, 0, NULL, &n, &f);
  NSDictionary *o = @{ @kAudioAggregateDeviceNameKey : @"clock", @kAudioAggregateDeviceUIDKey : NSUUID.UUID.UUIDString, @kAudioAggregateDeviceIsPrivateKey : @YES, @kAudioAggregateDeviceIsStackedKey : @NO, @kAudioAggregateDeviceTapAutoStartKey : @NO, @kAudioAggregateDeviceTapListKey : @[ @{ @kAudioSubTapUIDKey : d.UUID.UUIDString, @kAudioSubTapDriftCompensationKey : @YES } ] };
  AudioHardwareCreateAggregateDevice((__bridge CFDictionaryRef)o, &agg); AudioObjectPropertyAddress ba = { kAudioDevicePropertyBufferFrameSize, kAudioObjectPropertyScopeGlobal, 0 }; AudioObjectSetPropertyData(agg, &ba, 0, NULL, sizeof want, &want);
  static Hits A; static double late; A.at = calloc(200, 8); A.last = -1e9; AudioDeviceIOProcID p = NULL; double rate = f.mSampleRate; UInt32 in = kAudioObjectPropertyScopeInput;
  AudioDeviceCreateIOProcIDWithBlock(&p, agg, NULL, ^(const AudioTimeStamp *now, const AudioBufferList *l, const AudioTimeStamp *it, AudioBufferList *out, const AudioTimeStamp *ot) { scan(&A, l, it, rate); late = ms(now->mHostTime) - ms(it->mHostTime); });
  OSStatus e = AudioDeviceStart(agg, p); sleep(5); AudioDeviceStop(agg, p); NSArray *t = [[NSString stringWithContentsOfFile:@(v[2]) encoding:NSUTF8StringEncoding error:nil] componentsSeparatedByString:@"\n"]; NSMutableArray<NSNumber *> *off = [NSMutableArray new];
  for (int i = 0; i < A.n; i++) { double best = 1e9; for (NSString *s in t) if (s.length && fabs(s.doubleValue - A.at[i]) < fabs(best)) best = A.at[i] - s.doubleValue; [off addObject:@(best)]; } [off sortUsingSelector:@selector(compare:)];
  printf("  tap %u frames at %.0f (latency %u, safety %u, stream %u), start %d: %d clicks, the tap's time is %.2f ms after the speaker's (%.2f to %.2f), blocks %.1f ms old\n", u32(agg, kAudioDevicePropertyBufferFrameSize, in), rate, u32(agg, kAudioDevicePropertyLatency, in), u32(agg, kAudioDevicePropertySafetyOffset, in), u32(ids(agg, kAudioDevicePropertyStreams, in).firstObject.unsignedIntValue, kAudioStreamPropertyLatency, kAudioObjectPropertyScopeGlobal), e, A.n, A.n ? off[A.n / 2].doubleValue : 0, off.firstObject.doubleValue, off.lastObject.doubleValue, late);
  // what mac/main.m reckons with, from the same numbers: the hub holds a sound back by its safety offset and a millisecond, and sees it earlier by the speaker's own
  AudioObjectID spk = ids(proc, kAudioProcessPropertyDevices, kAudioObjectPropertyScopeOutput).firstObject.unsignedIntValue; AudioObjectPropertyAddress ra = { kAudioDevicePropertyNominalSampleRate, kAudioObjectPropertyScopeGlobal, 0 }; Float64 sr = 48000; n = sizeof sr; AudioObjectGetPropertyData(spk, &ra, 0, NULL, &n, &sr); UInt32 hold = u32(spk, kAudioDevicePropertySafetyOffset, kAudioObjectPropertyScopeOutput);
  double app = 1000.0 * u32(agg, kAudioDevicePropertySafetyOffset, in) / rate + 1 - 1000.0 * hold / sr, got = A.n ? off[A.n / 2].doubleValue : 1e9; BOOL good = fabs(app - got) < 2; printf("%s the app reckons with %.2f ms for a speaker with a safety offset of %u at %.0f\n", good ? "ok  " : "FAIL", app, hold, sr);
  AudioDeviceDestroyIOProcID(agg, p); AudioHardwareDestroyAggregateDevice(agg); AudioHardwareDestroyProcessTap(tap); return good ? 0 : 1;
} return 0; }
