#!/bin/sh
# Draws every view of every model in /models with Archi's command line: its HTML report holds an
# image of each view, at scale 1 with a margin of 10. The images go to /images/<model>/<view ID>.png.
# Runs in the build of the Dockerfile beside it.
set -eu

# What draws the text and the lines, for the README of the images.
dpkg-query --show --showformat='${Package} ${Version}\n' \
  fonts-liberation libcairo2 libgtk-3-0t64 libpango-1.0-0
fc-match 'Segoe UI'
fc-match 'Segoe UI:bold'

# Archi's font of a view follows the system: Segoe UI 9 on Windows, Sans 9 on Linux. The reference
# is what Archi draws on Windows (FontFactory.getDefaultViewOSFontData).
workspace=$(mktemp -d)
settings="$workspace/.metadata/.plugins/org.eclipse.core.runtime/.settings"
mkdir -p "$settings"
printf 'eclipse.preferences.version=1\ndefaultViewFont=1|Segoe UI|9.0|0|GTK|1|\n' \
  > "$settings/com.archimatetool.editor.prefs"

for model in /models/*.archimate; do
  name=$(basename "$model" .archimate)
  report=$(mktemp -d)
  xvfb-run --auto-servernum --server-args='-screen 0 1280x1024x24' \
    /opt/archi/Archi -application com.archimatetool.commandline.app -consoleLog -nosplash \
    -data "$workspace" --abortOnException --loadModel "$model" --html.createReport "$report"
  mkdir "/images/$name"
  cp "$report"/*/images/*.png "/images/$name/"
done
