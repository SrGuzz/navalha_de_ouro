<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\Agendamento;
use App\Models\Cliente;
use App\Models\Comanda;
use App\Models\User;
use App\Support\CurrentTenant;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;

/**
 * Busca do painel (a barra do topo): clientes, agendamentos e comandas da
 * barbearia, poucos de cada, já no formato da lista de resultados. Respeita o
 * que cada perfil enxerga: o barbeiro só acha os próprios atendimentos e as
 * comandas ficam para quem usa o caixa (dono, gerente e recepção).
 */
class BuscaController extends Controller
{
    private const POR_GRUPO = 5;

    /** Agendamentos de até 60 dias atrás e até 120 dias à frente. */
    private const DIAS_ATRAS = 60;

    private const DIAS_A_FRENTE = 120;

    /** LIKE com a barra invertida como escape (o SQLite não tem escape padrão). */
    private const LIKE = " LIKE ? ESCAPE '\\'";

    public function index(Request $request)
    {
        $data = $request->validate(['q' => ['required', 'string', 'max:80']], [
            'q.required' => 'Digite o que procura.',
            'q.max' => 'Use no máximo 80 caracteres na busca.',
        ]);
        $termo = trim((string) preg_replace('/\s+/u', ' ', $data['q']));
        $vazio = ['termo' => $termo, 'clientes' => [], 'agendamentos' => [], 'comandas' => []];
        if (mb_strlen($termo) < 2) {
            return response()->json($vazio);
        }

        /** @var User $user */
        $user = $request->user();
        $texto = '%'.$this->escaparLike(mb_strtolower($termo)).'%';
        $digitos = preg_replace('/\D/', '', $termo);
        $telefone = strlen($digitos) >= 4 ? '%'.$digitos.'%' : null;

        return response()->json([
            ...$vazio,
            'clientes' => $this->clientes($texto, $telefone),
            'agendamentos' => $this->agendamentos($user, $texto),
            'comandas' => $user->hasAnyRole(['dono', 'gerente', 'recepcao']) ? $this->comandas($texto, $digitos) : [],
        ]);
    }

    /** @return list<array<string, mixed>> */
    private function clientes(string $texto, ?string $telefone): array
    {
        return Cliente::query()
            ->where(function (Builder $q) use ($texto, $telefone) {
                $q->whereRaw('LOWER(nome)'.self::LIKE, [$texto])->orWhereRaw('LOWER(email)'.self::LIKE, [$texto]);
                if ($telefone !== null) {
                    // O telefone fica formatado, "(11) 97430-8821": compara só os dígitos.
                    $q->orWhereRaw($this->soDigitos('telefone').' LIKE ?', [$telefone]);
                }
            })
            ->orderBy('nome')
            ->limit(self::POR_GRUPO)
            ->get(['id', 'nome', 'telefone', 'email', 'bloqueado_em'])
            ->map(fn (Cliente $c) => [
                'id' => $c->id,
                'nome' => $c->nome,
                'telefone' => $c->telefone,
                'email' => $c->email,
                'bloqueado' => $c->bloqueado_em !== null,
            ])
            ->all();
    }

    /**
     * Pelo cliente ou pelo serviço; os próximos primeiro (do mais perto ao mais
     * longe) e depois os que já passaram (do mais recente ao mais antigo).
     *
     * @return list<array<string, mixed>>
     */
    private function agendamentos(User $user, string $texto): array
    {
        $tz = app(CurrentTenant::class)->getOrFail()->timezone ?: config('app.timezone');
        $hoje = Carbon::now($tz)->toDateString();
        $base = Agendamento::query()
            ->with('barbeiro:id,nome')
            ->where(fn (Builder $q) => $q->whereRaw('LOWER(cliente_nome)'.self::LIKE, [$texto])->orWhereRaw('LOWER(servico_nome)'.self::LIKE, [$texto]))
            ->whereBetween('data', [
                Carbon::parse($hoje)->subDays(self::DIAS_ATRAS)->toDateString(),
                Carbon::parse($hoje)->addDays(self::DIAS_A_FRENTE)->toDateString(),
            ]);

        // "Minha agenda": o barbeiro só acha os atendimentos dele.
        if ($user->hasRole('barbeiro')) {
            if (! $user->barbeiro_id) {
                return [];
            }
            $base->where('barbeiro_id', $user->barbeiro_id);
        }

        $proximos = (clone $base)->where('data', '>=', $hoje)->orderBy('data')->orderBy('inicio_min')->limit(self::POR_GRUPO)->get();
        $passados = $proximos->count() < self::POR_GRUPO
            ? (clone $base)->where('data', '<', $hoje)->orderByDesc('data')->orderByDesc('inicio_min')->limit(self::POR_GRUPO - $proximos->count())->get()
            : collect();

        return $proximos->concat($passados)->map(fn (Agendamento $a) => [
            'id' => $a->id,
            'data' => $a->data?->format('Y-m-d'),
            'inicioMin' => (int) $a->inicio_min,
            'clienteNome' => $a->cliente_nome,
            'servicoNome' => $a->servico_nome,
            'barbeiroNome' => $a->barbeiro?->nome,
            'status' => $a->status,
        ])->values()->all();
    }

    /**
     * Pelo número ou pelo cliente: as abertas primeiro; das fechadas, só as
     * dos últimos 30 dias.
     *
     * @return list<array<string, mixed>>
     */
    private function comandas(string $texto, string $digitos): array
    {
        return Comanda::query()
            ->where(function (Builder $q) use ($texto, $digitos) {
                $q->whereRaw('LOWER(cliente_nome)'.self::LIKE, [$texto]);
                // O número pode estar como "12" ou "#0012": compara sem # e sem zeros à esquerda.
                $numero = ltrim($digitos, '0');
                if ($numero !== '') {
                    $q->orWhereRaw("LTRIM(REPLACE(numero, '#', ''), '0') = ?", [$numero]);
                }
            })
            ->where(fn (Builder $q) => $q->where('status', 'aberta')->orWhere('fechada_em', '>=', now()->subDays(30)))
            ->orderByRaw("CASE WHEN status = 'aberta' THEN 0 ELSE 1 END")
            ->orderByDesc('created_at')
            ->limit(self::POR_GRUPO)
            ->get(['id', 'numero', 'cliente_id', 'cliente_nome', 'barbeiro_nome', 'status', 'fechada_em'])
            ->map(fn (Comanda $c) => [
                'id' => $c->id,
                'numero' => $c->numero,
                'clienteId' => $c->cliente_id,
                'clienteNome' => $c->cliente_nome,
                'barbeiroNome' => $c->barbeiro_nome,
                'status' => $c->status,
                'fechadaEm' => $c->fechada_em?->toIso8601String(),
            ])
            ->all();
    }

    /** Coluna só com os dígitos (tira parênteses, espaço, hífen e +). */
    private function soDigitos(string $coluna): string
    {
        return "REPLACE(REPLACE(REPLACE(REPLACE(REPLACE({$coluna}, '(', ''), ')', ''), ' ', ''), '-', ''), '+', '')";
    }

    /** % e _ digitados valem como texto, não como curinga do LIKE. */
    private function escaparLike(string $termo): string
    {
        return str_replace(['\\', '%', '_'], ['\\\\', '\\%', '\\_'], $termo);
    }
}
