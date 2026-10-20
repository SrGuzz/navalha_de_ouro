<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Http\Resources\ComandaResource;
use App\Models\Agendamento;
use App\Models\Barbeiro;
use App\Models\Caixa;
use App\Models\Cliente;
use App\Models\Comanda;
use App\Models\ComandaItem;
use App\Models\Produto;
use App\Models\Servico;
use App\Support\Payments\ComandaPagaPeloSite;
use App\Support\Payments\PaymentRefundService;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;

class ComandaController extends Controller
{
    public function index()
    {
        return ComandaResource::collection(
            Comanda::with('itens')->orderBy('numero')->get()
        );
    }

    /**
     * Abre uma comanda — a partir de um agendamento (herda cliente/barbeiro e já
     * lança o serviço) ou avulsa (walk-in, escolhendo o cliente).
     */
    public function store(Request $request)
    {
        $data = $request->validate([
            'agendamentoId' => ['nullable', 'string'],
            'clienteId' => ['required_without:agendamentoId', 'nullable', 'string'],
            'barbeiroId' => ['nullable', 'string'],
        ], [
            'clienteId.required_without' => 'Selecione um cliente para abrir a comanda.',
        ]);

        $agendamento = ! empty($data['agendamentoId']) ? Agendamento::find($data['agendamentoId']) : null;

        // Uma comanda aberta por atendimento — reaproveita se já existir.
        if ($agendamento) {
            $this->assertBeneficioReservado($agendamento);
            app(PaymentRefundService::class)->assertMutable($agendamento);
            $existente = Comanda::with('itens')->where('agendamento_id', $agendamento->id)
                ->where('status', 'aberta')->first();
            if ($existente) {
                return new ComandaResource($existente);
            }
        }

        $cliente = ($agendamento?->cliente_id ?? $data['clienteId'] ?? null)
            ? Cliente::find($agendamento->cliente_id ?? $data['clienteId'])
            : null;
        if (! $cliente) {
            throw ValidationException::withMessages(['clienteId' => 'Cliente não encontrado.']);
        }

        $barbeiroId = $agendamento?->barbeiro_id ?? ($data['barbeiroId'] ?? null);
        $barbeiro = $barbeiroId && $barbeiroId !== 'any' ? Barbeiro::find($barbeiroId) : null;

        $comanda = DB::transaction(function () use ($cliente, $barbeiro, $agendamento) {
            if ($agendamento) {
                $agendamento = Agendamento::whereKey($agendamento->id)->lockForUpdate()->firstOrFail();
                $this->assertBeneficioReservado($agendamento);
                app(PaymentRefundService::class)->assertMutable($agendamento);
                // A transfer may have committed after the preliminary lookup.
                // Authorship follows the appointment reread under this lock.
                $barbeiro = $agendamento->barbeiro_id ? Barbeiro::find($agendamento->barbeiro_id) : null;
            }
            $comanda = Comanda::create([
                'numero' => (string) (Comanda::count() + 1),
                'cliente_id' => $cliente->id,
                'cliente_nome' => $cliente->nome,
                'barbeiro_id' => $barbeiro?->id,
                'barbeiro_nome' => $barbeiro?->nome ?? '—',
                'agendamento_id' => $agendamento?->id,
                'status' => 'aberta',
                'assinante' => (bool) $cliente->plano_id,
            ]);

            // Vindo da agenda: já lança o serviço do atendimento na comanda.
            if ($agendamento && $agendamento->servico_nome) {
                $servico = $agendamento->servico_id ? Servico::withTrashed()->find($agendamento->servico_id) : null;
                // Agendamento pago pelo plano: o uso já foi validado e contado na
                // reserva — o serviço entra coberto (R$ 0,00), sem cobrar de novo.
                $pagoPeloPlano = $agendamento->assinante && $agendamento->forma_pagamento === 'plano';
                $pagamento = ComandaPagaPeloSite::pagamentoDo($agendamento);
                // Legado/encaixe sem preço conhecido não é serviço gratuito.
                // Deixa a comanda aberta e vazia para a equipe lançar um item;
                // cobertura de plano ou quitação confirmada continuam válidas.
                if (! $servico && ! $pagoPeloPlano && ! $pagamento) {
                    return $comanda;
                }
                $adicionais = $agendamento->adicionais();
                $comanda->itens()->create([
                    // Com adicionais, servico_nome é "Corte + Barba": cada um vira um item.
                    'nome' => $adicionais && $servico ? $servico->nome : $agendamento->servico_nome,
                    'tipo' => 'servico',
                    'quantidade' => 1,
                    'servico_id' => $agendamento->servico_id,
                    'valor' => $servico?->preco ?? 0,
                    'coberto' => $pagoPeloPlano,
                    'observacao' => $pagoPeloPlano ? 'Incluído no plano' : null,
                ]);
                foreach ($adicionais as $extra) {
                    $comanda->itens()->create([
                        'nome' => $extra['nome'],
                        'tipo' => 'servico',
                        'quantidade' => 1,
                        'servico_id' => $extra['servicoId'],
                        'valor' => $extra['preco'],
                        // Extra coberto pelo plano na reserva também entra sem cobrar.
                        'coberto' => $pagoPeloPlano && ($extra['plano'] ?? false) === true,
                        'observacao' => $pagoPeloPlano && ($extra['plano'] ?? false) === true ? 'Incluído no plano' : null,
                    ]);
                }

                // Pago pelo site na hora de marcar: os serviços entram quitados.
                if ($pagamento) {
                    ComandaPagaPeloSite::marcar($comanda, $agendamento, $pagamento);
                }
            }

            return $comanda;
        });

        return (new ComandaResource($comanda->fresh()->load('itens')))->response()->setStatusCode(201);
    }

