<?php

namespace App\Support\SaasBilling;

use App\Enums\BillingInterval;
use App\Enums\SaasBillingType;
use App\Enums\SaasInvoiceStatus;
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
use Illuminate\Contracts\Cache\LockTimeoutException;
use Illuminate\Database\QueryException;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;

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
        $this->recusarSeCoberta($tenant);
        if ($this->assinaturaVigente($tenant)) {
            throw new \RuntimeException('Tenant já possui uma assinatura SaaS vigente.');
        }

        $sub = DB::transaction(fn () => $this->startInitialSubscription($tenant, $plan, $actorType, $actorId));

        event(new SaasSubscriptionCreated($tenant->id, $sub->id));

        // Plano pago → garante a assinatura recorrente no Asaas. Sem trial ela é
        // criada agora; com trial fica para o FIM do trial (o Asaas emite a 1ª
        // cobrança no instante em que a assinatura é criada, então criá-la no
        // cadastro geraria a fatura logo no 1º dia). A assinatura local NÃO vira
        // `active` aqui: só quando a 1ª fatura é paga (webhook/reconciliação).
        // Chamada FORA da transação (é HTTP).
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
    public function startInitialSubscription(Tenant $tenant, SaasPlan $plan, string $actorType = 'system', ?string $actorId = null, bool $semTeste = false): SaasSubscription
    {
        $agora = now();
        $pago = (float) $plan->preco > 0;
        // Quem já tem uma barbearia na plataforma não ganha outro teste grátis:
        // a 1ª mensalidade da nova unidade vence no próprio dia do cadastro.
        $trialDias = $semTeste ? 0 : ($plan->trial_days > 0
            ? $plan->trial_days
            : ($pago ? (int) config('onboarding.fallback_trial_days', 7) : 0));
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
            // Sem teste em plano pago: o período (e o 1º vencimento remoto) é hoje;
            // o pagamento confirmado é que estende o período (synchronizer).
            'current_period_end' => $trial ? $fimTrial : ($semTeste && $pago ? $agora : $plan->billingInterval()->advance($agora)),
        ]);

        SaasAudit::log('subscription_created', $tenant->id, $sub->id, ['plan' => $plan->id], $actorType, $actorId);
        if ($semTeste && $pago) {
            SaasAudit::log('trial_skipped_existing_owner', $tenant->id, $sub->id, [], $actorType, $actorId);
        }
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
     *
     * Plano grátis não tem recorrência: ir para ele ENCERRA a assinatura no
     * provider (o Asaas remove junto as cobranças pendentes/vencidas) e passa a
     * valer na hora. Sair do grátis para um pago fora do teste cobra a partir de
     * hoje (o período do grátis não é um período pago).
     */
    public function changePlan(
        Tenant $tenant,
        SaasPlan $novoPlano,
        string $actorType = 'system',
        ?string $actorId = null,
        ?float $precoCombinado = null,
        ?string $motivoPreco = null,
    ): SaasSubscription {
        $this->recusarSeCoberta($tenant);
        $sub = $this->assinaturaVigente($tenant);
        if (! $sub) {
            throw new \RuntimeException('Tenant não possui assinatura vigente para trocar de plano.');
        }
        // Valor combinado: só a AW Code troca o plano (o dono apagaria o valor).
        if ($actorType === 'tenant_owner' && $sub->temPrecoCombinado()) {
            throw new \RuntimeException('Esta barbearia tem valor combinado: a troca de plano é feita pela AW Code.');
        }
        // Matriz que paga filiais: o plano vale para a rede toda.
        if ($actorType === 'tenant_owner' && $this->pagaFiliais($tenant)) {
            throw new \RuntimeException('Esta barbearia paga também unidades da rede: a troca de plano é feita pela AW Code.');
        }
        // Valor combinado é da troca feita pela AW Code; o plano novo sem valor
        // combinado volta ao preço de tabela.
        if ($precoCombinado !== null && (float) $novoPlano->preco <= 0) {
            throw new \RuntimeException('Plano grátis não tem cobrança: não há valor a combinar.');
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

        $planoAnterior = $anterior ? SaasPlan::find($anterior) : null;
        $precoAnterior = $sub->contracted_price !== null ? (float) $sub->contracted_price : null;
        $eraGratis = $planoAnterior === null || (float) $planoAnterior->preco <= 0;
        $viraGratis = (float) $novoPlano->preco <= 0;
        $valorNovo = $precoCombinado ?? (float) $novoPlano->preco;
        // Valor menor: as cobranças já emitidas também baixam (sem mais um mês no valor antigo).
        $baixouValor = ! $eraGratis && ! $viraGratis && $valorNovo < $sub->valorCobrado($planoAnterior);
        $recorrenciaEncerrada = false;

        // 1) Provider primeiro (quando há assinatura remota). Valor do plano.
        if ($sub->provider_subscription_id) {
            $resultado = $viraGratis
                ? $this->provider()->cancelSubscription($sub->provider_subscription_id)
                : $this->provider()->updateSubscription(
                    $sub->provider_subscription_id,
                    (int) round($valorNovo * 100),
                    $novoPlano->billingInterval()->asaasCycle(),
                    atualizarPendentes: $baixouValor,
                );
            $recorrenciaEncerrada = $viraGratis;

            if (! $resultado->success) {
                SaasAudit::log('plan_change_failed', $tenant->id, $sub->id, ['to' => $novoPlano->id, 'code' => $resultado->errorCode], $actorType, $actorId);
                throw new \RuntimeException('Falha ao atualizar o plano no provider: '.($resultado->errorCode ?? 'desconhecido'));
            }
        }

        // 2) Local só após confirmação remota.
        $agora = now();
        // Troca imediata substitui qualquer rebaixamento agendado.
        $mudancas = ['saas_plan_id' => $novoPlano->id, 'pending_saas_plan_id' => null, 'pending_plan_effective_at' => null]
            + $this->camposDoPrecoCombinado($precoCombinado, $motivoPreco ?? 'Troca de plano', $actorId);
        if ($viraGratis) {
            $mudancas += [
                'provider_subscription_id' => null,
                'remote_setup_error' => null,
                'status' => SaasSubscriptionStatus::Active,
                'grace_period_ends_at' => null,
                'current_period_start' => $agora,
                'current_period_end' => $novoPlano->billingInterval()->advance($agora),
            ];
        } elseif ($eraGratis && ! $this->trialEmAndamento($sub)) {
            // 1ª mensalidade vence hoje; o pagamento confirmado estende o período.
            $mudancas += ['current_period_start' => $agora, 'current_period_end' => $agora];
        }
        try {
            $sub->update($mudancas);
        } catch (\Throwable $e) {
            // Remoto atualizado + local falhou → registra para reconciliação.
            SaasAudit::log('subscription_plan_desync', $tenant->id, $sub->id, [
                'from' => $anterior, 'to' => $novoPlano->id, 'remote_updated' => true,
            ], $actorType, $actorId);
            throw $e;
        }

        // Conversão de trial/grátis local para plano pago: ainda não existe uma
        // assinatura no provider. Sem trial vigente ela é criada agora; com
        // trial, só no fim dele (ensureRemoteSubscription adia). Idempotente:
        // reaproveita uma remota que já exista com o mesmo externalReference.
        if (! $sub->provider_subscription_id && (float) $novoPlano->preco > 0) {
            $this->ensureRemoteSubscription($tenant, $novoPlano, $sub);
        }

        if ($recorrenciaEncerrada) {
            $this->cancelarFaturasEmAberto($sub);
        }
        if ($baixouValor && $sub->provider_subscription_id) {
            $this->espelharValorPendente($sub, $valorNovo);
        }

        // 3) Auditoria e evento só na mudança efetivamente aceita.
        SaasAudit::log('plan_changed', $tenant->id, $sub->id, array_filter([
            'from' => $anterior, 'to' => $novoPlano->id, 'effective_at' => $viraGratis ? 'immediate' : 'next_cycle',
            'remote_cancelled' => $recorrenciaEncerrada ?: null,
            'contracted_price' => $precoCombinado,
        ], fn ($v) => $v !== null), $actorType, $actorId);
        // Histórico do valor combinado (card da plataforma) também registra a
        // troca de plano que definiu ou apagou o valor.
        if ($precoAnterior !== $precoCombinado) {
            SaasAudit::log('contracted_price_set', $tenant->id, $sub->id, [
                'from' => $precoAnterior, 'to' => $precoCombinado, 'catalog' => (string) $novoPlano->preco,
                'motivo' => $precoCombinado !== null ? ($motivoPreco ?? 'Troca de plano') : "Troca para o plano {$novoPlano->nome}: volta ao preço do plano",
                'via' => 'plan_change',
            ], $actorType, $actorId);
        }
        event(new SaasPlanChanged($tenant->id, $sub->id, $anterior, $novoPlano->id));

        return $sub->fresh();
    }

    /**
     * Rebaixamento com período já pago em curso: o plano atual continua valendo
     * até o fim do período e o novo passa a valer depois. O provider recebe o
     * valor novo AGORA (remote-first), inclusive nas cobranças já emitidas para
     * o próximo período; plano grátis encerra a recorrência (o Asaas remove as
     * cobranças em aberto). Nada muda localmente se o provider recusar.
     */
    public function scheduleDowngrade(Tenant $tenant, SaasPlan $novoPlano, string $actorType = 'system', ?string $actorId = null): SaasSubscription
    {
        $this->recusarSeCoberta($tenant);
        $sub = $this->assinaturaVigente($tenant);
        if (! $sub || ! $sub->current_period_end?->isFuture()) {
            throw new \RuntimeException('Tenant não possui período pago em curso para agendar a troca.');
        }
        if ($sub->temPrecoCombinado() || $this->pagaFiliais($tenant)) {
            throw new \RuntimeException('Esta barbearia tem valor combinado ou paga unidades da rede: a troca de plano é feita pela AW Code.');
        }

        $viraGratis = (float) $novoPlano->preco <= 0;
        if ($sub->provider_subscription_id) {
            $resultado = $viraGratis
                ? $this->provider()->cancelSubscription($sub->provider_subscription_id)
                : $this->provider()->updateSubscription(
                    $sub->provider_subscription_id,
                    (int) round(((float) $novoPlano->preco) * 100),
                    $novoPlano->billingInterval()->asaasCycle(),
                    atualizarPendentes: true,
                );
            if (! $resultado->success) {
                SaasAudit::log('plan_change_failed', $tenant->id, $sub->id, ['to' => $novoPlano->id, 'code' => $resultado->errorCode, 'scheduled' => true], $actorType, $actorId);
                throw new \RuntimeException('Falha ao agendar o plano no provider: '.($resultado->errorCode ?? 'desconhecido'));
            }
        }

        $encerrou = $viraGratis && $sub->provider_subscription_id;
        $sub->update(array_merge(
            ['pending_saas_plan_id' => $novoPlano->id, 'pending_plan_effective_at' => $sub->current_period_end],
            $encerrou ? ['provider_subscription_id' => null, 'remote_setup_error' => null] : [],
        ));

        if ($encerrou) {
            $this->cancelarFaturasEmAberto($sub);
        } elseif ($sub->provider_subscription_id) {
            $this->espelharValorPendente($sub, (float) $novoPlano->preco);
        }

        SaasAudit::log('plan_change_scheduled', $tenant->id, $sub->id, [
            'from' => $sub->saas_plan_id, 'to' => $novoPlano->id,
            'effective_at' => $sub->current_period_end->toIso8601String(), 'remote_cancelled' => (bool) $encerrou,
        ], $actorType, $actorId);

        return $sub->fresh();
    }

    /**
     * Desiste do rebaixamento agendado: o valor do plano atual volta ao provider
     * (inclusive nas cobranças já emitidas) ou, se a recorrência tinha sido
     * encerrada para o plano grátis, ela é recriada a partir do fim do período.
     */
    public function cancelScheduledChange(Tenant $tenant, string $actorType = 'system', ?string $actorId = null): SaasSubscription
    {
        $sub = $this->assinaturaVigente($tenant);
        if (! $sub || ! $sub->pending_saas_plan_id) {
            throw new \RuntimeException('Não há troca de plano agendada.');
        }

        $atual = SaasPlan::findOrFail($sub->saas_plan_id);
        if ($sub->provider_subscription_id) {
            $resultado = $this->provider()->updateSubscription(
                $sub->provider_subscription_id,
                (int) round($sub->valorCobrado($atual) * 100),
                $atual->billingInterval()->asaasCycle(),
                atualizarPendentes: true,
            );
            if (! $resultado->success) {
                SaasAudit::log('plan_change_schedule_cancel_failed', $tenant->id, $sub->id, ['code' => $resultado->errorCode], $actorType, $actorId);
                throw new \RuntimeException('Falha ao restaurar o plano no provider: '.($resultado->errorCode ?? 'desconhecido'));
            }
        }

        $agendado = $sub->pending_saas_plan_id;
        $sub->update(['pending_saas_plan_id' => null, 'pending_plan_effective_at' => null]);

        if ($sub->provider_subscription_id) {
            $this->espelharValorPendente($sub, $sub->valorCobrado($atual));
        } elseif ((float) $atual->preco > 0) {
            // Recorrência encerrada para o grátis: volta a cobrar no fim do período pago.
            $this->ensureRemoteSubscription($tenant, $atual, $sub);
        }

        SaasAudit::log('plan_change_schedule_cancelled', $tenant->id, $sub->id, ['kept' => $atual->id, 'dropped' => $agendado], $actorType, $actorId);

        return $sub->fresh();
    }

    /**
     * Aplica um rebaixamento agendado cuja data chegou (ciclo de vida). O
     * provider já está no valor novo desde o agendamento; aqui muda o plano local.
     */
    public function applyScheduledChange(SaasSubscription $sub): bool
    {
        if (! $sub->pending_saas_plan_id || $sub->pending_plan_effective_at?->isFuture() !== false) {
            return false;
        }
        $novo = SaasPlan::find($sub->pending_saas_plan_id);
        if (! $novo) {
            return false;
        }

        $anterior = $sub->saas_plan_id;
        $agora = now();
        // O provider recebeu o preço de tabela do plano agendado (ou encerrou a
        // recorrência, no grátis): um valor combinado antigo não vale mais.
        $precoAnterior = $sub->contracted_price !== null ? (float) $sub->contracted_price : null;
        $sub->update(array_merge(
            ['saas_plan_id' => $novo->id, 'pending_saas_plan_id' => null, 'pending_plan_effective_at' => null],
            $precoAnterior !== null ? $this->camposDoPrecoCombinado(null, '', null) : [],
            (float) $novo->preco <= 0 ? [
                'status' => SaasSubscriptionStatus::Active, 'grace_period_ends_at' => null,
                'current_period_start' => $agora, 'current_period_end' => $novo->billingInterval()->advance($agora),
            ] : [],
        ));

        SaasAudit::log('plan_changed', $sub->tenant_id, $sub->id, ['from' => $anterior, 'to' => $novo->id, 'effective_at' => 'scheduled']);
        if ($precoAnterior !== null) {
            SaasAudit::log('contracted_price_set', $sub->tenant_id, $sub->id, [
                'from' => $precoAnterior, 'to' => null, 'catalog' => (string) $novo->preco,
                'motivo' => "Troca agendada para o plano {$novo->nome}: volta ao preço do plano", 'via' => 'scheduled_plan_change',
            ]);
        }
        event(new SaasPlanChanged($sub->tenant_id, $sub->id, $anterior, $novo->id));

        return true;
    }

    /** Cobranças em aberto da recorrência encerrada: espelha localmente (mesma transição do webhook PAYMENT_DELETED, idempotente). */
    private function cancelarFaturasEmAberto(SaasSubscription $sub): void
    {
        $synchronizer = app(SaasSubscriptionSynchronizer::class);
        SaasInvoice::where('saas_subscription_id', $sub->id)
            ->whereIn('status', [SaasInvoiceStatus::Pending->value, SaasInvoiceStatus::Expired->value])
            ->pluck('id')
            ->each(fn (string $id) => $synchronizer->syncInvoice($id, SaasInvoiceStatus::Cancelled));
    }

    /** O provider atualizou as cobranças pendentes: a fatura local mostra o mesmo valor. */
    private function espelharValorPendente(SaasSubscription $sub, float $valorCobrado): void
    {
        $valor = number_format($valorCobrado, 2, '.', '');
        $n = SaasInvoice::where('saas_subscription_id', $sub->id)
            ->where('status', SaasInvoiceStatus::Pending->value)
            ->where('amount', '!=', $valor)
            ->update(['amount' => $valor]);
        if ($n > 0) {
            SaasAudit::log('pending_invoices_amount_updated', $sub->tenant_id, $sub->id, ['amount' => $valor, 'invoices' => $n]);
        }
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

        // Com rebaixamento agendado o provider já cobra o valor do plano agendado.
        $plan = SaasPlan::find($sub->pending_saas_plan_id ?? $sub->saas_plan_id);
        if (! $plan) {
            return false;
        }

        $remoto = $this->provider()->getSubscription($sub->provider_subscription_id);
        if (! $remoto->success) {
            return false; // não trata divergência sem conseguir consultar
        }

        // Valor combinado com a AW Code vale mais que o preço de tabela.
        $esperado = $sub->pending_saas_plan_id ? (float) $plan->preco : $sub->valorCobrado($plan);
        $remotoCents = (int) round(((float) ($remoto->data['value'] ?? 0)) * 100);
        $localCents = (int) round($esperado * 100);
        if ($remotoCents === $localCents) {
            return false; // em sincronia
        }

        SaasAudit::log('subscription_out_of_sync', $sub->tenant_id, $sub->id, [
            'remote_value' => $remoto->data['value'] ?? null, 'expected' => number_format($esperado, 2, '.', ''),
        ]);

        // Local é a fonte da verdade do plano → re-aplica no remoto.
        $this->provider()->updateSubscription($sub->provider_subscription_id, $localCents, $plan->billingInterval()->asaasCycle());

        return true;
    }

    /**
     * Valor combinado com a AW Code para a barbearia (null = volta ao preço do
     * plano). Remote-first: o Asaas recebe o valor novo só para as próximas
     * cobranças ainda não emitidas; as já emitidas ficam no valor anterior (o
     * ajuste pontual é outra operação). Nada muda localmente se o Asaas recusar.
     */
    public function definirPrecoCombinado(
        Tenant $tenant,
        ?float $valor,
        string $motivo,
        string $actorType = 'platform_admin',
        ?string $actorId = null,
    ): SaasSubscription {
        $this->recusarSeCoberta($tenant);
        $lock = Cache::lock('saas-plan-change:'.$tenant->id, 120);
        if (! $lock->get()) {
            throw new \RuntimeException('Já há uma mudança de plano desta barbearia em andamento. Tente de novo em instantes.');
        }

        try {
            $sub = $this->assinaturaVigente($tenant);
            if (! $sub) {
                throw new \RuntimeException('A barbearia não tem assinatura vigente.');
            }
            $plano = SaasPlan::find($sub->saas_plan_id);
            if (! $plano || (float) $plano->preco <= 0) {
                throw new \RuntimeException('Plano grátis não tem cobrança: troque para um plano pago antes de combinar um valor.');
            }
            // Qualquer troca agendada, inclusive a que já venceu e o ciclo diário
            // ainda não aplicou: o valor iria para o plano que está saindo.
            if ($sub->pending_saas_plan_id !== null) {
                throw new \RuntimeException('Há uma troca de plano agendada. Cancele a troca antes de combinar um valor.');
            }

            $anterior = $sub->contracted_price !== null ? (float) $sub->contracted_price : null;
            if ($anterior === $valor) {
                return $sub->fresh();
            }
            $cobrar = $valor ?? (float) $plano->preco;

            if ($sub->provider_subscription_id) {
                $resultado = $this->provider()->updateSubscription(
                    $sub->provider_subscription_id,
                    (int) round($cobrar * 100),
                    $plano->billingInterval()->asaasCycle(),
                    atualizarPendentes: false,
                );
                // Sem resposta (timeout/5xx) não é recusa: confere no Asaas se o
                // valor novo entrou antes de decidir.
                if (! $resultado->success && $this->resultadoIncerto($resultado)) {
                    $remoto = $this->provider()->getSubscription($sub->provider_subscription_id);
                    $aplicado = $remoto->success && is_numeric($remoto->data['value'] ?? null)
                        && (int) round(((float) $remoto->data['value']) * 100) === (int) round($cobrar * 100);
                    if (! $aplicado) {
                        SaasAudit::log('contracted_price_uncertain', $tenant->id, $sub->id, ['to' => $valor, 'code' => $resultado->errorCode], $actorType, $actorId);
                        throw new \RuntimeException('O Asaas não respondeu a tempo e não deu para confirmar o novo valor. Nada mudou aqui: confira a assinatura no Asaas antes de tentar de novo.');
                    }
                } elseif (! $resultado->success) {
                    SaasAudit::log('contracted_price_failed', $tenant->id, $sub->id, ['to' => $valor, 'code' => $resultado->errorCode], $actorType, $actorId);
                    throw new \RuntimeException('O Asaas recusou o novo valor: '.($resultado->errorCode ?? 'erro desconhecido'));
                }
            }

            $sub->update($this->camposDoPrecoCombinado($valor, $motivo, $actorId));
            SaasAudit::log('contracted_price_set', $tenant->id, $sub->id, [
                'from' => $anterior, 'to' => $valor, 'catalog' => (string) $plano->preco, 'motivo' => $motivo,
                'remote_updated' => (bool) $sub->provider_subscription_id,
            ], $actorType, $actorId);

            return $sub->fresh();
        } finally {
            $lock->release();
        }
    }

    /** Timeout/exceção HTTP, 429 ou 5xx: o provider pode ter aplicado a mudança. */
    private function resultadoIncerto(SaasBillingResult $r): bool
    {
        $codigo = (string) $r->errorCode;

        return $codigo === 'http_exception' || $codigo === '429' || (bool) preg_match('/^5\d\d$/', $codigo);
    }

    /** @return array<string, mixed> */
    private function camposDoPrecoCombinado(?float $valor, string $motivo, ?string $actorId): array
    {
        return $valor === null
            ? ['contracted_price' => null, 'contracted_price_note' => null, 'contracted_price_set_at' => null, 'contracted_price_set_by' => null]
            : [
                'contracted_price' => number_format($valor, 2, '.', ''),
                'contracted_price_note' => mb_substr($motivo, 0, 500),
                'contracted_price_set_at' => now(),
                'contracted_price_set_by' => $actorId,
            ];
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

    /**
     * A matriz passa a pagar esta unidade: encerra a assinatura própria dela.
     * Remote-first: cancela a recorrência no Asaas (que remove junto as
     * cobranças em aberto dela); se o Asaas não confirmar, nada muda aqui
     * (SaasBillingActionException). Devolve a assinatura encerrada, ou null
     * quando a unidade não tinha uma.
     */
    public function encerrarParaCobertura(Tenant $tenant, string $matrizId, string $actorType = 'platform_admin', ?string $actorId = null): ?SaasSubscription
    {
        $sub = $tenant->currentSaasSubscription();
        if (! $sub) {
            return null;
        }

        // Mesmo lock da criação da recorrência: uma criação em curso (fim do
        // trial) não grava o id remoto depois deste encerramento.
        $lock = Cache::lock('saas-remote-subscription:'.$sub->id, 90);
        if (! $lock->get()) {
            throw new SaasBillingActionException('A cobrança desta unidade está sendo configurada agora. Tente de novo em instantes.', 409, 'busy');
        }

        try {
            $sub->refresh();
            $remota = $sub->provider_subscription_id;
            $plano = SaasPlan::find($sub->saas_plan_id);
            // Sem id local, uma criação incerta pode ter deixado a recorrência no
            // Asaas: procura pela referência antes de encerrar.
            if (! $remota && ($sub->remote_setup_error !== null || (float) $plano?->preco > 0)) {
                $achada = $this->provider()->findSubscriptionByExternalReference($sub->id);
                if (! $achada->success) {
                    throw new SaasBillingActionException('Não deu para conferir a assinatura desta unidade no Asaas. Nada mudou: tente de novo em instantes.', 502, 'provider_error');
                }
                $remota = ($achada->data['reusable'] ?? false) ? $achada->id : null;
            }
            if ($remota && ! $this->cancelarRecorrencia($remota)) {
                SaasAudit::log('network_cover_cancel_failed', $tenant->id, $sub->id, ['provider_subscription_id' => $remota], $actorType, $actorId);
                throw new SaasBillingActionException('O Asaas não confirmou o cancelamento da assinatura própria desta unidade. Nada mudou: tente de novo em instantes.', 502, 'provider_error');
            }

            return $this->gravarEncerramentoPorCobertura($tenant, $sub, $matrizId, (bool) $remota, $actorType, $actorId);
        } finally {
            $lock->release();
        }
    }

    /** Cancela a recorrência; resposta incerta confere se ela já não existe mais. */
    private function cancelarRecorrencia(string $id): bool
    {
        $resultado = $this->provider()->cancelSubscription($id);
        if ($resultado->success || $this->providerSubscriptionNotFound($resultado)) {
            return true;
        }
        $remota = $this->provider()->getSubscription($id);
        if (! $remota->success) {
            return $this->providerSubscriptionNotFound($remota);
        }

        return strtoupper((string) $remota->status) !== 'ACTIVE';
    }

    private function gravarEncerramentoPorCobertura(Tenant $tenant, SaasSubscription $sub, string $matrizId, bool $remotaCancelada, string $actorType, ?string $actorId): SaasSubscription
    {
        try {
            $sub->update([
                'status' => SaasSubscriptionStatus::Canceled,
                'cancelled_at' => $sub->cancelled_at ?? now(),
                'ended_at' => now(),
                'pending_saas_plan_id' => null,
                'pending_plan_effective_at' => null,
            ]);
        } catch (\Throwable $e) {
            // Remoto já cancelado + local falhou: registra para conferência.
            SaasAudit::log('subscription_cover_desync', $tenant->id, $sub->id, ['remote_cancelled' => $remotaCancelada], $actorType, $actorId);
            throw $e;
        }
        $this->cancelarFaturasEmAberto($sub);
        SaasAudit::log('subscription_ended_network_cover', $tenant->id, $sub->id, [
            'matriz' => $matrizId,
            'remote_cancelled' => $remotaCancelada,
        ], $actorType, $actorId);

        return $sub->fresh();
    }

    /** A assinatura desta barbearia paga também unidades da rede. */
    public function pagaFiliais(Tenant $tenant): bool
    {
        return Tenant::where('saas_billing_owner_id', $tenant->id)->exists();
    }

    /** Unidade paga pela matriz não tem cobrança própria da plataforma. */
    private function recusarSeCoberta(Tenant $tenant): void
    {
        // Lê do banco: o model da rota pode ser de antes de uma cobertura.
        if (Tenant::whereKey($tenant->id)->value('saas_billing_owner_id') !== null) {
            throw new \RuntimeException('Esta unidade é paga pela matriz da rede.');
        }
    }

    /** Ação ADMIN: suspende o acesso (restrição, sem apagar dados). */
    public function suspend(Tenant $tenant, string $actorType = 'platform_admin', ?string $actorId = null): SaasSubscription
    {
        $sub = $this->assinaturaVigente($tenant) ?? $tenant->currentSaasSubscription();
        if (! $sub) {
            throw new \RuntimeException('Tenant não possui assinatura para suspender.');
        }

        // Administrativa: pagamento não remove (só a reativação pela plataforma).
        $sub->update(['status' => SaasSubscriptionStatus::Suspended, 'suspension_reason' => 'administrative']);
        SaasAudit::log('subscription_suspended', $tenant->id, $sub->id, ['origem' => 'admin'], $actorType, $actorId);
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
            'suspension_reason' => null,
        ]);
        SaasAudit::log('subscription_activated', $tenant->id, $sub->id, ['by' => 'admin'], $actorType, $actorId);
        event(new SaasSubscriptionActivated($tenant->id, $sub->id));

        return $sub->fresh();
    }

    /** Ação ADMIN: concede/estende trial. */
    public function grantTrial(Tenant $tenant, SaasPlan $plan, int $dias, string $actorType = 'platform_admin', ?string $actorId = null): SaasSubscription
    {
        $this->recusarSeCoberta($tenant);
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
     *  - TRIAL: enquanto o trial estiver correndo nada é criado no provider. O
     *    Asaas emite a 1ª cobrança assim que a assinatura existe, então ela só
     *    é criada depois do fim do trial (saas:process-subscription-lifecycle).
     *    Os dados de cobrança continuam sendo conferidos para o dono completar
     *    a tempo.
     */
    public function ensureRemoteSubscription(Tenant $tenant, SaasPlan $plan, SaasSubscription $sub): void
    {
        if ((float) $plan->preco <= 0) {
            return; // plano grátis não cobra
        }

        // TTL maior que o pior caso das chamadas (3 × timeout HTTP) e que o
        // timeout do job que chama: o lock nunca expira com a operação em curso.
        $lock = Cache::lock('saas-remote-subscription:'.$sub->id, 90);
        if (! $lock->get()) {
            return; // outra requisição já está criando — evita duplicar (concorrência)
        }

        try {
            $sub->refresh();
            // Encerrada (ex.: a matriz passou a pagar a unidade): nada a criar.
            if ($sub->ended_at !== null || Tenant::whereKey($tenant->id)->value('saas_billing_owner_id') !== null) {
                return;
            }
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

            // Sem CPF/CNPJ o Asaas não emite cobrança: espera o dono completar os
            // dados de cobrança no painel (que dispara esta preparação de novo).
            $perfil = $this->perfil($tenant);
            if (! filled($perfil->billing_cpf_cnpj) && ! filled($tenant->cnpj)) {
                $sub->update(['remote_setup_error' => 'missing_billing_data']);
                SaasAudit::log('remote_subscription_waiting_billing_data', $tenant->id, $sub->id);

                return;
            }

            if ($this->trialEmAndamento($sub)) {
                if ($sub->remote_setup_error !== null) {
                    $sub->update(['remote_setup_error' => null]);
                }
                SaasAudit::log('remote_subscription_deferred_until_trial_end', $tenant->id, $sub->id, [
                    'trial_ends_at' => $sub->trial_ends_at?->toIso8601String(),
                ]);

                return;
            }

            $customerId = $this->resolveCustomer($tenant, $provider);

            // Idempotência contra retry/crash: reaproveita a remota já existente,
            // MAS só se ainda estiver viva no provider (ACTIVE, não cancelada).
            $existente = $provider->findSubscriptionByExternalReference($sub->id);
            if (! $existente->success) {
                // Sem resposta da busca não dá para saber se a recorrência já
                // existe (criação anterior incerta): não cria outra. Fica como
                // falha de criação, e a próxima tentativa confere de novo.
                $sub->update(['remote_setup_error' => mb_substr('creation_failed:lookup_'.($existente->errorCode ?? 'erro'), 0, 120)]);
                SaasAudit::log('remote_subscription_lookup_failed', $tenant->id, $sub->id, ['code' => $existente->errorCode]);

                return;
            }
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

            if ($reutilizavel) {
                $this->alinharValorReaproveitado($tenant, $plan, $sub, $existente);
            }

            $vencimento = $this->remoteSubscriptionNextDueDate($sub);
            if (! $subscriptionId) {
                // Forma de pagamento = preferência do dono. Cartão só com token
                // autorizado; preferiu cartão mas ainda não cadastrou → UNDEFINED
                // (a fatura aceita qualquer forma até o cartão ser vinculado).
                $tipo = $perfil->billing_type ?? SaasBillingType::Pix;
                $comCartao = $tipo === SaasBillingType::CreditCard && $perfil->temCartao();
                $resultado = $provider->createSubscription(new SaasSubscriptionRequest(
                    customerId: $customerId,
                    amountCents: (int) round($sub->valorCobrado($plan) * 100),
                    cycle: $plan->billingInterval()->asaasCycle(),
                    nextDueDate: $vencimento,
                    billingType: $tipo === SaasBillingType::CreditCard ? ($comCartao ? 'CREDIT_CARD' : 'UNDEFINED') : $tipo->value,
                    description: "Assinatura {$plan->nome} — {$tenant->nome}",
                    externalReference: $sub->id,
                    creditCardToken: $comCartao ? $perfil->card_token : null,
                    remoteIp: $comCartao ? ($perfil->card_authorized_ip ?: null) : null,
                ));

                if (! $resultado->success) {
                    // Não derruba a assinatura local; fica para retry/reconciliação.
                    // (Timeout = resultado incerto: a próxima tentativa procura pelo
                    // externalReference antes de criar outra.)
                    $sub->update(['remote_setup_error' => mb_substr('creation_failed:'.($resultado->errorCode ?? 'erro'), 0, 120)]);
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
                    'remote_setup_error' => null,
                    // Aniversário do contrato = dia do 1º vencimento remoto.
                    'billing_anchor_day' => $sub->billing_anchor_day ?: (int) substr($vencimento, 8, 2),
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

    /**
     * Recorrência achada pela referência (criação anterior incerta): um valor
     * combinado gravado nesse meio-tempo ainda não chegou ao Asaas. Vale para
     * as próximas cobranças, como em definirPrecoCombinado.
     */
    private function alinharValorReaproveitado(Tenant $tenant, SaasPlan $plan, SaasSubscription $sub, SaasBillingResult $existente): void
    {
        $remoto = $existente->data['value'] ?? null;
        $esperado = (int) round($sub->valorCobrado($plan) * 100);
        if (! is_numeric($remoto) || (int) round(((float) $remoto) * 100) === $esperado) {
            return;
        }

        $r = $this->provider()->updateSubscription((string) $existente->id, $esperado, $plan->billingInterval()->asaasCycle());
        SaasAudit::log('remote_subscription_value_aligned', $tenant->id, $sub->id, [
            'provider_subscription_id' => $existente->id, 'from' => (string) $remoto,
            'to' => number_format($esperado / 100, 2, '.', ''), 'updated' => $r->success, 'code' => $r->errorCode,
        ]);
    }

    /** Trial ainda correndo: a recorrência (e a 1ª cobrança) só nasce depois dele. */
    public function trialEmAndamento(SaasSubscription $sub): bool
    {
        return $sub->status === SaasSubscriptionStatus::Trialing
            && $sub->trial_ends_at !== null
            && $sub->trial_ends_at->isFuture();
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
            $invoice = $registrar->upsertPendente($sub, (string) $paymentId, (float) data_get($pagamento, 'value', 0), data_get($pagamento, 'dueDate'), AsaasSaasBillingProvider::normalizarPagamento((array) $pagamento));
            if (! $jaExistia) {
                $novas++;
            }

            $dados = AsaasSaasBillingProvider::normalizarPagamento((array) $pagamento);
            $novo = AsaasSaasStatusMapper::fromStatus((string) data_get($pagamento, 'status'));
            // A listagem é o estado atual: valor/vencimento ajustados no Asaas entram.
            if ($novo !== null) {
                $synchronizer->syncInvoice($invoice->id, $novo, $dados, valoresAtuais: true);
            } else {
                $synchronizer->atualizarDetalhes($invoice->id, $dados, valoresAtuais: true);
            }
        }

        return $novas;
    }

    /** Perfil de cobrança do tenant (criado vazio, sem chamar o provider, se faltar). */
    public function perfil(Tenant $tenant): SaasBillingProfile
    {
        $provName = config('saas_billing.provider');

        try {
            return SaasBillingProfile::firstOrCreate(
                ['tenant_id' => $tenant->id, 'provider' => $provName],
                ['billing_type' => SaasBillingType::Pix],
            );
        } catch (QueryException $e) {
            // Corrida: outro processo criou o perfil (unique tenant+provider).
            return SaasBillingProfile::where('tenant_id', $tenant->id)->where('provider', $provName)->firstOrFail();
        }
    }

    /** Dados do titular enviados ao Asaas (perfil de cobrança, com o cadastro da barbearia como reserva). */
    public function dadosDoCliente(Tenant $tenant, SaasBillingProfile $perfil): SaasBillingCustomer
    {
        return new SaasBillingCustomer(
            name: (string) ($perfil->billing_name ?: $tenant->nome),
            email: $perfil->billing_email,
            cpfCnpj: $perfil->billing_cpf_cnpj ?: $tenant->cnpj,
            phone: $perfil->billing_phone ?: $tenant->whatsapp,
            externalReference: $tenant->id,
            postalCode: $perfil->billing_postal_code,
            addressNumber: $perfil->billing_address_number,
        );
    }

    /** Reutiliza o customer da plataforma; cria e persiste só se faltar. */
    public function resolveCustomer(Tenant $tenant, ?SaasBillingProvider $provider = null): string
    {
        $provider ??= $this->provider();
        $perfil = $this->perfil($tenant);
        if (filled($perfil->provider_customer_id)) {
            return $perfil->provider_customer_id;
        }

        $lock = Cache::lock('saas-customer:'.$tenant->id, 60);
        try {
            $obtido = $lock->block(25);
        } catch (LockTimeoutException) {
            $obtido = false; // espera esgotada = mesma falha tratável de "em processamento"
        }
        if (! $obtido) {
            throw new \RuntimeException('Falha ao criar customer de billing: em processamento');
        }

        try {
            $perfil->refresh();
            if (filled($perfil->provider_customer_id)) {
                return $perfil->provider_customer_id;
            }

            $resultado = $provider->createCustomer($this->dadosDoCliente($tenant, $perfil));
            if (! $resultado->success || ! $resultado->id) {
                throw new \RuntimeException('Falha ao criar customer de billing: '.($resultado->errorCode ?? 'desconhecido'));
            }

            $perfil->update(['provider_customer_id' => $resultado->id]);
            // Antes da 1ª cobrança: senão o Asaas já avisa por WhatsApp/SMS.
            $this->silenciarAvisosPorMensagem($provider, $resultado->id, $tenant->id);

            return $resultado->id;
        } finally {
            $lock->release();
        }
    }

    /**
     * O Asaas avisa o dono de cada mensalidade também por WhatsApp, SMS e
     * ligação; a plataforma desliga esses canais (o e-mail com o link da fatura
     * continua). Falha aqui não impede a cobrança. Com
     * SAAS_BILLING_ASAAS_MESSAGE_NOTIFICATIONS=true, os avisos ficam como o
     * Asaas configura.
     */
    public function silenciarAvisosPorMensagem(SaasBillingProvider $provider, string $customerId, string $tenantId): bool
    {
        if (config('saas_billing.asaas.message_notifications')) {
            return true;
        }

        $resultado = $provider->disableMessageNotifications($customerId);
        if (! $resultado->success) {
            Log::warning('Não foi possível desligar os avisos do Asaas por WhatsApp/SMS', [
                'tenant_id' => $tenantId,
                'code' => $resultado->errorCode,
            ]);
        }

        return $resultado->success;
    }

    /** Provider ativo do billing SaaS (fonte única). */
    public function providerAtivo(): SaasBillingProvider
    {
        return $this->provider();
    }

    private function provider(): SaasBillingProvider
    {
        return match (config('saas_billing.provider', 'asaas')) {
            'asaas' => app(AsaasSaasBillingProvider::class),
            default => throw new \InvalidArgumentException('Provider de billing SaaS não suportado.'),
        };
    }
}
