/** Page hébergée sur claude.ai : stockage lié au compte et téléchargements. Partout ailleurs, ces services sont absents et tout reste local. */
interface Snap { id: string; exists: boolean; data(): Record<string, unknown> | undefined; metadata: { fromCache: boolean } }
interface DocRef { set(d: Record<string, unknown>): Promise<void>; delete(): Promise<void> }
interface Collection { get(): Promise<{ docs: Snap[]; metadata: { fromCache: boolean } }>; doc(id: string): DocRef }
interface Services { db: { collection(path: string): Collection }; user: { id(): Promise<string | null> }; downloads: { save(r: { filename: string; data: string }): Promise<unknown> } }
interface Host { use<K extends keyof Services>(name: K): Promise<Services[K] | null> }

export const claudeHost = (): Host | null => { const h = (globalThis as { claude?: Partial<Host> }).claude; return typeof h?.use === 'function' ? (h as Host) : null; };

/** Espace privé de l'utilisateur, invisible pour toute autre personne qui ouvrirait la page ; null hors de claude.ai */
export async function accountStore(): Promise<Collection | null> {
  const h = claudeHost();
  if (!h) return null;
  try {
    const [db, user] = await Promise.all([h.use('db'), h.use('user')]), id = await user?.id();
    return db && id ? db.collection(`data/users/${id}`) : null;
  } catch { return null; }
}

/** Enregistre un fichier sur l'appareil. Renvoie un message d'erreur, ou null si tout s'est bien passé ou si l'utilisateur a refusé. */
export async function saveFile(filename: string, data: string): Promise<string | null> {
  const h = claudeHost();
  if (h) {
    try {
      const d = await h.use('downloads');
      if (!d) return 'Cette page ne permet pas d\'enregistrer un fichier ici. Ouvrez-la dans Safari ou Chrome.';
      await d.save({ filename, data }); return null;
    } catch (e) { return (e as { code?: string }).code === 'declined' ? null : 'Le fichier n\'a pas pu être enregistré. Réessayez dans un instant.'; }
  }
  const url = URL.createObjectURL(new Blob([data], { type: filename.endsWith('.csv') ? 'text/csv;charset=utf-8' : 'application/json' })), a = document.createElement('a');
  a.href = url; a.download = filename; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return null;
}
export const fileName = (name: string, ext = 'json') => `${name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^\w]+/g, '-').replace(/^-+|-+$/g, '').toLowerCase() || 'procede'}.${ext}`;
