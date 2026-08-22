# deploy/koyeb/ — alternativa HISTÓRICA (não é o HML ativo)

> **HML ativo = Northflank.** Ver [`docs/northflank-hml.md`](../../src/backend/docs/northflank-hml.md)
> e [`deploy/northflank/`](../northflank/).

O Koyeb foi avaliado e preparado como ambiente de HML, mas a decisão passou para
o **Northflank** (encaixa melhor: Web Service + Worker Service + Cron Job nativo,
e **wildcard domain + TLS** para os subdomínios de tenant).

Esta pasta permanece só como referência da alternativa Koyeb. A documentação
detalhada (com a ressalva do wildcard TLS do Koyeb) continua em
[`docs/koyeb-hml.md`](../../src/backend/docs/koyeb-hml.md).

- O **Dockerfile** deixou de viver aqui — agora é neutro em
  [`deploy/docker/Dockerfile`](../docker/Dockerfile), compartilhado por Northflank
  e (se um dia voltar) Koyeb.
- `TRUSTED_PROXIES=*` foi validado pensando no edge do Koyeb; no Northflank a
  estratégia é **reavaliada com evidência** (ver northflank-hml.md).
