# First installation on a shared Ubuntu 24.04 ARM64 VM

Use a separate, remotely managed Cloudflare Tunnel. Leave all existing tunnels, applications, timers, firewall rules, DNS entries and SSH settings intact. No inbound application port is required. Run each block in Bash, stop on failure and inspect before retrying. Never paste secrets into an agent conversation. Only the operator should type secrets in an interactive private terminal with session recording disabled.

## Preflight

- Verify the approved release SHA in GitHub from a trusted device. Take a current backup. Review any scheduled cleanup scripts privately for conflicts with /srv/rscrm, the PostgreSQL cluster and backups.
- Recheck CPU load, available memory, disk and service health during a quiet window. Record baseline health for comparison. Postpone if the VM is under load. A resource limit cannot guarantee isolation on a shared kernel or disk.
- Require free TCP ports 3215, 5432 and 20242, a fresh rscrm user and directory, and no conflicting units. If PostgreSQL is already installed or there is an existing data directory, stop and inspect. This procedure is for a new cluster.
- Verify the installed cloudflared binary is trusted, system-owned and executable. Do not reinstall it, run service install or reuse another tunnel's credentials.

```bash
uname -m
uptime
free -h
df -h /
sudo ss -lntp
sudo systemctl --failed
sudo systemctl list-timers --all
ls -l /usr/local/bin/cloudflared
/usr/local/bin/cloudflared --version
sudo apt-get update
sudo apt-get -s install --no-upgrade postgresql-16 postgresql-client-16 curl ca-certificates xz-utils openssl
```

Review the package plan. Stop if it removes, upgrades or proposes restarting unrelated services. Do not reboot. Use the following only after checking the plan. List-only needrestart mode avoids automatically restarting unrelated processes via needrestart.

```bash
sudo env NEEDRESTART_MODE=l apt-get install --no-upgrade postgresql-16 postgresql-client-16 curl ca-certificates xz-utils openssl
sudo pg_lsclusters
sudo -u postgres psql -X -c 'SHOW listen_addresses' -c 'SHOW password_encryption'
sudo ss -lntp | grep ':5432'
```

Require loopback-only PostgreSQL and scram-sha-256. Do not open ports or enable trust authentication.

## Install the approved source and runtime

Use the full commit SHA supplied with this release. Never run code from a moving branch as root. The service definitions are installed from the verified checkout before application scripts run.

```bash
read -rp 'Approved 40-character GitHub commit SHA: ' REV
[[ "$REV" =~ ^[0-9a-f]{40}$ ]] || exit 1
sudo useradd --system --user-group --create-home --home-dir /srv/rscrm --shell /bin/bash rscrm
sudo chmod 700 /srv/rscrm
APP=/srv/rscrm/app
sudo -u rscrm -H git clone --no-checkout https://github.com/infounify94/Rachakonda-CRM.git "$APP"
sudo -u rscrm -H git -C "$APP" checkout --detach "$REV"
test "$(sudo -u rscrm -H git -C "$APP" rev-parse HEAD)" = "$REV" || exit 1
sudo -u rscrm -H git -C "$APP" status --porcelain
sudo -u rscrm mkdir -m 700 /srv/rscrm/data /srv/rscrm/data/storage /srv/rscrm/data/storage/receipts
sudo cat "$APP/ops/crm/rs-crm.service" "$APP/ops/crm/rs-crm-tunnel.service"
```

Confirm a clean checkout. Review both unit files. Install only these two new units. Do not enable the tunnel yet.

```bash
sudo install -m 644 "$APP/ops/crm/rs-crm.service" /etc/systemd/system/rs-crm.service
sudo install -m 644 "$APP/ops/crm/rs-crm-tunnel.service" /etc/systemd/system/rs-crm-tunnel.service
sudo systemctl daemon-reload
sudo -u rscrm bash -n "$APP/ops/crm/install-node.sh"
sudo -u rscrm bash -n "$APP/ops/crm/configure.sh"
crm_build() {
  sudo systemd-run --wait --pipe --collect --uid=rscrm --working-directory=/srv/rscrm/app \
    --setenv=HOME=/srv/rscrm --setenv=NEXT_TELEMETRY_DISABLED=1 \
    --setenv=PATH=/srv/rscrm/node/bin:/usr/local/bin:/usr/bin:/bin \
    -p CPUQuota=75% -p Nice=15 -p IOWeight=25 -p MemoryMax=3G -p UMask=0077 "$@"
}
crm_build /bin/bash ops/crm/install-node.sh
sudo systemd-analyze verify /etc/systemd/system/rs-crm.service /etc/systemd/system/rs-crm-tunnel.service
crm_build /srv/rscrm/node/bin/npm ci
crm_build /srv/rscrm/node/bin/npm audit --omit=dev
```

