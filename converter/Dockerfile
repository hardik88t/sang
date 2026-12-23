# The container that makes an MP4 of a copied film (see server.mjs).
FROM node:22-alpine
RUN apk add --no-cache ffmpeg util-linux-misc
WORKDIR /app
COPY server.mjs .
# ffmpeg waits for the uploads once this much is on the disk (a "basic" container has 4 GB in all).
ENV WORK_DIR=/tmp PORT=8080 DISK_MB=2000
EXPOSE 8080
CMD ["node", "server.mjs"]
