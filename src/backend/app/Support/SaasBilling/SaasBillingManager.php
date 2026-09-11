<?php

namespace App\Support\SaasBilling;

use App\Enums\BillingInterval;
use App\Enums\SaasSubscriptionStatus;
use App\Events\SaasPlanChanged;
use App\Events\SaasSubscriptionActivated;
use App\Events\SaasSubscriptionCancelled;
use App\Events\SaasSubscriptionCreated;
use App\Events\SaasSubscriptionSuspended;
use App\Models\SaasBillingProfile;
use App\Models\SaasInvoice;
use App\Models\SaasPlan;
use App\Models\SaasSubscription;
use App\Models\Tenant;
use App\Support\SaasBilling\Contracts\SaasBillingProvider;
use App\Support\SaasBilling\Providers\AsaasSaasBillingProvider;
use Illuminate\Database\QueryException;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;

/**
 * Serviço central do billing SaaS (plataforma → tenant). Único lugar que decide
 * provider e aplica as regras de assinatura (criar, trocar plano, cancelar,
 * trial, suspender). Persiste o customer da plataforma (SaasBillingProfile) para
 * não recriá-lo a cada mês. NÃO toca em `payments`/`payment_accounts`.
 */
class SaasBillingManager
{
    /** Estados que ocupam a "vaga" de assinatura vigente do tenant. */
    private const VIGENTES = ['trialing', 'active', 'past_due', 'incomplete'];

    public function assinaturaVigente(Tenant $tenant): ?SaasSubscription
    {
        return SaasSubscription::where('tenant_id', $tenant->id)
            ->whereIn('status', self::VIGENTES)
            ->first();
    }

    /** Cria a assinatura do tenant. Garante no máximo uma vigente. */
    public function subscribe(Tenant $tenant, SaasPlan $plan, string $actorType = 'system', ?string $actorId = null): SaasSubscription
    {
        if ($this->assinaturaVigente($tenant)) {
            throw new \RuntimeException('Tenant já possui uma assinatura SaaS vigente.');
        }

        $sub = DB::transaction(fn () => $this->startInitialSubscription($tenant, $plan, $actorType, $actorId));

        event(new SaasSubscriptionCreated($tenant->id, $sub->id));

        // Plano pago → cria a assinatura recorrente no Asaas AGORA (contratar =
        // criar a assinatura). Se houver trial, a 1ª cobrança é agendada para o
        // FIM do trial (nextDueDate = trial_ends_at) — sem cobrança imediata. A
        // assinatura local NÃO vira `active` aqui: só quando a 1ª fatura é paga
        // (webhook/reconciliação). Chamada FORA da transação (é HTTP).
        if ((float) $plan->preco > 0) {
            $this->ensureRemoteSubscription($tenant, $plan, $sub);
        }

        return $sub->fresh();
    }

    /**
     * Cria SOMENTE a assinatura LOCAL (sem chamada externa) — fonte única do
     * estado inicial, reutilizada pelo provisionamento (onboarding/painel) DENTRO
     * da transação atômica. Trial via SaasPlan.trial_days; plano pago sem trial
     * recebe um trial de fallback (config) para o dono entrar sem cobrança
     * imediata; plano grátis → active.
     */
    public function startInitialSubscription(Tenant $tenant, SaasPlan $plan, string $actorType = 'system', ?string $actorId = null): SaasSubscription
    {
        $agora = now();
        $trialDias = $plan->trial_days > 0
            ? $plan->trial_days
            : ((float) $plan->preco > 0 ? (int) config('onboarding.fallback_trial_days', 7) : 0);
        $trial = $trialDias > 0;
        $fimTrial = $trial ? $agora->copy()->addDays($trialDias) : null;

        $sub = SaasSubscription::create([
            'tenant_id' => $tenant->id,
            'saas_plan_id' => $plan->id,
            'provider' => config('saas_billing.provider'),
            'status' => $trial ? SaasSubscriptionStatus::Trialing : SaasSubscriptionStatus::Active,
            'starts_at' => $agora,
            'trial_ends_at' => $fimTrial,
            'current_period_start' => $agora,
            'current_period_end' => $trial ? $fimTrial : $plan->billingInterval()->advance($agora),
        ]);

        SaasAudit::log('subscription_created', $tenant->id, $sub->id, ['plan' => $plan->id], $actorType, $actorId);
        if ($trial) {
            SaasAudit::log('trial_started', $tenant->id, $sub->id, ['days' => $trialDias], $actorType, $actorId);
        }

        return $sub;
    }

