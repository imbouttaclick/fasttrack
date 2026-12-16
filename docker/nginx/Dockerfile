FROM nginx:1.27-alpine

COPY docker/nginx/nginx.conf /etc/nginx/conf.d/default.conf
COPY client/src /usr/share/nginx/html

EXPOSE 80
