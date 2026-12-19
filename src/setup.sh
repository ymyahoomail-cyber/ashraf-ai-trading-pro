#!/usr/bin/env bash
# One-time setup for a fresh Ubuntu server. Run from the project folder:  sudo bash server/setup.sh your-name.duckdns.org
set -euo pipefail
DOMAIN="${1:?Usage: sudo bash server/setup.sh your-domain}"
DIR="$(cd "$(dirname "$0")/.." && pwd)"
apt-get update && apt-get install -y curl ca-certificates gnupg debian-keyring debian-archive-keyring apt-transport-https
curl -fsSL https://deb.nodesource.com/setup_22.x | bash - && apt-get install -y nodejs
curl -1sLf https://dl.cloudsmith.io/public/caddy/stable/gpg.key | gpg --dearmor --yes -o /usr/share/keyrings/caddy.gpg
echo "deb [signed-by=/usr/share/keyrings/caddy.gpg] https://dl.cloudsmith.io/public/caddy/stable/deb/debian any-version main" > /etc/apt/sources.list.d/caddy.list
apt-get update && apt-get install -y caddy
id ashraf >/dev/null 2>&1 || useradd --system --home /opt/ashraf ashraf
mkdir -p /opt/ashraf && cp -r "$DIR/dist" "$DIR/server" /opt/ashraf/
[ -f /opt/ashraf/server/.env ] || cp /opt/ashraf/server/.env.example /opt/ashraf/server/.env
chown -R ashraf:ashraf /opt/ashraf && chmod 600 /opt/ashraf/server/.env
cat > /etc/systemd/system/ashraf.service <<UNIT
[Unit]
Description=Ashraf AI Trading Pro
After=network-online.target
[Service]
User=ashraf
WorkingDirectory=/opt/ashraf/server
EnvironmentFile=/opt/ashraf/server/.env
ExecStart=/usr/bin/node server.mjs
Restart=on-failure
[Install]
WantedBy=multi-user.target
UNIT
printf '%s {\n  encode gzip\n  reverse_proxy 127.0.0.1:8080 {\n    flush_interval -1\n  }\n}\n' "$DOMAIN" > /etc/caddy/Caddyfile
# Oracle Ubuntu images block web ports in the OS firewall by default.
if command -v iptables >/dev/null; then iptables -I INPUT -p tcp -m multiport --dports 80,443 -j ACCEPT; command -v netfilter-persistent >/dev/null && netfilter-persistent save || true; fi
systemctl daemon-reload && systemctl enable ashraf && systemctl restart caddy
echo "Now edit the secrets:  sudo nano /opt/ashraf/server/.env"
echo "Then start:            sudo systemctl restart ashraf   ->  https://$DOMAIN"
