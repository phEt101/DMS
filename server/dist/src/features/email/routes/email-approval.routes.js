import { Router } from 'express';
import { asyncHandler } from '../../../middleware/errors.js';
import * as controller from '../controllers/email-approval.controller.js';
export const emailApprovalRouter = Router();
emailApprovalRouter.post('/preview', asyncHandler(controller.preview));
emailApprovalRouter.post('/confirm', asyncHandler(controller.confirm));
//# sourceMappingURL=email-approval.routes.js.map