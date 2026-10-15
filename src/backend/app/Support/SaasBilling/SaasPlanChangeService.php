<?php

namespace App\Support\SaasBilling;

use App\Enums\BillingInterval;
use App\Enums\SaasInvoiceStatus;
use App\Enums\SaasSubscriptionStatus;
use App\Models\SaasBillingProfile;
use App\Models\SaasInvoice;
use App\Models\SaasPlan;
use App\Models\SaasSubscription;
use App\Models\Tenant;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Cache;

/**
 * Troca do plano da plataforma pelo DONO (área Faturas). A troca em si é a
 * mesma do painel da plataforma (SaasBillingManager: remote-first, valor sempre
 * do SaasPlan, sem pró-rata); aqui ficam as regras de autoatendimento,
 * calculadas no servidor e mostradas antes de confirmar:
 *
 *  - só com a mensalidade em dia (trial ou ativa, sem fatura vencida);
 *  - profissionais ativos e acessos ao painel cabem no plano novo (rebaixar
 *    nunca desativa nada sozinho); clientes acima do limite só avisam — os
 *    atuais continuam e novos cadastros é que ficam bloqueados;
 *  - rebaixar com período pago em curso é AGENDADO para o fim dele: o plano
 *    atual vale até lá e a próxima mensalidade já sai no valor novo;
 *  - plano pago cobrado na hora exige os dados de cobrança completos;
 *  - planos sob consulta são contratados com a AW Code.
 */
class SaasPlanChangeService
{
    /** Limites que travam o rebaixamento: recurso do UsageLimitManager → coluna do plano + texto. */
    private const LIMITES = [
        'barbers' => ['max_barbers', 'profissionais ativos', 'Desative'],
        'users' => ['max_users', 'acessos ao painel', 'Remova'],
    ];

    public function __construct(private readonly SaasBillingManager $manager) {}

    /**
     * Planos disponíveis com o efeito da troca para esta barbearia.
     *
     * @return array<string, mixed>
     */
    public function opcoes(Tenant $tenant): array
    {
        $sub = $this->manager->assinaturaVigente($tenant);
        // Plano em vigor (já considera um rebaixamento agendado cuja data chegou).
        $atual = PlanFeatureManager::for($tenant)->plan();
        $agendado = $sub?->trocaAgendada() ? SaasPlan::find($sub->pending_saas_plan_id) : null;
        $bloqueio = $this->bloqueioGeral($tenant, $sub);
        // Só leitura: consultar os planos não cria perfil de cobrança.
        $dadosCompletos = (bool) SaasBillingProfile::where('tenant_id', $tenant->id)
            ->where('provider', config('saas_billing.provider'))->first()?->dadosDeCobrancaCompletos();
        $uso = UsageLimitManager::for($tenant);
        $usos = [
            'barbers' => $uso->usage('barbers')['used'],
            'users' => $uso->usage('users')['used'],
            'clients' => $uso->usage('clients')['used'],
            'whatsapp_messages' => $uso->usage('whatsapp_messages')['used'],
        ];

        $planos = SaasPlan::where('ativo', true)->orderBy('price_on_request')->orderBy('preco')->get();

        return [
            'currentPlanId' => $atual?->id,
            'blocked' => $bloqueio,
            'billingComplete' => $dadosCompletos,
            'scheduled' => $agendado ? [
                'planId' => $agendado->id,
                'nome' => $agendado->nome,
                'effectiveAt' => $sub->pending_plan_effective_at->toIso8601String(),
            ] : null,
            'plans' => $planos->map(fn (SaasPlan $p) => $this->opcao($tenant, $sub, $atual, $agendado, $p, $usos, $dadosCompletos))->values()->all(),
        ];
    }

