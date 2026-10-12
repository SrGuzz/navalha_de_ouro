<?php

namespace App\Http\Controllers\Api;

use App\Enums\PaymentStatus;
use App\Http\Controllers\Controller;
use App\Models\AssinaturaCobranca;
use App\Models\Cliente;
use App\Models\Comanda;
use App\Models\Payment;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use Illuminate\Support\Collection;
use Illuminate\Validation\Rule;

/**
 * Extrato do CLIENTE: todas as cobranças que ele já teve na barbearia, como um
 * extrato bancário — serviços pagos pelo app (`payments`), mensalidades da
 * assinatura (`assinatura_cobrancas`), atendimentos pagos no balcão (comandas
 * fechadas) e estornos como lançamentos de entrada.
 *
 * Só leitura. O cliente vê o próprio (identidade do token); a equipe com acesso
 * ao caixa (dono/gerente/recepção) vê o de qualquer cliente do tenant pelo
 * painel. Tenant pelo escopo. Nunca expõe dados do provider (ids, QR/copia e
 * cola, tokens).
 */
class ExtratoClienteController extends Controller
{
    private const POR_PAGINA = 20;

    /** Limite por fonte: o histórico de um cliente é pequeno; protege a consulta. */
    private const MAX_POR_FONTE = 1000;

    /** Área do cliente: o próprio extrato. */
    public function index(Request $request)
    {
        $cliente = $request->user();
        if (! $cliente instanceof Cliente) {
            abort(403, 'O extrato é da área do cliente.');
        }

        return $this->montar($request, $cliente);
    }

    /** Painel: extrato de um cliente do tenant (binding já filtrado pelo TenantScope). */
    public function doCliente(Request $request, Cliente $cliente)
    {
        return $this->montar($request, $cliente);
    }

    private function montar(Request $request, Cliente $cliente)
    {
        $filtros = $request->validate([
            'tipo' => ['nullable', Rule::in(['todos', 'servicos', 'assinatura', 'presencial', 'estornos'])],
            'page' => ['nullable', 'integer', 'min:1'],
        ]);
        $tipo = $filtros['tipo'] ?? 'todos';

        $lancamentos = $this->servicos($cliente)
            ->concat($this->assinatura($cliente))
            ->concat($this->presencial($cliente));
        $lancamentos = $lancamentos->concat($this->estornos($lancamentos));

        $resumo = $this->resumo($lancamentos);

        $filtrados = $lancamentos
            ->filter(fn (array $l) => match ($tipo) {
                'servicos' => $l['tipo'] === 'servico',
                'assinatura' => $l['tipo'] === 'assinatura',
                'presencial' => $l['tipo'] === 'presencial',
                'estornos' => $l['tipo'] === 'estorno',
                default => true,
            })
            ->sortByDesc(fn (array $l) => $l['data'].'|'.$l['id'])
            ->values();

        $pagina = (int) ($filtros['page'] ?? 1);
        $total = $filtrados->count();

        return response()->json([
            'resumo' => $resumo,
            'data' => $filtrados->forPage($pagina, self::POR_PAGINA)->values()->map(fn (array $l) => array_diff_key($l, ['_estorno' => 1])),
            'meta' => [
                'currentPage' => $pagina,
                'lastPage' => max(1, (int) ceil($total / self::POR_PAGINA)),
                'perPage' => self::POR_PAGINA,
                'total' => $total,
            ],
        ]);
    }

    /** Serviços cobrados pelo app (PIX/cartão do agendamento). */
    private function servicos(Cliente $cliente): Collection
    {
        return Payment::where('cliente_id', $cliente->id)
            ->with(['agendamento' => fn ($q) => $q->with('barbeiro:id,nome')])
            ->latest()
            ->limit(self::MAX_POR_FONTE)
            ->get()
            ->map(function (Payment $p) {
                $ag = $p->agendamento;
                $status = $this->status($p->status, $p->status === PaymentStatus::Pending && $p->expires_at?->isPast());

                return [
                    'id' => 'pag_'.$p->id,
                    'tipo' => 'servico',
                    'titulo' => $ag?->servico_nome ?: 'Serviço',
                    'detalhe' => $ag ? trim(($ag->barbeiro?->nome ? $ag->barbeiro->nome.' · ' : '').'atendimento em '.$ag->data?->format('d/m/Y').' às '.$this->hora($ag->inicio_min)) : null,
                    'valor' => number_format((float) $p->amount, 2, '.', ''),
                    'sentido' => 'saida',
                    'status' => $status,
                    'metodo' => $this->metodo($p->method?->value),
                    'data' => ($p->paid_at ?? $p->created_at)?->toIso8601String(),
                    'vencimento' => $p->status === PaymentStatus::Pending ? $p->expires_at?->toIso8601String() : null,
                    'partes' => [],
                    '_estorno' => $p->status === PaymentStatus::Refunded ? ($p->refunded_at ?? $p->updated_at)?->toIso8601String() : null,
                ];
            });
    }

