# Contabo VPS Deployment (Docker + Nginx + Let's Encrypt)

This guide assumes Ubuntu 22.04 on your VPS.

## 1) Install Docker Engine + Compose Plugin

```bash
sudo apt-get update
sudo apt-get install -y ca-certificates curl gnupg
sudo install -m 0755 -d /etc/apt/keyrings
curl -fsSL https://download.docker.com/linux/ubuntu/gpg | sudo gpg --dearmor -o /etc/apt/keyrings/docker.gpg
sudo chmod a+r /etc/apt/keyrings/docker.gpg

echo \
  "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.gpg] https://download.docker.com/linux/ubuntu \
  $(. /etc/os-release && echo $VERSION_CODENAME) stable" | \
  sudo tee /etc/apt/sources.list.d/docker.list > /dev/null

sudo apt-get update
sudo apt-get install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
sudo systemctl enable docker
sudo systemctl start docker
```

## 2) Prepare Project

```bash
# Example:
cd /opt
sudo git clone <YOUR_REPOSITORY_URL> emrFLEX-Firebase
cd emrFLEX-Firebase

# Create certbot shared directories
mkdir -p certbot/www certbot/conf
```

## 3) Configure Environment

Create a `.env` file in the project root:

```env
POSTGRES_PASSWORD=replace-with-strong-password
JWT_SECRET=replace-with-strong-random-secret
```

## 4) Set Your Domain in Nginx Config

Replace placeholder domain values in nginx config:

```bash
DOMAIN=example.com
EMAIL=admin@example.com

sed -i "s/yourdomain.com/${DOMAIN}/g" nginx/nginx.conf
sed -i "s/www.yourdomain.com/www.${DOMAIN}/g" nginx/nginx.conf
```

If you only use one domain, remove the extra `www` host from `nginx/nginx.conf`.

## 5) Bootstrap Temporary Certificate (Required for First Nginx Start)

Nginx is configured for HTTPS and expects cert files to exist. Create a 1-day self-signed cert first:

```bash
docker run --rm -v "$(pwd)/certbot/conf:/etc/letsencrypt" alpine:3.20 sh -c "
  apk add --no-cache openssl && \
  mkdir -p /etc/letsencrypt/live/${DOMAIN} && \
  openssl req -x509 -nodes -newkey rsa:2048 -days 1 \
    -keyout /etc/letsencrypt/live/${DOMAIN}/privkey.pem \
    -out /etc/letsencrypt/live/${DOMAIN}/fullchain.pem \
    -subj '/CN=${DOMAIN}'
"
```

## 6) Start the Stack

```bash
docker compose up -d --build
```

If you want to avoid runtime `npm install` and runtime builds in the app container, use the opt-in immutable path from the repository root instead:

```bash
docker compose -f docker-compose.prod.yml build app
docker compose -f docker-compose.prod.yml up -d
```

Before switching to that path, take a PostgreSQL dump and follow the checklist in `app/docs/SAFE_ROLLOUT.md`.

## 7) Issue Real Let's Encrypt Certificate

```bash
docker compose run --rm certbot certonly \
  --webroot -w /var/www/certbot \
  -d ${DOMAIN} -d www.${DOMAIN} \
  --email ${EMAIL} \
  --agree-tos --no-eff-email
```

Then reload Nginx to use the new cert:

```bash
docker compose exec nginx nginx -s reload
```

## 8) Renewal

The `certbot` service in `docker-compose.yml` runs renewal checks every 12 hours.

You can test renewal manually:

```bash
docker compose run --rm certbot renew --webroot -w /var/www/certbot --dry-run
```

## 9) DNS and Firewall Checklist

- Point your domain A record to the Contabo VPS public IP.
- Open inbound ports 80 and 443 in Contabo firewall/security group.
- Ensure Ubuntu firewall allows 80/443 if UFW is enabled.

```bash
sudo ufw allow 80/tcp
sudo ufw allow 443/tcp
sudo ufw reload
```
