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
#
# awk runs in a loop of this shell, which keeps the pipe open as its reader for its whole life.
# nginx opens its error log, the pipe, again at every reload, and an open of a pipe for writing
# waits for a reader: without one, nginx's master would wait there with its signals blocked and
# take no reload after it, a renewed certificate among them. Should awk end with an error (killed,
# out of memory), a new one reads on after a second; the lines that it had read and not written
# are lost. awk ends without an error only at the end of its input, once nginx has closed the pipe,
# and this script with it.
set -eu

export LC_ALL=C
while :; do
  awk '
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
  ' && exit 0
  sleep 1
done
