#!/bin/sh
# Entrypoint of the web (nginx; apps/web/Dockerfile): writes nginx's settings from the environment
# (infra/docker/web-config.sh: the hosts that get Strict-Transport-Security, the proxies whose
# X-Forwarded-For names the client, the sites that may show the web in a frame, and the rate of the
# session routes), waits for the certificate files of the web's sidecar, starts a watcher that
# reloads nginx when the certificate changes, and starts nginx through the image's own entrypoint,
# with its standard error through a filter that cuts the queries from its error log.
#
# The sidecar renews the certificate in the shared volume and signals nothing: BusyBox's pkill, which
# HealthyData's sidecar script uses for PostgreSQL, matches a process's argv[0], and nginx rewrites
# its own to "nginx: master process ...", so `pkill -x nginx` finds nothing (found in the renewal
# test of iteration 20, workset 2). The watcher below asks nginx to reload (`nginx -s reload`, a
# SIGHUP to the master through its PID file) once tls.crt has changed; a renewal is in place within
# WEBARCHI_WEB_RELOAD_INTERVAL seconds of it, well within the hours a certificate has left.
#
#   WEBARCHI_WEB_HSTS_HOST, WEBARCHI_WEB_HSTS_MAX_AGE, WEBARCHI_WEB_TRUSTED_PROXY,
#   WEBARCHI_WEB_FRAME_ANCESTORS, WEBARCHI_WEB_SESSION_RATE
#                                   read by web-config.sh, which describes them
#   WEBARCHI_WEB_RELOAD_INTERVAL    seconds between checks of tls.crt; default 30
set -eu

CRT=/certs/tls.crt
KEY=/certs/tls.key

interval="${WEBARCHI_WEB_RELOAD_INTERVAL:-30}"
case "$interval" in
  '' | *[!0-9]* | 0) echo "web-entrypoint: WEBARCHI_WEB_RELOAD_INTERVAL is no number above 0: $interval" >&2; exit 2 ;;
esac

# The root file system is read-only (#319): what the container writes itself is in /run, a tmpfs that
# is empty at every start, and nginx's temporary files are in the cache volume.
SETTINGS=/run/webarchi
mkdir -p "$SETTINGS"
/bin/sh /pki/web-config.sh "$SETTINGS"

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

# nginx's error log, the container's standard error, names the request line and the upstream's
# address of a request with its query (#352): nginx, and the scripts that start it, write their
# standard error into a named pipe, which web-error-log.sh reads and writes on to the container's
# standard error without the queries. The filter, a child of this shell, waits on the pipe until
# the exec below opens it as nginx's standard error; nginx then opens /var/log/nginx/error.log, the
# image's link to /dev/stderr, which is the pipe, also at every reload. That open waits while the
# pipe has no reader, so the filter's shell stays its reader for its whole life and starts awk anew
# should awk end with an error (web-error-log.sh).
ERROR_LOG_PIPE=/run/web-error-log
mkfifo -m 600 "$ERROR_LOG_PIPE"
/bin/sh /pki/web-error-log.sh < "$ERROR_LOG_PIPE" >&2 &

exec /bin/sh /pki/wait-for-files.sh "$CRT" "$KEY" -- /docker-entrypoint.sh "$@" 2>"$ERROR_LOG_PIPE"
