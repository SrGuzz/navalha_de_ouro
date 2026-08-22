import { test, expect } from '@playwright/test'

/**
 * E2E de pagamento (Fase J, item 15) — Asaas Sandbox:
 *   tenant habilita PIX → cliente agenda → sinal exigido → PIX criado →
 *   provider confirma → Payment=paid → Appointment=confirmed → WhatsApp.
 *
 * Pré-condições (setup fora deste teste, via seed/painel):
 *   - PaymentAccount ativa no tenant (sandbox);
 *   - pagamento online habilitado + exigência de sinal.
 * A confirmação do provider é simulada pelo webhook do Asaas Sandbox (ou por um
 * disparo controlado do evento de pagamento) — o front NUNCA marca "pago".
 */
const TENANT_BASE = process.env.E2E_TENANT_BASE ?? 'hml.seudominio.com.br'
const sub = process.env.E2E_TENANT_SUB ?? 'e2e-pay'

test('agendamento com sinal cria PIX e confirma via webhook', async ({ page }) => {
  await page.goto(`https://${sub}.${TENANT_BASE}/`)
  await page.getByRole('link', { name: /Agendar/i }).first().click()

  // Fluxo de agendamento até o checkout de pagamento.
  await page.getByRole('button', { name: /Confirmar|Agendar/i }).click()

  // Sinal exigido → tela de PIX (QR/copia-e-cola) com status "aguardando".
  await expect(page).toHaveURL(/pix|pagamento|checkout/i)
  await expect(page.getByText(/aguardando pagamento|pix/i)).toBeVisible()

  // O webhook do Asaas Sandbox confirma o pagamento (fonte da verdade). Após a
  // confirmação, o status na tela vira "confirmado" (polling do PaymentController).
  await expect(page.getByText(/confirmad/i)).toBeVisible({ timeout: 30_000 })
})
