'use client'

import { useCallback, useEffect, useState } from 'react'
import { lcRequest, type ApiError, type Category } from './api'

/** Categorias do livro caixa. `includeArchived` traz também as arquivadas. */
export function useCategories(includeArchived = false) {
  const [items, setItems] = useState<Category[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<ApiError | null>(null)

  const reload = useCallback(async () => {
    setLoading(true)
    const r = await lcRequest<{ items: Category[] }>(`/api/livro-caixa/categories${includeArchived ? '?archived=1' : ''}`)
    if (r.ok) { setItems(r.data.items); setError(null) }
    else setError(r.error)
    setLoading(false)
  }, [includeArchived])

  useEffect(() => { void reload() }, [reload])

  return { items, setItems, loading, error, reload }
}
