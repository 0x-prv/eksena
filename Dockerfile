FROM node:22-bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends chromium ffmpeg tini fonts-noto-core fonts-noto-color-emoji && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --omit=optional
COPY src src
COPY web web
COPY demo demo
ENV NODE_ENV=production EKSENA_HOME=/data EKSENA_NO_SANDBOX=1
# The disk is mounted as root, so take it over first, then run as an ordinary user.
CMD ["tini", "--", "sh", "-c", "mkdir -p /data && chown node:node /data && exec setpriv --reuid=node --regid=node --init-groups env HOME=/home/node node src/server.js"]
