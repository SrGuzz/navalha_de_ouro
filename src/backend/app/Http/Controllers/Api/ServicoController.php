<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Http\Resources\ServicoResource;
use App\Models\Agendamento;
use App\Models\Plano;
use App\Models\Servico;
use App\Support\Tenant\TenantAudit;
use Illuminate\Http\Request;
use Illuminate\Validation\ValidationException;

class ServicoController extends Controller
{
    public function index()
    {
        return ServicoResource::collection(Servico::orderBy('created_at')->get());
    }

    /**
     * Serviços mais agendados nos últimos 90 dias (vitrine: destaques da home).
     * Público, então devolve só a ORDEM dos ids — nunca as contagens, que
     * revelariam o movimento da barbearia. Cancelados não contam; no-show conta
     * (o horário foi reservado). Só serviços ativos e não excluídos.
     */
    public function maisUsados(Request $request)
    {
        $limite = min(max((int) $request->query('limite', 5), 1), 20);

        $ids = Agendamento::query()
            ->whereNotNull('servico_id')
            ->where('status', '!=', 'cancelado')
            ->whereDate('data', '>=', now(config('tenant.timezone'))->subDays(90)->toDateString())
            ->whereIn('servico_id', Servico::query()->where('ativo', true)->select('id'))
            ->groupBy('servico_id')
            ->orderByRaw('count(*) desc')
            ->orderBy('servico_id')
            ->limit($limite)
            ->pluck('servico_id');

        return response()->json(['ids' => $ids->values()]);
    }

    public function store(Request $request)
    {
        $data = $request->validate($this->regras(), $this->mensagens());

        $servico = Servico::create([
            'nome' => $data['nome'],
            'duracao_min' => $data['duracaoMin'],
            'preco' => $data['preco'],
            'comissao_pct' => $data['comissaoPct'],
            'tipo' => $data['tipo'],
            'ativo' => $data['ativo'] ?? true,
            'cobre_por_assinatura' => $data['cobrePorAssinatura'] ?? false,
            'conta_fidelidade' => $data['contaFidelidade'] ?? true,
        ]);

        return (new ServicoResource($servico))->response()->setStatusCode(201);
    }

    /**
     * Aceita edição parcial — o switch do card manda só `ativo`, o diálogo
     * manda o resto. Cada campo presente passa pelas MESMAS regras da criação:
     * antes, o update deixava gravar duração 0 ou comissão 300%.
     */
    public function update(Request $request, Servico $servico)
    {
        $data = $request->validate($this->regras(parcial: true), $this->mensagens());

        // Desmarcar "Incluído nos planos" com o serviço ainda em algum plano
        // deixaria o plano oferecendo um serviço fora da assinatura.
        if (($data['cobrePorAssinatura'] ?? null) === false && $servico->cobre_por_assinatura) {
            $this->exigirForaDosPlanos($servico, 'cobrePorAssinatura', 'desmarcar esta opção');
        }

        $servico->update(array_filter([
            'nome' => $data['nome'] ?? null,
            'duracao_min' => $data['duracaoMin'] ?? null,
            'preco' => $data['preco'] ?? null,
            'comissao_pct' => $data['comissaoPct'] ?? null,
            'tipo' => $data['tipo'] ?? null,
            'ativo' => array_key_exists('ativo', $data) ? $data['ativo'] : null,
            'cobre_por_assinatura' => array_key_exists('cobrePorAssinatura', $data) ? $data['cobrePorAssinatura'] : null,
            'conta_fidelidade' => array_key_exists('contaFidelidade', $data) ? $data['contaFidelidade'] : null,
        ], fn ($v) => $v !== null));

        return new ServicoResource($servico->fresh());
    }

    /**
     * Exclusão LÓGICA: o serviço some do catálogo, do agendamento e da escolha
     * de planos, mas continua no banco — agendamentos, comandas e relatórios
     * antigos seguem enxergando-o. Bloqueada enquanto estiver em algum plano.
     */
    public function destroy(Servico $servico)
    {
        $this->exigirForaDosPlanos($servico, 'servico', 'excluir');

        $servico->delete();
        TenantAudit::log('servico_excluido', 'servico', $servico->id, ['nome' => $servico->nome]);

        return response()->noContent();
    }

    private function exigirForaDosPlanos(Servico $servico, string $campo, string $acao): void
    {
        $planos = Plano::whereHas('itens', fn ($q) => $q->where('servico_id', $servico->id))
            ->orderBy('nome')
            ->pluck('nome');

        if ($planos->isNotEmpty()) {
            throw ValidationException::withMessages([
                $campo => "Este serviço faz parte do(s) plano(s) {$planos->implode(', ')}. Remova-o dos planos antes de {$acao}.",
            ]);
        }
    }

    /**
     * @return array<string, mixed>
     */
    private function regras(bool $parcial = false): array
    {
        $obrigatorio = $parcial ? 'sometimes' : 'required';

        return [
            'nome' => [$obrigatorio, 'string', 'min:2', 'max:120'],
            'duracaoMin' => [$obrigatorio, 'integer', 'min:5', 'max:480'],
            'preco' => [$obrigatorio, 'numeric', 'min:0', 'max:100000'],
            'comissaoPct' => [$obrigatorio, 'integer', 'min:0', 'max:100'],
            'tipo' => [$obrigatorio, 'in:servico,combo'],
            'ativo' => ['sometimes', 'boolean'],
            'cobrePorAssinatura' => ['sometimes', 'boolean'],
            'contaFidelidade' => ['sometimes', 'boolean'],
        ];
    }

    /**
     * @return array<string, string>
     */
    private function mensagens(): array
    {
        return [
            'nome.required' => 'Informe o nome do serviço.',
            'nome.min' => 'O nome deve ter ao menos 2 caracteres.',
            'duracaoMin.required' => 'Informe a duração.',
            'duracaoMin.min' => 'A duração mínima é de 5 minutos.',
            'duracaoMin.max' => 'A duração máxima é de 8 horas.',
            'preco.required' => 'Informe o preço.',
            'preco.min' => 'O preço não pode ser negativo.',
            'comissaoPct.min' => 'A comissão não pode ser negativa.',
            'comissaoPct.max' => 'A comissão não pode passar de 100%.',
            'tipo.in' => 'Tipo inválido — use serviço ou combo.',
        ];
    }
}
