# deploy/northflank/ — HML ATIVO

Ambiente de homologação ativo. Guia completo (passo a passo no painel, domínios,
TLS, envs/secrets, proxy): [`src/backend/docs/northflank-hml.md`](../../src/backend/docs/northflank-hml.md).

- **Imagem**: [`deploy/docker/Dockerfile`](../docker/Dockerfile) (neutra, FrankenPHP
  clássico, single-service SPA + API). Build context = raiz do repo.
- **Recursos** (cabe no Developer Sandbox: 2 Services + 1 Job):
  - **Web Service** — CMD padrão do Dockerfile; porta 8000; health `GET /api/health`; `RUN_MIGRATIONS=true`.
  - **Worker Service** — `php artisan queue:work redis --queue=default --sleep=3 --tries=3 --backoff=10 --max-time=3600 --timeout=120`; desconecta o Postgres entre jobs.
  - **Cron Job** — schedule `0 * * * *`, comando `php artisan schedule:run`.
- **Banco**: Neon via endpoint pooled no runtime; migrations usam o endpoint
  direto por `MIGRATION_DB_HOST`/`MIGRATION_DB_URL`.
- **Estado efêmero**: addon Redis privado/TLS para cache, sessões e filas. O
  Postgres fica reservado aos dados persistentes do produto.
- **Domínio**: wildcard `*.hml.SEUDOMINIO` + wildcard TLS via DCV → assign `*` ao Web Service.
- **TRUSTED_PROXIES=*** mantido (sem CIDRs documentadas); `RequestIp` a validar no
  Northflank real (ver o guia §11) — não alterado por suposição.

## Host público de uma rede — configuração manual

O diretório usa `<slug-da-rede>.<TENANT_DOMAIN>`, reservado no cadastro da rede
pela plataforma. Cada unidade continua com seu subdomínio e login. Publicar o
código ou reservar o slug não configura DNS nem certifica que esse host está no ar.

1. Confirme o ambiente, a organização ativa e seu slug, o domínio configurado no
   backend (`TENANT_DOMAIN`) e o domínio embutido no frontend (`VITE_TENANT_DOMAIN`).
   Não use o endereço de produção para validar homologação.
2. No projeto e Web Service corretos do Northflank, confira o destino DNS indicado
   pelo painel. Cadastre o host exato da rede, vinculado ao web na porta **8000**.
   Um certificado wildcard sozinho não comprova que o wildcard também roteia
   requisições para o serviço; verifique ambos antes de aproveitar configuração existente.
3. No provedor DNS, crie o registro do host com o tipo e destino efetivamente
   fornecidos pelo Northflank. Aguarde a validação DNS/DCV e a emissão do
   certificado. Não copie um destino histórico nem redirecione todos os subdomínios
   para a rede: `app`, as unidades, apex e `www` mantêm suas funções.
4. Confira HTTPS válido para o host e a release do web. A raiz deve mostrar a rede;
   `GET /api/rede` deve listar somente suas unidades públicas. Suspensas não aparecem;
   unidades em preparação mostram **Em breve**, sem agendamento. Os links disponíveis
   abrem o subdomínio da unidade, onde há login próprio.
5. Confira canônica, robots e sitemap no host, respeitando
   `SEO_PERMITIR_INDEXACAO` do ambiente. Um caminho inexistente deve responder
   **404/noindex**, inclusive `/index.html` (o Caddy o encaminha ao Laravel para
   decidir pelo Host; o precache das unidades continua recebendo o shell neutro).
   O diretório não oferece manifesto PWA nem instalação; confira
   `/manifest.webmanifest` e que o navegador não registra service worker nesse host.
   APIs privadas de unidade ou plataforma devem continuar recusando esse host.

Use `GET /api/health` para liveness; ele não consulta o banco. Não exponha secrets,
connection strings ou dados pessoais nos registros da conferência. Registre ambiente,
host, serviço/porta, release e resultado do certificado sem credenciais. A configuração
manual acima não cria serviços, modifica cobranças nem exige alterações no Neon.
