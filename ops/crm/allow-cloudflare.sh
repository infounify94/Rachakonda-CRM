#!/usr/bin/env bash
# Only for a dedicated, previously unused IPv4 web listener on an iptables host.
set -euo pipefail
[[ $EUID == 0 && ${1:-} == --dedicated-web-ports ]]
if systemctl is-active --quiet firewalld || (command -v ufw >/dev/null && ufw status | grep -q 'Status: active'); then
  echo "Use the active firewall manager or the tunnel." >&2
  exit 1
fi
if iptables -S RS_CRM_WEB 2>/dev/null; then echo "Chain exists, inspect before changing."; exit 1; fi
umask 077
list=$(mktemp)
curl -fsS https://www.cloudflare.com/ips-v4 -o "$list"
python3 - "$list" <<'PY'
import ipaddress,sys
items=open(sys.argv[1]).read().splitlines()
assert len(items) >= 10
for line in items:
    net=ipaddress.IPv4Network(line)
    assert net.is_global and net.prefixlen >= 8
PY
iptables-save > "/root/rscrm-preweb-$(date +%s).rules"
iptables -w -N RS_CRM_WEB
while IFS= read -r cidr || [[ -n "$cidr" ]]; do
  iptables -w -A RS_CRM_WEB -s "$cidr" -j ACCEPT
done < "$list"
iptables -w -A RS_CRM_WEB -j DROP
iptables -w -I INPUT 1 ! -i lo -p tcp -m multiport --dports 80,443 -j RS_CRM_WEB
echo "Review iptables -S RS_CRM_WEB and persist with your existing firewall manager."
