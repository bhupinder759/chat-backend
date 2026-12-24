import { applicationDefault, initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { config } from './config.js';

// The Admin SDK reads FIRESTORE_EMULATOR_HOST itself; the emulator needs no credentials.
const app = initializeApp(
  config.FIRESTORE_EMULATOR_HOST
    ? { projectId: config.FIREBASE_PROJECT_ID }
    : { projectId: config.FIREBASE_PROJECT_ID, credential: applicationDefault() },
);

export const firestore = getFirestore(app);
