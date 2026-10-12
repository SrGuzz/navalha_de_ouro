<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\Despesa;
use App\Models\DespesaFixa;
use App\Support\CurrentTenant;
use App\Support\Tenant\TenantAudit;
use Carbon\CarbonImmutable;
use Illuminate\Database\UniqueConstraintViolationException;
use Illuminate\Http\Request;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;

/**
 * Despesas da barbearia (dono e gerente): o que foi lançado no mês e as
 * despesas fixas, que entram no mês com um clique. O lucro sai em
 * Relatórios › Faturamento › Lucro.
 */
class DespesaController extends Controller
{
    private const MENSAGENS = [
        'descricao.required' => 'Descreva a despesa.',
        'descricao.min' => 'Descreva a despesa.',
        'categoria.required' => 'Escolha a categoria.',
        'categoria.in' => 'Escolha uma categoria da lista.',
        'valor.required' => 'Informe o valor.',
        'valor.min' => 'O valor precisa ser maior que zero.',
        'valor.max' => 'Confira o valor: está alto demais.',
        'data.required' => 'Informe o dia.',
        'data.date_format' => 'Informe o dia.',
        'dia.required' => 'Informe o dia do mês.',
        'dia.between' => 'O dia do mês vai de 1 a 31.',
        'forma.in' => 'Escolha uma forma de pagamento da lista.',
        'mes.date_format' => 'Escolha o mês.',
    ];

    public function index(Request $request)
    {
        $request->validate(['mes' => ['sometimes', 'date_format:Y-m']], self::MENSAGENS);
        $hoje = $this->hoje();
        $mes = $request->query('mes') ?: substr($hoje, 0, 7);

        $despesas = Despesa::query()->where('competencia', $mes)->orderBy('data')->orderBy('created_at')->get();
        $lancadas = $despesas->whereNotNull('despesa_fixa_id')->keyBy('despesa_fixa_id');
        $fixas = DespesaFixa::query()->orderByDesc('ativa')->orderBy('dia')->orderBy('descricao')->get();
        $anterior = CarbonImmutable::parse("{$mes}-01")->subMonthNoOverflow()->format('Y-m');
        $linhas = $despesas->map(fn (Despesa $d) => $this->dados($d, $hoje));
        $aPagar = $linhas->where('paga', false);
        $atrasadas = $linhas->where('situacao', 'atrasada');

        return response()->json([
            'mes' => $mes,
            'hoje' => $hoje,
            'despesas' => $linhas->values(),
            'fixas' => $fixas->map(fn (DespesaFixa $f) => $this->dadosFixa($f) + ['lancadaId' => $lancadas->get($f->id)?->id])->values(),
            'totais' => [
                'total' => round($linhas->sum('valor'), 2),
                'pagas' => round($linhas->where('paga', true)->sum('valor'), 2),
                'aPagar' => ['quantidade' => $aPagar->count(), 'valor' => round($aPagar->sum('valor'), 2)],
                'atrasadas' => ['quantidade' => $atrasadas->count(), 'valor' => round($atrasadas->sum('valor'), 2)],
                'porCategoria' => $linhas->groupBy('categoria')
                    ->map(fn ($l, $categoria) => ['categoria' => $categoria, 'valor' => round($l->sum('valor'), 2), 'quantidade' => $l->count()])
                    ->sortByDesc('valor')->values(),
            ],
            'anterior' => ['mes' => $anterior, 'total' => round((float) Despesa::query()->where('competencia', $anterior)->sum('valor'), 2)],
        ]);
    }

    public function store(Request $request)
    {
        $data = $request->validate($this->regras() + ['repetirTodoMes' => ['sometimes', 'boolean']], self::MENSAGENS);

        $despesa = DB::transaction(function () use ($data, $request) {
            $fixa = null;
            if (! empty($data['repetirTodoMes'])) {
                $fixa = DespesaFixa::create([
                    'descricao' => $data['descricao'], 'categoria' => $data['categoria'], 'valor' => $data['valor'],
                    'dia' => (int) substr($data['data'], 8, 2), 'forma' => $data['forma'] ?? null, 'ativa' => true,
                ]);
            }

            return Despesa::create([
                'data' => $data['data'], 'descricao' => $data['descricao'], 'categoria' => $data['categoria'], 'valor' => $data['valor'],
                'forma' => $data['forma'] ?? null, 'paga' => $data['paga'] ?? true, 'observacao' => $data['observacao'] ?? null,
                'despesa_fixa_id' => $fixa?->id, 'criado_por' => $request->user()?->id,
            ]);
        });
        TenantAudit::log('despesa_lancada', 'despesa', $despesa->id, ['categoria' => $despesa->categoria, 'valor' => $despesa->valor, 'data' => $despesa->data?->toDateString()]);

        return response()->json($this->dados($despesa, $this->hoje()), 201);
    }

