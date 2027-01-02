#!/bin/bash
# MPK play-along for the iPad: builds the app on this Mac with Apple's Xcode and puts it on the iPad that is plugged in. The MPK then plugs into the iPad.
# It changes nothing else on either of them. The app saves no sound and sends nothing anywhere.
# The first time, it opens the project in Xcode, where only you can say whose name goes on it. After that, the same line does the rest alone.
# bash mpk-on-ipad.sh
set -u
name="MPK play-along"; id=com.thebonhomme.mpk-play-along.ipad; home="$HOME/Developer"; dest="$home/PlayAlong.swiftpm"
stop() { echo "STOPPED: $1 Nothing was changed."; exit 1; }
[ "$(uname -s)" = Darwin ] || stop "This is for a Mac."
[ "$(tail -n 1 "$0")" = "# whole" ] || stop "This file did not arrive whole. Download it again."
if ! xcodebuild -version >/dev/null 2>&1; then # the small tools can be chosen while Xcode itself is there too
  x="$(ls -dt /Applications/Xcode*.app "$HOME"/Applications/Xcode*.app 2>/dev/null | head -1)"; [ -n "$x" ] || stop "Apple's Xcode is not on this Mac. It is free in the App Store."
  export DEVELOPER_DIR="$x/Contents/Developer"; xcodebuild -version >/dev/null 2>&1 || stop "Xcode is there but has never been opened. Open it once, then paste this line again."
fi
sdk="$(xcrun --sdk iphoneos --show-sdk-version 2>/dev/null)"; major="${sdk%%.*}"; case "$major" in ''|*[!0-9]*) stop "This Xcode has no iPad in it yet. In Xcode, Settings, Components, get iOS.";; esac
[ "$major" -ge 27 ] || echo "note this Xcode knows iPadOS $sdk, and hearing your music app takes 27. The MPK and the lessons work all the same."
work="$(mktemp -d "${TMPDIR:-/tmp}/mpk-on-ipad.XXXXXX")" || stop "No room for a temporary folder."
trap 'rm -rf "$work"' EXIT
new="$work/PlayAlong.swiftpm"; mkdir -p "$new/Assets.xcassets/AppIcon.appiconset" "$new/Assets.xcassets/AccentColor.colorset" || stop "Could not write to the temporary folder."
#FILES#
# Whose name goes on it: what you chose in Xcode last time, or the one account Xcode already builds with.
team="$(sed -n 's/^ *teamIdentifier: "\([A-Z0-9]\{10\}\)",*$/\1/p' "$dest/Package.swift" 2>/dev/null | head -1)"
if [ -z "$team" ]; then
  for key in IDEProvisioningTeamByIdentifier IDEProvisioningTeams; do
    teams="$(defaults read com.apple.dt.Xcode $key 2>/dev/null | sed -n 's/^ *teamID = "*\([A-Z0-9]\{10\}\)"*;*$/\1/p' | sort -u)"
    [ "$(printf '%s' "$teams" | grep -c .)" = 1 ] && { team="$teams"; break; }
  done
fi
[ -z "$team" ] || { awk -v t="$team" '/^ *displayVersion: / { s = $0; sub(/displayVersion.*/, "", s); print s "teamIdentifier: \"" t "\"," } { print }' "$new/Package.swift" >"$work/p" && mv "$work/p" "$new/Package.swift"; }

mkdir -p "$home" || stop "$home could not be written."
[ ! -d "$dest" ] || mv "$dest" "$work/before" || stop "The project already there could not be moved."
if ! cp -R "$new" "$dest"; then rm -rf "$dest"; [ ! -d "$work/before" ] || mv "$work/before" "$dest"; stop "The project could not be put in $home."; fi
byhand() { echo "$1"; open "$dest" || echo "It did not open by itself: it is $dest"; echo "$2"; exit 0; }
hand="NEXT, in Xcode: if it first asks what to install, leave only iOS on, press Download & Install, and paste this line again once that is done. Then 1. Settings, Apple Accounts: add your Apple account if it isn't there. 2. Click PlayAlong, then Signing & Capabilities (Set Up Signing if it shows), and pick your name under Team. 3. Pick your iPad at the top and press the play button."
[ -n "$team" ] || byhand "ok   the app is ready. Xcode has no name to put on it yet." "$hand"

# Which iPad: paired with this Mac, and plugged in.
pad=""; called=""; closed=""; xcrun devicectl list devices --json-output "$work/d.json" >/dev/null 2>&1
get() { plutil -extract "result.devices.$1.$2" raw -o - "$work/d.json" 2>/dev/null; }
n="$(plutil -extract result.devices raw -o - "$work/d.json" 2>/dev/null)"; case "$n" in ''|*[!0-9]*) n=0;; esac
for ((i = 0; i < n; i++)); do
  [ "$(get $i hardwareProperties.deviceType)" = iPad ] && [ "$(get $i connectionProperties.pairingState)" = paired ] || continue
  case "$(get $i hardwareProperties.reality)" in virtual|simulated) continue;; esac # one that lives in this Mac's Xcode
  [ "$(get $i deviceProperties.developerModeStatus)" = enabled ] || { closed="$(get $i deviceProperties.name)"; continue; }
  how="$(get $i connectionProperties.transportType)"; [ -z "$pad" ] || [ "$how" = wired ] || continue; pad="$(get $i hardwareProperties.udid)"; called="$(get $i deviceProperties.name)"
done
if [ -z "$pad" ]; then
  [ -z "$closed" ] || { echo "STOPPED: $closed doesn't take apps from a Mac yet. On it: Settings, Privacy & Security, Developer Mode, on. It restarts. Then paste this line again."; exit 1; }
  echo "STOPPED: No iPad is plugged in here, or it doesn't trust this Mac yet. Plug it in, unlock it, press Trust, then paste this line again."; exit 1
fi
echo "ok   $called is plugged in. Building takes a minute or two."
(cd "$dest" && xcodebuild -scheme "$name" -destination "platform=iOS,id=$pad" -derivedDataPath "$work/dd" -allowProvisioningUpdates -allowProvisioningDeviceRegistration DEVELOPMENT_TEAM="$team" CODE_SIGN_STYLE=Automatic build) >"$work/build.txt" 2>&1 || { grep -E "error:" "$work/build.txt" | sort -u | head -5; byhand "It did not build by itself, so the project is open in Xcode, which says more." "$hand"; }
app="$(find "$work/dd/Build/Products" -maxdepth 2 -name "$name.app" | head -1)"; [ -n "$app" ] || byhand "The finished app was not found." "$hand"
xcrun devicectl device install app --device "$pad" "$app" >"$work/put.txt" 2>&1 || { grep -iE "error" "$work/put.txt" | head -4; byhand "$called did not take it." "$hand"; }
xcrun devicectl device process launch --device "$pad" "$id" >/dev/null 2>&1 || { echo "DONE: $name is on $called. To open it the first time, on the iPad: Settings, General, VPN & Device Management, your name, Trust."; exit 0; }
echo "DONE: $name is open on $called. Take this cable out and plug the MPK in."
# whole
