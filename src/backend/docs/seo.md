# SEO e descoberta por IA

Como o Navalha aparece para buscadores (Google, Bing) e ferramentas de busca com
IA (ChatGPT, Gemini, Perplexity). O SPA continua igual; o que muda é o HTML que o
Laravel entrega antes do JavaScript.

## Como funciona

### Imagem de compartilhamento

`config/seo.php` aponta para `/pwa-512x512.png?v=navalha-grade-2`, com a marca
Navalha Grade (não o favicon 32px). `HtmlComSeo` emite a mesma imagem em
`og:image` e `twitter:image`. Ao trocar a identidade, regenere os bitmaps e
mude a versão da URL: prévias já guardadas pelo WhatsApp podem continuar
mostrando a imagem anterior; a publicação não invalida mensagens existentes.

O front é um SPA React (Vite) sem renderização no servidor. Antes, todo endereço
recebia o mesmo `index.html` vazio: título "Navalha de Ouro", sem descrição, sem
canônica, sem dados estruturados e sem texto. Também saía `200` para caminhos
inexistentes, e cada visita criava sessão e cookie.

Agora o fallback do SPA é o `App\Http\Controllers\SeoController@spa`, registrado
em `bootstrap/app.php` **fora do grupo `web`**, sem sessão nem cookies. A SPA usa
token Bearer. Para cada Host e caminho, `App\Support\Seo\SeoDaPagina` decide:

- título e meta description;
- canônica, `robots` e `X-Robots-Tag`;
- Open Graph e Twitter Card;
- JSON-LD;
- o conteúdo essencial em HTML dentro de `#root`.

`HtmlComSeo` aplica isso no `index.html` do build.

- **Conteúdo no HTML inicial.** Fica dentro de `#root` e o React o troca ao montar
  a página.
  - **Quem vê:** buscadores e IAs que não rodam JavaScript leem o texto. Quem tem
    JavaScript não o vê: fica com `opacity: 0` e só aparece após 2,5 s se o app não
    montar.
  - **Igual ao app:** é o mesmo texto da página. A landing vem de
    `resources/seo/landing.json`, que `src/frontend/src/features/landing/seoBackend.test.ts`
    compara com o `content.ts`. A barbearia vem dos dados que ela cadastrou.
- **Status HTTP.** Caminho que o SPA não conhece responde `404` com `noindex` (a
  pessoa ainda vê o SPA). A lista fica em `resources/seo/rotas.json`, conferida com
  o router por `src/frontend/src/app/rotasDoServidor.test.ts`. **Rota nova no
  router entra nesse arquivo.**
- **www.** `www.<domínio>` redireciona (301) para o domínio-base.
- **Cache.** Os dados das páginas públicas ficam em cache por `SEO_CACHE_SECONDS`
  (padrão 300 s). Uma mudança de serviço ou preço aparece para os buscadores depois
  desse tempo.

### O que é indexado

| Host | Indexável | Não indexável (`noindex`) |
|---|---|---|
| Domínio-base (site institucional) | `/` (landing) e as páginas legais | `/cadastrar-barbearia`, `/entrar`, `/cadastro/processando`, `/redefinir-senha`. Rotas do site da barbearia dão `404` aqui |
| `app.<domínio>` (plataforma) | nada | tudo |
| `<barbearia>.<domínio>` | `/`, `/servicos` e `/planos` (só com a venda de planos aberta e algum plano ativo), quando a barbearia está pronta (serviço, profissional e horário) | login, cadastro, conta, agendamento, assinatura, painel `/admin` e barbearia "em preparação". Páginas legais têm canônica no site institucional (o texto é o mesmo) |

Barbearia inexistente ou indisponível: `404`/`403`, `noindex`.

### Arquivos de rastreamento (por Host)

- **`/robots.txt`:** libera tudo (`User-agent: *`), então Googlebot, Bingbot,
  OAI-SearchBot, PerplexityBot e outros podem ler as páginas públicas.
  - **Bloqueia:** `/api/`, `/admin`, `/platform`, `/conta`, `/agendamentos`,
    `/agendar`, `/assinar` e `/cadastro/processando`, só para poupar rastreamento.
    `noindex` é o que de fato tira da busca.
  - **Painel da plataforma:** bloqueia `/api/` e `/platform` e não aponta sitemap.
  - **Sobre treino de IA:** robôs de treino de modelos (GPTBot, Google-Extended,
    CCBot) também estão liberados. Bloqueá-los é decisão comercial, feita
    acrescentando grupos `User-agent` próprios nesse arquivo.
- **`/sitemap.xml`:** só as páginas canônicas indexáveis do Host, com URL
  absoluta.
  - **`lastmod`:** aparece só onde há data real (em `/servicos`, a última mudança
    de serviço).
  - **Vazio ou 404:** barbearia em preparação tem sitemap vazio; plataforma e
    barbearia inexistente dão 404.
- **`/llms.txt`:** só no site institucional. É um resumo em Markdown do produto,
  dos planos reais e do FAQ. O formato é experimental (llmstxt.org) e não garante
  nada: é um complemento.

### Dados estruturados (JSON-LD)

| Página | Tipos |
|---|---|
| Landing | `Organization` (AW Code), `WebSite` (Navalha), `SoftwareApplication` (Navalha, com `Offer` dos planos que têm preço; "sob consulta" fica de fora) e `FAQPage` (as perguntas visíveis na página) |
| Site da barbearia | `HairSalon`, o tipo do schema.org para barbearias e salões, com nome, URL, telefone (WhatsApp), endereço, coordenadas quando marcadas no mapa, horário, faixa de preço e catálogo de serviços com preço e duração |
| Serviços e planos | o mesmo `HairSalon` + `BreadcrumbList` |

