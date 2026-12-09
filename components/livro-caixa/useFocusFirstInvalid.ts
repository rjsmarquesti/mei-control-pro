'use client'

import { useEffect, useRef } from 'react'
import type { ApiError } from './api'

/** Depois de um erro com campos marcados, leva a tela e o foco ao primeiro campo inválido do formulário. */
export function useFocusFirstInvalid(error: ApiError | null) {
  const ref = useRef<HTMLFormElement>(null)
  useEffect(() => {
    if (!error?.details?.length || !ref.current) return
    const el = ref.current.querySelector<HTMLElement>('[aria-invalid="true"]')
    if (!el) return
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    el.scrollIntoView({ block: 'center', behavior: reduce ? 'auto' : 'smooth' })
    el.focus({ preventScroll: true })
  }, [error])
  return ref
}

/** Mensagens de `details` cujo campo não aparece no formulário: vão para o aviso geral para não sumirem. */
export function otherFieldErrors(error: ApiError | null, shown: readonly string[]): string[] {
  return (error?.details ?? []).filter(d => !shown.includes(d.field.split('.')[0])).map(d => d.message)
}
