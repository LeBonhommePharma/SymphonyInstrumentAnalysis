#!/bin/bash
# The installer in every state it can meet, on Linux, with stand-ins for the Mac's own commands.   bash mac/test/install.sh BUILD
here="$(cd "$(dirname "$0")" && pwd)"; b="$(cd "$1" && pwd)"; sh="$b/mpk-play-along.sh"; t="$(mktemp -d)"; trap 'rm -rf "$t"' EXIT; bad=0; n=0
ok() { n=$((n+1)); if eval "$2"; then echo "ok   $1"; else bad=$((bad+1)); echo "FAIL $1"; printf '%s\n' "$out" | tail -3; fi; }
mkdir -p "$t/bin" "$t/tmp"; mk() { printf '#!/bin/bash\n%s\n' "$2" > "$t/bin/$1"; chmod +x "$t/bin/$1"; }
mk uname 'echo ${FAKE_OS:-Darwin}'; mk sw_vers 'echo "${FAKE_VER-27.3.1}"'; mk xcode-select '[ -z "${NO_TOOLS:-}" ]'; mk codesign '[ -z "${NO_SIGN:-}" ]'; mk open '[ -z "${NO_OPEN:-}" ] && echo "opened $1" >> "$LOG"'; mk pkill 'echo "pkill $*" >> "$LOG"; case "$*" in *-9*) rm -f "$HUNG";; esac; exit 0'; mk pgrep '[ -e "$HUNG" ]'; mk mv 'case "${NO_MOVE:-}$1" in 1*before.app) ;; 1*|3*) [ "${NO_MOVE:-}" ] && case "$2" in *Applications*) mkdir -p "$2/half"; echo no room >&2; exit 1;; esac;; esac; exec /bin/mv "$@"'; mk tccutil 'echo "tccutil $*" >> "$LOG"'
mk xcrun 'if [ "$1" = --find ]; then exit 0; fi; tool="$1"; shift
if [ "$tool" = nm ]; then [ -n "${NO_NM:-}" ] && exit 1; for c in _AudioHardwareCreateProcessTap _AudioDeviceStart _MIDIInputPortCreateWithBlock _dlopen _dlsym _proc_pidpath _dispatch_queue_create _dispatch_source_create _objc_msgSend "_OBJC_CLASS_\$_WKWebView" ${CALL:-}; do echo "$c"; done; exit 0; fi
if [ "$tool" = strings ]; then [ -n "${NO_NAMES:-}" ] && exit 1; for c in TCCAccessPreflight TCCAccessRequest evaluateJavaScript:completionHandler: setObject:forKey: ${NAME:-}; do echo "$c"; done; exit 0; fi
[ -n "${NO_BUILD:-}" ] && { echo "main.m: error" >&2; exit 1; }; while [ $# -gt 0 ]; do case "$1" in *.m) cmp -s "$1" "$SRC" || { echo "not the source" >&2; exit 1; };; -o) printf "#!/bin/bash\n[ \"\$1\" = --check ] && { echo ok check; exit ${CHECK:-0}; }\n# build %s\n" "${BUILD:-1}" > "$2"; chmod +x "$2"; shift;; esac; shift; done'
export SRC="$here/../main.m" HUNG="$t/hung" PATH="$t/bin:$PATH" LOG="$t/log"; run() { : > "$LOG"; out="$(HOME="$h" TMPDIR="$t/tmp" bash "$sh" "$@" 2>&1)"; code=$?; last="$(printf '%s\n' "$out" | tail -1)"; }
app="Applications/MPK play-along.app"; bin="$app/Contents/MacOS/MPK play-along"; h="$t/my home"; mkdir -p "$h"; none='[ $code = 1 ] && [[ "$last" == STOPPED* ]] && [ ! -e "$h/Applications" ]'; done='DONE: MPK play-along is open. Press Allow when your Mac asks, then play a song in any app.'
FAKE_OS=Linux run; ok "not a Mac: stops, changes nothing" "$none"
head -c 900000 "$sh" > "$t/half.sh"; out="$(HOME="$h" TMPDIR="$t/tmp" bash "$t/half.sh" 2>&1)"; code=$?; last="$(printf '%s\n' "$out" | tail -1)"; ok "a half download: says so, changes nothing" "$none"' && [[ "$last" == *"did not arrive whole"* ]]'
FAKE_VER=14.7 run; ok "a Mac too old: says which it has, changes nothing" "$none"' && [[ "$last" == *14.7* ]]'
FAKE_VER= run; ok "a version that can't be read: stops, changes nothing" "$none"
NO_TOOLS=1 run; ok "no Apple tools: stops, changes nothing" "$none"
NO_BUILD=1 run; ok "does not build: shows why, changes nothing" "$none"' && [[ "$out" == *"main.m: error"* ]]'
NO_NM=1 run; ok "what it can do can't be read: stops, changes nothing" "$none"
for c in _CGEventPost _CGEventTapCreate _CGEventCreateKeyboardEvent _AXUIElementPostKeyboardEvent _AXIsProcessTrusted _CGWindowListCopyWindowInfo _CGDisplayCreateImage _task_for_pid _mach_vm_read_overwrite _proc_pidinfo _IOHIDManagerCreate _socket _connect _AudioFileCreateWithURL _ExtAudioFileCreateWithURL _fopen '_open$NOCANCEL' _write _system _posix_spawn '_OBJC_CLASS_$_NSURLSession' '_OBJC_CLASS_$_NSTask' '_OBJC_CLASS_$_AVAudioFile' '_OBJC_CLASS_$_SCStream' '_OBJC_CLASS_$_NSFileHandle'; do CALL=$c run; ok "a program that could $c is refused" "$none"' && [[ "$out" == *"$c"* ]]'; done
NO_NAMES=1 run; ok "its names can't be read: stops, changes nothing" "$none"
for c in CGEventPost AXUIElementPostKeyboardEvent writeToFile:atomically:encoding:error: dataTaskWithURL: posix_spawn NSFileHandle; do NAME=$c run; ok "a program that could look up $c is refused" "$none"' && [[ "$out" == *"$c"* ]]'; done
CHECK=1 run; ok "its own check fails: changes nothing" "$none"
NO_SIGN=1 run; ok "can't be signed: changes nothing" "$none"
for a in "MPK keys" "MPK view"; do mkdir -p "$h/Applications/$a.app/Contents"; echo keep > "$h/Applications/$a.app/Contents/was"; done
run; ok "first install, a home folder with a space in it" '[ $code = 0 ] && [ "$last" = "$done" ] && [ -x "$h/$bin" ] && grep -q "opened .*MPK play-along.app" "$LOG"'
ok "all its parts arrive whole" 'cmp -s "$h/$app/Contents/Resources/page.html" "$b/page.html" && cmp -s "$h/$app/Contents/Resources/icon.icns" "$here/../icon.icns" && cmp -s "$h/$app/Contents/Info.plist" "$here/../Info.plist"'
ok "MPK keys and MPK view are left alone, and no permission but its own is touched" '[ "$(cat "$h/Applications/MPK keys.app/Contents/was" "$h/Applications/MPK view.app/Contents/was" | sort -u)" = keep ] && ! grep -E "tccutil|MPK keys|MPK view" "$LOG" | grep -vq "^tccutil reset AudioCapture com.thebonhomme.mpk-play-along$"'
BUILD=2 run; ok "again over the one before: replaced, not nested, and its own old permission let go" '[ $code = 0 ] && grep -q "build 2" "$h/$bin" && [ ! -e "$h/$app/MPK play-along.app" ] && [ "$(ls "$h/Applications" | wc -l)" = 3 ] && [ "$(grep -c "tccutil reset AudioCapture com.thebonhomme.mpk-play-along" "$LOG")" = 1 ]'
: > "$HUNG"; BUILD=3 run; ok "the one before hangs: forced to end, then replaced" '[ $code = 0 ] && grep -q "pkill -9 -x MPK play-along" "$LOG" && grep -q "build 3" "$h/$bin"'
CHECK=1 BUILD=4 run; ok "a bad new one leaves the old one in place, permission too" '[ $code = 1 ] && grep -q "build 3" "$h/$bin" && ! grep -q tccutil "$LOG"'
CALL=_CGEventPost BUILD=4 run; ok "one that could press keys leaves the old one in place" '[ $code = 1 ] && grep -q "build 3" "$h/$bin"'
NO_MOVE=1 BUILD=4 run; ok "no room for the new one: the one before is back, whole" '[ $code = 1 ] && [[ "$last" == *"the one before is back"* ]] && grep -q "build 3" "$h/$bin" && [ ! -e "$h/$app/half" ]'
NO_MOVE=3 BUILD=4 run; ok "nor for the one before: it says where that is kept" '[ $code = 1 ] && k="${last##*kept in }" && grep -q "build 3" "$k/Contents/MacOS/MPK play-along"'; rm -rf "$h/$app"; /bin/mv "$k" "$h/$app"; rm -rf "$(dirname "$k")"
NO_OPEN=1 run; ok "does not open by itself: says where it is" '[ $code = 0 ] && [[ "$last" == "DONE, but"* ]]'
ok "no temporary folder left behind" '[ -z "$(ls -A "$t/tmp")" ]'
run --remove; ok "remove takes it off, and only it" '[ $code = 0 ] && [ ! -e "$h/$app" ] && [ -d "$h/Applications/MPK keys.app" ] && [ -d "$h/Applications/MPK view.app" ] && grep -q "tccutil reset AudioCapture com.thebonhomme.mpk-play-along" "$LOG"'
run --remove; ok "remove with nothing there" '[ $code = 0 ] && [[ "$last" == DONE* ]]'
# The line you paste, in every state the Downloads folder can be in, in each shell this computer has
export old='#!/bin/bash
echo "DONE: the old one"' new="$sh"; line='bash "$(ls -t ~/Downloads/mpk-play-along* | head -1)"'
try() { for s in bash zsh; do command -v $s >/dev/null || { echo "note no $s here"; continue; }; h="$t/$s $n home"; mkdir -p "$h/Downloads"; ( cd "$h/Downloads"; eval "$2" ); out="$(cd / && HOME="$h" TMPDIR="$t/tmp" $s -c "$line" 2>&1)"; last="$(printf '%s\n' "$out" | tail -1)"; if [ -n "${3:-}" ]; then ok "$s: $1" '[[ "$last" == *"$3"* ]] && [ ! -e "$h/Applications" ]'; else ok "$s: $1" '[ "$last" = "$done" ]'; fi; done; }
try "one download" 'cp "$new" mpk-play-along.sh'
try "two older files there, the new one saved as (2)" 'printf "%s\n" "$old" > mpk-play-along.sh; cp mpk-play-along.sh "mpk-play-along (1).sh"; touch -d "2 hours ago" mpk-play-along.sh; touch -d "1 hour ago" "mpk-play-along (1).sh"; cp "$new" "mpk-play-along (2).sh"'
try "the new one saved as -2" 'printf "%s\n" "$old" > mpk-play-along.sh; touch -d "1 hour ago" mpk-play-along.sh; cp "$new" mpk-play-along-2.sh'
try "saved as .txt" 'cp "$new" mpk-play-along.sh.txt'
try "an earlier version already installed" 'cp "$new" mpk-play-along.sh; mkdir -p "../Applications/MPK play-along.app/Contents"; echo old > "../Applications/MPK play-along.app/Contents/old"'
try "not downloaded" ':' "No such file"
echo "$((n-bad)) of $n passed"; [ $bad = 0 ]
