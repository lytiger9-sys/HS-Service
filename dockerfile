FROM node:22-bookworm

RUN apt-get update \
  && apt-get install -y --no-install-recommends openjdk-17-jre-headless python3 python3-pip python-is-python3 curl \
  && pip3 install --no-cache-dir --break-system-packages edge-tts \
  && rm -rf /var/lib/apt/lists/*

WORKDIR /app

COPY package*.json ./
RUN npm ci --omit=dev

COPY . .

CMD ["sh", "-c", "export LAVALINK_PASSWORD=\"${LAVALINK_PASSWORD:-youshallnotpass}\"; export YOUTUBE_REFRESH_TOKEN=\"${YOUTUBE_REFRESH_TOKEN:-}\"; if [ -n \"$YOUTUBE_REFRESH_TOKEN\" ]; then echo '[lavalink] YouTube OAuth refresh token configured'; else echo '[lavalink] ERROR: YOUTUBE_REFRESH_TOKEN is missing'; fi; rm -f lavalink/plugins/youtube-plugin-1.18.2.jar; (cd lavalink && SERVER_PORT=2333 java \"-Dlavalink.server.password=$LAVALINK_PASSWORD\" \"-Dplugins.youtube.oauth.enabled=true\" \"-Dplugins.youtube.oauth.refreshToken=$YOUTUBE_REFRESH_TOKEN\" \"-Dplugins.youtube.oauth.skipInitialization=true\" -jar Lavalink.jar) & exec node src/index.js"]
