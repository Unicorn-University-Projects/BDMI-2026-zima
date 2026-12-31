# Sestaví frontend z nasazovaného commitu a servíruje ho přes nginx bez roota.
FROM node:24-alpine AS build
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY . .
ENV VITE_API_URL=/api
# Client ID není tajné, skončí v JavaScriptu prohlížeče. Prázdné = tlačítko Google jen ohlásí nedostupnost.
ARG VITE_GOOGLE_CLIENT_ID=
RUN npm run build
ARG COMMIT=neznamy
RUN echo "$COMMIT" > dist/version.txt

FROM nginxinc/nginx-unprivileged:stable-alpine
COPY --from=build /app/dist /usr/share/nginx/html
