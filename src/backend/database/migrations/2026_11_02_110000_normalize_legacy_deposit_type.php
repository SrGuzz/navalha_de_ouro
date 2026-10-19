<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

return new class extends Migration
{
    public function up(): void
    {
        // Query builder evita o cast do enum inválido e preserva valores,
        // prazos e updated_at. Executar novamente não altera dados canônicos.
        DB::table('tenants')->where('deposit_type', 'percent')->update(['deposit_type' => 'percentage']);
    }

    public function down(): void
    {
        // Correção de dados irreversível: não reintroduzir o alias que quebra
        // o enum, nem converter registros percentage que já eram válidos.
    }
};
