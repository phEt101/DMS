import { db } from '../../../config/database.js';
export const show = async (_req, res) => {
    await db.query('SELECT 1');
    res.json({ status: 'ok' });
};
//# sourceMappingURL=health.controller.js.map