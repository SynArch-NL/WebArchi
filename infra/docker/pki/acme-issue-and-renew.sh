#!/bin/sh
# ACME sidecar of the web's host group in the preview (infra/docker/README.md, "The web"): obtains
# a publicly trusted certificate for ACME_DOMAIN from Let's Encrypt with lego and the DNS-01
# challenge (deSEC; the challenge record is delegated to it by a CNAME, so the zone's own DNS
# provider needs no API; docs/end-user-authentication-plan.md, section 2.7), installs it as
# tls.crt and tls.key in the certificate volume for nginx, and renews it daily once
# 30 days are left. WebArchi's own script, next to HealthyData's issue-and-renew.sh of the stack's
# CA; the smoke stack has no ACME sidecar.
#
#   acme-issue-and-renew.sh            obtain or renew, install, then renew daily until stopped
#   acme-issue-and-renew.sh health     exit 0 once this run has installed a certificate
#   acme-issue-and-renew.sh install    lego's run and renew hook: install the files for nginx
#
# Environment:
#   ACME_DOMAIN           the DNS name of the web (WEB_NAME of .cache/preview-settings)
#   ACME_EMAIL            the e-mail of the account at the ACME CA (expiry warnings)
#   ACME_SERVER           optional ACME directory URL; empty for Let's Encrypt's production CA,
#                         `staging` for its staging CA (a rehearsal: trusted by nobody)
#   ACME_DNS_PROVIDER     lego's DNS provider that holds the challenge record; default desec
#   DESEC_TOKEN_FILE      the deSEC token; default /run/secrets/desec_token (lego reads *_FILE)
#   ACME_PROPAGATION_TIMEOUT  optional: how many seconds lego waits until every authoritative
#                         nameserver serves the challenge record, handed to lego as
#                         <PROVIDER>_PROPAGATION_TIMEOUT of the provider above (lego's default is
#                         two minutes, which deSEC's second nameserver can exceed)
#   ACME_RETRY_DELAY      seconds between attempts at a first certificate; default 300: a
#                         nameserver of the provider that lags behind the one lego asked fails
#                         Let's Encrypt's validation from another vantage point once, and an
#                         attempt a while later passes, while attempts in a loop would use up
#                         Let's Encrypt's five failed validations per name and hour
#   ACME_RENEW_DAYS       renew when this many days are left; default 30
#   CERT_DIR              where tls.crt and tls.key go for nginx; default /certs (the web's volume)
#   ACME_STATE_DIR        lego's account and certificates, and the health marker; default /acme,
#                         a volume of the sidecar alone: the web never sees the account key. Per
#                         ACME server a folder of its own, so that a rehearsal against the staging
#                         CA never leaves a staging certificate that production would renew.
#
# The sidecar signals nginx nothing: the web reloads itself when tls.crt changes
# (infra/docker/web-entrypoint.sh).
set -eu

SELF="$0"
CERT_DIR="${CERT_DIR:-/certs}"
STATE_DIR="${ACME_STATE_DIR:-/acme}"
CRT="$CERT_DIR/tls.crt"
KEY="$CERT_DIR/tls.key"
READY_MARKER="$STATE_DIR/acme.installed"
RENEW_DAYS="${ACME_RENEW_DAYS:-30}"
PRODUCTION="https://acme-v02.api.letsencrypt.org/directory"
STAGING="https://acme-staging-v02.api.letsencrypt.org/directory"
RETRY_DELAY="${ACME_RETRY_DELAY:-300}"
export DESEC_TOKEN_FILE="${DESEC_TOKEN_FILE:-/run/secrets/desec_token}"
# The propagation wait for lego's provider: DESEC_PROPAGATION_TIMEOUT for desec, and so on.
if [ -n "${ACME_PROPAGATION_TIMEOUT:-}" ]; then
  provider_variable="$(printf '%s' "${ACME_DNS_PROVIDER:-desec}" | tr '[:lower:]-' '[:upper:]_')_PROPAGATION_TIMEOUT"
  export "$provider_variable=$ACME_PROPAGATION_TIMEOUT"
fi
# lego's binary: on the PATH, or /lego as the goacme/lego image ships it.
LEGO_BIN="${LEGO_BIN:-$(command -v lego 2>/dev/null || echo /lego)}"

log() {
  printf '%s acme[%s]: %s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "${ACME_DOMAIN:-?}" "$*" >&2
}

fail() {
  log "error: $*"
  exit 1
}

server_url() {
  case "${ACME_SERVER:-}" in
    '' | production) echo "$PRODUCTION" ;;
    staging) echo "$STAGING" ;;
    *) echo "$ACME_SERVER" ;;
  esac
}

