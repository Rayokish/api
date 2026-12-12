FROM node:20-bookworm-slim
ENV NODE_ENV=production
WORKDIR /app
COPY package*.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY src ./src
COPY docs ./docs
COPY public ./public
USER node
EXPOSE 3000
CMD ["node", "src/server.js"]