Review production advisories before proceeding. The npm build must run on Linux ARM64. The dedicated Node 22 and PM2 are installed under /srv/rscrm. Do not use global PM2 commands.

## Private operator steps

PostgreSQL uses local Unix-socket peer authentication (`host=/var/run/postgresql`) for the `rscrm` role with no database password and no `trust` rules. Enter only a strong Super Admin password in a private terminal. Never use the development seed.

```bash
sudo -u postgres createuser --no-superuser --no-createdb --no-createrole rscrm
sudo -u postgres createdb -O rscrm rscrm
sudo -u postgres psql -X -v ON_ERROR_STOP=1 -d rscrm -c 'REVOKE ALL ON DATABASE rscrm FROM PUBLIC' -c 'REVOKE CREATE ON SCHEMA public FROM PUBLIC' -c 'GRANT USAGE,CREATE ON SCHEMA public TO rscrm'
sudo -iu rscrm
cd /srv/rscrm/app
export PATH="$HOME/node/bin:$PATH"
umask 077
bash ops/crm/configure.sh
if [ ! -L .env ]; then
  mv .env /srv/rscrm/data/crm.env
  ln -s /srv/rscrm/data/crm.env .env
fi
ln -sfn /srv/rscrm/data/storage storage
exit
```

Return to the original shell for the build function. Run one step at a time. Stop if anything fails. The bootstrap expects an empty user directory on first use. Remove the initial password hash only after successful bootstrap. Never run db:seed or migrate reset.

```bash
crm_build /srv/rscrm/node/bin/npm run db:generate
crm_build /srv/rscrm/node/bin/npm run db:deploy
crm_build /srv/rscrm/node/bin/node --env-file=.env ops/crm/bootstrap.cjs
sudo -u rscrm sed -i '/^CRM_INITIAL_HASH_B64=/d' /srv/rscrm/data/crm.env
crm_build /srv/rscrm/node/bin/npm test
crm_build /srv/rscrm/node/bin/npm run typecheck
crm_build /srv/rscrm/node/bin/npm run build
sudo systemctl enable --now rs-crm.service
sudo systemctl is-active rs-crm.service
sudo ss -lntp | grep ':3215'
curl -sS -o /dev/null -w '%{http_code}\n' http://127.0.0.1:3215/crm/login
curl -sS -o /dev/null -w '%{http_code}\n' http://127.0.0.1:3215/crm
curl -sS -o /dev/null -w '%{http_code}\n' http://127.0.0.1:3215/api/v1/leads
```

Wait for the listener. Require 127.0.0.1 only, login 200, anonymous dashboard redirect and anonymous leads 401. Compare baseline host health before continuing. The 75% CPU quota means at most three quarters of one CPU per unit. The app memory ceiling is 2 GiB. The build has a separate 3 GiB ceiling. PostgreSQL, cloudflared and other processes are outside these caps. Monitor memory pressure, CPU and import latency before increasing workload.

## Separate named tunnel

In Cloudflare create a remotely managed tunnel named rs-crm. Do not use the generic installer command. Enter only its token at the hidden prompt in a private shell. Keep the secret out of CLI arguments, Git, PM2 and the application environment.

```bash
sudo -v
sudo test ! -e /etc/rs-crm-tunnel.env || exit 1
read -rsp 'New CRM tunnel token: ' token; echo
test -n "$token" && printf 'TUNNEL_TOKEN=%s\n' "$token" | sudo sh -c 'umask 077; cat > /etc/rs-crm-tunnel.env'
unset token
sudo systemctl enable --now rs-crm-tunnel.service
sudo systemctl is-active rs-crm-tunnel.service
curl -fsS http://127.0.0.1:20242/ready
```

Wait for Healthy. Check that crm.rachakondasolutions.com is unused. If occupied, stop without overwriting DNS. Add just this published application using HTTP service 127.0.0.1:3215 with no path restriction. Leave the apex, www and zone-wide TLS mode unchanged. Require edge HTTPS and bypass cache for the CRM hostname. Rate-limit POST /api/v1/auth/login with allowance for a shared office IP.

Verify HTTPS login, redirect and API status again. Verify Super Admin sign-in, create one authorized staff account, check first-use password rotation and verify logout. Test a small synthetic import and monitor host health before starting large batches. Do not change website links until these checks pass. Store encrypted off-host backups of the database, receipts and secrets and test restoration before handling student records.

For a first-install rollback, remove only the new hostname route, then run the following. Retain the database, secrets and receipts for recovery. Do not restart shared services.

```bash
sudo systemctl disable --now rs-crm-tunnel.service
sudo systemctl disable --now rs-crm.service
```
