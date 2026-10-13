<?php

/*
|--------------------------------------------------------------------------
| Web (SPA host)
|--------------------------------------------------------------------------
| Em HML/produção o build do SPA é copiado para public/ e o Laravel entrega o
| index.html para as rotas do front (react-router). O servidor web tenta o
| arquivo estático primeiro; o que não casar cai no fallback.
|
| O fallback do SPA (com o SEO de cada página), robots.txt, sitemap.xml e
| llms.txt ficam em bootstrap/app.php, FORA do grupo web: sem sessão nem
| cookies (App\Http\Controllers\SeoController). Nenhuma rota web com sessão.
*/
