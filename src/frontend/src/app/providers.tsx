import type { ReactNode } from 'react'
import { QueryClientProvider } from '@tanstack/react-query'
import { queryClient } from '@/lib/query-client'
import { TooltipProvider } from '@/components/ui/tooltip'
import { Toaster } from '@/components/ui/sonner'
import { PwaProvider } from '@/pwa/PwaProvider'
import { UpdatePrompt } from '@/pwa/UpdatePrompt'
import { OfflineIndicator } from '@/pwa/OfflineIndicator'

export function AppProviders({ children }: { children: ReactNode }) {
  return (
    <QueryClientProvider client={queryClient}>
      <PwaProvider>
        <TooltipProvider delayDuration={200}>
          {children}
          <Toaster position="bottom-left" />
          <OfflineIndicator />
          <UpdatePrompt />
        </TooltipProvider>
      </PwaProvider>
    </QueryClientProvider>
  )
}
