# Rachakonda CRM on Oracle Linux or Ubuntu

For a shared Ubuntu 24.04 ARM64 host use [UBUNTU.md](UBUNTU.md) instead of the generic procedure below.

Use https://crm.rachakondasolutions.com/crm/login for this independent installation. The dashboard is /crm. Keep the apex, www, Pages deployment, Supabase and the existing /crm URLs on the main site intact. Linking a page does not migrate leads or share logins.

## 1. Preflight and transfer

These are first-install commands for a VM you administer. Use Bash, check each step and stop on error. Use either Ubuntu 22.04/24.04 or Oracle Linux 9. Do not run the installer from an algo directory. Take a VM backup, note the existing trading services and their health checks, and schedule builds outside trading hours. If RAM, free disk or CPU headroom is tight, use another VM or build on a matching Linux architecture. A different Linux account does not isolate system-wide resource exhaustion.

On the VM, inspect before installing. Keep SSH open in a second window.

```bash
cat /etc/os-release
uname -m
free -h
df -h /srv /tmp
uptime
sudo ss -lntup
sudo systemctl list-units --type=service --state=running
command -v cloudflared || true
getent passwd rscrm || true
```

Reserve 127.0.0.1:3215 exclusively. If in use choose another unused port and change the PM2 config and proxy target together. Do not open 3215 or 5432 in OCI. Do not modify global Node, existing PM2 homes or existing tunnel tokens. If rscrm, /srv/rscrm, the services or database already exist, inspect and use the upgrade procedure instead of overwriting them.

In Windows PowerShell from the CRM repository, the archive is already supplied. Rebuild it after edits. Set the SSH destination to your known host alias or user and address. Use your existing SSH key and verify the host fingerprint.

```powershell
.\ops\crm\package.ps1
$Vm = "ubuntu@YOUR_VM_IP"  # opc on Oracle Linux
scp .\rs-crm-release.tar.gz "${Vm}:~/rs-crm-release.tar.gz"
```

Compare the Linux checksum with the PowerShell result. Continue only if they match.

```bash
sha256sum ~/rs-crm-release.tar.gz
sudo useradd --system --user-group --create-home --home-dir /srv/rscrm --shell /bin/bash rscrm
sudo chmod 700 /srv/rscrm
sudo install -d -o rscrm -g rscrm -m 700 /srv/rscrm/app /srv/rscrm/data /srv/rscrm/data/storage /srv/rscrm/data/storage/receipts
sudo -u rscrm tar --no-same-owner -xzf - -C /srv/rscrm/app < ~/rs-crm-release.tar.gz

```

## 2. Prerequisites and PostgreSQL

Install only missing packages. For an existing PostgreSQL service skip server installation, module changes, initdb and all service restarts. Check port and local authentication with its DBA. Use a separate database and non-superuser. These commands assume the local PostgreSQL service on 5432. Never point migrations at a bot or Supabase database.

Ubuntu, fresh database server only

```bash
sudo apt-get update
sudo apt-get install -y curl ca-certificates xz-utils openssl postgresql postgresql-client
sudo systemctl enable --now postgresql
```

Oracle Linux 9, fresh database server only, with the PostgreSQL 16 stream available

```bash
sudo dnf install -y curl ca-certificates xz openssl
sudo dnf module list postgresql
sudo dnf module install -y postgresql:16/server
sudo postgresql-setup --initdb
sudo systemctl enable --now postgresql
```

Check listening addresses and authentication. If the existing host rules use ident or peer for TCP, place the following narrow rule before broader matching rules in the file shown by SHOW hba_file and reload PostgreSQL after review. Never change other databases to trust. Use a local-only listener for a fresh install.

```text
host  rscrm  rscrm  127.0.0.1/32  scram-sha-256
```

```bash
sudo -u postgres psql -X -c 'SHOW listen_addresses' -c 'SHOW hba_file' -c 'SHOW password_encryption'
# Only after a reviewed pg_hba.conf edit
# sudo -u postgres psql -X -c 'SELECT pg_reload_conf()'
```

Generate a unique 48-character lowercase hex string in a password manager or use `openssl rand -hex 24` in a private terminal. Store it safely. Type it at the createuser prompts, and later at the CRM configuration prompt. Choose a distinct admin password.

