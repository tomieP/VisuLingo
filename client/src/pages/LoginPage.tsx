import { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { Mail, Lock, Eye, EyeOff, ArrowRight, Sparkles, Flame, CheckCircle2, Download } from 'lucide-react';
import { VisuLingoLogo } from '@/components/common/VisuLingoLogo';
import { InstallAppModal } from '@/components/common/InstallAppModal';
import { loginUser, requestPasswordReset, resetPassword } from '@/services/authService';

function LoginPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isInstallModalOpen, setIsInstallModalOpen] = useState(false);
  const [isResetOpen, setIsResetOpen] = useState(false);
  const [resetEmail, setResetEmail] = useState('');
  const [resetCode, setResetCode] = useState('');
  const [resetRequested, setResetRequested] = useState(false);
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [resetMessage, setResetMessage] = useState<string | null>(null);
  const [resetError, setResetError] = useState<string | null>(null);
  const [isResetting, setIsResetting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    try {
      setIsLoading(true);
      const auth = await loginUser({ email, password });

      // Điều hướng tự động dựa trên quyền hạn tài khoản (Admin hoặc Snapper)
      if (auth.user.role === 'admin') {
        navigate('/admin');
      } else {
        const from = (location.state as { from?: string } | null)?.from;
        navigate(from && from.startsWith('/') && !from.startsWith('//') ? from : '/', { replace: true });
      }
    } catch (err: any) {
      const msg =
        err?.response?.data?.message ||
        err?.response?.data?.error ||
        err?.message ||
        'Email hoặc mật khẩu không chính xác!';
      setError(msg);
    } finally {
      setIsLoading(false);
    }
  };

  const handleResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setResetError(null);
    setResetMessage(null);

    if (!resetRequested) {
      try {
        setIsResetting(true);
        setResetMessage(await requestPasswordReset(resetEmail));
        setResetRequested(true);
      } catch (err: any) {
        setResetError(err?.message || 'Không gửi được mã khôi phục.');
      } finally {
        setIsResetting(false);
      }
      return;
    }

    if (newPassword.length < 8) {
      setResetError('Mật khẩu mới phải có ít nhất 8 ký tự.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setResetError('Hai mật khẩu chưa khớp nhau.');
      return;
    }

    try {
      setIsResetting(true);
      const message = await resetPassword(resetEmail, resetCode, newPassword);
      setResetMessage(message);
      setEmail(resetEmail.trim().toLowerCase());
      setPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setIsResetOpen(false);
      setError(null);
      window.alert(message);
    } catch (err: any) {
      setResetError(err?.message || 'Không thể đặt lại mật khẩu. Vui lòng thử lại.');
    } finally {
      setIsResetting(false);
    }
  };

  return (
    <div className="min-h-[100dvh] bg-[#0B0F17] text-white flex flex-col justify-center items-center p-4 pt-[max(env(safe-area-inset-top),1.5rem)] pb-[max(env(safe-area-inset-bottom),1.5rem)] selection:bg-amber-400 selection:text-black relative overflow-hidden">
      {/* Background ambient lighting effects */}
      <div className="fixed top-1/4 left-1/2 -translate-x-1/2 w-[500px] h-[500px] bg-gradient-to-tr from-amber-500/15 via-orange-500/10 to-indigo-500/10 rounded-full blur-3xl pointer-events-none" />
      <div className="fixed -bottom-20 -right-20 w-80 h-80 bg-amber-400/10 rounded-full blur-3xl pointer-events-none" />

      {/* Top action bar: Home & Install App */}
      <div className="w-full max-w-md flex items-center justify-between px-2 pt-2 pb-1 relative z-10">
        <Link
          to="/"
          className="text-xs text-slate-400 hover:text-white flex items-center gap-1 transition-colors"
        >
          ← Trang chủ
        </Link>
        <button
          type="button"
          onClick={() => setIsInstallModalOpen(true)}
          className="flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-amber-400/10 hover:bg-amber-400/20 border border-amber-400/25 text-amber-300 text-xs font-semibold shadow-xs transition-all cursor-pointer group active:scale-95"
          title="Tải VisuLingo về điện thoại"
        >
          <Download className="w-3.5 h-3.5 text-amber-400 group-hover:scale-110 transition-transform shrink-0" />
          <span>Tải App</span>
        </button>
      </div>

      <div className="w-full max-w-md relative z-10 space-y-6 my-4">
        {/* Brand header */}
        <div className="text-center space-y-2">
          <Link to="/" className="inline-flex items-center gap-2 group hover:opacity-95 transition-opacity">
            <VisuLingoLogo size="lg" />
          </Link>
          <h1 className="text-2xl sm:text-3xl font-black tracking-tight text-white">
            Chào mừng trở lại!
          </h1>
          <p className="text-xs text-slate-400 max-w-xs mx-auto">
            Đăng nhập để xem Snaps của bạn bè và tiếp tục chuỗi streak 🔥
          </p>
        </div>

        {/* Card Form */}
        <div className="bg-[#161D2B]/90 backdrop-blur-2xl border border-white/10 rounded-[32px] p-6 sm:p-8 shadow-2xl space-y-5">
          {error && (
            <div className="p-3.5 rounded-2xl bg-rose-500/15 border border-rose-500/30 text-rose-300 text-xs font-semibold flex items-center gap-2 animate-in fade-in duration-150">
              <span className="w-2 h-2 rounded-full bg-rose-500 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            {/* Email Field */}
            <div>
              <label className="block text-xs font-bold uppercase tracking-wider text-slate-300 mb-1.5">
                Email
              </label>
              <div className="relative">
                <Mail className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
                <input
                  type="email"
                  required
                  placeholder="name@example.com"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full pl-10 pr-3 py-2.5 rounded-xl bg-white/5 border border-white/10 text-xs text-white placeholder-slate-500 focus:outline-hidden focus:border-amber-400 focus:ring-1 focus:ring-amber-400/25 transition-all"
                />
              </div>
            </div>

            {/* Password Field */}
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label className="block text-xs font-bold uppercase tracking-wider text-slate-300">
                  Mật khẩu
                </label>
                <button
                  type="button"
                  onClick={() => {
                    setResetEmail(email);
                    setResetError(null);
                    setResetMessage(null);
                    setResetCode('');
                    setResetRequested(false);
                    setIsResetOpen(true);
                  }}
                  className="text-[11px] text-amber-400 hover:underline font-medium cursor-pointer"
                >
                  Quên mật khẩu?
                </button>
              </div>
              <div className="relative">
                <Lock className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
                <input
                  type={showPassword ? 'text' : 'password'}
                  required
                  placeholder="••••••••"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full pl-10 pr-10 py-2.5 rounded-xl bg-white/5 border border-white/10 text-xs text-white placeholder-slate-500 focus:outline-hidden focus:border-amber-400 focus:ring-1 focus:ring-amber-400/25 transition-all"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white cursor-pointer"
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            {/* Submit Button */}
            <button
              type="submit"
              disabled={isLoading}
              className="w-full py-3 rounded-2xl bg-gradient-to-r from-amber-400 via-amber-300 to-yellow-500 text-slate-950 font-black text-sm shadow-xl shadow-amber-400/20 hover:scale-[1.01] active:scale-[0.99] transition-all flex items-center justify-center gap-2 disabled:opacity-50 cursor-pointer"
            >
              <span>{isLoading ? 'Đang đăng nhập...' : 'Đăng nhập ngay'}</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </form>

          {/* Bottom link to Register */}
          <div className="text-center pt-3 border-t border-white/10">
            <p className="text-xs text-slate-400">
              Chưa là Snapper?{' '}
              <Link to="/register" state={location.state} className="text-amber-400 font-bold hover:underline">
                Đăng ký tham gia ngay
              </Link>
            </p>
          </div>
        </div>

        {/* Feature Badges Footer */}
        <div className="flex items-center justify-center gap-4 text-[11px] text-slate-400 font-medium select-none pt-2">
          <span className="flex items-center gap-1">
            <Sparkles className="w-3.5 h-3.5 text-amber-400" />
            AI Vision
          </span>
          <span>•</span>
          <span className="flex items-center gap-1">
            <Flame className="w-3.5 h-3.5 fill-amber-400 text-amber-400" />
            Streak hàng ngày
          </span>
          <span>•</span>
          <span className="flex items-center gap-1">
            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
            Từ vựng bản xứ
          </span>
        </div>
      </div>

      {isResetOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/85 backdrop-blur-md">
          <div className="w-full max-w-sm rounded-[28px] bg-[#161D2B] border border-white/15 p-6 shadow-2xl">
            <div className="flex items-start justify-between gap-3 mb-5">
              <div>
                <h2 className="text-lg font-black text-white">Khôi phục mật khẩu</h2>
                <p className="mt-1 text-xs text-slate-400">{resetRequested ? 'Nhập mã đã gửi qua email và mật khẩu mới.' : 'Nhập email để nhận mã khôi phục.'}</p>
              </div>
              <button
                type="button"
                onClick={() => setIsResetOpen(false)}
                className="w-8 h-8 rounded-full bg-white/5 text-slate-400 hover:text-white hover:bg-white/10"
                aria-label="Đóng"
              >
                ×
              </button>
            </div>

            {resetError && (
              <div className="mb-4 p-3 rounded-xl bg-rose-500/15 border border-rose-500/30 text-xs text-rose-300">
                {resetError}
              </div>
            )}
            {resetMessage && (
              <div className="mb-4 p-3 rounded-xl bg-emerald-500/15 border border-emerald-500/30 text-xs text-emerald-300">
                {resetMessage}
              </div>
            )}

            <form onSubmit={handleResetPassword} className="space-y-3.5">
              <input
                type="email"
                required
                disabled={resetRequested}
                autoComplete="email"
                placeholder="Email tài khoản"
                value={resetEmail}
                onChange={(e) => setResetEmail(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl bg-white/5 border border-white/10 text-xs text-white placeholder-slate-500 focus:outline-hidden focus:border-amber-400"
              />
              {resetRequested && <>
              <input
                type="text"
                required
                autoComplete="one-time-code"
                placeholder="Mã khôi phục trong email"
                value={resetCode}
                onChange={(e) => setResetCode(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl bg-white/5 border border-white/10 text-xs text-white placeholder-slate-500 focus:outline-hidden focus:border-amber-400"
              />
              <input
                type="password"
                required
                minLength={8}
                autoComplete="new-password"
                placeholder="Mật khẩu mới (ít nhất 8 ký tự)"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl bg-white/5 border border-white/10 text-xs text-white placeholder-slate-500 focus:outline-hidden focus:border-amber-400"
              />
              <input
                type="password"
                required
                minLength={8}
                autoComplete="new-password"
                placeholder="Nhập lại mật khẩu mới"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl bg-white/5 border border-white/10 text-xs text-white placeholder-slate-500 focus:outline-hidden focus:border-amber-400"
              />
              </>}
              <button
                type="submit"
                disabled={isResetting}
                className="w-full py-3 rounded-2xl bg-amber-400 hover:bg-amber-300 text-slate-950 font-black text-sm disabled:opacity-50"
              >
                {isResetting ? 'Đang xử lý...' : resetRequested ? 'Đặt lại mật khẩu' : 'Gửi mã khôi phục'}
              </button>
            </form>
          </div>
        </div>
      )}

      {/* PWA Install App Modal for iOS & Android */}
      <InstallAppModal
        isOpen={isInstallModalOpen}
        onClose={() => setIsInstallModalOpen(false)}
      />
    </div>
  );
}

export default LoginPage;
