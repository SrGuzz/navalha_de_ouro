# deploy/

Dois caminhos de deploy. **HML usa o Koyeb.**

## Koyeb (ATIVO em HML) — `deploy/koyeb/`
- `Dockerfile` — imagem única (SPA + API via FrankenPHP modo clássico) usada pelos
  3 services (web/worker/scheduler). Build context = **raiz do repo**.
- `entrypoint.sh` — migrate (só web) + caches, depois o comando do service.
- Guia completo: [`src/backend/docs/koyeb-hml.md`](../src/backend/docs/koyeb-hml.md).

## VM/Nginx (NÃO usado em HML) — `src/backend/deploy/`
`nginx/`, `systemd/`, `cron/`, `deploy.sh` são para um deploy **em VM própria**
(Nginx + php-fpm + systemd + certbot). **No Koyeb esses arquivos NÃO são usados** —
o Koyeb provê edge/proxy, TLS automático, e worker/scheduler são *Services* (não
systemd). Ficam versionados como alternativa caso um dia se migre para VM.

| Necessidade | VM (`src/backend/deploy/`) | Koyeb (`deploy/koyeb/`) |
|-------------|----------------------------|--------------------------|
| Proxy/TLS | `nginx/hml.conf.example` + certbot | Edge do Koyeb (automático) |
| Worker | `systemd/navalha-worker@.service` | Worker Service (`queue:work`) |
| Scheduler | `systemd/navalha-scheduler.*` / `cron/` | Worker Service (`schedule:work`) |
| Deploy | `deploy.sh` | Git → build do Dockerfile |