```bash
sudo -u postgres env PGOPTIONS='-c password_encryption=scram-sha-256' createuser -P --no-superuser --no-createdb --no-createrole rscrm
sudo -u postgres createdb --owner=rscrm rscrm
sudo -u postgres psql -X -d rscrm -c 'REVOKE ALL ON DATABASE rscrm FROM PUBLIC' -c 'REVOKE CREATE ON SCHEMA public FROM PUBLIC' -c 'GRANT USAGE,CREATE ON SCHEMA public TO rscrm'
psql -h 127.0.0.1 -U rscrm -d rscrm -W -c 'SELECT current_database(),current_user'
```

## 3. Isolated Node, environment and first build

Use a shell as the dedicated account. The script downloads Node 22 LTS for ARM64 or x64, checks its SHA-256 against the Node distribution manifest, and installs PM2 locally in ~/tools. Preserve ~/tools/package-lock.json for future reinstalls. Do not install or upgrade PM2 globally.

```bash
sudo -iu rscrm
cd /srv/rscrm/app
umask 077
for file in ops/crm/*.sh; do bash -n "$file" || exit 1; done
bash ops/crm/install-node.sh
export PATH="$HOME/node/bin:$PATH"
node -v
npm ci
npm audit --omit=dev
```

Review advisories affecting the installed release before exposing it. Resolve applicable security fixes in a tested release. Avoid automatic forced upgrades on this shared host.

```bash
bash ops/crm/configure.sh
mv .env /srv/rscrm/data/crm.env
ln -s /srv/rscrm/data/crm.env .env
ln -s /srv/rscrm/data/storage storage
npm run db:generate
npm run db:deploy
node --env-file=.env ops/crm/bootstrap.cjs && sed -i '/^CRM_INITIAL_HASH_B64=/d' /srv/rscrm/data/crm.env
npm test
npm run typecheck
nice -n 15 npm run build
exit
```

The bootstrap script creates the first Super Admin, five courses and lead sources. No demo users or sample students are created. Do not run db:seed. The owner of the dedicated database is also the application account in this simple installation. Restrict that account to CRM resources. For stronger isolation use a separate migration owner and grant the runtime role only the required schema usage and DML.

### Environment checklist

| Variable | Setting |
| --- | --- |
| DATABASE_URL | Dedicated PostgreSQL on 127.0.0.1 with a five-connection pool |
| CRM_AUTH_MODE | staff, also forced by the PM2 config |
| CRM_ORIGIN and NEXT_PUBLIC_APP_URL | https://crm.rachakondasolutions.com without a trailing slash |
| CRM_ADMIN_EMAIL | Your lowercase admin email |
| CRM_INITIAL_HASH_B64 | Base64 of a bcrypt cost-12 hash. Enter the password at the hidden prompt only |
| JWT_ACCESS_SECRET and JWT_REFRESH_SECRET | Separate random secrets. Staff sign-in uses signed access tokens and revocable database sessions |
| TELEPHONY_PROVIDER | sandbox adapter setting. Manual calls stay manual and inbound webhooks are disabled |
| NEXT_PUBLIC_APP_NAME | Rachakonda CRM |

Do not copy any Supabase credentials, trading keys, Cloudflare token or seed/admin plaintext passwords into the application. Only public values belong in NEXT_PUBLIC variables. The initial hash is consumed only for a new, empty staff database. Remove it from crm.env after bootstrap. Use the CRM password change screen for subsequent changes. Set a fresh password in the hidden prompt. No seed password or default accounts are used.

Sign in at /crm/login with the Super Admin email, then open Team → Staff & roles → Create & Issue Password. Enter a unique work email and optionally an easy username. Select Admin, Team Lead or Telecaller. Give the temporary password to its intended recipient privately. The account must set a different password on first use. Sign-in accepts email or username. No Google, Supabase login or public registration is required. Keep separate people responsible for receipt review and approval.

Web sessions use Secure, HttpOnly, host-only cookies. Access tokens last 15 minutes and the refresh session renews for 14 days. Password resets revoke the user's sessions. The hosted staff configuration requires requests from CRM_ORIGIN for writes. Public intake, external webhooks and native API clients without that origin are not part of this deployment.

## 4. PM2 under a dedicated systemd service

