FROM node:22-bookworm

RUN apt-get update \
  && apt-get install -y --no-install-recommends openjdk-17-jre-headless python3 python-is-python3 curl \
  && rm -rf /var/lib/apt/lists/*

WORKDIR /app

COPY package*.json ./
RUN npm ci --omit=dev

COPY . .

CMD ["sh", "-c", "SERVER_PORT=2333 java -jar lavalink/Lavalink.jar & lavalink_pid=$!; until curl -fsS -H \"Authorization: ${LAVALINK_PASSWORD:-youshallnotpass}\" http://127.0.0.1:2333/version >/dev/null; do if ! kill -0 \"$lavalink_pid\" 2>/dev/null; then echo 'Lavalink failed to start.' >&2; wait \"$lavalink_pid\"; exit 1; fi; sleep 2; done; exec node src/index.js"]
