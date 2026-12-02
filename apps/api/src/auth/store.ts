import { rollbackClient } from '../common/transaction';
import { Injectable, OnModuleDestroy, UnauthorizedException } from '@nestjs/common';
import { createHash, randomBytes } from 'node:crypto';
import { createDatabasePool } from '../common/database';

export const secret = () => randomBytes(32).toString('base64url');
export const hash = (value: string) => createHash('sha256').update(value).digest('hex');

@Injectable()
export class AuthStore implements OnModuleDestroy {
  protected readonly database = createDatabasePool();

  async onModuleDestroy() {
    await this.database.end();
  }

  async saveAttempt(state: string, verifier: string, returnTo: string) {
    await this.database.query(
      `INSERT INTO oauth_attempts (state_hash, verifier_hash, return_to, expires_at)
       VALUES ($1, $2, $3, now() + interval '10 minutes')`,
      [hash(state), hash(verifier), returnTo],
    );
  }

  async consumeAttempt(state: string, verifier: string): Promise<string | undefined> {
    const result = await this.database.query<{ return_to: string }>(
      `DELETE FROM oauth_attempts
       WHERE state_hash = $1 AND verifier_hash = $2 AND expires_at > now()
       RETURNING return_to`,
      [hash(state), hash(verifier)],
    );
    return result.rows[0]?.return_to;
  }

  async createSession(kakaoId: string, previousToken: string) {
    const token = secret();
    await this.database.query(
      `WITH account AS (
         INSERT INTO app_users (kakao_id) VALUES ($1)
         ON CONFLICT (kakao_id) DO UPDATE SET kakao_id = EXCLUDED.kakao_id
         RETURNING id
       ), retired AS (
         DELETE FROM auth_sessions WHERE token_hash = $2
       )
       INSERT INTO auth_sessions (token_hash, user_id, csrf_token, expires_at)
       SELECT $3, id, $4, now() + interval '7 days' FROM account`,
      [kakaoId, hash(previousToken), hash(token), secret()],
    );
    return token;
  }

  async session(token: string) {
    const result = await this.database.query<{
      userId: string;
      csrfToken: string;
      expiresAt: Date;
    }>(
      `SELECT user_id AS "userId", csrf_token AS "csrfToken", expires_at AS "expiresAt"
       FROM auth_sessions WHERE token_hash = $1 AND expires_at > now()`,
      [hash(token)],
    );
    return result.rows[0];
  }

  async logout(token: string) {
    await this.database.query('DELETE FROM auth_sessions WHERE token_hash = $1', [hash(token)]);
  }

  async deletePersonalData(userId: string, account: boolean) {
    const client = await this.database.connect();
    let connectionError: Error | undefined;
    try {
      await client.query('BEGIN');
      const user = await client.query('SELECT id FROM app_users WHERE id = $1 FOR UPDATE', [userId]);
      if (!user.rows.length) throw new UnauthorizedException('로그인이 필요합니다.');
      await client.query('DELETE FROM student_course_records WHERE user_id = $1', [userId]);
      await client.query('DELETE FROM academic_imports WHERE user_id = $1', [userId]);
      await client.query('DELETE FROM student_language_scores WHERE user_id = $1', [userId]);
      await client.query('DELETE FROM student_profiles WHERE user_id = $1', [userId]);
      if (account) {
        await client.query('DELETE FROM app_users WHERE id = $1', [userId]);
      } else {
        await client.query('UPDATE app_users SET student_data_version = student_data_version + 1 WHERE id = $1', [userId]);
      }
      await client.query('COMMIT');
    } catch (error) {
      connectionError = await rollbackClient(client);
      throw error;
    } finally {
      client.release(connectionError);
    }
  }

}
