<?php

namespace App\Http\Controllers\Api\Platform;

use App\Http\Controllers\Controller;
use App\Models\SaasPlan;
use App\Models\SaasSubscription;
use App\Support\Platform\PlatformAudit;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;

/**
 * Administração dos planos SaaS. Sem exclusão física — planos com histórico de
 * assinatura são apenas desativados (ativo = false).
 */
class SaasPlanController extends Controller
{
    public function index()
    {
        return response()->json(SaasPlan::orderBy('price_on_request')->orderBy('preco')->get()->map(fn (SaasPlan $p) => $this->payload($p)));
    }

    public function show(SaasPlan $saasPlan)
    {
        return response()->json($this->payload($saasPlan));
    }

    public function store(Request $request)
    {
        $data = $this->validar($request);
        $plan = SaasPlan::create($this->fromInput($data));

        PlatformAudit::log($request->user()->id, 'saas_plan_created', 'saas_plan', $plan->id);

        return response()->json($this->payload($plan), 201);
    }

    public function update(Request $request, SaasPlan $saasPlan)
    {
        $data = $this->validar($request, $saasPlan);
        // A renovação usa o ciclo do plano: trocar mensal↔anual com assinaturas
        // vigentes daria um ano a quem pagou um mês (e vice-versa).
        if ($data['billingInterval'] !== $saasPlan->billingInterval()->value
            // Conta também quem tem rebaixamento agendado para este plano.
            && SaasSubscription::where(fn ($q) => $q->where('saas_plan_id', $saasPlan->id)->orWhere('pending_saas_plan_id', $saasPlan->id))
                ->whereNull('ended_at')->exists()) {
            throw ValidationException::withMessages([
                'billingInterval' => 'Este plano tem assinaturas: o ciclo de cobrança não pode mudar. Crie um plano novo com o outro ciclo.',
            ]);
        }
        $saasPlan->update($this->fromInput($data));

        PlatformAudit::log($request->user()->id, 'saas_plan_updated', 'saas_plan', $saasPlan->id);

        return response()->json($this->payload($saasPlan->fresh()));
    }

    /** Ativa/desativa (nunca apaga — preserva histórico de assinaturas). */
    public function toggle(Request $request, SaasPlan $saasPlan)
    {
        $saasPlan->update(['ativo' => ! $saasPlan->ativo]);
        PlatformAudit::log($request->user()->id, 'saas_plan_toggled', 'saas_plan', $saasPlan->id, ['ativo' => $saasPlan->ativo]);

        return response()->json($this->payload($saasPlan->fresh()));
    }

    /**
     * @return array<string, mixed>
     */
    private function validar(Request $request, ?SaasPlan $plan = null): array
    {
        return $request->validate([
            'nome' => ['required', 'string', 'max:80'],
            'slug' => ['nullable', 'string', 'max:80', Rule::unique('saas_plans', 'slug')->ignore($plan?->id)],
            'preco' => ['required', 'numeric', 'min:0'],
            'priceOnRequest' => ['boolean'],
            'billingInterval' => ['required', Rule::in(['monthly', 'yearly'])],
            'trialDays' => ['required', 'integer', 'min:0', 'max:365'],
            'maxBarbers' => ['nullable', 'integer', 'min:0'],
            'maxUsers' => ['nullable', 'integer', 'min:0'],
            'maxClients' => ['nullable', 'integer', 'min:0'],
            'maxWhatsappMessages' => ['nullable', 'integer', 'min:0'],
            'allowCustomWhatsapp' => ['boolean'],
            'allowOnlinePayments' => ['boolean'],
            'features' => ['array'],
            'features.*' => ['string'],
            'ativo' => ['boolean'],
        ]);
    }

    /**
     * @param  array<string, mixed>  $data
     * @return array<string, mixed>
     */
    private function fromInput(array $data): array
    {
        // Limites aceitam null de propósito (= ilimitado): quando enviados, valem
        // mesmo vazios; os demais campos só entram quando vierem preenchidos.
        $limites = [];
        foreach (['maxBarbers' => 'max_barbers', 'maxUsers' => 'max_users', 'maxClients' => 'max_clients', 'maxWhatsappMessages' => 'max_whatsapp_messages'] as $campo => $coluna) {
            if (array_key_exists($campo, $data)) {
                $limites[$coluna] = $data[$campo];
            }
        }

        return $limites + array_filter([
            'nome' => $data['nome'] ?? null,
            'slug' => $data['slug'] ?? null,
            'preco' => $data['preco'] ?? null,
            'price_on_request' => $data['priceOnRequest'] ?? null,
            'billing_interval' => $data['billingInterval'] ?? null,
            'trial_days' => $data['trialDays'] ?? null,
            'allow_custom_whatsapp' => $data['allowCustomWhatsapp'] ?? null,
            'allow_online_payments' => $data['allowOnlinePayments'] ?? null,
            'features' => $data['features'] ?? null,
            'ativo' => $data['ativo'] ?? null,
        ], fn ($v) => $v !== null);
    }

    /**
     * @return array<string, mixed>
     */
    private function payload(SaasPlan $p): array
    {
        return [
            'id' => $p->id,
            'nome' => $p->nome,
            'slug' => $p->slug,
            'preco' => $p->preco,
            'priceOnRequest' => (bool) $p->price_on_request,
            'billingInterval' => $p->billingInterval()->value,
            'trialDays' => $p->trial_days,
            'maxBarbers' => $p->max_barbers,
            'maxUsers' => $p->max_users,
            'maxClients' => $p->max_clients,
            'maxWhatsappMessages' => $p->max_whatsapp_messages,
            'allowCustomWhatsapp' => (bool) $p->allow_custom_whatsapp,
            'allowOnlinePayments' => (bool) $p->allow_online_payments,
            'features' => $p->features ?? [],
            'ativo' => (bool) $p->ativo,
        ];
    }
}
