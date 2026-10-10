import { useContext, useEffect } from 'react'
import { UNSAFE_DataRouterContext, useBlocker } from 'react-router-dom'
import { ConfirmDialog } from './ConfirmDialog'

/**
 * Com alterações não salvas (`ativo`), avisa antes de perder os dados: ao
 * fechar/recarregar a aba (aviso do navegador) e ao navegar para outra tela do
 * painel (confirmação). Fora de um roteador de dados (ex.: testes isolados),
 * fica só o aviso do navegador.
 */
export function AvisoAlteracoesNaoSalvas({ ativo, mensagem }: { ativo: boolean; mensagem: string }) {
  useEffect(() => {
    if (!ativo) return
    const aviso = (e: BeforeUnloadEvent) => {
      e.preventDefault()
      e.returnValue = ''
    }
    window.addEventListener('beforeunload', aviso)
    return () => window.removeEventListener('beforeunload', aviso)
  }, [ativo])

  const roteadorDeDados = useContext(UNSAFE_DataRouterContext)
  return roteadorDeDados ? <ConfirmarSaida ativo={ativo} mensagem={mensagem} /> : null
}

function ConfirmarSaida({ ativo, mensagem }: { ativo: boolean; mensagem: string }) {
  // Só bloqueia trocar de página (mudar a busca/aba da mesma página não perde nada).
  const bloqueio = useBlocker(({ currentLocation, nextLocation }) => ativo && currentLocation.pathname !== nextLocation.pathname)

  return (
    <ConfirmDialog
      open={bloqueio.state === 'blocked'}
      onOpenChange={(aberto) => {
        if (!aberto && bloqueio.state === 'blocked') bloqueio.reset()
      }}
      title="Sair sem salvar?"
      description={mensagem}
      confirmLabel="Sair sem salvar"
      cancelLabel="Continuar editando"
      onConfirm={() => bloqueio.proceed?.()}
    />
  )
}
