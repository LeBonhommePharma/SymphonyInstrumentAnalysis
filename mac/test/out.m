// out UID: makes that device the one sound goes to (cloud Macs only)
#import <Foundation/Foundation.h>
#import <CoreAudio/CoreAudio.h>
int main(int c, const char **v) { @autoreleasepool {
  AudioObjectPropertyAddress a = { kAudioHardwarePropertyTranslateUIDToDevice, kAudioObjectPropertyScopeGlobal, 0 }; AudioObjectID d = 0; UInt32 n = sizeof d; CFStringRef u = (__bridge CFStringRef)@(v[1]); AudioObjectGetPropertyData(kAudioObjectSystemObject, &a, sizeof u, &u, &n, &d);
  AudioObjectPropertyAddress o = { kAudioHardwarePropertyDefaultOutputDevice, kAudioObjectPropertyScopeGlobal, 0 }; OSStatus e = AudioObjectSetPropertyData(kAudioObjectSystemObject, &o, 0, NULL, sizeof d, &d); printf("device %u, %d\n", d, e); return e ? 1 : 0;
} }
