import { test, expect } from '@playwright/test'

/**
 * E2E principal do SaaS (Fase J, item 14):
 *   visitante → onboarding → OTP → cria tenant → redirect subdomínio →
 *   primeiros passos → serviço → barbeiro → booking_ready →
 *   cliente na página pública → cria agendamento → confirmação.
 *
 * UI e multi-tenancy REAIS. OTP: em sandbox use um código fixo/test double
 * (E2E_OTP_CODE) — em produção o código chega por WhatsApp.
 *
 * Selectores seguem o markup atual (OnboardingPage/PrimeirosPassosPage); ajuste
 * pequenos textos se o build divergir.
 */
const OTP = process.env.E2E_OTP_CODE ?? '000000'
const TENANT_BASE = process.env.E2E_TENANT_BASE ?? 'hml.seudominio.com.br'
const sub = `e2e-${Date.now().toString(36)}`

test('onboarding cria tenant e a barbearia fica pronta para agendar', async ({ page }) => {
  // 1. Visitante no onboarding público. (Rota real do SPA.)
  await page.goto('/cadastrar-barbearia')

  // 2. Dados do dono + WhatsApp + subdomínio (passo 1).
  await page.getByPlaceholder('(11) 99999-9999').fill('(11) 98888-7777')
  await page.getByPlaceholder('navalha').fill(sub)
  await page.getByRole('button', { name: 'Continuar' }).click()

  // 3. OTP (verificação do WhatsApp).
  await page.getByRole('button', { name: /Enviar código/ }).click()
  await page.getByPlaceholder('000000').fill(OTP)
  await page.getByRole('button', { name: 'Verificar' }).click()

  // 4. Cria a barbearia.
  await page.getByRole('button', { name: 'Criar barbearia' }).click()

  // 5. Redirect para o subdomínio do tenant + primeiros passos.
  await expect(page).toHaveURL(new RegExp(`${sub}\\.${TENANT_BASE.replace(/\./g, '\\.')}`))
  await expect(page.getByText(/primeiros passos|Bem-vindo/i)).toBeVisible()

  // 6. Cadastra um serviço.
  await page.goto(`https://${sub}.${TENANT_BASE}/admin/servicos`)
  await page.getByRole('button', { name: /Novo serviço|Adicionar/i }).click()
  await page.getByLabel(/Nome/i).first().fill('Corte')
  await page.getByLabel(/Preço/i).fill('50')
  await page.getByRole('button', { name: /Salvar/i }).click()
  await expect(page.getByText('Corte')).toBeVisible()

  // 7. Cadastra um barbeiro.
  await page.goto(`https://${sub}.${TENANT_BASE}/admin/equipe`)
  await page.getByRole('button', { name: /Novo|Adicionar/i }).click()
  await page.getByLabel(/Nome/i).first().fill('Rafael')
  await page.getByRole('button', { name: /Salvar/i }).click()
  await expect(page.getByText('Rafael')).toBeVisible()

  // 8. booking_ready: primeiros passos anuncia que já pode receber agendamentos.
  await page.goto(`https://${sub}.${TENANT_BASE}/admin/primeiros-passos`)
  await expect(page.getByText(/já pode receber agendamentos/i)).toBeVisible()

  // 9. Cliente na página pública cria um agendamento.
  await page.goto(`https://${sub}.${TENANT_BASE}/`)
  await page.getByRole('link', { name: /Agendar/i }).first().click()
  // (wizard: serviço → barbeiro → horário → confirmar — selecionar o primeiro de cada)
  await page.getByText('Corte').first().click()
  await page.getByText('Rafael').first().click()
  await page.getByRole('button', { name: /[0-9]{2}:[0-9]{2}/ }).first().click()
  await page.getByRole('button', { name: /Confirmar|Agendar/i }).click()

  // 10. Confirmação.
  await expect(page.getByText(/confirmad|agendamento.*(criado|realizado)/i)).toBeVisible()
})
