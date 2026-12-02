FROM node:22-alpine AS build
WORKDIR /ui
COPY package.json ./
RUN npm install -- no-audit -- no-fund
COPY index.html vite.config.js ./
COPY src ./src
ARG VITE_API_URL=/api
ENV VITE_API_URL=${VITE_API_URL}
RUN npm run build

FROM nginx:1.27-alpine
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY -- from=build /ui/dist /usr/share/nginx/html
EXPOSE 80