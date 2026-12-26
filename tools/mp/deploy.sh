#!/bin/sh
# Puts the lobby server on the Raincloud machine: sh tools/mp/deploy.sh
# local/server.env (not in the repository): SRV=user@host  SRV_PORT=...  SRV_KEY=path of the SSH key
cd "$(dirname "$0")" && . ../../local/server.env && tar cf - server.mjs ws.mjs web.mjs site tflight-mp.service | ssh -o ConnectTimeout=10 -i "$SRV_KEY" -p "$SRV_PORT" "$SRV" '
set -e; id tflight >/dev/null 2>&1 || useradd -r -s /usr/sbin/nologin tflight
mkdir -p /opt/tflight; tar xf - -C /opt/tflight --no-same-owner; chmod 755 /opt/tflight; find /opt/tflight -type d -exec chmod 755 {} +; find /opt/tflight -type f -exec chmod 644 {} +; mv /opt/tflight/tflight-mp.service /etc/systemd/system/
# certificate for https on the same port: made once, by the machine itself. Browsers warn about it when the address is typed as a
# number; behind Cloudflare (tflight.raincloud.com.tr) nobody sees it
if [ ! -s /etc/tflight-tls/key.pem ]; then mkdir -p /etc/tflight-tls; openssl req -x509 -newkey rsa:2048 -nodes -days 3650 -keyout /etc/tflight-tls/key.pem -out /etc/tflight-tls/cert.pem -subj "/CN=T-Flight" -addext "subjectAltName=IP:77.90.14.102,DNS:tflight.raincloud.com.tr,DNS:nx.raincloud.com.tr" 2>/dev/null; fi
chown -R root:tflight /etc/tflight-tls; chmod 750 /etc/tflight-tls; chmod 640 /etc/tflight-tls/*.pem
which node; systemctl daemon-reload; systemctl enable -q tflight-mp; systemctl restart tflight-mp; sleep 2; systemctl is-active tflight-mp; journalctl -u tflight-mp -n 4 --no-pager; curl -s -m 5 http://127.0.0.1:40036/'
