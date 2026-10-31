#!/bin/sh
# Entrypoint of the web (nginx; apps/web/Dockerfile): writes the hosts that get
# Strict-Transport-Security, waits for the certificate files of the web's sidecar, starts a watcher
# that reloads nginx when the certificate changes, and starts nginx through the image's own
# entrypoint.
#
# The sidecar renews the certificate in the shared volume and signals nothing: BusyBox's pkill, which
# HealthyData's sidecar script uses for PostgreSQL, matches a process's argv[0], and nginx rewrites
# its own to "nginx: master process ...", so `pkill -x nginx` finds nothing (found in the renewal
# test of iteration 20, workset 2). The watcher below asks nginx to reload (`nginx -s reload`, a
# SIGHUP to the master through its PID file) once tls.crt has changed; a renewal is in place within
# WEBARCHI_WEB_RELOAD_INTERVAL seconds of it, well within the hours a certificate has left.
#
#   WEBARCHI_WEB_HSTS_HOST          the one DNS name that gets the header, or empty for none: never
#                                   localhost or an address, where browsers ignore it or would
#                                   upgrade every other local port (the plan, section 2.7)
#   WEBARCHI_WEB_HSTS_MAX_AGE       seconds; default 86400 (a day) in the stacks
#   WEBARCHI_WEB_RELOAD_INTERVAL    seconds between checks of tls.crt; default 30
set -eu

CRT=/certs/tls.crt
KEY=/certs/tls.key

host="${WEBARCHI_WEB_HSTS_HOST:-}"
max_age="${WEBARCHI_WEB_HSTS_MAX_AGE:-86400}"
interval="${WEBARCHI_WEB_RELOAD_INTERVAL:-30}"
case "$host" in
  '' | *[!A-Za-z0-9.-]*)
    [ -z "$host" ] || { echo "web-entrypoint: WEBARCHI_WEB_HSTS_HOST is no DNS name: $host" >&2; exit 2; }
    ;;
esac
case "$max_age" in
  '' | *[!0-9]*) echo "web-entrypoint: WEBARCHI_WEB_HSTS_MAX_AGE is no number: $max_age" >&2; exit 2 ;;
esac
case "$interval" in
  '' | *[!0-9]* | 0) echo "web-entrypoint: WEBARCHI_WEB_RELOAD_INTERVAL is no number above 0: $interval" >&2; exit 2 ;;
esac

{
  echo '# Written by web-entrypoint.sh at start: the hosts whose answers carry Strict-Transport-Security.'
  if [ -n "$host" ]; then
    printf '%s "max-age=%s";\n' "$host" "$max_age"
  fi
} > /etc/nginx/hsts-hosts.conf

# Reloads nginx when the certificate file changes. Started before nginx (it waits for the files as
# well), as a child of this shell, which becomes nginx's master through the exec chain below.
watch_certificate() {
  while [ ! -s "$CRT" ] || [ ! -s "$KEY" ]; do
    sleep 1
  done
  last="$(stat -c %Y "$CRT")"
  while :; do
    sleep "$interval"
    current="$(stat -c %Y "$CRT" 2>/dev/null || echo "$last")"
    if [ "$current" != "$last" ]; then
      # Only a reload that nginx took counts; a failed one (nginx busy, no PID file yet) is
      # tried again at the next check, not at the next renewal.
      if { [ -s /run/nginx.pid ] || [ -s /var/run/nginx.pid ]; } && nginx -s reload 2>/dev/null; then
        last="$current"
        echo "web-entrypoint: $CRT changed; nginx reloads it" >&2
      else
        echo "web-entrypoint: $CRT changed, but nginx did not take the reload; trying again in $interval s" >&2
      fi
    fi
  done
}
watch_certificate &

exec /bin/sh /pki/wait-for-files.sh "$CRT" "$KEY" -- /docker-entrypoint.sh "$@"
