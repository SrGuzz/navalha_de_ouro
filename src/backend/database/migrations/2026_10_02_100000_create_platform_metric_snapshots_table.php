<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Foto diária dos indicadores de ESTADO da plataforma (MRR, assinaturas por
 * status, tenants por status). O banco só guarda o status atual de cada
 * registro, então o histórico desses números só existe a partir daqui: o
 * comando `platform:metrics-snapshot` grava (e atualiza) a linha do dia.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('platform_metric_snapshots', function (Blueprint $table) {
            $table->id();
            $table->date('date')->unique();
            $table->json('metrics');
            $table->timestamps();
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('platform_metric_snapshots');
    }
};
