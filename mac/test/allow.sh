#!/bin/bash
# allow.sh CLIENT...: on a cloud Mac, writes down the yes a person would press, for programs by path or by bundle id. It needs a Mac without system integrity protection, so it can't work on yours.
[ -n "$CI" ] || { echo "Only for a cloud Mac."; exit 1; }
for db in "/Library/Application Support/com.apple.TCC/TCC.db" "$HOME/Library/Application Support/com.apple.TCC/TCC.db"; do
  sudo test -f "$db" || { echo "no $db"; continue; }
  for c in "$@"; do case "$c" in /*) t=1;; *) t=0;; esac
    for s in kTCCServiceAudioCapture kTCCServiceMicrophone; do sudo sqlite3 "$db" "insert or replace into access (service,client,client_type,auth_value,auth_reason,auth_version) values ('$s','$c',$t,2,4,1)" || echo "could not write $s for $c"; done
  done
done
sudo killall tccd; sleep 1
