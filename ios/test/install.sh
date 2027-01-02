#!/bin/bash
# The line that puts the app on an iPad, in every state it can meet, on Linux, with stand-ins for the Mac's own commands.   bash ios/test/install.sh BUILD
b="$(cd "$1" && pwd)"; sh="$b/mpk-on-ipad.sh"; t="$(mktemp -d)"; trap 'rm -rf "$t"' EXIT; bad=0; n=0
ok() { n=$((n+1)); if eval "$2"; then echo "ok   $1"; else bad=$((bad+1)); echo "FAIL $1"; printf '%s\n' "$out" | tail -4; cat "$LOG"; fi; }
mkdir -p "$t/bin" "$t/tmp"; mk() { printf '#!/bin/bash\n%s\n' "$2" > "$t/bin/$1"; chmod +x "$t/bin/$1"; }
mk uname 'echo ${FAKE_OS:-Darwin}'; mk open '[ -z "${NO_OPEN:-}" ] && echo "opened $1" >> "$LOG"'
mk defaults 'case "$3" in ${KEY:-IDEProvisioningTeamByIdentifier}) printf "{\n"; for t in ${TEAMS:-}; do printf "    \"1111-2222\" =     (\n                {\n            isFreeProvisioningTeam = 1;\n            teamID = %s;\n            teamName = \"Some One (Personal Team)\";\n        }\n    );\n" "$t"; done; printf "}\n";; *) exit 1;; esac'
mk plutil 'python3 - "$2" "$6" <<P
import json, sys
v = json.load(open(sys.argv[2]))
for k in sys.argv[1].split("."):
    v = v[int(k)] if isinstance(v, list) else v[k]
