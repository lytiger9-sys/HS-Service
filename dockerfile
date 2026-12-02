FROM node:22-bookworm

RUN apt-get update \
  && apt-get install -y --no-install-recommends openjdk-17-jre-headless python3 python-is-python3 curl \
  && rm -rf /var/lib/apt/lists/*

WORKDIR /app

COPY package*.json ./
RUN npm ci --omit=dev

COPY . .

CMD ["sh", "-c", "export LAVALINK_PASSWORD=\"${LAVALINK_PASSWORD:-youshallnotpass}\"; export YOUTUBE_REFRESH_TOKEN=\"${YOUTUBE_REFRESH_TOKEN:-}\"; if [ -n \"$YOUTUBE_REFRESH_TOKEN\" ]; then echo '[lavalink] YouTube OAuth refresh token configured'; else echo '[lavalink] ERROR: YOUTUBE_REFRESH_TOKEN is missing'; fi; (cd lavalink && SERVER_PORT=2333 java \"-Dlavalink.server.password=$LAVALINK_PASSWORD\" \"-Dplugins.youtube.oauth.enabled=true\" \"-Dplugins.youtube.oauth.refreshToken=$YOUTUBE_REFRESH_TOKEN\" \"-Dplugins.youtube.oauth.skipInitialization=true\" \"-Dplugins.youtube.clients[0]=MUSIC\" \"-Dplugins.youtube.clients[1]=TV\" \"-Dplugins.youtube.clients[2]=ANDROID_VR\" \"-Dplugins.youtube.clients[3]=WEB\" \"-Dplugins.youtube.clients[4]=WEBEMBEDDED\" -jar Lavalink.jar) & exec node src/index.js"]
