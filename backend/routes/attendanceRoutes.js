const express = require('express');
const router = express.Router();
const attendanceController = require('../controllers/attendanceController');
const { verifyTokenMiddleware, requireRoles } = require('../controllers/authController');

// Public route for projector modal / live code sync
router.get('/totp', attendanceController.getLiveTOTP);

// Protected Student Routes
router.get('/student/active-session', verifyTokenMiddleware, attendanceController.getActiveSessionForStudent);
router.post('/student/checkin', verifyTokenMiddleware, attendanceController.studentCheckIn);
router.get('/student/history', verifyTokenMiddleware, attendanceController.getStudentData);

// Protected Admin & Faculty Routes
router.post(
  '/faculty/generate-code',
  verifyTokenMiddleware,
  requireRoles('faculty', 'admin'),
  attendanceController.generateAttendanceCode
);
router.post(
  '/faculty/end-session',
  verifyTokenMiddleware,
  requireRoles('faculty', 'admin'),
  attendanceController.endActiveSession
);
router.post(
  '/faculty/auto-fence',
  verifyTokenMiddleware,
  requireRoles('faculty', 'admin'),
  attendanceController.createAutoFenceSession
);
router.get(
  '/faculty/data',
  verifyTokenMiddleware,
  requireRoles('faculty', 'admin'),
  attendanceController.getFacultyData
);

// Reports
router.get('/reports/csv', attendanceController.exportCSV);

module.exports = router;
