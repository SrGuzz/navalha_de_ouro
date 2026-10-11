<?php

namespace Tests\Feature;

use App\Models\SaasBillingProfile;
use App\Support\SaasBilling\SaasBillingManager;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\Client\Request;
use Illuminate\Support\Facades\Http;
use Tests\TestCase;

/**
 * O Asaas da plataforma avisa o dono de cada mensalidade também por WhatsApp,
 * SMS e ligação. A plataforma desliga esses canais ao criar o customer (antes da
 * 1ª cobrança) e por comando para os já criados; o e-mail da fatura continua.
 */
class AvisosAsaasSaasTest extends TestCase
{
    use RefreshDatabase;

    /** @var list<string> */
    private array $chamadas = [];

    protected function setUp(): void
    {
        parent::setUp();
        config()->set('saas_billing.provider', 'asaas');
        config()->set('saas_billing.asaas.environment', 'sandbox');
        config()->set('saas_billing.asaas.api_key', 'PLAT_KEY');
        config()->set('saas_billing.asaas.message_notifications', false);
        $this->tenant->update(['cnpj' => '11222333000181']);
    }

    /** @param  array<string, mixed>  $rotas  "METODO /caminho-regex" => resposta (array ou [corpo, status]) */
    private function asaas(array $rotas): void
    {
        Http::fake(function (Request $req) use ($rotas) {
            $path = preg_replace('~^/api/v3~', '', (string) parse_url($req->url(), PHP_URL_PATH));
            $this->chamadas[] = $req->method().' '.$path;
            foreach ($rotas as $padrao => $resposta) {
                [$metodo, $regex] = explode(' ', $padrao, 2);
                if ($req->method() === $metodo && preg_match('~^'.$regex.'$~', $path)) {
                    return is_int(array_key_first((array) $resposta)) ? Http::response(...$resposta) : Http::response($resposta, 200);
                }
            }

            return Http::response(['errors' => [['code' => 'not_mocked']]], 404);
        });
    }

    private function notificacoes(): array
    {
        return ['hasMore' => false, 'data' => [
            ['id' => 'not_criada', 'event' => 'PAYMENT_CREATED', 'whatsappEnabledForCustomer' => true],
            ['id' => 'not_vencida', 'event' => 'PAYMENT_OVERDUE', 'whatsappEnabledForCustomer' => true],
        ]];
    }

    public function test_customer_novo_ja_nasce_sem_whatsapp_sms_e_ligacao_do_asaas(): void
    {
        $this->asaas([
            'POST /customers' => ['id' => 'cus_1'],
            'GET /customers/cus_1/notifications' => $this->notificacoes(),
            'PUT /notifications/batch' => ['notifications' => []],
        ]);

        $this->assertSame('cus_1', app(SaasBillingManager::class)->resolveCustomer($this->tenant));

        Http::assertSent(function (Request $r) {
            if ($r->method() !== 'PUT' || ! str_ends_with($r->url(), '/notifications/batch')) {
                return false;
            }
            $this->assertSame('cus_1', $r['customer']);
            $this->assertSame(['not_criada', 'not_vencida'], array_column($r['notifications'], 'id'));
            foreach ($r['notifications'] as $n) {
                // Só os canais de mensagem: o e-mail da fatura não é tocado.
                $this->assertSame(['id', 'whatsappEnabledForCustomer', 'smsEnabledForCustomer', 'phoneCallEnabledForCustomer'], array_keys($n));
                $this->assertFalse($n['whatsappEnabledForCustomer']);
                $this->assertFalse($n['smsEnabledForCustomer']);
                $this->assertFalse($n['phoneCallEnabledForCustomer']);
            }

            return true;
        });
        // Desliga logo depois de criar o customer — antes de qualquer cobrança.
        $this->assertSame(['POST /customers', 'GET /customers/cus_1/notifications', 'PUT /notifications/batch'], $this->chamadas);
    }

    public function test_falha_ao_desligar_os_avisos_nao_impede_a_cobranca(): void
    {
        $this->asaas([
            'POST /customers' => ['id' => 'cus_1'],
            'GET /customers/cus_1/notifications' => [['errors' => [['code' => 'invalid']]], 400],
        ]);

        $this->assertSame('cus_1', app(SaasBillingManager::class)->resolveCustomer($this->tenant));
        $this->assertSame('cus_1', SaasBillingProfile::where('tenant_id', $this->tenant->id)->value('provider_customer_id'));
    }

    public function test_comando_desliga_os_avisos_de_quem_ja_tinha_customer(): void
    {
        SaasBillingProfile::create(['tenant_id' => $this->tenant->id, 'provider' => 'asaas', 'provider_customer_id' => 'cus_antigo']);
        $outro = $this->criarTenant('tenant-b', 'outrabarbearia');
        SaasBillingProfile::create(['tenant_id' => $outro->id, 'provider' => 'asaas']); // sem customer: ignorado
        $this->asaas([
            'GET /customers/cus_antigo/notifications' => $this->notificacoes(),
            'PUT /notifications/batch' => ['notifications' => []],
        ]);

        $this->artisan('saas:desligar-avisos-asaas')
            ->expectsOutputToContain('Avisos por WhatsApp/SMS desligados: 1. Falhas: 0.')
            ->assertSuccessful();
        $this->assertSame(['GET /customers/cus_antigo/notifications', 'PUT /notifications/batch'], $this->chamadas);
    }

    public function test_com_a_opcao_ligada_os_avisos_ficam_como_o_asaas_configura(): void
    {
        config()->set('saas_billing.asaas.message_notifications', true);
        $this->asaas(['POST /customers' => ['id' => 'cus_1']]);

        app(SaasBillingManager::class)->resolveCustomer($this->tenant);

        $this->assertSame(['POST /customers'], $this->chamadas);
    }
}
