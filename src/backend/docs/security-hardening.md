# Revisão de segurança — HML

Data da revisão: 2026-09-10.

## Escopo executado

- Auditoria de dependências PHP e JavaScript (Composer, npm e Trivy).
- Varredura de segredos em todo o histórico Git com Gitleaks.
- Revisão de autenticação, autorização por função e isolamento multi-tenant.
- Revisão de webhooks Meta/Asaas, criptografia de credenciais e idempotência.
- Busca estática por SQL dinâmico, execução de comandos, SSRF, uploads e sinks de XSS.
- Testes passivos no HML de arquivos sensíveis, traversal, SQL injection em login,
  autenticação ausente, CORS hostil, métodos HTTP e redirecionamento HTTPS.
- Testes automatizados de limite de requisição, brute force por conta, headers,
  replay de OAuth e ausência de token OAuth em query string.

Não foram executados DoS, força bruta volumétrica, exploração destrutiva, envio
real de WhatsApp ou pagamentos reais. Esses testes exigem janela controlada,
limites acordados e ambiente descartável.

## Controles aplicados

- Limite geral de API por token/IP e limites específicos de login por IP **e conta**.
- Login de Platform Admin incluído no rate limit.
- Corpo HTTP limitado a 1 MiB na aplicação e 2 MiB no PHP.
- Tokens Sanctum expiram em sete dias por padrão.
- OAuth Google usa state cifrado, expirável e de uso único; o Bearer volta em
  fragmento e é apagado da URL antes da chamada à API.
- Comparação de senha com hash fictício para reduzir enumeração por tempo.
- CSP, HSTS, proteção contra clickjacking/MIME sniffing, Permissions-Policy,
  CORP/COOP, política de referrer e `no-store` em respostas de API.
- Runtime do container sem root, PHP sem exposição de versão/erros e servidor
  sem header identificador.
- Probes de `.env`, `.git`, `composer`, `storage`, `vendor` e `server-status`
  respondem 404 em vez de cair na SPA.
- Dependências vulneráveis atualizadas e Dependabot configurado semanalmente.
- Gitleaks configurado com allowlist somente para placeholders/testes conhecidos.

## Resultado

- Composer audit: 0 advisories.
- npm audit: 0 advisories.
- Trivy (locks): 0 vulnerabilidades HIGH/CRITICAL.
- Trivy (Dockerfile ativo): 0 misconfigurações HIGH/CRITICAL.
- Gitleaks: 0 vazamentos após eliminar falsos positivos documentados.
- Backend: 438 de 440 testes passaram. As duas falhas restantes são testes
  ambientais já conhecidos (`GoogleAuthTest`/URL local e `TrustedProxyTest`),
  não falhas funcionais introduzidas nesta revisão.
- Frontend: 215 de 215 testes passaram (incluindo o novo caso OAuth) e o build
  de produção concluiu sem erro.

## Operação recomendada

- Manter `APP_DEBUG=false`, HTTPS obrigatório e os secrets somente no Northflank.
- Colocar Cloudflare WAF/rate limiting diante do apex e wildcard para absorção
  de bots e ataques volumétricos; limites Laravel não substituem proteção de edge.
- Alertar sobre picos de 401/403/429/5xx, falhas de webhook e jobs falhos.
- Rotacionar imediatamente qualquer credencial que tenha sido colada em chat,
  ticket, captura de tela ou log, mesmo sendo sandbox.
- Fazer teste de carga em tenant descartável com teto acordado antes da produção.
