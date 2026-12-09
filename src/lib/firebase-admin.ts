import { applicationDefault, initializeApp, getApps, cert } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { getDatabase } from 'firebase-admin/database';

const serviceAccount = process.env.FIREBASE_SERVICE_ACCOUNT
    ? JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT)
    : undefined;

if (!getApps().length) {
    initializeApp({
        credential: serviceAccount ? cert(serviceAccount) : applicationDefault(),
        databaseURL: 'https://weave-travel-default-rtdb.asia-southeast1.firebasedatabase.app'
    });
}

const adminDb = getFirestore();
const adminRtdb = getDatabase();

export { adminDb, adminRtdb };
