# Biyokart sunucusu: tanıtım sitesi, panel ve telefon uygulamalarının API'si
FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production PORT=3000 DATA_DIR=/data
COPY package.json package-lock.json ./
RUN npm ci --omit=dev
COPY . .
# Kullanıcı verisi kalıcı bir diske bağlanmalı
RUN mkdir -p /data && chown node:node /data
VOLUME ["/data"]
EXPOSE 3000
USER node
CMD ["node", "server/server.js"]
