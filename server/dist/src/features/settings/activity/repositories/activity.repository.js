import { db } from '../../../../config/database.js';
export async function logActivity({ userId = null, actorCompanyId = null, targetCompanyId = null, module, action, entityType, entityId = null, details = null, ipAddress = null, }) {
    await db.execute(`INSERT INTO activity_logs (
      user_id,
      actor_company_id,
      target_company_id,
      module,
      action,
      entity_type,
      entity_id,
      details,
      ip_address
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`, [
        userId,
        actorCompanyId,
        targetCompanyId,
        module,
        action,
        entityType,
        entityId,
        details ? JSON.stringify(details) : null,
        ipAddress,
    ]);
}
const activityEntries = `
  SELECT
    a.id AS id,
    0 AS source,
    a.module AS module,
    a.action AS action,
    a.entity_type AS entityType,
    a.entity_id AS entityId,
    a.details AS details,
    a.ip_address AS ipAddress,
    a.created_at AS createdAt,
    a.user_id AS userId
  FROM activity_logs a
  UNION ALL
  SELECT
    s.id,
    1,
    'survey',
    s.action,
    'survey',
    s.survey_id,
    s.details,
    s.ip_address,
    s.created_at,
    s.user_id
  FROM survey_logs s
`;
export async function logSurveyActivity(i) {
    await db.execute(`INSERT INTO survey_logs (survey_id, survey_no, project_name, user_id, action, details, ip_address)
     VALUES (?, ?, ?, ?, ?, ?, ?)`, [
        i.surveyId,
        i.surveyNo ?? null,
        i.projectName ?? null,
        i.userId ?? null,
        i.action,
        i.details ? JSON.stringify(i.details) : null,
        i.ipAddress ?? null,
    ]);
}
export async function findActivityLogs(page, limit, filters = {}) {
    const offset = (page - 1) * limit;
    const where = [];
    const params = [];
    if (filters.search) {
        where.push('(u.name LIKE ? OR u.email LIKE ?)');
        const like = `%${filters.search}%`;
        params.push(like, like);
    }
    if (filters.module) {
        where.push('x.module = ?');
        params.push(filters.module);
    }
    if (filters.action) {
        where.push('x.action = ?');
        params.push(filters.action);
    }
    if (filters.from) {
        where.push('x.createdAt >= ?');
        params.push(`${filters.from} 00:00:00`);
    }
    if (filters.to) {
        where.push('x.createdAt <= ?');
        params.push(`${filters.to} 23:59:59`);
    }
    const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const [rows] = await db.query(`SELECT x.id, x.module, x.action, x.entityType, x.entityId, x.details,
            x.ipAddress, x.createdAt, x.surveyNo, x.projectName,
            u.name AS userName, u.email AS userEmail
     FROM (
       SELECT a.id, a.user_id,
              CASE WHEN a.entity_type = 'payslip' THEN 'payslips' ELSE a.module END AS module,
              a.action, a.entity_type AS entityType,
              a.entity_id AS entityId, a.details, a.ip_address AS ipAddress,
              a.created_at AS createdAt, NULL AS surveyNo, NULL AS projectName
       FROM activity_logs a
       UNION ALL
       SELECT l.id, l.user_id, 'surveys', l.action, 'survey',
              l.survey_id, l.details, l.ip_address,
              l.created_at, l.survey_no, l.project_name
       FROM survey_logs l
     ) x
     LEFT JOIN users u ON u.id = x.user_id
     ${whereSql}
     ORDER BY x.createdAt DESC, x.id DESC
     LIMIT ? OFFSET ?`, [...params, limit, offset]);
    const [countRows] = await db.query(`SELECT COUNT(*) AS total FROM (
       SELECT a.id, a.user_id,
              CASE WHEN a.entity_type = 'payslip' THEN 'payslips' ELSE a.module END AS module,
              a.action, a.created_at FROM activity_logs a
       UNION ALL
       SELECT l.id, l.user_id, 'surveys', l.action, l.created_at FROM survey_logs l
     ) x
     LEFT JOIN users u ON u.id = x.user_id
     ${whereSql}`, params);
    return {
        rows: rows.map(({ details, surveyNo, projectName, ...row }) => {
            const parsed = parseDetails(details) ?? {};
            return {
                ...row,
                details: surveyNo || projectName
                    ? { name: projectName ?? null, surveyNo: surveyNo ?? null, ...parsed }
                    : (Object.keys(parsed).length ? parsed : null),
            };
        }),
        total: Number(countRows[0]?.total ?? 0),
    };
}
function parseDetails(details) {
    if (!details)
        return null;
    try {
        const parsed = JSON.parse(details);
        return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
            ? parsed
            : null;
    }
    catch {
        return null;
    }
}
//# sourceMappingURL=activity.repository.js.map