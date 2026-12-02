FROM node:22-bookworm

RUN apt-get update \
  && apt-get install -y --no-install-recommends openjdk-17-jre-headless python3 python-is-python3 curl \
  && rm -rf /var/lib/apt/lists/*

WORKDIR /app

COPY package*.json ./
RUN npm ci --omit=dev

COPY . .

CMD ["sh", "-c", "export LAVALINK_PASSWORD=\"${LAVALINK_PASSWORD:-youshallnotpass}\"; (cd lavalink && SERVER_PORT=2333 java \"-Dlavalink.server.password=$LAVALINK_PASSWORD\" -jar Lavalink.jar) & lavalink_pid=$!; until curl -sS -o /dev/null http://127.0.0.1:2333/version; do if ! kill -0 \"$lavalink_pid\" 2>/dev/null; then echo 'Lavalink failed to start.' >&2; wait \"$lavalink_pid\"; exit 1; fi; sleep 2; done; exec node src/index.js"]
