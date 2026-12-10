FROM node:24-alpine AS build
WORKDIR /app
ARG VITE_LISTENER_ACCOUNTS_ENABLED=false
ENV VITE_LISTENER_ACCOUNTS_ENABLED=$VITE_LISTENER_ACCOUNTS_ENABLED
ARG VITE_CADASTROS_API_URL
ENV VITE_CADASTROS_API_URL=$VITE_CADASTROS_API_URL
ARG VITE_ADMIN_DS_PREVIEW=false
ENV VITE_ADMIN_DS_PREVIEW=$VITE_ADMIN_DS_PREVIEW
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run build

FROM nginx:1.27-alpine
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/dist /usr/share/nginx/html
EXPOSE 80
HEALTHCHECK --interval=30s --timeout=5s --retries=3 \
  CMD wget -qO- http://127.0.0.1/ >/dev/null || exit 1
