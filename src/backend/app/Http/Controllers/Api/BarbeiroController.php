<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Http\Resources\BarbeiroResource;
use App\Models\Agendamento;
use App\Models\Barbeiro;
use App\Models\User;
use App\Support\Auth\PasswordResetService;
use App\Support\CurrentTenant;
use App\Support\Expediente;
use App\Support\SaasBilling\UsageLimitManager;
use App\Support\Tenant\TenantAudit;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;

class BarbeiroController extends Controller
{
    /** Status que ainda ocupam a agenda de um barbeiro daqui para frente. */
    private const STATUS_PENDENTES = ['agendado', 'confirmado', 'andamento'];

    /**
     * Por padrão devolve só os ativos — é o que o site público, a grade da
     * agenda e os seletores precisam. A tela de Equipe passa `incluirInativos`
     * para poder reativar quem foi desligado; sem isso o barbeiro desativado
     * sumiria da única tela capaz de trazê-lo de volta.
     */
    public function index(Request $request)
    {
        $query = Barbeiro::query();

        if (! $request->boolean('incluirInativos')) {
            $query->where('ativo', true);
        }

        return BarbeiroResource::collection($query->with(['foto', 'usuarios:id,barbeiro_id,foto_google_url'])->orderBy('nome')->get());
    }

    public function store(Request $request)
    {
        $criarAcesso = $request->boolean('criarAcesso');

        $data = $request->validate($this->regras($criarAcesso), $this->mensagens());

        $tenant = app(CurrentTenant::class)->getOrFail();

        // Criar login é ação exclusiva do dono (mesma regra da tela de Usuários).
        // A rota admite dono e gerente para cadastrar o barbeiro em si; só o
        // acesso ao sistema fica restrito ao dono.
        if ($criarAcesso && ! $request->user()?->hasAnyRole(['dono'])) {
            throw ValidationException::withMessages([
                'criarAcesso' => 'Apenas o dono pode dar acesso ao sistema para a equipe.',
            ]);
        }

        // Limites do plano SaaS: barbeiro sempre; usuário também quando há acesso.
        $limites = UsageLimitManager::for($tenant);
        if (! $limites->canCreate('barbers')) {
            throw ValidationException::withMessages([
                'plano' => $limites->motivoTrocaAgendada('barbers') ?? 'Limite de barbeiros do seu plano atingido. Faça upgrade para adicionar mais.',
            ]);
        }
        if ($criarAcesso && ! $limites->canCreate('users')) {
            throw ValidationException::withMessages([
                'plano' => $limites->motivoTrocaAgendada('users') ?? 'Limite de usuários do seu plano atingido. Faça upgrade para dar acesso a mais pessoas.',
            ]);
        }

        $this->assertDiasDentroDoFuncionamento($data['diasTrabalho']);

        // Barbeiro e login (quando pedido) nascem na mesma transação: se o convite
        // ou a criação do usuário falhar, não fica barbeiro órfão nem vice-versa.
        $barbeiro = DB::transaction(function () use ($data, $criarAcesso, $tenant) {
            $barbeiro = Barbeiro::create([
                'nome' => $data['nome'],
                'iniciais' => $this->iniciais($data),
                'cor' => $data['cor'],
                'especialidades' => $data['especialidades'],
                ...$this->escala($data),
                'ativo' => $data['ativo'] ?? true,
                // Começa com 5 estrelas; a 1ª avaliação real passa a ser a nota
                // (média corrida com 0 avaliações = a própria avaliação).
                'nota_media' => 5,
                'avaliacoes' => 0,
            ]);

            if ($criarAcesso) {
                // Senha aleatória e inutilizável: a pessoa define a própria no
                // primeiro acesso, pelo link do convite (mesmo mecanismo do reset).
                $user = User::create([
                    'name' => $data['nome'],
                    'email' => mb_strtolower(trim($data['email'])),
                    'password' => Str::random(40),
                    'barbeiro_id' => $barbeiro->id,
                ]);
                $user->syncRoles(['barbeiro']);

                app(PasswordResetService::class)->enviarConvite($tenant, $user);
            }

            return $barbeiro;
        });

        return (new BarbeiroResource($barbeiro))->response()->setStatusCode(201);
    }

