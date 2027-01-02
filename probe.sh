xcodebuild -version; xcrun simctl list runtimes; xcrun simctl list devices available | grep -i ipad | head -20
S=$(xcrun --sdk iphoneos --show-sdk-path); echo $S; ls $S/System/Library/Frameworks | grep -i "screen\|replay\|audio\|midi"
d=$S/System/Library/Frameworks/ScreenCaptureKit.framework/Headers; ls $d 2>/dev/null && for f in SCStream.h SCContentSharingPicker.h SCShareableContent.h; do echo "=== $f"; cat $d/$f | grep -v "^ \*\|^/\*\|^//\|^$" | cut -c1-260; done
grep -rn "ios(27\|ios(26" $S/System/Library/Frameworks/{ReplayKit,CoreAudio,AVFAudio,CoreMIDI,AudioToolbox}.framework/Headers 2>/dev/null | cut -c1-260 | head -40
