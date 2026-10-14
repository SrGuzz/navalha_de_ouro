<?php

namespace Tests\Feature;

use App\Enums\ReminderStatus;
use App\Enums\ReminderType;
use App\Jobs\ProcessAppointmentReminder;
use App\Models\Agendamento;
use App\Models\AppointmentReminder;
use App\Models\Barbeiro;
use App\Models\Cliente;
use App\Models\PushInscricao;
use App\Models\Servico;
use App\Models\User;
use App\Support\CurrentTenant;
use App\Support\Push\Notificacao;
use App\Support\Push\PushSender;
use App\Support\Push\WebPushSender;
use App\Support\WhatsApp\ReminderSchedule;
use GuzzleHttp\Handler\MockHandler;
use GuzzleHttp\HandlerStack;
use GuzzleHttp\Psr7\Response;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Http;
use Laravel\Sanctum\Sanctum;
use Minishlink\WebPush\VAPID;
use Tests\TestCase;

/**
 * Notificações do app (Web Push): inscrição do aparelho de quem está logado e
 * os avisos de agenda para o profissional e para o cliente.
 */
class NotificacoesPushTest extends TestCase
{
    use RefreshDatabase;

    /** @var list<array{ids: list<string>, notificacao: Notificacao}> */
    private array $enviadas = [];

    /** @var array<string, string> resultado forçado por endpoint */
    private array $resultadoPorEndpoint = [];

    protected function setUp(): void
    {
        parent::setUp();
        $this->travelTo(Carbon::parse('2026-07-01 09:00', config('tenant.timezone')));
        config()->set('webpush.vapid.public_key', 'chave-publica-de-teste');
        config()->set('webpush.vapid.private_key', 'chave-privada-de-teste');

        $teste = $this;
        $this->app->instance(PushSender::class, new class($teste) implements PushSender
        {
            public function __construct(private NotificacoesPushTest $teste) {}

            public function enviar(iterable $inscricoes, Notificacao $notificacao): array
            {
                return $this->teste->registrarEnvio($inscricoes, $notificacao);
            }
        });

        Barbeiro::create([
            'id' => 'b1', 'nome' => 'Rafael', 'iniciais' => 'RA', 'cor' => '#C9A227', 'especialidades' => 'Corte',
            'horario' => 'Seg–Sáb', 'ativo' => true, 'dias_trabalho' => [0, 1, 2, 3, 4, 5, 6], 'inicio_min' => 480, 'fim_min' => 1200,
        ]);
        Servico::create([
            'id' => 's1', 'nome' => 'Corte', 'duracao_min' => 45, 'preco' => 65, 'comissao_pct' => 45,
            'tipo' => 'servico', 'ativo' => true, 'cobre_por_assinatura' => true,
        ]);
        Cliente::create([
            'id' => 'c1', 'nome' => 'Thiago Prado', 'telefone' => '(11) 90000-0000',
            'cliente_desde' => '2023-01-01', 'visitas' => 0, 'faltas' => 0, 'fidelidade_selos' => 0, 'creditos' => 0,
        ]);
    }

    /** @return array<string, string> */
    public function registrarEnvio(iterable $inscricoes, Notificacao $notificacao): array
    {
        $resultado = [];
        $ids = [];
        foreach ($inscricoes as $inscricao) {
            $ids[] = $inscricao->dono_tipo.':'.$inscricao->dono_id;
            $resultado[$inscricao->id] = $this->resultadoPorEndpoint[$inscricao->endpoint] ?? PushSender::ENVIADA;
        }
        $this->enviadas[] = ['ids' => $ids, 'notificacao' => $notificacao];

        return $resultado;
    }

    private function inscrever(string $tipo, string $donoId, string $endpoint): PushInscricao
    {
        return PushInscricao::create([
            'dono_tipo' => $tipo, 'dono_id' => $donoId, 'endpoint' => $endpoint,
            'endpoint_hash' => PushInscricao::hashDoEndpoint($endpoint), 'chave_p256dh' => 'p256', 'chave_auth' => 'auth',
        ]);
    }

