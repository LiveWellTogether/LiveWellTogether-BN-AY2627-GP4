import { Inject, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { cert, getApps, initializeApp, type App } from 'firebase-admin/app';
import { getAuth, type DecodedIdToken } from 'firebase-admin/auth';

/** Wrapper around Firebase Admin: checks sign-in tokens and creates password-reset links. */
@Injectable()
export class FirebaseService {
  private readonly app: App;

  constructor(@Inject(ConfigService) config: ConfigService) {
    const projectId = config.getOrThrow<string>('FIREBASE_PROJECT_ID');
    const clientEmail = config.getOrThrow<string>('FIREBASE_CLIENT_EMAIL');
    // The private key is stored in .env with real or escaped new lines.
    const privateKey = config.getOrThrow<string>('FIREBASE_PRIVATE_KEY').replace(/\\n/g, '\n');
    this.app = getApps()[0] ?? initializeApp({ credential: cert({ projectId, clientEmail, privateKey }) });
  }

  /** Throws if the token is not a valid Firebase ID token. */
  verifyIdToken(idToken: string): Promise<DecodedIdToken> {
    return getAuth(this.app).verifyIdToken(idToken, true);
  }

  /** Returns the Firebase reset link, or null when no account exists for the email. */
  async passwordResetLink(email: string): Promise<string | null> {
    try {
      return await getAuth(this.app).generatePasswordResetLink(email);
    } catch (error) {
      const code = (error as { code?: string }).code;
      if (code === 'auth/user-not-found' || code === 'auth/email-not-found') return null;
      throw error;
    }
  }

  /** Firebase uid for an email, or null when there is no such account. */
  async uidForEmail(email: string): Promise<string | null> {
    try {
      return (await getAuth(this.app).getUserByEmail(email)).uid;
    } catch (error) {
      if ((error as { code?: string }).code === 'auth/user-not-found') return null;
      throw error;
    }
  }

  async deleteUser(firebaseUid: string): Promise<void> {
    await getAuth(this.app).deleteUser(firebaseUid);
  }
}
