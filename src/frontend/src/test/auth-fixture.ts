import { AUTH_KEY, useAuthStore } from '@/store/auth-store'

/** Seeds both layers explicitly; production persistence is asynchronous. */
export function seedAuthState(state: Partial<ReturnType<typeof useAuthStore.getState>>): void {
  useAuthStore.setState(state)
  localStorage.setItem(AUTH_KEY, JSON.stringify({ state: useAuthStore.getState(), version: 0 }))
}
