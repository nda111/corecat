// Data kept aside in this browser at a first connect (05_v2 decisions: what a choice could lose): this browser's data from before it was
// connected, or the account's as it was before this browser's replaced it; listed for the app's settings, to put back in or delete.
// The app gives where it's kept (its IndexedDB, say); every page of the app is told as it changes (BroadcastChannel). (tabcat 2.0's,
// made one: bibcat keeps the same.)
//
//   const kept = createAside<Doc>({ app: 'tabcat', store: { get: () => idb.get('sync:aside'), set: (l) => idb.set('sync:aside', l) } })
//   await kept.put({ kind: 'browser', doc, server, who });  await kept.list();  kept.on(fn);  await kept.drop(id)
export type Aside<D> = { id: string; kind: 'browser' | 'account'; at: number; doc: D; server: string; who: string }

export function createAside<D>({ app, store }: { app: string; store: { get(): Promise<Aside<D>[] | undefined | null>; set(list: Aside<D>[]): Promise<void> } }) {
  const listeners = new Set<() => void>()
  let cache: Aside<D>[] | null = null
  const channel = typeof BroadcastChannel === 'function' ? new BroadcastChannel(`${app}:aside`) : null
  const told = () => listeners.forEach((f) => f())
  channel?.addEventListener('message', () => { cache = null; told() })
  async function list(): Promise<Aside<D>[]> {
    cache ??= (await store.get()) ?? []
    return cache
  }
  async function set(next: Aside<D>[]) {
    cache = next
    await store.set(next)
    told()
    channel?.postMessage(1)
  }
  return {
    list,
    /** Kept: what a choice could lose (returns its id) */
    async put(a: Omit<Aside<D>, 'id' | 'at'>) {
      const id = crypto.randomUUID()
      await set([...(await list()), { ...a, id, at: Date.now() }])
      return id
    },
    async drop(id: string) { await set((await list()).filter((a) => a.id !== id)) },
    get: async (id: string) => (await list()).find((a) => a.id === id) ?? null,
    on(fn: () => void) { listeners.add(fn); return () => void listeners.delete(fn) },
  }
}
export type AsideStore<D> = ReturnType<typeof createAside<D>>
