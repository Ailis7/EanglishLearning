import type { Problem } from '@el/contracts'

/** Error thrown by useApi() calls; carries the problem+json body (API_SPEC §1). */
export class ApiRequestError extends Error {
  constructor(readonly problem: Problem) {
    super(problem.detail ?? problem.title)
  }
}

type Method = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'

/** Thin typed wrapper around $fetch; response types come from @el/contracts schemas. */
export function useApi() {
  async function request<T>(method: Method, url: string, body?: unknown): Promise<T> {
    try {
      return await $fetch<T>(url, { method, ...(body === undefined ? {} : { body }) })
    } catch (err: unknown) {
      const data = (err as { data?: unknown }).data
      if (data && typeof data === 'object' && 'code' in data) throw new ApiRequestError(data as Problem)
      throw err
    }
  }
  return {
    get: <T>(url: string) => request<T>('GET', url),
    post: <T>(url: string, body?: unknown) => request<T>('POST', url, body),
    put: <T>(url: string, body: unknown) => request<T>('PUT', url, body),
    patch: <T>(url: string, body: unknown) => request<T>('PATCH', url, body),
    del: <T>(url: string) => request<T>('DELETE', url),
  }
}
