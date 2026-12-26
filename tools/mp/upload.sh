#!/bin/sh
# Puts dist/T-Flight-Setup.exe on the website (resumes after a broken connection): sh tools/mp/upload.sh
cd "$(dirname "$0")/../.." || exit 1
. local/server.env || exit 1 # SRV=user@host  SRV_PORT=...  SRV_KEY=path of the SSH key (not in the repository)
F=dist/T-Flight-Setup.exe; SUM=$(sha256sum "$F" | cut -c1-64); N=$(wc -c < "$F" | tr -d ' '); D=/srv/tflight; P=$D/$SUM.part
r() { ssh -o ConnectTimeout=15 -o ServerAliveInterval=15 -i "$SRV_KEY" -p "$SRV_PORT" "$SRV" "$1"; }
r "mkdir -p $D; chmod 755 $D; touch $P" || exit 1
for i in 1 2 3 4 5 6 7 8 9 10 11 12 13 14 15 16 17 18 19 20; do
  H=$(r "stat -c %s $P") || { sleep 10; continue; }
  echo "$H / $N"; [ "$H" -ge "$N" ] && break
  tail -c +$((H + 1)) "$F" | r "cat >> $P"
done
r "set -e; [ \$(sha256sum $P | cut -c1-64) = $SUM ] && chmod 644 $P && mv $P $D/T-Flight-Setup.exe && echo $SUM > $D/T-Flight-Setup.sha256 && chmod 644 $D/*.sha256 && rm -f $D/*.part && echo UPLOADED"
