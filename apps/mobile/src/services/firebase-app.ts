export type FirebaseAppOptions = {
  apiKey: string;
  authDomain: string;
  projectId: string;
  appId: string;
};

export type FirebaseApp = {
  options: FirebaseAppOptions;
};

const config: FirebaseAppOptions = {
  apiKey: process.env.EXPO_PUBLIC_FIREBASE_API_KEY || '',
  authDomain: process.env.EXPO_PUBLIC_FIREBASE_AUTH_DOMAIN || '',
  projectId: process.env.EXPO_PUBLIC_FIREBASE_PROJECT_ID || '',
  appId: process.env.EXPO_PUBLIC_FIREBASE_APP_ID || '',
};

export const firebaseApp: FirebaseApp | null =
  config.apiKey && config.projectId && config.appId ? { options: config } : null;
