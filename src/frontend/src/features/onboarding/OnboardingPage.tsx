import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { AnimatePresence, MotionConfig, motion } from "framer-motion";
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Check,
  ClipboardCheck,
  CreditCard,
  Globe,
  Loader2,
  Mail,
  Pencil,
  Phone,
  Sparkles,
  Store,
  UserRound,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { PasswordInput } from "@/components/ui/password-input";
import { ApiError } from "@/lib/http";
import { GoogleButton } from "@/features/auth/GoogleButton";
import { cn } from "@/lib/utils";
import { BrandMark } from "@/features/landing/components/BrandMark";
import { CONTATO_HREF, franquiaWhatsapp, limiteClientes } from "@/features/landing/content";
import { formatarTelefone, PHONE_MAX_LENGTH } from "@/lib/phone";
import { formatarDocumento, somenteDigitos, validarDocumento } from "@/lib/documento";
import { criarPhoneVerifier, mascararTelefone, rotuloCanal, type PhoneCarrier } from "@/lib/phoneVerification";
import {
  checkDocument,
  checkEmail,
  checkPhone,
  checkSubdomain,
  googleHandoff,
  fetchPhoneConfig,
  fetchPlans,
  fetchTerms,
  registerTenant,
  reportPhoneDiagnostic,
  sendPhoneCode,
  verifyPhone,
  type OnboardingPlan,
} from "./api";
import { Campo } from "./cadastro/Campo";
import { EtapaEmail } from "./cadastro/EtapaEmail";
import { EtapaTelefone, RECAPTCHA_CONTAINER_ID } from "./cadastro/EtapaTelefone";
import { ForcaSenha } from "./cadastro/ForcaSenha";
import { useTremor } from "./cadastro/hooks";
import { Stepper } from "./cadastro/Stepper";
import {
  alternativasSubdominio,
  errosDoServidor,
  limparSubdominio,
  mensagemGeral,
  mensagemSubdominio,
  subdominioDoNome,
  sugestaoEmail,
  validarConfirmacao,
  validarEmail,
  validarNome,
  validarNomeBarbearia,
  validarSenha,
  validarSubdominio,
  validarTelefone,
  type CampoCadastro,
} from "./cadastro/validacao";

const PASSOS = [
  { titulo: "Proprietário", icone: UserRound },
  { titulo: "Barbearia", icone: Store },
  { titulo: "Plano", icone: CreditCard },
  { titulo: "E-mail", icone: Mail },
  { titulo: "Telefone", icone: Phone },
  { titulo: "Confirmação", icone: ClipboardCheck },
];
const DOMINIO = (import.meta.env.VITE_TENANT_DOMAIN as string) ?? "meudominio.com.br";

/** Campos validados em cada passo, na ordem em que aparecem. */
const CAMPOS_DO_PASSO: CampoCadastro[][] = [
  ["nome", "email", "telefone", "password", "confirm"],
  ["barbeariaNome", "subdomain"],
  ["plano"],
  ["codigoEmail"],
  ["codigo"],
  ["documento", "aceite"],
];
const ID_DO_CAMPO: Record<CampoCadastro, string> = {
  nome: "ob-nome",
  email: "ob-email",
  telefone: "ob-telefone",
  password: "ob-senha",
  confirm: "ob-confirm",
  barbeariaNome: "ob-barbearia",
  subdomain: "ob-subdominio",
  plano: "ob-plano",
  codigoEmail: "ob-codigo-email",
  codigo: "ob-codigo",
  documento: "ob-documento",
  aceite: "ob-aceite",
};
const passoDoCampo = (campo: CampoCadastro) => CAMPOS_DO_PASSO.findIndex((c) => c.includes(campo));

type Disponibilidade =
  | { valor: string; status: "verificando" }
  | { valor: string; status: "disponivel" }
  | { valor: string; status: "indisponivel"; reason: string | null }
  | { valor: string; status: "falhou" };

type ChecagemEmail =
  | { valor: string; status: "verificando" | "falhou" }
  /** `jaTem`: o dado já é de quem tem barbearia (a nova unidade não tem teste grátis). */
  | { valor: string; status: "ok"; jaTem?: boolean }
  | { valor: string; status: "invalido"; mensagem: string };

type ErrosPorCampo = Partial<Record<CampoCadastro, string>>;
const semCampo = (campo: CampoCadastro) => (erros: ErrosPorCampo) => {
  if (!erros[campo]) return erros;
  const copia = { ...erros };
  delete copia[campo];
  return copia;
};

function precoDoPlano(p: OnboardingPlan): string {
  const valor = Number(p.preco);
  if (!valor) return "Grátis";
  return `R$ ${valor.toLocaleString("pt-BR", { minimumFractionDigits: 2 })}/mês`;
}

