# ACME sidecar of the preview's web (infra/docker/README.md, "The web"): lego with WebArchi's
# sidecar entrypoint, which obtains and renews a publicly trusted certificate with the DNS-01
# challenge and reloads nginx. Build context: infra/docker/pki. The script is baked into the image
# instead of bind-mounted, as the CA's sidecars' is.
FROM goacme/lego:v4.29.0@sha256:baafd8174bd703fb124cfae562741193ad7041bd6f8dec3d98f64cb51e939d04
COPY acme-issue-and-renew.sh /pki/acme-issue-and-renew.sh
ENTRYPOINT ["/bin/sh", "/pki/acme-issue-and-renew.sh"]
