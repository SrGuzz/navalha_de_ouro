<?php

namespace Tests\Feature;

use App\Enums\UserType;
use App\Models\Organization;
use App\Models\PlatformAuditLog;
use App\Models\SaasPlan;
use App\Models\Scopes\TenantScope;
use App\Models\Tenant;
use App\Models\TenantAuditLog;
use App\Models\User;
use App\Support\CurrentTenant;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

/**
 * Copiar configurações da matriz para filiais (AW Code): a prévia não grava
 * nem registra nada; aplicar grava só os grupos pedidos, só nas filiais
 * escolhidas da mesma rede, pelas mesmas regras das telas de Configurações,
 * e repetir não grava de novo. A matriz nunca muda.
 */
class CopiaConfiguracoesRedeTest extends TestCase
{
    use RefreshDatabase;

    private Organization $rede;

    private Tenant $filial;

    private Tenant $filial2;

    private Tenant $outra;

    private const CONFIG_MATRIZ = [
        'min_advance_minutes' => 60, 'max_advance_days' => 30, 'slot_minutes' => 15, 'allow_cancellation' => false,
        'cancellation_limit_hours' => 12, 'allow_reschedule' => false, 'allow_no_preference' => false, 'require_verified_phone' => true,
        'lembrete_antecedencia_min' => 720,
        'sinal_obrigatorio' => 'todos', 'faltas_para_sinal' => 2, 'faltas_para_bloqueio' => 3, 'cancelamento_tardio' => 'reter_sinal',
        'fidelidade_ativa' => false, 'fidelidade_meta' => 8,
    ];

    protected function setUp(): void
    {
        parent::setUp();
        $this->tenant->update(['nome' => 'Navalha Matriz'] + self::CONFIG_MATRIZ);
        $this->filial = $this->criarTenant('filial', 'filial', ['nome' => 'Navalha Centro']);
        $this->filial2 = $this->criarTenant('filial2', 'filial2', ['nome' => 'Navalha Sul']);
        $this->outra = $this->criarTenant('outra', 'outra', ['nome' => 'Outra Rede Unidade']);

        $this->rede = Organization::create(['nome' => 'Rede Navalha', 'status' => Organization::STATUS_ACTIVE]);
        foreach ([$this->tenant, $this->filial, $this->filial2] as $t) {
            $t->forceFill(['organization_id' => $this->rede->id])->save();
        }
        $this->rede->forceFill(['primary_tenant_id' => $this->tenant->id])->save();
        $outraRede = Organization::create(['nome' => 'Outra Rede', 'status' => Organization::STATUS_ACTIVE]);
        $this->outra->forceFill(['organization_id' => $outraRede->id])->save();
        $outraRede->forceFill(['primary_tenant_id' => $this->outra->id])->save();

        $admin = new User;
        $admin->forceFill([
            'name' => 'Admin', 'email' => 'admin@plataforma.com', 'password' => 'senha1234',
            'user_type' => UserType::PlatformAdmin, 'tenant_id' => null,
        ]);
        $admin->saveQuietly();
        app(CurrentTenant::class)->forget();
        Sanctum::actingAs($admin);
    }

    private function copiar(array $grupos, array $unidades, bool $previa, ?string $rede = null, ?string $versao = null)
    {
        return $this->postJson('/api/platform/organizations/'.($rede ?? $this->rede->id).'/copiar-configuracoes', array_filter([
            'grupos' => $grupos, 'unidades' => $unidades, 'previa' => $previa, 'versao' => $versao,
        ], fn ($v) => $v !== null));
    }

    /** @return array<string, mixed> */
    private function config(Tenant $t): array
    {
        return Tenant::query()->whereKey($t->id)->first()->only(array_keys(self::CONFIG_MATRIZ));
    }

    private function auditoriasDaUnidade(): int
    {
        return TenantAuditLog::withoutGlobalScope(TenantScope::class)->where('action', 'settings_copied_from_matrix')->count();
    }

    private function comPagamentoOnline(Tenant $t): void
    {
        $plano = SaasPlan::create([
            'nome' => 'Plano online', 'preco' => 99, 'billing_interval' => 'monthly', 'trial_days' => 0,
            'allow_online_payments' => true, 'allow_custom_whatsapp' => false, 'features' => [], 'ativo' => true,
        ]);
        $t->forceFill(['saas_plan_id' => $plano->id, 'online_payment_enabled' => true])->save();
    }

