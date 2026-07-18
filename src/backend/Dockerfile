# Imagem da API Laravel (Navalha de Ouro)
FROM php:8.4-cli

# Extensões PHP necessárias (PostgreSQL) + utilitários
RUN apt-get update \
    && apt-get install -y --no-install-recommends libpq-dev unzip git \
    && docker-php-ext-install pdo pdo_pgsql \
    && apt-get clean && rm -rf /var/lib/apt/lists/*

# Composer
COPY --from=composer:2 /usr/bin/composer /usr/bin/composer

WORKDIR /var/www/html

EXPOSE 8000

# O código é montado via volume no docker-compose; o entrypoint espera o
# banco, roda migrations + seeders e sobe o servidor.
ENTRYPOINT ["bash", "docker/entrypoint.sh"]
