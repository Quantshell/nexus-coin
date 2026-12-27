#!/bin/sh
# Starts a clean local network. Needs Docker. Deletes the previous local one.
docker rm -f nexus-devnet >/dev/null 2>&1
docker run -d --name nexus-devnet --entrypoint bash -e yaci_cli_mode=native -e yaci_store_enabled=true -e ogmios_enabled=true -e kupo_enabled=true \
  -p 3001:3001 -p 8080:8080 -p 10000:10000 -p 1337:1337 -p 1442:1442 bloxbean/yaci-cli:0.12.0 /app/yaci-cli.sh create-node -o -e "${EPOCH:-600}" --start >/dev/null
until curl -sf -m 3 localhost:8080/api/v1/blocks/latest >/dev/null && curl -sf -m 3 localhost:1442/health >/dev/null; do sleep 1; done
echo "The local network is ready."
