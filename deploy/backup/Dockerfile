# Postgres is here to copy the database, and to try each copy.
# Build from the root: docker build -f deploy/backup/Dockerfile .
FROM postgres:17-alpine
COPY --from=rclone/rclone:1 /usr/local/bin/rclone /usr/local/bin/
COPY --chmod=755 deploy/backup/backup.sh /usr/local/bin/backup
USER postgres
ENTRYPOINT ["backup"]
CMD ["nightly"]
