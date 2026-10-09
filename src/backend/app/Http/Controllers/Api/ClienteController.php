<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Http\Resources\ClienteResource;
use App\Models\Cliente;
use App\Models\User;
use App\Rules\BrazilianPhone;
use App\Support\CurrentTenant;
use App\Support\SaasBilling\UsageLimitManager;
use App\Support\Tenant\TenantAudit;
use App\Support\WhatsApp\PhoneNumber;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;

class ClienteController extends Controller
{
    /**
     * Campos que só a equipe altera: notas internas, preferências, plano,
     * fidelidade e créditos. O cliente usa esta rota só para os próprios dados.
     */
    private const CAMPOS_DA_EQUIPE = ['observacoes', 'preferencias', 'planoId', 'fidelidadeSelos', 'creditos'];

    public function index()
    {
        return ClienteResource::collection(Cliente::orderBy('nome')->get());
    }

    public function show(Request $request, Cliente $cliente)
    {
        $this->assertPodeAcessar($request, $cliente);

        return new ClienteResource($cliente);
    }

    /**
     * Cliente só acessa a PRÓPRIA ficha; funcionário (User) acessa qualquer uma
     * do tenant. (index/store são staff-only pela rota.)
     */
    private function assertPodeAcessar(Request $request, Cliente $cliente): void
    {
        $actor = $request->user();
        if ($actor instanceof Cliente && $actor->id !== $cliente->id) {
            abort(403, 'Você só pode acessar a sua própria conta.');
        }
    }

    /** Clientes cadastrados x limite do plano (para o aviso na lista). */
    public function limite()
    {
        return response()->json(UsageLimitManager::for(app(CurrentTenant::class)->getOrFail())->usage('clients'));
    }

    public function store(Request $request)
    {
        $this->normalizarTelefone($request);

        $data = $request->validate([
            'nome' => ['required', 'string', 'min:3', 'max:120'],
            'telefone' => [
                'required', 'string', 'max:20', new BrazilianPhone,
                // Um telefone por cliente dentro da barbearia (evita duplicidade
                // e retorna 422 limpo em vez do erro do índice único no banco).
                Rule::unique('clientes', 'telefone')->where(
                    fn ($query) => $query->where('tenant_id', app(CurrentTenant::class)->id()),
                ),
            ],
            'email' => ['nullable', 'email', 'max:120'],
        ], [
            'nome.required' => 'Informe o nome do cliente.',
            'nome.min' => 'O nome deve ter ao menos 3 caracteres.',
            'telefone.required' => 'Informe o telefone.',
            'telefone.unique' => 'Já existe um cliente com esse telefone.',
            'email.email' => 'E-mail inválido.',
        ]);

        // Limite de clientes do plano SaaS — checagem central.
        if (! UsageLimitManager::for(app(CurrentTenant::class)->getOrFail())->canCreate('clients')) {
            throw ValidationException::withMessages(['plano' => 'Limite de clientes do seu plano atingido. Troque de plano para cadastrar mais clientes.']);
        }

        $cliente = Cliente::create([
            'nome' => $data['nome'],
            'telefone' => $data['telefone'],
            'email' => $data['email'] ?? null,
            'cliente_desde' => now()->toDateString(),
            'visitas' => 0,
            'faltas' => 0,
            'fidelidade_selos' => 0,
            'creditos' => 0,
        ]);

        return (new ClienteResource($cliente))->response()->setStatusCode(201);
    }