    /**
     * Troca de plano — política SIMPLES: vale no PRÓXIMO ciclo (novo preço), sem
     * pró-rata; upgrade e downgrade seguem a mesma regra. Nunca apaga dados.
     *
     * Consistência local↔remoto (remote-first): atualiza a assinatura no provider
     * PRIMEIRO; só então grava o novo plano local. O valor vem SEMPRE do
     * SaasPlan (nunca do frontend). Se o provider recusar, nada muda localmente e
     * o evento NÃO é emitido. Se o remoto for atualizado mas o local falhar,
     * registra `subscription_plan_desync` para reconciliação (não esconde a
     * inconsistência).
     */
    public function changePlan(Tenant $tenant, SaasPlan $novoPlano, string $actorType = 'system', ?string $actorId = null): SaasSubscription
    {
        $sub = $this->assinaturaVigente($tenant);
        if (! $sub) {
            throw new \RuntimeException('Tenant não possui assinatura vigente para trocar de plano.');
        }

        $anterior = $sub->saas_plan_id;
        if ($anterior === $novoPlano->id) {
            // Um trial concedido administrativamente já pode estar no plano pago,
            // mas ainda sem recorrência remota. Repetir a contratação do mesmo
            // plano deve completar/reparar essa etapa de forma idempotente.
            if (! $sub->provider_subscription_id && (float) $novoPlano->preco > 0) {
                $this->ensureRemoteSubscription($tenant, $novoPlano, $sub);
            }

            return $sub->fresh();
        }

        // 1) Provider primeiro (quando há assinatura remota). Valor do plano.
        if ($sub->provider_subscription_id) {
            $resultado = $this->provider()->updateSubscription(
                $sub->provider_subscription_id,
                (int) round(((float) $novoPlano->preco) * 100),
                $novoPlano->billingInterval()->asaasCycle(),
            );

            if (! $resultado->success) {
                SaasAudit::log('plan_change_failed', $tenant->id, $sub->id, ['to' => $novoPlano->id, 'code' => $resultado->errorCode], $actorType, $actorId);
                throw new \RuntimeException('Falha ao atualizar o plano no provider: '.($resultado->errorCode ?? 'desconhecido'));
            }
        }

        // 2) Local só após confirmação remota.
        try {
            $sub->update(['saas_plan_id' => $novoPlano->id]);
        } catch (\Throwable $e) {
            // Remoto atualizado + local falhou → registra para reconciliação.
            SaasAudit::log('subscription_plan_desync', $tenant->id, $sub->id, [
                'from' => $anterior, 'to' => $novoPlano->id, 'remote_updated' => true,
            ], $actorType, $actorId);
            throw $e;
        }

        // Conversão de trial/grátis local para plano pago: ainda não existe uma
        // assinatura no provider, então a cria agora com o vencimento no fim do
        // trial vigente. A operação é idempotente e reaproveita uma remota que
        // já exista com o mesmo externalReference.
        if (! $sub->provider_subscription_id && (float) $novoPlano->preco > 0) {
            $this->ensureRemoteSubscription($tenant, $novoPlano, $sub);
        }

        // 3) Auditoria e evento só na mudança efetivamente aceita.
        SaasAudit::log('plan_changed', $tenant->id, $sub->id, [
            'from' => $anterior, 'to' => $novoPlano->id, 'effective_at' => 'next_cycle',
        ], $actorType, $actorId);
        event(new SaasPlanChanged($tenant->id, $sub->id, $anterior, $novoPlano->id));

        return $sub->fresh();
    }

    /**
     * Reconciliação de plano: detecta divergência entre o valor remoto e o do
     * plano local (fonte da verdade) e, se houver, re-aplica no provider
     * (compensação) — reutilizando o mesmo provider/auditoria, sem infra nova.
     * Falha de CONSULTA não decide nada. Retorna true se tratou uma divergência.
     */
    public function reconcilePlan(SaasSubscription $sub): bool
    {
        if (! $sub->provider_subscription_id) {
            return false;
        }

        $plan = SaasPlan::find($sub->saas_plan_id);
        if (! $plan) {
            return false;
        }

        $remoto = $this->provider()->getSubscription($sub->provider_subscription_id);
        if (! $remoto->success) {
            return false; // não trata divergência sem conseguir consultar
        }

        $remotoCents = (int) round(((float) ($remoto->data['value'] ?? 0)) * 100);
        $localCents = (int) round(((float) $plan->preco) * 100);
        if ($remotoCents === $localCents) {
            return false; // em sincronia
        }

        SaasAudit::log('subscription_out_of_sync', $sub->tenant_id, $sub->id, [
            'remote_value' => $remoto->data['value'] ?? null, 'expected' => $plan->preco,
        ]);

        // Local é a fonte da verdade do plano → re-aplica no remoto.
        $this->provider()->updateSubscription($sub->provider_subscription_id, $localCents, $plan->billingInterval()->asaasCycle());

        return true;
    }

