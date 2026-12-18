import { pool } from '../../config/database';
import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import type {
  AuthenticationCreds,
  AuthenticationState,
  SignalDataSet,
  SignalDataTypeMap,
} from '@whiskeysockets/baileys';

export interface BaileysAuthHelpers {
  initAuthCreds: () => AuthenticationCreds;
  BufferJSON: {
    replacer: (k: unknown, value: unknown) => unknown;
    reviver: (_: unknown, value: unknown) => unknown;
  };
  proto: typeof import('@whiskeysockets/baileys').proto;
}

const accountLockChains = new Map<string, Promise<unknown>>();
const ENCRYPTED_PREFIX = 'waenc:v1:';

function encryptionKey(): Buffer {
  const secret = process.env.WA_AUTH_ENCRYPTION_KEY || process.env.JWT_SECRET;
  if (!secret) throw new Error('WA_AUTH_ENCRYPTION_KEY atau JWT_SECRET diperlukan untuk menyimpan sesi WhatsApp.');
  return createHash('sha256').update(secret).digest();
}

function encryptAuthState(value: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', encryptionKey(), iv);
  const encrypted = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()]);
  return `${ENCRYPTED_PREFIX}${iv.toString('base64')}:${cipher.getAuthTag().toString('base64')}:${encrypted.toString('base64')}`;
}

function decryptAuthState(value: string): string {
  if (!value.startsWith(ENCRYPTED_PREFIX)) return value;
  const [ivText, tagText, encryptedText] = value.slice(ENCRYPTED_PREFIX.length).split(':');
  const decipher = createDecipheriv('aes-256-gcm', encryptionKey(), Buffer.from(ivText, 'base64'));
  decipher.setAuthTag(Buffer.from(tagText, 'base64'));
  return Buffer.concat([decipher.update(Buffer.from(encryptedText, 'base64')), decipher.final()]).toString('utf8');
}

function serializeAuthState(value: unknown, replacer: BaileysAuthHelpers['BufferJSON']['replacer']): string {
  return encryptAuthState(JSON.stringify(value, replacer));
}

function runSerialized<T>(accountId: string, task: () => Promise<T>): Promise<T> {
  const prev = accountLockChains.get(accountId) || Promise.resolve();
  const next = prev.then(task, task);
  const guard = next.catch(() => {});
  accountLockChains.set(accountId, guard);
  guard.finally(() => {
    if (accountLockChains.get(accountId) === guard) {
      accountLockChains.delete(accountId);
    }
  });
  return next;
}

function makeKeyId(type: string, id: string): string {
  return `${type}::${id}`;
}

export async function clearPgAuthState(accountId: string): Promise<void> {
  await runSerialized(accountId, async () => {
    await pool.query(`DELETE FROM wa_auth_states WHERE account_id = $1`, [accountId]);
  });
}

export async function usePgAuthState(
  accountId: string,
  helpers: BaileysAuthHelpers
): Promise<{ state: AuthenticationState; saveCreds: () => Promise<void> }> {
  const { initAuthCreds, BufferJSON, proto } = helpers;

  const readSingle = async <T>(keyId: string): Promise<T | null> => {
    const res = await pool.query(
      `SELECT data_json FROM wa_auth_states WHERE account_id = $1 AND key_id = $2`,
      [accountId, keyId]
    );
    if (res.rows.length === 0) return null;
    try {
      const parsed = JSON.parse(decryptAuthState(res.rows[0].data_json), BufferJSON.reviver) as T;
      if (!res.rows[0].data_json.startsWith(ENCRYPTED_PREFIX)) {
        await pool.query('UPDATE wa_auth_states SET data_json = $3, updated_at = NOW() WHERE account_id = $1 AND key_id = $2', [accountId, keyId, serializeAuthState(parsed, BufferJSON.replacer)]);
      }
      return parsed;
    } catch {
      return null;
    }
  };

  const creds: AuthenticationCreds =
    (await readSingle<AuthenticationCreds>('creds')) || initAuthCreds();

  const saveCreds = async (): Promise<void> => {
    await runSerialized(accountId, async () => {
      const json = serializeAuthState(creds, BufferJSON.replacer);
      await pool.query(
        `INSERT INTO wa_auth_states (account_id, key_id, data_json, updated_at)
         VALUES ($1, 'creds', $2, NOW())
         ON CONFLICT (account_id, key_id)
         DO UPDATE SET data_json = EXCLUDED.data_json, updated_at = NOW()`,
        [accountId, json]
      );
    });
  };

  const state: AuthenticationState = {
    creds,
    keys: {
      get: async <T extends keyof SignalDataTypeMap>(type: T, ids: string[]) => {
        const result: { [id: string]: SignalDataTypeMap[T] } = {};
        if (!ids || ids.length === 0) return result;

        const keyIds = ids.map((id) => makeKeyId(type, id));
        const res = await pool.query(
          `SELECT key_id, data_json
           FROM wa_auth_states
           WHERE account_id = $1 AND key_id = ANY($2::text[])`,
          [accountId, keyIds]
        );

        const rowMap = new Map<string, string>();
        for (const row of res.rows) {
          rowMap.set(row.key_id, row.data_json);
        }

        for (const id of ids) {
          const raw = rowMap.get(makeKeyId(type, id));
          if (!raw) continue;
          try {
          let parsed = JSON.parse(decryptAuthState(raw), BufferJSON.reviver);
            if (type === 'app-state-sync-key' && parsed) {
              parsed = proto.Message.AppStateSyncKeyData.fromObject(parsed);
            }
            if (parsed !== null && parsed !== undefined) {
              result[id] = parsed;
            }
          } catch {
            // Skip malformed historical entry cleanly
          }
        }
        return result;
      },
      set: async (data: SignalDataSet) => {
        await runSerialized(accountId, async () => {
          const upserts: Array<{ keyId: string; json: string }> = [];
          const deletes: string[] = [];

          for (const category of Object.keys(data) as Array<keyof SignalDataTypeMap>) {
            const entries = data[category];
            if (!entries) continue;
            for (const id of Object.keys(entries)) {
              const value = entries[id];
              const keyId = makeKeyId(category, id);
              if (value === null || value === undefined) {
                deletes.push(keyId);
              } else {
                upserts.push({
                  keyId,
            json: serializeAuthState(value, BufferJSON.replacer),
                });
              }
            }
          }

          if (upserts.length === 0 && deletes.length === 0) return;

          const client = await pool.connect();
          try {
            await client.query('BEGIN');
            if (deletes.length > 0) {
              await client.query(
                `DELETE FROM wa_auth_states WHERE account_id = $1 AND key_id = ANY($2::text[])`,
                [accountId, deletes]
              );
            }
            for (const item of upserts) {
              await client.query(
                `INSERT INTO wa_auth_states (account_id, key_id, data_json, updated_at)
                 VALUES ($1, $2, $3, NOW())
                 ON CONFLICT (account_id, key_id)
                 DO UPDATE SET data_json = EXCLUDED.data_json, updated_at = NOW()`,
                [accountId, item.keyId, item.json]
              );
            }
            await client.query('COMMIT');
          } catch (err) {
            await client.query('ROLLBACK').catch(() => {});
            throw err;
          } finally {
            client.release();
          }
        });
      },
    },
  };

  return { state, saveCreds };
}
