<?php

namespace App\Support\Memberships;

/** Resposta conclusiva de rejeição, diferente de timeout/5xx. */
class MembershipProviderRejectedException extends MembershipBillingException {}
