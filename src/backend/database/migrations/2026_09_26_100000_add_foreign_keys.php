<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Chaves estrangeiras em todas as relações do domínio (antes as ligações só
 * existiam nos models). Regras de exclusão, conforme o que o sistema de fato
 * apaga:
 *  - restrict (padrão): entidades que nunca são apagadas fisicamente — tenant,
 *    cliente, barbeiro, caixa, conta de pagamento — ou que têm exclusão lógica
 *    (serviço, plano, cartão). Impede apagar e deixar histórico órfão.
 *  - cascade: filhos que só existem com o pai (lembretes do agendamento, itens
 *    e pagamentos da comanda, itens do plano, mensagens da conversa, sessões).
 *  - set null: referências opcionais a algo que PODE ser apagado — o
 *    agendamento (a equipe exclui), produto, cartão — preservando o registro
 *    que aponta (pagamento, comanda, avaliação, conversa…).
 *
 * Ficam SEM FK, de propósito: ids de provedores externos (Asaas, Meta),
 * colunas polimórficas (tokenable_id, model_id, target_id, context_id) e o
 * autor em logs de auditoria (actor_*), que pode ser usuário ou cliente e
 * precisa sobreviver ao que registra.
 *
 * Também cria índice nas colunas de FK que ainda não tinham (o Postgres não
 * indexa FK sozinho — sem índice, o JOIN e a checagem do restrict varrem a
 * tabela).
 */
