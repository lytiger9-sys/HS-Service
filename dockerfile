FROM node:22-bookworm

RUN apt-get update \
  && apt-get install -y --no-install-recommends openjdk-17-jre-headless python3 python-is-python3 curl \
  && rm -rf /var/lib/apt/lists/*

WORKDIR /app

COPY package*.json ./
RUN npm ci --omit=dev

COPY . .

CMD ["sh", "-c", "export LAVALINK_PASSWORD=\"${LAVALINK_PASSWORD:-youshallnotpass}\"; export YOUTUBE_REFRESH_TOKEN=\"${YOUTUBE_REFRESH_TOKEN:-}\"; (cd lavalink && SERVER_PORT=2333 java \"-Dlavalink.server.password=$LAVALINK_PASSWORD\" \"-DYOUTUBE_REFRESH_TOKEN=$YOUTUBE_REFRESH_TOKEN\" -jar Lavalink.jar) & exec node src/index.js"]