    /**
     * @return array{message: string, effect: string, scheduled: bool}
     */
    public function trocar(Tenant $tenant, SaasPlan $plano, ?string $actorId = null): array
    {
        // Rebaixamento agendado cuja data já chegou: grava antes de decidir.
        $sub = $this->manager->assinaturaVigente($tenant);
        if ($sub) {
            $this->manager->applyScheduledChange($sub);
        }

        $opcoes = $this->opcoes($tenant);
        if ($opcoes['blocked'] !== null) {
            throw new SaasBillingActionException($opcoes['blocked']['message'], 422, $opcoes['blocked']['reason']);
        }

        $opcao = collect($opcoes['plans'])->firstWhere('id', $plano->id);
        if ($opcao === null) {
            throw new SaasBillingActionException('Este plano não está disponível.', 422, 'unavailable');
        }
        if ($opcao['current']) {
            throw new SaasBillingActionException('Este já é o plano da sua barbearia.', 422, 'same_plan');
        }
        if ($opcao['blockers'] !== []) {
            throw new SaasBillingActionException($opcao['blockers'][0]['message'], 422, $opcao['blockers'][0]['code']);
        }

        $this->comLock($tenant, function () use ($tenant, $plano, $opcao, $actorId) {
            // Confere de novo dentro do lock: a AW Code pode ter combinado um
            // valor (a troca apagaria o valor) ou passado a unidade para a
            // matriz entre a consulta acima e agora.
            if ($tenant->fresh()?->coberta()) {
                throw new SaasBillingActionException('Esta unidade é paga pela matriz da rede. A troca de plano é feita na matriz.', 422, 'covered');
            }
            if ($this->manager->pagaFiliais($tenant)) {
                throw new SaasBillingActionException('Sua barbearia paga também as unidades da rede. Para trocar de plano, fale com a AW Code.', 422, 'network_payer');
            }
            if ($this->manager->assinaturaVigente($tenant)?->temPrecoCombinado()) {
                throw new SaasBillingActionException('Sua barbearia tem um valor combinado com a AW Code. Para trocar de plano, fale com a gente.', 422, 'negotiated_price');
            }
            $opcao['schedules']
                ? $this->manager->scheduleDowngrade($tenant, $plano, 'tenant_owner', $actorId)
                : $this->manager->changePlan($tenant, $plano, 'tenant_owner', $actorId);
        });

        $data = $opcao['schedules'] ? $this->data($tenant, $this->manager->assinaturaVigente($tenant)?->pending_plan_effective_at) : null;

        return [
            'message' => $opcao['schedules'] ? "Troca para o plano {$plano->nome} agendada para {$data}." : "Plano alterado para {$plano->nome}.",
            'effect' => $opcao['effect'],
            'scheduled' => (bool) $opcao['schedules'],
        ];
    }

    /** @return array{message: string} */
    public function cancelarAgendamento(Tenant $tenant, ?string $actorId = null): array
    {
        $sub = $this->manager->assinaturaVigente($tenant);
        if (! $sub?->trocaAgendada()) {
            throw new SaasBillingActionException('Não há troca de plano agendada.', 422, 'not_scheduled');
        }
        $atual = SaasPlan::find($sub->saas_plan_id);

        $this->comLock($tenant, fn () => $this->manager->cancelScheduledChange($tenant, 'tenant_owner', $actorId));

        return ['message' => "Troca cancelada: você continua no plano {$atual?->nome}."];
    }

    private function comLock(Tenant $tenant, callable $acao): void
    {
        $lock = Cache::lock('saas-plan-change:'.$tenant->id, 120);
        if (! $lock->get()) {
            throw new SaasBillingActionException('Já estamos trocando o plano. Aguarde um instante.', 409, 'in_progress');
        }

        try {
            $acao();
        } catch (SaasBillingActionException $e) {
            throw $e; // mensagem já segura para o dono
        } catch (\RuntimeException) {
            // Erro cru do provider nunca vai para a tela; nada mudou localmente.
            throw new SaasBillingActionException('Não foi possível trocar o plano agora. Tente novamente em instantes.', 503, 'provider_error');
        } finally {
            $lock->release();
        }
    }

