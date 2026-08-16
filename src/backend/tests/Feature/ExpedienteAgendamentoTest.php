<?php

namespace Tests\Feature;

use App\Models\Agendamento;
use App\Models\Barbearia;
use App\Models\Barbeiro;
use App\Support\Expediente;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Carbon;
use Tests\TestCase;

/**
 * Cobre os dois furos relatados: dava para agendar em dia que a barbearia
 * está fechada e em dia que o barbeiro não trabalha.
 *
 * Datas fixas de 2026 usadas como referência de dia da semana:
 *   06/07 segunda · 07/07 terça · 11/07 sábado · 12/07 domingo
 */
class ExpedienteAgendamentoTest extends TestCase
{
    use RefreshDatabase;

    private const SEGUNDA = '2026-07-06';

    private const TERCA = '2026-07-07';

    private const SABADO = '2026-07-11';

    private const DOMINGO = '2026-07-12';

    protected function setUp(): void
    {
        parent::setUp();

        // As datas de referência abaixo (2026-07) precisam valer como futuro para
        // não esbarrar na regra de data passada — congela "hoje" antes delas.
        $this->travelTo(Carbon::parse('2026-07-01 09:00', config('barbearia.timezone')));

        Barbearia::create([
            'id' => config('barbearia.id'),
            'nome' => 'Navalha de Ouro',
            'horarios' => Expediente::horariosPadrao(), // dom e seg fechados
        ]);

        // Rafael: Ter–Sáb, 9h–19h
        Barbeiro::create([
            'id' => 'b1', 'barbearia_id' => config('barbearia.id'), 'nome' => 'Rafael Torres',
            'iniciais' => 'RT', 'cor' => '#C9A227', 'especialidades' => 'Degradê',
            'nota_media' => 4.9, 'avaliacoes' => 10, 'horario' => 'Ter–Sáb, 9h–19h', 'ativo' => true,
            'dias_trabalho' => [2, 3, 4, 5, 6], 'inicio_min' => 540, 'fim_min' => 1140,
        ]);

        // Diego: Seg–Sex, 8h–18h (trabalha na segunda, mas a loja está fechada)
        Barbeiro::create([
            'id' => 'b2', 'barbearia_id' => config('barbearia.id'), 'nome' => 'Diego Nunes',
            'iniciais' => 'DN', 'cor' => '#5B8DEF', 'especialidades' => 'Barba',
            'nota_media' => 4.8, 'avaliacoes' => 8, 'horario' => 'Seg–Sex, 8h–18h', 'ativo' => true,
            'dias_trabalho' => [1, 2, 3, 4, 5], 'inicio_min' => 480, 'fim_min' => 1080,
        ]);
    }

    private function payload(array $overrides = []): array
    {
        return array_merge([
            'servicoNome' => 'Corte',
            'barbeiroId' => 'b1',
            'data' => self::TERCA,
            'inicioMin' => 600,
            'duracaoMin' => 45,
        ], $overrides);
    }

    public function test_agendamento_valido_passa(): void
    {
        $this->postJson('/api/agendamentos', $this->payload())->assertCreated();
    }

    public function test_recusa_domingo_com_a_barbearia_fechada(): void
    {
        $this->postJson('/api/agendamentos', $this->payload(['data' => self::DOMINGO]))
            ->assertStatus(422)
            ->assertJsonValidationErrorFor('data');

        $this->assertDatabaseCount('agendamentos', 0);
    }

    public function test_recusa_segunda_mesmo_com_barbeiro_que_trabalha_no_dia(): void
    {
        // Diego trabalha segunda, mas a barbearia não abre — o fechamento manda.
        $this->postJson('/api/agendamentos', $this->payload(['barbeiroId' => 'b2', 'data' => self::SEGUNDA]))
            ->assertStatus(422)
            ->assertJsonValidationErrorFor('data');
    }

