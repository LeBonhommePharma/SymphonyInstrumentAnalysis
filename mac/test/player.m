// A music app for the tests, as plain as one can be: it plays a WAV file (16 bits, one channel, 48 kHz) to the device the Mac's sound goes to, and writes down when its
// first sample left for the speaker, by the device's own clock. With "mic" as the last word it keeps the microphone open too, as a call does.
//   Player.app/Contents/MacOS/Player FILE.wav LOG [mic]
#import <Cocoa/Cocoa.h>
#import <CoreAudio/CoreAudio.h>
#import <mach/mach_time.h>
static UInt32 device(AudioObjectPropertySelector s) { AudioObjectPropertyAddress a = { s, kAudioObjectPropertyScopeGlobal, 0 }; AudioObjectID d = 0; UInt32 n = sizeof d; AudioObjectGetPropertyData(kAudioObjectSystemObject, &a, 0, NULL, &n, &d); return d; }
int main(int c, const char **v) { @autoreleasepool {
  mach_timebase_info_data_t tb; mach_timebase_info(&tb); double tick = (double)tb.numer / tb.denom / 1e6; NSApplication *app = NSApplication.sharedApplication; [app setActivationPolicy:NSApplicationActivationPolicyRegular];
  NSData *w = [NSData dataWithContentsOfFile:@(v[1])]; const int16_t *x = (const int16_t *)((const char *)w.bytes + 44); long n = (w.length - 44) / 2; NSString *log = @(v[2]); __block long at = 0; __block double start = 0; AudioDeviceIOProcID p = NULL, q = NULL; AudioObjectID out = device(kAudioHardwarePropertyDefaultOutputDevice);
  AudioObjectPropertyAddress r = { kAudioDevicePropertyNominalSampleRate, kAudioObjectPropertyScopeGlobal, 0 }; Float64 rate = 48000; AudioObjectSetPropertyData(out, &r, 0, NULL, sizeof rate, &rate);
  AudioDeviceCreateIOProcIDWithBlock(&p, out, NULL, ^(const AudioTimeStamp *now, const AudioBufferList *in, const AudioTimeStamp *it, AudioBufferList *o, const AudioTimeStamp *ot) { if (!start) start = ot->mHostTime * tick; UInt32 ch = o->mBuffers[0].mNumberChannels, m = o->mBuffers[0].mDataByteSize / 4 / (ch ?: 1); float *y = o->mBuffers[0].mData; for (UInt32 i = 0; i < m; i++, at++) for (UInt32 k = 0; k < ch; k++) y[i * ch + k] = at < n ? x[at] / 32768.0 : 0; });
  AudioDeviceStart(out, p); if (c > 3 && !strcmp(v[3], "mic")) { AudioObjectID in = device(kAudioHardwarePropertyDefaultInputDevice); AudioDeviceCreateIOProcIDWithBlock(&q, in, NULL, ^(const AudioTimeStamp *a, const AudioBufferList *b, const AudioTimeStamp *d, AudioBufferList *e, const AudioTimeStamp *f) {}); AudioDeviceStart(in, q); }
  [NSTimer scheduledTimerWithTimeInterval:0.5 repeats:YES block:^(NSTimer *t) { if (start) [[NSString stringWithFormat:@"%.4f\n", start] writeToFile:log atomically:YES encoding:NSUTF8StringEncoding error:nil]; if (at > n + 48000) exit(0); }]; [app run];
} return 0; }