    public function test_previa_mostra_de_para_e_nao_grava_nem_registra(): void
    {
        $antes = $this->config($this->filial);

        $res = $this->copiar(['agendamento', 'lembrete'], ['filial'], true)->assertOk()
            ->assertJsonPath('previa', true)
            ->assertJsonPath('matriz', ['id' => $this->tenant->id, 'nome' => 'Navalha Matriz'])
            ->assertJsonPath('grupos', ['agendamento', 'lembrete'])
            ->assertJsonPath('unidades.0.id', 'filial')
            ->assertJsonPath('unidades.0.resultado', 'diferencas');

        $mudancas = collect($res->json('unidades.0.mudancas'))->keyBy('campo');
        $this->assertSame(['grupo' => 'agendamento', 'campo' => 'slotMinutes', 'de' => 30, 'para' => 15], $mudancas['slotMinutes']);
        $this->assertSame(['grupo' => 'lembrete', 'campo' => 'reminderLeadMinutes', 'de' => 1440, 'para' => 720], $mudancas['reminderLeadMinutes']);
        $this->assertSame(false, $mudancas['allowCancellation']['para']);
        // Só os grupos pedidos.
        $this->assertSame([], array_values(array_diff($mudancas->pluck('grupo')->unique()->all(), ['agendamento', 'lembrete'])));

        $this->assertSame($antes, $this->config($this->filial));
        $this->assertSame(0, $this->auditoriasDaUnidade());
        $this->assertSame(0, PlatformAuditLog::where('action', 'organization_settings_copied')->count());
    }

    public function test_aplica_so_os_grupos_pedidos_so_nas_unidades_escolhidas(): void
    {
        $antesMatriz = $this->config($this->tenant);
        $antesFilial2 = $this->config($this->filial2);
        $antesOutra = $this->config($this->outra);

        $this->copiar(['agendamento', 'lembrete'], ['filial'], false)->assertOk()
            ->assertJsonPath('previa', false)
            ->assertJsonPath('unidades.0.resultado', 'aplicado')
            ->assertJsonCount(1, 'unidades');

        $filial = Tenant::find('filial');
        $this->assertSame(15, $filial->slot_minutes);
        $this->assertSame(60, $filial->min_advance_minutes);
        $this->assertFalse($filial->allow_cancellation);
        $this->assertTrue($filial->require_verified_phone);
        $this->assertSame(720, (int) $filial->lembrete_antecedencia_min);
        // Faltas e fidelidade não foram pedidos.
        $this->assertNotSame('todos', $filial->sinal_obrigatorio);
        $this->assertNotSame(false, $filial->fidelidade_ativa);
        $this->assertNull($filial->faltas_para_bloqueio);

        $this->assertSame($antesMatriz, $this->config($this->tenant));
        $this->assertSame($antesFilial2, $this->config($this->filial2));
        $this->assertSame($antesOutra, $this->config($this->outra));

        $log = TenantAuditLog::withoutGlobalScope(TenantScope::class)->where('action', 'settings_copied_from_matrix')->sole();
        $this->assertSame('filial', $log->tenant_id);
        $this->assertSame($this->tenant->id, $log->metadata['matriz']);
        $this->assertSame(['agendamento', 'lembrete'], $log->metadata['grupos']);
        $this->assertContains('reminderLeadMinutes', $log->metadata['campos']);
        $plataforma = PlatformAuditLog::where('action', 'organization_settings_copied')->sole();
        $this->assertSame(['filial' => 'aplicado'], $plataforma->metadata['unidades']);
    }

    public function test_repetir_nao_grava_de_novo(): void
    {
        $this->copiar(['agendamento', 'lembrete', 'faltas', 'fidelidade'], ['filial', 'filial2'], false)->assertOk();
        $auditorias = $this->auditoriasDaUnidade();

        $this->copiar(['agendamento', 'lembrete', 'faltas', 'fidelidade'], ['filial', 'filial2'], false)->assertOk()
            ->assertJsonPath('unidades.0.resultado', 'pulado') // só o sinal (sem pagamento online) ficou diferente
            ->assertJsonPath('unidades.0.mudancas', []);
        $this->assertSame($auditorias, $this->auditoriasDaUnidade());

        $this->copiar(['agendamento'], ['filial'], false)->assertOk()
            ->assertJsonPath('unidades.0.resultado', 'sem_mudancas')
            ->assertJsonPath('unidades.0.pulados', []);
        $this->copiar(['agendamento'], ['filial'], true)->assertOk()->assertJsonPath('unidades.0.resultado', 'igual');
    }

