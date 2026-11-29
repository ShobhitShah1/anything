export type FirestoreValue =
  | { nullValue: null }
  | { booleanValue: boolean }
  | { integerValue: string }
  | { doubleValue: number }
  | { stringValue: string }
  | { timestampValue: string }
  | { arrayValue: { values?: FirestoreValue[] } }
  | { mapValue: { fields?: Record<string, FirestoreValue> } };

export type FirestoreDocument = {
  name?: string;
  fields?: Record<string, FirestoreValue>;
};

export function encodeFirestoreValue(value: unknown): FirestoreValue | undefined {
  if (value === undefined) return undefined;
  if (value === null) return { nullValue: null };
  if (typeof value === 'boolean') return { booleanValue: value };
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) return { nullValue: null };

    return Number.isInteger(value) && Number.isSafeInteger(value)
      ? { integerValue: String(value) }
      : { doubleValue: value };
  }
  if (typeof value === 'string') return { stringValue: value };
  if (Array.isArray(value)) {
    const values: FirestoreValue[] = [];

    for (const item of value) {
      const encoded = encodeFirestoreValue(item);

      if (encoded !== undefined) values.push(encoded);
    }

    return { arrayValue: { values } };
  }
  if (typeof value === 'object') {
    return { mapValue: { fields: encodeFirestoreFields(value as Record<string, unknown>) } };
  }

  return undefined;
}

export function encodeFirestoreFields(
  record: Record<string, unknown>,
): Record<string, FirestoreValue> {
  const fields: Record<string, FirestoreValue> = {};

  for (const [key, value] of Object.entries(record)) {
    const encoded = encodeFirestoreValue(value);

    if (encoded !== undefined) fields[key] = encoded;
  }

  return fields;
}

export function decodeFirestoreValue(value: FirestoreValue | undefined): unknown {
  if (!value || typeof value !== 'object') return undefined;
  if ('nullValue' in value) return null;
  if ('booleanValue' in value) return value.booleanValue;
  if ('integerValue' in value) return Number(value.integerValue);
  if ('doubleValue' in value) return value.doubleValue;
  if ('stringValue' in value) return value.stringValue;
  if ('timestampValue' in value) return value.timestampValue;
  if ('arrayValue' in value) return (value.arrayValue.values || []).map(decodeFirestoreValue);
  if ('mapValue' in value) return decodeFirestoreFields(value.mapValue.fields || {});

  return undefined;
}

export function decodeFirestoreFields(
  fields: Record<string, FirestoreValue> | undefined,
): Record<string, unknown> {
  const result: Record<string, unknown> = {};

  if (!fields) return result;
  for (const [key, value] of Object.entries(fields)) {
    const decoded = decodeFirestoreValue(value);

    if (decoded !== undefined) result[key] = decoded;
  }

  return result;
}

export function firestoreDocumentPath(projectId: string, uid: string, documentId: string): string {
  return `projects/${projectId}/databases/(default)/documents/users/${uid}/collection/${documentId}`;
}
