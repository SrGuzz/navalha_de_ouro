import { test, expect } from '@playwright/test'

/**
 * E2E de lembrete (Fase J, item 16):
 *   Appointment → AppointmentReminder → Scheduler → Queue → Meta.
 * Inclui: reagendamento cancela o lembrete antigo e cria um novo; retry seguro;
 * não duplicação (idempotência por appointment_reminders + marca de envio).
 *
 * A parte de tempo (scheduler/queue/Meta) é validada majoritariamente no backend
 * (ProcessAppointmentReminderTest, AppointmentReminderSchedulerTest). Este E2E
 * de UI cobre a AÇÃO do usuário que dispara a lógica: criar e depois remarcar.
 *
 * Verificação do envio real (sent/failed) é feita fora do browser: consultar
 * whatsapp_messages / `php artisan ops:status` no ambiente após o scheduler rodar.
 */
const TENANT_BASE = process.env.E2E_TENANT_BASE ?? 'hml.seudominio.com.br'
const sub = process.env.E2E_TENANT_SUB ?? 'e2e-reminder'

test('remarcar um agendamento mantém a agenda consistente (base do lembrete)', async ({ page }) => {
  await page.goto(`https://${sub}.${TENANT_BASE}/admin/agenda`)

  // Abre um agendamento existente e remarca para outro horário.
  await page.getByRole('button', { name: /agendamento|editar/i }).first().click()
  await page.getByRole('button', { name: /Remarcar|Alterar horário/i }).click()
  await page.getByRole('button', { name: /[0-9]{2}:[0-9]{2}/ }).first().click()
  await page.getByRole('button', { name: /Salvar|Confirmar/i }).click()

  await expect(page.getByText(/remarcad|atualizad/i)).toBeVisible()

  // Após o scheduler rodar no ambiente:
  //   - o lembrete antigo (ainda não enviado) é cancelado;
  //   - um novo lembrete é criado para o novo horário;
  //   - nenhum lembrete duplicado.
  // Confirme via: SELECT status,count(*) FROM appointment_reminders ... ou ops:status.
})
