import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { motion } from "framer-motion";
import { Check, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { PasswordInput } from "@/components/ui/password-input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { cn } from "@/lib/utils";
import { CONTATO_HREF } from "@/features/landing/content";
import { formatarTelefone, PHONE_MAX_LENGTH, telefoneValido } from "@/lib/phone";
import {
  criarPhoneVerifier,
  mascararTelefone,
  PHONE_CARRIERS,
  rotuloCanal,
  type PhoneCarrier,
} from "@/lib/phoneVerification";
import {
  checkSubdomain,
  fetchPhoneConfig,
  fetchPlans,
  fetchTerms,
  registerTenant,
  reportPhoneDiagnostic,
  sendPhoneCode,
  verifyPhone,
  type OnboardingPlan,
} from "./api";

const RECAPTCHA_CONTAINER_ID = "onboarding-recaptcha";

const PASSOS = [
  "Proprietário",
  "Barbearia",
  "Plano",
  "Telefone",
  "Confirmação",
];
const DOMINIO =
  (import.meta.env.VITE_TENANT_DOMAIN as string) ?? "meudominio.com.br";

export function OnboardingPage() {
  const [passo, setPasso] = useState(0);
  const [erro, setErro] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);

  const [owner, setOwner] = useState({
    nome: "",
    email: "",
    telefone: "",
    password: "",
    confirm: "",
  });
  const [barbearia, setBarbearia] = useState({ nome: "", subdomain: "" });
  const [subCheck, setSubCheck] = useState<{
    available: boolean;
    reason: string | null;
  } | null>(null);
  const [planoId, setPlanoId] = useState("");
  const [otpEnviado, setOtpEnviado] = useState(false);
  const [otpCode, setOtpCode] = useState("");
  const [phoneCarrier, setPhoneCarrier] = useState<PhoneCarrier>('nao_informada');
  const [verificationToken, setVerificationToken] = useState<string | null>(
    null,
  );
  const [aceite, setAceite] = useState(false);

  const { data: planos } = useQuery({
    queryKey: ["onboarding", "plans"],
    queryFn: fetchPlans,
  });
  const { data: terms } = useQuery({
    queryKey: ["onboarding", "terms"],
    queryFn: fetchTerms,
  });
  // Provider ativo de verificação (fonte única no backend). Decide o fluxo
  // (SDK do Firebase vs. OTP do backend) e o rótulo do canal.
  const { data: phoneConfig } = useQuery({
    queryKey: ["onboarding", "phone-config"],
    queryFn: fetchPhoneConfig,
  });

  const phoneVerifier = useMemo(
    () =>
      phoneConfig
        ? criarPhoneVerifier(
            phoneConfig,
            { send: sendPhoneCode, verify: verifyPhone, diagnostic: reportPhoneDiagnostic },
            { recaptchaContainerId: RECAPTCHA_CONTAINER_ID, carrier: phoneCarrier },
          )
        : null,
    [phoneConfig, phoneCarrier],
  );
  const canalLabel = phoneConfig ? rotuloCanal(phoneConfig.channel) : "código";

  // Checagem de subdomínio (debounce) — apenas UX; o backend re-valida.
  useEffect(() => {
    const sub = barbearia.subdomain.trim();
    if (sub.length < 3) {
      setSubCheck(null);
      return;
    }
    const id = setTimeout(() => {
      checkSubdomain(sub)
        .then((r) => setSubCheck({ available: r.available, reason: r.reason }))
        .catch(() => setSubCheck(null));
    }, 400);
    return () => clearTimeout(id);
  }, [barbearia.subdomain]);

  const set = (fn: () => void) => {
    setErro(null);
    fn();
  };

  function proximo() {
    setErro(null);
    if (passo === 0) {
      if (
        owner.nome.length < 3 ||
        !owner.email.includes("@") ||
        !telefoneValido(owner.telefone)
      )
        return setErro("Preencha seus dados corretamente e informe um telefone válido.");
      if (owner.password.length < 8)
        return setErro("A senha deve ter ao menos 8 caracteres.");
      if (owner.password !== owner.confirm)
        return setErro("As senhas não conferem.");
    }
    if (passo === 1) {
      if (barbearia.nome.length < 3)
        return setErro("Informe o nome da barbearia.");
      if (!subCheck?.available)
        return setErro("Escolha um subdomínio disponível.");
    }
    if (passo === 2 && !planoId) return setErro("Selecione um plano.");
    if (passo === 3 && !verificationToken)
      return setErro("Verifique seu telefone para continuar.");
    setPasso((p) => Math.min(p + 1, PASSOS.length - 1));
  }

  async function enviarOtp() {
    setErro(null);
    if (!phoneVerifier) return;
    try {
      await phoneVerifier.enviar(owner.telefone);
      setOtpEnviado(true);
    } catch (e) {
      setErro(e instanceof Error ? e.message : "Falha ao enviar código.");
    }
  }
  async function verificarOtp() {
    setErro(null);
    if (!phoneVerifier) return;
    try {
      const r = await phoneVerifier.confirmar(owner.telefone, otpCode);
      if (r.verified) setVerificationToken(r.verificationToken);
      // Código errado pode vir como 200 { verified:false } (sem throw): sem este
      // else, o usuário não recebia nenhum feedback (falha silenciosa).
      else setErro("Código inválido. Verifique e tente novamente.");
    } catch (e) {
      setErro(e instanceof Error ? e.message : "Código inválido.");
    }
  }

  async function finalizar() {
    if (!aceite)
      return setErro(
        "É necessário aceitar os Termos e a Política de Privacidade.",
      );
    if (!verificationToken || !terms)
      return setErro("Complete as etapas anteriores.");
    setEnviando(true);
    setErro(null);
    try {
      const r = await registerTenant({
        owner: {
          nome: owner.nome,
          email: owner.email,
          telefone: owner.telefone,
          password: owner.password,
          password_confirmation: owner.confirm,
        },
        barbearia,
        saasPlanId: planoId,
        verificationToken,
        acceptedTerms: aceite,
        termsVersion: terms.termsVersion,
        privacyVersion: terms.privacyVersion,
      });
      if (r.mode === 'provisioning' && r.provisioningToken) {
        window.location.href = `/cadastro/processando?token=${encodeURIComponent(r.provisioningToken)}`;
        return;
      }
      // Redireciona ao ambiente do tenant com o código de handoff (token real
      // nunca vai na URL — é trocado no destino).
      if (!r.redirectUrl || !r.handoffToken) throw new Error('Resposta de cadastro inválida.');
      const sep = r.redirectUrl.includes("?") ? "&" : "?";
      window.location.href = `${r.redirectUrl}${sep}onboarding_handoff=${r.handoffToken}`;
    } catch (e) {
      setErro(
        e instanceof Error
          ? e.message
          : "Não foi possível concluir o cadastro.",
      );
      setEnviando(false);
    }
  }

  return (
    <div className="min-h-screen bg-surface-1 py-10">
      <div className="mx-auto w-full max-w-lg px-4">
        <div className="mb-6 text-center">
          <div className="mx-auto mb-3 flex size-12 items-center justify-center rounded-full border-[1.5px] border-gold font-display text-xl text-gold">
            N
          </div>
          <h1 className="font-display text-2xl text-ink">Crie sua barbearia</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Comece em minutos com {terms ? "trial" : "um plano"} sem cartão.
          </p>
        </div>

        {/* Passos */}
        <div className="mb-6 flex items-center justify-center gap-1.5">
          {PASSOS.map((_, i) => (
            <div
              key={i}
              className={cn(
                "h-1.5 w-9 rounded-full",
                i <= passo ? "bg-gold" : "bg-white/10",
              )}
            />
          ))}
        </div>

        <motion.div
          key={passo}
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          className="rounded-xl border border-border bg-surface-2 p-6"
        >
          <div className="mb-4 text-[11.5px] tracking-wide text-muted-2 uppercase">
            Passo {passo + 1} de {PASSOS.length} · {PASSOS[passo]}
          </div>

          {passo === 0 && (
            <div className="space-y-3">
              <div>
                <Label htmlFor="ob-nome" className="mb-1 text-xs">Seu nome</Label>
                <Input
                  id="ob-nome"
                  value={owner.nome}
                  onChange={(e) =>
                    set(() => setOwner({ ...owner, nome: e.target.value }))
                  }
                />
              </div>
              <div>
                <Label htmlFor="ob-email" className="mb-1 text-xs">E-mail</Label>
                <Input
                  id="ob-email"
                  type="email"
                  value={owner.email}
                  onChange={(e) =>
                    set(() => setOwner({ ...owner, email: e.target.value }))
                  }
                />
              </div>
              <div>
                <Label htmlFor="ob-telefone" className="mb-1 text-xs">Telefone (WhatsApp)</Label>
                <Input
                  id="ob-telefone"
                  value={owner.telefone}
                  onChange={(e) =>
                    set(() => setOwner({ ...owner, telefone: formatarTelefone(e.target.value) }))
                  }
                  placeholder="(11) 99999-9999"
                  type="tel"
                  inputMode="tel"
                  autoComplete="tel"
                  maxLength={PHONE_MAX_LENGTH}
                />
              </div>
              <div>
                <Label htmlFor="ob-senha" className="mb-1 text-xs">Senha</Label>
                <PasswordInput
                  id="ob-senha"
                  value={owner.password}
                  onChange={(e) =>
                    set(() => setOwner({ ...owner, password: e.target.value }))
                  }
                />
              </div>
              <div>
                <Label htmlFor="ob-confirm" className="mb-1 text-xs">Confirmar senha</Label>
                <PasswordInput
                  id="ob-confirm"
                  value={owner.confirm}
                  onChange={(e) =>
                    set(() => setOwner({ ...owner, confirm: e.target.value }))
                  }
                />
              </div>
            </div>
          )}

          {passo === 1 && (
            <div className="space-y-3">
              <div>
                <Label htmlFor="ob-barbearia" className="mb-1 text-xs">Nome da barbearia</Label>
                <Input
                  id="ob-barbearia"
                  value={barbearia.nome}
                  onChange={(e) =>
                    set(() =>
                      setBarbearia({ ...barbearia, nome: e.target.value }),
                    )
                  }
                />
              </div>
              <div>
                <Label htmlFor="ob-subdominio" className="mb-1 text-xs">Subdomínio</Label>
                <div className="flex items-center">
                  <Input
                    id="ob-subdominio"
                    value={barbearia.subdomain}
                    onChange={(e) =>
                      set(() =>
                        setBarbearia({
                          ...barbearia,
                          subdomain: e.target.value
                            .toLowerCase()
                            .replace(/[^a-z0-9-]/g, ""),
                        }),
                      )
                    }
                    className="rounded-r-none"
                    placeholder="navalha"
                  />
                  <span className="flex h-9 items-center rounded-r-md border border-l-0 border-input bg-white/5 px-3 text-sm text-muted-2">
                    .{DOMINIO}
                  </span>
                </div>
                {barbearia.subdomain.length >= 3 && subCheck && (
                  <p
                    className={cn(
                      "mt-1.5 text-[12.5px]",
                      subCheck.available ? "text-emerald-400" : "text-red-soft",
                    )}
                  >
                    {subCheck.available
                      ? "✓ disponível"
                      : subCheck.reason === "reserved"
                        ? "reservado"
                        : subCheck.reason === "taken"
                          ? "já está em uso"
                          : "inválido"}
                  </p>
                )}
              </div>
            </div>
          )}

          {passo === 2 && (
            <div className="space-y-2.5">
              {(planos ?? []).map((p: OnboardingPlan) =>
                p.priceOnRequest ? (
                  // Sob consulta: não é contratável no autocadastro.
                  <div
                    key={p.id}
                    className="flex w-full items-center justify-between gap-3 rounded-lg border border-dashed border-border p-3"
                  >
                    <div>
                      <div className="font-medium text-ink">{p.nome}</div>
                      <div className="text-[12.5px] text-muted-foreground">
                        Sob consulta · valor combinado com a sua empresa
                      </div>
                    </div>
                    <a href={CONTATO_HREF} className="shrink-0 text-[12.5px] font-medium text-gold hover:underline">
                      Falar com a gente
                    </a>
                  </div>
                ) : (
                <button
                  key={p.id}
                  onClick={() => set(() => setPlanoId(p.id))}
                  className={cn(
                    "flex w-full items-center justify-between rounded-lg border p-3 text-left transition-colors",
                    planoId === p.id
                      ? "border-gold bg-accent"
                      : "border-border hover:border-gold/50",
                  )}
                >
                  <div>
                    <div className="font-medium text-ink">{p.nome}</div>
                    <div className="text-[12.5px] text-muted-foreground">
                      {p.trialDays > 0 ? `${p.trialDays} dias grátis · ` : ""}
                      {Number(p.preco) > 0 ? `R$ ${p.preco}/mês` : "Grátis"}
                    </div>
                  </div>
                  {planoId === p.id && <Check className="size-4 text-gold" />}
                </button>
                ),
              )}
            </div>
          )}

          {passo === 3 && (
            <div className="space-y-3">
              {!verificationToken ? (
                <>
                  <p className="text-sm text-muted-foreground">
                    {!otpEnviado ? (
                      <>
                        Vamos verificar seu telefone{" "}
                        <b className="text-ink">{mascararTelefone(owner.telefone)}</b>.
                      </>
                    ) : (
                      <>
                        Enviamos um código por {canalLabel} para{" "}
                        <b className="text-ink">{mascararTelefone(owner.telefone)}</b>.
                      </>
                    )}
                  </p>
                  {phoneConfig?.provider === "firebase" && (
                    <div>
                      <Label className="mb-1 text-xs">Operadora (opcional)</Label>
                      <Select value={phoneCarrier} onValueChange={(value) => setPhoneCarrier(value as PhoneCarrier)} disabled={otpEnviado}>
                        <SelectTrigger className="w-full">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {PHONE_CARRIERS.map((carrier) => (
                            <SelectItem key={carrier.value} value={carrier.value}>{carrier.label}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      <p className="mt-1 text-[11px] text-muted-2">Ajuda a investigar falhas de entrega; não armazenamos o número completo no diagnóstico.</p>
                    </div>
                  )}
                  {!otpEnviado ? (
                    <Button
                      onClick={enviarOtp}
                      disabled={!phoneVerifier}
                      className="w-full"
                    >
                      {phoneVerifier ? (
                        `Enviar código por ${canalLabel}`
                      ) : (
                        <Loader2 className="size-4 animate-spin" />
                      )}
                    </Button>
                  ) : (
                    <>
                      <div>
                        <Label htmlFor="ob-otp" className="mb-1 text-xs">Código recebido</Label>
                        <Input
                          id="ob-otp"
                          value={otpCode}
                          onChange={(e) => setOtpCode(e.target.value)}
                          placeholder="000000"
                          inputMode="numeric"
                          autoComplete="one-time-code"
                        />
                      </div>
                      <div className="flex gap-2">
                        <Button onClick={verificarOtp} className="flex-1">
                          Verificar
                        </Button>
                        <Button variant="outline" onClick={enviarOtp}>
                          Reenviar
                        </Button>
                      </div>
                    </>
                  )}
                </>
              ) : (
                <p className="flex items-center gap-2 text-[13px] text-emerald-400">
                  <Check className="size-4" /> Telefone verificado
                </p>
              )}
              {/* Âncora do reCAPTCHA invisível do Firebase (no-op nos demais providers). */}
              <div id={RECAPTCHA_CONTAINER_ID} />
            </div>
          )}

          {passo === 4 && (
            <div className="space-y-4">
              <div className="rounded-lg border border-border p-3 text-sm">
                <div className="text-muted-foreground">Barbearia</div>
                <div className="text-ink">
                  {barbearia.nome} · {barbearia.subdomain}.{DOMINIO}
                </div>
                <div className="mt-2 text-muted-foreground">Plano</div>
                <div className="text-ink">
                  {planos?.find((p) => p.id === planoId)?.nome}
                </div>
              </div>
              <label className="flex items-start gap-2 text-[13px] text-foreground/90">
                <input
                  type="checkbox"
                  checked={aceite}
                  onChange={(e) => set(() => setAceite(e.target.checked))}
                  className="mt-0.5"
                />
                <span>
                  Li e aceito os{" "}
                  <a
                    className="text-gold underline"
                    href="/termos-de-uso"
                    target="_blank"
                    rel="noreferrer"
                  >
                    Termos de Uso
                  </a>{" "}
                  e a{" "}
                  <a
                    className="text-gold underline"
                    href="/politica-de-privacidade"
                    target="_blank"
                    rel="noreferrer"
                  >
                    Política de Privacidade
                  </a>
                  .
                </span>
              </label>
            </div>
          )}

          {erro && <p className="mt-4 text-[12.5px] text-red-soft">{erro}</p>}

          <div className="mt-6 flex gap-2">
            {passo > 0 && (
              <Button
                variant="outline"
                onClick={() => set(() => setPasso((p) => p - 1))}
                disabled={enviando}
              >
                Voltar
              </Button>
            )}
            {passo < PASSOS.length - 1 ? (
              <Button
                onClick={proximo}
                className="flex-1 bg-gold text-primary-foreground hover:bg-gold-hover"
              >
                Continuar
              </Button>
            ) : (
              <Button
                onClick={finalizar}
                disabled={enviando || !aceite}
                className="flex-1 bg-gold text-primary-foreground hover:bg-gold-hover"
              >
                {enviando ? (
                  <Loader2 className="size-4 animate-spin" />
                ) : (
                  "Criar barbearia"
                )}
              </Button>
            )}
          </div>
        </motion.div>

        <p className="mt-5 text-center text-[13px] text-muted-foreground">
          Já tem conta?{" "}
          <a href="/admin/login" className="text-gold">
            Entrar
          </a>
        </p>
      </div>
    </div>
  );
}
