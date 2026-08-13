import '@testing-library/jest-dom/vitest'

// O jsdom não implementa ResizeObserver, mas componentes do Radix (Switch,
// Select, Tooltip) medem seus nós na montagem. Sem este stub, qualquer teste
// que renderize um deles quebra com "ResizeObserver is not defined".
class ResizeObserverStub {
  observe() {}
  unobserve() {}
  disconnect() {}
}

globalThis.ResizeObserver ??= ResizeObserverStub as unknown as typeof ResizeObserver
