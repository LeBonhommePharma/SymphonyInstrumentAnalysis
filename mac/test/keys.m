// A pretend MPK mini that hits pad 1 on every beat of a song, to the millisecond: keys START MS COUNT   (START: the first beat, ms on the Mac's clock. MS: from one to the next)
#import <CoreMIDI/CoreMIDI.h>
#import <Foundation/Foundation.h>
#import <mach/mach_time.h>
int main(int c, const char **v) { @autoreleasepool {
  mach_timebase_info_data_t tb; mach_timebase_info(&tb); double tick = (double)tb.numer / tb.denom / 1e6, t0 = atof(v[1]), every = atof(v[2]); int n = atoi(v[3]); MIDIClientRef k = 0; MIDIEndpointRef out = 0; MIDIClientCreate(CFSTR("keys"), NULL, NULL, &k); MIDISourceCreate(k, CFSTR("MPK mini 3"), &out); sleep(2);
  for (int i = 0; i < n; i++) { UInt64 at = (t0 + i * every) / tick; if (at < mach_absolute_time()) continue; mach_wait_until(at); const Byte on[3] = { 0x99, 36, 100 }; MIDIPacketList l; MIDIPacketListAdd(&l, sizeof l, MIDIPacketListInit(&l), at, 3, on); MIDIReceived(out, &l); }
  sleep(1);
} return 0; }
