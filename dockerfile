FROM eclipse-temurin:17-jre

WORKDIR /app

COPY package*.json ./
RUN npm ci --omit=dev

COPY . .

CMD ["sh", "-c", "java -jar lavalink/Lavalink.jar & node src/index.js"]