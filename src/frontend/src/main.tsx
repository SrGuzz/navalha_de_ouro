// Keep this entry free of static imports: auth fragments are removed before
// evaluating React, stores, providers, MSW, PWA or application modules.
export {}
const pathname = window.location.pathname
const redePaths = ['/admin/rede/iniciar.html', '/admin/rede/autorizar.html', '/admin/rede/retorno.html']
if (redePaths.includes(pathname)) {
  const fragment = window.location.hash.slice(1)
  window.history.replaceState(null, '', pathname + window.location.search)
  void import('./features/auth/login-rede/bootstrap').then((m) => m.startLoginRede(pathname, fragment)).catch(() => {
    document.getElementById('root')!.textContent = 'Não foi possível abrir a troca. Volte à unidade de origem e tente novamente com conexão.'
  })
} else if (pathname.startsWith('/admin/rede/')) {
  window.history.replaceState(null, '', pathname)
  document.getElementById('root')!.textContent = 'Endereço de acesso inválido. Volte à unidade de origem.'
} else {
  void import('./app-main')
}
