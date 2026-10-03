<?php

namespace Tests\Feature;

use App\Console\Commands\OpsStatus;
use Illuminate\Support\Facades\Cache;
use ReflectionMethod;
use Tests\TestCase;

class OpsStatusSchedulerCadenceTest extends TestCase
{
    public function test_heartbeat_respects_configured_hourly_tolerance(): void
    {
        config()->set('operations.scheduler_heartbeat_max_age_minutes', 75);
        Cache::put('scheduler:heartbeat', now()->subMinutes(60)->toIso8601String(), now()->addHour());

        $this->assertSame(75, config('operations.scheduler_heartbeat_max_age_minutes'));
        $this->assertNotNull(Cache::get('scheduler:heartbeat'));
        $this->assertFalse($this->schedulerStale());
    }

    public function test_heartbeat_older_than_configured_tolerance_is_stale(): void
    {
        config()->set('operations.scheduler_heartbeat_max_age_minutes', 75);
        Cache::put('scheduler:heartbeat', now()->subMinutes(80)->toIso8601String(), now()->addHour());

        $this->assertTrue($this->schedulerStale());
    }

    private function schedulerStale(): bool
    {
        $method = new ReflectionMethod(OpsStatus::class, 'schedulerStale');

        return $method->invoke(app(OpsStatus::class));
    }
}
