# deploy/

**HML ativo = Northflank.** Imagem de container neutra compartilhada em `deploy/docker/`.

## Northflank (ATIVO em HML) — `deploy/northflank/`
Web Service + Worker Service + Cron Job, banco no branch Neon `hml`, wildcard
domain + TLS via DCV. Guia: [`src/backend/docs/northflank-hml.md`](../src/backend/docs/northflank-hml.md).

## Imagem de container (compartilhada) — `deploy/docker/`
- `Dockerfile` — SPA + API via FrankenPHP (modo clássico, sem Octane). Build
  context = raiz do repo. Usada pelos 3 recursos (muda só o comando).
- `entrypoint.sh` — migrate (só no web) + caches, depois o comando do recurso.

## Koyeb (HISTÓRICO — não é o HML ativo) — `deploy/koyeb/`
Alternativa avaliada antes do Northflank. Ver [`deploy/koyeb/README.md`](koyeb/README.md)
e [`src/backend/docs/koyeb-hml.md`](../src/backend/docs/koyeb-hml.md).

## VM/Nginx (NÃO usado em HML) — `src/backend/deploy/`
`nginx/`, `systemd/`, `cron/`, `deploy.sh` — deploy em VM própria. Alternativa
caso um dia se saia de PaaS.

| Necessidade | VM (`src/backend/deploy/`) | Northflank (ativo) | Koyeb (histórico) |
|-------------|----------------------------|--------------------|-------------------|
| Proxy/TLS | nginx + certbot | Edge LB + wildcard DCV | Edge do Koyeb |
| Worker | systemd unit | Worker Service | Worker Service |
| Scheduler | systemd timer / cron | **Cron Job** (`schedule:run`) | Worker (`schedule:work`) |
| Deploy | `deploy.sh` | Git → Dockerfile build | Git → Dockerfile build |
| Imagem | — | `deploy/docker/Dockerfile` | `deploy/docker/Dockerfile` |
