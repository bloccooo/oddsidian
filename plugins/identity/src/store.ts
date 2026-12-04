// Every team profile of `.people/`, kept in memory (see FolderStore in shared).
import {
  FolderStore,
  PEOPLE_DIR,
  type Person,
  type VaultAdapter,
  newPersonId,
  parsePerson,
  parsePersonPath,
  personPath,
  serializePerson
} from "@oddsidian/shared";

export type Adapter = VaultAdapter;

export class PeopleStore extends FolderStore<Person> {
  constructor(adapter: Adapter) {
    super(adapter, {
      dir: PEOPLE_DIR,
      keyOfPath: parsePersonPath,
      pathOf: personPath,
      keyOf: (p) => p.id,
      // The file name is the id: a copied file with a stale id inside still counts once.
      parse: (text, id) => {
        const p = parsePerson(text, id);
        return p ? { ...p, id } : null;
      },
      serialize: serializePerson
    });
  }

  /** Sorted by name. */
  all(): Person[] {
    return this.values().sort((a, b) => a.name.localeCompare(b.name));
  }

  newId(name: string): string {
    return newPersonId(name, (id) => this.has(id));
  }
}