    public function test_sinal_obrigatorio_e_pulado_sem_pagamento_online_e_o_resto_de_faltas_e_aplicado(): void
    {
        $this->copiar(['faltas'], ['filial'], true)->assertOk()
            ->assertJsonPath('unidades.0.pulados.0.campo', 'sinalObrigatorio')
            ->assertJsonPath('unidades.0.resultado', 'diferencas');

        $res = $this->copiar(['faltas'], ['filial'], false)->assertOk()
            ->assertJsonPath('unidades.0.resultado', 'aplicado')
            ->assertJsonPath('unidades.0.pulados.0.grupo', 'faltas')
            ->assertJsonPath('unidades.0.pulados.0.campo', 'sinalObrigatorio');
        $this->assertStringContainsString('pagamento online', $res->json('unidades.0.pulados.0.motivo'));

        $filial = Tenant::find('filial');
        $this->assertNotSame('todos', $filial->sinal_obrigatorio);
        $this->assertSame(2, $filial->faltas_para_sinal);
        $this->assertSame(3, $filial->faltas_para_bloqueio);
        $this->assertSame('reter_sinal', $filial->cancelamento_tardio);
    }

    public function test_sinal_obrigatorio_e_copiado_quando_a_unidade_tem_pagamento_online(): void
    {
        $this->comPagamentoOnline($this->filial);

        $this->copiar(['faltas'], ['filial'], false)->assertOk()
            ->assertJsonPath('unidades.0.resultado', 'aplicado')
            ->assertJsonPath('unidades.0.pulados', []);

        $this->assertSame('todos', Tenant::find('filial')->sinal_obrigatorio);
    }

    public function test_fidelidade_copia_ativa_e_meta(): void
    {
        $this->copiar(['fidelidade'], ['filial'], false)->assertOk()->assertJsonPath('unidades.0.resultado', 'aplicado');

        $filial = Tenant::find('filial');
        $this->assertFalse($filial->fidelidade_ativa);
        $this->assertSame(8, $filial->fidelidade_meta);
        // Agendamento não foi pedido.
        $this->assertSame(30, $filial->slot_minutes ?: 30);
    }

    public function test_copia_interrompida_avisa_e_registra_o_que_ja_foi_gravado(): void
    {
        // A segunda unidade (por nome) sai da rede enquanto a primeira grava.
        Tenant::updated(function (Tenant $t) {
            if ($t->id === 'filial') {
                DB::table('tenants')->where('id', 'filial2')->update(['organization_id' => null]);
            }
        });

        $res = $this->copiar(['agendamento'], ['filial', 'filial2'], false)->assertUnprocessable()->assertJsonValidationErrors('unidades');
        $this->assertStringContainsString('podem já ter recebido a cópia', $res->json('message'));

        $this->assertSame(15, Tenant::find('filial')->slot_minutes);
        $this->assertSame(30, Tenant::find('filial2')->slot_minutes ?: 30);
        $log = PlatformAuditLog::where('action', 'organization_settings_copied')->sole();
        $this->assertTrue($log->metadata['interrompida']);
        $this->assertSame(['filial' => 'aplicado'], $log->metadata['unidades']);
    }

    public function test_aplicar_com_a_versao_da_previa_grava_o_que_foi_conferido(): void
    {
        $versao = $this->copiar(['agendamento'], ['filial', 'filial2'], true)->assertOk()->json('versao');
        $this->assertMatchesRegularExpression('/^[0-9a-f]{64}$/', $versao);
        // A ordem da escolha não muda a versão.
        $this->assertSame($versao, $this->copiar(['agendamento'], ['filial2', 'filial'], true)->json('versao'));

        $this->copiar(['agendamento'], ['filial', 'filial2'], false, versao: $versao)->assertOk()
            ->assertJsonPath('unidades.0.resultado', 'aplicado')
            ->assertJsonPath('unidades.1.resultado', 'aplicado');
        $this->assertSame(15, Tenant::find('filial')->slot_minutes);
    }

    public function test_matriz_mudou_depois_da_previa_recusa_sem_gravar_nada(): void
    {
        $versao = $this->copiar(['agendamento'], ['filial'], true)->assertOk()->json('versao');
        $this->tenant->forceFill(['slot_minutes' => 20])->save();

        $this->copiar(['agendamento'], ['filial'], false, versao: $versao)->assertUnprocessable()->assertJsonValidationErrors('versao');

        $this->assertSame(30, Tenant::find('filial')->slot_minutes ?: 30);
        $this->assertSame(0, $this->auditoriasDaUnidade());
        $this->assertSame(0, PlatformAuditLog::where('action', 'organization_settings_copied')->count());
    }

