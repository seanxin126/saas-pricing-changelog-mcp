# Minimal image — Node 20 alpine, no build step, no npm install (zero deps)
FROM node:20-alpine

WORKDIR /app

# Copy the single-file MCP server (no node_modules needed)
COPY index.js ./

ENTRYPOINT ["node", "index.js"]