    public function update(Request $request, Cliente $cliente)
    {
        $this->assertPodeAcessar($request, $cliente);

        $actor = $request->user();
        if (! $actor instanceof User && $request->hasAny(self::CAMPOS_DA_EQUIPE)) {
            abort(403, 'Esses dados da ficha são administrados pela barbearia.');
        }

        $this->normalizarTelefone($request);

        $data = $request->validate([
            'nome' => ['sometimes', 'string'],
            'telefone' => [
                'sometimes', 'string', 'max:20', new BrazilianPhone,
                Rule::unique('clientes', 'telefone')
                    ->ignore($cliente->id, 'id')
                    ->where(fn ($query) => $query->where('tenant_id', app(CurrentTenant::class)->id())),
            ],
            'email' => ['sometimes', 'nullable', 'email'],
            'observacoes' => ['sometimes', 'nullable', 'string', 'max:2000'],
            'preferencias' => ['sometimes', 'nullable', 'array:maquina,estilo,barba,barbeiroPreferidoId'],
            'preferencias.maquina' => ['nullable', 'string', 'max:80'],
            'preferencias.estilo' => ['nullable', 'string', 'max:80'],
            'preferencias.barba' => ['nullable', 'string', 'max:80'],
            'preferencias.barbeiroPreferidoId' => ['nullable', 'string', 'max:40'],
            'planoId' => ['sometimes', 'nullable', 'string'],
            'fidelidadeSelos' => ['sometimes', 'integer'],
            'creditos' => ['sometimes', 'numeric'],
        ], [
            'observacoes.max' => 'As notas podem ter até 2.000 caracteres.',
            'preferencias.*.max' => 'Use até 80 caracteres em cada preferência.',
        ]);

        // O cliente altera o próprio telefone somente pelo endpoint de perfil,
        // que consome o token de verificação. Esta rota genérica permanece para
        // a equipe administrar a ficha sem abrir um atalho para burlar o OTP.
        if ($request->user() instanceof Cliente
            && array_key_exists('telefone', $data)
            && PhoneNumber::nationalDigits($cliente->telefone) !== PhoneNumber::nationalDigits($data['telefone'])) {
            throw ValidationException::withMessages([
                'telefone' => 'Altere e confirme o telefone pela área da conta.',
            ]);
        }

        $cliente->update(array_filter([
            'nome' => $data['nome'] ?? null,
            'telefone' => $data['telefone'] ?? null,
            'email' => $data['email'] ?? null,
            'plano_id' => $data['planoId'] ?? null,
            'fidelidade_selos' => $data['fidelidadeSelos'] ?? null,
            'creditos' => $data['creditos'] ?? null,
        ], fn ($v) => $v !== null));

        // Notas e preferências aceitam ser apagadas (null), por isso ficam fora
        // do filtro acima. Só a equipe chega aqui com esses campos.
        if (array_key_exists('observacoes', $data)) {
            $nota = trim((string) $data['observacoes']) ?: null;
            if ($nota !== $cliente->observacoes) {
                $cliente->update([
                    'observacoes' => $nota,
                    'observacoes_atualizadas_em' => now(),
                    'observacoes_atualizadas_por' => mb_substr((string) $actor->name, 0, 120),
                ]);
                // Sem o texto no log: a nota pode ter dado pessoal.
                TenantAudit::log('client_notes_updated', 'cliente', $cliente->id, ['length' => mb_strlen($nota ?? '')]);
            }
        }
        if (array_key_exists('preferencias', $data)) {
            $prefs = array_filter(array_map(
                fn ($v) => is_string($v) ? (trim($v) ?: null) : null,
                (array) ($data['preferencias'] ?? []),
            ));
            $cliente->update(['preferencias' => $prefs ?: null]);
        }

        return new ClienteResource($cliente->fresh());
    }

    /** Equipe: bloqueia/desbloqueia o agendamento online do cliente. */
    public function bloqueio(Request $request, Cliente $cliente)
    {
        $data = $request->validate([
            'bloqueado' => ['required', 'boolean'],
            'motivo' => ['nullable', 'string', 'max:200'],
        ], ['motivo.max' => 'Use até 200 caracteres no motivo.']);

        $cliente->update($data['bloqueado']
            ? ['bloqueado_em' => $cliente->bloqueado_em ?? now(), 'bloqueio_motivo' => trim((string) ($data['motivo'] ?? '')) ?: 'Bloqueado pela barbearia.']
            : ['bloqueado_em' => null, 'bloqueio_motivo' => null]);

        TenantAudit::log($data['bloqueado'] ? 'client_blocked' : 'client_unblocked', 'cliente', $cliente->id, ['automatico' => false]);

        return new ClienteResource($cliente->fresh());
    }

    private function normalizarTelefone(Request $request): void
    {
        if ($request->has('telefone') && PhoneNumber::isValid($request->input('telefone'))) {
            $request->merge(['telefone' => PhoneNumber::format($request->input('telefone'))]);
        }
    }
}
