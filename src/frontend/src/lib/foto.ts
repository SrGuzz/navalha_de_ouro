/**
 * Fotos de cliente e profissional: o navegador reduz a imagem antes de enviar
 * (quadrada, 320 px, JPEG), para o upload ser leve e caber no banco. O backend
 * confere o tipo pelo conteúdo e o tamanho (até 400 KB).
 */

export const LADO_DA_FOTO = 320
/** Arquivo original aceito para reduzir (fotos de celular costumam ter alguns MB). */
export const MAX_ORIGINAL_BYTES = 15 * 1024 * 1024

export class FotoInvalida extends Error {}

export function validarArquivoDeFoto(arquivo: File): void {
  if (!arquivo.type.startsWith('image/')) throw new FotoInvalida('Escolha um arquivo de imagem (JPG, PNG ou WebP).')
  if (arquivo.size > MAX_ORIGINAL_BYTES) throw new FotoInvalida('A imagem é grande demais. Escolha uma de até 15 MB.')
}

/** Recorte central quadrado: de onde tirar o quadrado de uma imagem largura × altura. */
export function recorteQuadrado(largura: number, altura: number): { x: number; y: number; lado: number } {
  const lado = Math.min(largura, altura)
  return { x: Math.round((largura - lado) / 2), y: Math.round((altura - lado) / 2), lado }
}

function carregar(arquivo: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(arquivo)
    const img = new Image()
    img.onload = () => {
      URL.revokeObjectURL(url)
      resolve(img)
    }
    img.onerror = () => {
      URL.revokeObjectURL(url)
      reject(new FotoInvalida('Não foi possível abrir esta imagem. Tente outra.'))
    }
    img.src = url
  })
}

/** Reduz a foto para um quadrado de 320 px em JPEG (data URL pronta para enviar). */
export async function reduzirFoto(arquivo: File): Promise<string> {
  validarArquivoDeFoto(arquivo)
  const img = await carregar(arquivo)
  const { x, y, lado } = recorteQuadrado(img.naturalWidth, img.naturalHeight)
  const canvas = document.createElement('canvas')
  canvas.width = LADO_DA_FOTO
  canvas.height = LADO_DA_FOTO
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new FotoInvalida('Este navegador não conseguiu preparar a foto.')
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(img, x, y, lado, lado, 0, 0, LADO_DA_FOTO, LADO_DA_FOTO)
  return canvas.toDataURL('image/jpeg', 0.85)
}
