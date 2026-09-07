<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\Caixa;
use App\Models\ComandaPagamento;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;

/**
 * Caixa do dia (um por barbearia). Abertura com fundo inicial, sangrias/
 * suprimentos e fechamento com conferência. Os totais por forma vêm dos
 * pagamentos de comanda vinculados ao caixa aberto.
 */
class CaixaController extends Controller
{
    public function atual()
    {
        return response()->json($this->resumo($this->caixaAberto()));
    }

    public function abrir(Request $request)
    {
        if ($this->caixaAberto()) {
            throw ValidationException::withMessages(['caixa' => 'Já existe um caixa aberto. Feche-o antes de abrir outro.']);
        }

        $data = $request->validate([
            'valorInicial' => ['required', 'numeric', 'min:0'],
        ]);

        $caixa = Caixa::create([
            'aberto_por_nome' => (string) ($request->user()->name ?? 'Operador'),
            'valor_inicial' => $data['valorInicial'],
            'status' => 'aberto',
            'aberto_em' => now(),
        ]);

        return response()->json($this->resumo($caixa->fresh()))->setStatusCode(201);
    }

    public function movimento(Request $request)
    {
        $caixa = $this->caixaAberto();
        if (! $caixa) {
            throw ValidationException::withMessages(['caixa' => 'Nenhum caixa aberto.']);
        }

        $data = $request->validate([
            'tipo' => ['required', Rule::in(['sangria', 'suprimento'])],
            'valor' => ['required', 'numeric', 'min:0.01'],
            'motivo' => ['nullable', 'string', 'max:200'],
        ]);

        $caixa->movimentos()->create([
            'tipo' => $data['tipo'],
            'valor' => $data['valor'],
            'motivo' => $data['motivo'] ?? null,
            'criado_por_nome' => (string) ($request->user()->name ?? 'Operador'),
        ]);

        return response()->json($this->resumo($caixa->fresh()))->setStatusCode(201);
    }

    public function fechar(Request $request)
    {
        $caixa = $this->caixaAberto();
        if (! $caixa) {
            throw ValidationException::withMessages(['caixa' => 'Nenhum caixa aberto.']);
        }

        $data = $request->validate([
            'valorInformado' => ['required', 'numeric', 'min:0'],
            'observacao' => ['nullable', 'string', 'max:200'],
        ]);

        $esperado = $this->resumo($caixa)['dinheiroEsperado'];
        $diferenca = round(((float) $data['valorInformado']) - $esperado, 2);

        $caixa->update([
            'status' => 'fechado',
            'fechado_em' => now(),
            'fechado_por_nome' => (string) ($request->user()->name ?? 'Operador'),
            'valor_informado' => $data['valorInformado'],
            'valor_esperado' => $esperado,
            'diferenca' => $diferenca,
            'observacao' => $data['observacao'] ?? null,
        ]);

        return response()->json([
            'fechado' => true,
            'valorEsperado' => $esperado,
            'valorInformado' => round((float) $data['valorInformado'], 2),
            'diferenca' => $diferenca,
        ]);
    }

    private function caixaAberto(): ?Caixa
    {
        return Caixa::where('status', 'aberto')->latest('aberto_em')->first();
    }

    /**
     * @return array<string, mixed>
     */
    private function resumo(?Caixa $caixa): array
    {
        if (! $caixa) {
            return ['aberto' => false];
        }

        $porForma = ComandaPagamento::where('caixa_id', $caixa->id)
            ->selectRaw('forma, SUM(valor) as total')
            ->groupBy('forma')
            ->pluck('total', 'forma');

        $pix = round((float) ($porForma['pix'] ?? 0), 2);
        $dinheiro = round((float) ($porForma['dinheiro'] ?? 0), 2);
        $cartao = round((float) ($porForma['cartao'] ?? 0), 2);
        $credito = round((float) ($porForma['credito'] ?? 0), 2);

        $sangrias = round((float) $caixa->movimentos()->where('tipo', 'sangria')->sum('valor'), 2);
        $suprimentos = round((float) $caixa->movimentos()->where('tipo', 'suprimento')->sum('valor'), 2);

        return [
            'aberto' => true,
            'id' => $caixa->id,
            'abertoPorNome' => $caixa->aberto_por_nome,
            'valorInicial' => round((float) $caixa->valor_inicial, 2),
            'abertoEm' => $caixa->aberto_em?->toIso8601String(),
            'totais' => [
                'pix' => $pix,
                'dinheiro' => $dinheiro,
                'cartao' => $cartao,
                'credito' => $credito,
                'total' => round($pix + $dinheiro + $cartao + $credito, 2),
            ],
            'sangrias' => $sangrias,
            'suprimentos' => $suprimentos,
            // Dinheiro que deve estar na gaveta ao fechar.
            'dinheiroEsperado' => round($caixa->valor_inicial + $dinheiro + $suprimentos - $sangrias, 2),
        ];
    }
}
