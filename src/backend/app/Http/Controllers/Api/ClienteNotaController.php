<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\Cliente;
use App\Models\ClienteNota;
use App\Models\User;
use App\Support\Tenant\AcessoDoBarbeiro;
use App\Support\Tenant\TenantAudit;
use Illuminate\Http\Request;

/**
 * Notas internas do cliente (painel). Cada nota tem autor; quem escreveu
 * decide se a equipe vê ou só ele. Só o autor edita; apagar, o autor ou o dono
 * (nas notas que a equipe vê). A auditoria não guarda o texto.
 */
class ClienteNotaController extends Controller
{
    public function index(Request $request, Cliente $cliente)
    {
        app(AcessoDoBarbeiro::class)->exigirCliente($request->user(), $cliente);
        $user = $request->user();

        return ClienteNota::where('cliente_id', $cliente->id)
            ->visiveisPara($user)
            ->orderByDesc('created_at')->orderByDesc('id')
            ->get()
            ->map(fn (ClienteNota $n) => $this->payload($n, $user));
    }

    public function store(Request $request, Cliente $cliente)
    {
        app(AcessoDoBarbeiro::class)->exigirCliente($request->user(), $cliente);
        $data = $this->validar($request, criar: true);
        $user = $request->user();

        $nota = ClienteNota::create([
            'cliente_id' => $cliente->id,
            'user_id' => $user->id,
            'autor_nome' => mb_substr((string) $user->name, 0, 120),
            'texto' => $data['texto'],
            'privada' => (bool) ($data['privada'] ?? false),
        ]);
        TenantAudit::log('client_note_created', 'cliente', $cliente->id, ['nota' => $nota->id, 'privada' => $nota->privada, 'length' => mb_strlen($nota->texto)]);

        return response()->json($this->payload($nota, $user), 201);
    }

    public function update(Request $request, Cliente $cliente, ClienteNota $nota)
    {
        app(AcessoDoBarbeiro::class)->exigirCliente($request->user(), $cliente);
        $user = $request->user();
        $this->daCliente($cliente, $nota);
        abort_unless($nota->user_id === $user->id, 403, 'Só quem escreveu a nota pode alterá-la.');

        $data = $this->validar($request, criar: false);
        $nota->update(array_filter([
            'texto' => $data['texto'] ?? null,
            'privada' => array_key_exists('privada', $data) ? (bool) $data['privada'] : null,
        ], fn ($v) => $v !== null));
        TenantAudit::log('client_note_updated', 'cliente', $cliente->id, ['nota' => $nota->id, 'privada' => $nota->privada, 'length' => mb_strlen($nota->texto)]);

        return response()->json($this->payload($nota->fresh(), $user));
    }

    public function destroy(Request $request, Cliente $cliente, ClienteNota $nota)
    {
        app(AcessoDoBarbeiro::class)->exigirCliente($request->user(), $cliente);
        $user = $request->user();
        $this->daCliente($cliente, $nota);
        abort_unless($this->podeApagar($nota, $user), 403, 'Você não pode apagar esta nota.');

        $nota->delete();
        TenantAudit::log('client_note_deleted', 'cliente', $cliente->id, ['nota' => $nota->id]);

        return response()->noContent();
    }

    /** @return array<string, mixed> */
    private function validar(Request $request, bool $criar): array
    {
        $data = $request->validate([
            'texto' => [$criar ? 'required' : 'sometimes', 'string', 'max:'.ClienteNota::LIMITE],
            'privada' => ['sometimes', 'boolean'],
        ], [
            'texto.required' => 'Escreva a nota.',
            'texto.max' => 'A nota pode ter até 2.000 caracteres.',
        ]);
        if (array_key_exists('texto', $data)) {
            $data['texto'] = trim((string) $data['texto']);
            abort_if($data['texto'] === '', 422, 'Escreva a nota.');
        }

        return $data;
    }

    /** A nota pertence a este cliente; a de outro (ou privada de outra pessoa) "não existe". */
    private function daCliente(Cliente $cliente, ClienteNota $nota): void
    {
        abort_if($nota->cliente_id !== $cliente->id, 404);
    }

    private function podeApagar(ClienteNota $nota, User $user): bool
    {
        if ($nota->user_id === $user->id) {
            return true;
        }

        // O dono limpa as notas que a equipe vê; as privadas são só de quem escreveu.
        return ! $nota->privada && $user->hasRole('dono');
    }

    /** @return array<string, mixed> */
    private function payload(ClienteNota $n, User $user): array
    {
        $editada = $n->updated_at && $n->created_at && $n->updated_at->gt($n->created_at->copy()->addSeconds(5));

        return [
            'id' => $n->id,
            'texto' => $n->texto,
            'privada' => $n->privada,
            'autor' => $n->autor_nome,
            'minha' => $n->user_id === $user->id,
            'podeApagar' => $this->podeApagar($n, $user),
            'criadaEm' => $n->created_at?->toIso8601String(),
            'editadaEm' => $editada ? $n->updated_at->toIso8601String() : null,
        ];
    }
}
