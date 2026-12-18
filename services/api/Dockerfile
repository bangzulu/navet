# navet-api. Byggs från repots rot: flyctl deploy . --config services/api/fly.toml --dockerfile services/api/Dockerfile
FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production PORT=8080 DATA_DIR=/data
COPY services/api/package.json services/api/package-lock.json services/api/
RUN cd services/api && npm ci --omit=dev --no-audit --no-fund
COPY packages packages
COPY services/api/server.mjs services/api/
COPY ui ui
# Platsuppslagets sökmotor från typeahead-repot (dess data hämtas när servern startar och varje morgon)
ADD https://raw.githubusercontent.com/bangzulu/typeahead/main/web/search.js services/api/vendor/search.cjs
EXPOSE 8080
CMD ["node", "services/api/server.mjs"]
