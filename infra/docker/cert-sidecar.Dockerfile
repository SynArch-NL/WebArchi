# Certificate sidecar of a host group (infra/docker/README.md, "PKI"): the step CLI with the
# sidecar entrypoint of HealthyData's PKI pattern. Build context: infra/docker/pki.
# The script is baked into the image instead of bind-mounted, so that a running stack does not
# depend on the branch checked out in the working copy (a sidecar runs it again on every restart).
FROM smallstep/step-cli:0.31.0@sha256:107e8497646c0e7c06cc5b6fd6fa13b5d2001909df6d7da3706b8541ed42bddf
COPY issue-and-renew.sh /pki/issue-and-renew.sh
