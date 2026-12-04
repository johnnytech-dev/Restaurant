/** Auth endpoints: phone OTP sign-in and email/password login. */
import { Router } from 'express';
import { validate } from '../../middleware/validate.js';
import { authenticate } from '../../middleware/auth.js';
import { changePasswordBody, changePasswordHandler, login, loginBody, sendOtp, sendOtpBody, verifyOtp, verifyOtpBody } from './auth.controller.js';

export const authRoutes = Router();

authRoutes.post('/otp/send', validate(sendOtpBody), sendOtp); // { phone } -> 202 OtpSendResponse
authRoutes.post('/otp/resend', validate(sendOtpBody), sendOtp); // same rules: 30s cooldown, 5/hour
authRoutes.post('/otp/verify', validate(verifyOtpBody), verifyOtp); // { phone, code, rememberDevice? } -> AuthSession
authRoutes.post('/login', validate(loginBody), login); // { email, password, rememberDevice? } -> AuthSession
authRoutes.post('/change-password', authenticate, validate(changePasswordBody), changePasswordHandler); // { currentPassword, newPassword } -> AuthSession
