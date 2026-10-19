<?php

namespace Tests\Concerns;

use Illuminate\Contracts\Console\Kernel;
use Illuminate\Foundation\Testing\DatabaseMigrations;
use Illuminate\Foundation\Testing\RefreshDatabaseState;

/** Real commits, isolated in-memory SQLite; no transaction wrapper or historical migration rollback. */
trait CommittedDatabase
{
    use DatabaseMigrations;

    public function runDatabaseMigrations(): void
    {
        if (config('database.default') !== 'sqlite' || config('database.connections.sqlite.database') !== ':memory:') {
            throw new \LogicException('CommittedDatabase is restricted to isolated in-memory SQLite.');
        }
        $this->artisan('migrate:fresh', $this->migrateFreshUsing());
        $this->app[Kernel::class]->setArtisan(null);
        RefreshDatabaseState::$migrated = false;
    }
}
