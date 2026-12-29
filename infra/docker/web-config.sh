#!/bin/sh
# The web's nginx settings from its environment (apps/web/Dockerfile; infra/docker/web-entrypoint.sh
# runs it at every start), written into the directory of the first argument (/run/webarchi in the
# container) for apps/web/nginx.conf to include:
#
#   hsts-hosts.conf       the one DNS name whose answers carry Strict-Transport-Security
#   real-ip.conf          the proxies whose X-Forwarded-For nginx takes as the client's address
#   frame-ancestors.conf  the sites that may show WebArchi in a frame (#303)
#   session-zone.conf     how often one client may call the session routes (#303), and
#   session-limit.conf    how many calls beyond that may come at once
#
#   WEBARCHI_WEB_HSTS_HOST      the one DNS name that gets the header, or empty for none: never
#                               localhost or an address, where browsers ignore it or would upgrade
#                               every other local port (the plan, section 2.7)
#   WEBARCHI_WEB_HSTS_MAX_AGE   seconds; default 86400 (a day) in the stacks
#   WEBARCHI_WEB_TRUSTED_PROXY  addresses or CIDR ranges, comma-separated, of the proxies in front
#                               of nginx (the preview: Caddy on the host, which reaches the
#                               published port from net-web's gateway); empty for none, when nginx
#                               ignores every X-Forwarded-For and the client's address is the
#                               connection's. With proxies, nginx's real_ip module takes the
#                               address from X-Forwarded-For only on a connection from one of them,
#                               and then the rightmost address that is none of them, so that a
#                               client cannot choose its own address by sending the header.
#   WEBARCHI_WEB_FRAME_ANCESTORS  origins, comma-separated, of the sites that may show WebArchi in a
#                               frame, such as https://portal.example.org; empty for none. Only sites
#                               of the installation's own domain are supported: the session cookie is
#                               SameSite=Strict, so on a site of another domain nobody stays signed in
#                               (infra/docker/README.md, "The web"). No value opens it to every site.
#   WEBARCHI_WEB_SESSION_RATE   calls of the session routes per second and client, 1 to 1000;
#                               default 10. Ten seconds' worth may come at once. A client is an
#                               IPv4 address or the first 48 bits of an IPv6 one, as for the
#                               app-api's own limits; apps/web/nginx.conf makes it of the address.
set -eu

dir="${1:-/run/webarchi}"
host="${WEBARCHI_WEB_HSTS_HOST:-}"
max_age="${WEBARCHI_WEB_HSTS_MAX_AGE:-86400}"
proxies="${WEBARCHI_WEB_TRUSTED_PROXY:-}"
framing="${WEBARCHI_WEB_FRAME_ANCESTORS:-}"
rate="${WEBARCHI_WEB_SESSION_RATE:-10}"

case "$host" in
  '' | *[!A-Za-z0-9.-]*)
    [ -z "$host" ] || { echo "web-config: WEBARCHI_WEB_HSTS_HOST is no DNS name: $host" >&2; exit 2; }
    ;;
esac
case "$max_age" in
  '' | *[!0-9]*) echo "web-config: WEBARCHI_WEB_HSTS_MAX_AGE is no number: $max_age" >&2; exit 2 ;;
esac
case "$rate" in
  [1-9] | [1-9][0-9] | [1-9][0-9][0-9] | 1000) ;;
  *)
    echo "web-config: WEBARCHI_WEB_SESSION_RATE is no whole number from 1 to 1000: $rate" >&2
    exit 2
    ;;
esac

