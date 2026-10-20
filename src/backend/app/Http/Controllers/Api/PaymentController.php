<?php

namespace App\Http\Controllers\Api;

use App\Enums\PaymentMethod;
use App\Enums\PaymentStatus;
use App\Http\Controllers\Controller;
use App\Http\Resources\PaymentResource;
use App\Models\Agendamento;
use App\Models\Cliente;
use App\Models\CustomerCard;
use App\Models\Payment;
use App\Models\Servico;
use App\Support\CurrentTenant;
use App\Support\Payments\MetodosOnline;
use App\Support\Payments\PaymentDeclinedException;
use App\Support\Payments\PaymentManager;
use App\Support\Payments\PaymentNeedsDocumentException;
use App\Support\Payments\PaymentNotConfiguredException;
use App\Support\Payments\PaymentRefundService;
use App\Support\Tenant\ProtecaoFaltas;
use Illuminate\Http\Request;
use Illuminate\Validation\ValidationException;

/**
 * Cobrança PIX de um agendamento e consulta de status. O status NUNCA é definido
 * pelo frontend — só o webhook (fonte da verdade) muda para `paid`.
 */
class PaymentController extends Controller
{
    public function store(Agendamento $agendamento)
    {
        $tenant = app(CurrentTenant::class)->getOrFail();

        if (! $tenant->pagamentoOnlineAtivo()) {
            throw ValidationException::withMessages(['pagamento' => 'Pagamento online não está habilitado para esta barbearia.']);
        }

        // Prazo vencido libera (cancela) o horário: um PIX novo seria pago sem
        // horário nenhum. Só cobra o que ainda espera pagamento — ou a
        // diferença de um horário pelo plano, que já está confirmado.
        if ($this->cobraDiferencaDoPlano($agendamento)) {
            // segue: o horário fica confirmado pelo plano, pague ou não a diferença
        } elseif (! in_array($agendamento->status, ['agendado', 'aguardando_pagamento'], true)) {
            throw ValidationException::withMessages(['pagamento' => $agendamento->status === 'cancelado'
                ? 'O tempo para pagar terminou e o horário foi liberado. Escolha o horário de novo.'
                : 'Este agendamento não está aguardando pagamento.']);
        }

        // Voltar à tela do PIX (recarregar, "Pagar agora" em Meus agendamentos)
        // reaproveita a cobrança ainda válida: nada de dois QR Codes para o
        // mesmo horário.
        $pendente = Payment::where('agendamento_id', $agendamento->id)
            ->where('method', PaymentMethod::Pix)
            ->where('status', PaymentStatus::Pending)
            ->whereNotNull('pix_payload')
            ->where(fn ($q) => $q->whereNull('expires_at')->orWhere('expires_at', '>', now()))
            ->latest()
            ->first();
        if ($pendente) {
            return (new PaymentResource($pendente))->response()->setStatusCode(200);
        }

        try {
            $payment = PaymentManager::for($tenant)->createPixPayment($agendamento);
        } catch (PaymentNeedsDocumentException) {
            throw ValidationException::withMessages([
                'cpf' => 'Informe seu CPF no seu perfil para pagar com PIX.',
            ]);
        } catch (PaymentNotConfiguredException) {
            return response()->json(['message' => 'Recebimento não configurado para esta barbearia.'], 503);
        }

        if ($payment->status === PaymentStatus::Failed) {
            return response()->json(['message' => 'Não foi possível gerar a cobrança agora. Tente novamente.'], 502);
        }

        return (new PaymentResource($payment))->response()->setStatusCode(201);
    }

    /**
     * Pagamento À VISTA no cartão (sem parcelamento) com um cartão da carteira
     * do cliente — o cartão novo é cadastrado antes, em POST /cartoes, então o
     * dado cru do cartão nunca passa por aqui. Só o próprio cliente paga.
     */
    public function storeCard(Request $request, Agendamento $agendamento)
    {
        $cliente = $request->user();
        abort_unless($cliente instanceof Cliente && $agendamento->cliente_id === $cliente->id, 404);

        $tenant = app(CurrentTenant::class)->getOrFail();
        if (! $tenant->pagamentoOnlineAtivo()) {
            throw ValidationException::withMessages(['pagamento' => 'Pagamento online não está habilitado para esta barbearia.']);
        }

        $data = $request->validate(['cardId' => ['required', 'string']], ['cardId.required' => 'Escolha um cartão.']);
        $card = CustomerCard::find($data['cardId']);
        abort_unless($card && $card->cliente_id === $cliente->id, 404);

        if (! $this->cobraDiferencaDoPlano($agendamento) && $agendamento->status !== 'agendado') {
            throw ValidationException::withMessages(['pagamento' => 'Este agendamento não está aguardando pagamento.']);
        }

        try {
            $payment = PaymentManager::for($tenant)->createCardPayment($agendamento, $card, (string) $request->ip());
        } catch (PaymentDeclinedException $e) {
            throw ValidationException::withMessages(['pagamento' => $e->getMessage()]);
        } catch (PaymentNeedsDocumentException) {
            throw ValidationException::withMessages(['cpf' => 'Informe seu CPF no seu perfil para pagar com cartão.']);
        } catch (PaymentNotConfiguredException $e) {
            return response()->json(['message' => $e->getMessage()], 503);
        }

        return (new PaymentResource($payment))->response()->setStatusCode(201);
    }

