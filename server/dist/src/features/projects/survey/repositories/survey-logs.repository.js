import { db } from '../../../../config/database.js';
export async function logSurveyChange({ surveyId, surveyNo = null, projectName = null, userId = null, action, details = null, ipAddress = null, }) {
    await db.execute(`INSERT INTO survey_logs (
      survey_id, survey_no, project_name, user_id, action, details, ip_address
    ) VALUES (?, ?, ?, ?, ?, ?, ?)`, [
        surveyId,
        surveyNo,
        projectName,
        userId,
        action,
        details ? JSON.stringify(details) : null,
        ipAddress,
    ]);
}
//# sourceMappingURL=survey-logs.repository.js.map