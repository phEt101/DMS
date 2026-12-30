import type { ResultSetHeader, RowDataPacket } from 'mysql2/promise'
import { db } from '../../config/database.js'

interface LoginStateRow extends RowDataPacket {
  id: number
  nonceHash: string
  lineUserId: string | null
  dmsUserId: number | null
  expiresAt: Date
  consumedAt: Date | null
}

export async function createLoginState(input: {
  stateHash: string
  nonceHash: string
  expiresAt: Date
}): Promise<void> {
  await db.execute(
    `INSERT INTO line_login_states (state_hash, nonce_hash, expires_at)
     VALUES (?, ?, ?)`,
    [input.stateHash, input.nonceHash, input.expiresAt],
  )
}

export async function findLoginState(stateHash: string): Promise<LoginStateRow | null> {
  const [rows] = await db.execute<LoginStateRow[]>(
    `SELECT id, nonce_hash AS nonceHash, line_user_id AS lineUserId, dms_user_id AS dmsUserId,
            expires_at AS expiresAt, consumed_at AS consumedAt
       FROM line_login_states
      WHERE state_hash = ?
      LIMIT 1`,
    [stateHash],
  )
  return rows[0] ?? null
}

export async function attachLoginIdentity(stateHash: string, lineUserId: string): Promise<boolean> {
  const [result] = await db.execute<ResultSetHeader>(
    `UPDATE line_login_states
        SET line_user_id = ?
      WHERE state_hash = ?
        AND line_user_id IS NULL
        AND consumed_at IS NULL
        AND expires_at > CURRENT_TIMESTAMP`,
    [lineUserId, stateHash],
  )
  return result.affectedRows === 1
}

export async function findLinkedDmsUserId(lineUserId: string): Promise<number | null> {
  const [rows] = await db.execute<(RowDataPacket & { userId: number })[]>(
    `SELECT id AS userId
       FROM users
      WHERE line_account_id = ?
        AND deleted_at IS NULL
      LIMIT 1`,
    [lineUserId],
  )
  return rows[0] ? Number(rows[0].userId) : null
}

/**
 * Consume the OAuth state and bind the verified LINE UID to the DMS user.
 * A user can replace their previous UID, but a UID can belong to only one user.
 */
export async function completeLoginState(input: {
  stateHash: string
  dmsUserId: number
  lineUserId: string
}): Promise<'linked' | 'invalid' | 'conflict'> {
  const connection = await db.getConnection()
  try {
    await connection.beginTransaction()
    const [states] = await connection.execute<LoginStateRow[]>(
      `SELECT id, nonce_hash AS nonceHash, line_user_id AS lineUserId, dms_user_id AS dmsUserId,
              expires_at AS expiresAt, consumed_at AS consumedAt
         FROM line_login_states
        WHERE state_hash = ?
        LIMIT 1
        FOR UPDATE`,
      [input.stateHash],
    )
    const state = states[0]
    if (!state || state.lineUserId !== input.lineUserId || state.consumedAt
      || new Date(state.expiresAt).getTime() <= Date.now()) {
      await connection.rollback()
      return 'invalid'
    }

    const [owners] = await connection.execute<(RowDataPacket & { userId: number })[]>(
      `SELECT id AS userId
         FROM users
        WHERE line_account_id = ?
          AND id <> ?
          AND deleted_at IS NULL
        LIMIT 1
        FOR UPDATE`,
      [input.lineUserId, input.dmsUserId],
    )
    if (owners.length > 0) {
      await connection.rollback()
      return 'conflict'
    }

    const [updated] = await connection.execute<ResultSetHeader>(
      `UPDATE users
          SET line_account_id = ?
        WHERE id = ?
          AND deleted_at IS NULL`,
      [input.lineUserId, input.dmsUserId],
    )
    if (updated.affectedRows !== 1) {
      await connection.rollback()
      return 'invalid'
    }

    await connection.execute(
      `UPDATE line_login_states
          SET dms_user_id = ?, consumed_at = CURRENT_TIMESTAMP
        WHERE id = ?`,
      [input.dmsUserId, state.id],
    )
    await connection.commit()
    return 'linked'
  } catch (error) {
    await connection.rollback()
    throw error
  } finally {
    connection.release()
  }
}
