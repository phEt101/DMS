import { getSummary } from '../repositories/dashboard.repository.js';
export const show = async (_req, res) => {
    res.json({ data: await getSummary() });
};
//# sourceMappingURL=dashboard.controller.js.map