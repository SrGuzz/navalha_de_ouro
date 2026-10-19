<?php

namespace Tests\Feature;

use App\Enums\DepositType;
use App\Support\CurrentTenant;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use PHPUnit\Framework\Attributes\DataProvider;
use Tests\TestCase;

class DepositSettingsTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        Http::preventStrayRequests();
        $this->atuarComoDono();
    }

    public static function tipos(): array
    {
        return [
            'percentual canônico' => ['percentage', DepositType::Percentage, 2000],
            'alias legado' => ['percent', DepositType::Percentage, 2000],
            'fixo' => ['fixed', DepositType::Fixed, 2500],
        ];
    }

    #[DataProvider('tipos')]
    public function test_salva_rele_e_calcula_sinal(string $tipo, DepositType $esperado, int $centavos): void
    {
        $this->patchJson('/api/configuracoes/pagamento', [
            'requireDeposit' => true, 'depositType' => $tipo, 'depositValue' => '25', 'paymentExpirationMinutes' => 10,
        ])->assertOk()->assertJsonPath('depositType', $esperado->value)
            ->assertJsonPath('depositValue', '25.00')->assertJsonPath('paymentExpirationMinutes', 10);

        $tenant = $this->tenant->fresh();
        $this->assertSame($esperado, $tenant->deposit_type);
        $this->assertSame($esperado->value, DB::table('tenants')->where('id', $tenant->id)->value('deposit_type'));
        $this->assertSame($centavos, $tenant->paymentPolicy()->chargeableCents(8000));
        $this->assertSame(10, $tenant->paymentPolicy()->expirationMinutes);
        app(CurrentTenant::class)->set($tenant);
        $this->getJson('/api/configuracoes/pagamento')->assertOk()->assertJsonPath('depositType', $esperado->value);
    }

    public static function tiposInvalidos(): array
    {
        return [['invalid'], [null], [123], [['percent']]];
    }

    #[DataProvider('tiposInvalidos')]
    public function test_tipo_invalido_nao_altera_configuracoes(mixed $tipo): void
    {
        $antes = DB::table('tenants')->where('id', $this->tenant->id)->first();
        $this->patchJson('/api/configuracoes/pagamento', [
            'requireDeposit' => true, 'depositType' => $tipo, 'depositValue' => '25', 'paymentExpirationMinutes' => 10,
        ])->assertUnprocessable()->assertJsonValidationErrors('depositType');
        $this->assertEquals($antes, DB::table('tenants')->where('id', $this->tenant->id)->first());
    }

    public function test_migration_normaliza_apenas_alias_legado_e_pode_repetir(): void
    {
        $fixo = $this->criarTenant('deposit-fixed', 'deposit-fixed', ['deposit_type' => 'fixed', 'deposit_value' => '12.34', 'payment_expiration_minutes' => 15]);
        $percentual = $this->criarTenant('deposit-percentage', 'deposit-percentage', ['deposit_type' => 'percentage', 'deposit_value' => '40', 'payment_expiration_minutes' => 20]);
        DB::table('tenants')->where('id', $this->tenant->id)->update([
            'deposit_type' => 'percent', 'deposit_value' => '25', 'require_deposit' => true, 'payment_expiration_minutes' => 10,
            'cancellation_limit_hours' => 10,
        ]);
        $antes = DB::table('tenants')->orderBy('id')->get()->keyBy('id');
        $migration = require database_path('migrations/2026_11_02_110000_normalize_legacy_deposit_type.php');
        $migration->up();
        $migration->up();
        // Rollback não deve reintroduzir um valor que o enum não aceita.
        $migration->down();
        foreach ([$fixo, $percentual] as $tenant) {
            $this->assertEquals($antes[$tenant->id], DB::table('tenants')->where('id', $tenant->id)->first());
        }
        $legado = DB::table('tenants')->where('id', $this->tenant->id)->first();
        $esperado = clone $antes[$this->tenant->id];
        $esperado->deposit_type = 'percentage';
        $this->assertEquals($esperado, $legado);
        $tenant = $this->tenant->fresh();
        app(CurrentTenant::class)->set($tenant);
        $this->getJson('/api/configuracoes/pagamento')->assertOk()->assertJsonPath('depositType', 'percentage')
            ->assertJsonPath('paymentExpirationMinutes', 10);
        $this->assertSame(DepositType::Percentage, $tenant->deposit_type);
        $this->assertSame(2000, $tenant->paymentPolicy()->chargeableCents(8000));
    }
}