    private function barbeiroComAcesso(): User
    {
        $user = $this->atuarComo('barbeiro');
        $user->update(['barbeiro_id' => 'b1']);
        $this->inscrever(PushInscricao::DONO_USER, (string) $user->id, 'https://push.example/barbeiro');

        return $user;
    }

    /** @return list<string> */
    private function titulosPara(string $dono): array
    {
        return array_values(array_map(
            fn ($e) => $e['notificacao']->titulo,
            array_filter($this->enviadas, fn ($e) => in_array($dono, $e['ids'], true)),
        ));
    }

    private function agendar(): void
    {
        $this->postJson('/api/agendamentos', [
            'clienteId' => 'c1', 'clienteNome' => 'Thiago Prado', 'servicoId' => 's1', 'servicoNome' => 'Corte',
            'barbeiroId' => 'b1', 'data' => '2026-07-02', 'inicioMin' => 600, 'duracaoMin' => 45, 'status' => 'agendado',
        ])->assertCreated();
    }

    // -- Inscrição -------------------------------------------------------------

    public function test_chave_publica_so_aparece_com_as_chaves_configuradas(): void
    {
        $this->getJson('/api/push/chave')->assertOk()->assertJson(['ativo' => true, 'chavePublica' => 'chave-publica-de-teste']);

        config()->set('webpush.vapid.private_key', null);
        $this->getJson('/api/push/chave')->assertOk()->assertJson(['ativo' => false, 'chavePublica' => null]);
    }

    public function test_equipe_e_cliente_inscrevem_o_aparelho_e_ele_passa_para_quem_entrou(): void
    {
        $user = $this->atuarComo('barbeiro');
        $corpo = ['endpoint' => 'https://fcm.googleapis.com/fcm/send/abc', 'keys' => ['p256dh' => 'BPk', 'auth' => 'au']];

        $this->postJson('/api/push/inscricoes', $corpo)->assertCreated();
        $this->postJson('/api/push/inscricoes', $corpo)->assertCreated(); // repetir não duplica
        $this->assertSame(1, PushInscricao::count());
        $this->assertSame((string) $user->id, PushInscricao::first()->dono_id);
        // As chaves do navegador ficam cifradas no banco.
        $this->assertNotSame('BPk', PushInscricao::query()->toBase()->value('chave_p256dh'));

        Sanctum::actingAs(Cliente::findOrFail('c1'));
        $this->postJson('/api/push/inscricoes', $corpo)->assertCreated();
        $inscricao = PushInscricao::first();
        $this->assertSame([PushInscricao::DONO_CLIENTE, 'c1'], [$inscricao->dono_tipo, $inscricao->dono_id]);
        $this->assertSame(1, PushInscricao::count());

        $this->postJson('/api/push/inscricoes/remover', ['endpoint' => $corpo['endpoint']])->assertOk()->assertJson(['removida' => true]);
        $this->assertSame(0, PushInscricao::count());
    }

    public function test_inscricao_exige_login_https_e_chaves_no_servidor(): void
    {
        $corpo = ['endpoint' => 'https://push.example/x', 'keys' => ['p256dh' => 'a', 'auth' => 'b']];
        $this->postJson('/api/push/inscricoes', $corpo)->assertUnauthorized();

        $this->atuarComo('recepcao');
        $this->postJson('/api/push/inscricoes', [...$corpo, 'endpoint' => 'http://push.example/x'])->assertUnprocessable();

        config()->set('webpush.vapid.public_key', null);
        $this->postJson('/api/push/inscricoes', $corpo)->assertStatus(409);
    }

    public function test_cancelar_so_remove_a_propria_inscricao(): void
    {
        $this->inscrever(PushInscricao::DONO_CLIENTE, 'c1', 'https://push.example/cliente');
        $this->atuarComo('recepcao');

        $this->postJson('/api/push/inscricoes/remover', ['endpoint' => 'https://push.example/cliente'])->assertOk()->assertJson(['removida' => false]);
        $this->assertSame(1, PushInscricao::count());
    }

    // -- Avisos de agenda ------------------------------------------------------

