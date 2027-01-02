// A music app for the tests, as plain as one can be: it plays a WAV file (16 bits, one channel, 48 kHz) the way apps do, through the Mac's default output, and writes down
// when its first sample left for the speaker, by the device's own clock, and every jump after that: a Mac that is too busy, or a new speaker, makes a song late, and
// the music you hear is then late too. One line each: ms on the Mac's clock, sample. With "mic" as the last word it keeps the microphone open too, as a call does.
//   Player.app/Contents/MacOS/Player FILE.wav LOG [mic]
#import <AudioToolbox/AudioToolbox.h>
#import <Cocoa/Cocoa.h>
#import <CoreAudio/CoreAudio.h>
#import <mach/mach_time.h>
static const int16_t *x; static long n, at, jumps; static double when[4096], tick; static long where[4096];
static OSStatus render(void *r, AudioUnitRenderActionFlags *f, const AudioTimeStamp *t, UInt32 bus, UInt32 m, AudioBufferList *o) { double now = t->mHostTime * tick; if (jumps < 4096 && (!jumps || fabs(now - when[jumps - 1] - (at - where[jumps - 1]) / 48.0) > 1)) { when[jumps] = now; where[jumps] = at; jumps++; } float *y = o->mBuffers[0].mData; for (UInt32 i = 0; i < m; i++, at++) y[i] = at < n ? x[at] / 32768.0 : 0; return noErr; }
int main(int c, const char **v) { @autoreleasepool {
  mach_timebase_info_data_t tb; mach_timebase_info(&tb); tick = (double)tb.numer / tb.denom / 1e6; NSApplication *app = NSApplication.sharedApplication; [app setActivationPolicy:NSApplicationActivationPolicyRegular];
  static NSData *w; w = [NSData dataWithContentsOfFile:@(v[1])]; x = (const int16_t *)((const char *)w.bytes + 44); n = (w.length - 44) / 2; NSString *log = @(v[2]);
  AudioComponentDescription d = { kAudioUnitType_Output, kAudioUnitSubType_DefaultOutput, kAudioUnitManufacturer_Apple }; AudioUnit u; AudioComponentInstanceNew(AudioComponentFindNext(NULL, &d), &u); AURenderCallbackStruct k = { render, NULL }; AudioStreamBasicDescription s = { 48000, kAudioFormatLinearPCM, kAudioFormatFlagsNativeFloatPacked | kAudioFormatFlagIsNonInterleaved, 4, 1, 4, 1, 32 };
  AudioUnitSetProperty(u, kAudioUnitProperty_SetRenderCallback, kAudioUnitScope_Input, 0, &k, sizeof k); AudioUnitSetProperty(u, kAudioUnitProperty_StreamFormat, kAudioUnitScope_Input, 0, &s, sizeof s); AudioUnitInitialize(u); AudioOutputUnitStart(u);
  if (c > 3 && !strcmp(v[3], "mic")) { AudioObjectPropertyAddress a = { kAudioHardwarePropertyDefaultInputDevice, kAudioObjectPropertyScopeGlobal, 0 }; AudioObjectID in = 0; UInt32 z = sizeof in; AudioDeviceIOProcID q = NULL; AudioObjectGetPropertyData(kAudioObjectSystemObject, &a, 0, NULL, &z, &in); AudioDeviceCreateIOProcIDWithBlock(&q, in, NULL, ^(const AudioTimeStamp *a, const AudioBufferList *b, const AudioTimeStamp *d, AudioBufferList *e, const AudioTimeStamp *f) {}); AudioDeviceStart(in, q); }
  [NSTimer scheduledTimerWithTimeInterval:0.5 repeats:YES block:^(NSTimer *t) { NSMutableString *all = [NSMutableString new]; for (long i = 0; i < jumps; i++) [all appendFormat:@"%.4f %ld\n", when[i], where[i]]; if (jumps) [all writeToFile:log atomically:YES encoding:NSUTF8StringEncoding error:nil]; if (at > n + 48000) exit(0); }]; [app run];
} return 0; }
