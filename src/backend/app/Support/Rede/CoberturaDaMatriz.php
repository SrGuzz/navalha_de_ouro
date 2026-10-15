<?php

namespace App\Support\Rede;

use App\Events\SaasSubscriptionCreated;
use App\Models\Organization;
use App\Models\SaasBillingProfile;
use App\Models\SaasPlan;
use App\Models\Tenant;
use App\Support\Platform\PlatformAudit;
use App\Support\SaasBilling\SaasAudit;
use App\Support\SaasBilling\SaasBillingActionException;
use App\Support\SaasBilling\SaasBillingManager;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;

/**
 * A matriz paga a mensalidade da plataforma pelas filiais (ação da AW Code).
 * Unidade coberta usa acesso, recursos e limites do plano da matriz; os limites
 * continuam contados por unidade. O valor da rede é o combinado na assinatura
 * da matriz (a AW Code atualiza ao incluir filial).
 *
 * Concorrência: o lock "saas-plan-change" da unidade (o mesmo da troca de
 * plano e do valor combinado) e, no banco, rede → unidade (a mesma ordem do
 * OrganizationController). Chamadas ao Asaas ficam fora da transação.
 */
class CoberturaDaMatriz
{
    public function __construct(private readonly SaasBillingManager $billing) {}

    /**
     * Passa a unidade para a matriz. A assinatura própria dela, se houver, é
     * encerrada (a recorrência no Asaas é cancelada e as cobranças em aberto
     * dela também). Se o Asaas não confirmar, a cobertura é desfeita.
     */
    public function cobrir(Organization $organization, Tenant $tenant, ?string $ator): Tenant
    {
        return $this->comLock($tenant, function () use ($organization, $tenant, $ator) {
            [$unidade, $matriz, $gerenciadaAntes, $jaCoberta] = DB::transaction(function () use ($organization, $tenant) {
                [$org, $unidade] = $this->travar($organization, $tenant);
                if ($org->primary_tenant_id === $unidade->id) {
                    $this->recusar('A matriz paga a própria assinatura. Escolha uma filial.');
                }
                $matriz = $org->matriz;
                if ($unidade->coberta()) {
                    // Repetir completa um encerramento que ficou pela metade.
                    if ($unidade->saas_billing_owner_id === $matriz?->id && $unidade->currentSaasSubscription()) {
                        return [$unidade, $matriz, $unidade->saas_gerenciado_em, true];
                    }
                    $this->recusar('Esta unidade já é paga pela matriz.');
                }
                if (! $matriz || ! $this->billing->assinaturaVigente($matriz)) {
                    $this->recusar('A matriz precisa ter uma assinatura da plataforma em dia para pagar as filiais.');
                }

                $gerenciadaAntes = $unidade->saas_gerenciado_em;
                $unidade->forceFill([
                    'saas_billing_owner_id' => $matriz->id,
                    'saas_gerenciado_em' => $gerenciadaAntes ?? now(),
                ])->save();

                return [$unidade, $matriz, $gerenciadaAntes, false];
            });

            try {
                $encerrada = $this->billing->encerrarParaCobertura($unidade, $matriz->id, 'platform_admin', $ator);
            } catch (SaasBillingActionException $e) {
                // O Asaas não cancelou a recorrência própria: desfaz a cobertura
                // para a unidade não ficar com duas cobranças valendo.
                DB::transaction(function () use ($unidade, $matriz, $gerenciadaAntes, $jaCoberta) {
                    if ($jaCoberta) {
                        return;
                    }
                    $atual = Tenant::whereKey($unidade->id)->lockForUpdate()->first();
                    if ($atual?->saas_billing_owner_id === $matriz->id) {
                        $atual->forceFill(['saas_billing_owner_id' => null, 'saas_gerenciado_em' => $gerenciadaAntes])->save();
                    }
                });
                $this->recusar($e->getMessage());
            }

            PlatformAudit::log($ator, 'organization_unit_covered', 'tenant', $unidade->id, array_filter([
                'organization' => $organization->id,
                'matriz' => $matriz->id,
                'assinatura_encerrada' => $encerrada?->id,
            ]));
            SaasAudit::log('network_cover_started', $unidade->id, $encerrada?->id, ['matriz' => $matriz->id], 'platform_admin', $ator);

            return $unidade->fresh();
        });
    }