    public function update(Request $request, Barbeiro $barbeiro)
    {
        $data = $request->validate($this->regras(), $this->mensagens());

        $this->assertDiasDentroDoFuncionamento($data['diasTrabalho']);

        $desativando = ($data['ativo'] ?? true) === false && $barbeiro->ativo;
        if ($desativando) {
            $this->assertSemAgendaPendente($barbeiro);
        }

        // Reativar um desligado volta a ocupar vaga — barra quando o limite de
        // ativos do plano já está no teto (senão daria para exceder reativando).
        $reativando = ($data['ativo'] ?? true) === true && ! $barbeiro->ativo;
        $limites = UsageLimitManager::for(app(CurrentTenant::class)->getOrFail());
        if ($reativando && ! $limites->canCreate('barbers')) {
            throw ValidationException::withMessages([
                'ativo' => $limites->motivoTrocaAgendada('barbers') ?? 'Limite de barbeiros ativos do seu plano atingido. Faça upgrade ou desative outro antes de reativar.',
            ]);
        }

        $barbeiro->update([
            'nome' => $data['nome'],
            'iniciais' => $this->iniciais($data),
            'cor' => $data['cor'],
            'especialidades' => $data['especialidades'],
            ...$this->escala($data),
            'ativo' => $data['ativo'] ?? true,
        ]);

        if ($desativando) {
            TenantAudit::log('barber_disabled', 'barbeiro', $barbeiro->id, [
                'nome' => $barbeiro->nome,
            ]);
        }

        return new BarbeiroResource($barbeiro->fresh());
    }

    /**
     * @return array<string, mixed>
     */
    private function regras(bool $criarAcesso = false): array
    {
        $regras = [
            'nome' => ['required', 'string', 'min:3', 'max:120'],
            // Em branco: derivamos das iniciais do nome.
            'iniciais' => ['nullable', 'string', 'max:4'],
            'cor' => ['required', 'string', 'regex:/^#[0-9A-Fa-f]{6}$/'],
            'especialidades' => ['required', 'string', 'max:120'],
            // Escala estruturada: é o que a validação de agendamento consulta.
            // O rótulo `horario` é derivado dela, não recebido do cliente.
            'diasTrabalho' => ['required', 'array', 'min:1'],
            'diasTrabalho.*' => ['integer', 'between:0,6'],
            'inicioMin' => ['required', 'integer', 'min:0', 'max:1439'],
            'fimMin' => ['required', 'integer', 'gt:inicioMin', 'max:1440'],
            // Intervalo diário (almoço): opcional, dentro da escala.
            'intervaloInicioMin' => ['nullable', 'integer', 'gt:inicioMin', 'required_with:intervaloFimMin'],
            'intervaloFimMin' => ['nullable', 'integer', 'gt:intervaloInicioMin', 'lt:fimMin', 'required_with:intervaloInicioMin'],
            'ativo' => ['sometimes', 'boolean'],
            // Opcional: cria também o login do barbeiro e dispara o convite.
            'criarAcesso' => ['sometimes', 'boolean'],
        ];

        // E-mail de acesso: obrigatório e único por tenant só quando há acesso.
        if ($criarAcesso) {
            $regras['email'] = [
                'required', 'email', 'max:120',
                Rule::unique('users', 'email')
                    ->where(fn ($q) => $q->where('tenant_id', app(CurrentTenant::class)->id())),
            ];
        }

        return $regras;
    }

    /**
     * @return array<string, string>
     */
    private function mensagens(): array
    {
        return [
            'nome.required' => 'Informe o nome do barbeiro.',
            'nome.min' => 'O nome deve ter ao menos 3 caracteres.',
            'cor.required' => 'Escolha a cor de identificação na agenda.',
            'cor.regex' => 'Cor inválida — use o formato #RRGGBB.',
            'especialidades.required' => 'Informe ao menos uma especialidade.',
            'diasTrabalho.required' => 'Selecione ao menos um dia de trabalho.',
            'diasTrabalho.min' => 'Selecione ao menos um dia de trabalho.',
            'inicioMin.required' => 'Informe o horário de início.',
            'fimMin.required' => 'Informe o horário de término.',
            'fimMin.gt' => 'O término deve ser depois do início.',
            'intervaloInicioMin.gt' => 'O intervalo precisa começar depois do início do expediente.',
            'intervaloInicioMin.required_with' => 'Informe o início do intervalo.',
            'intervaloFimMin.gt' => 'O intervalo precisa terminar depois de começar.',
            'intervaloFimMin.lt' => 'O intervalo precisa terminar antes do fim do expediente.',
            'intervaloFimMin.required_with' => 'Informe o fim do intervalo.',
            'iniciais.max' => 'As iniciais devem ter no máximo 4 caracteres.',
            'email.required' => 'Informe o e-mail de acesso do barbeiro.',
            'email.email' => 'E-mail de acesso inválido.',
            'email.unique' => 'Já existe um usuário com esse e-mail.',
        ];
    }

