import { initializeApp, getApps, getApp } from 'firebase/app';
import { getAuth, GoogleAuthProvider } from 'firebase/auth';
import {
  getFirestore,
  doc,
  getDoc,
  getDocFromServer,
  collection,
  getDocs,
  setDoc,
  updateDoc,
  deleteDoc,
  query,
  where,
  limit,
  serverTimestamp,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';

const app = getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);

export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);
export const googleAuthProvider = new GoogleAuthProvider();

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

let connectionTested = false;
export async function testConnection(): Promise<void> {
  if (connectionTested || typeof window === 'undefined') return;
  connectionTested = true;
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration (client is offline).');
    }
  }
}

if (typeof window !== 'undefined') {
  void testConnection();
}

export async function safeDocIdClient(raw: string): Promise<string> {
  const normalized = raw.trim().toLowerCase();
  const data = new TextEncoder().encode(normalized);
  const hashBuf = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(hashBuf))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')
    .slice(0, 64);
}

export interface FirestoreProspectRecord {
  id: string;
  email: string;
  contactName?: string;
  company: string;
  industry?: string;
  status: 'PENDING' | 'STAGED' | 'SENT' | 'FAILED' | 'RECOVERED';
  generatedSubject?: string;
  generatedBody?: string;
  needsClarification?: boolean;
}

export async function loadUserProspectsFromFirestore(uid: string): Promise<FirestoreProspectRecord[]> {
  if (!uid || !auth.currentUser || auth.currentUser.uid !== uid) return [];
  const pathStr = `users/${uid}/prospects`;
  try {
    const q = query(collection(db, pathStr), where('userId', '==', uid), limit(200));
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        email: String(data.email || ''),
        contactName: data.contactName ? String(data.contactName) : undefined,
        company: String(data.company || ''),
        industry: data.industry ? String(data.industry) : undefined,
        status: (data.status as FirestoreProspectRecord['status']) || 'PENDING',
        generatedSubject: data.generatedSubject ? String(data.generatedSubject) : undefined,
        generatedBody: data.generatedBody ? String(data.generatedBody) : undefined,
        needsClarification: Boolean(data.needsClarification),
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, pathStr);
  }
}

export async function saveUserProspectToFirestore(
  uid: string,
  prospect: FirestoreProspectRecord
): Promise<void> {
  if (!uid || !auth.currentUser || auth.currentUser.uid !== uid) return;
  const safeId = prospect.id.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 128) || 'prospect';
  const docPath = `users/${uid}/prospects/${safeId}`;
  const docRef = doc(db, 'users', uid, 'prospects', safeId);
  const mutableFields: Record<string, unknown> = {
    email: (prospect.email || '').slice(0, 320),
    company: (prospect.company || 'Unknown').slice(0, 200),
    status: prospect.status,
    needsClarification: Boolean(prospect.needsClarification),
    updatedAt: serverTimestamp(),
  };
  if (prospect.contactName) mutableFields.contactName = prospect.contactName.slice(0, 200);
  if (prospect.industry) mutableFields.industry = prospect.industry.slice(0, 120);
  if (prospect.generatedSubject) mutableFields.generatedSubject = prospect.generatedSubject.slice(0, 200);
  if (prospect.generatedBody) mutableFields.generatedBody = prospect.generatedBody.slice(0, 12000);

  try {
    const existing = await getDoc(docRef);
    if (existing.exists()) {
      await updateDoc(docRef, mutableFields);
    } else {
      await setDoc(docRef, {
        userId: uid,
        ...mutableFields,
        createdAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, docPath);
  }
}

export async function deleteUserProspectFromFirestore(uid: string, id: string): Promise<void> {
  if (!uid || !auth.currentUser || auth.currentUser.uid !== uid) return;
  const safeId = id.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 128);
  if (!safeId) return;
  const docPath = `users/${uid}/prospects/${safeId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'prospects', safeId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, docPath);
  }
}
