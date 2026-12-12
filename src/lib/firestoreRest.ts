import crypto from "crypto";
import firebaseConfig from "../../firebase-applet-config.json";

export interface FirestoreRestConfig {
  projectId: string;
  databaseId: string;
}

export function getFirestoreRestConfig(override?: Partial<FirestoreRestConfig>): FirestoreRestConfig | null {
  const projectId = (override?.projectId ?? firebaseConfig.projectId ?? "").trim();
  const databaseId = (override?.databaseId ?? firebaseConfig.firestoreDatabaseId ?? "").trim();
  if (!projectId || projectId === "remixed-project-id" || !databaseId || databaseId === "remixed-firestore-database-id") {
    return null;
  }
  return { projectId, databaseId };
}

export function safeFirestoreDocId(raw: string): string {
  return crypto.createHash("sha256").update(raw.trim().toLowerCase()).digest("hex").slice(0, 64);
}

type FsValue =
  | { stringValue: string }
  | { integerValue: string }
  | { doubleValue: number }
  | { booleanValue: boolean }
  | { timestampValue: string }
  | { nullValue: null }
  | { arrayValue: { values?: FsValue[] } }
  | { mapValue: { fields?: Record<string, FsValue> } };

export function toFsValue(val: unknown): FsValue {
  if (val === null || val === undefined) return { nullValue: null };
  if (typeof val === "string") return { stringValue: val };
  if (typeof val === "boolean") return { booleanValue: val };
  if (typeof val === "number") {
    if (Number.isInteger(val)) return { integerValue: String(val) };
    return { doubleValue: val };
  }
  if (Array.isArray(val)) {
    return { arrayValue: { values: val.map((v) => toFsValue(v)) } };
  }
  if (typeof val === "object") {
    const fields: Record<string, FsValue> = {};
    for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
      if (v !== undefined) fields[k] = toFsValue(v);
    }
    return { mapValue: { fields } };
  }
  return { stringValue: String(val) };
}

export function fromFsValue(val: FsValue | undefined): any {
  if (!val) return undefined;
  if ("stringValue" in val) return val.stringValue;
  if ("integerValue" in val) return Number(val.integerValue);
  if ("doubleValue" in val) return Number(val.doubleValue);
  if ("booleanValue" in val) return Boolean(val.booleanValue);
  if ("timestampValue" in val) return val.timestampValue;
  if ("nullValue" in val) return null;
  if ("arrayValue" in val) {
    return (val.arrayValue.values || []).map((v) => fromFsValue(v));
  }
  if ("mapValue" in val) {
    const out: Record<string, any> = {};
    for (const [k, v] of Object.entries(val.mapValue.fields || {})) {
      out[k] = fromFsValue(v);
    }
    return out;
  }
  return undefined;
}

export function decodeFsDocument(doc: { name: string; fields?: Record<string, FsValue>; updateTime?: string }): {
  id: string;
  updateTime?: string;
  data: Record<string, any>;
} {
  const id = doc.name.split("/").pop() || "";
  const data: Record<string, any> = {};
  for (const [k, v] of Object.entries(doc.fields || {})) {
    data[k] = fromFsValue(v);
  }
  return { id, updateTime: doc.updateTime, data };
}

export class FirestoreRestClient {
  private readonly baseDocsPath: string;
  private readonly baseRootUrl: string;

  constructor(cfg: FirestoreRestConfig) {
    this.baseDocsPath = `projects/${cfg.projectId}/databases/${cfg.databaseId}/documents`;
    this.baseRootUrl = `https://firestore.googleapis.com/v1/${this.baseDocsPath}`;
  }

  async getDoc(relPath: string, idToken: string): Promise<{ exists: boolean; updateTime?: string; data?: Record<string, any> }> {
    const res = await fetch(`${this.baseRootUrl}/${relPath}`, {
      method: "GET",
      headers: { Authorization: `Bearer ${idToken}` },
    });
    if (res.status === 404) return { exists: false };
    if (!res.ok) {
      const txt = await res.text().catch(() => "");
      throw new Error(`Firestore GET ${relPath} failed (${res.status}): ${txt}`);
    }
    const json: any = await res.json();
    const decoded = decodeFsDocument(json);
    return { exists: true, updateTime: decoded.updateTime, data: decoded.data };
  }

  async listDocs(relCollectionPath: string, idToken: string, pageSize = 200): Promise<Array<{ id: string; data: Record<string, any> }>> {
    const res = await fetch(`${this.baseRootUrl}/${relCollectionPath}?pageSize=${pageSize}`, {
      method: "GET",
      headers: { Authorization: `Bearer ${idToken}` },
    });
    if (res.status === 404) return [];
    if (!res.ok) {
      const txt = await res.text().catch(() => "");
      throw new Error(`Firestore LIST ${relCollectionPath} failed (${res.status}): ${txt}`);
    }
    const json: any = await res.json();
    const docs: any[] = Array.isArray(json.documents) ? json.documents : [];
    return docs.map((d) => {
      const decoded = decodeFsDocument(d);
      return { id: decoded.id, data: decoded.data };
    });
  }