The service runs pm2-runtime with one instance and binds Next.js to 127.0.0.1. Systemd starts PM2 after reboot. There is no need to run pm2 save, pm2 startup, pm2 restart all or pm2 kill against any shared account.

```bash
sudo install -m 644 /srv/rscrm/app/ops/crm/rs-crm.service /etc/systemd/system/rs-crm.service
sudo systemd-analyze verify /etc/systemd/system/rs-crm.service
sudo systemctl daemon-reload
sudo systemctl enable --now rs-crm
sudo systemctl status rs-crm --no-pager
sudo journalctl -u rs-crm -n 40 --no-pager
sudo ss -lntp | grep ':3215'
curl -sSI http://127.0.0.1:3215/crm/login
curl -sSI http://127.0.0.1:3215/crm
curl -sS -o /dev/null -w '%{http_code}\n' http://127.0.0.1:3215/api/v1/leads
```

Expect 200, a login redirect, and 401. Never test with the real password over plain HTTP. If SELinux blocks a service, inspect AVC logs and use an appropriately labelled installation path or a narrowly reviewed policy. Keep enforcement enabled.

## 5. Recommended route through Cloudflare Tunnel

Inspect the existing DNS records, wildcard records, Workers routes, redirects, Access applications and Pages custom domains. If crm already serves anything, use a new hostname such as admissions for initial tests and adjust CRM_ORIGIN, NEXT_PUBLIC_APP_URL and all website links before building. Preserve old records for rollback. Do not replace the apex or www.

In Cloudflare, open Networking → Tunnels or Zero Trust → Networks → Connectors → Cloudflare Tunnels. Create a remotely managed cloudflared tunnel named rs-crm. Use the token from that tunnel only. An existing connector on the same VM can alternatively carry a new published application route. If reusing the connector, skip the new service and package installation. Do not replace its existing routes or credentials.

If cloudflared is absent, install it from the official package repository.

Ubuntu

```bash
sudo install -d -m 755 /usr/share/keyrings
curl -fsSL https://pkg.cloudflare.com/cloudflare-main.gpg | sudo tee /usr/share/keyrings/cloudflare-main.gpg >/dev/null
echo 'deb [signed-by=/usr/share/keyrings/cloudflare-main.gpg] https://pkg.cloudflare.com/cloudflared any main' | sudo tee /etc/apt/sources.list.d/cloudflared.list
sudo apt-get update
sudo apt-get install -y cloudflared
```

Oracle Linux 9

```bash
curl -fsSL https://pkg.cloudflare.com/cloudflared.repo | sudo tee /etc/yum.repos.d/cloudflared.repo >/dev/null
sudo dnf install -y cloudflared
```

For a new connector only, verify the executable path matches the unit. The service reads TUNNEL_TOKEN from its own root-only file. Paste only the token at the hidden prompt. Do not run the dashboard's generic service install command on a server with another tunnel.

```bash
command -v cloudflared
cloudflared --version
# Unit defaults to /usr/local/bin/cloudflared. Match the trusted binary path before installation.
sudo -v
read -rsp "New rs-crm tunnel token: " token; echo
test -n "$token" && printf 'TUNNEL_TOKEN=%s\n' "$token" | sudo sh -c 'umask 077; cat > /etc/rs-crm-tunnel.env'
unset token
sudo install -m 644 /srv/rscrm/app/ops/crm/rs-crm-tunnel.service /etc/systemd/system/rs-crm-tunnel.service
sudo systemd-analyze verify /etc/systemd/system/rs-crm-tunnel.service
sudo systemctl daemon-reload
sudo systemctl enable --now rs-crm-tunnel
sudo systemctl status rs-crm-tunnel --no-pager
sudo journalctl -u rs-crm-tunnel -n 30 --no-pager
```

Allow outbound DNS and HTTPS for package installation and outbound TCP/UDP 7844 to the Cloudflare tunnel endpoints. No new public inbound web ports are needed. Wait for Healthy. Add a published application with hostname crm.rachakondasolutions.com, no path restriction, service HTTP and target 127.0.0.1:3215. Check that the dashboard creates the proxied DNS route for that hostname. Do not add an A record for the same name. HTTP is used only on loopback, with HTTPS in the browser and an encrypted tunnel. Do not switch the whole zone to Flexible.

### Cloudflare controls for either route

