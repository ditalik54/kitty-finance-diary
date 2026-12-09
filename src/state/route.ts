import { useEffect, useState } from 'react'

export const ROUTES = ['dashboard', 'salary', 'wallets', 'money', 'exchange', 'debts', 'planned', 'history', 'preferences'] as const
export type Route = (typeof ROUTES)[number]

const read = (): Route => {
  const h = location.hash.replace('#', '') as Route
  return (ROUTES as readonly string[]).includes(h) ? h : 'dashboard'
}

export function navigate(r: Route) {
  if (location.hash !== `#${r}`) location.hash = r
  window.scrollTo({ top: 0 })
}

export function useRoute(): Route {
  const [r, setR] = useState<Route>(read)
  useEffect(() => {
    const on = () => setR(read())
    window.addEventListener('hashchange', on)
    return () => window.removeEventListener('hashchange', on)
  }, [])
  return r
}
