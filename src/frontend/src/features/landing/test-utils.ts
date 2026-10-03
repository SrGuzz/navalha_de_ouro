import { vi } from 'vitest'

/**
 * O jsdom não tem IntersectionObserver nem matchMedia, que a landing usa para
 * animar só o que está na tela e respeitar prefers-reduced-motion.
 */
export function stubBrowserApis({ reducedMotion }: { reducedMotion: boolean }) {
  class IntersectionObserverStub {
    observe() {}
    unobserve() {}
    disconnect() {}
    takeRecords() {
      return []
    }
  }
  vi.stubGlobal('IntersectionObserver', IntersectionObserverStub)
  vi.stubGlobal(
    'matchMedia',
    (query: string) =>
      ({
        matches: reducedMotion && query.includes('prefers-reduced-motion'),
        media: query,
        onchange: null,
        addEventListener: () => {},
        removeEventListener: () => {},
        addListener: () => {},
        removeListener: () => {},
        dispatchEvent: () => false,
      }) as MediaQueryList,
  )
}