    public function test_recusa_dia_em_que_o_barbeiro_nao_trabalha(): void
    {
        // Sábado a loja abre (8h–18h), mas Diego só atende de Seg a Sex.
        $this->postJson('/api/agendamentos', $this->payload(['barbeiroId' => 'b2', 'data' => self::SABADO]))
            ->assertStatus(422)
            ->assertJsonValidationErrorFor('data');
    }

    public function test_recusa_horario_antes_da_escala_do_barbeiro(): void
    {
        // 8h: a loja já abriu, mas Rafael só começa às 9h.
        $this->postJson('/api/agendamentos', $this->payload(['inicioMin' => 480]))
            ->assertStatus(422)
            ->assertJsonValidationErrorFor('inicioMin');
    }

    public function test_recusa_atendimento_que_termina_depois_da_escala(): void
    {
        // Começa 18h30 e dura 45min → passaria das 19h de Rafael.
        $this->postJson('/api/agendamentos', $this->payload(['inicioMin' => 1110]))
            ->assertStatus(422)
            ->assertJsonValidationErrorFor('inicioMin');
    }

    public function test_recusa_atendimento_que_ultrapassa_o_fechamento_da_loja(): void
    {
        // Sábado a loja fecha às 18h; Rafael iria até 19h. Vence o fechamento.
        $this->postJson('/api/agendamentos', $this->payload(['data' => self::SABADO, 'inicioMin' => 1050]))
            ->assertStatus(422)
            ->assertJsonValidationErrorFor('inicioMin');
    }

    public function test_remarcar_para_dia_fechado_tambem_e_recusado(): void
    {
        $ag = Agendamento::create([
            'id' => 'ag1', 'barbearia_id' => config('barbearia.id'), 'barbeiro_id' => 'b1',
            'servico_nome' => 'Corte', 'data' => self::TERCA, 'inicio_min' => 600,
            'duracao_min' => 45, 'status' => 'confirmado',
        ]);

        $this->patchJson("/api/agendamentos/{$ag->id}", ['data' => self::DOMINGO])
            ->assertStatus(422)
            ->assertJsonValidationErrorFor('data');

        $this->assertEquals(self::TERCA, $ag->refresh()->data->toDateString());
    }

    public function test_remarcar_nao_conflita_consigo_mesmo(): void
    {
        $ag = Agendamento::create([
            'id' => 'ag1', 'barbearia_id' => config('barbearia.id'), 'barbeiro_id' => 'b1',
            'servico_nome' => 'Corte', 'data' => self::TERCA, 'inicio_min' => 600,
            'duracao_min' => 45, 'status' => 'confirmado',
        ]);

        // Desloca 15min: sobrepõe o próprio horário anterior, o que não é conflito.
        $this->patchJson("/api/agendamentos/{$ag->id}", ['inicioMin' => 615])->assertOk();

        $this->assertEquals(615, $ag->refresh()->inicio_min);
    }

    public function test_barbearia_expoe_o_expediente(): void
    {
        $resposta = $this->getJson('/api/barbearia')->assertOk();

        $horarios = $resposta->json('horarios');
        $this->assertCount(7, $horarios);
        $this->assertFalse($horarios[0]['aberto'], 'domingo fechado');
        $this->assertTrue($horarios[2]['aberto'], 'terça aberta');
        $this->assertSame(1080, $horarios[6]['fimMin'], 'sábado fecha às 18h');
    }

    public function test_abrir_o_domingo_libera_o_agendamento(): void
    {
        $horarios = Expediente::horariosPadrao();
        $horarios[0] = ['aberto' => true, 'inicioMin' => 480, 'fimMin' => 1200];

        $this->patchJson('/api/barbearia', ['horarios' => $horarios])->assertOk();

        // Rafael ainda não trabalha domingo…
        $this->postJson('/api/agendamentos', $this->payload(['data' => self::DOMINGO]))
            ->assertStatus(422);

        // …mas passa a trabalhar, e aí o agendamento entra.
        Barbeiro::where('id', 'b1')->update(['dias_trabalho' => json_encode([0, 2, 3, 4, 5, 6])]);

        $this->postJson('/api/agendamentos', $this->payload(['data' => self::DOMINGO]))
            ->assertCreated();
    }
}
