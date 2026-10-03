<?php

namespace App\Support\Platform;

use App\Models\Tenant;
use App\Models\User;

/** Resultado do provisionamento: o tenant criado e (quando houver) o proprietário. */
class ProvisionResult
{
    public function __construct(
        public readonly Tenant $tenant,
        public readonly ?User $owner,
        /** Token público devolvido uma única vez para acompanhar o processamento. */
        public readonly ?string $provisioningToken = null,
    ) {}
}
