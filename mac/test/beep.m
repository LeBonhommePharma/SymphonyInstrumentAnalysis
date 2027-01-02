// beep UID FRAMES FILE: plays a click every half second straight to a device, FRAMES at a time, and writes down when each one leaves for the speaker by the device's own clock.
#import <Foundation/Foundation.h>
#import <CoreAudio/CoreAudio.h>
#import <mach/mach_time.h>
#import <math.h>
int main(int c, const char **v) { @autoreleasepool {
  mach_timebase_info_data_t tb; mach_timebase_info(&tb); double tick = (double)tb.numer / tb.denom / 1e6; AudioObjectPropertyAddress a = { kAudioHardwarePropertyTranslateUIDToDevice, kAudioObjectPropertyScopeGlobal, 0 }; AudioObjectID d = 0; UInt32 n = sizeof d; CFStringRef u = (__bridge CFStringRef)@(v[1]); AudioObjectGetPropertyData(kAudioObjectSystemObject, &a, sizeof u, &u, &n, &d);
  AudioObjectPropertyAddress b = { kAudioDevicePropertyBufferFrameSize, kAudioObjectPropertyScopeGlobal, 0 }, r = { kAudioDevicePropertyNominalSampleRate, kAudioObjectPropertyScopeGlobal, 0 }; UInt32 f = atoi(v[2]); AudioObjectSetPropertyData(d, &b, 0, NULL, sizeof f, &f); n = sizeof f; AudioObjectGetPropertyData(d, &b, 0, NULL, &n, &f); Float64 rate = 0; n = sizeof rate; AudioObjectGetPropertyData(d, &r, 0, NULL, &n, &rate);
  FILE *out = fopen(v[3], "w"); setvbuf(out, NULL, _IONBF, 0); __block long at = 0; long every = rate / 2; AudioDeviceIOProcID p = NULL; printf("beep: %u frames at %.0f\n", f, rate); fflush(stdout);
  AudioDeviceCreateIOProcIDWithBlock(&p, d, NULL, ^(const AudioTimeStamp *now, const AudioBufferList *in, const AudioTimeStamp *it, AudioBufferList *o, const AudioTimeStamp *ot) {
    UInt32 ch = o->mBuffers[0].mNumberChannels, m = o->mBuffers[0].mDataByteSize / 4 / (ch ?: 1); float *x = o->mBuffers[0].mData; for (UInt32 i = 0; i < m; i++, at++) { long k = at % every; float y = k < 2000 ? 0.8 * cos(k / 6.0) * exp(-k / 200.0) : 0; for (UInt32 q = 0; q < ch; q++) x[i * ch + q] = y; if (!k) fprintf(out, "%.4f\n", ot->mHostTime * tick + 1000.0 * i / rate); } });
  AudioDeviceStart(d, p); sleep(60);
} return 0; }