print(len(v) if isinstance(v, (list, dict)) else v)
P'
mk xcodebuild 'if [ "$1" = -version ]; then [ -n "${NO_XCODE:-}" ] && [ -z "${DEVELOPER_DIR:-}" ] && exit 1; [ -z "${NEVER:-}" ]; exit; fi
echo "built $* in $PWD" >> "$LOG"; [ -n "${NO_BUILD:-}" ] && { echo "error: No profiles for you"; exit 65; }; while [ $# -gt 0 ]; do [ "$1" = -derivedDataPath ] && d="$2"; shift; done; mkdir -p "$d/Build/Products/Debug-iphoneos/MPK play-along.app"'
mk xcrun 'case "$*" in "--sdk iphoneos --show-sdk-version") [ -n "${SDK-27.2}" ] && echo "${SDK-27.2}" || exit 1;; "devicectl list"*) [ -n "${DEVICES:-}" ] && cp "$DEVICES" "${@: -1}";; *"install app"*) echo "put $*" >> "$LOG"; [ -z "${NO_ROOM:-}" ] || { echo "ERROR: no room"; exit 1; };; *launch*) echo "launched $*" >> "$LOG"; [ -z "${NO_TRUST:-}" ];; *) exit 9;; esac'
dev() { python3 - "$t/$1.json" "${@:2}" <<'P'
import json, sys
all = []
for d in sys.argv[2:]:
    kind, name, pair, mode, how = d.split("/")[:5]
    x = {"hardwareProperties": {"deviceType": kind, "udid": "UDID-" + name.replace(" ", ""), "reality": "virtual" if "pretend" in d else "simulated" if "simulated" in d else "physical"}, "connectionProperties": {"pairingState": pair}, "deviceProperties": {"name": name, "developerModeStatus": mode}}
    if how: x["connectionProperties"]["transportType"] = how
    all.append(x)
json.dump({"result": {"devices": all}}, open(sys.argv[1], "w"))
P
echo "$t/$1.json"; }
export PATH="$t/bin:$PATH" LOG="$t/log"; run() { : > "$LOG"; out="$(HOME="$h" TMPDIR="$t/tmp" bash "$sh" "$@" 2>&1)"; code=$?; last="$(printf '%s\n' "$out" | tail -1)"; }
h="$t/my home"; mkdir -p "$h"; p="$h/Developer/PlayAlong.swiftpm"; none='[ $code = 1 ] && [[ "$last" == STOPPED*"Nothing was changed."* ]] && [ ! -e "$h/Developer" ]'
one="$(dev one "iPhone/My phone/paired/enabled/wired" "iPad/My iPad/paired/enabled/wired")"; export TEAMS="" DEVICES=""
FAKE_OS=Linux run; ok "not a Mac: stops, changes nothing" "$none"
NO_XCODE=1 run; ok "no Xcode: says so, changes nothing" "$none"' && [[ "$last" == *"not on this Mac"* ]]'
SDK= run; ok "an Xcode with no iPad in it: says what to get, changes nothing" "$none"' && [[ "$last" == *Components* ]]'
head -c 900000 "$sh" > "$t/half.sh"; out="$(HOME="$h" TMPDIR="$t/tmp" bash "$t/half.sh" 2>&1)"; code=$?; last="$(printf '%s\n' "$out" | tail -1)"; ok "a half download: says so, changes nothing" '[ $code = 1 ] && [[ "$last" == *"did not arrive whole"* ]] && [ ! -e "$h/Developer" ]'
run; ok "the first time: the project opens in Xcode, and it says the three things only you can do" '[ $code = 0 ] && [[ "$last" == NEXT* ]] && grep -q "opened .*PlayAlong.swiftpm" "$LOG" && ! grep -q built "$LOG"'
ok "the project arrives whole, without the tests" '[ -z "$(diff -rq "$p" "$b/PlayAlong.swiftpm" | grep -v "Test.swift")" ] && [ ! -e "$p/Test.swift" ]'
SDK=26.4 run; ok "an older Xcode: it goes on, and says what that one can't do" '[ $code = 0 ] && [[ "$out" == *"knows iPadOS 26.4"* ]]'
NO_OPEN=1 run; ok "Xcode does not open: it says where the project is" '[[ "$out" == *"it is $p"* ]]'
perl -pi -e 's/^( *)displayVersion/$1teamIdentifier: "ABCDE12345",\n$1displayVersion/' "$p/Package.swift" # what Xcode writes when you pick your name
DEVICES="$one" run; ok "the next time: your name is known, and it does the rest alone" '[ $code = 0 ] && [ "$last" = "DONE: MPK play-along is open on My iPad. Take this cable out and plug the MPK in." ] && grep -q "built .*id=UDID-MyiPad.*DEVELOPMENT_TEAM=ABCDE12345" "$LOG" && grep -q "put .*--device UDID-MyiPad" "$LOG" && grep -q "launched .*com.thebonhomme.mpk-play-along.ipad" "$LOG"'
ok "and your name stays in the project, once" '[ "$(grep -c "teamIdentifier: \"ABCDE12345\"," "$p/Package.swift")" = 1 ]'
DEVICES="$one" run; ok "a week later, the same line again" '[ $code = 0 ] && [[ "$last" == "DONE: "*"open on My iPad."* ]] && [ "$(grep -c teamIdentifier "$p/Package.swift")" = 1 ]'
DEVICES="$one" NO_TRUST=1 run; ok "installed, but the iPad wants your trust first: it says where" '[ $code = 0 ] && [[ "$last" == *"VPN & Device Management"* ]]'
DEVICES="$one" NO_BUILD=1 run; ok "does not build: shows why, and opens Xcode" '[[ "$out" == *"No profiles for you"* ]] && [[ "$last" == NEXT* ]] && grep -q "opened " "$LOG" && ! grep -q "put " "$LOG"'
DEVICES="$one" NO_ROOM=1 run; ok "the iPad won't take it: shows why, and opens Xcode" '[[ "$out" == *"no room"* ]] && [[ "$last" == NEXT* ]]'
run; ok "no iPad plugged in" '[ $code = 1 ] && [[ "$last" == "STOPPED: No iPad"* ]] && ! grep -q built "$LOG"'
DEVICES="$(dev a "iPhone/My phone/paired/enabled/wired")" run; ok "only a phone" '[ $code = 1 ] && [[ "$last" == "STOPPED: No iPad"* ]]'
DEVICES="$(dev a "iPad/My iPad/unpaired/enabled/wired")" run; ok "an iPad that doesn't trust this Mac yet" '[ $code = 1 ] && [[ "$last" == *"press Trust"* ]]'
DEVICES="$(dev a "iPad/My iPad/paired/disabled/wired")" run; ok "an iPad without Developer Mode: says where the switch is" '[ $code = 1 ] && [[ "$last" == *"My iPad doesn"*"Developer Mode"* ]]'
DEVICES="$(dev a "iPad/Far iPad/paired/enabled/localNetwork" "iPad/Near iPad/paired/enabled/wired" "iPad/Old iPad/paired/enabled/")" run; ok "three iPads: the one on the cable" 'grep -q "put .*UDID-NeariPad" "$LOG"'
DEVICES="$(dev a "iPad/Pretend iPad/paired/enabled/wired/pretend")" run; ok "Xcode's pretend iPad is no iPad" '[ $code = 1 ] && ! grep -q built "$LOG"'
DEVICES="$(dev a "iPad/iPad Pro/paired//sameMachine/simulated")" run; ok "nor as Xcode 27 lists it" '[ $code = 1 ] && [[ "$last" == "STOPPED: No iPad"* ]]'
DEVICES="$(dev a "iPad/iPad Pro/paired//sameMachine/simulated" "iPad/My iPad/paired/enabled/wired")" run; ok "and yours is found beside it" 'grep -q "put .*UDID-MyiPad" "$LOG"'
rm -rf "$h/Developer"; TEAMS=QWERT67890 DEVICES="$one" run; ok "an Xcode that already builds with one name: no Xcode window at all" '[[ "$last" == DONE* ]] && grep -q "DEVELOPMENT_TEAM=QWERT67890" "$LOG" && ! grep -q opened "$LOG"'
rm -rf "$h/Developer"; TEAMS=QWERT67890 KEY=IDEProvisioningTeams DEVICES="$one" run; ok "the same, as an older Xcode writes it" '[[ "$last" == DONE* ]]'
rm -rf "$h/Developer"; TEAMS="QWERT67890 ASDFG12345" DEVICES="$one" run; ok "two names: it doesn't choose for you" '[[ "$last" == NEXT* ]] && ! grep -q built "$LOG"'
mkdir -p "$h/Developer/Something else"; run; ok "what else is in that folder stays" '[ -d "$h/Developer/Something else" ]'
ok "no temporary folder left behind" '[ -z "$(ls -A "$t/tmp")" ]'
echo "$((n-bad)) of $n passed"; [ $bad = 0 ]
