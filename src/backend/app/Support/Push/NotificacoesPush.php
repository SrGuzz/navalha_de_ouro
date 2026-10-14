<?php

namespace App\Support\Push;

use App\Jobs\EnviarNotificacaoPush;
use App\Models\PushInscricao;
use App\Models\User;
use App\Support\CurrentTenant;

/**
 * Porta de entrada das notificações do app. Escolhe quem recebe e despacha o
 * envio pela fila depois do commit; sem as chaves VAPID, não faz nada.
 */
class NotificacoesPush
{
    public static function ativo(): bool
    {
        return filled(config('webpush.vapid.public_key')) && filled(config('webpush.vapid.private_key'));
    }

    /** Membros da equipe ligados ao profissional (`users.barbeiro_id`), menos quem fez a ação. */
    public static function paraBarbeiro(?string $barbeiroId, ?int $excetoUserId, Notificacao $notificacao): void
    {
        if (! self::ativo() || ! $barbeiroId) {
            return;
        }

        $ids = User::where('barbeiro_id', $barbeiroId) // escopado ao tenant
            ->whereNull('disabled_at') // acesso desativado não recebe avisos da agenda
            ->when($excetoUserId, fn ($q) => $q->whereKeyNot($excetoUserId))
            ->pluck('id')
            ->map(fn ($id) => (string) $id)
            ->all();

        self::despachar(PushInscricao::DONO_USER, $ids, $notificacao);
    }

    public static function paraCliente(?string $clienteId, Notificacao $notificacao): void
    {
        if (! self::ativo() || ! $clienteId) {
            return;
        }

        self::despachar(PushInscricao::DONO_CLIENTE, [$clienteId], $notificacao);
    }

    /** @param list<string> $donoIds */
    private static function despachar(string $donoTipo, array $donoIds, Notificacao $notificacao): void
    {
        if ($donoIds === []) {
            return;
        }

        // Ninguém com aparelho inscrito: nem entra na fila.
        $temAparelho = PushInscricao::where('dono_tipo', $donoTipo)->whereIn('dono_id', $donoIds)->exists();
        if (! $temAparelho) {
            return;
        }

        EnviarNotificacaoPush::dispatch(
            (string) app(CurrentTenant::class)->id(),
            $donoTipo,
            $donoIds,
            $notificacao->titulo,
            $notificacao->corpo,
            $notificacao->url,
            $notificacao->tag,
        )->afterCommit();
    }
}