    /**
     * Cancela a RENOVAÇÃO: registra cancelled_at e mantém acesso até o fim do
     * período (o Gate libera enquanto current_period_end for futuro). Preserva
     * histórico. Interrompe a cobrança recorrente no provider.
     */
    public function cancel(Tenant $tenant, string $actorType = 'system', ?string $actorId = null): SaasSubscription
    {
        $sub = $this->assinaturaVigente($tenant);
        if (! $sub) {
            throw new \RuntimeException('Tenant não possui assinatura vigente para cancelar.');
        }

        $sub->update(['status' => SaasSubscriptionStatus::Canceled, 'cancelled_at' => now()]);
        SaasAudit::log('subscription_cancelled', $tenant->id, $sub->id, [], $actorType, $actorId);
        event(new SaasSubscriptionCancelled($tenant->id, $sub->id));

        if ($sub->provider_subscription_id) {
            $this->provider()->cancelSubscription($sub->provider_subscription_id);
        }

        return $sub->fresh();
    }

    /** Ação ADMIN: suspende o acesso (restrição, sem apagar dados). */
    public function suspend(Tenant $tenant, string $actorType = 'platform_admin', ?string $actorId = null): SaasSubscription
    {
        $sub = $this->assinaturaVigente($tenant) ?? $tenant->currentSaasSubscription();
        if (! $sub) {
            throw new \RuntimeException('Tenant não possui assinatura para suspender.');
        }

        $sub->update(['status' => SaasSubscriptionStatus::Suspended]);
        SaasAudit::log('subscription_suspended', $tenant->id, $sub->id, [], $actorType, $actorId);
        event(new SaasSubscriptionSuspended($tenant->id, $sub->id));

        return $sub->fresh();
    }

    /** Ação ADMIN: reativa a assinatura e estende o período se necessário. */
    public function reactivate(Tenant $tenant, string $actorType = 'platform_admin', ?string $actorId = null): SaasSubscription
    {
        $sub = $tenant->currentSaasSubscription();
        if (! $sub) {
            throw new \RuntimeException('Tenant não possui assinatura para reativar.');
        }

        $plan = SaasPlan::find($sub->saas_plan_id);
        $base = ($sub->current_period_end && $sub->current_period_end->isFuture()) ? $sub->current_period_end : now();

        $sub->update([
            'status' => SaasSubscriptionStatus::Active,
            'current_period_start' => $base,
            'current_period_end' => ($plan?->billingInterval() ?? BillingInterval::Monthly)->advance($base),
            'grace_period_ends_at' => null,
        ]);
        SaasAudit::log('subscription_activated', $tenant->id, $sub->id, ['by' => 'admin'], $actorType, $actorId);
        event(new SaasSubscriptionActivated($tenant->id, $sub->id));

        return $sub->fresh();
    }

    /** Ação ADMIN: concede/estende trial. */
    public function grantTrial(Tenant $tenant, SaasPlan $plan, int $dias, string $actorType = 'platform_admin', ?string $actorId = null): SaasSubscription
    {
        $sub = $this->assinaturaVigente($tenant);

        if ($sub) {
            $base = ($sub->trial_ends_at && $sub->trial_ends_at->isFuture()) ? $sub->trial_ends_at : now();
            $fim = $base->copy()->addDays($dias);
            $sub->update([
                'status' => SaasSubscriptionStatus::Trialing,
                'trial_ends_at' => $fim,
                'current_period_end' => $fim,
                'grace_period_ends_at' => null,
            ]);
            SaasAudit::log('trial_extended', $tenant->id, $sub->id, ['days' => $dias], $actorType, $actorId);

            return $sub->fresh();
        }

        $agora = now();
        $fim = $agora->copy()->addDays($dias);
        $sub = SaasSubscription::create([
            'tenant_id' => $tenant->id, 'saas_plan_id' => $plan->id, 'provider' => config('saas_billing.provider'),
            'status' => SaasSubscriptionStatus::Trialing, 'starts_at' => $agora, 'trial_ends_at' => $fim,
            'current_period_start' => $agora, 'current_period_end' => $fim,
        ]);
        SaasAudit::log('trial_started', $tenant->id, $sub->id, ['days' => $dias, 'by' => 'admin'], $actorType, $actorId);
        event(new SaasSubscriptionCreated($tenant->id, $sub->id));

        return $sub->fresh();
    }

