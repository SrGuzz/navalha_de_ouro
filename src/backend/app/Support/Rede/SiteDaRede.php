<?php

namespace App\Support\Rede;

use App\Enums\DomainProvisioningStatus;
use App\Enums\TenantStatus;
use App\Models\Organization;
use App\Models\Tenant;
use App\Support\SaasBilling\SubscriptionGate;
use App\Support\Tenant\HostContext;
use App\Support\Tenant\TenantHostResolver;
use App\Support\Tenant\TenantReadinessService;
use App\Support\TenantUrlGenerator;

/**
 * Site público da rede: <slug-da-rede>.<domínio-base> mostra a rede e leva aos
 * endereços das unidades. É só um diretório — não define tenant, não dá login
 * nem acesso às APIs das unidades (cada uma segue com o próprio subdomínio).
 *
 * Host de rede (regra estrita, sem fallback):
 *  - o Host real da requisição (nunca X-Forwarded-Host nem query string) é
 *    exatamente UM rótulo sob config('tenant.domain');
 *  - não é o domínio-base, www nem o host da plataforma;
 *  - o rótulo é o slug de uma organização e nenhuma barbearia usa esse
 *    subdomínio (o namespace é o mesmo; num conflito legado, a barbearia vence);
 *  - localhost/IP nunca é rede (o subdomínio local do dev é só de tenant).
 *
 * Unidades mostradas (lidas a cada pedido, sem cache, para que suspensão,
 * retirada da rede, rede desativada ou atraso da matriz valham na hora):
 *  - sistema, suspensa, cancelada ou bloqueada pelo SubscriptionGate (o mesmo
 *    gate do CheckTenantSubscription: o site dela não abriria) → oculta;
 *  - ativa e pronta para agendamento (TenantReadinessService) → disponível;
 *  - ativa ainda sem serviço/profissional/horário → em breve;
 *  - inativa → em breve SÓ com provisionamento de domínio pendente ou com
 *    falha (status ≠ active): o app só deixa a barbearia inativa no cadastro e
 *    no reprovisionamento. Inativa sem provisionamento, ou com domínio já ativo
 *    (ajuste manual), é tratada como desativada → oculta.
 */
class SiteDaRede
{
    public const DISPONIVEL = 'disponivel';

    public const EM_BREVE = 'em_breve';

    public function __construct(
        private readonly TenantHostResolver $hosts,
        private readonly TenantUrlGenerator $urls,
    ) {}

    /** Organização (ativa ou desativada) cujo site é este Host, ou null. */
    public function organizacaoDoHost(string $host): ?Organization
    {
        $slug = $this->slugDoHost($host);
        if ($slug === null || Tenant::where('subdomain', $slug)->exists()) {
            return null;
        }

        return Organization::where('slug', $slug)->first();
    }

    /** Organização ATIVA do Host (a que serve o diretório), ou null. */
    public function redeAtivaDoHost(string $host): ?Organization
    {
        $rede = $this->organizacaoDoHost($host);

        return $rede !== null && $rede->ativa() ? $rede : null;
    }

    /** Endereço canônico do site da rede (sempre pelo domínio configurado). */
    public function url(Organization $rede): string
    {
        $esquema = config('tenant.https', true) ? 'https' : 'http';

        return $esquema.'://'.$rede->slug.'.'.config('tenant.domain').'/';
    }

    /**
     * Unidades públicas da rede: disponíveis primeiro, depois as em breve, cada
     * grupo por nome. Só dados públicos — nada de cobrança, equipe ou status.
     *
     * @return list<array{id: string, nome: string, endereco: ?string, situacao: string, url: ?string}>
     */
    public function unidades(Organization $rede): array
    {
        // Tenant não tem TenantScope: o filtro é a rede vinda do Host.
        $unidades = Tenant::query()
            ->with('domainProvisioning')
            ->where('organization_id', $rede->id)
            ->where('is_system', false)
            ->whereIn('status', [TenantStatus::Active, TenantStatus::Inactive])
            ->orderBy('nome')
            ->get();

        $lista = [];
        foreach ($unidades as $unidade) {
            $situacao = $this->situacao($unidade);
            if ($situacao === null) {
                continue;
            }
            $lista[] = [
                'id' => (string) $unidade->subdomain,
                'nome' => (string) $unidade->nome,
                'endereco' => filled($unidade->endereco) ? (string) $unidade->endereco : null,
                'situacao' => $situacao,
                'url' => $situacao === self::DISPONIVEL ? $this->urls->frontend($unidade, '/') : null,
            ];
        }

        usort($lista, fn ($a, $b) => ($a['situacao'] === self::DISPONIVEL ? 0 : 1) <=> ($b['situacao'] === self::DISPONIVEL ? 0 : 1));

        return $lista;
    }

    private function situacao(Tenant $unidade): ?string
    {
        if ($unidade->status === TenantStatus::Inactive) {
            $provisionamento = $unidade->domainProvisioning;
            if ($provisionamento === null || $provisionamento->status === DomainProvisioningStatus::Active) {
                return null;
            }
        }

        if (! SubscriptionGate::for($unidade)->allowsPlatformAccess()) {
            return null;
        }

        if ($unidade->status !== TenantStatus::Active) {
            return self::EM_BREVE;
        }

        return TenantReadinessService::for($unidade)->isBookingReady() ? self::DISPONIVEL : self::EM_BREVE;
    }

    /** Rótulo único sob o domínio-base, fora de institucional/plataforma. */
    private function slugDoHost(string $host): ?string
    {
        if ($this->hosts->context($host) !== HostContext::Tenant || ! $this->hosts->hasRealSubdomain($host)) {
            return null;
        }

        $host = rtrim(strtolower(trim($host)), '.');
        $base = rtrim(strtolower(trim((string) config('tenant.domain'))), '.');
        $rotulo = substr($host, 0, -(strlen($base) + 1));

        return preg_match('/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/', $rotulo) === 1 ? $rotulo : null;
    }
}
