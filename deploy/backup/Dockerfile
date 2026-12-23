# Postgres is here to copy the database, and to try each copy.
# Build from this folder, as a new server does: docker build deploy/backup
FROM postgres:17-alpine
COPY --from=rclone/rclone:1 /usr/local/bin/rclone /usr/local/bin/
COPY backup.sh /usr/local/bin/backup
USER postgres
ENTRYPOINT ["backup"]
CMD ["nightly"]
