<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    private const ESTADOS_ANTIGOS = ['agendado', 'confirmado', 'andamento', 'concluido', 'noshow', 'bloqueio'];

    /**
     * Cancelar deixou de apagar o agendamento: agora ele fica no histórico com
     * status 'cancelado'. A coluna nasceu como enum — que em Postgres/SQLite é
     * um varchar + CHECK — então aceitar um valor novo exige derrubar a
     * constraint. Passa a ser string simples; a lista de estados válidos já é
     * garantida pela validação do AgendamentoController.
     */
    public function up(): void
    {
        $this->dropCheckDoStatusNoPostgres();

        Schema::table('agendamentos', function (Blueprint $table) {
            $table->string('status')->default('agendado')->change();
        });
    }

    public function down(): void
    {
        // Agendamentos cancelados não cabem no enum antigo; viram no-show para
        // que a constraint volte a ser satisfeita.
        DB::table('agendamentos')->where('status', 'cancelado')->update(['status' => 'noshow']);

        $this->dropCheckDoStatusNoPostgres();

        Schema::table('agendamentos', function (Blueprint $table) {
            $table->enum('status', self::ESTADOS_ANTIGOS)->default('agendado')->change();
        });

        if (Schema::getConnection()->getDriverName() === 'pgsql') {
            // `change()` para enum no Postgres só ajusta o tipo — a lista de
            // valores volta como CHECK explícito.
            $valores = collect(self::ESTADOS_ANTIGOS)->map(fn ($e) => "'{$e}'")->implode(', ');
            DB::statement("ALTER TABLE agendamentos ADD CONSTRAINT agendamentos_status_check CHECK (status IN ({$valores}))");
        }
    }

    /**
     * O CHECK inline do enum recebe um nome gerado pelo Postgres. Em vez de
     * adivinhar (`agendamentos_status_check`), busca no catálogo qualquer CHECK
     * da tabela que mencione a coluna — se sobrar um, gravar 'cancelado' falha.
     * SQLite refaz a tabela sozinho no `change()` e não precisa deste passo.
     */
    private function dropCheckDoStatusNoPostgres(): void
    {
        if (Schema::getConnection()->getDriverName() !== 'pgsql') {
            return;
        }

        $constraints = DB::select(<<<'SQL'
            SELECT con.conname
            FROM pg_constraint con
            JOIN pg_class rel ON rel.oid = con.conrelid
            JOIN pg_namespace nsp ON nsp.oid = rel.relnamespace
            WHERE rel.relname = 'agendamentos'
              AND nsp.nspname = current_schema()
              AND con.contype = 'c'
              AND pg_get_constraintdef(con.oid) LIKE '%status%'
        SQL);

        foreach ($constraints as $constraint) {
            DB::statement('ALTER TABLE agendamentos DROP CONSTRAINT "'.$constraint->conname.'"');
        }
    }
};
