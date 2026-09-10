<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Http\Resources\PlanoResource;
use App\Models\Plano;
use App\Models\PlanoServico;
use App\Models\Assinatura;
use App\Support\CurrentTenant;
use App\Support\Memberships\MembershipBillingException;
use App\Support\Memberships\MembershipManager;
use App\Support\Payments\PaymentNotConfiguredException;
use App\Support\Tenant\TenantAudit;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;

class PlanoController extends Controller
{
    public function index()
    {
        return PlanoResource::collection(
            Plano::with(['itens', 'assinaturas'])->orderBy('preco_mensal')->get()
        );
    }

    public function store(Request $request)
    {
        $data = $this->validatePlano($request);

        $plano = Plano::create([
            'nome' => $data['nome'],
            'preco_mensal' => $data['precoMensal'],
            'ciclo' => $data['ciclo'] ?? 'mensal',
            'beneficios_extras' => $data['beneficiosExtras'] ?? null,
        ]);

        $this->syncItens($plano, $data['servicosIncluidos'] ?? []);

        return (new PlanoResource($plano->load(['itens', 'assinaturas'])))
            ->response()->setStatusCode(201);
    }

    public function update(Request $request, Plano $plano)
    {
        $data = $this->validatePlano($request, partial: true);

        $tenant = app(CurrentTenant::class)->getOrFail();
        $newPrice = (float) ($data['precoMensal'] ?? $plano->preco_mensal);
        $newCycle = (string) ($data['ciclo'] ?? $plano->ciclo);
        $commercialTermsChanged = $newPrice !== (float) $plano->preco_mensal || $newCycle !== $plano->ciclo;
        $updateExisting = $commercialTermsChanged
            && $tenant->membership_plan_change_policy === 'update_existing';
        $membershipManager = MembershipManager::for($tenant);
        $remoteUpdated = [];

        if ($updateExisting) {
            try {
                $remoteUpdated = $membershipManager->updatePlanTerms($plano, $newPrice, $newCycle);
            } catch (MembershipBillingException|PaymentNotConfiguredException $e) {
                throw ValidationException::withMessages([
                    'precoMensal' => 'O plano não foi alterado porque uma assinatura não pôde ser atualizada no Asaas: '.$e->getMessage(),
                ]);
            }
        }

        try {
            DB::transaction(function () use ($plano, $data, $updateExisting, $newPrice, $newCycle) {
                $plano->update(array_filter([
                    'nome' => $data['nome'] ?? null,
                    'preco_mensal' => $data['precoMensal'] ?? null,
                    'ciclo' => $data['ciclo'] ?? null,
                    'beneficios_extras' => $data['beneficiosExtras'] ?? null,
                ], fn ($v) => $v !== null));

                if (array_key_exists('servicosIncluidos', $data)) {
                    $plano->itens()->delete();
                    $this->syncItens($plano, $data['servicosIncluidos']);
                }

                $subscriptionUpdates = [];
                if (array_key_exists('nome', $data)) {
                    $subscriptionUpdates['plano_nome'] = $data['nome'];
                }
                if ($updateExisting) {
                    $subscriptionUpdates['contracted_price'] = $newPrice;
                    $subscriptionUpdates['billing_cycle'] = $newCycle;
                }
                if ($subscriptionUpdates !== []) {
                    Assinatura::where('plano_id', $plano->id)
                        ->whereIn('status', ['ativo', 'inadimplente'])
                        ->update($subscriptionUpdates);
                }
            });
        } catch (\Throwable $e) {
            if ($remoteUpdated !== []) {
                $membershipManager->rollbackPlanTerms($remoteUpdated);
            }
            throw $e;
        }

        TenantAudit::log('membership_plan_changed', 'plano', $plano->id, [
            'commercial_terms_changed' => $commercialTermsChanged,
            'policy' => $tenant->membership_plan_change_policy ?: 'preserve_existing',
            'existing_subscriptions_updated' => $updateExisting,
        ]);

        return new PlanoResource($plano->fresh()->load(['itens', 'assinaturas']));
    }

    private function validatePlano(Request $request, bool $partial = false): array
    {
        $req = $partial ? 'sometimes' : 'required';

        return $request->validate([
            'nome' => [$req, 'string'],
            'precoMensal' => [$req, 'numeric', 'min:0'],
            'ciclo' => ['sometimes', 'in:mensal,trimestral,anual'],
            'beneficiosExtras' => ['sometimes', 'nullable', 'string'],
            'servicosIncluidos' => ['sometimes', 'array'],
            'servicosIncluidos.*.servicoId' => ['nullable', 'string'],
            'servicosIncluidos.*.servicoNome' => ['nullable', 'string'],
            'servicosIncluidos.*.quantidade' => ['nullable'],
        ]);
    }

    private function syncItens(Plano $plano, array $itens): void
    {
        foreach ($itens as $item) {
            $qtd = $item['quantidade'] ?? null;
            PlanoServico::create([
                'plano_id' => $plano->id,
                'servico_id' => $item['servicoId'] ?? null,
                'servico_nome' => $item['servicoNome'] ?? '',
                'quantidade' => ($qtd === 'ilimitado' || $qtd === null) ? null : (int) $qtd,
            ]);
        }
    }
}