export function OnboardingPage() {
  const [passo, setPasso] = useState(0);
  const [direcao, setDirecao] = useState(1);
  const [liberado, setLiberado] = useState(0);
  const [form, setForm] = useState({
    nome: "",
    email: "",
    telefone: "",
    password: "",
    confirm: "",
    barbeariaNome: "",
    subdomain: "",
    documento: "",
  });
  const [formaPagamento, setFormaPagamento] = useState<FormaMensalidade>("PIX");
  const [subdominioEditado, setSubdominioEditado] = useState(false);
  const [disponibilidade, setDisponibilidade] = useState<Disponibilidade | null>(null);
  const [planoId, setPlanoId] = useState("");
  const [aceite, setAceite] = useState(false);
  const [operadora, setOperadora] = useState<PhoneCarrier>("nao_informada");
  const [verificationToken, setVerificationToken] = useState<string | null>(null);
  const [codigoEnviado, setCodigoEnviado] = useState<{ telefone: string; em: number } | null>(null);
  const [emailToken, setEmailToken] = useState<string | null>(null);
  const [codigoEmailEnviado, setCodigoEmailEnviado] = useState<{ email: string; em: number } | null>(null);
  const [checagemEmail, setChecagemEmail] = useState<ChecagemEmail | null>(null);
  const [checagemTelefone, setChecagemTelefone] = useState<ChecagemEmail | null>(null);
  const [checagemDocumento, setChecagemDocumento] = useState<{ valor: string; jaTem: boolean } | null>(null);
  /** Nome e e-mail vieram do Google (e-mail já confirmado; senha opcional). */
  const [comGoogle, setComGoogle] = useState(false);

  const [tocados, setTocados] = useState<Set<CampoCadastro>>(() => new Set());
  const [tentou, setTentou] = useState<Set<number>>(() => new Set());
  const [tremor, setTremor] = useState(0);
  const [errosServidor, setErrosServidor] = useState<ErrosPorCampo>({});
  const [erroGeral, setErroGeral] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const [telefoneOcupado, setTelefoneOcupado] = useState(false);
  const corpoRef = useRef<HTMLDivElement>(null);

  const { data: planos, isLoading: carregandoPlanos } = useQuery({ queryKey: ["onboarding", "plans"], queryFn: fetchPlans });
  const { data: terms } = useQuery({ queryKey: ["onboarding", "terms"], queryFn: fetchTerms });
  // Provider ativo de verificação (fonte única no backend): decide o fluxo e o rótulo do canal.
  const { data: phoneConfig } = useQuery({ queryKey: ["onboarding", "phone-config"], queryFn: fetchPhoneConfig });

  const phoneVerifier = useMemo(
    () =>
      phoneConfig
        ? criarPhoneVerifier(
            phoneConfig,
            { send: sendPhoneCode, verify: verifyPhone, diagnostic: reportPhoneDiagnostic },
            { recaptchaContainerId: RECAPTCHA_CONTAINER_ID, carrier: operadora },
          )
        : null,
    [phoneConfig, operadora],
  );
  const canal = phoneConfig ? rotuloCanal(phoneConfig.channel) : "código";

  // Disponibilidade do subdomínio (debounce). Só UX: o backend revalida no envio.
  useEffect(() => {
    const valor = form.subdomain;
    if (validarSubdominio(valor)) {
      setDisponibilidade(null);
      return;
    }
    setDisponibilidade({ valor, status: "verificando" });
    let cancelado = false;
    const id = setTimeout(() => {
      checkSubdomain(valor)
        .then((r) => {
          if (cancelado) return;
          setDisponibilidade(
            r.available ? { valor, status: "disponivel" } : { valor, status: "indisponivel", reason: r.reason },
          );
        })
        .catch(() => {
          if (!cancelado) setDisponibilidade({ valor, status: "falhou" });
        });
    }, 450);
    return () => {
      cancelado = true;
      clearTimeout(id);
    };
  }, [form.subdomain]);

  const disp = disponibilidade?.valor === form.subdomain ? disponibilidade : null;

  // E-mail: depois do formato ok no navegador, o servidor confere RFC + DNS do domínio.
  useEffect(() => {
    const valor = form.email.trim();
    if (validarEmail(valor)) {
      setChecagemEmail(null);
      return;
    }
    setChecagemEmail({ valor, status: "verificando" });
    let cancelado = false;
    const id = setTimeout(() => {
      checkEmail(valor)
        .then((r) => {
          if (!cancelado) setChecagemEmail({ valor, status: "ok", jaTem: !!r?.jaTemBarbearia });
        })
        .catch((e) => {
          if (cancelado) return;
          const mensagem = e instanceof ApiError && e.status === 422 ? e.errors?.email?.[0] : undefined;
          // Falha de rede/limite não bloqueia: o cadastro revalida no servidor.
          setChecagemEmail(mensagem ? { valor, status: "invalido", mensagem } : { valor, status: "falhou" });
        });
    }, 600);
    return () => {
      cancelado = true;
      clearTimeout(id);
    };
  }, [form.email]);

  const chkEmail = checagemEmail?.valor === form.email.trim() ? checagemEmail : null;

  // Celular: com o formato ok, o servidor diz se já é de outra barbearia.
  useEffect(() => {
    const valor = form.telefone;
    if (validarTelefone(valor)) {
      setChecagemTelefone(null);
      return;
    }
    let cancelado = false;
    const id = setTimeout(() => {
      checkPhone(valor)
        .then((r) => {
          if (!cancelado) setChecagemTelefone({ valor, status: "ok", jaTem: !!r?.jaTemBarbearia });
        })
        .catch((e) => {
          if (cancelado) return;
          const mensagem = e instanceof ApiError && e.status === 422 ? e.errors?.telefone?.[0] : undefined;
          // Falha de rede/limite não bloqueia: o cadastro revalida no servidor.
          setChecagemTelefone(mensagem ? { valor, status: "invalido", mensagem } : { valor, status: "falhou" });
        });
    }, 500);
    return () => {
      cancelado = true;
      clearTimeout(id);
    };
  }, [form.telefone]);

  const chkTelefone = checagemTelefone?.valor === form.telefone ? checagemTelefone : null;

  // CPF/CNPJ (planos pagos): também identifica quem já tem barbearia.
  useEffect(() => {
    const valor = somenteDigitos(form.documento);
    if (validarDocumento(form.documento)) {
      setChecagemDocumento(null);
      return;
    }
    let cancelado = false;
    const id = setTimeout(() => {
      checkDocument(valor)
        .then((r) => {
          if (!cancelado) setChecagemDocumento({ valor, jaTem: !!r?.jaTemBarbearia });
        })
        .catch(() => undefined); // o cadastro confere de novo no servidor
    }, 500);
    return () => {
      cancelado = true;
      clearTimeout(id);
    };
  }, [form.documento]);

  // Mesma pessoa abrindo outra unidade: sem novo teste grátis.
  const semTeste =
    (chkEmail?.status === "ok" && !!chkEmail.jaTem) ||
    (chkTelefone?.status === "ok" && !!chkTelefone.jaTem) ||
    (checagemDocumento?.valor === somenteDigitos(form.documento) && checagemDocumento.jaTem);

  // Retorno do "Continuar com Google": o código vem no fragmento (não vai ao
  // servidor em logs) e é trocado uma única vez pelo nome e e-mail confirmado.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get("erro") === "google") setErroGeral("Não foi possível continuar com o Google. Tente de novo ou preencha os dados.");
    const codigo = new URLSearchParams(window.location.hash.slice(1)).get("google");
    if (!codigo) return;
    window.history.replaceState(null, "", window.location.pathname);
    googleHandoff(codigo)
      .then((d) => {
        setForm((f) => ({ ...f, nome: f.nome || d.nome, email: d.email }));
        setEmailToken(d.emailVerificationToken);
        setComGoogle(true);
      })
      .catch(() => setErroGeral("O acesso com o Google expirou. Tente de novo."));
  }, []);

  // Plano pago: a recorrência é criada já no cadastro (1ª cobrança no fim do teste).
  const planoPago = Number(planos?.find((p) => p.id === planoId)?.preco ?? 0) > 0;

  const errosLocais: Record<CampoCadastro, string | null> = {
    nome: validarNome(form.nome),
    email: validarEmail(form.email) ?? (chkEmail?.status === "invalido" ? chkEmail.mensagem : null),
    telefone: validarTelefone(form.telefone) ?? (chkTelefone?.status === "invalido" ? chkTelefone.mensagem : null),
    // Com o Google a senha é opcional; se começar a criar uma, vale a regra normal.
    password: comGoogle && !form.password && !form.confirm ? null : validarSenha(form.password),
    confirm: comGoogle && !form.password && !form.confirm ? null : validarConfirmacao(form.password, form.confirm),
    barbeariaNome: validarNomeBarbearia(form.barbeariaNome),
    subdomain:
      validarSubdominio(form.subdomain) ??
      (disp?.status === "indisponivel"
        ? mensagemSubdominio(disp.reason)
        : disp?.status === "falhou"
          ? "Não foi possível verificar agora. Tente de novo em instantes."
          : disp?.status === "disponivel"
            ? null
            : "Aguarde a verificação do endereço."),
    plano: planoId ? null : "Escolha um plano para continuar.",
    codigoEmail: emailToken ? null : "Confirme seu e-mail para continuar.",
    codigo: verificationToken ? null : "Verifique seu telefone para continuar.",
    documento: planoPago ? validarDocumento(form.documento) : null,
    aceite: aceite ? null : "Aceite os Termos de Uso e a Política de Privacidade para criar a barbearia.",
  };

  /** Erro mostrado: o do servidor ou o local depois que o campo foi tocado/o passo tentado. */
  function erroDe(campo: CampoCadastro): string | null {
    const doServidor = errosServidor[campo];
    if (doServidor) return doServidor;
    const local = errosLocais[campo];
    if (!local) return null;
    // Endereço ocupado/reservado aparece na hora, sem esperar sair do campo.
    if (campo === "subdomain" && disp?.status === "indisponivel") return local;
    if (campo === "subdomain" && disp?.status === "verificando") return null;
    if (campo === "email" && chkEmail?.status === "invalido") return local;
    if (campo === "telefone" && chkTelefone?.status === "invalido") return local;
    return tocados.has(campo) || tentou.has(passoDoCampo(campo)) ? local : null;
  }
  const valido = (campo: CampoCadastro) => !errosServidor[campo] && !errosLocais[campo];

  function alterar(campo: keyof typeof form, valor: string) {
    setForm((f) => ({ ...f, [campo]: valor }));
    setErroGeral(null);
    setErrosServidor(semCampo(campo));
  }
  const tocar = (campo: CampoCadastro) => setTocados((t) => (t.has(campo) ? t : new Set(t).add(campo)));

  const ir = useCallback(
    (destino: number) => {
      setDirecao(destino > passo ? 1 : -1);
      setPasso(destino);
      setLiberado((l) => Math.max(l, destino));
      setErroGeral(null);
    },
    [passo],
  );

  // Ao trocar de passo, foca o primeiro campo (o passo do telefone cuida do
  // próprio foco). Nunca rouba o foco de quem já clicou em outro campo.
  const primeiraRenderizacao = useRef(true);
  useEffect(() => {
    if (primeiraRenderizacao.current) {
      primeiraRenderizacao.current = false;
      return;
    }
    if (passo === 3 || passo === 4) return;
    const id = window.setTimeout(() => {
      const corpo = corpoRef.current;
      if (!corpo || corpo.contains(document.activeElement)) return;
      corpo.querySelector<HTMLElement>("input:not([type=checkbox]), [role=radio]")?.focus();
    }, 260);
    return () => window.clearTimeout(id);
  }, [passo]);

  function focarPrimeiroErro(campos: CampoCadastro[]) {
    const campo = campos[0];
    if (!campo) return;
    window.setTimeout(() => document.getElementById(ID_DO_CAMPO[campo])?.focus(), 30);
  }

  function avancar() {
    if (enviando || telefoneOcupado) return;
    if (passo === 1 && disp?.status === "verificando") return;
    if (passo === 0 && chkEmail?.status === "verificando") return;
    setTentou((t) => new Set(t).add(passo));
    const invalidos = CAMPOS_DO_PASSO[passo].filter((c) => errosServidor[c] || errosLocais[c]);
    if (invalidos.length) {
      setTremor((n) => n + 1);
      focarPrimeiroErro(invalidos);
      return;
    }
    if (passo < PASSOS.length - 1) ir(passo + 1);
    else void finalizar();
  }

  async function finalizar() {
    if (!verificationToken || !emailToken || !terms) {
      setErroGeral("Complete as etapas anteriores.");
      return;
    }
    setEnviando(true);
    setErroGeral(null);
    try {
      const r = await registerTenant({
        owner: {
          nome: form.nome.trim(),
          email: form.email.trim(),
          telefone: form.telefone,
          ...(form.password ? { password: form.password, password_confirmation: form.confirm } : {}),
        },
        barbearia: { nome: form.barbeariaNome.trim(), subdomain: form.subdomain },
        saasPlanId: planoId,
        verificationToken,
        emailVerificationToken: emailToken,
        acceptedTerms: aceite,
        termsVersion: terms.termsVersion,
        privacyVersion: terms.privacyVersion,
        ...(planoPago ? { billingType: formaPagamento, billingDocument: somenteDigitos(form.documento) } : {}),
      });
      if (r.mode === "provisioning" && r.provisioningToken) {
        window.location.href = `/cadastro/processando?token=${encodeURIComponent(r.provisioningToken)}`;
        return;
      }
      // Redireciona ao ambiente do tenant com o código de handoff (o token real
      // nunca vai na URL — é trocado no destino).
      if (!r.redirectUrl || !r.handoffToken) throw new Error("Resposta de cadastro inválida.");
      const sep = r.redirectUrl.includes("?") ? "&" : "?";
      window.location.href = `${r.redirectUrl}${sep}onboarding_handoff=${r.handoffToken}`;
    } catch (e) {
      const porCampo = errosDoServidor(e);
      const campos = (Object.keys(porCampo) as CampoCadastro[]).sort((a, b) => passoDoCampo(a) - passoDoCampo(b));
      if (campos.length) {
        // Leva a pessoa direto ao campo com problema, com a mensagem no próprio input.
        if (porCampo.codigo) setVerificationToken(null);
        if (porCampo.codigoEmail) setEmailToken(null);
        setErrosServidor(porCampo);
        const destino = passoDoCampo(campos[0]);
        setTentou((t) => new Set(t).add(destino));
        setTremor((n) => n + 1);
        if (destino !== passo) ir(destino);
        focarPrimeiroErro(campos);
      } else {
        setErroGeral(mensagemGeral(e, "Não foi possível concluir o cadastro. Tente novamente."));
      }
      setEnviando(false);
    }
  }

  const sugestao = sugestaoEmail(form.email);
  const alternativas = disp?.status === "indisponivel" ? alternativasSubdominio(form.subdomain) : [];
  const verificandoSub = passo === 1 && disp?.status === "verificando";
  const verificandoEmail = passo === 0 && chkEmail?.status === "verificando";
  // Passo obrigatório incompleto: "Continuar" fica desabilitado e diz o que falta
  // (a dica embaixo do botão só aparece quando o erro ainda não está no campo).
  const campoPendente = CAMPOS_DO_PASSO[passo].find((c) => errosServidor[c] || errosLocais[c]) ?? null;
  const pendencia = campoPendente ? (errosServidor[campoPendente] || errosLocais[campoPendente]) : null;
  const dicaPendencia = campoPendente && !erroDe(campoPendente) ? pendencia : null;
  const planoEscolhido = planos?.find((p) => p.id === planoId);
  const ocupado = enviando || telefoneOcupado;

  return (
    <MotionConfig reducedMotion="user">
      <div className="relative min-h-screen overflow-hidden bg-surface-1 px-4 py-8 sm:py-12">
        <div
          aria-hidden
          className="pointer-events-none absolute inset-x-0 top-0 h-72 bg-[radial-gradient(60%_100%_at_50%_0%,rgba(201,162,39,0.14),transparent)]"
        />
        <div className="relative mx-auto w-full max-w-xl">
          <div className="mb-6 flex flex-col items-center text-center">
            <BrandMark className="mb-5" />
            <h1 className="font-display text-[28px] text-ink">Crie sua barbearia</h1>
            <p className="mt-1 text-sm text-muted-foreground">
              Comece em minutos com {terms ? "trial" : "um plano"} sem cartão.
            </p>
          </div>

          <Stepper passos={PASSOS} atual={passo} liberado={liberado} onIr={ir} bloqueado={ocupado} />

          <motion.div
            layout
            className="relative overflow-hidden rounded-2xl border border-border bg-surface-2 shadow-xl"
            transition={{ layout: { duration: 0.3, ease: "easeInOut" } }}
          >
            <form
              noValidate
              onSubmit={(e) => {
                e.preventDefault();
                avancar();
              }}
              className="p-5 sm:p-7"
            >
              <div className="mb-5 flex items-baseline justify-between gap-3">
                <h2 className="text-[17px] font-semibold text-ink">{PASSOS[passo].titulo}</h2>
                <span className="text-[11.5px] tracking-wide text-muted-2 uppercase">
                  Passo {passo + 1} de {PASSOS.length}
                </span>
              </div>

              <AnimatePresence initial={false}>
                {erroGeral && (
                  <motion.div
                    role="alert"
                    initial={{ opacity: 0, height: 0 }}
                    animate={{ opacity: 1, height: "auto" }}
                    exit={{ opacity: 0, height: 0 }}
                    className="overflow-hidden"
                  >
                    <div className="mb-4 flex gap-2.5 rounded-lg border border-red-soft/40 bg-red-soft/10 p-3 text-[13px] text-red-soft">
                      <AlertTriangle className="mt-0.5 size-4 shrink-0" />
                      {erroGeral}
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>

              <AnimatePresence mode="wait" initial={false} custom={direcao}>
                <motion.div
                  key={passo}
                  ref={corpoRef}
                  custom={direcao}
                  variants={{
                    entra: (d: number) => ({ opacity: 0, x: d * 28 }),
                    fica: { opacity: 1, x: 0 },
                    sai: (d: number) => ({ opacity: 0, x: d * -28 }),
                  }}
                  initial="entra"
                  animate="fica"
                  exit="sai"
                  transition={{ duration: 0.22, ease: "easeOut" }}
                >
                  {passo === 0 && (
                    <div className="space-y-4">
                      {comGoogle ? (
                        <div role="status" className="rounded-xl border border-gold/35 bg-gold/5 px-3.5 py-2.5 text-[12.5px] text-foreground/85">
                          Conectado com o Google: o e-mail já está confirmado. A senha é opcional, você pode entrar no painel com o Google.
                        </div>
                      ) : (
                        <GoogleButton destino="cadastro" rotulo="Continuar com Google" divisor="antes" />
                      )}
                      <Campo id="ob-nome" label="Seu nome" erro={erroDe("nome")} valido={valido("nome")} tremor={tremor}>
                        {(p) => (
                          <Input
                            {...p}
                            autoFocus
                            value={form.nome}
                            autoComplete="name"
                            placeholder="Como você se chama"
                            onChange={(e) => alterar("nome", e.target.value)}
                            onBlur={() => tocar("nome")}
                          />
                        )}
                      </Campo>

                      <Campo
                        id="ob-email"
                        label="E-mail"
                        erro={erroDe("email")}
                        valido={valido("email") && chkEmail?.status === "ok"}
                        carregando={chkEmail?.status === "verificando"}
                        tremor={tremor}
                        dica="Você vai usar este e-mail para entrar no painel."
                        extra={
                          <AnimatePresence>
                            {sugestao && (
                              <motion.button
                                type="button"
                                initial={{ opacity: 0, y: -4 }}
                                animate={{ opacity: 1, y: 0 }}
                                exit={{ opacity: 0, y: -4 }}
                                onClick={() => {
                                  setEmailToken(null);
                                  alterar("email", sugestao);
                                }}
                                className="mt-2 inline-flex items-center gap-1.5 rounded-full border border-gold/40 bg-gold/10 px-3 py-1 text-[12px] text-gold hover:bg-gold/20"
                              >
                                <Sparkles className="size-3.5" />
                                <span>
                                  Você quis dizer <b className="font-semibold">{sugestao}</b>?
                                </span>
                              </motion.button>
                            )}
                          </AnimatePresence>
                        }
                      >
                        {(p) => (
                          <Input
                            {...p}
                            type="email"
                            inputMode="email"
                            autoComplete="email"
                            autoCapitalize="none"
                            spellCheck={false}
                            placeholder="voce@exemplo.com"
                            // Confirmado pelo Google: trocar o e-mail invalidaria a confirmação.
                            readOnly={comGoogle}
                            value={form.email}
                            onChange={(e) => {
                              const novo = e.target.value.replace(/\s/g, "");
                              // Outro e-mail exige nova confirmação.
                              if (novo.trim().toLowerCase() !== form.email.trim().toLowerCase()) setEmailToken(null);
                              alterar("email", novo);
                            }}
                            onBlur={() => tocar("email")}
                          />
                        )}
                      </Campo>

                      <Campo
                        id="ob-telefone"
                        label="Telefone (WhatsApp)"
                        erro={erroDe("telefone")}
                        valido={valido("telefone")}
                        tremor={tremor}
                        dica="Vamos enviar um código para confirmar este número."
                      >
                        {(p) => (
                          <Input
                            {...p}
                            type="tel"
                            inputMode="tel"
                            autoComplete="tel"
                            maxLength={PHONE_MAX_LENGTH}
                            placeholder="(11) 99999-9999"
                            value={form.telefone}
                            onChange={(e) => {
                              const novo = formatarTelefone(e.target.value);
                              if (novo !== form.telefone) setVerificationToken(null); // outro número exige nova verificação
                              alterar("telefone", novo);
                            }}
                            onBlur={() => tocar("telefone")}
                          />
                        )}
                      </Campo>

                      <Campo
                        id="ob-senha"
                        label={comGoogle ? "Senha (opcional)" : "Senha"}
                        erro={erroDe("password")}
                        tremor={tremor}
                        semIcone
                        extra={<ForcaSenha senha={form.password} />}
                      >
                        {(p) => (
                          <PasswordInput
                            {...p}
                            autoComplete="new-password"
                            value={form.password}
                            onChange={(e) => alterar("password", e.target.value)}
                            onBlur={() => tocar("password")}
                          />
                        )}
                      </Campo>

                      <Campo
                        id="ob-confirm"
                        label={comGoogle ? "Confirmar senha (opcional)" : "Confirmar senha"}
                        erro={erroDe("confirm")}
                        tremor={tremor}
                        semIcone
                        extra={
                          <AnimatePresence>
                            {form.confirm && valido("confirm") && (
                              <motion.p
                                initial={{ opacity: 0, height: 0 }}
                                animate={{ opacity: 1, height: "auto" }}
                                exit={{ opacity: 0, height: 0 }}
                                className="flex items-center gap-1 overflow-hidden pt-1.5 text-[12px] text-green"
                              >
                                <Check className="size-3.5" strokeWidth={3} /> As senhas conferem
                              </motion.p>
                            )}
                          </AnimatePresence>
                        }
                      >
                        {(p) => (
                          <PasswordInput
                            {...p}
                            autoComplete="new-password"
                            value={form.confirm}
                            onChange={(e) => alterar("confirm", e.target.value)}
                            onBlur={() => tocar("confirm")}
                          />
                        )}
                      </Campo>
                    </div>
                  )}

                  {passo === 1 && (
                    <div className="space-y-4">
                      <Campo
                        id="ob-barbearia"
                        label="Nome da barbearia"
                        erro={erroDe("barbeariaNome")}
                        valido={valido("barbeariaNome")}
                        tremor={tremor}
                      >
                        {(p) => (
                          <Input
                            {...p}
                            autoComplete="organization"
                            placeholder="Ex.: Barbearia do João"
                            value={form.barbeariaNome}
                            onChange={(e) => {
                              alterar("barbeariaNome", e.target.value);
                              // Sugere o endereço a partir do nome até a pessoa editá-lo.
                              if (!subdominioEditado) alterar("subdomain", subdominioDoNome(e.target.value));
                            }}
                            onBlur={() => tocar("barbeariaNome")}
                          />
                        )}
                      </Campo>

                      <Campo
                        id="ob-subdominio"
                        label="Endereço da barbearia"
                        erro={erroDe("subdomain")}
                        tremor={tremor}
                        semIcone
                        dica={disp ? undefined : "Letras minúsculas, números e hífen. Dá para mudar o sugerido."}
                        extra={
                          <>
                            <StatusSubdominio disp={disp} />
                            <AnimatePresence>
                              {alternativas.length > 0 && (
                                <motion.div
                                  initial={{ opacity: 0, height: 0 }}
                                  animate={{ opacity: 1, height: "auto" }}
                                  exit={{ opacity: 0, height: 0 }}
                                  className="overflow-hidden"
                                >
                                  <div className="flex flex-wrap items-center gap-1.5 pt-2.5 text-[12px] text-muted-foreground">
                                    Tente:
                                    {alternativas.map((a) => (
                                      <button
                                        key={a}
                                        type="button"
                                        onClick={() => {
                                          setSubdominioEditado(true);
                                          alterar("subdomain", a);
                                        }}
                                        className="rounded-full border border-border bg-surface-1 px-2.5 py-0.5 font-mono text-[11.5px] text-ink transition-colors hover:border-gold hover:text-gold"
                                      >
                                        {a}
                                      </button>
                                    ))}
                                  </div>
                                </motion.div>
                              )}
                            </AnimatePresence>
                          </>
                        }
                      >
                        {(p) => (
                          <div className="flex">
                            <Input
                              {...p}
                              className={cn(p.className, "rounded-r-none pr-2.5")}
                              autoCapitalize="none"
                              spellCheck={false}
                              placeholder="navalha"
                              value={form.subdomain}
                              onChange={(e) => {
                                setSubdominioEditado(true);
                                alterar("subdomain", limparSubdominio(e.target.value));
                              }}
                              onBlur={() => {
                                tocar("subdomain");
                                const aparado = form.subdomain.replace(/^-+|-+$/g, "");
                                if (aparado !== form.subdomain) alterar("subdomain", aparado);
                              }}
                            />
                            <span className="flex h-10 items-center rounded-r-lg border border-l-0 border-input bg-white/5 px-3 text-[13px] whitespace-nowrap text-muted-2">
                              .{DOMINIO}
                            </span>
                          </div>
                        )}
                      </Campo>
                    </div>
                  )}

                  {passo === 2 && semTeste && (
                    <div role="note" className="mb-3 rounded-xl border border-gold/35 bg-gold/5 px-3.5 py-2.5 text-[12.5px] leading-relaxed text-foreground/85">
                      Você já tem uma barbearia na AW Code. Esta nova unidade não tem teste grátis: nos planos pagos, a
                      primeira mensalidade vence no dia do cadastro.
                    </div>
                  )}
                  {passo === 2 && (
                    <EscolhaPlano
                      planos={planos}
                      carregando={carregandoPlanos}
                      planoId={planoId}
                      onEscolher={(id) => {
                        setPlanoId(id);
                        setErrosServidor(semCampo("plano"));
                      }}
                      erro={erroDe("plano")}
                      tremor={tremor}
                    />
                  )}

                  {passo === 3 && (
                    <EtapaEmail
                      email={form.email.trim()}
                      verificado={!!emailToken}
                      onVerificado={(token) => {
                        setEmailToken(token);
                        setErrosServidor(semCampo("codigoEmail"));
                      }}
                      onAlterarEmail={() => {
                        ir(0);
                        window.setTimeout(() => document.getElementById("ob-email")?.focus(), 300);
                      }}
                      erroExterno={erroDe("codigoEmail")}
                      tremor={tremor}
                      onOcupado={setTelefoneOcupado}
                      enviadoEm={codigoEmailEnviado?.email === form.email.trim() ? codigoEmailEnviado.em : null}
                      onEnviado={(em) => setCodigoEmailEnviado({ email: form.email.trim(), em })}
                    />
                  )}

                  {passo === 4 && (
                    <EtapaTelefone
                      telefone={form.telefone}
                      config={phoneConfig}
                      verifier={phoneVerifier}
                      canal={canal}
                      operadora={operadora}
                      onOperadora={setOperadora}
                      verificado={!!verificationToken}
                      onVerificado={(token) => {
                        setVerificationToken(token);
                        setErrosServidor(semCampo("codigo"));
                      }}
                      onAlterarNumero={() => {
                        ir(0);
                        window.setTimeout(() => document.getElementById("ob-telefone")?.focus(), 300);
                      }}
                      erroExterno={erroDe("codigo")}
                      tremor={tremor}
                      onOcupado={setTelefoneOcupado}
                      enviadoEm={codigoEnviado?.telefone === form.telefone ? codigoEnviado.em : null}
                      onEnviado={(em) => setCodigoEnviado({ telefone: form.telefone, em })}
                    />
                  )}

                  {passo === 5 && (
                    <div className="space-y-3">
                      <Resumo
                        titulo="Proprietário"
                        onEditar={() => ir(0)}
                        linhas={[
                          form.nome.trim(),
                          <span key="email" className="inline-flex max-w-full items-center gap-1.5">
                            <span className="truncate">{form.email.trim()}</span>
                            <span className="inline-flex shrink-0 items-center gap-0.5 rounded-full bg-green/10 px-1.5 py-px text-[10.5px] text-green">
                              <Check className="size-3" strokeWidth={3} /> confirmado
                            </span>
                          </span>,
                          <span key="tel" className="inline-flex items-center gap-1.5">
                            {mascararTelefone(form.telefone)}
                            <span className="inline-flex items-center gap-0.5 rounded-full bg-green/10 px-1.5 py-px text-[10.5px] text-green">
                              <Check className="size-3" strokeWidth={3} /> verificado
                            </span>
                          </span>,
                        ]}
                      />
                      <Resumo
                        titulo="Barbearia"
                        onEditar={() => ir(1)}
                        linhas={[
                          form.barbeariaNome.trim(),
                          <span key="url" className="inline-flex items-center gap-1.5 font-mono text-[12.5px]">
                            <Globe className="size-3.5 text-gold" />
                            {form.subdomain}.{DOMINIO}
                          </span>,
                        ]}
                      />
                      <Resumo
                        titulo="Plano"
                        onEditar={() => ir(2)}
                        linhas={[
                          planoEscolhido?.nome ?? "—",
                          planoEscolhido
                            ? `${planoEscolhido.trialDays > 0 && !semTeste ? `${planoEscolhido.trialDays} dias grátis, depois ` : ""}${precoDoPlano(planoEscolhido)}`
                            : "",
                        ]}
                      />
                      {planoPago && (
                        <MensalidadeAposTeste
                          forma={formaPagamento}
                          onForma={setFormaPagamento}
                          documento={form.documento}
                          onDocumento={(v) => alterar("documento", formatarDocumento(v))}
                          onBlurDocumento={() => tocar("documento")}
                          erro={erroDe("documento")}
                          valido={valido("documento")}
                          tremor={tremor}
                          trialDays={planoEscolhido?.trialDays ?? 0}
                          semTeste={semTeste}
                        />
                      )}
                      <AceiteTermos
                        aceite={aceite}
                        onAceite={(v) => {
                          setAceite(v);
                          setErrosServidor(semCampo("aceite"));
                        }}
                        erro={erroDe("aceite")}
                        tremor={tremor}
                      />
                    </div>
                  )}
                </motion.div>
              </AnimatePresence>

              <div className="mt-7 flex gap-2.5">
                {passo > 0 && (
                  <Button type="button" variant="outline" className="h-10" onClick={() => ir(passo - 1)} disabled={ocupado}>
                    <ArrowLeft className="size-4" />
                    Voltar
                  </Button>
                )}
                <Button
                  type="submit"
                  disabled={ocupado || verificandoSub || verificandoEmail || !!pendencia}
                  aria-busy={enviando || verificandoSub || verificandoEmail || undefined}
                  className="h-10 flex-1 bg-gold text-primary-foreground hover:bg-gold-hover"
                >
                  {enviando ? (
                    <>
                      <Loader2 className="size-4 animate-spin" />
                      Criando sua barbearia…
                    </>
                  ) : verificandoSub || verificandoEmail ? (
                    <>
                      <Loader2 className="size-4 animate-spin" />
                      {verificandoSub ? "Verificando endereço…" : "Verificando e-mail…"}
                    </>
                  ) : passo < PASSOS.length - 1 ? (
                    <>
                      Continuar
                      <ArrowRight className="size-4" />
                    </>
                  ) : (
                    "Criar barbearia"
                  )}
                </Button>
              </div>
              {dicaPendencia && !ocupado && !verificandoSub && !verificandoEmail && (
                <p role="status" className="mt-2.5 text-center text-[12.5px] text-muted-foreground">
                  {dicaPendencia}
                </p>
              )}
            </form>
          </motion.div>

          <p className="mt-5 text-center text-[13px] text-muted-foreground">
            Já tem conta?{" "}
            <a href="/entrar" className="text-gold hover:underline">
              Entrar
            </a>
          </p>
        </div>
      </div>
    </MotionConfig>
  );
}

type FormaMensalidade = "PIX" | "BOLETO" | "CREDIT_CARD";

const FORMAS_MENSALIDADE: { valor: FormaMensalidade; titulo: string; texto: string }[] = [
  { valor: "PIX", titulo: "PIX", texto: "Fatura com QR Code a cada vencimento." },
  { valor: "BOLETO", titulo: "Boleto", texto: "Compensação em até 3 dias úteis." },
  { valor: "CREDIT_CARD", titulo: "Cartão", texto: "Cadastre o cartão no painel, em Faturas." },
];

/** Preferência da mensalidade + documento do responsável (planos pagos). Nada é cobrado agora. */
function MensalidadeAposTeste({
  forma,
  onForma,
  documento,
  onDocumento,
  onBlurDocumento,
  erro,
  valido,
  tremor,
  trialDays,
  semTeste = false,
}: {
  forma: FormaMensalidade;
  onForma: (f: FormaMensalidade) => void;
  documento: string;
  onDocumento: (v: string) => void;
  onBlurDocumento: () => void;
  erro: string | null;
  valido: boolean;
  tremor: number;
  trialDays: number;
  /** Responsável que já tem barbearia: a 1ª mensalidade vence no cadastro. */
  semTeste?: boolean;
}) {
  return (
    <div className="rounded-xl border border-border bg-surface-1/60 p-3.5">
      <div className="text-[13px] font-semibold text-ink">Como prefere pagar a mensalidade?</div>
      <p className="mt-0.5 text-[12px] text-muted-foreground">
        {semTeste
          ? "Sem teste grátis nesta nova unidade: a primeira mensalidade vence hoje, no cadastro."
          : trialDays > 0
            ? `Nada é cobrado agora: a primeira mensalidade vence ao fim dos ${trialDays} dias de teste.`
            : "Nada é cobrado agora: a primeira mensalidade vence ao fim do período de teste."}{" "}
        Você pode mudar depois, em Faturas.
      </p>
      <div role="radiogroup" aria-label="Forma de pagamento da mensalidade" className="mt-2.5 grid gap-2 sm:grid-cols-3">
        {FORMAS_MENSALIDADE.map((o) => (
          <button
            key={o.valor}
            type="button"
            role="radio"
            aria-checked={forma === o.valor}
            onClick={() => onForma(o.valor)}
            className={cn(
              "rounded-lg border p-2.5 text-left transition-colors focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none",
              forma === o.valor ? "border-gold bg-gold/5" : "border-border hover:border-foreground/30",
            )}
          >
            <span className="block text-[13px] font-semibold text-ink">{o.titulo}</span>
            <span className="block text-[11.5px] text-muted-foreground">{o.texto}</span>
          </button>
        ))}
      </div>
      <div className="mt-3">
        <Campo
          id="ob-documento"
          label="CPF ou CNPJ do responsável pela cobrança"
          erro={erro}
          valido={valido && !!documento}
          tremor={tremor}
          dica="Usado só para emitir as cobranças da mensalidade."
        >
          {(p) => (
            <Input
              {...p}
              inputMode="numeric"
              autoComplete="off"
              maxLength={18}
              placeholder="000.000.000-00"
              value={documento}
              onChange={(e) => onDocumento(e.target.value)}
              onBlur={onBlurDocumento}
            />
          )}
        </Campo>
      </div>
    </div>
  );
}

function StatusSubdominio({ disp }: { disp: Disponibilidade | null }) {
  return (
    <AnimatePresence mode="wait" initial={false}>
      {disp && (disp.status === "verificando" || disp.status === "disponivel") && (
        <motion.div
          key={disp.status}
          initial={{ opacity: 0, y: -4 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0 }}
          className="pt-2"
          aria-live="polite"
        >
          {disp.status === "verificando" ? (
            <span className="inline-flex items-center gap-1.5 text-[12px] text-muted-foreground">
              <Loader2 className="size-3.5 animate-spin" /> Verificando disponibilidade…
            </span>
          ) : (
            <span className="inline-flex flex-wrap items-center gap-1.5 text-[12px] text-green">
              <Check className="size-3.5" strokeWidth={3} /> Disponível
              <span className="font-mono text-muted-foreground">
                https://{disp.valor}.{DOMINIO}
              </span>
            </span>
          )}
        </motion.div>
      )}
    </AnimatePresence>
  );
}

function EscolhaPlano({
  planos,
  carregando,
  planoId,
  onEscolher,
  erro,
  tremor,
}: {
  planos: OnboardingPlan[] | undefined;
  carregando: boolean;
  planoId: string;
  onEscolher: (id: string) => void;
  erro: string | null;
  tremor: number;
}) {
  const controles = useTremor(tremor, !!erro);
  if (carregando) {
    return (
      <div className="space-y-2.5" aria-busy="true">
        {[0, 1, 2].map((i) => (
          <div key={i} className="h-[72px] animate-pulse rounded-xl bg-surface-3" />
        ))}
      </div>
    );
  }
  return (
    <div>
      <motion.div
        animate={controles}
        role="radiogroup"
        aria-label="Planos"
        id="ob-plano"
        className="space-y-2.5"
        aria-describedby={erro ? "ob-plano-erro" : undefined}
      >
        {(planos ?? []).map((p, i) =>
          p.priceOnRequest ? (
            // Sob consulta: não é contratável no autocadastro.
            <motion.div
              key={p.id}
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: i * 0.05 }}
              className="flex w-full items-center justify-between gap-3 rounded-xl border border-dashed border-border p-4"
            >
              <div>
                <div className="font-medium text-ink">{p.nome}</div>
                <div className="text-[12.5px] text-muted-foreground">Sob consulta · valor combinado com a sua empresa</div>
              </div>
              <a href={CONTATO_HREF} className="shrink-0 text-[12.5px] font-medium text-gold hover:underline">
                Falar com a gente
              </a>
            </motion.div>
          ) : (
            <motion.button
              key={p.id}
              type="button"
              role="radio"
              aria-checked={planoId === p.id}
              onClick={() => onEscolher(p.id)}
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: i * 0.05 }}
              whileTap={{ scale: 0.99 }}
              className={cn(
                "relative flex w-full items-center gap-3 rounded-xl border p-4 text-left transition-colors outline-none focus-visible:ring-3 focus-visible:ring-gold/30",
                planoId === p.id ? "border-gold bg-gold/[0.07]" : erro ? "border-red-soft/50" : "border-border hover:border-gold/50",
              )}
            >
              <span
                className={cn(
                  "flex size-5 shrink-0 items-center justify-center rounded-full border-2 transition-colors",
                  planoId === p.id ? "border-gold bg-gold text-surface-1" : "border-border",
                )}
              >
                <AnimatePresence>
                  {planoId === p.id && (
                    <motion.span initial={{ scale: 0 }} animate={{ scale: 1 }} exit={{ scale: 0 }} className="flex">
                      <Check className="size-3" strokeWidth={3.5} />
                    </motion.span>
                  )}
                </AnimatePresence>
              </span>
              <span className="min-w-0 flex-1">
                <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  <span className="font-medium text-ink">{p.nome}</span>
                  {p.popular && (
                    <span className="rounded-full bg-gold px-2 py-px text-[10.5px] font-bold text-primary-foreground">Mais popular</span>
                  )}
                  {p.trialDays > 0 && (
                    <span className="rounded-full bg-green/10 px-2 py-px text-[10.5px] font-medium text-green">
                      {p.trialDays} dias grátis
                    </span>
                  )}
                </span>
                <span className="mt-0.5 block text-[12px] text-muted-foreground">
                  {p.maxBarbers ? `Até ${p.maxBarbers} barbeiro${p.maxBarbers > 1 ? "s" : ""}` : "Barbeiros ilimitados"}
                  {" · "}
                  {p.maxUsers ? `${p.maxUsers} usuário${p.maxUsers > 1 ? "s" : ""}` : "usuários ilimitados"}
                  {limiteClientes(p.maxClients) && <span className="mt-0.5 block">{limiteClientes(p.maxClients)}</span>}
                  {franquiaWhatsapp(p.maxWhatsappMessages) && (
                    <span className="mt-0.5 block">{franquiaWhatsapp(p.maxWhatsappMessages)}</span>
                  )}
                </span>
              </span>
              <span className="shrink-0 text-right text-[13px] font-semibold text-ink">{precoDoPlano(p)}</span>
            </motion.button>
          ),
        )}
      </motion.div>
      <AnimatePresence>
        {erro && (
          <motion.p
            id="ob-plano-erro"
            role="alert"
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: "auto" }}
            exit={{ opacity: 0, height: 0 }}
            className="overflow-hidden pt-2 text-[12px] text-red-soft"
          >
            {erro}
          </motion.p>
        )}
      </AnimatePresence>
    </div>
  );
}