    /**
     * @param  array<string, int>  $usos
     * @return array<string, mixed>
     */
    private function opcao(Tenant $tenant, ?SaasSubscription $sub, ?SaasPlan $atual, ?SaasPlan $agendado, SaasPlan $p, array $usos, bool $dadosCompletos): array
    {
        $atualId = $atual?->id;
        $pago = (float) $p->preco > 0;
        $bloqueios = [];

        if ($agendado) {
            $bloqueios[] = [
                'code' => 'scheduled',
                'message' => "A troca para o plano {$agendado->nome} já está agendada. Cancele o agendamento para escolher outro plano.",
            ];
        }
        if ($p->price_on_request) {
            $bloqueios[] = ['code' => 'price_on_request', 'message' => 'Plano sob consulta: fale com a AW Code para contratar.'];
        }
        foreach (self::LIMITES as $recurso => [$coluna, $rotulo, $verbo]) {
            $limite = $p->limit($coluna);
            if ($limite !== null && $usos[$recurso] > $limite) {
                $excesso = $usos[$recurso] - $limite;
                $bloqueios[] = [
                    'code' => 'over_limit',
                    'message' => "Você tem {$usos[$recurso]} {$rotulo}; o plano {$p->nome} permite {$limite}. {$verbo} {$excesso} antes de trocar.",
                ];
            }
        }
        $agenda = $this->agendaRebaixamento($sub, $atual, $p);
        if ($pago && $p->id !== $atualId && ! $agenda && ! $dadosCompletos && $this->cobraNaHora($sub, $atual)) {
            $bloqueios[] = ['code' => 'missing_billing_data', 'message' => 'Complete os dados de cobrança antes de mudar para um plano pago.'];
        }

        $mesmo = $p->id === $atualId;

        return [
            'id' => $p->id,
            'nome' => $p->nome,
            'preco' => $p->price_on_request ? null : $p->preco,
            'priceOnRequest' => (bool) $p->price_on_request,
            'billingInterval' => $p->billingInterval()->value,
            'maxBarbers' => $p->max_barbers,
            'maxUsers' => $p->max_users,
            'maxClients' => $p->max_clients,
            'maxWhatsappMessages' => $p->max_whatsapp_messages,
            'features' => $this->recursos($p),
            'current' => $mesmo,
            // Plano atual com valor combinado: o que a barbearia paga de fato.
            'chargedPrice' => $mesmo && $sub?->temPrecoCombinado() ? number_format($sub->valorCobrado($p), 2, '.', '') : null,
            // Escolher este plano agenda a troca para o fim do período pago?
            'schedules' => ! $mesmo && $agenda,
            'blockers' => $mesmo ? [] : $bloqueios,
            // Recursos do plano atual que este não tem.
            'losses' => $atual ? array_values(array_diff($this->recursos($atual), $this->recursos($p))) : [],
            'notices' => $mesmo ? [] : $this->avisos($tenant, $atual, $p, $usos),
            'effect' => $mesmo ? '' : $this->efeito($tenant, $sub, $atual, $p, $agenda),
        ];
    }

    /** @return array{reason: string, message: string}|null */
    private function bloqueioGeral(Tenant $tenant, ?SaasSubscription $sub): ?array
    {
        $emAtraso = ['reason' => 'overdue', 'message' => 'Pague a mensalidade em aberto para poder trocar de plano.'];

        if ($tenant->coberta()) {
            $matriz = $tenant->pagador?->nome;

            return ['reason' => 'covered', 'message' => 'Esta unidade é paga pela matriz'.($matriz ? " {$matriz}" : '').'. A troca de plano é feita na matriz.'];
        }
        if ($sub === null) {
            $ultima = $tenant->currentSaasSubscription();

            return match ($ultima?->status) {
                SaasSubscriptionStatus::Suspended => $ultima->suspension_reason === 'financial'
                    ? $emAtraso
                    : ['reason' => 'suspended', 'message' => 'A troca de plano está indisponível enquanto a barbearia estiver suspensa. Fale com a AW Code.'],
                null => ['reason' => 'no_subscription', 'message' => 'Sua barbearia ainda não tem assinatura da plataforma. Fale com a AW Code.'],
                default => ['reason' => 'canceled', 'message' => 'A assinatura da plataforma foi encerrada. Fale com a AW Code para contratar de novo.'],
            };
        }

        if ($this->manager->pagaFiliais($tenant)) {
            return ['reason' => 'network_payer', 'message' => 'Sua barbearia paga também as unidades da rede. Para trocar de plano, fale com a AW Code.'];
        }
        if ($sub->temPrecoCombinado()) {
            return ['reason' => 'negotiated_price', 'message' => 'Sua barbearia tem um valor combinado com a AW Code. Para trocar de plano, fale com a gente.'];
        }
        if (! in_array($sub->status, [SaasSubscriptionStatus::Trialing, SaasSubscriptionStatus::Active], true)) {
            return $emAtraso;
        }
        if (SaasInvoice::where('saas_subscription_id', $sub->id)->where('status', SaasInvoiceStatus::Expired->value)->exists()) {
            return $emAtraso;
        }

        return null;
    }

    /**
     * Rebaixar (valor menor) com período já pago em curso: a troca espera o fim
     * do período, para o dono não perder no meio do mês o que já pagou.
     */
    private function agendaRebaixamento(?SaasSubscription $sub, ?SaasPlan $atual, SaasPlan $p): bool
    {
        return $sub !== null && $atual !== null
            && $sub->status === SaasSubscriptionStatus::Active
            && (float) $atual->preco > 0
            && $sub->current_period_end?->isFuture() === true
            && (float) $p->preco < (float) $atual->preco;
    }