# lego's --path: one folder per ACME server (its host, the path's characters made safe).
lego_path() {
  echo "$STATE_DIR/lego/$(server_url | sed -e 's|^https\?://||' -e 's|[^A-Za-z0-9.-]|_|g')"
}
LEGO_PATH="$(lego_path)"

# The files lego wrote: the hook's variables when lego calls this script, else lego's folder.
# <domain>.crt holds the leaf and the intermediate, which nginx's ssl_certificate takes as one.
install() {
  src_crt="${LEGO_CERT_PATH:-$LEGO_PATH/certificates/$ACME_DOMAIN.crt}"
  src_key="${LEGO_CERT_KEY_PATH:-$LEGO_PATH/certificates/$ACME_DOMAIN.key}"
  [ -s "$src_crt" ] && [ -s "$src_key" ] || fail "no certificate for $ACME_DOMAIN in $LEGO_PATH"
  staging="$(mktemp -d "$CERT_DIR/.acme.XXXXXX")"
  cp "$src_crt" "$staging/crt"
  cp "$src_key" "$staging/key"
  chmod 0644 "$staging/crt"
  chmod 0600 "$staging/key"
  mv -f "$staging/key" "$KEY"
  mv -f "$staging/crt" "$CRT"
  rm -rf "$staging"
  log "installed the certificate as $CRT; the web reloads nginx once it sees the change"
}

lego_run() {
  "$LEGO_BIN" --accept-tos \
    --email "$ACME_EMAIL" \
    --server "$(server_url)" \
    --dns "${ACME_DNS_PROVIDER:-desec}" \
    --domains "$ACME_DOMAIN" \
    --path "$LEGO_PATH" \
    "$@"
}

have_certificate() {
  [ -s "$LEGO_PATH/certificates/$ACME_DOMAIN.crt" ] && [ -s "$LEGO_PATH/certificates/$ACME_DOMAIN.key" ]
}

run() {
  : "${ACME_DOMAIN:?set ACME_DOMAIN}"
  : "${ACME_EMAIL:?set ACME_EMAIL}"
  [ -s "$DESEC_TOKEN_FILE" ] || fail "no DNS token in $DESEC_TOKEN_FILE"
  mkdir -p "$CERT_DIR" "$LEGO_PATH"
  rm -f "$READY_MARKER"
  rm -rf "$CERT_DIR"/.acme.*
  log "ACME at $(server_url), DNS-01 through ${ACME_DNS_PROVIDER:-desec}; lego's state in $LEGO_PATH"
  sleeper=""
  stopping=""
  trap 'stop' TERM INT

  if have_certificate; then
    # Renews only when due; the hook installs a renewed certificate. The current one is installed
    # in any case, so that a web whose volume lost tls.crt gets it again.
    if ! lego_run renew --days "$RENEW_DAYS" --renew-hook "/bin/sh $SELF install"; then
      log "the renewal failed; the current certificate stays installed and the next attempt is in a day"
    fi
    install
  else
    # Attempts at a distance, in this process (not through the container's restart, which comes at
    # once): a failed validation is retried after RETRY_DELAY seconds, until a certificate comes.
    until lego_run run --run-hook "/bin/sh $SELF install"; do
      log "could not obtain a certificate for $ACME_DOMAIN; the next attempt is in $RETRY_DELAY s"
      pause "$RETRY_DELAY"
    done
    have_certificate || fail "lego reported success but wrote no certificate"
    [ -s "$CRT" ] || install
  fi
  touch "$READY_MARKER"

  while :; do
    pause 86400
    if ! lego_run renew --days "$RENEW_DAYS" --renew-hook "/bin/sh $SELF install"; then
      log "the renewal failed; the next attempt is in a day"
    fi
  done
}

# Sleeps for a number of seconds, in the background so that a stop signal ends it at once. A signal
# that comes between the start of the sleeper and the note of its process ID is kept until the ID is
# known: a stop that knows no sleeper would wait until it ends, up to a day (#62).
pause() {
  trap 'stopping=1' TERM INT
  sleep "$1" &
  sleeper=$!
  trap 'stop' TERM INT
  [ -z "$stopping" ] || stop
  wait "$sleeper" || true
  sleeper=""
}

# Ends the sleeper and waits for it, so that nothing is left behind (a test runs this on a host).
# With SIGKILL: a sleeper that has only just been forked still has this shell's handler, and would
# lose a SIGTERM.
stop() {
  log "stopping"
  [ -z "$sleeper" ] || kill -KILL "$sleeper" 2>/dev/null || true
  wait
  exit 0
}

case "${1:-run}" in
  run) run ;;
  health) [ -f "$READY_MARKER" ] && [ -s "$CRT" ] && [ -s "$KEY" ] ;;
  install) install ;;
  *) fail "unknown command: $1" ;;
esac