    private function assertBeneficioReservado(Agendamento $agendamento): void
    {
        if ($agendamento->status === 'cancelado' && $agendamento->assinante && $agendamento->forma_pagamento === 'plano') {
            throw ValidationException::withMessages([
                'agendamentoId' => 'Este agendamento foi cancelado e seu uso do plano foi devolvido. Reabra o agendamento para revalidar o benefício antes de abrir a comanda.',
            ]);
        }
    }

    /** Lança um item (serviço ou produto). Produto baixa o estoque. */
    public function adicionarItem(Request $request, Comanda $comanda)
    {
        $this->assertAberta($comanda);

        $data = $request->validate([
            'tipo' => ['required', Rule::in(['servico', 'produto'])],
            'servicoId' => ['nullable', 'string', 'required_if:tipo,servico'],
            'produtoId' => ['nullable', 'string', 'required_if:tipo,produto'],
            'quantidade' => ['sometimes', 'integer', 'min:1', 'max:99'],
            'observacao' => ['nullable', 'string', 'max:200'],
        ]);
        $quantidade = $data['quantidade'] ?? 1;

        DB::transaction(function () use ($comanda, $data, $quantidade) {
            if ($data['tipo'] === 'produto') {
                $produto = Produto::where('id', $data['produtoId'])->lockForUpdate()->first();
                if (! $produto) {
                    throw ValidationException::withMessages(['produtoId' => 'Produto não encontrado.']);
                }
                if ($produto->quantidade < $quantidade) {
                    throw ValidationException::withMessages([
                        'produtoId' => "Estoque insuficiente de {$produto->nome} (disponível: {$produto->quantidade}).",
                    ]);
                }
                $produto->decrement('quantidade', $quantidade);

                $comanda->itens()->create([
                    'nome' => $produto->nome,
                    'tipo' => 'produto',
                    'quantidade' => $quantidade,
                    'produto_id' => $produto->id,
                    'valor' => $produto->venda ?? 0,
                    'coberto' => false,
                    'observacao' => $data['observacao'] ?? null,
                ]);

                return;
            }

            $servico = Servico::find($data['servicoId']);
            if (! $servico) {
                throw ValidationException::withMessages(['servicoId' => 'Serviço não encontrado.']);
            }
            $comanda->itens()->create([
                'nome' => $servico->nome,
                'tipo' => 'servico',
                'quantidade' => $quantidade,
                'servico_id' => $servico->id,
                'valor' => $servico->preco,
                'coberto' => false,
                'observacao' => $data['observacao'] ?? null,
            ]);
        });

        return (new ComandaResource($comanda->fresh()->load('itens')))->response()->setStatusCode(201);
    }

