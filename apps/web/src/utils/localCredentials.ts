export interface LocalCredential {
  website: string;
  username: string;
  password: string;
  notes: string;
}

const credentialKey = (id: string) => `anything_local_credential_${id}`;

export function readLocalCredential(id: string): LocalCredential | null {
  try {
    const raw = localStorage.getItem(credentialKey(id));
    if (!raw) return null;
    const value = JSON.parse(raw) as Partial<LocalCredential>;
    if (typeof value.website !== 'string' || typeof value.password !== 'string') return null;

    return {
      website: value.website,
      username: typeof value.username === 'string' ? value.username : '',
      password: value.password,
      notes: typeof value.notes === 'string' ? value.notes : '',
    };
  } catch {
    return null;
  }
}

export function saveLocalCredential(id: string, record: LocalCredential): boolean {
  try {
    localStorage.setItem(credentialKey(id), JSON.stringify(record));
    return true;
  } catch {
    return false;
  }
}

export function deleteLocalCredential(id: string): void {
  try {
    localStorage.removeItem(credentialKey(id));
  } catch {
    /* Ignore storage errors when cleaning up credentials. */
  }
}
