#!/bin/sh
# T-Flight. The game's data lies in /usr/share/t-flight and belongs to the system; settings and what the graphics driver has prepared
# are kept in the player's own folder, where links lead to the data.
data=/usr/share/t-flight
own="${XDG_DATA_HOME:-$HOME/.local/share}/t-flight"
mkdir -p "$own/native/data/cache" || exit 1
for f in "$data"/* "$data"/native/data/*; do
    n="${f#"$data"/}"
    case "$n" in native|native/data|native/data/cache) ;; *) ln -sfn "$f" "$own/$n" ;; esac
done
exec /usr/lib/t-flight/T-Flight --root="$own" "$@"
