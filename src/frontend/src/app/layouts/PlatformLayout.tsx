import { Outlet } from 'react-router-dom'
import { PlatformSidebar } from './PlatformSidebar'

export function PlatformLayout() {
  return (
    <div className="flex min-h-screen">
      <PlatformSidebar />
      <main className="min-w-0 flex-1 p-6.5">
        <Outlet />
      </main>
    </div>
  )
}
