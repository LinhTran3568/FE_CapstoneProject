import React, { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { loginSchema, LoginFormData } from '@ticketshield/validation';
import { authApi } from '@ticketshield/api-client';
import { GoogleLogin, CredentialResponse } from '@react-oauth/google';
import { useAuthStore } from '../stores/authStore';
import { useUIStore } from '../stores/uiStore';
import { useNavigate, useLocation, Link } from 'react-router-dom';
import { Mail, Lock, ArrowLeft } from 'lucide-react';
import { Button } from '../components/ui/Button';
import { TicketShieldLogo } from '../components/ui/TicketShieldLogo';
import { isAdminRole, isStaffRole } from '../utils/staffRole';
import { resolveAuthReturnPath } from '../utils/authReturnPath';

export const LoginPage: React.FC = () => {
  const { login } = useAuthStore();
  const { showToast } = useUIStore();
  const navigate = useNavigate();
  const location = useLocation();
  const [isGoogleLoading, setIsGoogleLoading] = useState(false);

  const targetPath = resolveAuthReturnPath(location.state, location.search);
  const from = (!targetPath || targetPath === '/sell-ticket' || targetPath === '/sell') ? '/marketplace' : targetPath;

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<LoginFormData>({
    resolver: zodResolver(loginSchema),
    defaultValues: {
      email: '',
      password: '',
    },
  });

  const getRedirectPath = (role: any, explicitFrom?: string | null) => {
    if (isAdminRole(role)) {
      if (explicitFrom && (explicitFrom.startsWith('/admin') || explicitFrom.startsWith('/disputes'))) {
        return explicitFrom;
      }
      return '/admin';
    }
    if (isStaffRole(role)) {
      if (explicitFrom && (explicitFrom.startsWith('/disputes') || explicitFrom.startsWith('/admin/disputes'))) {
        return explicitFrom;
      }
      return '/disputes/console';
    }
    return from;
  };

  const onSubmit = async (data: LoginFormData) => {
    try {
      const res = await authApi.login(data);
      login(res.user, res.token);
      showToast('Login successful! Welcome back.', 'success');
      const destination = getRedirectPath(res.user.role, targetPath);
      navigate(destination, { replace: true });
    } catch (err: any) {
      showToast('Login failed: ' + err.message, 'error');
    }
  };

  const handleGoogleSuccess = async (credentialResponse: CredentialResponse) => {
    if (!credentialResponse.credential) {
      showToast('Google login failed: Missing ID token', 'error');
      return;
    }
    try {
      setIsGoogleLoading(true);
      const res = await authApi.googleLogin(credentialResponse.credential);
      login(res.user, res.token);
      showToast('Google login successful! Welcome back.', 'success');
      const destination = getRedirectPath(res.user.role, targetPath);
      navigate(destination, { replace: true });
    } catch (err: any) {
      showToast('Google login failed: ' + err.message, 'error');
    } finally {
      setIsGoogleLoading(false);
    }
  };

  const handleGoogleError = () => {
    showToast('Google login was cancelled or failed to initialize.', 'error');
  };

  return (
    <div className="w-full min-h-screen grid grid-cols-1 lg:grid-cols-12 bg-[#05070A] text-[#F5F5F2] font-sans overflow-hidden">
      {/* Inline Keyframes */}
      <style>{`
        @keyframes festivalPulse {
          0% { transform: scale(1.03) translate(0px, 0px); filter: brightness(0.75) contrast(1.25); }
          25% { transform: scale(1.1) translate(-18px, -12px); filter: brightness(0.95) contrast(1.4); }
          50% { transform: scale(1.16) translate(12px, -20px); filter: brightness(0.85) contrast(1.3); }
          75% { transform: scale(1.08) translate(-10px, 10px); filter: brightness(1.0) contrast(1.45); }
          100% { transform: scale(1.03) translate(0px, 0px); filter: brightness(0.75) contrast(1.25); }
        }
        @keyframes laserSweep {
          0% { transform: rotate(-35deg) translateY(-25%) scale(0.9); opacity: 0.2; }
          50% { transform: rotate(25deg) translateY(15%) scale(1.25); opacity: 0.65; }
          100% { transform: rotate(-35deg) translateY(-25%) scale(0.9); opacity: 0.2; }
        }
        @keyframes energeticGlow {
          0%, 100% { opacity: 0.25; transform: scale(0.95); }
          50% { opacity: 0.65; transform: scale(1.3); }
        }
        .animate-festival-pulse {
          animation: festivalPulse 7s ease-in-out infinite alternate;
        }
        .animate-laser-sweep {
          animation: laserSweep 5s ease-in-out infinite alternate;
        }
        .animate-energetic-glow {
          animation: energeticGlow 3.5s ease-in-out infinite;
        }
      `}</style>

      {/* Left Column: Dramatic Concert Photo & Brand Showcase (7 cols) */}
      <div className="hidden lg:flex lg:col-span-7 relative overflow-hidden flex-col justify-between p-12 bg-[#05070A]">
        {/* Full-screen Background Concert Image with Fast Festival Motion */}
        <div className="absolute inset-0 z-0 overflow-hidden">
          <img
            src="/images/landing/hero-concert.jpg"
            alt="Live Concert Atmosphere"
            className="w-full h-full object-cover animate-festival-pulse transform-gpu origin-center"
          />
          {/* Sweeping Laser Light Beams */}
          <div className="absolute -top-1/2 -left-1/2 w-[200%] h-[200%] bg-gradient-to-r from-transparent via-[#FF5A36]/40 to-transparent blur-2xl animate-laser-sweep pointer-events-none" />
          <div className="absolute -bottom-1/2 -right-1/2 w-[200%] h-[200%] bg-gradient-to-l from-transparent via-cyan-400/35 to-transparent blur-2xl animate-laser-sweep pointer-events-none" style={{ animationDelay: '2.5s' }} />

          <div className="absolute inset-0 bg-gradient-to-t from-[#05070A] via-[#05070A]/40 to-transparent" />
          <div className="absolute inset-0 bg-gradient-to-r from-transparent via-transparent to-[#05070A]" />
          <div className="absolute top-1/3 left-1/4 w-96 h-96 bg-[#FF5A36]/35 rounded-full blur-[100px] animate-energetic-glow" />
          <div className="absolute bottom-1/4 right-10 w-80 h-80 bg-cyan-500/30 rounded-full blur-[90px] animate-energetic-glow" style={{ animationDelay: '1.8s' }} />
        </div>

        {/* Top Brand Logo & Back to Home */}
        <div className="relative z-10 flex items-center justify-between">
          <Link to="/" className="hover:scale-105 transition-transform duration-200">
            <TicketShieldLogo size="lg" />
          </Link>
          <Link
            to="/"
            className="inline-flex items-center gap-2 text-xs font-semibold tracking-widest text-[#A3A8B3] hover:text-[#F5F5F2] uppercase font-display transition-colors group"
          >
            <ArrowLeft className="w-4 h-4 group-hover:-translate-x-1 transition-transform duration-200" />
            <span>Back to Website</span>
          </Link>
        </div>

        {/* Center Graphic Editorial Hero Text */}
        <div className="relative z-10 space-y-6 max-w-xl my-auto">
          <h1 className="font-display text-5xl xl:text-6xl font-extrabold uppercase leading-[0.95] tracking-tight">
            The Moment <br />
            <span className="text-[#FF5A36]">Starts Here.</span>
          </h1>
          <p className="text-[#A3A8B3] text-base leading-relaxed">
            Thousands of verified concert and music event tickets with 100% Real Fans and 24-Hour Funds Protection.
          </p>
        </div>

        {/* Bottom Ticker Info */}
        <div className="relative z-10 pt-6 border-t border-white/10 flex items-center justify-between text-xs text-[#A3A8B3] font-display">
          <span>Direct Re-issuance from Organizers</span>
          <span className="text-[#F5F5F2] font-semibold">24-Hour Funds Protection</span>
        </div>
      </div>

      {/* Right Column: Sleek Dark Form (5 cols) */}
      <div className="lg:col-span-5 flex flex-col justify-between p-8 sm:p-12 md:p-16 bg-[#0A0D12]/95 backdrop-blur-xl relative border-l border-white/10">
        {/* Mobile Header Link */}
        <div className="lg:hidden flex items-center justify-between mb-8">
          <Link to="/" className="flex items-center gap-2.5">
            <div className="w-3 h-3 rounded-full bg-[#FF5A36]" />
            <span className="font-display font-bold text-xl text-[#F5F5F2]">TicketShield</span>
          </Link>
          <Link to="/" className="text-xs text-[#A3A8B3] font-display uppercase tracking-widest">
            Home
          </Link>
        </div>

        <div className="my-auto max-w-md w-full mx-auto space-y-8">
          {/* Header */}
          <div className="space-y-2">
            <h2 className="font-display text-3xl sm:text-4xl font-extrabold text-[#F5F5F2] uppercase tracking-tight">
              Sign In
            </h2>
            <p className="text-sm text-[#A3A8B3]">
              Enter your account credentials to access your digital passes
            </p>
          </div>

          {/* Form */}
          <form onSubmit={handleSubmit(onSubmit)} className="space-y-5">
            <div>
              <label className="block text-xs font-semibold uppercase tracking-wider text-[#A3A8B3] mb-2 font-display">
                Email Address
              </label>
              <div className="relative group">
                <Mail className="w-4 h-4 text-[#A3A8B3] group-focus-within:text-[#FF5A36] absolute left-3.5 top-3.5 transition-colors duration-200" />
                <input
                  type="email"
                  placeholder="name@example.com"
                  {...register('email')}
                  className="w-full bg-[#05070A] border border-white/15 rounded-xl pl-10 pr-4 py-3 text-sm text-[#F5F5F2] placeholder-[#A3A8B3]/50 focus:outline-none focus:border-[#FF5A36] focus:ring-2 focus:ring-[#FF5A36]/30 transition-all duration-200"
                />
              </div>
              {errors.email && <p className="text-xs text-red-400 mt-1">{errors.email.message}</p>}
            </div>

            <div>
              <div className="flex items-center justify-between mb-2">
                <label className="block text-xs font-semibold uppercase tracking-wider text-[#A3A8B3] font-display">
                  Password
                </label>
                <Link
                  to="/forgot-password"
                  className="text-xs text-[#FF5A36] hover:underline font-medium font-display transition-colors"
                >
                  Forgot password?
                </Link>
              </div>
              <div className="relative group">
                <Lock className="w-4 h-4 text-[#A3A8B3] group-focus-within:text-[#FF5A36] absolute left-3.5 top-3.5 transition-colors duration-200" />
                <input
                  type="password"
                  placeholder="••••••••"
                  {...register('password')}
                  className="w-full bg-[#05070A] border border-white/15 rounded-xl pl-10 pr-4 py-3 text-sm text-[#F5F5F2] placeholder-[#A3A8B3]/50 focus:outline-none focus:border-[#FF5A36] focus:ring-2 focus:ring-[#FF5A36]/30 transition-all duration-200"
                />
              </div>
              {errors.password && (
                <p className="text-xs text-red-400 mt-1">{errors.password.message}</p>
              )}
            </div>

            <Button
              type="submit"
              isLoading={isSubmitting}
              size="lg"
              className="w-full font-display font-bold uppercase tracking-widest bg-[#FF5A36] hover:bg-[#FF7252] text-white py-3.5 rounded-xl shadow-lg shadow-[#FF5A36]/25 hover:shadow-xl hover:shadow-[#FF5A36]/45 hover:-translate-y-0.5 active:translate-y-0 transition-all duration-200"
            >
              Sign In
            </Button>
          </form>

          {/* Divider */}
          <div className="relative flex py-1 items-center">
            <div className="flex-grow border-t border-white/10"></div>
            <span className="flex-shrink mx-4 text-xs text-[#A3A8B3] uppercase tracking-widest font-display">
              Or continue with
            </span>
            <div className="flex-grow border-t border-white/10"></div>
          </div>

          {/* Google Login Button */}
          <div className="w-full flex flex-col items-center justify-center gap-2 py-1" aria-busy={isGoogleLoading}>
            <div className={isGoogleLoading ? 'pointer-events-none opacity-50' : ''}>
              <GoogleLogin
                onSuccess={handleGoogleSuccess}
                onError={handleGoogleError}
                theme="filled_black"
                shape="pill"
                size="large"
                width="360"
                text="continue_with"
                locale="en"
              />
            </div>
            {isGoogleLoading && (
              <div className="text-xs text-[#A3A8B3] animate-pulse font-display">
                Verifying Google Credentials...
              </div>
            )}
          </div>

          {/* Redirect Link */}
          <p className="text-center text-xs text-[#A3A8B3]">
            Don't have an account?{' '}
            <Link to="/register" className="text-[#FF5A36] hover:underline font-bold font-display ml-1">
              Create Account
            </Link>
          </p>
        </div>

        {/* Footer info */}
        <div className="pt-8 text-center lg:text-left text-[11px] text-[#A3A8B3] font-mono">
          © 2026 TicketShield Platform. All rights reserved.
        </div>
      </div>
    </div>
  );
};