- Ensure the edge certificate is active for this hostname. Redirect incoming HTTP to HTTPS with a rule limited to this hostname, retaining path and query. Avoid global changes that could break other origins.
- Create a Cache Rule with expression `(http.host eq "crm.rachakondasolutions.com")` and choose Bypass cache. Ensure no other cache, challenge, redirect or Worker rule overrides this. Keep the origin and Host unchanged.
- Rate-limit POST to /api/v1/auth/login for the CRM hostname. Account for staff sharing one office IP. The application also temporarily locks an account after five failed attempts.
- Keep SSH restricted to trusted IPs or a private network, use SSH keys, apply security patches, protect backups and monitor RAM, disk, failed logins, certificate expiry and service restarts. Keep SSH access until configuration is verified.

## 6. Alternative route through Nginx and a proxied A record

Skip this entire section when using Tunnel. These steps assume a dedicated IPv4 web listener. If another website, bot, reverse proxy or load balancer already uses 80 or 443, do not run the firewall script or change the listener. Prefer Tunnel. Do not publish AAAA or expose any wildcard IPv6 default Nginx site.

1. In Cloudflare SSL/TLS → Origin Server, issue an Origin CA certificate covering crm.rachakondasolutions.com. Store the matching PEM certificate and key securely. Use a hostname-specific Full (strict) configuration where supported. For a zone-wide change, first verify every other origin is compatible. Use the CRM-specific HTTPS redirect above. Origin CA certificates are trusted by Cloudflare and may fail direct browser validation.
2. Restrict OCI ingress in the attached NSG or security list to TCP 80 and 443 from the current Cloudflare IPv4 proxy ranges only. Check for broader allow rules on other attached lists and NSGs. Keep 3215 and 5432 private. If the VM already has open web ports or a firewall manager you cannot safely change, use the tunnel.
3. On an iptables-managed host only, review ops/crm/allow-cloudflare.sh. It backs up the rules, fetches the current Cloudflare IPv4 list, adds an RS_CRM_WEB chain and limits **all non-loopback IPv4 traffic to 80/443** to Cloudflare. It never flushes INPUT. Do not use with firewalld, UFW, other web services or an existing native nftables policy. Keep cloud ranges updated. Persist changes through the host's current firewall manager. Oracle Linux normally has firewalld enabled, so prefer Tunnel there.

```bash
sudo ss -lntp | grep -E ':(80|443) ' || true
sudo iptables -S
sudo ip6tables -S
sudo bash /srv/rscrm/app/ops/crm/allow-cloudflare.sh --dedicated-web-ports
sudo iptables -S RS_CRM_WEB
# Only on an existing netfilter-persistent installation, after reviewing all changes
# sudo netfilter-persistent save
```

Install Nginx using the command for your OS. Disable only a newly installed default site if relevant. Check distro defaults for any IPv6 or wildcard hosts. Use sudoedit to paste the certificate and private key into the named files, without shell history.

```bash
# Ubuntu
sudo apt-get install -y nginx
# Oracle Linux instead
# sudo dnf install -y nginx
sudo install -d -m 700 /etc/nginx/rs-crm
sudoedit /etc/nginx/rs-crm/origin.pem /etc/nginx/rs-crm/origin.key
sudo chmod 600 /etc/nginx/rs-crm/origin.key
sudo openssl x509 -in /etc/nginx/rs-crm/origin.pem -noout -dates -ext subjectAltName
sudo install -m 644 /srv/rscrm/app/ops/crm/nginx.conf /etc/nginx/conf.d/rs-crm.conf
sudo nginx -t
sudo systemctl enable --now nginx
sudo systemctl reload nginx
```

If enforcing SELinux blocks proxy connections, prefer Tunnel or a reviewed targeted policy. Create a Cloudflare A record named crm pointing to the VM's public IPv4 with proxy enabled. Keep DNS proxied and enable Full (strict) before testing. The configured 35 MB proxy limit leaves headroom for multipart uploads up to the app's existing 30 MB cap. Check proxy timeouts with a realistic import.

If removing the alternate firewall configuration, first close OCI web ingress and stop the dedicated listener. Remove only this chain and its jump. Persist the rollback through the same manager.

