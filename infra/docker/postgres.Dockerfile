# PostgreSQL of the stacks, with the entrypoint wrapper of HealthyData's PKI pattern
# (infra/docker/README.md, "PKI"): it waits for the files of the certificate sidecar, which joins
# PostgreSQL's PID namespace and is therefore started after it. Build context: infra/docker/pki.
# PostgreSQL major versions do not automatically follow HealthyData main: a major upgrade requires
# an explicit data migration.
FROM postgres:16.16-alpine@sha256:e7642ac3e515e24afb33f63eb6a21f3326e4c0ae6110129f5ef206ee48502c93
COPY wait-for-files.sh /pki/wait-for-files.sh
# HealthyData's init scripts, which the image's entrypoint runs in this order on an empty data
# volume only (infra/docker/README.md, "PostgreSQL"): the OneDB schema as the bootstrap superuser
# (10, W6), the database roles onedb_owner and onedb_api of HealthyData's phase 2, which take the
# schema over (20, W6), and pg_hba.conf from the template and the variables API_HOST_CIDR,
# ADMIN_HOST_CIDR and PG_HBA_* of the compose file (30, W5). 10 and 20 read HealthyData's SQL files
# from /workspace/sql, which the compose files mount from .cache/healthydata/sql. An existing volume
# keeps its schema, roles and file; no volume of before W6, without the roles, remains
# (infra/docker/README.md, "PostgreSQL").
# Executable, so that the entrypoint runs them in a shell of their own instead of sourcing them.
COPY pg-hba.sh /pki/pg-hba.sh
COPY --chmod=0755 10-onedb-schema.sh /docker-entrypoint-initdb.d/10-onedb-schema.sh
COPY --chmod=0755 20-onedb-roles.sh /docker-entrypoint-initdb.d/20-onedb-roles.sh
COPY --chmod=0755 30-pg-hba.sh /docker-entrypoint-initdb.d/30-pg-hba.sh