  async runQuery(
    collectionId: string,
    filters: Array<{ fieldPath: string; op: "EQUAL" | "IN"; value: string | number | boolean }>,
    idToken: string,
    limitCount = 100
  ): Promise<Array<{ id: string; data: Record<string, any> }>> {
    const queryUrl = `https://firestore.googleapis.com/v1/${this.baseDocsPath}:runQuery`;
    const structuredQuery: Record<string, any> = {
      from: [{ collectionId }],
      limit: limitCount,
    };
    if (filters.length === 1) {
      structuredQuery.where = {
        fieldFilter: {
          field: { fieldPath: filters[0].fieldPath },
          op: filters[0].op,
          value: toFsValue(filters[0].value),
        },
      };
    } else if (filters.length > 1) {
      structuredQuery.where = {
        compositeFilter: {
          op: "AND",
          filters: filters.map((f) => ({
            fieldFilter: {
              field: { fieldPath: f.fieldPath },
              op: f.op,
              value: toFsValue(f.value),
            },
          })),
        },
      };
    }

    const res = await fetch(queryUrl, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${idToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ structuredQuery }),
    });
    if (res.status === 404) return [];
    if (!res.ok) {
      const txt = await res.text().catch(() => "");
      throw new Error(`Firestore RUN_QUERY ${collectionId} failed (${res.status}): ${txt}`);
    }
    const rows: any[] = await res.json();
    const out: Array<{ id: string; data: Record<string, any> }> = [];
    for (const row of rows) {
      if (row?.document) {
        const decoded = decodeFsDocument(row.document);
        out.push({ id: decoded.id, data: decoded.data });
      }
    }
    return out;
  }

  async commitWrites(
    writes: Array<Record<string, any>>,
    idToken: string
  ): Promise<{ ok: boolean; status: number; error?: string }> {
    if (writes.length === 0) return { ok: true, status: 200 };
    const commitUrl = `https://firestore.googleapis.com/v1/${this.baseDocsPath}:commit`;
    const res = await fetch(commitUrl, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${idToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ writes }),
    });
    if (!res.ok) {
      const txt = await res.text().catch(() => "");
      return { ok: false, status: res.status, error: txt };
    }
    return { ok: true, status: 200 };
  }

  buildUpsertWrite(
    relPath: string,
    fields: Record<string, unknown>,
    options: {
      isCreate?: boolean;
      currentDocument?: { exists?: boolean; updateTime?: string };
      preserveCreatedAt?: boolean;
    } = {}
  ): Record<string, any> {
    const encodedFields: Record<string, FsValue> = {};
    for (const [k, v] of Object.entries(fields)) {
      if (v !== undefined) encodedFields[k] = toFsValue(v);
    }

    const fieldTransforms: Array<{ fieldPath: string; setToServerValue: "REQUEST_TIME" }> = [
      { fieldPath: "updatedAt", setToServerValue: "REQUEST_TIME" },
    ];
    if (options.isCreate || !options.preserveCreatedAt) {
      fieldTransforms.push({ fieldPath: "createdAt", setToServerValue: "REQUEST_TIME" });
    }

    const write: Record<string, any> = {
      update: {
        name: `${this.baseDocsPath}/${relPath}`,
        fields: encodedFields,
      },
      updateTransforms: fieldTransforms,
    };

    if (!options.isCreate && options.preserveCreatedAt) {
      write.updateMask = {
        fieldPaths: Object.keys(encodedFields).filter((k) => k !== "createdAt"),
      };
    }

    if (options.currentDocument) {
      write.currentDocument = options.currentDocument;
    }

    return write;
  }

  buildPatchWrite(
    relPath: string,
    patchFields: Record<string, unknown>,
    currentDocument?: { exists?: boolean; updateTime?: string }
  ): Record<string, any> {
    const encodedFields: Record<string, FsValue> = {};
    for (const [k, v] of Object.entries(patchFields)) {
      if (v !== undefined) encodedFields[k] = toFsValue(v);
    }

    return {
      update: {
        name: `${this.baseDocsPath}/${relPath}`,
        fields: encodedFields,
      },
      updateMask: {
        fieldPaths: Object.keys(encodedFields),
      },
      updateTransforms: [{ fieldPath: "updatedAt", setToServerValue: "REQUEST_TIME" }],
      ...(currentDocument ? { currentDocument } : {}),
    };
  }

  buildDeleteWrite(
    relPath: string,
    currentDocument?: { exists?: boolean; updateTime?: string }
  ): Record<string, any> {
    return {
      delete: `${this.baseDocsPath}/${relPath}`,
      ...(currentDocument ? { currentDocument } : {}),
    };
  }
}
