import { getProjectActivity } from '../repositories/reports.repository.js';
export const projects = async (_req, res) => {
    res.json({ data: await getProjectActivity() });
};
//# sourceMappingURL=reports.controller.js.map