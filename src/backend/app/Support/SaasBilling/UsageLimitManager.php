<?php

namespace App\Support\SaasBilling;

use App\Enums\WhatsAppMessageStatus;
use App\Models\Barbeiro;
use App\Models\Cliente;
use App\Models\Tenant;
use App\Models\User;
use App\Models\WhatsAppMessage;
use App\Support\CurrentTenant;
use Illuminate\Support\Carbon;

/**
 * Camada central de LIMITES quantitativos do plano (max_barbers, max_users,
 * max_clients, max_whatsapp_messages). Não espalha contagem/checagem pelos controllers.
 * Limite null (ilimitado ou sem plano) nunca bloqueia.
 */
class UsageLimitManager
{
    public function __construct(private readonly Tenant $tenant) {}

    public static function for(Tenant $tenant): self
    {
        return new self($tenant);
    }

    /** Pode criar mais um recurso deste tipo sem estourar o limite do plano? */
    public function canCreate(string $recurso): bool
    {
        $limite = $this->tenant->limit($this->chaveLimite($recurso));
        if ($limite === null) {
            return true; // ilimitado / sem plano
        }

        return $this->currentUsage($recurso) < $limite;
    }

    /** Uso atual x limite — para exibir "342 / 500" e decidir políticas. */
    public function usage(string $recurso): array
    {
        return [
            'used' => $this->currentUsage($recurso),
            'limit' => $this->tenant->limit($this->chaveLimite($recurso)),
        ];
    }

    private function currentUsage(string $recurso): int
    {
        return app(CurrentTenant::class)->run($this->tenant, function () use ($recurso) {
            return match ($recurso) {
                // Só barbeiros ATIVOS ocupam vaga do plano — um desligado (ativo=false)
                // não deve travar a contratação/reposição. A reativação é barrada
                // separadamente no BarbeiroController quando estoura o limite.
                'barbers' => Barbeiro::where('ativo', true)->count(),
                'users' => User::count(), // escopado ao tenant (BelongsToTenant)
                // Clientes cadastrados na barbearia (app, painel ou Google).
                'clients' => Cliente::count(),
                // Mensagens pela CONTA CENTRAL (quem paga a Meta é a plataforma)
                // que saíram de fato neste mês, no fuso da barbearia. Falhas e
                // envios bloqueados pelo limite não consomem a cota.
                'whatsapp_messages' => WhatsAppMessage::where('direction', 'outbound')
                    ->where('account_type', 'platform')
                    ->where('status', '!=', WhatsAppMessageStatus::Failed->value)
                    ->where('created_at', '>=', $this->inicioDoMes())
                    ->count(),
                default => 0,
            };
        });
    }

    private function inicioDoMes(): Carbon
    {
        $fuso = $this->tenant->timezone ?: config('tenant.timezone');

        return Carbon::now($fuso)->startOfMonth()->setTimezone(config('app.timezone'));
    }

    private function chaveLimite(string $recurso): string
    {
        return match ($recurso) {
            'barbers' => 'max_barbers',
            'users' => 'max_users',
            'clients' => 'max_clients',
            'whatsapp_messages' => 'max_whatsapp_messages',
            default => $recurso,
        };
    }
}
