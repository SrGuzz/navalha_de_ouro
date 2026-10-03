import { Outlet } from 'react-router-dom'
import { PlatformMobileBar, PlatformSidebar } from './PlatformSidebar'

export function PlatformLayout() {
  return (
    <div className="flex min-h-screen">
      <PlatformSidebar />
      <div className="flex min-w-0 flex-1 flex-col">
        <PlatformMobileBar />
        <main className="min-w-0 flex-1 p-4 sm:p-5 lg:p-6.5">
          <Outlet />
        </main>
      </div>
    </div>
  )
}