    /**
     * Campos de escala já com o rótulo derivado — nunca aceitamos o texto
     * pronto do cliente, senão ele poderia dizer "Ter–Sáb" enquanto a regra
     * gravada permite domingo.
     *
     * @param  array<string, mixed>  $data
     * @return array<string, mixed>
     */
    private function escala(array $data): array
    {
        $dias = array_values(array_unique(array_map('intval', $data['diasTrabalho'])));
        sort($dias);

        return [
            'dias_trabalho' => $dias,
            'inicio_min' => (int) $data['inicioMin'],
            'fim_min' => (int) $data['fimMin'],
            'intervalo_inicio_min' => isset($data['intervaloInicioMin']) ? (int) $data['intervaloInicioMin'] : null,
            'intervalo_fim_min' => isset($data['intervaloFimMin']) ? (int) $data['intervaloFimMin'] : null,
            'horario' => Expediente::rotuloEscala($dias, (int) $data['inicioMin'], (int) $data['fimMin'])
                .(isset($data['intervaloInicioMin'], $data['intervaloFimMin'])
                    ? ' (intervalo '.Expediente::formatarMinutos((int) $data['intervaloInicioMin']).'–'.Expediente::formatarMinutos((int) $data['intervaloFimMin']).')'
                    : ''),
        ];
    }

    /**
     * A escala do barbeiro não pode incluir um dia em que a unidade não abre —
     * seria uma folga garantida que ainda assim aparece como dia de trabalho e
     * nunca renderia agendamento (a criação de agendamento já barra o dia
     * fechado). O funcionamento cai no padrão quando a unidade ainda não gravou
     * horários próprios.
     *
     * @param  list<int|string>  $dias
     */
    private function assertDiasDentroDoFuncionamento(array $dias): void
    {
        $barbearia = app(CurrentTenant::class)->getOrFail();

        $fechados = [];
        foreach (array_unique(array_map('intval', $dias)) as $dia) {
            $funcionamento = $barbearia
                ? $barbearia->horarioDoDia($dia)
                : Expediente::horariosPadrao()[$dia];

            if (! $funcionamento['aberto']) {
                $fechados[] = Expediente::DIAS_CURTOS[$dia];
            }
        }

        if ($fechados !== []) {
            throw ValidationException::withMessages([
                'diasTrabalho' => 'A barbearia não abre em: '.implode(', ', $fechados)
                    .'. Ajuste os dias de trabalho ou o horário de funcionamento da unidade.',
            ]);
        }
    }

    /**
     * @param  array<string, mixed>  $data
     */
    private function iniciais(array $data): string
    {
        $informadas = trim((string) ($data['iniciais'] ?? ''));

        if ($informadas !== '') {
            return Str::upper($informadas);
        }

        $partes = preg_split('/\s+/', trim($data['nome'])) ?: [];
        $letras = array_map(fn ($p) => Str::substr($p, 0, 1), array_slice($partes, 0, 2));

        return Str::upper(implode('', $letras));
    }

    /**
     * Desativar tira o barbeiro da grade da agenda — os atendimentos futuros
     * dele sumiriam da tela junto. Bloqueia até que sejam remarcados.
     */
    private function assertSemAgendaPendente(Barbeiro $barbeiro): void
    {
        $pendentes = Agendamento::where('barbeiro_id', $barbeiro->id)
            ->whereDate('data', '>=', now()->toDateString())
            ->whereIn('status', self::STATUS_PENDENTES)
            ->count();

        if ($pendentes > 0) {
            throw ValidationException::withMessages([
                'ativo' => "{$barbeiro->nome} tem {$pendentes} atendimento(s) em aberto na agenda — remarque ou cancele antes de desativar.",
            ]);
        }
    }
}