    /** Mensalidades da assinatura (Plano Clube). */
    private function assinatura(Cliente $cliente): Collection
    {
        return AssinaturaCobranca::where('cliente_id', $cliente->id)
            ->latest()
            ->limit(self::MAX_POR_FONTE)
            ->get()
            ->map(function (AssinaturaCobranca $c) {
                $data = $c->paid_at ?? ($c->due_date ? Carbon::parse($c->due_date->toDateString().' 12:00:00') : $c->created_at);

                return [
                    'id' => 'ass_'.$c->id,
                    'tipo' => 'assinatura',
                    'titulo' => 'Assinatura '.($c->plano_nome ?: 'do plano'),
                    'detalhe' => $c->due_date ? 'Mensalidade com vencimento em '.$c->due_date->format('d/m/Y') : 'Mensalidade',
                    'valor' => number_format((float) $c->amount, 2, '.', ''),
                    'sentido' => 'saida',
                    'status' => $this->status($c->status, false, assinatura: true),
                    'metodo' => $this->metodo($c->method?->value),
                    'data' => $data?->toIso8601String(),
                    'vencimento' => in_array($c->status, [PaymentStatus::Pending, PaymentStatus::Expired, PaymentStatus::Failed], true) ? $c->due_date?->toDateString() : null,
                    'partes' => [],
                    '_estorno' => $c->status === PaymentStatus::Refunded ? ($c->refunded_at ?? $c->updated_at)?->toIso8601String() : null,
                ];
            });
    }

    /** Atendimentos pagos no balcão (comanda fechada com pagamento). */
    private function presencial(Cliente $cliente): Collection
    {
        return Comanda::where('cliente_id', $cliente->id)
            ->where('status', 'fechada')
            ->with(['itens', 'pagamentos'])
            ->latest('fechada_em')
            ->limit(self::MAX_POR_FONTE)
            ->get()
            ->filter(fn (Comanda $c) => $c->pagamentos->sum('valor') > 0)
            ->map(function (Comanda $c) {
                $formas = $c->pagamentos->groupBy('forma')->map(fn ($g) => round($g->sum('valor'), 2));
                $itens = $c->itens->map(fn ($i) => ($i->quantidade > 1 ? $i->quantidade.'× ' : '').$i->nome.($i->coberto ? ' (plano)' : ($i->payment_id ? ' (pago pelo site)' : '')));

                return [
                    'id' => 'com_'.$c->id,
                    'tipo' => 'presencial',
                    'titulo' => 'Atendimento na barbearia',
                    'detalhe' => trim(($c->barbeiro_nome ? $c->barbeiro_nome.' · ' : '').$itens->implode(', ')),
                    'valor' => number_format((float) $c->pagamentos->sum('valor'), 2, '.', ''),
                    'sentido' => 'saida',
                    'status' => 'pago',
                    'metodo' => $formas->count() > 1 ? 'misto' : $this->metodo((string) $formas->keys()->first()),
                    'data' => ($c->fechada_em ?? $c->updated_at)?->toIso8601String(),
                    'vencimento' => null,
                    'partes' => $formas->map(fn ($valor, $forma) => ['metodo' => $this->metodo((string) $forma), 'valor' => number_format($valor, 2, '.', '')])->values()->all(),
                    '_estorno' => null,
                ];
            })
            ->values();
    }

    /** Cada cobrança estornada gera um lançamento de ENTRADA na data do estorno. */
    private function estornos(Collection $lancamentos): Collection
    {
        return $lancamentos
            ->filter(fn (array $l) => $l['_estorno'] !== null)
            ->map(fn (array $l) => [
                'id' => 'est_'.$l['id'],
                'tipo' => 'estorno',
                'titulo' => 'Estorno · '.$l['titulo'],
                'detalhe' => 'Valor devolvido pela forma de pagamento original.',
                'valor' => $l['valor'],
                'sentido' => 'entrada',
                'status' => 'estornado',
                'metodo' => $l['metodo'],
                'data' => $l['_estorno'],
                'vencimento' => null,
                'partes' => [],
                '_estorno' => null,
            ])
            ->values();
    }

    /** @return array<string, mixed> */
    private function resumo(Collection $lancamentos): array
    {
        $desde = now()->subMonths(12);
        $noPeriodo = $lancamentos->filter(fn (array $l) => $l['data'] && Carbon::parse($l['data'])->greaterThanOrEqualTo($desde));

        // Saídas efetivas: pagas (e as que depois foram estornadas — o estorno
        // entra como lançamento próprio de entrada).
        $pago = $noPeriodo->where('sentido', 'saida')->whereIn('status', ['pago', 'estornado'])->sum(fn ($l) => (float) $l['valor']);
        $estornado = $noPeriodo->where('tipo', 'estorno')->sum(fn ($l) => (float) $l['valor']);
        $abertos = $lancamentos->whereIn('status', ['pendente', 'vencido']);

        return [
            'desde' => $desde->toDateString(),
            'pago' => number_format($pago, 2, '.', ''),
            'estornado' => number_format($estornado, 2, '.', ''),
            'liquido' => number_format($pago - $estornado, 2, '.', ''),
            'emAberto' => ['quantidade' => $abertos->count(), 'valor' => number_format($abertos->sum(fn ($l) => (float) $l['valor']), 2, '.', '')],
        ];
    }

    private function status(?PaymentStatus $status, bool $expirouAgora, bool $assinatura = false): string
    {
        if ($expirouAgora) {
            return 'expirado';
        }

        return match ($status) {
            PaymentStatus::Paid => 'pago',
            PaymentStatus::Refunded => 'estornado',
            PaymentStatus::Failed => 'recusado',
            PaymentStatus::Cancelled => 'cancelado',
            // Mensalidade vencida continua devida; PIX de agendamento expirado não.
            PaymentStatus::Expired => $assinatura ? 'vencido' : 'expirado',
            default => 'pendente',
        };
    }

    private function metodo(?string $metodo): ?string
    {
        return match ($metodo) {
            'pix' => 'pix',
            'credit_card', 'cartao' => 'cartao',
            'boleto' => 'boleto',
            'dinheiro' => 'dinheiro',
            'credito' => 'credito',
            default => null,
        };
    }

    private function hora(?int $minutos): string
    {
        $m = (int) $minutos;

        return sprintf('%02d:%02d', intdiv($m, 60), $m % 60);
    }
}
