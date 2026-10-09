<?php

namespace Tests\Feature;

use App\Models\Agendamento;
use App\Models\Barbeiro;
use App\Models\ScheduleException;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Carbon;
use Tests\TestCase;

/**
 * Intervalo de almoço do profissional e folgas/férias por período: os horários
 * livres e a criação do agendamento respeitam os dois.
 *
 * Referência: 07/07/2026 é terça (a barbearia abre Ter–Sáb por padrão).
 */
class FolgasEIntervaloTest extends TestCase
{
    use RefreshDatabase;

    private const TERCA = '2026-07-07';

    protected function setUp(): void
    {
        parent::setUp();
        $this->atuarComoDono();
        $this->travelTo(Carbon::parse('2026-07-01 09:00', config('tenant.timezone')));

        Barbeiro::create([
            'id' => 'b1', 'tenant_id' => config('tenant.default_id'), 'nome' => 'Rafael Torres',
            'iniciais' => 'RT', 'cor' => '#C9A227', 'especialidades' => 'Degradê',
            'nota_media' => 4.9, 'avaliacoes' => 10, 'horario' => 'Ter–Sáb, 9h–19h', 'ativo' => true,
            'dias_trabalho' => [2, 3, 4, 5, 6], 'inicio_min' => 540, 'fim_min' => 1140,
            'intervalo_inicio_min' => 720, 'intervalo_fim_min' => 780, // 12h–13h
        ]);
    }

    private function inicios(string $data = self::TERCA, int $duracao = 30): array
    {
        return collect($this->getJson("/api/agendamentos/disponibilidade?barbeiroId=b1&data={$data}&duracaoMin={$duracao}")
            ->assertOk()->json('slots'))->pluck('inicioMin')->all();
    }

    public function test_intervalo_some_dos_horarios_livres(): void
    {
        $inicios = $this->inicios();

        $this->assertContains(690, $inicios);    // 11h30–12h cabe
        $this->assertNotContains(720, $inicios); // 12h
        $this->assertNotContains(750, $inicios); // 12h30
        $this->assertContains(780, $inicios);    // 13h volta
        // 45 min começando 11h30 invadiria o almoço.
        $this->assertNotContains(690, $this->inicios(duracao: 45));
    }

    public function test_agendamento_no_intervalo_e_recusado(): void
    {
        $this->postJson('/api/agendamentos', [
            'servicoNome' => 'Corte', 'barbeiroId' => 'b1', 'data' => self::TERCA, 'inicioMin' => 735, 'duracaoMin' => 30,
        ])->assertStatus(422)->assertJsonValidationErrors(['inicioMin' => 'Horário de intervalo de Rafael Torres (12h–13h).']);
    }

    public function test_salva_e_devolve_o_intervalo_no_cadastro_do_profissional(): void
    {
        $this->patchJson('/api/barbeiros/b1', [
            'nome' => 'Rafael Torres', 'cor' => '#C9A227', 'especialidades' => 'Degradê',
            'diasTrabalho' => [2, 3, 4, 5, 6], 'inicioMin' => 540, 'fimMin' => 1140,
            'intervaloInicioMin' => 690, 'intervaloFimMin' => 750,
        ])->assertOk()
            ->assertJsonPath('intervaloInicioMin', 690)
            ->assertJsonPath('intervaloFimMin', 750);

        $this->patchJson('/api/barbeiros/b1', [
            'nome' => 'Rafael Torres', 'cor' => '#C9A227', 'especialidades' => 'Degradê',
            'diasTrabalho' => [2, 3, 4, 5, 6], 'inicioMin' => 540, 'fimMin' => 1140,
            'intervaloInicioMin' => 1100, 'intervaloFimMin' => 1200,
        ])->assertStatus(422)->assertJsonValidationErrorFor('intervaloFimMin');
    }

    public function test_ferias_por_periodo_bloqueiam_todos_os_dias_e_avisam_horarios_marcados(): void
    {
        Agendamento::create([
            'tenant_id' => config('tenant.default_id'), 'cliente_nome' => 'Cliente', 'servico_nome' => 'Corte',
            'barbeiro_id' => 'b1', 'data' => '2026-07-08', 'inicio_min' => 600, 'duracao_min' => 30, 'status' => 'confirmado',
        ]);

        $this->postJson('/api/schedule-exceptions', [
            'barbeiroId' => 'b1', 'data' => self::TERCA, 'ate' => '2026-07-10', 'tipo' => 'ferias', 'motivo' => 'Férias',
        ])->assertCreated()
            ->assertJsonCount(4, 'criadas')
            ->assertJsonPath('agendamentosAfetados', 1);

        $this->assertSame(4, ScheduleException::count());
        $this->assertSame([], $this->inicios('2026-07-09'));
        $this->assertNotSame([], $this->inicios('2026-07-11')); // sábado, depois das férias
    }

    public function test_periodo_longo_demais_e_recusado(): void
    {
        $this->postJson('/api/schedule-exceptions', [
            'data' => self::TERCA, 'ate' => '2026-12-31', 'tipo' => 'ferias',
        ])->assertStatus(422)->assertJsonValidationErrorFor('ate');
        $this->assertSame(0, ScheduleException::count());
    }
}