    /** Ir para um plano pago agora gera cobrança imediata? (sem teste e sem recorrência ativa) */
    private function cobraNaHora(?SaasSubscription $sub, ?SaasPlan $atual): bool
    {
        if ($sub === null || $this->manager->trialEmAndamento($sub)) {
            return false;
        }

        return blank($sub->provider_subscription_id) || $atual === null || (float) $atual->preco <= 0;
    }

    private function efeito(Tenant $tenant, ?SaasSubscription $sub, ?SaasPlan $atual, SaasPlan $p, bool $agenda): string
    {
        $valor = $this->valor($p);

        if ($agenda) {
            $ate = $this->data($tenant, $sub->current_period_end);

            return (float) $p->preco <= 0
                ? "Você continua no plano {$atual->nome} até {$ate} (período já pago). Depois, passa para o {$p->nome}, sem cobrança: a cobrança recorrente é encerrada agora e a próxima mensalidade, cancelada."
                : "Você continua no plano {$atual->nome} até {$ate} (período já pago). Depois, passa para o {$p->nome}, e a próxima mensalidade já sai no valor novo ({$valor}), inclusive se já tiver sido emitida.";
        }
        if ((float) $p->preco <= 0) {
            return $sub?->provider_subscription_id
                ? 'Vale na hora: a cobrança recorrente é encerrada e as mensalidades em aberto são canceladas.'
                : 'Vale na hora e não há cobrança.';
        }
        if ($sub && $this->manager->trialEmAndamento($sub)) {
            return 'Seu teste grátis continua até '.$this->data($tenant, $sub->trial_ends_at)."; depois, a mensalidade será de {$valor}.";
        }
        if ($this->cobraNaHora($sub, $atual)) {
            return "Os recursos mudam na hora e a primeira mensalidade, de {$valor}, vence hoje.";
        }

        return "Os recursos mudam na hora; o novo valor ({$valor}) entra nas próximas mensalidades. Faturas já emitidas mantêm o valor anterior.";
    }

    /**
     * @param  array<string, int>  $usos
     * @return list<string>
     */
    private function avisos(Tenant $tenant, ?SaasPlan $atual, SaasPlan $p, array $usos): array
    {
        $avisos = [];
        if ($tenant->online_payment_enabled && ! $p->allow_online_payments) {
            $avisos[] = 'O pagamento online (PIX e cartão) deixa de ser oferecido aos clientes.';
        }
        if (($atual?->allow_online_payments ?? false) && ! $p->allow_online_payments) {
            $avisos[] = 'A venda de planos de assinatura pelo app é suspensa; quem já assina continua normalmente.';
        }
        $clientes = $p->max_clients;
        if ($clientes !== null && $usos['clients'] > $clientes) {
            $avisos[] = "Você tem {$usos['clients']} clientes; o plano {$p->nome} permite {$clientes}. Os atuais continuam, mas novos cadastros ficam bloqueados enquanto passar do limite.";
        }
        $limite = $p->max_whatsapp_messages;
        if ($limite !== null && $usos['whatsapp_messages'] >= $limite) {
            $avisos[] = $limite === 0
                ? 'Este plano não inclui mensagens de WhatsApp pela conta central.'
                : "Você já enviou {$usos['whatsapp_messages']} mensagens de WhatsApp este mês; com o limite de {$limite}, os envios param até o próximo mês.";
        }

        return $avisos;
    }

    /** Recursos do plano no mesmo vocabulário das telas (flags dedicadas + features). @return list<string> */
    private function recursos(SaasPlan $p): array
    {
        return array_values(array_unique(array_merge(
            $p->allow_online_payments ? ['online_payments'] : [],
            $p->allow_custom_whatsapp ? ['custom_whatsapp'] : [],
            array_values(array_filter((array) ($p->features ?? []), 'is_string')),
        )));
    }

    private function data(Tenant $tenant, ?\DateTimeInterface $quando): string
    {
        return $quando ? Carbon::instance($quando)->timezone($tenant->timezone ?: config('tenant.timezone'))->format('d/m/Y') : '';
    }

    private function valor(SaasPlan $p): string
    {
        $periodo = $p->billingInterval() === BillingInterval::Yearly ? 'ano' : 'mês';

        return 'R$ '.number_format((float) $p->preco, 2, ',', '.')."/{$periodo}";
    }
}
