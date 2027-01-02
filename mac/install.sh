#!/bin/bash
# MPK play-along: builds one small program in your own Applications folder and opens it. It hears the song that is playing in any app on this Mac, as you hear
# it in your headphones, and lays its notes on a road for the MPK mini. The sound stays in memory on this Mac: it is never saved and never sent.
# It does not touch World of Warcraft, MPK keys, MPK view or your music apps, and it can't press a key.
# bash mpk-play-along.sh            build, check, install, open
# bash mpk-play-along.sh --remove   take it off again
set -u
name="MPK play-along"; id=com.thebonhomme.mpk-play-along; dest="$HOME/Applications/$name.app"
stop() { echo "STOPPED: $1 Nothing was changed."; exit 1; }
quit() { pkill -x "$name" 2>/dev/null; for i in 1 2 3 4 5 6 7 8 9 10; do pgrep -x "$name" >/dev/null 2>&1 || return 0; sleep 0.2; done; pkill -9 -x "$name" 2>/dev/null; sleep 0.3; }
[ "$(uname -s)" = Darwin ] || stop "This is for a Mac."
[ "$(tail -n 1 "$0")" = "# whole" ] || stop "This file did not arrive whole. Download it again."
if [ "${1:-}" = --remove ]; then quit; tccutil reset AudioCapture "$id" >/dev/null 2>&1; [ -d "$dest" ] && rm -rf "$dest"; echo "DONE: $name is gone. The steps you learned are kept, for if you put it back."; exit 0; fi
v="$(sw_vers -productVersion 2>/dev/null)"; major="${v%%.*}"; case "$major" in ''|*[!0-9]*) stop "The version of macOS could not be read.";; esac
[ "$major" -ge 15 ] || stop "It needs macOS 15 or newer, and this Mac has $v."
xcode-select -p >/dev/null 2>&1 && xcrun --find clang >/dev/null 2>&1 || stop "Apple's command line tools are not on this Mac."
work="$(mktemp -d "${TMPDIR:-/tmp}/mpk-play-along.XXXXXX")" || stop "No room for a temporary folder."
trap 'rm -rf "$work"' EXIT
app="$work/$name.app/Contents"; bin="$app/MacOS/$name"; mkdir -p "$app/MacOS" "$app/Resources" || stop "Could not write to the temporary folder."
#FILES#
xcrun clang -fobjc-arc -O2 -Wno-deprecated-declarations -mmacosx-version-min=15.0 -framework Cocoa -framework CoreAudio -framework CoreMIDI -framework WebKit "$work/main.m" -o "$bin" 2>"$work/clang.txt" || { cat "$work/clang.txt"; stop "It did not build on this Mac."; }
# What the finished program can do is read from the program itself: every function of the Mac it is linked to, and every name in it that it could look one up by.
xcrun nm -u "$bin" >"$work/calls.txt" 2>/dev/null; grep -q AudioHardwareCreateProcessTap "$work/calls.txt" || stop "What it can do could not be read."
xcrun strings -a "$bin" >"$work/names.txt" 2>/dev/null; grep -q TCCAccessPreflight "$work/names.txt" || stop "What it can do could not be read."
none() { grep -E "$1" "$2"; case $? in 0) stop "It could press keys, look at your screen, use the network or save sound, and it must not.";; 1) ;; *) stop "What it can do could not be checked.";; esac; }
none '#BANNED#' "$work/calls.txt"; none '#WORDS#' "$work/names.txt"
echo "ok   it can't press a key, look at your screen, use the network or save a sound"
codesign --force --sign - --identifier "$id" "$work/$name.app" >/dev/null 2>&1 || stop "It could not be signed."
"$bin" --check 2>"$work/check.txt" || stop "Its own check failed on this Mac."
quit
mkdir -p "$HOME/Applications" || stop "Your Applications folder could not be written."
if [ -d "$dest" ]; then mv "$dest" "$work/before.app" || stop "The version already there could not be moved."; fi
if ! mv "$work/$name.app" "$dest"; then
  rm -rf "$dest"; [ -d "$work/before.app" ] || stop "It could not be put in place."
  mv "$work/before.app" "$dest" && stop "It could not be put in place, so the one before is back."
  trap - EXIT; echo "STOPPED: It could not be put in place. The one before is kept in $work/before.app"; exit 1
fi
tccutil reset AudioCapture "$id" >/dev/null 2>&1 # the Mac ties its yes to one exact build, so a new one has to ask once more
open "$dest" || { echo "DONE, but it did not open by itself: it is in Applications, in your home folder."; exit 0; }
echo "DONE: $name is open. Press Allow when your Mac asks, then play a song in any app."
# whole
