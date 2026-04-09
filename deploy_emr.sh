#!/bin/bash

# 1. Create the fixed Dockerfile
cat << 'DOCKER' > app/Dockerfile
FROM node:22-alpine AS builder
WORKDIR /usr/src/app
COPY package*.json ./
RUN npm install --ignore-scripts
COPY . .
RUN npm run build

FROM node:22-alpine
WORKDIR /usr/src/app
COPY --from=builder /usr/src/app/node_modules ./node_modules
COPY --from=builder /usr/src/app/dist ./dist
COPY --from=builder /usr/src/app ./
EXPOSE 3000
CMD ["npx", "tsx", "server.ts"]
DOCKER

# 2. Patch server.ts for the path-to-regexp error
# This replaces the old '*' or '(.*)' with the required '/:any*'
sed -i "s|app.get('\*',|app.get('/:any*',|g" app/server.ts
sed -i "s|app.get('(.*)',|app.get('/:any*',|g" app/server.ts

# 3. Create the final docker-compose.yml
cat << 'COMPOSE' > docker-compose.yml
version: '3.8'
services:
  db:
    image: postgres:15
    environment:
      POSTGRES_DB: openmrs
      POSTGRES_USER: openmrs
      POSTGRES_PASSWORD: ${POSTGRES_PASSWORD:?POSTGRES_PASSWORD is required}
    volumes:
      - db_data:/var/lib/postgresql/data
    networks:
      - internal_network
    restart: always

  openmrs:
    image: openmrs/openmrs-reference-application:latest
    depends_on:
      - db
    environment:
      OMRS_DB: postgresql
      OMRS_DB_HOSTNAME: db
      OMRS_DB_PORT: 5432
      OMRS_DB_NAME: openmrs
      OMRS_DB_USER: openmrs
      OMRS_DB_PASSWORD: ${POSTGRES_PASSWORD:?POSTGRES_PASSWORD is required}
    networks:
      - internal_network
    restart: always

  bff:
    build: ./app
    depends_on:
      - openmrs
    networks:
      - internal_network
      - public_network
    restart: always

  nginx:
    image: nginx:alpine
    ports:
      - "80:80"
    depends_on:
      - bff
    networks:
      - public_network
    restart: always

networks:
  internal_network:
  public_network:

volumes:
  db_data:
COMPOSE

# 4. Wipe old volumes (to reset DB user) and build fresh
docker compose down -v
docker compose up -d --build
