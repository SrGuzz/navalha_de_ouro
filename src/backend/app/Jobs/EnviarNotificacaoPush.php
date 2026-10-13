<?php

namespace App\Jobs;

use App\Models\PushInscricao;
use App\Models\Tenant;
use App\Support\CurrentTenant;
use App\Support\Push\Notificacao;
use App\Support\Push\PushSender;
use Illuminate\Bus\Queueable;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Foundation\Bus\Dispatchable;
use Illuminate\Queue\InteractsWithQueue;
use Illuminate\Support\Facades\Log;

/**
 * Entrega uma notificação do app aos aparelhos inscritos de uma ou mais
 * pessoas do tenant. Uma tentativa só: repetir mandaria de novo para quem já
 * recebeu. Aparelho que saiu (404/410) tem a inscrição apagada.
 */
class EnviarNotificacaoPush implements ShouldQueue
{
    use Dispatchable, InteractsWithQueue, Queueable;

    public int $tries = 1;

    public int $timeout = 60;

    /** @param list<string> $donoIds */
    public function __construct(
        public string $tenantId,
        public string $donoTipo,
        public array $donoIds,
        public string $titulo,
        public string $corpo,
        public string $url,
        public ?string $tag = null,
    ) {}

    public function handle(PushSender $sender): void
    {
        $tenant = Tenant::find($this->tenantId);
        if ($tenant === null) {
            return;
        }

        app(CurrentTenant::class)->run($tenant, function () use ($sender) {
            $inscricoes = PushInscricao::where('dono_tipo', $this->donoTipo) // escopado ao tenant
                ->whereIn('dono_id', $this->donoIds)
                ->get();
            if ($inscricoes->isEmpty()) {
                return;
            }

            $resultado = $sender->enviar($inscricoes, new Notificacao($this->titulo, $this->corpo, $this->url, $this->tag));

            $enviadas = array_keys(array_filter($resultado, fn ($r) => $r === PushSender::ENVIADA));
            $expiradas = array_keys(array_filter($resultado, fn ($r) => $r === PushSender::EXPIRADA));
            if ($enviadas !== []) {
                PushInscricao::whereIn('id', $enviadas)->update(['ultimo_envio_em' => now()]);
            }
            if ($expiradas !== []) {
                PushInscricao::whereIn('id', $expiradas)->delete();
            }

            $falhas = count($resultado) - count($enviadas) - count($expiradas);
            if ($falhas > 0) {
                Log::warning('push_envio_falhou', ['tenant' => $this->tenantId, 'falhas' => $falhas]);
            }
        });
    }
}