```bash
sudo iptables -w -D INPUT ! -i lo -p tcp -m multiport --dports 80,443 -j RS_CRM_WEB
sudo iptables -w -F RS_CRM_WEB
sudo iptables -w -X RS_CRM_WEB
```

## 7. Verify, then switch the website links

```bash
curl -sSI https://crm.rachakondasolutions.com/crm/login
curl -sSI https://crm.rachakondasolutions.com/crm
curl -sS -o /dev/null -w '%{http_code}\n' https://crm.rachakondasolutions.com/api/v1/leads
```

Expect login 200, dashboard redirect and API 401. Check the CF cache status is not HIT. In a private browser verify a wrong password fails and the intended admin reaches /crm, can open the dashboard and log out, then cannot reopen a protected page. Test an approved synthetic import, receipts and storage persistence on staging. Confirm trading health after the build. Test an Admin and a Telecaller login separately. Do not share the admin password.

From Windows in the main website checkout, apply the patch only after HTTPS verification. It updates desktop, mobile and footer links. The old Supabase portal remains accessible by its original URL. If you need to retire that portal, audit its data and users separately. Do not redirect the whole /crm subtree while the previous backend is needed.

```powershell
Set-Location 'D:\rachakonda\Rachakonda-Solutions'
$Patch = 'D:\CRM Rachakonda\ops\crm\website-links.patch'
git apply --check --ignore-space-change $Patch
git apply --ignore-space-change $Patch
git diff -- components/Header.tsx components/Footer.tsx
```

Review and deploy through your existing Pages pipeline. For a link rollback use `git apply --reverse --check --ignore-space-change $Patch` followed by the same command without --check, then redeploy the website. Test both mobile and desktop.

## 8. Backup, upgrade and rollback

Schedule regular encrypted, off-VM backups of PostgreSQL, storage/receipts, the protected environment and service configuration. Restrict and rotate logs. During a maintenance window stop only rs-crm for a consistent database and receipt snapshot. Verify restore into a separate database before trusting backups.

```bash
sudo systemctl stop rs-crm
sudo install -d -m 700 /var/backups/rscrm
stamp=$(date -u +%Y%m%dT%H%M%SZ)
set -o pipefail
sudo -u postgres pg_dump -Fc rscrm | sudo tee "/var/backups/rscrm/$stamp.dump" >/dev/null
sudo chmod 600 "/var/backups/rscrm/$stamp.dump"
sudo cat "/var/backups/rscrm/$stamp.dump" | pg_restore -l >/dev/null
sudo tar -czf "/var/backups/rscrm/$stamp-data.tar.gz" -C /srv/rscrm data
sudo systemctl start rs-crm
```

For upgrades build in a fresh sibling directory under /srv/rscrm as rscrm with the same environment and storage symlinks. Run tests, inspect pending migrations and take a fresh backup before db:deploy. Stop rs-crm only, switch the old app directory to a dated previous release and the tested directory to app, start rs-crm, verify login and check bot health. Keep the prior release. Switch back only if database-compatible. For incompatible migrations restore into a separate database and validate before switching. Do not restore an entire shared VM just to undo a CRM release.

Emergency isolation for a dedicated tunnel uses `sudo systemctl stop rs-crm-tunnel` and `sudo systemctl stop rs-crm`. If using a shared tunnel remove only the CRM hostname route. Do not stop shared cloudflared, PostgreSQL, Nginx or trading processes.

### Reference documentation

- [Cloudflare Tunnel](https://developers.cloudflare.com/cloudflare-one/networks/connectors/cloudflare-tunnel/get-started/create-remote-tunnel/) and [package repositories](https://pkg.cloudflare.com/)
- [Origin CA](https://developers.cloudflare.com/ssl/origin-configuration/origin-ca/), [Full (strict)](https://developers.cloudflare.com/ssl/origin-configuration/ssl-modes/full-strict/) and [proxy IPs](https://www.cloudflare.com/ips/)
- [OCI security lists](https://docs.oracle.com/en-us/iaas/Content/Network/Concepts/securitylists.htm)
- [Next.js authentication](https://nextjs.org/docs/app/guides/authentication), [PM2 runtime](https://pm2.keymetrics.io/docs/usage/docker-pm2-nodejs/) and [PostgreSQL backups](https://www.postgresql.org/docs/current/backup-dump.html)