    /**
     * Métodos de pagamento online disponíveis nesta barbearia (público, sem
     * segredos) — a tela de agendamento só oferece o que realmente funciona.
     */
    public function metodos(Request $request)
    {
        $tenant = app(CurrentTenant::class)->getOrFail();
        $resposta = MetodosOnline::para($tenant);

        // Proteção contra faltas: para este cliente, "pagar na barbearia" vale?
        $cliente = $request->user('sanctum');
        $cliente = $cliente instanceof Cliente ? $cliente : null;
        $sinal = ProtecaoFaltas::for($tenant)->exigeSinal($cliente);
        $resposta['sinalObrigatorio'] = $sinal;
        $resposta['local'] = ! $sinal;
        $resposta['bloqueado'] = (bool) $cliente?->estaBloqueado();

        // Com ?agendamento= (do próprio cliente, pelo plano): o valor da
        // diferença que será cobrada online — mesma regra da cobrança.
        if (($id = $request->query('agendamento')) && $cliente) {
            $agendamento = Agendamento::whereKey($id)->where('cliente_id', $cliente->id)->first();
            $diferenca = $agendamento?->diferencaDoPlanoCents();
            if ($diferenca !== null) {
                $resposta['valor'] = $tenant->paymentPolicy()->chargeableCents($diferenca) / 100;

                return response()->json($resposta);
            }
        }

        // Com ?servicoId=, informa o valor que SERÁ cobrado online (preço cheio
        // ou só o sinal, conforme a política da barbearia) — a mesma regra da
        // cobrança, para a tela nunca mostrar um valor diferente do debitado.
        // ?adicionais=id1,id2 soma os serviços adicionais do mesmo horário.
        if ($servicoId = $request->query('servicoId')) {
            $servico = Servico::find($servicoId);
            $extras = array_filter(explode(',', (string) $request->query('adicionais', '')));
            $precoExtras = $extras ? (float) Servico::whereIn('id', array_slice($extras, 0, 3))->where('ativo', true)->sum('preco') : 0.0;
            $resposta['valor'] = $servico
                ? $tenant->paymentPolicy()->chargeableCents((int) round(((float) $servico->preco + $precoExtras) * 100)) / 100
                : null;
        }

        return response()->json($resposta);
    }

    /**
     * Horário pelo plano com extras fora dele: a diferença pode ser paga
     * online uma vez (sem outra cobrança confirmada). Sem diferença → 422.
     */
    private function cobraDiferencaDoPlano(Agendamento $agendamento): bool
    {
        $diferenca = $agendamento->diferencaDoPlanoCents();
        if ($diferenca === null) {
            return false;
        }
        if ($diferenca <= 0 || ! in_array($agendamento->status, ['agendado', 'confirmado'], true)) {
            throw ValidationException::withMessages(['pagamento' => 'Este horário não tem valor a pagar online.']);
        }
        if (Payment::where('agendamento_id', $agendamento->id)->where('status', PaymentStatus::Paid)->whereNull('refunded_at')->exists()) {
            throw ValidationException::withMessages(['pagamento' => 'A diferença deste horário já foi paga.']);
        }

        return true;
    }

    public function show(Payment $payment)
    {
        $operation = $payment->refundOperation;
        if (($operation && ($operation->needs_verification || ($operation->intent && ! $operation->finalized_at)))
            || (! $operation && $payment->status === PaymentStatus::Refunded)) {
            try {
                app(PaymentRefundService::class)->reconcile($payment);
            } catch (\Throwable $e) {
                report($e); // A lookup failure never proves a failed or completed refund.
            }
            $payment = $payment->fresh();
        }

        return new PaymentResource($payment);
    }
}
