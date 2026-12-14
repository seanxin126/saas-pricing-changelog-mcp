# Minimal image — Node 20 alpine, no build step, no npm install (zero deps)
FROM node:20-alpine

WORKDIR /app

# Copy the MCP server (no node_modules needed). license.js verifies Pro keys locally.
COPY index.js license.js seller.config.js ./

ENTRYPOINT ["node", "index.js"]