    /**
     * A unidade volta a pagar a própria mensalidade, no plano escolhido pela
     * AW Code na mesma ação. Sem teste grátis: ela já estava em operação (a
     * 1ª mensalidade vence no dia; plano grátis fica ativo).
     */
    public function descobrir(Organization $organization, Tenant $tenant, SaasPlan $plano, ?string $ator): Tenant
    {
        return $this->comLock($tenant, function () use ($organization, $tenant, $plano, $ator) {
            [$unidade, $sub, $matrizId] = DB::transaction(function () use ($organization, $tenant, $plano, $ator) {
                [, $unidade] = $this->travar($organization, $tenant);
                if (! $unidade->coberta()) {
                    $this->recusar('Esta unidade já paga a própria assinatura.');
                }
                if ($unidade->currentSaasSubscription()) {
                    $this->recusar('A unidade ainda tem uma assinatura própria aberta. Repita "Matriz paga esta unidade" para encerrá-la, ou confira na página da barbearia.');
                }
                // Sem CPF/CNPJ o Asaas não emite a cobrança e a unidade ficaria
                // ativa sem pagar.
                $documento = SaasBillingProfile::where('tenant_id', $unidade->id)
                    ->where('provider', config('saas_billing.provider'))->value('billing_cpf_cnpj');
                if ((float) $plano->preco > 0 && ! filled($documento) && ! filled($unidade->cnpj)) {
                    $this->recusar('A unidade ainda não tem CPF/CNPJ de cobrança. Peça ao dono dela para completar os dados em Faturas, ou escolha um plano grátis.');
                }

                $matrizId = $unidade->saas_billing_owner_id;
                $unidade->forceFill(['saas_billing_owner_id' => null])->save();
                $sub = $this->billing->startInitialSubscription($unidade, $plano, 'platform_admin', $ator, semTeste: true);

                return [$unidade, $sub, $matrizId];
            });

            event(new SaasSubscriptionCreated($unidade->id, $sub->id));
            // Plano pago: recorrência no Asaas (fora da transação; falha fica
            // registrada na assinatura e a reconciliação tenta de novo).
            if ((float) $plano->preco > 0) {
                $this->billing->ensureRemoteSubscription($unidade, $plano, $sub);
            }

            PlatformAudit::log($ator, 'organization_unit_uncovered', 'tenant', $unidade->id, [
                'organization' => $organization->id,
                'matriz' => $matrizId,
                'plano' => $plano->id,
            ]);
            SaasAudit::log('network_cover_ended', $unidade->id, $sub->id, ['matriz' => $matrizId, 'plan' => $plano->id], 'platform_admin', $ator);

            return $unidade->fresh();
        });
    }

    /**
     * Trava a rede e a unidade (nessa ordem) e confere que a unidade é dela.
     *
     * @return array{0: Organization, 1: Tenant}
     */
    private function travar(Organization $organization, Tenant $tenant): array
    {
        $org = Organization::whereKey($organization->id)->lockForUpdate()->firstOrFail();
        $unidade = Tenant::whereKey($tenant->id)->lockForUpdate()->firstOrFail();
        if ($unidade->organization_id !== $org->id) {
            abort(404);
        }

        return [$org, $unidade];
    }

    /**
     * @template T
     *
     * @param  callable(): T  $acao
     * @return T
     */
    private function comLock(Tenant $tenant, callable $acao): mixed
    {
        $lock = Cache::lock('saas-plan-change:'.$tenant->id, 120);
        if (! $lock->get()) {
            $this->recusar('Já há uma mudança na cobrança desta barbearia em andamento. Tente de novo em instantes.');
        }

        try {
            return $acao();
        } finally {
            $lock->release();
        }
    }

    private function recusar(string $mensagem): never
    {
        throw ValidationException::withMessages(['cobertura' => $mensagem]);
    }
}
