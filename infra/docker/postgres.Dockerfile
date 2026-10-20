# PostgreSQL of the stacks, with the entrypoint wrapper of HealthyData's PKI pattern
# (infra/docker/README.md, "PKI"): it waits for the files of the certificate sidecar, which joins
# PostgreSQL's PID namespace and is therefore started after it. Build context: infra/docker/pki.
# PostgreSQL major versions do not automatically follow HealthyData main: a major upgrade requires
# an explicit data migration.
FROM postgres:16-alpine
COPY wait-for-files.sh /pki/wait-for-files.sh
