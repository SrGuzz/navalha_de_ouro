import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { FotoEditavel } from '@/components/shared/FotoAvatar'
import { useBarbeiros, useFotoBarbeiro } from '@/features/catalogo/api'

/**
 * O profissional troca a própria foto (a que aparece no site e na agenda) sem
 * precisar da tela de Equipe. Sem foto enviada, vale a da conta Google.
 */
export function MinhaFotoDialog({ barbeiroId, open, onOpenChange }: { barbeiroId: string; open: boolean; onOpenChange: (v: boolean) => void }) {
  const { data: barbeiros } = useBarbeiros()
  const barbeiro = barbeiros?.find((b) => b.id === barbeiroId)
  const foto = useFotoBarbeiro(barbeiroId)

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[360px]">
        <DialogHeader>
          <DialogTitle>Minha foto</DialogTitle>
          <DialogDescription>Aparece para os clientes no site e na agenda da equipe.</DialogDescription>
        </DialogHeader>
        <div className="flex justify-center py-2">
          {barbeiro ? (
            <FotoEditavel
              nome={barbeiro.nome}
              fotoUrl={barbeiro.fotoUrl}
              fotoPropria={barbeiro.fotoPropria}
              iniciais={barbeiro.iniciais}
              className="size-24 border-2 bg-surface-3 text-2xl font-bold"
              style={{ borderColor: barbeiro.cor, color: barbeiro.cor }}
              onEnviar={(imagem) => foto.enviar.mutateAsync(imagem)}
              onRemover={() => foto.remover.mutateAsync()}
              pendente={foto.enviar.isPending || foto.remover.isPending}
            />
          ) : (
            <p className="text-[13px] text-muted-foreground">Carregando…</p>
          )}
        </div>
      </DialogContent>
    </Dialog>
  )
}
