<?php

namespace Tests\Feature;

use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\RateLimiter;
use Tests\TestCase;

class SecurityRateLimitTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        RateLimiter::clear('unused');
    }

    public function test_platform_login_tem_limite_por_conta(): void
    {
        $payload = ['email' => 'alvo@example.com', 'password' => 'senha-errada'];

        for ($i = 0; $i < 5; $i++) {
            $this->withHeader('X-Forwarded-For', "198.51.100.$i, 203.0.113.$i")
                ->postJson('/api/platform/auth/login', $payload)
                ->assertUnprocessable();
        }

        $this->withHeader('X-Forwarded-For', '198.51.100.99, 203.0.113.99')
            ->postJson('/api/platform/auth/login', $payload)
            ->assertTooManyRequests();
    }
}
