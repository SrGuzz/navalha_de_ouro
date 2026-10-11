"use client"

import { useEffect, useState } from "react"
import { Toaster as Sonner, type ToasterProps } from "sonner"
import { CircleCheckIcon, InfoIcon, TriangleAlertIcon, OctagonXIcon, Loader2Icon } from "lucide-react"

/** "claro" quando a página (site ou painel) está no tema claro (data-tema em <html>). */
function useTemaDaPagina(): "light" | "dark" {
  const ler = () => (document.documentElement.dataset.tema === "claro" ? "light" : "dark")
  const [tema, setTema] = useState<"light" | "dark">(ler)
  useEffect(() => {
    const observador = new MutationObserver(() => setTema(ler()))
    observador.observe(document.documentElement, { attributes: true, attributeFilter: ["data-tema"] })
    return () => observador.disconnect()
  }, [])
  return tema
}

const Toaster = ({ ...props }: ToasterProps) => {
  const tema = useTemaDaPagina()
  return (
    <Sonner
      theme={tema}
      className="toaster group"
      icons={{
        success: (
          <CircleCheckIcon className="size-4" />
        ),
        info: (
          <InfoIcon className="size-4" />
        ),
        warning: (
          <TriangleAlertIcon className="size-4" />
        ),
        error: (
          <OctagonXIcon className="size-4" />
        ),
        loading: (
          <Loader2Icon className="size-4 animate-spin" />
        ),
      }}
      style={
        {
          "--normal-bg": "var(--popover)",
          "--normal-text": "var(--popover-foreground)",
          "--normal-border": "var(--border)",
          "--border-radius": "var(--radius)",
        } as React.CSSProperties
      }
      toastOptions={{
        classNames: {
          toast: "cn-toast",
        },
      }}
      {...props}
    />
  )
}

export { Toaster }
