<?php

namespace App\Support\Seo;

use App\Models\Barbeiro;
use App\Models\Plano;
use App\Models\SaasPlan;
use App\Models\Servico;
use App\Models\Tenant;
use App\Support\CurrentTenant;
use App\Support\Endereco\Endereco;
use App\Support\Expediente;
use App\Support\Memberships\MembershipManager;
use App\Support\Rede\SiteDaRede;
use App\Support\Tenant\HostContext;
use App\Support\Tenant\TenantHostResolver;
use App\Support\Tenant\TenantReadinessService;
use App\Support\TenantUrlGenerator;
use App\Support\WhatsApp\PhoneNumber;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Str;

/**
 * Decide o SEO de cada endereço servido pelo SPA, pelo Host e pelo caminho:
 *
 * - site institucional (domínio-base): a landing do Navalha e as páginas legais
 *   são indexáveis; www vira o domínio-base (o redirecionamento fica na rota);
 * - painel da plataforma (app.): nada é indexado;
 * - site da barbearia: início, serviços e planos são indexáveis quando a
 *   barbearia já está pronta para receber agendamentos; login, conta,
 *   agendamento e painel nunca;
 * - site da rede (<slug-da-rede>.<domínio>, ver SiteDaRede): só a raiz, com a
 *   rede e as unidades; o HTML leva o marcador navalha:host-context=network.
 *
 * Caminho que o SPA não conhece responde 404 (com o SPA, para quem abriu).
 */
class SeoDaPagina
{
    public const LEGAIS = [
        'termos-de-uso' => ['Termos de uso', 'Termos de uso da plataforma Navalha, da AW Code, para barbearias, profissionais e clientes.'],
        'politica-de-privacidade' => ['Política de privacidade', 'Como a plataforma Navalha, da AW Code, trata os dados pessoais de barbearias, equipes e clientes.'],
        'exclusao-de-dados' => ['Exclusão de dados', 'Como pedir a exclusão da sua conta e dos dados pessoais no Navalha.'],
    ];

    private const DIAS_SCHEMA = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

    public function __construct(
        private readonly TenantHostResolver $hosts,
        private readonly SiteDaRede $redes,
    ) {}

    public function para(Request $request): PaginaSeo
    {
        $host = $request->getHost();
        $caminho = trim($request->path(), '/');

        return match ($this->hosts->context($host)) {
            HostContext::Corporate => $this->institucional($caminho),
            HostContext::Platform => PaginaSeo::privada('Navalha — Administração', RotasDoSpa::conhece($caminho) ? 200 : 404),
            HostContext::Tenant => $this->siteDaRede($host, $caminho) ?? $this->barbearia($request, $caminho),
        };
    }

    /** https://<domínio-base>, sempre sem www. */
    public static function urlInstitucional(string $caminho = ''): string
    {
        $esquema = config('tenant.https', true) ? 'https' : 'http';

        return rtrim($esquema.'://'.config('tenant.domain'), '/').($caminho === '' ? '/' : '/'.ltrim($caminho, '/'));
    }

    // -- Site institucional ------------------------------------------------------

    private function institucional(string $caminho): PaginaSeo
    {
        if (! RotasDoSpa::conheceNoInstitucional($caminho)) {
            return PaginaSeo::privada('Página não encontrada | Navalha', 404);
        }
        if (isset(self::LEGAIS[$caminho])) {
            [$titulo, $descricao] = self::LEGAIS[$caminho];

            return new PaginaSeo("{$titulo} | Navalha", $descricao, self::urlInstitucional($caminho), true, 200, 'Navalha', $this->imagem(self::urlInstitucional()));
        }
        if ($caminho !== '') {
            return PaginaSeo::privada('Navalha');
        }

        $landing = ConteudoDaLanding::dados();
        $planos = $this->planosDaPlataforma();
        $url = self::urlInstitucional();

        return new PaginaSeo(
            titulo: $landing['titulo'],
            descricao: $landing['descricao'],
            canonica: $url,
            indexavel: true,
            siteNome: $landing['produto'],
            imagem: $this->imagem($url),
            jsonLd: DadosEstruturados::daLanding($landing, $planos, $url, (string) config('seo.contato_email')),
            conteudo: view('seo.landing', [
                'landing' => $landing,
                'planos' => $planos,
                'cadastro' => app(TenantUrlGenerator::class)->platform('/cadastrar-barbearia'),
                'entrar' => app(TenantUrlGenerator::class)->platform('/entrar'),
                'email' => (string) config('seo.contato_email'),
            ])->render(),
            verificacoes: array_filter([
                'google-site-verification' => config('seo.google_site_verification'),
                'msvalidate.01' => config('seo.bing_site_verification'),
            ]),
        );
    }