# Every entry an IPv4 or IPv6 address, or a CIDR range: hexadecimal digits, dots, colons, and one
# slash with a prefix length, at least /8 for IPv4 and /16 for IPv6, so that no catch-all range
# such as 0.0.0.0/0 makes every client a proxy. nginx checks the form itself when it reads the
# file. The split by commas runs without pathname expansion, so that no `*` or `?` becomes a name.
trusted=''
old_ifs="$IFS"
set -f
IFS=','
for entry in $proxies; do
  # The ends trimmed only: a space inside, a comma forgotten, is refused below, never joined.
  entry="$(printf '%s' "$entry" | sed 's/^[[:space:]]*//; s/[[:space:]]*$//')"
  [ -n "$entry" ] || continue
  case "$entry" in
    *[[:space:]]*)
      echo "web-config: WEBARCHI_WEB_TRUSTED_PROXY holds an entry with a space inside: $entry" >&2
      exit 2
      ;;
  esac
  case "$entry" in
    *[!0-9A-Fa-f.:/]* | */*/* | /* | */ | */*[!0-9]*)
      echo "web-config: WEBARCHI_WEB_TRUSTED_PROXY holds no address or CIDR range: $entry" >&2
      exit 2
      ;;
  esac
  case "$entry" in
    *.* | *:*) ;;
    *) echo "web-config: WEBARCHI_WEB_TRUSTED_PROXY holds no address or CIDR range: $entry" >&2; exit 2 ;;
  esac
  case "$entry" in
    */*)
      prefix="${entry#*/}"
      case "$entry" in
        *:*) least=16 ;;
        *) least=8 ;;
      esac
      if [ "$prefix" -lt "$least" ]; then
        echo "web-config: WEBARCHI_WEB_TRUSTED_PROXY holds a range wider than /$least: $entry" >&2
        exit 2
      fi
      ;;
  esac
  trusted="$trusted $entry"
done

# Every entry an origin: https, a name of lowercase letters, digits, hyphens, and dots, and an
# optional port, and nothing after it. So no wildcard, no scheme or keyword alone, and nothing that
# ends the directive and starts another one: what is let through stands in the policy as it is. Not
# http: to a browser that is another site than WebArchi's own, on which nobody stays signed in.
ancestors=''
for entry in $framing; do
  entry="$(printf '%s' "$entry" | sed 's/^[[:space:]]*//; s/[[:space:]]*$//')"
  [ -n "$entry" ] || continue
  origin=yes
  case "$entry" in
    https://*) ;;
    *) origin=no ;;
  esac
  site="${entry#https://}"
  name="${site%%:*}"
  case "$name" in
    '' | *[!a-z0-9.-]* | [.-]* | *[.-] | *..* | *.-* | *-.*) origin=no ;;
  esac
  case "$site" in
    *:*)
      port="${site#*:}"
      case "$port" in
        '' | *[!0-9]* | 0* | ??????*) origin=no ;;
        *) [ "$port" -le 65535 ] || origin=no ;;
      esac
      ;;
  esac
  if [ "$origin" = no ]; then
    echo "web-config: WEBARCHI_WEB_FRAME_ANCESTORS holds no origin such as https://portal.example.org: $entry" >&2
    exit 2
  fi
  ancestors="$ancestors $entry"
done
IFS="$old_ifs"
set +f

{
  echo '# Written by web-config.sh at start: the hosts whose answers carry Strict-Transport-Security.'
  if [ -n "$host" ]; then
    printf '%s "max-age=%s";\n' "$host" "$max_age"
  fi
} > "$dir/hsts-hosts.conf"

{
  echo '# Written by web-config.sh at start: the proxies whose X-Forwarded-For names the client.'
  if [ -n "$trusted" ]; then
    for entry in $trusted; do
      printf 'set_real_ip_from %s;\n' "$entry"
    done
    echo 'real_ip_header X-Forwarded-For;'
    echo 'real_ip_recursive on;'
  fi
} > "$dir/real-ip.conf"

{
  echo '# Written by web-config.sh at start: the sites that may show WebArchi in a frame.'
  if [ -n "$ancestors" ]; then
    printf 'default "%s";\n' "${ancestors# }"
  else
    echo "default \"'none'\";"
  fi
} > "$dir/frame-ancestors.conf"

{
  echo '# Written by web-config.sh at start: the calls of the session routes per client.'
  # 10 MB hold about 80,000 addresses; beyond them the one that called longest ago is forgotten.
  printf 'limit_req_zone $session_client zone=webarchi_session:10m rate=%sr/s;\n' "$rate"
} > "$dir/session-zone.conf"

{
  echo '# Written by web-config.sh at start: ten seconds of those calls may come at once.'
  printf 'limit_req zone=webarchi_session burst=%s nodelay;\n' "$((rate * 10))"
} > "$dir/session-limit.conf"
