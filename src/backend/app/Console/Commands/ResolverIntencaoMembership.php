<?php

namespace App\Console\Commands;

use App\Models\Assinatura;
use App\Models\Cliente;
use App\Models\Tenant;
use App\Support\CurrentTenant;
use App\Support\Rede\PlanoEmRede;
use App\Support\Tenant\TenantAudit;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\DB;

/**
 * SUPORTE: nunca libera por idade, timeout ou consulta remota vazia isolada.
 * 1. Consulte: php artisan memberships:resolver-intencao TENANT CLIENTE --consultar
 * 2. Encerre/aguarde TODAS as requisições desse cliente. Confira definitivamente
 *    no provedor a ausência ou o cancelamento da recorrência (inclusive a
 *    externalReference membership:TENANT:CLIENTE). Este comando NÃO chama HTTP.
 * 3. Execute com --intencao=SHA256 exibido, --motivo="ticket e conferência",
 *    --confirmo-provedor-ausente-ou-cancelado --confirmo-sem-requisicao-em-voo.
 * Se houver plano local em vigor, resolva/cancele-o pelo fluxo normal primeiro.
 * Nunca inclua credenciais, código de vínculo ou dados de cartão no motivo.
 * A conferência é responsabilidade do operador; o comando não a simula.
 */
class ResolverIntencaoMembership extends Command
{
    protected $signature = 'memberships:resolver-intencao
        {tenant : ID exato da barbearia}
        {cliente : ID exato da ficha local}
        {--consultar : Somente exibir o identificador SHA256 da intenção}
        {--intencao= : SHA256 da intenção que foi conferida}
        {--motivo= : Motivo/ticket da conferência, sem segredos}
        {--confirmo-provedor-ausente-ou-cancelado : Ausência/cancelamento definitivamente conferidos}
        {--confirmo-sem-requisicao-em-voo : Nenhuma contratação/troca deste cliente ainda está em execução}';

    protected $description = 'Resolve intenção de assinatura somente após conferência operacional explícita e auditada';

    public function handle(): int
    {
        $tenant = Tenant::find((string) $this->argument('tenant'));
        if ($tenant === null) {
            $this->error('Barbearia não encontrada.');

            return self::FAILURE;
        }

        return app(CurrentTenant::class)->run($tenant, function () {
            $cliente = Cliente::whereKey((string) $this->argument('cliente'))->first();
            if ($cliente === null) {
                $this->error('Cliente não encontrado nesta barbearia.');

                return self::FAILURE;
            }
            if ($this->option('consultar')) {
                $this->line($cliente->membership_intent_token === null ? 'Nenhuma intenção pendente.'
                    : 'Intenção SHA256: '.hash('sha256', $cliente->membership_intent_token));

                return self::SUCCESS;
            }
            $motivo = trim((string) $this->option('motivo'));
            $expected = (string) $this->option('intencao');
            if (! $this->option('confirmo-provedor-ausente-ou-cancelado') || ! $this->option('confirmo-sem-requisicao-em-voo')
                || $motivo === '' || mb_strlen($motivo) > 500 || ! preg_match('/^[a-f0-9]{64}$/', $expected)) {
                $this->error('Informe intenção SHA256, motivo (até 500 caracteres) e ambas as confirmações explícitas.');

                return self::FAILURE;
            }

            return DB::transaction(function () use ($cliente, $expected, $motivo) {
                // Ordem AS locais → Cliente. A linha Cliente também serializa
                // INSERTs de assinaturas, que não têm gap lock no PostgreSQL.
                Assinatura::where('cliente_id', $cliente->id)->orderBy('id')->lockForUpdate()->get();
                $locked = Cliente::whereKey($cliente->id)->lockForUpdate()->firstOrFail();
                if ($locked->membership_intent_token === null) {
                    $this->info('Nenhuma intenção pendente.');

                    return self::SUCCESS; // repetição segura, sem nova auditoria
                }
                if (! hash_equals(hash('sha256', $locked->membership_intent_token), $expected)) {
                    $this->error('A intenção mudou. Refaça a conferência; nada foi liberado.');

                    return self::FAILURE;
                }
                // Releitura após Cliente: inclui criação que commitou enquanto
                // esperávamos. Sem inverter a ordem para travar AS novas aqui.
                if (app(PlanoEmRede::class)->temPlanoLocalEmVigor($locked)) {
                    $this->error('Existe plano local em vigor. Resolva-o pelo fluxo normal antes de liberar a intenção.');

                    return self::FAILURE;
                }
                $locked->forceFill([
                    'membership_intent_token' => null, 'membership_intent_plano_id' => null,
                    'membership_intent_card_id' => null, 'membership_intent_started_at' => null,
                    'membership_intent_benefit_version_id' => null,
                ])->save();
                TenantAudit::log('membership_intent_resolved_by_support', 'cliente', $locked->id, [
                    'motivo' => $motivo, 'provedor_ausente_ou_cancelado_confirmado' => true,
                    'sem_requisicao_em_voo_confirmado' => true,
                ]);
                $this->info('Intenção resolvida com auditoria. Nenhuma chamada ao provedor foi feita.');

                return self::SUCCESS;
            });
        });
    }
}
