# The container that runs ffmpeg for film jobs. It's built from the top of the repository, because what it's asked and
# what it answers is written down in packages/film-jobs:
#   docker build -f apps/converter/Dockerfile .
# Node runs TypeScript as it is, so there's nothing to install and nothing to bundle.
FROM node:24-alpine

# util-linux-misc has the `fallocate` that gives back the part of a file that was sent already. Busybox's can't.
RUN apk add --no-cache ffmpeg util-linux-misc

WORKDIR /app
COPY apps/converter/package.json apps/converter/
COPY apps/converter/src apps/converter/src
COPY packages/film-jobs/package.json packages/film-jobs/
COPY packages/film-jobs/src/converter-contract.ts packages/film-jobs/src/file.ts packages/film-jobs/src/
# What `pnpm install` would make. Node doesn't run TypeScript inside node_modules, but it does behind a link.
RUN mkdir -p node_modules/@sang && ln -s ../../packages/film-jobs node_modules/@sang/film-jobs

USER node
# Films are written in WORK_DIR. With DISK_MB of one waiting to be sent, ffmpeg waits too; the disk needs 150 MB more.
ENV PORT=8080 WORK_DIR=/tmp DISK_MB=2000
EXPOSE 8080
CMD ["node", "apps/converter/src/main.ts"]
