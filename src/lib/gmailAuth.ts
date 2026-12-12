import {
  signInWithPopup,
  GoogleAuthProvider,
  onAuthStateChanged,
  User,
} from 'firebase/auth';
import { auth } from './firebase';

export const SCOPES = [
  'https://www.googleapis.com/auth/gmail.readonly',
  'https://www.googleapis.com/auth/gmail.send',
];

const provider = new GoogleAuthProvider();
SCOPES.forEach((scope) => provider.addScope(scope));
provider.setCustomParameters({
  prompt: 'select_account',
});

let isSigningIn = false;
// Strictly in-memory OAuth access token cache (never stored in localStorage/sessionStorage)
let cachedAccessToken: string | null = null;
let currentAuthUser: User | null = null;

type AuthListener = (state: { user: User | null; accessToken: string | null }) => void;
const listeners = new Set<AuthListener>();

function notifyListeners() {
  listeners.forEach((cb) => cb({ user: currentAuthUser, accessToken: cachedAccessToken }));
}

export const subscribeGmailAuth = (listener: AuthListener) => {
  listeners.add(listener);
  listener({ user: currentAuthUser, accessToken: cachedAccessToken });
  return () => {
    listeners.delete(listener);
  };
};

export const initGmailAuth = (
  onAuthSuccess?: (user: User, token: string) => void,
  onAuthFailure?: () => void
) => {
  return onAuthStateChanged(auth, (user: User | null) => {
    currentAuthUser = user;
    if (user) {
      if (cachedAccessToken) {
        onAuthSuccess?.(user, cachedAccessToken);
      } else if (!isSigningIn) {
        cachedAccessToken = null;
        onAuthFailure?.();
      }
    } else {
      cachedAccessToken = null;
      onAuthFailure?.();
    }
    notifyListeners();
  });
};

export const ACTIVE_WORKSPACE_STORAGE_KEY = 'active_workspace_id';

export function getActiveWorkspaceId(): string | null {
  try {
    const val = localStorage.getItem(ACTIVE_WORKSPACE_STORAGE_KEY);
    return val && val.trim() ? val.trim() : null;
  } catch {
    return null;
  }
}

export function setActiveWorkspaceId(workspaceId: string | null): void {
  try {
    if (workspaceId && workspaceId.trim()) {
      localStorage.setItem(ACTIVE_WORKSPACE_STORAGE_KEY, workspaceId.trim());
    } else {
      localStorage.removeItem(ACTIVE_WORKSPACE_STORAGE_KEY);
    }
  } catch {
    // Ignore storage errors
  }
}

export const googleGmailSignIn = async (): Promise<{ user: User; accessToken: string } | null> => {
  try {
    isSigningIn = true;
    const result = await signInWithPopup(auth, provider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    if (!credential?.accessToken) {
      throw new Error('Google sign-in completed, but Gmail permission token was not granted.');
    }

    cachedAccessToken = credential.accessToken;
    currentAuthUser = result.user;
    notifyListeners();
    if (result.user.email) {
      void syncOAuthConnectionMetadata(result.user.email);
    }
    return { user: result.user, accessToken: cachedAccessToken };
  } finally {
    isSigningIn = false;
  }
};

export const getGmailAccessToken = async (): Promise<string | null> => {
  return cachedAccessToken;
};

export const getFirebaseIdToken = async (forceRefresh = false): Promise<string | null> => {
  const user = auth.currentUser;
  if (!user) return null;
  try {
    return await user.getIdToken(forceRefresh);
  } catch {
    return null;
  }
};

export const getAuthBearerToken = async (): Promise<string | null> => {
  const idToken = await getFirebaseIdToken();
  if (idToken) return idToken;
  return cachedAccessToken;
};

export const getApiAuthHeaders = async (
  extraHeaders: Record<string, string> = {}
): Promise<Record<string, string>> => {
  const token = await getAuthBearerToken();
  const wsId = getActiveWorkspaceId();
  return {
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...(wsId ? { 'X-Workspace-Id': wsId } : {}),
    ...extraHeaders,
  };
};

export const syncOAuthConnectionMetadata = async (email: string): Promise<void> => {
  try {
    const idToken = await getFirebaseIdToken();
    const token = idToken || cachedAccessToken;
    if (!token || !email.trim()) return;
    await fetch('/api/oauth/status', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        connectedEmail: email.trim(),
        scopes: SCOPES,
      }),
    });
  } catch {
    // Non-blocking metadata sync
  }
};

export const getGmailAuthUser = (): User | null => {
  return currentAuthUser || auth.currentUser;
};

export const clearGmailAccessToken = () => {
  cachedAccessToken = null;
  notifyListeners();
};

export const logoutGmail = async () => {
  await auth.signOut();
  cachedAccessToken = null;
  currentAuthUser = null;
  notifyListeners();
};
