import {initializeApp, type FirebaseApp} from 'firebase/app';
import {
  GoogleAuthProvider,
  getAuth,
  signInWithPopup,
  signOut,
  type Auth,
} from 'firebase/auth';
import {
  doc,
  getDocFromServer,
  getFirestore,
  type Firestore,
} from 'firebase/firestore';

interface FirebaseAppletConfig {
  projectId: string;
  appId: string;
  apiKey: string;
  authDomain?: string;
  firestoreDatabaseId?: string;
  storageBucket?: string;
  messagingSenderId?: string;
  measurementId?: string;
}

const localConfigModules = import.meta.glob<Partial<FirebaseAppletConfig>>(
  '../firebase-applet-config.json',
  {eager: true, import: 'default'}
);
const localConfig = localConfigModules['../firebase-applet-config.json'] ?? {};

function pickStr(envVal: unknown, fileVal: unknown): string {
  if (typeof envVal === 'string' && envVal.trim().length > 0) return envVal.trim();
  if (typeof fileVal === 'string' && fileVal.trim().length > 0) return fileVal.trim();
  return '';
}

const resolvedApiKey = pickStr(import.meta.env.VITE_FIREBASE_API_KEY, localConfig.apiKey);
const resolvedProjectId = pickStr(import.meta.env.VITE_FIREBASE_PROJECT_ID, localConfig.projectId);
const resolvedAppId = pickStr(import.meta.env.VITE_FIREBASE_APP_ID, localConfig.appId);
const resolvedAuthDomain =
  pickStr(import.meta.env.VITE_FIREBASE_AUTH_DOMAIN, localConfig.authDomain) ||
  (resolvedProjectId ? `${resolvedProjectId}.firebaseapp.com` : '');
const resolvedDatabaseId = pickStr(
  import.meta.env.VITE_FIREBASE_FIRESTORE_DATABASE_ID,
  localConfig.firestoreDatabaseId
);
const resolvedStorageBucket = pickStr(
  import.meta.env.VITE_FIREBASE_STORAGE_BUCKET,
  localConfig.storageBucket
);
const resolvedMessagingSenderId = pickStr(
  import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID,
  localConfig.messagingSenderId
);
const resolvedMeasurementId = pickStr(
  import.meta.env.VITE_FIREBASE_MEASUREMENT_ID,
  localConfig.measurementId
);

export const isCloudConfigured = Boolean(
  resolvedApiKey && resolvedProjectId && resolvedAppId && resolvedDatabaseId
);

let app: FirebaseApp | null = null;
let firestoreInstance: Firestore | null = null;
let authInstance: Auth | null = null;

if (isCloudConfigured) {
  app = initializeApp({
    apiKey: resolvedApiKey,
    projectId: resolvedProjectId,
    appId: resolvedAppId,
    authDomain: resolvedAuthDomain || undefined,
    storageBucket: resolvedStorageBucket || undefined,
    messagingSenderId: resolvedMessagingSenderId || undefined,
    measurementId: resolvedMeasurementId || undefined,
  });
  firestoreInstance = getFirestore(app, resolvedDatabaseId);
  authInstance = getAuth(app);
}

export const db = firestoreInstance;
export const auth = authInstance;
export const googleProvider = new GoogleAuthProvider();
export const FIREBASE_PROJECT_ID = resolvedProjectId;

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
      userId: authInstance?.currentUser?.uid,
      email: authInstance?.currentUser?.email,
      emailVerified: authInstance?.currentUser?.emailVerified,
      isAnonymous: authInstance?.currentUser?.isAnonymous,
      tenantId: authInstance?.currentUser?.tenantId,
      providerInfo:
        authInstance?.currentUser?.providerData?.map((provider) => ({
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

export async function signInWithGooglePopup() {
  if (!authInstance) {
    throw new Error(
      'Configurazione Firebase Cloud mancante: imposta i GitHub Secrets VITE_FIREBASE_* o usa la Modalità Singolo Offline.'
    );
  }
  return signInWithPopup(authInstance, googleProvider);
}

export async function signOutFirebase() {
  if (!authInstance) return;
  return signOut(authInstance);
}

async function testConnection() {
  if (!firestoreInstance) return;
  try {
    await getDocFromServer(doc(firestoreInstance, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}

if (typeof window !== 'undefined' && isCloudConfigured) {
  void testConnection();
}
