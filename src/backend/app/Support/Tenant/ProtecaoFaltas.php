<?php

namespace App\Support\Tenant;

use App\Models\Cliente;
use App\Models\Tenant;

/**
 * Regras de proteção contra faltas do tenant: sinal online obrigatório (para
 * todos ou só para quem já faltou), contagem de faltas e bloqueio automático.
 * Vale para o agendamento feito pelo próprio cliente; a equipe encaixa quem
 * quiser no balcão.
 */
class ProtecaoFaltas
{
    public const SINAL = ['nao', 'todos', 'faltosos'];

    public const CANCELAMENTO_TARDIO = ['bloquear', 'reter_sinal'];

    public function __construct(private Tenant $tenant) {}

    public static function for(Tenant $tenant): self
    {
        return new self($tenant);
    }

    /** Este cliente só agenda online pagando o sinal (PIX/cartão)? */
    public function exigeSinal(?Cliente $cliente): bool
    {
        // Sem pagamento online ativo não há como cobrar: a regra fica inerte.
        if (! $this->tenant->pagamentoOnlineAtivo()) {
            return false;
        }

        return match ($this->tenant->sinal_obrigatorio) {
            'todos' => true,
            'faltosos' => $cliente !== null && (int) $cliente->faltas >= max(1, (int) $this->tenant->faltas_para_sinal),
            default => false,
        };
    }

    /** Cancelamento depois do prazo: a barbearia permite e fica com o sinal pago? */
    public function retemSinalNoCancelamentoTardio(): bool
    {
        return $this->tenant->cancelamento_tardio === 'reter_sinal';
    }

    /** Marcou "não compareceu": conta a falta e bloqueia ao atingir o limite. */
    public function registrarFalta(Cliente $cliente): void
    {
        $cliente->increment('faltas');
        $cliente->refresh();

        $limite = $this->tenant->faltas_para_bloqueio;
        if ($limite && ! $cliente->estaBloqueado() && $cliente->faltas >= $limite) {
            $cliente->update([
                'bloqueado_em' => now(),
                'bloqueio_motivo' => "Bloqueio automático: {$cliente->faltas} faltas.",
            ]);
            TenantAudit::log('client_blocked', 'cliente', $cliente->id, ['automatico' => true, 'faltas' => $cliente->faltas]);
        }
    }

    /** A falta foi desfeita (status corrigido). Não desbloqueia sozinho. */
    public function desfazerFalta(Cliente $cliente): void
    {
        if ((int) $cliente->faltas > 0) {
            $cliente->decrement('faltas');
        }
    }

    /**
     * @return array<string, mixed>
     */
    public function payload(): array
    {
        return [
            'sinalObrigatorio' => in_array($this->tenant->sinal_obrigatorio, self::SINAL, true) ? $this->tenant->sinal_obrigatorio : 'nao',
            'faltasParaSinal' => max(1, (int) $this->tenant->faltas_para_sinal),
            'faltasParaBloqueio' => $this->tenant->faltas_para_bloqueio ? (int) $this->tenant->faltas_para_bloqueio : null,
            'cancelamentoTardio' => $this->retemSinalNoCancelamentoTardio() ? 'reter_sinal' : 'bloquear',
            'cancellationLimitHours' => (int) $this->tenant->cancellation_limit_hours,
            'pagamentoOnlineAtivo' => $this->tenant->pagamentoOnlineAtivo(),
        ];
    }
}
