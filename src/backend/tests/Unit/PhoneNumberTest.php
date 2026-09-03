<?php

namespace Tests\Unit;

use App\Support\WhatsApp\PhoneNumber;
use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\TestCase;

class PhoneNumberTest extends TestCase
{
    #[DataProvider('validPhones')]
    public function test_accepts_and_formats_valid_brazilian_phones(string $input, string $formatted, string $e164): void
    {
        $this->assertTrue(PhoneNumber::isValid($input));
        $this->assertSame($formatted, PhoneNumber::format($input));
        $this->assertSame($e164, PhoneNumber::normalize($input));
    }

    public static function validPhones(): array
    {
        return [
            'mobile' => ['11987124432', '(11) 98712-4432', '5511987124432'],
            'e164 mobile' => ['+55 31 98324-5405', '(31) 98324-5405', '5531983245405'],
            'landline' => ['1132345678', '(11) 3234-5678', '551132345678'],
            'area code 55' => ['55987654321', '(55) 98765-4321', '5555987654321'],
        ];
    }

    #[DataProvider('invalidPhones')]
    public function test_rejects_invalid_brazilian_phones(string $input): void
    {
        $this->assertFalse(PhoneNumber::isValid($input));
        $this->assertNull(PhoneNumber::normalize($input));
    }

    public static function invalidPhones(): array
    {
        return [
            'too short' => ['1199999'],
            'invalid area code' => ['10999999999'],
            'mobile without ninth digit' => ['11888887777'],
            'landline invalid prefix' => ['1161234567'],
            'repeated digits' => ['11111111111'],
            'too long' => ['55119999999999'],
        ];
    }
}
