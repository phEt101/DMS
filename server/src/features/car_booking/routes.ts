import { Router } from 'express'
import { asyncHandler } from '../../middleware/errors.js'
import * as controller from './controller.js'

export const carBookingRouter = Router()

carBookingRouter.get('/employees', asyncHandler(controller.listEmployees))
carBookingRouter.get('/projects', asyncHandler(controller.listProjects))
carBookingRouter.post('/projects', asyncHandler(controller.createProject))
carBookingRouter.put('/projects/:projectId', asyncHandler(controller.updateProject))
carBookingRouter.post('/projects/:projectId/cancel', asyncHandler(controller.cancelProject))
carBookingRouter.put('/projects/:projectId/crew', asyncHandler(controller.updateCrew))
carBookingRouter.post('/projects/:projectId/vehicles/:projectVehicleId/pre', asyncHandler(controller.savePreTrip))
carBookingRouter.post('/projects/:projectId/vehicles/:projectVehicleId/return', asyncHandler(controller.saveReturnTrip))
carBookingRouter.post('/projects/:projectId/vehicles/:projectVehicleId/hr/approve-pre', asyncHandler(controller.hrApprovePre))
carBookingRouter.post('/projects/:projectId/vehicles/:projectVehicleId/hr/approve-return', asyncHandler(controller.hrApproveReturn))
carBookingRouter.post('/projects/:projectId/vehicles/:projectVehicleId/hr/send-back', asyncHandler(controller.hrSendBack))
carBookingRouter.get('/vehicles', asyncHandler(controller.listVehicles))
carBookingRouter.post('/vehicles', asyncHandler(controller.addVehicle))
carBookingRouter.patch('/vehicles/:vehicleId', asyncHandler(controller.setVehicleActive))
carBookingRouter.delete('/vehicles/:vehicleId', asyncHandler(controller.deleteVehicle))
carBookingRouter.get('/calendar', asyncHandler(controller.getCalendar))
carBookingRouter.get('/badges', asyncHandler(controller.getBadges))
carBookingRouter.get('/signatures/:signatureId', asyncHandler(controller.getSignature))
