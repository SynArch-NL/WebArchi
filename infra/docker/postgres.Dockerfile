# PostgreSQL of the stacks, with the entrypoint wrapper of HealthyData's PKI pattern
# (infra/docker/README.md, "PKI"): it waits for the files of the certificate sidecar, which joins
# PostgreSQL's PID namespace and is therefore started after it. Build context: infra/docker/pki.
# PostgreSQL major versions do not automatically follow HealthyData main: a major upgrade requires
# an explicit data migration.
FROM postgres:16-alpine
COPY wait-for-files.sh /pki/wait-for-files.sh
# HealthyData's pg_hba.conf template and its init script (W5): on an empty data volume, the
# image's entrypoint runs the init script, which writes pg_hba.conf from the template and the
# variables API_HOST_CIDR and PG_HBA_* of the compose file. An existing volume keeps its file
# (infra/docker/README.md, "PostgreSQL"). Executable, so that the entrypoint runs it in a shell of
# its own instead of sourcing it.
COPY pg-hba.sh /pki/pg-hba.sh
COPY --chmod=0755 30-pg-hba.sh /docker-entrypoint-initdb.d/30-pg-hba.sh
