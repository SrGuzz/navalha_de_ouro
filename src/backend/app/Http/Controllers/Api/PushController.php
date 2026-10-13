<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\Cliente;
use App\Models\PushInscricao;
use App\Models\User;
use App\Support\Push\NotificacoesPush;
use Illuminate\Database\UniqueConstraintViolationException;
use Illuminate\Http\Request;
use Illuminate\Support\Str;

/**
 * Notificações do app (Web Push). O navegador gera o endereço de entrega e as
 * chaves; aqui guardamos a inscrição de quem está logado — equipe ou cliente —
 * na barbearia do endereço acessado.
 */
class PushController extends Controller
{
    /** Chave pública VAPID (o navegador precisa dela para se inscrever). */
    public function chave()
    {
        return response()->json([
            'ativo' => NotificacoesPush::ativo(),
            'chavePublica' => NotificacoesPush::ativo() ? config('webpush.vapid.public_key') : null,
        ]);
    }

    public function inscrever(Request $request)
    {
        abort_unless(NotificacoesPush::ativo(), 409, 'As notificações do app ainda não estão disponíveis.');

        $data = $request->validate([
            'endpoint' => ['required', 'string', 'url:https', 'max:2000'],
            'keys.p256dh' => ['required', 'string', 'max:255'],
            'keys.auth' => ['required', 'string', 'max:255'],
        ]);
        [$tipo, $id] = $this->dono($request);
        $hash = PushInscricao::hashDoEndpoint($data['endpoint']);

        // Mesmo aparelho, outra pessoa logada: a inscrição passa para quem entrou agora.
        $inscricao = PushInscricao::firstOrNew(['endpoint_hash' => $hash]); // escopado ao tenant
        $inscricao->fill([
            'dono_tipo' => $tipo,
            'dono_id' => $id,
            'endpoint' => $data['endpoint'],
            'chave_p256dh' => $data['keys']['p256dh'],
            'chave_auth' => $data['keys']['auth'],
            'aparelho' => Str::limit((string) $request->userAgent(), 117),
        ]);

        try {
            $inscricao->save();
        } catch (UniqueConstraintViolationException) {
            abort(409, 'Este aparelho não pôde ser inscrito.');
        }

        return response()->json(['inscrito' => true], 201);
    }

    public function cancelar(Request $request)
    {
        $data = $request->validate(['endpoint' => ['required', 'string', 'max:2000']]);
        [$tipo, $id] = $this->dono($request);

        // Só a inscrição de quem pede: o aparelho pode estar com outra pessoa.
        $removidas = PushInscricao::where('endpoint_hash', PushInscricao::hashDoEndpoint($data['endpoint']))
            ->where('dono_tipo', $tipo)
            ->where('dono_id', $id)
            ->delete();

        return response()->json(['removida' => $removidas > 0]);
    }

    /** @return array{0: string, 1: string} */
    private function dono(Request $request): array
    {
        $ator = $request->user();

        return match (true) {
            $ator instanceof Cliente => [PushInscricao::DONO_CLIENTE, (string) $ator->id],
            $ator instanceof User && ! $ator->isPlatformAdmin() => [PushInscricao::DONO_USER, (string) $ator->id],
            default => abort(403),
        };
    }
}
