# Coey web search (SearXNG)

Coey's web search uses an unmodified [SearXNG](https://github.com/searxng/searxng) (AGPL-3.0) as a
separate service. Katalist calls it over HTTP. Keep SearXNG unmodified and keep its licence notices;
if its code is ever changed, the AGPL requires publishing those changes.

The server switches web search on only when `COEY_SEARCH_URL` is set:

| Variable | Where | Value |
|---|---|---|
| `COEY_SEARCH_URL` | Katalist server (never `VITE_`) | Local: `http://127.0.0.1:8888`. Oracle: `https://search.<domain>` |
| `COEY_SEARCH_KEY` | Katalist server and this folder's `.env` | The same random value in both (`openssl rand -hex 32`). Not needed locally. |
| `KATALIST_WEB_SEARCH=off` | Katalist server | Kill switch |

Plain `http` is accepted only for a SearXNG on the same machine.

## Local (Mac)

```bash
brew install colima docker docker-compose
mkdir -p ~/.docker/cli-plugins
ln -sfn "$(brew --prefix)/opt/docker-compose/bin/docker-compose" ~/.docker/cli-plugins/docker-compose
colima start --cpu 2 --memory 2
cd deploy/searxng
printf 'SEARXNG_SECRET=%s\n' "$(openssl rand -hex 32)" > .env
docker compose up -d
curl 'http://127.0.0.1:8888/search?q=test&format=json'
```

Then add `COEY_SEARCH_URL=http://127.0.0.1:8888` to `.env.local` and restart the app.

## Oracle Cloud Always Free VM

1. Create an instance with Ubuntu 24.04 on VM.Standard.A1.Flex (Ampere) using 1 OCPU and 6 GB, with a public IPv4 address.
2. In the subnet's Security List, allow TCP 443 and 80 from `0.0.0.0/0` (80 is used once, to get the certificate). Port 22 stays open for SSH.
3. Open the same ports in Ubuntu's own firewall:
   ```bash
   sudo iptables -I INPUT 6 -p tcp --dport 80 -j ACCEPT
   sudo iptables -I INPUT 6 -p tcp --dport 443 -j ACCEPT
   sudo netfilter-persistent save
   ```
4. Point a DNS A record for `search.<domain>` at the VM's public IP.
5. Install Docker: `curl -fsSL https://get.docker.com | sudo sh && sudo usermod -aG docker $USER`, then log in again.
6. Copy this folder to the VM, and create `.env` from `.env.example` with all four values.
7. Start SearXNG with the HTTPS front door:
   ```bash
   docker compose -f docker-compose.yml -f docker-compose.public.yml up -d
   ```
8. Check that a request without the key returns 403 and a request with the key returns results:
   ```bash
   curl -s -o /dev/null -w '%{http_code}\n' 'https://search.<domain>/search?q=test&format=json'
   curl -s -H "X-Coey-Key: $COEY_SEARCH_KEY" 'https://search.<domain>/search?q=test&format=json' | head -c 200
   ```
9. Set `COEY_SEARCH_URL` and `COEY_SEARCH_KEY` in the Katalist server environment. Deploy only when it has been agreed.

## What Coey sends and stores

- Only a short query made of the person's own words. The query is refused when it names one of their Things, files, people, Lists or Buckets, and in any turn where their Katalist data was read or a file was attached.
- At most 2 searches per question, and 10 a minute and 100 a day per person (`consume_coey_web_search_budget`).
- Results are cached for 6 hours under a SHA-256 hash of the query. The query text is never stored.
- Caddy logs drop the query string and the key header.

Search engines that SearXNG queries can throttle or block it. When that happens, Coey says plainly that it could not check the web.