    /** Remove um item. Produto devolve a quantidade ao estoque. */
    public function removerItem(Comanda $comanda, ComandaItem $item)
    {
        if ($item->comanda_id !== $comanda->id) {
            abort(404);
        }
        $this->assertAberta($comanda);

        DB::transaction(function () use ($item) {
            if ($item->tipo === 'produto' && $item->produto_id) {
                Produto::where('id', $item->produto_id)->increment('quantidade', $item->quantidade);
            }
            $item->delete();
        });

        return new ComandaResource($comanda->fresh()->load('itens'));
    }

    /**
     * Recebe o pagamento e fecha a comanda. Aceita várias formas (dividido) e
     * créditos do cliente — a soma precisa bater com o total. Créditos são
     * debitados do saldo do cliente na mesma transação.
     */
    public function pagar(Request $request, Comanda $comanda)
    {
        // Sem pagamentos só quando não há nada a cobrar (tudo pelo plano ou pago pelo site).
        $data = $request->validate([
            'pagamentos' => ['present', 'array'],
            'pagamentos.*.forma' => ['required', Rule::in(['pix', 'dinheiro', 'cartao', 'credito'])],
            'pagamentos.*.valor' => ['required', 'numeric', 'min:0.01'],
        ]);

        $comanda = DB::transaction(function () use ($comanda, $data) {
            // O binding pode ter sido lido antes de outra requisição fechar a comanda.
            $comanda = Comanda::whereKey($comanda->id)->lockForUpdate()->firstOrFail();
            $this->assertAberta($comanda);
            $comanda->load('itens');
            // Itens cobertos pelo plano ou pagos pelo site não entram no valor a pagar.
            $total = round($comanda->itens->sum(fn ($i) => $i->coberto || $i->payment_id ? 0 : $i->valor * $i->quantidade), 2);
            $soma = round(collect($data['pagamentos'])->sum('valor'), 2);

            if ($comanda->itens->isEmpty()) {
                throw ValidationException::withMessages(['pagamentos' => 'Lance ao menos um item antes de fechar a comanda.']);
            }
            if (abs($soma - $total) > 0.001) {
                throw ValidationException::withMessages([
                    'pagamentos' => 'A soma dos pagamentos deve ser igual ao total da comanda.',
                ]);
            }

            $creditoUsado = round(collect($data['pagamentos'])->where('forma', 'credito')->sum('valor'), 2);
            $cliente = null;
            if ($creditoUsado > 0) {
                // Trava o saldo antes dos inserts: duas comandas do mesmo cliente
                // precisam validar créditos em sequência, sem upgrade de lock da FK.
                $cliente = $comanda->cliente_id ? Cliente::whereKey($comanda->cliente_id)->lockForUpdate()->first() : null;
                if (! $cliente) {
                    throw ValidationException::withMessages(['pagamentos' => 'Comanda sem cliente vinculado para usar créditos.']);
                }
                if (round((float) $cliente->creditos, 2) + 0.001 < $creditoUsado) {
                    throw ValidationException::withMessages(['pagamentos' => 'Créditos insuficientes do cliente.']);
                }
            }

            // Vincula o recebimento ao caixa aberto (se houver), para os totais do dia.
            $caixaId = Caixa::where('status', 'aberto')->latest('aberto_em')->value('id');

            foreach ($data['pagamentos'] as $p) {
                $comanda->pagamentos()->create(['forma' => $p['forma'], 'valor' => $p['valor'], 'caixa_id' => $caixaId]);
            }
            if ($creditoUsado > 0 && $cliente) {
                $cliente->decrement('creditos', $creditoUsado);
            }
            $comanda->update(['status' => 'fechada', 'fechada_em' => now()]);

            return $comanda;
        });

        return new ComandaResource($comanda->fresh()->load('itens'));
    }

    public function update(Request $request, Comanda $comanda)
    {
        $data = $request->validate([
            'status' => ['sometimes', 'in:aberta,fechada'],
        ]);

        $comanda->update($data);

        return new ComandaResource($comanda->fresh()->load('itens'));
    }

    private function assertAberta(Comanda $comanda): void
    {
        if ($comanda->status !== 'aberta') {
            throw ValidationException::withMessages(['comanda' => 'A comanda já foi fechada.']);
        }
    }
}
