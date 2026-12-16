FROM node:22-alpine
WORKDIR /starter
COPY package*.json ./
RUN if test -f package-lock.json; then npm ci --ignore-scripts --no-audit --no-fund; else npm install --ignore-scripts --no-audit --no-fund; fi
COPY examples ./examples
COPY fixtures ./fixtures
USER node
CMD ["npm","test"]