**Não entram (de propósito):**
- **Avaliações e notas:** o Google não aceita autoavaliação de negócio local.
- **CNPJ:** fica fora do JSON-LD.
- **Dados inventados:** nada que não esteja cadastrado ou visível na página.

O FAQPage ajuda a entender a página, mas o Google hoje só mostra resultado
enriquecido de FAQ para sites de governo e saúde. Não espere o "acordeão" na
busca.

### Front (SPA)

- **Títulos iguais aos do servidor:** `src/lib/seo.ts` repete os títulos das
  páginas públicas da barbearia, com o mesmo teste dos dois lados
  (`tests/Unit/TextosDaBarbeariaTest.php`).
  - **Ao navegar pelo SPA:** a aba fica certa. O nome da barbearia vira título
    padrão (`definirTituloPadrao`) e não passa por cima do título da página.
- **Landing:** título e descrição em `content.ts` (`TITULO_DA_PAGINA`,
  `DESCRICAO_DA_PAGINA`), seção visível "Perguntas frequentes" (`FaqSection`, com
  `<details>` nativo) e link no rodapé.
- **Links rastreáveis:** "Ver serviços" e "Ver todos" da vitrine viraram links de
  verdade (`<Link>`), em vez de botões com `navigate()`.
- **Desempenho:** as telas do painel, da plataforma, da conta e do agendamento
  carregam sob demanda (`router.tsx`, `lazyPage`).
  - **O que fica no bundle principal:** landing, vitrine, serviços e planos.
  - **Resultado:** o JS inicial caiu de **623 KB para 238 KB** (gzip), contando o
    `index` e os chunks de `modulepreload`, medido no build de produção.

## Palavras-chave (hipóteses)

Não houve acesso a ferramenta de volume de busca (Search Console, Google Ads ou
Semrush). Os termos abaixo são hipóteses tiradas do produto e da linguagem do
público, a validar com o Search Console depois de algumas semanas no ar.

| Página | Termos principais | Intenção |
|---|---|---|
| Landing | "sistema para barbearia", "sistema de gestão para barbearia", "agenda online para barbearia", "app para barbearia" | comercial |
| Landing (FAQ e seções) | "como receber pagamento online na barbearia", "agendamento pelo WhatsApp barbearia", "plano de assinatura barbearia", "programa para barbearia com comissão" | informacional e comercial |
| Vitrine da barbearia | "barbearia em {bairro}", "barbearia {cidade}", "{nome da barbearia}", "agendar corte {bairro}" | local e de navegação |
| Serviços | "preço corte de cabelo {bairro}", "{serviço} {cidade}" | local e transacional |
| Planos | "assinatura barbearia {cidade}", "clube de corte {cidade}" | transacional |

Cada termo tem uma página dona (landing = produto; vitrine = barbearia; serviços
= preços; planos = assinatura), sem duas páginas disputando o mesmo termo.

**Oportunidades futuras**, só com conteúdo real:
- páginas por recurso (agenda, pagamentos, assinaturas), aprofundando o que a
  landing resume;
- casos de barbearias clientes, com autorização delas;
- comparativo "caderno × WhatsApp × sistema".

## Ações externas (fora do código)

1. **Google Search Console**
   - **Propriedade:** crie uma de **domínio** (`awcode.com.br` em produção,
     `albert.dev.br` no HML) e verifique pelo **registro TXT no DNS**. Ela cobre o
     domínio-base, o `www` e todos os subdomínios das barbearias.
   - **Sem DNS:** use uma propriedade de prefixo de URL e a meta tag em
     `SEO_GOOGLE_SITE_VERIFICATION`. Ela só sai no site institucional.
   - **Sitemaps:** envie `https://<domínio>/sitemap.xml` e, para cada barbearia
     pronta, `https://<barbearia>.<domínio>/sitemap.xml`.
2. **Bing Webmaster Tools**
   - **Importar:** dá para importar do Search Console, ou verificar pelo DNS ou
     por `SEO_BING_SITE_VERIFICATION` (meta `msvalidate.01`).
   - **Sitemaps:** envie os mesmos.
3. **HML não indexar.** Se o HML não deve aparecer na busca, configure
   `SEO_PERMITIR_INDEXACAO=false` no ambiente: todas as páginas saem com `noindex`
   (no HTML e no `X-Robots-Tag`). O rastreamento continua liberado, para os
   buscadores verem o `noindex`. Hoje o padrão é `true`, porque `albert.dev.br`
   está servindo como o site no ar.
4. **Google Analytics 4.** Não foi instalado: o site não tem banner de
   consentimento (LGPD). Para medir, primeiro defina a política de cookies e o
   consentimento, depois inclua o GA4 só após o aceite. A CSP (Caddyfile e
   `SecurityHeaders`) também precisa liberar `googletagmanager.com` e
   `google-analytics.com`.
5. **Core Web Vitals.** Acompanhe pelo relatório do Search Console (dados reais)
   e pelo PageSpeed Insights em `/` do site institucional e da vitrine de uma
   barbearia.

## Pendências e decisões em aberto

- **Nome nos textos legais:** os termos, a política de privacidade e a exclusão de
  dados ainda dizem "Navalha de Ouro" no texto. A landing e a logo usam
  "Navalha". Trocar nome em documento legal é decisão jurídica: não foi alterado.
- **Imagem de compartilhamento:** usa o ícone do app (`/pwa-512x512.png`).
  - **Melhor:** uma imagem 1200×630 por produto e uma por barbearia (foto da
    fachada).
  - **Exige:** um campo de foto da barbearia, que o sistema ainda não tem.
- **Lighthouse:** não rodou nesta entrega. A melhoria medida foi o tamanho do JS
  inicial. Rode o PageSpeed Insights depois do deploy para ter LCP, INP e CLS
  reais.