    public function test_horario_marcado_pela_recepcao_avisa_o_profissional_e_o_cliente(): void
    {
        $barbeiro = $this->barbeiroComAcesso();
        $this->inscrever(PushInscricao::DONO_CLIENTE, 'c1', 'https://push.example/cliente');
        $recepcao = $this->atuarComo('recepcao');
        $this->inscrever(PushInscricao::DONO_USER, (string) $recepcao->id, 'https://push.example/recepcao');

        $this->agendar();

        $this->assertSame(['Novo horário na sua agenda'], $this->titulosPara("user:{$barbeiro->id}"));
        $paraBarbeiro = $this->enviadas[0]['notificacao'];
        $this->assertSame('Thiago · Corte — Amanhã às 10h', $paraBarbeiro->corpo);
        $this->assertStringStartsWith('/admin/agenda?data=2026-07-02&agendamento=', $paraBarbeiro->url);

        $this->assertSame(['Horário marcado'], $this->titulosPara('cliente:c1'));
        // Quem marcou não recebe aviso do que ele mesmo fez.
        $this->assertSame([], $this->titulosPara("user:{$recepcao->id}"));
    }

    public function test_profissional_que_marca_na_propria_agenda_nao_e_avisado(): void
    {
        $barbeiro = $this->barbeiroComAcesso();
        Sanctum::actingAs($barbeiro);

        $this->agendar();

        $this->assertSame([], $this->titulosPara("user:{$barbeiro->id}"));
    }

    public function test_cliente_que_cancela_avisa_o_profissional_e_nao_a_si_mesmo(): void
    {
        $barbeiro = $this->barbeiroComAcesso();
        $this->inscrever(PushInscricao::DONO_CLIENTE, 'c1', 'https://push.example/cliente');
        Agendamento::create([
            'id' => 'ag1', 'cliente_id' => 'c1', 'cliente_nome' => 'Thiago Prado', 'barbeiro_id' => 'b1',
            'servico_nome' => 'Corte', 'data' => '2026-07-03', 'inicio_min' => 900, 'duracao_min' => 45, 'status' => 'agendado',
        ]);

        Sanctum::actingAs(Cliente::findOrFail('c1'));
        $this->patchJson('/api/agendamentos/ag1', ['status' => 'cancelado'])->assertOk();

        $this->assertSame(['Horário cancelado'], $this->titulosPara("user:{$barbeiro->id}"));
        $this->assertSame('Thiago cancelou: Corte de Sex, 03/07 às 15h.', $this->enviadas[0]['notificacao']->corpo);
        $this->assertSame([], $this->titulosPara('cliente:c1'));
    }

    public function test_equipe_que_remarca_avisa_o_cliente(): void
    {
        $this->inscrever(PushInscricao::DONO_CLIENTE, 'c1', 'https://push.example/cliente');
        Agendamento::create([
            'id' => 'ag1', 'cliente_id' => 'c1', 'barbeiro_id' => 'b1', 'servico_nome' => 'Corte',
            'data' => '2026-07-03', 'inicio_min' => 900, 'duracao_min' => 45, 'status' => 'confirmado',
        ]);
        $this->atuarComoDono();

        $this->patchJson('/api/agendamentos/ag1', ['inicioMin' => 960])->assertOk();

        $this->assertSame(['Seu horário mudou'], $this->titulosPara('cliente:c1'));
        $this->assertSame('Corte com Rafael agora é Sex, 03/07 às 16h na Tenant navalhadeouro.', $this->enviadas[0]['notificacao']->corpo);
    }

    public function test_aparelho_que_saiu_tem_a_inscricao_apagada(): void
    {
        $this->barbeiroComAcesso();
        $this->resultadoPorEndpoint['https://push.example/barbeiro'] = PushSender::EXPIRADA;
        $this->atuarComo('recepcao');

        $this->agendar();

        $this->assertSame(0, PushInscricao::count());
    }

    public function test_sem_chaves_no_servidor_nada_e_enviado(): void
    {
        $this->barbeiroComAcesso();
        config()->set('webpush.vapid.public_key', null);
        $this->atuarComo('recepcao');

        $this->agendar();

        $this->assertSame([], $this->enviadas);
    }

