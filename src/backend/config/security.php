<?php

return [
    'max_request_size_kb' => (int) env('MAX_REQUEST_SIZE_KB', 1024),
    'rate_limits' => [
        'login' => (int) env('RATE_LIMIT_LOGIN', 10),
        'login_account' => (int) env('RATE_LIMIT_LOGIN_ACCOUNT', 5),
        'platform_login' => (int) env('RATE_LIMIT_PLATFORM_LOGIN', 10),
        'platform_login_account' => (int) env('RATE_LIMIT_PLATFORM_LOGIN_ACCOUNT', 5),
        'api' => (int) env('RATE_LIMIT_API', 300),
        'otp' => (int) env('RATE_LIMIT_OTP', 8),
        'availability' => (int) env('RATE_LIMIT_AVAILABILITY', 60),
        'booking' => (int) env('RATE_LIMIT_BOOKING', 30),
        'webhook' => (int) env('RATE_LIMIT_WEBHOOK', 300),
    ],
];