    public function test_escolha_diferente_da_previa_recusa_sem_gravar_nada(): void
    {
        $versao = $this->copiar(['agendamento'], ['filial'], true)->assertOk()->json('versao');

        $this->copiar(['agendamento'], ['filial', 'filial2'], false, versao: $versao)->assertUnprocessable()->assertJsonValidationErrors('versao');
        $this->copiar(['agendamento', 'lembrete'], ['filial'], false, versao: $versao)->assertUnprocessable()->assertJsonValidationErrors('versao');
        $this->copiar(['agendamento'], ['filial'], false, versao: 'curta')->assertUnprocessable()->assertJsonValidationErrors('versao');

        $this->assertSame(30, Tenant::find('filial')->slot_minutes ?: 30);
        $this->assertSame(0, $this->auditoriasDaUnidade());
    }

    public function test_previa_so_com_campos_que_nao_serao_copiados_e_pulado(): void
    {
        $this->tenant->forceFill(['lembrete_antecedencia_min' => 45])->save();

        $this->copiar(['lembrete'], ['filial'], true)->assertOk()
            ->assertJsonPath('unidades.0.resultado', 'pulado')
            ->assertJsonPath('unidades.0.mudancas', [])
            ->assertJsonPath('unidades.0.pulados.0.motivo', 'O valor da matriz não é aceito nas configurações; o da unidade fica como está.');
    }

    public function test_valor_da_matriz_fora_das_regras_nao_e_copiado(): void
    {
        $this->tenant->forceFill(['lembrete_antecedencia_min' => 45])->save();

        $this->copiar(['lembrete'], ['filial'], false)->assertOk()
            ->assertJsonPath('unidades.0.resultado', 'pulado')
            ->assertJsonPath('unidades.0.pulados.0.campo', 'reminderLeadMinutes');

        $this->assertNull(Tenant::find('filial')->lembrete_antecedencia_min);
    }

    public function test_unidade_de_outra_rede_e_recusada_sem_gravar_nada(): void
    {
        $antes = $this->config($this->filial);

        $this->copiar(['agendamento'], ['filial', 'outra'], false)->assertUnprocessable()->assertJsonValidationErrors('unidades');
        $this->copiar(['agendamento'], ['naoexiste'], true)->assertUnprocessable()->assertJsonValidationErrors('unidades');

        $this->assertSame($antes, $this->config($this->filial));
        $this->assertSame(0, $this->auditoriasDaUnidade());
    }

    public function test_matriz_nunca_recebe_a_copia(): void
    {
        $this->copiar(['agendamento'], [$this->tenant->id, 'filial'], false)->assertUnprocessable()->assertJsonValidationErrors('unidades');

        $this->assertSame(30, Tenant::find('filial')->slot_minutes ?: 30);
    }

    public function test_grupo_fora_da_lista_e_recusado(): void
    {
        $this->copiar(['pagamento'], ['filial'], true)->assertUnprocessable()->assertJsonValidationErrors('grupos');
        $this->copiar(['agendamento', 'agendamento'], ['filial'], true)->assertUnprocessable()->assertJsonValidationErrors('grupos.0');
        $this->copiar([], ['filial'], true)->assertUnprocessable()->assertJsonValidationErrors('grupos');
        $this->copiar(['agendamento'], [], true)->assertUnprocessable()->assertJsonValidationErrors('unidades');
        $this->postJson("/api/platform/organizations/{$this->rede->id}/copiar-configuracoes", ['grupos' => ['agendamento'], 'unidades' => ['filial']])
            ->assertUnprocessable()->assertJsonValidationErrors('previa');
    }

    public function test_rede_sem_matriz_desativada_ou_inexistente(): void
    {
        $this->rede->update(['status' => Organization::STATUS_DISABLED]);
        $this->copiar(['agendamento'], ['filial'], true)->assertUnprocessable()->assertJsonValidationErrors('unidades');

        $this->rede->update(['status' => Organization::STATUS_ACTIVE]);
        $this->rede->forceFill(['primary_tenant_id' => null])->save();
        $this->copiar(['agendamento'], ['filial'], true)->assertUnprocessable()->assertJsonValidationErrors('unidades');

        $this->copiar(['agendamento'], ['filial'], true, 'nao-existe')->assertNotFound();
    }

    public function test_so_admin_da_plataforma(): void
    {
        $dono = $this->atuarComoDono();
        app(CurrentTenant::class)->forget();
        Sanctum::actingAs($dono);

        $this->copiar(['agendamento'], ['filial'], false)->assertForbidden();
        $this->assertSame(30, Tenant::find('filial')->slot_minutes ?: 30);
    }
}
