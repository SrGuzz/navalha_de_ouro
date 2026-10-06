<?php

namespace App\Support\DomainProvisioning;

use App\Enums\DomainProvisioningStatus;
use App\Models\TenantDomainProvisioning;

/**
 * Linha do tempo mostrada ao dono da barbearia enquanto o domínio é ativado.
 * Traduz os estados técnicos do job em etapas compreensíveis (concluída, em
 * andamento, a fazer ou com problema) — sem expor erros dos provedores.
 */
class ProvisioningTimeline
{
    /**
     * Etapas na ordem em que acontecem, com os estados do job que cada uma cobre.
     *
     * @return list<array{key:string,label:string,description:string,statuses:list<DomainProvisioningStatus>}>
     */
    private static function definicao(string $dominio): array
    {
        return [
            [
                'key' => 'cadastro',
                'label' => 'Cadastro confirmado',
                'description' => 'Recebemos seus dados e criamos a sua conta de dono.',
                'statuses' => [],
            ],
            [
                'key' => 'endereco',
                'label' => 'Reservando seu endereço',
                'description' => "Criando {$dominio} na nossa infraestrutura.",
                'statuses' => [DomainProvisioningStatus::Queued, DomainProvisioningStatus::CreatingSubdomain],
            ],
            [
                'key' => 'dns',
                'label' => 'Configurando o DNS',
                'description' => 'Apontando o endereço para os nossos servidores, para que ele seja encontrado na internet.',
                'statuses' => [DomainProvisioningStatus::ConfiguringDns, DomainProvisioningStatus::VerifyingDns],
            ],
            [
                'key' => 'sistema',
                'label' => 'Conectando ao sistema',
                'description' => 'Ligando o endereço ao painel, à agenda e à vitrine da sua barbearia.',
                'statuses' => [DomainProvisioningStatus::AssigningService],
            ],
            [
                'key' => 'https',
                'label' => 'Ativando a conexão segura',
                'description' => 'Emitindo o certificado HTTPS (o cadeado do navegador). Pode levar alguns minutos.',
                'statuses' => [DomainProvisioningStatus::WaitingTls],
            ],
            [
                'key' => 'pronto',
                'label' => 'Barbearia no ar',
                'description' => 'Tudo pronto para você entrar no painel e receber clientes.',
                'statuses' => [DomainProvisioningStatus::Active],
            ],
        ];
    }

    /**
     * @return list<array{key:string,label:string,description:string,state:string,detail:?string}>
     */
    public static function steps(TenantDomainProvisioning $provisioning, string $dominio): array
    {
        $definicao = self::definicao($dominio);
        $status = $provisioning->status;

        if ($status === DomainProvisioningStatus::Active) {
            $atual = count($definicao); // todas concluídas
        } else {
            $referencia = $status === DomainProvisioningStatus::Failed
                ? (DomainProvisioningStatus::tryFrom((string) $provisioning->failed_stage) ?? DomainProvisioningStatus::CreatingSubdomain)
                : $status;
            $atual = self::indiceDe($definicao, $referencia);
        }

        $steps = [];
        foreach ($definicao as $i => $etapa) {
            $state = match (true) {
                $i < $atual => 'done',
                $i > $atual => 'pending',
                $status === DomainProvisioningStatus::Failed => 'failed',
                default => 'current',
            };

            $steps[] = [
                'key' => $etapa['key'],
                'label' => $etapa['label'],
                'description' => $etapa['description'],
                'state' => $state,
                'detail' => $state === 'current' ? self::detalhe($status) : null,
            ];
        }

        return $steps;
    }

    /** @param list<array{statuses:list<DomainProvisioningStatus>}> $definicao */
    private static function indiceDe(array $definicao, DomainProvisioningStatus $status): int
    {
        foreach ($definicao as $i => $etapa) {
            if (in_array($status, $etapa['statuses'], true)) {
                return $i;
            }
        }

        return 1;
    }

    /** Subetapa em andamento, em linguagem do cliente. */
    private static function detalhe(DomainProvisioningStatus $status): string
    {
        return match ($status) {
            DomainProvisioningStatus::Queued => 'Na fila — começa em instantes',
            DomainProvisioningStatus::CreatingSubdomain => 'Registrando o endereço',
            DomainProvisioningStatus::ConfiguringDns => 'Criando o registro de DNS',
            DomainProvisioningStatus::VerifyingDns => 'Aguardando o DNS se propagar',
            DomainProvisioningStatus::AssigningService => 'Vinculando ao servidor',
            DomainProvisioningStatus::WaitingTls => 'Aguardando o certificado ficar válido',
            default => $status->label(),
        };
    }
}
