import { Router } from 'express';
import { asyncHandler } from '../../../middleware/errors.js';
import * as controller from '../controllers/payslips.controller.js';
import { payslipUpload, payslipUploadErrorHandler, taxCertificateUpload } from '../middleware/payslip-upload.middleware.js';
// mount ที่ /api/payslips (หลัง requireAuth) — เส้นทางคงที่ต้องมาก่อน '/:id'
export const payslipsRouter = Router();
payslipsRouter.get('/me', asyncHandler(controller.mine));
payslipsRouter.get('/tax-certificates/me', asyncHandler(controller.myTaxCertificates));
payslipsRouter.post('/tax-certificates/request', asyncHandler(controller.requestTaxCertificate));
payslipsRouter.get('/tax-certificates/manage', asyncHandler(controller.manageTaxCertificates));
payslipsRouter.get('/tax-certificates/notifications', asyncHandler(controller.taxCertificateNotifications));
payslipsRouter.post('/tax-certificates/notifications/read', asyncHandler(controller.readTaxCertificateNotifications));
payslipsRouter.put('/tax-certificates/manage/:userId', taxCertificateUpload.single('file'), payslipUploadErrorHandler, asyncHandler(controller.uploadTaxCertificate));
payslipsRouter.get('/tax-certificates/:id/file', asyncHandler(controller.taxCertificateFile));
payslipsRouter.get('/manage', asyncHandler(controller.manageList));
payslipsRouter.post('/manage/bulk', payslipUpload.array('files'), payslipUploadErrorHandler, asyncHandler(controller.bulkUpload));
payslipsRouter.put('/manage/:userId', payslipUpload.single('file'), payslipUploadErrorHandler, asyncHandler(controller.upload));
payslipsRouter.delete('/manage/:id', asyncHandler(controller.remove));
payslipsRouter.get('/:id/file', asyncHandler(controller.file));
//# sourceMappingURL=payslips.routes.js.map