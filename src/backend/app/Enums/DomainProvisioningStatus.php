<?php

namespace App\Enums;

/** Estado observável do provisionamento do domínio de uma barbearia. */
enum DomainProvisioningStatus: string
{
    case Queued = 'queued';
    case CreatingSubdomain = 'creating_subdomain';
    case ConfiguringDns = 'configuring_dns';
    case VerifyingDns = 'verifying_dns';
    case AssigningService = 'assigning_service';
    case WaitingTls = 'waiting_tls';
    case Active = 'active';
    case Failed = 'failed';

    public function label(): string
    {
        return match ($this) {
            self::Queued => 'Aguardando processamento',
            self::CreatingSubdomain => 'Criando subdomínio',
            self::ConfiguringDns => 'Configurando DNS',
            self::VerifyingDns => 'Verificando DNS',
            self::AssigningService => 'Vinculando aplicação',
            self::WaitingTls => 'Aguardando certificado HTTPS',
            self::Active => 'Ativa',
            self::Failed => 'Falha na ativação',
        };
    }

    public function terminal(): bool
    {
        return in_array($this, [self::Active, self::Failed], true);
    }
}
