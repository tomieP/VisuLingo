import { Router } from 'express';
import { register, login, resetPasswordController, requestPasswordResetController, getProfile, getServerTime, getStreak, recordStreak, searchUsersController } from '../controllers/authController';
import { authenticateJwt } from '../middlewares/authMiddleware';
import { authLimiter, passwordResetLimiter } from '../middlewares/rateLimiter';
import { updateProfile, publicProfiles } from '../controllers/authController';

const router = Router();

// Public routes
router.get('/time', getServerTime);
router.get('/users/search', searchUsersController);
router.post('/register', authLimiter, register);
router.post('/login', authLimiter, login);
router.post('/request-password-reset', passwordResetLimiter, requestPasswordResetController);
router.post('/reset-password', passwordResetLimiter, resetPasswordController);

// Protected routes (require valid JWT)
router.get('/me', authenticateJwt, getProfile);
router.get('/profile', authenticateJwt, getProfile);
router.patch('/profile', authenticateJwt, updateProfile);
router.get('/users/profiles', authenticateJwt, publicProfiles);
router.get('/streak', authenticateJwt, getStreak);
router.post('/streak', authenticateJwt, recordStreak);

export default router;
