# Draws every view of the reference models with Archi itself, on its Linux build and without a
# display (issue #389). `pnpm make:archi-images` (scripts/make-archi-images.mjs) makes the build
# context: this folder, the models in models/, and the font Selawik in fonts/. The last stage holds
# only the images and the Liberation that they were drawn in, which `docker build --output` writes to
# a folder: nothing is run and no image or container stays behind.
FROM ubuntu:24.04 AS archi
# The release that the pinned source (archi-master/) is: scripts/lib/archi-images.test.mjs fails
# when the two differ. The checksum is the one that Archi publishes beside the download
# (Archi-<version>-SHA256.txt), and a download that differs from it ends the build.
ADD --checksum=sha256:93642644b8ea5d408fc29b3db8878cc24565b8ee92ddffcb30768dc0c22afb16 \
    https://github.com/archimatetool/archi.io/releases/download/5_12_1/Archi-Linux64-5.12.1.tgz /tmp/archi.tgz
RUN mkdir /opt/archi && tar -xzf /tmp/archi.tgz -C /opt/archi --strip-components=1

FROM ubuntu:24.04 AS drawn
# GTK and WebKitGTK are what Archi's user interface needs, Xvfb is the display that nobody sees, and
# Liberation stands in for Arial and Times New Roman, whose measures it has.
RUN apt-get update -qq \
    && DEBIAN_FRONTEND=noninteractive apt-get install -y -qq --no-install-recommends \
        ca-certificates fontconfig fonts-liberation libgtk-3-0t64 libwebkit2gtk-4.1-0 xauth xvfb \
    && rm -rf /var/lib/apt/lists/*
RUN useradd --create-home archi && install -d -o archi /images
COPY --from=archi /opt/archi /opt/archi
COPY fonts.conf /etc/fonts/local.conf
COPY fonts /usr/local/share/fonts/selawik
COPY draw.sh /usr/local/bin/draw.sh
COPY models /models
USER archi
RUN sh /usr/local/bin/draw.sh

FROM scratch
COPY --from=drawn /images /images
COPY --from=drawn /usr/share/fonts/truetype/liberation /liberation
