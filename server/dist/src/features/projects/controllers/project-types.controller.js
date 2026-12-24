import * as projectTypes from '../repositories/project-types.repository.js';
export const index = async (_req, res) => {
    const data = await projectTypes.getActiveTypes();
    res.json({ data });
};
//# sourceMappingURL=project-types.controller.js.map