<?php

return [
    /*
    | Provider de verificação de telefone. ÚNICO ponto de troca:
    |   PHONE_VERIFICATION_PROVIDER=firebase  (padrão atual, temporário)
    |   PHONE_VERIFICATION_PROVIDER=whatsapp  (quando a API oficial ficar pronta)
    | Nenhuma outra regra de negócio muda ao alternar.
    */
    'provider' => env('PHONE_VERIFICATION_PROVIDER', 'firebase'),

    /*
    | Firebase Phone Authentication. O ID token é validado no backend contra as
    | chaves públicas do Google (nenhum segredo do Firebase fica no servidor —
    | validar ID token exige apenas o project_id, não uma service account).
    */
    'firebase' => [
        'project_id' => env('FIREBASE_PROJECT_ID'),

        // Chaves públicas (x509) do Firebase Secure Token Service. Configurável
        // só para permitir mock em teste; o padrão é o endpoint oficial.
        'certs_url' => env(
            'FIREBASE_CERTS_URL',
            'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com',
        ),
    ],
];