    public function update(Request $request, Despesa $despesa)
    {
        $data = $request->validate(array_map(fn ($r) => ['sometimes', ...array_diff($r, ['required'])], $this->regras()), self::MENSAGENS);
        $antes = $despesa->only(['data', 'descricao', 'categoria', 'valor', 'forma', 'paga']);

        $despesa->fill(array_filter([
            'data' => $data['data'] ?? null, 'descricao' => $data['descricao'] ?? null, 'categoria' => $data['categoria'] ?? null,
            'valor' => $data['valor'] ?? null,
        ], fn ($v) => $v !== null));
        foreach (['forma', 'observacao', 'paga'] as $campo) {
            if (array_key_exists($campo, $data)) {
                $despesa->{$campo} = $data[$campo];
            }
        }

        // Uma despesa fixa entra uma vez por mês: mudar o mês não pode duplicar.
        $novoMes = $despesa->data?->format('Y-m');
        if ($despesa->despesa_fixa_id && $despesa->isDirty('data') && $novoMes !== $despesa->getOriginal('competencia')
            && Despesa::withTrashed()->where('despesa_fixa_id', $despesa->despesa_fixa_id)->where('competencia', $novoMes)->whereKeyNot($despesa->id)->exists()) {
            throw ValidationException::withMessages(['data' => 'Esta despesa fixa já está lançada nesse mês.']);
        }
        $despesa->save();

        $mudou = array_keys(array_diff_assoc(array_map('strval', $despesa->only(array_keys($antes))), array_map('strval', $antes)));
        if ($mudou) {
            TenantAudit::log('despesa_alterada', 'despesa', $despesa->id, ['campos' => $mudou, 'valor' => $despesa->valor]);
        }

        return response()->json($this->dados($despesa->fresh(), $this->hoje()));
    }

    public function destroy(Despesa $despesa)
    {
        $despesa->delete();
        TenantAudit::log('despesa_excluida', 'despesa', $despesa->id, ['categoria' => $despesa->categoria, 'valor' => $despesa->valor, 'data' => $despesa->data?->toDateString()]);

        return response()->noContent();
    }

    // ------------------------------------------------------------- fixas

    public function storeFixa(Request $request)
    {
        $data = $request->validate($this->regrasFixa() + ['lancarNoMes' => ['sometimes', 'nullable', 'date_format:Y-m']], self::MENSAGENS);
        $fixa = DespesaFixa::create([
            'descricao' => $data['descricao'], 'categoria' => $data['categoria'], 'valor' => $data['valor'],
            'dia' => $data['dia'], 'forma' => $data['forma'] ?? null, 'ativa' => true,
        ]);
        TenantAudit::log('despesa_fixa_criada', 'despesa_fixa', $fixa->id, ['categoria' => $fixa->categoria, 'valor' => $fixa->valor, 'dia' => $fixa->dia]);
        if (! empty($data['lancarNoMes'])) {
            $this->lancar(collect([$fixa]), $data['lancarNoMes'], $request->user()?->id);
        }

        return response()->json($this->dadosFixa($fixa), 201);
    }

    public function updateFixa(Request $request, DespesaFixa $despesaFixa)
    {
        $regras = array_map(fn ($r) => ['sometimes', ...array_diff($r, ['required'])], $this->regrasFixa());
        $data = $request->validate($regras + ['ativa' => ['sometimes', 'boolean']], self::MENSAGENS);
        $despesaFixa->update($data);
        TenantAudit::log('despesa_fixa_alterada', 'despesa_fixa', $despesaFixa->id, ['campos' => array_keys($data)]);

        return response()->json($this->dadosFixa($despesaFixa->fresh()));
    }

    /** Excluir a fixa não apaga o que já foi lançado: os lançamentos ficam, sem o vínculo. */
    public function destroyFixa(DespesaFixa $despesaFixa)
    {
        DB::transaction(function () use ($despesaFixa) {
            Despesa::withTrashed()->where('despesa_fixa_id', $despesaFixa->id)->update(['despesa_fixa_id' => null]);
            $despesaFixa->delete();
        });
        TenantAudit::log('despesa_fixa_excluida', 'despesa_fixa', $despesaFixa->id, ['descricao' => $despesaFixa->descricao]);

        return response()->noContent();
    }

