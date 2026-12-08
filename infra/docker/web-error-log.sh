#!/bin/sh
# nginx's error log without the queries of its requests (#352): reads the lines that nginx writes on
# its standard error from the standard input and writes them to the standard output, the web
# container's standard error (infra/docker/web-entrypoint.sh starts it on a named pipe), each line
# as soon as it is read.
#
# A line of the error log that belongs to a request ends with the request line
# (`, request: "POST /api/models/import?fileName=… HTTP/1.1"`) and, once the request is at the
# app-api, the upstream's address (`, upstream: "http://…:3200/api/models/import?fileName=…"`), both
# with the query, in a format that nginx fixes and that no log_format reaches: the access log's rule
# (apps/web/nginx.conf, `log_format webarchi`) does not hold there. The query may hold a sign-in's
# code and state, a search's text, or the name of an imported file. This filter cuts it from both
# fields, from the `?` up to the space before the protocol or the closing quote, and leaves the rest
# of every line as nginx wrote it: the path, the host, and the `referrer:`, which nginx's access log
# keeps too (docs/testing.md, "Where a query can still reach a log").
#
# A browser sends no space and no quotation mark in a query, so the query ends where the filter
# ends it. BusyBox's sed has no unbuffered mode, so awk, which flushes after every line.
set -eu

export LC_ALL=C
exec awk '
{
  rest = $0
  out = ""
  while (match(rest, /, (request|upstream): "[^"?]*[?][^" ]*/)) {
    found = substr(rest, RSTART, RLENGTH)
    out = out substr(rest, 1, RSTART - 1) substr(found, 1, index(found, "?") - 1)
    rest = substr(rest, RSTART + RLENGTH)
  }
  print out rest
  fflush()
}
'