    public function test_inscricao_de_outra_barbearia_nao_recebe(): void
    {
        $outra = $this->criarTenant('t2', 'outra');
        app(CurrentTenant::class)->run($outra, function () {
            PushInscricao::create([
                'dono_tipo' => PushInscricao::DONO_CLIENTE, 'dono_id' => 'c1', 'endpoint' => 'https://push.example/outra',
                'endpoint_hash' => PushInscricao::hashDoEndpoint('https://push.example/outra'), 'chave_p256dh' => 'p', 'chave_auth' => 'a',
            ]);
        });
        $this->atuarComo('recepcao');

        $this->agendar();

        $this->assertSame([], $this->enviadas);
    }

    public function test_lembrete_vai_junto_com_o_whatsapp_so_na_primeira_tentativa(): void
    {
        Http::fake();
        $this->inscrever(PushInscricao::DONO_CLIENTE, 'c1', 'https://push.example/cliente');
        $ag = Agendamento::create([
            'id' => 'ag1', 'cliente_id' => 'c1', 'barbeiro_id' => 'b1', 'servico_nome' => 'Corte',
            'data' => '2026-07-02', 'inicio_min' => 600, 'duracao_min' => 45, 'status' => 'confirmado',
        ]);
        $agendado = ReminderSchedule::scheduledFor($ag, 24 * 60, app(CurrentTenant::class)->timezone());
        $lembrete = AppointmentReminder::create([
            'agendamento_id' => 'ag1', 'type' => ReminderType::Reminder24h->value,
            'scheduled_for' => $agendado, 'status' => ReminderStatus::Dispatched->value, 'attempts' => 0,
        ]);

        (new ProcessAppointmentReminder($this->tenant->id, $lembrete->id))->handle();
        $this->assertSame(['Lembrete do seu horário'], $this->titulosPara('cliente:c1'));
        $this->assertSame('Corte com Rafael — Amanhã às 10h na Tenant navalhadeouro.', $this->enviadas[0]['notificacao']->corpo);

        // Retentativa do WhatsApp: a notificação do app não repete.
        $lembrete->refresh()->update(['status' => ReminderStatus::Dispatched->value]);
        (new ProcessAppointmentReminder($this->tenant->id, $lembrete->id))->handle();
        $this->assertCount(1, $this->titulosPara('cliente:c1'));
    }

    // -- Envio real (cifra + VAPID), com o serviço de entrega simulado -----------

    public function test_envio_real_cifra_e_entende_aparelho_que_saiu(): void
    {
        $vapid = VAPID::createVapidKeys();
        config()->set('webpush.vapid.public_key', $vapid['publicKey']);
        config()->set('webpush.vapid.private_key', $vapid['privateKey']);

        $ok = $this->inscricaoComChavesReais('https://push.example/ok');
        $saiu = $this->inscricaoComChavesReais('https://push.example/saiu');
        $servico = new MockHandler([new Response(201), new Response(410)]);
        $sender = new WebPushSender(['handler' => HandlerStack::create($servico)]);

        $resultado = $sender->enviar([$ok, $saiu], new Notificacao('Título', 'Corpo', '/agendamentos', 'tag-1'));

        $this->assertSame([$ok->id => PushSender::ENVIADA, $saiu->id => PushSender::EXPIRADA], $resultado);
    }

    private function inscricaoComChavesReais(string $endpoint): PushInscricao
    {
        $chave = openssl_pkey_new(['curve_name' => 'prime256v1', 'private_key_type' => OPENSSL_KEYTYPE_EC]);
        $ec = openssl_pkey_get_details($chave)['ec'];
        $ponto = "\x04".str_pad($ec['x'], 32, "\0", STR_PAD_LEFT).str_pad($ec['y'], 32, "\0", STR_PAD_LEFT);
        $b64 = fn (string $bytes) => rtrim(strtr(base64_encode($bytes), '+/', '-_'), '=');

        return $this->inscrever(PushInscricao::DONO_CLIENTE, 'c1', $endpoint)->fill([
            'chave_p256dh' => $b64($ponto), 'chave_auth' => $b64(random_bytes(16)),
        ]);
    }
}
