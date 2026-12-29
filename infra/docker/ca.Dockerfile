# The certificate authority of a stack (infra/docker/README.md, "PKI"): step-ca with the CA
# entrypoint of HealthyData's PKI pattern, which writes the stack's certificate policy
# (CA_POLICY_ALLOW_CN, CA_POLICY_ALLOW_DNS) into config/ca.json before step-ca starts. Build
# context: infra/docker/pki. The script is baked into the image instead of bind-mounted, as the
# sidecars' is; the compose files set it as the entrypoint. It runs with the image's bash and jq.
FROM smallstep/step-ca:0.30.2@sha256:a2b17872915c193259b75a5474c398326f41bd199f0842093e52cf4182bc8270
COPY ca-entrypoint.sh /pki/ca-entrypoint.sh
