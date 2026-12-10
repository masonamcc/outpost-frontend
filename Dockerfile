# outpost-backend/Dockerfile
FROM node:24
WORKDIR /app
COPY package*.json ./
RUN npm install
COPY . .
EXPOSE 4456
CMD ["node", "index.js"]