function Resumo({ titulo, linhas, onEditar }: { titulo: string; linhas: ReactNode[]; onEditar: () => void }) {
  return (
    <div className="flex items-start gap-3 rounded-xl border border-border bg-surface-1/50 p-3.5">
      <div className="min-w-0 flex-1">
        <div className="text-[11px] tracking-wide text-muted-2 uppercase">{titulo}</div>
        {linhas.filter(Boolean).map((l, i) => (
          <div key={i} className={cn("truncate text-[13.5px]", i === 0 ? "font-medium text-ink" : "text-muted-foreground")}>
            {l}
          </div>
        ))}
      </div>
      <Button type="button" variant="ghost" size="sm" onClick={onEditar} aria-label={`Editar ${titulo.toLowerCase()}`}>
        <Pencil className="size-3.5" />
        Editar
      </Button>
    </div>
  );
}

function AceiteTermos({
  aceite,
  onAceite,
  erro,
  tremor,
}: {
  aceite: boolean;
  onAceite: (v: boolean) => void;
  erro: string | null;
  tremor: number;
}) {
  const controles = useTremor(tremor, !!erro);
  return (
    <div>
      <motion.label
        animate={controles}
        className={cn(
          "flex cursor-pointer items-start gap-3 rounded-xl border p-3.5 text-[13px] text-foreground/90 transition-colors",
          erro ? "border-red-soft/50 bg-red-soft/5" : aceite ? "border-gold/50 bg-gold/5" : "border-border",
        )}
      >
        <input
          id="ob-aceite"
          type="checkbox"
          checked={aceite}
          onChange={(e) => onAceite(e.target.checked)}
          aria-invalid={!!erro || undefined}
          aria-describedby={erro ? "ob-aceite-erro" : undefined}
          className="peer sr-only"
        />
        <span
          aria-hidden
          className={cn(
            "mt-px flex size-5 shrink-0 items-center justify-center rounded-md border-2 transition-colors peer-focus-visible:ring-3 peer-focus-visible:ring-gold/30",
            aceite ? "border-gold bg-gold text-surface-1" : erro ? "border-red-soft" : "border-border",
          )}
        >
          <AnimatePresence>
            {aceite && (
              <motion.span initial={{ scale: 0 }} animate={{ scale: 1 }} exit={{ scale: 0 }} className="flex">
                <Check className="size-3.5" strokeWidth={3.5} />
              </motion.span>
            )}
          </AnimatePresence>
        </span>
        <span>
          Li e aceito os{" "}
          <a className="text-gold underline" href="/termos-de-uso" target="_blank" rel="noreferrer">
            Termos de Uso
          </a>{" "}
          e a{" "}
          <a className="text-gold underline" href="/politica-de-privacidade" target="_blank" rel="noreferrer">
            Política de Privacidade
          </a>
          .
        </span>
      </motion.label>
      <AnimatePresence>
        {erro && (
          <motion.p
            id="ob-aceite-erro"
            role="alert"
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: "auto" }}
            exit={{ opacity: 0, height: 0 }}
            className="overflow-hidden pt-2 text-[12px] text-red-soft"
          >
            {erro}
          </motion.p>
        )}
      </AnimatePresence>
    </div>
  );
}
