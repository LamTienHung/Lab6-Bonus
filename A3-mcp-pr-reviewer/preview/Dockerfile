# Preview deployment of A4-hardening as changed by the pull request.
# This file is taken from the base branch; the build context is the untrusted PR code.
FROM node:24-slim
WORKDIR /app
RUN chown node:node /app
USER node
COPY --chown=node:node package.json package-lock.json ./
RUN npm ci --ignore-scripts --no-audit --no-fund
COPY --chown=node:node . .
RUN npx vite build
ENV HOST=0.0.0.0 PORT=4193
EXPOSE 4193
CMD ["npx", "tsx", "server/demo.ts"]
