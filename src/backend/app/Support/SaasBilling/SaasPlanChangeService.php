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
use Illuminate\Support\Facades\Cache;

/**
 * Troca do plano da plataforma pelo DONO (área Faturas). A troca em si é a
 * mesma do painel da plataforma (SaasBillingManager::changePlan: remote-first,
 * valor sempre do SaasPlan, sem pró-rata); aqui ficam as regras de
 * autoatendimento, calculadas no servidor e mostradas antes de confirmar:
 *
 *  - só com a mensalidade em dia (trial ou ativa, sem fatura vencida);
 *  - o uso atual cabe nos limites do plano novo (profissionais, acessos,
 *    clientes) — rebaixar nunca apaga nem desativa nada sozinho;
 *  - plano pago cobrado na hora exige os dados de cobrança completos;
 *  - planos sob consulta são contratados com a AW Code.
 */
class SaasPlanChangeService
{
    /** Limites que travam o rebaixamento: recurso do UsageLimitManager → coluna do plano + texto. */
    private const LIMITES = [
        'barbers' => ['max_barbers', 'profissionais ativos', 'Desative'],
        'users' => ['max_users', 'acessos ao painel', 'Remova'],
        'clients' => ['max_clients', 'clientes cadastrados', 'Remova'],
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
        $atual = $sub ? SaasPlan::find($sub->saas_plan_id) : PlanFeatureManager::for($tenant)->plan();
        $bloqueio = $this->bloqueioGeral($tenant, $sub);
        // Só leitura: consultar os planos não cria perfil de cobrança.
        $dadosCompletos = (bool) SaasBillingProfile::where('tenant_id', $tenant->id)
            ->where('provider', config('saas_billing.provider'))->first()?->dadosDeCobrancaCompletos();
        $uso = UsageLimitManager::for($tenant);
        $usos = array_map(fn (string $recurso) => $uso->usage($recurso)['used'], array_combine(array_keys(self::LIMITES), array_keys(self::LIMITES)));
        $mensagens = $uso->usage('whatsapp_messages')['used'];

        $planos = SaasPlan::where('ativo', true)->orderBy('price_on_request')->orderBy('preco')->get();

        return [
            'currentPlanId' => $atual?->id,
            'blocked' => $bloqueio,
            'billingComplete' => $dadosCompletos,
            'plans' => $planos->map(fn (SaasPlan $p) => $this->opcao($tenant, $sub, $atual, $p, $usos, $mensagens, $dadosCompletos))->values()->all(),
        ];
    }

    /**
     * @return array{message: string, effect: string}
     */
    public function trocar(Tenant $tenant, SaasPlan $plano, ?string $actorId = null): array
    {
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

        $lock = Cache::lock('saas-plan-change:'.$tenant->id, 120);
        if (! $lock->get()) {
            throw new SaasBillingActionException('Já estamos trocando o plano. Aguarde um instante.', 409, 'in_progress');
        }

        try {
            $this->manager->changePlan($tenant, $plano, 'tenant_owner', $actorId);
        } catch (\RuntimeException) {
            // Erro cru do provider nunca vai para a tela; nada mudou localmente.
            throw new SaasBillingActionException('Não foi possível trocar o plano agora. Tente novamente em instantes.', 503, 'provider_error');
        } finally {
            $lock->release();
        }

        return ['message' => "Plano alterado para {$plano->nome}.", 'effect' => $opcao['effect']];
    }

    /**
     * @param  array<string, int>  $usos
     * @return array<string, mixed>
     */
    private function opcao(Tenant $tenant, ?SaasSubscription $sub, ?SaasPlan $atual, SaasPlan $p, array $usos, int $mensagens, bool $dadosCompletos): array
    {
        $atualId = $atual?->id;
        $pago = (float) $p->preco > 0;
        $bloqueios = [];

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
        if ($pago && $p->id !== $atualId && ! $dadosCompletos && $this->cobraNaHora($sub, $atual)) {
            $bloqueios[] = ['code' => 'missing_billing_data', 'message' => 'Complete os dados de cobrança antes de mudar para um plano pago.'];
        }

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
            'current' => $p->id === $atualId,
            'blockers' => $p->id === $atualId ? [] : $bloqueios,
            // Recursos do plano atual que este não tem.
            'losses' => $atual ? array_values(array_diff($this->recursos($atual), $this->recursos($p))) : [],
            'notices' => $p->id === $atualId ? [] : $this->avisos($tenant, $p, $mensagens),
            'effect' => $p->id === $atualId ? '' : $this->efeito($tenant, $sub, $atual, $p),
        ];
    }

    /** @return array{reason: string, message: string}|null */
    private function bloqueioGeral(Tenant $tenant, ?SaasSubscription $sub): ?array
    {
        $emAtraso = ['reason' => 'overdue', 'message' => 'Pague a mensalidade em aberto para poder trocar de plano.'];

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

        if (! in_array($sub->status, [SaasSubscriptionStatus::Trialing, SaasSubscriptionStatus::Active], true)) {
            return $emAtraso;
        }
        if (SaasInvoice::where('saas_subscription_id', $sub->id)->where('status', SaasInvoiceStatus::Expired->value)->exists()) {
            return $emAtraso;
        }

        return null;
    }

    /** Ir para um plano pago agora gera cobrança imediata? (sem teste e sem recorrência ativa) */
    private function cobraNaHora(?SaasSubscription $sub, ?SaasPlan $atual): bool
    {
        if ($sub === null || $this->manager->trialEmAndamento($sub)) {
            return false;
        }

        return blank($sub->provider_subscription_id) || $atual === null || (float) $atual->preco <= 0;
    }

    private function efeito(Tenant $tenant, ?SaasSubscription $sub, ?SaasPlan $atual, SaasPlan $p): string
    {
        $valor = $this->valor($p);

        if ((float) $p->preco <= 0) {
            return $sub?->provider_subscription_id
                ? 'Vale na hora: a cobrança recorrente é encerrada e as mensalidades em aberto são canceladas.'
                : 'Vale na hora e não há cobrança.';
        }
        if ($sub && $this->manager->trialEmAndamento($sub)) {
            $fim = $sub->trial_ends_at->copy()->timezone($tenant->timezone ?: config('tenant.timezone'))->format('d/m/Y');

            return "Seu teste grátis continua até {$fim}; depois, a mensalidade será de {$valor}.";
        }
        if ($this->cobraNaHora($sub, $atual)) {
            return "Os recursos mudam na hora e a primeira mensalidade, de {$valor}, vence hoje.";
        }

        return "Os recursos mudam na hora; o novo valor ({$valor}) entra nas próximas mensalidades. Faturas já emitidas mantêm o valor anterior.";
    }

    /** @return list<string> */
    private function avisos(Tenant $tenant, SaasPlan $p, int $mensagens): array
    {
        $avisos = [];
        if ($tenant->online_payment_enabled && ! $p->allow_online_payments) {
            $avisos[] = 'O pagamento online (PIX e cartão) deixa de ser oferecido aos clientes.';
        }
        $limite = $p->max_whatsapp_messages;
        if ($limite !== null && $mensagens >= $limite) {
            $avisos[] = $limite === 0
                ? 'Este plano não inclui mensagens de WhatsApp pela conta central.'
                : "Você já enviou {$mensagens} mensagens de WhatsApp este mês; com o limite de {$limite}, os envios param até o próximo mês.";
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

    private function valor(SaasPlan $p): string
    {
        $periodo = $p->billingInterval() === BillingInterval::Yearly ? 'ano' : 'mês';

        return 'R$ '.number_format((float) $p->preco, 2, ',', '.')."/{$periodo}";
    }
}
