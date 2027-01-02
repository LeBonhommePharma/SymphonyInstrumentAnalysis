#!/bin/bash
# allow.sh yes|no CLIENT...: on a cloud Mac, writes down what a person would press when the Mac asks, for programs by path or by bundle id. It needs a Mac without system integrity protection, so it can't work on yours.
[ -n "$CI" ] || { echo "Only for a cloud Mac."; exit 1; }
case "$1" in yes) a=2;; no) a=0;; *) exit 1;; esac; shift
{ for db in "/Library/Application Support/com.apple.TCC/TCC.db" "$HOME/Library/Application Support/com.apple.TCC/TCC.db"; do sudo test -f "$db" && echo "$db"; done; sudo find /private/var/containers/Data/ProtectedSystem -name TCC.db 2>/dev/null; } | while IFS= read -r db; do # macOS 27 keeps its own in a container
  for c in "$@"; do case "$c" in /*) t=1;; *) t=0;; esac
    for s in kTCCServiceAudioCapture kTCCServiceMicrophone; do sudo sqlite3 "$db" "insert or replace into access (service,client,client_type,auth_value,auth_reason,auth_version) values ('$s','$c',$t,$a,4,1)" || echo "could not write $s for $c"; done
  done
done
sudo killall tccd; sleep 1
