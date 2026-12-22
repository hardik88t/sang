# The container that makes an MP4 of a copied film (see server.mjs).
FROM node:22-alpine
RUN apk add --no-cache ffmpeg util-linux-misc
WORKDIR /app
COPY server.mjs .
ENV WORK_DIR=/tmp PORT=8080
EXPOSE 8080
CMD ["node", "server.mjs"]