    /** Lança no mês as fixas ativas que ainda não estão nele (todas ou as escolhidas). */
    public function lancarFixas(Request $request)
    {
        $data = $request->validate([
            'mes' => ['required', 'date_format:Y-m'],
            'ids' => ['sometimes', 'array'],
            'ids.*' => ['string'],
        ], self::MENSAGENS + ['mes.required' => 'Escolha o mês.']);
        $fixas = DespesaFixa::query()->where('ativa', true)
            ->when(isset($data['ids']), fn ($q) => $q->whereIn('id', $data['ids']))->get();
        $lancadas = $this->lancar($fixas, $data['mes'], $request->user()?->id);

        return response()->json(['mes' => $data['mes'], 'lancadas' => $lancadas]);
    }

    /** @param  Collection<int, DespesaFixa>  $fixas */
    private function lancar($fixas, string $mes, ?int $usuario): int
    {
        $hoje = $this->hoje();
        $lancadas = 0;
        foreach ($fixas as $fixa) {
            $existente = Despesa::withTrashed()->where('despesa_fixa_id', $fixa->id)->where('competencia', $mes)->first();
            if ($existente && ! $existente->trashed()) {
                continue;
            }
            $dia = $fixa->dataEm($mes);
            $campos = [
                'data' => $dia, 'descricao' => $fixa->descricao, 'categoria' => $fixa->categoria, 'valor' => $fixa->valor,
                'forma' => $fixa->forma, 'paga' => $dia <= $hoje, 'despesa_fixa_id' => $fixa->id, 'criado_por' => $usuario,
            ];
            try {
                if ($existente) {
                    // Excluída antes neste mês e lançada de novo: volta com os valores atuais da fixa.
                    $existente->restore();
                    $existente->update($campos);
                    $despesa = $existente;
                } else {
                    $despesa = Despesa::create($campos);
                }
            } catch (UniqueConstraintViolationException) {
                continue; // outro clique lançou ao mesmo tempo
            }
            $lancadas++;
            TenantAudit::log('despesa_lancada', 'despesa', $despesa->id, ['categoria' => $despesa->categoria, 'valor' => $despesa->valor, 'data' => $dia, 'fixa' => $fixa->id]);
        }

        return $lancadas;
    }

    // ----------------------------------------------------------- apoio

    /** @return array<string, list<mixed>> */
    private function regras(): array
    {
        return [
            'data' => ['required', 'date_format:Y-m-d'],
            'descricao' => ['required', 'string', 'min:2', 'max:120'],
            'categoria' => ['required', Rule::in(Despesa::CATEGORIAS)],
            'valor' => ['required', 'numeric', 'min:0.01', 'max:9999999'],
            'forma' => ['nullable', Rule::in(Despesa::FORMAS)],
            'paga' => ['boolean'],
            'observacao' => ['nullable', 'string', 'max:300'],
        ];
    }

    /** @return array<string, list<mixed>> */
    private function regrasFixa(): array
    {
        return [
            'descricao' => ['required', 'string', 'min:2', 'max:120'],
            'categoria' => ['required', Rule::in(Despesa::CATEGORIAS)],
            'valor' => ['required', 'numeric', 'min:0.01', 'max:9999999'],
            'dia' => ['required', 'integer', 'between:1,31'],
            'forma' => ['nullable', Rule::in(Despesa::FORMAS)],
        ];
    }

    private function hoje(): string
    {
        return CarbonImmutable::now(app(CurrentTenant::class)->timezone())->toDateString();
    }

    /** @return array<string, mixed> */
    private function dados(Despesa $d, string $hoje): array
    {
        $dia = $d->data?->toDateString();

        return [
            'id' => $d->id,
            'data' => $dia,
            'descricao' => $d->descricao,
            'categoria' => $d->categoria,
            'valor' => round((float) $d->valor, 2),
            'forma' => $d->forma,
            'paga' => (bool) $d->paga,
            'situacao' => $d->paga ? 'paga' : ($dia !== null && $dia < $hoje ? 'atrasada' : 'a_pagar'),
            'observacao' => $d->observacao,
            'fixaId' => $d->despesa_fixa_id,
        ];
    }

    /** @return array<string, mixed> */
    private function dadosFixa(DespesaFixa $f): array
    {
        return [
            'id' => $f->id,
            'descricao' => $f->descricao,
            'categoria' => $f->categoria,
            'valor' => round((float) $f->valor, 2),
            'dia' => $f->dia,
            'forma' => $f->forma,
            'ativa' => (bool) $f->ativa,
        ];
    }
}
