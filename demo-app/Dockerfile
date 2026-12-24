
FROM node:24-alpine

WORKDIR /app

ARG APP_VERSION=v1
ARG FAILURE_RATE=0
ARG LATENCY_MS=0

ENV APP_VERSION=${APP_VERSION}
ENV FAILURE_RATE=${FAILURE_RATE}
ENV LATENCY_MS=${LATENCY_MS}

LABEL deployguard.metrics="true" deployguard.version="${APP_VERSION}"
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts
COPY --chown=node:node server.js metrics.js ./

USER node

EXPOSE 3000

HEALTHCHECK --interval=10s --timeout=3s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:3000/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["node", "server.js"]
