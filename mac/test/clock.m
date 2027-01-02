// Which moment does a tap's timestamp stand for? Taps one process while a loopback device plays it, listens at the far end of the loopback, and compares
// when the same clicks show up in both. clock PID LOOPBACK_UID   (a test for the cloud Macs: it needs a device that hands back what it plays)
#import <Foundation/Foundation.h>
#import <CoreAudio/CoreAudio.h>
#import <CoreAudio/AudioHardwareTapping.h>
#import <CoreAudio/CATapDescription.h>
#import <mach/mach_time.h>
#import <math.h>
static double tick; static double ms(UInt64 h) { return h * tick; }
static UInt32 u32(AudioObjectID o, AudioObjectPropertySelector s, AudioObjectPropertyScope sc) { AudioObjectPropertyAddress a = { s, sc, 0 }; UInt32 v = 0, n = sizeof v; AudioObjectGetPropertyData(o, &a, 0, NULL, &n, &v); return v; }
static NSArray<NSNumber *> *ids(AudioObjectID o, AudioObjectPropertySelector s, AudioObjectPropertyScope sc) { AudioObjectPropertyAddress a = { s, sc, 0 }; UInt32 n = 0; if (AudioObjectGetPropertyDataSize(o, &a, 0, NULL, &n) || !n) return @[]; AudioObjectID *v = malloc(n); AudioObjectGetPropertyData(o, &a, 0, NULL, &n, v); NSMutableArray *r = [NSMutableArray new]; for (UInt32 i = 0; i < n / 4; i++) [r addObject:@(v[i])]; free(v); return r; }
static NSString *str(AudioObjectID o, AudioObjectPropertySelector s) { AudioObjectPropertyAddress a = { s, kAudioObjectPropertyScopeGlobal, 0 }; CFStringRef v = NULL; UInt32 n = sizeof v; AudioObjectGetPropertyData(o, &a, 0, NULL, &n, &v); return v ? CFBridgingRelease(v) : @"?"; }
typedef struct { double *at; int n; double last; float peak; double first; long frames; } Hits;
static void scan(Hits *h, const AudioBufferList *l, const AudioTimeStamp *t, double rate) { // the host time of every click
  const float *x = l->mBuffers[0].mData; UInt32 ch = l->mBuffers[0].mNumberChannels, n = l->mBuffers[0].mDataByteSize / 4 / (ch ?: 1); double t0 = ms(t->mHostTime); if (!h->first) h->first = t0; h->frames += n;
  for (UInt32 i = 0; i < n; i++) { float v = fabsf(x[i * ch]); if (v > h->peak) h->peak = v; double at = t0 + 1000.0 * i / rate; if (v > 0.2 && at - h->last > 150) { if (h->n < 200) h->at[h->n++] = at; } if (v > 0.2) h->last = at; }
}
int main(int c, const char **v) { @autoreleasepool {
  mach_timebase_info_data_t tb; mach_timebase_info(&tb); tick = (double)tb.numer / tb.denom / 1e6; pid_t pid = atoi(v[1]); AudioObjectID proc = 0, loop = 0; NSString *uid = @(v[2]);
  AudioObjectPropertyAddress a = { kAudioHardwarePropertyTranslatePIDToProcessObject, kAudioObjectPropertyScopeGlobal, 0 }; UInt32 n = sizeof proc; printf("process object %d -> ", AudioObjectGetPropertyData(kAudioObjectSystemObject, &a, sizeof pid, &pid, &n, &proc)); printf("%u\n", proc);
  for (NSNumber *d in ids(kAudioObjectSystemObject, kAudioHardwarePropertyDevices, kAudioObjectPropertyScopeGlobal)) { AudioObjectID o = d.unsignedIntValue; NSString *u = str(o, kAudioDevicePropertyDeviceUID); printf("device %s [%s] out latency %u safety %u buffer %u stream %u\n", str(o, kAudioObjectPropertyName).UTF8String, u.UTF8String, u32(o, kAudioDevicePropertyLatency, kAudioObjectPropertyScopeOutput), u32(o, kAudioDevicePropertySafetyOffset, kAudioObjectPropertyScopeOutput), u32(o, kAudioDevicePropertyBufferFrameSize, kAudioObjectPropertyScopeOutput), u32(ids(o, kAudioDevicePropertyStreams, kAudioObjectPropertyScopeOutput).firstObject.unsignedIntValue, kAudioStreamPropertyLatency, kAudioObjectPropertyScopeGlobal)); if ([u isEqualToString:uid]) loop = o; }
  CATapDescription *d = [[CATapDescription alloc] initMonoMixdownOfProcesses:@[ @(proc) ]]; d.privateTap = YES; d.muteBehavior = CATapUnmuted; AudioObjectID tap = 0, agg = 0; printf("tap %d\n", AudioHardwareCreateProcessTap(d, &tap));
  AudioStreamBasicDescription f; n = sizeof f; AudioObjectPropertyAddress fa = { kAudioTapPropertyFormat, kAudioObjectPropertyScopeGlobal, 0 }; AudioObjectGetPropertyData(tap, &fa, 0, NULL, &n, &f); printf("tap format %.0f Hz, %u channel(s), flags %x\n", f.mSampleRate, f.mChannelsPerFrame, f.mFormatFlags);
  NSDictionary *o = @{ @kAudioAggregateDeviceNameKey : @"clock", @kAudioAggregateDeviceUIDKey : NSUUID.UUID.UUIDString, @kAudioAggregateDeviceIsPrivateKey : @YES, @kAudioAggregateDeviceIsStackedKey : @NO, @kAudioAggregateDeviceTapAutoStartKey : @NO, @kAudioAggregateDeviceTapListKey : @[ @{ @kAudioSubTapUIDKey : d.UUID.UUIDString, @kAudioSubTapDriftCompensationKey : @YES } ] };
  printf("aggregate %d\n", AudioHardwareCreateAggregateDevice((__bridge CFDictionaryRef)o, &agg)); printf("aggregate buffer %u in latency %u safety %u\n", u32(agg, kAudioDevicePropertyBufferFrameSize, kAudioObjectPropertyScopeInput), u32(agg, kAudioDevicePropertyLatency, kAudioObjectPropertyScopeInput), u32(agg, kAudioDevicePropertySafetyOffset, kAudioObjectPropertyScopeInput));
  static Hits A, B; static double late[2]; A.at = calloc(200, 8); B.at = calloc(200, 8); A.last = B.last = -1e9; AudioDeviceIOProcID p = NULL, q = NULL; double rate = f.mSampleRate, rl = 48000;
  printf("io %d\n", AudioDeviceCreateIOProcIDWithBlock(&p, agg, NULL, ^(const AudioTimeStamp *now, const AudioBufferList *in, const AudioTimeStamp *it, AudioBufferList *out, const AudioTimeStamp *ot) { scan(&A, in, it, rate); late[0] = ms(now->mHostTime) - ms(it->mHostTime); }));
  printf("start %d\n", AudioDeviceStart(agg, p));
  if (loop) { printf("loopback io %d\n", AudioDeviceCreateIOProcIDWithBlock(&q, loop, NULL, ^(const AudioTimeStamp *now, const AudioBufferList *in, const AudioTimeStamp *it, AudioBufferList *out, const AudioTimeStamp *ot) { scan(&B, in, it, rl); late[1] = ms(now->mHostTime) - ms(it->mHostTime); })); printf("loopback start %d\n", AudioDeviceStart(loop, q)); }
  sleep(8); AudioDeviceStop(agg, p); if (loop) AudioDeviceStop(loop, q);
  printf("tap: %d clicks, peak %.3f, %ld frames, block ends %.1f ms old\nloopback: %d clicks, peak %.3f, %ld frames, %.1f ms old\n", A.n, A.peak, A.frames, late[0], B.n, B.peak, B.frames, late[1]);
  for (int i = 0; i < A.n && i < 12; i++) { double best = 1e9; for (int j = 0; j < B.n; j++) if (fabs(B.at[j] - A.at[i]) < fabs(best)) best = B.at[j] - A.at[i]; printf("click %d: heard %.2f ms after the tap's time\n", i, best); }
  AudioDeviceDestroyIOProcID(agg, p); AudioHardwareDestroyAggregateDevice(agg); AudioHardwareDestroyProcessTap(tap);
} return 0; }