    /** Consulta o status de uma fatura no provider (reconciliação). */
    public function providerInvoiceStatus(SaasInvoice $invoice): SaasBillingResult
    {
        return $this->provider()->getPayment((string) $invoice->provider_payment_id);
    }

    /* ------------------------------------------------------------------ */

    /**
     * Cria (ou reaproveita) a assinatura recorrente no provider para uma
     * assinatura local. IDEMPOTENTE e seguro a concorrência:
     *  - já tem provider_subscription_id → no-op;
     *  - lock (Cache) serializa contratações concorrentes do mesmo contrato;
     *  - antes de criar, procura no provider por externalReference (o id da
     *    SaasSubscription) — evita duplicar a remota em retry/timeout/crash;
     *  - REMOTE-FIRST: cria no provider e só então persiste o id local; se o
     *    persist local falhar após o remoto criado, registra
     *    `subscription_activation_desync` (sem fingir rollback remoto).
     * NÃO ativa a assinatura local — isso segue o pagamento (webhook/reconciliação).
     */
    public function ensureRemoteSubscription(Tenant $tenant, SaasPlan $plan, SaasSubscription $sub): void
    {
        if ((float) $plan->preco <= 0) {
            return; // plano grátis não cobra
        }

        $lock = Cache::lock('saas-remote-subscription:'.$sub->id, 30);
        if (! $lock->get()) {
            return; // outra requisição já está criando — evita duplicar (concorrência)
        }

        try {
            $sub->refresh();
            $provider = $this->provider();

            if ($sub->provider_subscription_id) {
                $remota = $provider->getSubscription($sub->provider_subscription_id);
                if ($remota->success && strtoupper((string) $remota->status) === 'ACTIVE') {
                    return; // vínculo confirmado no provider
                }

                // Indisponibilidade/erro transitório não autoriza criar uma segunda
                // assinatura. Só reparamos quando o provider confirma que o id não
                // existe mais ou que a assinatura remota deixou de estar ativa.
                if (! $remota->success && ! $this->providerSubscriptionNotFound($remota)) {
                    SaasAudit::log('remote_subscription_check_failed', $tenant->id, $sub->id, [
                        'provider_subscription_id' => $sub->provider_subscription_id,
                        'code' => $remota->errorCode,
                    ]);

                    return;
                }

                SaasAudit::log('remote_subscription_stale_detected', $tenant->id, $sub->id, [
                    'provider_subscription_id' => $sub->provider_subscription_id,
                    'remote_status' => $remota->status,
                    'code' => $remota->errorCode,
                ]);
                $sub->update(['provider_subscription_id' => null]);
            }

            $customerId = $this->resolveCustomer($tenant, $provider);

            // Idempotência contra retry/crash: reaproveita a remota já existente,
            // MAS só se ainda estiver viva no provider (ACTIVE, não cancelada).
            $existente = $provider->findSubscriptionByExternalReference($sub->id);
            $reutilizavel = $existente->success && ($existente->data['reusable'] ?? false);
            $subscriptionId = $reutilizavel ? $existente->id : null;
            $reaproveitada = $reutilizavel;

            // Achou uma remota, mas cancelada/inativa → NÃO ressuscita: audita e recria.
            if ($existente->success && ! $reutilizavel && ($existente->data['found'] ?? false)) {
                SaasAudit::log('remote_subscription_stale_ignored', $tenant->id, $sub->id, [
                    'stale_provider_subscription_id' => $existente->id,
                    'remote_status' => $existente->status,
                    'deleted' => $existente->data['deleted'] ?? null,
                ]);
            }

            if (! $subscriptionId) {
                $resultado = $provider->createSubscription(new SaasSubscriptionRequest(
                    customerId: $customerId,
                    amountCents: (int) round(((float) $plan->preco) * 100),
                    cycle: $plan->billingInterval()->asaasCycle(),
                    nextDueDate: $this->remoteSubscriptionNextDueDate($sub),
                    billingType: 'PIX',
                    description: "Assinatura {$plan->nome} — {$tenant->nome}",
                    externalReference: $sub->id,
                ));

                if (! $resultado->success) {
                    // Não derruba a assinatura local; fica para retry/reconciliação.
                    SaasAudit::log('remote_subscription_creation_failed', $tenant->id, $sub->id, ['code' => $resultado->errorCode]);

                    return;
                }
                $subscriptionId = $resultado->id;
            }

            try {
                $sub->update([
                    'provider' => config('saas_billing.provider'),
                    'provider_customer_id' => $customerId,
                    'provider_subscription_id' => $subscriptionId,
                ]);
            } catch (\Throwable $e) {
                // Remoto criado + local falhou → registra desync p/ reconciliação.
                SaasAudit::log('subscription_activation_desync', $tenant->id, $sub->id, [
                    'provider_subscription_id' => $subscriptionId,
                    'provider_customer_id' => $customerId,
                ]);
                throw $e;
            }

            SaasAudit::log('remote_subscription_created', $tenant->id, $sub->id, [
                'provider_subscription_id' => $subscriptionId,
                'reused' => $reaproveitada,
            ]);
        } finally {
            $lock->release();
        }
    }

