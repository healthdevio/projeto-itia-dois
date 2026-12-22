export interface Doc {
  id: string;
  title: string;
  key: string;
  version: string;
  release: string;
  original?: string;
}
export function documentChanges(
  documents: Doc[],
  published?: string,
  candidate?: string,
) {
  const active = documents.filter((d) => d.release === published);
  const future = documents.filter((d) => d.release === candidate);
  const next = new Set(future.map((d) => d.key));
  const old = new Map(active.map((d) => [d.key, d]));
  const rows = [...future, ...active.filter((d) => !next.has(d.key))].map(
    (d) => {
      const previous = old.get(d.key);
      const removed = !!candidate && d.release !== candidate;
      const label = removed
        ? 'Remoção prevista'
        : !previous
          ? 'Novo · não publicado'
          : previous.version !== d.version
            ? 'Substituição prevista de ' + previous.title
            : 'Publicado';
      return { ...d, label, removed };
    },
  );
  return { active, future, rows };
}