    /**
     * Planos da plataforma que aparecem na landing (os mesmos de /api/onboarding/plans).
     *
     * @return list<array{nome: string, preco: ?float, sobConsulta: bool, intervalo: string, testeDias: int, recursos: list<string>}>
     */
    public function planosDaPlataforma(): array
    {
        return Cache::remember('seo:planos-plataforma', config('seo.cache_segundos'), function () {
            $rotulos = ConteudoDaLanding::dados()['recursosDoPlano'];

            return SaasPlan::where('ativo', true)->orderBy('price_on_request')->orderBy('preco')->get()
                ->map(fn (SaasPlan $p) => [
                    'nome' => (string) $p->nome,
                    'preco' => $p->price_on_request ? null : (float) $p->preco,
                    'sobConsulta' => (bool) $p->price_on_request,
                    'intervalo' => $p->billingInterval()->value,
                    'testeDias' => (int) $p->trial_days,
                    'recursos' => array_values(array_filter(array_map(fn ($f) => $rotulos[$f] ?? null, $p->features ?? []))),
                ])->all();
        });
    }

    // -- Site da rede ------------------------------------------------------------

    /** null = o Host não é de uma rede (segue como barbearia). */
    private function siteDaRede(string $host, string $caminho): ?PaginaSeo
    {
        $rede = $this->redes->organizacaoDoHost($host);
        if ($rede === null) {
            return null;
        }
        if (! $rede->ativa()) {
            return PaginaSeo::privada('Rede indisponível', 404)->noSiteDaRede();
        }

        $nome = (string) $rede->nome;
        // O site da rede é só o diretório: qualquer outro caminho não existe aqui.
        if ($caminho !== '') {
            return PaginaSeo::privada("Página não encontrada | {$nome}", 404, $nome)->noSiteDaRede();
        }

        $unidades = $this->redes->unidades($rede);
        $disponiveis = array_values(array_filter($unidades, fn ($u) => $u['situacao'] === SiteDaRede::DISPONIVEL));
        $url = $this->redes->url($rede);
        $descricao = $disponiveis === []
            ? "Conheça as unidades da {$nome}."
            : 'Escolha uma unidade da '.$nome.' para ver serviços, horários e agendar: '.implode(', ', array_column($disponiveis, 'nome')).'.';

        return (new PaginaSeo(
            titulo: "{$nome} – Unidades",
            descricao: Str::limit($descricao, 300),
            canonica: $url,
            // Sem unidade disponível não há o que mostrar na busca ainda.
            indexavel: $disponiveis !== [],
            siteNome: $nome,
            imagem: $this->imagem($url),
            jsonLd: DadosEstruturados::daRede($nome, $url, $disponiveis),
            conteudo: view('seo.rede', ['nome' => $nome, 'unidades' => $unidades])->render(),
        ))->noSiteDaRede();
    }

    // -- Site da barbearia -------------------------------------------------------

    private function barbearia(Request $request, string $caminho): PaginaSeo
    {
        $resolucao = $this->hosts->resolve($request->getHost());
        if (! $resolucao->ok()) {
            return PaginaSeo::privada('Barbearia não encontrada', $resolucao->status);
        }
        $tenant = $resolucao->tenant;
        $nome = (string) $tenant->nome;

        if (! RotasDoSpa::conhece($caminho) || str_starts_with($caminho, 'platform')) {
            return PaginaSeo::privada($nome, 404, $nome);
        }
        if (isset(self::LEGAIS[$caminho])) {
            [$titulo, $descricao] = self::LEGAIS[$caminho];

            // O texto legal é o mesmo para todas as barbearias: a canônica é a do site institucional.
            return new PaginaSeo("{$titulo} | Navalha", $descricao, self::urlInstitucional($caminho), true, 200, 'Navalha');
        }
        if (! in_array($caminho, ['', 'servicos', 'planos'], true)) {
            return PaginaSeo::privada($nome, 200, $nome);
        }

        $dados = $this->dadosDaBarbearia($tenant);
        // "Em preparação": sem serviço, profissional ou horário ainda não vai para a busca.
        if (! $dados['pronto'] || ($caminho === 'planos' && $dados['planos'] === [])) {
            return PaginaSeo::privada($nome, 200, $nome);
        }

        $base = $request->getSchemeAndHttpHost();
        $url = $base.($caminho === '' ? '/' : '/'.$caminho);
        [$titulo, $descricao] = match ($caminho) {
            '' => [TextosDaBarbearia::tituloDaVitrine($dados), TextosDaBarbearia::descricaoDaVitrine($dados)],
            'servicos' => [TextosDaBarbearia::tituloDosServicos($nome), TextosDaBarbearia::descricaoDosServicos($dados)],
            'planos' => [TextosDaBarbearia::tituloDosPlanos($nome), TextosDaBarbearia::descricaoDosPlanos($dados)],
        };

        return new PaginaSeo(
            titulo: $titulo,
            descricao: $descricao,
            canonica: $url,
            indexavel: true,
            siteNome: $nome,
            imagem: $this->imagem($base),
            jsonLd: DadosEstruturados::daBarbearia($dados, $base, $caminho),
            conteudo: view('seo.barbearia', ['d' => $dados, 'pagina' => $caminho])->render(),
        );
    }

