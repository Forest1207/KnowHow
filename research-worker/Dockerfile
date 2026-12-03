FROM oven/bun:1.3.3-alpine
WORKDIR /app
COPY lib ./lib
COPY research-worker/server.mjs ./research-worker/server.mjs
USER bun
CMD ["bun", "research-worker/server.mjs"]
