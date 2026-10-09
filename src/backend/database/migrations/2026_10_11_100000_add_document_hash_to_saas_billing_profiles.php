<?php

use App\Models\SaasBillingProfile;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Hash (HMAC) do CPF/CNPJ de cobrança: o documento continua cifrado, e o hash
 * permite recusar o mesmo responsável abrindo outra barbearia no cadastro.
 * Incremental e compatível com a versão anterior (coluna opcional).
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('saas_billing_profiles', function (Blueprint $table) {
            $table->string('billing_document_hash', 64)->nullable()->index();
        });

        SaasBillingProfile::query()->whereNotNull('billing_cpf_cnpj')->each(function (SaasBillingProfile $perfil) {
            try {
                $digitos = preg_replace('/\D/', '', (string) $perfil->billing_cpf_cnpj);
            } catch (Throwable) {
                return; // valor que não decifra com a chave atual: fica sem hash
            }
            if ($digitos !== '') {
                $perfil->forceFill(['billing_document_hash' => SaasBillingProfile::hashDocumento($digitos)])->saveQuietly();
            }
        });
    }

    public function down(): void
    {
        Schema::table('saas_billing_profiles', function (Blueprint $table) {
            $table->dropIndex(['billing_document_hash']);
            $table->dropColumn('billing_document_hash');
        });
    }
};