    /**
     * Tudo o que o site público da barbearia mostra, em cache curto (a página
     * pública não deve consultar o banco a cada visita).
     *
     * @return array<string, mixed>
     */
    public function dadosDaBarbearia(Tenant $tenant): array
    {
        return Cache::remember("seo:barbearia:{$tenant->id}", config('seo.cache_segundos'), function () use ($tenant) {
            return app(CurrentTenant::class)->run($tenant, function () use ($tenant) {
                $servicos = Servico::where('ativo', true)->orderBy('created_at')->get();
                $partes = $tenant->enderecoEstruturado();
                $whatsapp = PhoneNumber::normalize($tenant->whatsapp);

                return [
                    'nome' => (string) $tenant->nome,
                    'pronto' => TenantReadinessService::for($tenant)->isBookingReady(),
                    'endereco' => filled($tenant->endereco) ? (string) $tenant->endereco : null,
                    'partes' => $partes === null ? null : [...$partes, 'cep' => Endereco::formatarCep((string) $partes['cep'])],
                    'geo' => $tenant->latitude !== null && $tenant->longitude !== null
                        ? ['lat' => (float) $tenant->latitude, 'lng' => (float) $tenant->longitude] : null,
                    'telefone' => $whatsapp === null ? null : '+'.$whatsapp,
                    'whatsappExibido' => $whatsapp === null ? null : PhoneNumber::format($tenant->whatsapp),
                    'horarios' => $this->horarios($tenant),
                    'servicos' => $servicos->map(fn (Servico $s) => [
                        'nome' => (string) $s->nome,
                        'preco' => (float) $s->preco,
                        'duracaoMin' => (int) $s->duracao_min,
                    ])->all(),
                    'servicosAtualizadosEm' => $servicos->max('updated_at')?->toAtomString(),
                    'profissionais' => Barbeiro::where('ativo', true)->orderBy('nome')->pluck('nome')->map(fn ($n) => (string) $n)->all(),
                    'planos' => MembershipManager::vendaAberta($tenant)
                        ? Plano::where('ativo', true)->orderBy('preco_mensal')->get()->map(fn (Plano $p) => [
                            'nome' => (string) $p->nome,
                            'preco' => (float) $p->preco_mensal,
                            'ciclo' => (string) ($p->ciclo ?: 'mensal'),
                            'beneficios' => filled($p->beneficios_extras) ? (string) $p->beneficios_extras : null,
                        ])->all()
                        : [],
                ];
            });
        });
    }

    /** @return list<array{dia: string, schema: string, abre: string, fecha: string}> */
    private function horarios(Tenant $tenant): array
    {
        $dias = is_array($tenant->horarios) && count($tenant->horarios) === 7 ? $tenant->horarios : [];
        $abertos = [];
        foreach ($dias as $i => $dia) {
            if (! ($dia['aberto'] ?? false)) {
                continue;
            }
            $abertos[] = [
                'dia' => Expediente::DIAS_CURTOS[$i],
                'schema' => self::DIAS_SCHEMA[$i],
                'abre' => self::hora((int) $dia['inicioMin']),
                'fecha' => self::hora(min((int) $dia['fimMin'], 1439)),
            ];
        }

        return $abertos;
    }

    private static function hora(int $minutos): string
    {
        return sprintf('%02d:%02d', intdiv($minutos, 60), $minutos % 60);
    }

    private function imagem(string $base): string
    {
        return rtrim(Str::before($base, '?'), '/').config('seo.imagem');
    }
}
