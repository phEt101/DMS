import { rm } from 'node:fs/promises';
import path from 'node:path';
import { db } from '../../../config/database.js';
import { httpError } from '../../../middleware/errors.js';
import { emitNotificationChanged } from '../../realtime/notification-events.js';
import { announcementDirectory } from '../middleware/announcement-upload.middleware.js';
const CATEGORIES = new Set(['general', 'policy', 'annual', 'monthly']);
function companyIdOf(req) {
    const id = Number(req.user?.company?.id);
    if (!Number.isSafeInteger(id) || id < 1)
        throw httpError(403, 'ไม่พบบริษัทของผู้ใช้');
    return id;
}
async function publishAnnouncementChanges(companyId) {
    const [rows] = await db.execute(`SELECT DISTINCT u.id AS userId
       FROM users u
       JOIN companies c ON c.id = ? AND c.is_active = 1 AND c.deleted_at IS NULL
      WHERE u.is_active = 1 AND u.deleted_at IS NULL
        AND (
          EXISTS (SELECT 1 FROM company_users cu
                   WHERE cu.user_id = u.id AND cu.company_id = c.id AND cu.membership_status = 'active')
          OR EXISTS (SELECT 1 FROM cross_company_assignments a
                      JOIN permission_modules pm ON pm.id = a.module_id
                     WHERE a.user_id = u.id AND a.target_company_id = c.id AND a.status = 'active'
                       AND a.starts_at <= CURRENT_TIMESTAMP
                       AND (a.ends_at IS NULL OR a.ends_at > CURRENT_TIMESTAMP)
                       AND pm.name = 'announcements' AND pm.is_active = 1 AND pm.deleted_at IS NULL)
          OR EXISTS (SELECT 1 FROM system_user_roles sur
                      WHERE sur.user_id = u.id AND sur.role_key = 'system_admin')
        )`, [companyId]);
    emitNotificationChanged(rows.map((row) => Number(row.userId)));
}
function publishAnnouncementChangesSafely(companyId) {
    void publishAnnouncementChanges(companyId)
        .catch((error) => console.error('Unable to publish announcement notification event', error));
}
function canManage(req) {
    return Boolean(req.user?.isSystemAdmin)
        || req.user?.permissions.some((permission) => permission.name === 'จัดการประกาศ') === true;
}
function needManager(req) {
    if (!canManage(req))
        throw httpError(403, 'ไม่มีสิทธิ์จัดการประกาศ');
}
function parseId(raw) {
    const id = Number(raw);
    if (!Number.isSafeInteger(id) || id < 1)
        throw httpError(400, 'รหัสประกาศไม่ถูกต้อง');
    return id;
}
function safeOriginalName(value) {
    const name = path.basename(value.replace(/\\/g, '/')).replace(/[\u0000-\u001f\u007f]/g, '').trim();
    return Array.from(name || 'announcement-file').slice(0, 255).join('');
}
function resolveStoredPath(fileName) {
    const resolved = path.resolve(announcementDirectory, path.basename(fileName));
    if (path.dirname(resolved) !== announcementDirectory)
        throw httpError(400, 'พาธไฟล์ไม่ถูกต้อง');
    return resolved;
}
async function discard(files) {
    await Promise.all(files.map(async (file) => {
        try {
            await rm(file.path, { force: true });
        }
        catch (error) {
            console.error('Unable to remove uncommitted announcement file', error);
        }
    }));
}
function fileDetails(rows) {
    return rows.map((row) => ({
        id: Number(row.id),
        fileName: String(row.fileName),
        mimeType: String(row.mimeType),
        fileSize: Number(row.fileSize),
    }));
}
export const index = async (req, res) => {
    if (!req.user)
        throw httpError(401, 'Authentication required');
    const companyId = companyIdOf(req);
    const manager = canManage(req);
    const archivedOnly = req.query.archived === '1';
    if (archivedOnly && !manager)
        throw httpError(403, 'ไม่มีสิทธิ์ดูประกาศในคลัง');
    const [rows] = await db.execute(`SELECT a.id, a.title, a.summary, a.content, a.category, a.status,
            a.expires_at AS expiresAt, a.published_at AS publishedAt, a.created_at AS createdAt,
            u.name AS author,
            EXISTS (SELECT 1 FROM announcement_reads ar
                     WHERE ar.announcement_id = a.id AND ar.user_id = ?) AS isRead,
            (SELECT COUNT(*) FROM announcement_reads ar WHERE ar.announcement_id = a.id) AS readCount
       FROM announcements a
       JOIN users u ON u.id = a.author_id
      WHERE a.company_id = ?
        AND ${archivedOnly
        ? "(a.status = 'archived' OR (a.status = 'published' AND a.expires_at < DATE(UTC_TIMESTAMP() + INTERVAL 7 HOUR)))"
        : "(a.status <> 'archived' AND (a.status <> 'published' OR a.expires_at IS NULL OR a.expires_at >= DATE(UTC_TIMESTAMP() + INTERVAL 7 HOUR)))"}
        AND (? = 1 OR a.status = 'published')
      ORDER BY COALESCE(a.published_at, a.created_at) DESC, a.id DESC
      LIMIT 200`, [req.user.id, companyId, manager ? 1 : 0]);
    const [unreadRows] = await db.execute(`SELECT COUNT(*) AS count
       FROM announcements a
      WHERE a.company_id = ? AND a.status = 'published'
        AND (a.expires_at IS NULL OR a.expires_at >= DATE(UTC_TIMESTAMP() + INTERVAL 7 HOUR))
        AND NOT EXISTS (
          SELECT 1 FROM announcement_reads ar
           WHERE ar.announcement_id = a.id AND ar.user_id = ?
        )`, [companyId, req.user.id]);
    const unreadCount = Number(unreadRows[0]?.count ?? 0);
    if (rows.length === 0) {
        res.json({ data: [], unreadCount });
        return;
    }
    const ids = rows.map((row) => Number(row.id));
    const [attachments] = await db.query(`SELECT id, announcement_id AS announcementId, original_name AS fileName,
            mime_type AS mimeType, file_size AS fileSize
       FROM announcement_attachments
      WHERE announcement_id IN (${ids.map(() => '?').join(',')})
      ORDER BY id`, ids);
    const filesByAnnouncement = new Map();
    for (const attachment of attachments) {
        const announcementId = Number(attachment.announcementId);
        const files = filesByAnnouncement.get(announcementId) ?? [];
        files.push(...fileDetails([attachment]));
        filesByAnnouncement.set(announcementId, files);
    }
    const data = rows.map((row) => ({
        id: Number(row.id),
        title: String(row.title),
        summary: row.summary === null ? null : String(row.summary),
        content: String(row.content),
        category: row.category,
        status: (archivedOnly && row.status === 'published' ? 'archived' : String(row.status)),
        expiresAt: row.expiresAt,
        publishedAt: row.publishedAt,
        createdAt: row.createdAt,
        author: String(row.author),
        isRead: Boolean(row.isRead),
        readCount: Number(row.readCount),
        files: filesByAnnouncement.get(Number(row.id)) ?? [],
    }));
    res.json({ data, unreadCount });
};
export const unreadCount = async (req, res) => {
    if (!req.user)
        throw httpError(401, 'Authentication required');
    const [rows] = await db.execute(`SELECT COUNT(*) AS count
       FROM announcements a
      WHERE a.company_id = ? AND a.status = 'published'
        AND (a.expires_at IS NULL OR a.expires_at >= DATE(UTC_TIMESTAMP() + INTERVAL 7 HOUR))
        AND NOT EXISTS (
          SELECT 1 FROM announcement_reads ar
           WHERE ar.announcement_id = a.id AND ar.user_id = ?
        )`, [companyIdOf(req), req.user.id]);
    res.json({ data: Number(rows[0]?.count ?? 0) });
};
export const notifications = async (req, res) => {
    if (!req.user)
        throw httpError(401, 'Authentication required');
    const companyId = companyIdOf(req);
    const [rows] = await db.execute(`SELECT a.id, a.title, a.summary, a.category, a.published_at AS publishedAt,
            EXISTS (SELECT 1 FROM announcement_reads ar
                     WHERE ar.announcement_id = a.id AND ar.user_id = ?) AS isRead
       FROM announcements a
      WHERE a.company_id = ? AND a.status = 'published'
        AND (a.expires_at IS NULL OR a.expires_at >= DATE(UTC_TIMESTAMP() + INTERVAL 7 HOUR))
      ORDER BY a.published_at DESC, a.id DESC
      LIMIT 50`, [req.user.id, companyId]);
    const [unreadRows] = await db.execute(`SELECT COUNT(*) AS count
       FROM announcements a
      WHERE a.company_id = ? AND a.status = 'published'
        AND (a.expires_at IS NULL OR a.expires_at >= DATE(UTC_TIMESTAMP() + INTERVAL 7 HOUR))
        AND NOT EXISTS (SELECT 1 FROM announcement_reads ar
                         WHERE ar.announcement_id = a.id AND ar.user_id = ?)`, [companyId, req.user.id]);
    res.json({
        data: rows.map((row) => ({
            id: Number(row.id),
            title: String(row.title),
            summary: row.summary === null ? null : String(row.summary),
            category: row.category,
            publishedAt: row.publishedAt,
            isRead: Boolean(row.isRead),
        })),
        unreadCount: Number(unreadRows[0]?.count ?? 0),
    });
};
export const readAllNotifications = async (req, res) => {
    if (!req.user)
        throw httpError(401, 'Authentication required');
    await db.execute(`INSERT IGNORE INTO announcement_reads (announcement_id, user_id)
     SELECT id, ? FROM announcements
      WHERE company_id = ? AND status = 'published'
        AND (expires_at IS NULL OR expires_at >= DATE(UTC_TIMESTAMP() + INTERVAL 7 HOUR))`, [req.user.id, companyIdOf(req)]);
    emitNotificationChanged([req.user.id]);
    res.status(204).end();
};
export const store = async (req, res) => {
    if (!req.user)
        throw httpError(401, 'Authentication required');
    needManager(req);
    const files = req.files ?? [];
    let committed = false;
    try {
        const title = typeof req.body?.title === 'string' ? req.body.title.trim() : '';
        const summary = typeof req.body?.summary === 'string' ? req.body.summary.trim() : '';
        const content = typeof req.body?.content === 'string' ? req.body.content.trim() : '';
        const category = typeof req.body?.category === 'string' ? req.body.category : 'general';
        const publishImmediately = req.body?.publishImmediately === 'true';
        const expiresAt = typeof req.body?.expiresAt === 'string' && req.body.expiresAt.trim() ? req.body.expiresAt.trim() : null;
        if (!title || title.length > 200)
            throw httpError(400, 'กรุณาระบุหัวข้อประกาศไม่เกิน 200 ตัวอักษร');
        if (summary.length > 500)
            throw httpError(400, 'คำโปรยต้องมีความยาวไม่เกิน 500 ตัวอักษร');
        if (!content || content.length > 60000)
            throw httpError(400, 'กรุณาระบุเนื้อหาประกาศไม่เกิน 60,000 ตัวอักษร');
        if (!CATEGORIES.has(category))
            throw httpError(400, 'หมวดหมู่ประกาศไม่ถูกต้อง');
        if (expiresAt && !/^\d{4}-\d{2}-\d{2}$/.test(expiresAt))
            throw httpError(400, 'วันที่สิ้นสุดไม่ถูกต้อง');
        if (expiresAt) {
            const parsed = new Date(`${expiresAt}T00:00:00.000Z`);
            if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== expiresAt)
                throw httpError(400, 'วันที่สิ้นสุดไม่ถูกต้อง');
        }
        const connection = await db.getConnection();
        try {
            await connection.beginTransaction();
            const [result] = await connection.execute(`INSERT INTO announcements
          (company_id, author_id, title, summary, content, category, status, expires_at, published_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ${publishImmediately ? 'CURRENT_TIMESTAMP' : 'NULL'})`, [companyIdOf(req), req.user.id, title, summary || null, content, category, publishImmediately ? 'published' : 'draft', expiresAt]);
            const announcementId = Number(result.insertId);
            for (const file of files) {
                await connection.execute(`INSERT INTO announcement_attachments
            (announcement_id, stored_name, original_name, mime_type, file_size)
           VALUES (?, ?, ?, ?, ?)`, [announcementId, file.filename, safeOriginalName(file.originalname), file.mimetype, file.size]);
            }
            await connection.commit();
            committed = true;
            if (publishImmediately)
                publishAnnouncementChangesSafely(companyIdOf(req));
            res.status(201).json({ data: { id: announcementId, status: publishImmediately ? 'published' : 'draft' } });
        }
        catch (error) {
            await connection.rollback();
            throw error;
        }
        finally {
            connection.release();
        }
    }
    finally {
        if (!committed)
            await discard(files);
    }
};
export const publish = async (req, res) => {
    if (!req.user)
        throw httpError(401, 'Authentication required');
    needManager(req);
    const id = parseId(req.params.id);
    const [result] = await db.execute(`UPDATE announcements SET status = 'published', published_at = CURRENT_TIMESTAMP
      WHERE id = ? AND company_id = ? AND status = 'draft'`, [id, companyIdOf(req)]);
    if (result.affectedRows === 0)
        throw httpError(404, 'ไม่พบประกาศฉบับร่าง');
    publishAnnouncementChangesSafely(companyIdOf(req));
    res.json({ data: { id, status: 'published' } });
};
export const republish = async (req, res) => {
    if (!req.user)
        throw httpError(401, 'Authentication required');
    needManager(req);
    const id = parseId(req.params.id);
    const title = typeof req.body?.title === 'string' ? req.body.title.trim() : '';
    const summary = typeof req.body?.summary === 'string' ? req.body.summary.trim() : '';
    const content = typeof req.body?.content === 'string' ? req.body.content.trim() : '';
    const category = typeof req.body?.category === 'string' ? req.body.category : 'general';
    const rawExpiresAt = typeof req.body?.expiresAt === 'string' ? req.body.expiresAt.trim() : '';
    const expiresAt = rawExpiresAt || null;
    const uploadedFiles = req.files ?? [];
    const rawRemoveIds = Array.isArray(req.body?.removeFileIds) ? req.body.removeFileIds : req.body?.removeFileIds ? [req.body.removeFileIds] : [];
    const removeIds = rawRemoveIds.map((value) => Number(value));
    let committed = false;
    try {
        if (!title || title.length > 200)
            throw httpError(400, 'กรุณาระบุหัวข้อประกาศไม่เกิน 200 ตัวอักษร');
        if (summary.length > 500)
            throw httpError(400, 'คำโปรยต้องมีความยาวไม่เกิน 500 ตัวอักษร');
        if (!content || content.length > 60000)
            throw httpError(400, 'กรุณาระบุเนื้อหาประกาศไม่เกิน 60,000 ตัวอักษร');
        if (!CATEGORIES.has(category))
            throw httpError(400, 'หมวดหมู่ประกาศไม่ถูกต้อง');
        if (expiresAt && !/^\d{4}-\d{2}-\d{2}$/.test(expiresAt))
            throw httpError(400, 'วันที่สิ้นสุดไม่ถูกต้อง');
        if (expiresAt) {
            const parsed = new Date(`${expiresAt}T00:00:00.000Z`);
            if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== expiresAt)
                throw httpError(400, 'วันที่สิ้นสุดไม่ถูกต้อง');
        }
        if (removeIds.some((fileId) => !Number.isSafeInteger(fileId) || fileId < 1) || new Set(removeIds).size !== removeIds.length) {
            throw httpError(400, 'รายการรูปที่ต้องการลบไม่ถูกต้อง');
        }
        if (uploadedFiles.some((file) => !file.mimetype.startsWith('image/')))
            throw httpError(400, 'สามารถเพิ่มได้เฉพาะไฟล์รูปภาพ');
        const connection = await db.getConnection();
        const removedStoredNames = [];
        try {
            await connection.beginTransaction();
            const [announcementRows] = await connection.execute(`SELECT id FROM announcements
          WHERE id = ? AND company_id = ?
            AND (status = 'archived' OR (status = 'published'
                 AND expires_at < DATE(UTC_TIMESTAMP() + INTERVAL 7 HOUR)))
          FOR UPDATE`, [id, companyIdOf(req)]);
            if (announcementRows.length === 0)
                throw httpError(404, 'ไม่พบประกาศในคลัง');
            const [attachmentRows] = await connection.execute(`SELECT id, stored_name AS storedName, mime_type AS mimeType
           FROM announcement_attachments WHERE announcement_id = ? FOR UPDATE`, [id]);
            const currentFiles = attachmentRows.map((row) => ({ id: Number(row.id), storedName: String(row.storedName), mimeType: String(row.mimeType) }));
            const removedFiles = currentFiles.filter((file) => removeIds.includes(file.id));
            if (removedFiles.length !== removeIds.length || removedFiles.some((file) => !file.mimeType.startsWith('image/'))) {
                throw httpError(400, 'เลือกได้เฉพาะรูปภาพของประกาศนี้');
            }
            if (currentFiles.length - removedFiles.length + uploadedFiles.length > 8)
                throw httpError(400, 'แนบไฟล์ได้ไม่เกิน 8 ไฟล์');
            const [result] = await connection.execute(`UPDATE announcements
            SET title = ?, summary = ?, content = ?, category = ?, expires_at = ?,
                status = 'published', published_at = CURRENT_TIMESTAMP
          WHERE id = ? AND company_id = ?`, [title, summary || null, content, category, expiresAt, id, companyIdOf(req)]);
            if (result.affectedRows === 0)
                throw httpError(404, 'ไม่พบประกาศในคลัง');
            if (removeIds.length) {
                await connection.execute(`DELETE FROM announcement_attachments WHERE announcement_id = ? AND id IN (${removeIds.map(() => '?').join(',')})`, [id, ...removeIds]);
                removedStoredNames.push(...removedFiles.map((file) => file.storedName));
            }
            for (const file of uploadedFiles) {
                await connection.execute(`INSERT INTO announcement_attachments (announcement_id, stored_name, original_name, mime_type, file_size)
           VALUES (?, ?, ?, ?, ?)`, [id, file.filename, safeOriginalName(file.originalname), file.mimetype, file.size]);
            }
            await connection.execute('DELETE FROM announcement_reads WHERE announcement_id = ?', [id]);
            await connection.commit();
            committed = true;
        }
        catch (error) {
            await connection.rollback();
            throw error;
        }
        finally {
            connection.release();
        }
        publishAnnouncementChangesSafely(companyIdOf(req));
        await Promise.all(removedStoredNames.map(async (storedName) => {
            try {
                await rm(resolveStoredPath(storedName), { force: true });
            }
            catch (error) {
                console.error(`Unable to remove replaced announcement image ${storedName}`, error);
            }
        }));
        res.json({ data: { id, status: 'published' } });
    }
    finally {
        if (!committed)
            await discard(uploadedFiles);
    }
};
export const archive = async (req, res) => {
    if (!req.user)
        throw httpError(401, 'Authentication required');
    needManager(req);
    const id = parseId(req.params.id);
    const [result] = await db.execute(`UPDATE announcements SET status = 'archived'
      WHERE id = ? AND company_id = ? AND status <> 'archived'`, [id, companyIdOf(req)]);
    if (result.affectedRows === 0)
        throw httpError(404, 'ไม่พบประกาศ');
    publishAnnouncementChangesSafely(companyIdOf(req));
    res.status(204).end();
};
export const permanentlyDelete = async (req, res) => {
    if (!req.user)
        throw httpError(401, 'Authentication required');
    needManager(req);
    const id = parseId(req.params.id);
    const companyId = companyIdOf(req);
    const connection = await db.getConnection();
    let storedNames = [];
    try {
        await connection.beginTransaction();
        const [rows] = await connection.execute(`SELECT attachment.stored_name AS storedName
         FROM announcements announcement
         LEFT JOIN announcement_attachments attachment ON attachment.announcement_id = announcement.id
        WHERE announcement.id = ? AND announcement.company_id = ?
          AND (announcement.status = 'archived' OR (announcement.status = 'published'
               AND announcement.expires_at < DATE(UTC_TIMESTAMP() + INTERVAL 7 HOUR)))
        FOR UPDATE`, [id, companyId]);
        if (rows.length === 0)
            throw httpError(404, 'ไม่พบประกาศในคลัง');
        storedNames = rows.flatMap((row) => row.storedName ? [String(row.storedName)] : []);
        await connection.execute(`DELETE FROM announcements
        WHERE id = ? AND company_id = ?
          AND (status = 'archived' OR (status = 'published'
               AND expires_at < DATE(UTC_TIMESTAMP() + INTERVAL 7 HOUR)))`, [id, companyId]);
        await connection.commit();
    }
    catch (error) {
        await connection.rollback();
        throw error;
    }
    finally {
        connection.release();
    }
    publishAnnouncementChangesSafely(companyId);
    let cleanupFailures = 0;
    for (const storedName of storedNames) {
        try {
            await rm(resolveStoredPath(storedName), { force: true });
        }
        catch (error) {
            cleanupFailures += 1;
            console.error(`Unable to remove archived announcement file ${storedName}`, error);
        }
    }
    res.json({ data: { cleanupFailures } });
};
export const markRead = async (req, res) => {
    if (!req.user)
        throw httpError(401, 'Authentication required');
    const id = parseId(req.params.id);
    const [rows] = await db.execute(`SELECT id FROM announcements
      WHERE id = ? AND company_id = ? AND status = 'published'
        AND (expires_at IS NULL OR expires_at >= DATE(UTC_TIMESTAMP() + INTERVAL 7 HOUR))`, [id, companyIdOf(req)]);
    if (!rows[0])
        throw httpError(404, 'ไม่พบประกาศ');
    await db.execute('INSERT IGNORE INTO announcement_reads (announcement_id, user_id) VALUES (?, ?)', [id, req.user.id]);
    emitNotificationChanged([req.user.id]);
    res.status(204).end();
};
export const file = async (req, res) => {
    if (!req.user)
        throw httpError(401, 'Authentication required');
    const id = parseId(req.params.id);
    const fileId = parseId(req.params.fileId);
    const [rows] = await db.execute(`SELECT attachment.stored_name AS storedName, attachment.original_name AS originalName,
            attachment.mime_type AS mimeType, announcement.status
       FROM announcement_attachments attachment
       JOIN announcements announcement ON announcement.id = attachment.announcement_id
      WHERE announcement.id = ? AND attachment.id = ? AND announcement.company_id = ?
         AND (announcement.status <> 'archived' OR ? = 1)
         AND (? = 1 OR announcement.expires_at IS NULL
              OR announcement.expires_at >= DATE(UTC_TIMESTAMP() + INTERVAL 7 HOUR))`, [id, fileId, companyIdOf(req), canManage(req) ? 1 : 0, canManage(req) ? 1 : 0]);
    const row = rows[0];
    if (!row || (row.status !== 'published' && !canManage(req)))
        throw httpError(404, 'ไม่พบไฟล์แนบ');
    const mimeType = String(row.mimeType);
    const preview = req.query.preview === '1';
    if (preview && !['application/pdf', 'image/jpeg', 'image/png', 'image/webp'].includes(mimeType)) {
        throw httpError(415, 'ไฟล์นี้ไม่รองรับการแสดงตัวอย่าง กรุณาดาวน์โหลดไฟล์');
    }
    const safeName = safeOriginalName(String(row.originalName));
    const fallbackName = safeName.replace(/[^\x20-\x7e]/g, '_').replace(/["\\;]/g, '_');
    const encodedName = encodeURIComponent(safeName).replace(/['()*]/g, (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`);
    res.setHeader('Content-Type', mimeType);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Disposition', `${preview ? 'inline' : 'attachment'}; filename="${fallbackName}"; filename*=UTF-8''${encodedName}`);
    res.sendFile(resolveStoredPath(String(row.storedName)));
};
//# sourceMappingURL=announcements.controller.js.map