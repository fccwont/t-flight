#!/bin/sh
# T-Flight on macOS: double-click opens it in Terminal. Puts region zips in place, starts the local server (app/mac/server.pl)
# and opens the game in its own Chrome / Edge / Brave window. Ends by itself when that window is closed.
# Only tools that are part of macOS: sh, perl, unzip. Nothing is installed, nothing outside this folder is changed except
# "~/Library/Application Support/T-Flight" (settings of the game).
cd "$(dirname "$0")" || exit 1
HERE=$(pwd); DATA="$HOME/Library/Application Support/T-Flight"; EARTH="$HERE/app/scenery/earth"
printf '\033]0;T-Flight\007\n  T-Flight\n\n'

if ! head -c 1 app/flight.html >/dev/null 2>&1; then
  if [ -e app/flight.html ]; then echo "  Mac bu klasörü okumaya izin vermiyor. T-Flight klasörünü Masaüstü'ne taşı ve yeniden dene,"; echo "  ya da soru çıkınca \"İzin Ver\" de."
  else echo "  Oyun dosyaları bulunamadı. 'app' klasörü T-Flight.command ile aynı yerde olmalı."; fi
  exit 1
fi

# regions of Türkiye: zips next to this file or in Downloads. Safari unpacks them by itself, so folders count as well
size() { ls -ln "$1" | awk '{ print $5 }'; }
for z in "$HERE"/T-*-Earth-*.zip "$HOME/Downloads"/T-*-Earth-*.zip; do
  [ -f "$z" ] || continue
  n=$(basename "$z" .zip | sed 's/^T-.*-Earth-//; s/ .*//'); mark="$EARTH/.$n"; s=$(size "$z")
  [ "$(cat "$mark" 2>/dev/null)" = "$s" ] && continue
  echo "  Harita kuruluyor: $n"
  if unzip -oq "$z" -d "$EARTH" 2>/dev/null; then echo "$s" > "$mark"; else echo "  (bozuk ya da yarım inmiş, yeniden indir: $(basename "$z"))"; fi
done
for d in "$HERE"/T-*-Earth-*/ "$HOME/Downloads"/T-*-Earth-*/; do
  [ -d "${d}packs" ] || continue
  n=$(basename "$d" | sed 's/^T-.*-Earth-//; s/ .*//'); mark="$EARTH/.$n"
  [ -e "$mark" ] && continue
  echo "  Harita kuruluyor: $n"
  if cp -cR "$d." "$EARTH/" 2>/dev/null || cp -R "$d." "$EARTH/"; then echo folder > "$mark"; else echo "  (kopyalanamadı: $n)"; fi
done
ls "$EARTH/packs/"*.json >/dev/null 2>&1 || { echo "  Türkiye haritası yok. T-Flight-Earth-....zip dosyalarını indir, bu dosyanın yanına koy ve yeniden aç."; echo "  Haritasız oyun küçük ada haritasıyla açılır."; echo; }

mkdir -p "$DATA"; ALIVE="$DATA/open"; rm -f "$ALIVE"; PF="$DATA/port"; rm -f "$PF"
/usr/bin/perl "$HERE/app/mac/server.pl" "$HERE/app" 47821 "$ALIVE" > "$PF" & SERVER=$!
trap 'kill $SERVER $GAME 2>/dev/null' EXIT; trap 'exit 1' HUP INT TERM; GAME=
i=0; while [ ! -s "$PF" ] && [ $i -lt 50 ]; do sleep 0.1; i=$((i + 1)); done
PORT=$(cat "$PF"); [ -n "$PORT" ] || { echo "  Oyun sunucusu açılamadı."; exit 1; }
URL="http://127.0.0.1:$PORT/flight.html"

for a in "Google Chrome" "Microsoft Edge" "Brave Browser" "Chromium" "Vivaldi"; do
  for r in /Applications "$HOME/Applications"; do
    [ -z "$GAME" ] && [ -x "$r/$a.app/Contents/MacOS/$a" ] || continue
    "$r/$a.app/Contents/MacOS/$a" --app="$URL" --user-data-dir="$DATA/browser" --no-first-run --no-default-browser-check --start-maximized --ignore-gpu-blocklist \
      --autoplay-policy=no-user-gesture-required >/dev/null 2>&1 & GAME=$!
  done
done
if [ -z "$GAME" ]; then
  echo "  Chrome bulunamadı, oyun varsayılan tarayıcıda açılıyor. En iyisi Google Chrome kurmak: https://www.google.com/chrome"
  open "$URL"
fi
echo "  Oyun açılıyor. Oynarken bu pencere açık kalsın; oyun penceresini kapatınca kendisi biter."; echo "  Adres: $URL"

# the page keeps a connection open; the server touches the file ALIVE every few seconds as long as it stands
age() { /usr/bin/perl -e 'my @s = stat $ARGV[0]; print @s ? time - $s[9] : 9999' "$ALIVE"; }
old=0; n=0
while :; do
  sleep 3; n=$((n + 1))
  if [ "$(age)" -gt 15 ]; then old=$((old + 1)); else old=0; fi
  # Chrome stays open on a Mac when its window is closed, and a second start hands over to the first and quits: the page decides
  gone=; if [ -n "$GAME" ] && ! kill -0 "$GAME" 2>/dev/null; then gone=1; fi
  if [ -e "$ALIVE" ]; then [ $old -ge "${gone:-4}" ] && break; else [ $n -ge "${gone:+10}" ] 2>/dev/null && break; [ $n -ge 200 ] && break; fi
done
echo; echo "  Oyun kapandı. Bu pencereyi kapatabilirsin."
