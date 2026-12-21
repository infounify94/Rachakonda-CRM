#!/usr/bin/env bash
set -euo pipefail
umask 077
[[ $(id -un) == rscrm && $PWD == /srv/rscrm/app ]]
read -rp "Super Admin email [admin@rachakondasolutions.com]: " email
email=${email:-admin@rachakondasolutions.com}
read -rsp "Admin password (16+ characters, up to 72 bytes): " password; echo
read -rsp "Repeat admin password: " confirmation; echo
[[ "$password" == "$confirmation" ]] || { echo "Passwords differ"; exit 1; }
printf '%s\n%s\n' "$email" "$password" | /srv/rscrm/node/bin/node ops/crm/make-env.cjs
