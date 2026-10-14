<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Http\Resources\AssinanteResource;
use App\Models\Assinatura;
use App\Models\Cliente;
use App\Models\CustomerCard;
use App\Models\Plano;
use App\Support\CurrentTenant;
use App\Support\Memberships\MembershipBillingException;
use App\Support\Memberships\MembershipEntitlementService;
use App\Support\Memberships\MembershipManager;
use App\Support\Payments\PaymentNotConfiguredException;
use Illuminate\Http\Request;
use Illuminate\Validation\ValidationException;

class AssinanteController extends Controller
{
    public function index(Request $request)
    {
        $query = Assinatura::query()->orderBy(
            Cliente::select('nome')->whereColumn('clientes.id', 'assinaturas.cliente_id'),
        );

        // Cliente vê só a PRÓPRIA assinatura; a equipe vê todas.
        $actor = $request->user();
        if ($actor instanceof Cliente) {
            $query->where('cliente_id', $actor->id);
        }

        return AssinanteResource::collection($query->with(['card', 'cliente', 'plano.itens'])->get());
    }

    public function store(Request $request, CustomerCardController $cards)
    {
        $cliente = $this->cliente($request);
        $data = $request->validate([
            'planoId' => ['required', 'string'],
            'cardId' => ['nullable', 'string'],
        ]);
        // Plano excluído (lógico) ou desativado não aceita nova assinatura nem
        // troca para ele; quem já assina segue normalmente.
        $plano = Plano::find($data['planoId']);
        if ($plano === null || ! $plano->ativo) {
            throw ValidationException::withMessages(['planoId' => 'Este plano não está mais disponível.']);
        }
        // Venda de planos é recurso do plano da plataforma (pagamento online).
        // Quem já assina continua podendo trocar de plano, cartão ou cancelar.
        $jaAssina = Assinatura::where('cliente_id', $cliente->id)->whereIn('status', ['ativo', 'inadimplente'])->exists();
        if (! $jaAssina && ! app(CurrentTenant::class)->getOrFail()->hasFeature('online_payments')) {
            throw ValidationException::withMessages(['planoId' => 'Esta barbearia não está vendendo planos pelo app no momento.']);
        }
        $savedCard = null;
        $payload = null;

        if (filled($data['cardId'] ?? null)) {
            $savedCard = CustomerCard::findOrFail($data['cardId']);
            abort_unless($savedCard->cliente_id === $cliente->id, 404);
        } else {
            $payload = $cards->cardPayload($request, $cliente);
        }

        try {
            $subscription = MembershipManager::for(app(CurrentTenant::class)->getOrFail())
                ->subscribe($cliente, $plano, $payload, $request->ip(), $savedCard);
        } catch (MembershipBillingException $e) {
            throw ValidationException::withMessages(['subscription' => $e->getMessage()]);
        } catch (PaymentNotConfiguredException $e) {
            return response()->json(['message' => $e->getMessage()], 503);
        }

        return (new AssinanteResource($subscription))->response()->setStatusCode(201);
    }

    public function changeCard(Request $request, Assinatura $assinante)
    {
        $cliente = $this->cliente($request);
        abort_unless($assinante->cliente_id === $cliente->id, 404);
        $data = $request->validate(['cardId' => ['required', 'string']]);
        $card = CustomerCard::findOrFail($data['cardId']);
        abort_unless($card->cliente_id === $cliente->id, 404);

        try {
            return new AssinanteResource(
                MembershipManager::for(app(CurrentTenant::class)->getOrFail())
                    ->changeCard($cliente, $assinante, $card, $request->ip())
            );
        } catch (MembershipBillingException $e) {
            throw ValidationException::withMessages(['subscription' => $e->getMessage()]);
        }
    }

    public function destroy(Request $request, Assinatura $assinante)
    {
        $cliente = $this->cliente($request);
        abort_unless($assinante->cliente_id === $cliente->id, 404);
        try {
            $subscription = MembershipManager::for(app(CurrentTenant::class)->getOrFail())
                ->cancel($cliente, $assinante);
        } catch (MembershipBillingException $e) {
            throw ValidationException::withMessages(['subscription' => $e->getMessage()]);
        }

        return new AssinanteResource($subscription);
    }

    public function update(Request $request, Assinatura $assinante)
    {
        $data = $request->validate([
            'status' => ['sometimes', 'in:ativo,inadimplente,cancelado'],
            'usoCicloLabel' => ['sometimes', 'string'],
            'proximaCobranca' => ['sometimes', 'string'],
        ]);

        $cancelando = ($data['status'] ?? null) === 'cancelado' && $assinante->status !== 'cancelado';
        $assinante->update(array_filter([
            'status' => $data['status'] ?? null,
            'uso_ciclo_label' => $data['usoCicloLabel'] ?? null,
            'proxima_cobranca' => $data['proximaCobranca'] ?? null,
        ], fn ($v) => $v !== null));
        if ($cancelando) {
            app(MembershipEntitlementService::class)->liberarHorariosForaDoPeriodo($assinante);
        }

        return new AssinanteResource($assinante->fresh());
    }

    private function cliente(Request $request): Cliente
    {
        $actor = $request->user();
        abort_unless($actor instanceof Cliente, 403, 'Apenas clientes podem contratar ou cancelar planos.');

        return $actor;
    }
}
