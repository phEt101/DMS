import { db } from '../../../../config/database.js';
export async function create(input) {
    const [result] = await db.execute(`INSERT INTO pm_projects
      (project_id, projects_name, project_description, site_address, site_lat, site_lon,
       planned_start_date, planned_end_date, created_by, updated_by,
       project_status, is_deleted)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'planning', 0)`, [
        input.projectId,
        input.projectsName ?? null,
        input.projectDescription ?? null,
        input.siteAddress ?? null,
        input.siteLat ?? null,
        input.siteLon ?? null,
        input.plannedStartDate ?? null,
        input.plannedEndDate ?? null,
        input.createdBy ?? null,
        input.updatedBy ?? null,
    ]);
    return result.insertId;
}
export async function updateByProjectId(input) {
    const [result] = await db.execute(`UPDATE pm_projects
     SET projects_name = ?, project_description = ?, site_address = ?, site_lat = ?, site_lon = ?,
         planned_start_date = ?, planned_end_date = ?, updated_by = ?
     WHERE project_id = ? AND is_deleted = 0`, [
        input.projectsName ?? null,
        input.projectDescription ?? null,
        input.siteAddress ?? null,
        input.siteLat ?? null,
        input.siteLon ?? null,
        input.plannedStartDate ?? null,
        input.plannedEndDate ?? null,
        input.updatedBy ?? null,
        input.projectId,
    ]);
    return result.affectedRows > 0;
}
export async function updateStatusByProjectId(projectId, status, updatedBy) {
    const [result] = await db.execute(`UPDATE pm_projects
     SET project_status = ?, updated_by = ?
     WHERE project_id = ? AND is_deleted = 0`, [status, updatedBy, projectId]);
    return result.affectedRows > 0;
}
//# sourceMappingURL=pm-projects.repository.js.map