FROM node:22.23.4-alpine AS frontend-build

WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci --ignore-scripts

COPY index.html tsconfig.json vite.config.js ./
COPY src ./src
RUN npm run build

FROM httpd:2.4-alpine

RUN sed -i \
      -e 's/^Listen 80$/Listen 8080/' \
      -e 's/^#LoadModule proxy_module/LoadModule proxy_module/' \
      -e 's/^#LoadModule proxy_http_module/LoadModule proxy_http_module/' \
      -e 's/^#LoadModule proxy_wstunnel_module/LoadModule proxy_wstunnel_module/' \
      -e 's/^#LoadModule rewrite_module/LoadModule rewrite_module/' \
      -e 's/^#LoadModule deflate_module/LoadModule deflate_module/' \
      -e 's/^#LoadModule headers_module/LoadModule headers_module/' \
      /usr/local/apache2/conf/httpd.conf \
    && printf '\nInclude conf/extra/boswell-dms.conf\n' >> /usr/local/apache2/conf/httpd.conf \
    && chown -R daemon:daemon /usr/local/apache2/logs

COPY --from=frontend-build /app/dist/ /usr/local/apache2/htdocs/
COPY config/apache/docker.conf /usr/local/apache2/conf/extra/boswell-dms.conf

USER daemon
EXPOSE 8080