    private function providerSubscriptionNotFound(SaasBillingResult $result): bool
    {
        return in_array(strtolower((string) $result->errorCode), [
            '404',
            'not_found',
            'resource_not_found',
        ], true);
    }

    /**
     * Trial futuro vence no fim do trial. Ao reparar uma assinatura ativa cujo
     * id remoto desapareceu, preserva o período já concedido e agenda a próxima
     * cobrança para current_period_end. Datas antigas nunca voltam ao provider.
     */
    private function remoteSubscriptionNextDueDate(SaasSubscription $sub): string
    {
        $hoje = now()->startOfDay();

        foreach ([$sub->trial_ends_at, $sub->current_period_end] as $candidate) {
            if ($candidate && $candidate->copy()->startOfDay()->greaterThanOrEqualTo($hoje)) {
                return $candidate->toDateString();
            }
        }

        return $hoje->toDateString();
    }

    /**
     * Reconciliação de assinatura RECORRENTE (recupera webhook de CRIAÇÃO de
     * cobrança perdido): puxa as cobranças da assinatura no provider e registra
     * localmente as que faltam, reutilizando o MESMO registrar/synchronizer.
     * Falha de consulta não decide nada. Retorna quantas invoices novas criou.
     */
    public function reconcileSubscriptionInvoices(SaasSubscription $sub, SaasInvoiceRegistrar $registrar, SaasSubscriptionSynchronizer $synchronizer): int
    {
        if (! $sub->provider_subscription_id) {
            return 0;
        }

        $resultado = $this->provider()->listSubscriptionPayments($sub->provider_subscription_id);
        if (! $resultado->success) {
            return 0;
        }

        $novas = 0;
        foreach (($resultado->data['payments'] ?? []) as $pagamento) {
            $paymentId = data_get($pagamento, 'id');
            if (! $paymentId) {
                continue;
            }

            $jaExistia = SaasInvoice::where('provider', 'asaas')->where('provider_payment_id', $paymentId)->exists();
            $invoice = $registrar->upsertPendente($sub, (string) $paymentId, (float) data_get($pagamento, 'value', 0), data_get($pagamento, 'dueDate'));
            if (! $jaExistia) {
                $novas++;
            }

            $novo = AsaasSaasStatusMapper::fromStatus((string) data_get($pagamento, 'status'));
            if ($novo !== null) {
                $synchronizer->syncInvoice($invoice->id, $novo);
            }
        }

        return $novas;
    }

    /** Reutiliza o customer da plataforma; cria e persiste só se faltar. */
    private function resolveCustomer(Tenant $tenant, SaasBillingProvider $provider): string
    {
        $provName = config('saas_billing.provider');

        $profile = SaasBillingProfile::where('tenant_id', $tenant->id)->where('provider', $provName)->first();
        if ($profile) {
            return $profile->provider_customer_id;
        }

        $resultado = $provider->createCustomer(new SaasBillingCustomer(
            name: (string) $tenant->nome,
            cpfCnpj: $tenant->cnpj,
            phone: $tenant->whatsapp,
            externalReference: $tenant->id,
        ));
        if (! $resultado->success || ! $resultado->id) {
            throw new \RuntimeException('Falha ao criar customer de billing: '.($resultado->errorCode ?? 'desconhecido'));
        }

        try {
            return SaasBillingProfile::create([
                'tenant_id' => $tenant->id, 'provider' => $provName, 'provider_customer_id' => $resultado->id,
            ])->provider_customer_id;
        } catch (QueryException $e) {
            return SaasBillingProfile::where('tenant_id', $tenant->id)->where('provider', $provName)->first()?->provider_customer_id
                ?? $resultado->id;
        }
    }

    private function provider(): SaasBillingProvider
    {
        return match (config('saas_billing.provider', 'asaas')) {
            'asaas' => app(AsaasSaasBillingProvider::class),
            default => throw new \InvalidArgumentException('Provider de billing SaaS não suportado.'),
        };
    }
}
