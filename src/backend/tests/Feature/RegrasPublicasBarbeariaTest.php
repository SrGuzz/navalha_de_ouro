<?php

namespace Tests\Feature;

use App\Models\Cliente;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

/**
 * O cliente vê as regras de agendamento e cancelamento da barbearia (antes o
 * agendamento lia uma rota só do dono e caía no padrão errado).
 */
class RegrasPublicasBarbeariaTest extends TestCase
{
    use RefreshDatabase;

    public function test_cliente_le_as_regras_publicas_sem_as_configuracoes_do_dono(): void
    {
        $this->tenant->update([
            'allow_no_preference' => true, 'allow_cancellation' => true, 'cancellation_limit_hours' => 24,
            'allow_reschedule' => false, 'cancelamento_tardio' => 'reter_sinal',
        ]);
        config()->set('whatsapp.platform.phone_number_id', null);
        Sanctum::actingAs(Cliente::factory()->create(['creditos' => 0]), ['*']);

        $this->getJson('/api/barbearia')->assertOk()->assertJsonPath('regras', [
            'allowNoPreference' => true,
            'allowReschedule' => false,
            'allowCancellation' => true,
            'cancellationLimitHours' => 24,
            'maxAdvanceDays' => 60,
            'minAdvanceMinutes' => 0,
            'slotMinutes' => 30,
            'cancelamentoTardio' => 'reter_sinal',
            'whatsappAtivo' => false,
            // Sem plano da plataforma com pagamento online, não vende planos pelo app.
            'vendePlanos' => false,
        ]);
        // As configurações completas continuam só para o dono.
        $this->getJson('/api/configuracoes/agendamento')->assertForbidden();
    }
}