return new class extends Migration
{
    /** @var list<string> */
    private const TABELAS_DO_TENANT = [
        'agendamentos', 'appointment_reminders', 'assinaturas', 'avaliacoes', 'barbeiros', 'caixas', 'clientes',
        'comanda_pagamentos', 'comandas', 'customer_cards', 'customer_payment_profiles', 'movimentos_caixa',
        'password_resets', 'payment_accounts', 'payments', 'phone_verifications', 'planos', 'produtos',
        'saas_billing_audit_logs', 'saas_billing_profiles', 'saas_invoices', 'saas_subscriptions',
        'schedule_exceptions', 'servicos', 'tenant_audit_logs', 'users', 'whatsapp_accounts',
        'whatsapp_conversations', 'whatsapp_messages',
    ];

    /** @var list<array{0: string, 1: string, 2: string, 3: string}> [tabela, coluna, tabela pai, on delete] */
    private const RELACOES = [
        ['agendamentos', 'cliente_id', 'clientes', 'restrict'],
        ['agendamentos', 'servico_id', 'servicos', 'restrict'],
        ['agendamentos', 'barbeiro_id', 'barbeiros', 'restrict'],
        ['appointment_reminders', 'agendamento_id', 'agendamentos', 'cascade'],
        ['assinaturas', 'cliente_id', 'clientes', 'restrict'],
        ['assinaturas', 'plano_id', 'planos', 'restrict'],
        ['assinaturas', 'customer_card_id', 'customer_cards', 'set null'],
        ['avaliacoes', 'cliente_id', 'clientes', 'restrict'],
        ['avaliacoes', 'agendamento_id', 'agendamentos', 'set null'],
        ['avaliacoes', 'barbeiro_id', 'barbeiros', 'restrict'],
        ['clientes', 'plano_id', 'planos', 'restrict'],
        ['comanda_itens', 'comanda_id', 'comandas', 'cascade'],
        ['comanda_itens', 'servico_id', 'servicos', 'restrict'],
        ['comanda_itens', 'produto_id', 'produtos', 'set null'],
        ['comanda_pagamentos', 'comanda_id', 'comandas', 'cascade'],
        ['comanda_pagamentos', 'caixa_id', 'caixas', 'restrict'],
        ['comandas', 'cliente_id', 'clientes', 'restrict'],
        ['comandas', 'barbeiro_id', 'barbeiros', 'restrict'],
        ['comandas', 'agendamento_id', 'agendamentos', 'set null'],
        ['customer_cards', 'cliente_id', 'clientes', 'restrict'],
        ['customer_cards', 'payment_account_id', 'payment_accounts', 'restrict'],
        ['customer_payment_profiles', 'cliente_id', 'clientes', 'restrict'],
        ['customer_payment_profiles', 'payment_account_id', 'payment_accounts', 'restrict'],
        ['movimentos_caixa', 'caixa_id', 'caixas', 'restrict'],
        ['payment_webhook_events', 'payment_id', 'payments', 'set null'],
        ['payments', 'agendamento_id', 'agendamentos', 'set null'],
        ['payments', 'cliente_id', 'clientes', 'restrict'],
        ['payments', 'payment_account_id', 'payment_accounts', 'restrict'],
        ['plano_servico', 'plano_id', 'planos', 'cascade'],
        ['plano_servico', 'servico_id', 'servicos', 'restrict'],
        ['saas_billing_audit_logs', 'saas_subscription_id', 'saas_subscriptions', 'set null'],
        ['saas_billing_webhook_events', 'saas_invoice_id', 'saas_invoices', 'set null'],
        ['saas_invoices', 'saas_subscription_id', 'saas_subscriptions', 'restrict'],
        ['saas_subscriptions', 'saas_plan_id', 'saas_plans', 'restrict'],
        ['schedule_exceptions', 'barbeiro_id', 'barbeiros', 'restrict'],
        ['sessions', 'user_id', 'users', 'cascade'],
        ['tenants', 'saas_plan_id', 'saas_plans', 'restrict'],
        ['users', 'barbeiro_id', 'barbeiros', 'set null'],
        ['whatsapp_conversations', 'cliente_id', 'clientes', 'restrict'],
        ['whatsapp_conversations', 'agendamento_id', 'agendamentos', 'set null'],
        ['whatsapp_messages', 'conversation_id', 'whatsapp_conversations', 'cascade'],
        ['whatsapp_messages', 'agendamento_id', 'agendamentos', 'set null'],
    ];

    public function up(): void
    {
        foreach ($this->porTabela() as $tabela => $relacoes) {
            $semIndice = array_values(array_filter(
                array_column($relacoes, 0),
                fn (string $coluna) => ! $this->temIndiceIniciadoPor($tabela, $coluna),
            ));

            Schema::table($tabela, function (Blueprint $table) use ($relacoes, $semIndice) {
                foreach ($semIndice as $coluna) {
                    $table->index($coluna);
                }
                foreach ($relacoes as [$coluna, $pai, $onDelete]) {
                    $table->foreign($coluna)->references('id')->on($pai)->onDelete($onDelete);
                }
            });
        }
    }

    public function down(): void
    {
        foreach ($this->porTabela() as $tabela => $relacoes) {
            Schema::table($tabela, function (Blueprint $table) use ($relacoes) {
                foreach ($relacoes as [$coluna]) {
                    $table->dropForeign([$coluna]);
                }
            });
        }
        // Os índices criados aqui ficam: são inofensivos e úteis aos JOINs.
    }

    /** @return array<string, list<array{0: string, 1: string, 2: string}>> */
    private function porTabela(): array
    {
        $relacoes = array_merge(
            array_map(fn (string $t) => [$t, 'tenant_id', 'tenants', 'restrict'], self::TABELAS_DO_TENANT),
            self::RELACOES,
        );

        $agrupado = [];
        foreach ($relacoes as [$tabela, $coluna, $pai, $onDelete]) {
            $agrupado[$tabela][] = [$coluna, $pai, $onDelete];
        }

        return $agrupado;
    }

    private function temIndiceIniciadoPor(string $tabela, string $coluna): bool
    {
        foreach (Schema::getIndexes($tabela) as $indice) {
            if (($indice['columns'][0] ?? null) === $coluna) {
                return true;
            }
        }

        return false;
    }
};
